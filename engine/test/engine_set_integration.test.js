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

// The lead integrates its own spec from its task's metadata, not from the specs row, so the command says so.
// Mutation: drop the runner check in cmdSetIntegration -> no second line (the engine-run tests above catch the opposite).
test("a queued lead-run spec: a second line says to set the task's metadata.queue too", async (t) => {
  const h = mk(t);
  await h.queued();
  const L2 = "docs/superpowers/specs/2026-01-04-lead2-design.md";
  queue.enqueue(h.eng.db, L2, { runner: "lead", integration: "merge", push: 0, batch: "b1", worktree: null, branch: null, plan: null }, h.clock.t);
  await h.step();
  assert.equal(h.spec(L2).state, "queued");
  assert.deepEqual(await run(h, [L2, "mr"]), { rc: 0, err: "", out: SENT(L2, "mr with push")
    + `${L2} is lead-run: the lead integrates from its task's metadata.queue, not from the engine; set "integration": "mr" and "push": true there too\n` });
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
