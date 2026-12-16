#!/bin/bash
# Test for teammate-stop.sh and teammate-remind.sh: a teammate stop that only waits on a background Bash run
# (a "Command running in background with ID" tool result with no later <task-notification> naming it, or a last
# tool result with "still running after") is recorded "waiting": true and the lead is not blocked; any other
# unmessaged stop still blocks once. Isolation: TC_STATE, TC_NOW and TC_TEAMMATE_ARGS_FILE point into a temp dir.
set -u
D="$(cd "$(dirname "$0")/../.." && pwd)"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1: expected '$3', got '$2'"; fail=$((fail+1)); fi; }
echo "claude --agent-name w1 --parent-session-id L1" > "$T/mate.args"
echo "claude --dangerously-skip-permissions" > "$T/lead.args"

# transcripts
printf '%s\n' '{"type":"user","message":{"content":[{"type":"tool_result","content":"Command running in background with ID: bx7k2"}]}}' > "$T/bg.jsonl"
printf '%s\n' '{"type":"user","message":{"content":[{"type":"tool_result","content":"Command running in background with ID: bx7k2"}]}}' '{"type":"user","message":{"content":"<task-notification>\n<task-id>bx7k2</task-id>\n</task-notification>"}}' > "$T/notified.jsonl"
printf '%s\n' '{"type":"user","message":{"content":[{"type":"tool_result","content":"Command running in background with ID: bx7k2"}]}}' '{"type":"user","message":{"content":"<task-notification>\n<task-id>zz9</task-id>\n</task-notification>"}}' > "$T/otherid.jsonl"
printf '%s\n' '{"type":"user","message":{"content":[{"type":"tool_result","content":"tmux-ctl: still running after 600s — check: tmux-ctl read tests"}]}}' > "$T/still.jsonl"
printf '%s\n' '{"type":"assistant","message":{"content":[{"type":"text","text":"done"}]}}' > "$T/plain.jsonl"
printf '%s\n' '{"type":"user","message":{"content":[{"type":"tool_result","content":"Command was moved to the background"}]},"toolUseResult":{"stdout":"","backgroundTaskId":"mv42"}}' > "$T/moved.jsonl"
printf '%s\n' '{"type":"user","message":{"content":[{"type":"tool_result","content":"Command running in background with ID: bx7k2"}]}}' '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"TaskStop","input":{"task_id":"bx7k2"}}]}}' > "$T/stopped.jsonl"

# stop <transcript>: records the stop for teammate w1 and prints its waiting flag
stop_waiting() {
  rm -rf "$T/state"
  printf '{"last_assistant_message":"done","transcript_path":"%s"}' "$1" \
    | TC_STATE="$T/state" TC_NOW=1000 TC_TEAMMATE_ARGS_FILE="$T/mate.args" bash "$D/plugin/scripts/teammate-stop.sh"
  python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["waiting"])' "$T/state/teammates/L1/w1.json" 2>/dev/null || echo missing
}
# remind <transcript>: runs the lead's Stop hook after a teammate stop with the given transcript; prints its output
remind() {
  printf '{"session_id":"L1","hook_event_name":"Stop","transcript_path":"%s"}' "$1" \
    | AGENT_BOARD_LEAD=1 TC_STATE="$T/state" TC_NOW=2000 TC_TEAMMATE_ARGS_FILE="$T/lead.args" bash "$D/plugin/scripts/teammate-remind.sh"
}

# stop recording
check "bg run: stop with an unnotified background id is waiting" "$(stop_waiting "$T/bg.jsonl")" True
check "bg run: stop whose background id was notified is not waiting" "$(stop_waiting "$T/notified.jsonl")" False
check "tmux-ctl run: stop recorded as waiting" "$(stop_waiting "$T/still.jsonl")" True
check "bg run: a notification for another id leaves this one waiting" "$(stop_waiting "$T/otherid.jsonl")" True
check "plain stop: not waiting" "$(stop_waiting "$T/plain.jsonl")" False
check "moved to background: id from toolUseResult is waiting" "$(stop_waiting "$T/moved.jsonl")" True
check "TaskStop: stopped background id is not waiting" "$(stop_waiting "$T/stopped.jsonl")" False

# lead reminder
stop_waiting "$T/bg.jsonl" >/dev/null
check "bg run: lead not blocked" "$(remind "$T/bg.jsonl")" ""
check "bg run: waiting stop marked reminded" "$([ -f "$T/state/teammates/L1/w1.reminded" ] && echo yes)" yes
stop_waiting "$T/still.jsonl" >/dev/null
check "tmux-ctl run: lead not blocked" "$(remind "$T/still.jsonl")" ""
stop_waiting "$T/plain.jsonl" >/dev/null
check "plain stop: lead blocked once" "$(remind "$T/plain.jsonl" | grep -c '"decision": "block"')" 1
check "plain stop: second check silent" "$(remind "$T/plain.jsonl")" ""
check "bg run: a notification for another id keeps the lead silent" "$(stop_waiting "$T/otherid.jsonl" >/dev/null; remind "$T/otherid.jsonl")" ""
stop_waiting "$T/plain.jsonl" >/dev/null
check "plain stop: record keeps the report text" "$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["text"])' "$T/state/teammates/L1/w1.json")" done

echo "teammate-wait: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
