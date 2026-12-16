#!/bin/bash
# Test for claude/hooks/context-size-guard.sh: the warning shows Claude Code's own used_percentage from the statusLine
# tap ($TC_STATE/statusline/<session_id>.json) when the tap is this session's, fresh (received_at within 600 s) and
# numeric; otherwise the message is byte-identical to the one without a tap. Isolation: HOME, TC_STATE, the band
# state dir and the token reader (CLAUDE_CTXSIZE_PY, a stub printing 342000) all point into a temp dir.
set -u
H="${HOOK:-$(cd "$(dirname "$0")/.." && pwd)/context-size-guard.sh}"
T=$(mktemp -d); trap 'chmod -R u+rw "$T" 2>/dev/null; rm -rf "$T"' EXIT
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1: expected '$3', got '$2'"; fail=$((fail+1)); fi; }
mkdir -p "$T/home" "$T/tc/statusline"
printf 'print(342000)\n' > "$T/reader.py"
: > "$T/transcript.jsonl"
NOW=$(date +%s)
# tap <file name sid> <json session_id> <received_at or null> <used_percentage json value>
tap() { printf '{"session_id":"%s","received_at":%s,"context_window":{"used_percentage":%s}}\n' "$2" "$3" "$4" > "$T/tc/statusline/$1.json"; }
# run <event> <sid> -> hook stdout; a fresh band dir each run (run is called in $(...), so a counter would not persist)
run() {
  jq -n --arg t "$T/transcript.jsonl" --arg s "$2" --arg e "$1" '{transcript_path:$t, session_id:$s, hook_event_name:$e}' \
    | AGENT_BOARD= HOME="$T/home" TC_STATE="$T/tc" CLAUDE_CTXSIZE_PY="$T/reader.py" CLAUDE_CONTEXT_GUARD_STATE="$(mktemp -d "$T/band.XXXXXX")" \
      bash "$H" 2>>"$T/err"
}
sm() { printf '%s' "$1" | jq -r "$2" 2>/dev/null; }
PLAIN_MSG="🛑 CONTEXT AT 342K TOKENS (limit 300000). Run /handoff: it checkpoints the team, writes a handoff doc and asks before switching this window to a fresh orchestrator. Or /compact to stay here. (The lead may hand off on its own.)"
PLAIN_CTX_HEAD="IMPORTANT: This session's context is 342K tokens, past the user's 300000-token budget."

# no tap file: exactly the old texts
o=$(run UserPromptSubmit s0)
check "no tap: systemMessage unchanged" "$(sm "$o" .systemMessage)" "$PLAIN_MSG"
check "no tap: additionalContext unchanged" "$(sm "$o" .hookSpecificOutput.additionalContext | cut -c1-${#PLAIN_CTX_HEAD})" "$PLAIN_CTX_HEAD"

# fresh tap for this session, 89.6 -> 90 in both texts
# mutation: drop the tap read (pct stays empty) -> both checks fail
tap s1 s1 "$NOW" 89.6
o=$(run UserPromptSubmit s1)
check "fresh tap: user line" "$(sm "$o" .systemMessage | grep -cF "🛑 CONTEXT AT 342K TOKENS, 90% OF CLAUDE CODE'S LIMIT (limit 300000). Run /handoff")" 1
check "fresh tap: model context" "$(sm "$o" .hookSpecificOutput.additionalContext | grep -cF "This session's context is 342K tokens (90% of Claude Code's limit), past the user's 300000-token budget.")" 1
o=$(run Stop s1)
check "fresh tap: Stop systemMessage has it" "$(sm "$o" .systemMessage | grep -cF ", 90% OF CLAUDE CODE'S LIMIT (limit 300000)")" 1
o=$(run PostToolUse s1)
check "fresh tap: PostToolUse context has it" "$(sm "$o" .hookSpecificOutput.additionalContext | grep -cF "(90% of Claude Code's limit)")" 1
# a 590 s old tap is still fresh (590, not 600: the hook reads the clock a moment after NOW)
tap s2 s2 "$((NOW - 590))" 42
check "590 s old: fresh" "$(sm "$(run UserPromptSubmit s2)" .systemMessage | grep -cF ', 42% OF')" 1

# fallbacks: each must give exactly the old systemMessage
# mutation: drop the session_id comparison -> "other session" fails
tap s3 someone-else "$NOW" 55
check "other session's tap: old text" "$(sm "$(run UserPromptSubmit s3)" .systemMessage)" "$PLAIN_MSG"
# mutation: drop the age test -> "stale" fails
tap s4 s4 "$((NOW - 601))" 55
check "stale tap (601 s): old text" "$(sm "$(run UserPromptSubmit s4)" .systemMessage)" "$PLAIN_MSG"
# mutation: drop the freshness clause ((.received_at | numbers) as $r | select(...)) -> "no received_at" fails
tap s5 s5 null 55
check "no received_at: old text" "$(sm "$(run UserPromptSubmit s5)" .systemMessage)" "$PLAIN_MSG"
# mutation: drop `| numbers | round` -> "string used_percentage" shows '55% OF'
tap s6 s6 "$NOW" '"55"'
check "string used_percentage: old text" "$(sm "$(run UserPromptSubmit s6)" .systemMessage)" "$PLAIN_MSG"
# mutation: drop `| numbers | round` and the digits case -> "null used_percentage" shows 'null% OF'
tap s7 s7 "$NOW" null
check "null used_percentage: old text" "$(sm "$(run UserPromptSubmit s7)" .systemMessage)" "$PLAIN_MSG"
printf 'not json' > "$T/tc/statusline/s8.json"
check "garbage tap: old text" "$(sm "$(run UserPromptSubmit s8)" .systemMessage)" "$PLAIN_MSG"
tap s9 s9 "$NOW" 55; chmod 000 "$T/tc/statusline/s9.json"
check "unreadable tap: old text" "$(sm "$(run UserPromptSubmit s9)" .systemMessage)" "$PLAIN_MSG"
# a session_id that is not [A-Za-z0-9-]+ never names a tap path: the tap at $TC_STATE/evil.json is not read
# mutation: drop the session_id shape test -> "path-like session_id" shows '77% OF'
printf '{"session_id":"../evil","received_at":%s,"context_window":{"used_percentage":77}}\n' "$NOW" > "$T/tc/evil.json"
check "path-like session_id: old text" "$(sm "$(run UserPromptSubmit ../evil)" .systemMessage)" "$PLAIN_MSG"
# TC_STATE unset: the tap is looked up under ${TMPDIR:-/tmp}/tmux-ctl-<uid> (tc_env.state_dir's rule), with a trailing / dropped
mkdir -p "$T/tmp/tmux-ctl-$(id -u)/statusline"
printf '{"session_id":"s10","received_at":%s,"context_window":{"used_percentage":12.4}}\n' "$NOW" > "$T/tmp/tmux-ctl-$(id -u)/statusline/s10.json"
o=$(jq -n --arg t "$T/transcript.jsonl" '{transcript_path:$t, session_id:"s10", hook_event_name:"UserPromptSubmit"}' \
  | env -u TC_STATE AGENT_BOARD= HOME="$T/home" TMPDIR="$T/tmp/" CLAUDE_CTXSIZE_PY="$T/reader.py" CLAUDE_CONTEXT_GUARD_STATE="$T/bandx" bash "$H" 2>>"$T/err")
check "default state dir: tap found" "$(sm "$o" .systemMessage | grep -cF ', 12% OF')" 1

# real reader (no CLAUDE_CTXSIZE_PY): the moved script finds board/ctxsize.py three levels up from claude/plugin/scripts/
printf '%s\n' '{"type":"assistant","requestId":"r1","message":{"model":"claude-x","usage":{"input_tokens":342000,"output_tokens":5}}}' > "$T/real.jsonl"
o=$(jq -n --arg t "$T/real.jsonl" '{transcript_path:$t, session_id:"s11", hook_event_name:"UserPromptSubmit"}' \
  | AGENT_BOARD= HOME="$T/home" TC_STATE="$T/tc" CLAUDE_CONTEXT_GUARD_STATE="$(mktemp -d "$T/band.XXXXXX")" bash "$H" 2>>"$T/err")
check "real reader: warns at 342K" "$(sm "$o" .systemMessage | grep -cF "CONTEXT AT 342K TOKENS")" 1
# AGENT_BOARD=1 in an agent-board session: the unscoped (legacy) registration exits at once, silent
o=$(jq -n --arg t "$T/real.jsonl" '{transcript_path:$t, session_id:"s12", hook_event_name:"UserPromptSubmit"}' \
  | AGENT_BOARD=1 HOME="$T/home" TC_STATE="$T/tc" CLAUDE_CONTEXT_GUARD_STATE="$(mktemp -d "$T/band.XXXXXX")" bash "$H" 2>>"$T/err")
check "unscoped with AGENT_BOARD=1: silent" "$o" ""
# AGENT_BOARD empty: the unscoped registration warns
o=$(jq -n --arg t "$T/real.jsonl" '{transcript_path:$t, session_id:"s13", hook_event_name:"UserPromptSubmit"}' \
  | AGENT_BOARD= HOME="$T/home" TC_STATE="$T/tc" CLAUDE_CONTEXT_GUARD_STATE="$(mktemp -d "$T/band.XXXXXX")" bash "$H" 2>>"$T/err")
check "unscoped with AGENT_BOARD empty: warns" "$(sm "$o" .systemMessage | grep -cF "CONTEXT AT 342K TOKENS")" 1

check "stderr empty" "$(wc -c < "$T/err" | tr -d ' ')" 0
echo "pass=$pass fail=$fail"; [ "$fail" = 0 ]
