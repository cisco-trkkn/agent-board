# tmux-ctl agent starts its window through `engine pane start`: a pane-table row and a pane_start event per worker and job,
# the same output line, and a direct launch with one warning when there is no engine. Scratch server; TC_ENGINE_DIR is
# under TT_DIR (tt_setup); TC_AGENT_CMD runs fake_claude_tui.zsh in place of claude.
source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"
unset ENGINE_JOB ENGINE_PROJECT ENGINE_DIR ENGINE_WORKTREE TC_ENGINE TC_PROJECT TC_AGENT_DRYRUN TC_TMUX_CTL   # a run inside an engine job has them
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
export TC_TMUX="$TT_BIN"
tt_setup claude
work="$TT_DIR/w"; mkdir -p "$work"
export HOME="$work/home" TC_CLAUDE_JSON="$work/claude.json"; mkdir -p "$HOME"
ln -s "${commands[zsh]}" "$TT_DIR/claude"
export TC_AGENT_CMD="${(q)TT_DIR}/claude -f ${(q)R}/tools/tests/fixtures/fake_claude_tui.zsh m1"
repo="$work/repo"; mkdir -p "$repo"; git -C "$repo" init -qb main
git -C "$repo" -c user.email=t@e -c user.name=T commit -q --allow-empty -m init
git -C "$repo" worktree add -q "$work/wt" -b wtb
brief="$work/brief.md"; print -r -- "Goal: the scratch run of agent through pane start." > "$brief"
C="$R/bin/tmux-ctl"
agent() { ( cd "$repo" && TC_SESSION=tt "$C" agent "$@" ) > "$work/out" 2> "$work/err" }
# rows <sql>: one JSON array, read-only; "[]" while there is no database
rows() {
  [[ -f "$TC_ENGINE_DIR/tt.sqlite" ]] || { print -r -- '[]'; return }
  node --no-warnings -e 'const { DatabaseSync } = require("node:sqlite");
const d = new DatabaseSync(process.argv[1], { readOnly: true });
console.log(JSON.stringify(d.prepare(process.argv[2]).all()));' "$TC_ENGINE_DIR/tt.sqlite" "$1"
}
row()    { rows "SELECT * FROM panes WHERE window = '$1'" }
starts() { rows "SELECT detail FROM events WHERE kind = 'pane_start'" | jq --arg w "$1" '[.[].detail | fromjson | select(.window == $w)] | length' }
has()    { print -r -- "$1" | jq -e "$2" >/dev/null }
has_win() { tt list-windows -t '=tt' -F '#{window_name}' | grep -qxF -- "$1" }
fake_up() { tt capture-pane -p -t "=tt:$1" 2>/dev/null | grep -q 'auto mode on' }
pane_of() { tt list-panes -t "=tt:$1" -F '#{pane_id}' }

# 1. a worker: row, one event, today's line
agent w1 --brief "$brief"; rc=$?
check "worker: exit 0"                 test $rc -eq 0
check "worker: output line unchanged"  test "$(<"$work/out")" = "started worker 'w1' in window tt:w1 (worktree .claude/worktrees/w1)"
check "worker: nothing on stderr"      test ! -s "$work/err"
check "worker: the window runs the command" tt_wait 15 fake_up w1
r="$(row w1)"
check "worker: one row, role worker"   has "$r" 'length == 1 and .[0].role == "worker" and .[0].session == "tt"'
check "worker: the row names the pane" has "$r" ".[0].pane == \"$(pane_of w1)\""
check "worker: the row has the brief"  has "$r" ".[0].brief == \"$brief\""
check "worker: one pane_start event"   test "$(starts w1)" = 1

# 2. a job: ENGINE_JOB in the environment; --dir's root in the line; a brief path relative to the caller's cwd
cp "$brief" "$repo/rel.md"
ENGINE_JOB=7 ENGINE_PROJECT=tt ENGINE_DIR="$TC_ENGINE_DIR" ENGINE_WORKTREE="$work/wt" agent j1 --dir "$work/wt" --brief rel.md; rc=$?
check "job: exit 0"                    test $rc -eq 0
check "job: output line unchanged"     test "$(<"$work/out")" = "started worker 'j1' in window tt:j1 (worktree ${work:A}/wt)"
check "job: one row, role job"         has "$(row j1)" 'length == 1 and .[0].role == "job"'
check "job: one pane_start event"      test "$(starts j1)" = 1
check "job: the launch line carries ENGINE_JOB" grep -qF 'ENGINE_JOB=7 ' "$TC_STATE/agents/tt-j1.zsh"

# 3. a task on the command line: its brief file stays readable for a later restart
task="Goal: a task given on the command line, \$HOME and \"quotes\" kept as written."
agent w2 "$task"; rc=$?
check "command-line task: exit 0"      test $rc -eq 0
bf="$(row w2 | jq -r '.[0].brief // empty')"
check "command-line task: the row's brief file holds the task" eval '[[ -n "$bf" && -r "$bf" && "$(<"$bf")" == "$task" ]]'
check "command-line task: brief file is mode 600" eval '[[ -n "$bf" && "$(mode "$bf")" == 600 ]]'

# 3b. --brief on something only this process can read (a pipe, <(...), its own stdin): the engine's _launch cannot read it
# again, so the task goes to a kept brief file
piped="Goal: a brief that only the caller of agent can read, once."
print -r -- "$piped" > "$work/piped.md"
kept() { local b="$(row "$1" | jq -r '.[0].brief // empty')"; [[ "$b" == "$TC_STATE/agents/tt-$1.brief."* && "$(<"$b")" == "$piped" ]] }
print -r -- "$piped" | agent p1 --brief /dev/stdin; rc=$?
check "piped --brief /dev/stdin: exit 0"           test $rc -eq 0
check "piped --brief /dev/stdin: the task is kept" kept p1
agent p2 --brief <(print -r -- "$piped"); rc=$?
check "--brief <(...): exit 0"                     test $rc -eq 0
check "--brief <(...): the task is kept"           kept p2
agent p3 --brief /dev/stdin < "$work/piped.md"; rc=$?
check "redirected --brief /dev/stdin: exit 0"      test $rc -eq 0
check "redirected --brief /dev/stdin: the task is kept" kept p3
left=($TC_STATE/agents/tt-p1.brief.*(N))
print -r -- "$piped" | agent p1 --brief /dev/stdin; rc=$?
check "refused piped brief: exit 2"                test $rc -eq 2
check "refused piped brief: no brief file left behind" test "$(print -rl -- $TC_STATE/agents/tt-p1.brief.*(N))" = "${(F)left}"
agent p1 --brief "$work/piped.md"; rc=$?
check "refused --brief file: the caller's file is kept" eval '(( rc == 2 )) && [[ -s "$work/piped.md" ]]'

# 4. --trust: the trust line still reaches stdout
agent w3 --trust --brief "$brief"; rc=$?
check "--trust: exit 0"                test $rc -eq 0
check "--trust: the trust line is on stdout" grep -qxF "trusted ${repo:A}" "$work/out"
check "--trust: registered"            test "$(starts w3)" = 1

# 5. a refusal: the engine's line under tmux-ctl's prefix, exit 2
agent w1 --brief "$brief"; rc=$?
check "existing window: exit 2"        test $rc -eq 2
check "existing window: one tmux-ctl: line" test "$(<"$work/err")" = "tmux-ctl: window 'w1' already exists"
check "existing window: no started line" test ! -s "$work/out"
check "existing window: no second event" test "$(starts w1)" = 1
left=($TC_STATE/agents/tt-w2.brief.*(N))
agent w2 "$task"; rc=$?
check "refused command-line task: exit 2"      test $rc -eq 2
check "refused command-line task: no brief file left behind" test "$(print -rl -- $TC_STATE/agents/tt-w2.brief.*(N))" = "${(F)left}"

# 6. TC_ENGINE=0: launched directly, one warning, nothing registered
TC_ENGINE=0 agent d1 --brief "$brief"; rc=$?
check "TC_ENGINE=0: exit 0"            test $rc -eq 0
check "TC_ENGINE=0: the window exists" has_win d1
check "TC_ENGINE=0: output line"       test "$(<"$work/out")" = "started worker 'd1' in window tt:d1 (worktree .claude/worktrees/d1)"
check "TC_ENGINE=0: the warning line"  test "$(<"$work/err")" = "tmux-ctl: engine not running: pane not registered"
check "TC_ENGINE=0: no row"            has "$(row d1)" 'length == 0'

# 7. no node on PATH: the same
if [[ -x /usr/bin/node || -x /bin/node ]]; then
  print -r -- "skip - no node on PATH (node is in /usr/bin here)"
else
  PATH=/usr/bin:/bin agent d2 --brief "$brief"; rc=$?
  check "no node: exit 0"              test $rc -eq 0
  check "no node: the window exists"   has_win d2
  check "no node: the warning line"    test "$(<"$work/err")" = "tmux-ctl: engine not running: pane not registered"
  check "no node: no row"              has "$(row d2)" 'length == 0'
fi

# 8. the dry run starts nothing and records nothing
TC_AGENT_DRYRUN=1 agent y1 --brief "$brief"; rc=$?
check "dry run: exit 0, DRYRUN line"   eval '(( rc == 0 )) && grep -q "^DRYRUN line:" "$work/out"'
check "dry run: no window, no row"     eval '! has_win y1 && has "$(row y1)" "length == 0"'

# ---- leads: bin/dev, `project start` and restore start theirs through `engine pane start --role lead`, each from
# outside tmux (TMUX unset, the server named by its socket). TC_LEAD_CMD runs the fake in place of claude-orchestrator.
# A `claude` that only leaves a mark is first on the scratch server's PATH: a launcher that still typed
# claude-orchestrator into a pane would run it, never the real claude.
mkdir -p "$work/stubbin"
print -r -- "#!/bin/sh
echo \"\$*\" >> ${(q)work}/real-claude-ran" > "$work/stubbin/claude"; chmod +x "$work/stubbin/claude"
# a pane started by a command-line tmux client gets that client's PATH, not the server's: the stub goes first on both
export PATH="$work/stubbin:$PATH"
tt set-environment -g PATH "$PATH"
export TC_LEAD_CMD="${(q)TT_DIR}/claude -f ${(q)R}/tools/tests/fixtures/fake_claude_tui.zsh lead1"
export TC_LAYOUT=/usr/bin/true
# prows <project> <sql>: as rows, for another project's database
prows() {
  [[ -f "$TC_ENGINE_DIR/$1.sqlite" ]] || { print -r -- '[]'; return }
  node --no-warnings -e 'const { DatabaseSync } = require("node:sqlite");
const d = new DatabaseSync(process.argv[1], { readOnly: true });
console.log(JSON.stringify(d.prepare(process.argv[2]).all()));' "$TC_ENGINE_DIR/$1.sqlite" "$2"
}
lrow()    { prows "$1" "SELECT * FROM panes WHERE window = 'claude'" }   # the lead's row(s) of project $1
lstarts() { prows "$1" "SELECT detail FROM events WHERE kind = 'pane_start'" | jq '[.[].detail | fromjson | select(.window == "claude")] | length' }
lpane()   { tt list-panes -t "=${1}:claude" -F '#{pane_id}' }
lead_up() { tt capture-pane -p -t "=${1}:claude" 2>/dev/null | grep -q 'auto mode on' }
dev() { ( DEV_NO_ATTACH=1 "$R/bin/dev" "$@" ) > "$work/out" 2> "$work/err" }
mkrepo() { mkdir -p "$1"; git -C "$1" init -qb main; git -C "$1" -c user.email=t@e -c user.name=T commit -q --allow-empty -m init }

# 9. bin/dev: a new session's lead has a row and one pane_start; a reattach starts nothing
mkrepo "$work/devp"
dev "$work/devp"; rc=$?
check "dev: exit 0"                    test $rc -eq 0
check "dev: the ready line"            test "$(<"$work/out")" = "session 'devp' ready"
check "dev: nothing on stderr"         test ! -s "$work/err"
check "dev: the claude pane runs the lead" tt_wait 15 lead_up devp
r="$(lrow devp)"
check "dev: one row, role lead"        has "$r" 'length == 1 and .[0].role == "lead" and .[0].session == "devp"'
check "dev: the row names the claude pane" has "$r" ".[0].pane == \"$(lpane devp)\""
check "dev: the row's worktree is the session root" has "$r" ".[0].worktree == \"$work/devp\""
check "dev: no brief, no session id"   has "$r" '.[0].brief == null and .[0].session_id == null'
check "dev: one pane_start event"      test "$(lstarts devp)" = 1
check "dev: the lead starts in the session root" test "$(tt display -p -t '=devp:claude' '#{pane_current_path}')" = "$work/devp"
check "dev: the launch line has the lead marker" grep -qF ' AGENT_BOARD_LEAD=1 ' "$TC_STATE/agents/devp-claude.zsh"
p0="$(lpane devp)"
dev "$work/devp"; rc=$?
check "dev again: exit 0"              test $rc -eq 0
check "dev again: no second pane_start" test "$(lstarts devp)" = 1
check "dev again: the same pane, still the lead" eval '[[ "$(lpane devp)" == "$p0" ]] && lead_up devp'

# 9b. DEV_NO_LEAD: a session and no lead
mkrepo "$work/devn"
DEV_NO_LEAD=1 dev "$work/devn"; rc=$?
check "DEV_NO_LEAD: exit 0, session"   eval '(( rc == 0 )) && tt has-session -t "=devn"'
check "DEV_NO_LEAD: no row, no event"  eval 'has "$(lrow devn)" "length == 0" && [[ "$(lstarts devn)" == 0 ]]'
check "DEV_NO_LEAD: the pane is at a shell" tt_wait 5 tt_pane_is '=devn:claude' zsh

# 9c. TC_ENGINE=0: the lead is launched all the same (through _launch alone), nothing registered
mkrepo "$work/devq"
TC_ENGINE=0 dev "$work/devq"; rc=$?
check "TC_ENGINE=0: exit 0"            test $rc -eq 0
check "TC_ENGINE=0: the lead runs"     tt_wait 15 lead_up devq
check "TC_ENGINE=0: no row"            has "$(lrow devq)" 'length == 0'
check "TC_ENGINE=0: nothing on stderr" test ! -s "$work/err"

# 9d. no node on PATH: the same
if [[ -x /usr/bin/node || -x /bin/node ]]; then
  print -r -- "skip - dev with no node on PATH (node is in /usr/bin here)"
else
  mkrepo "$work/devr"
  PATH=/usr/bin:/bin dev "$work/devr"; rc=$?
  check "dev, no node: exit 0"         test $rc -eq 0
  check "dev, no node: the lead runs"  tt_wait 15 lead_up devr
  check "dev, no node: no row"         has "$(lrow devr)" 'length == 0'
fi

# 9e. the engine's CLI fails (its state dir cannot be made): the lead is launched all the same, with one line saying so
mkrepo "$work/devs"; : > "$work/notadir"
TC_ENGINE_DIR="$work/notadir/eng" dev "$work/devs"; rc=$?
check "engine CLI fails: exit 0"       test $rc -eq 0
check "engine CLI fails: the lead runs" tt_wait 15 lead_up devs
check "engine CLI fails: one line on stderr" eval '[[ "$(wc -l < "$work/err" | tr -d " ")" == 1 && "$(<"$work/err")" == "dev: lead not registered with the engine: "* ]]'

# 9f. _launch outside tmux acts only on the session the engine names: with none it refuses and starts nothing
out="$(env -u TMUX -u TMUX_PANE -u TC_SESSION TMUX_DASH_TMUX_ARGS="-S ${TMUX%%,*}" "$C" _launch --role lead 2>&1)"; rc=$?
check "_launch outside tmux, no session named: exit 2" test $rc -eq 2
check "_launch outside tmux, no session named: says so" test "$out" = "tmux-ctl: _launch: no tmux session '' (the engine names it in TC_SESSION)"
check "_launch outside tmux, no session named: the tt window is untouched" tt_pane_is '=tt:claude' zsh

# 9g. a session rooted in a linked worktree: its lead starts in that worktree, where dev used to type it, and not in the
# main checkout (_launch's own choice for a lead without --dir, which is right for a relay and wrong for a new session)
lcwd() { tt display -p -t "=${1}:claude" '#{pane_current_path}' }
git -C "$work/devp" worktree add -q "$work/devw" -b devwb
dev "$work/devw"; rc=$?
check "worktree session: exit 0, nothing on stderr" eval '(( rc == 0 )) && [[ ! -s "$work/err" ]]'
check "worktree session: the lead runs"   tt_wait 15 lead_up devw
check "worktree session: the row's worktree is the session root" has "$(lrow devw)" "length == 1 and .[0].role == \"lead\" and .[0].worktree == \"$work/devw\""
check "worktree session: the lead starts in the worktree" test "$(lcwd devw)" = "$work/devw"
check "worktree session: the launch line goes to the worktree" grep -qF "cd -- $work/devw && " "$TC_STATE/agents/devw-claude.zsh"
# the same with no engine to record it
git -C "$work/devp" worktree add -q "$work/devx" -b devxb
TC_ENGINE=0 dev "$work/devx"; rc=$?
check "worktree session, TC_ENGINE=0: the lead runs" eval '(( rc == 0 )) && tt_wait 15 lead_up devx'
check "worktree session, TC_ENGINE=0: the lead starts in the worktree" test "$(lcwd devx)" = "$work/devx"

# 10. tmux-ctl project start: the lead's first message is the greeting, kept as its brief
greet() { print -r -- "New project $1, set up from Discord. Post exactly \"hello from $1\" in Discord channel $2 with the reply tool, then wait for the user." }
mkrepo "$HOME/pj1"
mkdir -p "$TC_STATE/discord/pj1"; print -r -- '{"channel": "4242", "user": "U1"}' > "$TC_STATE/discord/pj1/bridge.json"
env -u TMUX -u TMUX_PANE "$C" project start pj1 > "$work/out" 2> "$work/err"; rc=$?
check "project start: exit 0"          test $rc -eq 0
check "project start: says started"    test "$(<"$work/out")" = "project: started pj1"
check "project start: nothing on stderr" test ! -s "$work/err"
check "project start: the claude pane runs the lead" tt_wait 15 lead_up pj1
r="$(lrow pj1)"
check "project start: one row, role lead" has "$r" 'length == 1 and .[0].role == "lead" and .[0].session == "pj1"'
check "project start: the row names the claude pane" has "$r" ".[0].pane == \"$(lpane pj1)\""
check "project start: one pane_start event" test "$(lstarts pj1)" = 1
bf="$(print -r -- "$r" | jq -r '.[0].brief // empty')"
check "project start: the row's brief holds the greeting" eval '[[ -n "$bf" && "$(<"$bf")" == "$(greet pj1 4242)" ]]'
# what _launch makes of that brief without the seam: the greeting is claude-orchestrator's first message
dry="$(env -u TMUX -u TMUX_PANE -u TC_LEAD_CMD TMUX_DASH_TMUX_ARGS="-S ${TMUX%%,*}" TC_SESSION=pj1 TC_AGENT_DRYRUN=1 "$C" _launch --role lead --brief "$bf" 2>&1)"
check "project start: the brief is the lead's first message" eval '[[ "$dry" == *"DRYRUN task: $(greet pj1 4242)"* && "$dry" == *"/bin/claude-orchestrator "* ]]'
# without a channel: a plain lead, no first message
mkrepo "$HOME/pj2"
env -u TMUX -u TMUX_PANE "$C" project start pj2 > "$work/out" 2> "$work/err"; rc=$?
check "project start, no channel: exit 0" test $rc -eq 0
check "project start, no channel: the lead runs" tt_wait 15 lead_up pj2
check "project start, no channel: a lead row without a brief" has "$(lrow pj2)" 'length == 1 and .[0].role == "lead" and .[0].brief == null'
# --dir with a linked worktree: the lead starts there
git -C "$HOME/pj1" worktree add -q "$work/pj3" -b pj3b
env -u TMUX -u TMUX_PANE "$C" project start pj3 --dir "$work/pj3" > "$work/out" 2> "$work/err"; rc=$?
check "project start --dir <worktree>: exit 0" test $rc -eq 0
check "project start --dir <worktree>: the lead runs" tt_wait 15 lead_up pj3
check "project start --dir <worktree>: the lead starts in the worktree" eval '[[ "$(lcwd pj3)" == "$work/pj3" ]] && has "$(lrow pj3)" ".[0].worktree == \"$work/pj3\""'

# 11. restore: the lead start board/restore.py builds, run for real (default_cfg: this checkout's tmux-ctl, the scratch server)
# rlead <session> <path> <sid>: restore._start_lead for a session dev opened without a lead; prints RESUME_PROMPT
rlead() {
  env -u TMUX -u TMUX_PANE python3 - "$R/board" "$work/restore" "$1" "$2" "$3" > "$work/out" 2> "$work/err" <<'PY'
import sys
sys.path.insert(0, sys.argv[1])
import restore
fails = []
restore._start_lead(sys.argv[2], restore.default_cfg(), sys.argv[3], sys.argv[4], sys.argv[3], {"session_id": sys.argv[5], "model": "opus", "discord": False}, fails)
print(restore.RESUME_PROMPT)
sys.exit(1 if fails else 0)
PY
}
mkrepo "$work/rsp"
DEV_NO_LEAD=1 dev "$work/rsp"
sid="0a1b2c3d-1111-2222-3333-444455556666"
rlead rsp "$work/rsp" "$sid"; rc=$?
check "restore: the lead start succeeds" test $rc -eq 0
check "restore: the claude pane runs the lead" tt_wait 15 lead_up rsp
r="$(lrow rsp)"
check "restore: one row, role lead, the resumed session" has "$r" "length == 1 and .[0].role == \"lead\" and .[0].session == \"rsp\" and .[0].session_id == \"$sid\""
check "restore: one pane_start event, with the resume" test "$(prows rsp "SELECT detail FROM events WHERE kind = 'pane_start'" | jq --arg s "$sid" '[.[].detail | fromjson | select(.window == "claude" and .resume == $s)] | length')" = 1
bf="$(print -r -- "$r" | jq -r '.[0].brief // empty')"
check "restore: the row's brief holds RESUME_PROMPT" eval '[[ -n "$bf" && -n "$(<"$work/out")" && "$(<"$bf")" == "$(<"$work/out")" ]]'
check "restore: the step is logged ok" grep -q 'rsp: lead start ok$' "$work/restore/restore.log"
# a lead that ran in a linked worktree is resumed there: claude finds a session by the folder it ran in
git -C "$work/rsp" worktree add -q "$work/rsw" -b rswb
DEV_NO_LEAD=1 dev "$work/rsw"
rlead rsw "$work/rsw" "$sid"; rc=$?
check "restore, worktree session: the lead start succeeds" test $rc -eq 0
check "restore, worktree session: the lead runs" tt_wait 15 lead_up rsw
check "restore, worktree session: the lead starts in the worktree" eval '[[ "$(lcwd rsw)" == "$work/rsw" ]] && has "$(lrow rsw)" ".[0].worktree == \"$work/rsw\" and .[0].session_id == \"$sid\""'
check "restore, worktree session: the launch line resumes in the worktree" grep -qF "cd -- $work/rsw && " "$TC_STATE/agents/rsw-claude.zsh"

# 12. a tmux server keeps the environment of the process that started it, and every pane takes it. When dev starts the
# server, none of dev's own switches may stay in it: restore opens its sessions with DEV_NO_LEAD=1 and `project start`
# with DEV_LEAD_BRIEF, and a dev typed later in a pane of that server would start no lead, or one with that greeting.
# Server B: a second scratch server that dev itself starts (-f /dev/null; its socket is in TT_DIR, which tt_teardown
# clears), with every switch bin/dev reads set.
B_SOCK="$TT_DIR/b.sock"
B() { "$TT_BIN" -S "$B_SOCK" "$@" }
trap 'B kill-server 2>/dev/null; tt_teardown' EXIT INT TERM
blead_up() { B capture-pane -p -t "=${1}:claude" 2>/dev/null | grep -q 'auto mode on' }
mkrepo "$work/lk1"; mkrepo "$work/lk2"
print -r -- "a greeting meant for lk1 alone" > "$work/lk1-greeting.md"
switches=(${(u)${(f)"$(grep -oE 'DEV_[A-Z_]+' "$R/bin/dev")"}})   # every DEV_ name bin/dev mentions
check "bin/dev reads the switches this case knows" test "${(j: :)${(@o)switches}}" = "DEV_CLAUDE_CMD DEV_CLIENT DEV_LEAD_BRIEF DEV_NO_ATTACH DEV_NO_ENGINE DEV_NO_LEAD"
# as restore runs it (DEV_NO_LEAD: nothing is started or typed), with the others set too
( unset TMUX TMUX_PANE
  for v in $switches; do export "$v=1"; done
  TMUX_DASH_TMUX_ARGS="-S ${(q)B_SOCK} -f /dev/null" DEV_LEAD_BRIEF="$work/lk1-greeting.md" "$R/bin/dev" "$work/lk1" ) > "$work/out" 2> "$work/err"; rc=$?
check "dev starts the server: exit 0, the session is on it" eval '(( rc == 0 )) && B has-session -t "=lk1"'
genv="$(B show-environment -g)"
check "dev starts the server: its environment is readable" eval '[[ "$genv" == *"TC_STATE=$TC_STATE"* ]]'
for v in $switches; do
  check "dev starts the server: no $v in its environment" eval '! grep -q "^$v=" <<< "$genv"'
done
# typed in a pane of that server, as a user or a lead there would: the new session gets its lead, without lk1's greeting
B send-keys -t '=lk1:claude' "DEV_NO_ATTACH=1 DEV_NO_ENGINE=1 ${(q)R}/bin/dev ${(q)work}/lk2" Enter
check "a later dev on that server: the session gets its lead" tt_wait 20 blead_up lk2
check "a later dev on that server: a lead row, no greeting" has "$(lrow lk2)" 'length == 1 and .[0].role == "lead" and .[0].brief == null'

check "no launcher reached the real claude" test ! -e "$work/real-claude-ran"
tt_done
