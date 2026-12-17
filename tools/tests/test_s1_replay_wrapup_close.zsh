#!/bin/zsh
# Replay (spec S1 §7, replay 3): a lead keeps working after its wrap-up, and its close does not take effect. The fakes
# ignore `/exit`, so the verified close asks twice and then kills by PID: SIGTERM, and SIGKILL for a fake that ignores
# TERM. A finished job's window that is still held is closed the same way by the watchdog's rule 5. Real engine and
# tmux-ctl on a scratch tmux server; the lead and two teammates are fake claude TUIs whose aged records come from
# fixtures/s1/aged_state.zsh.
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
work="$(mktemp -d "${TMPDIR:-/tmp}/s1wrap.XXXXXX")"; work="${work:A}"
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
close_s=2
print -r -- "{\"watchdog\": {\"tick_s\": 1, \"r4_kill_grace_s\": 2, \"r5_close_s\": $close_s}}" > "$repo/docs/superpowers/run-caps.json"
git -C "$repo" add -A; git -C "$repo" -c user.email=t@e -c user.name=T commit -qm init

# The fakes. None of them acts on `/exit` (the fake TUI clears its input line and goes on). The TUI traps TERM for its
# own cleanup and lives on, so each copy drops that: `fake_term.zsh` dies of a TERM, `fake_hard.zsh` ignores it.
tui="$R/tools/tests/fixtures/fake_claude_tui.zsh"
sed 's/EXIT HUP TERM$/EXIT HUP/' "$tui" > "$work/fake_term.zsh"
{ print -r -- "trap '' TERM"; cat "$work/fake_term.zsh" } > "$work/fake_hard.zsh"
ln -s "${commands[zsh]}" "$TT_DIR/claude"
fake() { print -r -- "exec ${(q)TT_DIR}/claude -f ${(q)work}/$1.zsh $2" }
tt respawn-window -k -t '=tt:claude' "$(fake fake_term lead)"
lead="$(tt display -p -t '=tt:claude' '#{pane_id}')"
mate="$(tt new-window -d -P -F '#{pane_id}' -t '=tt:' -n '✦ mate' "$(fake fake_term mate)")"
mate2="$(tt new-window -d -P -F '#{pane_id}' -t '=tt:' -n '✦ mate2' "$(fake fake_term mate2)")"
hard="$(tt new-window -d -P -F '#{pane_id}' -t '=tt:' -n '✦ hard' "$(fake fake_hard hard)")"
up() { tt capture-pane -p -t "$1" 2>/dev/null | grep -q 'auto mode on' }
for p in $lead $mate $mate2 $hard; do check "fake claude up in $p" tt_wait 15 up $p; done
aged_state "$HOME" "$TC_STATE" "$server" "$lead" "$mate" "$mate2"

db="$TC_ENGINE_DIR/tt.sqlite"
q() { sqlite3 -cmd '.timeout 5000' "$db" "$1" 2>/dev/null }
pid_of() { tt display -p -t "$1" '#{pane_pid}' }
gone() { ! kill -0 $1 2>/dev/null }
closes() { q "SELECT json_extract(detail,'\$.outcome')||' '||json_extract(detail,'\$.verified') FROM events WHERE kind='pane_close' AND json_extract(detail,'\$.pane')='$1'" }
dead() { [[ "$(tt display -p -t "$1" '#{pane_dead}')" == 1 ]] }
died_of() { tt display -p -t "$1" '#{pane_dead_signal}' }
# typed <file> <line>: how often the input line of that pane was exactly <line>
typed() { tr '\r' '\n' < "$1" 2>/dev/null | grep -cxF -- "❯ $2" }
lead_is() { "$CTL" panes --json 2>/dev/null | jq -e ".panes[] | select(.pane == \"$lead\") | .role == \"lead\" and .state == \"$1\"" >/dev/null }

# 1. the lead works on after its wrap-up, and its close: `/exit` twice, then SIGTERM
python3 - "$TC_STATE/agent-status/$AGED_SIDS[1].json" <<'PY'
import json, os, sys, time
rec = sys.argv[1]
st = os.stat(rec)
with open(rec) as f:
    d = json.load(f)
d.update(state="busy", since=int(time.time()), updatedAt=int(time.time()))
with open(rec, "w") as f:
    json.dump(d, f)
os.utime(rec, (st.st_atime, st.st_mtime))
PY
check "the lead is still at work" tt_wait 15 lead_is spinner

# close_case <name> <pane> <signal it must die of>: held (remain-on-exit), the dead pane says what ended its process
close_case() {
  local name="$1" pane="$2" sig="$3" pid="$(pid_of $2)" rc t0 took
  tt set-option -p -t "$pane" remain-on-exit on
  tt pipe-pane -t "$pane" "cat >> ${(q)work}/$name.out"
  aged_touch "$TC_STATE"
  t0=$EPOCHREALTIME
  ( cd "$repo" && "$CTL" engine pane close "$pane" --project tt ) > "$work/$name.close" 2>&1; rc=$?
  took=$(( EPOCHREALTIME - t0 ))
  check "$name: engine pane close exits 0" test $rc = 0
  check "$name: pane_close, outcome killed, verified" test "$(closes $pane)" = 'killed 1'
  check "$name: its PID $pid is gone" gone $pid
  check "$name: it was asked twice with /exit first" test "$(typed "$work/$name.out" /exit)" = 2
  check "$name: and was given both close waits (took ${took%.*} s)" test $(( took >= 2 * close_s )) = 1
  check "$name: tmux holds the dead pane" tt_wait 5 dead $pane
  check "$name: ended by $sig ($(died_of $pane))" eval '[[ "${(U)$(died_of $pane)}" == ${sig} || "$(died_of $pane)" == ${signum[$sig]} ]]'
}
typeset -A signum=(TERM 15 KILL 9)
close_case lead "$lead" TERM
close_case hard "$hard" KILL
for p in $lead $hard; do tt kill-pane -t "$p"; done

# 2. a finished job whose window is still held: the engine's rule 5
export TC_AGENT_CMD="$(fake fake_term job)"; TC_AGENT_CMD="${TC_AGENT_CMD#exec }"
brief="$work/brief.md"; print -r -- "Goal: the scratch job of the rule 5 replay." > "$brief"
( cd "$repo" && ENGINE_JOB=replay:implement1:1 ENGINE_PROJECT=tt ENGINE_DIR="$TC_ENGINE_DIR" ENGINE_WORKTREE="$repo" "$CTL" engine pane start --role job --window j1 --session tt --dir "$repo" --brief "$brief" --project tt ) > "$work/start.out" 2>&1
job="$(sed -n 's/^started \(%[0-9]*\) in j1$/\1/p' "$work/start.out")"
check "the job's pane is started" test -n "$job"
check "fake claude up in the job's pane" tt_wait 15 up "$job"
jobpid="$(pid_of $job)"
tt pipe-pane -t "$job" "cat >> ${(q)work}/job.out"

# the engine, in a window of the scratch session; `exec` all the way, so the pane's PID is the engine's
engine="$(tt new-window -d -P -F '#{pane_pid}' -t '=tt:' -n eng -c "$repo" "exec ${(q)CTL} engine start --here > ${(q)work}/engine.log 2>&1")"
beats() { grep -c watchdog_beat "$TC_STATE/feed/tt.jsonl" 2>/dev/null }
beating() { aged_touch "$TC_STATE"; "$@" }
await() { local secs="$1"; shift; tt_wait $secs beating "$@" }
ticked_past() { local n="$(beats)"; (( ${n:-0} >= $1 )) }
check "the engine's watchdog ticks" await 30 ticked_past 1
# no job has ended yet, so the pane stays
before=$(beats)
check "... and ticks on past r5_close_s" await 30 ticked_past $(( before + close_s + 2 ))
check "a job's pane with no ended job is left alone" eval '[[ -z "$(closes $job)" ]] && kill -0 $jobpid'

# The job is over and its close did not take effect: the engine's close_window step says done, the window is still there
# (with the step on record the engine does not close it again). Both rows in one transaction, so no tick sees one alone.
ended=$EPOCHREALTIME
sqlite3 -cmd '.timeout 5000' "$db" "BEGIN IMMEDIATE;
INSERT INTO steps(key, kind, state, created_at, updated_at) VALUES('close_window:replay:implement1:1', 'close_window', 'done', $ended, $ended);
INSERT INTO jobs(id, kind, state, window, pane, started_at, ended_at) VALUES('replay:implement1:1', 'implement', 'done', 'j1', '$job', $ended - 60, $ended);
COMMIT;"
check "the finished job's row is written" test "$(q "SELECT pane||' '||window FROM jobs WHERE id='replay:implement1:1'")" = "$job j1"
closed() { [[ -n "$(closes $job)" ]] }
check "rule 5 closes the held window" await 40 closed
check "... pane_close, outcome killed, verified" test "$(closes $job)" = 'killed 1'
check "... its PID $jobpid is gone" tt_wait 5 gone $jobpid
check "... after /exit twice" test "$(typed "$work/job.out" /exit)" = 2
# the close's event is written when it is over: r5_close_s of age, then its two waits
at="$(q "SELECT ts FROM events WHERE kind='pane_close' AND json_extract(detail,'\$.pane')='$job'")"
check "... not before the job had ended ${close_s} s" awk -v a="$ended" -v b="$at" -v s=$(( 3 * close_s )) 'BEGIN { exit !(b != "" && b - a >= s) }'
fired="SELECT json_extract(detail,'\$.action')||' '||json_extract(detail,'\$.outcome')||' '||json_extract(detail,'\$.ok') FROM events WHERE kind='watchdog' AND json_extract(detail,'\$.rule')=5"
recorded() { [[ "$(q "$fired")" == 'close killed 1' ]] }
check "... the outcome is recorded, once" await 10 recorded
feed_row() { jq -es --arg t "watchdog rule 5 close $job" 'any(.[]; .kind == "watchdog" and .refs.rule == 5 and (.text | startswith($t)))' "$TC_STATE/feed/tt.jsonl" >/dev/null }
check "... with a watchdog row, rule 5, in the feed" await 10 feed_row
check "the teammates, with no ended job and no close, are untouched" eval '[[ -z "$(closes $mate)$(closes $mate2)" ]] && kill -0 $(pid_of $mate) && kill -0 $(pid_of $mate2)'
check "no real claude was started" test ! -e "$work/real-claude-ran"
check "the real engine dir has no tt database" test ! -e "$real_home/.local/state/agent-board/engine/tt.sqlite"

(( TT_FAILS )) && { q "SELECT kind, detail FROM events ORDER BY seq"; tail -n 20 "$work/engine.log" "$work/start.out" "$work"/*.close; }
stop_all
check "no process the test started is left (ps)" eval '[[ -n "$STARTED" ]] && ! ps -p ${(j:,:)STARTED} -o pid= | grep -q .'
tt_done
