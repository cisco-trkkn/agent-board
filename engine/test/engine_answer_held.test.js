"use strict";
// A held answer (engine-keeps-going Task 13): an answer given while another spec holds the turn is confirmed with one
// lead line, can be replaced until it is applied, and a signal bound to a wait that is no longer the spec's is dropped.
// In-process core + queue.step with an injected clock, the fake backend, a scratch git repo and a scratch
// TC_ENGINE_DIR/TC_STATE. Nothing here opens ~/.local/state/agent-board or a tmux server.
process.env.TC_DESK = "0";
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "AGENT_BOARD_LEAD", "TC_SESSION", "TC_PROJECT"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv, gitRepo } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const queue = require("../lib/engine/queue");
const rebuild = require("../lib/engine/rebuild");

const PROJECT = "answer-held-test";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const A = "docs/superpowers/specs/2026-01-01-demo-design.md";
const B = "docs/superpowers/specs/2026-01-02-other-design.md";
const L = "docs/superpowers/specs/2026-01-03-lead-design.md";

const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }];
const PASS = report({ verdict: "pass", findings: [] });
const GREEN = { implement1: worker(report({ status: "done", commits: ["abc1234"], concerns: [] })), review1: worker(PASS), final_review: worker(PASS) };
// a user gate: an engine spec of this plan parks before its first job
const GATED = [{ subject: "T1", description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"], userGate: true })}\n\`\`\`` }];

function mk(t) {
  const env = tmpEnv();
  const repo = gitRepo();
  const wt = repo.dir;
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true });
    fs.writeFileSync(path.join(wt, rel), text);
  };
  w(PLAN, `# Demo plan\n\n**Spec:** ${A}\n`);
  w(`${PLAN}.tasks.json`, JSON.stringify({ tasks: GATED }));
  w(A, "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: Date.UTC(2026, 0, 1, 20, 0, 0) / 1000 };
  const eng = core.start({
    project: PROJECT, repo: wt, backend: fake.createBackend({ script: GREEN, now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
    integrate: async () => ({ outcome: "kept spec-demo" }), revert: async () => {}, finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
  });
  const enqueue = (spec, runner) => queue.enqueue(eng.db, spec, runner === "lead"
    ? { runner, integration: "keep", push: 0, batch: "b1", worktree: null, branch: null, plan: null }
    : { runner, integration: "keep", push: 0, batch: "b1", worktree: wt, branch: "spec-demo", plan: PLAN }, clock.t);
  const h = {
    eng, clock,
    async step(n = 1) { for (let i = 0; i < n; i++) { clock.t += 5; await queue.step(eng, PROJECT); } assert.equal(eng.halted, null); },
    async until(pred, what, max = 400) {
      for (let i = 0; i < max; i++) { if (pred()) return; await h.step(); }
      assert.fail(`not reached after ${max} ticks: ${what}; events: ${h.events().map((e) => e.kind).join(" ")}`);
    },
    // the parked specs in `parked`, and the lead-run spec L holding the turn
    async arrange(parked = [A]) {
      for (const s of parked) enqueue(s, "engine");
      enqueue(L, "lead");
      await h.until(() => h.spec(L) && h.spec(L).state === "running", "the lead-run spec at work");
      for (const s of parked) assert.equal(h.spec(s).state, "awaiting_you");
    },
    // the turn frees: the lead-run spec is done (drained by the next tick)
    free() { assert.equal(queue.done(eng.db, L, "merged abc1234", clock.t).rc, 0); },
    signal: (spec, answer, note) => inbox.signal(eng.db, spec, answer, note, clock.t),
    events: () => eng.db.prepare("SELECT * FROM events ORDER BY seq").all().map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    of: (kind, spec) => h.events().filter((e) => e.kind === kind && (!spec || e.spec === spec)),
    spec: (id) => eng.db.prepare("SELECT * FROM specs WHERE id=?").get(id),
    waits: (id) => eng.db.prepare("SELECT * FROM waits WHERE spec=? ORDER BY rowid").all(id),
    rows: () => eng.db.prepare("SELECT * FROM inbox WHERE kind='signal' ORDER BY id").all().map((r) => ({ ...r, payload: JSON.parse(r.payload) })),
    answeredLines() {
      const file = path.join(env.engineDir, `${PROJECT}.lead.jsonl`);
      return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).text).filter((s) => s.startsWith("[Engine] answered:"));
    },
  };
  t.after(() => { eng.stop(); env.restore(); repo.cleanup(); });
  return h;
}

// Applies the held answers and returns the signals of `spec`.
async function applied(h, spec = A) {
  h.free();
  await h.until(() => h.of("signal", spec).length > 0, "the held answer applied");
  await h.step(5);
  return h.of("signal", spec);
}

test("a held answer is confirmed with the exact lead line", async (t) => {
  const h = mk(t);
  await h.arrange();
  assert.deepEqual(h.signal(A, "approve"), { rc: 0 });
  await h.step();
  const line = `[Engine] answered: ${A}: approve; resumes after ${L}`;
  assert.deepEqual(h.of("answer_held", A).map((e) => e.detail.text), [line]);
  await h.step(5);
  assert.deepEqual(h.answeredLines(), [line], "written once");
});

// Mutation: "append instead of replace" (a later answer writes its event and leaves the wait row) -> the first is applied.
test("a changed held answer is applied, the first is not", async (t) => {
  const h = mk(t);
  await h.arrange();
  assert.equal(h.signal(A, "approve", "first").rc, 0);
  await h.step();
  assert.deepEqual(h.signal(A, "deny", "second"), { rc: 0 });
  await h.step();
  const second = h.clock.t;
  assert.deepEqual(h.waits(A).map((w) => [w.answer, w.note, w.answered_at]), [["deny", "second", second]]);
  assert.deepEqual(h.answeredLines(), [`[Engine] answered: ${A}: approve; resumes after ${L}`,
    `[Engine] answered: ${A}: deny; resumes after ${L} (replaces approve)`]);
  const sig = await applied(h);
  assert.deepEqual(sig.map((e) => [e.detail.answer, e.detail.note, e.detail.answered_at]), [["deny", "second", second]]);
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

test("two answers drained in one drain: the later replaces the earlier", async (t) => {
  const h = mk(t);
  await h.arrange();
  assert.equal(h.signal(A, "approve").rc, 0);
  assert.equal(h.signal(A, "deny").rc, 0);
  await h.step();
  assert.deepEqual(h.waits(A).map((w) => w.answer), ["deny"]);
  assert.equal(h.of("answer_held", A).length, 2);
  assert.deepEqual((await applied(h)).map((e) => e.detail.answer), ["deny"]);
});

test("the same answer twice is one decision", async (t) => {
  const h = mk(t);
  await h.arrange();
  assert.equal(h.signal(A, "approve").rc, 0);
  await h.step();
  assert.equal(h.signal(A, "approve").rc, 0);
  await h.step();
  assert.match(h.of("answer_held", A)[1].detail.text, / \(replaces approve\)$/);
  assert.deepEqual((await applied(h)).map((e) => e.detail.answer), ["approve"]);
});

test("a signal carries its wait's id, and an answer that is not one of that wait's options is refused while held", async (t) => {
  const h = mk(t);
  await h.arrange();
  const id = h.waits(A)[0].id;
  assert.equal(h.signal(A, "approve").rc, 0);
  await h.step();
  assert.deepEqual(h.signal(A, "merge"), { rc: 2, msg: `merge is not an option for ${A} (${h.waits(A)[0].options})` });
  assert.equal(h.signal(A, "deny").rc, 0);
  assert.deepEqual(h.rows().map((r) => r.payload.wait), [id, id]);
});

// The row is written while the answer is held and reaches the engine only after that answer was applied.
test("a signal drained after its answer's wait was applied is dropped", async (t) => {
  const h = mk(t);
  await h.arrange();
  assert.equal(h.signal(A, "approve").rc, 0);
  await h.step();
  assert.equal(h.signal(A, "deny").rc, 0);
  const late = h.rows().at(-1);
  h.eng.db.prepare("DELETE FROM inbox WHERE id=?").run(late.id);
  assert.equal((await applied(h)).length, 1);
  inbox.insert(h.eng.db, { source: "user", source_id: late.source_id, spec: A, kind: "signal", payload: late.payload }, h.clock.t);
  await h.step();
  assert.deepEqual([h.rows().at(-1).state, h.rows().at(-1).reason], ["dropped", "spec is not waiting"]);
  assert.deepEqual(h.of("signal", A).map((e) => e.detail.answer), ["approve"], "the applied answer stands");
  assert.deepEqual(h.waits(A).map((w) => w.answer), ["approve"]);
});

// Mutation: "ignore payload.wait" -> the old approve answers the new question.
test("a signal for an older wait is dropped as wait changed", async (t) => {
  const h = mk(t);
  await h.arrange();
  const old = h.waits(A)[0];
  assert.equal(h.signal(A, "approve").rc, 0);
  // the spec parks on a new question before the row is drained
  h.clock.t += 1;
  inbox.answerWait(h.eng.db, A, "closed", null, h.clock.t);
  const next = inbox.openWait(h.eng.db, { spec: A, step: old.step, question: "a new question?", options: old.options, kind: old.kind, recommendation: old.recommendation }, h.clock.t);
  await h.step();
  assert.deepEqual([h.rows()[0].state, h.rows()[0].reason], ["dropped", "wait changed"]);
  assert.equal(inbox.openWaitFor(h.eng.db, A).id, next.id, "the new question stays open");
  assert.equal(h.of("answer_held", A).length + h.of("signal", A).length, 0);
});

// An older CLI writes no `wait`: its row answers the open wait, and does not replace a held answer.
test("a row without a wait id answers an open wait and is dropped for a held one", async (t) => {
  const h = mk(t);
  await h.arrange();
  const old = (id, answer) => inbox.insert(h.eng.db, { source: "user", source_id: id, spec: A, kind: "signal", payload: { answer, note: null } }, h.clock.t);
  old("old-1", "approve");
  await h.step();
  assert.equal(h.of("answer_held", A).length, 1);
  old("old-2", "deny");
  await h.step();
  assert.deepEqual([h.rows()[1].state, h.rows()[1].reason], ["dropped", "spec is not waiting"]);
  assert.deepEqual(h.waits(A).map((w) => w.answer), ["approve"]);
});

// A held spec that answers again goes behind the others (oldest answer first), and with no spec at work the line
// names the held spec ahead of it.
test("a replaced answer is queued by its new time, and its line names the spec that now goes first", async (t) => {
  const h = mk(t);
  await h.arrange([A, B]);
  assert.equal(h.signal(A, "approve").rc, 0);
  await h.step();
  assert.equal(h.signal(B, "approve").rc, 0);
  await h.step();
  h.free();
  assert.equal(h.signal(A, "approve").rc, 0);
  await h.step();
  assert.equal(h.of("answer_held", A).at(-1).detail.text, `[Engine] answered: ${A}: approve; resumes after ${B} (replaces approve)`);
  await h.until(() => h.of("signal", A).length === 1 && h.of("signal", B).length === 1, "both applied");
  assert.ok(h.of("signal", B)[0].seq < h.of("signal", A)[0].seq);
});

test("an applied held answer takes no further answer, also while its spec is still parked", async (t) => {
  const h = mk(t);
  await h.arrange();
  assert.equal(h.signal(A, "approve").rc, 0);
  await h.step();
  const wait = h.waits(A)[0];
  assert.equal(inbox.answerableWait(h.eng.db, A).id, wait.id);
  await applied(h);
  assert.equal(inbox.answerableWait(h.eng.db, A), null, "a signal event names the wait");
  // as a held `fail` leaves it until the revert is done: parked, with the signal already written
  h.eng.db.prepare("UPDATE specs SET state='awaiting_you' WHERE id=?").run(A);
  assert.deepEqual(h.signal(A, "deny"), { rc: 2, msg: `no open wait for ${A}` });
});

// ---- leak check ----------------------------------------------------------------------------------------------------

test("leak check: the real engine directory was not touched", () => {
  const real = path.join(os.homedir(), ".local/state/agent-board/engine");
  assert.equal(fs.existsSync(real) && fs.readdirSync(real).some((f) => f.startsWith(`${PROJECT}.`)), false);
});
