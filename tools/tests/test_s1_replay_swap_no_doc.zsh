#!/bin/zsh
# Replay (spec S1 §7, replay 1): a handoff whose relay never ran. On a scratch tmux server with a real engine, a lead
# whose tap reports more than swap_soft_tokens gets the swap line and never writes a doc: it is not closed, rule 1
# nudges it for its open lead-run turn and then asks the user, and rule 8 asks about that running spec. Rule 1 stays
# off the lead while its two teammates are live. The lead and both teammates are fake claude TUIs that ignore what is
# typed; their aged records and transcripts come from fixtures/s1/aged_state.zsh.
source "${0:A:h}/lib.zsh"
source "${0:A:h}/fixtures/s1/aged_state.zsh"
R="$TT_REPO"; CTL="$R/bin/tmux-ctl"
unset -m 'ANTHROPIC_*'
unset ENGINE_JOB ENGINE_PROJECT ENGINE_DIR ENGINE_WORKTREE TC_ENGINE TC_PROJECT TC_AGENT_DRYRUN TC_TMUX_CTL   # a run inside an engine job has them
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
export TC_TMUX="$TT_BIN"
[[ "${LC_ALL:-${LC_CTYPE:-$LANG}}" == *[Uu][Tt][Ff]* ]] || export LC_ALL=en_US.UTF-8   # the `✦ mate` window name
real_home="$HOME"
work="$(mktemp -d "${TMPDIR:-/tmp}/s1swap.XXXXXX")"; work="${work:A}"
export HOME="$work/home" TC_CLAUDE_JSON="$work/claude.json"; mkdir -p "$HOME" "$work/bin"
# nothing here may start a real claude: a stub that only leaves a mark
print -r -- "#!/bin/sh
echo \"\$*\" >> ${(q)work}/real-claude-ran" > "$work/bin/claude"; chmod +x "$work/bin/claude"
export PATH="$work/bin:$PATH"

# every process of the scratch server (its panes, the engine), then the server itself: by PID only
typeset -a STARTED
tree() { ps -ax -o pid=,ppid= | awk -v root="$1" '{kid[$2]=kid[$2] " " $1} function walk(p, i, n, a) { print p; n=split(kid[p], a, " "); for (i=1; i<=n; i++) walk(a[i]) } END { walk(root) }' }
alive() { local p; for p in $STARTED; do kill -0 $p 2>/dev/null && return 0; done; return 1 }
none_alive() { ! alive }
stop_all() {
  [[ -n "$server" ]] || return 0
  kill -0 $server 2>/dev/null && STARTED=(${(u)STARTED} ${(f)"$(tree $server)"})
  STARTED=(${(u)STARTED})
  [[ -n "$engine" ]] && kill $engine 2>/dev/null      # first: the watchdog must not act on a server being torn down
  local p; for p in ${STARTED:#$server}; do kill $p 2>/dev/null; done
  kill $server 2>/dev/null
  tt_wait 10 none_alive || for p in $STARTED; do kill -9 $p 2>/dev/null; done
}
server= engine=
cleanup() { stop_all; tt_teardown; rm -rf "$work" }
trap cleanup EXIT INT TERM

tt_setup claude
server="$(tt display -p '#{pid}')"
tt set-environment -g PATH "$PATH"

spec=docs/superpowers/specs/2026-12-16-replay-design.md
repo="$work/repo"; mkdir -p "$repo/docs/superpowers/specs"; git -C "$repo" init -qb main
print -r -- '# replay' > "$repo/$spec"
print -r -- '{"watchdog": {"tick_s": 1, "r1_idle_s": 3, "r1_ask_s": 3, "r8_progress_s": 5, "swap_soft_tokens": 10}}' > "$repo/docs/superpowers/run-caps.json"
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
# the status-line taps: the lead reports 20 tokens (over the soft threshold), the teammates 5
mkdir -p "$TC_STATE/statusline"
tap() { print -r -- "{\"context_window\": {\"total_output_tokens\": 2, \"current_usage\": {\"input_tokens\": $2, \"cache_read_input_tokens\": 0, \"cache_creation_input_tokens\": 0}}}" > "$TC_STATE/statusline/$1.json" }
tap $AGED_SIDS[1] 20; tap $AGED_SIDS[2] 5; tap $AGED_SIDS[3] 5
aged_state "$HOME" "$TC_STATE" "$server" "$lead" "$mate" "$mate2"
tt pipe-pane -t "$lead" "cat >> ${(q)work}/lead.out"
screen() { tr '\r' '\n' < "$work/lead.out" 2>/dev/null }
typed() { screen | grep -qxF -- "❯ $1" }

# the lead-run spec whose turn the engine opens: the lead's pending work
( cd "$repo" && "$CTL" engine enqueue "$spec" --runner lead --integration keep --batch b1 ) > "$work/enqueue.out" 2>&1
check "the lead-run spec is queued" grep -qxF "queued $spec (lead)" "$work/enqueue.out"
# the engine, in a window of the scratch session; `exec` all the way, so the pane's PID is the engine's
engine="$(tt new-window -d -P -F '#{pane_pid}' -t '=tt:' -n eng -c "$repo" "exec ${(q)CTL} engine start --here > ${(q)work}/engine.log 2>&1")"

db="$TC_ENGINE_DIR/tt.sqlite"
q() { sqlite3 -readonly -cmd '.timeout 5000' "$db" "$1" 2>/dev/null }
# rows <kind> <condition>: how many such events there are
rows() { q "SELECT count(*) FROM events WHERE kind='$1' AND $2" }
some() { [[ "$(rows "$1" "$2")" == <1-> ]] }
beats() { grep -c watchdog_beat "$TC_STATE/feed/tt.jsonl" 2>/dev/null }
# every wait keeps the records' heartbeat: panes.py drops a record older than 45 s
await() { local secs="$1"; shift; tt_wait $secs beating "$@" }
beating() { aged_touch "$TC_STATE"; "$@" }

swap_line='[Engine] context swap: run agent-board:handoff (engine swap, no confirm)'
check "the lead gets the swap line" await 40 typed "$swap_line"
turn_open() { [[ "$(q "SELECT runner||' '||state FROM specs WHERE id='$spec'")" == 'lead running' ]] }   # a tick after the swap line
check "the lead's turn is open" await 30 turn_open

# the no-fire edge: the lead is idle past r1_idle_s with its turn open, but its teammates are live
json="$("$CTL" panes --json 2>/dev/null)"
has() { print -r -- "$json" | jq -e "$1" >/dev/null }
check "the lead is at its prompt with both teammates live" has '.panes[] | select(.role == "lead") | .state == "prompt" and (.teammates | sort) == ["mate", "mate2"]'
check "... with a tap count of 20 and no tasks of its own" has '.panes[] | select(.role == "lead") | .context_tokens == 20 and .tokens_src == "tap" and .open_tasks == 0'
from=$(beats)
ticked() { (( $(beats) >= from + 3 )) }   # 3 ticks, more than r1_idle_s and r1_ask_s apart end to end
check "the watchdog ticks on" await 60 ticked
check "rule 1 leaves a lead with live teammates alone" test "$(rows watchdog "json_extract(detail,'\$.rule')=1") $(rows watch_ask "json_extract(detail,'\$.rule')=1")" = '0 0'
check "... no nudge in its pane" eval '! screen | grep -qF "[Engine] idle"'

# rule 8 does not wait for the teammates: the running spec has had no progress
r8="json_extract(detail,'\$.rule')=8"
check "rule 8 asks about the running lead-run spec" await 40 some watch_ask "$r8"
check "... with status, drop, leave" test "$(q "SELECT json_extract(detail,'\$.item')||' '||json_extract(detail,'\$.options') FROM events WHERE kind='watch_ask' AND $r8")" = "spec:$spec [\"status\",\"drop\",\"leave\"]"

# the teammates' panes closed: rule 1 sees the idle lead
tt kill-pane -t "$mate"; tt kill-pane -t "$mate2"
nudge="json_extract(detail,'\$.rule')=1 AND json_extract(detail,'\$.action')='type' AND json_extract(detail,'\$.pane')='$lead' AND json_extract(detail,'\$.ok')"
ask="json_extract(detail,'\$.rule')=1 AND json_extract(detail,'\$.pane')='$lead'"
check "rule 1 nudges the lead" await 40 some watchdog "$nudge"
nudged() { screen | grep -qxE "❯ \[Engine\] idle [0-9]+ min with work pending: unclaimed your turn for ${spec//./\\.}" }
check "... with a line naming its work, in its pane" await 10 nudged
check "then rule 1 asks the user" await 40 some watch_ask "$ask"
check "... with nudge, close, leave" test "$(q "SELECT json_extract(detail,'\$.options') FROM events WHERE kind='watch_ask' AND $ask")" = '["nudge","close","leave"]'
check "... at least r1_ask_s after the nudge" test "$(q "SELECT (SELECT min(ts) FROM events WHERE kind='watch_ask' AND $ask) - (SELECT min(ts) FROM events WHERE kind='watchdog' AND $nudge) >= 3")" = 1
check "... one nudge and one ask" test "$(rows watchdog "$nudge") $(rows watch_ask "$ask")" = '1 1'

# no doc: the swap never goes past its line
check "one swap line, and no step after it" test "$(q "SELECT group_concat(json_extract(detail,'\$.outcome')) FROM events WHERE kind='pane_swap'")" = asked
check "no pane_close" test "$(rows pane_close 1)" = 0
check "the lead is the same process" test "$(tt display -p -t "$lead" '#{pane_pid}')" = "$lead_pid"
check "no keep-awake re-take" test "$(rows watchdog "json_extract(detail,'\$.rule')=10")" = 0
check "no real claude was started" test ! -e "$work/real-claude-ran"
check "the real engine dir has no tt database" test ! -e "$real_home/.local/state/agent-board/engine/tt.sqlite"

(( TT_FAILS )) && { q "SELECT kind, detail FROM events ORDER BY seq"; tail -n 20 "$work/engine.log"; }
stop_all
check "no process the test started is left (ps)" eval '[[ -n "$STARTED" ]] && ! ps -p ${(j:,:)STARTED} -o pid= | grep -q .'
tt_done
