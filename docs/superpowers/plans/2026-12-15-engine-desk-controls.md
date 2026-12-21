# Engine and desk controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user steer the engine from Discord: change a hold answer, get an honest budget card, pause with an end time or at a usage percentage, have the board stay quiet during pauses, and let an answered park go ahead of a spec that has not started implementing.

**Architecture:** One new engine module, `engine/lib/engine/pause.js`, owns every pause kind (manual, timed, usage threshold, usage limit) as `desk_state` keys plus the existing `usage_reset` timer, and writes a per-project pause file that the board reads. The core checks pauses each tick and before every dispatch; the desk, the CLI and the inbox only call pause.js. Change answer reuses the hold path (`holdTag`, `inbox.signal`) with `answerableWait` in place of `openWaitFor`. Budget: a pure `policy.budgetRecommendation` and a plan-sized default set when the spec starts. Answered parks first is one change to `startQueued`.

**Tech Stack:** Node ≥ 22.13 (`node:sqlite`, `node:test`), Python 3 stdlib (board), zsh (`bin/tmux-ctl`).

**Spec:** `docs/superpowers/specs/2026-12-15-engine-desk-controls-design.md`

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-15-engine-desk-controls-design.md",
 "base": "4a3312a18a53611d6fbd336855e4cf09d8426283",
 "depends_on": [],
 "writes": [
  {
   "path": "engine/lib/engine/policy.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/core.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/fixtures/s1a-budget-events.json",
   "mode": "create"
  },
  {
   "path": "engine/test/engine_budget_rec.test.js",
   "mode": "create"
  },
  {
   "path": "engine/test/engine_budget.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_db.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/desk/cards.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/desk/index.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/desk/actions.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/lib/desk.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/desk_change_answer.test.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/engine/pause.js",
   "mode": "create"
  },
  {
   "path": "engine/test/engine_pause.test.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/engine/lead.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/feed.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_pause_core.test.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/engine/cli.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_cli.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_stop.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_cli_pause.test.js",
   "mode": "create"
  },
  {
   "path": "bin/tmux-ctl",
   "mode": "modify"
  },
  {
   "path": "engine/lib/desk/match.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/desk/schema.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/desk_core.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/desk_pause_words.test.js",
   "mode": "create"
  },
  {
   "path": "board/engine_pause.py",
   "mode": "create"
  },
  {
   "path": "board/overview.py",
   "mode": "modify"
  },
  {
   "path": "board/notify.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_engine_pause.py",
   "mode": "create"
  },
  {
   "path": "engine/test/engine_threshold.test.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/engine/queue.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_parks_first.test.js",
   "mode": "create"
  }
 ],
 "reads": [
  "docs/superpowers/specs/2026-12-15-engine-desk-controls-design.md",
  "engine/lib/engine/inbox.js",
  "engine/lib/engine/paths.js",
  "engine/test/engine_helpers.js",
  "engine/test/desk_hold.test.js",
  "engine/test/desk_hold_answered.test.js",
  "board/engine_lines.py"
 ],
 "produces": [
  "engine pause/unpause CLI",
  "pause.json per project",
  "desk pause words",
  "Change answer button"
 ],
 "consumes": [
  "statusline tap rate_limits"
 ],
 "tests": [
  "engine/test/engine_budget_rec.test.js",
  "engine/test/engine_budget.test.js",
  "engine/test/desk_change_answer.test.js",
  "engine/test/engine_pause.test.js",
  "engine/test/engine_pause_core.test.js",
  "engine/test/engine_cli_pause.test.js",
  "engine/test/desk_pause_words.test.js",
  "board/tests/test_engine_pause.py",
  "engine/test/engine_threshold.test.js",
  "engine/test/engine_parks_first.test.js"
 ]
}
```

## Global Constraints

- Approval-hold safety stays: a hold is answered only by a hold button whose 12-hex tag equals `actions.holdTag(db, wait)` for the card's own wait. Typed text, a lead, an option word, or a stale card never answers one (`engine/lib/desk/actions.js:148` guard stays as it is).
- `engine/lib/engine/hold.js` and `claude/worker.md` are protected: no task touches them.
- The engine usage line keeps `stop` last; new subcommands go right before it: `…|say|note|pause|unpause|stop>`. Update the two pins together: `engine/test/engine_cli.test.js:90` and `engine/test/engine_stop.test.js:246`.
- `bin/tmux-ctl` help is `sed -n '2,93p'`: the engine help text is added inside the existing line 91, never as a new line.
- Pause state lives in `desk_state` keys (table exists in every engine database, desk on or off): `paused` ("1"/"0", manual), `pause_until` (epoch s, timed), `usage_pause:<weekly|5h>` (JSON `{used, at, resets_at}`), `threshold:<weekly|5h>` ("1".."100" or "off"), `threshold_override:<weekly|5h>` (epoch s). The usage-limit pause stays the `usage_reset` timer. The engine starts no job and no spec while any pause is active, desk on or off.
- Pause file: `<engineDir>/<project>.pause.json` = `{"paused": bool, "reason": str|null, "until": number|null, "stopped_by_user": bool, "updated_at": number}`, written atomically by `pause.writeFile` when its content changes, at `core.start` (`stopped_by_user: false`) and at `recordStop` (`true`). The board reads it and runs no command.
- Lines (exact): `[Engine] paused: by you`, `[Engine] paused: by you until <HH:MM>` (local time; `YYYY-MM-DD HH:MM` when a day or more away), `[Engine] paused: weekly usage 65% (threshold 65%) until <time>`, `[Engine] pausing after the running job: weekly usage 66% (threshold 65%)`, `[Engine] resumed: by you`, `[Engine] resumed: timer`, `[Engine] resumed: limit reset`. The 5-hour limit's label is `5-hour`. Event kinds: `engine_paused`, `engine_resumed`, `usage_threshold`, `threshold_set`, `usage_unknown`.
- Usage: the tap is the newest `<stateDir>/statusline/*.json` with `rate_limits`; one older than 900 s is unknown (no threshold pause). `>=` on the raw `used_percentage` (64.9 does not trip 65). Both limits over: the engine waits for both to clear. After a reset it waits up to 900 s for a tap received after the reset; none: it resumes. `usage_unknown` is logged once per engine start.
- Times use the machine's local zone; a clock time already past today means tomorrow.
- Budget: recommend approve when a `task_complete` event lies within the spec's last 10 `budget_reserve` events (all of them when fewer than 10), else `fail — the spec is looping`. Approve's `why` is exactly `budget too small for a plan this size`. Default caps for an engine-run spec with no budget from flags or `engine.json`: attempts = max(60, 5 × plan task count), tokens = round(5,000,000 × attempts / 60), written into the spec row by its `spec_started` event.
- Changing `SITE_RECS` changes the policy hash (`policy.policyHash`): after this merges, a live engine's running specs get one `policy_change` question. That is expected; the lead approves it.
- Commit steps end with the attribution trailer your harness specifies.

**User decisions (already made):**
- Approach A: the engine owns pausing; one spec in five parts (user, 2026-12-15).
- Change answer allowed in either direction: "no case where it shouldn't be allowed" (user, 2026-12-15).
- No `yield <spec>` word: answered parks go first automatically (user, 2026-12-15).
- `resume` during a usage-threshold pause overrides it until that limit resets (user, 2026-12-15).
- Mid-job threshold crossing posts at once: `[Engine] pausing after the running job: …`; the job still finishes (user, 2026-12-15).
- The lead's calls in the spec's "Decisions after the builder check" were shown to and approved by the user (2026-12-15).

**Planner's assumptions (sent to the lead):**
- `engine resume` already exists (restart the engine loop, `engine/lib/engine/cli.js:376`), so the CLI that clears pauses is `engine unpause`; the Discord word stays `resume`.
- "policy.json" in the spec is the project's `docs/superpowers/engine.json`; its key is `usage_thresholds: {"weekly": 65, "5h": 80}`.
- `pause at off [limit]` stores "off": it turns that limit's threshold off, overriding engine.json, until set again.
- Timed and threshold pauses are checked on every tick against their stored resume time (the engine keeps ticking while a queue is paused); no extra timer rows.

## Review Focus

1. A Change answer press or a fresh card tap after the spec resumed: answers `already resumed; nothing to change` and changes nothing (Task 3 test `a press after the spec resumed changes nothing`).
2. The user pauses with an engine that is not running (CLI) or with the desk off: the pause still holds at the next start (Task 5 test `a pause row written before the engine starts holds at its start`; Task 6 prints the no-engine line).
3. A stale or missing status-line tap with thresholds set: no pause, one `usage_unknown` per start (Task 9 test `no fresh tap: one usage_unknown per engine start and no pause`).
4. The engine killed while paused: the board's nag must still fire for a crash but not for an `engine stop` (Task 8 tests on the file's `stopped_by_user` and a past `until`).
5. A holder mid-way through a refresh job when an answer lands: never killed, the parked spec goes when that job ends (Task 10 acceptance criterion).

---

### Task 1: Honest budget recommendation

**Goal:** The budget park recommends approve ("budget too small for a plan this size") whenever a task completed in the spec's last 10 attempts, and "fail — the spec is looping" only when none did.

**Files:**
- Modify: `engine/lib/engine/policy.js` (SITE_RECS.budget_extend, new `budgetRecommendation`, exports)
- Modify: `engine/lib/engine/core.js:429-435` (`capRecommendation`)
- Create: `engine/test/fixtures/s1a-budget-events.json`
- Create: `engine/test/engine_budget_rec.test.js`
- Modify: `engine/test/engine_budget.test.js` (tests at lines 133, 141, 152)

**Acceptance Criteria:**
- [ ] S1 a's real event history up to its budget park (fixture, 59 events) gives `{option: "approve", why: "budget too small for a plan this size", confidence: "medium"}`; the old three-clean-tasks rule gave fail on it.
- [ ] 12 attempts with fix rounds and no `task_complete` in the last 10 give `{option: "fail", why: "the spec is looping", confidence: "medium"}`.
- [ ] The in-process budget park in `engine_budget.test.js` recommends approve after completed tasks, fix rounds or not.

**Verify:** `cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_budget_rec.test.js test/engine_budget.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Create the fixture `engine/test/fixtures/s1a-budget-events.json`** (exported read-only from the live engine database, spec `docs/superpowers/specs/2026-12-11-s1-a-watchdog-rules-design.md`, kinds budget_reserve/task_complete/fix_round, seq < 5951, the park; each entry `[kind, task]`):

```json
[["budget_reserve", null], ["budget_reserve", null], ["budget_reserve", null], ["task_complete", 1], ["budget_reserve", null], ["budget_reserve", null], ["task_complete", 2], ["budget_reserve", null], ["budget_reserve", null], ["task_complete", 3], ["budget_reserve", null], ["budget_reserve", null], ["task_complete", 4], ["budget_reserve", null], ["budget_reserve", null], ["task_complete", 5], ["budget_reserve", null], ["budget_reserve", null], ["task_complete", 6], ["budget_reserve", null], ["budget_reserve", null], ["fix_round", 7], ["budget_reserve", null], ["budget_reserve", null], ["fix_round", 7], ["budget_reserve", null], ["budget_reserve", null], ["task_complete", 7], ["budget_reserve", null], ["budget_reserve", null], ["task_complete", 8], ["budget_reserve", null], ["budget_reserve", null], ["fix_round", 9], ["budget_reserve", null], ["budget_reserve", null], ["task_complete", 9], ["budget_reserve", null], ["budget_reserve", null], ["fix_round", 10], ["budget_reserve", null], ["budget_reserve", null], ["fix_round", 10], ["budget_reserve", null], ["budget_reserve", null], ["task_complete", 10], ["budget_reserve", null], ["budget_reserve", null], ["task_complete", 11], ["budget_reserve", null], ["budget_reserve", null], ["fix_round", 12], ["budget_reserve", null], ["budget_reserve", null], ["task_complete", 12], ["budget_reserve", null], ["budget_reserve", null], ["task_complete", 13], ["budget_reserve", null]]
```

- [ ] **Step 2: Write the failing test `engine/test/engine_budget_rec.test.js`**

```js
"use strict";
// engine-desk-controls Part 2: the budget park's recommendation. Pure: policy.budgetRecommendation over a spec's
// budget_reserve / task_complete / fix_round events in seq order.
const test = require("node:test");
const assert = require("node:assert/strict");
const policy = require("../lib/engine/policy");

const APPROVE = { option: "approve", why: "budget too small for a plan this size", confidence: "medium" };
const LOOP = { option: "fail", why: "the spec is looping", confidence: "medium" };
const ev = (kind, task = null) => ({ kind, task });

// mutation: put back the old rule (approve only when the last three completed tasks had no fix round) -> this fails
test("S1 a's real history at its budget park (steady completions, some fix rounds) recommends approve", () => {
  const events = require("./fixtures/s1a-budget-events.json").map(([kind, task]) => ev(kind, task));
  assert.equal(events.length, 59);
  assert.deepEqual(policy.budgetRecommendation(events), APPROVE);
});

// mutation: make budgetRecommendation always approve -> this fails
test("fix rounds with no task completed in the last 10 attempts recommend fail: the spec is looping", () => {
  const loop = Array.from({ length: 12 }, () => [ev("budget_reserve"), ev("fix_round", 7)]).flat();
  assert.deepEqual(policy.budgetRecommendation([ev("task_complete", 1), ...loop]), LOOP, "a completion 12 attempts ago is outside the window");
  assert.deepEqual(policy.budgetRecommendation(loop), LOOP);
});

test("a completion within the last 10 attempts, or with fewer than 10 attempts at all, recommends approve", () => {
  const nine = Array.from({ length: 9 }, () => ev("budget_reserve"));
  assert.deepEqual(policy.budgetRecommendation([ev("budget_reserve"), ev("task_complete", 1), ...nine]), APPROVE);
  assert.deepEqual(policy.budgetRecommendation([ev("budget_reserve"), ev("task_complete", 1), ev("budget_reserve")]), APPROVE);
  assert.deepEqual(policy.budgetRecommendation([]), LOOP);
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `cd engine && node --test --test-reporter=tap test/engine_budget_rec.test.js`
Expected: FAIL, `policy.budgetRecommendation is not a function`.

- [ ] **Step 4: Implement in `engine/lib/engine/policy.js`**

Change the `budget_extend` entry of `SITE_RECS` to:

```js
  budget_extend: { option: "approve", why: "budget too small for a plan this size", confidence: "medium" },
```

Add after `DEFAULT_BUDGET`, and export `budgetRecommendation` and `BUDGET_WINDOW`:

```js
// The budget park's recommendation (engine-desk-controls Part 2): approve when a task completed within the spec's last
// BUDGET_WINDOW attempts (its budget_reserve events; all of them when there are fewer), else the spec is looping.
// events: the spec's events in seq order, each {kind, task}.
const BUDGET_WINDOW = 10;
function budgetRecommendation(events) {
  const reserves = [];
  events.forEach((e, i) => { if (e.kind === "budget_reserve") reserves.push(i); });
  const from = reserves.length > BUDGET_WINDOW ? reserves[reserves.length - BUDGET_WINDOW] : 0;
  return events.slice(from).some((e) => e.kind === "task_complete") ? SITE_RECS.budget_extend : SITE_RECS.budget_loop;
}
```

In `engine/lib/engine/core.js` replace `capRecommendation` (lines 429-435) with:

```js
  // The cap recommendation (engine-desk-controls Part 2): policy.budgetRecommendation over the spec's attempts.
  function capRecommendation(spec) {
    return policy.budgetRecommendation(all("SELECT kind, json_extract(detail, '$.task') AS task FROM events WHERE spec=? AND kind IN ('budget_reserve','task_complete','fix_round') ORDER BY seq", spec.id));
  }
```

- [ ] **Step 5: Update `engine/test/engine_budget.test.js`**

- The test at line 133 becomes `cap park recommends approve once a task completed in the last 10 attempts`, asserting `{ option: "approve", why: "budget too small for a plan this size", confidence: "medium" }`.
- The test at line 141 becomes `a fix round on a completed task does not make the cap recommendation fail`: same body, its last assertion `assert.equal(JSON.parse(h.wait().recommendation).option, "approve");`.
- The test at line 152: rename `… approve / budget too small after completed tasks` and change its `why` to `"budget too small for a plan this size"`.

- [ ] **Step 6: Run the Verify command** → `# fail 0`.

- [ ] **Step 7: Commit**

```bash
git add engine/lib/engine/policy.js engine/lib/engine/core.js engine/test/fixtures/s1a-budget-events.json engine/test/engine_budget_rec.test.js engine/test/engine_budget.test.js
git commit -m "feat(engine): budget card recommends approve while tasks complete"
```

```json:metadata
{"files": ["engine/lib/engine/policy.js", "engine/lib/engine/core.js", "engine/test/fixtures/s1a-budget-events.json", "engine/test/engine_budget_rec.test.js", "engine/test/engine_budget.test.js"], "verifyCommand": "cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_budget_rec.test.js test/engine_budget.test.js", "acceptanceCriteria": ["S1 a fixture (59 events) recommends approve with why 'budget too small for a plan this size'", "12 attempts with fix rounds and no task_complete in the last 10 recommend fail 'the spec is looping'", "engine_budget.test.js park recommends approve after completed tasks"], "modelTier": "mechanical"}
```

### Task 2: Plan-sized default budget

**Goal:** An engine-run spec with no budget from its flags or engine.json starts with attempts = max(60, 5 × tasks) and tokens = round(5,000,000 × attempts / 60).

**Files:**
- Modify: `engine/lib/engine/policy.js` (`scaledBudget`, `loadConfig` gains `budget_keys`)
- Modify: `engine/lib/engine/core.js` (`specRow` near line 806, `startQueued`'s `spec_started` near line 1806)
- Modify: `engine/test/engine_budget.test.js` (line 83 test, new tests)
- Modify: `engine/test/engine_db.test.js:162` (the no-file config deepEqual gains `budget_keys: []`)

**Acceptance Criteria:**
- [ ] A 14-task plan with no budget anywhere: the spec row reads attempts 70, tokens 5833333 after `spec_started`.
- [ ] A 1-task plan with no budget anywhere: 60 / 5000000 after `spec_started` (today's numbers).
- [ ] engine.json `budget.attempts: 7` on a 14-task plan: attempts 7, tokens still scaled (5833333); flags `budget_attempts 3, budget_tokens 30`: 3 / 30.

**Verify:** `cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_budget.test.js test/engine_db.test.js test/engine_queue_report.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests in `engine/test/engine_budget.test.js`**

Replace the line-83 assertion block (`const c = mk(t); assert.deepEqual([c.add().budget_attempts, …], [60, 5000000]);`) with `const c = mk(t); assert.deepEqual([c.add().budget_attempts, c.spec().budget_tokens], [null, null]);`, then add:

```js
// mutation: drop the scaled caps from the spec_started row -> the 70/5833333 assertion fails (the row stays null)
test("no budget anywhere: the caps are set from the plan size when the spec starts", async (t) => {
  const big = mk(t, { tasks: tasks(14) });
  big.add();
  await big.until(() => big.of("spec_started").length === 1);
  assert.deepEqual([big.spec().budget_attempts, big.spec().budget_tokens], [70, 5833333]);
  const small = mk(t);
  small.add();
  await small.until(() => small.of("spec_started").length === 1);
  assert.deepEqual([small.spec().budget_attempts, small.spec().budget_tokens], [60, 5000000]);
});

test("engine.json's budget and the spec's flags still override the scaled caps", async (t) => {
  const file = mk(t, { tasks: tasks(14), config: { budget: { attempts: 7 } } });
  file.add();
  await file.until(() => file.of("spec_started").length === 1);
  assert.deepEqual([file.spec().budget_attempts, file.spec().budget_tokens], [7, 5833333]);
  const flags = mk(t, { tasks: tasks(14) });
  flags.add({ budget_attempts: 3, budget_tokens: 30 });
  await flags.until(() => flags.of("spec_started").length === 1);
  assert.deepEqual([flags.spec().budget_attempts, flags.spec().budget_tokens], [3, 30]);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd engine && node --test --test-reporter=tap test/engine_budget.test.js`
Expected: FAIL: the add() row reads 60, and the 14-task spec reads 60/5000000.

- [ ] **Step 3: Implement**

`engine/lib/engine/policy.js`, after `budgetRecommendation`, exported:

```js
// The default caps for a plan of n tasks (engine-desk-controls Part 2): attempts max(60, 5n), tokens in today's ratio.
function scaledBudget(n) {
  const attempts = Math.max(DEFAULT_BUDGET.attempts, 5 * (Number(n) || 0));
  return { attempts, tokens: Math.round((DEFAULT_BUDGET.tokens * attempts) / DEFAULT_BUDGET.attempts) };
}
```

In `loadConfig`: the ENOENT object gains `budget_keys: []`; the parsed return gains `budget_keys: Object.keys(j.budget || {})`.

`engine/lib/engine/core.js` `specRow`: replace the two `if (row.budget_… === undefined || … === null) row.budget_… = config.budget.…;` lines with:

```js
    // a cap from engine.json is stored now; with none, it stays null until spec_started sets it from the plan's size
    const fromFile = (k) => (config.budget_keys || []).includes(k);
    if (row.budget_attempts === undefined || row.budget_attempts === null) row.budget_attempts = fromFile("attempts") ? config.budget.attempts : null;
    if (row.budget_tokens === undefined || row.budget_tokens === null) row.budget_tokens = fromFile("tokens") ? config.budget.tokens : null;
```

`startQueued`: change `plan(spec); // a plan the engine cannot compile …` to `const compiled = plan(spec); // …` (keep the comment) and the `spec_started` spec row to:

```js
    const scaled = policy.scaledBudget(compiled.tasks.length);
    emit("spec_started", { spec: spec.id, rows: [["specs", { ...spec, state: "running", policy_version: policy.POLICY_VERSION, policy_hash: hash, updated_at: t,
      budget_attempts: spec.budget_attempts == null ? scaled.attempts : spec.budget_attempts,
      budget_tokens: spec.budget_tokens == null ? scaled.tokens : spec.budget_tokens }], ...retryRows()],
```

(`capsOf` keeps its `config.budget` fallback for a row still null.)

In `engine/test/engine_db.test.js:162`, add `budget_keys: []` to the expected object.

- [ ] **Step 4: Run the Verify command** → `# fail 0`. If another engine test pins a stored 60 / 5000000 on a spec before it starts, give that assertion the `spec_started` value instead.

- [ ] **Step 5: Commit**

```bash
git add engine/lib/engine/policy.js engine/lib/engine/core.js engine/test/engine_budget.test.js engine/test/engine_db.test.js
git commit -m "feat(engine): default budget scales with the plan's task count"
```

```json:metadata
{"files": ["engine/lib/engine/policy.js", "engine/lib/engine/core.js", "engine/test/engine_budget.test.js", "engine/test/engine_db.test.js"], "verifyCommand": "cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_budget.test.js test/engine_db.test.js test/engine_queue_report.test.js", "acceptanceCriteria": ["14-task plan, no budget: 70 attempts / 5833333 tokens after spec_started", "1-task plan, no budget: 60 / 5000000", "engine.json attempts 7 gives 7 with scaled tokens; flags 3/30 give 3/30"], "modelTier": "mechanical"}
```

### Task 3: Change answer on a held hold answer

**Goal:** A hold card whose answer is held shows a **Change answer** button; pressing it posts a fresh Approve/Deny card for the same wait whose tap replaces the held answer; once the spec resumes, every card of that wait loses its buttons and a press answers `already resumed; nothing to change`.

**Files:**
- Modify: `engine/lib/desk/cards.js` (`edited` gains `changeTag`; new `closed`)
- Modify: `engine/lib/desk/index.js` (`TAP`, `onTap`, `answeredCards`, new `resumedCards`, `beginAnswered`, `afterDrain`)
- Modify: `engine/lib/desk/actions.js` (`run` answer and `summary` use `inbox.answerableWait`)
- Modify: `tools/discord-bridge/lib/desk.js:10` (`TAP_RE` accepts `change:`)
- Create: `engine/test/desk_change_answer.test.js`

**Acceptance Criteria:**
- [ ] A hold answered while another spec holds the turn: its card edit has exactly one button, label `Change answer`, `custom_id` `ab:desk:<card>:change:<holdTag>`.
- [ ] Pressing it posts a fresh question card for the same wait with Approve and Deny (`hold:approve|deny:<holdTag>`), and removes the buttons of every earlier unused card of that wait; tapping Deny there writes a signal and an `answer_held` whose text ends `(replaces approve)`; Deny → Approve works the same way.
- [ ] A Confirm-first rule (`git_push`) on the fresh card's Approve asks for a Confirm tap, as on a first card.
- [ ] After the spec resumes, every question card of that wait is edited to no buttons and the text `<first line>\nanswered <answer>; resumed`; a later Change answer press or fresh-card tap replies `already resumed; nothing to change` and writes no inbox signal.
- [ ] A tap on the used first card still replies `state changed; ask again` (existing test in `desk_hold_answered.test.js` stays green), and typed `approve`/`answer <spec> approve` still never answers the hold.
- [ ] `require("tools/discord-bridge/lib/desk").TAP_RE.source === require("engine/lib/desk").TAP.source`.

**Verify:** `cd engine && node --test --test-reporter=tap --test-timeout=540000 test/desk_change_answer.test.js test/desk_hold.test.js test/desk_hold_answered.test.js test/engine_answer_held.test.js test/desk_core.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests in `engine/test/desk_change_answer.test.js`**

Build the harness from `engine/test/desk_hold_answered.test.js`'s `arrange` (lead-run spec L holds the turn, desk on, scratch env) with spec A parked on an approval hold instead of a user gate: copy how `engine/test/desk_hold.test.js` raises the hold park (its `awaiting_you` event with `stored.call_hash` and `stored.rule`, step `core:hold:<id>`). Differences from `arrange`: the park is a hold (step `core:hold:…`), the card has Approve/Deny hold buttons, and a variant parks with `stored.rule: "git_push"`. Tests:

- `a held hold answer's card keeps one Change answer button` — tap Approve; after the steps, the last edit for the card is `{id, type: "question", edit: true, text: <first line>\nanswered approve at HH:MMZ; resumes when <L> is done, buttons: [{label: "Change answer", style: 2, custom_id: \`ab:desk:${id}:change:${tag}\`}]}`.
- `Change answer posts a fresh hold card; Deny on it replaces the held approve` — press Change answer; a new non-edit card for the same wait has two buttons `hold:approve:<tag>` and `hold:deny:<tag>`; tap its Deny; the newest `answer_held` event text ends `(replaces approve)` and the wait's answer is `deny`. Then Change answer again and Approve: answer `approve`, text ends `(replaces deny)`.
- `a second Change answer press uses the earlier fresh card` — two presses; the first fresh card gets an edit with `buttons: []` and its `desk_cards.used_at` is set; a tap on its Approve replies `state changed; ask again`.
- `a git_push hold asks for Confirm on the fresh card too` — rule `git_push`; fresh card Approve → a `confirm` card; Confirm → `answer_held` with `(replaces …)`.
- `a press after the spec resumed changes nothing` — L finishes (`engine done`), A resumes (`signal` event for the wait); every question card of the wait gets an edit with `buttons: []` and text ending `\nanswered approve; resumed`; then a Change answer press and a fresh-card Deny tap each reply `already resumed; nothing to change`; the inbox `signal` count is unchanged. (mutation: drop the resumed check in onTap → the reply is `state changed; ask again` and this fails)
- `the bridge accepts the change tap`: `assert.equal(require("../../tools/discord-bridge/lib/desk").TAP_RE.source, desk.TAP.source)`.

- [ ] **Step 2: Run to verify they fail**

Run: `cd engine && node --test --test-reporter=tap test/desk_change_answer.test.js`
Expected: FAIL (no Change answer button; TAP sources differ).

- [ ] **Step 3: `engine/lib/desk/cards.js`**

`edited(id, firstLine, answer, answeredAt, holder, changeTag)`: unchanged text; `buttons` is `changeTag ? [{ label: "Change answer", style: STYLE.secondary, custom_id: \`ab:desk:${id}:change:${changeTag}\` }] : []`.
Add `closed(id, firstLine, answer)` → `{ id, type: "question", edit: true, text: \`${firstLine}\nanswered ${answer}; resumed\`, buttons: [] }` (cut the first line as `edited` does). Export it.

- [ ] **Step 4: `engine/lib/desk/index.js`**

- `TAP` gains a seventh group: `…|hold:(approve|deny):([0-9a-f]{12})|change:([0-9a-f]{12}))$/`; the same regex text goes into `tools/discord-bridge/lib/desk.js` `TAP_RE`.
- `const RESUMED = "already resumed; nothing to change";` and `const resumed = (db, waitId) => !!db.prepare("SELECT 1 FROM events WHERE kind='signal' AND json_extract(detail, '$.wait')=? LIMIT 1").get(waitId);`
- `onTap`, before the hold branch:

```js
  if (m[7] !== undefined) { // Change answer: a fresh hold card for the same wait while its answer is held
    const w = card && card.type === "question" ? inbox.answerableWait(db, card.spec) : null;
    const tag = w && w.id === card.wait && w.answered_at !== null ? actions.holdTag(db, w) : null;
    if (!tag || tag !== m[7]) { reply(dctx, "answer", card && resumed(db, card.wait) ? RESUMED : "state changed; ask again", { row: row.id }); return undefined; }
    for (const c of db.prepare("SELECT * FROM desk_cards WHERE type='question' AND wait=? AND used_at IS NULL").all(w.id)) {
      emit("desk", { step: "change_closed", spec: c.spec, wait: w.id, card: { id: c.id, type: "question", edit: true, text: c.text, buttons: [] }, rows: [use(c)] });
    }
    post(dctx, "question", (id) => cards.question(id, w, tag), { spec: w.spec, wait: w.id, options: "approve|deny", hash: actions.holdHash(db, w) },
      { spec: w.spec, wait: w.id, change: true });
    return undefined;
  }
```

- Hold branch: `const w = card && card.type === "question" && card.used_at === null ? inbox.answerableWait(db, card.spec) : null;` and the refusal replies `RESUMED` when `card && resumed(db, card.wait)`, else `state changed; ask again`.
- Confirm-of-a-destructive-hold branch (line 145): `inbox.answerableWait` in place of `inbox.openWaitFor`.
- `answeredCards`: the card lookup takes the newest card of the wait (`… WHERE type='question' AND wait=? ORDER BY rowid DESC LIMIT 1`), and the edit passes `actions.holdTag(db, open)` as `changeTag` (null for a non-hold wait, so those edits keep `buttons: []`).
- `resumedCards(dctx)`: cursor `desk_state` key `resumed_seq`, seeded in `beginAnswered` at `MAX(seq)` when missing (same rule as `answered_seq`). For each `signal` event after the cursor whose wait has a hold step (`String(detail.step).startsWith("core:hold:")`) and an `answer_held` event naming it: one `desk` event per question card of that wait, `step: "resumed"`, `card: cards.closed(c.id, c.text.split("\n")[0], detail.answer)`, rows: the card with `used_at` set when null, and the cursor at that event's seq. Waits with no held answer: only the cursor moves. Call it in `afterDrain` right after `answeredCards(dctx)`.

- [ ] **Step 5: `engine/lib/desk/actions.js`**

In `run` (`answer`) and `summary` (`answer`), `inbox.answerableWait` in place of `inbox.openWaitFor`. The line-148 hold guard stays byte-identical.

- [ ] **Step 6: Run the Verify command** → `# fail 0`; also `cd tools/discord-bridge && node --test test/*.test.js` → `# fail 0`.

- [ ] **Step 7: Commit**

```bash
git add engine/lib/desk/cards.js engine/lib/desk/index.js engine/lib/desk/actions.js tools/discord-bridge/lib/desk.js engine/test/desk_change_answer.test.js
git commit -m "feat(desk): Change answer button on a held hold answer"
```

```json:metadata
{"files": ["engine/lib/desk/cards.js", "engine/lib/desk/index.js", "engine/lib/desk/actions.js", "tools/discord-bridge/lib/desk.js", "engine/test/desk_change_answer.test.js"], "verifyCommand": "cd engine && node --test --test-reporter=tap --test-timeout=540000 test/desk_change_answer.test.js test/desk_hold.test.js test/desk_hold_answered.test.js test/engine_answer_held.test.js test/desk_core.test.js", "acceptanceCriteria": ["held hold answer card edit has exactly one Change answer button ab:desk:<card>:change:<holdTag>", "Change answer posts a fresh Approve/Deny card for the same wait and removes buttons from earlier unused cards; Deny there gives answer_held '(replaces approve)'", "git_push rule still asks for Confirm on the fresh card", "after resume every card of the wait is edited to no buttons '…answered <a>; resumed'; later presses reply 'already resumed; nothing to change' with no new signal", "used first card tap still 'state changed; ask again'; typed text never answers a hold", "bridge TAP_RE.source equals engine desk TAP.source"], "modelTier": "standard"}
```

### Task 4: The pause module

**Goal:** `engine/lib/engine/pause.js` stores and reads every pause kind, parses pause times, reads the status-line tap, decides threshold pauses, and writes the board's pause file.

**Files:**
- Create: `engine/lib/engine/pause.js`
- Create: `engine/test/engine_pause.test.js`

**Acceptance Criteria:**
- [ ] `parseWhen("07:00", noon)` is tomorrow 07:00 local, `"13:30"` today, `"2h"`/`"30m"` add to now; `""`, `"0h"`, `"24:00"`, `"2d"` are null.
- [ ] Manual and timed pauses are stored apart; `resumeNow` clears both with one `engine_resumed` event and returns `nothing is paused` with no event when nothing is.
- [ ] `check` trips at `>=` (64.9 does not trip 65), skips a limit overridden until its reset, clears after a reset only on a tap received after it (or 900 s with none), re-arms when that tap is still over, and clears when the threshold is set off.
- [ ] The pause file holds `paused`, the first reason, the latest `until` (null when one pause has none) and `stopped_by_user`.

**Verify:** `cd engine && node --test --test-reporter=tap test/engine_pause.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing test `engine/test/engine_pause.test.js`** (mutations: `>=` to `>` in `check` → `64.9 does not trip 65` still passes but `tapAt(65)` start fails; drop `if (over && t < over) continue;` → the override assertion fails):

```js
"use strict";
// engine-desk-controls Parts 3 and 5: the pause module (engine/lib/engine/pause.js). A scratch database and a scratch
// TC_STATE (tmpEnv); the clock is passed in. TZ is fixed so "next 07:00" is checked in a zone that is not UTC.
process.env.TZ = "America/New_York";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const pause = require("../lib/engine/pause");

// 2026-01-15 12:00 in New York (17:00Z)
const NOON = Date.UTC(2026, 0, 15, 17, 0, 0) / 1000;

function mk(t) {
  const env = tmpEnv();
  const db = dbm.open("pause-test");
  const log = [];
  const emit = (kind, d) => {
    for (const [, r] of d.rows) db.prepare("INSERT OR REPLACE INTO desk_state (key, value, updated_at) VALUES (?, ?, ?)").run(r.key, r.value, r.updated_at);
    log.push({ kind, ...d });
  };
  const tapFile = (o) => {
    const dir = path.join(env.state, "statusline");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "s1.json"), JSON.stringify(o));
  };
  t.after(() => { db.close(); env.restore(); });
  return { env, db, log, emit, tapFile };
}

test("parseWhen: HH:MM is the next local occurrence, Nh and Nm add to now, anything else is null", () => {
  assert.equal(pause.parseWhen("13:30", NOON), NOON + 5400);
  assert.equal(pause.parseWhen("07:00", NOON), NOON + 19 * 3600, "a time already past today means tomorrow");
  assert.equal(pause.parseWhen("12:00", NOON), NOON + 86400, "now itself is past");
  assert.equal(pause.parseWhen("2h", NOON), NOON + 7200);
  assert.equal(pause.parseWhen("30m", NOON), NOON + 1800);
  for (const bad of ["", "0h", "24:00", "7", "tomorrow", "2d", "7:5", null]) assert.equal(pause.parseWhen(bad, NOON), null, String(bad));
});

test("fmt: local HH:MM, with the date when a day or more away", () => {
  assert.equal(pause.fmt(NOON + 3600, NOON), "13:00");
  assert.equal(pause.fmt(NOON + 2 * 86400, NOON), "2026-01-17 12:00");
});

test("manual and timed pauses are stored apart; resume clears both and says so once", (t) => {
  const h = mk(t);
  assert.deepEqual(pause.active(h.db, NOON), []);
  assert.equal(pause.pauseNow(h.emit, NOON, null), "[Engine] paused: by you");
  assert.equal(pause.pauseNow(h.emit, NOON, NOON + 3600), "[Engine] paused: by you until 13:00");
  assert.deepEqual(pause.active(h.db, NOON).map((p) => [p.kind, p.until]), [["manual", null], ["timed", NOON + 3600]]);
  assert.deepEqual(pause.active(h.db, NOON + 3600).map((p) => p.kind), ["manual"], "a timed pause past its end is not active");
  assert.equal(pause.resumeNow(h.emit, h.db, NOON), "[Engine] resumed: by you");
  assert.deepEqual(pause.active(h.db, NOON), []);
  assert.deepEqual(h.log.map((e) => e.kind), ["engine_paused", "engine_paused", "engine_resumed"]);
  assert.equal(pause.resumeNow(h.emit, h.db, NOON), "nothing is paused");
  assert.equal(h.log.length, 3, "no event when nothing changed");
});

test("resume leaves a usage-limit pause and names it", (t) => {
  const h = mk(t);
  h.db.prepare("INSERT INTO timers (id, spec, job, kind, due_at, payload, fired_at) VALUES ('usage:1', NULL, NULL, 'usage_reset', ?, NULL, NULL)").run(NOON + 7200);
  pause.pauseNow(h.emit, NOON, null);
  assert.equal(pause.resumeNow(h.emit, h.db, NOON), "[Engine] resumed: by you; the usage limit still holds until 14:00");
  assert.deepEqual(pause.active(h.db, NOON).map((p) => p.kind), ["usage_limit"]);
});

test("thresholds: runtime over engine.json, off is none, out of range is none", (t) => {
  const h = mk(t);
  const cfg = { usage_thresholds: { weekly: 65, "5h": 80 } };
  assert.deepEqual(pause.thresholds(h.db, {}), { weekly: null, "5h": null });
  assert.deepEqual(pause.thresholds(h.db, cfg), { weekly: 65, "5h": 80 });
  pause.setThreshold(h.emit, NOON, "weekly", 50);
  pause.setThreshold(h.emit, NOON, "5h", "off");
  assert.deepEqual(pause.thresholds(h.db, cfg), { weekly: 50, "5h": null });
  assert.deepEqual(pause.thresholds(h.db, { usage_thresholds: { weekly: 0 } }).weekly, 50);
  assert.deepEqual(pause.describe(h.db, NOON, cfg), ["thresholds: weekly 50%"]);
});

test("tap: the newest tap with rate_limits within 15 min, else null", (t) => {
  const h = mk(t);
  assert.equal(pause.tap(NOON), null);
  h.tapFile({ received_at: NOON - 60, rate_limits: { five_hour: { used_percentage: 36, resets_at: NOON + 3600 }, seven_day: { used_percentage: 64.9, resets_at: NOON + 86400 } } });
  assert.deepEqual(pause.tap(NOON), { received_at: NOON - 60, weekly: { used: 64.9, resets_at: NOON + 86400 }, "5h": { used: 36, resets_at: NOON + 3600 } });
  assert.equal(pause.tap(NOON + 901), null, "older than 15 min counts as unknown");
});

test("check: >= on the raw percentage, override until reset, a reset waits for a fresh tap, off clears", (t) => {
  const h = mk(t);
  const cfg = { usage_thresholds: { weekly: 65 } };
  const tapAt = (used, received_at = NOON, resets_at = NOON + 86400) => ({ received_at, weekly: { used, resets_at } });
  assert.deepEqual(pause.check(h.db, NOON, cfg, tapAt(64.9)), { start: [], clear: [], unknown: false }, "64.9 does not trip 65");
  assert.deepEqual(pause.check(h.db, NOON, cfg, null), { start: [], clear: [], unknown: true });
  const s = pause.check(h.db, NOON, cfg, tapAt(65)).start;
  assert.deepEqual(s, [{ limit: "weekly", used: 65, at: 65, resets_at: NOON + 86400 }]);
  h.emit("usage_threshold", { rows: [pause.startRow(s[0], NOON)] });
  assert.deepEqual(pause.active(h.db, NOON).map((p) => p.reason), ["weekly usage 65% (threshold 65%)"]);
  assert.equal(pause.thresholdLine(s[0], NOON, false), "[Engine] paused: weekly usage 65% (threshold 65%) until 2026-01-16 12:00");
  assert.equal(pause.thresholdLine({ ...s[0], used: 66 }, NOON, true), "[Engine] pausing after the running job: weekly usage 66% (threshold 65%)");
  // before the reset nothing changes
  assert.deepEqual(pause.check(h.db, NOON + 3600, cfg, tapAt(10, NOON + 3600)), { start: [], clear: [], unknown: false });
  // after the reset: a tap from before it is not enough; one after it decides; none within 15 min clears
  const R = NOON + 86400;
  assert.deepEqual(pause.check(h.db, R + 60, cfg, tapAt(10, R - 1)).clear, []);
  assert.deepEqual(pause.check(h.db, R + 60, cfg, tapAt(10, R + 30)).clear, ["weekly"]);
  assert.deepEqual(pause.check(h.db, R + 60, cfg, tapAt(70, R + 30, R + 7 * 86400)).start.map((x) => x.resets_at), [R + 7 * 86400]);
  assert.deepEqual(pause.check(h.db, R + 901, cfg, null).clear, ["weekly"]);
  // resume overrides it until the reset, then the threshold is watched again
  pause.resumeNow(h.emit, h.db, NOON);
  assert.deepEqual(pause.active(h.db, NOON), []);
  assert.deepEqual(pause.check(h.db, NOON + 60, cfg, tapAt(90, NOON + 60)).start, []);
  assert.equal(pause.check(h.db, R, cfg, tapAt(90, R)).start.length, 1);
  // off clears an active threshold pause
  h.emit("usage_threshold", { rows: [pause.startRow(s[0], NOON)] });
  pause.setThreshold(h.emit, NOON, "weekly", "off");
  assert.deepEqual(pause.check(h.db, NOON, cfg, tapAt(90)).clear, ["weekly"]);
});

test("the pause file: paused, the first reason, the latest end (null when one has none), stopped_by_user", (t) => {
  const h = mk(t);
  const read = () => { pause.writeFile("pause-test", pause.fileText(h.db, NOON, false), NOON); return pause.readFile("pause-test"); };
  assert.deepEqual(read(), { paused: false, reason: null, until: null, stopped_by_user: false, updated_at: NOON });
  pause.pauseNow(h.emit, NOON, NOON + 600);
  assert.deepEqual(read(), { paused: true, reason: "by you", until: NOON + 600, stopped_by_user: false, updated_at: NOON });
  pause.pauseNow(h.emit, NOON, null);
  assert.equal(read().until, null);
  assert.equal(JSON.parse(pause.fileText(h.db, NOON, true)).stopped_by_user, true);
  assert.equal(pause.filePath("pause-test"), path.join(h.env.engineDir, "pause-test.pause.json"));
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd engine && node --test --test-reporter=tap test/engine_pause.test.js`
Expected: FAIL, `Cannot find module '../lib/engine/pause'`.

- [ ] **Step 3: Create `engine/lib/engine/pause.js`**

```js
"use strict";
// Engine pauses (engine-desk-controls spec, Parts 3 and 5). Four kinds, each stored on its own: manual (desk_state
// `paused` = "1"), timed (`pause_until` = epoch s), usage threshold (`usage_pause:<limit>` = JSON {used, at, resets_at})
// and usage limit (core.js's pending `usage_reset` timer). The engine starts no job and no spec while any is active.
// Runtime thresholds are `threshold:<limit>` ("65" or "off"); `threshold_override:<limit>` (epoch s) is a resume that
// overrides a threshold pause until that limit's reset. Writes go through the caller's emit, one event per change.
// Pure over the database and the clock given, except tap() (reads the status-line tap files) and the pause file.
const fs = require("node:fs");
const path = require("node:path");
const paths = require("./paths");

const LIMITS = { weekly: "seven_day", "5h": "five_hour" };
const LABEL = { weekly: "weekly", "5h": "5-hour" };
const TAP_FRESH_S = 900; // an older tap counts as unknown; also how long a reset waits for a tap received after it

const get = (db, k) => { const r = db.prepare("SELECT value FROM desk_state WHERE key=?").get(k); return r && r.value !== null && r.value !== "" ? r.value : null; };
const row = (k, value, t) => ["desk_state", { key: k, value: value === null || value === undefined ? null : String(value), updated_at: t }];
const json = (s) => { try { return JSON.parse(s); } catch (_) { return null; } };
const pad = (n) => String(n).padStart(2, "0");

// "07:00" -> the next local 07:00 after t (today, else tomorrow); "2h" / "30m" -> t plus that. null: not a time.
function parseWhen(text, t) {
  const s = String(text === undefined || text === null ? "" : text).trim().toLowerCase();
  let m = /^([0-9]{1,4})(h|m)$/.exec(s);
  if (m) { const n = Number(m[1]); return n > 0 ? t + n * (m[2] === "h" ? 3600 : 60) : null; }
  m = /^([01]?[0-9]|2[0-3]):([0-5][0-9])$/.exec(s);
  if (!m) return null;
  const d = new Date(t * 1000);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (d.getTime() / 1000 <= t) d.setDate(d.getDate() + 1);
  return d.getTime() / 1000;
}

// A resume time as the user reads it: local HH:MM, with the date in front when it is a day or more away.
function fmt(s, t) {
  const d = new Date(s * 1000);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return s - t >= 86400 ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}` : hm;
}

// The threshold per limit, a whole 1..100 or null: the runtime setting ("off" is none) over engine.json usage_thresholds.
function thresholds(db, config) {
  const out = {};
  for (const lim of Object.keys(LIMITS)) {
    const rt = get(db, `threshold:${lim}`);
    const pol = config && config.usage_thresholds ? config.usage_thresholds[lim] : undefined;
    let v = null;
    if (rt === "off") v = null;
    else if (rt !== null) v = Number(rt);
    else if (pol !== undefined && pol !== null) v = Number(pol);
    out[lim] = Number.isInteger(v) && v >= 1 && v <= 100 ? v : null;
  }
  return out;
}

// The newest status-line tap with rate_limits, when received within TAP_FRESH_S of t:
// {received_at, weekly: {used, resets_at}, "5h": {used, resets_at}} (a limit the tap lacks is absent). Else null.
function tap(t) {
  const dir = path.join(paths.stateDir(), "statusline");
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith(".json")); } catch (_) { return null; }
  let newest = null;
  for (const f of names) {
    let o = null;
    try { o = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (_) { o = null; }
    if (o && typeof o === "object" && o.rate_limits && (!newest || (o.received_at || 0) > (newest.received_at || 0))) newest = o;
  }
  if (!newest || !(t - (newest.received_at || 0) <= TAP_FRESH_S)) return null;
  const out = { received_at: newest.received_at };
  for (const [lim, k] of Object.entries(LIMITS)) {
    const w = newest.rate_limits[k];
    if (w && typeof w.used_percentage === "number") out[lim] = { used: w.used_percentage, resets_at: w.resets_at };
  }
  return out;
}

// Every active pause, manual, timed, threshold (weekly, 5h), usage limit: [{kind, reason, until, limit?}].
function active(db, t) {
  const out = [];
  if (get(db, "paused") === "1") out.push({ kind: "manual", reason: "by you", until: null });
  const until = Number(get(db, "pause_until"));
  if (until > t) out.push({ kind: "timed", reason: "by you", until });
  for (const lim of Object.keys(LIMITS)) {
    const o = json(get(db, `usage_pause:${lim}`));
    if (o) out.push({ kind: "threshold", limit: lim, reason: `${LABEL[lim]} usage ${o.used}% (threshold ${o.at}%)`, until: o.resets_at || null });
  }
  const u = db.prepare("SELECT due_at FROM timers WHERE kind='usage_reset' AND fired_at IS NULL ORDER BY due_at DESC LIMIT 1").get();
  if (u) out.push({ kind: "usage_limit", reason: "usage limit", until: u.due_at });
  return out;
}

const line = (p, t) => `[Engine] paused: ${p.reason}${p.until ? ` until ${fmt(p.until, t)}` : ""}`;

// The status lines: one per active pause, then the thresholds set (none set: no line).
function describe(db, t, config) {
  const out = active(db, t).map((p) => `paused: ${p.reason}${p.until ? ` until ${fmt(p.until, t)}` : ""}`);
  const th = thresholds(db, config);
  const set = Object.keys(LIMITS).filter((l) => th[l] !== null).map((l) => `${l} ${th[l]}%`);
  if (set.length) out.push(`thresholds: ${set.join(", ")}`);
  return out;
}

// The user pauses: until null is indefinite (manual), else timed. One `engine_paused` event; returns its line.
function pauseNow(emit, t, until) {
  const text = line({ reason: "by you", until: until || null }, t);
  emit("engine_paused", { rows: [until ? row("pause_until", until, t) : row("paused", "1", t)], pause: until ? "timed" : "manual",
    reason: "by you", until: until || null, text });
  return text;
}

// The user resumes: manual and timed pauses end, and each threshold pause is overridden until its limit resets. A
// usage-limit pause stays. One `engine_resumed` event when anything changed; returns the reply text.
function resumeNow(emit, db, t) {
  const rows = [];
  if (get(db, "paused") === "1") rows.push(row("paused", "0", t));
  if (get(db, "pause_until") !== null) rows.push(row("pause_until", null, t));
  for (const lim of Object.keys(LIMITS)) {
    const o = json(get(db, `usage_pause:${lim}`));
    if (o) rows.push(row(`usage_pause:${lim}`, null, t), row(`threshold_override:${lim}`, o.resets_at, t));
  }
  if (!rows.length) return "nothing is paused";
  const text = "[Engine] resumed: by you";
  emit("engine_resumed", { rows, reason: "by you", text });
  const lim = active(db, t).find((p) => p.kind === "usage_limit");
  return lim ? `${text}; the usage limit still holds until ${fmt(lim.until, t)}` : text;
}

// A runtime threshold for one limit: a whole 1..100, or "off". One `threshold_set` event; returns the reply text.
function setThreshold(emit, t, limit, at) {
  const text = `threshold ${limit}: ${at === "off" ? "off" : `${at}%`}`;
  emit("threshold_set", { rows: [row(`threshold:${limit}`, at, t)], limit, at, text });
  return text;
}

// One tick's threshold decision: {start: [{limit, used, at, resets_at}], clear: [limit], unknown}. `start` also holds a
// pause whose reset came with usage still at or over its threshold (a tap received after the reset says so); a reset
// with no such tap within TAP_FRESH_S clears. `unknown`: a threshold is set and the tap has nothing fresh for it.
// tapNow: tap(t). Comparison is >= on the raw used_percentage (64.9 does not trip 65).
function check(db, t, config, tapNow) {
  const th = thresholds(db, config);
  const out = { start: [], clear: [], unknown: false };
  for (const lim of Object.keys(LIMITS)) {
    const at = th[lim];
    const cur = json(get(db, `usage_pause:${lim}`));
    const w = tapNow ? tapNow[lim] : undefined;
    if (cur) {
      if (at === null) { out.clear.push(lim); continue; }
      if (t < cur.resets_at) continue;
      if (w && tapNow.received_at > cur.resets_at) {
        if (w.used >= at) out.start.push({ limit: lim, used: w.used, at, resets_at: w.resets_at });
        else out.clear.push(lim);
      } else if (t > cur.resets_at + TAP_FRESH_S) out.clear.push(lim);
      continue;
    }
    if (at === null) continue;
    const over = Number(get(db, `threshold_override:${lim}`));
    if (over && t < over) continue;
    if (!w) { out.unknown = true; continue; }
    if (w.used >= at) out.start.push({ limit: lim, used: w.used, at, resets_at: w.resets_at });
  }
  return out;
}

// The rows and line of a threshold pause starting (running: a job is still at work, and finishes first).
const startRow = (s, t) => row(`usage_pause:${s.limit}`, JSON.stringify({ used: s.used, at: s.at, resets_at: s.resets_at }), t);
const clearRows = (lim, t) => [row(`usage_pause:${lim}`, null, t), row(`threshold_override:${lim}`, null, t)];
const thresholdLine = (s, t, running) => (running
  ? `[Engine] pausing after the running job: ${LABEL[s.limit]} usage ${s.used}% (threshold ${s.at}%)`
  : `[Engine] paused: ${LABEL[s.limit]} usage ${s.used}% (threshold ${s.at}%) until ${fmt(s.resets_at, t)}`);

// The board's view, <engineDir>/<project>.pause.json (board/engine_pause.py reads it, runs no command):
// {paused, reason, until, stopped_by_user, updated_at}. until: the latest end of the active pauses, null when one has none.
const filePath = (project) => path.join(paths.engineDir(), `${project}.pause.json`);
function fileText(db, t, stopped) {
  const a = active(db, t);
  const until = !a.length || a.some((p) => !p.until) ? null : Math.max(...a.map((p) => p.until));
  return JSON.stringify({ paused: a.length > 0, reason: a.length ? a[0].reason : null, until, stopped_by_user: !!stopped });
}
function writeFile(project, text, t) {
  const f = filePath(project);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.tmp`, JSON.stringify({ ...JSON.parse(text), updated_at: t }));
  fs.renameSync(`${f}.tmp`, f);
}
function readFile(project) { try { return JSON.parse(fs.readFileSync(filePath(project), "utf8")); } catch (_) { return null; } }

module.exports = { LIMITS, LABEL, TAP_FRESH_S, parseWhen, fmt, thresholds, tap, active, line, describe, pauseNow, resumeNow, setThreshold,
  check, startRow, clearRows, thresholdLine, filePath, fileText, writeFile, readFile };
```

- [ ] **Step 4: Run the Verify command** → `# pass 8`, `# fail 0` (the planner ran this exact pair once on base 4a3312a1: 8 pass).

- [ ] **Step 5: Commit**

```bash
git add engine/lib/engine/pause.js engine/test/engine_pause.test.js
git commit -m "feat(engine): pause module (manual, timed, threshold, pause file)"
```

```json:metadata
{"files": ["engine/lib/engine/pause.js", "engine/test/engine_pause.test.js"], "verifyCommand": "cd engine && node --test --test-reporter=tap test/engine_pause.test.js", "acceptanceCriteria": ["parseWhen: next local HH:MM, Nh/Nm add, bad input null", "manual and timed pauses stored apart; resumeNow clears both with one engine_resumed event, 'nothing is paused' with no event otherwise", "check: >= on raw percent, override until reset, reset needs a later tap or 900 s, re-arms when still over, off clears", "pause file: paused, first reason, latest until or null, stopped_by_user"], "modelTier": "mechanical"}
```

### Task 5: The core honours pauses (manual, timed, file, lines)

**Goal:** The core starts no job and no spec while any pause is active (desk on or off), applies `pause`/`resume` inbox rows, ends a timed pause on its own with `[Engine] resumed: timer`, writes the pause file, and turns the pause events into lead and feed lines.

**Files:**
- Modify: `engine/lib/engine/core.js` (dispatch ~1567, startQueued ~1782, handler ~943, tick, `usage_reset` timer text ~696, `start`, `recordStop`, desk context ~313 gains `config`)
- Modify: `engine/lib/engine/lead.js` (`TEXT`)
- Modify: `engine/lib/engine/feed.js` (tiers, as-written kinds)
- Create: `engine/test/engine_pause_core.test.js`

**Acceptance Criteria:**
- [ ] An inbox row `{source: "user", kind: "pause", payload: {}}` stops new dispatches with the desk off; a job already running finishes (`job_done`, no `job_failed`); event `engine_paused` text `[Engine] paused: by you`.
- [ ] A row with `payload: {until: t + 600}` ends by itself once the clock passes it: one `engine_resumed` with reason `timer`, text `[Engine] resumed: timer`, then dispatch goes on.
- [ ] A `{kind: "resume"}` row clears the pause: `engine_resumed` text `[Engine] resumed: by you`.
- [ ] `<engineDir>/<project>.pause.json` reads `paused: true` while paused and `false` after; after `recordStop` `stopped_by_user: true`; a new `core.start` on the same project writes `stopped_by_user: false`.
- [ ] A pause row written before the engine starts holds at its start (no dispatch).
- [ ] `lead.js` gives `engine_paused` and `engine_resumed` their `text`, and `usage_resumed` the line `[Engine] resumed: limit reset`; `feed.line` posts them whole at tier `progress`.
- [ ] Existing desk pause tests stay green (`desk_core.test.js` "pause keeps a pending job from starting", "pause keeps a queued spec from starting").

**Verify:** `cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_pause_core.test.js test/engine_pause.test.js test/desk_core.test.js test/engine_feed.test.js test/engine_stop.test.js test/engine_idle.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests `engine/test/engine_pause_core.test.js`**

Harness: copy `mk` from `engine/test/engine_budget.test.js` (fake backend, injected clock, scratch `tmpEnv`, `core.start` with `desk` unset and no home channel, so the desk is off). Difference: `notify` collects lines into an array; add `h.row(kind, payload)` = `inbox.insert(h.db, { source: "user", source_id: \`${kind}:${++n}\`, kind, payload }, h.clock.t)`. Tests, one per acceptance criterion above, named:
`a pause row stops new jobs with the desk off; the running job finishes` (mutation: drop the pause check in dispatch → a second dispatch happens and this fails),
`a timed pause ends by itself: [Engine] resumed: timer`,
`a resume row ends the pause: [Engine] resumed: by you`,
`the pause file follows the pause and the stop`,
`a pause row written before the engine starts holds at its start`,
`pause events are lead lines and progress feed lines, as written` (call `require("../lib/engine/feed").line("p", event)` on the stored events; assert `.text` equals the event's `text` and `.tier === "progress"`).

- [ ] **Step 2: Run to verify they fail**

Run: `cd engine && node --test --test-reporter=tap test/engine_pause_core.test.js`
Expected: FAIL (`unknown user row kind pause` drop; no `engine_paused`).

- [ ] **Step 3: Implement in `engine/lib/engine/core.js`**

- `const pause = require("./pause");`
- `const pausedNow = () => pause.active(db, now()).some((p) => p.kind !== "usage_limit");` (the usage limit keeps its own `usagePaused()` path). In `dispatch` and `startQueued`, replace `if (deskOn && desk.paused(db)) return;` with `if (pausedNow()) return;` (keep the comments, say "any pause" for "desk `pause`").
- `handler`, user rows: `if (row.kind === "pause") { pause.pauseNow(emit, now(), Number((parse(row.payload) || {}).until) || null); return undefined; }` and `if (row.kind === "resume") { pause.resumeNow(emit, db, now()); return undefined; }`.
- `function pauseTick()`, called in `tick` right before `startQueued()`: when `desk_state` `pause_until` is set and `<= now()`, emit `engine_resumed` with rows `[["desk_state", { key: "pause_until", value: null, updated_at: t }]]`, `reason: "timer"`, `text: "[Engine] resumed: timer"`.
- Pause file: `let pauseWritten = null; let stoppedByUser = false;` and `function writePause() { try { const txt = pause.fileText(db, now(), stoppedByUser); if (txt !== pauseWritten) { pause.writeFile(project, txt, now()); pauseWritten = txt; } } catch (_) { /* best effort: the board then nags */ } }`. Call it once in `start` after the database opens, at the end of every `tick`, and in `recordStop` after setting `stoppedByUser = true`.
- Pass `config` into `desk.context({ … })` (Task 7 reads `dctx.config`).

`engine/lib/engine/lead.js` `TEXT`: `engine_paused: (e, d) => d.text`, `engine_resumed: (e, d) => d.text`, `usage_resumed: () => "[Engine] resumed: limit reset"`.

`engine/lib/engine/feed.js`: add `engine_paused`, `engine_resumed` (and Task 9's `usage_threshold`) to `PROGRESS`, and post them as written: `const asWritten = ["stale_wait", "engine_paused", "engine_resumed", "usage_threshold"].includes(event.kind);`.

- [ ] **Step 4: Run the Verify command** → `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add engine/lib/engine/core.js engine/lib/engine/lead.js engine/lib/engine/feed.js engine/test/engine_pause_core.test.js
git commit -m "feat(engine): core honours manual and timed pauses, writes the pause file"
```

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/lib/engine/lead.js", "engine/lib/engine/feed.js", "engine/test/engine_pause_core.test.js"], "verifyCommand": "cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_pause_core.test.js test/engine_pause.test.js test/desk_core.test.js test/engine_feed.test.js test/engine_stop.test.js test/engine_idle.test.js", "acceptanceCriteria": ["pause row with desk off: no new dispatch, running job finishes, engine_paused '[Engine] paused: by you'", "timed pause ends by itself: one engine_resumed reason timer '[Engine] resumed: timer'", "resume row: '[Engine] resumed: by you'", "pause file paused true/false; stopped_by_user true after recordStop, false after a new start", "pause row written before start holds at start", "lead and feed lines carry the event text; feed tier progress", "existing desk pause tests stay green"], "modelTier": "standard"}
```

### Task 6: CLI `engine pause` and `engine unpause`, status header

**Goal:** `tmux-ctl engine pause [--until HH:MM | --for <n>h|<n>m | --at <1-100>|off [--window weekly|5h]]` and `tmux-ctl engine unpause` write the inbox rows the core applies, and `engine status` opens with the active pauses and thresholds.

**Files:**
- Modify: `engine/lib/engine/cli.js` (SUBS, VALUE_FLAGS, `cmdPause`, `cmdUnpause`, `cmdStatus`, dispatch switch)
- Modify: `engine/test/engine_cli.test.js:90`, `engine/test/engine_stop.test.js:243-247`
- Create: `engine/test/engine_cli_pause.test.js`
- Modify: `bin/tmux-ctl:91` (help text, same line)

**Acceptance Criteria:**
- [ ] The usage line is `engine: usage: engine <run|status|events|resume|signal|rebuild|enqueue|start|done|drop|set-integration|schedule|wake|merge-branch|repo|inbox-add|ask|say|note|pause|unpause|stop> ...`.
- [ ] `pause` writes `{kind: "pause", payload: {}}`; `--for 2h` `{until: now+7200}` (±5 s); `--until 07:00` `{until: pause.parseWhen("07:00", now)}`; `--at 65 --window 5h` `{kind: "threshold", payload: {at: 65, window: "5h"}}`; `--at off` `{at: "off", window: "weekly"}`; `unpause` `{kind: "resume", payload: {}}`.
- [ ] `--at 0`, `--at 101`, `--for 2d`, `--until 25:00`, `--for 2h --until 07:00`, `--window 5h` alone, a positional: exit 2, nothing written.
- [ ] With no engine running each prints `no engine is running: it applies at the next tmux-ctl engine start`.
- [ ] `status` with `desk_state paused=1` and runtime `threshold:weekly=65` prints `paused: by you` then `thresholds: weekly 65%` before the spec lines; with the pause file `stopped_by_user: true` and no engine running it prints `stopped: by the user` first; with nothing paused the output is unchanged.
- [ ] `zsh bin/tmux-ctl help` output line count is unchanged and contains `engine pause`.

**Verify:** `cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_cli_pause.test.js test/engine_cli.test.js test/engine_stop.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Update the two usage pins and write the failing tests**

`engine/test/engine_cli.test.js:90`: the expected string gets `|note|pause|unpause|stop>`. `engine/test/engine_stop.test.js:243-247`: title `engine with no subcommand lists pause, unpause and stop at the end of its usage line`, regex `/\|note\|pause\|unpause\|stop> \.\.\.\n$/`.

`engine/test/engine_cli_pause.test.js`:

```js
"use strict";
// engine-desk-controls Parts 3 and 5: `engine pause` / `engine unpause` write one inbox row each; `engine status` opens
// with the active pauses and thresholds. cli.main in-process, a scratch TC_ENGINE_DIR and TC_STATE; no engine runs.
process.env.TZ = "America/New_York";
const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const { tmpEnv } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const cli = require("../lib/engine/cli");
const pause = require("../lib/engine/pause");

const P = "cli-pause-test";
function mk(t) {
  const env = tmpEnv();
  dbm.open(P).close();
  t.after(() => env.restore());
  const run = async (args) => {
    const out = []; const err = [];
    const code = await cli.main([...args, "--project", P], { out: (s) => out.push(s), err: (s) => err.push(s), cwd: os.tmpdir() });
    return { code, out: out.join("\n"), err: err.join("") };
  };
  const rows = () => { const d = dbm.open(P); try { return d.prepare("SELECT kind, payload FROM inbox ORDER BY id").all().map((r) => ({ kind: r.kind, payload: JSON.parse(r.payload) })); } finally { d.close(); } };
  return { env, run, rows };
}

test("pause and unpause write one inbox row each", async (t) => {
  const h = mk(t);
  const t0 = Date.now() / 1000;
  for (const a of [["pause"], ["pause", "--for", "2h"], ["pause", "--until", "07:00"], ["pause", "--at", "65", "--window", "5h"], ["pause", "--at", "off"], ["unpause"]]) {
    const r = await h.run(a);
    assert.equal(r.code, 0, `${a.join(" ")}: ${r.err}`);
    assert.match(r.out, /no engine is running: it applies at the next tmux-ctl engine start/);
  }
  const got = h.rows();
  assert.deepEqual(got.map((r) => r.kind), ["pause", "pause", "pause", "threshold", "threshold", "resume"]);
  assert.deepEqual(got[0].payload, {});
  assert.ok(Math.abs(got[1].payload.until - (t0 + 7200)) < 5);
  assert.ok(Math.abs(got[2].payload.until - pause.parseWhen("07:00", t0)) < 5);
  assert.deepEqual([got[3].payload, got[4].payload, got[5].payload], [{ at: 65, window: "5h" }, { at: "off", window: "weekly" }, {}]);
});

// mutation: drop the range check on --at -> `--at 101` exits 0 and this fails
test("bad pause flags exit 2 and write nothing", async (t) => {
  const h = mk(t);
  for (const a of [["pause", "--at", "0"], ["pause", "--at", "101"], ["pause", "--for", "2d"], ["pause", "--until", "25:00"],
    ["pause", "--for", "2h", "--until", "07:00"], ["pause", "--window", "5h"], ["pause", "now"], ["unpause", "now"]]) {
    assert.equal((await h.run(a)).code, 2, a.join(" "));
  }
  assert.deepEqual(h.rows(), []);
});

test("status opens with the pauses and thresholds; nothing paused leaves it as it was", async (t) => {
  const h = mk(t);
  assert.equal((await h.run(["status"])).out, "no specs");
  const d = dbm.open(P);
  try {
    d.prepare("INSERT INTO desk_state (key, value, updated_at) VALUES ('paused', '1', 0), ('threshold:weekly', '65', 0)").run();
  } finally { d.close(); }
  assert.equal((await h.run(["status"])).out, "paused: by you\nthresholds: weekly 65%\nno specs");
  pause.writeFile(P, JSON.stringify({ paused: false, reason: null, until: null, stopped_by_user: true }), 0);
  assert.match((await h.run(["status"])).out, /^stopped: by the user\npaused: by you\n/);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `cd engine && node --test --test-reporter=tap test/engine_cli_pause.test.js test/engine_cli.test.js`
Expected: FAIL (unknown subcommand `pause`; the usage pin).

- [ ] **Step 3: Implement in `engine/lib/engine/cli.js`**

- `SUBS`: `…, "say", "note", "pause", "unpause", "stop"]`. `VALUE_FLAGS` gains `"--until", "--for", "--at", "--window"`. `const pause = require("./pause");` (no sqlite on load).
- Add after `cmdStop`:

```js
// `engine pause` / `engine unpause` (engine-desk-controls Parts 3, 5): one inbox row the engine applies, now when it runs,
// else at its next start. Plain pause holds until unpause; --until HH:MM (local, next occurrence) or --for <n>h|<n>m end
// it; --at <1-100>|off [--window weekly|5h] sets a usage threshold instead.
const PAUSE_USAGE = "usage: engine pause [--until HH:MM | --for <n>h|<n>m | --at <1-100>|off [--window weekly|5h]] [--project P]";
const NOT_RUNNING_PAUSE = "no engine is running: it applies at the next tmux-ctl engine start";
function pauseRow(project, kind, payload, io) {
  if (!dbExists(project)) { io.err(`engine: ${kind === "resume" ? "unpause" : "pause"}: no engine database for ${project}\n`); return 1; }
  const d = db.open(project);
  try { inbox.insert(d, { source: "user", source_id: `${kind}:${crypto.randomUUID()}`, kind, payload }, Date.now() / 1000); } finally { d.close(); }
  if (!engineRunning(project)) io.out(NOT_RUNNING_PAUSE);
  return 0;
}
function cmdPause(args, io) {
  const p = parseArgs(args);
  const usage = (why) => { io.err(`engine: pause: ${why || PAUSE_USAGE}\n`); return 2; };
  if (p.error || p.pos.length) return usage(p.error);
  const f = p.flags;
  const timed = [f.until, f.for].filter((v) => v !== undefined);
  if (timed.length > 1 || (timed.length && f.at !== undefined) || (f.window !== undefined && f.at === undefined)) return usage();
  const t = Date.now() / 1000;
  let kind = "pause";
  let payload = {};
  if (f.at !== undefined) {
    const at = f.at === "off" ? "off" : /^(100|[1-9][0-9]?)$/.test(f.at) ? Number(f.at) : null;
    const window = f.window === undefined ? "weekly" : f.window;
    if (at === null || !["weekly", "5h"].includes(window)) return usage();
    kind = "threshold";
    payload = { at, window };
  } else if (timed.length) {
    const okShape = f.until !== undefined ? /^[0-9]{1,2}:[0-9]{2}$/.test(f.until) : /^[0-9]{1,4}[hm]$/.test(f.for);
    const until = okShape ? pause.parseWhen(timed[0], t) : null;
    if (until === null) return usage(`not a time: ${timed[0]}`);
    payload = { until };
  }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  const rc = pauseRow(project, kind, payload, io);
  if (rc === 0) io.out(kind === "threshold" ? `threshold sent: ${payload.window} ${payload.at === "off" ? "off" : `${payload.at}%`}`
    : `pause sent${payload.until ? `: until ${pause.fmt(payload.until, t)}` : ""}`);
  return rc;
}
function cmdUnpause(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length) { io.err(`engine: unpause: ${p.error || "usage: engine unpause [--project P]"}\n`); return 2; }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  const rc = pauseRow(project, "resume", {}, io);
  if (rc === 0) io.out("unpause sent");
  return rc;
}
```

- Dispatch switch: `case "pause": return cmdPause(rest, io);` and `case "unpause": return cmdUnpause(rest, io);` next to `stop`.
- `cmdStatus`, at the start of the `p.pos.length === 0` branch (before `const specs = …`):

```js
      const f = pause.readFile(project);
      if (f && f.stopped_by_user && !engineRunning(project)) io.out("stopped: by the user");
      let cfg = {};
      try { cfg = loadConfig(mainRoot(git(io.cwd, ["rev-parse", "--show-toplevel"]) || io.cwd)); } catch (_) { cfg = {}; }
      for (const l of pause.describe(d, Date.now() / 1000, cfg)) io.out(l);
```

(The test's `cwd` is `os.tmpdir()`: no checkout, so `cfg` is `{}` or a config without thresholds.)

`bin/tmux-ctl:91`: append to that same line, before its end: `; engine pause [--until HH:MM|--for 2h|--at N|off [--window weekly|5h]] and engine unpause pause and resume dispatch (a running job finishes)`. Check: `zsh bin/tmux-ctl help | wc -l` prints the same number before and after.

- [ ] **Step 4: Run the Verify command** → `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add engine/lib/engine/cli.js engine/test/engine_cli.test.js engine/test/engine_stop.test.js engine/test/engine_cli_pause.test.js bin/tmux-ctl
git commit -m "feat(engine): engine pause and engine unpause, pauses in engine status"
```

```json:metadata
{"files": ["engine/lib/engine/cli.js", "engine/test/engine_cli.test.js", "engine/test/engine_stop.test.js", "engine/test/engine_cli_pause.test.js", "bin/tmux-ctl"], "verifyCommand": "cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_cli_pause.test.js test/engine_cli.test.js test/engine_stop.test.js", "acceptanceCriteria": ["usage line ends |note|pause|unpause|stop> ...", "pause/--for/--until/--at/--at off/unpause write the stated inbox rows", "bad flags exit 2 and write nothing", "no engine running prints the applies-at-next-start line", "status opens with 'paused: by you', 'thresholds: weekly 65%', 'stopped: by the user' when set; unchanged when nothing is paused", "tmux-ctl help line count unchanged, mentions engine pause"], "modelTier": "mechanical"}
```

### Task 7: Desk pause words and status

**Goal:** Discord `pause until 07:00`, `pause 2h`, `pause 30m`, `pause at 65%`, `pause at 50% 5h`, `pause at off [5h|weekly]` are desk command words with a Confirm card; `resume` uses pause.js; Discord `status` shows active pauses and thresholds.

**Files:**
- Modify: `engine/lib/desk/match.js` (`pause` case)
- Modify: `engine/lib/desk/schema.js` (`threshold` action, `at`/`window` args)
- Modify: `engine/lib/desk/actions.js` (`paused`, `statusText`, `readText`, `stateKey`, `summary`, `run`)
- Modify: `engine/lib/desk/index.js:41` (`readText` gets `dctx.config`)
- Modify: `engine/test/desk_core.test.js:85` (status first line)
- Create: `engine/test/desk_pause_words.test.js`

**Acceptance Criteria:**
- [ ] `match` gives: `pause` → `{action: "pause", args: {}}`; `pause until 07:00` → `{action: "pause", args: {until: "07:00"}}`; `pause 2h` → `{…, args: {for: "2h"}}`; `pause at 65%` → `{action: "threshold", args: {at: 65, window: "weekly"}}`; `pause at 50% 5h` → `{at: 50, window: "5h"}`; `pause at off 5h` → `{at: "off", window: "5h"}`; `pause at 101%`, `pause until 25:00`, `pause 0h` → `{error: …}` starting `usage: pause`; `pause the queue please` → null.
- [ ] None of these words ever answers a hold: with an open hold wait and a reply to its card, `pause at 65%` yields the threshold action, never `answer`.
- [ ] Confirming `pause until 07:00` writes `desk_state pause_until` = `pause.parseWhen("07:00", <confirm time>)` and replies `[Engine] paused: by you until 07:00`; `pause at 50% 5h` writes `threshold:5h` = "50"; `resume` replies `[Engine] resumed: by you`.
- [ ] Discord `status` text starts with the `pause.describe` lines (e.g. `paused: by you until 07:00`, `thresholds: weekly 65%`) then `<n> specs`; with nothing paused it starts with `<n> specs`.

**Verify:** `cd engine && node --test --test-reporter=tap --test-timeout=540000 test/desk_pause_words.test.js test/desk_match.test.js test/desk_core.test.js test/desk_pass.test.js test/engine_idle.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests `engine/test/desk_pause_words.test.js`**

Tests (pure `match`/`validate` checks; `actions.run` and `actions.statusText` on a scratch `dbm.open` database with an `emit` that upserts `desk_state` rows, as in `engine/test/engine_pause.test.js`; `process.env.TZ = "America/New_York"`):
`the pause words parse` (every `match` case in the acceptance criteria, exact objects),
`a reply to a hold card never turns a pause word into an answer` (`match("pause at 65%", { specs: [S], replyCard: { type: "question", used_at: null, spec: S, options: "approve|deny" } })` is the threshold action),
`validate accepts threshold {at, window} and refuses at 0, at 101, window 1h`,
`run applies pause until, pause for, threshold and resume through pause.js` (exact `desk_state` values and reply texts above),
`status starts with the pause and threshold lines` (mutation: drop the describe lines from statusText → fails).
Also change `engine/test/desk_core.test.js:85`'s regex to `/^paused: by you\n2 specs\nnext: alpha\nalpha  queued  -\nbeta  done  merged abc$/`.

- [ ] **Step 2: Run to verify they fail**

Run: `cd engine && node --test --test-reporter=tap test/desk_pause_words.test.js`
Expected: FAIL (`pause until 07:00` gives null).

- [ ] **Step 3: Implement**

`engine/lib/desk/match.js`: `case "status": case "queue": case "resume":` keeps today's rule; `case "pause": return pauseWords(parts);` with

```js
// `pause`, `pause until HH:MM`, `pause <n>h|<n>m`, `pause at <1-100>%|off [5h|weekly]`. A shape that starts like one of
// these but is malformed gets the usage reply; any other text after `pause` is not a command (the resident lead's).
const PAUSE_HELP = "usage: pause | pause until HH:MM | pause 2h | pause 30m | pause at 65% [5h|weekly] | pause at off [5h|weekly]";
function pauseWords(parts) {
  if (!parts.length) return { action: "pause", args: {} };
  const p = parts.map((x) => x.toLowerCase());
  if (p[0] === "until") return p.length === 2 && /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/.test(p[1]) ? { action: "pause", args: { until: p[1] } } : { error: PAUSE_HELP };
  if (p[0] === "at") {
    const m = p.length >= 2 && p.length <= 3 ? /^(?:(off)|(100|[1-9][0-9]?)%?)$/.exec(p[1]) : null;
    const window = p.length === 3 ? p[2] : "weekly";
    return m && ["weekly", "5h"].includes(window) ? { action: "threshold", args: { at: m[1] ? "off" : Number(m[2]), window } } : { error: PAUSE_HELP };
  }
  if (/^[0-9]/.test(p[0])) return p.length === 1 && /^[1-9][0-9]{0,3}[hm]$/.test(p[0]) ? { action: "pause", args: { for: p[0] } } : { error: PAUSE_HELP };
  return null;
}
```

`engine/lib/desk/schema.js`: `threshold: { kind: "change", args: ["at", "window"] }`; in `validate`, `at` must be `"off"` or an integer 1..100, `window` `"weekly"` or `"5h"` (errors `at must be 1..100 or off`, `window must be weekly or 5h`).

`engine/lib/desk/actions.js` (`const pause = require("../engine/pause");`):
- `paused = (db) => pause.active(db, Date.now() / 1000).length > 0;` (still exported for `index.js`).
- `statusText(db, now = Date.now() / 1000, config = {})`: first `...pause.describe(db, now, config)`, then `${specs.length} spec(s)` with no `paused · ` prefix. `readText(db, action, args, now, config)` passes both; `index.js:41` passes `dctx.config`.
- `stateKey` for `pause`, `resume`, `threshold`: `db.prepare("SELECT key, value FROM desk_state WHERE key IN ('paused','pause_until') OR key LIKE 'usage_pause:%' OR key LIKE 'threshold:%' ORDER BY key").all().map((r) => \`${r.key}=${r.value}\`).join(",")`.
- `summary`: `pause` → `pause${args.until ? \` until ${args.until}\` : args.for ? \` for ${args.for}\` : ""}: no new job starts; a running job finishes`; `threshold` → `pause at ${args.at === "off" ? "off" : \`${args.at}%\`} (${args.window} usage): the running job finishes first`.
- `run`: `if (action === "pause") { const w = args.until || args.for; const until = w ? pause.parseWhen(w, t) : null; if (w && until === null) return { text: "not a time" }; return { text: pause.pauseNow(emit, t, until) }; }`, `if (action === "resume") return { text: pause.resumeNow(emit, db, t) };`, `if (action === "threshold") return { text: pause.setThreshold(emit, t, args.window, args.at) };` (these replace today's `pause`/`resume` branch).

- [ ] **Step 4: Run the Verify command** → `# fail 0`. Then `cd tools/discord-bridge && node --test test/*.test.js` → `# fail 0` (the bridge reads `match.js` for its command words).

- [ ] **Step 5: Commit**

```bash
git add engine/lib/desk/match.js engine/lib/desk/schema.js engine/lib/desk/actions.js engine/lib/desk/index.js engine/test/desk_core.test.js engine/test/desk_pause_words.test.js
git commit -m "feat(desk): pause until, pause for, pause at threshold words; pauses in status"
```

```json:metadata
{"files": ["engine/lib/desk/match.js", "engine/lib/desk/schema.js", "engine/lib/desk/actions.js", "engine/lib/desk/index.js", "engine/test/desk_core.test.js", "engine/test/desk_pause_words.test.js"], "verifyCommand": "cd engine && node --test --test-reporter=tap --test-timeout=540000 test/desk_pause_words.test.js test/desk_match.test.js test/desk_core.test.js test/desk_pass.test.js test/engine_idle.test.js", "acceptanceCriteria": ["match parses pause, pause until 07:00, pause 2h, pause at 65%, pause at 50% 5h, pause at off 5h exactly; malformed shapes give the usage error; other text after pause is null", "a reply to a hold card never turns a pause word into an answer", "confirmed pause until/for, threshold and resume write the stated desk_state values and reply texts", "Discord status starts with pause.describe lines, else with '<n> specs'"], "modelTier": "standard"}
```

### Task 8: The board stays quiet while the engine is paused or stopped

**Goal:** The board's `lead_idle` condition, and with it the `[Watch]` idle nudge, is skipped for a project whose engine pause file says paused (and not run out) or stopped by the user.

**Files:**
- Create: `board/engine_pause.py`
- Modify: `board/overview.py` (`RECORD_KEYS`, `record`, import)
- Modify: `board/notify.py:41-45` (`lead_idle` condition)
- Create: `board/tests/test_engine_pause.py`

**Acceptance Criteria:**
- [ ] `engine_pause.quiet(project, now)` is False with no file, unreadable JSON or a non-object; True when `stopped_by_user`; True when `paused` with `until` null or in the future; False when `until` has passed.
- [ ] `notify.conditions` emits no `lead_idle` for a record with `engine_quiet: True`, and still emits it for the same record with `False`.
- [ ] `overview.record` carries `engine_quiet` and `RECORD_KEYS` lists it.
- [ ] Real state, read-only: `python3 -c 'import sys; sys.path.insert(0, "board"); import engine_pause; print(engine_pause.state("agent-board"), engine_pause.quiet("agent-board"))'` runs against `~/.local/state/agent-board/engine/` and prints `None False` before the engine runs this branch's code (no file yet), or the file's content once it does.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_engine_pause.py' && python3 -m unittest discover -s board/tests -p 'test_notify*.py' && python3 -m unittest discover -s board/tests -p 'test_overview*.py' && python3 -m unittest discover -s board/tests -p 'test_discord_feed.py'` → each prints `OK`

**Steps:**

- [ ] **Step 1: Write the failing test `board/tests/test_engine_pause.py`**

```python
# tier: fast
"""engine-desk-controls Part 3: the board reads the engine's pause file (board/engine_pause.py) and the lead_idle
condition (notify.conditions, which the [Watch] idle nudge also uses) stays silent while the engine is quiet."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import engine_pause, notify  # noqa: E402

NOW = 1797361140.0


class Quiet(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.old = os.environ.get("TC_ENGINE_DIR")
        os.environ["TC_ENGINE_DIR"] = self.dir

    def tearDown(self):
        if self.old is None:
            os.environ.pop("TC_ENGINE_DIR", None)
        else:
            os.environ["TC_ENGINE_DIR"] = self.old

    def put(self, obj):
        Path(self.dir, "proj.pause.json").write_text(obj if isinstance(obj, str) else json.dumps(obj))

    def test_no_file_or_garbage_is_not_quiet(self):
        self.assertFalse(engine_pause.quiet("proj", NOW))
        self.put("{not json")
        self.assertFalse(engine_pause.quiet("proj", NOW))
        self.put("[1, 2]")
        self.assertFalse(engine_pause.quiet("proj", NOW))

    def test_paused_until_a_future_time_or_with_no_end_is_quiet_and_a_past_end_is_not(self):
        self.put({"paused": True, "reason": "by you", "until": NOW + 60, "stopped_by_user": False})
        self.assertTrue(engine_pause.quiet("proj", NOW))
        self.assertFalse(engine_pause.quiet("proj", NOW + 61))   # the engine died before writing its resume
        self.put({"paused": True, "reason": "by you", "until": None, "stopped_by_user": False})
        self.assertTrue(engine_pause.quiet("proj", NOW))
        self.put({"paused": False, "reason": None, "until": None, "stopped_by_user": False})
        self.assertFalse(engine_pause.quiet("proj", NOW))

    def test_stopped_by_the_user_is_quiet(self):
        self.put({"paused": False, "reason": None, "until": None, "stopped_by_user": True})
        self.assertTrue(engine_pause.quiet("proj", NOW))


def rec(**kw):
    r = {"project": "proj", "needs_you": [], "last_run": None, "alerts": [], "queue": False,
         "plan": {"name": "plan-a", "active": True, "done": 1, "total": 3, "in_progress": []},
         "lead": {"status": "ready", "last_active": NOW - 3600, "idle_s": 3600}, "engine_quiet": False}
    r.update(kw)
    return r


class LeadIdle(unittest.TestCase):
    # mutation: drop the engine_quiet check in notify.conditions -> test_quiet_engine_silences_lead_idle fails
    def test_quiet_engine_silences_lead_idle(self):
        kinds = lambda r: [c["kind"] for c in notify.conditions({"projects": [r]})]
        self.assertIn("lead_idle", kinds(rec()))
        self.assertNotIn("lead_idle", kinds(rec(engine_quiet=True)))


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run to verify it fails**

Run: `python3 -m unittest discover -s board/tests -p 'test_engine_pause.py'`
Expected: ERROR `No module named 'engine_pause'`.

- [ ] **Step 3: Create `board/engine_pause.py`**

```python
"""engine_pause: the engine's per-project pause-state file, <engine dir>/<project>.pause.json, which
engine/lib/engine/pause.js writes on every change: {paused, reason, until, stopped_by_user, updated_at}.
quiet(project) says whether the board's lead-idle nag stays silent: the engine is paused (any kind) and that pause has
not run out, or the user stopped it. A missing or unreadable file is not quiet: a crashed engine leaves no mark, so the
nag still fires then (engine-desk-controls spec, Part 3). Read-only; runs no command."""
import json
import time

from engine_lines import engine_dir


def state(project):
    try:
        s = json.loads((engine_dir() / f"{project}.pause.json").read_text())
    except (OSError, ValueError):
        return None
    return s if isinstance(s, dict) else None


def quiet(project, now=None):
    s = state(project)
    if not s:
        return False
    if s.get("stopped_by_user"):
        return True
    if not s.get("paused"):
        return False
    until = s.get("until")
    return until is None or until > (time.time() if now is None else now)
```

`board/notify.py`, the `lead_idle` condition gains `and not p.get("engine_quiet")`:

```python
        if lead.get("status") == "ready" and idle is not None and idle >= IDLE_S and total and done < total and not p.get("engine_quiet"):
```

`board/overview.py`: `import artifacts, engine_pause, planview, tc_env, usage  # noqa: E402`; `RECORD_KEYS` ends `…, "agents", "progress", "engine_quiet")`; `record` returns `"engine_quiet": engine_pause.quiet(name),` as its last key.

- [ ] **Step 4: Run the Verify command** → `OK` four times (the planner ran Steps 1-3's test and module once: RED on `'lead_idle' unexpectedly found`, then OK after the notify line). Then run the real-state check from the acceptance criteria and paste its output in the report.

- [ ] **Step 5: Commit**

```bash
git add board/engine_pause.py board/overview.py board/notify.py board/tests/test_engine_pause.py
git commit -m "feat(board): no lead-idle nag while the engine is paused or stopped by the user"
```

```json:metadata
{"files": ["board/engine_pause.py", "board/overview.py", "board/notify.py", "board/tests/test_engine_pause.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_engine_pause.py' && python3 -m unittest discover -s board/tests -p 'test_notify*.py' && python3 -m unittest discover -s board/tests -p 'test_overview*.py' && python3 -m unittest discover -s board/tests -p 'test_discord_feed.py'", "acceptanceCriteria": ["quiet: False with no/garbage file; True when stopped_by_user or paused with until null/future; False after until", "notify.conditions: no lead_idle with engine_quiet True, lead_idle with False", "overview.record carries engine_quiet; RECORD_KEYS lists it", "read-only real-state check against ~/.local/state/agent-board/engine runs and its output is in the report"], "modelTier": "mechanical"}
```

### Task 9: Usage-threshold soft pause in the core

**Goal:** With a threshold set (engine.json `usage_thresholds` or a runtime `threshold` row), the core pauses softly when the tap's usage reaches it, posts the line, lets the running job finish, and resumes after that limit's reset when usage is below it.

**Files:**
- Modify: `engine/lib/engine/policy.js` (`loadConfig` reads `usage_thresholds`)
- Modify: `engine/lib/engine/core.js` (`pauseTick`, handler `threshold` rows, `usage_unknown` once per start)
- Modify: `engine/test/engine_db.test.js:162` (`usage_thresholds: {}`)
- Create: `engine/test/engine_threshold.test.js`

**Acceptance Criteria:**
- [ ] engine.json `usage_thresholds: {"weekly": 65}` loads as `{weekly: 65}`; a value outside 1..100, a non-integer or another key throws `engine.json usage_thresholds must map weekly or 5h to a whole number 1..100`; no key loads as `{}`.
- [ ] Weekly tap 64.9 with threshold 65: jobs dispatch. Tap 65 with nothing running: no dispatch; one `usage_threshold` event, text `[Engine] paused: weekly usage 65% (threshold 65%) until <fmt(resets_at)>`.
- [ ] Usage crosses 66 while a job runs: at once one `usage_threshold` text `[Engine] pausing after the running job: weekly usage 66% (threshold 65%)`; that job ends `done` (no `job_failed`, its window not closed early); no new dispatch afterwards.
- [ ] After the reset, a tap received after it below the threshold: `engine_resumed` text `[Engine] resumed: limit reset`, dispatch goes on; no such tap: the engine resumes 900 s after the reset; a tap still at or over: the pause holds until the next reset.
- [ ] A `resume` row during a threshold pause: dispatch goes on until that limit's reset even with usage at 90%; after the reset the threshold trips again.
- [ ] Both limits over: no dispatch until both have cleared (the later reset).
- [ ] No fresh tap with a threshold set: no pause and exactly one `usage_unknown` event per engine start (two ticks: one event; a restart: one more).
- [ ] A `threshold` inbox row `{at: 50, window: "5h"}` sets the runtime value; it survives a `core.start` on the same database; `{at: "off"}` clears an active threshold pause on the next tick.

**Verify:** `cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_threshold.test.js test/engine_pause.test.js test/engine_pause_core.test.js test/engine_db.test.js test/engine_budget.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests `engine/test/engine_threshold.test.js`**

Harness: the `mk` of `engine/test/engine_pause_core.test.js` (Task 5), plus `h.tap(o)` writing `<TC_STATE>/statusline/s1.json` as `{received_at, rate_limits: {seven_day: {used_percentage, resets_at}, five_hour: {…}}}` (shape probed from a real tap on 2026-12-15: `{"five_hour": {"used_percentage": 36, "resets_at": 1797376200}, "seven_day": {"used_percentage": 22, "resets_at": 1797703200}}`, `received_at` in epoch seconds), and the fake backend scripted so `implement1` stays busy until the test releases it (for the mid-job case). One test per acceptance criterion; names: `engine.json usage_thresholds loads and is checked`, `64.9 does not trip 65; 65 pauses before a dispatch`, `crossing mid-job posts at once and the job still finishes` (mutation: make the threshold pause close the running job's window, or fail it → the `done` assertion fails), `after the reset: resume below, hold over, resume after 900 s with no tap`, `resume overrides a threshold pause until the reset`, `both limits over wait for the later reset`, `no fresh tap: one usage_unknown per engine start and no pause`, `a threshold row sets the runtime value, survives a restart, and off clears the pause`.

- [ ] **Step 2: Run to verify they fail**

Run: `cd engine && node --test --test-reporter=tap test/engine_threshold.test.js`
Expected: FAIL (no `usage_threshold` event; `threshold` rows dropped as `unknown user row kind`).

- [ ] **Step 3: Implement**

`policy.loadConfig`: `usage_thresholds` validated as described (ENOENT: `{}`), returned on the config object.

`core.js`:
- handler: `if (row.kind === "threshold")` → payload `at` (`"off"` or integer 1..100) and `window` (`weekly`|`5h`), else `{ drop: "bad threshold row" }`; valid: `pause.setThreshold(emit, now(), p.window, p.at)`.
- `pauseTick` gains, after the timed check: `const c = pause.check(db, t, config, pause.tap(t));` then
  - `c.unknown && !unknownLogged` → `emit("usage_unknown", { text: "usage unknown: no status-line tap with rate_limits from the last 15 min; thresholds not checked" })`, `unknownLogged = true` (a `let` in `start`, so once per engine start);
  - each `s` of `c.start` → `emit("usage_threshold", { rows: [pause.startRow(s, t)], limit: s.limit, used: s.used, at: s.at, resets_at: s.resets_at, text: pause.thresholdLine(s, t, running) })` with `running` = a job in state `running` exists;
  - each `lim` of `c.clear` → `emit("engine_resumed", { rows: pause.clearRows(lim, t), reason: "limit reset", limit: lim, text: "[Engine] resumed: limit reset" })`.
  The threshold pause blocks through `pausedNow()` (Task 5) and never touches a running job.
- `lead.js` `TEXT.usage_threshold = (e, d) => d.text` (feed: already as-written in Task 5).

`engine/test/engine_db.test.js:162`: add `usage_thresholds: {}`.

- [ ] **Step 4: Run the Verify command** → `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add engine/lib/engine/policy.js engine/lib/engine/core.js engine/lib/engine/lead.js engine/test/engine_db.test.js engine/test/engine_threshold.test.js
git commit -m "feat(engine): usage-threshold soft pause"
```

```json:metadata
{"files": ["engine/lib/engine/policy.js", "engine/lib/engine/core.js", "engine/lib/engine/lead.js", "engine/test/engine_db.test.js", "engine/test/engine_threshold.test.js"], "verifyCommand": "cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_threshold.test.js test/engine_pause.test.js test/engine_pause_core.test.js test/engine_db.test.js test/engine_budget.test.js", "acceptanceCriteria": ["engine.json usage_thresholds loads, bad values throw the stated error, missing is {}", "64.9 no pause; 65 pauses before dispatch with the paused line", "mid-job crossing posts 'pausing after the running job' at once; the job ends done; no new dispatch", "after reset: resume below, hold over, resume after 900 s with no tap", "resume overrides until the reset, then trips again", "both limits over wait for the later reset", "no fresh tap: one usage_unknown per start, no pause", "threshold row sets runtime value, survives restart; off clears"], "modelTier": "standard"}
```

### Task 10: Answered parks first

**Goal:** In `startQueued`, an answered park resumes ahead of the turn holder when that holder has not yet started an implement job; the holder goes back to `queued` at its old position with nothing lost, and resumes later without starting over.

**Constraints:**
- Never kill or end a holder's running job: a holder mid-way through a refresh job (or any job) keeps it; the parked spec takes the turn when that job ends.
- A holder that has started an implement job (a `jobs` row of kind `implement` with `started_at` set) keeps the turn.
- The yielding holder keeps its branch, worktree, plan, budget, spend, pending jobs and position; its return to `running` writes no second `spec_started` and no second `metrics_start`, and creates no duplicate job.
- Pauses still win: `startQueued` stays a no-op while paused.
- The `answer_held` text (`; resumes after <spec>`) and the desk's edited card (`resumes when <spec> is done`) never name a spec the answer will not wait for; `desk/index.js holderOfTurn`'s parse of that text keeps working for the texts it already reads.
- Lead-run holders (`runner: "lead"`) and integrate-only specs are out of scope: they keep today's rule.
- Do not touch `engine/lib/engine/hold.js`.

**Files:**
- Modify: `engine/lib/engine/core.js` (`startQueued`, `onSignal`'s `answer_held` text)
- Modify: `engine/lib/engine/queue.js` (only if the holder predicate moves there)
- Create: `engine/test/engine_parks_first.test.js`

**Acceptance Criteria:**
- [ ] Spec A parked with an answer stored; spec B holds the turn with only its stale check done (or a refresh job finished) and no implement job started: on the next tick B is `queued` at its old position with branch, worktree, plan, budget and spend unchanged, and A's `signal` is written.
- [ ] B's refresh job running when A's answer lands: the job ends `done` on its own (no `job_failed`, no window close before its report), then A takes the turn on the following tick.
- [ ] When A is done or parks again, B returns to `running` with no second `spec_started` or `metrics_start` event, and its pending job is dispatched once (the count of `implement` jobs for task 1 stays 1).
- [ ] B with an implement job started keeps the turn; the `answer_held` text still ends `; resumes after <B>`.
- [ ] While the engine is paused, nothing yields and nothing resumes.

**Verify:** `cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_parks_first.test.js test/engine_answer_held.test.js test/engine_queue_parking.test.js test/engine_queue.test.js test/desk_hold_answered.test.js test/engine_resume.test.js` → `# fail 0`

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/lib/engine/queue.js", "engine/test/engine_parks_first.test.js"], "verifyCommand": "cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_parks_first.test.js test/engine_answer_held.test.js test/engine_queue_parking.test.js test/engine_queue.test.js test/desk_hold_answered.test.js test/engine_resume.test.js", "acceptanceCriteria": ["holder with no implement job started yields: queued at its old position, branch/worktree/plan/budget/spend unchanged, parked spec's signal written", "holder mid refresh job: the job ends done on its own, then the parked spec takes the turn", "yielded holder returns to running with no second spec_started or metrics_start and no duplicate job", "holder with an implement job started keeps the turn; answer_held text still ends '; resumes after <holder>'", "while paused nothing yields or resumes"], "modelTier": "frontier"}
```
