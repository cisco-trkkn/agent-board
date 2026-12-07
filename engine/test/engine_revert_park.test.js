"use strict";
// The revert park (engine git safety, task 4): a spec that fails after its merge went red reverts that merge, and a
// revert that is refused parks the spec on `core:revert` (approve|fail) instead of ending it. In-process core with an
// injected clock, the fake backend, the real command line (cli.main) for `engine signal` and `engine rebuild --check`,
// and a scratch TC_ENGINE_DIR/TC_STATE. The stub tests script the revert's answers; the last two tests run the real
// integrate.js on a scratch git repo. Nothing here opens ~/.local/state/agent-board or a tmux server.
// Task 5 adds `engine drop` of such a spec: the same revert first, and the same park when it is refused.
// TC_DESK=0, but for the desk skip test (a fake model, no window).
//
// Mutations run for these guards (each made the named test fail):
//   the revert's result read for "waiting" alone (the code before this task)   fails all 11 tests here
//   the park's event without its cause                                         fails "a revert that parks" (the event's cause)
//   the park's event without its cause and pump without its check              fails "a restart while the revert park is open" too (the revert runs again)
//   the retry's `done` without the stored outcome                              fails "approve: the revert runs again" and 5 more
//   fail's `done` reverts like any failed outcome                              fails "fail: the spec ends with the refused outcome" and 3 more
//   a throwing revert not caught                                               fails "a revert that throws" (halted)
//   integrateOnly without the core:revert step                                 fails "the answer to a revert park is applied at once"
//   pump without the open-revert-park check                                    fails "an input that comes while the revert park is open"
//   the revert park opened with park() alone (no close of the open question)   fails "a desk skip of a spec parked after its red merge"
//   a drop's revert park stored without `dropped`, or its approve as a plain done   fails the 3 "drop ..." tests with an approve and the real-git drop
//   a drop's revert asked only for a failed outcome text                         fails the 4 "drop ..." tests and the real-git drop
// A restart with the park open is guarded twice: the park's event counts as the `done` command applied (its cause), and
// pump applies nothing while the park is open. Either alone keeps the revert from running again.
process.env.TC_DESK = "0";
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "AGENT_BOARD_LEAD", "TC_SESSION", "TC_PROJECT"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { tmpEnv, homeChannel, gitRepo } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const policy = require("../lib/engine/policy");
const steps = require("../lib/engine/steps");
const dbm = require("../lib/engine/db");
const cli = require("../lib/engine/cli");

const SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const LEAD = "docs/superpowers/specs/2026-01-03-lead-design.md";
const MERGE = "0123456789abcdef0123456789abcdef01234567";
const sha12 = (s) => s.slice(0, 12);

const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const PASS = report({ verdict: "pass", findings: [] });
const DECIDE = (decision) => report({ decision, ruling: `ruling ${decision}`, cost_if_wrong: `cost of ${decision}`,
  ...(decision === "park" ? { recommend: { option: "fail", why: "the plan is wrong", confidence: "high" } } : {}) });
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }];
const TASKS = [{ subject: "T1", description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\`` }];
// the run up to the red merge: one task, its review, the final review, then the architect's decision on the red result
const scriptFor = (decision) => ({ implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS), architect: worker(DECIDE(decision)) });

const FAILED = "failed — ruling fail_spec"; // what the spec was ending with when its revert was refused
const refused = (merge) => `failed — the revert of ${sha12(merge)} was refused; the red merge is still on main`;
// the revert park, as integrate.revert returns it
const PARK = { outcome: "parked", question: `revert of ${SPEC}'s merge ${sha12(MERGE)} not done: the main checkout is mid-change: CHERRY_PICK_HEAD aaaaaaaaaaaa in progress`,
  recommendation: policy.SITE_RECS.revert_blocked, options: "approve|fail", merge: MERGE };
const REVERTED = { outcome: "reverted", merge: MERGE };
const KEPT = "kept spec-demo"; // a drop's outcome that is no failure: its revert does not depend on the text

// What every harness shares: the ticks, the rows, the real command line.
function face(h) {
  const db = () => h.eng.db;
  return Object.assign(h, {
    async ticks(n = 1) { for (let i = 0; i < n; i++) { h.clock.t += 5; await h.eng.tick(); } },
    async until(pred, what) {
      for (let i = 0; i < 400 && !pred(); i++) await h.ticks(1);
      assert.ok(pred(), `not reached: ${what}; halted ${h.eng.halted}; events ${db().prepare("SELECT kind, detail FROM events ORDER BY seq DESC LIMIT 8").all().map((e) => `${e.kind} ${e.detail.slice(0, 160)}`).join(" // ")}`);
    },
    spec: (id = SPEC) => db().prepare("SELECT * FROM specs WHERE id=?").get(id),
    wait: () => inbox.openWaitFor(db(), SPEC),
    waits: () => db().prepare("SELECT * FROM waits WHERE spec=? ORDER BY rowid").all(SPEC),
    of: (kind) => db().prepare("SELECT * FROM events WHERE spec=? AND kind=? ORDER BY seq").all(SPEC, kind).map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    locks: () => db().prepare("SELECT COUNT(*) AS n FROM locks").get().n,
    parked: () => h.spec().state === "awaiting_you" && (h.wait() || {}).step === "core:revert",
    // the real command line, in this process: {rc, out, err}
    async cli(args) {
      let out = "";
      let err = "";
      const rc = await cli.main([...args, "--project", "demo"], { out: (s) => { out += `${s}\n`; }, err: (s) => { err += s; }, cwd: h.repo });
      return { rc, out, err };
    },
    async signal(answer, note) {
      const r = await h.cli(["signal", SPEC, answer, ...(note ? ["--note", note] : [])]);
      assert.deepEqual([r.rc, r.err], [0, ""]);
    },
    // `engine drop`
    async drop(outcome) {
      const r = await h.cli(["drop", SPEC, "--outcome", outcome]);
      assert.deepEqual([r.rc, r.err], [0, ""]);
    },
    // `engine rebuild --check`: every row the test's run wrote replays from its events
    async replays() {
      const r = await h.cli(["rebuild", "--check"]);
      assert.deepEqual([r.rc, r.out.trim(), r.err], [0, "replay matches the live tables", ""]);
    },
    // the spec's end: done with the outcome, one end event, the finalize once with that outcome, no lock left
    ended(outcome) {
      assert.deepEqual([h.spec().state, h.spec().outcome], ["done", outcome]);
      assert.deepEqual(h.of("fail_spec").map((e) => e.detail.outcome), [outcome]);
      assert.equal(h.of("spec_done").length, 0);
      assert.equal(h.wait(), null);
      assert.equal(h.locks(), 0);
      assert.equal(h.eng.halted, null);
    },
    // the spec's end by a drop: done with the drop's outcome, one spec_dropped by the user and no other end event
    dropped(outcome) {
      assert.deepEqual([h.spec().state, h.spec().outcome], ["done", outcome]);
      assert.deepEqual(h.of("spec_dropped").map((e) => [e.detail.outcome, e.detail.by]), [[outcome, "user"]]);
      assert.equal(h.of("fail_spec").length + h.of("spec_done").length, 0);
      assert.equal(h.wait(), null);
      assert.equal(h.locks(), 0);
      assert.equal(h.eng.halted, null);
    },
  });
}

// The core with a scripted revert: `o.reverts` are its answers in order (the last one repeats); a function is called, so
// it can throw. The integrate is red after its merge, and the architect's decision (`o.decision`) follows.
function mk(t, o = {}) {
  const env = tmpEnv();
  if (o.desk) homeChannel("demo"); // the desk is on for a project with a home channel only
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "erevert-"));
  fs.mkdirSync(path.join(repo, "docs/superpowers/plans"), { recursive: true });
  fs.mkdirSync(path.join(repo, "docs/superpowers/specs"), { recursive: true });
  fs.writeFileSync(path.join(repo, `${PLAN}.tasks.json`), JSON.stringify({ tasks: TASKS }));
  fs.writeFileSync(path.join(repo, SPEC), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: 1000 };
  const answers = o.reverts || [REVERTED];
  const h = { env, repo, clock, reverts: 0, finals: [], finalOpts: [] };
  const desk = o.desk ? { desk: true, deskModel: { call: () => ({ error: "no model in this test" }) }, deskLead: { occupied: () => ({ busy: true }) } } : {};
  h.start = () => {
    h.eng = core.start({
      project: "demo", repo, backend: fake.createBackend({ script: scriptFor(o.decision || "fail_spec"), now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
      // as integrate.js leaves a red merge: its done `merge` step, then the result
      integrate: async (spec) => {
        steps.run(h.eng.db, { key: "merge:spec-demo@base", spec: spec.id, kind: "merge", facts: { branch: "spec-demo", target: "main" } },
          () => ({ branch: "spec-demo", target: "main", merge: MERGE }), { now: () => clock.t });
        return { outcome: "tests_red", merge: MERGE };
      },
      revert: async () => { const a = answers[Math.min(h.reverts, answers.length - 1)]; h.reverts += 1; return typeof a === "function" ? a() : a; },
      finalize: async (spec, outcome, opts) => { h.finals.push(outcome); h.finalOpts.push(opts); },
      tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; }, ...desk,
    });
  };
  h.stop = () => h.eng.stop();
  h.restart = async () => { h.stop(); h.start(); await h.eng.resume(); };
  h.add = () => h.eng.addSpec({ id: SPEC, plan: PLAN, worktree: repo, branch: "spec-demo", integration: "merge", push: 0, batch: null });
  h.start();
  t.after(() => { h.eng.stop(); env.restore(); fs.rmSync(repo, { recursive: true, force: true }); });
  return face(h);
}

// ---- the park ----------------------------------------------------------------------------------------------------

test("a revert that parks: the spec waits on core:revert with approve|fail, holds no lock and is not finalized", async (t) => {
  const h = mk(t, { reverts: [PARK] });
  h.add();
  await h.until(() => h.reverts === 1, "the revert is asked");
  await h.ticks(3);
  assert.equal(h.spec().state, "awaiting_you");
  const w = h.wait();
  assert.deepEqual([w.step, w.options, w.question, w.kind], ["core:revert", "approve|fail", PARK.question, "stop_class"]);
  assert.deepEqual(JSON.parse(w.recommendation), policy.SITE_RECS.revert_blocked);
  // the park's event is the `done` command's own (its cause is the input that ended the spec) and keeps what the end needs
  const asked = h.of("awaiting_you").at(-1);
  assert.deepEqual(asked.detail.stored, { outcome: FAILED, merge: MERGE });
  assert.equal(asked.detail.cause, h.of("architect_decision").at(-1).seq);
  assert.equal(h.locks(), 0);
  assert.deepEqual(h.finals, [], "not finalized while it waits");
  assert.equal(h.of("fail_spec").length, 0);
  assert.equal(h.reverts, 1, "a refused revert is not tried again until it is approved");
  assert.equal(h.eng.halted, null);
  await h.replays();
});

test("approve: the revert runs again, and the spec ends with the outcome it was ending with, finalized once", async (t) => {
  const h = mk(t, { reverts: [PARK, REVERTED] });
  h.add();
  await h.until(h.parked, "parked on the revert");
  await h.signal("approve");
  await h.until(() => h.spec().state === "done", "the spec ends");
  h.ended(FAILED);
  assert.deepEqual(h.finals, [FAILED]);
  assert.equal(h.reverts, 2);
  await h.replays();
});

test("approve while the revert is still refused: the spec parks again on a new question, then ends once the revert is done", async (t) => {
  const h = mk(t, { reverts: [PARK, PARK, REVERTED] });
  h.add();
  await h.until(h.parked, "parked on the revert");
  const first = h.wait().id;
  await h.signal("approve");
  await h.until(() => h.parked() && h.wait().id !== first, "parked again");
  await h.ticks(3);
  assert.deepEqual(h.waits().map((w) => [w.step, w.answer]), [["core:revert", "approve"], ["core:revert", null]]);
  assert.deepEqual([h.finals, h.reverts, h.locks()], [[], 2, 0]);
  await h.signal("approve");
  await h.until(() => h.spec().state === "done", "the spec ends");
  h.ended(FAILED);
  assert.deepEqual([h.finals, h.reverts], [[FAILED], 3]);
  await h.replays();
});

test("fail: the spec ends with the refused outcome, finalized once, and the revert is not tried again", async (t) => {
  const h = mk(t, { reverts: [PARK] });
  h.add();
  await h.until(h.parked, "parked on the revert");
  await h.signal("fail");
  await h.until(() => h.spec().state === "done", "the spec ends");
  h.ended(refused(MERGE));
  assert.equal(h.spec().outcome, "failed — the revert of 0123456789ab was refused; the red merge is still on main");
  assert.deepEqual(h.finals, [refused(MERGE)]);
  assert.equal(h.reverts, 1);
  await h.replays();
});

test("a revert that throws parks the same way and never halts the engine", async (t) => {
  const h = mk(t, { reverts: [() => { throw new Error("boom"); }] });
  h.add();
  await h.until(() => h.reverts === 1, "the revert is asked");
  await h.ticks(3);
  assert.equal(h.eng.halted, null);
  assert.equal(h.spec().state, "awaiting_you");
  const w = h.wait();
  assert.deepEqual([w.step, w.options, w.question, w.kind], ["core:revert", "approve|fail", `revert of ${SPEC}'s merge not done: boom`, "stop_class"]);
  assert.deepEqual(JSON.parse(w.recommendation), policy.SITE_RECS.revert_blocked);
  assert.deepEqual([h.finals, h.reverts, h.locks()], [[], 1, 0]);
  assert.equal(h.eng.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='engine_error'").get().n, 0);
  await h.signal("fail"); // the merge it names is the red result's own
  await h.until(() => h.spec().state === "done", "the spec ends");
  h.ended(refused(MERGE));
  assert.deepEqual([h.finals, h.reverts], [[refused(MERGE)], 1]);
  await h.replays();
});

// ---- restarts ----------------------------------------------------------------------------------------------------

test("a restart while the revert park is open, an approve given while no engine runs, and a restart before the retry is done reach the same end", async (t) => {
  let locked = true; // the main lock is another spec's: the approved retry waits, tick after tick
  const h = mk(t, { reverts: [PARK, () => (locked ? { outcome: "waiting", merge: MERGE } : REVERTED)] });
  h.add();
  await h.until(h.parked, "parked on the revert");
  const asked = h.wait().id;
  await h.restart();
  await h.ticks(3);
  assert.equal(h.reverts, 1, "the restarted engine does not try the revert again");
  assert.ok(h.parked() && h.wait().id === asked, "the same question stays open");
  h.stop();
  await h.signal("approve"); // the answer waits in the inbox for the next engine
  h.start();
  await h.eng.resume();
  await h.until(() => h.reverts > 1, "the retry");
  await h.ticks(2);
  assert.notEqual(h.spec().state, "done", "the retry waits for the main lock");
  assert.equal(h.of("signal").length, 1, "the approve is applied");
  assert.equal(await h.eng.finish(), false, "a revert that waits keeps the queue open");
  await h.restart(); // the approve is applied, its revert is not done
  const waited = h.reverts;
  locked = false;
  await h.until(() => h.spec().state === "done", "the spec ends");
  h.ended(FAILED);
  assert.deepEqual(h.finals, [FAILED]);
  assert.equal(h.reverts, waited + 1, "the restarted engine asks the revert once more, and it is done");
  assert.equal(h.of("ruling").filter((e) => e.detail.by === "user").length, 1, "no command of the answer is applied twice");
  await h.replays();
});

test("fail given while no engine runs ends the spec at the next start", async (t) => {
  const h = mk(t, { reverts: [PARK] });
  h.add();
  await h.until(h.parked, "parked on the revert");
  h.stop();
  await h.signal("fail");
  h.start();
  await h.eng.resume();
  await h.until(() => h.spec().state === "done", "the spec ends");
  h.ended(refused(MERGE));
  assert.deepEqual([h.finals, h.reverts], [[refused(MERGE)], 1]);
  await h.replays();
});

// ---- the park among the spec's other inputs and the queue's other specs ---------------------------------------------

// The user fails the architect's park, so the spec is parked (not integrating) when its revert is refused. A lead-run
// spec then takes the turn: the revert needs the main lock, never the turn.
test("the answer to a revert park is applied at once while another spec holds the turn", async (t) => {
  const h = mk(t, { decision: "park", reverts: [PARK, REVERTED] });
  h.add();
  await h.until(() => h.spec().state === "awaiting_you", "the architect parks");
  assert.match(h.wait().step, /^architect:tests_red_after_merge:/);
  await h.signal("fail", "red on main");
  await h.until(h.parked, "parked on the revert");
  h.eng.addSpec({ id: LEAD, runner: "lead", plan: null, worktree: null, branch: null, integration: "keep", push: 0, batch: null });
  await h.until(() => h.spec(LEAD).state === "running", "the lead-run spec takes the turn");
  await h.signal("approve");
  await h.ticks(2);
  assert.equal(h.of("answer_held").length, 0, "the approve does not wait for the turn");
  h.ended("failed — red on main");
  assert.deepEqual([h.finals, h.reverts], [["failed — red on main"], 2]);
  assert.equal(h.spec(LEAD).state, "running");
  await h.replays();
});

// A job still at work when a desk skip ends its spec reports after the park: its input must not end the spec some other
// way, or ask the revert again. The input here is written as the drain would write it.
test("an input that comes while the revert park is open applies no command", async (t) => {
  const h = mk(t, { reverts: [PARK] });
  h.add();
  await h.until(h.parked, "parked on the revert");
  const asked = h.wait().id;
  dbm.tx(h.eng.db, () => dbm.event(h.eng.db, { spec: SPEC, kind: "signal", step: "architect:tests_red_after_merge:late", answer: "fail", question: "q", wait: "w" }));
  await h.ticks(3);
  assert.equal(h.reverts, 1, "the revert is not asked again");
  assert.ok(h.parked() && h.wait().id === asked, "the same question stays open");
  assert.deepEqual(h.finals, []);
  await h.signal("fail");
  await h.until(() => h.spec().state === "done", "the spec ends");
  h.ended(refused(MERGE));
  await h.replays();
});

// A desk skip ends a spec through the same `done` (core skipSpec). The spec is parked on the architect's question about
// its red merge: one open question per spec, so that one is closed and the revert park takes its place.
test("a desk skip of a spec parked after its red merge: its question is closed and the revert park opens with the skip's outcome", async (t) => {
  const SKIP = "failed — skipped by the user";
  const h = mk(t, { desk: true, decision: "park", reverts: [PARK, REVERTED] });
  h.add();
  await h.until(() => h.spec().state === "awaiting_you", "the architect parks");
  const row = { key: `skip:${SPEC}`, value: SKIP, updated_at: h.clock.t };
  dbm.tx(h.eng.db, () => { dbm.put(h.eng.db, "desk_state", row); dbm.event(h.eng.db, { kind: "test_seed", rows: [{ table: "desk_state", row }] }); });
  await h.ticks(2);
  assert.ok(h.parked(), `parked on the revert: ${JSON.stringify(h.spec())}`);
  assert.deepEqual(h.waits().map((w) => [w.step.split(":").slice(0, 2).join(":"), w.answer]), [["architect:tests_red_after_merge", "closed"], ["core:revert", null]]);
  assert.equal(h.wait().question, PARK.question);
  assert.equal(h.eng.db.prepare("SELECT value FROM desk_state WHERE key=?").get(`skip:${SPEC}`).value, null, "the skip is taken");
  assert.deepEqual([h.finals, h.reverts], [[], 1]);
  await h.signal("approve");
  await h.until(() => h.spec().state === "done", "the spec ends");
  h.ended(SKIP);
  assert.deepEqual([h.finals, h.reverts], [[SKIP], 2]);
  await h.replays();
});

// ---- a drop whose revert is refused (task 5) -----------------------------------------------------------------------
//
// `engine drop` of a spec parked after its red merge reverts that merge first (engine_drop.test.js). A revert that is
// refused parks the spec here too: its open question is answered `dropped` and the revert park takes its place.

test("drop of a spec parked after its red merge, the revert refused: the revert park opens with the drop's outcome; approve retries and completes the drop", async (t) => {
  const h = mk(t, { decision: "park", reverts: [PARK, REVERTED] });
  h.add();
  await h.until(() => h.spec().state === "awaiting_you", "the architect parks");
  await h.drop(KEPT);
  await h.until(h.parked, "parked on the revert");
  await h.ticks(3);
  assert.deepEqual(h.waits().map((w) => [w.step.split(":").slice(0, 2).join(":"), w.answer]), [["architect:tests_red_after_merge", "dropped"], ["core:revert", null]]);
  const w = h.wait();
  assert.deepEqual([w.options, w.question, w.kind], ["approve|fail", PARK.question, "stop_class"]);
  // the park's event is the drop's own command (its cause is the accepted drop) and keeps that the end is a drop
  const asked = h.of("awaiting_you").at(-1);
  assert.deepEqual(asked.detail.stored, { outcome: KEPT, merge: MERGE, dropped: true });
  assert.equal(asked.detail.cause, h.of("drop_accepted").at(-1).seq);
  assert.deepEqual([h.finals, h.reverts, h.locks(), h.of("spec_dropped").length], [[], 1, 0, 0]);
  await h.replays();
  await h.signal("approve");
  await h.until(() => h.spec().state === "done", "the spec ends");
  h.dropped(KEPT);
  assert.deepEqual([h.finals, h.finalOpts, h.reverts], [[KEPT], [{ dropped: true }], 2]);
  await h.replays();
});

test("drop of a spec parked after its red merge, the revert refused, then fail: the spec ends with the refused outcome and no spec_dropped", async (t) => {
  const h = mk(t, { decision: "park", reverts: [PARK] });
  h.add();
  await h.until(() => h.spec().state === "awaiting_you", "the architect parks");
  await h.drop(KEPT);
  await h.until(h.parked, "parked on the revert");
  await h.signal("fail");
  await h.until(() => h.spec().state === "done", "the spec ends");
  h.ended(refused(MERGE));
  assert.equal(h.of("spec_dropped").length, 0);
  assert.deepEqual([h.finals, h.finalOpts, h.reverts], [[refused(MERGE)], [undefined], 1]);
  await h.replays();
});

// A spec already parked on the revert of its red merge (it was ending as failed): a drop asks the revert again.
test("drop of a spec parked on core:revert: the revert is asked again, and a second refusal opens a new revert park with the drop's outcome", async (t) => {
  const h = mk(t, { reverts: [PARK, PARK, REVERTED] });
  h.add();
  await h.until(h.parked, "parked on the revert");
  const first = h.wait().id;
  await h.drop(KEPT);
  await h.until(() => h.parked() && h.wait().id !== first, "parked again");
  assert.deepEqual(h.waits().map((w) => [w.step, w.answer]), [["core:revert", "dropped"], ["core:revert", null]]);
  assert.deepEqual(h.of("awaiting_you").at(-1).detail.stored, { outcome: KEPT, merge: MERGE, dropped: true });
  assert.deepEqual([h.finals, h.reverts], [[], 2]);
  await h.signal("approve");
  await h.until(() => h.spec().state === "done", "the spec ends");
  h.dropped(KEPT);
  assert.deepEqual([h.finals, h.reverts], [[KEPT], 3]);
  await h.replays();
});

test("a restart while a drop's revert park is open, an approve given while no engine runs, and a restart before the retry is done reach the same end", async (t) => {
  let locked = true; // the main lock is another spec's: the approved retry waits, tick after tick
  const h = mk(t, { decision: "park", reverts: [PARK, () => (locked ? { outcome: "waiting", merge: MERGE } : REVERTED)] });
  h.add();
  await h.until(() => h.spec().state === "awaiting_you", "the architect parks");
  await h.drop(KEPT);
  await h.until(h.parked, "parked on the revert");
  const asked = h.wait().id;
  await h.restart();
  await h.ticks(3);
  assert.equal(h.reverts, 1, "the restarted engine does not try the revert again");
  assert.ok(h.parked() && h.wait().id === asked, "the same question stays open");
  h.stop();
  await h.signal("approve"); // the answer waits in the inbox for the next engine
  h.start();
  await h.eng.resume();
  await h.until(() => h.reverts > 1, "the retry");
  await h.ticks(2);
  assert.notEqual(h.spec().state, "done", "the retry waits for the main lock");
  assert.equal(await h.eng.finish(), false, "a revert that waits keeps the queue open");
  await h.restart(); // the approve is applied, its revert is not done
  const waited = h.reverts;
  locked = false;
  await h.until(() => h.spec().state === "done", "the spec ends");
  h.dropped(KEPT);
  assert.deepEqual([h.finals, h.finalOpts], [[KEPT], [{ dropped: true }]]);
  assert.equal(h.reverts, waited + 1, "the restarted engine asks the revert once more, and it is done");
  assert.equal(h.of("ruling").filter((e) => e.detail.by === "user").length, 1, "no command of the answer is applied twice");
  await h.replays();
});

// ---- the real revert ---------------------------------------------------------------------------------------------

// The core with the real integrate.js (no injected integrate, revert or finalize) on a scratch repo: a `merge` spec
// whose project tests are red on main, so its merge lands and its post-merge run is red.
function real(t) {
  const env = tmpEnv();
  const g = gitRepo();
  const gate = path.join(env.root, "gate");
  fs.mkdirSync(gate);
  fs.mkdirSync(path.join(g.dir, "docs/superpowers"), { recursive: true });
  fs.writeFileSync(path.join(g.dir, "docs/superpowers/engine.json"), JSON.stringify({ test: `[ ! -f "${gate}/red-$(git rev-parse --abbrev-ref HEAD)" ]` }));
  fs.writeFileSync(path.join(g.dir, ".gitignore"), ".superpowers/\n");
  g.git("add", "docs/superpowers/engine.json", ".gitignore");
  g.git("commit", "-q", "-m", "engine.json");
  const wt = path.join(env.root, "wt");
  g.git("worktree", "add", "-q", "-b", "spec-demo", wt, "main");
  fs.mkdirSync(path.join(wt, "docs/superpowers/plans"), { recursive: true });
  fs.mkdirSync(path.join(wt, "docs/superpowers/specs"), { recursive: true });
  fs.writeFileSync(path.join(wt, `${PLAN}.tasks.json`), JSON.stringify({ tasks: TASKS }));
  fs.writeFileSync(path.join(wt, SPEC), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  fs.writeFileSync(path.join(wt, "feature.txt"), "feature\n");
  cp.execFileSync("git", ["-C", wt, "add", "docs", "feature.txt"]);
  cp.execFileSync("git", ["-C", wt, "commit", "-q", "-m", "feat"]);
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const clock = { t: 1000 };
  const h = { env, g, repo: g.dir, wt, clock };
  h.eng = core.start({ project: "demo", repo: g.dir, backend: fake.createBackend({ script: scriptFor("park"), now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; } });
  h.add = () => h.eng.addSpec({ id: SPEC, plan: PLAN, worktree: wt, branch: "spec-demo", integration: "merge", push: 0, batch: null });
  h.red = () => fs.writeFileSync(path.join(gate, "red-main"), "");
  t.after(() => { h.eng.stop(); g.cleanup(); env.restore(); });
  return face(h);
}

// The user's own cherry-pick under way in the main checkout, as git leaves it at a conflict. -> the commit it picks.
function userCherryPick(g) {
  const commit = (text, msg) => { fs.writeFileSync(path.join(g.dir, "other.txt"), text); g.git("add", "other.txt"); g.git("commit", "-q", "-m", msg); return g.git("rev-parse", "HEAD").trim(); };
  commit("base\n", "base");
  g.git("checkout", "-q", "-b", "side");
  const side = commit("side\n", "side");
  g.git("checkout", "-q", "main");
  commit("main\n", "main");
  const pick = cp.spawnSync("git", ["-C", g.dir, "cherry-pick", "side"], { encoding: "utf8" });
  assert.match(`${pick.stdout}${pick.stderr}`, /CONFLICT/);
  return side;
}

test("real git: a user's cherry-pick blocks the revert, the spec parks and the cherry-pick is left under way; after its abort and approve the revert is on main", async (t) => {
  const h = real(t);
  const g = h.g;
  const state = () => ({ pick: g.git("rev-parse", "CHERRY_PICK_HEAD").trim(), head: g.git("rev-parse", "HEAD").trim(), status: g.git("status", "--porcelain") });
  h.red();
  h.add();
  await h.until(() => h.spec().state === "awaiting_you", "the architect parks on the red merge");
  const merge = h.of("integrated")[0].detail.merge;
  assert.equal(g.git("rev-parse", "main").trim(), merge, "the red merge is on main");
  const side = userCherryPick(g);
  const before = state();
  assert.equal(before.pick, side);
  await h.signal("fail", "red on main");
  await h.until(() => (h.wait() || {}).step === "core:revert" || h.spec().state === "done", "the revert is asked");
  await h.ticks(2);
  assert.ok(h.parked(), `parked on the revert: ${JSON.stringify(h.spec())}`);
  const w = h.wait();
  assert.deepEqual([w.options, w.question],
    ["approve|fail", `revert of ${SPEC}'s merge ${sha12(merge)} not done: the main checkout is mid-change: CHERRY_PICK_HEAD ${sha12(side)} in progress`]);
  assert.deepEqual(state(), before, "the user's cherry-pick is as it was");
  assert.equal(h.locks(), 0);
  assert.equal(h.eng.db.prepare("SELECT COUNT(*) AS n FROM steps WHERE spec=? AND kind IN ('commit_ledger','metrics_record')").get(SPEC).n, 0, "not finalized while it waits");
  assert.equal(h.eng.halted, null);
  g.git("cherry-pick", "--abort");
  await h.signal("approve");
  await h.until(() => h.spec().state === "done", "the spec ends");
  h.ended("failed — red on main");
  assert.equal(g.git("log", "-1", "--format=%s", "main").trim(), `Revert merge ${sha12(merge)}`);
  assert.ok(!g.git("ls-tree", "-r", "--name-only", "main").split("\n").includes("feature.txt"), "the merge's change is gone from main");
  assert.equal(g.git("show", "main:other.txt"), "main\n", "the user's commits stay");
  assert.equal(g.git("status", "--porcelain"), "");
  await h.replays();
});


const hasLedger = (g, ref) => g.git("log", "--format=%B%x00", ref).split("\0").some((m) => m.split("\n").includes(`Engine-Step: commit_ledger:${SPEC}`));

test("real git: a drop of a red spec while a user's cherry-pick is under way parks on the revert and leaves the red merge on main; after its abort and approve the revert is on main and the spec is dropped", async (t) => {
  const h = real(t);
  const g = h.g;
  const state = () => ({ pick: g.git("rev-parse", "CHERRY_PICK_HEAD").trim(), head: g.git("rev-parse", "HEAD").trim(), status: g.git("status", "--porcelain") });
  const onMain = (file) => g.git("ls-tree", "-r", "--name-only", "main").split("\n").includes(file);
  h.red();
  h.add();
  await h.until(() => h.spec().state === "awaiting_you", "the architect parks on the red merge");
  const merge = h.of("integrated")[0].detail.merge;
  assert.equal(g.git("rev-parse", "main").trim(), merge, "the red merge is on main");
  const side = userCherryPick(g);
  const before = state();
  assert.equal(before.pick, side);
  await h.drop(KEPT);
  await h.until(() => (h.wait() || {}).step === "core:revert" || h.spec().state === "done", "the revert is asked");
  await h.ticks(2);
  assert.ok(h.parked(), `parked on the revert: ${JSON.stringify(h.spec())}`);
  const w = h.wait();
  assert.deepEqual([w.options, w.question],
    ["approve|fail", `revert of ${SPEC}'s merge ${sha12(merge)} not done: the main checkout is mid-change: CHERRY_PICK_HEAD ${sha12(side)} in progress`]);
  assert.deepEqual(state(), before, "the user's cherry-pick is as it was");
  assert.ok(onMain("feature.txt") && !g.git("log", "--format=%s", "main").includes("Revert merge"), "the red merge stays on main");
  assert.deepEqual([h.locks(), h.of("spec_dropped").length], [0, 0]);
  assert.equal(h.eng.db.prepare("SELECT COUNT(*) AS n FROM steps WHERE spec=? AND kind IN ('commit_ledger','metrics_record')").get(SPEC).n, 0, "not finalized while it waits");
  g.git("cherry-pick", "--abort");
  await h.signal("approve");
  await h.until(() => h.spec().state === "done", "the spec ends");
  h.dropped(KEPT);
  assert.equal(g.git("log", "-1", "--format=%s", "main").trim(), `Revert merge ${sha12(merge)}`, "the revert is main's last commit");
  assert.ok(!onMain("feature.txt"), "the merge's change is gone from main");
  assert.equal(g.git("show", "main:other.txt"), "main\n", "the user's commits stay");
  assert.equal(g.git("status", "--porcelain"), "");
  // the dropped spec's own end: its ledger on its branch, never on main, and its worktree kept
  assert.ok(hasLedger(g, "spec-demo") && !hasLedger(g, "main"), "the ledger commit is on the spec branch alone");
  assert.ok(fs.existsSync(path.join(h.wt, "feature.txt")), "the worktree is kept");
  await h.replays();
});
