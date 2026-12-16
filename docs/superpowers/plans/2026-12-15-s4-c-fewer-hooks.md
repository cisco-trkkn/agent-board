# S4 c: Fewer Hooks (one router per event) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every agent-board hook runs through one router per event (7 registrations instead of 33), the five dead hooks are gone, the three personal hooks live in the plugin, and the two nags and the startup context cost less.

**Architecture:** `claude/plugin/scripts/hook-router.py` reads the hook JSON once, picks the rows of `claude/plugin/scripts/hook-routes.tsv` (event, kind, matcher, timeout, script) that match, starts those scripts together (as Claude Code starts one event's hooks today) and combines their results in table order. `hooks.json` registers only the router, once per event and per sync/async kind. Each kept script keeps its logic and tests; the moved ones keep a `claude/hooks/<name>` symlink and defer to the router while the user's global registration still exists.

**Tech Stack:** Python 3 (router), bash/zsh hook scripts, the repo's bash hook tests (`claude/hooks/tests/test-*.sh`) and zsh suites (`tools/tests/`).

**Spec:** `docs/superpowers/specs/2026-12-15-s4-c-fewer-hooks-design.md` (evidence: `.claude/reports/measure-hooks.md`, not committed)

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-15-s4-c-fewer-hooks-design.md",
 "base": "47fd68370e2e2b3b4fc8c73bf114a9175e517cec",
 "depends_on": [],
 "writes": [
  {
   "path": "claude/plugin/scripts/hook-router.py",
   "mode": "create"
  },
  {
   "path": "claude/plugin/scripts/hook-routes.tsv",
   "mode": "create"
  },
  {
   "path": "claude/hooks/tests/test-hook-router.sh",
   "mode": "create"
  },
  {
   "path": "claude/plugin/scripts/context-size-guard.sh",
   "mode": "create"
  },
  {
   "path": "claude/plugin/scripts/spawn-record.sh",
   "mode": "create"
  },
  {
   "path": "claude/plugin/scripts/revise-claude-md-nudge.py",
   "mode": "create"
  },
  {
   "path": "claude/hooks/tests/test-personal-hooks.sh",
   "mode": "create"
  },
  {
   "path": "claude/hooks/tests/test-teammate-wait.sh",
   "mode": "create"
  },
  {
   "path": "claude/hooks/tests/test-hook-inventory.sh",
   "mode": "create"
  },
  {
   "path": "docs/superpowers/notes/2026-12-15-s4-c-hook-probe.md",
   "mode": "create"
  },
  {
   "path": "tools/tests/test_plugin.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_hook_gate.zsh",
   "mode": "modify"
  },
  {
   "path": "claude/plugin/hooks/hooks.json",
   "mode": "modify"
  },
  {
   "path": "claude/hooks/context-size-guard.sh",
   "mode": "modify"
  },
  {
   "path": "claude/hooks/spawn-record.sh",
   "mode": "modify"
  },
  {
   "path": "claude/hooks/revise-claude-md-nudge.py",
   "mode": "modify"
  },
  {
   "path": "claude/hooks/tests/test-context-size-guard.sh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_agent_env.zsh",
   "mode": "modify"
  },
  {
   "path": "claude/plugin/scripts/context-recall.sh",
   "mode": "modify"
  },
  {
   "path": "claude/hooks/task-observer-session-start.sh",
   "mode": "modify"
  },
  {
   "path": "claude/hooks/tests/test-superpowers-hook.sh",
   "mode": "modify"
  },
  {
   "path": "claude/hooks/tests/fixtures/gate-taskcreate-line.jsonl",
   "mode": "modify"
  },
  {
   "path": "claude/hooks/tests/fixtures/skill-listing-line.jsonl",
   "mode": "modify"
  },
  {
   "path": "claude/hooks/tests/fixtures/stop-input.json",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_superpowers_hook.zsh",
   "mode": "modify"
  },
  {
   "path": "claude/hooks/superpowers-hook.sh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_context_inject.zsh",
   "mode": "modify"
  },
  {
   "path": "claude/plugin/.claude-plugin/plugin.json",
   "mode": "modify"
  },
  {
   "path": "claude/plugin/scripts/context-recall-file.sh",
   "mode": "modify"
  },
  {
   "path": "claude/plugin/scripts/teammate-stop.sh",
   "mode": "modify"
  },
  {
   "path": "claude/plugin/scripts/teammate-remind.sh",
   "mode": "modify"
  },
  {
   "path": "claude/plugin/scripts/context-inject.sh",
   "mode": "modify"
  },
  {
   "path": "docs/ARCHITECTURE.md",
   "mode": "modify"
  },
  {
   "path": "docs/INSTALL.md",
   "mode": "modify"
  },
  {
   "path": "docs/superpowers/improve/protected.txt",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_improve_class.py",
   "mode": "modify"
  },
  {
   "path": "claude/settings.json",
   "mode": "modify"
  }
 ],
 "reads": [
  "docs/superpowers/specs/2026-12-15-s4-c-fewer-hooks-design.md",
  "engine/bin/hold.js",
  "board/ctxsize.py",
  "bin/tmux-ctl",
  "claude/session-settings.json",
  "tools/tests/lib.zsh",
  "tools/tests/all.zsh",
  "engine/test/improve_holds.test.js",
  "engine/test/improve_merge.test.js"
 ],
 "produces": [
  "hook-router.py",
  "hook-routes.tsv"
 ],
 "consumes": [],
 "tests": [
  "claude/hooks/tests/test-hook-router.sh",
  "claude/hooks/tests/test-context-size-guard.sh",
  "claude/hooks/tests/test-personal-hooks.sh",
  "claude/hooks/tests/test-teammate-wait.sh",
  "claude/hooks/tests/test-hook-inventory.sh",
  "tools/tests/test_plugin.zsh",
  "tools/tests/test_hook_gate.zsh",
  "tools/tests/test_agent_env.zsh",
  "tools/tests/test_context_inject.zsh",
  "board/tests/test_improve_class.py"
 ]
}
```

**Protected-path tasks:** Task 3, Task 4, Task 5, Task 6 (`claude/plugin/hooks/hooks.json`, protected by `claude/plugin/hooks/**`) and Task 15 (`docs/superpowers/improve/protected.txt`, protected by `docs/superpowers/improve/**`) run in the engine run with approval holds: each protected-file write waits for the user's tap. They keep `"leadOnly": true` in their metadata, but the engine ignores the mark and runs them as ordinary jobs.

**Post-merge tasks:** Task 16 (starts `claude -p`, which an engine job may not) and Task 17 (reads the user's `~/.claude/settings.json` and stages its diff outside the worktree) are not in the engine run or in `.tasks.json`. The lead runs them after the merge: see "Post-merge, lead-side" at the end.

## Global Constraints

- Router semantics (spec "Decided", lead's call 2026-12-15, with the planner's parallel-start change sent to the lead the same day): rows of one event and kind whose matcher matches start together; results combine in table order. PreToolUse: the first `permissionDecision: "deny"` in table order is printed as is, the other rows' output dropped; otherwise the first `ask`, else the first `allow`, with its reason. Exit 2 from any script: the router exits 2 with the first such script's stderr. `decision: "block"`: one block, every reason joined with a blank line in table order. `additionalContext` joined with a blank line, `systemMessage` with a newline. A timeout, a crash, a script that cannot start or a malformed row is logged to `AB_HOOK_ROUTER_LOG` (default `~/.local/state/agent-board/hook-router.log`) and skipped; the router's own error exits 0 silently.
- Matchers: `*` matches every tool and every event without a tool; any other matcher is a regex that must match the whole `tool_name` (`re.fullmatch`), as Claude Code's matchers do.
- Every routed script is called as `<script> --scoped` with the router's stdin bytes and environment, unchanged.
- Async rows (bash-mirror, worktree-sweep, artifact-register, spawn-record) run only under the async registrations; their output is discarded.
- No task changes what a kept hook decides or records, except Task 10 (teammate-remind skips wait stops, spec goal 1) and Task 11 (the CLAUDE.md nudge is lead-only, spec goal 1). S3 c's four hooks (handoff-arm, plan-handoff-guard, lead-stop-guard, spec-boundary-nudge) are table rows only.
- `claude/orchestrator.md` is not edited (14000-byte cap). Nothing edits `~/.claude` (Task 17 stages a diff outside it).
- Moved scripts (`context-size-guard.sh`, `spawn-record.sh`, `revise-claude-md-nudge.py`) keep working from their old paths through `claude/hooks/<name>` symlinks (the user's `~/.claude/hooks/*` links point at those paths), and exit 0 at once when run without `--scoped` while `AGENT_BOARD=1` (the router's call covers that session).
- Shell: tests are bash (`#!/bin/bash`) or zsh as their siblings; agent Bash calls run zsh (CLAUDE.md Local tooling gotchas). macOS has no `timeout` command.
- Commits: conventional with scope (`feat(hooks): …`, `test(hooks): …`, `docs(hooks): …`), path-scoped (`git add <paths>` then `git commit -- <paths>`), ending with the attribution trailer your harness specifies.
- Patches in the steps were generated from a verified run of this plan on base `47fd6837`; apply each with `git apply`. If one does not apply (the branch moved), make the same change by hand from the patch text and say so in the report.

**User decisions (already made):**
- "option 2": the full cut, from 33 registrations to about 8, merging silent hooks too (spec Why).
- "A: one router per event" (spec Why).
- The user's three personal hooks move into the plugin and run in agent-board sessions only (user's answer, 2026-12-15: "1"); plain Claude sessions lose them.
- The five dead hooks are deleted outright, not kept behind a flag (user picked option 2).
- The CLAUDE.md nudge fires for the lead only (user: "lead only").

## Before/after table

Every registration of 2026-12-15 and where it ends up (`claude/hooks/tests/test-hook-inventory.sh`, Task 14, checks this table against the files). P = `claude/plugin/hooks/hooks.json`, M = the `claude/settings.json` mirror of the user's global settings (agent-board sessions never load M; the live global file holds the M rows marked *).

| # | Was | Event, matcher (kind), timeout | Script | After |
|---|---|---|---|---|
| 1 | P | SessionStart (sync) 5 | context-inject.sh | router row; injects at most 1K tokens (Task 12) |
| 2 | P | SessionStart (sync) 5 | discord-env-scrub.sh | router row |
| 3 | P | UserPromptSubmit (sync) 5 | context-recall.sh | deleted (zero injections) |
| 4 | P | PreToolUse `*` (sync) 10 | engine-hold.sh | router row |
| 5 | P | PreToolUse `Bash` (sync) 10 | kill-guard.sh | router row |
| 6 | P | PreToolUse `Agent` (sync) 10 | agent-name-guard.sh | router row |
| 7 | P | PreToolUse `AskUserQuestion` (sync) 10 | plan-handoff-guard.sh | router row (S3 c owns its logic) |
| 8 | P | PreToolUse `AskUserQuestion` (sync) 10 | remote-ask-guard.sh | router row |
| 9 | P | PostToolUse `Bash` (async) 5 | bash-mirror.sh | router row, async |
| 10 | P | PostToolUse `Bash` (async) 5 | worktree-sweep.sh | router row, async |
| 11 | P | PostToolUse `Read\|Edit\|Write\|Grep\|Glob` (sync) 5 | context-recall-file.sh | router row |
| 12 | P | PostToolUse `Write\|Edit\|MultiEdit\|Artifact\|mcp__claude_ai_Claude_Docs__{batch,create,update}` (async) 5 | artifact-register.sh | router row, async |
| 13 | P | PostToolUse `Write\|Edit\|MultiEdit` (sync) 5 | handoff-arm.sh | router row (S3 c) |
| 14 | P | PostToolUse `SendMessage` (sync) 5 | shutdown-record.sh | router row |
| 15 | P | PostToolUse `TaskUpdate` (sync) 5 | spec-boundary-nudge.sh | router row (S3 c) |
| 16 | P | PostToolUse `*` (sync) 5 | teammate-remind.sh | router row; skips wait stops (Task 10) |
| 17 | P | Stop (sync) 10 | lead-stop-guard.sh | router row (S3 c) |
| 18 | P | Stop (sync) 5 | teammate-stop.sh | router row; records `waiting` (Task 10) |
| 19 | P | Stop (sync) 5 | teammate-remind.sh | router row; skips wait stops (Task 10) |
| 20 | P | PostToolUseFailure `Bash` (async) 5 | bash-mirror.sh | router row, async |
| 21 | M | SessionStart (sync) 10 | task-observer-session-start.sh | deleted (script gone from `~/.claude/hooks`) |
| 22 | M* | Stop (sync) 10 | revise-claude-md-nudge.py | moved to the plugin, router row; lead only (Task 11) |
| 23 | M* | Stop (sync) | superpowers-hook.sh stop-revalidate-user-gates.sh | deleted (never output); `superpowers-hook.sh` is a no-op stub until the user applies Task 17's diff |
| 24 | M* | Stop (sync) | superpowers-hook.sh stop-wait-guard.sh | deleted, as 23 |
| 25 | M* | Stop (sync) 10 | context-size-guard.sh | moved to the plugin, router row |
| 26 | M* | UserPromptSubmit (sync) 10 | context-size-guard.sh | moved, router row |
| 27 | M | PostToolUse `Bash` (async) 5 | bash-mirror.sh | duplicate of 9 (never ran twice: agent-board does not load M) |
| 28 | M | PostToolUse `Write\|Edit\|MultiEdit\|Artifact` (async) 5 | artifact-register.sh | duplicate of 12 |
| 29 | M* | PostToolUse `TaskUpdate` (sync) | superpowers-hook.sh post-task-complete-revalidate.sh | deleted, as 23 |
| 30 | M* | PostToolUse `SendMessage\|Agent` (sync) 10 | context-size-guard.sh | moved, router row |
| 31 | M* | PostToolUse `Agent` (async) 5 | spawn-record.sh | moved, router row, async |
| 32 | M | PostToolUseFailure `Bash` (async) 5 | bash-mirror.sh | duplicate of 20 |
| 33 | M | PreToolUse `Bash` (sync) 10 | kill-guard.sh | duplicate of 5 |

After: 7 registrations in P (SessionStart 10 s, UserPromptSubmit 15 s, PreToolUse 50 s, PostToolUse sync 35 s, PostToolUse async 20 s, PostToolUseFailure async 5 s, Stop 40 s; each at least the sum of its rows' timeouts), 24 table rows, no hook entries in M or the global file once the user applies the diff.

## Review Focus

1. A PreToolUse `allow` from engine-hold (`engine/bin/hold.js` prints `permissionDecision: "allow"`, "approval <id> used") must still reach Claude Code through the router, and a deny from another row must still beat it. Tests: Task 1 "allow: decision kept", "allow then deny".
2. A teammate that started a background Bash that never ends (a server) and then stops without messaging is "waiting" at every later stop, so the lead is not reminded of it. This follows the spec's rule ("a wait on a run it started"); the lead still sees the idle notice. Tests pin the normal path: Task 10 "bg run ended: lead blocked".
3. Before the user applies Task 17's diff, the global registrations of the three moved hooks still fire in every session: in an agent-board session they must not double-run with the router, in a plain session they still act (the nudge excepted: lead only). Tests: Task 7 "unscoped in agent-board: silent", "unscoped in a plain session: warns"; Task 8 the spawn-record and nudge pairs.
4. A routed script that prints plain text on an event other than SessionStart/UserPromptSubmit, or crashes, must not change the event's outcome; the router logs and skips it. Tests: Task 1 "crash", "plain stdout on Stop".
5. The moved context-size-guard resolves `board/ctxsize.py` through two symlinks (`~/.claude/hooks/…` -> `claude/hooks/…` -> `claude/plugin/scripts/…`). Test: Task 7 "real reader: warns at 342K" (no reader override).

---

### Task 1: The router, its table and its test

**Goal:** `claude/plugin/scripts/hook-router.py` and `hook-routes.tsv` (today's 20 plugin hooks as rows) exist with a test of block, deny, allow, additionalContext join, per-script timeout, crash, matcher and async handling; `hooks.json` does not use them yet.

**Files:**
- Create: `claude/plugin/scripts/hook-router.py` (executable)
- Create: `claude/plugin/scripts/hook-routes.tsv`
- Create: `claude/hooks/tests/test-hook-router.sh` (executable; not in the fast tier: it sleeps about 3 s by design)

**Acceptance Criteria:**
- [ ] `bash claude/hooks/tests/test-hook-router.sh` prints `hook-router: 46 passed, 0 failed` and exits 0.
- [ ] Each mutation named in the test's comments makes at least one check fail (run them in the RED step).
- [ ] `hook-routes.tsv` holds exactly the 20 rows of today's `hooks.json` (before/after table rows 1-20).

**Verify:** `bash claude/hooks/tests/test-hook-router.sh` → last line `hook-router: 46 passed, 0 failed`, exit 0

**Steps:**

- [ ] **Step 1: Write the test** (complete file):

```bash
cat > claude/hooks/tests/test-hook-router.sh <<'S4C_EOF'
#!/bin/bash
# Test for claude/plugin/scripts/hook-router.py: deny and block pass through, additionalContext and systemMessage
# join in table order, each script has its own timeout, a crash is logged and skipped, matchers filter by the whole
# tool_name, async rows discard output. Isolation: AB_HOOK_ROUTES points at a table of stub scripts in a temp dir,
# AB_HOOK_ROUTER_LOG at a temp log; nothing outside the temp dir is read or written.
set -u
ROUTER="${ROUTER:-$(cd "$(dirname "$0")/../.." && pwd)/plugin/scripts/hook-router.py}"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1: expected '$3', got '$2'"; fail=$((fail+1)); fi; }
export AB_HOOK_ROUTES="$T/routes.tsv" AB_HOOK_ROUTER_LOG="$T/router.log"
# stub <name> <body>: an executable bash script in the table's dir
stub() { printf '#!/bin/bash\n%s\n' "$2" > "$T/$1"; chmod +x "$T/$1"; }
# route <rows…>: write the table, one row per argument
route() { { echo "# event kind matcher timeout script"; printf '%s\n' "$@"; } > "$T/routes.tsv"; }
# go <event> <kind> <tool_name> -> router stdout in $out, stderr in $err, exit code in $rc
go() {
  printf '{"session_id":"s1","hook_event_name":"%s","tool_name":"%s"}' "$1" "$3" > "$T/in.json"
  "$ROUTER" "$1" "$2" < "$T/in.json" > "$T/out" 2> "$T/err"; rc=$?
  out=$(cat "$T/out"); err=$(cat "$T/err")
}
j() { printf '%s' "$out" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1]))' "$1" 2>/dev/null; }

stub deny.sh 'cat >/dev/null; printf "%s\n" "{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"deny\",\"permissionDecisionReason\":\"no: reason one\"}}"'
stub mark.sh 'cat >/dev/null; touch "$(dirname "$0")/marked"'
stub ctx1.sh 'cat >/dev/null; echo "{\"hookSpecificOutput\":{\"hookEventName\":\"X\",\"additionalContext\":\"c1\"}}"'
stub ctx2.sh 'cat >/dev/null; echo "{\"hookSpecificOutput\":{\"hookEventName\":\"X\",\"additionalContext\":\"c2\"},\"systemMessage\":\"m2\"}"'
stub msg1.sh 'cat >/dev/null; echo "{\"systemMessage\":\"m1\"}"'
stub block1.sh 'cat >/dev/null; echo "{\"decision\":\"block\",\"reason\":\"first reason\"}"'
stub block2.sh 'cat >/dev/null; echo "{\"decision\":\"block\",\"reason\":\"second reason\"}"'
stub exit2.sh 'cat >/dev/null; echo "denied by exit 2" >&2; exit 2'
stub crash.sh 'cat >/dev/null; echo "boom" >&2; exit 1'
stub slow.sh 'cat >/dev/null; sleep 5; echo "{\"systemMessage\":\"too late\"}"'
stub args.sh 'cat > "$(dirname "$0")/stdin.seen"; printf "%s" "$*" > "$(dirname "$0")/args.seen"'
stub allow.sh 'cat >/dev/null; echo "{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"allow\",\"permissionDecisionReason\":\"approval h1 used\"}}"'
stub ask.sh 'cat >/dev/null; echo "{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"ask\",\"permissionDecisionReason\":\"ask me\"}}"'
stub plain.sh 'cat >/dev/null; echo "plain words"'

# PreToolUse: the first deny is printed verbatim; the other rows' output is dropped
# mutation: drop the `if deny is not None:` return in main -> ctx1's context is printed instead -> "deny: output is the script's JSON as is" fails
route "PreToolUse sync * 5 ctx1.sh" "PreToolUse sync * 5 deny.sh"
go PreToolUse sync Bash
check "deny: exit 0" "$rc" 0
check "deny: output is the script's JSON as is" "$out" '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"no: reason one"}}'

# allow (engine-hold's "approval used") passes through with its reason, and later rows still run
# mutation: drop the ask/allow block at the end of main -> "allow: decision kept" fails
route "PreToolUse sync * 5 allow.sh" "PreToolUse sync * 5 mark.sh"
rm -f "$T/marked"; go PreToolUse sync Bash
check "allow: decision kept" "$(j 'd["hookSpecificOutput"]["permissionDecision"]')" allow
check "allow: reason kept" "$(j 'd["hookSpecificOutput"]["permissionDecisionReason"]')" "approval h1 used"
check "allow: event name" "$(j 'd["hookSpecificOutput"]["hookEventName"]')" PreToolUse
check "allow: later rows still run" "$([ -e "$T/marked" ] && echo ran || echo skipped)" ran
# a later deny beats an earlier allow; ask beats allow whatever the order
route "PreToolUse sync * 5 allow.sh" "PreToolUse sync * 5 deny.sh"
go PreToolUse sync Bash
check "allow then deny: the deny is printed as is" "$out" '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"no: reason one"}}'
route "PreToolUse sync * 5 allow.sh" "PreToolUse sync * 5 ask.sh"
go PreToolUse sync Bash
check "allow then ask: ask wins" "$(j 'd["hookSpecificOutput"]["permissionDecision"]')" ask

# exit 2 passes through: same code, same stderr, nothing on stdout (the other rows' output is dropped)
route "PreToolUse sync * 5 ctx1.sh" "PreToolUse sync Agent 5 exit2.sh"
go PreToolUse sync Agent
check "exit 2: router exits 2" "$rc" 2
check "exit 2: stderr copied" "$err" "denied by exit 2"
check "exit 2: other rows' output dropped" "$out" ""

# Stop: every script runs; one block carries every blocking reason joined in table order
# mutation: keep only the first reason -> "Stop: reasons joined" fails
route "Stop sync * 5 block1.sh" "Stop sync * 5 mark.sh" "Stop sync * 5 block2.sh" "Stop sync * 5 msg1.sh"
rm -f "$T/marked"; go Stop sync ""
check "Stop: decision block" "$(j 'd["decision"]')" block
check "Stop: reasons joined" "$(j 'd["reason"]')" "first reason

second reason"
check "Stop: a later recorder still runs" "$([ -e "$T/marked" ] && echo ran || echo skipped)" ran
check "Stop: systemMessage kept next to the block" "$(j 'd["systemMessage"]')" m1
route "Stop sync * 5 block2.sh"
go Stop sync ""
check "Stop: a single block keeps its reason text exactly" "$out" '{"decision": "block", "reason": "second reason"}'

# additionalContext and systemMessage join in table order, under this event's name
route "PostToolUse sync * 5 ctx1.sh" "PostToolUse sync * 5 msg1.sh" "PostToolUse sync * 5 ctx2.sh"
go PostToolUse sync Read
check "context joined in table order" "$(j 'd["hookSpecificOutput"]["additionalContext"]')" "c1

c2"
check "context carries the event name" "$(j 'd["hookSpecificOutput"]["hookEventName"]')" PostToolUse
check "systemMessage joined in table order" "$(j 'd["systemMessage"]')" "m1
m2"

# per-script timeout: the slow script is killed after its own 1 s, logged, and the next row still runs
# mutation: drop timeout= from communicate -> the run takes 5 s and the elapsed check fails
route "UserPromptSubmit sync * 1 slow.sh" "UserPromptSubmit sync * 5 ctx1.sh"
: > "$T/router.log"; t0=$(date +%s); go UserPromptSubmit sync ""; t1=$(date +%s)
check "timeout: router returns within 3 s" "$([ $((t1 - t0)) -le 3 ] && echo fast || echo slow)" fast
check "timeout: next row's context kept" "$(j 'd["hookSpecificOutput"]["additionalContext"]')" c1
check "timeout: slow script's output dropped" "$(printf '%s' "$out" | grep -c 'too late')" 0
check "timeout: logged" "$(grep -c 'UserPromptSubmit slow.sh timeout after 1s' "$T/router.log")" 1

# the matching scripts start together, as Claude Code starts one event's hooks today: two 1 s scripts take about 1 s
# mutation: join each thread right after starting it (one at a time) -> "parallel: two 1 s rows within 1.8 s" fails
stub nap1.sh 'cat >/dev/null; sleep 1; echo "{\"systemMessage\":\"n1\"}"'
stub nap2.sh 'cat >/dev/null; sleep 1; echo "{\"systemMessage\":\"n2\"}"'
route "Stop sync * 5 nap1.sh" "Stop sync * 5 nap2.sh"
t0=$(python3 -c 'import time; print(time.time())'); go Stop sync ""; t1=$(python3 -c 'import time; print(time.time())')
check "parallel: two 1 s rows within 1.8 s" "$(python3 -c 'import sys; print("fast" if float(sys.argv[2]) - float(sys.argv[1]) < 1.8 else "slow")' "$t0" "$t1")" fast
check "parallel: results still in table order" "$(j 'd["systemMessage"]')" "n1
n2"

# crash: logged and skipped, the event still gets the other rows' output
route "SessionStart sync * 5 crash.sh" "SessionStart sync * 5 ctx1.sh"
: > "$T/router.log"; go SessionStart sync ""
check "crash: exit 0" "$rc" 0
check "crash: other rows' context kept" "$(j 'd["hookSpecificOutput"]["additionalContext"]')" c1
check "crash: logged with its exit code and stderr" "$(grep -c 'SessionStart crash.sh exit 1: boom' "$T/router.log")" 1
check "crash: nothing on stderr" "$err" ""

# missing script and malformed row: logged, skipped
route "SessionStart sync * 5 nosuch.sh" "SessionStart sync * five ctx2.sh" "SessionStart sync * 5 ctx1.sh"
: > "$T/router.log"; go SessionStart sync ""
check "missing script: other rows still run" "$(j 'd["hookSpecificOutput"]["additionalContext"]')" c1
check "missing script: logged" "$(grep -c 'SessionStart nosuch.sh cannot run' "$T/router.log")" 1
check "malformed row: logged" "$(grep -c 'malformed row 3' "$T/router.log")" 1

# matcher: "*" matches everything, a regex must match the whole tool_name
# mutation: re.search instead of re.fullmatch -> "MultiEdit does not match Write|Edit" fails
route "PostToolUse sync Write|Edit 5 mark.sh"
rm -f "$T/marked"; go PostToolUse sync MultiEdit
check "matcher: MultiEdit does not match Write|Edit" "$([ -e "$T/marked" ] && echo ran || echo skipped)" skipped
rm -f "$T/marked"; go PostToolUse sync Edit
check "matcher: Edit matches Write|Edit" "$([ -e "$T/marked" ] && echo ran || echo skipped)" ran
route "PostToolUse sync Bash 5 mark.sh"
rm -f "$T/marked"; go PostToolUse sync Read
check "matcher: Read does not reach a Bash row" "$([ -e "$T/marked" ] && echo ran || echo skipped)" skipped

# kind: async rows run under async only and their output is discarded; sync rows do not run under async
route "PostToolUse async * 5 mark.sh" "PostToolUse async * 5 ctx1.sh" "PostToolUse sync * 5 ctx2.sh"
rm -f "$T/marked"; go PostToolUse async Bash
check "async: async row ran" "$([ -e "$T/marked" ] && echo ran || echo skipped)" ran
check "async: no output" "$out" ""
go PostToolUse sync Bash
check "sync: async rows left out" "$(j 'd["hookSpecificOutput"]["additionalContext"]')" c2

# every script gets --scoped and the same stdin bytes
route "Stop sync * 5 args.sh"
go Stop sync ""
check "script gets --scoped" "$(cat "$T/args.seen")" --scoped
check "script gets the same stdin" "$(cat "$T/stdin.seen")" "$(cat "$T/in.json")"

# plain stdout: context on SessionStart, dropped (and logged) on Stop
route "SessionStart sync * 5 plain.sh" "Stop sync * 5 plain.sh"
go SessionStart sync ""
check "plain stdout on SessionStart becomes context" "$(j 'd["hookSpecificOutput"]["additionalContext"]')" "plain words"
: > "$T/router.log"; go Stop sync ""
check "plain stdout on Stop: no output" "$out" ""
check "plain stdout on Stop: logged" "$(grep -c 'plain output dropped' "$T/router.log")" 1

# no matching row, garbage stdin, no arguments: exit 0, nothing printed
route "Stop sync * 5 block1.sh"
go SessionStart sync ""
check "no row: nothing printed" "$out|$rc" "|0"
echo 'not json' | "$ROUTER" PreToolUse sync > "$T/out" 2>&1; rc=$?
check "garbage stdin: exit 0, nothing printed" "$(cat "$T/out")|$rc" "|0"
"$ROUTER" < /dev/null > "$T/out" 2>&1; rc=$?
check "no arguments: exit 0, nothing printed" "$(cat "$T/out")|$rc" "|0"

echo "hook-router: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
S4C_EOF
chmod +x claude/hooks/tests/test-hook-router.sh
```

- [ ] **Step 2: Run it, see it fail:** `bash claude/hooks/tests/test-hook-router.sh` → every check FAILs (no router: `No such file or directory`).

- [ ] **Step 3: Write the router** (complete file):

```bash
cat > claude/plugin/scripts/hook-router.py <<'S4C_EOF'
#!/usr/bin/env python3
"""One router per hook event (spec docs/superpowers/specs/2026-12-15-s4-c-fewer-hooks-design.md).

Usage: hook-router.py <Event> sync|async   (one hooks.json registration per event and kind)
Reads the hook JSON on stdin once and runs every row of hook-routes.tsv (next to this file; AB_HOOK_ROUTES names
another table, whose scripts sit next to it) whose event and kind match and whose matcher matches tool_name ("*"
matches everything; otherwise the regex must match the whole tool_name). Each script runs as `<script> --scoped` with
the same stdin bytes and environment, in its own process group, under its own timeout. The matching scripts start
together, as Claude Code starts the hooks of one event today; their results are combined in table order.
Combining (sync only; async discards output):
- exit 2, any event: the first one in table order wins: its stderr is copied to stderr and the router exits 2; every
  other row's output is dropped.
- PreToolUse: the first output in table order whose hookSpecificOutput.permissionDecision is "deny" is printed as is
  and every other row's output is dropped. Otherwise the first "ask", else the first "allow", is kept with its
  permissionDecisionReason (Claude Code's own precedence: deny > ask > allow).
- "decision": "block" (Stop, PostToolUse): one block whose reason joins every blocking reason with a blank line, in
  table order.
- additionalContext: joined with a blank line in table order; systemMessage: joined with a newline.
- plain (non-JSON) stdout: additionalContext on SessionStart and UserPromptSubmit, else logged and dropped.
A timeout, a crash (exit other than 0 or 2), a script that cannot start or a malformed row is logged to
AB_HOOK_ROUTER_LOG (default ~/.local/state/agent-board/hook-router.log) and skipped. The router fails open: an error
of its own exits 0 with nothing printed.
"""
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.realpath(__file__))
PLAIN_IS_CONTEXT = ("SessionStart", "UserPromptSubmit")


def log(event, script, what):
    try:
        p = os.environ.get("AB_HOOK_ROUTER_LOG") or os.path.expanduser("~/.local/state/agent-board/hook-router.log")
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "a") as f:
            f.write("%s %s %s %s\n" % (time.strftime("%Y-%m-%dT%H:%M:%S"), event, script, " ".join(str(what).split())[:300]))
    except Exception:
        pass


def rows(table, event, kind):
    """[(script, matcher, timeout)] of the rows for this event and kind, in file order."""
    out = []
    with open(table) as f:
        for n, line in enumerate(f, 1):
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            parts = line.split()
            try:
                ev, kd, matcher, timeout, script = parts
                timeout = float(timeout)
            except ValueError:
                log(event, "-", "malformed row %d: %s" % (n, line))
                continue
            if ev == event and kd == kind:
                out.append((script, matcher, timeout))
    return out


def matches(matcher, tool):
    if matcher == "*":
        return True
    return isinstance(tool, str) and re.fullmatch(matcher, tool) is not None


def run(path, raw, timeout):
    """("ok", returncode, stdout bytes, stderr bytes), ("timeout",) after killing the process group, or ("oserror", e)."""
    try:
        p = subprocess.Popen([path, "--scoped"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                             start_new_session=True)
    except OSError as e:
        return ("oserror", e)
    try:
        out, err = p.communicate(raw, timeout=timeout)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except OSError:
            pass
        p.communicate()
        return ("timeout",)
    return ("ok", p.returncode, out, err)


def run_all(base, todo, raw):
    """Start every (script, timeout) of todo at once; their run() results, in todo's order."""
    res = [None] * len(todo)

    def one(i, script, timeout):
        res[i] = run(os.path.join(base, script), raw, timeout)

    threads = [threading.Thread(target=one, args=(i, s, t), daemon=True) for i, (s, t) in enumerate(todo)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return res


def main(argv):
    event, kind = argv[1], argv[2]
    raw = sys.stdin.buffer.read()
    try:
        tool = json.loads(raw).get("tool_name")
    except Exception:
        tool = None
    table = os.environ.get("AB_HOOK_ROUTES") or os.path.join(HERE, "hook-routes.tsv")
    base = os.path.dirname(os.path.abspath(table))
    todo = [(script, timeout) for script, matcher, timeout in rows(table, event, kind) if matches(matcher, tool)]
    results = run_all(base, todo, raw)
    ctx, msgs, reasons, decisions, deny, exit2 = [], [], [], {}, None, None
    for (script, timeout), r in zip(todo, results):
        if r[0] == "timeout":
            log(event, script, "timeout after %gs" % timeout)
            continue
        if r[0] == "oserror":
            log(event, script, "cannot run: %s" % r[1])
            continue
        rc, out, err = r[1], r[2], r[3]
        if rc == 2:
            if exit2 is None:
                exit2 = err
            continue
        if rc != 0:
            log(event, script, "exit %d: %s" % (rc, err.decode("utf-8", "replace")))
            continue
        if kind != "sync":
            continue
        text = out.decode("utf-8", "replace").strip()
        if not text:
            continue
        try:
            d = json.loads(text)
            if not isinstance(d, dict):
                raise ValueError("not an object")
        except ValueError:
            if event in PLAIN_IS_CONTEXT:
                ctx.append(text)
            else:
                log(event, script, "plain output dropped: " + text)
            continue
        hso = d.get("hookSpecificOutput") if isinstance(d.get("hookSpecificOutput"), dict) else {}
        pd = hso.get("permissionDecision") if event == "PreToolUse" else None
        if pd == "deny":
            if deny is None:
                deny = text
            continue
        if pd in ("ask", "allow") and pd not in decisions:
            decisions[pd] = str(hso.get("permissionDecisionReason") or "")
        if d.get("decision") == "block":
            reasons.append(str(d.get("reason") or ""))
        if isinstance(hso.get("additionalContext"), str) and hso["additionalContext"]:
            ctx.append(hso["additionalContext"])
        if isinstance(d.get("systemMessage"), str) and d["systemMessage"]:
            msgs.append(d["systemMessage"])
    if exit2 is not None:
        sys.stderr.write(exit2.decode("utf-8", "replace"))
        sys.stderr.flush()
        return 2
    if deny is not None:
        sys.stdout.write(deny + "\n")
        return 0
    res = {}
    if reasons:
        res["decision"] = "block"
        res["reason"] = "\n\n".join(reasons)
    if msgs:
        res["systemMessage"] = "\n".join(msgs)
    hso = {}
    for pd in ("ask", "allow"):
        if pd in decisions:
            hso = {"permissionDecision": pd, "permissionDecisionReason": decisions[pd]}
            break
    if ctx:
        hso["additionalContext"] = "\n\n".join(ctx)
    if hso:
        res["hookSpecificOutput"] = dict({"hookEventName": event}, **hso)
    if res:
        sys.stdout.write(json.dumps(res, ensure_ascii=False) + "\n")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except SystemExit:
        raise
    except BaseException:
        sys.exit(0)
S4C_EOF
chmod +x claude/plugin/scripts/hook-router.py
```

- [ ] **Step 4: Write the table** (complete file; columns are whitespace-separated, a matcher never contains a space):

```bash
cat > claude/plugin/scripts/hook-routes.tsv <<'S4C_EOF'
# hook-routes.tsv: the hooks hook-router.py runs (spec docs/superpowers/specs/2026-12-15-s4-c-fewer-hooks-design.md).
# One row per hook: event, kind, matcher, timeout, script. kind is sync or async; hooks.json registers the router once
# per event and kind. matcher is * (every tool, and every event without a tool) or a regex that must match the whole
# tool_name. timeout is that script's own limit in seconds. script is a file in this directory, run as
# `<script> --scoped`. Rows run in file order within an event and kind. To remove a hook, delete its row.
# event             kind   matcher                                    timeout  script
SessionStart        sync   *                                          5        context-inject.sh
SessionStart        sync   *                                          5        discord-env-scrub.sh
UserPromptSubmit    sync   *                                          5        context-recall.sh
PreToolUse          sync   *                                          10       engine-hold.sh
PreToolUse          sync   Bash                                       10       kill-guard.sh
PreToolUse          sync   Agent                                      10       agent-name-guard.sh
PreToolUse          sync   AskUserQuestion                            10       plan-handoff-guard.sh
PreToolUse          sync   AskUserQuestion                            10       remote-ask-guard.sh
PostToolUse         sync   Read|Edit|Write|Grep|Glob                  5        context-recall-file.sh
PostToolUse         sync   Write|Edit|MultiEdit                       5        handoff-arm.sh
PostToolUse         sync   SendMessage                                5        shutdown-record.sh
PostToolUse         sync   TaskUpdate                                 5        spec-boundary-nudge.sh
PostToolUse         sync   *                                          5        teammate-remind.sh
PostToolUse         async  Bash                                       5        bash-mirror.sh
PostToolUse         async  Bash                                       5        worktree-sweep.sh
PostToolUse         async  Write|Edit|MultiEdit|Artifact|mcp__claude_ai_Claude_Docs__batch|mcp__claude_ai_Claude_Docs__create|mcp__claude_ai_Claude_Docs__update  5  artifact-register.sh
PostToolUseFailure  async  Bash                                       5        bash-mirror.sh
Stop                sync   *                                          10       lead-stop-guard.sh
Stop                sync   *                                          5        teammate-stop.sh
Stop                sync   *                                          5        teammate-remind.sh
S4C_EOF
```

- [ ] **Step 5: Run the test, see it pass:** `bash claude/hooks/tests/test-hook-router.sh` → `hook-router: 46 passed, 0 failed`.

- [ ] **Step 6: RED check of the mutations.** For each, copy the router to a temp dir, make the change there, run `ROUTER=<copy> bash claude/hooks/tests/test-hook-router.sh` and report the FAIL lines: (a) join each thread right after starting it → "parallel: two 1 s rows within 1.8 s"; (b) delete the `if deny is not None:` return block → "deny: output is the script's JSON as is"; (c) `re.search` for `re.fullmatch` → "matcher: MultiEdit does not match Write|Edit"; (d) keep only the first block reason → "Stop: reasons joined"; (e) drop `timeout=timeout` from `communicate` → the three timeout checks; (f) replace `if pd in decisions:` with `if False:` → the allow checks.

- [ ] **Step 7: Commit**

```bash
git add claude/plugin/scripts/hook-router.py claude/plugin/scripts/hook-routes.tsv claude/hooks/tests/test-hook-router.sh
git commit -m "feat(hooks): hook-router.py and its table, not registered yet" -- claude/plugin/scripts/hook-router.py claude/plugin/scripts/hook-routes.tsv claude/hooks/tests/test-hook-router.sh
```

```json:metadata
{"files": ["claude/plugin/scripts/hook-router.py", "claude/plugin/scripts/hook-routes.tsv", "claude/hooks/tests/test-hook-router.sh"], "verifyCommand": "bash claude/hooks/tests/test-hook-router.sh", "acceptanceCriteria": ["test-hook-router.sh prints hook-router: 46 passed, 0 failed and exits 0", "each named mutation makes a check fail", "hook-routes.tsv holds exactly today's 20 plugin hooks as rows"], "modelTier": "mechanical"}
```

### Task 2: Plugin tests accept a routed registration

**Goal:** `tools/tests/test_plugin.zsh` checks each hook's event, matcher, timeout and kind whether it is registered directly in `hooks.json` or through the router (never both), and `tools/tests/test_hook_gate.zsh` accepts router commands; both pass before and after the switch.

**Files:**
- Modify: `tools/tests/test_plugin.zsh:19-107`
- Modify: `tools/tests/test_hook_gate.zsh:56`

**Acceptance Criteria:**
- [ ] `zsh tools/tests/test_plugin.zsh` and `zsh tools/tests/test_hook_gate.zsh` each end `ALL PASS` with today's `hooks.json`.
- [ ] A hook registered both directly and through the router fails its `registered` check (the helper asserts exactly one registration).
- [ ] The check "settings.json no longer registers hooks (no double run)" and lines that pin agent-board sessions not loading `claude/settings.json` are unchanged.

**Verify:** `zsh tools/tests/test_plugin.zsh && zsh tools/tests/test_hook_gate.zsh` → two `ALL PASS` lines, exit 0

**Steps:**

- [ ] **Step 1: Apply the patch**

```bash
git apply <<'S4C_EOF'
diff --git a/tools/tests/test_hook_gate.zsh b/tools/tests/test_hook_gate.zsh
index 7c454f9edc3301ef74df476a021bf43f5e20bca4..ec4936528f371407a7c9458b034183c4303a62bf 100644
--- a/tools/tests/test_hook_gate.zsh
+++ b/tools/tests/test_hook_gate.zsh
@@ -53,6 +53,6 @@ S="$R/claude/session-settings.json"
 check "settings.json exists"                         test -f "$S"
 check "settings.json has no absolute path"           test -z "$(grep -E '/(Users|home)/' "$S" 2>/dev/null)"
 HJ="$R/claude/plugin/hooks/hooks.json"   # hook registration lives in the plugin now
-check "hooks.json hooks pass --scoped"               test "$(grep -c -- '--scoped' "$HJ" 2>/dev/null)" -ge 4
+check "hooks.json commands are the router or pass --scoped" python3 -c 'import json,sys; d=json.load(open(sys.argv[1]))["hooks"]; assert all(h["command"].endswith(" --scoped") or "/scripts/hook-router.py\" " in h["command"] for v in d.values() for e in v for h in e["hooks"])' "$HJ"
 check "hooks.json has no absolute path"              test -z "$(grep -E '/(Users|home)/' "$HJ" 2>/dev/null)"
 tt_done
diff --git a/tools/tests/test_plugin.zsh b/tools/tests/test_plugin.zsh
index 93f186581d10af472d050cad542ec72c24d6a55e..457ec3fe07e52f8e6e163095401b5b3187e6b7f4 100644
--- a/tools/tests/test_plugin.zsh
+++ b/tools/tests/test_plugin.zsh
@@ -16,17 +16,35 @@ manifests() {
 }
 check "plugin manifests valid" manifests
 check "plugin.json name is agent-board" test "$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["name"])' "$P/.claude-plugin/plugin.json" 2>/dev/null)" = agent-board
-check "hooks.json uses CLAUDE_PLUGIN_ROOT/scripts for all four hooks" python3 - "$P/hooks/hooks.json" <<'PY'
+# registered <event> <kind> <matcher> <timeout> <script>: <script> runs on <event> exactly once, either from a direct
+# hooks.json entry (matcher, "${CLAUDE_PLUGIN_ROOT}/scripts/<script>" --scoped, timeout, async for kind async; no
+# matcher counts as *) or through the router (hooks.json registers hook-router.py for <event> <kind> and
+# hook-routes.tsv has the row). Both at once is a double run and fails.
+registered() { python3 - "$P/hooks/hooks.json" "$P/scripts/hook-routes.tsv" "$@" <<'PY'
 import json, sys
+hj, tsv, ev, kind, matcher, timeout, script = sys.argv[1:]
+entries = json.load(open(hj))["hooks"].get(ev, [])
+direct = [(e.get("matcher") or "*", h) for e in entries for h in e["hooks"]
+          if h["command"] == '"${CLAUDE_PLUGIN_ROOT}/scripts/%s" --scoped' % script]
+direct = [x for x in direct if x[0] == matcher and x[1].get("timeout") == int(timeout) and bool(x[1].get("async")) == (kind == "async")]
+router = [h for e in entries for h in e["hooks"] if h["command"] == '"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py" %s %s' % (ev, kind)]
+rows = [l.split() for l in open(tsv) if l.strip() and not l.lstrip().startswith("#")]
+routed = len(router) == 1 and [ev, kind, matcher, timeout, script] in rows
+assert len(direct) + int(routed) == 1, (direct, router, routed)
+PY
+}
+check "hooks.json commands are the router or a --scoped script under CLAUDE_PLUGIN_ROOT/scripts" python3 - "$P/hooks/hooks.json" <<'PY'
+import json, re, sys
 d = json.load(open(sys.argv[1]))["hooks"]
-cmds = [h["command"] for v in d.values() for e in v for h in e["hooks"]]
-want = {n: 0 for n in ("kill-guard", "bash-mirror", "artifact-register", "worktree-sweep")}
-for c in cmds:
-    assert c.startswith('"${CLAUDE_PLUGIN_ROOT}/scripts/') and c.endswith('.sh" --scoped'), c
-    for n in want:
-        if "/" + n + ".sh" in c: want[n] += 1
-assert all(want.values()), want
+for ev, v in d.items():
+    for e in v:
+        for h in e["hooks"]:
+            c = h["command"]
+            ok = c == '"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py" %s %s' % (ev, "async" if h.get("async") else "sync") \
+                or re.fullmatch(r'"\$\{CLAUDE_PLUGIN_ROOT\}/scripts/[a-z-]+\.sh" --scoped', c)
+            assert ok, c
 PY
+check "hook-router.py is executable" test -x "$P/scripts/hook-router.py"
 check "hooks.json registers the one entry module, which registers agent-status, team-band, usage-gauges, kill-guard, bash-mirror and artifact-register" python3 - "$P/hooks/hooks.json" "$P" <<'PY'
 import json, os, sys
 d = json.load(open(sys.argv[1]))
@@ -39,71 +57,44 @@ assert "./agent-status.js" in idx and "./team-band.js" in idx and "./usage-gauge
 for m in ("kill-guard", "bash-mirror", "artifact-register"):
     assert "from './%s.js'" % m in idx, m
 PY
-check "hooks.json registers engine-hold first under PreToolUse: matcher *, --scoped, timeout 10" python3 - "$P/hooks/hooks.json" <<'PY'
-import json, sys
-d = json.load(open(sys.argv[1]))["hooks"]["PreToolUse"]
-want = {"matcher": "*", "hooks": [{"type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/engine-hold.sh\" --scoped", "timeout": 10}]}
-assert d[0] == want, d[0]
-assert len([h for e in d for h in e["hooks"] if "engine-hold" in h["command"]]) == 1
-PY
-check "hooks.json registers agent-name-guard alone on PreToolUse Agent, --scoped, timeout 10" python3 - "$P/hooks/hooks.json" <<'PY'
+check "engine-hold runs first on PreToolUse (first hooks.json entry, or first PreToolUse row of the table)" python3 - "$P/hooks/hooks.json" "$P/scripts/hook-routes.tsv" <<'PY'
 import json, sys
 d = json.load(open(sys.argv[1]))["hooks"]["PreToolUse"]
-ent = [e for e in d if e["matcher"] == "Agent"]
-assert len(ent) == 1, ent
-hs = ent[0]["hooks"]
-assert len(hs) == 1 and hs[0]["command"].endswith("/scripts/agent-name-guard.sh\" --scoped") and hs[0]["timeout"] == 10, hs
+first = d[0]["hooks"][0]["command"]
+if first.endswith("/scripts/hook-router.py\" PreToolUse sync"):
+    rows = [l.split() for l in open(sys.argv[2]) if l.strip() and not l.lstrip().startswith("#")]
+    assert [r for r in rows if r[0] == "PreToolUse"][0] == ["PreToolUse", "sync", "*", "10", "engine-hold.sh"]
+else:
+    assert d[0] == {"matcher": "*", "hooks": [{"type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/engine-hold.sh\" --scoped", "timeout": 10}]}, d[0]
 PY
+check "engine-hold: PreToolUse *, timeout 10"                       registered PreToolUse sync '*' 10 engine-hold.sh
+check "kill-guard: PreToolUse Bash, timeout 10"                     registered PreToolUse sync Bash 10 kill-guard.sh
+check "agent-name-guard: PreToolUse Agent, timeout 10"              registered PreToolUse sync Agent 10 agent-name-guard.sh
+check "plan-handoff-guard: PreToolUse AskUserQuestion, timeout 10"  registered PreToolUse sync AskUserQuestion 10 plan-handoff-guard.sh
+check "remote-ask-guard: PreToolUse AskUserQuestion, timeout 10"    registered PreToolUse sync AskUserQuestion 10 remote-ask-guard.sh
 check "the retired sdd-call-guard is gone: no script, no hooks.json or plugin.json mention" zsh -c '! test -e "$1/scripts/sdd-call-guard.sh" && ! grep -q sdd-call-guard "$1/hooks/hooks.json" "$1/.claude-plugin/plugin.json"' _ "$P"
 check "agent-name-guard.sh is executable" test -x "$P/scripts/agent-name-guard.sh"
-check "hooks.json registers context-inject on SessionStart (no matcher: every source), --scoped, timeout 5" python3 - "$P/hooks/hooks.json" <<'PY'
-import json, sys
-d = json.load(open(sys.argv[1]))["hooks"]["SessionStart"]
-hit = [(e.get("matcher"), h) for e in d for h in e["hooks"] if h["command"].endswith("/scripts/context-inject.sh\" --scoped")]
-assert len(hit) == 1 and hit[0][0] is None and hit[0][1]["timeout"] == 5, hit
-PY
-check "hooks.json registers context-recall on UserPromptSubmit (no matcher), --scoped, timeout 5" python3 - "$P/hooks/hooks.json" <<'PY'
-import json, sys
-d = json.load(open(sys.argv[1]))["hooks"]["UserPromptSubmit"]
-hit = [(e.get("matcher"), h) for e in d for h in e["hooks"] if h["command"].endswith("/scripts/context-recall.sh\" --scoped")]
-assert len(hit) == 1 and hit[0][0] is None and hit[0][1]["timeout"] == 5 and not hit[0][1].get("async"), hit
-PY
+check "context-inject: SessionStart, timeout 5"                     registered SessionStart sync '*' 5 context-inject.sh
+check "discord-env-scrub: SessionStart, timeout 5"                  registered SessionStart sync '*' 5 discord-env-scrub.sh
+check "context-recall: UserPromptSubmit, timeout 5"                 registered UserPromptSubmit sync '*' 5 context-recall.sh
 check "context-recall.sh is executable" test -x "$P/scripts/context-recall.sh"
-check "hooks.json registers context-recall-file on PostToolUse Read|Edit|Write|Grep|Glob, --scoped, timeout 5, not async" python3 - "$P/hooks/hooks.json" <<'PY'
-import json, sys
-d = json.load(open(sys.argv[1]))["hooks"]["PostToolUse"]
-hit = [(e.get("matcher"), h) for e in d for h in e["hooks"] if h["command"].endswith("/scripts/context-recall-file.sh\" --scoped")]
-assert len(hit) == 1 and hit[0][0] == "Read|Edit|Write|Grep|Glob" and hit[0][1]["timeout"] == 5 and not hit[0][1].get("async"), hit
-PY
+check "context-recall-file: PostToolUse Read|Edit|Write|Grep|Glob, timeout 5, sync" registered PostToolUse sync 'Read|Edit|Write|Grep|Glob' 5 context-recall-file.sh
 check "context-recall-file.sh is executable" test -x "$P/scripts/context-recall-file.sh"
-check "hooks.json registers shutdown-record on PostToolUse SendMessage, --scoped, timeout 5, not async" python3 - "$P/hooks/hooks.json" <<'PY'
-import json, sys
-d = json.load(open(sys.argv[1]))["hooks"]["PostToolUse"]
-hit = [(e["matcher"], h) for e in d for h in e["hooks"] if h["command"].endswith("/scripts/shutdown-record.sh\" --scoped")]
-assert len(hit) == 1 and hit[0][0] == "SendMessage" and hit[0][1]["timeout"] == 5 and not hit[0][1].get("async"), hit
-PY
-check "hooks.json registers handoff-arm on PostToolUse Write|Edit|MultiEdit, --scoped, timeout 5, not async" python3 - "$P/hooks/hooks.json" <<'PY'
-import json, sys
-d = json.load(open(sys.argv[1]))["hooks"]["PostToolUse"]
-hit = [(e.get("matcher"), h) for e in d for h in e["hooks"] if h["command"].endswith("/scripts/handoff-arm.sh\" --scoped")]
-assert len(hit) == 1 and hit[0][0] == "Write|Edit|MultiEdit" and hit[0][1]["timeout"] == 5 and not hit[0][1].get("async"), hit
-PY
+check "handoff-arm: PostToolUse Write|Edit|MultiEdit, timeout 5, sync" registered PostToolUse sync 'Write|Edit|MultiEdit' 5 handoff-arm.sh
 check "handoff-arm.sh is executable" test -x "$P/scripts/handoff-arm.sh"
-check "hooks.json registers lead-stop-guard on Stop (no matcher), --scoped, timeout 10, not async" python3 - "$P/hooks/hooks.json" <<'PY'
-import json, sys
-d = json.load(open(sys.argv[1]))["hooks"]["Stop"]
-hit = [(e.get("matcher"), h) for e in d for h in e["hooks"] if h["command"].endswith("/scripts/lead-stop-guard.sh\" --scoped")]
-assert len(hit) == 1 and hit[0][0] is None and hit[0][1]["timeout"] == 10 and not hit[0][1].get("async"), hit
-PY
+check "shutdown-record: PostToolUse SendMessage, timeout 5, sync"   registered PostToolUse sync SendMessage 5 shutdown-record.sh
+check "spec-boundary-nudge: PostToolUse TaskUpdate, timeout 5, sync" registered PostToolUse sync TaskUpdate 5 spec-boundary-nudge.sh
+check "teammate-remind: PostToolUse *, timeout 5, sync"             registered PostToolUse sync '*' 5 teammate-remind.sh
+check "bash-mirror: PostToolUse Bash, timeout 5, async"             registered PostToolUse async Bash 5 bash-mirror.sh
+check "worktree-sweep: PostToolUse Bash, timeout 5, async"          registered PostToolUse async Bash 5 worktree-sweep.sh
+check "artifact-register: PostToolUse writes and docs tools, timeout 5, async" registered PostToolUse async 'Write|Edit|MultiEdit|Artifact|mcp__claude_ai_Claude_Docs__batch|mcp__claude_ai_Claude_Docs__create|mcp__claude_ai_Claude_Docs__update' 5 artifact-register.sh
+check "bash-mirror: PostToolUseFailure Bash, timeout 5, async"      registered PostToolUseFailure async Bash 5 bash-mirror.sh
+check "lead-stop-guard: Stop, timeout 10"                           registered Stop sync '*' 10 lead-stop-guard.sh
+check "teammate-stop: Stop, timeout 5"                              registered Stop sync '*' 5 teammate-stop.sh
+check "teammate-remind: Stop, timeout 5"                            registered Stop sync '*' 5 teammate-remind.sh
 check "shutdown-record.sh and lead-stop-guard.sh are executable" test -x "$P/scripts/shutdown-record.sh" -a -x "$P/scripts/lead-stop-guard.sh"
 check "settings.json no longer registers hooks (no double run)" python3 -c 'import json,sys; assert "hooks" not in json.load(open(sys.argv[1]))' "$R/claude/session-settings.json"
 check "legacy hook paths are symlinks into the plugin" zsh -c 'cd "$1/claude/hooks" && for n in kill-guard bash-mirror artifact-register worktree-sweep; do [[ -L $n.sh && $(readlink $n.sh) == ../plugin/scripts/$n.sh && -x $n.sh ]] || exit 1; done' _ "$R"
-check "hooks.json registers spec-boundary-nudge on PostToolUse TaskUpdate, --scoped, timeout 5, not async" python3 - "$P/hooks/hooks.json" <<'PY'
-import json, sys
-d = json.load(open(sys.argv[1]))["hooks"]["PostToolUse"]
-hit = [(e.get("matcher"), h) for e in d for h in e["hooks"] if h["command"].endswith("/scripts/spec-boundary-nudge.sh\" --scoped")]
-assert len(hit) == 1 and hit[0][0] == "TaskUpdate" and hit[0][1].get("timeout") == 5 and not hit[0][1].get("async"), hit
-PY
 check "spec-boundary-nudge.sh is executable and claude/hooks links to it" zsh -c '[[ -x $1/claude/plugin/scripts/spec-boundary-nudge.sh && -L $1/claude/hooks/spec-boundary-nudge.sh && $(readlink $1/claude/hooks/spec-boundary-nudge.sh) == ../plugin/scripts/spec-boundary-nudge.sh ]]' _ "$R"
 check "superpowers-hook.sh stays in claude/hooks (regular file)" test -f "$R/claude/hooks/superpowers-hook.sh" -a ! -L "$R/claude/hooks/superpowers-hook.sh"
 check "plugin ships skills and agents" zsh -c 'cd "$1" && for f in skills/tmux-orchestrator/SKILL.md skills/handoff/SKILL.md skills/handoff/agents/openai.yaml agents/effort-low.md agents/effort-medium.md agents/effort-high.md; do [[ -s $f ]] || exit 1; done' _ "$P"
S4C_EOF
```

- [ ] **Step 2: Run** `zsh tools/tests/test_plugin.zsh && zsh tools/tests/test_hook_gate.zsh` → two `ALL PASS`.

- [ ] **Step 3: Mutation (double registration):** in a scratch copy of `claude/plugin/hooks/hooks.json`, add the router registration `"\"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py\" Stop sync"` to the Stop entry next to the direct ones; run `test_plugin.zsh` against it (copy the plugin dir to a temp dir and point `P` there, or edit in place and `git checkout` the file after) → the three Stop `registered` checks FAIL. Restore the file.

- [ ] **Step 4: Commit**

```bash
git add tools/tests/test_plugin.zsh tools/tests/test_hook_gate.zsh
git commit -m "test(plugin): accept a hook registered directly or through hook-router" -- tools/tests/test_plugin.zsh tools/tests/test_hook_gate.zsh
```

```json:metadata
{"files": ["tools/tests/test_plugin.zsh", "tools/tests/test_hook_gate.zsh"], "verifyCommand": "zsh tools/tests/test_plugin.zsh && zsh tools/tests/test_hook_gate.zsh", "acceptanceCriteria": ["test_plugin.zsh and test_hook_gate.zsh end ALL PASS with today's hooks.json", "a hook registered both directly and through the router fails its registered check", "the settings.json no-hooks check and the claude/settings.json not-loaded lines are unchanged"], "modelTier": "mechanical"}
```

### Task 3: PROTECTED FILE: route SessionStart and UserPromptSubmit

**Goal:** `hooks.json` registers `hook-router.py SessionStart sync` (timeout 10) and `hook-router.py UserPromptSubmit sync` (timeout 15) instead of context-inject, discord-env-scrub and context-recall.

**Files:**
- Modify: `claude/plugin/hooks/hooks.json` (protected file: the edit raises an approval hold the user answers; the job proceeds once approved)

**Acceptance Criteria:**
- [ ] `test_plugin.zsh` and `test_hook_gate.zsh` end `ALL PASS`; context-inject, discord-env-scrub and context-recall pass their `registered` checks through the router.
- [ ] Real state: the router on a SessionStart payload, run in this worktree from the lead's tmux pane, injects the user's real context file (output contains `Shared project context`).

**Verify:** `zsh tools/tests/test_plugin.zsh && zsh tools/tests/test_hook_gate.zsh && printf '{"session_id":"s4c-probe","hook_event_name":"SessionStart","source":"startup"}' | claude/plugin/scripts/hook-router.py SessionStart sync | grep -c 'Shared project context'` → two `ALL PASS` lines then `1`

**Steps:**

- [ ] **Step 1: Apply the patch**

```bash
git apply <<'S4C_EOF'
diff --git a/claude/plugin/hooks/hooks.json b/claude/plugin/hooks/hooks.json
index b137eca0a75829137a311eaa0412e2628052d89f..3a7b1438ae597242c284bff79267514ebb06d8d6 100644
--- a/claude/plugin/hooks/hooks.json
+++ b/claude/plugin/hooks/hooks.json
@@ -4,15 +4,14 @@
     "SessionStart": [
       {
         "hooks": [
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/context-inject.sh\" --scoped", "timeout": 5 },
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/discord-env-scrub.sh\" --scoped", "timeout": 5 }
+          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py\" SessionStart sync", "timeout": 10 }
         ]
       }
     ],
     "UserPromptSubmit": [
       {
         "hooks": [
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/context-recall.sh\" --scoped", "timeout": 5 }
+          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py\" UserPromptSubmit sync", "timeout": 15 }
         ]
       }
     ],
S4C_EOF
```

- [ ] **Step 2: Run the Verify line** → `ALL PASS`, `ALL PASS`, `1`.

- [ ] **Step 3: Commit**

```bash
git add claude/plugin/hooks/hooks.json
git commit -m "feat(hooks): SessionStart and UserPromptSubmit go through hook-router" -- claude/plugin/hooks/hooks.json
```

```json:metadata
{"files": ["claude/plugin/hooks/hooks.json"], "verifyCommand": "zsh tools/tests/test_plugin.zsh && zsh tools/tests/test_hook_gate.zsh && printf '{\"session_id\":\"s4c-probe\",\"hook_event_name\":\"SessionStart\",\"source\":\"startup\"}' | claude/plugin/scripts/hook-router.py SessionStart sync | grep -c 'Shared project context'", "acceptanceCriteria": ["test_plugin.zsh and test_hook_gate.zsh end ALL PASS with the three hooks routed", "real state: the router on SessionStart injects the user's context file (Shared project context)"], "modelTier": "mechanical", "leadOnly": true, "oneDeliverable": "one hooks.json edit, two events that each have one router line"}
```

### Task 4: PROTECTED FILE: route PreToolUse

**Goal:** `hooks.json` registers `hook-router.py PreToolUse sync` (matcher `*`, timeout 50) instead of engine-hold, kill-guard, agent-name-guard, plan-handoff-guard and remote-ask-guard.

**Files:**
- Modify: `claude/plugin/hooks/hooks.json` (protected file: the edit raises an approval hold the user answers; the job proceeds once approved)

**Acceptance Criteria:**
- [ ] `test_plugin.zsh` and `test_hook_gate.zsh` end `ALL PASS`; "engine-hold runs first on PreToolUse" passes through the table.
- [ ] Real run: kill-guard's exit-2 deny passes through the router: a `pkill -f claude` payload exits 2 with kill-guard's `BLOCKED:` text on stderr (the hook only reads the payload; nothing is killed).

**Verify:** `zsh tools/tests/test_plugin.zsh && zsh tools/tests/test_hook_gate.zsh && printf '{"session_id":"s4c-probe","hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"pkill -f claude"}}' | claude/plugin/scripts/hook-router.py PreToolUse sync 2>&1 | grep -c '^BLOCKED:'` → two `ALL PASS` lines then `1`

**Steps:**

- [ ] **Step 1: Apply the patch**

```bash
git apply <<'S4C_EOF'
diff --git a/claude/plugin/hooks/hooks.json b/claude/plugin/hooks/hooks.json
index 3a7b1438ae597242c284bff79267514ebb06d8d6..144ce18f28f9cce15243479ca94d2f3ef88f01ae 100644
--- a/claude/plugin/hooks/hooks.json
+++ b/claude/plugin/hooks/hooks.json
@@ -19,26 +19,7 @@
       {
         "matcher": "*",
         "hooks": [
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/engine-hold.sh\" --scoped", "timeout": 10 }
-        ]
-      },
-      {
-        "matcher": "Bash",
-        "hooks": [
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/kill-guard.sh\" --scoped", "timeout": 10 }
-        ]
-      },
-      {
-        "matcher": "Agent",
-        "hooks": [
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/agent-name-guard.sh\" --scoped", "timeout": 10 }
-        ]
-      },
-      {
-        "matcher": "AskUserQuestion",
-        "hooks": [
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/plan-handoff-guard.sh\" --scoped", "timeout": 10 },
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/remote-ask-guard.sh\" --scoped", "timeout": 10 }
+          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py\" PreToolUse sync", "timeout": 50 }
         ]
       }
     ],
S4C_EOF
```

- [ ] **Step 2: Run the Verify line** → `ALL PASS`, `ALL PASS`, `1`.

- [ ] **Step 3: Commit**

```bash
git add claude/plugin/hooks/hooks.json
git commit -m "feat(hooks): PreToolUse goes through hook-router" -- claude/plugin/hooks/hooks.json
```

```json:metadata
{"files": ["claude/plugin/hooks/hooks.json"], "verifyCommand": "zsh tools/tests/test_plugin.zsh && zsh tools/tests/test_hook_gate.zsh && printf '{\"session_id\":\"s4c-probe\",\"hook_event_name\":\"PreToolUse\",\"tool_name\":\"Bash\",\"tool_input\":{\"command\":\"pkill -f claude\"}}' | claude/plugin/scripts/hook-router.py PreToolUse sync 2>&1 | grep -c '^BLOCKED:'", "acceptanceCriteria": ["test_plugin.zsh and test_hook_gate.zsh end ALL PASS with PreToolUse routed", "real run: kill-guard's exit-2 BLOCKED text passes through the router"], "modelTier": "mechanical", "leadOnly": true}
```

### Task 5: PROTECTED FILE: route PostToolUse and its Failure

**Goal:** `hooks.json` registers `hook-router.py PostToolUse sync` (timeout 35), `hook-router.py PostToolUse async` (timeout 20, `"async": true`) and `hook-router.py PostToolUseFailure async` (timeout 5, async), all with matcher `*`, instead of the ten direct PostToolUse/PostToolUseFailure entries.

**Files:**
- Modify: `claude/plugin/hooks/hooks.json` (protected file: the edit raises an approval hold the user answers; the job proceeds once approved)

**Acceptance Criteria:**
- [ ] `test_plugin.zsh` and `test_hook_gate.zsh` end `ALL PASS`; bash-mirror, worktree-sweep and artifact-register pass their `registered … async` checks through the router.
- [ ] Real run: the sync router on a PostToolUse `Glob` payload exits 0.

**Verify:** `zsh tools/tests/test_plugin.zsh && zsh tools/tests/test_hook_gate.zsh && printf '{"session_id":"s4c-probe","hook_event_name":"PostToolUse","tool_name":"Glob","tool_input":{"pattern":"x"},"cwd":"/nonexistent"}' | claude/plugin/scripts/hook-router.py PostToolUse sync; echo rc=$?` → two `ALL PASS` lines then `rc=0`

**Steps:**

- [ ] **Step 1: Apply the patch**

```bash
git apply <<'S4C_EOF'
diff --git a/claude/plugin/hooks/hooks.json b/claude/plugin/hooks/hooks.json
index 144ce18f28f9cce15243479ca94d2f3ef88f01ae..f1f7c47ccffda85dae5cd2fe6bea256a4fca3ffe 100644
--- a/claude/plugin/hooks/hooks.json
+++ b/claude/plugin/hooks/hooks.json
@@ -25,45 +25,10 @@
     ],
     "PostToolUse": [
       {
-        "matcher": "Bash",
-        "hooks": [
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/bash-mirror.sh\" --scoped", "timeout": 5, "async": true },
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/worktree-sweep.sh\" --scoped", "timeout": 5, "async": true }
-        ]
-      },
-      {
-        "matcher": "Read|Edit|Write|Grep|Glob",
-        "hooks": [
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/context-recall-file.sh\" --scoped", "timeout": 5 }
-        ]
-      },
-      {
-        "matcher": "Write|Edit|MultiEdit|Artifact|mcp__claude_ai_Claude_Docs__batch|mcp__claude_ai_Claude_Docs__create|mcp__claude_ai_Claude_Docs__update",
-        "hooks": [
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/artifact-register.sh\" --scoped", "timeout": 5, "async": true }
-        ]
-      },
-      {
-        "matcher": "Write|Edit|MultiEdit",
-        "hooks": [
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/handoff-arm.sh\" --scoped", "timeout": 5 }
-        ]
-      },
-      {
-        "matcher": "SendMessage",
-        "hooks": [
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/shutdown-record.sh\" --scoped", "timeout": 5 }
-        ]
-      },
-      {
-        "matcher": "TaskUpdate",
-        "hooks": [
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/spec-boundary-nudge.sh\" --scoped", "timeout": 5 }
-        ]
-      },
-      {
+        "matcher": "*",
         "hooks": [
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/teammate-remind.sh\" --scoped", "timeout": 5 }
+          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py\" PostToolUse sync", "timeout": 35 },
+          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py\" PostToolUse async", "timeout": 20, "async": true }
         ]
       }
     ],
@@ -78,9 +43,9 @@
     ],
     "PostToolUseFailure": [
       {
-        "matcher": "Bash",
+        "matcher": "*",
         "hooks": [
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/bash-mirror.sh\" --scoped", "timeout": 5, "async": true }
+          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py\" PostToolUseFailure async", "timeout": 5, "async": true }
         ]
       }
     ]
S4C_EOF
```

- [ ] **Step 2: Run the Verify line** → `ALL PASS`, `ALL PASS`, `rc=0`.

- [ ] **Step 3: Commit**

```bash
git add claude/plugin/hooks/hooks.json
git commit -m "feat(hooks): PostToolUse and PostToolUseFailure go through hook-router" -- claude/plugin/hooks/hooks.json
```

```json:metadata
{"files": ["claude/plugin/hooks/hooks.json"], "verifyCommand": "zsh tools/tests/test_plugin.zsh && zsh tools/tests/test_hook_gate.zsh && printf '{\"session_id\":\"s4c-probe\",\"hook_event_name\":\"PostToolUse\",\"tool_name\":\"Glob\",\"tool_input\":{\"pattern\":\"x\"},\"cwd\":\"/nonexistent\"}' | claude/plugin/scripts/hook-router.py PostToolUse sync; echo rc=$?", "acceptanceCriteria": ["test_plugin.zsh and test_hook_gate.zsh end ALL PASS with PostToolUse and PostToolUseFailure routed", "real run: the sync router on a PostToolUse Glob payload exits 0"], "modelTier": "mechanical", "leadOnly": true, "oneDeliverable": "one hooks.json edit; PostToolUseFailure carries one of PostToolUse's hooks"}
```

### Task 6: PROTECTED FILE: route Stop

**Goal:** `hooks.json` registers `hook-router.py Stop sync` (timeout 40) instead of lead-stop-guard, teammate-stop and teammate-remind; `hooks.json` now holds the 7 router registrations only.

**Files:**
- Modify: `claude/plugin/hooks/hooks.json` (protected file: the edit raises an approval hold the user answers; the job proceeds once approved)

**Acceptance Criteria:**
- [ ] `test_plugin.zsh` and `test_hook_gate.zsh` end `ALL PASS`.
- [ ] Every command in `hooks.json` is a `hook-router.py` command (7 of them).

**Verify:** `zsh tools/tests/test_plugin.zsh && zsh tools/tests/test_hook_gate.zsh && grep -c 'hook-router.py' claude/plugin/hooks/hooks.json && ! grep -q -- '--scoped' claude/plugin/hooks/hooks.json && echo no-scoped` → two `ALL PASS` lines, then `7`, then `no-scoped`

**Steps:**

- [ ] **Step 1: Apply the patch**

```bash
git apply <<'S4C_EOF'
diff --git a/claude/plugin/hooks/hooks.json b/claude/plugin/hooks/hooks.json
index f1f7c47ccffda85dae5cd2fe6bea256a4fca3ffe..31da3478f68ccb7813dfc5b4f40c8f958c4592b1 100644
--- a/claude/plugin/hooks/hooks.json
+++ b/claude/plugin/hooks/hooks.json
@@ -35,9 +35,7 @@
     "Stop": [
       {
         "hooks": [
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/lead-stop-guard.sh\" --scoped", "timeout": 10 },
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/teammate-stop.sh\" --scoped", "timeout": 5 },
-          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/teammate-remind.sh\" --scoped", "timeout": 5 }
+          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py\" Stop sync", "timeout": 40 }
         ]
       }
     ],
S4C_EOF
```

- [ ] **Step 2: Run the Verify line** → `ALL PASS`, `ALL PASS`, `7`, `no-scoped`.

- [ ] **Step 3: Commit**

```bash
git add claude/plugin/hooks/hooks.json
git commit -m "feat(hooks): Stop goes through hook-router; hooks.json holds only the router" -- claude/plugin/hooks/hooks.json
```

```json:metadata
{"files": ["claude/plugin/hooks/hooks.json"], "verifyCommand": "zsh tools/tests/test_plugin.zsh && zsh tools/tests/test_hook_gate.zsh && grep -c 'hook-router.py' claude/plugin/hooks/hooks.json && ! grep -q -- '--scoped' claude/plugin/hooks/hooks.json && echo no-scoped", "acceptanceCriteria": ["test_plugin.zsh and test_hook_gate.zsh end ALL PASS with Stop routed", "hooks.json holds 7 hook-router.py commands and no --scoped command"], "modelTier": "mechanical", "leadOnly": true}
```

### Task 7: Move context-size-guard into the plugin

**Goal:** `context-size-guard.sh` lives in `claude/plugin/scripts/` with three router rows (UserPromptSubmit `*`, PostToolUse `SendMessage|Agent`, Stop `*`, timeout 10, sync); `claude/hooks/context-size-guard.sh` is a symlink to it; run without `--scoped` in an agent-board session it exits at once.

**Files:**
- Modify: `claude/hooks/context-size-guard.sh` (becomes a symlink `../plugin/scripts/context-size-guard.sh`)
- Create: `claude/plugin/scripts/context-size-guard.sh` (moved, executable)
- Modify: `claude/plugin/scripts/hook-routes.tsv`, `claude/hooks/tests/test-context-size-guard.sh`, `tools/tests/test_plugin.zsh`

**Acceptance Criteria:**
- [ ] `bash claude/hooks/tests/test-context-size-guard.sh` ends `pass=20 fail=0`.
- [ ] Without `CLAUDE_CTXSIZE_PY`, the moved script finds `board/ctxsize.py` (`../../../board/` from `claude/plugin/scripts/`): "real reader: warns at 342K" passes.
- [ ] Unscoped with `AGENT_BOARD=1`: no output; unscoped with `AGENT_BOARD` empty: warns.
- [ ] `test_plugin.zsh` ends `ALL PASS` with the three `registered` checks and the symlink check for context-size-guard.

**Verify:** `bash claude/hooks/tests/test-context-size-guard.sh && zsh tools/tests/test_plugin.zsh` → `pass=20 fail=0` then `ALL PASS`

**Steps:**

- [ ] **Step 1: Move the script and leave a symlink**

```bash
git mv claude/hooks/context-size-guard.sh claude/plugin/scripts/context-size-guard.sh
ln -s ../plugin/scripts/context-size-guard.sh claude/hooks/context-size-guard.sh
```

- [ ] **Step 2: Apply the patch** (tests first in the patch order; the RED run is Step 3):

```bash
git apply <<'S4C_EOF'
diff --git a/claude/hooks/tests/test-context-size-guard.sh b/claude/hooks/tests/test-context-size-guard.sh
index b7a531a156e29e72a369bc9317e3a2ec7a61cb99..1acb77cb6e0a71b6bcbc4a9cfe0432f19d5a4c25 100644
--- a/claude/hooks/tests/test-context-size-guard.sh
+++ b/claude/hooks/tests/test-context-size-guard.sh
@@ -18,7 +18,7 @@ tap() { printf '{"session_id":"%s","received_at":%s,"context_window":{"used_perc
 run() {
   jq -n --arg t "$T/transcript.jsonl" --arg s "$2" --arg e "$1" '{transcript_path:$t, session_id:$s, hook_event_name:$e}' \
     | HOME="$T/home" TC_STATE="$T/tc" CLAUDE_CTXSIZE_PY="$T/reader.py" CLAUDE_CONTEXT_GUARD_STATE="$(mktemp -d "$T/band.XXXXXX")" \
-      bash "$H" 2>>"$T/err"
+      bash "$H" --scoped 2>>"$T/err"
 }
 sm() { printf '%s' "$1" | jq -r "$2" 2>/dev/null; }
 PLAIN_MSG="🛑 CONTEXT AT 342K TOKENS (limit 300000). Run /handoff: it checkpoints the team, writes a handoff doc and asks before switching this window to a fresh orchestrator. Or /compact to stay here. (The lead may hand off on its own.)"
@@ -71,8 +71,24 @@ check "path-like session_id: old text" "$(sm "$(run UserPromptSubmit ../evil)" .
 mkdir -p "$T/tmp/tmux-ctl-$(id -u)/statusline"
 printf '{"session_id":"s10","received_at":%s,"context_window":{"used_percentage":12.4}}\n' "$NOW" > "$T/tmp/tmux-ctl-$(id -u)/statusline/s10.json"
 o=$(jq -n --arg t "$T/transcript.jsonl" '{transcript_path:$t, session_id:"s10", hook_event_name:"UserPromptSubmit"}' \
-  | env -u TC_STATE HOME="$T/home" TMPDIR="$T/tmp/" CLAUDE_CTXSIZE_PY="$T/reader.py" CLAUDE_CONTEXT_GUARD_STATE="$T/bandx" bash "$H" 2>>"$T/err")
+  | env -u TC_STATE HOME="$T/home" TMPDIR="$T/tmp/" CLAUDE_CTXSIZE_PY="$T/reader.py" CLAUDE_CONTEXT_GUARD_STATE="$T/bandx" bash "$H" --scoped 2>>"$T/err")
 check "default state dir: tap found" "$(sm "$o" .systemMessage | grep -cF ', 12% OF')" 1
 
+# dedupe (S4 c): the user's global registration (no --scoped) is silent in an agent-board session (AGENT_BOARD=1) and
+# still warns in a plain one. mutation: drop the dedupe line in context-size-guard.sh -> "unscoped in agent-board: silent" fails
+unscoped() {
+  jq -n --arg t "$T/transcript.jsonl" '{transcript_path:$t, session_id:"s11", hook_event_name:"UserPromptSubmit"}' \
+    | env AGENT_BOARD="$1" HOME="$T/home" TC_STATE="$T/tc" CLAUDE_CTXSIZE_PY="$T/reader.py" CLAUDE_CONTEXT_GUARD_STATE="$(mktemp -d "$T/band.XXXXXX")" \
+      bash "$H" 2>>"$T/err"
+}
+check "unscoped in agent-board: silent" "$(unscoped 1)" ""
+check "unscoped in a plain session: warns" "$(sm "$(unscoped '')" .systemMessage | grep -c 'CONTEXT AT 342K')" 1
+# the real token reader (no CLAUDE_CTXSIZE_PY) resolves from the moved script: claude/plugin/scripts/ -> ../../../board/ctxsize.py
+# mutation: keep ../../board in context-size-guard.sh -> "real reader: warns at 342K" fails (no reader, silent exit 0)
+printf '%s\n' '{"type":"assistant","requestId":"r1","message":{"usage":{"input_tokens":342000,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"output_tokens":1}}}' > "$T/real.jsonl"
+o=$(jq -n --arg t "$T/real.jsonl" '{transcript_path:$t, session_id:"s12", hook_event_name:"UserPromptSubmit"}' \
+  | HOME="$T/home" TC_STATE="$T/tc" CLAUDE_CONTEXT_GUARD_STATE="$(mktemp -d "$T/band.XXXXXX")" bash "$H" --scoped 2>>"$T/err")
+check "real reader: warns at 342K" "$(sm "$o" .systemMessage | grep -c 'CONTEXT AT 342K')" 1
+
 check "stderr empty" "$(wc -c < "$T/err" | tr -d ' ')" 0
 echo "pass=$pass fail=$fail"; [ "$fail" = 0 ]
diff --git a/claude/plugin/scripts/context-size-guard.sh b/claude/plugin/scripts/context-size-guard.sh
index 0b7effa6f551d2fd344a742f62242d91f99952f1..32d24c06efc3b1339f3f4e3dce663730dceac27b 100755
--- a/claude/plugin/scripts/context-size-guard.sh
+++ b/claude/plugin/scripts/context-size-guard.sh
@@ -10,6 +10,9 @@
 # Threshold override: export CLAUDE_CONTEXT_WARN_TOKENS=400000
 THRESHOLD="${CLAUDE_CONTEXT_WARN_TOKENS:-300000}"
 
+# dedupe (S4 c): the router's call (--scoped) covers agent-board sessions; the user's global registration defers to it
+# until its hook entries are removed (spec 2026-12-15-s4-c-fewer-hooks goal 5)
+[[ "$1" == --scoped || "$AGENT_BOARD" != 1 ]] || exit 0
 input=$(cat)
 transcript=$(printf '%s' "$input" | jq -r '.transcript_path // empty')
 sid=$(printf '%s' "$input" | jq -r '.session_id // empty')
@@ -19,7 +22,7 @@ event=$(printf '%s' "$input" | jq -r '.hook_event_name // "UserPromptSubmit"')
 # Context size = everything sent as input on the latest main-thread assistant turn. board/ctxsize.py holds the rule;
 # CLAUDE_CTXSIZE_PY points at another reader (tests). This file is reached through a symlink, hence realpath.
 self=$(realpath "$0" 2>/dev/null || printf '%s' "$0")
-reader="${CLAUDE_CTXSIZE_PY:-$(dirname "$self")/../../board/ctxsize.py}"
+reader="${CLAUDE_CTXSIZE_PY:-$(dirname "$self")/../../../board/ctxsize.py}"   # self is claude/plugin/scripts/
 tokens=$(python3 -I "$reader" last "$transcript" 2>/dev/null)
 case "$tokens" in ''|*[!0-9]*) exit 0 ;; esac
 sdir="${CLAUDE_CONTEXT_GUARD_STATE:-$HOME/.local/state/agent-board/context-guard}"
diff --git a/claude/plugin/scripts/hook-routes.tsv b/claude/plugin/scripts/hook-routes.tsv
index 2ea53eb81a7906cf06d81080b39d5c5d53743586..cab96b1d0de9ab04afdf7e4ac51a9eefd0cad51c 100644
--- a/claude/plugin/scripts/hook-routes.tsv
+++ b/claude/plugin/scripts/hook-routes.tsv
@@ -7,6 +7,7 @@
 SessionStart        sync   *                                          5        context-inject.sh
 SessionStart        sync   *                                          5        discord-env-scrub.sh
 UserPromptSubmit    sync   *                                          5        context-recall.sh
+UserPromptSubmit    sync   *                                          10       context-size-guard.sh
 PreToolUse          sync   *                                          10       engine-hold.sh
 PreToolUse          sync   Bash                                       10       kill-guard.sh
 PreToolUse          sync   Agent                                      10       agent-name-guard.sh
@@ -17,6 +18,7 @@ PostToolUse         sync   Write|Edit|MultiEdit                       5        h
 PostToolUse         sync   SendMessage                                5        shutdown-record.sh
 PostToolUse         sync   TaskUpdate                                 5        spec-boundary-nudge.sh
 PostToolUse         sync   *                                          5        teammate-remind.sh
+PostToolUse         sync   SendMessage|Agent                          10       context-size-guard.sh
 PostToolUse         async  Bash                                       5        bash-mirror.sh
 PostToolUse         async  Bash                                       5        worktree-sweep.sh
 PostToolUse         async  Write|Edit|MultiEdit|Artifact|mcp__claude_ai_Claude_Docs__batch|mcp__claude_ai_Claude_Docs__create|mcp__claude_ai_Claude_Docs__update  5  artifact-register.sh
@@ -24,3 +26,4 @@ PostToolUseFailure  async  Bash                                       5        b
 Stop                sync   *                                          10       lead-stop-guard.sh
 Stop                sync   *                                          5        teammate-stop.sh
 Stop                sync   *                                          5        teammate-remind.sh
+Stop                sync   *                                          10       context-size-guard.sh
diff --git a/tools/tests/test_plugin.zsh b/tools/tests/test_plugin.zsh
index 457ec3fe07e52f8e6e163095401b5b3187e6b7f4..046113c5c7d2a4db7941a6a7901bd7d78d45c7a0 100644
--- a/tools/tests/test_plugin.zsh
+++ b/tools/tests/test_plugin.zsh
@@ -92,9 +92,12 @@ check "bash-mirror: PostToolUseFailure Bash, timeout 5, async"      registered P
 check "lead-stop-guard: Stop, timeout 10"                           registered Stop sync '*' 10 lead-stop-guard.sh
 check "teammate-stop: Stop, timeout 5"                              registered Stop sync '*' 5 teammate-stop.sh
 check "teammate-remind: Stop, timeout 5"                            registered Stop sync '*' 5 teammate-remind.sh
+check "context-size-guard: UserPromptSubmit, timeout 10"            registered UserPromptSubmit sync '*' 10 context-size-guard.sh
+check "context-size-guard: PostToolUse SendMessage|Agent, timeout 10, sync" registered PostToolUse sync 'SendMessage|Agent' 10 context-size-guard.sh
+check "context-size-guard: Stop, timeout 10"                        registered Stop sync '*' 10 context-size-guard.sh
 check "shutdown-record.sh and lead-stop-guard.sh are executable" test -x "$P/scripts/shutdown-record.sh" -a -x "$P/scripts/lead-stop-guard.sh"
 check "settings.json no longer registers hooks (no double run)" python3 -c 'import json,sys; assert "hooks" not in json.load(open(sys.argv[1]))' "$R/claude/session-settings.json"
-check "legacy hook paths are symlinks into the plugin" zsh -c 'cd "$1/claude/hooks" && for n in kill-guard bash-mirror artifact-register worktree-sweep; do [[ -L $n.sh && $(readlink $n.sh) == ../plugin/scripts/$n.sh && -x $n.sh ]] || exit 1; done' _ "$R"
+check "legacy hook paths are symlinks into the plugin" zsh -c 'cd "$1/claude/hooks" && for n in kill-guard bash-mirror artifact-register worktree-sweep context-size-guard; do [[ -L $n.sh && $(readlink $n.sh) == ../plugin/scripts/$n.sh && -x $n.sh ]] || exit 1; done' _ "$R"
 check "spec-boundary-nudge.sh is executable and claude/hooks links to it" zsh -c '[[ -x $1/claude/plugin/scripts/spec-boundary-nudge.sh && -L $1/claude/hooks/spec-boundary-nudge.sh && $(readlink $1/claude/hooks/spec-boundary-nudge.sh) == ../plugin/scripts/spec-boundary-nudge.sh ]]' _ "$R"
 check "superpowers-hook.sh stays in claude/hooks (regular file)" test -f "$R/claude/hooks/superpowers-hook.sh" -a ! -L "$R/claude/hooks/superpowers-hook.sh"
 check "plugin ships skills and agents" zsh -c 'cd "$1" && for f in skills/tmux-orchestrator/SKILL.md skills/handoff/SKILL.md skills/handoff/agents/openai.yaml agents/effort-low.md agents/effort-medium.md agents/effort-high.md; do [[ -s $f ]] || exit 1; done' _ "$P"
S4C_EOF
```

- [ ] **Step 3: RED check of the mutations:** (a) in `claude/plugin/scripts/context-size-guard.sh` change `../../../board` back to `../../board` → "real reader: warns at 342K" FAILs; (b) delete its `[[ "$1" == --scoped || "$AGENT_BOARD" != 1 ]] || exit 0` line → "unscoped in agent-board: silent" FAILs. Restore both; rerun → `pass=20 fail=0`.

- [ ] **Step 4: Run the Verify line** → `pass=20 fail=0`, `ALL PASS`.

- [ ] **Step 5: Commit**

```bash
git add claude/hooks/context-size-guard.sh claude/plugin/scripts/context-size-guard.sh claude/plugin/scripts/hook-routes.tsv claude/hooks/tests/test-context-size-guard.sh tools/tests/test_plugin.zsh
git commit -m "feat(hooks): context-size-guard moves into the plugin, three router rows" -- claude/hooks/context-size-guard.sh claude/plugin/scripts/context-size-guard.sh claude/plugin/scripts/hook-routes.tsv claude/hooks/tests/test-context-size-guard.sh tools/tests/test_plugin.zsh
```

```json:metadata
{"files": ["claude/hooks/context-size-guard.sh", "claude/plugin/scripts/context-size-guard.sh", "claude/plugin/scripts/hook-routes.tsv", "claude/hooks/tests/test-context-size-guard.sh", "tools/tests/test_plugin.zsh"], "verifyCommand": "bash claude/hooks/tests/test-context-size-guard.sh && zsh tools/tests/test_plugin.zsh", "acceptanceCriteria": ["test-context-size-guard.sh ends pass=20 fail=0", "real reader: warns at 342K passes without CLAUDE_CTXSIZE_PY", "unscoped with AGENT_BOARD=1 is silent, unscoped in a plain session warns", "test_plugin.zsh ALL PASS with three registered checks and the symlink check"], "modelTier": "mechanical"}
```

### Task 8: Move spawn-record and the nudge into the plugin

**Goal:** `spawn-record.sh` (PostToolUse `Agent`, async, 5) and `revise-claude-md-nudge.py` (Stop `*`, sync, 10) live in `claude/plugin/scripts/` as router rows, with `claude/hooks/<name>` symlinks; each exits at once when run without `--scoped` in an agent-board session.

**Files:**
- Modify: `claude/hooks/spawn-record.sh`, `claude/hooks/revise-claude-md-nudge.py` (become symlinks)
- Create: `claude/plugin/scripts/spawn-record.sh`, `claude/plugin/scripts/revise-claude-md-nudge.py` (moved, executable)
- Create: `claude/hooks/tests/test-personal-hooks.sh`
- Modify: `claude/plugin/scripts/hook-routes.tsv`, `tools/tests/test_plugin.zsh`, `tools/tests/test_agent_env.zsh`

**Acceptance Criteria:**
- [ ] `bash claude/hooks/tests/test-personal-hooks.sh` ends `personal-hooks: 6 passed, 0 failed`.
- [ ] `test_plugin.zsh` ends `ALL PASS` (spawn-record and nudge `registered`, nudge executable and linked).
- [ ] `test_agent_env.zsh` ends `ALL PASS` (its nudge calls pass `--scoped` and the lead's environment).

**Verify:** `bash claude/hooks/tests/test-personal-hooks.sh && zsh tools/tests/test_plugin.zsh && zsh tools/tests/test_agent_env.zsh` → `personal-hooks: 6 passed, 0 failed`, then two `ALL PASS`

**Steps:**

- [ ] **Step 1: Move both scripts and leave symlinks**

```bash
git mv claude/hooks/spawn-record.sh claude/plugin/scripts/spawn-record.sh
git mv claude/hooks/revise-claude-md-nudge.py claude/plugin/scripts/revise-claude-md-nudge.py
ln -s ../plugin/scripts/spawn-record.sh claude/hooks/spawn-record.sh
ln -s ../plugin/scripts/revise-claude-md-nudge.py claude/hooks/revise-claude-md-nudge.py
chmod +x claude/plugin/scripts/revise-claude-md-nudge.py
```

- [ ] **Step 2: Write the test** (complete file):

```bash
cat > claude/hooks/tests/test-personal-hooks.sh <<'S4C_EOF'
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
    | env AGENT_BOARD="$1" AGENT_BOARD_LEAD=1 TC_TEAMMATE_ARGS_FILE="$T/lead.args" HOME="$T/home" python3 "$D/revise-claude-md-nudge.py" ${3:-}
}
check "nudge --scoped in agent-board: blocks" "$(nudge 1 n1 --scoped | grep -c '"block"')" 1
check "nudge unscoped in agent-board: silent" "$(nudge 1 n2)" ""
check "nudge via the router's path is executable" "$([ -x "$D/../plugin/scripts/revise-claude-md-nudge.py" ] && echo yes)" yes

echo "personal-hooks: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
S4C_EOF
chmod +x claude/hooks/tests/test-personal-hooks.sh
```

- [ ] **Step 3: Run it, see it fail:** `bash claude/hooks/tests/test-personal-hooks.sh` → "spawn-record unscoped in agent-board: nothing written" and "nudge unscoped in agent-board: silent" FAIL (no dedupe yet).

- [ ] **Step 4: Apply the patch**

```bash
git apply <<'S4C_EOF'
diff --git a/claude/plugin/scripts/hook-routes.tsv b/claude/plugin/scripts/hook-routes.tsv
index cab96b1d0de9ab04afdf7e4ac51a9eefd0cad51c..fc9ba29d8bce56d270848c3322500bc3141f990b 100644
--- a/claude/plugin/scripts/hook-routes.tsv
+++ b/claude/plugin/scripts/hook-routes.tsv
@@ -22,8 +22,10 @@ PostToolUse         sync   SendMessage|Agent                          10       c
 PostToolUse         async  Bash                                       5        bash-mirror.sh
 PostToolUse         async  Bash                                       5        worktree-sweep.sh
 PostToolUse         async  Write|Edit|MultiEdit|Artifact|mcp__claude_ai_Claude_Docs__batch|mcp__claude_ai_Claude_Docs__create|mcp__claude_ai_Claude_Docs__update  5  artifact-register.sh
+PostToolUse         async  Agent                                      5        spawn-record.sh
 PostToolUseFailure  async  Bash                                       5        bash-mirror.sh
 Stop                sync   *                                          10       lead-stop-guard.sh
 Stop                sync   *                                          5        teammate-stop.sh
 Stop                sync   *                                          5        teammate-remind.sh
+Stop                sync   *                                          10       revise-claude-md-nudge.py
 Stop                sync   *                                          10       context-size-guard.sh
diff --git a/claude/plugin/scripts/revise-claude-md-nudge.py b/claude/plugin/scripts/revise-claude-md-nudge.py
index 2b75c3e40af55b12e5d515eadc2b37806238534c..fa9c2d2dc6c64aa0c830735fe37eb10d96062caf 100755
--- a/claude/plugin/scripts/revise-claude-md-nudge.py
+++ b/claude/plugin/scripts/revise-claude-md-nudge.py
@@ -17,6 +17,10 @@ MARKER_DIR = Path.home() / ".claude" / "state" / "revise-claude-md"
 
 
 def main() -> int:
+    # dedupe (S4 c): the router's call (--scoped) covers agent-board sessions; the user's global registration defers to
+    # it until its hook entries are removed (spec 2026-12-15-s4-c-fewer-hooks goal 5)
+    if "--scoped" not in sys.argv[1:] and os.environ.get("AGENT_BOARD") == "1":
+        return 0
     if os.environ.get("CLAUDE_MD_REVISE_HOOK", "1") == "0":
         return 0
     try:
diff --git a/claude/plugin/scripts/spawn-record.sh b/claude/plugin/scripts/spawn-record.sh
index 32b2b9675b89a8bb5c1b0fed6ce8cb1d6421fe20..f9732a9ed74c7778d2c9d7dcf89cc595f0188b6b 100755
--- a/claude/plugin/scripts/spawn-record.sh
+++ b/claude/plugin/scripts/spawn-record.sh
@@ -1,6 +1,9 @@
 #!/usr/bin/env bash
 # PostToolUse(Agent) hook, async: one line per teammate/subagent spawn in spawns.jsonl
 # {ts, lead_session, name, subagent_type, model, tier, reason}. Fails open.
+# dedupe (S4 c): the router's call (--scoped) covers agent-board sessions; the user's global registration defers to it
+# until its hook entries are removed (spec 2026-12-15-s4-c-fewer-hooks goal 5)
+[[ "$1" == --scoped || "$AGENT_BOARD" != 1 ]] || exit 0
 out="${AGENT_BOARD_SPAWNS:-$HOME/.local/state/agent-board/spawns.jsonl}"
 payload=$(cat)
 src=$(cat <<'PY'
diff --git a/tools/tests/test_agent_env.zsh b/tools/tests/test_agent_env.zsh
index 6b2559a089c5d5f57c90b5372566a1c542c8dc4b..d285d84a5e6fe204a4a489fb155ed318b763596d 100644
--- a/tools/tests/test_agent_env.zsh
+++ b/tools/tests/test_agent_env.zsh
@@ -52,10 +52,11 @@ check "dirty zsh pane: the worker sees no leak name (found: $(leaknames))" test
 
 # hook honours the opt-out: exit 0, no output, even on a long session
 tr="$TT_DIR/long.jsonl"; for i in {1..60}; do print -r -- '{"type": "tool_use"}'; done > "$tr"
+print -r -- "claude --dangerously-skip-permissions" > "$TT_DIR/lead.args"   # the lead's args: no --agent-name (S4 c: the nudge is lead-only)
 payload="{\"session_id\":\"envtest\",\"transcript_path\":\"$tr\"}"
-out="$(print -r -- "$payload" | HOME="$TT_DIR/home" CLAUDE_MD_REVISE_HOOK=0 python3 "$hook")"; rc=$?
+out="$(print -r -- "$payload" | HOME="$TT_DIR/home" CLAUDE_MD_REVISE_HOOK=0 AGENT_BOARD_LEAD=1 TC_TEAMMATE_ARGS_FILE="$TT_DIR/lead.args" python3 "$hook" --scoped)"; rc=$?
 check "hook opt-out: exit 0"        test $rc -eq 0
 check "hook opt-out: no output"     test -z "$out"
-out="$(print -r -- "$payload" | HOME="$TT_DIR/home" python3 "$hook")"
+out="$(print -r -- "$payload" | HOME="$TT_DIR/home" AGENT_BOARD_LEAD=1 TC_TEAMMATE_ARGS_FILE="$TT_DIR/lead.args" python3 "$hook" --scoped)"
 check "hook control: blocks without opt-out" grep -q '"block"' <<<"$out"
 tt_done
diff --git a/tools/tests/test_plugin.zsh b/tools/tests/test_plugin.zsh
index 046113c5c7d2a4db7941a6a7901bd7d78d45c7a0..f1b7a9e108df35ffe683f26dd842cc9f1feb4d57 100644
--- a/tools/tests/test_plugin.zsh
+++ b/tools/tests/test_plugin.zsh
@@ -95,9 +95,12 @@ check "teammate-remind: Stop, timeout 5"                            registered S
 check "context-size-guard: UserPromptSubmit, timeout 10"            registered UserPromptSubmit sync '*' 10 context-size-guard.sh
 check "context-size-guard: PostToolUse SendMessage|Agent, timeout 10, sync" registered PostToolUse sync 'SendMessage|Agent' 10 context-size-guard.sh
 check "context-size-guard: Stop, timeout 10"                        registered Stop sync '*' 10 context-size-guard.sh
+check "spawn-record: PostToolUse Agent, timeout 5, async"           registered PostToolUse async Agent 5 spawn-record.sh
+check "revise-claude-md-nudge: Stop, timeout 10"                    registered Stop sync '*' 10 revise-claude-md-nudge.py
+check "revise-claude-md-nudge.py is executable and claude/hooks links to it" zsh -c '[[ -x $1/claude/plugin/scripts/revise-claude-md-nudge.py && -L $1/claude/hooks/revise-claude-md-nudge.py && $(readlink $1/claude/hooks/revise-claude-md-nudge.py) == ../plugin/scripts/revise-claude-md-nudge.py ]]' _ "$R"
 check "shutdown-record.sh and lead-stop-guard.sh are executable" test -x "$P/scripts/shutdown-record.sh" -a -x "$P/scripts/lead-stop-guard.sh"
 check "settings.json no longer registers hooks (no double run)" python3 -c 'import json,sys; assert "hooks" not in json.load(open(sys.argv[1]))' "$R/claude/session-settings.json"
-check "legacy hook paths are symlinks into the plugin" zsh -c 'cd "$1/claude/hooks" && for n in kill-guard bash-mirror artifact-register worktree-sweep context-size-guard; do [[ -L $n.sh && $(readlink $n.sh) == ../plugin/scripts/$n.sh && -x $n.sh ]] || exit 1; done' _ "$R"
+check "legacy hook paths are symlinks into the plugin" zsh -c 'cd "$1/claude/hooks" && for n in kill-guard bash-mirror artifact-register worktree-sweep context-size-guard spawn-record; do [[ -L $n.sh && $(readlink $n.sh) == ../plugin/scripts/$n.sh && -x $n.sh ]] || exit 1; done' _ "$R"
 check "spec-boundary-nudge.sh is executable and claude/hooks links to it" zsh -c '[[ -x $1/claude/plugin/scripts/spec-boundary-nudge.sh && -L $1/claude/hooks/spec-boundary-nudge.sh && $(readlink $1/claude/hooks/spec-boundary-nudge.sh) == ../plugin/scripts/spec-boundary-nudge.sh ]]' _ "$R"
 check "superpowers-hook.sh stays in claude/hooks (regular file)" test -f "$R/claude/hooks/superpowers-hook.sh" -a ! -L "$R/claude/hooks/superpowers-hook.sh"
 check "plugin ships skills and agents" zsh -c 'cd "$1" && for f in skills/tmux-orchestrator/SKILL.md skills/handoff/SKILL.md skills/handoff/agents/openai.yaml agents/effort-low.md agents/effort-medium.md agents/effort-high.md; do [[ -s $f ]] || exit 1; done' _ "$P"
S4C_EOF
```

- [ ] **Step 5: Run the Verify line** → `personal-hooks: 6 passed, 0 failed`, `ALL PASS`, `ALL PASS`.

- [ ] **Step 6: Commit**

```bash
git add claude/hooks/spawn-record.sh claude/hooks/revise-claude-md-nudge.py claude/plugin/scripts/spawn-record.sh claude/plugin/scripts/revise-claude-md-nudge.py claude/hooks/tests/test-personal-hooks.sh claude/plugin/scripts/hook-routes.tsv tools/tests/test_plugin.zsh tools/tests/test_agent_env.zsh
git commit -m "feat(hooks): spawn-record and the CLAUDE.md nudge move into the plugin" -- claude/hooks/spawn-record.sh claude/hooks/revise-claude-md-nudge.py claude/plugin/scripts/spawn-record.sh claude/plugin/scripts/revise-claude-md-nudge.py claude/hooks/tests/test-personal-hooks.sh claude/plugin/scripts/hook-routes.tsv tools/tests/test_plugin.zsh tools/tests/test_agent_env.zsh
```

```json:metadata
{"files": ["claude/hooks/spawn-record.sh", "claude/hooks/revise-claude-md-nudge.py", "claude/plugin/scripts/spawn-record.sh", "claude/plugin/scripts/revise-claude-md-nudge.py", "claude/hooks/tests/test-personal-hooks.sh", "claude/plugin/scripts/hook-routes.tsv", "tools/tests/test_plugin.zsh", "tools/tests/test_agent_env.zsh"], "verifyCommand": "bash claude/hooks/tests/test-personal-hooks.sh && zsh tools/tests/test_plugin.zsh && zsh tools/tests/test_agent_env.zsh", "acceptanceCriteria": ["test-personal-hooks.sh ends personal-hooks: 6 passed, 0 failed", "test_plugin.zsh ALL PASS with spawn-record and nudge registered, nudge executable and linked", "test_agent_env.zsh ALL PASS"], "modelTier": "mechanical"}
```

### Task 9: Delete the dead hooks

**Goal:** context-recall (script, row, tests), `task-observer-session-start.sh`, and the superpowers example hooks' wrapper tests are gone; `claude/hooks/superpowers-hook.sh` is a no-op stub until the user's global settings stop calling it.

**Files:**
- Delete: `claude/plugin/scripts/context-recall.sh`, `claude/hooks/task-observer-session-start.sh`, `claude/hooks/tests/test-superpowers-hook.sh`, `claude/hooks/tests/fixtures/gate-taskcreate-line.jsonl`, `claude/hooks/tests/fixtures/skill-listing-line.jsonl`, `claude/hooks/tests/fixtures/stop-input.json`, `tools/tests/test_superpowers_hook.zsh`
- Modify: `claude/hooks/superpowers-hook.sh` (stub), `claude/plugin/scripts/hook-routes.tsv`, `tools/tests/test_plugin.zsh`, `tools/tests/test_context_inject.zsh`, `claude/plugin/.claude-plugin/plugin.json`, `claude/plugin/scripts/context-recall-file.sh` (comment)

**Acceptance Criteria:**
- [ ] The seven files are gone; `grep -rn 'context-recall\.sh' claude tools --include='*.sh' --include='*.zsh' --include='*.tsv' --include='*.json'` prints only comment lines that say "retired" and the test_plugin absence check.
- [ ] `printf '{}' | bash claude/hooks/superpowers-hook.sh stop-wait-guard.sh; echo rc=$?` prints only `rc=0`.
- [ ] `test_plugin.zsh` ("context-recall is gone") and `test_context_inject.zsh` (recall-file check kept) end `ALL PASS`.

**Verify:** `zsh tools/tests/test_plugin.zsh && zsh tools/tests/test_context_inject.zsh && printf '{}' | bash claude/hooks/superpowers-hook.sh stop-wait-guard.sh; echo rc=$?` → two `ALL PASS` lines then `rc=0`

**Steps:**

- [ ] **Step 1: Delete**

```bash
git rm claude/plugin/scripts/context-recall.sh claude/hooks/task-observer-session-start.sh claude/hooks/tests/test-superpowers-hook.sh claude/hooks/tests/fixtures/gate-taskcreate-line.jsonl claude/hooks/tests/fixtures/skill-listing-line.jsonl claude/hooks/tests/fixtures/stop-input.json tools/tests/test_superpowers_hook.zsh
```

- [ ] **Step 2: Replace `superpowers-hook.sh` with the stub** (complete file; it stays a regular file, as test_plugin requires):

```bash
cat > claude/hooks/superpowers-hook.sh <<'S4C_EOF'
#!/usr/bin/env bash
# Retired by S4 c (spec docs/superpowers/specs/2026-12-15-s4-c-fewer-hooks-design.md goal 3): the three superpowers
# example hooks it ran (stop-revalidate-user-gates, stop-wait-guard, post-task-complete-revalidate) never acted.
# A no-op until the user's ~/.claude/settings.json drops its three entries that call this path; then delete this file.
cat >/dev/null
exit 0
S4C_EOF
```

- [ ] **Step 3: Apply the patch**

```bash
git apply <<'S4C_EOF'
diff --git a/claude/plugin/.claude-plugin/plugin.json b/claude/plugin/.claude-plugin/plugin.json
index 05d199e2e5792db7f4a1161681f2d5c763de57b4..230c53dd032e842f833a8de84f5ec2d5cb65b3c3 100644
--- a/claude/plugin/.claude-plugin/plugin.json
+++ b/claude/plugin/.claude-plugin/plugin.json
@@ -1,5 +1,5 @@
 {
   "name": "agent-board",
   "version": "0.1.0",
-  "description": "Agent Board session plugin: the kill-guard, bash-mirror and artifact-register mods (in-process; their shell hooks of the same names stay registered and defer to a live mod), the plan-handoff-guard, agent-name-guard, context-inject and context-recall hooks, the agent-status mod (session state from events, read by the board), the team-band mod (who needs you, above the lead's prompt), the usage-gauges mod (plan limits, context and cost under the prompt), the tmux-orchestrator and handoff skills, and the effort-* agent types. Loaded per session with --plugin-dir; nothing is installed into ~/.claude."
+  "description": "Agent Board session plugin: the kill-guard, bash-mirror and artifact-register mods (in-process; their shell hooks of the same names stay registered and defer to a live mod), the plan-handoff-guard, agent-name-guard, context-inject and context-recall-file hooks, the agent-status mod (session state from events, read by the board), the team-band mod (who needs you, above the lead's prompt), the usage-gauges mod (plan limits, context and cost under the prompt), the tmux-orchestrator and handoff skills, and the effort-* agent types. Loaded per session with --plugin-dir; nothing is installed into ~/.claude."
 }
diff --git a/claude/plugin/scripts/context-recall-file.sh b/claude/plugin/scripts/context-recall-file.sh
index 4bd50a0ddad2d70ba3cc4b8b27388a2820834155..ae5eb5c9d4b901f237008cf9df95940ea1515ada 100755
--- a/claude/plugin/scripts/context-recall-file.sh
+++ b/claude/plugin/scripts/context-recall-file.sh
@@ -5,7 +5,7 @@
 # (Grep, Glob), resolved against cwd, repo-relative. An entry matches when it cites that path, or (for a file) a directory above it.
 # Once per (session, path): <state dir>/context-recall/<session_id>.paths holds `path<TAB><rel>` and `entry<TAB><sha1>` lines, under flock;
 # an entry already injected in this session is skipped. Output: at most 4096 bytes of whole entry lines, newest own date first.
-# Same project resolution, kill switch (TC_CONTEXT=0) and silent failure as context-recall.sh. --scoped (the plugin registration) changes nothing.
+# Same project resolution, kill switch (TC_CONTEXT=0) and silent failure as the retired context-recall.sh (S4 c). --scoped (the plugin registration) changes nothing.
 [[ "$TC_CONTEXT" == 0 ]] && { cat >/dev/null; exit 0; }
 payload=$(cat)
 [[ -n "$TMUX" && -n "$TMUX_PANE" ]] || exit 0
diff --git a/claude/plugin/scripts/hook-routes.tsv b/claude/plugin/scripts/hook-routes.tsv
index fc9ba29d8bce56d270848c3322500bc3141f990b..352fc1bc2c6936d441aeb7721034ed193c7fa751 100644
--- a/claude/plugin/scripts/hook-routes.tsv
+++ b/claude/plugin/scripts/hook-routes.tsv
@@ -6,7 +6,6 @@
 # event             kind   matcher                                    timeout  script
 SessionStart        sync   *                                          5        context-inject.sh
 SessionStart        sync   *                                          5        discord-env-scrub.sh
-UserPromptSubmit    sync   *                                          5        context-recall.sh
 UserPromptSubmit    sync   *                                          10       context-size-guard.sh
 PreToolUse          sync   *                                          10       engine-hold.sh
 PreToolUse          sync   Bash                                       10       kill-guard.sh
diff --git a/tools/tests/test_context_inject.zsh b/tools/tests/test_context_inject.zsh
index 2625d09fb509aa9ea5734e6d70f72ec3e05bb29d..3520a448cc4f420d9a7ead1cae1e54dabbfcc7c7 100644
--- a/tools/tests/test_context_inject.zsh
+++ b/tools/tests/test_context_inject.zsh
@@ -106,21 +106,15 @@ notrunc() { [[ "$(ctx)" != *'truncated, full file at'* ]] }
 check "src ids: a file that fits without ids is not truncated"  notrunc
 # mutation: strip after measuring instead of before -> the file is over 8 KB with ids and gets the truncation note
 
-# recall hooks: an archive entry with a src: group is emitted, without the group (fix round 1, Critical 1 and Important 2).
-# TC_CTXRECALL / TC_CTXRECALLFILE let a mutant copy of a hook stand in for the real one (the RED runs).
-R_PROMPT="${TC_CTXRECALL:-$TT_REPO/claude/plugin/scripts/context-recall.sh}"
+# recall hook: an archive entry with a src: group is emitted, without the group (fix round 1, Critical 1 and Important 2).
+# TC_CTXRECALLFILE lets a mutant copy of the hook stand in for the real one (the RED runs).
 R_FILE="${TC_CTXRECALLFILE:-$TT_REPO/claude/plugin/scripts/context-recall-file.sh}"
 mkdir -p "$TT_DIR/repo" && git -C "$TT_DIR/repo" init -q && : > "$TT_DIR/repo/a.txt"
 print -rn -- $'- sourced fact (files: a.txt) · 2026-12-02 · src:abc234\n' > "$TC_CONTEXT_DIR/tt.archive.md"
 rfile_payload() { print -r -- "{\"session_id\":\"$1\",\"cwd\":\"$TT_DIR/repo\",\"hook_event_name\":\"PostToolUse\",\"tool_name\":\"Read\",\"tool_input\":{\"file_path\":\"a.txt\"}}" }
-rprompt_payload() { print -r -- "{\"session_id\":\"$1\",\"cwd\":\"$TT_DIR/repo\",\"hook_event_name\":\"UserPromptSubmit\",\"prompt\":\"look at a.txt\"}" }
 hook_ctx() { print -r -- "$1" | python3 -c 'import json,sys; sys.stdout.write(json.load(sys.stdin)["hookSpecificOutput"]["additionalContext"])' 2>/dev/null }
 rf_run() { rfile_payload "$1" | TC_TMUX="$TT_BIN" "$R_FILE" >"$TT_DIR/o" 2>"$TT_DIR/e"; rc=$?; out="$(<$TT_DIR/o)"; err="$(<$TT_DIR/e)" }
-rp_run() { rprompt_payload "$1" | TC_TMUX="$TT_BIN" "$R_PROMPT" >"$TT_DIR/o" 2>"$TT_DIR/e"; rc=$?; out="$(<$TT_DIR/o)"; err="$(<$TT_DIR/e)" }
 want_rf=$'Archived project context for a.txt:\n- sourced fact (files: a.txt) · 2026-12-02'
-want_rp=$'Archived project context matching the files in your task:\n- sourced fact (files: a.txt) · 2026-12-02'
 rf_run rf1
 check "recall-file: sourced archive entry is emitted without its src group"  test "$(hook_ctx "$out")" = "$want_rf"
-rp_run rp1
-check "recall (prompt): sourced archive entry is emitted without its src group"  test "$(hook_ctx "$out")" = "$want_rp"
 tt_done
diff --git a/tools/tests/test_plugin.zsh b/tools/tests/test_plugin.zsh
index f1b7a9e108df35ffe683f26dd842cc9f1feb4d57..996310ec624373e321d5e62459809bd45a420fee 100644
--- a/tools/tests/test_plugin.zsh
+++ b/tools/tests/test_plugin.zsh
@@ -76,8 +76,7 @@ check "the retired sdd-call-guard is gone: no script, no hooks.json or plugin.js
 check "agent-name-guard.sh is executable" test -x "$P/scripts/agent-name-guard.sh"
 check "context-inject: SessionStart, timeout 5"                     registered SessionStart sync '*' 5 context-inject.sh
 check "discord-env-scrub: SessionStart, timeout 5"                  registered SessionStart sync '*' 5 discord-env-scrub.sh
-check "context-recall: UserPromptSubmit, timeout 5"                 registered UserPromptSubmit sync '*' 5 context-recall.sh
-check "context-recall.sh is executable" test -x "$P/scripts/context-recall.sh"
+check "context-recall is gone (S4 c): no script, no row" zsh -c '! test -e "$1/scripts/context-recall.sh" && ! grep -q "context-recall\.sh" "$1/scripts/hook-routes.tsv"' _ "$P"
 check "context-recall-file: PostToolUse Read|Edit|Write|Grep|Glob, timeout 5, sync" registered PostToolUse sync 'Read|Edit|Write|Grep|Glob' 5 context-recall-file.sh
 check "context-recall-file.sh is executable" test -x "$P/scripts/context-recall-file.sh"
 check "handoff-arm: PostToolUse Write|Edit|MultiEdit, timeout 5, sync" registered PostToolUse sync 'Write|Edit|MultiEdit' 5 handoff-arm.sh
S4C_EOF
```

- [ ] **Step 4: Run the Verify line** → `ALL PASS`, `ALL PASS`, `rc=0`.

- [ ] **Step 5: Commit**

```bash
git add claude/hooks/superpowers-hook.sh claude/plugin/scripts/hook-routes.tsv tools/tests/test_plugin.zsh tools/tests/test_context_inject.zsh claude/plugin/.claude-plugin/plugin.json claude/plugin/scripts/context-recall-file.sh
git commit -m "refactor(hooks): delete context-recall, task-observer-session-start and the superpowers gate hooks" -- claude/plugin/scripts/context-recall.sh claude/hooks/task-observer-session-start.sh claude/hooks/tests/test-superpowers-hook.sh claude/hooks/tests/fixtures tools/tests/test_superpowers_hook.zsh claude/hooks/superpowers-hook.sh claude/plugin/scripts/hook-routes.tsv tools/tests/test_plugin.zsh tools/tests/test_context_inject.zsh claude/plugin/.claude-plugin/plugin.json claude/plugin/scripts/context-recall-file.sh
```

```json:metadata
{"files": ["claude/plugin/scripts/context-recall.sh", "claude/hooks/task-observer-session-start.sh", "claude/hooks/tests/test-superpowers-hook.sh", "claude/hooks/tests/fixtures/gate-taskcreate-line.jsonl", "claude/hooks/tests/fixtures/skill-listing-line.jsonl", "claude/hooks/tests/fixtures/stop-input.json", "tools/tests/test_superpowers_hook.zsh", "claude/hooks/superpowers-hook.sh", "claude/plugin/scripts/hook-routes.tsv", "tools/tests/test_plugin.zsh", "tools/tests/test_context_inject.zsh", "claude/plugin/.claude-plugin/plugin.json", "claude/plugin/scripts/context-recall-file.sh"], "verifyCommand": "zsh tools/tests/test_plugin.zsh && zsh tools/tests/test_context_inject.zsh && printf '{}' | bash claude/hooks/superpowers-hook.sh stop-wait-guard.sh; echo rc=$?", "acceptanceCriteria": ["the seven files are gone", "superpowers-hook.sh prints nothing and exits 0", "test_plugin.zsh and test_context_inject.zsh end ALL PASS"], "modelTier": "mechanical"}
```

### Task 10: teammate-remind skips a stop that is only a wait

**Goal:** `teammate-stop.sh` records `"waiting": true` when the teammate's transcript holds a background Bash id with no later `<task-notification>` naming it, or its last tool result says `still running after` (tmux-ctl run's timeout text, `bin/tmux-ctl:469`); `teammate-remind.sh` marks such a stop reminded without blocking the lead. Any other unmessaged stop still blocks once.

**Files:**
- Modify: `claude/plugin/scripts/teammate-stop.sh`, `claude/plugin/scripts/teammate-remind.sh`
- Create: `claude/hooks/tests/test-teammate-wait.sh`

**Acceptance Criteria:**
- [ ] `bash claude/hooks/tests/test-teammate-wait.sh` ends `teammate-wait: 12 passed, 0 failed`.
- [ ] Mutations: delete the `if st.get("waiting") is True:` block in teammate-remind.sh → "bg run: lead not blocked" FAILs; drop `or "still running after" in last_result` in teammate-stop.sh → "tmux-ctl run: stop recorded as waiting" FAILs.
- [ ] The markers match real transcripts: `Command running in background with ID: <id>` (a tool result) and `<task-id><id></task-id>` (a `<task-notification>` line), both seen in `~/.claude/projects/-Users-francisco-ruiz-agent-board/*.jsonl` on 2026-12-15.

**Verify:** `bash claude/hooks/tests/test-teammate-wait.sh` → last line `teammate-wait: 12 passed, 0 failed`, exit 0

**Steps:**

- [ ] **Step 1: Write the test** (complete file):

```bash
cat > claude/hooks/tests/test-teammate-wait.sh <<'S4C_EOF'
#!/bin/bash
# Test for teammate-stop.sh "waiting" and teammate-remind.sh's skip (spec 2026-12-15-s4-c-fewer-hooks goal 1): a
# teammate stop that is only a wait on a run it started (a background Bash with no completion notice yet, or a tmux-ctl
# run that is still running) does not block the lead's Stop; any other unmessaged stop still does, once.
# Isolation: TC_STATE, the args seam (TC_TEAMMATE_ARGS_FILE) and the clock (TC_NOW) point into a temp dir.
set -u
S="$(cd "$(dirname "$0")/../.." && pwd)/plugin/scripts"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1: expected '$3', got '$2'"; fail=$((fail+1)); fi; }
export TC_STATE="$T/tc"
echo "claude --agent-name w1 --parent-session-id lead1 --lead-verify-key k" > "$T/tm.args"
echo "claude --dangerously-skip-permissions" > "$T/lead.args"
: > "$T/lead.jsonl"
BG='{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"Command running in background with ID: b1x2. Output is being written to: /tmp/x"}]}}'
DONE='{"type":"user","message":{"content":"<task-notification>\n<task-id>b1x2</task-id>\n<status>completed</status>\n</task-notification>"}}'
STILL='{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t2","content":"tmux-ctl: still running after 600s — check: tmux-ctl read tests"}]}}'
PLAIN='{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t3","content":"ok"}]}}'
# tstop <transcript lines…>: the teammate's Stop at TC_NOW=$NOW with that transcript
tstop() {
  printf '%s\n' "$@" > "$T/tm.jsonl"
  printf '{"session_id":"tm1","hook_event_name":"Stop","transcript_path":"%s","last_assistant_message":"Waiting for the suite."}' "$T/tm.jsonl" \
    | TC_TEAMMATE_ARGS_FILE="$T/tm.args" TC_NOW=$NOW bash "$S/teammate-stop.sh" --scoped
}
# lstop: the lead's Stop -> teammate-remind output
lstop() {
  printf '{"session_id":"lead1","hook_event_name":"Stop","transcript_path":"%s"}' "$T/lead.jsonl" \
    | AGENT_BOARD_LEAD=1 TC_TEAMMATE_ARGS_FILE="$T/lead.args" bash "$S/teammate-remind.sh" --scoped
}
waiting() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("waiting"))' "$TC_STATE/teammates/lead1/w1.json"; }

# a background Bash with no notice yet: waiting, and the lead is not blocked
# mutation: drop the `if st.get("waiting") is True` skip in teammate-remind.sh -> "bg run: lead not blocked" fails
NOW=1000; tstop "$BG"
check "bg run: stop recorded as waiting" "$(waiting)" True
check "bg run: lead not blocked" "$(lstop)" ""
check "bg run: marked handled" "$(cat "$TC_STATE/teammates/lead1/w1.reminded")" 1000

# the run's notice arrived and the teammate stopped again without messaging: not waiting, the lead is blocked once
NOW=2000; tstop "$BG" "$DONE"
check "bg run ended: not waiting" "$(waiting)" False
out=$(lstop)
check "bg run ended: lead blocked" "$(printf '%s' "$out" | python3 -c 'import json,sys; print(json.load(sys.stdin)["decision"])' 2>/dev/null)" block
check "bg run ended: reason names the teammate" "$(printf '%s' "$out" | grep -c 'w1 stopped at')" 1
check "bg run ended: second lead Stop is quiet" "$(lstop)" ""

# a tmux-ctl run still running as the last tool result: waiting
# mutation: drop the "still running after" test in teammate-stop.sh -> "tmux-ctl run: stop recorded as waiting" fails
NOW=3000; tstop "$PLAIN" "$STILL"
check "tmux-ctl run: stop recorded as waiting" "$(waiting)" True
check "tmux-ctl run: lead not blocked" "$(lstop)" ""

# an older still-running result followed by another tool result: not waiting
NOW=4000; tstop "$STILL" "$PLAIN"
check "later result after a still-running one: not waiting" "$(waiting)" False
check "later result: lead blocked" "$(lstop | grep -c '"block"')" 1

# no transcript at all: not waiting (today's rule)
NOW=5000
printf '{"session_id":"tm1","hook_event_name":"Stop","last_assistant_message":"Done."}' \
  | TC_TEAMMATE_ARGS_FILE="$T/tm.args" TC_NOW=$NOW bash "$S/teammate-stop.sh" --scoped
check "no transcript: not waiting" "$(waiting)" False

echo "teammate-wait: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
S4C_EOF
chmod +x claude/hooks/tests/test-teammate-wait.sh
```

- [ ] **Step 2: Run it, see it fail:** → "bg run: stop recorded as waiting" FAILs (`None`).

- [ ] **Step 3: Apply the patch.** Note the quoting in teammate-stop.sh: the Python sits inside a bash single-quoted string, so the test for a tool-result line is written `"\"tool_result\""`, never with single quotes.

```bash
git apply <<'S4C_EOF'
diff --git a/claude/plugin/scripts/teammate-remind.sh b/claude/plugin/scripts/teammate-remind.sh
index 0008def1a0188f15f7d2b8f9438b85ee5e6e3254..6e753057b9da4a0f2411401dfcbf4f7d6e9bf1e0 100755
--- a/claude/plugin/scripts/teammate-remind.sh
+++ b/claude/plugin/scripts/teammate-remind.sh
@@ -9,6 +9,8 @@
 # hook input names the sender, hence the transcript (docs/superpowers/notes/2026-11-19-teammate-probes.md, Probe B).
 #   Stop:         {"decision":"block","reason":"<lines>"} once (never when stop_hook_active).
 #   PostToolUse:  hookSpecificOutput.additionalContext, at most once a minute per lead session (<dir>/.last-remind).
+# A stop recorded with "waiting": true (only a wait on a run the teammate started, see teammate-stop.sh) is marked
+# reminded without a reminder: the teammate wakes when its run ends, and its next stop is checked as usual.
 # Lead = AGENT_BOARD_LEAD=1 and no --agent-name in the Claude process args; teammate and worker are silent.
 # Cheap exits first, in shell, before ps and python: not a lead; no <state>/teammates/<sid>/ dir; no status file that is
 # not strictly older than its .reminded; PostToolUse within a minute of .last-remind. Only then is the transcript read;
@@ -90,6 +92,10 @@ try:
             done = 0
         if sts <= done:
             continue
+        if st.get("waiting") is True:
+            with open(rf, "w") as f:
+                f.write(str(sts))
+            continue
         if last.get(name, 0) >= sts - GRACE:
             with open(rf, "w") as f:
                 f.write(str(sts))
diff --git a/claude/plugin/scripts/teammate-stop.sh b/claude/plugin/scripts/teammate-stop.sh
index 49786c6f94c75bac123bccac0b1bb6ed10ac3887..55bd2dfa1ef33d5816b2aad61c84a0ad1b1fd41f 100755
--- a/claude/plugin/scripts/teammate-stop.sh
+++ b/claude/plugin/scripts/teammate-stop.sh
@@ -1,6 +1,10 @@
 #!/usr/bin/env bash
 # Stop (teammate only): write <TC_STATE>/teammates/<lead session id>/<name>.json =
-# {"ts", "name", "first_line", "text": last_assistant_message[:2000]}, atomically (temp in the same dir + rename).
+# {"ts", "name", "first_line", "text": last_assistant_message[:2000], "waiting"}, atomically (temp in the same dir + rename).
+# waiting (S4 c): the stop is only a wait on a run the teammate started. True when its transcript (transcript_path) holds a
+# background Bash id ("Command running in background with ID: <id>") with no later <task-notification> naming that
+# <task-id>, or when its last tool result says "still running after" (a tmux-ctl run past its -t). teammate-remind.sh
+# does not remind the lead of a waiting stop.
 # teammate-remind.sh reads it in the lead. Who is a teammate: the Claude process's args hold --agent-name <name> and
 # --parent-session-id <lead sid> (docs/superpowers/notes/2026-11-19-teammate-probes.md, Probe A). The args also hold
 # --lead-verify-key: only the two values are cut out, the line is never written or logged.
@@ -25,6 +29,18 @@ try:
     text = d.get("last_assistant_message")
     text = text[:2000] if isinstance(text, str) else ""
     first = next((l.strip() for l in text.splitlines() if l.strip()), "")[:200]
+    waiting = False
+    tp = d.get("transcript_path")
+    if isinstance(tp, str) and os.path.isfile(tp):
+        started, ended, last_result = set(), set(), ""
+        with open(tp, errors="replace") as f:
+            for line in f:
+                started.update(re.findall(r"Command running in background with ID: ([A-Za-z0-9_-]+)", line))
+                if "<task-notification>" in line:
+                    ended.update(re.findall(r"<task-id>([A-Za-z0-9_-]+)</task-id>", line))
+                if "\"tool_result\"" in line:
+                    last_result = line
+        waiting = bool(started - ended) or "still running after" in last_result
     state = os.environ.get("TC_STATE") or os.path.join((os.environ.get("TMPDIR") or "/tmp").rstrip("/"), "tmux-ctl-%d" % os.getuid())
     ddir = os.path.join(state, "teammates", lead)
     os.makedirs(ddir, exist_ok=True)
@@ -32,7 +48,7 @@ try:
     fd, tmp = tempfile.mkstemp(prefix=".tmp-", dir=ddir)
     try:
         with os.fdopen(fd, "w") as f:
-            json.dump({"ts": ts, "name": name, "first_line": first, "text": text}, f)
+            json.dump({"ts": ts, "name": name, "first_line": first, "text": text, "waiting": waiting}, f)
         os.replace(tmp, os.path.join(ddir, name + ".json"))
     except BaseException:
         try: os.unlink(tmp)
S4C_EOF
```

- [ ] **Step 4: Run the test** → `teammate-wait: 12 passed, 0 failed`; then the two mutations of the Acceptance Criteria, restored after.

- [ ] **Step 5: Commit**

```bash
git add claude/plugin/scripts/teammate-stop.sh claude/plugin/scripts/teammate-remind.sh claude/hooks/tests/test-teammate-wait.sh
git commit -m "feat(hooks): teammate-remind skips a teammate stop that only waits on its own run" -- claude/plugin/scripts/teammate-stop.sh claude/plugin/scripts/teammate-remind.sh claude/hooks/tests/test-teammate-wait.sh
```

```json:metadata
{"files": ["claude/plugin/scripts/teammate-stop.sh", "claude/plugin/scripts/teammate-remind.sh", "claude/hooks/tests/test-teammate-wait.sh"], "verifyCommand": "bash claude/hooks/tests/test-teammate-wait.sh", "acceptanceCriteria": ["test-teammate-wait.sh ends teammate-wait: 12 passed, 0 failed", "the two named mutations each fail a check", "markers match real transcript text"], "modelTier": "mechanical"}
```

### Task 11: The CLAUDE.md nudge fires for the lead only

**Goal:** `revise-claude-md-nudge.py` acts only when `AGENT_BOARD_LEAD=1` and the Claude process args (`TC_TEAMMATE_ARGS_FILE`, else `ps -o args= -p $CLAUDE_PID`) hold no `--agent-name`: never in a teammate, worker or plain session.

**Files:**
- Modify: `claude/plugin/scripts/revise-claude-md-nudge.py`, `claude/hooks/tests/test-personal-hooks.sh`

**Acceptance Criteria:**
- [ ] `bash claude/hooks/tests/test-personal-hooks.sh` ends `personal-hooks: 9 passed, 0 failed`.
- [ ] Mutation: make `is_lead()` return True at its first line → the three new "silent" checks FAIL.
- [ ] `zsh tools/tests/test_agent_env.zsh` still ends `ALL PASS` (its control call runs as the lead).

**Verify:** `bash claude/hooks/tests/test-personal-hooks.sh && zsh tools/tests/test_agent_env.zsh` → `personal-hooks: 9 passed, 0 failed` then `ALL PASS`

**Steps:**

- [ ] **Step 1: Apply the patch** (it adds the three test checks and `is_lead()`; to see RED first, apply it, then revert only the `.py` hunk with `git checkout claude/plugin/scripts/revise-claude-md-nudge.py`, run the test (three FAILs), and apply the patch again with `git apply --include='claude/plugin/scripts/*'`):

```bash
git apply <<'S4C_EOF'
diff --git a/claude/hooks/tests/test-personal-hooks.sh b/claude/hooks/tests/test-personal-hooks.sh
index 23e35b5f48f3ad24a17c90eb536c93ca4f25607a..5262b21a80fd5ba058768cdb86afe97f7820ff52 100755
--- a/claude/hooks/tests/test-personal-hooks.sh
+++ b/claude/hooks/tests/test-personal-hooks.sh
@@ -27,6 +27,12 @@ nudge() {  # nudge <AGENT_BOARD> <session> [--scoped]
 }
 check "nudge --scoped in agent-board: blocks" "$(nudge 1 n1 --scoped | grep -c '"block"')" 1
 check "nudge unscoped in agent-board: silent" "$(nudge 1 n2)" ""
+# lead only (S4 c goal 1): a teammate (--agent-name in its args), a worker or plain session (no AGENT_BOARD_LEAD) is silent
+# mutation: make is_lead() return True -> "nudge in a teammate: silent" and "nudge without AGENT_BOARD_LEAD: silent" fail
+echo "claude --agent-name w1 --parent-session-id l1" > "$T/tm.args"
+check "nudge in a teammate: silent" "$(printf '{"session_id":"n3","transcript_path":"%s"}' "$T/long.jsonl" | env AGENT_BOARD=1 AGENT_BOARD_LEAD=1 TC_TEAMMATE_ARGS_FILE="$T/tm.args" HOME="$T/home" python3 "$D/revise-claude-md-nudge.py" --scoped)" ""
+check "nudge without AGENT_BOARD_LEAD: silent" "$(printf '{"session_id":"n4","transcript_path":"%s"}' "$T/long.jsonl" | env -u AGENT_BOARD_LEAD AGENT_BOARD=1 TC_TEAMMATE_ARGS_FILE="$T/lead.args" HOME="$T/home" python3 "$D/revise-claude-md-nudge.py" --scoped)" ""
+check "nudge in a plain session (global registration, no lead): silent" "$(printf '{"session_id":"n5","transcript_path":"%s"}' "$T/long.jsonl" | env -u AGENT_BOARD_LEAD -u AGENT_BOARD HOME="$T/home" python3 "$D/revise-claude-md-nudge.py")" ""
 check "nudge via the router's path is executable" "$([ -x "$D/../plugin/scripts/revise-claude-md-nudge.py" ] && echo yes)" yes
 
 echo "personal-hooks: $pass passed, $fail failed"
diff --git a/claude/plugin/scripts/revise-claude-md-nudge.py b/claude/plugin/scripts/revise-claude-md-nudge.py
index fa9c2d2dc6c64aa0c830735fe37eb10d96062caf..f361d836fbcecf620760a74ceefe09a9a5d77317 100755
--- a/claude/plugin/scripts/revise-claude-md-nudge.py
+++ b/claude/plugin/scripts/revise-claude-md-nudge.py
@@ -1,5 +1,5 @@
 #!/usr/bin/env python3
-"""Stop hook: after a long session, have Claude run /revise-claude-md once.
+"""Stop hook: after a long session, have the agent-board lead run /revise-claude-md once.
 
 Fires at most once per session, when the transcript holds at least
 CLAUDE_MD_REVISE_MIN_TOOL_USES tool calls (default 40). The revise command
@@ -10,12 +10,31 @@ without approval. Set CLAUDE_MD_REVISE_HOOK=0 to disable (e.g. headless runs).
 import json
 import os
 import re
+import subprocess
 import sys
 from pathlib import Path
 
 MARKER_DIR = Path.home() / ".claude" / "state" / "revise-claude-md"
 
 
+def is_lead() -> bool:
+    """The agent-board lead: AGENT_BOARD_LEAD=1 and no --agent-name in the Claude process args (teammate-remind.sh's
+    test). Seam: TC_TEAMMATE_ARGS_FILE names a file holding the args line instead of `ps -o args= -p $CLAUDE_PID`."""
+    if os.environ.get("AGENT_BOARD_LEAD") != "1":
+        return False
+    args = ""
+    try:
+        if os.environ.get("TC_TEAMMATE_ARGS_FILE"):
+            with open(os.environ["TC_TEAMMATE_ARGS_FILE"]) as f:
+                args = f.read()
+        elif os.environ.get("CLAUDE_PID"):
+            args = subprocess.run(["ps", "-o", "args=", "-p", os.environ["CLAUDE_PID"]],
+                                  capture_output=True, text=True, timeout=5).stdout
+    except (OSError, subprocess.SubprocessError):
+        args = ""
+    return "--agent-name" not in args.split()
+
+
 def main() -> int:
     # dedupe (S4 c): the router's call (--scoped) covers agent-board sessions; the user's global registration defers to
     # it until its hook entries are removed (spec 2026-12-15-s4-c-fewer-hooks goal 5)
@@ -23,6 +42,8 @@ def main() -> int:
         return 0
     if os.environ.get("CLAUDE_MD_REVISE_HOOK", "1") == "0":
         return 0
+    if not is_lead():
+        return 0  # S4 c: the agent-board lead only, never a teammate, worker or plain session
     try:
         data = json.load(sys.stdin)
     except (json.JSONDecodeError, ValueError):
S4C_EOF
```

- [ ] **Step 2: Run the Verify line** → `personal-hooks: 9 passed, 0 failed`, `ALL PASS`.

- [ ] **Step 3: Commit**

```bash
git add claude/plugin/scripts/revise-claude-md-nudge.py claude/hooks/tests/test-personal-hooks.sh
git commit -m "feat(hooks): the CLAUDE.md nudge fires for the agent-board lead only" -- claude/plugin/scripts/revise-claude-md-nudge.py claude/hooks/tests/test-personal-hooks.sh
```

```json:metadata
{"files": ["claude/plugin/scripts/revise-claude-md-nudge.py", "claude/hooks/tests/test-personal-hooks.sh"], "verifyCommand": "bash claude/hooks/tests/test-personal-hooks.sh && zsh tools/tests/test_agent_env.zsh", "acceptanceCriteria": ["test-personal-hooks.sh ends personal-hooks: 9 passed, 0 failed", "is_lead() returning True fails the three silent checks", "test_agent_env.zsh ALL PASS"], "modelTier": "mechanical"}
```

### Task 12: The startup context costs at most 1K tokens

**Goal:** `context-inject.sh` caps the file part at 3500 bytes (whole injection at most 4000 chars = 1K tokens, chars/4), and its truncation note names `tmux-ctl context search <words>` for the rest.

**Files:**
- Modify: `claude/plugin/scripts/context-inject.sh`, `tools/tests/test_context_inject.zsh`

**Acceptance Criteria:**
- [ ] `zsh tools/tests/test_context_inject.zsh` ends `ALL PASS`, including the cut-at-entry-boundary check at the new cap.
- [ ] Real state (read-only): a copy of `~/.local/state/agent-board/context/agent-board.md` injects at most 4000 chars (3724 on 2026-12-15, from 8337 before).
- [ ] Mutation: `CAP = 8192` → the cap check and the real-state check FAIL.

**Verify:** `zsh tools/tests/test_context_inject.zsh` → `ok   - real context file: injection is at most 4000 chars (got <n>)` and last line `ALL PASS`

**Steps:**

- [ ] **Step 1: Apply the patch** (test edits and the script edit). For RED: `git checkout claude/plugin/scripts/context-inject.sh`, run the test (the cap and real-state checks FAIL), then `git apply --include='claude/plugin/scripts/*'` with the same patch:

```bash
git apply <<'S4C_EOF'
diff --git a/claude/plugin/scripts/context-inject.sh b/claude/plugin/scripts/context-inject.sh
index 60a85ea1f53f195aa26453e36a9b434e9f90b9fe..02c10cef2cb8f6a4c48a9d52774e44af29111f22 100755
--- a/claude/plugin/scripts/context-inject.sh
+++ b/claude/plugin/scripts/context-inject.sh
@@ -2,8 +2,9 @@
 # SessionStart: inject the project's shared context file, ${TC_CONTEXT_DIR:-~/.local/state/agent-board/context}/<project>.md,
 # as additionalContext (spec: docs/superpowers/specs/2026-10-28-shared-project-context-design.md). <project> is the ideas key:
 # the pane's session group, else its session name, with a -bg suffix stripped when the session carries @tc_bg (the same rule
-# as tmux-ctl's FEEDKEY). Cap 8 KB on the file part: over it, the file is cut at the end of the last whole entry that fits and
-# a truncation note names the full path. No file, an empty one, no tmux pane, or any error: no output, exit 0 (the session
+# as tmux-ctl's FEEDKEY). Cap 3500 bytes on the file part (S4 c: the whole injection stays under 1K tokens, chars/4): over it,
+# the file is cut at the end of the last whole entry that fits and a truncation note names the full path and `tmux-ctl
+# context search`. No file, an empty one, no tmux pane, or any error: no output, exit 0 (the session
 # always starts). The hook JSON on stdin (session_id, transcript_path, cwd, hook_event_name, source) is drained, not read.
 # Kill switch: TC_CONTEXT=0. --scoped (the plugin registration) is accepted and changes nothing.
 [[ "$TC_CONTEXT" == 0 ]] && { cat >/dev/null; exit 0; }
@@ -18,7 +19,7 @@ sess=$("$tmux_bin" -S "$sock" display -p -t "$TMUX_PANE" '#{session_name}' 2>/de
 dir="${TC_CONTEXT_DIR:-$HOME/.local/state/agent-board/context}"
 python3 -I - "$dir/$project.md" <<'PY' 2>/dev/null || exit 0
 import json, re, sys
-CAP = 8192
+CAP = 3500
 PREFACE = "Shared project context, curated by the lead; propose additions as 'Context learned' in your report."
 try:
     path = sys.argv[1]
@@ -40,7 +41,7 @@ try:
             if used > CAP:
                 keep = start
                 break
-        body = "".join(lines[:keep]).rstrip("\n") + "\n… truncated, full file at " + path + "\n"
+        body = "".join(lines[:keep]).rstrip("\n") + "\n… truncated, full file at " + path + "; tmux-ctl context search <words> finds the rest\n"
     print(json.dumps({"hookSpecificOutput": {"hookEventName": "SessionStart", "additionalContext": PREFACE + "\n\n" + body}}))
 except SystemExit:
     raise
diff --git a/tools/tests/test_context_inject.zsh b/tools/tests/test_context_inject.zsh
index 3520a448cc4f420d9a7ead1cae1e54dabbfcc7c7..0eaf5180c7fa6b9a82ed269f5dd6efb5fa8361dd 100644
--- a/tools/tests/test_context_inject.zsh
+++ b/tools/tests/test_context_inject.zsh
@@ -1,11 +1,11 @@
 source "${0:A:h}/lib.zsh"
-# context-inject: SessionStart hook that injects ${TC_CONTEXT_DIR}/<project>.md as additionalContext, capped at 8 KB.
+# context-inject: SessionStart hook that injects ${TC_CONTEXT_DIR}/<project>.md as additionalContext, capped at 3500 bytes (S4 c).
 # The hook runs for real inside the scratch server: tt_setup exports TMUX and TMUX_PANE for session `tt`, so the key is `tt`.
 H="${TC_CTXINJECT:-$TT_REPO/claude/plugin/scripts/context-inject.sh}"
 tt_setup claude
 export TC_CONTEXT_DIR="$TT_DIR/ctx"; mkdir -p "$TC_CONTEXT_DIR"
 f="$TC_CONTEXT_DIR/tt.md"
-CAP=8192
+CAP=3500
 PREFACE="Shared project context, curated by the lead; propose additions as 'Context learned' in your report."
 # stdin shape of a real SessionStart (claude 2.1.312, probed 2026-10-28): session_id, transcript_path, cwd, hook_event_name, source
 payload() { print -r -- '{"session_id":"s1","transcript_path":"/tmp/none.jsonl","cwd":"/tmp","hook_event_name":"SessionStart","source":"startup"}' }
@@ -38,7 +38,7 @@ print -rn -- "$small" > "$f"
 payload | TMUX_PANE="$bgpane" "$H" >"$TT_DIR/o" 2>"$TT_DIR/e"; rc=$?; out="$(<$TT_DIR/o)"; err="$(<$TT_DIR/e)"
 check "-bg pane: injects the project's file"             test "$(ctx)" = "$PREFACE"$'\n\n'"${small%$'\n'}"
 # over the cap: an aged, multi-day file (entries dated across 2026-10-01..30, some with continuation lines), built so the
-# entry that straddles the 8192-byte boundary has its first line inside the cap and its continuation line over it
+# entry that straddles the 3500-byte boundary has its first line inside the cap and its continuation line over it
 python3 - "$f" "$CAP" <<'PY'
 import sys
 cap = int(sys.argv[2])
@@ -66,12 +66,12 @@ check "fixture is over the cap"  test "$(wc -c < "$f")" -gt $CAP
 run_hook
 check "over the cap: exit 0, nothing on stderr"          test $rc -eq 0 -a -z "$err"
 ctx > "$TT_DIR/ctx.txt"
-check "over the cap: cut at an entry boundary, body <= 8192 bytes, note names the path" python3 - "$f" "$TT_DIR/ctx.txt" "$PREFACE" "$CAP" <<'PY'
+check "over the cap: cut at an entry boundary, body <= 3500 bytes, note names the path and context search" python3 - "$f" "$TT_DIR/ctx.txt" "$PREFACE" "$CAP" <<'PY'
 import sys
 src, got, preface, cap = open(sys.argv[1]).read(), open(sys.argv[2]).read(), sys.argv[3], int(sys.argv[4])
 assert got.startswith(preface + "\n\n"), got[:120]
 rest = got[len(preface) + 2:]
-note = "… truncated, full file at " + sys.argv[1] + "\n"
+note = "… truncated, full file at " + sys.argv[1] + "; tmux-ctl context search <words> finds the rest\n"
 assert rest.endswith(note), rest[-200:]
 body = rest[: -len(note)]
 assert len(body.encode()) <= cap, len(body.encode())
@@ -91,20 +91,20 @@ print -rn -- "$plain" > "$f"; run_hook; want="$(ctx)"
 print -rn -- "$withids" > "$f"; run_hook
 check "src ids: injected copy equals the copy without ids"   test "$(ctx)" = "$want"
 # mutation: drop the strip -> the line above fails (the ids appear in additionalContext)
-python3 - "$f" <<'PY'
+python3 - "$f" "$CAP" <<'PY'
 import sys
 head = "# tt: shared agent context\nLast curated: 2026-12-04\n\n## Map\n"
 tail = "\n## How to run\n\n## Gotchas\n\n## Decisions\n"
 line = "- " + "x" * 80 + " (files: a) · 2026-12-04"
 body, n = "", 0
-while len((head + body + line + "\n" + tail).encode()) <= 8192:
+while len((head + body + line + "\n" + tail).encode()) <= int(sys.argv[2]):
     body += line + "\n"; n += 1
 open(sys.argv[1], "w").write(head + body.replace(" · 2026-12-04\n", " · 2026-12-04 · src:abc234\n") + tail)
 PY
 run_hook
 notrunc() { [[ "$(ctx)" != *'truncated, full file at'* ]] }
 check "src ids: a file that fits without ids is not truncated"  notrunc
-# mutation: strip after measuring instead of before -> the file is over 8 KB with ids and gets the truncation note
+# mutation: strip after measuring instead of before -> the file is over the cap with ids and gets the truncation note
 
 # recall hook: an archive entry with a src: group is emitted, without the group (fix round 1, Critical 1 and Important 2).
 # TC_CTXRECALLFILE lets a mutant copy of the hook stand in for the real one (the RED runs).
@@ -117,4 +117,13 @@ rf_run() { rfile_payload "$1" | TC_TMUX="$TT_BIN" "$R_FILE" >"$TT_DIR/o" 2>"$TT_
 want_rf=$'Archived project context for a.txt:\n- sourced fact (files: a.txt) · 2026-12-02'
 rf_run rf1
 check "recall-file: sourced archive entry is emitted without its src group"  test "$(hook_ctx "$out")" = "$want_rf"
+# real state (read-only): the user's own context file for this project injects at most 4000 chars (1K tokens, chars/4)
+# mutation: CAP = 8192 in context-inject.sh -> fails while the real file is over 4 KB (it was 8.3K chars on 2026-12-15)
+real="${TC_CONTEXT_REAL:-$HOME/.local/state/agent-board/context/agent-board.md}"
+if [[ -f $real ]]; then
+  mkdir -p "$TT_DIR/realctx"; cp "$real" "$TT_DIR/realctx/tt.md"   # a copy: the scratch server's project key is tt
+  payload | TC_CONTEXT_DIR="$TT_DIR/realctx" "$H" >"$TT_DIR/o" 2>"$TT_DIR/e"; out="$(<$TT_DIR/o)"
+  n=$(ctx | python3 -c 'import sys; print(len(sys.stdin.read()))')
+  check "real context file: injection is at most 4000 chars (got $n)" test "$n" -le 4000 -a "$n" -gt 0
+fi
 tt_done
S4C_EOF
```

- [ ] **Step 2: Run the Verify line** → `ALL PASS`, with the real-state line printing its count.

- [ ] **Step 3: Commit**

```bash
git add claude/plugin/scripts/context-inject.sh tools/tests/test_context_inject.zsh
git commit -m "feat(hooks): context-inject caps the startup context at 1K tokens" -- claude/plugin/scripts/context-inject.sh tools/tests/test_context_inject.zsh
```

```json:metadata
{"files": ["claude/plugin/scripts/context-inject.sh", "tools/tests/test_context_inject.zsh"], "verifyCommand": "zsh tools/tests/test_context_inject.zsh", "acceptanceCriteria": ["test_context_inject.zsh ends ALL PASS at the 3500-byte cap", "real state: the user's context file injects at most 4000 chars", "CAP = 8192 fails the cap and real-state checks"], "modelTier": "mechanical"}
```

### Task 13: Docs: the router in ARCHITECTURE and INSTALL

**Goal:** `docs/ARCHITECTURE.md`'s Hooks section describes the router, its table and every routed hook; the context cap reads 3500 bytes there and in `docs/INSTALL.md`, which also names the three moved hooks.

**Files:**
- Modify: `docs/ARCHITECTURE.md` (the `## Hooks` section and the Shared project context paragraph), `docs/INSTALL.md:23`

**Acceptance Criteria:**
- [ ] The Hooks table has one row per table script (19 rows, the AskUserQuestion pair sharing one).
- [ ] Neither doc says `capped at 8 KB` any more.

**Verify:** `grep -c 'hook-router.py' docs/ARCHITECTURE.md docs/INSTALL.md && ! grep -q 'capped at 8 KB' docs/ARCHITECTURE.md docs/INSTALL.md && echo no-8kb` → `docs/ARCHITECTURE.md:1`, `docs/INSTALL.md:1`, then `no-8kb`

**Steps:**

- [ ] **Step 1: Apply the patch**

```bash
git apply <<'S4C_EOF'
diff --git a/docs/ARCHITECTURE.md b/docs/ARCHITECTURE.md
index fc8a64d7de0a50f6a49ed97522091470507f57b5..d759c4fb945b10cd093c320fd75442b597888ac9 100644
--- a/docs/ARCHITECTURE.md
+++ b/docs/ARCHITECTURE.md
@@ -137,18 +137,39 @@ The engine fails closed: a check that cannot run (fetch, glab missing or not log
 
 ## Hooks
 
-The hooks ship in the agent-board plugin (`claude/plugin/hooks/hooks.json`, scripts in `claude/plugin/scripts/`), which every agent-board Claude loads with `--plugin-dir`. They therefore run in agent-board's leads and workers, and in teammates (Claude Code starts them with the lead's `--settings` and `--plugin-dir` flags), never in the user's other Claude Code sessions. Each is registered with `--scoped`; the scripts also still work registered globally, as the pre-plugin install did, and when both are present the global registration defers to the scoped one (without `--scoped` a script exits when `AGENT_BOARD=1`, which `claude/session-settings.json` sets). Each script is a no-op outside a tmux pane, except `kill-guard.sh`.
+The hooks ship in the agent-board plugin, which every agent-board Claude loads with `--plugin-dir`. They therefore run in agent-board's leads and workers, and in teammates (Claude Code starts them with the lead's `--settings` and `--plugin-dir` flags), never in the user's other Claude Code sessions. `claude/plugin/hooks/hooks.json` registers one thing, the router `claude/plugin/scripts/hook-router.py`, seven times: once per event and per sync/async kind (SessionStart, UserPromptSubmit, PreToolUse, PostToolUse sync, PostToolUse async, PostToolUseFailure async, Stop). The router's table, `claude/plugin/scripts/hook-routes.tsv`, has one row per hook: event, kind, matcher, timeout, script. To remove a hook, delete its row; to add one, add a row (both files are protected: `docs/superpowers/improve/protected.txt`).
 
-| Hook (event, matcher) | Script | Writes | Notes |
-| --- | --- | --- | --- |
-| PreToolUse, `Bash` | `kill-guard.sh` | nothing; exit 2 blocks the call | Parses `pkill`/`killall` (also inside `bash -c "…"`), checks the pattern against running Claude processes (`ps` comm and args) and blocks when it would hit one. Fails open on any error. |
-| PostToolUse + PostToolUseFailure, `Bash` | `bash-mirror.sh` | `feed-<project>-{tests,shell}.log` | Classifies the command as `tests` (pytest, make, npm test, go test, cargo, terraform plan, …) or `shell`, appends a header `── HH:MM:SS · agent · cwd · exit N · @epoch`, the first line and the last 12 output lines. Skips `tmux-ctl` calls (those are recorded as runs). Caps the log at 2 MB (keeps the last 1 MB). Only in dev sessions. |
-| PostToolUse, `Write\|Edit\|MultiEdit\|Artifact` | `artifact-register.sh` | `artifacts-<project>.jsonl` | Kinds by path: `docs/superpowers/plans/` → plan, `…/specs/` → spec, `~/.local/state/agent-board/handoffs/` (or the old `~/.claude/handoffs/`) or a tmp `*handoff*` → handoff, `scratchpad/*report*` → report, Artifact tool URL → published. Other files are ignored unless registered by hand (`--path`). Records sha256, agent, session id and epoch. |
-| PostToolUse, `Bash` | `worktree-sweep.sh` | `feed-<project>-shell.log` (a `swept: removed …; kept …` entry, dev sessions only); the sweep log is the engine's | Acts only when the command contained `git merge`, `git pull`, `glab mr merge` or `git branch -d/-D`; then starts `agent-worktrees sweep <repo>` in the background and never blocks or fails the call. See [Worktree cleanup](#agent-teams-and-workers). |
-| SessionStart (no matcher: startup, resume, clear and compact) | `context-inject.sh` | nothing; prints `hookSpecificOutput.additionalContext` | Injects `${TC_CONTEXT_DIR:-~/.local/state/agent-board/context}/<project>.md` (`<project>` is the ideas key, `-bg` stripped) under the preface "Shared project context, curated by the lead; propose additions as 'Context learned' in your report." Over 8 KB it keeps the last whole entry that fits and appends `… truncated, full file at <path>`. No file, an empty one, no tmux pane or any error: silent exit 0. `TC_CONTEXT=0` disables it. See [Shared project context](#shared-project-context). |
-| Stop / PostToolUse `TaskUpdate` (optional, not registered by agent-board; `claude/hooks/`) | `superpowers-hook.sh <name>` | — | Finds the superpowers-extended-cc plugin wherever it is installed and runs its example hook; silent no-op without the plugin. |
+How the router runs an event: it reads the hook JSON once, keeps the rows of that event and kind whose matcher matches `tool_name` (`*` matches everything, otherwise the regex must match the whole name), and starts those scripts together, each as `<script> --scoped` with the same stdin and environment, in its own process group, under its own timeout. It then combines their results in table order:
+
+- exit 2 from any script: the router exits 2 with that script's stderr (the first in table order wins);
+- PreToolUse: the first `permissionDecision: "deny"` is printed as is; otherwise the first `ask`, else the first `allow` (engine-hold's "approval used"), is kept with its reason;
+- `decision: "block"` (Stop, PostToolUse): one block whose reason joins every blocking reason, in table order;
+- `additionalContext` and `systemMessage`: joined in table order; plain stdout counts as context on SessionStart and UserPromptSubmit;
+- a timeout, a crash (an exit other than 0 or 2) or a script that cannot start is logged to `~/.local/state/agent-board/hook-router.log` (`AB_HOOK_ROUTER_LOG`) and skipped; an error in the router itself exits 0 with nothing printed.
 
-All hooks are silent and exit 0, except the deliberate blocks of `kill-guard`, `plan-handoff-guard` and `agent-name-guard` (exit 2) and `context-inject`'s `additionalContext` output.
+Async rows (bash-mirror, worktree-sweep, artifact-register, spawn-record) run under the async registrations, and their output is discarded. Each script still accepts being run without `--scoped`: then it exits when `AGENT_BOARD=1` (which `claude/session-settings.json` sets), so a leftover global registration defers to the router. `claude/hooks/<name>` symlinks keep the old paths of the scripts that moved into the plugin. `claude/hooks/tests/test-hook-inventory.sh` holds the before/after list of every hook S4 c kept, moved or deleted.
+
+| Event, matcher (kind) | Script | Notes |
+| --- | --- | --- |
+| SessionStart (sync) | `context-inject.sh` | Injects `${TC_CONTEXT_DIR:-~/.local/state/agent-board/context}/<project>.md` (`<project>` is the ideas key, `-bg` stripped) under the preface "Shared project context, curated by the lead; propose additions as 'Context learned' in your report." Over 3500 bytes it keeps the last whole entry that fits and appends `… truncated, full file at <path>; tmux-ctl context search <words> finds the rest`. `TC_CONTEXT=0` disables it. See [Shared project context](#shared-project-context). |
+| SessionStart (sync) | `discord-env-scrub.sh` | In a dev lead with a Discord state dir: the lead's Bash shells forget `DISCORD_STATE_DIR` and `DISCORD_BOT_TOKEN`, so a `claude` started there opens no second gateway session. |
+| UserPromptSubmit; PostToolUse `SendMessage\|Agent`; Stop (sync) | `context-size-guard.sh` | Warns once per 50K band past `CLAUDE_CONTEXT_WARN_TOKENS` (300000), reading `board/ctxsize.py`. |
+| PreToolUse `*` (sync) | `engine-hold.sh` | Approval holds inside an engine job (`ENGINE_JOB`); deny, or allow when an approval is used. |
+| PreToolUse `Bash` (sync) | `kill-guard.sh` | Parses `pkill`/`killall` (also inside `bash -c "…"`) and blocks (exit 2) a pattern that would hit a running Claude process. Fails open. |
+| PreToolUse `Agent` (sync) | `agent-name-guard.sh` | In the lead (`AGENT_BOARD_LEAD=1`): denies an Agent call with no `name`, or a fork. `AGENT_NAME_GUARD=0` disables it. |
+| PreToolUse `AskUserQuestion` (sync) | `plan-handoff-guard.sh`, `remote-ask-guard.sh` | Refuse writing-plans' execution-choice question (`PLAN_HANDOFF_GUARD=0` disables it); refuse the dialog where the user cannot answer it at a terminal (a worker, a teammate, a remote user). |
+| PostToolUse `Read\|Edit\|Write\|Grep\|Glob` (sync) | `context-recall-file.sh` | Injects archived context entries whose `files:` cite the touched path, once per session and path. |
+| PostToolUse `Write\|Edit\|MultiEdit` (sync) | `handoff-arm.sh` | A lead that writes a handoff doc gets the `tmux-ctl handoff-mark` mark, so `lead-stop-guard.sh` blocks its stop until the relay. |
+| PostToolUse `SendMessage` (sync) | `shutdown-record.sh` | Records the recipient of a `shutdown_request` for `lead-stop-guard.sh`. |
+| PostToolUse `TaskUpdate` (sync) | `spec-boundary-nudge.sh` | In queue mode, tells the lead to hand off when a `Plan & run:` task completes. |
+| PostToolUse `*`; Stop (sync) | `teammate-remind.sh` | Lead only: reminds the lead once per teammate stop that sent no message, except a stop that is only a wait on a run the teammate started (`teammate-stop.sh` records `waiting`). |
+| Stop (sync) | `lead-stop-guard.sh` | Blocks the lead's stop while a teammate it asked to shut down still has its window, or a self-started handoff has not relayed. |
+| Stop (sync) | `teammate-stop.sh` | Teammate only: records the stop (`ts`, `first_line`, `text`, `waiting`) for `teammate-remind.sh`. |
+| Stop (sync) | `revise-claude-md-nudge.py` | The agent-board lead only (`AGENT_BOARD_LEAD=1`, no `--agent-name`): once per long session (40 tool uses), asks for `/revise-claude-md`. `CLAUDE_MD_REVISE_HOOK=0` disables it. |
+| PostToolUse + PostToolUseFailure `Bash` (async) | `bash-mirror.sh` | Appends the command and its last output lines to `feed-<project>-{tests,shell}.log`. |
+| PostToolUse `Bash` (async) | `worktree-sweep.sh` | After a merge or branch delete, starts `agent-worktrees sweep <repo>` in the background. See [Worktree cleanup](#agent-teams-and-workers). |
+| PostToolUse `Write\|Edit\|MultiEdit\|Artifact\|` Docs tools (async) | `artifact-register.sh` | Records plans, specs, handoffs, reports and published artifacts in `artifacts-<project>.jsonl`. |
+| PostToolUse `Agent` (async) | `spawn-record.sh` | One `spawns.jsonl` line per teammate or subagent spawn. |
 
 ## The Agent Board
 
@@ -286,7 +307,7 @@ The remote marker is `<state>/remote/<session id>`, where `<state>` is the tmux-
 
 ## Shared project context
 
-`board/context.py` owns `${TC_CONTEXT_DIR:-~/.local/state/agent-board/context}/<project>.md`: one curated Markdown file per project with a `Last curated: YYYY-MM-DD` line and four sections in a fixed order (`Map`, `How to run`, `Gotchas`, `Decisions`), one bullet per entry, `- <fact> (files: path/a, path/b) · YYYY-MM-DD` (the date is when the entry was last checked; `(files: …)` is expected for Map and How-to-run entries, so a staleness check can be added later). `add` creates the file with its four headings the first time, appends under the named heading, dates an undated entry, refuses an unknown section, and takes the same exclusive `fcntl` lock on `<file>.lock` as `ideas.py`; the lead's pruning and rewording are plain edits of the file. `tmux-ctl context show | path | add <section> "<entry>"` calls it with the ideas key. The plugin's SessionStart hook `context-inject.sh` injects the file into every agent-board lead, teammate and worker, capped at 8 KB (see [Hooks](#hooks)); teammates propose entries as `Context learned` bullets in their reports, and only the lead writes. Nothing is committed to the repo.
+`board/context.py` owns `${TC_CONTEXT_DIR:-~/.local/state/agent-board/context}/<project>.md`: one curated Markdown file per project with a `Last curated: YYYY-MM-DD` line and four sections in a fixed order (`Map`, `How to run`, `Gotchas`, `Decisions`), one bullet per entry, `- <fact> (files: path/a, path/b) · YYYY-MM-DD` (the date is when the entry was last checked; `(files: …)` is expected for Map and How-to-run entries, so a staleness check can be added later). `add` creates the file with its four headings the first time, appends under the named heading, dates an undated entry, refuses an unknown section, and takes the same exclusive `fcntl` lock on `<file>.lock` as `ideas.py`; the lead's pruning and rewording are plain edits of the file. `tmux-ctl context show | path | add <section> "<entry>"` calls it with the ideas key. The plugin's SessionStart hook `context-inject.sh` injects the file into every agent-board lead, teammate and worker, capped at 3500 bytes (see [Hooks](#hooks)); teammates propose entries as `Context learned` bullets in their reports, and only the lead writes. Nothing is committed to the repo.
 
 ## Feed events
 
diff --git a/docs/INSTALL.md b/docs/INSTALL.md
index e997cb2cb6cf60799f15036cfcf10d01af3de920..e56a780a90c7782d6ce41448ae154a8ac725c43a 100644
--- a/docs/INSTALL.md
+++ b/docs/INSTALL.md
@@ -20,7 +20,7 @@ agent-board installs from a clone of this repo with one script, `install.sh`, an
 | `~/.config/agent-board/` | **not created**; optional overrides you write yourself ([CUSTOMIZATION](CUSTOMIZATION.md)) | none |
 | `~/.claude/projects/` (your transcripts) | **read only**, by the board's Usage tab | none: nothing is written there |
 
-How the rest reaches Claude without touching `~/.claude`: every Claude that agent-board starts gets `--settings` with the settings file in `<clone>/claude/` (agent teams, `teammateMode`, the `AGENT_BOARD=1` marker) and `--plugin-dir <clone>/claude/plugin` (the `bash-mirror`, `artifact-register`, `kill-guard` and `worktree-sweep` hooks, `plan-handoff-guard` (refuses writing-plans' execution-choice question; `PLAN_HANDOFF_GUARD=0` disables it), `agent-name-guard` (in the lead only, marked `AGENT_BOARD_LEAD=1` by `claude-orchestrator`: denies an Agent call with no `name`, or a fork, so every agent opens in a `✦` window; `AGENT_NAME_GUARD=0` disables it), `context-inject` (a SessionStart hook that injects the project's shared context file, `${TC_CONTEXT_DIR:-~/.local/state/agent-board/context}/<project>.md`, capped at 8 KB; `TC_CONTEXT=0` disables it), the `tmux-orchestrator` and `handoff` skills, the `effort-low`/`-medium`/`-high` agent types). That covers the lead, the workers started by `tmux-ctl agent`, and the teammates, which Claude Code starts with the lead's own `--settings` and `--plugin-dir` flags. Plain `claude` outside agent-board loads none of it.
+How the rest reaches Claude without touching `~/.claude`: every Claude that agent-board starts gets `--settings` with the settings file in `<clone>/claude/` (agent teams, `teammateMode`, the `AGENT_BOARD=1` marker) and `--plugin-dir <clone>/claude/plugin` (one hook router, `hook-router.py`, which runs every hook listed in `claude/plugin/scripts/hook-routes.tsv`: the `bash-mirror`, `artifact-register`, `kill-guard` and `worktree-sweep` hooks, `plan-handoff-guard` (refuses writing-plans' execution-choice question; `PLAN_HANDOFF_GUARD=0` disables it), `agent-name-guard` (in the lead only, marked `AGENT_BOARD_LEAD=1` by `claude-orchestrator`: denies an Agent call with no `name`, or a fork, so every agent opens in a `✦` window; `AGENT_NAME_GUARD=0` disables it), `context-inject` (a SessionStart hook that injects the project's shared context file, `${TC_CONTEXT_DIR:-~/.local/state/agent-board/context}/<project>.md`, capped at 3500 bytes; `TC_CONTEXT=0` disables it), `context-size-guard`, `spawn-record` and `revise-claude-md-nudge` (S4 c moved these three from the user's global settings into the plugin: plain `claude` sessions no longer run them), the `tmux-orchestrator` and `handoff` skills, the `effort-low`/`-medium`/`-high` agent types). That covers the lead, the workers started by `tmux-ctl agent`, and the teammates, which Claude Code starts with the lead's own `--settings` and `--plugin-dir` flags. Plain `claude` outside agent-board loads none of it.
 
 > **Used the author's earlier global setup, or an earlier version of this guide?** Run `./install.sh --migrate` (see [Migrating](#migrating-from-the-global-setup)). Otherwise the old global hooks run next to the new ones.
 
S4C_EOF
```

- [ ] **Step 2: Run the Verify line.**

- [ ] **Step 3: Commit**

```bash
git add docs/ARCHITECTURE.md docs/INSTALL.md
git commit -m "docs(hooks): one router per event in ARCHITECTURE and INSTALL" -- docs/ARCHITECTURE.md docs/INSTALL.md
```

```json:metadata
{"files": ["docs/ARCHITECTURE.md", "docs/INSTALL.md"], "verifyCommand": "grep -c 'hook-router.py' docs/ARCHITECTURE.md docs/INSTALL.md && ! grep -q 'capped at 8 KB' docs/ARCHITECTURE.md docs/INSTALL.md && echo no-8kb", "acceptanceCriteria": ["the Hooks table has one row per routed script", "no capped at 8 KB left in either doc"], "modelTier": "mechanical"}
```

### Task 14: The before/after inventory test

**Goal:** `claude/hooks/tests/test-hook-inventory.sh` checks the Before/after table: each of the 33 registrations is one table row with the same event, kind, matcher and timeout, or a listed deletion or duplicate; `hooks.json` holds exactly the 7 router registrations, each with a timeout at least the sum of its rows'; deleted files are gone; every row's script exists and is executable.

**Files:**
- Create: `claude/hooks/tests/test-hook-inventory.sh` (executable, `# tier: fast`)

**Acceptance Criteria:**
- [ ] `bash claude/hooks/tests/test-hook-inventory.sh` ends `hook-inventory: 0 failed` and exits 0.
- [ ] Mutation: delete the `spawn-record.sh` row from `hook-routes.tsv` → "kept: PostToolUse async Agent 5 spawn-record.sh is one table row" FAILs.

**Verify:** `bash claude/hooks/tests/test-hook-inventory.sh` → last line `hook-inventory: 0 failed`, exit 0

**Steps:**

- [ ] **Step 1: Write the test** (complete file):

```bash
cat > claude/hooks/tests/test-hook-inventory.sh <<'S4C_EOF'
#!/bin/bash
# tier: fast
# S4 c before/after inventory (spec docs/superpowers/specs/2026-12-15-s4-c-fewer-hooks-design.md, anti-goal "any hook
# silently lost"): every one of the 33 registrations of 2026-12-15 (20 in claude/plugin/hooks/hooks.json, 13 in the
# claude/settings.json mirror) is either one row of claude/plugin/scripts/hook-routes.tsv with the same event, matcher
# and timeout, or a listed deletion or duplicate; hooks.json registers only the router, 7 times; the deleted scripts
# are gone. Read-only: reads the checkout, writes nothing.
set -u
R="$(cd "$(dirname "$0")/../../.." && pwd)"
python3 - "$R" <<'PY'
import json, os, sys
R = sys.argv[1]
P = os.path.join(R, "claude/plugin")
fails = []
def check(name, ok):
    print(("PASS " if ok else "FAIL ") + name)
    if not ok:
        fails.append(name)

DOCS = "Write|Edit|MultiEdit|Artifact|mcp__claude_ai_Claude_Docs__batch|mcp__claude_ai_Claude_Docs__create|mcp__claude_ai_Claude_Docs__update"
# (source, event, kind, matcher, timeout, script, fate); fate: kept | deleted | dup (the same hook already in the plugin)
BEFORE = [
    ("plugin", "SessionStart", "sync", "*", 5, "context-inject.sh", "kept"),
    ("plugin", "SessionStart", "sync", "*", 5, "discord-env-scrub.sh", "kept"),
    ("plugin", "UserPromptSubmit", "sync", "*", 5, "context-recall.sh", "deleted"),
    ("plugin", "PreToolUse", "sync", "*", 10, "engine-hold.sh", "kept"),
    ("plugin", "PreToolUse", "sync", "Bash", 10, "kill-guard.sh", "kept"),
    ("plugin", "PreToolUse", "sync", "Agent", 10, "agent-name-guard.sh", "kept"),
    ("plugin", "PreToolUse", "sync", "AskUserQuestion", 10, "plan-handoff-guard.sh", "kept"),
    ("plugin", "PreToolUse", "sync", "AskUserQuestion", 10, "remote-ask-guard.sh", "kept"),
    ("plugin", "PostToolUse", "async", "Bash", 5, "bash-mirror.sh", "kept"),
    ("plugin", "PostToolUse", "async", "Bash", 5, "worktree-sweep.sh", "kept"),
    ("plugin", "PostToolUse", "sync", "Read|Edit|Write|Grep|Glob", 5, "context-recall-file.sh", "kept"),
    ("plugin", "PostToolUse", "async", DOCS, 5, "artifact-register.sh", "kept"),
    ("plugin", "PostToolUse", "sync", "Write|Edit|MultiEdit", 5, "handoff-arm.sh", "kept"),
    ("plugin", "PostToolUse", "sync", "SendMessage", 5, "shutdown-record.sh", "kept"),
    ("plugin", "PostToolUse", "sync", "TaskUpdate", 5, "spec-boundary-nudge.sh", "kept"),
    ("plugin", "PostToolUse", "sync", "*", 5, "teammate-remind.sh", "kept"),
    ("plugin", "Stop", "sync", "*", 10, "lead-stop-guard.sh", "kept"),
    ("plugin", "Stop", "sync", "*", 5, "teammate-stop.sh", "kept"),
    ("plugin", "Stop", "sync", "*", 5, "teammate-remind.sh", "kept"),
    ("plugin", "PostToolUseFailure", "async", "Bash", 5, "bash-mirror.sh", "kept"),
    ("mirror", "SessionStart", "sync", "*", 10, "task-observer-session-start.sh", "deleted"),
    ("mirror", "Stop", "sync", "*", 10, "revise-claude-md-nudge.py", "kept"),
    ("mirror", "Stop", "sync", "*", 600, "stop-revalidate-user-gates.sh", "deleted"),
    ("mirror", "Stop", "sync", "*", 600, "stop-wait-guard.sh", "deleted"),
    ("mirror", "Stop", "sync", "*", 10, "context-size-guard.sh", "kept"),
    ("mirror", "UserPromptSubmit", "sync", "*", 10, "context-size-guard.sh", "kept"),
    ("mirror", "PostToolUse", "async", "Bash", 5, "bash-mirror.sh", "dup"),
    ("mirror", "PostToolUse", "async", "Write|Edit|MultiEdit|Artifact", 5, "artifact-register.sh", "dup"),
    ("mirror", "PostToolUse", "sync", "TaskUpdate", 600, "post-task-complete-revalidate.sh", "deleted"),
    ("mirror", "PostToolUse", "sync", "SendMessage|Agent", 10, "context-size-guard.sh", "kept"),
    ("mirror", "PostToolUse", "async", "Agent", 5, "spawn-record.sh", "kept"),
    ("mirror", "PostToolUseFailure", "async", "Bash", 5, "bash-mirror.sh", "dup"),
    ("mirror", "PreToolUse", "sync", "Bash", 10, "kill-guard.sh", "dup"),
]
check("the before list has 33 registrations: 20 plugin, 13 mirror (count %d)" % len(BEFORE),
      len(BEFORE) == 33 and sum(b[0] == "plugin" for b in BEFORE) == 20)

rows = []
with open(os.path.join(P, "scripts/hook-routes.tsv")) as f:
    for line in f:
        if line.strip() and not line.lstrip().startswith("#"):
            ev, kind, matcher, timeout, script = line.split()
            rows.append((ev, kind, matcher, int(timeout), script))
kept = [b[1:6] for b in BEFORE if b[6] == "kept"]
# mutation: delete any kept row from hook-routes.tsv -> this check fails, naming the lost hook
for k in kept:
    check("kept: %s %s %s %s %s is one table row" % k, rows.count(k) == 1)
check("the table holds only kept hooks (%d rows for %d kept)" % (len(rows), len(kept)), sorted(rows) == sorted(kept))
gone = sorted({b[5] for b in BEFORE if b[6] == "deleted"})
for g in gone:
    check("deleted: %s has no row" % g, all(r[4] != g for r in rows))
for s in ("context-recall.sh",):
    check("deleted: plugin/scripts/%s is gone" % s, not os.path.exists(os.path.join(P, "scripts", s)))
for p in ("claude/hooks/task-observer-session-start.sh", "claude/hooks/tests/test-superpowers-hook.sh",
          "tools/tests/test_superpowers_hook.zsh"):
    check("deleted: %s is gone" % p, not os.path.exists(os.path.join(R, p)))
for r in rows:
    path = os.path.join(P, "scripts", r[4])
    check("row script %s exists and is executable" % r[4], os.path.isfile(path) and os.access(path, os.X_OK))

ROUTER = '"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py" %s %s'
WANT = sorted([
    ("SessionStart", "*", ROUTER % ("SessionStart", "sync"), 10, False),
    ("UserPromptSubmit", "*", ROUTER % ("UserPromptSubmit", "sync"), 15, False),
    ("PreToolUse", "*", ROUTER % ("PreToolUse", "sync"), 50, False),
    ("PostToolUse", "*", ROUTER % ("PostToolUse", "sync"), 35, False),
    ("PostToolUse", "*", ROUTER % ("PostToolUse", "async"), 20, True),
    ("PostToolUseFailure", "*", ROUTER % ("PostToolUseFailure", "async"), 5, True),
    ("Stop", "*", ROUTER % ("Stop", "sync"), 40, False),
])
hj = json.load(open(os.path.join(P, "hooks/hooks.json")))["hooks"]
got = sorted((ev, e.get("matcher") or "*", h["command"], h.get("timeout"), bool(h.get("async")))
             for ev, v in hj.items() for e in v for h in e["hooks"])
check("hooks.json: exactly the 7 router registrations", got == WANT)
# each router registration's timeout covers its rows' timeouts run one after another (the worst case)
for ev, _m, cmd, t, a in WANT:
    total = sum(r[3] for r in rows if r[0] == ev and r[1] == ("async" if a else "sync"))
    check("%s %s: router timeout %d >= sum of row timeouts %d" % (ev, "async" if a else "sync", t, total), t >= total)
stub = os.path.join(R, "claude/hooks/superpowers-hook.sh")
check("superpowers-hook.sh is the no-op stub", os.path.isfile(stub) and "Retired by S4 c" in open(stub).read())
print("hook-inventory: %d failed" % len(fails))
sys.exit(1 if fails else 0)
PY
S4C_EOF
chmod +x claude/hooks/tests/test-hook-inventory.sh
```

- [ ] **Step 2: Run it** → `hook-inventory: 0 failed`; then the mutation of the Acceptance Criteria, restored after.

- [ ] **Step 3: Run the whole fast tier:** `zsh tools/tests/all.zsh --tier fast` → `ALL PASS`.

- [ ] **Step 4: Commit**

```bash
git add claude/hooks/tests/test-hook-inventory.sh
git commit -m "test(hooks): before/after inventory of every hook S4 c kept, moved or deleted" -- claude/hooks/tests/test-hook-inventory.sh
```

```json:metadata
{"files": ["claude/hooks/tests/test-hook-inventory.sh"], "verifyCommand": "bash claude/hooks/tests/test-hook-inventory.sh", "acceptanceCriteria": ["test-hook-inventory.sh ends hook-inventory: 0 failed", "deleting the spawn-record row fails its kept check"], "modelTier": "mechanical"}
```

### Task 15: PROTECTED FILE: the router and its table are protected

**Goal:** `docs/superpowers/improve/protected.txt` lists `claude/plugin/scripts/hook-router.py` and `claude/plugin/scripts/hook-routes.tsv` (they now decide whether engine-hold runs), and `board/tests/test_improve_class.py` pins the new count, 27.

**Files:**
- Modify: `docs/superpowers/improve/protected.txt` (protected file: the edit raises an approval hold the user answers; the job proceeds once approved), `board/tests/test_improve_class.py`

**Acceptance Criteria:**
- [ ] `python3 -m unittest board.tests.test_improve_class` ends `OK`; the last glob is still `bin/tmux-ctl#improve`.
- [ ] `cd engine && node --test test/improve_holds.test.js test/improve_merge.test.js` passes.

**Verify:** `python3 -m unittest board.tests.test_improve_class && (cd engine && node --test test/improve_holds.test.js test/improve_merge.test.js)` → `OK`, then node's `# fail 0`

**Steps:**

- [ ] **Step 1: Apply the patch**

```bash
git apply <<'S4C_EOF'
diff --git a/board/tests/test_improve_class.py b/board/tests/test_improve_class.py
index 7f923427b3c81731f1a075d62e5afc43f79e135f..8d5794178a5e5ce6da3fd1dddd27ac5a72074e65 100644
--- a/board/tests/test_improve_class.py
+++ b/board/tests/test_improve_class.py
@@ -58,14 +58,15 @@ class T(unittest.TestCase):
         for t in ["board/metrics.py", "docs/superpowers/metrics/configs/a.md", "docs/superpowers/outcomes/O1.json",
                   "docs/superpowers/improve/protected.txt", "claude/orchestrator.md", "claude/worker.md", "claude/plugin/skills/queue-mode/SKILL.md", "claude/plugin/skills/remote-discord/SKILL.md", "claude/plugin/skills/engine-queue/SKILL.md", "claude/plugin/skills/resume-lead/SKILL.md", "claude/plugin/skills/handoff/SKILL.md", "claude/plugin/skills/tmux-orchestrator/SKILL.md",
                   "claude/plugin/hooks/hooks.json", "claude/plugin/mods/x.js", ".claude/settings.local.json",
-                  "board/improve.py", "board/improve_eval.py", "tools/lib/improve.zsh"]:
+                  "board/improve.py", "board/improve_eval.py", "tools/lib/improve.zsh",
+                  "claude/plugin/scripts/hook-router.py", "claude/plugin/scripts/hook-routes.tsv"]:
             self.assertTrue(C.is_protected(t), t)
         self.assertFalse(C.is_protected("docs/superpowers/model-routing.json"))
         self.assertFalse(C.is_protected("claude/skills/x/SKILL.md"))
 
     def test_protected_file(self):  # mutation: drop one C6 line from protected.txt -> fails
         g = C.globs()
-        self.assertEqual(len(g), 25)
+        self.assertEqual(len(g), 27)
         self.assertIn("engine/lib/engine/hold.js", g)
         self.assertEqual(g[-1], "bin/tmux-ctl#improve")
 
diff --git a/docs/superpowers/improve/protected.txt b/docs/superpowers/improve/protected.txt
index dcfd02ca7fbe3661d3369050bdb3967fa2b41378..6696401fc47c4bbff2d48b96114b3008cfbcfc1e 100644
--- a/docs/superpowers/improve/protected.txt
+++ b/docs/superpowers/improve/protected.txt
@@ -21,5 +21,7 @@ engine/lib/engine/hold.js
 engine/bin/hold.js
 claude/hooks/engine-hold.sh
 claude/plugin/scripts/engine-hold.sh
+claude/plugin/scripts/hook-router.py
+claude/plugin/scripts/hook-routes.tsv
 claude/improve-rank.md
 bin/tmux-ctl#improve
S4C_EOF
```

- [ ] **Step 2: Run the Verify line.**

- [ ] **Step 3: Commit**

```bash
git add docs/superpowers/improve/protected.txt board/tests/test_improve_class.py
git commit -m "feat(improve): protect hook-router.py and hook-routes.tsv" -- docs/superpowers/improve/protected.txt board/tests/test_improve_class.py
```

```json:metadata
{"files": ["docs/superpowers/improve/protected.txt", "board/tests/test_improve_class.py"], "verifyCommand": "python3 -m unittest board.tests.test_improve_class && (cd engine && node --test test/improve_holds.test.js test/improve_merge.test.js)", "acceptanceCriteria": ["test_improve_class OK with 27 globs, last still bin/tmux-ctl#improve", "engine improve_holds and improve_merge tests pass"], "modelTier": "mechanical", "leadOnly": true}
```

## Post-merge, lead-side

Task 16, then Task 17, run by the lead after the branch is merged, from the main checkout (`~/agent-board`, on `main`). The engine does not run them (they are not in `.tasks.json`), and their commits land on `main`.

### Task 16: LEAD-RUN: real Claude session probe

**Goal:** One headless Claude session started with the main checkout's plugin and session settings shows the router working end to end (SessionStart context reaches the model, a PreToolUse exit-2 deny reaches it, Stop runs), with no router log lines; the result is a notes file.

**Files:**
- Create: `docs/superpowers/notes/2026-12-15-s4-c-hook-probe.md`

**Acceptance Criteria:**
- [ ] Probe 1 (SessionStart): the answer quotes the context preface `Shared project context`.
- [ ] Probe 2 (PreToolUse, lead): an Agent call with no `name` is denied with agent-name-guard's text `Give this agent a name`; no subagent runs.
- [ ] `~/.local/state/agent-board/hook-router.log` gains 0 lines over both probes (no timeout, crash or plain-output drop).
- [ ] The notes file has `## Probe 1`, `## Probe 2`, `## Router log` sections with the commands run and their output.

**Verify:** `f=docs/superpowers/notes/2026-12-15-s4-c-hook-probe.md; echo "h2=$(grep -c '^## ' $f) ctx=$(grep -c 'Shared project context' $f) deny=$(grep -c 'Give this agent a name' $f) logdelta=$(grep -c '^router log lines added: 0$' $f)"` → `h2=3 ctx=1` or more, `deny=1` or more, `logdelta=1`

**Steps:**

- [ ] **Step 1: Run the probes from the main checkout, in the lead's tmux pane** (context-inject needs `$TMUX`; `AGENT_BOARD_LEAD=1` makes agent-name-guard act). Each is a plain command; read each output before the next.

```bash
L=~/.local/state/agent-board/hook-router.log; b=$(cat $L 2>/dev/null | wc -l | tr -d ' '); echo "before=$b"
claude -p --plugin-dir claude/plugin --settings claude/session-settings.json "Quote verbatim the first line of the shared project context you were given at session start, then stop." > "${TMPDIR:-/tmp}/s4c-probe1.txt" 2>&1; echo rc=$?
AGENT_BOARD_LEAD=1 claude -p --plugin-dir claude/plugin --settings claude/session-settings.json "Call the Agent tool exactly once with subagent_type general-purpose, description 'probe', prompt 'reply ok', and no name parameter. Then quote verbatim any error text the tool call returned, and stop." > "${TMPDIR:-/tmp}/s4c-probe2.txt" 2>&1; echo rc=$?
a=$(cat $L 2>/dev/null | wc -l | tr -d ' '); echo "after=$a"
```

- [ ] **Step 2: Write the notes file** with three sections: `## Probe 1` (the command and the contents of `$TMPDIR/s4c-probe1.txt`), `## Probe 2` (the same for probe 2), `## Router log` (the before and after counts, a line exactly `router log lines added: <after - before>`, and any added log lines verbatim). If a probe fails, record it as it happened and tell the user before going on: Task 17 depends on the router working.

- [ ] **Step 3: Run the Verify line**, then commit.

```bash
git add docs/superpowers/notes/2026-12-15-s4-c-hook-probe.md
git commit -m "docs(notes): S4 c real-session probe of the hook router" -- docs/superpowers/notes/2026-12-15-s4-c-hook-probe.md
```

```json:metadata
{"files": ["docs/superpowers/notes/2026-12-15-s4-c-hook-probe.md"], "verifyCommand": "f=docs/superpowers/notes/2026-12-15-s4-c-hook-probe.md; echo \"h2=$(grep -c '^## ' $f) ctx=$(grep -c 'Shared project context' $f) deny=$(grep -c 'Give this agent a name' $f) logdelta=$(grep -c '^router log lines added: 0$' $f)\"", "acceptanceCriteria": ["probe 1 answer quotes Shared project context", "probe 2 Agent call without a name is denied with Give this agent a name", "hook-router.log gains 0 lines", "notes file has Probe 1, Probe 2, Router log sections"], "modelTier": "mechanical", "leadOnly": true}
```

### Task 17: LEAD-RUN: global settings diff and mirror

**Goal:** A staged copy of the user's `~/.claude/settings.json` without its `"hooks"` key and the `diff -u` that makes it, under `~/.local/state/agent-board/s4c/` (nothing in `~/.claude` changes), passing `patch --dry-run`; the repo mirror `claude/settings.json` becomes that staged copy (what `bin/claude-config-sync` writes once the user applies the diff); the lead shows the user the diff and the one command that applies it.

**Files:**
- Modify: `claude/settings.json`

**Acceptance Criteria:**
- [ ] `~/.local/state/agent-board/s4c/settings.json.next` has no `hooks` key and otherwise equals the live file (`json.dumps(indent=2)` round trip checked first).
- [ ] `patch --dry-run` of `settings.json.diff` against the live file succeeds.
- [ ] `claude/settings.json` equals `settings.json.next` and has no `hooks` key; `zsh tools/tests/test_plugin.zsh` still ends `ALL PASS`.
- [ ] The lead's message to the user names the file, quotes the removed-line count, gives `patch ~/.claude/settings.json < ~/.local/state/agent-board/s4c/settings.json.diff` as the apply command, and says that after applying, `claude/hooks/superpowers-hook.sh` can be deleted (a follow-up) and plain Claude sessions stop running context-size-guard, spawn-record and the nudge.

**Verify:** `python3 -c 'import json,os,sys; n=json.load(open(os.path.expanduser("~/.local/state/agent-board/s4c/settings.json.next"))); m=json.load(open("claude/settings.json")); print("next_hooks=%s mirror_hooks=%s same=%s" % ("hooks" in n, "hooks" in m, n == m))' && patch --dry-run -s ~/.claude/settings.json < ~/.local/state/agent-board/s4c/settings.json.diff && echo dry-run-ok` → `next_hooks=False mirror_hooks=False same=True` then `dry-run-ok`

**Steps:**

- [ ] **Step 1: Stage the copy and the diff** (reads the live file, writes only under `~/.local/state/agent-board/s4c/`):

```bash
cat > "${TMPDIR:-/tmp}/s4c-stage-settings.zsh" <<'S4C_EOF'
#!/usr/bin/env zsh
# stage-settings.zsh <out dir>: stage the S4 c edit of the user's global settings without touching ~/.claude:
# <out>/settings.json.next (the live file with its "hooks" key removed, same 2-space format) and <out>/settings.json.diff
# (diff -u live next), which must pass `patch --dry-run` against the live file.
emulate -L zsh
out="$1"; live="$HOME/.claude/settings.json"
[[ -n $out ]] || { print -u2 "usage: stage-settings.zsh <out dir>"; exit 2 }
mkdir -p "$out" || exit 1
python3 -I - "$live" "$out/settings.json.next" <<'PY' || exit 1
import json, sys
src = open(sys.argv[1]).read()
d = json.loads(src)
assert json.dumps(d, indent=2, ensure_ascii=False) + "\n" == src, "live file is not in json.dumps(indent=2) form: stage a full copy by hand"
d.pop("hooks", None)
open(sys.argv[2], "w").write(json.dumps(d, indent=2, ensure_ascii=False) + "\n")
PY
diff -u "$live" "$out/settings.json.next" > "$out/settings.json.diff"
(( $? <= 1 )) || exit 1
patch --dry-run -s "$live" < "$out/settings.json.diff" >/dev/null || { print -u2 "patch --dry-run failed"; exit 1 }
print -r -- "staged: $out/settings.json.next, $out/settings.json.diff ($(grep -c '^-[^-]' "$out/settings.json.diff") removed lines, $(grep -c '^+[^+]' "$out/settings.json.diff") added); hooks left: $(python3 -c 'import json,sys; print(len(json.load(open(sys.argv[1])).get("hooks", {})))' "$out/settings.json.next")"
S4C_EOF
zsh "${TMPDIR:-/tmp}/s4c-stage-settings.zsh" ~/.local/state/agent-board/s4c
```

Expected: `staged: …settings.json.next, …settings.json.diff (<n> removed lines, 0 added); hooks left: 0` (69 removed lines on 2026-12-15). If it stops at the round-trip assert, stage a full edited copy by hand (CLAUDE.md: "If the live file can't be read, stage a full edited copy") and say so.

- [ ] **Step 2: Refresh the mirror from the staged copy:** `cp ~/.local/state/agent-board/s4c/settings.json.next claude/settings.json`

- [ ] **Step 3: Run the Verify line** and `zsh tools/tests/test_plugin.zsh` → `ALL PASS`.

- [ ] **Step 4: Commit**, then send the user the message of the last Acceptance Criterion (the user applies the diff; no task does).

```bash
git add claude/settings.json
git commit -m "chore(settings): the mirror drops every hook entry (S4 c; the user applies the staged diff)" -- claude/settings.json
```

```json:metadata
{"files": ["claude/settings.json"], "verifyCommand": "python3 -c 'import json,os,sys; n=json.load(open(os.path.expanduser(\"~/.local/state/agent-board/s4c/settings.json.next\"))); m=json.load(open(\"claude/settings.json\")); print(\"next_hooks=%s mirror_hooks=%s same=%s\" % (\"hooks\" in n, \"hooks\" in m, n == m))' && patch --dry-run -s ~/.claude/settings.json < ~/.local/state/agent-board/s4c/settings.json.diff && echo dry-run-ok", "acceptanceCriteria": ["settings.json.next has no hooks key and otherwise equals the live file", "patch --dry-run of the diff against the live file succeeds", "claude/settings.json equals settings.json.next, test_plugin ALL PASS", "the lead tells the user the file, the count, the apply command and the follow-ups"], "modelTier": "mechanical", "leadOnly": true}
```
