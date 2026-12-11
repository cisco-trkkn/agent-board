# Context Guard Shows Claude Code's Percentage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When `claude/hooks/context-size-guard.sh` warns, both its texts also show Claude Code's own used percentage, read from the statusLine tap for the same session.

**Architecture:** After the band check decides to warn, the hook reads `<state dir>/statusline/<session_id>.json` (the file `claude/statusline/agent-board-statusline` writes) with one `jq` call. The value is shown only when the tap is this session's, its `received_at` is at most 600 s old and `context_window.used_percentage` is a number; any other case, including a read error, leaves the texts exactly as they are today. A new shell test, `claude/hooks/tests/test-context-size-guard.sh`, pins the shown and the fallback texts.

**Tech Stack:** bash, jq 1.7 (`numbers`, `round`), the hook test layout `claude/hooks/tests/test-*.sh` (run by `tools/tests/all.zsh --suite hooks`).

**Spec:** `docs/superpowers/specs/2026-12-11-context-guard-shows-cc-percent-design.md`

**Planner's assumptions** (the spec leaves these to the builder or does not say them):

1. The spec says "the existing context-size-guard tests"; that file (`claude/hooks/tests/test-context-size-guard.sh`) was deleted by the 2026-12-01 triage (commit `99dc6d5c`, "context size warning text; S1/S3 context swap replaces it"). Task 1 creates a new file at that path that tests only this feature and the unchanged fallback text; it does not restore the 40 old checks.
2. The new test file does not carry `tier: fast`: it ran in 8.3 s wall at load average 9.35 (16 hook runs, each starting `python3` for the token reader), over the fast tier's 2 s per job. It runs in the full suite (`all.zsh --suite hooks`) and in CI.
3. A `session_id` that is not `[A-Za-z0-9-]+` (the tap writer's own `SESSION_ID` rule) never names a tap path: no percentage. This stops a path-like id from reading a file outside `statusline/`.
4. "Older than 10 minutes" means `now - received_at > 600`; a tap exactly 600 s old is fresh. A `received_at` in the future (clock skew) counts as fresh.
5. A negative or non-integer result after rounding is dropped by a digits check (`case … *[!0-9]*`), giving the plain text.
6. The tap is read only after the hook has decided to warn, so a prompt below the threshold or inside an already-warned band does no extra work.

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-11-context-guard-shows-cc-percent-design.md", "base": "b4d9092c8977a3fbee216801f70697f7b62a647e",
 "depends_on": [],
 "writes": [
  {"path": "claude/hooks/context-size-guard.sh", "mode": "modify"},
  {"path": "claude/hooks/tests/test-context-size-guard.sh", "mode": "create"}
 ],
 "reads": ["claude/statusline/agent-board-statusline", "board/tc_env.py", "tools/lib/tc-env.zsh", "board/ctxsize.py", "tools/tests/all.zsh"],
 "produces": [], "consumes": [], "tests": ["claude/hooks/tests/test-context-size-guard.sh"]}
```

## Global Constraints

- User line with a percentage, exactly: `🛑 CONTEXT AT 342K TOKENS, 90% OF CLAUDE CODE'S LIMIT (limit 300000). …` (the rest of the line unchanged).
- Model context with a percentage, exactly: `This session's context is 342K tokens (90% of Claude Code's limit), past …` (the rest unchanged).
- The percentage is `used_percentage` rounded to a whole number (jq `round`: 89.6 → 90).
- No tap file, a tap whose `session_id` differs, a tap older than 600 s by its `received_at`, no numeric `used_percentage`, or any read error: both texts are byte-identical to today's.
- State dir rule, as `tc_env.state_dir()`: `$TC_STATE`, else `${TMPDIR:-/tmp}` with one trailing `/` removed, then `/tmux-ctl-<uid>`. The tap is `<state dir>/statusline/<session_id>.json`.
- Unchanged: the 300000 threshold (`CLAUDE_CONTEXT_WARN_TOKENS`), the once-per-50K band, the band file, the Stop/PostToolUse teammate sentence. No warning by percentage.
- The hook stays bash + jq; it never fails or writes to stderr because of the tap.

**User decisions (already made):**
- "Read the tap in the hook" (approach 1); computing a percentage from a per-model limit table is rejected.
- Display only: the percentage does not change when the hook warns.

## Review Focus

1. A tap left by an earlier run of the same session id after a restart or `/clear`: the 600 s age test is what hides it; Task 1's "stale tap (601 s)" check pins it.
2. A path-like `session_id` (`../evil`) must not read a file outside `statusline/`; Task 1's "path-like session_id" check pins it.
3. `TC_STATE` unset (the live hook's normal case) with `TMPDIR` ending in `/` (macOS always does): Task 1's "default state dir" check pins it.
4. An unreadable or half-written tap must not print to stderr or break the warning; Task 1's "garbage tap", "unreadable tap" and "stderr empty" checks pin it.
5. The real tap written by the live statusLine for a live session: Task 2's real-state check reads it read-only.

---

### Task 1: Guard shows the tap's used percentage

**Goal:** `context-size-guard.sh` adds Claude Code's rounded `used_percentage` from this session's fresh statusLine tap to both warning texts, and keeps today's texts in every other case.

**Files:**
- Modify: `claude/hooks/context-size-guard.sh` (the lines from `k=$((tokens / 1000))` through the line starting `ctx="IMPORTANT:`)
- Create: `claude/hooks/tests/test-context-size-guard.sh`

**Acceptance Criteria:**
- [ ] A fresh tap for the session with `used_percentage` 89.6 gives the user line `🛑 CONTEXT AT 342K TOKENS, 90% OF CLAUDE CODE'S LIMIT (limit 300000). Run /handoff…` and the model context `This session's context is 342K tokens (90% of Claude Code's limit), past the user's 300000-token budget.`, on UserPromptSubmit, Stop and PostToolUse.
- [ ] No tap, another session's tap, a 601 s old tap, no `received_at`, a string or null `used_percentage`, a non-JSON tap, an unreadable tap and a path-like `session_id` each give a systemMessage byte-identical to today's.
- [ ] With `TC_STATE` unset and `TMPDIR` ending in `/`, the tap under `${TMPDIR%/}/tmux-ctl-<uid>/statusline/` is found.
- [ ] stderr is empty across every run.
- [ ] `git diff claude/hooks/context-size-guard.sh` changes only the block named in Files; the threshold, band and teammate-sentence lines are untouched.

**Verify:** `bash claude/hooks/tests/test-context-size-guard.sh` → last line `pass=17 fail=0`, exit 0

**Steps:**

- [ ] **Step 1: Write the test.** Create `claude/hooks/tests/test-context-size-guard.sh` with exactly this content. Each `# mutation:` comment names the hook change that makes the check below it fail; the planner ran every one of them on 2026-12-11 against the Step 3 code.

```bash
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
    | HOME="$T/home" TC_STATE="$T/tc" CLAUDE_CTXSIZE_PY="$T/reader.py" CLAUDE_CONTEXT_GUARD_STATE="$(mktemp -d "$T/band.XXXXXX")" \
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

check "stderr empty" "$(wc -c < "$T/err" | tr -d ' ')" 0
echo "pass=$pass fail=$fail"; [ "$fail" = 0 ]
```

- [ ] **Step 2: Run it against today's hook (RED).**

Run: `bash claude/hooks/tests/test-context-size-guard.sh`
Expected: exactly 6 `FAIL` lines, all for a missing percentage: `fresh tap: user line`, `fresh tap: model context`, `fresh tap: Stop systemMessage has it`, `fresh tap: PostToolUse context has it`, `590 s old: fresh`, `default state dir: tap found`; last line `pass=11 fail=6`. Every fallback check already passes (today's text is the fallback).

- [ ] **Step 3: Change the hook.** In `claude/hooks/context-size-guard.sh`, replace the three lines from `k=$((tokens / 1000))` through the line starting `ctx="IMPORTANT: This session's context is ${k}K tokens, past` with exactly this block (the `msg=` and `ctx=` lines differ from today's only by `${pct_msg}` after `TOKENS` and `${pct_ctx}` after `tokens`):

```bash
k=$((tokens / 1000))
# Claude Code's own used percentage, from the statusLine tap (claude/statusline/agent-board-statusline) for this
# session: $TC_STATE, else ${TMPDIR:-/tmp}/tmux-ctl-<uid> (tc_env.state_dir's rule), then statusline/<sid>.json.
# Shown only when the tap is this session's, received within 600 s and numeric; any failure keeps the plain text.
pct=
case "$sid" in
  ''|*[!A-Za-z0-9-]*) ;;
  *)
    tdir="${TMPDIR:-/tmp}"
    tap="${TC_STATE:-${tdir%/}/tmux-ctl-$(id -u)}/statusline/$sid.json"
    pct=$(jq -r --arg sid "$sid" --argjson now "$(date +%s)" \
      'select(.session_id == $sid) | (.received_at | numbers) as $r | select($now - $r <= 600)
       | .context_window.used_percentage | numbers | round' "$tap" 2>/dev/null)
    case "$pct" in ''|*[!0-9]*) pct= ;; esac
    ;;
esac
pct_msg= pct_ctx=
if [ -n "$pct" ]; then
  pct_msg=", ${pct}% OF CLAUDE CODE'S LIMIT"
  pct_ctx=" (${pct}% of Claude Code's limit)"
fi
msg="🛑 CONTEXT AT ${k}K TOKENS${pct_msg} (limit ${THRESHOLD}). Run /handoff: it checkpoints the team, writes a handoff doc and asks before switching this window to a fresh orchestrator. Or /compact to stay here. (The lead may hand off on its own.)"
ctx="IMPORTANT: This session's context is ${k}K tokens${pct_ctx}, past the user's ${THRESHOLD}-token budget. If you are the agent-board lead (the orchestrator in a tmux dev session's claude window), run the agent-board:handoff skill yourself at the next safe point, with a one-line argument naming the next session's focus. Otherwise begin your reply with one short, prominent line strongly recommending the user run /handoff (it checkpoints the team, writes the doc, and asks before relaying to a fresh orchestrator in this window). Suggest a one-line /handoff argument describing what the next session should focus on. Then answer their message normally."
```

- [ ] **Step 4: Run the test (GREEN).**

Run: `bash claude/hooks/tests/test-context-size-guard.sh`
Expected: 17 `PASS` lines, last line `pass=17 fail=0`, exit 0.

- [ ] **Step 5: Run the mutations named in the test** (each on a copy, through `HOOK=`; the hook in the worktree stays as in Step 3). Example for the session-id comparison:

```bash
sed -E 's/select\(\.session_id == \$sid\) \| //' claude/hooks/context-size-guard.sh > "$TMPDIR/mut.sh"
HOOK="$TMPDIR/mut.sh" bash claude/hooks/tests/test-context-size-guard.sh | grep FAIL
```

Expected: `FAIL other session's tap: old text …` (and the others named in the comments for their mutations). Report each mutation and its FAIL lines; delete `$TMPDIR/mut.sh` afterwards.

- [ ] **Step 6: Commit.** End the message with the attribution trailer your harness specifies.

```bash
git add claude/hooks/context-size-guard.sh claude/hooks/tests/test-context-size-guard.sh
git commit -m "feat(hooks): context guard shows Claude Code's used percentage" -- claude/hooks/context-size-guard.sh claude/hooks/tests/test-context-size-guard.sh
```

```json:metadata
{"files": ["claude/hooks/context-size-guard.sh", "claude/hooks/tests/test-context-size-guard.sh"], "verifyCommand": "bash claude/hooks/tests/test-context-size-guard.sh", "acceptanceCriteria": ["fresh tap 89.6 -> '342K TOKENS, 90% OF CLAUDE CODE'S LIMIT (limit 300000)' and '342K tokens (90% of Claude Code's limit), past' on UserPromptSubmit, Stop, PostToolUse", "no tap, other session, 601 s old, no received_at, string/null used_percentage, non-JSON, unreadable, path-like session_id: systemMessage byte-identical to today's", "TC_STATE unset, TMPDIR with trailing /: tap found under ${TMPDIR%/}/tmux-ctl-<uid>/statusline", "stderr empty", "diff only in the named block"], "modelTier": "mechanical"}
```

### Task 2: Suite and real-state check

**Goal:** The hooks suite passes with the new test in it, and the changed guard shows the live statusLine tap's percentage for a real session, read-only.

**Files:**
- Test: `claude/hooks/tests/test-context-size-guard.sh` (run, not changed)
- Read: `claude/hooks/context-size-guard.sh`

**Acceptance Criteria:**
- [ ] `zsh tools/tests/all.zsh --suite hooks` prints its one verdict line with no failure, and `hooks/test-context-size-guard.sh` is among its jobs (`zsh tools/tests/all.zsh --suite hooks --list`).
- [ ] Real state, read-only: on the newest tap in the live state dir (`${TC_STATE:-${TMPDIR%/}/tmux-ctl-$(id -u)}/statusline/`), aged at most 600 s, the guard run with `CLAUDE_CONTEXT_WARN_TOKENS=1` and a scratch `CLAUDE_CONTEXT_GUARD_STATE` prints `, <round(used_percentage)>% OF CLAUDE CODE'S LIMIT`; the script prints `REAL-STATE OK`. Nothing is written to the live band dir or the tap dir.
- [ ] Today's fast tier is not slowed: `zsh tools/tests/all.zsh --tier fast --list` does not list the new test.

**Verify:** `zsh tools/tests/all.zsh --suite hooks` → its verdict line shows all jobs passed, exit 0

**Steps:**

- [ ] **Step 1: Run the hooks suite.** `zsh tools/tests/all.zsh --suite hooks; echo rc=$?` → the verdict line passes and `rc=0`. Then `zsh tools/tests/all.zsh --suite hooks --list` and `zsh tools/tests/all.zsh --tier fast --list`: the first lists `hooks/test-context-size-guard.sh`, the second does not.

- [ ] **Step 2: Real-state check.** Write this script to your scratchpad as `realstate.sh` (not into the repo) and run `bash <scratchpad>/realstate.sh claude/hooks/context-size-guard.sh; echo rc=$?` from the worktree. The planner ran it on 2026-12-11 against the Step 3 hook: `tap=ae882ce5-….json age=0s want=25%`, `got: 🛑 CONTEXT AT 98K TOKENS, 25% OF CLAUDE CODE'S LIMIT (limit 1).`, `REAL-STATE OK`, `rc=0`. Exit 2 means the newest tap is over 600 s old (no live session is updating its statusLine): run it again from a live session, do not change the script.

```bash
#!/bin/bash
# Read-only: newest real statusLine tap; the guard (threshold 1, scratch band dir) must show its rounded used_percentage.
# usage: realstate.sh <guard path>
set -u
G="$1"
d="${TC_STATE:-${TMPDIR%/}/tmux-ctl-$(id -u)}/statusline"
f=$(ls -t "$d"/*.json 2>/dev/null | head -1)
[ -n "$f" ] || { echo "no tap in $d"; exit 1; }
age=$(( $(date +%s) - $(jq -r '.received_at | floor' "$f") ))
want=$(jq -r '.context_window.used_percentage | round' "$f")
B=$(mktemp -d)
got=$(jq '{transcript_path, session_id, hook_event_name: "UserPromptSubmit"}' "$f" \
  | CLAUDE_CONTEXT_WARN_TOKENS=1 CLAUDE_CONTEXT_GUARD_STATE="$B" bash "$G" | jq -r .systemMessage)
rm -rf "$B"
echo "tap=$(basename "$f") age=${age}s want=${want}%"
echo "got: ${got%%Run /handoff*}"
[ "$age" -le 600 ] || { echo "tap older than 600 s: expect no percentage"; exit 2; }
case "$got" in *", ${want}% OF CLAUDE CODE'S LIMIT"*) echo REAL-STATE OK ;; *) echo REAL-STATE FAIL; exit 1 ;; esac
```

Expected: `REAL-STATE OK`, `rc=0`. Report the printed `tap=`, `age=`, `want=` and `got:` lines.

- [ ] **Step 3: No commit.** This task changes no file.

```json:metadata
{"files": ["claude/hooks/tests/test-context-size-guard.sh", "claude/hooks/context-size-guard.sh"], "verifyCommand": "zsh tools/tests/all.zsh --suite hooks", "acceptanceCriteria": ["all.zsh --suite hooks verdict passes; --list includes hooks/test-context-size-guard.sh", "real-state: newest live tap (<=600 s) -> guard with CLAUDE_CONTEXT_WARN_TOKENS=1 and scratch band dir prints ', <round(used_percentage)>% OF CLAUDE CODE'S LIMIT'; REAL-STATE OK; nothing written to live dirs", "--tier fast --list does not include the new test"], "modelTier": "mechanical"}
```
