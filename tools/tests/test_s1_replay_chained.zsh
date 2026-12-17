#!/bin/zsh
# Replay (spec S1 §7, replay 2): an engine command in a chain. The lead runs `engine done <spec> ... && <more>` for its
# turn. The engine's next `[Engine] your turn` lands while the lead is still busy, and the lead returns to its prompt
# without claiming it: rule 1 nudges it within its timer, naming the unclaimed turn. Real engine and tmux-ctl on a
# scratch tmux server; the lead and two teammates are fake claude TUIs whose aged records come from
# fixtures/s1/aged_state.zsh, and the board's line delivery (engine_lines + CommentQueue) types the engine's lead lines.
source "${0:A:h}/lib.zsh"
source "${0:A:h}/fixtures/s1/aged_state.zsh"
R="$TT_REPO"; CTL="$R/bin/tmux-ctl"
unset -m 'ANTHROPIC_*'
unset ENGINE_JOB ENGINE_PROJECT ENGINE_DIR ENGINE_WORKTREE TC_ENGINE TC_PROJECT TC_AGENT_DRYRUN TC_TMUX_CTL   # a run inside an engine job has them
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
export TC_TMUX="$TT_BIN"
[[ "${LC_ALL:-${LC_CTYPE:-$LANG}}" == *[Uu][Tt][Ff]* ]] || export LC_ALL=en_US.UTF-8   # the `✦ mate` window name
real_home="$HOME"
work="$(mktemp -d "${TMPDIR:-/tmp}/s1chain.XXXXXX")"; work="${work:A}"
export HOME="$work/home" TC_CLAUDE_JSON="$work/claude.json"; mkdir -p "$HOME" "$work/bin"
# nothing here may start a real claude: a stub that only leaves a mark
print -r -- "#!/bin/sh
echo \"\$*\" >> ${(q)work}/real-claude-ran" > "$work/bin/claude"; chmod +x "$work/bin/claude"
export PATH="$work/bin:$PATH"

# every process of the scratch server (its panes, the engine), then the server itself, and the board stand-in: by PID only
typeset -a STARTED
tree() { ps -ax -o pid=,ppid= | awk -v root="$1" '{kid[$2]=kid[$2] " " $1} function walk(p, i, n, a) { print p; n=split(kid[p], a, " "); for (i=1; i<=n; i++) walk(a[i]) } END { walk(root) }' }
alive() { local p; for p in $STARTED; do kill -0 $p 2>/dev/null && return 0; done; return 1 }
none_alive() { ! alive }
stop_all() {
  [[ -n "$board" ]] && { kill $board 2>/dev/null; wait $board 2>/dev/null; }
  [[ -n "$server" ]] || return 0
  kill -0 $server 2>/dev/null && STARTED=(${(u)STARTED} ${(f)"$(tree $server)"})
  STARTED=(${(u)STARTED})
  [[ -n "$engine" ]] && kill $engine 2>/dev/null      # first: the watchdog must not act on a server being torn down
  local p; for p in ${STARTED:#$server}; do kill $p 2>/dev/null; done
  kill $server 2>/dev/null
  tt_wait 10 none_alive || for p in $STARTED; do kill -9 $p 2>/dev/null; done
}
server= engine= board=
cleanup() { stop_all; tt_teardown; rm -rf "$work" }
trap cleanup EXIT INT TERM

tt_setup claude
server="$(tt display -p '#{pid}')"
tt set-environment -g PATH "$PATH"

first=docs/superpowers/specs/2026-12-16-first-design.md
spec=docs/superpowers/specs/2026-12-16-second-design.md
repo="$work/repo"; mkdir -p "$repo/docs/superpowers/specs"; git -C "$repo" init -qb main
print -r -- '# first' > "$repo/$first"; print -r -- '# second' > "$repo/$spec"
r1_idle=3 tick=1
print -r -- "{\"watchdog\": {\"tick_s\": $tick, \"r1_idle_s\": $r1_idle, \"r1_ask_s\": 600}}" > "$repo/docs/superpowers/run-caps.json"
git -C "$repo" add -A; git -C "$repo" -c user.email=t@e -c user.name=T commit -qm init
# a live keep-awake hold (this test's own PID): rule 10 must not re-take a real one for the unfinished queue
print -r -- "{\"caffeinatePid\": $$}" > "$TC_STATE/awake.json"

ln -s "${commands[zsh]}" "$TT_DIR/claude"
fake="exec ${(q)TT_DIR}/claude -f ${(q)R}/tools/tests/fixtures/fake_claude_tui.zsh"
tt respawn-window -k -t '=tt:claude' "$fake lead"
lead="$(tt display -p -t '=tt:claude' '#{pane_id}')"
mate="$(tt new-window -d -P -F '#{pane_id}' -t '=tt:' -n '✦ mate' "$fake mate")"
mate2="$(tt new-window -d -P -F '#{pane_id}' -t '=tt:' -n '✦ mate2' "$fake mate2")"
up() { tt capture-pane -p -t "$1" 2>/dev/null | grep -q 'auto mode on' }
for p in $lead $mate $mate2; do check "fake claude up in $p" tt_wait 15 up $p; done
lead_pid="$(tt display -p -t "$lead" '#{pane_pid}')"
aged_state "$HOME" "$TC_STATE" "$server" "$lead" "$mate" "$mate2"
tt pipe-pane -t "$lead" "cat >> ${(q)work}/lead.out"
screen() { tr '\r' '\n' < "$work/lead.out" 2>/dev/null }
typed() { screen | grep -qxF -- "❯ $1" }

# the lead's record, as the agent-status mod writes it: busy (a turn or a command runs) or ready (at its prompt)
lead_state() {
  python3 - "$TC_STATE/agent-status/$AGED_SIDS[1].json" "$1" <<'PY'
import json, os, sys, time
rec, state = sys.argv[1:]
st = os.stat(rec)
with open(rec) as f:
    d = json.load(f)
d.update(state=state, since=int(time.time()), updatedAt=int(time.time()))
with open(rec, "w") as f:
    json.dump(d, f)
os.utime(rec, (st.st_atime, st.st_mtime))
PY
}

for s in $first $spec; do
  ( cd "$repo" && "$CTL" engine enqueue "$s" --runner lead --integration keep --batch b1 ) > "$work/enqueue.out" 2>&1
  check "$s:t is queued" grep -qxF "queued $s (lead)" "$work/enqueue.out"
done
# the engine, in a window of the scratch session; `exec` all the way, so the pane's PID is the engine's
engine="$(tt new-window -d -P -F '#{pane_pid}' -t '=tt:' -n eng -c "$repo" "exec ${(q)CTL} engine start --here > ${(q)work}/engine.log 2>&1")"
# the board's part of the path: its own reader of the engine's lead lines and its own queue, typed as server.send_line does.
# It types into a busy lead too (only an open dialog holds a line back), and Claude Code queues what arrives then.
python3 - "$R/board" "$TT_BIN" "$lead" > "$work/board.log" 2>&1 <<'PY' &
import subprocess, sys, time
sys.path.insert(0, sys.argv[1])
import artifacts, engine_lines
tmux, pane = sys.argv[2:4]
queue, state = artifacts.CommentQueue(), {}
def send(p, text):
    subprocess.run([tmux, "send-keys", "-t", p, "-l", "--", text], check=True)
    time.sleep(0.2)
    subprocess.run([tmux, "send-keys", "-t", p, "Enter"], check=True)
while True:
    engine_lines.tick("tt", lambda t: queue.add_line("tt", t), lambda: [c["text"] for c in queue.pending("tt") if "text" in c], state)
    queue.deliver("tt", pane, "claude", "working", send)
    time.sleep(0.25)
PY
board=$!

db="$TC_ENGINE_DIR/tt.sqlite"
q() { sqlite3 -readonly -cmd '.timeout 5000' "$db" "$1" 2>/dev/null }
beats() { grep -c watchdog_beat "$TC_STATE/feed/tt.jsonl" 2>/dev/null }
# every wait keeps the records' heartbeat: panes.py drops a record older than 45 s
await() { local secs="$1"; shift; tt_wait $secs beating "$@" }
beating() { aged_touch "$TC_STATE"; "$@" }
ticked_past() { (( $(beats) >= $1 )) }
lead_is() { "$CTL" panes --json 2>/dev/null | jq -e ".panes[] | select(.role == \"lead\") | .state == \"$1\"" >/dev/null }
state_of() { q "SELECT runner||' '||state FROM specs WHERE id='$1'" }
is_state() { [[ "$(state_of $1)" == "$2" ]] }
nudges="SELECT count(*) FROM events WHERE kind='watchdog' AND json_extract(detail,'\$.rule')=1"

# turn one reaches the lead, which takes it up: busy from here until its chain is over
check "the lead gets the first turn" await 40 typed "[Engine] your turn: $first"
lead_state busy
check "the lead is at its spinner" await 15 lead_is spinner
# its teammates are done and closed before it can go idle: rule 1 skips a lead with live teammates
tt kill-pane -t "$mate"; tt kill-pane -t "$mate2"

# the chain: `engine done ... && <more>`; <more> is still running when the next turn arrives
chain() { ( cd "$repo" && "$CTL" engine done "$first" --outcome kept ) > "$work/done.out" 2>&1 && await 40 typed "[Engine] your turn: $spec" }
check "the next turn arrives while the chain runs" chain
check "... the done was taken" grep -qxF "done $first: kept" "$work/done.out"
check "... the lead is still busy" lead_is spinner
check "the second spec's turn is open, lead-run" is_state $spec 'lead running'
busy_from=$(beats)
check "the watchdog ticks on while the chain runs" await 60 ticked_past $(( busy_from + r1_idle + 2 ))
check "... and leaves the busy lead alone" test "$(q "$nudges")" = 0

# the chain ends and the lead idles without claiming the turn
idle_at=$(python3 -c 'import time; print(time.time())')
lead_state ready
nudged() { screen | grep -qxE "❯ \[Engine\] idle [0-9]+ min with work pending: unclaimed your turn for ${spec//./\\.}" }
check "rule 1 nudges the lead, naming the unclaimed turn" await 30 nudged
# one tick's real period (its tick_s plus its work): the mean over the beats this run has seen
period="$(jq -rs "[.[] | select(tostring | contains(\"watchdog_beat\")) | .ts] | if length > 1 then (.[-1] - .[0]) / (length - 1) else $tick end" "$TC_STATE/feed/tt.jsonl")"
nudge_ts="$(q "SELECT min(ts) FROM events WHERE kind='watchdog' AND json_extract(detail,'\$.rule')=1")"
check "... within r1_idle_s + 2 ticks of going idle (tick ${period}s)" awk -v a="$idle_at" -v b="$nudge_ts" -v i=$r1_idle -v p="$period" 'BEGIN { exit !(b != "" && b - a <= i + 2 * p) }'
# the feed keeps a firing's rule in refs, and names its action and pane in the line
feed_row() { jq -es --arg t "watchdog rule 1 type $lead: " 'any(.[]; .kind == "watchdog" and .refs.rule == 1 and (.text | startswith($t)))' "$TC_STATE/feed/tt.jsonl" >/dev/null }
check "... with a watchdog row, rule 1, in the feed" await 10 feed_row
check "... one nudge" test "$(q "$nudges")" = 1
check "the turn is still unclaimed, and the lead is the same process" test "$(state_of $spec) $(tt display -p -t "$lead" '#{pane_pid}')" = "lead running $lead_pid"
check "no real claude was started" test ! -e "$work/real-claude-ran"
check "the real engine dir has no tt database" test ! -e "$real_home/.local/state/agent-board/engine/tt.sqlite"

(( TT_FAILS )) && { q "SELECT kind, detail FROM events ORDER BY seq"; tail -n 20 "$work/engine.log" "$work/board.log" "$work/done.out"; }
STARTED=($board)
stop_all
check "no process the test started is left (ps)" eval '[[ -n "$STARTED" ]] && ! ps -p ${(j:,:)STARTED} -o pid= | grep -q .'
tt_done
