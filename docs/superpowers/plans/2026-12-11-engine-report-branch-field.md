# Queue Report Branch Field for Lead-Run Specs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The morning report's `- Branch:` line stops printing the enqueuer's branch for a lead-run spec (`-` instead), and `tmux-ctl engine done <spec> --outcome "<o>" --branch <b>` records the lead-run spec's real branch.

**Architecture:** `cmdEnqueue` (`engine/lib/engine/cli.js`) records a branch only when `--worktree` was given or the request was `--runner engine`. `engine done` gains `--branch`: `queue.done` (`engine/lib/engine/queue.js`) puts it in the `done` inbox row's payload, and the core's `onDone` (`engine/lib/engine/core.js`) writes it into the spec row of the `spec_done`/`fail_spec` event, so `engine rebuild` replays it. The report (`queue_report.js:107`, `s.branch || "-"`) is unchanged.

**Tech Stack:** node ≥ 22.13 (`node:test`, `node:sqlite`), zsh for Verify commands.

**Spec:** `docs/superpowers/specs/2026-12-11-engine-report-branch-field-design.md` (approved by the user, Discord, 2026-12-11).

**How this plan is run:** by the engine (runner engine, integration mr with push). No file it writes is in `docs/superpowers/improve/protected.txt`. The lead step after merge, the `engine done` line of `claude/plugin/skills/engine-queue/SKILL.md` gaining `--branch <the task's metadata.branch>`, is NOT in this plan (protected path); the lead does it after the merge. A running engine keeps the code it started with: restart it after the merge.

**Planner's notes:**

1. The planner ran every test and code block below once against `main` at b08e972a (prototype in the plan worktree, then reverted): both tests fail before the change for the stated reason and pass after it; the mutation "onDone writes `branch: p.branch || null`" fails Task 2's test (`null` vs `'spec-demo'`).
2. The two usage strings pinned by tests (`engine/test/engine_cli.test.js:90`, `engine/test/engine_stop.test.js:246`) are the top-level `engine <sub|…>` line; no subcommand is added, so neither changes. No test pins `engine done`'s own usage string (grep `usage: engine done` in `engine/test`: none).
3. Verify lines use `--test-timeout=300000`: with `node --test <files>` the cap applies per file, and `engine_cli.test.js` alone takes ~99 s (a 60000 cap cancelled it in the planner's run). TMUX variables are unset so no test reaches the live tmux server.

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-11-engine-report-branch-field-design.md", "base": "b08e972a95cce23fd69f9e5a3df25fd4499724e3",
 "depends_on": [],
 "writes": [
  {"path": "engine/lib/engine/cli.js", "mode": "modify"},
  {"path": "engine/lib/engine/queue.js", "mode": "modify"},
  {"path": "engine/lib/engine/core.js", "mode": "modify"},
  {"path": "engine/test/engine_queue.test.js", "mode": "modify"}],
 "reads": ["engine/lib/engine/queue_report.js", "engine/lib/engine/rebuild.js", "engine/lib/engine/integrate.js", "engine/test/engine_helpers.js",
  "engine/test/engine_queue_report.test.js", "engine/test/engine_cli.test.js", "engine/test/engine_stop.test.js"],
 "produces": ["engine done --branch", "enqueue branch only for the spec's own checkout"],
 "consumes": [],
 "tests": ["engine/test/engine_queue.test.js", "engine/test/engine_queue_report.test.js", "engine/test/engine_cli.test.js", "engine/test/engine_stop.test.js"]}
```

## Global Constraints

- The report stays a pure render of the database: no git call in `queue_report.js`, no change to it.
- `engine done` without `--branch` changes nothing: no `branch` key in the payload, the spec's enqueued branch stays.
- The branch travels in the existing `done` inbox row and the existing `spec_done`/`fail_spec` event's spec row; no new event kind.
- An `--runner engine` enqueue keeps its worktree branch even when it is handed to the lead (`f.runner === "engine"` is the original request).
- No new subcommand; the top-level usage line (`engine_cli.test.js:90`, `engine_stop.test.js:246`) is unchanged.

**User decisions (already made):**
- the user (Discord, 2026-12-11) approved the spec "option with `engine done --branch`".
- Rejected in the spec: filling the branch in the report from git; `-` alone.
- The engine-queue SKILL.md edit is a lead step after merge (protected path).

## Review Focus

1. A spec handed to the lead because its plan failed the check (`--runner engine`, no plan) keeps its worktree branch: Task 1's test enqueues `SPEC_G` that way and asserts `spec-demo`.
2. `engine done` without `--branch` on a spec that has a branch must not clear it: Task 2's test (`SPEC_A` keeps `spec-demo`).
3. `engine rebuild --check` after a `--branch` done reports no difference: Task 2's test.
4. `engine done --lead --branch x` is a usage error (exit 2), not a silent ignore: Task 2's test.
5. `--runner lead` enqueued from another spec's worktree without `--worktree` (the `context-provenance` case in the spec) records no branch: Task 1's `SPEC_L` covers the main-checkout case; the code path (no `--worktree`, runner lead) is the same whatever checkout the cwd is.

---

### Task 1: Enqueue records a branch only for the spec's own checkout

**Goal:** `engine enqueue` stores `branch: null` for a `--runner lead` spec enqueued without `--worktree`; `--worktree <wt>` and `--runner engine` keep the checkout's branch.

**Files:**
- Modify: `engine/lib/engine/cli.js:508-509` (the `branch:` expression in `cmdEnqueue`)
- Test: `engine/test/engine_queue.test.js` (new test before the `// ---- preflight` section)

**Acceptance Criteria:**
- [ ] A `--runner lead` spec enqueued from the main checkout (branch `main`) without `--worktree` has `specs.branch` null after the drain, and the queue report prints `- Branch: -` for it.
- [ ] A `--runner lead` spec enqueued with `--worktree <wt on spec-demo>` has `specs.branch` `spec-demo`.
- [ ] A `--runner engine` spec enqueued from its worktree and handed to the lead (no plan) has `specs.branch` `spec-demo`.
- [ ] `engine rebuild --check` exits 0 after the queue.
- [ ] Every other test in `engine_queue.test.js` and `engine_queue_report.test.js` passes.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap --test-timeout=300000 test/engine_queue.test.js test/engine_queue_report.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing test**

In `engine/test/engine_queue.test.js`, insert this block immediately before the line `// ---- preflight ---…` (it uses the file's existing `project(t)` fixture: `p.repo.dir` is the main checkout on `main`, `p.wt` a worktree on `spec-demo`; `SPEC_G` has no plan):

```js
// ---- the branch a spec records -----------------------------------------------------------------------------------

// Mutations: "the branch expression back to the enqueuer's checkout" -> SPEC_L's branch is main and its report line
// `- Branch: main`; "drop `f.worktree ||` from the condition" -> SPEC_A's branch is null; "drop `f.runner === \"engine\"`"
// -> SPEC_G's branch is null.
test("enqueue records a branch only for the spec's own checkout: none from the main checkout, the --worktree branch, and an engine spec's own", async (t) => {
  const p = project(t);
  const main = { cwd: p.repo.dir };
  assert.equal(p.enqueue(SPEC_L, "lead", [], main).code, 0); // the lead's main checkout, no --worktree
  assert.equal(p.enqueue(SPEC_A, "lead", ["--worktree", p.wt], main).code, 0); // --worktree: that checkout's branch
  const g = p.enqueue(SPEC_G, "engine"); // from its worktree; no plan names it, so it is handed to the lead
  assert.equal(g.code, 0, g.err);
  assert.match(g.err, /queued for the lead/);
  const s = p.start();
  await p.until(() => p.yourTurn(SPEC_L).length === 1, "the your-turn line of the first lead-run spec");
  assert.deepEqual([SPEC_L, SPEC_A, SPEC_G].map((id) => [p.spec(id).runner, p.spec(id).branch]),
    [["lead", null], ["lead", "spec-demo"], ["lead", "spec-demo"]]);
  for (const id of [SPEC_L, SPEC_A, SPEC_G]) {
    await p.until(() => p.yourTurn(id).length === 1, `the your-turn line of ${id}`);
    assert.equal(p.run(["done", id, "--outcome", "kept"]).code, 0);
  }
  assert.equal(await s.exit, 0, s.out());
  const rel = `docs/superpowers/reports/${new Date(p.events("spec_added")[0].ts * 1000).toISOString().slice(0, 10)}-queue.md`;
  const text = fs.readFileSync(path.join(p.repo.dir, rel), "utf8");
  assert.ok(text.includes(`### ${SPEC_L}\n\n- Outcome: kept\n- Runner: lead\n- Branch: -\n`), text);
  assert.ok(text.includes(`### ${SPEC_A}\n\n- Outcome: kept\n- Runner: lead\n- Branch: spec-demo\n`), text);
  assert.equal(p.run(["rebuild", "--check"]).code, 0);
});

```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap --test-timeout=300000 --test-name-pattern="spec's own checkout" test/engine_queue.test.js`
Expected: `not ok 1`, the `deepStrictEqual` diff shows `+ 'main'` / `- null` for `SPEC_L`.

- [ ] **Step 3: Implement**

In `engine/lib/engine/cli.js`, `cmdEnqueue`, replace

```js
      branch: (worktree && git(worktree, ["branch", "--show-current"])) || null, plan, ...budget, ...(why ? { reason: why } : {}) }, Date.now() / 1000);
```

with

```js
      branch: (worktree && (f.worktree || f.runner === "engine") && git(worktree, ["branch", "--show-current"])) || null, plan, ...budget, ...(why ? { reason: why } : {}) }, Date.now() / 1000);
```

and add one comment line directly above the `queue.enqueue(d, stored, {` call:

```js
    // the branch is the spec's own only when its checkout is: --worktree given, or an engine request (enqueued from its worktree)
```

- [ ] **Step 4: Run the Verify command**

Run: `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap --test-timeout=300000 test/engine_queue.test.js test/engine_queue_report.test.js`
Expected: `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add engine/lib/engine/cli.js engine/test/engine_queue.test.js
git commit -m "fix(engine): record a spec's branch at enqueue only for its own checkout"
```

End the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/engine/cli.js", "engine/test/engine_queue.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap --test-timeout=300000 test/engine_queue.test.js test/engine_queue_report.test.js", "acceptanceCriteria": ["a --runner lead spec enqueued from the main checkout without --worktree has specs.branch null after the drain and the report prints '- Branch: -'", "a --runner lead spec enqueued with --worktree <wt on spec-demo> has specs.branch spec-demo", "a --runner engine spec handed to the lead (no plan) has specs.branch spec-demo", "engine rebuild --check exits 0 after the queue", "every other test in engine_queue.test.js and engine_queue_report.test.js passes"], "modelTier": "mechanical"}
```

### Task 2: `engine done --branch` records a lead-run spec's branch

**Goal:** `tmux-ctl engine done <spec> --outcome "<o>" --branch <b>` sets the lead-run spec's `specs.branch` to `<b>` through the `done` inbox row and its event; without `--branch` the branch stays.

**Files:**
- Modify: `engine/lib/engine/cli.js` (`VALUE_FLAGS` ~line 39-40; `cmdDone` ~line 583-605)
- Modify: `engine/lib/engine/queue.js:45-51` (`done`)
- Modify: `engine/lib/engine/core.js:821-829` (`onDone`)
- Test: `engine/test/engine_queue.test.js` (new test after Task 1's)

**Acceptance Criteria:**
- [ ] After `engine done <lead spec> --outcome "merged abc1234" --branch lead-l` and the drain, `specs.branch` is `lead-l`, the `done` inbox row's payload is exactly `{"outcome":"merged abc1234","branch":"lead-l"}`, and the report prints `- Branch: lead-l` for the spec.
- [ ] `engine done <spec> --outcome kept` without `--branch` leaves an enqueued branch (`spec-demo`) unchanged.
- [ ] `engine rebuild --check` exits 0 after the queue.
- [ ] `engine done --lead --branch x` exits 2.
- [ ] `engine done`'s usage string reads `usage: engine done <spec> --outcome <text> [--branch <branch>] | engine done --lead`; the pinned top-level usage tests (`engine_cli.test.js:90`, `engine_stop.test.js:246`) still pass.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap --test-timeout=300000 test/engine_queue.test.js test/engine_queue_report.test.js test/engine_cli.test.js test/engine_stop.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing test**

In `engine/test/engine_queue.test.js`, insert this block directly after Task 1's test (before `// ---- preflight ---…`):

```js
// Mutations: "queue.done leaves branch out of the payload" or "onDone ignores the payload's branch" -> SPEC_L's branch
// stays null and its report line is `- Branch: -`; "onDone writes branch: p.branch even when absent" -> SPEC_A's
// branch spec-demo becomes null; "--branch missing from VALUE_FLAGS" -> done exits 2 (unknown option).
test("engine done --branch sets a lead-run spec's branch; without it the branch is kept; the report prints it and rebuild replays it", async (t) => {
  const p = project(t);
  const main = { cwd: p.repo.dir };
  assert.equal(p.enqueue(SPEC_L, "lead", [], main).code, 0);
  assert.equal(p.enqueue(SPEC_A, "lead", ["--worktree", p.wt], main).code, 0);
  const s = p.start();
  await p.until(() => p.yourTurn(SPEC_L).length === 1, "the your-turn line of SPEC_L");
  assert.equal(p.run(["done", "--lead", "--branch", "x"]).code, 2, "--branch belongs to a spec's done");
  const d = p.run(["done", SPEC_L, "--outcome", "merged abc1234", "--branch", "lead-l"]);
  assert.equal(d.code, 0, d.err);
  assert.equal(d.out.split("\n")[0], `done ${SPEC_L}: merged abc1234`);
  await p.until(() => p.yourTurn(SPEC_A).length === 1, "the your-turn line of SPEC_A");
  assert.equal(p.run(["done", SPEC_A, "--outcome", "kept"]).code, 0);
  assert.equal(await s.exit, 0, s.out());
  assert.deepEqual([p.spec(SPEC_L).state, p.spec(SPEC_L).outcome, p.spec(SPEC_L).branch], ["done", "merged abc1234", "lead-l"]);
  assert.equal(p.spec(SPEC_A).branch, "spec-demo", "no --branch: the enqueued branch stays");
  const row = p.read((x) => x.prepare("SELECT payload FROM inbox WHERE spec=? AND kind='done'").get(SPEC_L));
  assert.deepEqual(JSON.parse(row.payload), { outcome: "merged abc1234", branch: "lead-l" });
  const rel = `docs/superpowers/reports/${new Date(p.events("spec_added")[0].ts * 1000).toISOString().slice(0, 10)}-queue.md`;
  const text = fs.readFileSync(path.join(p.repo.dir, rel), "utf8");
  assert.ok(text.includes(`### ${SPEC_L}\n\n- Outcome: merged abc1234\n- Runner: lead\n- Branch: lead-l\n`), text);
  const chk = p.run(["rebuild", "--check"]);
  assert.equal(chk.code, 0, chk.out);
});

```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap --test-timeout=300000 --test-name-pattern="engine done --branch" test/engine_queue.test.js`
Expected: `not ok 1` at `--branch belongs to a spec's done` (`--branch` is an unknown option today, so `done --lead --branch x` does not reach the usage check).

- [ ] **Step 3: Implement**

`engine/lib/engine/cli.js`:

1. Add `"--branch"` to the end of `VALUE_FLAGS`:

```js
const VALUE_FLAGS = new Set(["--integration", "--batch", "--project", "--backend", "--note", "--script", "--budget-attempts", "--budget-tokens",
  "--runner", "--gate", "--worktree", "--outcome", "--rule", "--skip-if-weekly-usage", "--key", "--proposal", "--branch"]);
```

2. In `cmdDone`, the usage string, the `--lead` refusal and the `queue.done` call become:

```js
  const usage = () => { io.err(`engine: done: ${p.error || "usage: engine done <spec> --outcome <text> [--branch <branch>] | engine done --lead"}\n`); return 2; };
```

```js
    if (p.error || p.pos.length || p.flags.outcome || p.flags.branch) return usage();
```

```js
    const r = queue.done(d, spec, p.flags.outcome, Date.now() / 1000, p.flags.branch);
```

`engine/lib/engine/queue.js`, `done` becomes:

```js
// `engine done`: returns the exit code and message instead of exiting, as inbox.signal does. Writes only the inbox.
// `branch` (from --branch, optional) is the lead-run spec's own branch: the core's done handler records it on the spec.
function done(db, spec, outcome, now, branch) {
  const s = db.prepare("SELECT runner, state FROM specs WHERE id=?").get(spec);
  if (!s || s.runner !== "lead" || s.state !== "running") return { rc: 2, msg: `no lead turn open for ${spec}` };
  inbox.insert(db, { source: "user", source_id: `done:${spec}`, spec, kind: "done", payload: { outcome: String(outcome), ...(branch ? { branch: String(branch) } : {}) } }, now);
  return { rc: 0 };
}
```

`engine/lib/engine/core.js`, `onDone` becomes:

```js
  // `engine done`: the lead finished its spec. The lead recorded its own metrics and ledger; the engine only ends the turn.
  function onDone(row) {
    const spec = row.spec ? get("specs", row.spec) : null;
    if (!spec || spec.runner !== "lead" || spec.state !== "running") return { drop: "no lead turn open" };
    const p = parse(row.payload) || {};
    const outcome = String(p.outcome);
    const branch = p.branch ? { branch: String(p.branch) } : {}; // `engine done --branch`: the spec's own branch; without it the enqueued one stays
    emit(realIntegrate.isFailure(outcome) ? "fail_spec" : "spec_done", { spec: spec.id, rows: [["specs", { ...spec, state: "done", outcome, ...branch, updated_at: now() }]],
      outcome, by: "lead", text: outcome });
    return undefined;
  }
```

- [ ] **Step 4: Run the Verify command**

Run: `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap --test-timeout=300000 test/engine_queue.test.js test/engine_queue_report.test.js test/engine_cli.test.js test/engine_stop.test.js`
Expected: `# fail 0` (takes ~2 min; `engine_cli.test.js` alone ~99 s).

- [ ] **Step 5: Commit**

```bash
git add engine/lib/engine/cli.js engine/lib/engine/queue.js engine/lib/engine/core.js engine/test/engine_queue.test.js
git commit -m "feat(engine): engine done --branch records a lead-run spec's branch"
```

End the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/engine/cli.js", "engine/lib/engine/queue.js", "engine/lib/engine/core.js", "engine/test/engine_queue.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap --test-timeout=300000 test/engine_queue.test.js test/engine_queue_report.test.js test/engine_cli.test.js test/engine_stop.test.js", "acceptanceCriteria": ["after engine done <lead spec> --outcome 'merged abc1234' --branch lead-l and the drain, specs.branch is lead-l, the done inbox payload is exactly {outcome: 'merged abc1234', branch: 'lead-l'}, and the report prints '- Branch: lead-l'", "engine done without --branch leaves an enqueued branch (spec-demo) unchanged", "engine rebuild --check exits 0 after the queue", "engine done --lead --branch x exits 2", "engine done's usage string reads 'usage: engine done <spec> --outcome <text> [--branch <branch>] | engine done --lead'; engine_cli.test.js:90 and engine_stop.test.js:246 still pass"], "modelTier": "mechanical"}
```
