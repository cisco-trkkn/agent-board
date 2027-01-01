# The board's lead lookup against real tmux servers: the lead started with `agent-board lead --continue` is found, from its
# own session and through a grouped web session; a newer entry of a second scratch server, with the same session name and
# the same window and pane numbers, is not. claude is a stub that records its pid and sleeps.
source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"
path=(${path:#$R/bin})
tt_setup claude
SOCK2="tctest2-$$-$RANDOM"
two() { "$TT_BIN" -L "$SOCK2" -f /dev/null "$@" }
trap 'two kill-server 2>/dev/null; tt_teardown' EXIT INT TERM
stub="$TT_DIR/stub"; mkdir -p "$stub" "$TT_DIR/home/sessions"
print -r -- '#!/bin/sh
printf "%s\n" "$@" > "$CLAUDE_STUB_OUT.args"
echo $$ > "$CLAUDE_STUB_OUT"
exec sleep 120' > "$stub/claude"; chmod +x "$stub/claude"

tt send-keys -t '=tt:claude' "HOME=${(q)TT_DIR}/h TC_TMUX=${(q)TT_BIN} CLAUDE_STUB_OUT=${(q)TT_DIR}/lead PATH=${(q)stub}:\$PATH ${(q)R}/bin/agent-board lead --continue" Enter
check "the lead's claude started"          tt_wait 15 test -s "$TT_DIR/lead"
check "it was started with --continue"     grep -qxF -- '--continue' "$TT_DIR/lead.args"
two new-session -d -s tt -n claude "echo \$\$ > ${(q)TT_DIR}/other; exec sleep 120"
check "the second server's process started" tt_wait 15 test -s "$TT_DIR/other"
ids="$(tt display -p -t '=tt:claude' '#{window_id}.#{pane_id}')"
check "both servers use the same numbers"  test "$ids" = "$(two display -p -t '=tt:claude' '#{window_id}.#{pane_id}')"

# entry <file> <session id> <pid> <updatedAt>
entry() { print -r -- "{\"sessionId\":\"$2\",\"pid\":$3,\"startedAt\":1,\"updatedAt\":$4,\"tmux\":\"tt:$ids\"}" > "$TT_DIR/home/sessions/$1.json" }
found() { TC_TMUX="$TT_BIN" python3 -c 'import sys
sys.path.insert(0, sys.argv[1])
import paneclass, planview
print(planview.lead_entry(sys.argv[2], sys.argv[3], paneclass.tmux_runner())[0] or "none")' "$R/board" "$1" "$TT_DIR/home" }
entry 2 other "$(<$TT_DIR/other)" 99
check "another server's entry alone is not the lead" test "$(found tt)" = none
entry 1 lead "$(<$TT_DIR/lead)" 10
check "the real lead is found beside a newer entry"  test "$(found tt)" = lead
tt new-session -d -t '=tt' -s _web-1
check "and through a web session"                    test "$(found _web-1)" = lead
tt_done
