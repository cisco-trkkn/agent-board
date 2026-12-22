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

// A park while the spec is in final_review (its final review job stops at a permission prompt) keeps the turn too.
test("a park in final_review keeps the turn for the grace", async (t) => {
  const prompted = [{ status: "busy", at: 1 }, { status: "needs-you", at: 8 }];
  const h = mk(t, { specs: { one: OPEN, two: OPEN }, script: { final_review: prompted } });
  await h.until(() => (h.spec(A) || {}).state === "final_review", "A in final_review");
  await h.until(() => (h.spec(A) || {}).state === "awaiting_you", "A parked in final_review");
  assert.equal(h.of("awaiting_you", A).at(-1).detail.prev_state, "final_review");
  assert.ok(queue.graceOf(h.eng.db, h.spec(A)), "the park has a grace");
  await h.step(2);
  assert.equal(h.spec(B).state, "queued");
  await h.pass(30);
  assert.equal(h.of("grace_ended", A).length, 1);
  assert.equal(h.spec(B).state, "running");
});

const cli = require("../lib/engine/cli");
const board = require("../lib/desk/board");

async function statusOf(h, ...args) {
  const out = [];
  assert.equal(await cli.main(["status", ...args, "--project", PROJECT], { out: (s) => out.push(s), err: (s) => out.push(s), cwd: h.wt }), 0, out.join("\n"));
  return out;
}

test("engine status, --waiting and the desk's board say the spec holds the queue and for how long", async (t) => {
  const h = mk(t, { t0: Math.floor(Date.now() / 1000) });
  await h.parkA();
  const line = /holding the queue: moves on in (29|30|31) min/; // the clock is the ticks, the CLI reads real time
  const list = await statusOf(h);
  assert.match(list.find((l) => l.startsWith(A)), line);
  assert.doesNotMatch(list.find((l) => l.startsWith(B)), line);
  assert.match((await statusOf(h, "--waiting")).join("\n"), line);
  const doing = board.gather(h.eng.db, h.clock.t, { config: {}, lead: null, seenAt: null }).doing;
  assert.match(doing.join("\n"), /^[^\n:]+: holding the queue, moves on at \d\d:\d\d$/m);
  h.signal(A);
  await h.step();
  assert.doesNotMatch((await statusOf(h)).join("\n"), /holding the queue/);
});

const paths = require("../lib/engine/paths");

// Mutation: post the card without the grace argument -> no line.
test("the question card says how long the queue waits", async (t) => {
  const h = mk(t, { desk: true });
  await h.parkA();
  await h.step(2);
  const cards = fs.readFileSync(paths.feedPath(PROJECT), "utf8").trim().split("\n").map((l) => JSON.parse(l))
    .filter((l) => l.kind === "card" && l.card.type === "question").map((l) => l.card);
  assert.equal(cards.length, 1);
  assert.match(cards[0].text, /\n• Waiting on you, holding the queue: moves on in 30 min\.(\n|$)/);
});
