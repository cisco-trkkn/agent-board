source "${0:A:h}/lib.zsh"
# tmux-ctl project new|start (spec 2026-11-23-new-project-remote §2 tmux-ctl). Scratch tmux server (lib.zsh, -f /dev/null);
# HOME and TC_STATE are temp; the lead is a stub (TC_LEAD_CMD, the seam of `tmux-ctl _launch`) that prints a mark; the dev
# layout is off. The lead starts through `engine pane start --role lead`: its first message is the brief its pane-table row names.
C="${TC_CTL:-$TT_REPO/bin/tmux-ctl}"
tt_setup claude
H="$TT_DIR/home"; mkdir -p "$H"
export HOME="$H" TC_LAYOUT=/usr/bin/true GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
print -r -- '#!/bin/sh
echo "LEAD-STUB $*"' > "$TT_DIR/lead"; chmod +x "$TT_DIR/lead"
export TC_LEAD_CMD="${(q)TT_DIR}/lead"
# a `claude` that only leaves a mark, first on the scratch server's PATH: a start that still typed claude-orchestrator
# into the pane would run it, never the real claude
mkdir -p "$TT_DIR/stubbin"
print -r -- "#!/bin/sh
echo \"\$*\" >> ${(q)TT_DIR}/real-claude-ran" > "$TT_DIR/stubbin/claude"; chmod +x "$TT_DIR/stubbin/claude"
# a pane started by a command-line tmux client gets that client's PATH, not the server's: the stub goes first on both
export PATH="$TT_DIR/stubbin:$PATH"
tt set-environment -g PATH "$PATH"
N=0
run() { (( N++ )); "$@" > "$TT_DIR/out.$N" 2>&1; rc=$?; out="$(<$TT_DIR/out.$N)" }
# lead_brief <project>: the brief of the lead's pane-table row (the engine's database of that project); empty when it has none
lead_brief() {
  [[ -f "$TC_ENGINE_DIR/$1.sqlite" ]] || return 1
  node --no-warnings -e 'const { DatabaseSync } = require("node:sqlite");
const d = new DatabaseSync(process.argv[1], { readOnly: true });
const r = d.prepare("SELECT role, brief FROM panes WHERE window = ?").all("claude");
if (r.length !== 1 || r[0].role !== "lead") process.exit(1);
console.log(r[0].brief || "");' "$TC_ENGINE_DIR/$1.sqlite"
}
greet() { print -r -- "New project $1, set up from Discord. Post exactly \"hello from $1\" in Discord channel $2 with the reply tool, then wait for the user." }
stub_ran() { tt capture-pane -p -t "=${1}:claude" 2>/dev/null | grep -q 'LEAD-STUB' }

# --- new --init
run $C project new np1 --init
check "init: exit 0"                     test $rc = 0
check "init: prints the folder"          test "$out" = "$H/np1"
check "init: a git repo on main"         test "$(git -C $H/np1 symbolic-ref --short HEAD 2>/dev/null)" = main
run $C project new np1 --init
check "init again (fresh .git, no commit): exit 0" test $rc = 0
git -C $H/np1 commit -q --allow-empty -m c
run $C project new np1 --init
check "init over a repo with a commit: exit 1"  test $rc = 1
check "init over a repo: says exists"           test "$out" = "project: $H/np1 exists"
mkdir -p $H/full; : > $H/full/f
run $C project new full --init
check "init over a non-empty folder: exit 1"    test $rc = 1

# --- new --clone (a local bare repo)
git init -q --bare -b main "$TT_DIR/src.git"
git clone -q "$TT_DIR/src.git" "$TT_DIR/w" 2>/dev/null; git -C "$TT_DIR/w" commit -q --allow-empty -m first; git -C "$TT_DIR/w" push -q origin main 2>/dev/null
run $C project new np2 --clone "$TT_DIR/src.git"
check "clone: exit 0"                    test $rc = 0
check "clone: prints the folder"         test "$out" = "$H/np2"
check "clone: has the commit"            test "$(git -C $H/np2 log -1 --format=%s)" = first
run $C project new np3 --clone "$TT_DIR/nope.git"
check "clone failure: exit 1"            test $rc = 1
check "clone failure: git's last stderr line" test "${out#project: clone failed: fatal: }" != "$out"
check "clone failure: no folder left"    test ! -e $H/np3
run $C project new np2 --clone "$TT_DIR/src.git"
check "clone into an existing folder: exit 1" test $rc = 1
mkdir -p $H/.np7.cloning; : > $H/.np7.cloning/leftover
run $C project new np7 --clone "$TT_DIR/src.git"
check "clone over its own leftovers: exit 0"  test $rc = 0
check "clone over its own leftovers: cloned"  test "$(git -C $H/np7 log -1 --format=%s)" = first
check "clone: no temp folder left"            test ! -e $H/.np7.cloning

# --- new --dir
git init -q -b main $H/np4
run $C project new np4 --dir $H/np4
check "dir: exit 0"                      test $rc = 0
check "dir: prints the folder"           test "$out" = "$H/np4"
mkdir -p $H/plain
run $C project new plain --dir $H/plain
check "dir not a work tree: exit 1"      test $rc = 1
check "dir not a work tree: says so"     test "$out" = "project: $H/plain is not a git work tree"
mkdir -p $H/np4/sub
run $C project new sub --dir $H/np4/sub
check "dir inside a repo: exit 1"        test $rc = 1
run $C project new other --dir $H/np4
check "dir with another name: exit 1"    test $rc = 1
run $C project new np5 --dir $H/missing
check "dir missing: exit 1"              test $rc = 1

# --- refusals
run $C project new 'bad.name' --init
check "name with a dot: exit 2"          test $rc = 2
run $C project new '-x' --init
check "name starting with '-': exit 2"   test $rc = 2
run $C project new np6
check "no source: exit 2"                test $rc = 2
run $C project new np6 --init --clone x
check "two sources: exit 2"              test $rc = 2
run $C project new tt --init
check "existing tmux session: exit 1"    test $rc = 1
check "existing tmux session: says so"   test "$out" = "project: tmux session tt exists"
check "existing tmux session: no folder" test ! -e $H/tt

# --- start
mkdir -p "$TC_STATE/discord/np1"; print -r -- '{"channel": "4242", "user": "U1"}' > "$TC_STATE/discord/np1/bridge.json"
run env -u TMUX -u TMUX_PANE $C project start np1
check "start: exit 0"                    test $rc = 0
check "start: says started"              test "$out" = "project: started np1"
check "start: session exists"            tt has-session -t '=np1'
check "start: session runs in the folder" test "$(tt display -p -t '=np1:claude' '#{pane_current_path}')" = "$H/np1"
check "start: the lead runs in the claude pane" tt_wait 15 stub_ran np1
bf="$(lead_brief np1)"
check "start: the lead's row names a brief" test -n "$bf"
check "start: the lead got the hello prompt with the channel" eval '[[ -n "$bf" && "$(<"$bf")" == "$(greet np1 4242)" ]]'
run env -u TMUX -u TMUX_PANE $C project start np1
check "start again: exit 0, no second session" test "$rc $out" = "0 project: np1 already running"
run $C project start np2
check "start without a channel: exit 0"  test $rc = 0
check "start without a channel: the lead runs" tt_wait 15 stub_ran np2
check "start without a channel: plain lead, no prompt" eval 'bf="$(lead_brief np2)" && [[ -z "$bf" ]]'
# the engine desk on (TC_DESK not 0 and a home channel): a resident lead keeps the Discord plugin, so the same hello prompt
mkdir -p $H/np8; git -C $H/np8 init -q -b main; mkdir -p "$TC_STATE/discord/np8"; print -r -- '{"channel": "4343", "user": "U1"}' > "$TC_STATE/discord/np8/bridge.json"
run env -u TMUX -u TMUX_PANE TC_DESK=1 $C project start np8
check "start, desk on: exit 0"           test $rc = 0
check "start, desk on: the lead runs"    tt_wait 15 stub_ran np8
bf="$(lead_brief np8)"
check "start, desk on: the hello is posted with the reply tool" eval '[[ -n "$bf" && "$(<"$bf")" == "$(greet np8 4343)" ]]'
check "start, desk on: no bridge send"   eval '[[ -n "$bf" ]] && ! grep -qF "discord send" "$bf"'

run $C project start np4 --dir $H/np4
check "start --dir: exit 0"              test $rc = 0
run $C project start ghost
check "start without a folder: exit 1"   test $rc = 1

# --- help
h="$($C help)"
check "help: project line"               test -n "$(print -r -- "$h" | grep -F 'tmux-ctl project new <name> --init|--clone <url>|--dir <path> | start <name> [--dir <path>]')"
check "help: ends at the header's last line" test "$(print -r -- "$h" | tail -1)" = "  tmux-ctl metrics <sub> …                run-log metrics (board/metrics.py)"
check "no start reached the real claude" test ! -e "$TT_DIR/real-claude-ran"
tt_done
