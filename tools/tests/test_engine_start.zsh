#!/bin/zsh
# tmux-ctl engine start: one engine in a window `engine` of <project>-bg, through a stub `node` first on PATH
# (scratch tmux server, nothing real is started). Exit codes: 1 preflight said no work, 2 refused (TC_ENGINE=0, usage),
# 4 an engine already runs (the window exists, or the preflight found the lock held).
source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"
tt_setup
work="$(mktemp -d)"; work="${work:A}"; trap 'rm -rf "$work"; tt_teardown' EXIT INT TERM
repo="$work/repo"; mkdir -p "$repo" "$work/bin" "$work/eng"; git -C "$repo" init -q
git -C "$repo" -c user.email=t@e -c user.name=T commit -q --allow-empty -m init
nodelog="$work/node.log"
# the stub: logs its argv and the two variables; `--preflight` exits by the code in pre_rc (default 0) with a reason line
cat > "$work/bin/node" <<STUB
#!/bin/sh
echo "ARGV \$*" >> "$nodelog"
for a in "\$@"; do echo "ARG [\$a]" >> "$nodelog"; done
echo "ENV TC_PROJECT=\$TC_PROJECT TC_SESSION=\$TC_SESSION TC_ENGINE_DIR=\$TC_ENGINE_DIR" >> "$nodelog"
echo "LEAD \${AGENT_BOARD_LEAD-unset}" >> "$nodelog"
echo "CWD \$(pwd -P)" >> "$nodelog"
case "\$*" in
  *--preflight*) [ -f "$work/pre_stopped" ] && case "\$*" in *--keepalive*) echo "engine: start: stopped by the user: the keep-alive leaves it" >&2; exit 0 ;; esac
    echo "DESK preflight \${TC_DESK-unset}" >> "$nodelog"; rc=\$(cat "$work/pre_rc" 2>/dev/null || echo 0); [ "\$rc" = 0 ] || echo "nothing to do: stub reason"; exit "\$rc" ;;
  *) echo "DESK run \${TC_DESK-unset}" >> "$nodelog"; [ -f "$work/die_now" ] && { echo "engine died: stub"; exit 3; }; echo "engine output line"; sleep 30 ;;
esac
STUB
chmod +x "$work/bin/node"
export PATH="$work/bin:$PATH" TC_ENGINE_DIR="$work/eng"
ctl="$R/bin/tmux-ctl"
run() { ( cd "$repo" && env -u AGENT_BOARD_LEAD "$ctl" "$@" ) }
wins() { tt list-windows -t "=$1:" -F '#{window_name}' 2>/dev/null; }
nwin() { local n; n="$(tt list-windows -t "=$1:" 2>/dev/null | wc -l)"; print -r -- "${n// /}"; }
has_engine_win() { wins "$1" | grep -qx engine }
log_has() { grep -qF -- "$1" "$nodelog" 2>/dev/null }

# preflight says no work (exit 1): no window, no bg session, rc 1 with the engine's reason line
print -r -- 1 > "$work/pre_rc"
out="$(run engine start 2>&1)"; rc=$?
check "preflight 1: returns 1" test $rc -eq 1
check "preflight 1: the reason line is passed on" grep -q 'stub reason' <<< "$out"
check "preflight 1: no -bg session, so no engine window" test -z "$(tt list-sessions -F '#{session_name}' | grep -x tt-bg)"
print "  (looked at $(tt list-sessions | wc -l | tr -d ' ') sessions)"
check "preflight 1: stub never ran --here" test -z "$(grep -- '--here' "$nodelog")"

# TC_ENGINE=0: refused, node never runs
: > "$nodelog"
out="$(TC_ENGINE=0 run engine start 2>&1)"; rc=$?
check "TC_ENGINE=0: returns 2" test $rc -eq 2
check "TC_ENGINE=0: says so" grep -q 'engine start: TC_ENGINE=0' <<< "$out"
check "TC_ENGINE=0: no node ran" test ! -s "$nodelog"
check "TC_ENGINE=0: no -bg session" test -z "$(tt list-sessions -F '#{session_name}' | grep -x tt-bg)"

# a preflight that finds the lock held (exit 4) makes the wrapper exit 4 too
print -r -- 4 > "$work/pre_rc"
run engine start >/dev/null 2>&1; rc=$?
check "preflight 4: returns 4" test $rc -eq 4

# --keepalive after a user stop: the preflight exits 0 with its line, and nothing starts
print -r -- 0 > "$work/pre_rc"; : > "$work/pre_stopped"; : > "$nodelog"
out="$(run engine start --keepalive 2>&1)"; rc=$?
check "keepalive after stop: returns 0" test $rc -eq 0
check "keepalive after stop: prints the line" grep -qF 'stopped by the user: the keep-alive leaves it' <<< "$out"
check "keepalive after stop: no engine window" test -z "$(tt list-sessions -F '#{session_name}' | grep -x tt-bg)"
check "keepalive after stop: stub never ran --here" test -z "$(grep -- '--here' "$nodelog")"
rm -f "$work/pre_stopped"

# work to do: the window appears
print -r -- 0 > "$work/pre_rc"; : > "$nodelog"
out="$(run engine start --backend fake 2>&1)"; rc=$?
check "start: returns 0" test $rc -eq 0
print -r -- "  (start printed: $out)"
check "start: prints where it started" test "$out" = "engine started in tt-bg:engine"
check "start: window engine in tt-bg" has_engine_win tt-bg
tt_wait 5 log_has "engine.js start --here --backend fake"
check "start: node ran start --here with the engine flags" log_has "engine.js start --here --backend fake"
check "start: the preflight ran first, with the same flags" log_has "engine.js start --preflight --backend fake"
check "start: TC_PROJECT and TC_SESSION in the engine's environment" log_has "ENV TC_PROJECT=tt TC_SESSION=tt TC_ENGINE_DIR=$work/eng"
check "start: output also appended to <engine dir>/<project>.log" tt_wait 5 grep -q 'engine output line' "$work/eng/tt.log"
check "start: the shells window of the bg session is untouched" wins tt-bg | grep -qx shell
print "  (tt-bg has $(nwin tt-bg) windows)"

# a second start while the window exists
run engine start >/dev/null 2>"$work/err"; rc=$?
check "second start: returns 4 (an engine already runs)" test $rc -eq 4
check "second start: names the window" grep -q 'window engine already exists in tt-bg' "$work/err"
check "second start: still one engine window" test "$(wins tt-bg | grep -cx engine)" -eq 1

# --session with TMUX unset (the restore job's launchd run), for another project on the same server
tt new-session -d -s pj -c "$repo" -x 200 -y 50
: > "$nodelog"
out="$(cd "$repo" && env -u TMUX -u TMUX_PANE -u TC_SESSION -u AGENT_BOARD_LEAD "$ctl" engine start --session pj 2>&1)"; rc=$?
check "--session without TMUX: returns 0" test $rc -eq 0
check "--session without TMUX: engine window in pj-bg" has_engine_win pj-bg
tt_wait 5 log_has "ENV TC_PROJECT=pj TC_SESSION=pj"
check "--session without TMUX: environment carries the named session" log_has "ENV TC_PROJECT=pj TC_SESSION=pj"
out="$(cd "$repo" && env -u TMUX -u TMUX_PANE -u TC_SESSION -u AGENT_BOARD_LEAD "$ctl" engine start 2>&1)"; rc=$?
check "no TMUX and no --session: usage, returns 2" test $rc -eq 2
check "no TMUX and no --session: the usage line" grep -q 'usage: tmux-ctl engine start --session' <<< "$out"

# every other subcommand and `start --here` go to node as before
: > "$nodelog"
run engine status --project x >/dev/null 2>&1
check "engine status: passed to node as is" log_has "engine.js status --project x"
: > "$nodelog"
run engine start --here --backend fake >/dev/null 2>&1
check "engine start --here: passed to node, no preflight, no window made" test "$(grep -c -- '--preflight' "$nodelog")" -eq 0 -a "$(grep -c 'engine.js start --here --backend fake' "$nodelog")" -eq 1


# a flag value with a space and a quote reaches node as one argument, in the preflight and in the window
: > "$nodelog"
tt kill-window -t '=tt-bg:engine'
odd="$work/a b/it's.json"
run engine start --script "$odd" >/dev/null 2>&1
tt_wait 5 log_has "engine.js start --here --script"
check "quoting: preflight got the odd value as one argument" test "$(grep -cxF "ARG [$odd]" "$nodelog")" -ge 1
tt_wait 5 test "$(grep -cxF "ARG [$odd]" "$nodelog")" -ge 2
check "quoting: the window's node got it as one argument too" test "$(grep -cxF "ARG [$odd]" "$nodelog")" -eq 2

# called from a window of <project>-bg: TC_SESSION is the main session, not tt-bg
tt kill-window -t '=tt-bg:engine'
: > "$nodelog"
bgpane="$(tt display -p -t '=tt-bg:shell' '#{pane_id}')"
( cd "$repo" && env -u AGENT_BOARD_LEAD TMUX_PANE="$bgpane" "$ctl" engine start ) >/dev/null 2>&1; rc=$?
check "from a -bg pane: returns 0" test $rc -eq 0
tt_wait 5 log_has "ENV TC_PROJECT=tt TC_SESSION=tt "
check "from a -bg pane: TC_PROJECT=tt, TC_SESSION=tt (not tt-bg)" log_has "ENV TC_PROJECT=tt TC_SESSION=tt "
check "from a -bg pane: never TC_SESSION=tt-bg" test -z "$(grep 'TC_SESSION=tt-bg' "$nodelog")"

# AGENT_BOARD_LEAD=1 in the caller's environment and in the server's global environment: neither node sees it
tt kill-window -t '=tt-bg:engine'
: > "$nodelog"
tt set-environment -g AGENT_BOARD_LEAD 1
( cd "$repo" && AGENT_BOARD_LEAD=1 "$ctl" engine start ) >/dev/null 2>&1; rc=$?
tt_wait 5 zsh -c '[ "$(grep -c "^LEAD " "$1")" -ge 2 ]' _ "$nodelog"
tt set-environment -g -u AGENT_BOARD_LEAD
check "lead env: returns 0" test $rc -eq 0
# mutation: drop tc_clean_env from the preflight (or TC_CLEAN_ENV_SH from the engine window's command) → a LEAD 1 line
check "lead env: preflight and engine both print LEAD unset ($(grep -c '^LEAD unset$' "$nodelog") of 2)" test "$(grep -c '^LEAD unset$' "$nodelog")" -eq 2 -a "$(grep -c '^LEAD 1$' "$nodelog")" -eq 0

# TC_DESK: a starter that has it passes it to the engine window; a starter without it (a lead, the restore job) leaves the
# tmux server's value in force. The bridge sets 1 itself (tools/discord-bridge/lib/desk.js).
# mutations: drop TC_DESK from eenv -> the last two show the server's value; forward `${TC_DESK-1}` -> the `unset` case shows 1
desk_case() {   # desk_case <server value> <caller: unset|value> <preflight sees> <window sees>
  tt kill-window -t '=tt-bg:engine' 2>/dev/null
  : > "$nodelog"; tt set-environment -g TC_DESK "$1"
  local -a e=(-u AGENT_BOARD_LEAD -u TC_DESK); [[ "$2" == unset ]] || e+=("TC_DESK=$2")
  ( cd "$repo" && env "${e[@]}" "$ctl" engine start ) >/dev/null 2>&1
  tt_wait 5 log_has "DESK run "
  check "TC_DESK server=$1 caller=$2: preflight sees $3 ($(grep '^DESK preflight' "$nodelog"))" log_has "DESK preflight $3"
  check "TC_DESK server=$1 caller=$2: the engine window sees $4 ($(grep '^DESK run' "$nodelog"))" log_has "DESK run $4"
}
desk_case 0 unset unset 0
desk_case 1 0 0 0
desk_case 0 1 1 1
tt set-environment -g TC_DESK 0

# a server started through tc_tmux new-session from a shell with AGENT_BOARD_LEAD=1 never gets it
lsock="tcl$$"
( export AGENT_BOARD_LEAD=1 TMUX_DASH_TMUX_ARGS="-L $lsock -f /dev/null"; unset TMUX; source "$R/bin/_tc_bins.zsh"; tc_tmux new-session -d -s lt -x 80 -y 20 )
lenv="$("$TT_BIN" -L "$lsock" show-environment -g AGENT_BOARD_LEAD 2>&1)"; lrc=$?
"$TT_BIN" -L "$lsock" kill-server 2>/dev/null
# tmux 3.8 answers `unknown variable: AGENT_BOARD_LEAD` (rc 1) for a server started without it, `AGENT_BOARD_LEAD=1` with it
# mutation: drop the unset in tc_tmux → AGENT_BOARD_LEAD=1, rc 0
check "tc_tmux new-session: the new server's global env has no AGENT_BOARD_LEAD (got: $lenv)" test "$lrc" -eq 1 -a "$lenv" = "unknown variable: AGENT_BOARD_LEAD"

# started from a browser view (grouped session _web-1 of pj): the engine records pj, never _web-1
tt kill-window -t '=pj-bg:engine' 2>/dev/null
tt new-session -d -t pj -s _web-1
: > "$nodelog"
( cd "$repo" && env -u AGENT_BOARD_LEAD TC_SESSION=_web-1 "$ctl" engine start ) >/dev/null 2>&1; rc=$?
tt_wait 5 zsh -c '[ "$(grep -c "ENV TC_PROJECT=pj TC_SESSION=pj " "$1")" -ge 2 ]' _ "$nodelog"
check "_web-1 view: returns 0" test $rc -eq 0
# mutation: drop the _web-* branch → TC_SESSION=_web-1 in both lines
check "_web-1 view: TC_SESSION=pj in the preflight and the engine" test "$(grep -c 'ENV TC_PROJECT=pj TC_SESSION=pj ' "$nodelog")" -eq 2
check "_web-1 view: never TC_SESSION=_web-1" test -z "$(grep 'TC_SESSION=_web-1' "$nodelog")"
tt kill-session -t '=_web-1'

# an engine that dies at once: no "started", rc 1, the log's last lines shown, "engine exited rc=" in the log
tt kill-window -t '=tt-bg:engine'
: > "$work/eng/tt.log"; touch "$work/die_now"
out="$(run engine start 2>&1)"; rc=$?
check "engine dies at once: returns 1" test $rc -eq 1
check "engine dies at once: no 'engine started'" test -z "$(grep 'engine started' <<< "$out")"
check "engine dies at once: the log's last lines are printed" grep -q 'engine died: stub' <<< "$out"
check "engine dies at once: the log ends with its exit status" tt_wait 10 grep -q 'engine exited rc=3' "$work/eng/tt.log"
print "  (tt-bg has $(nwin tt-bg) windows)"
rm -f "$work/die_now"

# TMUX unset: the cwd must be inside a git checkout
mkdir -p "$work/plain"
out="$(cd "$work/plain" && env -u TMUX -u TMUX_PANE -u TC_SESSION -u AGENT_BOARD_LEAD "$ctl" engine start --session pj 2>&1)"; rc=$?
check "TMUX unset, cwd outside a git checkout: returns 2" test $rc -eq 2
check "TMUX unset, cwd outside a git checkout: the usage names the problem" grep -q 'not in one' <<< "$out"

# TMUX unset, cwd in ANOTHER git checkout than the session's (a launchd run with cwd $HOME, itself a repo): refused, both paths named
other="$work/other"; mkdir -p "$other"; git -C "$other" init -q
out="$(cd "$other" && env -u TMUX -u TMUX_PANE -u TC_SESSION -u AGENT_BOARD_LEAD "$ctl" engine start --session pj 2>&1)"; rc=$?
check "TMUX unset, cwd in another checkout: returns 2" test $rc -eq 2
check "TMUX unset, cwd in another checkout: both paths named" test -n "$(grep -F "${other:A}" <<< "$out" | grep -F "${repo:A}")"
# a session whose first pane is in no git checkout: refused
tt new-session -d -s np -c "$work/plain" -x 200 -y 50
out="$(cd "$repo" && env -u TMUX -u TMUX_PANE -u TC_SESSION -u AGENT_BOARD_LEAD "$ctl" engine start --session np 2>&1)"; rc=$?
check "TMUX unset, session pane outside git: returns 2" test $rc -eq 2
check "TMUX unset, session pane outside git: says so" grep -q 'has no git pane path' <<< "$out"

# inside tmux, a named project (--project, or --session): its own session and checkout, never the caller's
pjrepo="$work/pjrepo"; mkdir -p "$pjrepo"; git -C "$pjrepo" init -q
tt kill-session -t '=pj' 2>/dev/null; tt kill-session -t '=pj-bg' 2>/dev/null
tt new-session -d -s pj -c "$pjrepo" -x 200 -y 50
win_cwd() { tt list-panes -t "=${1}:engine" -F '#{pane_current_path}' 2>/dev/null; }
no_engine_wins() { tt kill-window -t '=tt-bg:engine' 2>/dev/null; tt kill-window -t '=pj-bg:engine' 2>/dev/null; : > "$nodelog"; }
for flag in --project --session; do
  no_engine_wins
  out="$(run engine start "$flag" pj 2>&1)"; rc=$?
  check "$flag pj from tt: returns 0 ($out)" test $rc -eq 0
  check "$flag pj from tt: engine window in pj-bg" has_engine_win pj-bg
  check "$flag pj from tt: no engine window in tt-bg" test -z "$(wins tt-bg | grep -x engine)"
  tt_wait 5 log_has "DESK run "
  check "$flag pj from tt: preflight and engine get TC_PROJECT=pj TC_SESSION=pj" test "$(grep -c '^ENV TC_PROJECT=pj TC_SESSION=pj ' "$nodelog")" -eq 2
  check "$flag pj from tt: preflight and engine run in pj's checkout" test "$(grep -cxF "CWD $pjrepo" "$nodelog")" -eq 2
  check "$flag pj from tt: the window's cwd is pj's checkout" test "$(win_cwd pj-bg)" = "$pjrepo"
done

# an engine window in the caller's session says nothing about another project
no_engine_wins
run engine start >/dev/null 2>&1
check "caller's engine window: present before the call" has_engine_win tt-bg
out="$(run engine start --project pj 2>&1)"; rc=$?
check "caller's engine window: --project pj returns 0, not 4 ($out)" test $rc -eq 0
check "caller's engine window: pj-bg got its own" has_engine_win pj-bg

# a session that does not exist
no_engine_wins
out="$(run engine start --project nosuch 2>&1)"; rc=$?
check "--project nosuch: exits non-zero" test $rc -ne 0
check "--project nosuch: names the session and what to do ($out)" grep -qF "engine start: no tmux session nosuch: open it with 'agent-board dev <folder of that project>', then run this again" <<< "$out"
check "--project nosuch: no node ran" test ! -s "$nodelog"
check "--project nosuch: no nosuch-bg session, no engine window in tt-bg" test -z "$(tt list-sessions -F '#{session_name}' | grep -x nosuch-bg)$(wins tt-bg | grep -x engine)"

# a session in no git checkout, named from inside tmux
out="$(run engine start --project np 2>&1)"; rc=$?
check "--project np (no checkout): returns 2" test $rc -eq 2
check "--project np (no checkout): says so" grep -q 'session np has no git pane path' <<< "$out"
check "--project np (no checkout): no node ran" test ! -s "$nodelog"

# --session and --project that differ
out="$(run engine start --session tt --project pj 2>&1)"; rc=$?
check "--session tt --project pj: returns 2" test $rc -eq 2
check "--session tt --project pj: the usage line" grep -q 'usage: tmux-ctl engine start' <<< "$out"
check "--session tt --project pj: no node ran, no engine window" test -z "$(cat "$nodelog")$(wins tt-bg | grep -x engine)$(wins pj-bg | grep -x engine)"

# the caller's own project named: as without the flag
no_engine_wins
out="$(run engine start --project tt --session tt 2>&1)"; rc=$?
tt_wait 5 log_has "DESK run "
check "--project tt from tt: returns 0 ($out)" test $rc -eq 0
check "--project tt from tt: engine window in tt-bg" has_engine_win tt-bg
check "--project tt from tt: run from the caller's cwd" test "$(grep -cxF "CWD $repo" "$nodelog")" -eq 2

# the caller's project is the session group, not the session's own name: from a grouped session nothing is re-resolved
# mutation: compare the target with $SESSION → tt's first window is in no git checkout, returns 2
no_engine_wins
tt new-session -d -t tt -s tt2
out="$(cd "$repo" && env -u AGENT_BOARD_LEAD TC_SESSION=tt2 "$ctl" engine start --project tt 2>&1)"; rc=$?
check "--project tt from tt's grouped session: returns 0 ($out)" test $rc -eq 0
check "--project tt from tt's grouped session: engine window in tt-bg" has_engine_win tt-bg
tt kill-session -t '=tt2'

# tmux-ctl called by a relative path: the engine's script is still found after the change of checkout
no_engine_wins
ln -sfn "$R/bin" "$repo/tcbin"
out="$(cd "$repo" && env -u AGENT_BOARD_LEAD ./tcbin/tmux-ctl engine start --project pj 2>&1)"; rc=$?
tt_wait 5 log_has "DESK run "
check "relative tmux-ctl, --project pj: returns 0 ($out)" test $rc -eq 0
check "relative tmux-ctl, --project pj: preflight and engine run this checkout's engine.js" test "$(grep -cF "ARGV ${R:A}/engine/bin/engine.js start" "$nodelog")" -eq 2
rm -f "$repo/tcbin"

# outside tmux, --project names the session as --session does, and the cwd check stays
no_engine_wins
out="$(cd "$repo" && env -u TMUX -u TMUX_PANE -u TC_SESSION -u AGENT_BOARD_LEAD "$ctl" engine start --project pj 2>&1)"; rc=$?
check "TMUX unset, --project pj from another checkout: returns 2" test $rc -eq 2
check "TMUX unset, --project pj from another checkout: both paths named" test -n "$(grep -F "$repo" <<< "$out" | grep -F "$pjrepo")"
out="$(cd "$pjrepo" && env -u TMUX -u TMUX_PANE -u TC_SESSION -u AGENT_BOARD_LEAD "$ctl" engine start --project pj 2>&1)"; rc=$?
check "TMUX unset, --project pj from its checkout: returns 0 ($out)" test $rc -eq 0
check "TMUX unset, --project pj from its checkout: engine window in pj-bg" has_engine_win pj-bg

tt_done
