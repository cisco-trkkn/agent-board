#!/bin/bash
# Test for the two personal hooks moved into the plugin by S4 c (spec 2026-12-15-s4-c-fewer-hooks goal 5),
# spawn-record.sh and revise-claude-md-nudge.py: the router's call (--scoped) acts; the user's global registration
# (no --scoped) is silent in an agent-board session (AGENT_BOARD=1) and still acts in a plain one; the legacy
# claude/hooks/<name> paths still reach them. Isolation: HOME, AGENT_BOARD_SPAWNS and the args seam point into a temp dir.
set -u
D="$(cd "$(dirname "$0")/.." && pwd)"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1: expected '$3', got '$2'"; fail=$((fail+1)); fi; }
echo "claude --dangerously-skip-permissions" > "$T/lead.args"

# spawn-record: one spawns.jsonl line per Agent call
# mutation: drop the dedupe line in spawn-record.sh -> "spawn-record unscoped in agent-board: nothing written" fails
SP='{"session_id":"l1","tool_name":"Agent","tool_input":{"name":"w1","subagent_type":"effort-low","prompt":"Reason: test"}}'
spawn() { rm -f "$T/spawns.jsonl"; printf '%s' "$SP" | env AGENT_BOARD="$1" AGENT_BOARD_SPAWNS="$T/spawns.jsonl" bash "$D/spawn-record.sh" $2; if [ -f "$T/spawns.jsonl" ]; then wc -l < "$T/spawns.jsonl" | tr -d ' '; else echo 0; fi; }
check "spawn-record --scoped in agent-board: one line" "$(spawn 1 --scoped)" 1
check "spawn-record unscoped in agent-board: nothing written" "$(spawn 1 '')" 0
check "spawn-record unscoped in a plain session: one line" "$(spawn '' '')" 1

# revise-claude-md-nudge: blocks once on a long session (>= 40 tool uses), here as the agent-board lead
# mutation: drop the dedupe check in revise-claude-md-nudge.py -> "nudge unscoped in agent-board: silent" fails
for i in $(seq 1 41); do echo '{"type": "tool_use"}'; done > "$T/long.jsonl"
nudge() {  # nudge <AGENT_BOARD> <session> [--scoped]
  printf '{"session_id":"%s","transcript_path":"%s"}' "$2" "$T/long.jsonl" \
    | env CLAUDE_MD_REVISE_HOOK=1 AGENT_BOARD="$1" AGENT_BOARD_LEAD=1 TC_TEAMMATE_ARGS_FILE="$T/lead.args" HOME="$T/home" python3 "$D/revise-claude-md-nudge.py" ${3:-}
}
check "nudge --scoped in agent-board: blocks" "$(nudge 1 n1 --scoped | grep -c '"block"')" 1
check "nudge unscoped in agent-board: silent" "$(nudge 1 n2)" ""
# lead-only: a teammate (args carry --agent-name), a worker (no AGENT_BOARD_LEAD) and a plain session stay silent
# mutation: make is_lead() return True at its first line -> the three "silent" checks below fail
echo "claude --agent-name w1 --dangerously-skip-permissions" > "$T/teammate.args"
check "nudge in a teammate (--agent-name): silent" "$(printf '{"session_id":"n3","transcript_path":"%s"}' "$T/long.jsonl" | env CLAUDE_MD_REVISE_HOOK=1 AGENT_BOARD=1 AGENT_BOARD_LEAD=1 TC_TEAMMATE_ARGS_FILE="$T/teammate.args" HOME="$T/home" python3 "$D/revise-claude-md-nudge.py" --scoped)" ""
check "nudge in a worker (no AGENT_BOARD_LEAD): silent" "$(printf '{"session_id":"n4","transcript_path":"%s"}' "$T/long.jsonl" | env -u AGENT_BOARD_LEAD CLAUDE_MD_REVISE_HOOK=1 AGENT_BOARD=1 TC_TEAMMATE_ARGS_FILE="$T/lead.args" HOME="$T/home" python3 "$D/revise-claude-md-nudge.py" --scoped)" ""
check "nudge in a plain session (no AGENT_BOARD_LEAD): silent" "$(printf '{"session_id":"n5","transcript_path":"%s"}' "$T/long.jsonl" | env -u AGENT_BOARD_LEAD -u AGENT_BOARD CLAUDE_MD_REVISE_HOOK=1 TC_TEAMMATE_ARGS_FILE="$T/lead.args" HOME="$T/home" python3 "$D/revise-claude-md-nudge.py")" ""
check "nudge via the router's path is executable" "$([ -x "$D/../plugin/scripts/revise-claude-md-nudge.py" ] && echo yes)" yes

echo "personal-hooks: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
