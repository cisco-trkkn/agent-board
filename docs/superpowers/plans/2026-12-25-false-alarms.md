# False Alarms Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** During an engine queue the watchdog nudges the lead only about work that is its to do now, and ⚠️ on a Discord message means the lead is really down.

**Architecture:** The pane snapshot gains a count of tasks in progress. Watchdog rule 1 uses it for leads while `queue.unfinished(db)` is not empty. The bridge's pure `pick` splits "stale" from "down" and gives the first its own mark, ❔.

**Tech Stack:** Python 3 (`unittest`), Node >= 22.13 (`node:test`), no new dependency.

**Spec:** `docs/superpowers/specs/2026-12-23-false-alarms-design.md` (evidence: `.claude/reports/regroup-recon-4.md`, untracked, in the main checkout)

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-23-false-alarms-design.md",
 "base": "db5467b8a4b9f51b50c97e0594fee17b5b6beeeb",
 "refreshed_from": {
  "base": "5203844ad1703b4b4a36c6347e2302d08fbee255",
  "stale_paths": [
   "board/panes.py",
   "board/tests/test_panes.py",
   "docs/ARCHITECTURE.md",
   "engine/lib/engine/queue.js",
   "engine/lib/engine/watchdog/rule1.js",
   "tools/discord-bridge/README.md",
   "tools/discord-bridge/bridge.js",
   "tools/discord-bridge/test/commands.test.js"
  ]
 },
 "depends_on": [],
 "writes": [
  {
   "path": "board/panes.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_panes.py",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/watchdog/rule1.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/watchdog_rule1.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/threads_plan.test.js",
   "mode": "modify"
  },
  {
   "path": "docs/ARCHITECTURE.md",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/lib/liveness.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/bridge.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/README.md",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/desk.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/liveness.test.js",
   "mode": "create"
  },
  {
   "path": "docs/superpowers/notes/2026-12-25-false-alarms-suite-run.md",
   "mode": "create"
  }
 ],
 "reads": [
  "engine/lib/engine/queue.js",
  "engine/lib/engine/lead_state.js",
  "engine/test/watchdog_helpers.js",
  "engine/test/lead_state.test.js",
  "tools/discord-bridge/test/commands.test.js"
 ],
 "produces": [
  "panes.in_progress_tasks",
  "liveness.E.unknown"
 ],
 "consumes": [
  "queue.unfinished"
 ],
 "tests": [
  "board/tests/test_panes.py",
  "engine/test/watchdog_rule1.test.js",
  "engine/test/threads_plan.test.js",
  "tools/discord-bridge/test/liveness.test.js",
  "tools/discord-bridge/test/desk.test.js"
 ]
}
```

## Global Constraints

- Runner: the engine, in the worktree of branch `false-alarms`. Integration: a pull request to `main`.
- No task edits a path in `docs/superpowers/improve/protected.txt`. None is needed: the line on rule 1 in `claude/plugin/skills/engine-queue/SKILL.md` stays true.
- `open_tasks` keeps its meaning, and `lead-state.json` keeps its keys and value forms.
- Rule 1 for workers and teammates, and for a lead without a queue, stays as it is.
- Tests never touch the live tmux server, the board on :7700, the live state directories, the engine database, `~/.claude` or Discord. macOS has no `timeout`.
- Run the tasks in order: the patches of Tasks 2 and 3 were generated on top of the ones before them, and both touch `docs/ARCHITECTURE.md`.

**User decisions (already made):**
- The spec is "approved by the user on 2026-12-23 (Discord)" (spec, Status), with both recommended approaches.
- The spec's last paragraph has this run after S3 b. S3 b is in `main` at this plan's base, so that holds.

## Planner's calls (left to the builder by the spec)

1. The new snapshot field is `in_progress_tasks`, an integer on every row, named like `open_tasks`. The boolean `task_in_progress` stays for rules 2 and 5.
2. A running queue is recognised by `queue.unfinished(db)`, the predicate of `engine status --unfinished` and of watchdog rule 10. It also holds for a queued spec and for one parked on a question, and until the queue's end is written.
3. For a lead every task in progress in its list counts, a teammate's too: a lead with live teammates is skipped before this, so such a task is one whose teammate is gone.
4. The nudge reads `1 of 3 open tasks in progress` during a queue; outside one it stays `3 open tasks`.
5. A stale state wins over every other mark, ✅ included, as ⚠️ did before.
6. A message the desk answers gets no ❔, as it gets no ⚠️: the lead has no part in it.
7. The ❓ reply for an unknown state is `can't tell if the lead is up: no fresh lead state (engine not running?)`.
8. A plan the lead has to write (`unwritten plan for <spec>`, which came with S3 b after the spec was approved) stays a lead's work during a queue, and is checked before the queue: a `planning` spec is itself an unfinished queue.

Two existing rule 1 tests change. "With no queue, the existing rule 1 tests pass unchanged" holds, but `a lead's unclaimed turn is named before its open tasks; with no such turn the tasks are` has a running engine spec in its second half and expected a nudge for `3 open tasks`: the very false alarm this plan removes. It now has one task in progress. `rule 1 names no plan once the spec has its plan, or is no longer planning` (`engine/test/threads_plan.test.js`) has two unfinished specs and expected the same; it changes the same way.

## Done when, and where it is proved

| Spec line | Task | Test |
| --- | --- | --- |
| queue running, only pending tasks: no nudge, no question | 2 | `with a running engine spec / a queued spec / a parked spec, a lead with only pending tasks gets no nudge…` |
| one task in progress gives both; an unclaimed turn too | 1, 2 | `with a queue running, a lead with one task in progress / an unclaimed turn gets the nudge and then the question` |
| no queue: existing tests pass unchanged | 2 | `watchdog_rule1.test.js` and `threads_plan.test.js`, but for the two tests above, which have a queue |
| state file missing, or 181 s old: ❔ | 3 | `a missing, unreadable or 181 s old state is ❔…` |
| fresh and `down`: ⚠️; fresh and up: as today | 3 | `a fresh state keeps its marks…` |

## Review Focus

- The queue ends while the lead has sat idle for an hour: it is nudged about its pending tasks within two ticks (Task 2, `a queue that starts clears the question…`).
- The queue is parked on a question to the user overnight: the lead's pending tasks stay quiet (Task 2, `a parked spec`).
- `status` is sent with no engine running: the desk's answer is enough, no ❔ (Task 3, `a command word gets no lead-down or cannot-tell mark…`).
- The lead answered, then the engine stopped: the mark goes from ✅ to ❔ after 180 s, by call 5 (Task 3, the `answered` case).
- A `planning` spec waits for the lead's plan: the lead is still told `unwritten plan for <spec>` (Task 2, `rule 1 nudges an idle lead that has a plan to write…`).
- A worker with pending tasks sits idle during a queue: still nudged (Task 2, `a queue changes nothing for a worker or a teammate…`).

## Refreshed against `main` at `db5467b8` (2026-12-31)

S3 b has merged, so the former section on merging with it is now part of Task 2: `work` in `rule1.js` takes turn, plan, queue and tasks in that order, and one test of `engine/test/threads_plan.test.js` changes. No task became needless. The three patches were generated again on `db5467b8` and apply in order with `git apply`.

---

### Task 1: the snapshot counts tasks in progress

**Goal:** Every row of `tmux-ctl panes --json` carries `in_progress_tasks`, an integer next to `open_tasks`, whose meaning does not change.

**Files:**
- Modify: `board/panes.py:239-256` (`_task_fields`)
- Test: `board/tests/test_panes.py` (`WatchdogFieldsTest`)

**Acceptance Criteria:**
- [ ] a lead's row has `in_progress_tasks` = the tasks of its list with status `in_progress`, whoever owns them; a teammate's row counts its own; every other row has 0
- [ ] `open_tasks` and `task_in_progress` keep their values: `test_open_tasks_and_in_progress` passes unedited
- [ ] with 2 in progress and 2 pending in the lead's list the lead's row reads `open_tasks` 4, `in_progress_tasks` 2

**Verify:** `python3 -m unittest board.tests.test_panes board.tests.test_panes_runs` → `OK` (today, with the new test alone: `KeyError: 'in_progress_tasks'`)

**Steps:**

- [ ] **Step 1: Add the test** `test_in_progress_tasks_counts_beside_open_tasks` (the `board/tests/test_panes.py` hunk of the patch).
- [ ] **Step 2: Run** the Verify command. Expected: FAIL, `KeyError: 'in_progress_tasks'`.
- [ ] **Step 3: Apply** the `board/panes.py` hunks of the patch.
- [ ] **Step 4: Run** the Verify command. Expected: `OK`. Mutations the planner ran, each fails the new test: `len(todo)` for the lead's count; `for t in todo` for the teammate's.
- [ ] **Step 5: Commit**

```bash
git add board/panes.py board/tests/test_panes.py
git commit -m "feat(panes): the snapshot counts the tasks in progress" -- board/panes.py board/tests/test_panes.py
```

End the message with the attribution trailer your harness specifies.

**Patch:**

```diff
diff --git a/board/panes.py b/board/panes.py
index 3214603f..ecc3be61 100644
--- a/board/panes.py
+++ b/board/panes.py
@@ -237,9 +237,10 @@ def _dc_holder(discord_dir, project):
 
 
 def _task_fields(rows, home):
-    """open_tasks and task_in_progress per row, from each session's lead task list (read once per session)."""
+    """open_tasks (pending or in progress), in_progress_tasks (the latter alone) and task_in_progress per row, from each
+    session's lead task list (read once per session)."""
     for p in rows:
-        p["open_tasks"], p["task_in_progress"] = 0, False
+        p["open_tasks"], p["in_progress_tasks"], p["task_in_progress"] = 0, 0, False
     for session in {p["session"] for p in rows if p["role"] == "lead"}:
         mine = [p for p in rows if p["session"] == session]
         leads = [p for p in mine if p["role"] == "lead"]
@@ -250,10 +251,12 @@ def _task_fields(rows, home):
         for p in mine:
             if p["role"] == "lead":
                 p["open_tasks"] = len(todo)
+                p["in_progress_tasks"] = sum(t["status"] == "in_progress" for t in todo)
             elif p["role"] == "teammate":
                 owned = [t for t in todo if t["owner"] == p["name"]]
                 p["open_tasks"] = len(owned)
-                p["task_in_progress"] = any(t["status"] == "in_progress" for t in owned)
+                p["in_progress_tasks"] = sum(t["status"] == "in_progress" for t in owned)
+                p["task_in_progress"] = p["in_progress_tasks"] > 0
 
 
 def _load_since(path):
diff --git a/board/tests/test_panes.py b/board/tests/test_panes.py
index 9a41436e..0ced86df 100644
--- a/board/tests/test_panes.py
+++ b/board/tests/test_panes.py
@@ -299,6 +299,23 @@ class WatchdogFieldsTest(unittest.TestCase):
         e.task("leadsid1", "4", "in_progress", "m2")
         self.assertTrue(one(e.snap(FakeTmux([LEAD, alive, wk])), "%3")["task_in_progress"])
 
+    def test_in_progress_tasks_counts_beside_open_tasks(self):
+        # Mutation: count `pending` too -> the lead has 4; count the lead's list for every row -> m2 has 2.
+        e = Env(self)
+        e.record("%1", "leadsid1")
+        e.record("%2", "m1")
+        e.record("%3", "m2")
+        wins = [LEAD, ("proj", "✦ alive", "%2", 101, "2.1.316", "/w", False), ("proj", "✦ m2", "%3", 102, "2.1.316", "/w", False),
+                ("proj", "wk", "%4", 103, "2.1.316", "/w", True)]
+        e.task("leadsid1", "1", "pending")
+        e.task("leadsid1", "2", "in_progress", "alive")
+        e.task("leadsid1", "3", "completed", "alive")
+        e.task("leadsid1", "4", "pending", "m2")
+        e.task("leadsid1", "5", "in_progress")
+        s = e.snap(FakeTmux(wins))
+        got = {p["pane"]: (p["open_tasks"], p["in_progress_tasks"]) for p in s["panes"]}
+        self.assertEqual(got, {"%1": (4, 2), "%2": (1, 1), "%3": (1, 0), "%4": (0, 0)})
+
     def test_last_report_is_redacted_last_line(self):
         # Mutation: skip redact() -> the token value shows.
         e = Env(self)
```

```json:metadata
{"files": ["board/panes.py", "board/tests/test_panes.py"], "verifyCommand": "python3 -m unittest board.tests.test_panes board.tests.test_panes_runs", "acceptanceCriteria": ["a lead's row has `in_progress_tasks` = the tasks of its list with status `in_progress`, whoever owns them; a teammate's row counts its own; every other row has 0", "`open_tasks` and `task_in_progress` keep their values: `test_open_tasks_and_in_progress` passes unedited", "with 2 in progress and 2 pending in the lead's list the lead's row reads `open_tasks` 4, `in_progress_tasks` 2"], "modelTier": "mechanical"}
```

### Task 2: rule 1 leaves out a lead's pending tasks in a queue

**Goal:** While `queue.unfinished(db)` is not empty, watchdog rule 1 nudges and asks about a lead only for an unclaimed lead-run turn, a plan it has to write or a task in progress.

**Files:**
- Modify: `engine/lib/engine/watchdog/rule1.js`
- Modify: `docs/ARCHITECTURE.md:265` (the rule 1 row)
- Test: `engine/test/watchdog_rule1.test.js`, `engine/test/threads_plan.test.js:606-612`

**Acceptance Criteria:**
- [ ] with a running, a queued or a parked spec, a lead idle past both limits (15 min, then 15 min more) with only pending tasks gets no nudge and no question
- [ ] with a queue running, one task in progress gives the nudge and then the question (`1 of 3 open tasks in progress`), and so does an unclaimed turn (`unclaimed your turn for docs/x.md`)
- [ ] a worker's and a teammate's pending tasks still count during a queue
- [ ] a question about pending tasks that was open when the queue started is cleared; when the queue ends the lead is nudged again
- [ ] a spec that waits for the lead's plan is still named during a queue: `rule 1 nudges an idle lead that has a plan to write…` passes unedited

**Verify:** `(cd engine && node --test --test-reporter=tap --test-timeout=300000 test/watchdog_rule1.test.js test/watchdog_core.test.js && node --test --test-reporter=tap --test-timeout=300000 --test-name-pattern='^rule 1 ' test/threads_plan.test.js)` → exit 0, `# fail 0` for both runs (today, with the new tests: 6 failures in the first run, and 1 in the second when it is run by itself)

**Steps:**

- [ ] **Step 1: Change the tests** (the `engine/test/watchdog_rule1.test.js` and `engine/test/threads_plan.test.js` hunks of the patch).
- [ ] **Step 2: Run** the two `node` commands of the Verify line one at a time (the `&&` stops at the first failure). Expected in the second: 1 `not ok`, `rule 1 names no plan once the spec has its plan, or is no longer planning`. Expected in the first: 6 `not ok`: the changed test, the three "only pending tasks" tests, "one task in progress", and "a queue that starts clears the question". The unclaimed-turn and worker tests pass already: they guard what must not change.
- [ ] **Step 3: Apply** the `rule1.js` and `docs/ARCHITECTURE.md` hunks of the patch.
- [ ] **Step 4: Run** the Verify command. Expected: `# fail 0`. Mutations the planner ran: `queued` replaced by `false` in `work` fails 6 tests; dropping `row.role === "lead"` from that line fails the worker and teammate test; `return null` in place of the count fails the "one task in progress" test and two more; the `queued` line put before the `plan` line fails `rule 1 nudges an idle lead that has a plan to write…`.
- [ ] **Step 5: Commit**

```bash
git add engine/lib/engine/watchdog/rule1.js engine/test/watchdog_rule1.test.js engine/test/threads_plan.test.js docs/ARCHITECTURE.md
git commit -m "feat(watchdog): during a queue a lead's pending tasks are no work" -- engine/lib/engine/watchdog/rule1.js engine/test/watchdog_rule1.test.js engine/test/threads_plan.test.js docs/ARCHITECTURE.md
```

End the message with the attribution trailer your harness specifies.

**Patch:**

```diff
diff --git a/docs/ARCHITECTURE.md b/docs/ARCHITECTURE.md
index 98533b75..3df4cdc6 100644
--- a/docs/ARCHITECTURE.md
+++ b/docs/ARCHITECTURE.md
@@ -262,7 +262,7 @@ Stalled agents and hung runs are the engine's job (`engine/lib/engine/watchdog/`
 
 | Rule | Condition | Action |
 | --- | --- | --- |
-| 1 | a lead, worker or teammate idle at its prompt with work pending and no live teammates | one nudge after 15 min, a question to you 15 min later |
+| 1 | a lead, worker or teammate idle at its prompt with work pending and no live teammates. While the engine's queue is not finished, a lead's work is an unclaimed turn, an unwritten plan or a task in progress; its pending tasks do not count | one nudge after 15 min, a question to you 15 min later |
 | 2 | a teammate with its task in progress is idle for 30 min, or gone | its lead is told |
 | 3 | an agent's output-token count stands still at a spinner, with no Bash command running | warning at 15 min, one Escape at 30 min, a question at 60 min |
 | 4 | a run past its cap whose CPU time and processes do not change | SIGTERM, then SIGKILL 10 s later, by PID; one line in `watch/kills.jsonl`; its caller is told |
diff --git a/engine/lib/engine/watchdog/rule1.js b/engine/lib/engine/watchdog/rule1.js
index 5ce92fd5..1153037e 100644
--- a/engine/lib/engine/watchdog/rule1.js
+++ b/engine/lib/engine/watchdog/rule1.js
@@ -7,16 +7,19 @@
 // Only cond `idle` is touched: rule 1's `swap-dialog` question is the context swap's (swap.js).
 // Thinkers: not covered (an idle thinker waits for its user; the thread loop parks it). A thinker's helper is a teammate.
 const pause = require("../pause");
+const queue = require("../queue");
 
 const N = 1;
 const COND = "idle";
 const ROLES = new Set(["lead", "worker", "teammate"]);
 
 // What the pane has left to do, or null. `turn`: the lead-run spec whose turn is open. `plan`: the spec that waits for
-// the lead's plan (`planning`, with none handed over yet).
-function work(row, turn, plan) {
+// the lead's plan (`planning`, with none handed over yet). `queued`: the engine's queue is not finished. Then a lead's
+// pending tasks wait for it, and only one in progress is work for now. A `planning` spec is such a queue: `plan` goes first.
+function work(row, turn, plan, queued) {
   if (row.role === "lead" && turn) return `unclaimed your turn for ${turn}`;
   if (row.role === "lead" && plan) return `unwritten plan for ${plan}`;
+  if (row.role === "lead" && queued) return row.in_progress_tasks > 0 ? `${row.in_progress_tasks} of ${row.open_tasks} open tasks in progress` : null;
   return row.open_tasks > 0 ? `${row.open_tasks} open tasks` : null;
 }
 
@@ -28,13 +31,14 @@ function check(snap, mem, now, caps, ctx) {
   // the questions not cleared yet: one can outlive its timer (a usage-limit hold drops the timers)
   const asked = new Map(ctx.db.prepare("SELECT subject, created_at FROM watch_waits WHERE rule=? AND cond=? AND cleared_at IS NULL ORDER BY created_at")
     .all(N, COND).map((w) => [w.subject, w.created_at]));
+  const queued = queue.unfinished(ctx.db).length > 0;
   const paused = pause.active(ctx.db, now).some((p) => p.kind !== "usage_limit");
   const idle = new Set();
   const actions = [];
   for (const row of snap.panes) {
     if (!ROLES.has(row.role) || row.state !== "prompt" || (row.teammates || []).length) continue;
     if (paused && row.role === "lead") continue;
-    const what = work(row, turn && turn.id, plan && plan.id);
+    const what = work(row, turn && turn.id, plan && plan.id, queued);
     if (!what) continue;
     idle.add(row.pane);
     let timer = mem.get(row.pane, COND);
diff --git a/engine/test/threads_plan.test.js b/engine/test/threads_plan.test.js
index 99c9412e..dd6e0520 100644
--- a/engine/test/threads_plan.test.js
+++ b/engine/test/threads_plan.test.js
@@ -604,11 +604,11 @@ test("rule 1 nudges an idle lead that has a plan to write: `unwritten plan for <
 });
 
 test("rule 1 names no plan once the spec has its plan, or is no longer planning", async (t) => {
-  const w = wd.world(t, { panes: [wd.lead({ since: 1000 + wd.CAPS.tick_s - wd.CAPS.r1_idle_s, open_tasks: 3 })], rules: [require("../lib/engine/watchdog/rule1")] });
+  const w = wd.world(t, { panes: [wd.lead({ since: 1000 + wd.CAPS.tick_s - wd.CAPS.r1_idle_s, open_tasks: 3, in_progress_tasks: 1 })], rules: [require("../lib/engine/watchdog/rule1")] });
   dbm.put(w.db, "specs", { id: A, position: 0, runner: "engine", state: "planning", integration: "keep", push: 0, plan: PLAN, thread: "idea:alpha", created_at: 1, updated_at: 1 });
   dbm.put(w.db, "specs", { id: B, position: 1, runner: "engine", state: "awaiting_you", integration: "keep", push: 0, plan: null, thread: "idea:beta", created_at: 1, updated_at: 1 });
   await wd.tick(w);
-  assert.deepEqual(wd.typed(w, "%1"), ["[Engine] idle 15 min with work pending: 3 open tasks"]);
+  assert.deepEqual(wd.typed(w, "%1"), ["[Engine] idle 15 min with work pending: 1 of 3 open tasks in progress"]);
 });
 
 test("the usage lines name --thread and plan-ready", async () => {
diff --git a/engine/test/watchdog_rule1.test.js b/engine/test/watchdog_rule1.test.js
index bc5c86ff..c4f6e2f8 100644
--- a/engine/test/watchdog_rule1.test.js
+++ b/engine/test/watchdog_rule1.test.js
@@ -41,11 +41,66 @@ test("a lead's unclaimed turn is named before its open tasks; with no such turn
   await tick(w);
   assert.deepEqual(typed(w, "%1"), ["[Engine] idle 15 min with work pending: unclaimed your turn for docs/x.md"]);
   // an engine-run spec, and a lead-run spec that is not running, are no turn of the lead's
-  const w2 = mk(t, [lead({ since: IDLE, open_tasks: 3 })]);
+  const w2 = mk(t, [lead({ since: IDLE, open_tasks: 3, in_progress_tasks: 1 })]);
   spec(w2, "docs/engine.md", { runner: "engine" });
   spec(w2, "docs/done.md", { state: "done" });
   await tick(w2);
-  assert.deepEqual(typed(w2, "%1"), ["[Engine] idle 15 min with work pending: 3 open tasks"]);
+  assert.deepEqual(typed(w2, "%1"), ["[Engine] idle 15 min with work pending: 1 of 3 open tasks in progress"]);
+});
+
+// While the engine's queue is not finished, a lead's pending tasks are no work of its own yet (spec 2026-12-23-false-alarms).
+const QUEUED = [
+  ["a running engine spec", (w) => spec(w, "docs/engine.md", { runner: "engine" })],
+  ["a queued spec", (w) => spec(w, "docs/engine.md", { runner: "engine", state: "queued" })],
+  ["a parked spec", (w) => spec(w, "docs/engine.md", { runner: "engine", state: "awaiting_you" })],
+];
+for (const [name, open] of QUEUED) {
+  // mutation: count open_tasks for the lead whatever the queue -> nudged, then asked about
+  test(`with ${name}, a lead with only pending tasks gets no nudge and no question past both limits`, async (t) => {
+    const w = mk(t, [lead({ since: IDLE, open_tasks: 3, in_progress_tasks: 0 })]);
+    open(w);
+    await tick(w);
+    await pass(w, ASK_TICKS + CAPS.tick_s);
+    assert.deepEqual(w.keys, []);
+    assert.deepEqual(fired(w), []);
+    assert.equal(waitRows(w).length, 0);
+  });
+}
+
+// mutation: skip the lead whenever a queue is open -> neither row gets anything
+for (const [name, row, runner, what] of [
+  ["one task in progress", { open_tasks: 3, in_progress_tasks: 1 }, "engine", "1 of 3 open tasks in progress"],
+  ["an unclaimed turn", { open_tasks: 3, in_progress_tasks: 0 }, "lead", "unclaimed your turn for docs/x.md"],
+]) {
+  test(`with a queue running, a lead with ${name} gets the nudge and then the question`, async (t) => {
+    const w = mk(t, [lead({ since: IDLE, ...row })]);
+    spec(w, "docs/x.md", { runner });
+    await tick(w);
+    assert.deepEqual(typed(w, "%1"), [`[Engine] idle 15 min with work pending: ${what}`]);
+    await pass(w, ASK_TICKS);
+    assert.deepEqual(waitRows(w).map((r) => [r.subject, r.question]), [["%1", `claude (%1) idle 30 min with work pending: ${what}`]]);
+  });
+}
+
+// mutation: apply the queue rule to every role -> the worker is not nudged
+test("a queue changes nothing for a worker or a teammate: their pending tasks count", async (t) => {
+  const w = mk(t, [worker({ since: IDLE, open_tasks: 2, in_progress_tasks: 0 }), teammate({ since: IDLE, open_tasks: 4, in_progress_tasks: 0 })]);
+  spec(w, "docs/engine.md", { runner: "engine" });
+  await tick(w);
+  assert.deepEqual(typed(w, "%3"), ["[Engine] idle 15 min with work pending: 2 open tasks"]);
+  assert.deepEqual(typed(w, "%4"), ["[Engine] idle 15 min with work pending: 4 open tasks"]);
+});
+
+test("a queue that starts clears the question about pending tasks; when it ends the lead is nudged again", async (t) => {
+  const w = await asked(t, [lead({ since: IDLE, open_tasks: 3, in_progress_tasks: 0 })]);
+  spec(w, "docs/engine.md", { runner: "engine" });
+  await tick(w);
+  assert.ok(waitRows(w)[0].cleared_at);
+  assert.equal(typed(w, "%1").length, 1);
+  w.db.prepare("UPDATE specs SET state='done'").run();
+  await tick(w); await tick(w);
+  assert.equal(typed(w, "%1").length, 2);
+  assert.match(typed(w, "%1")[1], /with work pending: 3 open tasks$/);
 });
 
 test("a worker or a teammate idle 15 min with open tasks is nudged with their count", async (t) => {
```

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule1.js", "engine/test/watchdog_rule1.test.js", "engine/test/threads_plan.test.js", "docs/ARCHITECTURE.md"], "verifyCommand": "(cd engine && node --test --test-reporter=tap --test-timeout=300000 test/watchdog_rule1.test.js test/watchdog_core.test.js && node --test --test-reporter=tap --test-timeout=300000 --test-name-pattern='^rule 1 ' test/threads_plan.test.js)", "acceptanceCriteria": ["with a running, a queued or a parked spec, a lead idle past both limits (15 min, then 15 min more) with only pending tasks gets no nudge and no question", "with a queue running, one task in progress gives the nudge and then the question (`1 of 3 open tasks in progress`), and so does an unclaimed turn (`unclaimed your turn for docs/x.md`)", "a worker's and a teammate's pending tasks still count during a queue", "a question about pending tasks that was open when the queue started is cleared; when the queue ends the lead is nudged again", "a spec that waits for the lead's plan is still named during a queue: `rule 1 nudges an idle lead that has a plan to write…` passes unedited"], "modelTier": "mechanical"}
```

### Task 3: no fresh lead state shows as ❔

**Goal:** The bridge marks a message ❔ when `lead-state.json` is missing, unreadable or over 180 s old, and ⚠️ only when a fresh file says `down`.

**Files:**
- Modify: `tools/discord-bridge/lib/liveness.js` (`E`, `pick`, `replyLine`)
- Modify: `tools/discord-bridge/bridge.js:1006` (`liveTick`)
- Modify: `tools/discord-bridge/README.md:66-70`
- Modify: `docs/ARCHITECTURE.md:294-303`
- Modify: `tools/discord-bridge/test/desk.test.js:727-741`
- Create: `tools/discord-bridge/test/liveness.test.js`

**Acceptance Criteria:**
- [ ] state file missing, unreadable or 181 s old (across midnight): `pick` returns ❔, whatever the old state said
- [ ] a fresh file, up to 180 s old, that says `down`: ⚠️; fresh and up: 🙋 ✅ 👀 ⏳ 📨 as today
- [ ] the ❓ reply for a state that is not fresh is exactly `can't tell if the lead is up: no fresh lead state (engine not running?)`; a fresh `down` still reads `down: <reason> since HH:MM`
- [ ] a message the desk answers (a command word, a reply to a desk card) gets neither ⚠️ nor ❔
- [ ] the keys and value forms of `lead-state.json` do not change: `engine/test/lead_state.test.js` passes unedited

**Verify:** `node --test --test-reporter=tap tools/discord-bridge/test/liveness.test.js tools/discord-bridge/test/desk.test.js tools/discord-bridge/test/commands.test.js engine/test/lead_state.test.js` → exit 0, `# fail 0` (`# skipped 3` without `node_modules`: the discord.js runs)

**Steps:**

- [ ] **Step 1: Write the tests** (the `liveness.test.js` and `desk.test.js` hunks of the patch).
- [ ] **Step 2: Run** the Verify command. Expected: 3 `not ok`: `free text gets the lead-down mark when the state says down, ❔ when it is stale…`, `a missing, unreadable or 181 s old state is ❔…` and `the ❓ reply says it cannot tell…`.
- [ ] **Step 3: Apply** the other hunks of the patch.
- [ ] **Step 4: Run** the Verify command. Expected: `# fail 0`. Mutations the planner ran, each fails at least one test: `E.down` for a stale state; `E.unknown` for `down`; `>=` for `>` in `stale`; the `E.unknown` half of the desk check in `bridge.js` removed.
- [ ] **Step 5: Commit**

```bash
git add tools/discord-bridge/lib/liveness.js tools/discord-bridge/bridge.js tools/discord-bridge/README.md tools/discord-bridge/test/desk.test.js tools/discord-bridge/test/liveness.test.js docs/ARCHITECTURE.md
git commit -m "feat(bridge): a stale lead state shows as unknown" -- tools/discord-bridge/lib/liveness.js tools/discord-bridge/bridge.js tools/discord-bridge/README.md tools/discord-bridge/test/desk.test.js tools/discord-bridge/test/liveness.test.js docs/ARCHITECTURE.md
```

End the message with the attribution trailer your harness specifies.

**Patch:**

```diff
diff --git a/docs/ARCHITECTURE.md b/docs/ARCHITECTURE.md
index 3df4cdc6..846d2090 100644
--- a/docs/ARCHITECTURE.md
+++ b/docs/ARCHITECTURE.md
@@ -293,14 +293,15 @@ The engine (`engine/lib/engine/lead_state.js`) writes `<discord dir>/lead-state.
 
 | Reaction | Shown when |
 | --- | --- |
-| ⚠️ | `lead-state.json` is `down`, or stale (`at` more than 180 s old), or unreadable |
+| ❔ | nobody can tell: `lead-state.json` is missing, unreadable or stale (`at` more than 180 s old), as when no engine runs |
+| ⚠️ | a fresh `lead-state.json` says `down` |
 | 🙋 | `state` is `needs_you` |
 | ✅ | the lead answered: a bot message in the home channel, newer than the target, that the bridge did not send itself (`st.own_sent`), that is not an interaction response and that is not a system message (pin or thread notices: `msg.system`, or a type other than Default and Reply) |
 | 👀 | the lead read the message: `last_read_message_id` is its id, or `last_read_text` equals its first 200 characters. A message that arrived mid-turn counts too: the transcript records it as a `queued_command` attachment row (origin channel, Discord plugin), not as a user row, and `lead_state.js` reads the `<channel>` tag from both |
 | ⏳ | `state` is `busy` |
 | 📨 | none of the above (posted, lead not yet busy) |
 
-An allowlisted user's ❓ on a home-channel message gets one status line (outbox `op: liveness_reply`), and the ❓ is removed. Removing it needs the bot's Manage Messages permission; without it the bridge logs one line and the reply still posts. A repeat from the same user on the same message within 10 s is dropped. The lines are `busy 6m26s: <tool>; <n> message(s) queued` (no `: <tool>` when the tool is null), `ready since HH:MM`, `needs you: a dialog is waiting in claude`, `down: <reason> since HH:MM`, and `no lead state (board not running?)` when the file is missing or stale (the engine writes the file, so check that it runs).
+An allowlisted user's ❓ on a home-channel message gets one status line (outbox `op: liveness_reply`), and the ❓ is removed. Removing it needs the bot's Manage Messages permission; without it the bridge logs one line and the reply still posts. A repeat from the same user on the same message within 10 s is dropped. The lines are `busy 6m26s: <tool>; <n> message(s) queued` (no `: <tool>` when the tool is null), `ready since HH:MM`, `needs you: a dialog is waiting in claude`, `down: <reason> since HH:MM`, and `can't tell if the lead is up: no fresh lead state (engine not running?)` when the file is missing, unreadable or stale (the engine writes the file, so check that it runs).
 
 The remote-ask guard (`claude/plugin/scripts/remote-ask-guard.sh`, rule 2b) treats a lead that has no remote marker of its own as remote when `last-user-message.json` is at most 12 h old (43200 s) and no typed prompt in the lead's transcript is newer than its `ts`. A swapped lead's first message (`Read <doc> and continue from where the previous session left off.`) arrives as an `origin: human` row but does not count as typed, in this rule or when the guard decides whether to clear the marker. It then denies `AskUserQuestion` and never writes the marker. The project's discord dir comes from `DISCORD_STATE_DIR`, else from the tmux session of `TMUX_PANE`; any error fails open.
 
diff --git a/tools/discord-bridge/README.md b/tools/discord-bridge/README.md
index 22f9ea7d..2d878d17 100644
--- a/tools/discord-bridge/README.md
+++ b/tools/discord-bridge/README.md
@@ -63,10 +63,11 @@ What it does:
   are `status`, `queue`, `pause`, `resume`, `events <spec>`, `why <spec>`, `skip <spec>`, `reorder <spec> <position>`,
   `answer <spec> <option>`, `enqueue <spec path>` and `idea <text>`. The bridge decides with the engine's
   `engine/lib/desk/match.js`, so a command word in any other shape (`status of the build?`) is free text, and a command
-  naming an unknown spec still counts as one. For the ⚠️ reaction and the start prompt the bridge treats a command word,
+  naming an unknown spec still counts as one. For the ⚠️ and ❔ reactions and the start prompt the bridge treats a command word,
   and any reply to a desk card (a desk's answer included, whatever the reply says), as the desk's. Everything else is
-  free text: it is written as an inbox row like any message, but it asks nothing about a stopped engine and it gets the ⚠️
-  lead-down reaction when no lead holds the bot. A message treated as the desk's never gets that reaction (one whose row
+  free text: it is written as an inbox row like any message, but it asks nothing about a stopped engine, it gets the ⚠️
+  lead-down reaction when no lead holds the bot, and ❔ when `lead-state.json` is missing, unreadable or over 180 s old:
+  then the bridge can't tell if the lead is up. A message treated as the desk's never gets either reaction (one whose row
   could not be written is not taken, so it can); a lead that holds the bot shows its state on either kind.
 - With no engine running the row is written all the same, and for a command word, a reply to a desk card, a button tap or
   a queue reaction the home channel gets `engine not running; start it?` with `Start` and `Not now` buttons (once a minute
diff --git a/tools/discord-bridge/bridge.js b/tools/discord-bridge/bridge.js
index 16cf6a19..2680b61f 100644
--- a/tools/discord-bridge/bridge.js
+++ b/tools/discord-bridge/bridge.js
@@ -1003,7 +1003,7 @@ function createBridge({ dir, client, log = () => {}, now = Date.now, sleep = (ms
     const answered = L.bot_after.some((id) => !st.own_sent.includes(id));
     const want = liveness.pick(liveness.readState(path.join(dir, 'lead-state.json')), { ...L.target, answered }, now());
     if (!want || want === L.shown) return;
-    if (desk && L.target.desk && want === liveness.E.down) return; // the desk answers it: no lead holding the bot is no fault
+    if (desk && L.target.desk && (want === liveness.E.down || want === liveness.E.unknown)) return; // the desk answers it: no lead, or an unknown one, is no fault
     enqueue({ op: 'liveness', message_id: L.target.id, add: want, remove: L.added, unreact: null });
   }
 
diff --git a/tools/discord-bridge/lib/liveness.js b/tools/discord-bridge/lib/liveness.js
index d7945115..568c4ed4 100644
--- a/tools/discord-bridge/lib/liveness.js
+++ b/tools/discord-bridge/lib/liveness.js
@@ -4,7 +4,7 @@
 const fs = require('node:fs');
 
 const STALE_MS = 180 * 1000;
-const E = { posted: '📨', busy: '⏳', read: '👀', answered: '✅', needs: '🙋', down: '⚠️' };
+const E = { posted: '📨', busy: '⏳', read: '👀', answered: '✅', needs: '🙋', down: '⚠️', unknown: '❔' };
 const ALL = new Set(Object.values(E));
 const READ_MAX = 200;
 
@@ -30,10 +30,12 @@ function isRead(state, target) {
   return typeof state?.last_read_text === 'string' && head(state.last_read_text) !== '' && head(state.last_read_text) === head(target.text);
 }
 
-// target {id, text, answered}; precedence ⚠️, 🙋, ✅, 👀, ⏳, 📨. null without a target.
+// target {id, text, answered}; precedence ❔, ⚠️, 🙋, ✅, 👀, ⏳, 📨. null without a target.
+// ❔: no fresh state, so nobody can tell. Only the engine writes the file: with none running it goes stale.
 function pick(state, target, nowMs) {
   if (!target) return null;
-  if (stale(state, nowMs) || state.state === 'down') return E.down;
+  if (stale(state, nowMs)) return E.unknown;
+  if (state.state === 'down') return E.down;
   if (state.state === 'needs_you') return E.needs;
   if (target.answered) return E.answered;
   if (isRead(state, target)) return E.read;
@@ -54,7 +56,7 @@ function hhmm(ms) { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d
 
 // The one ❓ reply line, from lead-state.json only.
 function replyLine(state, nowMs) {
-  if (!state || stale(state, nowMs)) return 'no lead state (board not running?)';
+  if (!state || stale(state, nowMs)) return "can't tell if the lead is up: no fresh lead state (engine not running?)";
   const since = Date.parse(state.since ?? '');
   const sinceMs = Number.isFinite(since) ? since : Date.parse(state.at);
   const n = Number.isInteger(state.queued) && state.queued > 0 ? state.queued : 0;
diff --git a/tools/discord-bridge/test/desk.test.js b/tools/discord-bridge/test/desk.test.js
index ee673b56..6824162f 100644
--- a/tools/discord-bridge/test/desk.test.js
+++ b/tools/discord-bridge/test/desk.test.js
@@ -724,9 +724,9 @@ async function reactions(s, { text = 'status', state = NO_HOLDER, armed = false,
 
 const STALE = { ...NO_HOLDER, at: '2026-11-24T20:00:00Z' };
 
-// mutations: drop the desk check in liveTick -> ⚠️ on every message the desk answers; ask match() for a result with no
+// mutations: drop the desk check in liveTick -> ⚠️ on every message the desk answers; check E.down alone -> ❔ on STALE; ask match() for a result with no
 // error -> ⚠️ on 'skip alpha'; decide by the text alone -> ⚠️ on the reply to a card
-test('a command word gets no lead-down warning, whether no lead holds the bot or the state is stale', async () => {
+test('a command word gets no lead-down or cannot-tell mark, whether no lead holds the bot or the state is stale', async () => {
   assert.deepStrictEqual(await reactions(setup()), []);
   assert.deepStrictEqual(await reactions(setup(), { state: STALE }), []);
   assert.deepStrictEqual(await reactions(setup(), { text: 'skip alpha' }), []);
@@ -734,9 +734,9 @@ test('a command word gets no lead-down warning, whether no lead holds the bot or
 });
 
 // mutation: keep L.target.desk = true for every message -> no ⚠️
-test('free text with no lead gets the lead-down mark with the desk on', async () => {
+test('free text gets the lead-down mark when the state says down, ❔ when it is stale, with the desk on', async () => {
   assert.deepStrictEqual(await reactions(setup(), { text: FREE }), ['⚠️']);
-  assert.deepStrictEqual(await reactions(setup(), { text: FREE, state: STALE }), ['⚠️']);
+  assert.deepStrictEqual(await reactions(setup(), { text: FREE, state: STALE }), ['❔']);
   assert.deepStrictEqual(await reactions(setup(), { text: 'status of the build?' }), ['⚠️']);
 });
 
diff --git a/tools/discord-bridge/test/liveness.test.js b/tools/discord-bridge/test/liveness.test.js
new file mode 100644
index 00000000..6f159ecb
--- /dev/null
+++ b/tools/discord-bridge/test/liveness.test.js
@@ -0,0 +1,45 @@
+'use strict';
+// The liveness mark and the ❓ reply (lib/liveness.js): no fresh lead state means "can't tell", never "down".
+const test = require('node:test');
+const assert = require('node:assert');
+const fs = require('node:fs');
+const os = require('node:os');
+const path = require('node:path');
+const { E, readState, pick, replyLine } = require('../lib/liveness');
+
+const AT = Date.parse('2026-12-24T23:58:00Z'); // 181 s later is the next day
+const state = (s, o = {}) => ({ at: '2026-12-24T23:58:00Z', state: s, since: '2026-12-24T23:58:00Z', tool: null, queued: 0, last_read_text: null, last_read_message_id: null, holder: s !== 'down', reason: s === 'down' ? 'bot not held' : null, window: 'claude', ...o });
+const target = { id: '900', text: 'are you there?', answered: false };
+const CANNOT_TELL = "can't tell if the lead is up: no fresh lead state (engine not running?)";
+
+// mutation: return E.down for a stale state -> every case here fails
+test('a missing, unreadable or 181 s old state is ❔, whatever the old state said', () => {
+  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dblive-'));
+  try {
+    const file = path.join(dir, 'lead-state.json');
+    assert.strictEqual(pick(readState(file), target, AT), '❔', 'missing');
+    for (const text of ['{not json', '[]', '{}', '{"state":"down","at":"soon"}']) {
+      fs.writeFileSync(file, text);
+      assert.strictEqual(pick(readState(file), target, AT), '❔', text);
+    }
+  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
+  for (const s of ['down', 'needs_you', 'busy', 'ready']) assert.strictEqual(pick(state(s), target, AT + 181 * 1000), '❔', s);
+  assert.strictEqual(pick(state('ready'), { ...target, answered: true }, AT + 181 * 1000), '❔', 'answered');
+});
+
+// mutation: return E.unknown for `down` too -> the first line fails; compare with >= STALE_MS -> the 180 s line fails
+test('a fresh state keeps its marks: down is ⚠️, up is as before', () => {
+  assert.strictEqual(pick(state('down'), target, AT), '⚠️');
+  assert.strictEqual(pick(state('down'), target, AT + 180 * 1000), '⚠️');
+  assert.strictEqual(pick(state('needs_you'), target, AT), E.needs);
+  assert.strictEqual(pick(state('ready'), { ...target, answered: true }, AT), E.answered);
+  assert.strictEqual(pick(state('ready', { last_read_message_id: '900' }), target, AT), E.read);
+  assert.strictEqual(pick(state('busy'), target, AT), E.busy);
+  assert.strictEqual(pick(state('ready'), target, AT), E.posted);
+});
+
+test('the ❓ reply says it cannot tell when there is no fresh state, and down only when the state says so', () => {
+  assert.strictEqual(replyLine(null, AT), CANNOT_TELL);
+  assert.strictEqual(replyLine(state('down'), AT + 181 * 1000), CANNOT_TELL);
+  assert.match(replyLine(state('down'), AT), /^down: bot not held since \d\d:\d\d$/);
+});
```

```json:metadata
{"files": ["tools/discord-bridge/lib/liveness.js", "tools/discord-bridge/bridge.js", "tools/discord-bridge/README.md", "tools/discord-bridge/test/desk.test.js", "tools/discord-bridge/test/liveness.test.js", "docs/ARCHITECTURE.md"], "verifyCommand": "node --test --test-reporter=tap tools/discord-bridge/test/liveness.test.js tools/discord-bridge/test/desk.test.js tools/discord-bridge/test/commands.test.js engine/test/lead_state.test.js", "acceptanceCriteria": ["state file missing, unreadable or 181 s old (across midnight): `pick` returns ❔, whatever the old state said", "a fresh file, up to 180 s old, that says `down`: ⚠️; fresh and up: 🙋 ✅ 👀 ⏳ 📨 as today", "the ❓ reply for a state that is not fresh is exactly `can't tell if the lead is up: no fresh lead state (engine not running?)`; a fresh `down` still reads `down: <reason> since HH:MM`", "a message the desk answers (a command word, a reply to a desk card) gets neither ⚠️ nor ❔", "the keys and value forms of `lead-state.json` do not change: `engine/test/lead_state.test.js` passes unedited"], "modelTier": "mechanical"}
```

### Task 4: the wider suites are green

**Goal:** The suites the three changes can reach pass on the branch, and `docs/superpowers/notes/2026-12-25-false-alarms-suite-run.md` says so, one line per suite.

**Files:**
- Create: `docs/superpowers/notes/2026-12-25-false-alarms-suite-run.md`

**Acceptance Criteria:**
- [ ] the note has exactly 7 lines of the form `- <suite>: pass (<count or rc>, <seconds> s)`: board, engine, bridge, and the four zsh jobs of Step 2
- [ ] each line comes from that suite's own summary line or exit code, run at the commit the note names
- [ ] a suite that fails is written as `- <suite>: FAIL <test name>` and the task is reported as failed; no other file is edited and no expectation is changed

**Verify:** `python3 -m unittest board.tests.test_panes board.tests.test_panes_runs board.tests.test_server_heartbeat && (cd engine && node --test --test-reporter=tap --test-timeout=300000 test/watchdog_*.test.js test/threads_watchdog.test.js test/lead_state.test.js test/snapshot.test.js test/panes_start.test.js && node --test --test-reporter=tap --test-timeout=300000 --test-name-pattern='^rule 1 ' test/threads_plan.test.js) && node --test --test-reporter=tap tools/discord-bridge/test/*.test.js && test "$(grep -c '^- .*: pass' docs/superpowers/notes/2026-12-25-false-alarms-suite-run.md)" -eq 7` → exit 0 (today exit 1: no note). The planner timed the three test commands at about 100 s together (2026-12-31)

**Steps:**

- [ ] **Step 1: Run** the first three commands of the Verify line one at a time, each followed by its own `echo rc=$?`, and note its count and time.
- [ ] **Step 2: Run the four real-tmux jobs**, which use a scratch tmux server and a scratch state dir:

```bash
zsh tools/tests/all.zsh --job zsh/test_ctl_panes.zsh --job zsh/test_watchdog_real_tick.zsh --job zsh/test_s1_replay_chained.zsh --job zsh/test_s1_replay_swap_no_doc.zsh
```

Read the verdict from its summary line. The two replays drive a real engine queue and wait for the rule 1 nudge about an unclaimed turn, so they prove that nudge from the snapshot to the typed line. The planner did not run these four (the machine was busy).
- [ ] **Step 3: Write the note**: a title, one line with the commit (`git rev-parse --short HEAD`), then the 7 lines.
- [ ] **Step 4: Run** the Verify command. Expected: exit 0.
- [ ] **Step 5: Commit**

```bash
git add docs/superpowers/notes/2026-12-25-false-alarms-suite-run.md
git commit -m "docs(notes): suite run of the false-alarms branch" -- docs/superpowers/notes/2026-12-25-false-alarms-suite-run.md
```

End the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["docs/superpowers/notes/2026-12-25-false-alarms-suite-run.md"], "verifyCommand": "python3 -m unittest board.tests.test_panes board.tests.test_panes_runs board.tests.test_server_heartbeat && (cd engine && node --test --test-reporter=tap --test-timeout=300000 test/watchdog_*.test.js test/threads_watchdog.test.js test/lead_state.test.js test/snapshot.test.js test/panes_start.test.js && node --test --test-reporter=tap --test-timeout=300000 --test-name-pattern='^rule 1 ' test/threads_plan.test.js) && node --test --test-reporter=tap tools/discord-bridge/test/*.test.js && test \"$(grep -c '^- .*: pass' docs/superpowers/notes/2026-12-25-false-alarms-suite-run.md)\" -eq 7", "acceptanceCriteria": ["the note has exactly 7 lines of the form `- <suite>: pass (<count or rc>, <seconds> s)`: board, engine, bridge, and the four zsh jobs of Step 2", "each line comes from that suite's own summary line or exit code, run at the commit the note names", "a suite that fails is written as `- <suite>: FAIL <test name>` and the task is reported as failed; no other file is edited and no expectation is changed"], "modelTier": "standard", "review": "skip"}
```

## For the lead after the merge

- Update local `main`: the live engine and bridges run its code. Then restart the engine and each project's Discord bridge; both keep the old rules in memory until then. The snapshot field is live at once, because `tmux-ctl panes --json` is a new process each time.
- With the bridge restarted and no engine running, a free-text message in the home channel gets ❔ within about 10 s.

## Follow-ups, not in this plan

- `/ideas <project>` answers `no lead running for <project>` when the state is stale as well as when it is down (`tools/discord-bridge/lib/commands.js:222`). The spec covers only the text that goes with the mark.
