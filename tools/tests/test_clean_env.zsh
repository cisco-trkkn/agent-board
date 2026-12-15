# A Claude session's own variables (the leak list) must not reach a tmux server, a daemon or a pane started from that
# session: every zsh launcher clears them (tc_clean_env) before it sets its own.
# Seams: scratch tmux servers (lib.zsh, -f /dev/null), HOME in the temp dir, stub claude / python3 / ttyd / node.
source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"
# a suite run from a Claude session carries real values of these (a token among them): drop them before anything records an environment
unset -m 'CLAUDE_CODE_*'; unset CLAUDECODE CLAUDE_PID CLAUDE_EFFORT AI_AGENT AGENT_BOARD_LEAD
unset TMUX_DASH_TOKEN      # a board-opened shell has the real one; (d) expects only the token tmux-dash itself sets
tt_setup claude
LEAKS=(CLAUDECODE=1 CLAUDE_CODE_SESSION_ID=x CLAUDE_CODE_MESSAGING_TOKEN=x CLAUDE_PID=1 CLAUDE_EFFORT=high AI_AGENT=x AGENT_BOARD_LEAD=stale)
LEAK_NAMES='CLAUDECODE|CLAUDE_CODE_[A-Za-z0-9_]*|CLAUDE_PID|CLAUDE_EFFORT|AI_AGENT|AGENT_BOARD_LEAD'
leaked() { grep -E "^($LEAK_NAMES)=" "$1" | cut -d= -f1 | sort | tr '\n' ' ' }   # names only: a failure never prints a value
seen() { [[ -f "$1" ]] && sort "$1" }                                             # a stub records only the leak names and the controls
export REC="^($LEAK_NAMES|KEEP_ME|TC_PROJECT|TC_SESSION|TC_ENGINE_DIR|TMUX_DASH_TOKEN)="
RH="$TT_DIR/home"; mkdir -p "$RH"

# (a) tc_clean_env removes exactly the leak list: a controlled environment with look-alike names, compared before and after
env -i PATH="$PATH" HOME="$RH" TC_TMUX="$TT_BIN" "${LEAKS[@]}" \
  CLAUDE_CODE=1 CLAUDECODEX=1 CLAUDE_PIDX=1 CLAUDE_CONFIG_DIR=/x CLAUDE_MD_REVISE_HOOK=0 AI_AGENT_X=1 AGENT_BOARD_LEADX=1 \
  AGENT_BOARD_REPO=/r TC_ROLE=worker TC_PROJECT=p DISCORD_STATE_DIR=/d KEEP_ME=1 \
  zsh -f -c 'source "$1/bin/_tc_bins.zsh"; env | cut -d= -f1 | sort > "$2/before"; tc_clean_env; env | cut -d= -f1 | sort > "$2/after"' _ "$R" "$TT_DIR"
removed="$(LC_ALL=C comm -23 "$TT_DIR/before" "$TT_DIR/after" | tr '\n' ' ')"
check "(a) tc_clean_env removes exactly the leak list (removed: $removed)" \
  test "$removed" = "AGENT_BOARD_LEAD AI_AGENT CLAUDECODE CLAUDE_CODE_MESSAGING_TOKEN CLAUDE_CODE_SESSION_ID CLAUDE_EFFORT CLAUDE_PID "
check "(a) tc_clean_env adds no name"  test -z "$(LC_ALL=C comm -13 "$TT_DIR/before" "$TT_DIR/after")"
check "(a) the unrelated KEEP_ME stays" grep -qx KEEP_ME "$TT_DIR/after"

# (b) a server started through tc_tmux new-session from a dirty shell
lsock="tcce$$"
( export "${LEAKS[@]}" KEEP_ME=1 TC_TMUX="$TT_BIN" TMUX_DASH_TMUX_ARGS="-L $lsock -f /dev/null"; unset TMUX
  source "$R/bin/_tc_bins.zsh"; tc_tmux new-session -d -s lt -x 80 -y 20 )
"$TT_BIN" -L "$lsock" show-environment -g > "$TT_DIR/srv.env" 2>&1
lpath="$("$TT_BIN" -L "$lsock" display -p '#{socket_path}' 2>/dev/null)"
"$TT_BIN" -L "$lsock" kill-server 2>/dev/null; [[ -n "$lpath" ]] && rm -f "$lpath"
check "(b) tc_tmux new-session: the new server keeps KEEP_ME"  grep -qx 'KEEP_ME=1' "$TT_DIR/srv.env"
check "(b) tc_tmux new-session: no leak name in show-environment -g (found: $(leaked "$TT_DIR/srv.env"))" test -z "$(leaked "$TT_DIR/srv.env")"

# (c) the two Claude launchers, with a stub `claude` first on PATH recording what it was exec'd with
stub="$TT_DIR/stub"; mkdir -p "$stub"
print -r -- '#!/bin/sh
env | grep -E "$REC" > "$SEEN"' > "$stub/claude"; chmod +x "$stub/claude"
for l in orchestrator overseer; do
  env -u TC_ENGINE_DIR HOME="$RH" PATH="$stub:$PATH" TC_TMUX="$TT_BIN" TC_DISCORD=0 SEEN="$TT_DIR/$l.env" "${LEAKS[@]}" KEEP_ME=1 \
    "$R/bin/claude-$l" >/dev/null 2>"$TT_DIR/$l.err"
done
check "(c) claude-orchestrator: AGENT_BOARD_LEAD=1 and no other leak name (got: $(leaked "$TT_DIR/orchestrator.env"))" \
  test "$(seen "$TT_DIR/orchestrator.env")" = $'AGENT_BOARD_LEAD=1\nKEEP_ME=1'
check "(c) claude-overseer: no leak name (got: $(leaked "$TT_DIR/overseer.env"))" \
  test "$(seen "$TT_DIR/overseer.env")" = 'KEEP_ME=1'

# (d) tmux-dash start: the board daemon (a stub python3) and ttyd (a stub) stay up, nothing real listens or opens
dstub="$TT_DIR/dstub"; DH="$TT_DIR/dashhome"; DS="$DH/.local/state/tmux-dash"; mkdir -p "$dstub" "$DS"
print -r -- tok > "$DS/token"      # a saved token: tmux-dash never calls python3 to make one
print -r -- '#!/bin/sh
env | grep -E "$REC" > "$SEEN.tmp"; mv "$SEEN.tmp" "$SEEN"
exec sleep 30' > "$dstub/python3"
print -r -- '#!/bin/sh
exec sleep 30' > "$dstub/ttyd"
chmod +x "$dstub/python3" "$dstub/ttyd"
dash() { env HOME="$DH" PATH="$dstub:$PATH" TTYD_BIN="$dstub/ttyd" TC_TMUX="$TT_BIN" TMUX_DASH_TMUX_ARGS="-L $TT_SOCK_NAME" SEEN="$TT_DIR/dash.env" "${LEAKS[@]}" KEEP_ME=1 "$R/bin/tmux-dash" "$@" }
dash start >"$TT_DIR/dash.out" 2>&1; rc=$?
tt_wait 5 test -f "$TT_DIR/dash.env"
spid="$(cat "$DS/server.pid" 2>/dev/null)"; tpid="$(cat "$DS/ttyd.pid" 2>/dev/null)"
check "(d) tmux-dash start returns 0"                          test $rc -eq 0
check "(d) server.pid names the running server process"        test "$(ps -o args= -p "${spid:-0}" 2>/dev/null)" = 'sleep 30'
check "(d) server.py gets no leak name (found: $(leaked "$TT_DIR/dash.env"))" test -z "$(leaked "$TT_DIR/dash.env")"
check "(d) server.py keeps KEEP_ME and gets its token"         test "$(seen "$TT_DIR/dash.env" | grep -E '^(KEEP_ME|TMUX_DASH_TOKEN)=')" = $'KEEP_ME=1\nTMUX_DASH_TOKEN=tok'
dash stop >/dev/null 2>&1
gone() { ! kill -0 "$1" 2>/dev/null }
check "(d) leak check: stub server stopped"  tt_wait 5 gone "${spid:-999999}"
check "(d) leak check: stub ttyd stopped"    tt_wait 5 gone "${tpid:-999999}"

# (e) engine start, dirty both ways: the caller (the preflight) and the tmux server (the engine window). One name is only
# on the server: the window must clear the CLAUDE_CODE_* pattern, not the caller's list of names.
nstub="$TT_DIR/nstub"; edir="$TT_DIR/eng"; repo="$TT_DIR/repo"; mkdir -p "$nstub" "$edir" "$repo"
git -C "$repo" init -q; git -C "$repo" -c user.email=t@e -c user.name=T commit -q --allow-empty -m init
print -r -- '#!/bin/sh
case "$*" in *--preflight*) n=pre ;; *) n=run; echo $$ > "$TC_ENGINE_DIR/run.pid" ;; esac
env | grep -E "$REC" > "$TC_ENGINE_DIR/$n.tmp"; mv "$TC_ENGINE_DIR/$n.tmp" "$TC_ENGINE_DIR/$n.env"
[ $n = pre ] || exec sleep 30' > "$nstub/node"; chmod +x "$nstub/node"
for kv in "${LEAKS[@]}" CLAUDE_CODE_ONLY_ON_THE_SERVER=x KEEP_ME=1; do tt set-environment -g "${kv%%=*}" "${kv#*=}"; done
tt set-environment -g REC "$REC"
( cd "$repo" && env PATH="$nstub:$PATH" TC_ENGINE_DIR="$edir" "${LEAKS[@]}" KEEP_ME=1 "$R/bin/tmux-ctl" engine start ) >"$TT_DIR/engine.out" 2>&1; rc=$?
tt_wait 5 test -f "$edir/run.env"
want="$(print -rl -- KEEP_ME=1 "TC_ENGINE_DIR=$edir" TC_PROJECT=tt TC_SESSION=tt)"
check "(e) engine start returns 0"  test $rc -eq 0
check "(e) preflight: no leak name, own variables kept (found: $(leaked "$edir/pre.env"))" test "$(seen "$edir/pre.env")" = "$want"
check "(e) engine window: no leak name, own variables kept (found: $(leaked "$edir/run.env"))" test "$(seen "$edir/run.env")" = "$want"
rpid="$(cat "$edir/run.pid" 2>/dev/null)"
tt kill-window -t '=tt-bg:engine' 2>/dev/null
check "(e) leak check: stub engine stopped"  tt_wait 5 gone "${rpid:-999999}"
tt_done
