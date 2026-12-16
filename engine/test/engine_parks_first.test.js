"use strict";
// Answered parks first (engine-desk-controls Part 4, Task 10): an answered park takes the turn from a holder that has
// started no implement job. The holder goes back to `queued` with everything it has, and returns without starting over.
// In-process core + queue.step with an injected clock, the fake backend, a scratch worktree and a scratch
// TC_ENGINE_DIR/TC_STATE. Nothing here opens ~/.local/state/agent-board or a tmux server.
process.env.TC_DESK = "0";
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "AGENT_BOARD_LEAD", "TC_SESSION", "TC_PROJECT"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const queue = require("../lib/engine/queue");
const rebuild = require("../lib/engine/rebuild");

const PROJECT = "parks-first-test";
const spec = (name) => `docs/superpowers/specs/2026-01-01-${name}-design.md`;
const plan = (name) => `docs/superpowers/plans/2026-01-01-${name}.md`;
// A parks on a user gate before its first job; B is the holder that may yield; C is queued behind B
const [A, B, C] = ["one", "two", "three"].map(spec);

const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const PASS = report({ verdict: "pass", findings: [] });
const worker = (text, k = 1) => [{ status: "busy", at: k }, { report: text, at: 3 * k }, { status: "ready", at: 5 * k }];
const GOOD = { refresh: worker(DONE, 4), implement1: worker(DONE), review1: worker(PASS), implement2: worker(DONE), review2: worker(PASS), final_review: worker(PASS) };
const task = (n, meta = {}) => ({
  subject: `T${n}`,
  description: `Do T${n}.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: [`a${n}.js`], ...meta })}\n\`\`\``,
});
const GATED = [task(1, { userGate: true })];
const GATED_TWICE = [task(1, { userGate: true }), task(2, { userGate: true })];

// A refresh job whose worker stops at a permission prompt for longer than the park delay (600 s), then goes on
const PROMPTED = [{ status: "busy", at: 4 }, { status: "needs-you", at: 8 }, { status: "busy", at: 708 }, { report: DONE, at: 760 }, { status: "ready", at: 780 }];
const BUSY = [{ status: "busy", at: 1 }]; // a worker that never reports: its job runs until the test ends
// The call of an approval hold, as the hook writes it (a write outside the worktree: Approve needs no Confirm tap)
const WRITE = { tool: "Write", input: { file_path: "/elsewhere/x.txt", content: "x" }, rule: "write_outside", path: "/elsewhere/x.txt" };

// o.specs: {one: {tasks, stale}, ...}: each spec has its own plan; `stale` makes its stale check answer stale, so its
// first job is a refresh job. o.script replaces steps of GOOD.
function mk(t, o) {
  const env = tmpEnv();
  if (o.desk) homeChannel(PROJECT);
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "epf-"));
  for (const d of ["plans", "specs"]) fs.mkdirSync(path.join(wt, "docs/superpowers", d), { recursive: true });
  const names = Object.keys(o.specs);
  for (const n of names) {
    fs.writeFileSync(path.join(wt, `${plan(n)}.tasks.json`), JSON.stringify({ tasks: o.specs[n].tasks || [task(1)] }));
    fs.writeFileSync(path.join(wt, spec(n)), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  }
  const staleIds = names.filter((n) => o.specs[n].stale).map((n) => `"registry stale ${spec(n)}"`);
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, `#!/bin/sh\necho "$@" >> "${env.root}/ctl.log"\n${staleIds.length ? `case "$*" in ${staleIds.join("|")}) echo stale; exit 1;; esac\n` : ""}echo fresh\nexit 0\n`, { mode: 0o755 });
  const clock = { t: Date.UTC(2026, 0, 1, 20, 0, 0) / 1000 };
  const backend = fake.createBackend({ script: { ...GOOD, ...o.script }, now: () => clock.t });
  const eng = core.start({
    project: PROJECT, repo: wt, backend, now: () => clock.t, tmuxCtl: ctl,
    integrate: async (s) => ({ outcome: `kept ${s.branch}` }), revert: async () => {}, finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
    // the desk test never reaches the real model or tmux
    desk: o.desk, deskModel: { call: () => ({ error: "no model in this test" }) }, deskLead: { occupied: () => ({ busy: true }) },
  });
  let n = 0;
  const h = {
    eng, clock, backend,
    async step(k = 1) { for (let i = 0; i < k; i++) { clock.t += 5; await queue.step(eng, PROJECT); } assert.equal(eng.halted, null); },
    async until(pred, what, max = 600) {
      for (let i = 0; i < max; i++) { if (pred()) return; await h.step(); }
      assert.fail(`not reached after ${max} ticks: ${what}; events: ${h.kinds().join(" ")}`);
    },
    events: () => eng.db.prepare("SELECT * FROM events ORDER BY seq").all().map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    kinds: () => h.events().map((e) => e.kind).filter((k) => !/^(inbox_|timer_fired$|deadline$|step_|job_session$)/.test(k)),
    of: (kind, id) => h.events().filter((e) => e.kind === kind && (id === undefined || e.spec === id)),
    seq: (kind, id) => { const e = h.of(kind, id); assert.equal(e.length, 1, `one ${kind} for ${id}, got ${e.length}`); return e[0].seq; },
    spec: (id) => eng.db.prepare("SELECT * FROM specs WHERE id=?").get(id),
    jobs: (id) => eng.db.prepare("SELECT * FROM jobs WHERE spec=? ORDER BY rowid").all(id),
    jobStates: (id) => h.jobs(id).map((j) => `${j.kind}${j.task === null ? "" : j.task}:${j.state}`),
    signal: (id, answer = "approve") => assert.deepEqual(inbox.signal(eng.db, id, answer, undefined, clock.t), { rc: 0 }),
    row: (kind) => inbox.insert(eng.db, { source: "user", source_id: `${kind}:${++n}`, kind, payload: {} }, clock.t),
    heldText: (id) => h.of("answer_held", id).map((e) => e.detail.text),
    ctlLog: () => fs.readFileSync(path.join(env.root, "ctl.log"), "utf8").split("\n").filter(Boolean),
    cards: () => { // no feed file before the first line
      try { return fs.readFileSync(paths.feedPath(PROJECT), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.kind === "card").map((l) => l.card); } catch (_) { return []; }
    },
    posted: () => h.cards().filter((c) => c.type === "question" && !c.edit),
    edits: (id) => h.cards().filter((c) => c.edit && c.id === id),
    // a button tap, as the bridge writes it
    async tap(custom_id) {
      inbox.insert(eng.db, { source: "button", source_id: String(900000 + ++n), kind: "tap", payload: { custom_id, message_id: "m", author_id: "1" } }, clock.t);
      await h.step();
    },
    // an approval hold on the spec's running job, as the hook writes it
    hold(id) {
      const job = h.jobs(id).find((j) => j.state === "running");
      const hid = crypto.randomUUID();
      inbox.insert(eng.db, { source: "approval", source_id: hid, spec: id, job: job.id, kind: "hold",
        payload: { hold_id: hid, tool: WRITE.tool, input: WRITE.input, call_hash: crypto.createHash("sha256").update(JSON.stringify(WRITE)).digest("hex"), rule: WRITE.rule, path: WRITE.path } }, clock.t);
    },
    // B started once: one spec_started, one `metrics start`, and one implement job for task 1, dispatched once
    startedOnce(id) {
      assert.equal(h.of("spec_started", id).length, 1, "one spec_started");
      assert.equal(h.ctlLog().filter((l) => l.startsWith(`metrics start ${id} `)).length, 1, "one metrics start");
      assert.equal(eng.db.prepare("SELECT COUNT(*) AS n FROM steps WHERE kind='metrics_start' AND spec=?").get(id).n, 1);
      const impl = h.jobs(id).filter((j) => j.kind === "implement" && j.task === 1);
      assert.equal(impl.length, 1, "one implement job for task 1");
      assert.equal(h.of("dispatched", id).filter((e) => e.job === impl[0].id).length, 1, "dispatched once");
    },
  };
  for (const name of names) {
    queue.enqueue(eng.db, spec(name), { runner: "engine", integration: "keep", push: 0, batch: "b1", worktree: wt, branch: `spec-${name}`, plan: plan(name) }, clock.t);
  }
  t.after(() => { eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return h;
}

// A is parked on its gate and answered in the tick that starts B: B has run its stale check and created its first job,
// and nothing of it has started.
async function answeredAtStart(h) {
  await h.until(() => (h.spec(A) || {}).state === "awaiting_you", "A parked on its gate");
  assert.equal(h.spec(B).state, "queued");
  h.signal(A);
  await h.step();
  assert.equal(h.spec(B).state, "running");
  assert.equal(h.of("stale_result", B).length, 1);
  assert.equal(h.of("signal", A).length, 0, "held: B has the turn in this tick");
}

// Mutation: "startQueued returns while any spec holds the turn" (the old rule) -> B stays running and A's signal waits
// for B's end.
test("a holder that has only run its stale check goes back to queued as it was, and the answered park resumes", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED }, two: {}, three: {} } });
  await answeredAtStart(h);
  assert.deepEqual(h.heldText(A), [`[Engine] answered: ${A}: approve; resumes next`], "no spec named: the answer waits for none");
  assert.deepEqual(h.jobStates(B), ["implement1:pending"], "no job of a holder about to yield starts");
  const before = h.spec(B);
  await h.step();
  const after = h.spec(B);
  assert.deepEqual({ ...after, updated_at: 0 }, { ...before, state: "queued", updated_at: 0 }, "position, branch, worktree, plan, budget and spend unchanged");
  assert.ok(before.budget_attempts > 0 && before.worktree && before.branch === "spec-two" && before.plan === plan("two"));
  assert.equal(h.of("signal", A).length, 1);
  assert.equal(h.spec(A).state, "running");
  assert.deepEqual(h.jobStates(B), ["implement1:pending"], "its pending job is kept");
  await h.until(() => (h.spec(C) || {}).state === "done", "the queue's last spec");
  assert.deepEqual([A, B, C].map((s) => h.spec(s).outcome), ["kept spec-one", "kept spec-two", "kept spec-three"]);
  h.startedOnce(B);
  const order = [h.seq("spec_started", B), h.seq("answer_held", A), h.seq("turn_yielded", B), h.seq("signal", A), h.seq("spec_done", A),
    h.seq("turn_returned", B), h.seq("spec_done", B), h.seq("spec_started", C)];
  assert.deepEqual(order, order.slice().sort((x, y) => x - y), `by seq: ${order}`);
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

// Mutation: "yield a holder whose job is running" (or end the job) -> job_cancelled or a close before the report.
// Mutation: "dispatch goes on for a holder about to yield" -> implement1 starts in the tick the refresh ends, and B keeps the turn.
test("a holder mid refresh job keeps it: the job ends done on its own, then the answered park takes the turn", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED }, two: { stale: true } } });
  await h.until(() => h.jobStates(B)[0] === "refresh:running", "B's refresh job running");
  assert.equal(h.spec(A).state, "awaiting_you");
  h.signal(A);
  await h.step();
  assert.deepEqual(h.heldText(A), [`[Engine] answered: ${A}: approve; resumes after ${B}'s refresh job`]);
  assert.equal(queue.holder(h.eng.db, A), null, "`engine status` and the desk name no spec the answer does not wait for");
  const refresh = h.jobs(B)[0];
  for (let i = 0; h.jobs(B)[0].state === "running"; i++) {
    assert.ok(i < 100, "the refresh job ends");
    assert.equal(h.spec(B).state, "running", "B keeps the turn while its job runs");
    assert.equal(h.of("signal", A).length, 0);
    assert.deepEqual(h.backend.calls.filter((c) => c.method !== "start"), [], "no window closed before the report");
    await h.step();
  }
  assert.equal(h.jobs(B)[0].state, "done");
  assert.equal(h.of("job_done", B).filter((e) => e.job === refresh.id).length, 1);
  assert.deepEqual(["job_failed", "job_cancelled"].map((k) => h.of(k, B).length), [0, 0]);
  assert.deepEqual(h.jobStates(B), ["refresh:done", "implement1:pending"], "the next job waits: B is about to yield");
  assert.equal(h.of("signal", A).length, 0, "the turn passes on the following tick");
  await h.step();
  assert.equal(h.spec(B).state, "queued");
  assert.equal(h.of("signal", A).length, 1);
  await h.until(() => h.spec(B).state === "done", "B done");
  assert.equal(h.jobs(B).filter((j) => j.kind === "refresh").length, 1, "no second refresh");
  h.startedOnce(B);
  assert.ok(h.seq("spec_done", A) < h.seq("turn_returned", B));
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

// Mutation: "a queued spec always starts" (no return path) -> a second spec_started and metrics start for B.
test("the park parks again: the yielded holder returns to running without starting over, and then keeps the turn", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED_TWICE }, two: {} } });
  await answeredAtStart(h);
  await h.until(() => h.of("awaiting_you", A).length === 2, "A parked on its second gate");
  assert.equal(h.spec(B).state, "queued");
  await h.step();
  assert.equal(h.spec(B).state, "running");
  assert.equal(h.spec(B).position, 1);
  assert.deepEqual(h.jobStates(B), ["implement1:running"], "its pending job is dispatched, not created again");
  h.startedOnce(B);
  // B has started an implement job: it keeps the turn, and the line names it
  h.signal(A);
  await h.step();
  assert.equal(h.heldText(A).at(-1), `[Engine] answered: ${A}: approve; resumes after ${B}`);
  assert.equal(queue.holder(h.eng.db, A).id, B);
  await h.until(() => h.spec(A).state === "done", "A done");
  h.startedOnce(B);
  assert.equal(h.of("turn_yielded", B).length, 1);
  assert.equal(h.of("turn_returned", B).length, 1);
  assert.ok(h.seq("spec_done", B) < h.of("signal", A)[1].seq, "A's second answer waited for B");
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

// Mutation: "any holder yields" (the implement check dropped) -> B goes back to queued mid-implement.
test("a holder with an implement job started keeps the turn, and the answer_held line ends with its id", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED }, two: {} } });
  await h.until(() => h.jobStates(B)[0] === "implement1:running", "B's implement job running");
  h.signal(A);
  await h.step();
  assert.deepEqual(h.heldText(A), [`[Engine] answered: ${A}: approve; resumes after ${B}`]);
  assert.equal(queue.holder(h.eng.db, A).id, B);
  await h.step(2);
  assert.notEqual(h.spec(B).state, "queued");
  assert.equal(h.of("signal", A).length, 0);
  await h.until(() => h.spec(A).state === "done", "A done");
  assert.equal(h.of("turn_yielded").length, 0);
  assert.ok(h.seq("spec_done", B) < h.seq("signal", A));
});

// Mutation: "a holder that resumed from a park yields to any answer" -> A, resumed on the older answer, gives the turn
// to B at once: the two answers swap order.
test("a holder that resumed from a park keeps the turn against an answer given before it resumed", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED }, two: { tasks: GATED }, three: {} } });
  await h.until(() => h.jobStates(C)[0] === "implement1:running", "C's implement job running");
  assert.deepEqual([A, B].map((s) => h.spec(s).state), ["awaiting_you", "awaiting_you"]);
  h.signal(A);
  await h.step();
  h.signal(B);
  await h.step();
  await h.until(() => h.spec(B).state === "done", "B done");
  assert.equal(h.of("turn_yielded").length, 0);
  const order = [h.seq("spec_done", C), h.seq("signal", A), h.seq("spec_done", A), h.seq("signal", B)];
  assert.deepEqual(order, order.slice().sort((x, y) => x - y), `by seq: ${order}`);
});

// Mutation: "a spec that ever parked keeps the turn" (any `waits` row) -> B, back at work on its refresh job, is named
// as the spec the answer waits for, and A waits for all of B.
test("a holder that parked during its refresh job and went on yields to an answer given after that", async (t) => {
  const h = mk(t, { script: { refresh: PROMPTED }, specs: { one: { tasks: GATED }, two: { stale: true } } });
  await h.until(() => h.spec(B) && h.spec(B).state === "awaiting_you", "B parked at its worker's prompt");
  assert.equal(h.jobStates(B)[0], "refresh:running");
  await h.until(() => h.spec(B).state === "running", "B's worker went on");
  assert.equal(h.eng.db.prepare("SELECT COUNT(*) AS n FROM waits WHERE spec=?").get(B).n, 1, "B has parked once");
  assert.equal(h.jobStates(B)[0], "refresh:running");
  h.signal(A);
  await h.step();
  assert.deepEqual(h.heldText(A), [`[Engine] answered: ${A}: approve; resumes after ${B}'s refresh job`]);
  assert.equal(queue.holder(h.eng.db, A), null);
  await h.until(() => h.jobs(B)[0].state === "done", "B's refresh job done");
  assert.equal(h.of("signal", A).length, 0);
  await h.step();
  assert.equal(h.spec(B).state, "queued");
  assert.equal(h.of("signal", A).length, 1);
  await h.until(() => h.spec(B).state === "done", "B done");
  h.startedOnce(B);
  assert.ok(h.seq("spec_done", A) < h.seq("turn_returned", B));
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

// Mutation: "compare nothing: a resumed holder never yields" -> the line ends `resumes after <B>` and A waits for B.
// Mutation: "the line under a pause is `resumes next`" -> it promises the next tick for the whole pause.
test("a holder resumed on its own answer yields to an answer given after it resumed; under a pause the line says so", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED }, two: { tasks: GATED } } });
  await h.until(() => [A, B].every((s) => (h.spec(s) || {}).state === "awaiting_you"), "A and B parked on their gates");
  h.row("pause");
  await h.step();
  h.signal(B);
  await h.step();
  assert.equal(h.spec(B).state, "running", "the turn was free: B's answer is applied at once");
  h.signal(A);
  await h.step(3);
  assert.deepEqual(h.heldText(A), [`[Engine] answered: ${A}: approve; resumes after the pause`]);
  assert.equal(queue.holder(h.eng.db, A), null);
  assert.deepEqual([h.spec(B).state, h.of("turn_yielded").length, h.of("signal", A).length], ["running", 0, 0], "nothing yields while paused");
  h.row("resume");
  await h.until(() => h.spec(B).state === "done", "B done");
  h.startedOnce(B);
  const order = [h.seq("signal", B), h.seq("answer_held", A), h.seq("turn_yielded", B), h.seq("signal", A), h.seq("spec_done", A), h.seq("turn_returned", B), h.seq("spec_done", B)];
  assert.deepEqual(order, order.slice().sort((x, y) => x - y), `by seq: ${order}`);
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

// Mutation: "yield before the pause check" -> B is queued while paused. "return before the pause check" -> B runs again while paused.
test("while the engine is paused nothing yields and nothing returns", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED_TWICE }, two: {} } });
  await answeredAtStart(h);
  h.row("pause");
  await h.step(5);
  assert.equal(h.spec(B).state, "running", "no yield while paused");
  assert.deepEqual([h.of("turn_yielded").length, h.of("signal", A).length, h.of("dispatched", B).length], [0, 0, 0]);
  h.row("resume");
  await h.until(() => h.of("signal", A).length === 1, "A resumed after the pause");
  assert.equal(h.spec(B).state, "queued");
  await h.until(() => h.of("awaiting_you", A).length === 2, "A parked on its second gate");
  h.row("pause");
  await h.step(5);
  assert.equal(h.spec(B).state, "queued", "no return while paused");
  assert.deepEqual([h.of("turn_returned").length, h.of("dispatched", B).length], [0, 0]);
  h.row("resume");
  await h.until(() => h.spec(B).state === "done", "B done");
  h.startedOnce(B);
});

// The desk's edited card (`resumes when <holder> is done`) reads the holder from queue.holder, else from the line.
test("the desk's card never says the answer waits for the yielding holder to be done", async (t) => {
  const h = mk(t, { desk: true, specs: { one: { tasks: GATED }, two: { stale: true } } });
  await h.until(() => h.jobStates(B)[0] === "refresh:running" && h.eng.db.prepare("SELECT 1 FROM desk_cards WHERE type='question' AND spec=?").get(A), "B's refresh job running, A's card posted");
  h.signal(A);
  await h.step(2);
  const tails = h.cards().filter((c) => c.edit).map((c) => c.text.split("; ").at(-1));
  assert.deepEqual(tails, [`resumes when ${B}'s refresh job is done`]);
  await h.until(() => h.spec(B).state === "done", "B done");
  assert.equal(h.cards().filter((c) => c.text.includes(`resumes when ${B} is done`)).length, 0);
});

// Mutation: "no card edit for a line that names no spec" (answeredCards skips it) -> the card keeps its question text.
// A's card is up while B works; the answer lands in the tick C starts, before any job of C.
test("the desk edits the card of an answer that waits for no spec: it resumes next", async (t) => {
  const h = mk(t, { desk: true, specs: { one: { tasks: GATED }, two: {}, three: {} } });
  await h.until(() => (h.spec(B) || {}).state === "done", "B done");
  const card = h.posted()[0];
  assert.equal(h.posted().length, 1, "A's card");
  assert.equal(h.spec(C).state, "queued");
  h.signal(A);
  await h.step();
  assert.equal(h.spec(C).state, "running");
  assert.deepEqual(h.heldText(A), [`[Engine] answered: ${A}: approve; resumes next`]);
  const at = h.eng.db.prepare("SELECT answered_at FROM waits WHERE spec=?").get(A).answered_at;
  assert.deepEqual(h.edits(card.id), [{ id: card.id, type: "question", edit: true, buttons: [],
    text: `${card.text.split("\n")[0].replace(/^⏸/, "✅")}\n• answered approve at ${new Date(at * 1000).toISOString().slice(11, 16)}Z; resumes next` }]);
  await h.step();
  assert.equal(h.spec(C).state, "queued");
  assert.equal(h.of("signal", A).length, 1);
});

// The reviewer's case (fix round 1): an approval hold answered under a pause, behind a holder that yields. Mutation: "no
// card edit for a line that names no spec" -> for the whole pause the tapped card shows no answered line and no Change
// answer button.
test("under a pause the tapped hold card says it resumes after the pause and keeps its Change answer button", async (t) => {
  const h = mk(t, { desk: true, script: { implement1: BUSY }, specs: { one: {}, two: { stale: true } } });
  await h.until(() => h.jobStates(A)[0] === "implement1:running", "A's job at work");
  h.hold(A);
  await h.until(() => h.posted().length === 1 && h.jobStates(B)[0] === "refresh:running", "A parked with its card, B's refresh job running");
  const card = h.posted()[0];
  const tag = card.buttons[0].custom_id.split(":").pop();
  const tail = (c) => c.text.split("\n").at(-1).split("; ").slice(1).join("; ");
  const change = (c) => [{ label: "Change answer", style: 2, custom_id: `ab:desk:${c.id}:change:${tag}` }];
  h.row("pause");
  await h.step();
  await h.tap(card.buttons[0].custom_id);
  assert.deepEqual(h.heldText(A), [`[Engine] answered: ${A}: approve; resumes after the pause and ${B}'s refresh job`]);
  assert.equal(tail(h.edits(card.id).at(-1)), `resumes after the pause and ${B}'s refresh job`);
  assert.deepEqual(h.edits(card.id).at(-1).buttons, change(card));
  await h.until(() => h.jobs(B)[0].state === "done", "B's refresh job done");
  await h.step(3);
  assert.deepEqual([h.spec(B).state, h.of("turn_yielded").length, h.of("signal", A).length], ["running", 0, 0], "nothing yields while paused");
  // the button works: a fresh card, and its tap replaces the answer; B runs no job now
  await h.tap(change(card)[0].custom_id);
  const fresh = h.posted()[1];
  assert.ok(fresh, "a fresh card for the same wait");
  await h.tap(fresh.buttons[0].custom_id);
  assert.equal(h.heldText(A).at(-1), `[Engine] answered: ${A}: approve; resumes after the pause (replaces approve)`);
  assert.equal(tail(h.edits(fresh.id).at(-1)), "resumes after the pause");
  assert.deepEqual(h.edits(fresh.id).at(-1).buttons, change(fresh));
  h.row("resume");
  await h.until(() => h.of("signal", A).length === 1, "A resumed after the pause");
  assert.equal(h.spec(B).state, "queued");
  await h.step();
  assert.deepEqual(h.edits(fresh.id).at(-1), { id: fresh.id, type: "question", edit: true, buttons: [], text: `${card.text.split("\n")[0].replace(/^⏸/, "✅")}\n• answered approve; resumed` });
});

// ---- leak check ----------------------------------------------------------------------------------------------------

test("leak check: the real engine directory was not touched", () => {
  const real = path.join(os.homedir(), ".local/state/agent-board/engine");
  assert.equal(fs.existsSync(real) && fs.readdirSync(real).some((f) => f.startsWith(`${PROJECT}.`)), false);
});
