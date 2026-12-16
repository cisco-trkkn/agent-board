# engine set-integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `tmux-ctl engine set-integration <spec> merge|mr|keep [--push] [--project P]` changes a queued spec's integration and push through the inbox, the core and one `integration_set` event, so the queue position is kept and `engine rebuild` still replays.

**Architecture:** As `engine drop`: the CLI checks the value against engine.json `integrations` and writes one inbox row through `queue.setIntegration` (refused unless the spec is `queued`); the core's `onSetIntegration` asks the same refusal again at drain time and emits `integration_set` carrying the new `specs` row, or drops the row with a `set_integration_refused` event.

**Tech Stack:** node (node:test, node:sqlite), the engine's in-process core with the fake backend.

**Spec:** `docs/superpowers/specs/2026-12-11-engine-set-integration-design.md`

**How this plan is run:** engine (integration mr with push), tasks in array order. No task edits `engine/lib/engine/hold.js`, `claude/worker.md` or anything in `docs/superpowers/improve/protected.txt` (the engine-queue skill is protected, so no skill text changes here). After the merge the lead restarts a running engine (it keeps the code it started with) before using the new subcommand.

**Planner's notes:**

1. The plan's code was run once by the planner on `main` at the manifest's base: all 9 new tests pass, and `engine_set_integration`, `engine_cli`, `engine_stop` and `engine_drop` together gave `# tests 97 / # pass 97 / # fail 0` (about 100 s). Every mutation named next to a test was run and made that test fail.
2. `set-integration` goes into `SUBS` right after `drop` (next to `cmdDrop`), not right before `stop`: the spec's "before `stop`" and its claim that `engine_stop.test.js:246` still ends `|note|stop>` only hold together that way (placed immediately before `stop`, the line would end `|set-integration|stop>`). So `engine_stop.test.js` is unchanged and `engine_cli.test.js:90` gains `|set-integration` after `|drop`.
3. An unknown spec exits 2 (the spec's test 4), not 1 as `engine drop` does; a spec in any state but `queued` exits 1.
4. The policy check reads engine.json from the main checkout of the cwd's repo, as `cmdEnqueue` does; with no checkout there is no check.

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-11-engine-set-integration-design.md", "base": "b08e972a95cce23fd69f9e5a3df25fd4499724e3",
 "depends_on": [],
 "writes": [
  {"path": "engine/lib/engine/queue.js", "mode": "modify"},
  {"path": "engine/lib/engine/core.js", "mode": "modify"},
  {"path": "engine/lib/engine/cli.js", "mode": "modify"},
  {"path": "engine/test/engine_set_integration.test.js", "mode": "create"},
  {"path": "engine/test/engine_cli.test.js", "mode": "modify"},
  {"path": "bin/tmux-ctl", "mode": "modify"}],
 "reads": ["engine/lib/engine/inbox.js", "engine/lib/engine/policy.js", "engine/lib/engine/rebuild.js", "engine/test/engine_helpers.js",
  "engine/test/engine_drop.test.js", "engine/test/engine_stop.test.js"],
 "produces": ["queue.setIntegration", "queue.setIntegrationRefusal", "integration_set event", "set_integration_refused event", "engine set-integration subcommand"],
 "consumes": [],
 "tests": ["engine/test/engine_set_integration.test.js", "engine/test/engine_cli.test.js", "engine/test/engine_stop.test.js", "engine/test/engine_drop.test.js"]}
```

## Global Constraints

- Only a spec in state `queued` can change. Refusal text, word for word: `<spec> is <state>: only a queued spec can change`; unknown spec: `<spec> is not in the queue`.
- Inbox row: source `user`, kind `set_integration`, payload `{integration, push}`, source id `set_integration:<spec>` for the spec's first row and `set_integration:<spec>#<n+1>` after `n` earlier rows (as `drop`, `queue.js:70-75`).
- The CLI and `queue.js` write only the inbox; the `specs` row changes only through the core's `integration_set` event, which carries the row (`rows: [["specs", {...spec, integration, push, updated_at}]]`), so `rebuild.check` reports no diff.
- Push: `--push` or `mr` gives 1, else 0 (`pushConsent`, `cli.js:195`); no flag never keeps an earlier push.
- Exit codes: 0 sent; 1 spec not queued; 2 usage, bad value, unknown spec, engine.json policy refusal (`integrationRefusal` text).
- `engine/test/engine_stop.test.js:246` (`/\|note\|stop> \.\.\.\n$/`) stays unchanged and green.

**User decisions (already made):** the spec is approved (user, Discord, 2026-12-11). Rejected in the spec: a hand edit of the `specs` row, drop and re-enqueue, allowing `awaiting_you` or `running` specs, a direct DB write from the CLI.

## Review Focus

1. A spec that starts between the command and the drain: the core must refuse the row (Task 1, test "a row left from before the spec started…").
2. Two changes of the same spec in a row: the second must not be swallowed by `INSERT OR IGNORE` on a reused source id (Task 1, "a second change…").
3. `keep` after an earlier `--push`: push must go back to 0, not stick (Task 2, "--push with keep…").
4. A value engine.json forbids: refused before any row is written (Task 2, policy test).
5. `engine rebuild` after a change: the replay check must match the live table (Tasks 1 and 2, `rebuild.check("demo").rc === 0`).

---

### Task 1: queue.setIntegration and the core's onSetIntegration

**Goal:** `queue.setIntegration` writes one `set_integration` inbox row for a queued spec, and the core applies it as one `integration_set` event (or drops it with `set_integration_refused` when the spec is no longer queued).

**Files:**
- Modify: `engine/lib/engine/queue.js` (two functions before the `// Integrate-only (queue-fixes D10)` comment, ~line 77; `module.exports`, last line)
- Modify: `engine/lib/engine/core.js` (`onSetIntegration` before the `// A drained \`approval\` row (spec 13)` comment, ~line 879; one dispatch line after `if (row.kind === "drop") return onDrop(row);`, ~line 922)
- Create: `engine/test/engine_set_integration.test.js`

**Acceptance Criteria:**
- [ ] A queued spec set to `mr` with push 1: after one tick `specs.integration` is `mr`, `push` 1, state still `queued`, one `integration_set` event with `detail.integration` `mr` and `detail.push` 1, and `rebuild.check("demo").rc` is 0.
- [ ] A second change of the same spec gets source id `set_integration:<spec>#2` and is applied.
- [ ] `setIntegration` on a running or done spec returns `{rc: 1, msg: "<spec> is <state>: only a queued spec can change"}`, on an unknown spec `{rc: 2, msg: "<spec> is not in the queue"}`, and writes no row.
- [ ] A `set_integration` row for a running spec is dropped by the core with that reason, one `set_integration_refused` event (`detail.why`), and the spec row unchanged.
- [ ] `engine_drop.test.js` still passes.

**Verify:** `cd engine && node --test --test-timeout=300000 test/engine_set_integration.test.js test/engine_drop.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing test.** Create `engine/test/engine_set_integration.test.js` with exactly this content:

```js
"use strict";
// `engine set-integration <spec> merge|mr|keep [--push]` (spec 2026-12-11-engine-set-integration): changes a queued spec's
// integration and push through the inbox, the core and one event. In-process core + queue.step with an injected clock, the
// fake backend, a scratch git repo and a scratch TC_ENGINE_DIR/TC_STATE. Nothing here opens ~/.local/state/agent-board.
process.env.TC_DESK = "0";
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "AGENT_BOARD_LEAD", "TC_SESSION", "TC_PROJECT"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv, gitRepo } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const queue = require("../lib/engine/queue");
const rebuild = require("../lib/engine/rebuild");

const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const A = "docs/superpowers/specs/2026-01-01-demo-design.md";
const L = "docs/superpowers/specs/2026-01-03-lead-design.md";
const task = { subject: "T1", description: "Do T1.\n\n```json:metadata\n" + JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] }) + "\n```" };

// A lead-run spec L holds the turn, so an engine-run spec A enqueued after it stays `queued`.
function mk(t) {
  const env = tmpEnv();
  const repo = gitRepo();
  const main = repo.dir;
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(main, rel)), { recursive: true });
    fs.writeFileSync(path.join(main, rel), text);
  };
  w(PLAN, `# Demo plan\n\n**Spec:** ${A}\n`);
  w(`${PLAN}.tasks.json`, JSON.stringify({ tasks: [task] }));
  w(A, "# Demo\n");
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: Date.UTC(2026, 0, 1, 20, 0, 0) / 1000 };
  const eng = core.start({
    project: "demo", repo: main, backend: fake.createBackend({ script: {}, now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
    integrate: async () => ({ outcome: "kept spec-demo" }), revert: async () => {}, finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
  });
  const h = {
    main, clock, eng, write: w,
    async step(n = 1) { for (let i = 0; i < n; i++) { clock.t += 5; await queue.step(eng, "demo"); } assert.equal(eng.halted, null); },
    spec: (id) => eng.db.prepare("SELECT * FROM specs WHERE id=?").get(id),
    events: (kind) => eng.db.prepare("SELECT * FROM events WHERE kind=? ORDER BY seq").all(kind).map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    rows: () => eng.db.prepare("SELECT source_id, state, reason FROM inbox WHERE kind='set_integration' ORDER BY id").all().map((r) => ({ ...r })),
    // L running (the turn), A queued with integration keep, push 0
    async queued() {
      queue.enqueue(eng.db, L, { runner: "lead", integration: "keep", push: 0, batch: "b1", worktree: null, branch: null, plan: null }, clock.t);
      await h.step();
      queue.enqueue(eng.db, A, { runner: "engine", integration: "keep", push: 0, batch: "b1", worktree: main, branch: "main", plan: PLAN }, clock.t);
      await h.step();
      assert.deepEqual([h.spec(L).state, h.spec(A).state, h.spec(A).integration, h.spec(A).push], ["running", "queued", "keep", 0]);
    },
  };
  t.after(() => { eng.stop(); env.restore(); repo.cleanup(); });
  return h;
}

// ---- queue.js and the core ----------------------------------------------------------------------------------------

test("a queued spec set to mr: after one drain integration is mr, push 1, one integration_set event, and rebuild agrees", async (t) => {
  const h = mk(t);
  await h.queued();
  assert.deepEqual(queue.setIntegration(h.eng.db, A, "mr", 1, h.clock.t), { rc: 0 });
  assert.equal(h.spec(A).integration, "keep", "the command writes only the inbox");
  await h.step();
  assert.deepEqual([h.spec(A).integration, h.spec(A).push, h.spec(A).state], ["mr", 1, "queued"]);
  const ev = h.events("integration_set");
  assert.equal(ev.length, 1);
  assert.deepEqual([ev[0].spec, ev[0].detail.integration, ev[0].detail.push], [A, "mr", 1]);
  assert.equal(rebuild.check("demo").rc, 0);
});

// Mutation: a fixed source id `set_integration:<spec>` (no counter) -> the second row is ignored and A stays merge.
test("a second change of the same spec takes the next source id and is applied too", async (t) => {
  const h = mk(t);
  await h.queued();
  assert.equal(queue.setIntegration(h.eng.db, A, "merge", 0, h.clock.t).rc, 0);
  await h.step();
  assert.equal(queue.setIntegration(h.eng.db, A, "mr", 1, h.clock.t).rc, 0);
  await h.step();
  assert.deepEqual([h.spec(A).integration, h.spec(A).push], ["mr", 1]);
  assert.deepEqual(h.rows().map((r) => r.source_id), [`set_integration:${A}`, `set_integration:${A}#2`]);
  assert.equal(h.events("integration_set").length, 2);
});

// Mutation: setIntegrationRefusal returns null for every known spec -> rc 0 and a row for L.
test("setIntegration refuses a running or done spec (1) and an unknown one (2), and writes no row", async (t) => {
  const h = mk(t);
  await h.queued();
  assert.deepEqual(queue.setIntegration(h.eng.db, L, "mr", 1, h.clock.t), { rc: 1, msg: `${L} is running: only a queued spec can change` });
  assert.deepEqual(queue.setIntegration(h.eng.db, "docs/nope.md", "mr", 1, h.clock.t), { rc: 2, msg: "docs/nope.md is not in the queue" });
  assert.equal(queue.done(h.eng.db, L, "merged abc1234", h.clock.t).rc, 0);
  await h.step();
  assert.equal(h.spec(L).state, "done");
  assert.deepEqual(queue.setIntegration(h.eng.db, L, "mr", 1, h.clock.t), { rc: 1, msg: `${L} is done: only a queued spec can change` });
  assert.deepEqual(h.rows(), []);
});

// Mutation: onSetIntegration skips its own refusal check -> L's integration becomes mr.
test("a row left from before the spec started is dropped by the core with the reason and a set_integration_refused event", async (t) => {
  const h = mk(t);
  await h.queued();
  inbox.insert(h.eng.db, { source: "user", source_id: `set_integration:${L}`, spec: L, kind: "set_integration", payload: { integration: "mr", push: 1 } }, h.clock.t);
  await h.step();
  assert.deepEqual([h.spec(L).integration, h.spec(L).push], ["keep", 0]);
  assert.deepEqual(h.rows(), [{ source_id: `set_integration:${L}`, state: "dropped", reason: `${L} is running: only a queued spec can change` }]);
  const ev = h.events("set_integration_refused");
  assert.equal(ev.length, 1);
  assert.equal(ev[0].detail.why, `${L} is running: only a queued spec can change`);
  assert.equal(h.events("integration_set").length, 0);
  assert.equal(rebuild.check("demo").rc, 0);
});
```

- [ ] **Step 2: Run it to see it fail.**

Run: `cd engine && node --test test/engine_set_integration.test.js`
Expected: `# fail 4`: three with `queue.setIntegration is not a function`, the fourth because the core drops the row with reason `unknown user row kind set_integration`.

- [ ] **Step 3: Add the refusal and the writer to `engine/lib/engine/queue.js`.** Insert immediately before the line `// Integrate-only (queue-fixes D10): all the spec has left is its tests and merge. …`:

```js
// Why `engine set-integration` may not change the spec, or null when it may: only a queued spec has not used its
// integration yet. The command and the core's drain ask the same question.
function setIntegrationRefusal(db, spec) {
  const s = db.prepare("SELECT state FROM specs WHERE id=?").get(spec);
  if (!s) return `${spec} is not in the queue`;
  return s.state === "queued" ? null : `${spec} is ${s.state}: only a queued spec can change`;
}

// `engine set-integration`: as `drop`, returns the exit code and message and writes only the inbox. An unknown spec is a
// usage error (2), a started one a refusal (1). Each row takes the next source id, so a refused or applied one does not
// swallow the next.
function setIntegration(db, spec, integration, push, now) {
  if (!db.prepare("SELECT 1 FROM specs WHERE id=?").get(spec)) return { rc: 2, msg: `${spec} is not in the queue` };
  const why = setIntegrationRefusal(db, spec);
  if (why) return { rc: 1, msg: why };
  const n = db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE spec=? AND source='user' AND kind='set_integration'").get(spec).n;
  inbox.insert(db, { source: "user", source_id: n ? `set_integration:${spec}#${n + 1}` : `set_integration:${spec}`, spec, kind: "set_integration",
    payload: { integration, push } }, now);
  return { rc: 0 };
}

```

In the `module.exports = { … }` line, insert `setIntegration, setIntegrationRefusal, ` right after `dropPending, `.

- [ ] **Step 4: Add the handler to `engine/lib/engine/core.js`.** Insert immediately before the line `  // A drained \`approval\` row (spec 13): the hook denied a stop-class call …` (inside `start`, after `onDrop`):

```js
  // `engine set-integration`: the user changes a queued spec's integration and push. The command refused a spec that
  // had started; one may have started since, and its integrate step may already use the old value: refused here too.
  // The event carries the spec row, so `engine rebuild` replays the change.
  function onSetIntegration(row) {
    const why = queue.setIntegrationRefusal(db, row.spec);
    if (why) {
      emit("set_integration_refused", { spec: row.spec, why, text: `set-integration of ${row.spec} refused: ${why}` });
      return { drop: why };
    }
    const spec = get("specs", row.spec);
    const p = parse(row.payload) || {};
    const push = p.push ? 1 : 0;
    emit("integration_set", { spec: spec.id, rows: [["specs", { ...spec, integration: p.integration, push, updated_at: now() }]],
      integration: p.integration, push, text: `${p.integration}${push ? " with push" : ""}` });
    return undefined;
  }

```

In `handler(row)`, after the line `      if (row.kind === "drop") return onDrop(row);` add:

```js
      if (row.kind === "set_integration") return onSetIntegration(row);
```

- [ ] **Step 5: Run the tests to see them pass, then the mutations.**

Run: `cd engine && node --test --test-timeout=300000 test/engine_set_integration.test.js test/engine_drop.test.js`
Expected: `# fail 0`.
Then run each mutation named in a test comment (fixed source id in `setIntegration`; `setIntegrationRefusal` returning null; `const why = null;` in `onSetIntegration`), see the named test fail, and restore the code. Report the three failures.

- [ ] **Step 6: Commit.** End the message with the attribution trailer your harness specifies.

```bash
git add engine/lib/engine/queue.js engine/lib/engine/core.js engine/test/engine_set_integration.test.js
git commit -m "feat(engine): set_integration inbox row and integration_set event" -- engine/lib/engine/queue.js engine/lib/engine/core.js engine/test/engine_set_integration.test.js
```

```json:metadata
{"files": ["engine/lib/engine/queue.js", "engine/lib/engine/core.js", "engine/test/engine_set_integration.test.js"], "verifyCommand": "cd engine && node --test --test-timeout=300000 test/engine_set_integration.test.js test/engine_drop.test.js", "acceptanceCriteria": ["queued spec set to mr with push 1: after one tick integration mr, push 1, still queued, one integration_set event (detail integration mr, push 1), rebuild.check rc 0", "a second change of the same spec gets source id set_integration:<spec>#2 and is applied", "setIntegration on running/done spec returns rc 1 '<spec> is <state>: only a queued spec can change', unknown spec rc 2 '<spec> is not in the queue', no row written", "a set_integration row for a running spec is dropped by the core with that reason, one set_integration_refused event with detail.why, spec row unchanged", "engine_drop.test.js still passes"], "modelTier": "mechanical"}
```

---

### Task 2: the `engine set-integration` subcommand

**Goal:** `engine set-integration <spec> merge|mr|keep [--push] [--project P]` validates its arguments and the engine.json policy, writes the row through `queue.setIntegration`, and prints the sent line; the usage line lists it after `drop`.

**Files:**
- Modify: `engine/lib/engine/cli.js` (header comment line 3; `SUBS` line 29; `cmdSetIntegration` before the `// \`engine stop\`: one inbox row …` comment, ~line 636; dispatch after `case "drop":`, ~line 943)
- Modify: `engine/test/engine_cli.test.js:90` (usage string)
- Modify: `engine/test/engine_set_integration.test.js` (append the command-line tests)

**Acceptance Criteria:**
- [ ] `set-integration <queued spec> mr` exits 0 with out `set-integration of <spec> sent: mr with push; the engine applies it at its next tick` (and, with no engine running, a second line `no engine is running: tmux-ctl engine start applies the change`); after one tick integration `mr`, push 1, `rebuild.check` rc 0.
- [ ] `keep --push` stores push 1; `keep` alone stores push 0.
- [ ] With engine.json `{"integrations": ["mr", "keep"]}`, `merge` exits 2 with `engine: set-integration: integration merge is not allowed in this project (engine.json integrations: mr, keep)` and writes no row.
- [ ] A running or done spec exits 1 with `engine: set-integration: <spec> is <state>: only a queued spec can change`; an unknown spec exits 2 with `… <spec> is not in the queue`; a bad value, a missing or extra argument exits 2 with the usage line; no row in any of these.
- [ ] The engine usage line reads `engine: usage: engine <run|status|events|resume|signal|rebuild|enqueue|start|done|drop|set-integration|schedule|wake|merge-branch|repo|inbox-add|ask|say|note|stop> ...`; `engine_stop.test.js` passes unchanged.

**Verify:** `cd engine && node --test --test-timeout=300000 test/engine_set_integration.test.js test/engine_cli.test.js test/engine_stop.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests.** Append exactly this to the end of `engine/test/engine_set_integration.test.js` (after the last test of Task 1):

```js
// ---- the command line ---------------------------------------------------------------------------------------------

const cli = require("../lib/engine/cli");
const SENT = (spec, what) => `set-integration of ${spec} sent: ${what}; the engine applies it at its next tick\n`;
const USAGE = "engine: set-integration: usage: engine set-integration <spec> merge|mr|keep [--push (implied by mr)] [--project P]\n";
// the real command line, in this process, from the repo's main checkout: {rc, out, err}
async function run(h, args) {
  let out = "";
  let err = "";
  const rc = await cli.main(["set-integration", ...args, "--project", "demo"], { out: (s) => { out += `${s}\n`; }, err: (s) => { err += s; }, cwd: h.main });
  return { rc, out, err };
}

test("set-integration <queued spec> mr: exit 0, the sent line, and after one tick mr with push 1", async (t) => {
  const h = mk(t);
  await h.queued();
  assert.deepEqual(await run(h, [A, "mr"]), { rc: 0, out: SENT(A, "mr with push"), err: "" });
  await h.step();
  assert.deepEqual([h.spec(A).integration, h.spec(A).push], ["mr", 1]);
  assert.equal(rebuild.check("demo").rc, 0);
});

// Mutation: drop the `--push` from pushConsent's argument (push only from mr) -> push stays 0.
test("--push with keep stores push 1; keep without --push stores push 0", async (t) => {
  const h = mk(t);
  await h.queued();
  assert.deepEqual(await run(h, [A, "keep", "--push"]), { rc: 0, out: SENT(A, "keep with push"), err: "" });
  await h.step();
  assert.deepEqual([h.spec(A).integration, h.spec(A).push], ["keep", 1]);
  assert.deepEqual(await run(h, [A, "keep"]), { rc: 0, out: SENT(A, "keep"), err: "" });
  await h.step();
  assert.deepEqual([h.spec(A).integration, h.spec(A).push], ["keep", 0]);
});

// Mutation: remove the integrationRefusal check from cmdSetIntegration -> exit 0 and a row.
test("a value engine.json integrations excludes: exit 2 with the policy text and no inbox row", async (t) => {
  const h = mk(t);
  await h.queued();
  h.write("docs/superpowers/engine.json", JSON.stringify({ integrations: ["mr", "keep"] }));
  assert.deepEqual(await run(h, [A, "merge"]), { rc: 2, out: "",
    err: "engine: set-integration: integration merge is not allowed in this project (engine.json integrations: mr, keep)\n" });
  assert.deepEqual(h.rows(), []);
});

test("a running or done spec: exit 1 with the reason and no inbox row", async (t) => {
  const h = mk(t);
  await h.queued();
  assert.deepEqual(await run(h, [L, "mr"]), { rc: 1, out: "", err: `engine: set-integration: ${L} is running: only a queued spec can change\n` });
  assert.equal(queue.done(h.eng.db, L, "merged abc1234", h.clock.t).rc, 0);
  await h.step();
  assert.deepEqual(await run(h, [L, "mr"]), { rc: 1, out: "", err: `engine: set-integration: ${L} is done: only a queued spec can change\n` });
  assert.deepEqual(h.rows(), []);
});

test("an unknown spec, a bad value, a missing or extra argument and an unknown flag: exit 2 and no row", async (t) => {
  const h = mk(t);
  await h.queued();
  assert.deepEqual(await run(h, ["docs/nope.md", "mr"]), { rc: 2, out: "", err: "engine: set-integration: docs/nope.md is not in the queue\n" });
  for (const args of [[A, "bogus"], [A], [], [A, "mr", "extra"]]) {
    assert.deepEqual(await run(h, args), { rc: 2, out: "", err: USAGE }, args.join(" "));
  }
  assert.deepEqual(await run(h, [A, "mr", "--force"]), { rc: 2, out: "", err: `engine: set-integration: unknown option --force: ${USAGE.slice("engine: set-integration: ".length)}` });
  assert.deepEqual(h.rows(), []);
});
```

In `engine/test/engine_cli.test.js` line 90, change `done|drop|schedule|` to `done|drop|set-integration|schedule|` (nothing else on the line).

- [ ] **Step 2: Run them to see them fail.**

Run: `cd engine && node --test test/engine_set_integration.test.js test/engine_cli.test.js`
Expected: the 5 new command-line tests and the engine_cli usage test fail (the usage line is printed for `set-integration`, exit 2); the 4 Task 1 tests pass.

- [ ] **Step 3: Implement in `engine/lib/engine/cli.js`.**

Header comment, line 3: replace `// enqueue, start, done and drop, and merge-branch (the improve loop's merge entry).` with `// enqueue, start, done, drop and set-integration, and merge-branch (the improve loop's merge entry).`

`SUBS` (line 29): insert `"set-integration", ` right after `"drop", ` (so `… "done", "drop", "set-integration", "schedule", …`). Do not move `"stop"`: it stays last.

Insert immediately before the line `// \`engine stop\`: one inbox row asking the running engine to end its idle queue on purpose. …`:

```js
const SET_INTEGRATION_USAGE = "usage: engine set-integration <spec> merge|mr|keep [--push (implied by mr)] [--project P]";

// Changes a queued spec's integration and push: one inbox row, which the engine drains. engine.json `integrations`
// refuses a value as it does for `engine enqueue`; push is `--push`, or implied by mr, else 0.
function cmdSetIntegration(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length !== 2 || !["merge", "mr", "keep"].includes(p.pos[1])) {
    io.err(`engine: set-integration: ${p.error ? `${p.error}: ` : ""}${SET_INTEGRATION_USAGE}\n`);
    return 2;
  }
  const [spec, integration] = p.pos;
  const top = git(io.cwd, ["rev-parse", "--show-toplevel"]);
  const refusal = top && integrationRefusal(loadConfig(mainRoot(top)), integration); // no checkout: no engine.json to read
  if (refusal) { io.err(`engine: set-integration: ${refusal}\n`); return 2; }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  if (!dbExists(project)) { io.err(`engine: set-integration: ${spec} is not in the queue\n`); return 2; }
  const push = pushConsent({ push: p.flags.push, integration });
  const d = db.open(project);
  try {
    const r = queue.setIntegration(d, spec, integration, push, Date.now() / 1000);
    if (r.rc !== 0) { io.err(`engine: set-integration: ${r.msg}\n`); return r.rc; }
  } finally { d.close(); }
  io.out(`set-integration of ${spec} sent: ${integration}${push ? " with push" : ""}; the engine applies it at its next tick`);
  if (!engineRunning(project)) io.out("no engine is running: tmux-ctl engine start applies the change");
  return 0;
}

```

In `main`'s switch, after `      case "drop": return cmdDrop(rest, io);` add:

```js
      case "set-integration": return cmdSetIntegration(rest, io);
```

- [ ] **Step 4: Run the tests to see them pass, then the mutations.**

Run: `cd engine && node --test --test-timeout=300000 test/engine_set_integration.test.js test/engine_cli.test.js test/engine_stop.test.js`
Expected: `# fail 0`.
Then run each mutation named in a test comment (`pushConsent({ integration })` without the push flag; the `if (refusal) …` line removed), see the named test fail, and restore the code. Report both failures.

- [ ] **Step 5: Commit.** End the message with the attribution trailer your harness specifies.

```bash
git add engine/lib/engine/cli.js engine/test/engine_cli.test.js engine/test/engine_set_integration.test.js
git commit -m "feat(engine): engine set-integration subcommand" -- engine/lib/engine/cli.js engine/test/engine_cli.test.js engine/test/engine_set_integration.test.js
```

```json:metadata
{"files": ["engine/lib/engine/cli.js", "engine/test/engine_cli.test.js", "engine/test/engine_set_integration.test.js"], "verifyCommand": "cd engine && node --test --test-timeout=300000 test/engine_set_integration.test.js test/engine_cli.test.js test/engine_stop.test.js", "acceptanceCriteria": ["set-integration <queued spec> mr exits 0 with 'set-integration of <spec> sent: mr with push; the engine applies it at its next tick'; after one tick integration mr, push 1, rebuild.check rc 0", "keep --push stores push 1; keep alone stores push 0", "engine.json integrations [mr, keep]: merge exits 2 with the integrationRefusal text, no row", "running/done spec exits 1 '<spec> is <state>: only a queued spec can change'; unknown spec exits 2 '<spec> is not in the queue'; bad value, missing or extra argument exit 2 with the usage line; no row", "usage line lists set-integration after drop; engine_stop.test.js passes unchanged"], "modelTier": "mechanical"}
```

---

### Task 3: tmux-ctl help line

**Goal:** the `tmux-ctl` header help (line 91) names `engine set-integration` next to `engine stop`.

**Files:**
- Modify: `bin/tmux-ctl:91`

**Acceptance Criteria:**
- [ ] Line 91 ends `engine stop ends an idle engine on purpose; engine set-integration <spec> merge|mr|keep [--push] changes a queued spec's integration`.
- [ ] `zsh -n bin/tmux-ctl` exits 0.

**Verify:** `zsh -n bin/tmux-ctl && grep -c "engine set-integration <spec> merge|mr|keep \[--push\] changes a queued spec's integration" bin/tmux-ctl` → prints `1`, exit 0

**Steps:**

- [ ] **Step 1: Edit the line.** In `bin/tmux-ctl`, line 91 is
`#   tmux-ctl registry|engine <sub> …       plan manifests, graphs, waves; the PCEE engine (engine/, node); engine stop ends an idle engine on purpose`.
Append to its end (same line): `; engine set-integration <spec> merge|mr|keep [--push] changes a queued spec's integration`. Change nothing else (the `improve` section of this file is protected).

- [ ] **Step 2: Verify.**

Run: `zsh -n bin/tmux-ctl && grep -c "engine set-integration <spec> merge|mr|keep \[--push\] changes a queued spec's integration" bin/tmux-ctl`
Expected: `1`, exit 0.

- [ ] **Step 3: Commit.** End the message with the attribution trailer your harness specifies.

```bash
git commit -m "docs(tmux-ctl): list engine set-integration in the help" -- bin/tmux-ctl
```

```json:metadata
{"files": ["bin/tmux-ctl"], "verifyCommand": "zsh -n bin/tmux-ctl && grep -c \"engine set-integration <spec> merge|mr|keep \\[--push\\] changes a queued spec's integration\" bin/tmux-ctl", "acceptanceCriteria": ["bin/tmux-ctl line 91 ends 'engine stop ends an idle engine on purpose; engine set-integration <spec> merge|mr|keep [--push] changes a queued spec's integration'", "zsh -n bin/tmux-ctl exits 0"], "modelTier": "mechanical"}
```
