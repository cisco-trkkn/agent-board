# Engine hold grace wait Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A spec that parks on the user keeps the turn for a grace of 30 minutes before the queue moves on, and a timed pause replaces a manual one.

**Architecture:** The park writes a deadline (`desk_state` `turn_hold:<spec>`, the wait id and `until`). `queue.atTurn` answers with the parked spec while that grace runs, so `startQueued`, the held-answer line, `engine status` and the desk all see it at the turn without their own rule. A core tick ends the grace with a `grace_ended` event. Status and card text come from `queue.graceOf` and `queue.graceText`.

**Tech Stack:** Node >= 22.13 (`node:sqlite`, `node:test`), standard library only.

**Spec:** `docs/superpowers/specs/2026-12-15-engine-hold-grace-wait-design.md`

## Global Constraints

- The setting is `hold_grace_min` in `docs/superpowers/engine.json`: a whole number of minutes, default 30, 0 turns the wait off. Do not add the key to this repo's engine.json: a change to that file parks running specs on the policy question.
- The grace runs on wall-clock time; a pause does not stop it. An answer within it resumes the spec at once.
- Who may answer, the `still awaiting you (<n> min)` reminders and usage-limit pauses are unchanged.
- The grace status text is exactly `holding the queue: moves on in N min` (N rounded up, at least 1); the card line is `Waiting on you, holding the queue: moves on in N min.`
- `TC_HOLD_GRACE_MIN` outranks engine.json. It is a test seam: `engine_helpers.tmpEnv` sets it to `0`, so every existing test keeps the immediate switch.
- Run engine tests with `node --test`; without it only the first file runs.
- Commit with `git add <paths>` and end the message with the attribution trailer your harness specifies.

**User decisions (already made):** "Generally i dont want it to switch while waiting but there will be times when i am away from my phone fir prolonged periods. I need it to move on at that point" (2026-12-15); default grace 30 minutes (2026-12-15); "Time pause replaces the manual one" (2026-12-16).

**Planner's choices (the spec left them open):** during a grace, another spec's held answer also waits (keeping the turn means no switch); the "status line" is the spec's line in `engine status`, and the desk's `status` reply carries the same text; a park at the merge or its revert gets no grace, as those never hold the turn.

## Review Focus

- A desk `skip` of the spec while its grace runs: it ends the spec, and the next one should start at the next tick (`graceOf` requires `awaiting_you`).
- A spec already parked when the engine is restarted onto this code: it has no `turn_hold` row, so it gets no grace and the queue behaves as before for it.
- `engine stop` with a parked spec and nothing queued: the forced end sets an outcome, and a later start must not hold the turn for it (`graceOf` requires no outcome).
- A spec parks while an integrate-only spec is still watching its PR: the parked spec was at the turn, so it keeps it, and the watched PR goes on.
- A desk button answer given while the engine was down and the grace passed: it arrives as a `button` row, not a `signal` row, so the next spec may start first and the answer is then an answered park (the spec allows either).

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-15-engine-hold-grace-wait-design.md",
 "base": "bfb57ccfa05f239cc1f4eb28b7765b1516c18577",
 "depends_on": [
  {
   "spec": "docs/superpowers/specs/2026-12-15-engine-desk-controls-design.md",
   "kind": "hard"
  }
 ],
 "writes": [
  {
   "path": "engine/lib/engine/pause.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_pause.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/desk_pause_words.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_pause_core.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_grace_config.test.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/engine/policy.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_db.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_grace.test.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/engine/queue.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/core.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_helpers.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/cli.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/desk/actions.js",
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
   "path": "docs/ARCHITECTURE.md",
   "mode": "modify"
  }
 ],
 "reads": [
  "engine/lib/engine/inbox.js"
 ],
 "produces": [
  "engine-hold-grace"
 ],
 "consumes": [],
 "tests": [
  "engine/test/engine_pause.test.js",
  "engine/test/desk_pause_words.test.js",
  "engine/test/engine_pause_core.test.js",
  "engine/test/engine_grace_config.test.js",
  "engine/test/engine_db.test.js",
  "engine/test/engine_grace.test.js",
  "engine/test/engine_helpers.js"
 ]
}
```

---

### Task 1: A timed pause replaces the manual one

**Goal:** `pause 2h` or `pause until 07:00` under an indefinite pause clears it, so the engine resumes at that time.

**Files:**
- Modify: `engine/lib/engine/pause.js`
- Modify: `engine/test/engine_pause.test.js`
- Modify: `engine/test/desk_pause_words.test.js`
- Modify: `engine/test/engine_pause_core.test.js`

**Acceptance Criteria:**
- [ ] `pauseNow` with an end time while `paused` is `1` returns `[Engine] paused: by you until HH:MM; it replaces the pause without an end` and sets `paused` to `0` in the same `engine_paused` event.
- [ ] At the end time no pause is active (`pause.active` is empty).
- [ ] A timed pause with no manual pause, and a manual pause, read as before.

**Verify:** `cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_pause.test.js test/desk_pause_words.test.js test/engine_cli_pause.test.js test/engine_pause_core.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests**

In `engine/test/engine_pause.test.js` (edit 1 of 1), replace:

````js
"[Engine] paused: by you until 13:00; the pause without an end still holds (resume ends both)");
  assert.deepEqual(pause.active(h.db, NOON).map((p) => [p.kind, p.until]), [["manual", null], ["timed", NOON + 3600]]);
  assert.deepEqual(pause.active(h.db, NOON + 3600).map((p) => p.kind), ["manual"], "a timed pause past its end is not active");
````

with:

````js
"[Engine] paused: by you until 13:00; it replaces the pause without an end");
  assert.deepEqual(pause.active(h.db, NOON).map((p) => [p.kind, p.until]), [["timed", NOON + 3600]]);
  assert.deepEqual(pause.active(h.db, NOON + 3600), [], "nothing holds past its end: the engine resumes then");
````

In `engine/test/desk_pause_words.test.js` (edit 1 of 2), replace:

````js
// mutation: reply only "paused: by you until <time>" after a plain pause -> it promises a resume that never comes
test("a timed pause under an indefinite one says the indefinite pause still holds", (t) => {
````

with:

````js
// mutation: keep the `paused` row under a timed pause -> the engine does not resume at the time the line names
test("a timed pause replaces an indefinite one and says so", (t) => {
````

In `engine/test/desk_pause_words.test.js` (edit 2 of 2), replace:

````js
`[Engine] paused: by you until ${hm}; the pause without an end still holds (resume ends both)`, text);
````

with:

````js
`[Engine] paused: by you until ${hm}; it replaces the pause without an end`, text);
    assert.equal(h.state("paused"), "0", text);
````

In `engine/test/engine_pause_core.test.js` (edit 1 of 1), replace:

````js
test("a timed pause that ends under a manual pause says the engine is still paused", async (t) => {
  const h = mk(t);
  h.add();
  h.row("pause");
  h.row("pause", { until: h.clock.t + 60 });
  await h.ticks(30);
````

with:

````js
// mutation: keep the manual pause under a timed one -> no dispatch, and the line says still paused
test("a timed pause replaces a manual one: the engine resumes at its end", async (t) => {
  const h = mk(t);
  h.add();
  h.row("pause");
  h.row("pause", { until: h.clock.t + 60 });
  await h.ticks(30);
  assert.deepEqual(h.of("engine_resumed").map((e) => e.detail.text), ["[Engine] resumed: timer"]);
  assert.notEqual(h.of("dispatched").length, 0);
});

test("a timed pause that ends under a later manual pause says the engine is still paused", async (t) => {
  const h = mk(t);
  h.add();
  h.row("pause", { until: h.clock.t + 60 });
  h.row("pause");
  await h.ticks(30);
````

- [ ] **Step 2: Run the Verify command and see it fail**

Expected: the edited tests fail: the old line says the pause without an end still holds, and nothing is dispatched after the timed pause.

- [ ] **Step 3: Make the change**

In `engine/lib/engine/pause.js` (edit 1 of 2), replace:

````js
// The user pauses: until null is indefinite (manual), else timed. One `engine_paused` event; returns its line. A
// timed pause leaves a manual one in place, and its line says so: the engine does not resume at that time.
````

with:

````js
// The user pauses: until null is indefinite (manual), else timed. One `engine_paused` event; returns its line. A
// timed pause replaces a manual one, so the engine resumes at that time, and its line says so.
````

In `engine/lib/engine/pause.js` (edit 2 of 2), replace:

````js
  const held = until && get(db, "paused") === "1" ? "; the pause without an end still holds (resume ends both)" : "";
  const text = line({ reason: "by you", until: until || null }, t) + held;
  emit("engine_paused", { rows: [until ? row("pause_until", until, t) : row("paused", "1", t)], pause: until ? "timed" : "manual",
````

with:

````js
  const replaces = !!until && get(db, "paused") === "1";
  const text = line({ reason: "by you", until: until || null }, t) + (replaces ? "; it replaces the pause without an end" : "");
  const rows = [until ? row("pause_until", until, t) : row("paused", "1", t)];
  if (replaces) rows.push(row("paused", "0", t));
  emit("engine_paused", { rows, pause: until ? "timed" : "manual",
````

- [ ] **Step 4: Run the Verify command**

Expected: `# fail 0`.

- [ ] **Step 5: Commit**

````bash
git add engine/lib/engine/pause.js engine/test/engine_pause.test.js engine/test/desk_pause_words.test.js engine/test/engine_pause_core.test.js
git commit -m "feat(engine): a timed pause replaces the manual one" -- engine/lib/engine/pause.js engine/test/engine_pause.test.js engine/test/desk_pause_words.test.js engine/test/engine_pause_core.test.js
````

---

### Task 2: engine.json hold_grace_min, default 30

**Goal:** `loadConfig` gives `hold_grace_min`: 30 without the key, 0 turns the wait off.

**Files:**
- Create: `engine/test/engine_grace_config.test.js`
- Modify: `engine/lib/engine/policy.js`
- Modify: `engine/test/engine_db.test.js`

**Acceptance Criteria:**
- [ ] `loadConfig(repo).hold_grace_min` is 30 with no engine.json and with `{}`, 0 and 5 as given.
- [ ] `-1`, `1.5`, `"30"` and `null` throw an error naming `hold_grace_min`.

**Verify:** `cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_grace_config.test.js test/engine_db.test.js test/engine_policy_answer.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests**

Create `engine/test/engine_grace_config.test.js`:

````js
"use strict";
// engine.json `hold_grace_min` (engine-hold-grace-wait). A scratch directory; nothing else is read or written.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const policy = require("../lib/engine/policy");

test("hold_grace_min: 30 without the key, 0 turns it off, anything but a whole number of 0 or more is refused", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "egc-"));
  const file = path.join(dir, "docs/superpowers/engine.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  assert.equal(policy.loadConfig(dir).hold_grace_min, 30, "no engine.json");
  for (const [text, want] of [["{}", 30], ['{"hold_grace_min": 0}', 0], ['{"hold_grace_min": 5}', 5]]) {
    fs.writeFileSync(file, text);
    assert.equal(policy.loadConfig(dir).hold_grace_min, want, text);
  }
  for (const bad of ["-1", "1.5", '"30"', "null"]) {
    fs.writeFileSync(file, `{"hold_grace_min": ${bad}}`);
    assert.throws(() => policy.loadConfig(dir), /hold_grace_min/, bad);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});
````

In `engine/test/engine_db.test.js` (edit 1 of 1), replace:

````js
usage_thresholds: {}, pr_watch_timeout_min: 60,
````

with:

````js
usage_thresholds: {}, hold_grace_min: 30, pr_watch_timeout_min: 60,
````

- [ ] **Step 2: Run the Verify command and see it fail**

Expected: `hold_grace_min` is `undefined` (both `engine_grace_config.test.js` and `engine_db.test.js`).

- [ ] **Step 3: Make the change**

In `engine/lib/engine/policy.js` (edit 1 of 3), replace:

````js
// The integrations a project may use
````

with:

````js
// engine.json hold_grace_min (engine-hold-grace-wait): how many minutes a spec that parked on the user keeps the turn
// before the queue moves on. 0 turns the wait off.
const HOLD_GRACE_MIN = 30;
function holdGraceOf(v) {
  if (v === undefined) return HOLD_GRACE_MIN;
  if (!Number.isInteger(v) || v < 0) throw new Error("engine.json hold_grace_min must be a whole number, 0 or more");
  return v;
}

// The integrations a project may use
````

In `engine/lib/engine/policy.js` (edit 2 of 3), replace:

````js
usage_thresholds: {}, holds: [],
````

with:

````js
usage_thresholds: {}, hold_grace_min: HOLD_GRACE_MIN, holds: [],
````

In `engine/lib/engine/policy.js` (edit 3 of 3), replace:

````js
usage_thresholds: thresholdsOf(j.usage_thresholds),
````

with:

````js
usage_thresholds: thresholdsOf(j.usage_thresholds), hold_grace_min: holdGraceOf(j.hold_grace_min),
````

- [ ] **Step 4: Run the Verify command**

Expected: `# fail 0`.

- [ ] **Step 5: Commit**

````bash
git add engine/test/engine_grace_config.test.js engine/lib/engine/policy.js engine/test/engine_db.test.js
git commit -m "feat(engine): hold_grace_min setting" -- engine/test/engine_grace_config.test.js engine/lib/engine/policy.js engine/test/engine_db.test.js
````

---

### Task 3: A parked spec keeps the turn for the grace

**Goal:** A running spec that parks on the user keeps the turn for `hold_grace_min` minutes; then the queue moves on.

**Files:**
- Create: `engine/test/engine_grace.test.js`
- Modify: `engine/lib/engine/queue.js`
- Modify: `engine/lib/engine/core.js`
- Modify: `engine/test/engine_helpers.js`

**Acceptance Criteria:**
- [ ] While a spec's grace runs no queued spec starts and no held answer of another spec is applied; its own answer is applied at once, with no `answer_held`.
- [ ] At the deadline one `grace_ended` event is written and the next spec starts; a later answer is an answered park.
- [ ] The deadline is stored in `desk_state` `turn_hold:<spec>`: it holds across an engine restart and a pause does not stop it.
- [ ] A `signal` row not yet drained when the deadline has passed is applied before the queue moves on.
- [ ] A lead-run spec, a park at `core:integrate` or `core:revert`, a spec with a `pr_watch` step and `hold_grace_min` 0 get no grace; a drop ends it.
- [ ] Each park writes its own deadline; approval holds and permission-prompt parks get one too.

**Verify:** `cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_grace.test.js test/engine_parks_first.test.js test/engine_queue_parking.test.js test/engine_pause_core.test.js test/engine_holds_core.test.js test/engine_core.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests**

Create `engine/test/engine_grace.test.js`:

````js
"use strict";
// The hold grace (engine-hold-grace-wait): a spec that parks on the user keeps the turn for `hold_grace_min` minutes.
// In-process core + queue.step with an injected clock, the fake backend, a scratch worktree and a scratch
// TC_ENGINE_DIR/TC_STATE. Nothing here opens ~/.local/state/agent-board or a tmux server.
process.env.TC_DESK = "0";
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "AGENT_BOARD_LEAD", "TC_SESSION", "TC_PROJECT"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const queue = require("../lib/engine/queue");
const rebuild = require("../lib/engine/rebuild");

const PROJECT = "grace-test";
const spec = (name) => `docs/superpowers/specs/2026-01-01-${name}-design.md`;
const plan = (name) => `docs/superpowers/plans/2026-01-01-${name}.md`;
const [A, B, C] = ["one", "two", "three"].map(spec);

const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const PASS = report({ verdict: "pass", findings: [] });
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 3 }, { status: "ready", at: 5 }];
const GOOD = { implement1: worker(DONE), review1: worker(PASS), implement2: worker(DONE), review2: worker(PASS), final_review: worker(PASS) };
const task = (meta = {}) => ({
  subject: "T1",
  description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"], ...meta })}\n\`\`\``,
});
const GATED = task({ userGate: true }); // a spec of this task parks before its first job
const OPEN = task();

// o.specs: {one: GATED, two: OPEN, ...}; o.config: the text of engine.json (none: the defaults); o.t0: the clock's start.
function mk(t, o = {}) {
  const env = tmpEnv();
  delete process.env.TC_HOLD_GRACE_MIN; // the default grace, not the helper's 0
  if (o.desk) homeChannel(PROJECT);
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "egr-"));
  for (const d of ["plans", "specs"]) fs.mkdirSync(path.join(wt, "docs/superpowers", d), { recursive: true });
  if (o.config) fs.writeFileSync(path.join(wt, "docs/superpowers/engine.json"), o.config);
  const specs = o.specs || { one: GATED, two: OPEN };
  for (const [n, one] of Object.entries(specs)) {
    fs.writeFileSync(path.join(wt, `${plan(n)}.tasks.json`), JSON.stringify({ tasks: [one].flat().map((x, i) => ({ ...x, subject: `T${i + 1}` })) }));
    fs.writeFileSync(path.join(wt, spec(n)), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  }
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: o.t0 || Date.UTC(2026, 0, 1, 20, 0, 0) / 1000 };
  const start = () => core.start({
    project: PROJECT, repo: wt, backend: fake.createBackend({ script: { ...GOOD, ...o.script }, now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
    integrate: o.integrate || (async (s) => ({ outcome: `kept ${s.branch}` })), revert: async () => {}, finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
    desk: !!o.desk, deskModel: { call: () => ({ error: "no model in this test" }) }, deskLead: { occupied: () => ({ busy: true }) },
  });
  const h = {
    wt, clock, eng: start(),
    restart() { h.eng.stop(); h.eng = start(); },
    async step(k = 1) { for (let i = 0; i < k; i++) { clock.t += 5; await queue.step(h.eng, PROJECT); } assert.equal(h.eng.halted, null); },
    async pass(minutes) { clock.t += minutes * 60; await h.step(); },
    async until(pred, what, max = 400) {
      for (let i = 0; i < max; i++) { if (pred()) return; await h.step(); }
      assert.fail(`not reached after ${max} ticks: ${what}`);
    },
    spec: (id) => h.eng.db.prepare("SELECT * FROM specs WHERE id=?").get(id),
    of: (kind, id) => h.eng.db.prepare("SELECT * FROM events WHERE kind=? AND spec=? ORDER BY seq").all(kind, id).map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    signal: (id, answer = "approve") => assert.deepEqual(inbox.signal(h.eng.db, id, answer, undefined, clock.t), { rc: 0 }),
    async parkA() { await h.until(() => (h.spec(A) || {}).state === "awaiting_you", "A parked"); },
  };
  for (const n of Object.keys(specs)) {
    queue.enqueue(h.eng.db, spec(n), { runner: "engine", integration: "keep", push: 0, batch: "b1", worktree: wt, branch: `spec-${n}`, plan: plan(n) }, clock.t);
  }
  t.after(() => { h.eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return h;
}

// Mutation: drop `|| graceHolder(db, but)` from queue.atTurn -> B starts while A waits.
test("a parked spec keeps the turn: nothing else starts, and an answer within the grace resumes it at once", async (t) => {
  const h = mk(t);
  await h.parkA();
  await h.step(3);
  await h.pass(29);
  assert.equal(h.spec(B).state, "queued");
  assert.equal(queue.holder(h.eng.db).id, A);
  h.signal(A);
  await h.step();
  assert.equal(h.spec(A).state, "running");
  assert.equal(h.of("answer_held", A).length, 0, "applied, not held");
  await h.until(() => (h.spec(B) || {}).state === "done", "B done");
  assert.ok(h.of("spec_done", A)[0].seq < h.of("spec_started", B)[0].seq, "no switch");
  assert.equal(h.of("grace_ended", A).length, 0);
});

// Mutation: drop the graceTick() call -> B stays queued past the grace.
test("the grace ends: the queue moves on, and a later answer is an answered park", async (t) => {
  const h = mk(t);
  await h.parkA();
  await h.pass(30);
  assert.equal(h.of("grace_ended", A).length, 1);
  assert.equal(h.spec(B).state, "running");
  h.signal(A);
  await h.until(() => (h.spec(A) || {}).state === "done" && h.spec(B).state === "done", "both done");
  assert.equal(h.of("grace_ended", A).length, 1, "said once");
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

test("hold_grace_min 0 in engine.json is the old behaviour: the next spec starts at once", async (t) => {
  const h = mk(t, { config: '{"hold_grace_min": 0}' });
  await h.parkA();
  await h.step(2);
  assert.equal(h.spec(B).state, "running");
});

test("a pause does not stop the grace clock", async (t) => {
  const h = mk(t);
  await h.parkA();
  inbox.insert(h.eng.db, { source: "user", source_id: "pause:1", kind: "pause", payload: {} }, h.clock.t);
  await h.step(2);
  await h.pass(31);
  assert.equal(h.of("grace_ended", A).length, 1, "ended under the pause");
  assert.equal(h.spec(B).state, "queued", "the pause holds B");
  inbox.insert(h.eng.db, { source: "user", source_id: "resume:1", kind: "resume", payload: {} }, h.clock.t);
  await h.step(2);
  assert.equal(h.spec(B).state, "running");
});

test("the deadline survives an engine restart", async (t) => {
  const h = mk(t);
  await h.parkA();
  await h.pass(10);
  h.restart();
  await h.step(3);
  assert.equal(h.spec(B).state, "queued");
  await h.pass(20);
  assert.equal(h.spec(B).state, "running");
});

// Mutation: drop the undrained-signal check in graceTick -> B starts before A's answer is applied.
test("an answer waiting in the inbox when the grace has passed still resumes the spec, with no switch", async (t) => {
  const h = mk(t);
  await h.parkA();
  h.signal(A);
  await h.pass(31);
  assert.equal(h.spec(A).state, "running");
  assert.equal(h.spec(B).state, "queued");
  assert.equal(h.of("answer_held", A).length, 0);
});

// Mutation: drop the graceOf() bypass in core.turnFreeFor -> B's answer is held behind A's older one.
test("an older held answer of another spec does not take the turn during the grace", async (t) => {
  const h = mk(t, { specs: { one: GATED, two: GATED, three: OPEN } });
  await h.parkA();
  await h.pass(30);
  await h.until(() => h.spec(B).state === "awaiting_you", "B parked");
  h.signal(A);
  await h.step(2);
  assert.match(h.of("answer_held", A)[0].detail.text, new RegExp(`resumes after ${B}$`));
  assert.equal(h.spec(C).state, "queued");
  h.signal(B);
  await h.step();
  assert.equal(h.spec(B).state, "running");
  assert.equal(h.of("answer_held", B).length, 0);
});

test("a drop ends the grace at once", async (t) => {
  const h = mk(t);
  await h.parkA();
  assert.equal(queue.drop(h.eng.db, A, "failed — dropped", h.clock.t).rc, 0);
  await h.step(3);
  assert.notEqual(h.spec(B).state, "queued");
  assert.equal(h.of("grace_ended", A).length, 0);
});

// Mutation: drop the `step === "core:integrate"` and state checks in graceRows -> B waits 30 min behind a merge question.
test("a park at the integrate step keeps no turn", async (t) => {
  const parked = async (s) => (s.id === A ? { outcome: "parked", question: "tests red before the merge", options: "approve|fail", recommendation: { option: "fail", why: "the tests are red", confidence: "high" } } : { outcome: `kept ${s.branch}` });
  const h = mk(t, { specs: { one: OPEN, two: OPEN }, integrate: parked });
  await h.parkA();
  await h.step(2);
  assert.equal(queue.graceOf(h.eng.db, h.spec(A)), null);
  assert.notEqual(h.spec(B).state, "queued");
});

// A worker stops at a permission prompt for longer than the park delay (600 s), then goes on by itself
test("a permission prompt parks with a grace too, and the prompt answered in the window resumes with no switch", async (t) => {
  const prompted = [{ status: "busy", at: 4 }, { status: "needs-you", at: 8 }, { status: "busy", at: 708 }, { report: DONE, at: 760 }, { status: "ready", at: 780 }];
  const h = mk(t, { specs: { one: OPEN, two: OPEN }, script: { implement1: prompted } });
  await h.parkA();
  await h.step();
  assert.equal(h.spec(B).state, "queued");
  await h.until(() => h.spec(A).state === "running", "A goes on");
  assert.equal(h.spec(B).state, "queued");
  await h.until(() => (h.spec(B) || {}).state !== "queued", "B's turn");
  assert.equal(h.spec(A).state, "done");
});

// Mutation: keep the first park's deadline (skip the row when one exists) -> B starts 20 minutes after the second park.
test("each park starts its own grace", async (t) => {
  const h = mk(t, { specs: { one: [GATED, GATED], two: OPEN } });
  await h.parkA();
  await h.pass(20);
  h.signal(A);
  await h.until(() => h.of("awaiting_you", A).length === 2, "A parked again");
  await h.pass(20);
  assert.equal(h.spec(B).state, "queued");
  await h.pass(10);
  assert.equal(h.spec(B).state, "running");
});

// An approval hold, as the hook writes it: the park of a held call has a grace like a question has.
test("an approval hold parks with a grace, and its approval resumes the spec with no switch", async (t) => {
  const h = mk(t, { specs: { one: OPEN, two: OPEN }, script: { implement1: [{ status: "busy", at: 1 }] } });
  await h.until(() => h.eng.db.prepare("SELECT 1 FROM jobs WHERE spec=? AND state='running'").get(A), "A's job running");
  const job = h.eng.db.prepare("SELECT * FROM jobs WHERE spec=? AND state='running'").get(A);
  inbox.insert(h.eng.db, { source: "approval", source_id: "hold-1", spec: A, job: job.id, kind: "hold",
    payload: { hold_id: "hold-1", tool: "Write", input: { file_path: "/elsewhere/x", content: "x" }, call_hash: "0".repeat(64), rule: "write_outside", path: "/elsewhere/x" } }, h.clock.t);
  await h.step(2);
  assert.equal(h.spec(A).state, "awaiting_you");
  assert.ok(queue.graceOf(h.eng.db, h.spec(A)));
  assert.equal(h.spec(B).state, "queued");
  h.signal(A);
  await h.step();
  assert.equal(h.spec(A).state, "running");
  assert.equal(h.spec(B).state, "queued");
});
````

In `engine/test/engine_helpers.js` (edit 1 of 2), replace:

````js
TC_IMPROVE_TICK: process.env.TC_IMPROVE_TICK,
    TC_CLAUDE_JSON
````

with:

````js
TC_IMPROVE_TICK: process.env.TC_IMPROVE_TICK,
    TC_HOLD_GRACE_MIN: process.env.TC_HOLD_GRACE_MIN, TC_CLAUDE_JSON
````

In `engine/test/engine_helpers.js` (edit 2 of 2), replace:

````js
  process.env.TC_IMPROVE_TICK = "0";
````

with:

````js
  process.env.TC_IMPROVE_TICK = "0";
  // No hold grace (engine-hold-grace-wait): a parked spec frees the turn at once. engine_grace.test.js turns it on.
  process.env.TC_HOLD_GRACE_MIN = "0";
````

- [ ] **Step 2: Run the Verify command and see it fail**

Expected: the new tests fail: the next spec starts at once, and no `grace_ended` event exists.

- [ ] **Step 3: Make the change**

In `engine/lib/engine/queue.js` (edit 1 of 2), replace:

````js
// The spec that has the turn, but for the spec id `but`, or null: an integrate-only spec that integrates is skipped.
const atTurn = (db, but) => active(db).find((s) => s.id !== but && !(s.state === "integrating" && integrateOnly(db, s))) || null;
````

with:

````js
// The grace of a parked spec (engine-hold-grace-wait): {wait, until} while `spec` keeps the turn for the open question
// it parked on, else null. The row is `desk_state` `turn_hold:<spec>`, written by the park and ended by the core's tick
// at `until`, so it holds across a restart. An answer, a drop or a forced end ends it at once.
const HOLD_KEY = "turn_hold:";
function graceOf(db, spec) {
  if (!spec || spec.state !== "awaiting_you" || spec.outcome !== null || dropPending(db, spec.id)) return null;
  const r = db.prepare("SELECT value FROM desk_state WHERE key=?").get(HOLD_KEY + spec.id);
  if (!r || !r.value) return null;
  const v = JSON.parse(r.value);
  const w = inbox.openWaitFor(db, spec.id);
  return w && w.id === v.wait ? v : null;
}
// The text `engine status`, the desk's status reply and a question card use: the minutes left, never below 1.
const graceText = (g, now) => `holding the queue: moves on in ${Math.max(1, Math.ceil((g.until - now) / 60))} min`;
// The parked spec that keeps the turn for its grace, but for the spec id `but`, or null.
const graceHolder = (db, but) => db.prepare("SELECT * FROM specs WHERE state='awaiting_you' ORDER BY position, created_at").all()
  .find((s) => s.id !== but && graceOf(db, s)) || null;
// The spec that has the turn, but for the spec id `but`, or null: an integrate-only spec that integrates is skipped,
// and with none at work a parked spec in its grace has it.
const atTurn = (db, but) => active(db).find((s) => s.id !== but && !(s.state === "integrating" && integrateOnly(db, s))) || graceHolder(db, but);
````

In `engine/lib/engine/queue.js` (edit 2 of 2), replace:

````js
setIntegrationRefusal, integrateOnly, active, atTurn,
````

with:

````js
setIntegrationRefusal, integrateOnly, active, atTurn, HOLD_KEY, graceOf, graceText,
````

In `engine/lib/engine/core.js` (edit 1 of 5), replace:

````js
    const wait = { id: `${spec.id}@${t}#${n + 1}`, spec: spec.id, step, question, options,
      asked_at: t, answered_at: null, answer: null, note: null, kind, recommendation: JSON.stringify(rec) };
````

with:

````js
    const wait = { id: `${spec.id}@${t}#${n + 1}`, spec: spec.id, step, question, options,
      asked_at: t, answered_at: null, answer: null, note: null, kind, recommendation: JSON.stringify(rec) };
    const grace = graceRows(spec, wait, step, t);
````

In `engine/lib/engine/core.js` (edit 2 of 5), replace:

````js
    emit("awaiting_you", { spec: spec.id, rows: [["waits", wait], ["specs", { ...spec, state: "awaiting_you", updated_at: t }]],
      question, step,
````

with:

````js
    emit("awaiting_you", { spec: spec.id, rows: [["waits", wait], ["specs", { ...spec, state: "awaiting_you", updated_at: t }], ...grace],
      question, step,
````

In `engine/lib/engine/core.js` (edit 3 of 5), replace:

````js
  // ---- jobs ----
````

with:

````js
  // The turn a running spec keeps while it waits on the user (engine-hold-grace-wait): the row that says until when.
  // None for a lead-run spec, for a park that needs no turn (the merge and its revert), for a spec that was not at the
  // turn, or with the grace set to 0.
  function graceRows(spec, wait, step, t) {
    const min = graceMin();
    if (!(min > 0) || spec.runner === "lead" || spec.state !== "running" || step === "core:revert" || step === "core:integrate"
      || db.prepare("SELECT 1 FROM steps WHERE spec=? AND kind='pr_watch' LIMIT 1").get(spec.id) || queue.atTurn(db, spec.id)) return [];
    return [["desk_state", { key: queue.HOLD_KEY + spec.id, value: JSON.stringify({ wait: wait.id, until: t + min * 60 }), updated_at: t }]];
  }
  // TC_HOLD_GRACE_MIN outranks engine.json: the tests set it to 0 (engine_helpers.tmpEnv).
  function graceMin() {
    const v = process.env.TC_HOLD_GRACE_MIN;
    return v === undefined || v === "" ? config.hold_grace_min || 0 : Number(v) || 0;
  }
  // A grace past its end: the row goes, and startQueued moves on in this same tick. Wall-clock, pause or not. A signal
  // not drained yet (the engine was down) is applied first, so an answer given in time resumes its spec.
  function graceTick() {
    const t = now();
    for (const r of all("SELECT key, value FROM desk_state WHERE key LIKE 'turn_hold:%' AND value IS NOT NULL")) {
      const id = r.key.slice(queue.HOLD_KEY.length);
      const spec = get("specs", id);
      const g = queue.graceOf(db, spec);
      if (!g || g.until > t || db.prepare("SELECT 1 FROM inbox WHERE state='new' AND spec=? AND kind='signal' LIMIT 1").get(id)) continue;
      emit("grace_ended", { spec: id, rows: [["desk_state", { key: r.key, value: null, updated_at: t }]], wait: g.wait,
        text: `${id} still awaits you: the queue moves on` });
    }
  }

  // ---- jobs ----
````

In `engine/lib/engine/core.js` (edit 4 of 5), replace:

````js
  // Whether a parked spec may go on now: no other spec holds the turn and no other answered spec is ahead of it.
  const turnFreeFor = (specId) => !holder(specId) && !heldSpecs().some((h) => h.spec.id !== specId);
````

with:

````js
  // Whether a parked spec may go on now: no other spec holds the turn and no other answered spec is ahead of it. A spec
  // in its grace has kept the turn, so no answer of another is ahead of it.
  const turnFreeFor = (specId) => !holder(specId)
    && (!!queue.graceOf(db, get("specs", specId)) || !heldSpecs().some((h) => h.spec.id !== specId));
````

In `engine/lib/engine/core.js` (edit 5 of 5), replace:

````js
        pauseTick();
        startQueued();
````

with:

````js
        pauseTick();
        graceTick();
        startQueued();
````

- [ ] **Step 4: Run the Verify command**

Expected: `# fail 0`.

- [ ] **Step 5: Commit**

````bash
git add engine/test/engine_grace.test.js engine/lib/engine/queue.js engine/lib/engine/core.js engine/test/engine_helpers.js
git commit -m "feat(engine): wait on a hold before switching specs" -- engine/test/engine_grace.test.js engine/lib/engine/queue.js engine/lib/engine/core.js engine/test/engine_helpers.js
````

---

### Task 4: engine status says how long a spec holds

**Goal:** `engine status`, `status --waiting` and the desk's status reply say `holding the queue: moves on in N min` for a spec in its grace.

**Files:**
- Modify: `engine/lib/engine/cli.js`
- Modify: `engine/lib/desk/actions.js`
- Modify: `engine/test/engine_grace.test.js`

**Acceptance Criteria:**
- [ ] `engine status` shows `awaiting_you, holding the queue: moves on in N min` for the spec in its grace and for no other line.
- [ ] `status --waiting` has an indented `holding the queue: moves on in N min` line under that wait.
- [ ] The desk's `status` reply carries the same text; after the answer none of them does.

**Verify:** `cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_grace.test.js test/engine_status_answered.test.js test/desk_cli.test.js test/engine_cli.test.js test/engine_stop.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests**

Append to the end of `engine/test/engine_grace.test.js`:

````js

const cli = require("../lib/engine/cli");
const actions = require("../lib/desk/actions");

async function statusOf(h, ...args) {
  const out = [];
  assert.equal(await cli.main(["status", ...args, "--project", PROJECT], { out: (s) => out.push(s), err: (s) => out.push(s), cwd: h.wt }), 0, out.join("\n"));
  return out;
}

test("engine status, --waiting and the desk's status say the spec holds the queue and for how long", async (t) => {
  const h = mk(t, { t0: Math.floor(Date.now() / 1000) });
  await h.parkA();
  const line = /holding the queue: moves on in (29|30|31) min/; // the clock is the ticks, the CLI reads real time
  const list = await statusOf(h);
  assert.match(list.find((l) => l.startsWith(A)), line);
  assert.doesNotMatch(list.find((l) => l.startsWith(B)), line);
  assert.match((await statusOf(h, "--waiting")).join("\n"), line);
  assert.match(actions.readText(h.eng.db, "status", {}, h.clock.t, {}), line);
  h.signal(A);
  await h.step();
  assert.doesNotMatch((await statusOf(h)).join("\n"), /holding the queue/);
});
````

- [ ] **Step 2: Run the Verify command and see it fail**

Expected: the status test fails: the line reads `awaiting_you` alone.

- [ ] **Step 3: Make the change**

In `engine/lib/engine/cli.js` (edit 1 of 2), replace:

````js
// The state `engine status` prints: a parked spec with a held answer reads as answered.
function shownState(d, s) {
  const w = heldAnswer(d, s);
  return w ? `answered (${w.answer})${waitsFor(d)}` : s.state;
}
````

with:

````js
// `holding the queue: moves on in N min` for a parked spec in its grace (engine-hold-grace-wait), else "".
function graceLine(d, s) {
  const g = queue.graceOf(d, s);
  return g ? queue.graceText(g, Date.now() / 1000) : "";
}

// The state `engine status` prints: a parked spec with a held answer reads as answered, one in its grace says how long.
function shownState(d, s) {
  const w = heldAnswer(d, s);
  if (w) return `answered (${w.answer})${waitsFor(d)}`;
  const g = graceLine(d, s);
  return g ? `${s.state}, ${g}` : s.state;
}
````

In `engine/lib/engine/cli.js` (edit 2 of 2), replace:

````js
        io.out(`  asked at: ${iso(w.asked_at)}`);
        io.out(`  answer:   tmux-ctl
````

with:

````js
        io.out(`  asked at: ${iso(w.asked_at)}`);
        const g = graceLine(d, d.prepare("SELECT * FROM specs WHERE id=?").get(w.spec));
        if (g) io.out(`  ${g}`);
        io.out(`  answer:   tmux-ctl
````

In `engine/lib/desk/actions.js` (edit 1 of 1), replace:

````js
  const line = (s) => `${slug(s.id)}  ${s.state}  ${clip(String(s.outcome || "-"))}`;
````

with:

````js
  const held = (s) => { const g = queue.graceOf(db, s); return g ? `, ${queue.graceText(g, now)}` : ""; };
  const line = (s) => `${slug(s.id)}  ${s.state}${held(s)}  ${clip(String(s.outcome || "-"))}`;
````

- [ ] **Step 4: Run the Verify command**

Expected: `# fail 0`.

- [ ] **Step 5: Commit**

````bash
git add engine/lib/engine/cli.js engine/lib/desk/actions.js engine/test/engine_grace.test.js
git commit -m "feat(engine): status shows the hold grace" -- engine/lib/engine/cli.js engine/lib/desk/actions.js engine/test/engine_grace.test.js
````

---

### Task 5: The question card shows the minutes left

**Goal:** The desk's question card of a spec in its grace ends with `Waiting on you, holding the queue: moves on in N min.`

**Files:**
- Modify: `engine/lib/desk/cards.js`
- Modify: `engine/lib/desk/index.js`
- Modify: `engine/test/engine_grace.test.js`

**Acceptance Criteria:**
- [ ] The card of a wait whose spec is in its grace ends with that line.
- [ ] A card of any other wait is unchanged.

**Verify:** `cd engine && node --test --test-reporter=tap --test-timeout=540000 test/engine_grace.test.js test/desk_hold.test.js test/desk_hold_answered.test.js test/desk_core.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests**

Append to the end of `engine/test/engine_grace.test.js`:

````js

const paths = require("../lib/engine/paths");

// Mutation: post the card without the grace argument -> no line.
test("the question card says how long the queue waits", async (t) => {
  const h = mk(t, { desk: true });
  await h.parkA();
  await h.step(2);
  const cards = fs.readFileSync(paths.feedPath(PROJECT), "utf8").trim().split("\n").map((l) => JSON.parse(l))
    .filter((l) => l.kind === "card" && l.card.type === "question").map((l) => l.card);
  assert.equal(cards.length, 1);
  assert.match(cards[0].text, /\nWaiting on you, holding the queue: moves on in 30 min\.$/);
});
````

- [ ] **Step 2: Run the Verify command and see it fail**

Expected: the card test fails: the card has no such line.

- [ ] **Step 3: Make the change**

In `engine/lib/desk/cards.js` (edit 1 of 2), replace:

````js
// (actions.holdTag); typed text and option buttons never answer it. Without a tag it has no buttons.
function question(id, wait, holdTag) {
````

with:

````js
// (actions.holdTag); typed text and option buttons never answer it. Without a tag it has no buttons. `grace` is the line
// of a spec that holds the queue for this wait (engine-hold-grace-wait), or nothing.
function question(id, wait, holdTag, grace) {
````

In `engine/lib/desk/cards.js` (edit 2 of 2), replace:

````js
  const buttons = hold ? (holdTag ?
````

with:

````js
  if (grace) lines.push(grace);
  const buttons = hold ? (holdTag ?
````

In `engine/lib/desk/index.js` (edit 1 of 1), replace:

````js
    dctx.atomic(() => post(dctx, "question", (id) => cards.question(id, w, hash && hash.slice(0, 12)),
````

with:

````js
    const g = queue.graceOf(db, db.prepare("SELECT * FROM specs WHERE id=?").get(w.spec));
    const grace = g && g.wait === w.id ? `Waiting on you, ${queue.graceText(g, dctx.now())}.` : null;
    dctx.atomic(() => post(dctx, "question", (id) => cards.question(id, w, hash && hash.slice(0, 12), grace),
````

- [ ] **Step 4: Run the Verify command**

Expected: `# fail 0`.

- [ ] **Step 5: Commit**

````bash
git add engine/lib/desk/cards.js engine/lib/desk/index.js engine/test/engine_grace.test.js
git commit -m "feat(desk): question card shows the hold grace" -- engine/lib/desk/cards.js engine/lib/desk/index.js engine/test/engine_grace.test.js
````

---

### Task 6: ARCHITECTURE describes the hold grace

**Goal:** docs/ARCHITECTURE.md describes the grace and lists `hold_grace_min`.

**Files:**
- Modify: `docs/ARCHITECTURE.md`

**Acceptance Criteria:**
- [ ] The turn paragraph no longer says a parked spec never stops the queue; it states the grace, its default 30, 0 as off, and what gets none.
- [ ] `hold_grace_min` is listed with the engine.json keys.

**Verify:** `test "$(grep -c hold_grace_min docs/ARCHITECTURE.md)" -ge 2 && ! grep -q "does not stop the queue" docs/ARCHITECTURE.md` → exit 0

**Steps:**

- [ ] **Step 1: Make the change**

In `docs/ARCHITECTURE.md` (edit 1 of 2), replace:

````markdown
  `pr_watch_timeout_min`, `retry` overrides); this repo's `test`
````

with:

````markdown
  `pr_watch_timeout_min`, `hold_grace_min`, `retry` overrides); this repo's `test`
````

In `docs/ARCHITECTURE.md` (edit 2 of 2), replace:

````markdown
A spec the engine parks (`awaiting_you`) does not stop the queue. A spec still parked
````

with:

````markdown
A spec the engine parks (`awaiting_you`) while it held the turn keeps it for a
  grace of `hold_grace_min` minutes (engine.json, default 30, 0 turns it off): no other spec starts and no other held
  answer is applied, an answer resumes it at once, and `engine status`, the desk's status and the question card say how
  long is left. The deadline is stored (`desk_state` `turn_hold:<spec>`), runs on the wall clock (a pause does not stop
  it) and ends as a `grace_ended` event; then the queue moves on. A park at the merge or its revert, and a lead-run spec,
  get no grace. A spec still parked
````

- [ ] **Step 2: Run the Verify command**

Expected: exit 0.

- [ ] **Step 3: Commit**

````bash
git add docs/ARCHITECTURE.md
git commit -m "docs(engine): the hold grace" -- docs/ARCHITECTURE.md
````

---

## Post-merge, lead-side

Not engine tasks. No task edits a protected path, so the run raises no approval hold.

- The running engine keeps the code it started with: after the merge reaches the main checkout, restart it between specs (`tmux-ctl engine status` first).
- At the next park of a running spec, check read-only that `tmux-ctl engine status` shows `holding the queue: moves on in N min` for it and that no other spec started. This is the check against the project's real engine database.
