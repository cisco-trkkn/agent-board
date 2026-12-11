"use strict";
// `engine drop <spec> --outcome <text>` (design 2026-11-30, item 2): closes a queued, parked or lead-run spec without
// applying a pending answer. In-process core + queue.step with an injected clock, the real CLI (cli.main, and the bin
// once), the fake backend, a scratch git repo and a scratch TC_ENGINE_DIR/TC_STATE. Nothing here opens
// ~/.local/state/agent-board or a tmux server. TC_DESK=0, but for the desk-on tests (a fake window and model): the
// desk's own skip is desk_core.test.js.
process.env.TC_DESK = "0";
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "AGENT_BOARD_LEAD", "TC_SESSION", "TC_PROJECT"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const { tmpEnv, homeChannel, gitRepo } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const queue = require("../lib/engine/queue");
const rebuild = require("../lib/engine/rebuild");
const cli = require("../lib/engine/cli");

const ENGINE = path.resolve(__dirname, "../bin/engine.js");
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const A = "docs/superpowers/specs/2026-01-01-demo-design.md";
const L = "docs/superpowers/specs/2026-01-03-lead-design.md";
const Q = "docs/superpowers/specs/2026-01-05-next-design.md";

const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const PASS = report({ verdict: "pass", findings: [] });
const PARK = report({ decision: "park", ruling: "ruling park", cost_if_wrong: "cost", recommend: { option: "fail", why: "wrong plan", confidence: "high" } });
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }];
const GREEN = { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) };
const task = (meta = {}) => ({
  subject: "T1",
  description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"], ...meta })}\n\`\`\``,
});
const GATED = [task({ userGate: true })]; // an engine spec of this plan parks before its first job: an approve creates it

function mk(t, o = {}) {
  const env = tmpEnv();
  if (o.deskLead) homeChannel("demo"); // the desk is on for a project with a home channel only
  const desk = o.deskLead ? { desk: true, deskModel: { call: () => ({ error: "none" }) }, deskLead: o.deskLead } : {};
  const repo = gitRepo();
  const wt = repo.dir;
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true });
    fs.writeFileSync(path.join(wt, rel), text);
  };
  w(PLAN, `# Demo plan\n\n**Spec:** ${A}\n`);
  w(`${PLAN}.tasks.json`, JSON.stringify({ tasks: o.tasks || GATED }));
  w(A, "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: Date.UTC(2026, 0, 1, 20, 0, 0) / 1000 };
  const boot = () => core.start({
    project: "demo", repo: wt, backend: fake.createBackend({ script: o.script || GREEN, now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
    integrate: o.integrate || (async () => ({ outcome: "kept spec-demo" })), revert: o.revert || (async () => {}), finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; }, ...desk,
  });
  const h = {
    env, wt, ctl, clock, eng: boot(),
    enqueue: (spec) => queue.enqueue(h.eng.db, spec, { runner: "engine", integration: "keep", push: 0, batch: "b1", worktree: wt, branch: "spec-demo", plan: PLAN }, clock.t),
    lead: (spec) => queue.enqueue(h.eng.db, spec, { runner: "lead", integration: "keep", push: 0, batch: "b1", worktree: null, branch: null, plan: null }, clock.t),
    async step(n = 1, dt = 5) { for (let i = 0; i < n; i++) { clock.t += dt; await queue.step(h.eng, "demo"); } assert.equal(h.eng.halted, null); },
    async until(pred, max = 400) {
      for (let i = 0; i < max; i++) { if (pred()) return; await h.step(); }
      assert.fail(`not reached after ${max} ticks; events: ${h.events().map((e) => e.kind).join(" ")}`);
    },
    events: () => h.eng.db.prepare("SELECT * FROM events ORDER BY seq").all().map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    of: (kind, spec) => h.events().filter((e) => e.kind === kind && (!spec || e.spec === spec)),
    spec: (id) => h.eng.db.prepare("SELECT * FROM specs WHERE id=?").get(id),
    jobs: (id) => h.eng.db.prepare("SELECT * FROM jobs WHERE spec=? ORDER BY rowid").all(id),
    waits: (id) => h.eng.db.prepare("SELECT * FROM waits WHERE spec=? ORDER BY rowid").all(id),
    counts: () => ({ events: h.eng.db.prepare("SELECT COUNT(*) AS n FROM events").get().n, inbox: h.eng.db.prepare("SELECT COUNT(*) AS n FROM inbox").get().n }),
    // the real command line, in this process: {rc, out, err}
    async cli(args) {
      let out = "";
      let err = "";
      const rc = await cli.main([...args, "--project", "demo"], { out: (s) => { out += `${s}\n`; }, err: (s) => { err += s; }, cwd: wt });
      return { rc, out, err };
    },
    drop: (spec, outcome) => h.cli(["drop", spec, "--outcome", outcome]),
  };
  t.after(() => { h.eng.stop(); env.restore(); repo.cleanup(); });
  return h;
}

// The spec's end by drop: done with the outcome, one spec_dropped {outcome, by: "user"} and no other end event.
function assertDropped(h, spec, outcome) {
  assert.deepEqual([h.spec(spec).state, h.spec(spec).outcome], ["done", outcome]);
  const ev = h.of("spec_dropped", spec);
  assert.equal(ev.length, 1, "one spec_dropped");
  assert.deepEqual([ev[0].detail.outcome, ev[0].detail.by], [outcome, "user"]);
  assert.equal(h.of("spec_done", spec).length + h.of("fail_spec", spec).length, 0, "no second end event");
}

// A parked, a lead-run spec L holding the turn, an approve for A held on its wait.
async function heldApprove(h) {
  h.enqueue(A);
  h.lead(L);
  h.lead(Q);
  await h.until(() => h.spec(L) && h.spec(L).state === "running");
  assert.equal(h.spec(A).state, "awaiting_you");
  assert.equal(inbox.signal(h.eng.db, A, "approve", undefined, h.clock.t).rc, 0);
  await h.step();
  assert.equal(h.of("answer_held", A).length, 1, "the approve is held while the lead-run spec has the turn");
  assert.equal(h.spec(A).state, "awaiting_you");
}

// ---- a parked spec -----------------------------------------------------------------------------------------------

// Mutations: "the held wait keeps its answer" -> the wait assertion; "drop starts the next spec itself" -> Q's state.
test("drop on a parked spec with a held approve: done with the outcome, the wait answered dropped, no job, and the turn frees", async (t) => {
  const h = mk(t);
  await heldApprove(h);
  const r = await h.drop(A, "merged by hand (PR 19)");
  assert.deepEqual([r.rc, r.err], [0, ""]);
  assert.match(r.out, new RegExp(`^dropped ${A}: merged by hand \\(PR 19\\)\\n`));
  await h.step();
  assertDropped(h, A, "merged by hand (PR 19)");
  assert.deepEqual(h.waits(A).map((w) => [w.answer, w.answered_at !== null]), [["dropped", true]]);
  assert.equal(h.spec(Q).state, "queued", "the lead-run spec still holds the turn");
  assert.equal(queue.done(h.eng.db, L, "merged abc1234", h.clock.t).rc, 0);
  await h.until(() => h.spec(Q).state === "running");
  await h.step(5);
  assert.deepEqual([h.jobs(A).length, h.of("signal", A).length], [0, 0], "the held approve is never applied");
  assert.equal(rebuild.check("demo").rc, 0);
});

// Mutation: "heldSpecs does not skip a spec with a pending drop" (the held answer applied before the drop is read)
// -> a signal event and a job.
test("a drop that arrives in the tick that would apply the held approve wins: no job is created", async (t) => {
  const h = mk(t);
  await heldApprove(h);
  assert.equal(queue.done(h.eng.db, L, "merged abc1234", h.clock.t).rc, 0);
  await h.step(); // the turn is free; the held answer is applied by the next tick's first step
  assert.deepEqual([h.spec(L).state, h.spec(A).state], ["done", "awaiting_you"]);
  assert.equal((await h.drop(A, "dropped: not needed")).rc, 0);
  await h.step(5);
  assert.deepEqual([h.jobs(A).length, h.of("signal", A).length], [0, 0]);
  assertDropped(h, A, "dropped: not needed");
  assert.deepEqual(h.waits(A).map((w) => w.answer), ["dropped"]);
  assert.equal(h.spec(Q).state, "running", "the next queued spec started");
  assert.equal(rebuild.check("demo").rc, 0);
});

// Mutation: "onSignal does not look for a pending drop" -> the older signal row is applied first and a job appears.
test("a drop outranks a signal that is still in the inbox before it: the open wait is answered dropped", async (t) => {
  const h = mk(t);
  h.enqueue(A);
  await h.until(() => h.spec(A) && h.spec(A).state === "awaiting_you");
  assert.equal(inbox.signal(h.eng.db, A, "approve", undefined, h.clock.t).rc, 0);
  assert.equal((await h.drop(A, "kept spec-demo")).rc, 0);
  await h.step(5);
  assert.deepEqual([h.jobs(A).length, h.of("signal", A).length], [0, 0]);
  assertDropped(h, A, "kept spec-demo");
  assert.deepEqual(h.waits(A).map((w) => w.answer), ["dropped"]);
  assert.equal(h.eng.db.prepare("SELECT state FROM inbox WHERE kind='signal'").get().state, "dropped");
  assert.equal(rebuild.check("demo").rc, 0);
});

// The worker of a spec parked at a permission prompt ends while another spec holds the turn: its job_done is written and
// waits for the spec to be unparked. Mutation: "skipEnded knows the desk's fail_spec alone" -> the dropped spec's verify
// check is requested.
test("drop on a parked spec whose finished job was not applied yet applies none of its commands", async (t) => {
  const h = mk(t, { tasks: [task()], script: { implement1: [{ status: "busy", at: 1 }, { status: "needs-you", at: 2 },
    { report: DONE, at: 700 }, { status: "ready", at: 701 }] } });
  h.enqueue(A);
  h.lead(L);
  await h.until(() => h.of("job_done", A).length === 1);
  await h.step();
  assert.deepEqual([h.spec(A).state, h.spec(L).state, h.jobs(A).map((j) => j.state)], ["awaiting_you", "running", ["done"]]);
  assert.deepEqual(h.waits(A).map((w) => w.answer), ["worker_busy"]);
  assert.equal((await h.drop(A, "failed: stuck at a prompt")).rc, 0);
  await h.step(5);
  assert.deepEqual(h.jobs(A).map((j) => j.kind), ["implement"]);
  const dropped = h.of("spec_dropped", A)[0].seq;
  assert.deepEqual(h.events().filter((e) => e.spec === A && e.seq > dropped && e.detail.cause !== undefined).map((e) => e.kind), [], "no command after the drop");
  assertDropped(h, A, "failed: stuck at a prompt");
  assert.deepEqual(h.waits(A).map((w) => w.answer), ["dropped"]);
  assert.equal(rebuild.check("demo").rc, 0);
});

// ---- queued and lead-run -----------------------------------------------------------------------------------------

// Mutation: "drop allows a running spec only when the runner is the engine" -> the lead-run drop exits 1.
test("drop on a queued spec and on a lead-run running spec: done, one spec_dropped each, and the turn frees", async (t) => {
  const h = mk(t);
  h.lead(L);
  h.enqueue(A);
  h.lead(Q);
  await h.step(2);
  assert.deepEqual([h.spec(L).state, h.spec(A).state, h.spec(Q).state], ["running", "queued", "queued"]);
  assert.equal((await h.drop(A, "dropped: duplicate")).rc, 0);
  await h.step();
  assertDropped(h, A, "dropped: duplicate");
  assert.equal(h.spec(Q).state, "queued");
  assert.equal((await h.drop(L, "merged abc1234")).rc, 0);
  await h.step(2);
  assertDropped(h, L, "merged abc1234");
  assert.deepEqual([h.spec(Q).state, h.jobs(A).length], ["running", 0]);
  assert.equal(rebuild.check("demo").rc, 0);
});

// Mutation: "startQueued picks a queued spec with a pending drop" -> spec_started and a job for A.
test("a pending drop of a queued spec outranks its start: the spec never starts", async (t) => {
  const h = mk(t, { tasks: [task()] });
  h.lead(L);
  h.enqueue(A);
  h.lead(Q);
  await h.step(2);
  assert.equal(queue.done(h.eng.db, L, "merged", h.clock.t).rc, 0);
  await h.step(); // the turn is free; A would start at the next tick's first step
  assert.deepEqual([h.spec(L).state, h.spec(A).state], ["done", "queued"]);
  assert.equal((await h.drop(A, "dropped: duplicate")).rc, 0);
  await h.step(3);
  assert.deepEqual([h.of("spec_started", A).length, h.jobs(A).length], [0, 0]);
  assertDropped(h, A, "dropped: duplicate");
  assert.equal(h.spec(Q).state, "running");
  assert.equal(rebuild.check("demo").rc, 0);
});

// A lead at work on a spec learns of its drop from a lead line alone. Mutations: "drop writes no lead line" -> no line;
// "every drop writes one" -> lines for the parked and the queued spec.
test("drop of a lead-run running spec tells its lead to stop; the drop of a parked or queued spec writes no lead line", async (t) => {
  const h = mk(t);
  h.enqueue(A);
  h.lead(L);
  h.lead(Q);
  await h.until(() => h.spec(L) && h.spec(L).state === "running");
  assert.deepEqual([h.spec(A).state, h.spec(Q).state], ["awaiting_you", "queued"]);
  const told = () => h.of("desk").filter((e) => e.detail.lead_line).map((e) => [e.spec, e.detail.lead_line]);
  const published = () => fs.readFileSync(path.join(h.env.engineDir, "demo.lead.jsonl"), "utf8").split("\n").filter(Boolean)
    .map((s) => JSON.parse(s).text).filter((s) => s.includes("drop"));
  assert.equal((await h.drop(A, "dropped: parked")).rc, 0);
  assert.equal((await h.drop(Q, "dropped: queued")).rc, 0);
  await h.step();
  assertDropped(h, A, "dropped: parked");
  assertDropped(h, Q, "dropped: queued");
  assert.deepEqual(told(), []);
  assert.equal((await h.drop(L, "merged by hand")).rc, 0);
  await h.step(2);
  assertDropped(h, L, "merged by hand");
  const line = `[Engine] drop: ${L} was dropped by the user (merged by hand). Stop its work, keep its branch, do not merge or push.`;
  assert.deepEqual(told(), [[L, line]]);
  assert.deepEqual(published(), [line]);
  assert.equal(rebuild.check("demo").rc, 0);
});

// ---- refusals ----------------------------------------------------------------------------------------------------

async function assertRefused(h, spec, rc, err) {
  const before = h.counts();
  const row = h.spec(spec);
  const r = await h.drop(spec, "failed: give up");
  assert.deepEqual([r.rc, r.err, r.out], [rc, err, ""]);
  assert.deepEqual(h.counts(), before, "nothing written");
  assert.deepEqual(h.spec(spec), row);
}

// Mutation: "drop ignores the spec's running job" -> the awaiting_you case exits 0.
test("drop is refused for an engine-run spec with a running job, running or parked at its prompt", async (t) => {
  const h = mk(t, { tasks: [task()], script: { implement1: [{ status: "busy", at: 1 }, { status: "needs-you", at: 100 }] } });
  h.enqueue(A);
  await h.until(() => h.jobs(A).some((j) => j.state === "running"));
  await assertRefused(h, A, 1, `engine: drop: ${A} is running: stop its job first\n`);
  await h.until(() => h.spec(A).state === "awaiting_you");
  assert.equal(h.jobs(A)[0].state, "running");
  await assertRefused(h, A, 1, `engine: drop: ${A} is awaiting_you: stop its job first\n`);
});

// Mutation: "drop allows any state but done" -> exit 0 for the integrating spec.
test("drop is refused for an integrating spec", async (t) => {
  const h = mk(t, { tasks: [task()], integrate: () => new Promise(() => {}) });
  h.enqueue(A);
  await h.until(() => h.spec(A) && h.spec(A).state === "integrating");
  assert.equal(h.jobs(A).filter((j) => j.state === "running").length, 0);
  await assertRefused(h, A, 1, `engine: drop: ${A} is integrating: stop its job first\n`);
});

test("drop of a spec the engine does not know, or with no database, exits 1 and writes nothing", async (t) => {
  const h = mk(t);
  const before = h.counts();
  const r = await h.drop("docs/superpowers/specs/nope.md", "dropped");
  assert.deepEqual([r.rc, r.err], [1, "engine: drop: docs/superpowers/specs/nope.md is not in the queue\n"]);
  assert.deepEqual(h.counts(), before);
  let err = "";
  const rc = await cli.main(["drop", A, "--outcome", "dropped", "--project", "other"], { out: () => {}, err: (s) => { err += s; }, cwd: h.wt });
  assert.deepEqual([rc, err], [1, `engine: drop: ${A} is not in the queue\n`]);
  assert.ok(!fs.existsSync(path.join(h.env.engineDir, "other.sqlite")), "no database is created");
});

// Mutations: "no outcome check" -> exit 0 for `denied`; "the check is a bare prefix" -> exit 0 for `keptx`.
test("an outcome that is empty or starts with another word exits 2 with the usage line and writes nothing", async (t) => {
  const h = mk(t);
  h.lead(L);
  await h.step(2);
  const before = h.counts();
  const bad = [["--outcome", ""], ["--outcome", "denied: no"], ["--outcome", "keptx"], ["--outcome", "the PR was merged"],
    ["--outcome", " merged"], ["--outcome", "Merged"], []];
  for (const flags of bad) {
    const r = await h.cli(["drop", L, ...flags]);
    assert.equal(r.rc, 2, JSON.stringify(flags));
    assert.match(r.err, /^engine: drop: .*usage: engine drop <spec> --outcome .*failed, kept, merged or dropped.*\n$/, JSON.stringify(flags));
  }
  assert.equal((await h.cli(["drop", "--outcome", "dropped"])).rc, 2, "no spec");
  assert.equal((await h.cli(["drop", L, Q, "--outcome", "dropped"])).rc, 2, "two specs");
  assert.deepEqual(h.counts(), before);
  assert.equal(h.spec(L).state, "running");
  const words = ["failed", "kept", "merged", "dropped"]; // each is accepted, alone too
  for (const word of words) h.lead(`${word}.md`);
  await h.step();
  for (const word of words) assert.equal((await h.drop(`${word}.md`, word)).rc, 0, word);
});

// ---- twice -------------------------------------------------------------------------------------------------------

// Mutations: "a pending drop is accepted again" -> exit 0 for the second call; "onDrop does not re-check the state"
// -> the redelivered row writes a second spec_dropped.
test("a second drop is refused, pending or applied, and there is never a second spec_dropped", async (t) => {
  const h = mk(t);
  h.lead(L);
  await h.step();
  assert.equal((await h.drop(L, "dropped: first")).rc, 0);
  await assertRefused(h, L, 1, `engine: drop: ${L} already has a drop waiting for the engine\n`);
  await h.step();
  await assertRefused(h, L, 1, `engine: drop: ${L} is done\n`);
  inbox.insert(h.eng.db, { source: "user", source_id: "drop:redelivered", spec: L, kind: "drop", payload: { outcome: "failed: again" } }, h.clock.t);
  await h.step();
  const row = h.eng.db.prepare("SELECT state, reason FROM inbox WHERE source_id='drop:redelivered'").get();
  assert.deepEqual([row.state, row.reason], ["dropped", `${L} is done`]);
  assertDropped(h, L, "dropped: first");
  assert.deepEqual(h.eng.db.prepare("SELECT source_id FROM inbox WHERE kind='drop' ORDER BY id").all().map((r) => r.source_id), [`drop:${L}`, "drop:redelivered"]);
  assert.equal(rebuild.check("demo").rc, 0);
});

// A drop row the engine refused (the spec changed between the command and the tick) must not swallow a later drop.
// Mutation: "the source_id is always drop:<spec>" -> the second row is ignored and the spec stays parked.
test("a drop the engine refused does not block a later drop of the same spec", async (t) => {
  const h = mk(t);
  inbox.insert(h.eng.db, { source: "user", source_id: `drop:${A}`, spec: A, kind: "drop", payload: { outcome: "dropped: early" } }, h.clock.t);
  await h.step();
  assert.equal(h.eng.db.prepare("SELECT reason FROM inbox WHERE source_id=?").get(`drop:${A}`).reason, `${A} is not in the queue`);
  h.enqueue(A);
  await h.until(() => h.spec(A) && h.spec(A).state === "awaiting_you");
  assert.equal((await h.drop(A, "dropped: later")).rc, 0);
  await h.step();
  assertDropped(h, A, "dropped: later");
  assert.equal(rebuild.check("demo").rc, 0);
});

// ---- a revert in progress ----------------------------------------------------------------------------------------

// A `fail` already applied, whose revert waits for the main lock: the merge is in main, and a drop must not cancel the
// revert. Mutation: "onDrop does not look at reverting" -> spec_dropped, no revert, and the queue never ends.
test("drop does not cancel the revert of a red merge that waits for the main lock", async (t) => {
  let locked = true;
  const calls = [];
  const h = mk(t, { tasks: [task()], script: { ...GREEN, architect: worker(PARK) }, integrate: async () => ({ outcome: "tests_red", merge: "abc" }),
    revert: async () => { calls.push(locked ? "waiting" : "reverted"); return { outcome: locked ? "waiting" : "reverted" }; } });
  h.enqueue(A);
  await h.until(() => h.spec(A) && h.spec(A).state === "awaiting_you");
  assert.equal(inbox.signal(h.eng.db, A, "fail", undefined, h.clock.t).rc, 0);
  await h.until(() => calls.length > 0);
  assert.equal(h.spec(A).state, "awaiting_you");
  assert.equal((await h.drop(A, "kept the merge")).rc, 0);
  await h.step(2);
  assert.deepEqual([h.spec(A).state, h.of("spec_dropped").length], ["awaiting_you", 0]);
  assert.match(h.eng.db.prepare("SELECT reason FROM inbox WHERE kind='drop'").get().reason, /revert/);
  locked = false;
  await h.until(() => h.spec(A).state === "done");
  assert.equal(calls.at(-1), "reverted");
  assert.equal(await h.eng.finish(), true, "the queue ends");
});

// ---- desk on: the on-demand lead of a lead-run spec --------------------------------------------------------------

// The desk's window seam: one pane, held while a lead is in it; the test sets the lead's status record.
function fakeLead(now) {
  const panes = new Set();
  const f = { starts: [], rec: null };
  f.occupied = () => (panes.size ? { busy: true, pane: "%9" } : { busy: false });
  f.start = ({ id }) => { f.starts.push(id); panes.add("%9"); return { window: "claude", pane: "%9", how: "created" }; };
  f.alive = (p) => panes.has(p);
  f.atShell = () => false;
  f.status = () => f.rec && { ...f.rec, updatedAt: now() };
  f.screen = () => "x";
  f.close = () => { panes.delete("%9"); };
  return f;
}

// The desk on, with its on-demand leads, for one test.
function deskLeadsOn(t) {
  const old = { TC_DESK: process.env.TC_DESK, TC_DESK_LEADS: process.env.TC_DESK_LEADS };
  Object.assign(process.env, { TC_DESK: "1", TC_DESK_LEADS: "1" });
  t.after(() => { for (const [k, v] of Object.entries(old)) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
}

// An open `lead:<ask>` question keeps its lead from being wrapped up, so the next spec would hold the turn with no lead.
// Mutations: "drop closes its own spec's waits alone" -> the question stays open; "drop closes every open lead
// question" -> the drop of M closes L's.
test("desk on: drop of a lead-run spec closes its lead's open question; that lead wraps and the next spec's lead starts", async (t) => {
  deskLeadsOn(t);
  const M = "docs/superpowers/specs/2026-01-07-other-design.md";
  let h;
  const lead = fakeLead(() => h.clock.t);
  h = mk(t, { deskLead: lead });
  const ask = (id) => h.eng.db.prepare("SELECT * FROM lead_asks WHERE id=?").get(id);
  const question = () => h.waits("lead:L1").map((w) => [w.answer, w.answered_at !== null]);
  for (const s of [L, Q, M]) h.lead(s);
  await h.step(3);
  lead.rec = { state: "busy", since: h.clock.t };
  await h.step();
  assert.deepEqual([ask("L1").spec, ask("L1").state], [L, "running"]);
  lead.rec = { state: "ready", since: h.clock.t }; // it asks and ends its turn
  inbox.insert(h.eng.db, { source: "lead", source_id: "1", kind: "ask", payload: { question: "merge it?", options: ["yes", "no"] } }, h.clock.t);
  await h.step();
  assert.deepEqual(question(), [[null, false]]);
  assert.equal((await h.drop(M, "dropped: duplicate")).rc, 0);
  await h.step();
  assertDropped(h, M, "dropped: duplicate");
  assert.deepEqual(question(), [[null, false]], "another spec's drop leaves the question open");
  assert.equal((await h.drop(L, "merged by hand")).rc, 0);
  await h.step(2);
  assertDropped(h, L, "merged by hand");
  assert.deepEqual(question(), [["dropped", true]]);
  assert.equal(h.spec(Q).state, "running");
  await h.step(1, 601); // idle since the question closed
  assert.equal(ask("L1").state, "wrapping");
  await h.step(1, 601); // no note: closed after NOTE_S
  await h.step();
  assert.deepEqual([ask("L1").state, ask("L2").spec, ask("L2").state], ["done", Q, "starting"]);
  assert.deepEqual(lead.starts, ["L1", "L2"]);
  assert.equal(rebuild.check("demo").rc, 0);
});

// The lead keeps working until it learns of the drop, and may ask meanwhile. Mutation: "the desk closes a skipped spec's
// question alone" -> the late question stays open and L1 is never wrapped up.
test("desk on: a question the dropped spec's lead asks after the drop is closed too; that lead wraps and the next spec's lead starts", async (t) => {
  deskLeadsOn(t);
  let h;
  const lead = fakeLead(() => h.clock.t);
  h = mk(t, { deskLead: lead });
  const ask = (id) => h.eng.db.prepare("SELECT * FROM lead_asks WHERE id=?").get(id);
  for (const s of [L, Q]) h.lead(s);
  await h.step(3);
  lead.rec = { state: "busy", since: h.clock.t };
  await h.step();
  assert.deepEqual([ask("L1").spec, ask("L1").state], [L, "running"]);
  assert.equal((await h.drop(L, "merged by hand")).rc, 0);
  await h.step(2);
  assertDropped(h, L, "merged by hand");
  assert.deepEqual(h.waits("lead:L1"), [], "no question was open at the drop");
  lead.rec = { state: "ready", since: h.clock.t }; // it asks and ends its turn
  inbox.insert(h.eng.db, { source: "lead", source_id: "1", kind: "ask", payload: { question: "merge it?", options: ["yes", "no"] } }, h.clock.t);
  await h.step(2);
  assert.deepEqual(h.waits("lead:L1").map((w) => [w.answer, w.answered_at !== null, w.note]), [["dropped", true, "dropped by the user"]]);
  await h.step(1, 601); // idle since the question closed
  assert.equal(ask("L1").state, "wrapping");
  await h.step(1, 601); // no note: closed after NOTE_S
  await h.step();
  assert.deepEqual([ask("L1").state, ask("L2").spec, ask("L2").state], ["done", Q, "starting"]);
  assert.deepEqual(lead.starts, ["L1", "L2"]);
  assert.equal(rebuild.check("demo").rc, 0);
});

// ---- after the queue's end ---------------------------------------------------------------------------------------

// The case of 2026-11-30: the queue ended with a parked spec and no engine runs. Since engine-keeps-going only a forced
// end (`engine stop`, finish({ force: true })) leaves that state: an engine idles for a parked spec. Mutation: "queue.unfinished ignores a
// pending drop" -> start --preflight answers 1 and the drop is never applied.
test("a parked spec of an ended queue: engine drop, start --preflight 0, engine start applies it and exits 0", async (t) => {
  const h = mk(t);
  h.enqueue(A);
  await h.until(() => h.spec(A) && h.spec(A).state === "awaiting_you");
  assert.equal(await h.eng.finish(), false, "not forced: the engine idles");
  assert.equal(await h.eng.finish({ force: true }), true);
  assert.match(h.spec(A).outcome, /^failed — awaiting you/);
  h.eng.stop();
  const childEnv = { ...process.env, HOME: h.env.root, TC_PROJECT: "demo", TC_TMUX_CTL: h.ctl };
  delete childEnv.NODE_TEST_CONTEXT;
  const run = (args) => cp.spawnSync("node", [ENGINE, ...args], { cwd: h.wt, env: childEnv, encoding: "utf8", timeout: 60000 });
  assert.equal(run(["start", "--preflight"]).status, 1, "nothing to do before the drop");
  const d = run(["drop", A, "--outcome", "merged (PR 19)"]);
  assert.equal(d.status, 0, d.stderr);
  assert.match(d.stdout, /no engine is running: tmux-ctl engine start continues the queue/);
  assert.equal(run(["start", "--preflight"]).status, 0);
  const s = run(["start", "--here", "--backend", "fake"]);
  assert.equal(s.status, 0, `${s.stdout}${s.stderr}`);
  const read = require("../lib/engine/db").open("demo");
  try {
    assert.deepEqual(Object.values(read.prepare("SELECT state, outcome FROM specs WHERE id=?").get(A)), ["done", "merged (PR 19)"]);
    assert.equal(read.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='spec_dropped'").get().n, 1);
    assert.equal(read.prepare("SELECT COUNT(*) AS n FROM jobs").get().n, 0);
  } finally { read.close(); }
  assert.equal(run(["rebuild", "--check"]).status, 0);
});

test("the usage line names drop", async () => {
  assert.match(cli.USAGE, /\|drop\|/);
});
