#!/bin/zsh
# Replay (spec S1 §7, replay 4): a lead whose transcript never appears. On a scratch tmux server with a real engine, a
# fake lead started through `engine pane start --role lead` sits at its prompt and writes no transcript: rule 6 restarts
# it once, and when the restarted lead has none either the user is asked restart|close|leave. `leave` ends it. It has no
# agent-status record: a lead at its prompt with a record and no token usage is waiting for its first message, and is
# never restarted (a second fake at that edge). A third fake, with usage, writes its transcript after 1 s and is left
# alone. A lead and two teammates from fixtures/s1/aged_state.zsh are the aged state around them.
source "${0:A:h}/lib.zsh"
source "${0:A:h}/fixtures/s1/aged_state.zsh"
zmodload zsh/datetime
R="$TT_REPO"; CTL="$R/bin/tmux-ctl"
unset -m 'ANTHROPIC_*'
unset ENGINE_JOB ENGINE_PROJECT ENGINE_DIR ENGINE_WORKTREE TC_ENGINE TC_PROJECT TC_AGENT_DRYRUN TC_TMUX_CTL   # a run inside an engine job has them
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
export TC_TMUX="$TT_BIN"
[[ "${LC_ALL:-${LC_CTYPE:-$LANG}}" == *[Uu][Tt][Ff]* ]] || export LC_ALL=en_US.UTF-8   # the `✦ mate` window name
real_home="$HOME"
work="$(mktemp -d "${TMPDIR:-/tmp}/s1trans.XXXXXX")"; work="${work:A}"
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

repo="$work/repo"; mkdir -p "$repo/docs/superpowers"; git -C "$repo" init -qb main
r6=2
print -r -- "{\"watchdog\": {\"tick_s\": 1, \"r6_transcript_s\": $r6, \"r5_close_s\": 1, \"r4_kill_grace_s\": 1}}" > "$repo/docs/superpowers/run-caps.json"
git -C "$repo" add -A; git -C "$repo" -c user.email=t@e -c user.name=T commit -qm init

ln -s "${commands[zsh]}" "$TT_DIR/claude"
tui="exec ${(q)TT_DIR}/claude -f ${(q)R}/tools/tests/fixtures/fake_claude_tui.zsh"
# The stuck fake: the TUI and nothing else, one line per start.
print -r -- "print -r -- \$TMUX_PANE >> ${(q)work}/stuck.starts
$tui stuck" > "$work/stuck.zsh"
# The other two have a fresh agent-status record. rec <session id> <pane> writes it, and is their heartbeat too.
wrote_sid=a9ed0004-0000-4000-8000-000000writes wait_sid=a9ed0005-0000-4000-8000-0000000waits
mkdir -p "$TC_STATE/agent-status" "$TC_STATE/statusline" "$HOME/.claude/projects/aged"
rec_fn='rec() { print -r -- "{\"session_id\": \"$1\", \"pane\": \"$2\", \"state\": \"ready\", \"since\": $EPOCHSECONDS, \"updatedAt\": $EPOCHSECONDS}" > "$TC_STATE/agent-status/$1.tmp" && mv "$TC_STATE/agent-status/$1.tmp" "$TC_STATE/agent-status/$1.json" }'
eval "$rec_fn"
# the writer: its tap reports usage, so without a transcript it would count as stuck; the transcript comes after 1 s
print -r -- "zmodload zsh/datetime
$rec_fn
rec $wrote_sid \$TMUX_PANE
( sleep 1; print -r -- '{\"type\": \"user\", \"message\": {\"role\": \"user\", \"content\": \"Go.\"}}' > \$HOME/.claude/projects/aged/$wrote_sid.jsonl ) &
$tui writes" > "$work/writes.zsh"
print -r -- "zmodload zsh/datetime
$rec_fn
rec $wait_sid \$TMUX_PANE
$tui waits" > "$work/waits.zsh"
print -r -- '{"context_window": {"total_output_tokens": 2, "current_usage": {"input_tokens": 20, "cache_read_input_tokens": 0, "cache_creation_input_tokens": 0}}}' > "$TC_STATE/statusline/$wrote_sid.json"
fake() { print -r -- "${(q)commands[zsh]} -f ${(q)work}/$1.zsh" }

db="$TC_ENGINE_DIR/tt.sqlite"
q() { sqlite3 -readonly -cmd '.timeout 5000' "$db" "$1" 2>/dev/null }
rows() { q "SELECT count(*) FROM events WHERE kind='$1' AND $2" }
some() { [[ "$(rows "$1" "$2")" == <1-> ]] }
beats() { grep -c watchdog_beat "$TC_STATE/feed/tt.jsonl" 2>/dev/null }
# every wait keeps the records' heartbeat: panes.py drops a record older than 45 s
beating() { aged_touch "$TC_STATE"; rec $wrote_sid "$writes"; rec $wait_sid "$waits"; "$@" }
await() { local secs="$1"; shift; tt_wait $secs beating "$@" }
ticked_past() { local n="$(beats)"; (( ${n:-0} >= $1 )) }
up() { tt capture-pane -p -t "$1" 2>/dev/null | grep -q 'auto mode on' }
# lead <window> <fake>: a lead through the engine's own start; prints its pane
lead() {
  ( cd "$repo" && TC_LEAD_CMD="$(fake $2)" "$CTL" engine pane start --role lead --session tt --window "$1" --dir "$repo" --project tt ) > "$work/$2.out" 2>&1
  sed -n "s/^started \(%[0-9]*\) in $1\$/\1/p" "$work/$2.out"
}

# the engine first, so it ticks while each lead is young; its own TC_LEAD_CMD is what a restart starts
engine="$(tt new-window -d -P -F '#{pane_pid}' -t '=tt:' -n eng -c "$repo" "TC_LEAD_CMD=${(qq)$(fake stuck)} exec ${(q)CTL} engine start --here > ${(q)work}/engine.log 2>&1")"
check "the engine's watchdog ticks" tt_wait 30 ticked_past 1

writes="$(lead claude-next writes)"
check "the writing fake is started" test -n "$writes"
# the other leads share its window (only claude and claude-next hold a lead), away from the one a restart respawns
split() { tt split-window -d -P -F '#{pane_id}' -t '=tt:claude-next' "$1"; tt select-layout -t '=tt:claude-next' tiled >/dev/null }
waits="$(split "$(fake waits)")"
aged="$(split "$tui aged")"
mate="$(tt new-window -d -P -F '#{pane_id}' -t '=tt:' -n '✦ mate' "$tui mate")"
mate2="$(tt new-window -d -P -F '#{pane_id}' -t '=tt:' -n '✦ mate2' "$tui mate2")"
for p in $writes $waits $aged $mate $mate2; do check "fake claude up in $p" tt_wait 15 up $p; done
aged_state "$HOME" "$TC_STATE" "$server" "$aged" "$mate" "$mate2"

stuck="$(lead claude stuck)"
check "the stuck fake is started through engine pane start" test -n "$stuck"
check "fake claude up in the stuck fake's pane" tt_wait 15 up "$stuck"
check "... with a pane_start, role lead" test "$(rows pane_start "json_extract(detail,'\$.pane')='$stuck' AND json_extract(detail,'\$.role')='lead'")" = 1

has() { "$CTL" panes --json 2>/dev/null | jq -e ".panes[] | select(.pane == \"$1\") | $2" >/dev/null }
check "the stuck fake is a lead at its prompt with no record and no transcript" await 15 has "$stuck" '.role == "lead" and .state == "prompt" and .session_id == null and .context_tokens == null and .transcript_exists == false'
check "the waiting fake has a record, no usage and no transcript" await 15 has "$waits" ".role == \"lead\" and .state == \"prompt\" and .session_id == \"$wait_sid\" and .context_tokens == null and .transcript_exists == false"
check "the writing fake is a lead with usage and its transcript" await 15 has "$writes" '.role == "lead" and .context_tokens == 20 and .transcript_exists == true'

r6_rows="json_extract(detail,'\$.rule')=6"
check "rule 6 restarts the stuck lead" await 30 some pane_restart "json_extract(detail,'\$.old')='$stuck'"
check "... in place" test "$(q "SELECT json_extract(detail,'\$.pane') FROM events WHERE kind='pane_restart'")" = "$stuck"
check "... not before r6_transcript_s" test "$(q "SELECT (SELECT ts FROM events WHERE kind='pane_close') - (SELECT min(ts) FROM events WHERE kind='pane_start' AND json_extract(detail,'\$.pane')='$stuck') >= $r6")" = 1
check "then it asks the user" await 30 some watch_ask "$r6_rows"
check "... about that pane, with restart, close, leave" test "$(q "SELECT json_extract(detail,'\$.pane')||' '||json_extract(detail,'\$.options') FROM events WHERE kind='watch_ask' AND $r6_rows")" = "$stuck [\"restart\",\"close\",\"leave\"]"
check "... r6_transcript_s after the restart" test "$(q "SELECT (SELECT ts FROM events WHERE kind='watch_ask') - (SELECT ts FROM events WHERE kind='pane_restart') >= $r6")" = 1
check "... the restarted lead has no transcript either" await 15 has "$stuck" '.role == "lead" and .transcript_exists == false'

( cd "$repo" && "$CTL" engine signal "pane:$stuck" leave --project tt ) > "$work/signal.out" 2>&1
check "leave is taken" grep -qxF "signalled pane:$stuck: leave" "$work/signal.out"
check "... and clears the question" test "$(q "SELECT count(*) FROM watch_waits WHERE answered_at IS NULL AND cleared_at IS NULL") $(q "SELECT answer FROM watch_waits")" = '0 leave'
from=$(beats)
check "the watchdog ticks on past r6_transcript_s again" await 30 ticked_past $(( from + 2 * r6 + 1 ))
check "... and nothing more fires: one restart, one ask, one close" test "$(rows pane_restart 1) $(rows watch_ask 1) $(rows pane_close 1)" = '1 1 1'
check "... two starts of the stuck fake" test "$(grep -c . "$work/stuck.starts")" = 2
check "the writing and the waiting fake are still the leads they were" eval 'has "$writes" ".session_id == \"$wrote_sid\"" && has "$waits" ".session_id == \"$wait_sid\" and .transcript_exists == false" && [[ "$(rows pane_start "json_extract(detail,'\''\$.pane'\'') IN ('\''$writes'\'','\''$waits'\'')")" == 1 ]]'
check "no real claude was started" test ! -e "$work/real-claude-ran"
check "the real engine dir has no tt database" test ! -e "$real_home/.local/state/agent-board/engine/tt.sqlite"

(( TT_FAILS )) && { q "SELECT kind, detail FROM events ORDER BY seq"; tail -n 20 "$work/engine.log" "$work"/*.out; }
stop_all
check "no process the test started is left (ps)" eval '[[ -n "$STARTED" ]] && ! ps -p ${(j:,:)STARTED} -o pid= | grep -q .'
tt_done
