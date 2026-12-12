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
tt_done
