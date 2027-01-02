# A plan the board announced stays silent after the board re-executes itself on changed code. The real server.py runs from a
# copy of this checkout (overview every second), on a scratch tmux server, HOME, state dir and port; no banner, no Discord.
source "${0:A:h}/lib.zsh"
R="${0:A:h:h:h}"
tt_setup claude
SRV=
trap '[[ -n $SRV ]] && kill $SRV 2>/dev/null; tt_teardown' EXIT INT TERM
C="$TT_DIR/copy"; mkdir -p "$C/tools" "$TT_DIR/stub"
cp -R "$R/board" "$R/bin" "$R/config" "$C/"; cp -R "$R/tools/lib" "$C/tools/"
sed -i.bak 's/^OVERVIEW_EVERY = 10 /OVERVIEW_EVERY = 1 /; s/^RELOAD_EVERY = [0-9]*/RELOAD_EVERY = 1/' "$C/board/server.py"
check "the copy's timers are short" test "$(grep -cE '^(OVERVIEW_EVERY|RELOAD_EVERY) = 1( |$)' "$C/board/server.py")" = 2
print -r -- '#!/bin/sh
exit 1' > "$TT_DIR/stub/glab"; chmod +x "$TT_DIR/stub/glab"
H="$TT_DIR/home"; L="$H/.claude/tasks/session-abcdef12"; plans="$TT_DIR/docs/superpowers/plans"
mkdir -p "$H/.claude/sessions" "$L" "$plans"; print '# plan' | tee "$plans/plan-a.md" > "$plans/plan-b.md"
print -r -- "{\"sessionId\":\"abcdef12-0\",\"pid\":$(tt display -p -t '=tt:claude' '#{pane_pid}'),\"startedAt\":1,\"updatedAt\":1,\"tmux\":\"tt:$(tt display -p -t '=tt:claude' '#{window_id}.#{pane_id}')\"}" > "$H/.claude/sessions/1.json"
n=0
use()  { print -r -- "{\"kind\":\"plan\",\"session_id\":\"abcdef12-0\",\"ts\":$((++n)),\"path\":\"$plans/$1.md\"}" >> "$TC_STATE/artifacts-tt.jsonl" }
list() { local i; for i in 1 2 3; do print -r -- "{\"id\":\"$i\",\"subject\":\"T$i\",\"status\":\"$( (( i <= $1 )) && print completed || print pending)\"}" > "$L/$i.json"; done }
port="$(tt_free_port)"; log="$TT_DIR/board.log"
get()    { curl -fsS "http://127.0.0.1:$port/t/api/overview" 2>/dev/null }
shows()  { get | jq -e --arg n "$1" --argjson d "$2" '.projects[] | select(.project == "tt") | .plan | .name == $n and .done == $d' >/dev/null }
posts()  { get | jq '[.events[] | select(.kind == "plan_done")] | length' }
posted() { [[ "$(posts)" == "$1" ]] }
starts() { [[ "$(grep -c '^tmux-dash on ' "$log")" == "$1" ]] }

use plan-a; list 2
( cd "$TT_DIR" && exec env HOME="$H" PATH="$TT_DIR/stub:$PATH" TC_TMUX="$TT_BIN" TMUX_DASH_TMUX_ARGS="-L $TT_SOCK_NAME" TMUX_DASH_STATE="$TT_DIR/dash" \
  TMUX_DASH_TOKEN=t TMUX_DASH_PORT="$port" TC_NOTIFY=0 TC_DISCORD_ALERTS=0 TC_DISCORD_BRIDGE=0 python3 "$C/board/server.py" > "$log" 2>&1 ) &
SRV=$!
check "the board shows plan-a at 2 of 3"        tt_wait 20 shows plan-a 2
list 3
check "its finish is posted"                    tt_wait 10 posted 1
check "and it is on disk"                       grep -qF '"plan-a"' "$TC_STATE/plans-announced.json"
use plan-b; list 1
check "the board shows plan-b"                  tt_wait 10 shows plan-b 1
print '# changed' >> "$C/board/notify.py"
check "the board re-executed on changed code"   tt_wait 30 starts 2
check "it shows plan-b again, with no post yet" tt_wait 20 shows plan-b 1
use plan-a; list 3
check "then plan-a's finished list"             tt_wait 10 shows plan-a 3
sleep 2
check "which posts nothing"                     posted 0
(( TT_FAILS )) && tail -20 "$log"
tt_done
