# Context Guard Window-Aware Threshold Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `claude/hooks/context-size-guard.sh` warns at the smaller of `CLAUDE_CONTEXT_WARN_TOKENS` (default 300000) and `CLAUDE_CONTEXT_WARN_WINDOW_PCT` (default 75) % of the session's context window, when the window size is known. Before this, a session whose window is below ~300K never got a warning.

**Architecture:** The hook reads `context_window.context_window_size` from its own input (PostToolUse and Stop carry it). If the input has none, it reads the same field from the fresh statusLine tap, in the same `jq` call that already reads `used_percentage`, now moved above the threshold comparison. The effective threshold only ever goes down. When the window decides it, the limit clause names it. Otherwise both texts are byte-identical to today's.

**Tech Stack:** bash, jq (hook and its shell test).

**Spec:** `docs/superpowers/specs/2026-12-13-context-guard-window-aware-threshold-design.md`

**How this plan is run:** engine, tasks in array order. No task touches a path in `docs/superpowers/improve/protected.txt`. No task writes live state. Task 2's real-state check only reads the live statusLine tap and a transcript, and points the band dir at a temp dir.

**Planner's probe (2026-12-15, Claude Code 2.1.347).** This covers the spec's "first task captures real inputs": the capture was done at planning time and Task 1 commits it. Command: `claude -p "Run the shell command: echo hi . Then reply done." --model haiku --settings <scratch settings.json> --allowedTools "Bash(echo:*)"`, with PostToolUse (matcher Bash), Stop and UserPromptSubmit hooks that each `cat > <file>`. Result:
- PostToolUse: `"model":"claude-haiku-5-5","context_window":{"context_window_size":1000000}`
- Stop: the same two fields.
- UserPromptSubmit: neither field. This is why the tap fallback is needed.

`model` is a plain string here, not the tap's object; the spec does not use it. The field is present and numeric, so the spec's drop condition does not apply. The live statusLine tap (`$TMPDIR/tmux-ctl-503/statusline/<sid>.json`) also carries `context_window.context_window_size` (1000000 on the sessions seen).

**Planner's assumptions** (the spec leaves these open):
1. Window sizes are validated as at most 10 digits (`???????????*` → unknown), so `win * wpct` cannot overflow bash arithmetic.
2. `CLAUDE_CONTEXT_WARN_WINDOW_PCT` with leading zeros (`080`) is decimal 80 (`$((10#$wpct))`), and more than 3 characters means 75. A non-digit `CLAUDE_CONTEXT_WARN_TOKENS` becomes 300000. Leading zeros in it are kept as typed, since `[ -lt ]` reads decimal.
3. The tap read always runs, even when the input gave a window size, because the percentage still needs it. The spec allows this; timing was not an issue: it is one `jq` call on a file under 2 KB.
4. A tap whose `.context_window` is not an object yields neither value (`?` on both paths), rather than failing the whole `jq` program.

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-13-context-guard-window-aware-threshold-design.md", "base": "5f51dbbc63c268094cdecf2b038a76f01c2ec687",
 "depends_on": [],
 "writes": [
  {"path": "claude/hooks/tests/fixtures/hook-input-posttooluse.json", "mode": "create"},
  {"path": "claude/hooks/tests/fixtures/hook-input-stop.json", "mode": "create"},
  {"path": "claude/hooks/context-size-guard.sh", "mode": "modify"},
  {"path": "claude/hooks/tests/test-context-size-guard.sh", "mode": "modify"}],
 "reads": ["board/ctxsize.py", "claude/statusline/agent-board-statusline", "claude/settings.json"],
 "produces": ["context guard window cap", "CLAUDE_CONTEXT_WARN_WINDOW_PCT"],
 "consumes": [],
 "tests": ["claude/hooks/tests/test-context-size-guard.sh"]}
```

## Global Constraints

- Effective threshold = min(`CLAUDE_CONTEXT_WARN_TOKENS` default 300000, `win * CLAUDE_CONTEXT_WARN_WINDOW_PCT / 100`). Default pct 75; 0 turns the cap off; a value that is not a whole number from 0 to 100 means 75. The cap also applies when the user set `CLAUDE_CONTEXT_WARN_TOKENS`.
- Window source order: the hook input's `.context_window.context_window_size`, then the fresh tap's (same session, `received_at` within 600 s), then unknown. The input wins when both are present. 0, negative, string and null all mean unknown.
- The window size is never a denominator for a displayed percentage. `model` is not read.
- Not capped: both texts byte-identical to today's. Capped: user line `(limit ${eff}, ${wpct}% of the ${wk}K window)`; model context `past the user's ${eff}-token budget (${wpct}% of this session's ${wk}K window)`, with `wk = win / 1000`.
- The 50K band rule, and the rule that Stop never records the band, are unchanged. stderr stays empty in every case. The hook never exits non-zero.
- No change to `claude/settings.json`, `board/ctxsize.py` or `claude/statusline/agent-board-statusline`.
- Commit steps end with the attribution trailer your harness specifies.

**User decisions (already made):** none. The spec's decisions are marked "proposed, not approved"; the lead queued the spec to run as written.

## Review Focus

1. A user who raised `CLAUDE_CONTEXT_WARN_TOKENS` above the cap (400000 on a 200K window) still gets the capped 150000, as the spec decides. Pinned by `WARN_TOKENS=400000 above the cap: capped` (Task 2).
2. UserPromptSubmit on a small-window session with no fresh tap (statusline not configured, or idle for more than 600 s): no cap, today's behaviour, and no error. Pinned by the stale, other-session and string tap-window cases (Task 2).
3. `CLAUDE_CONTEXT_WARN_WINDOW_PCT` typed with a leading zero (`080`): read as 80, not as an octal error on stderr. Pinned by `WINDOW_PCT=080: 80` (Task 2).
4. After `/compact` on a capped session, tokens fall below the cap but stay above 300000's old silence line: the band file must still be removed, so the next crossing warns. Pinned by `140K of 200K window: band file removed` (Task 2).
5. The field's real name and position in the installed Claude Code's input: pinned by the two real-input fixture checks (Task 1 fixtures, Task 2 checks), and once against the live tap (Task 2 Step 6).

---

### Task 1: Real PostToolUse and Stop hook inputs as fixtures

**Goal:** Commit the PostToolUse and Stop hook inputs captured from the installed Claude Code (2.1.347, planner's probe), sanitized, as fixtures that carry a numeric `context_window.context_window_size`.

**Files:**
- Create: `claude/hooks/tests/fixtures/hook-input-posttooluse.json`
- Create: `claude/hooks/tests/fixtures/hook-input-stop.json`

**Acceptance Criteria:**
- [ ] Both files are one line of valid JSON, byte-identical to the blocks in Step 1.
- [ ] Each has `.context_window.context_window_size` as a number (1000000) and `transcript_path` `"__TRANSCRIPT__"`.
- [ ] No real session id, transcript path or home path appears in either file (`grep -c francisco` prints 0 for each).

**Verify:** `jq -e -s 'map(.context_window.context_window_size | numbers) | length == 2' claude/hooks/tests/fixtures/hook-input-posttooluse.json claude/hooks/tests/fixtures/hook-input-stop.json` → prints `true`, exit 0

**Steps:**

- [ ] **Step 1: Write the two fixtures exactly as below** (one line each, trailing newline). They are the probe's payloads with `session_id`, `transcript_path`, `cwd`, `prompt_id` and `tool_use_id` replaced. `__TRANSCRIPT__` is substituted by the test, as in `fixtures/stop-input.json`.

`claude/hooks/tests/fixtures/hook-input-posttooluse.json`:

```json
{"session_id":"abcdef12-0000-0000-0000-000000000001","transcript_path":"__TRANSCRIPT__","cwd":"/tmp/probe","prompt_id":"00000000-0000-0000-0000-000000000000","permission_mode":"auto","effort":{"level":"medium"},"model":"claude-haiku-5-5","context_window":{"context_window_size":1000000},"hook_event_name":"PostToolUse","tool_name":"Bash","tool_input":{"command":"echo hi","description":"Echo hi"},"tool_response":{"stdout":"hi","stderr":"","interrupted":false,"isImage":false,"noOutputExpected":false},"tool_use_id":"toolu_00000000000000000000000000","duration_ms":798}
```

`claude/hooks/tests/fixtures/hook-input-stop.json`:

```json
{"session_id":"abcdef12-0000-0000-0000-000000000001","transcript_path":"__TRANSCRIPT__","cwd":"/tmp/probe","prompt_id":"00000000-0000-0000-0000-000000000000","permission_mode":"auto","effort":{"level":"medium"},"model":"claude-haiku-5-5","context_window":{"context_window_size":1000000},"hook_event_name":"Stop","stop_hook_active":false,"last_assistant_message":"The shell command printed `hi`, so I'm done.\n\ndone","background_tasks":[],"session_crons":[]}
```

- [ ] **Step 2: Run the Verify command.** Expected: `true`. Then run `grep -c francisco claude/hooks/tests/fixtures/hook-input-posttooluse.json claude/hooks/tests/fixtures/hook-input-stop.json`. Expected: both counts `0`.

- [ ] **Step 3: Commit**

```bash
git add claude/hooks/tests/fixtures/hook-input-posttooluse.json claude/hooks/tests/fixtures/hook-input-stop.json
git commit -m "test(hooks): real PostToolUse and Stop inputs with context_window_size" -- claude/hooks/tests/fixtures/hook-input-posttooluse.json claude/hooks/tests/fixtures/hook-input-stop.json
```

(End the message with the attribution trailer your harness specifies.)

```json:metadata
{"files": ["claude/hooks/tests/fixtures/hook-input-posttooluse.json", "claude/hooks/tests/fixtures/hook-input-stop.json"], "verifyCommand": "jq -e -s 'map(.context_window.context_window_size | numbers) | length == 2' claude/hooks/tests/fixtures/hook-input-posttooluse.json claude/hooks/tests/fixtures/hook-input-stop.json", "acceptanceCriteria": ["both fixtures byte-identical to the plan's Step 1 blocks", "each has numeric .context_window.context_window_size 1000000 and transcript_path __TRANSCRIPT__", "grep -c francisco prints 0 for each"], "modelTier": "mechanical"}
```

### Task 2: The context guard caps its threshold at 75% of a known window

**Goal:** `context-size-guard.sh` lowers its threshold to `CLAUDE_CONTEXT_WARN_WINDOW_PCT` % of the context window (taken from the hook input, else from the fresh tap) when that is below `CLAUDE_CONTEXT_WARN_TOKENS`, and names the cap in both texts.

**Files:**
- Modify: `claude/hooks/context-size-guard.sh` (whole file, Step 3)
- Modify: `claude/hooks/tests/test-context-size-guard.sh` (whole file, Step 1)
- Test: `claude/hooks/tests/test-context-size-guard.sh` (reads Task 1's fixtures)

**Acceptance Criteria:**
- [ ] The 17 existing checks pass unchanged. With no window anywhere, both texts are byte-identical to today's.
- [ ] Input window 200000, 160000 tokens, PostToolUse: user line contains `(limit 150000, 75% of the 200K window)`; model context contains `past the user's 150000-token budget (75% of this session's 200K window).` Stop: `systemMessage` only, same limit.
- [ ] UserPromptSubmit with no input window and a fresh tap window of 200000 is capped. A stale (601 s), other-session or string tap window is not.
- [ ] Input 200000 with tap 1000000 is capped (the input wins). Input `"200000"`, null, 0 and -5 are unknown.
- [ ] `WINDOW_PCT=0` → no output; `=50` → limit 100000; `=abc` and `=101` → 75; `=080` → 80. `WARN_TOKENS=100000` → plain `(limit 100000)`; `=400000` → capped 150000; `=abc` → 300000.
- [ ] Band: 160K under a 200K window records band 3, and 170K is then silent. 140K removes the session's band file.
- [ ] Both real-input fixtures with `WINDOW_PCT=10` warn with `(limit 100000, 10% of the 1000K window)`.
- [ ] stderr is empty across the whole test.
- [ ] RED before Step 3: 18 FAIL lines against the old hook. Each named mutation fails the check it names.
- [ ] Real state (Step 6): against the newest live statusLine tap, received within 600 s, the hook's user line ends its limit clause with `1% of the 1000K window)`. The band dir is a temp dir, and no live file is written.
- [ ] `zsh tools/tests/all.zsh --suite hooks` verdict line shows no failure.

**Verify:** `bash claude/hooks/tests/test-context-size-guard.sh` → last line `pass=48 fail=0`, exit 0

**Steps:**

- [ ] **Step 1: Replace `claude/hooks/tests/test-context-size-guard.sh` with exactly this file.** The first 17 checks are today's, unchanged. The stub reader now prints `$T/tokens`. `run` takes an optional third argument, the window size as a JSON value. `tap` takes an optional fifth one. `BANDDIR` keeps a band dir across runs.

```bash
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
    | HOME="$T/home" TC_STATE="$T/tc" CLAUDE_CTXSIZE_PY="$T/reader.py" CLAUDE_CONTEXT_GUARD_STATE="${BANDDIR:-$(mktemp -d "$T/band.XXXXXX")}" \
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
  | env -u TC_STATE HOME="$T/home" TMPDIR="$T/tmp/" CLAUDE_CTXSIZE_PY="$T/reader.py" CLAUDE_CONTEXT_GUARD_STATE="$T/bandx" bash "$H" 2>>"$T/err")
check "default state dir: tap found" "$(sm "$o" .systemMessage | grep -cF ', 12% OF')" 1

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
    | HOME="$T/home" TC_STATE="$T/tc" CLAUDE_CTXSIZE_PY="$T/reader.py" CLAUDE_CONTEXT_GUARD_STATE="$(mktemp -d "$T/band.XXXXXX")" \
      CLAUDE_CONTEXT_WARN_WINDOW_PCT=10 bash "$H" 2>>"$T/err")
  check "real $f input: window read" "$(cnt "$(sm "$o" .systemMessage)" "(limit 100000, 10% of the 1000K window)")" 1
done
echo 342000 > "$T/tokens"

check "stderr empty" "$(wc -c < "$T/err" | tr -d ' ')" 0
echo "pass=$pass fail=$fail"; [ "$fail" = 0 ]
```

- [ ] **Step 2: RED.** Run: `bash claude/hooks/tests/test-context-size-guard.sh; echo rc=$?`
Expected: `pass=30 fail=18`, `rc=1`. The FAILs are the capped cases (`WARN_TOKENS=400000` included), `WARN_TOKENS=abc: 300000` (the old hook prints `(limit abc)`), `band 3 recorded`, both `real … input` checks, and `stderr empty`. No FAIL in the first 17 checks.

- [ ] **Step 3: Replace `claude/hooks/context-size-guard.sh` with exactly this file.** Compared with today's: two header lines, the THRESHOLD digits test, the input window read, the tap block moved above the comparison and widened to two values, the effective-threshold block, and `lim`/`budget` in the texts.

```bash
#!/usr/bin/env bash
# UserPromptSubmit / Stop / PostToolUse hook: warn once the session's context passes a token threshold.
# The event is read from .hook_event_name (default UserPromptSubmit). UserPromptSubmit and PostToolUse emit
# systemMessage + hookSpecificOutput.additionalContext; Stop emits systemMessage only.
# Once per 50K band: band = tokens / 50000; the hook warns only when the band is above the one stored in
# ${CLAUDE_CONTEXT_GUARD_STATE:-$HOME/.local/state/agent-board/context-guard}/<session_id>.band.
# Stop warns (user-visible systemMessage) but never records the band: the model does not see it.
# Without a session_id (or with an unwritable state dir) it warns every time and stores nothing.
# A run below the threshold deletes the band file, so after /compact the next crossing warns again.
# Threshold override: export CLAUDE_CONTEXT_WARN_TOKENS=400000
# Window sources, in order: the input's .context_window.context_window_size (PostToolUse, Stop), the fresh tap's, none.
# Window cap: the threshold is at most CLAUDE_CONTEXT_WARN_WINDOW_PCT (default 75; 0 = no cap) % of a known window.
THRESHOLD="${CLAUDE_CONTEXT_WARN_TOKENS:-300000}"
case "$THRESHOLD" in *[!0-9]*) THRESHOLD=300000 ;; esac

input=$(cat)
transcript=$(printf '%s' "$input" | jq -r '.transcript_path // empty')
sid=$(printf '%s' "$input" | jq -r '.session_id // empty')
event=$(printf '%s' "$input" | jq -r '.hook_event_name // "UserPromptSubmit"')
win=$(printf '%s' "$input" | jq -r '.context_window.context_window_size? | numbers | floor' 2>/dev/null)
case "$win" in ''|*[!0-9]*|0|???????????*) win= ;; esac
[ -n "$transcript" ] && [ -f "$transcript" ] || exit 0

# Context size = everything sent as input on the latest main-thread assistant turn. board/ctxsize.py holds the rule;
# CLAUDE_CTXSIZE_PY points at another reader (tests). This file is reached through a symlink, hence realpath.
self=$(realpath "$0" 2>/dev/null || printf '%s' "$0")
reader="${CLAUDE_CTXSIZE_PY:-$(dirname "$self")/../../board/ctxsize.py}"
tokens=$(python3 -I "$reader" last "$transcript" 2>/dev/null)
case "$tokens" in ''|*[!0-9]*) exit 0 ;; esac
sdir="${CLAUDE_CONTEXT_GUARD_STATE:-$HOME/.local/state/agent-board/context-guard}"

# The statusLine tap (claude/statusline/agent-board-statusline) for this session: $TC_STATE, else
# ${TMPDIR:-/tmp}/tmux-ctl-<uid> (tc_env.state_dir's rule), then statusline/<sid>.json. Read only when it is this
# session's and received within 600 s. One jq call, two lines, each validated on its own: Claude Code's used
# percentage (rounded; shown in the texts) and the window size (floored; used when the input has none).
pct= twin=
case "$sid" in
  ''|*[!A-Za-z0-9-]*) ;;
  *)
    tdir="${TMPDIR:-/tmp}"
    tap="${TC_STATE:-${tdir%/}/tmux-ctl-$(id -u)}/statusline/$sid.json"
    tapv=$(jq -r --arg sid "$sid" --argjson now "$(date +%s)" \
      'select(.session_id == $sid) | (.received_at | numbers) as $r | select($now - $r <= 600)
       | ((.context_window.used_percentage? | numbers | round) // ""),
         ((.context_window.context_window_size? | numbers | floor) // "")' "$tap" 2>/dev/null)
    { IFS= read -r pct; IFS= read -r twin; } <<< "$tapv"
    case "$pct" in ''|*[!0-9]*) pct= ;; esac
    case "$twin" in ''|*[!0-9]*|0|???????????*) twin= ;; esac
    ;;
esac
[ -n "$win" ] || win=$twin

# Effective threshold: the smaller of THRESHOLD and wpct% of the window; capped=1 when the window decided it.
wpct="${CLAUDE_CONTEXT_WARN_WINDOW_PCT:-75}"
case "$wpct" in ''|*[!0-9]*|????*) wpct=75 ;; esac
wpct=$((10#$wpct))
[ "$wpct" -le 100 ] || wpct=75
eff=$THRESHOLD capped=
if [ -n "$win" ] && [ "$wpct" -gt 0 ] && [ $((win * wpct / 100)) -lt "$THRESHOLD" ]; then
  eff=$((win * wpct / 100)) capped=1
fi

if [ "$tokens" -lt "$eff" ]; then
  # Below the threshold (e.g. after /compact): forget the band so the next crossing warns again.
  [ -n "$sid" ] && rm -f "$sdir/$sid.band" 2>/dev/null
  exit 0
fi

band=$((tokens / 50000))
if [ -n "$sid" ]; then
  last=$(cat "$sdir/$sid.band" 2>/dev/null || echo -1)
  [ "$band" -gt "$last" ] || exit 0
  # Stop's systemMessage never reaches the model, so Stop warns but leaves the band alone: only
  # UserPromptSubmit and PostToolUse record it. An unwritable state dir is silent: warn as if no session_id.
  if [ "$event" != "Stop" ]; then
    { mkdir -p "$sdir" && printf '%s\n' "$band" > "$sdir/$sid.band"; } 2>/dev/null
  fi
fi

k=$((tokens / 1000))
lim=$eff budget="past the user's ${eff}-token budget"
if [ -n "$capped" ]; then
  wk=$((win / 1000))
  lim="${eff}, ${wpct}% of the ${wk}K window"
  budget="$budget (${wpct}% of this session's ${wk}K window)"
fi
pct_msg= pct_ctx=
if [ -n "$pct" ]; then
  pct_msg=", ${pct}% OF CLAUDE CODE'S LIMIT"
  pct_ctx=" (${pct}% of Claude Code's limit)"
fi
msg="🛑 CONTEXT AT ${k}K TOKENS${pct_msg} (limit ${lim}). Run /handoff: it checkpoints the team, writes a handoff doc and asks before switching this window to a fresh orchestrator. Or /compact to stay here. (The lead may hand off on its own.)"
ctx="IMPORTANT: This session's context is ${k}K tokens${pct_ctx}, ${budget}. If you are the agent-board lead (the orchestrator in a tmux dev session's claude window), run the agent-board:handoff skill yourself at the next safe point, with a one-line argument naming the next session's focus. Otherwise begin your reply with one short, prominent line strongly recommending the user run /handoff (it checkpoints the team, writes the doc, and asks before relaying to a fresh orchestrator in this window). Suggest a one-line /handoff argument describing what the next session should focus on. Then answer their message normally."
if [ "$event" != "UserPromptSubmit" ]; then
  msg="$msg If you are a teammate, tell the lead in your next message."
  ctx="$ctx If you are a teammate, tell the lead in your next message."
fi

if [ "$event" = "Stop" ]; then
  jq -n --arg msg "$msg" '{systemMessage: $msg}'
else
  jq -n --arg msg "$msg" --arg ctx "$ctx" --arg ev "$event" \
    '{systemMessage: $msg, hookSpecificOutput: {hookEventName: $ev, additionalContext: $ctx}}'
fi
```

- [ ] **Step 4: GREEN.** Run: `bash claude/hooks/tests/test-context-size-guard.sh; echo rc=$?`
Expected: `pass=48 fail=0`, `rc=0`.

- [ ] **Step 5: Mutations.** First copy the Step 3 hook to a scratch file. For each mutation, edit the hook as stated, run the test, check that the named checks FAIL, then copy the scratch file back. Finish by rerunning the test to `pass=48 fail=0`.
  - Replace `  eff=$((win * wpct / 100)) capped=1` with `  :`. Expect the `200K window PostToolUse`, `Stop`, `tap window`, `WINDOW_PCT=50/abc/101/080`, `WARN_TOKENS=400000`, `band 3 recorded` and both `real … input` checks to FAIL.
  - Replace `[ -n "$win" ] || win=$twin` with `:`. Expect `tap window, UserPromptSubmit: capped` and both `tap 81% and 200K` checks to FAIL.
  - In the input read, change `.context_window.context_window_size?` to `.context_window.window_size?`. Expect both `real … input: window read` checks to FAIL.
  - In the input read, drop `| numbers | floor`. Expect `input window "200000": unknown` to FAIL.
  - In the tap read, replace `((.context_window.context_window_size? | numbers | floor) // "")` with `(.context_window.context_window_size? // "")`. Expect `string tap window: no output` to FAIL.
  - Replace `wpct=$((10#$wpct))` with `:`. Expect `WINDOW_PCT=080: 80` and `stderr empty` to FAIL.

- [ ] **Step 6: Real-state check (read-only).** Run in zsh from the worktree root:

```bash
tdir="${TMPDIR:-/tmp}"; D="${TC_STATE:-${tdir%/}/tmux-ctl-$(id -u)}/statusline"; f=$(ls -t $D/*.json | head -1); echo "tap age $(( $(date +%s) - $(jq -r '.received_at | floor' $f) )) s"; B=$(mktemp -d); jq -c '{session_id, transcript_path, hook_event_name: "UserPromptSubmit"}' $f | CLAUDE_CONTEXT_GUARD_STATE=$B CLAUDE_CONTEXT_WARN_WINDOW_PCT=1 bash claude/hooks/context-size-guard.sh | jq -r .systemMessage | cut -c1-100; rm -rf $B
```

Expected: `tap age N s` with N ≤ 600, then a line like `🛑 CONTEXT AT 87K TOKENS, 22% OF CLAUDE CODE'S LIMIT (limit 10000, 1% of the 1000K window). Run /hand`. The planner's run on 2026-12-15 printed exactly that. If N > 600, no session has drawn its statusline in the last 10 minutes: rerun once a lead or teammate session is active. Do not pass the check without a fresh tap. Report the two printed lines.

- [ ] **Step 7: Suite.** Run: `zsh tools/tests/all.zsh --suite hooks; echo rc=$?`. Expected: the verdict line reports no failure, and `rc=0`.

- [ ] **Step 8: Commit**

```bash
git add claude/hooks/context-size-guard.sh claude/hooks/tests/test-context-size-guard.sh
git commit -m "feat(hooks): context guard caps its threshold at 75% of a known window" -- claude/hooks/context-size-guard.sh claude/hooks/tests/test-context-size-guard.sh
```

(End the message with the attribution trailer your harness specifies.)

```json:metadata
{"files": ["claude/hooks/context-size-guard.sh", "claude/hooks/tests/test-context-size-guard.sh", "claude/hooks/tests/fixtures/hook-input-posttooluse.json", "claude/hooks/tests/fixtures/hook-input-stop.json"], "verifyCommand": "bash claude/hooks/tests/test-context-size-guard.sh", "acceptanceCriteria": ["17 existing checks pass unchanged; no window anywhere gives today's texts", "input window 200000 at 160000 tokens: (limit 150000, 75% of the 200K window) and the capped budget sentence; Stop systemMessage only", "UserPromptSubmit capped by a fresh tap window; stale, other-session or string tap window not", "input beats tap; string/null/0/-5 input window is unknown", "WINDOW_PCT 0 off, 50 half, abc/101 -> 75, 080 -> 80; WARN_TOKENS 100000 plain, 400000 capped, abc -> 300000", "band 3 recorded at 160K, 170K silent; 140K removes the band file", "both real fixtures with WINDOW_PCT=10 show (limit 100000, 10% of the 1000K window)", "stderr empty", "RED 18 FAILs on the old hook; each named mutation fails its named checks", "live tap check (age <= 600 s) prints a 1% of the 1000K window limit, temp band dir", "all.zsh --suite hooks shows no failure"], "modelTier": "mechanical"}
```
