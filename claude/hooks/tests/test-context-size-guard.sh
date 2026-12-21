#!/bin/bash
# Test for claude/hooks/context-size-guard.sh: the warning shows Claude Code's own used_percentage from the statusLine
# tap ($TC_STATE/statusline/<session_id>.json) when the tap is this session's, fresh (received_at within 600 s) and
# numeric; otherwise the message is byte-identical to the one without a tap. Isolation: HOME, TC_STATE, the band
# state dir and the token reader (CLAUDE_CTXSIZE_PY, a stub printing $T/tokens, 342000 unless a case sets it) all
# point into a temp dir. Window cases: the input's context_window.context_window_size, else the tap's, caps the limit
# at CLAUDE_CONTEXT_WARN_WINDOW_PCT (default 75) % of the window when that is below CLAUDE_CONTEXT_WARN_TOKENS.
set -u
H="${HOOK:-$(cd "$(dirname "$0")/.." && pwd)/context-size-guard.sh}"
T=$(mktemp -d); trap 'chmod -R u+rw "$T" 2>/dev/null; rm -rf "$T"' EXIT
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1: expected '$3', got '$2'"; fail=$((fail+1)); fi; }
mkdir -p "$T/home" "$T/tc/statusline"
printf 'print(open(%s).read().strip())\n' "'$T/tokens'" > "$T/reader.py"
echo 342000 > "$T/tokens"
: > "$T/transcript.jsonl"
NOW=$(date +%s)
# tap <file name sid> <json session_id> <received_at or null> <used_percentage json value> [<context_window_size json value>]
tap() { printf '{"session_id":"%s","received_at":%s,"context_window":{"used_percentage":%s%s}}\n' "$2" "$3" "$4" "${5:+,\"context_window_size\":$5}" > "$T/tc/statusline/$1.json"; }
# run <event> <sid> [<context_window_size json value>] -> hook stdout. A fresh band dir each run (run is called in
# $(...), so a counter would not persist) unless BANDDIR is set.
run() {
  jq -n --arg t "$T/transcript.jsonl" --arg s "$2" --arg e "$1" --argjson w "${3:-null}" --arg hw "${3:+1}" \
    '{transcript_path:$t, session_id:$s, hook_event_name:$e} + (if $hw == "1" then {context_window:{context_window_size:$w}} else {} end)' \
    | AGENT_BOARD= HOME="$T/home" TC_STATE="$T/tc" CLAUDE_CTXSIZE_PY="$T/reader.py" CLAUDE_CONTEXT_GUARD_STATE="${BANDDIR:-$(mktemp -d "$T/band.XXXXXX")}" \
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
# ---- window cap (spec 2026-12-13) ----
cnt() { printf '%s' "$1" | grep -cF -- "$2"; }
CAP_MSG="🛑 CONTEXT AT 160K TOKENS (limit 150000, 75% of the 200K window). Run /handoff"
CAP_CTX="This session's context is 160K tokens, past the user's 150000-token budget (75% of this session's 200K window)."
# 1M window: 750000 is above 300000, no cap, texts byte-identical to the plain ones
o=$(run PostToolUse w0 1000000)
check "1M window: systemMessage plain" "$(sm "$o" .systemMessage)" "$PLAIN_MSG If you are a teammate, tell the lead in your next message."
check "1M window: context head plain" "$(sm "$o" .hookSpecificOutput.additionalContext | cut -c1-${#PLAIN_CTX_HEAD})" "$PLAIN_CTX_HEAD"
echo 160000 > "$T/tokens"
# mutation: drop the cap (eff stays THRESHOLD) -> "200K window PostToolUse" checks get no output
o=$(run PostToolUse w1 200000)
check "200K window PostToolUse: user line" "$(cnt "$(sm "$o" .systemMessage)" "$CAP_MSG")" 1
check "200K window PostToolUse: model context" "$(cnt "$(sm "$o" .hookSpecificOutput.additionalContext)" "$CAP_CTX")" 1
o=$(run Stop w2 200000)
check "200K window Stop: systemMessage only" "$(printf '%s' "$o" | jq -c 'keys')" '["systemMessage"]'
check "200K window Stop: capped limit" "$(cnt "$(sm "$o" .systemMessage)" "$CAP_MSG")" 1
# below the capped limit: silent, and the session's band file is removed
echo 140000 > "$T/tokens"
B="$T/bandkeep"; mkdir -p "$B"; echo 2 > "$B/w3.band"
o=$(BANDDIR="$B" run PostToolUse w3 200000)
check "140K of 200K window: no output" "$o" ""
check "140K of 200K window: band file removed" "$([ -e "$B/w3.band" ] && echo present || echo gone)" gone
echo 160000 > "$T/tokens"
# UserPromptSubmit has no window in its input: the fresh tap's window caps it
# mutation: drop the tap fallback ([ -n "$win" ] || win=$twin) -> "tap window" gets no output
tap w4 w4 "$NOW" null 200000
check "tap window, UserPromptSubmit: capped" "$(cnt "$(sm "$(run UserPromptSubmit w4)" .systemMessage)" "$CAP_MSG")" 1
tap w5 w5 "$((NOW - 601))" null 200000
check "stale tap window: no output" "$(run UserPromptSubmit w5)" ""
tap w6 someone-else "$NOW" null 200000
check "other session's tap window: no output" "$(run UserPromptSubmit w6)" ""
# mutation: drop `| numbers | floor` from the tap window read -> "string tap window" warns
tap w7 w7 "$NOW" null '"200000"'
check "string tap window: no output" "$(run UserPromptSubmit w7)" ""
# no-window UserPromptSubmit between the capped and the plain threshold keeps the band PostToolUse recorded
# mutation: restore the unconditional rm in the below-threshold branch -> "band kept" fails
B="$T/bandwin"; mkdir -p "$B"; echo 3 > "$B/w9.band"
o=$(BANDDIR="$B" run UserPromptSubmit w9)
check "no-window UserPromptSubmit at 160K: silent" "$o" ""
check "no-window UserPromptSubmit at 160K: band kept" "$([ -e "$B/w9.band" ] && echo present || echo gone)" present
# a real drop (compact) with no window still forgets the band
echo 40000 > "$T/tokens"
o=$(BANDDIR="$B" run UserPromptSubmit w9)
check "no-window UserPromptSubmit after compact: band removed" "$([ -e "$B/w9.band" ] && echo present || echo gone)" gone
echo 160000 > "$T/tokens"
# input and tap disagree: the input wins
tap w8 w8 "$NOW" null 1000000
check "input 200K, tap 1M: capped" "$(cnt "$(sm "$(run PostToolUse w8 200000)" .systemMessage)" "$CAP_MSG")" 1
# tap with both values: percentage part and capped limit
tap w9 w9 "$NOW" 81 200000
o=$(run UserPromptSubmit w9)
check "tap 81% and 200K: user line" "$(cnt "$(sm "$o" .systemMessage)" "🛑 CONTEXT AT 160K TOKENS, 81% OF CLAUDE CODE'S LIMIT (limit 150000, 75% of the 200K window).")" 1
check "tap 81% and 200K: model context" "$(cnt "$(sm "$o" .hookSpecificOutput.additionalContext)" "160K tokens (81% of Claude Code's limit), past the user's 150000-token budget (75% of this session's 200K window).")" 1
# CLAUDE_CONTEXT_WARN_WINDOW_PCT: 0 = off, 50 = half, not a whole number 0-100 = 75
check "WINDOW_PCT=0: no output" "$(CLAUDE_CONTEXT_WARN_WINDOW_PCT=0 run PostToolUse p0 200000)" ""
check "WINDOW_PCT=50: limit 100000" "$(cnt "$(sm "$(CLAUDE_CONTEXT_WARN_WINDOW_PCT=50 run PostToolUse p1 200000)" .systemMessage)" "(limit 100000, 50% of the 200K window)")" 1
check "WINDOW_PCT=abc: 75" "$(cnt "$(sm "$(CLAUDE_CONTEXT_WARN_WINDOW_PCT=abc run PostToolUse p2 200000)" .systemMessage)" "$CAP_MSG")" 1
check "WINDOW_PCT=101: 75" "$(cnt "$(sm "$(CLAUDE_CONTEXT_WARN_WINDOW_PCT=101 run PostToolUse p3 200000)" .systemMessage)" "$CAP_MSG")" 1
# mutation: drop wpct=$((10#$wpct)) -> "080" is read as octal, the arithmetic fails on stderr ("stderr empty" fails)
check "WINDOW_PCT=080: 80" "$(cnt "$(sm "$(CLAUDE_CONTEXT_WARN_WINDOW_PCT=080 run PostToolUse p4 200000)" .systemMessage)" "(limit 160000, 80% of the 200K window)")" 1
# a user threshold below the cap wins and the text is the plain one
echo 120000 > "$T/tokens"
check "WARN_TOKENS=100000 under the cap: plain limit" "$(cnt "$(sm "$(CLAUDE_CONTEXT_WARN_TOKENS=100000 run PostToolUse t0 200000)" .systemMessage)" "🛑 CONTEXT AT 120K TOKENS (limit 100000). Run /handoff")" 1
echo 160000 > "$T/tokens"
check "WARN_TOKENS=400000 above the cap: capped" "$(cnt "$(sm "$(CLAUDE_CONTEXT_WARN_TOKENS=400000 run PostToolUse t2 200000)" .systemMessage)" "$CAP_MSG")" 1
echo 120000 > "$T/tokens"
check "WARN_TOKENS=abc: 300000" "$(CLAUDE_CONTEXT_WARN_TOKENS=abc run PostToolUse t1)" ""
echo 160000 > "$T/tokens"
# input window that is not a positive number: unknown, no cap, no tap -> silent at 160K
# mutation: drop `| numbers | floor` from the input read -> the "200000" (string) case warns
for v in '"200000"' null 0 -5; do
  check "input window $v: unknown" "$(run PostToolUse bad "$v")" ""
done
# band: 160K records band 3 under the cap; 170K (still band 3) is silent
B="$T/bandseq"; mkdir -p "$B"
BANDDIR="$B" run PostToolUse b1 200000 >/dev/null
check "200K window: band 3 recorded" "$(cat "$B/b1.band" 2>/dev/null)" 3
echo 170000 > "$T/tokens"
check "200K window, 170K: same band, silent" "$(BANDDIR="$B" run PostToolUse b1 200000)" ""
# real inputs captured from Claude Code 2.1.347 (fixtures/hook-input-*.json, 1M window): with WINDOW_PCT=10 the cap
# is 100000, so a warning at 160K proves the hook read the window from the field the changelog names
# mutation: rename the input read's path (.context_window.window_size) -> both real-input checks get no output
echo 160000 > "$T/tokens"
F="$(cd "$(dirname "$0")" && pwd)/fixtures"
for f in posttooluse stop; do
  o=$(sed "s#__TRANSCRIPT__#$T/transcript.jsonl#" "$F/hook-input-$f.json" \
    | AGENT_BOARD= HOME="$T/home" TC_STATE="$T/tc" CLAUDE_CTXSIZE_PY="$T/reader.py" CLAUDE_CONTEXT_GUARD_STATE="$(mktemp -d "$T/band.XXXXXX")" \
      CLAUDE_CONTEXT_WARN_WINDOW_PCT=10 bash "$H" 2>>"$T/err")
  check "real $f input: window read" "$(cnt "$(sm "$o" .systemMessage)" "(limit 100000, 10% of the 1000K window)")" 1
done
echo 342000 > "$T/tokens"

check "stderr empty" "$(wc -c < "$T/err" | tr -d ' ')" 0
echo "pass=$pass fail=$fail"; [ "$fail" = 0 ]
