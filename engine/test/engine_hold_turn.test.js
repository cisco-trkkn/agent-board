"use strict";
// Today's path (TC_DESK=0): these tests pin the engine's own feed tiers; the desk's own tests are desk_*.test.js.
process.env.TC_DESK = "0";
// An approval hold keeps the spec's turn for HOLD_KEEP_TURN_S before it hands over (S1 spec, "Added 2026-12-10").
// The harness is engine_holds_core.test.js's, with a second spec B and a backend that can adopt.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { tmpEnv } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const rebuild = require("../lib/engine/rebuild");
const lead = require("../lib/engine/lead");
const steps = require("../lib/engine/steps");

const PROJECT = "holdturnt";
const SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const SPEC_B = "docs/superpowers/specs/2026-01-02-other-design.md";
const PLAN_B = "docs/superpowers/plans/2026-01-02-other.md";
const HOLD_BIN = path.join(__dirname, "..", "bin", "hold.js");
const HELD = "demo:implement1:1";
const HELD_B = "other:implement1:1";
const RESUMED = "demo:implement1:2";
const APPROVE_TEXT = (id) => `approval ${id} granted: retry the held call exactly as before`;
const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const BLOCKED = (id) => report({ status: "blocked", commits: [], concerns: [`awaiting approval ${id}`] });
const BUSY = [{ status: "busy", at: 1 }];

const task = (subject) => ({
  subject,
  description: `Do ${subject}.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\``,
});

// A session is resumed only while its transcript shows a small context (engine_fix_session.test.js): a canned one,
// where Claude Code would keep it.
function smallSession(root, session) {
  const dir = path.join(root, "-scratch-slug");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${session}.jsonl`),
    JSON.stringify({ type: "assistant", isSidechain: false, requestId: "r1", message: { usage: { input_tokens: 1000 } } }) + "\n");
}

// The fake backend plus the test's seams: raw events pushed by the test, and adopt (o.adopt === false: the window is gone).
function wrap(inner, clock, o) {
  const extra = [];
  return {
    calls: inner.calls,
    async start(job) {
      const h = await inner.start(job);
      smallSession(o.transcripts, h.session_id);
      return h;
    },
    close: (h) => inner.close(h),
    usage: (h, opts) => inner.usage(h, opts),
    resume: (h, text, job) => inner.resume(h, text, job),
    adopt: async () => o.adopt !== false,
    push: (ev) => extra.push(ev),
    poll: () => inner.poll().concat(extra.splice(0)),
  };
}

// The clock starts at the real time: the hook child process reads the real clock, and a pass must not look expired to it.
function mk(t, o = {}) {
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "eturn-"));
  fs.mkdirSync(path.join(wt, "docs/superpowers/plans"), { recursive: true });
  fs.mkdirSync(path.join(wt, "docs/superpowers/specs"), { recursive: true });
  fs.mkdirSync(path.join(wt, "build"), { recursive: true });
  fs.writeFileSync(path.join(wt, `${PLAN}.tasks.json`), JSON.stringify({ tasks: o.tasks || [task("T1")] }));
  fs.writeFileSync(path.join(wt, SPEC), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  fs.writeFileSync(path.join(wt, `${PLAN_B}.tasks.json`), JSON.stringify({ tasks: [task("T1")] }));
  fs.writeFileSync(path.join(wt, SPEC_B), "# Other\n\n## Decisions\n\n- D1: keep it small.\n");
  const ctl = path.join(env.root, "tmux-ctl");
  // `tell` is refused while <root>/refuse exists (a test with o.realTell runs the core's own tell through this script)
  fs.writeFileSync(ctl, `#!/bin/sh\necho "$@" >> "${env.root}/ctl.log"\nif [ "$1" = tell ] && [ -e "${env.root}/refuse" ]; then echo "tmux-ctl: '$2' is waiting on the user" >&2; exit 1; fi\necho fresh\nexit 0\n`, { mode: 0o755 });
  const clock = { t: Math.floor(Date.now() / 1000) };
  const script = { implement1: BUSY };
  const h = { env, wt, clock, tells: [], backends: [], notes: [] };
  // One engine process on this test's database.
  h.engine = () => {
    const backend = wrap(fake.createBackend({ script, now: () => clock.t }), clock, { ...o, transcripts: path.join(env.root, "transcripts") });
    h.backends.push(backend);
    const eng = core.start({
      project: PROJECT, repo: wt, backend, tmuxCtl: ctl,
      now: () => clock.t,
      integrate: async () => ({ outcome: "merged" }), revert: async () => {},
      finalize: async () => {},
      ...(o.realTell ? {} : { tell: (handle, text) => { h.tells.push({ window: handle.window, text }); } }), notify: (text) => h.notes.push(text),
      transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
    });
    Object.assign(h, { eng, db: eng.db, backend });
    return eng;
  };
  if (o.grace !== undefined) process.env.TC_HOLD_GRACE_MIN = String(o.grace); // tmpEnv set 0; env.restore puts it back
  h.engine();
  Object.assign(h, {
    add({ first } = {}) {
      const base = { worktree: wt, branch: "spec-demo", integration: "keep", push: 0, batch: "b1" };
      const rows = [{ ...base, id: SPEC, plan: PLAN, ...(o.budgetA === undefined ? {} : { budget_attempts: o.budgetA }) },
        { ...base, id: SPEC_B, plan: PLAN_B, ...(o.spentB ? { budget_attempts: 1, spent_attempts: 1 } : {}) }];
      if (first === "B") rows.reverse();
      rows.forEach((row, position) => h.eng.addSpec({ ...row, position }));
    },
    async step(n = 1) { for (let i = 0; i < n; i++) { clock.t += 5; await h.eng.tick(); } },
    async until(pred, max = 200) {
      for (let i = 0; i < max; i++) { if (pred()) return; clock.t += 5; await h.eng.tick(); }
      assert.fail(`not reached after ${max} ticks; events: ${h.events().map((e) => e.kind).join(" ")}`);
    },
    q: (sql, ...a) => h.db.prepare(sql).all(...a),
    events: () => h.q("SELECT * FROM events ORDER BY seq").map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    of: (kind) => h.events().filter((e) => e.kind === kind),
    spec: () => h.q("SELECT * FROM specs WHERE id=?", SPEC)[0],
    specB: () => h.q("SELECT * FROM specs WHERE id=?", SPEC_B)[0],
    due: () => h.q("SELECT due_at FROM timers WHERE kind='hold_keep' AND fired_at IS NULL")[0].due_at,
    job: (id) => h.q("SELECT * FROM jobs WHERE id=?", id)[0],
    detail: (id) => JSON.parse(h.job(id).detail),
    signal: (answer, note) => assert.equal(inbox.signal(h.db, SPEC, answer, note, clock.t).rc, 0),
    calls: (method) => h.backends.flatMap((b) => b.calls).filter((c) => c.method === method),
    running: (id) => !!h.job(id) && h.job(id).state === "running",
    check: () => { const r = rebuild.check(PROJECT); assert.deepEqual(r.diffs, []); assert.equal(r.rc, 0); },
  });
  t.after(() => { h.eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return h;
}

const hookEnv = (h, jobId) => ({ PATH: process.env.PATH, HOME: h.env.root, ENGINE_JOB: jobId, ENGINE_PROJECT: PROJECT,
  ENGINE_DIR: h.env.engineDir, ENGINE_WORKTREE: h.wt });
const hookInput = (h, jobId, call) => {
  const job = h.job(jobId);
  const sid = call.session_id === undefined ? job && job.session_id : call.session_id;
  return { tool_name: call.tool, tool_input: call.input, cwd: h.wt, ...(sid ? { session_id: sid } : {}) };
};
function decisionOf(r) {
  assert.equal(r.status, 0, r.stderr);
  if (!r.stdout.trim()) return { decision: "none" };
  const o = JSON.parse(r.stdout).hookSpecificOutput;
  return { decision: o.permissionDecision, reason: o.permissionDecisionReason, id: (/approval ([0-9a-f-]{36})/.exec(o.permissionDecisionReason) || [])[1] };
}
// The worker's tool call reaching the PreToolUse hook: engine/bin/hold.js with the job's environment.
const hook = (h, jobId, call) => decisionOf(cp.spawnSync(process.execPath, [HOLD_BIN],
  { input: JSON.stringify(hookInput(h, jobId, call)), encoding: "utf8", env: hookEnv(h, jobId) }));
const bash = (command) => ({ tool: "Bash", input: { command, description: "as the model wrote it" } });
const PUSH = bash("git push origin main");

// A running implement job whose worker made `call`: the hook denied it and the core drained the row.
async function held(t, o = {}, call = PUSH) {
  const h = mk(t, o);
  h.add();
  await h.until(() => h.running(HELD));
  const r = hook(h, HELD, call);
  assert.equal(r.decision, "deny");
  await h.step();
  return { h, id: r.id, call };
}
// The held worker does as the deny reason says: it writes its report (blocked) and stops.
async function stopWorker(h, jobId, id) {
  const j = h.job(jobId);
  fs.mkdirSync(path.dirname(j.report), { recursive: true });
  fs.writeFileSync(j.report, BLOCKED(id));
  h.backend.push({ handle: { job: j.id, window: j.window, pane: j.pane }, type: "status", state: "ready", updatedAt: h.clock.t,
    tool: null, lastToolAt: null, turnStartedAt: h.clock.t });
  await h.step();
}
const PAST = async (h) => { h.clock.t = h.due(); await h.step(3); };

test("a hold keeps the turn: no other spec starts and the held window stays open", async (t) => {
  const { h } = await held(t);
  assert.equal(h.of("awaiting_you").length, 1); // the card and the lead line go out at hold time
  assert.equal(h.due(), h.of("held")[0].ts + core.HOLD_KEEP_TURN_S);
  assert.equal(h.of("hold_kept_turn")[0].detail.until, h.due());
  h.clock.t = h.due() - 10;
  await h.step();
  assert.equal(h.specB().state, "queued");
  assert.equal(h.calls("start").length, 1);
  assert.equal(h.calls("close").length, 0);
  assert.equal(h.job(HELD).state, "running");
});
// mutation: holder() without the kept spec → B is `running`

test("inside the grace a ready worker, or a blocked report it wrote anyway, ends nothing", async (t) => {
  const { h, id } = await held(t);
  await stopWorker(h, HELD, id);
  await h.step(2);
  assert.equal(h.job(HELD).state, "running");
  assert.equal(h.of("held_job_ended").length, 0);
  assert.equal(h.of("report_nudge").length, 0);
  assert.deepEqual(h.tells, []);
});
// mutations: no `keeping` guard in onWorker → escalated; none in endHeldWithReport → escalated

test("approve inside the grace: the same worker is told and goes on", async (t) => {
  const { h, id } = await held(t);
  await stopWorker(h, HELD, id);
  h.signal("approve");
  await h.step(2);
  assert.deepEqual(h.tells, [{ window: h.job(HELD).window, text: APPROVE_TEXT(id) }]);
  assert.equal(h.calls("start").length, 1);
  assert.equal(h.calls("resume").length, 0);
  assert.equal(h.calls("close").length, 0);
  assert.equal(h.of("held_job_ended").length, 0);
  assert.equal(h.of("hold_resumed_in_place").length, 1);
  assert.equal(h.spec().state, "running");
  assert.equal(h.job(HELD).state, "running");
  assert.equal(h.detail(HELD).held, undefined);
  assert.equal(fs.existsSync(h.job(HELD).report), false);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM timers WHERE kind='hold_keep' AND fired_at IS NULL")[0].n, 0);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM timers WHERE kind='deadline' AND fired_at IS NULL")[0].n, 1);
  assert.equal(hook(h, HELD, PUSH).decision, "allow");
  assert.equal(h.specB().state, "queued");
});
// mutation: keep the stale report → the next `ready` finishes the job as blocked and `existsSync` is true

test("an approve while the worker is still busy: the blocked report it writes afterwards ends nothing, and it is told again", async (t) => {
  const { h, id } = await held(t);
  h.signal("approve");
  await h.step(2);
  assert.equal(h.tells.length, 1);
  await stopWorker(h, HELD, id); // the report and the stop the deny reason asked for, after the answer
  await h.step(3);
  assert.equal(h.job(HELD).state, "running");
  assert.equal(h.of("job_done").length, 0);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM jobs WHERE spec=?", SPEC)[0].n, 1);
  assert.equal(fs.existsSync(h.job(HELD).report), false);
  assert.deepEqual(h.tells.map((x) => x.text), [APPROVE_TEXT(id), APPROVE_TEXT(id)]);
  h.check();
});
// mutation: no stale-report branch at `ready` → the report stays and the worker is told once

test("a stop from before the answer, drained after it, is no report-less ready", async (t) => {
  const { h, id } = await held(t);
  h.signal("approve"); // its inbox row is older than the ready the next tick records
  await stopWorker(h, HELD, id);
  await h.step(2);
  assert.equal(h.of("hold_resumed_in_place").length, 1);
  assert.equal(h.of("report_nudge").length, 0);
  assert.equal(h.detail(HELD).told_at, undefined);
  assert.deepEqual(h.tells.map((x) => x.text), [APPROVE_TEXT(id)]);
  // the turn the answer started ends without a report: that stop counts, and the worker is asked for one
  const j = h.job(HELD);
  for (const state of ["busy", "ready"]) {
    h.backend.push({ handle: { job: j.id, window: j.window, pane: j.pane }, type: "status", state, updatedAt: h.clock.t,
      tool: null, lastToolAt: null, turnStartedAt: h.clock.t });
    await h.step();
  }
  assert.equal(h.of("report_nudge").length, 1);
  assert.equal(h.job(HELD).state, "running");
  h.check();
});
// mutation: no \`answered.at\` guard at \`ready\` → the worker is told its report is missing right after the approval

test("a window that goes away with the stale report ends as gone, not as blocked",async (t) => {
  const { h, id } = await held(t);
  h.signal("approve");
  await h.step(2);
  const j = h.job(HELD);
  fs.mkdirSync(path.dirname(j.report), { recursive: true });
  fs.writeFileSync(j.report, BLOCKED(id));
  h.backend.push({ handle: { job: j.id, window: j.window, pane: j.pane }, type: "gone" });
  await h.step(3);
  assert.equal(h.of("job_failed")[0].detail.reason, "gone");
});
// mutation: validReport accepts the stale report → the reason is `blocked`

test("after being told again, a report that still awaits the approval counts", async (t) => {
  const { h, id } = await held(t);
  h.signal("approve");
  await h.step(2);
  await stopWorker(h, HELD, id);
  await h.step(2);
  assert.equal(h.tells.length, 2);
  const j = h.job(HELD); // it goes busy on the message (a status is recorded only when it changes), then stops again
  h.backend.push({ handle: { job: j.id, window: j.window, pane: j.pane }, type: "status", state: "busy", updatedAt: h.clock.t,
    tool: null, lastToolAt: null, turnStartedAt: h.clock.t });
  await h.step(2);
  await stopWorker(h, HELD, id);
  await h.step(2);
  assert.notEqual(h.job(HELD).state, "running");
  assert.equal(h.tells.length, 2);
});
// mutation: `retold` not stored → the job stays `running` and is told a third time

test("deny inside the grace: the note is typed to the same worker", async (t) => {
  const { h } = await held(t);
  h.signal("deny", "not on main");
  await h.step(2);
  assert.deepEqual(h.tells.map((x) => x.text), ["denied: not on main. Continue without it, or report blocked."]);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM jobs WHERE spec=?", SPEC)[0].n, 1);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM holds")[0].n, 0);
});

test("fail inside the grace fails the spec, closes its window and the next spec starts", async (t) => {
  const { h } = await held(t);
  const pane = h.job(HELD).pane;
  h.signal("fail", "stop here");
  await h.until(() => h.specB().state === "running");
  assert.equal(h.spec().outcome, "failed — stop here");
  assert.ok(h.calls("close").some((c) => c.handle.pane === pane));
});

test("no answer by the grace: the held job ends, its window closes, the next spec starts; a later approve resumes as before", async (t) => {
  const { h, id } = await held(t);
  const pane = h.job(HELD).pane;
  await PAST(h);
  assert.equal(h.of("hold_grace_expired").length, 1);
  assert.equal(h.of("held_job_ended")[0].detail.how, "grace_expired");
  assert.equal(h.job(HELD).state, "escalated");
  assert.ok(h.calls("close").some((c) => c.handle.pane === pane));
  assert.equal(h.specB().state, "running");
  h.signal("approve");
  await h.step();
  assert.equal(h.of("answer_held").length, 1);
  assert.deepEqual(h.tells, []);
  assert.equal(h.detail(HELD).held, id);
});
// mutation: no `hold_keep` branch in onTimer → B stays `queued`

test("the held window going away inside the grace hands over at once", async (t) => {
  const { h } = await held(t);
  const j = h.job(HELD);
  h.backend.push({ handle: { job: j.id, window: j.window, pane: j.pane }, type: "gone" });
  await h.step(3);
  assert.equal(h.job(HELD).state, "escalated");
  assert.equal(h.specB().state, "running");
});

test("a park that is not a hold hands over at once", async (t) => {
  const h = mk(t, { budgetA: 0 }); // h.add() passes budget_attempts: 0 for A: its first dispatch parks it on the budget
  h.add();
  await h.until(() => h.specB().state === "running", 5);
  assert.equal(h.spec().state, "awaiting_you");
  assert.equal(h.of("hold_kept_turn").length, 0);
});

test("the answer drained before the expiry wins; the expiry row is dropped", async (t) => {
  const { h } = await held(t);
  h.signal("approve"); // its inbox row is older than the timer row the next tick writes
  h.clock.t = h.due();
  await h.step(2);
  assert.equal(h.of("hold_resumed_in_place").length, 1);
  assert.equal(h.of("hold_grace_expired").length, 0);
  assert.equal(h.tells.length, 1);
});

test("the expiry drained before the answer wins; the answer resumes one new job", async (t) => {
  const { h } = await held(t);
  h.clock.t = h.due();
  inbox.moveDueTimers(h.db, h.clock.t);
  h.signal("approve");
  await h.until(() => h.running(RESUMED));
  assert.equal(h.of("hold_grace_expired").length, 1);
  assert.equal(h.of("hold_resumed_in_place").length, 0);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM jobs WHERE spec=?", SPEC)[0].n, 2);
  assert.equal(h.detail(RESUMED).keep, undefined);
});
// mutation: `keep`/`held_at` not cleared in the hold_resume job's detail → the new job reads as keeping and keep is defined

test("another spec's stored answer does not get ahead of the kept spec's", async (t) => {
  // B first (h.add() takes {first: "B"}): B is held, its grace passes, A starts, B is approved (stored: A has the turn)
  const h = mk(t);
  h.add({ first: "B" });
  await h.until(() => h.running(HELD_B));
  assert.equal(hook(h, HELD_B, PUSH).decision, "deny");
  await h.step();
  await PAST(h);
  await h.until(() => h.running(HELD));
  assert.equal(inbox.signal(h.db, SPEC_B, "approve", undefined, h.clock.t).rc, 0);
  await h.step();
  assert.equal(hook(h, HELD, PUSH).decision, "deny");
  await h.step();
  h.signal("approve");
  await h.step(2);
  assert.equal(h.of("hold_resumed_in_place")[0].spec, SPEC);
  assert.equal(h.specB().state, "awaiting_you");
});
// mutation: turnFreeFor without the kept-spec clause → A's approve is `answer_held`

test("an integrate-only spec's pending job waits out the grace", async (t) => {
  const h = mk(t, { spentB: true }); // B parks on its budget before it starts a job
  h.add({ first: "B" });
  await h.until(() => h.running(HELD));
  assert.equal(h.specB().state, "awaiting_you");
  assert.equal(hook(h, HELD, PUSH).decision, "deny");
  await h.step();
  // an open PR makes B integrate-only: its answer applies at once, and creates a pending job
  steps.begin(h.db, { key: `pr_watch:${SPEC_B}`, spec: SPEC_B, kind: "pr_watch", facts: {} }, { now: () => h.clock.t });
  assert.equal(inbox.signal(h.db, SPEC_B, "approve", undefined, h.clock.t).rc, 0);
  await h.step(3);
  assert.equal(h.q("SELECT state FROM jobs WHERE spec=?", SPEC_B)[0].state, "pending");
  assert.equal(h.calls("start").length, 1);
});
// mutation: dispatch() without the kept-spec return → B's job is `running`

for (const when of ["before", "after"]) {
  test(`engine restart ${when} the answer: the same timer, and the answer typed exactly once`, async (t) => {
    const { h } = await held(t);
    const due = h.due();
    if (when === "after") h.signal("approve");
    h.eng.stop();
    h.engine();
    await h.eng.resume();
    assert.equal(h.due(), due); // read before any tick
    if (when === "before") {
      await h.step(2);
      assert.equal(h.specB().state, "queued");
      assert.equal(h.job(HELD).state, "running");
      h.signal("approve");
    }
    await h.step(3);
    assert.equal(h.tells.length, 1);
    assert.equal(h.of("hold_resumed_in_place").length, 1);
  });
}
// mutation: resume() arms a deadline for the adopted held job (deadlineRows cancels its timers) → h.due() throws

test("a restart that cannot adopt the held window hands over at once", async (t) => {
  const o = {};
  const { h } = await held(t, o);
  h.eng.stop();
  o.adopt = false;
  h.engine();
  await h.eng.resume();
  await h.step(3);
  assert.equal(h.job(HELD).state, "escalated");
  assert.equal(h.specB().state, "running");
});

// ---- leak check ----------------------------------------------------------------------------------------------------

test("leak check: the real engine directory was not touched", () => {
  const real = path.join(os.homedir(), ".local/state/agent-board/engine");
  assert.equal(fs.existsSync(real) && fs.readdirSync(real).some((f) => f.startsWith(`${PROJECT}.`)), false);
});

// The two timers (the held worker's 10 min, engine-hold-grace-wait's turn): each line says which one it is, and they
// stack. Mutations: "the lines drop the grace" -> the texts; "endHeld frees the turn" -> specB starts at 10 min.
test("with a 30 min grace the lines name both timers, and the queue still waits after the worker is released", async (t) => {
  const { h } = await held(t, { grace: 30 });
  assert.equal(h.of("hold_kept_turn")[0].detail.text, "keeping the worker 10 min; the queue waits up to 30 min");
  await PAST(h);
  assert.equal(h.of("hold_grace_expired")[0].detail.text, "no answer in 10 min: worker released, the spec keeps its turn for 20 more min");
  assert.equal(h.job(HELD).state, "escalated");
  assert.equal(h.specB().state, "queued");
  h.clock.t += 21 * 60;
  await h.until(() => h.specB().state === "running");
});

test("with no grace the lines say the queue waits for the worker's 10 min only", async (t) => {
  const { h } = await held(t, { grace: 0 });
  assert.equal(h.of("hold_kept_turn")[0].detail.text, "keeping the worker 10 min; the queue waits up to 10 min");
  await PAST(h);
  assert.equal(h.of("hold_grace_expired")[0].detail.text, "no answer in 10 min: worker released, the queue moves on");
});

// ---- a refused tell (tmux-ctl tell exits 1: a dialog, typed text, copy mode) --------------------------------------

const refuse = (h, on) => (on ? fs.writeFileSync(path.join(h.env.root, "refuse"), "") : fs.rmSync(path.join(h.env.root, "refuse")));
const tellCalls = (h) => fs.readFileSync(path.join(h.env.root, "ctl.log"), "utf8").split("\n").filter((l) => l.startsWith("tell ")).length;
const ready = async (h, jobId) => { // the worker stops with no report
  const j = h.job(jobId);
  for (const state of ["busy", "ready"]) {
    h.backend.push({ handle: { job: j.id, window: j.window, pane: j.pane }, type: "status", state, updatedAt: h.clock.t,
      tool: null, lastToolAt: null, turnStartedAt: h.clock.t });
    await h.step();
  }
};

test("a refused approval is not logged as a resume, survives a restart and is delivered once", async (t) => {
  const { h, id } = await held(t, { realTell: true });
  await stopWorker(h, HELD, id);
  refuse(h, true);
  h.signal("approve");
  await h.step(2);
  assert.equal(h.of("hold_resumed_in_place").length, 0);
  assert.match(h.of("tell_undelivered")[0].detail.why, /is waiting on the user/);
  h.eng.stop();
  h.engine();
  await h.eng.resume();
  const j = h.job(HELD); // the adopted worker's status again: it is still at its prompt
  h.backend.push({ handle: { job: j.id, window: j.window, pane: j.pane }, type: "status", state: "ready", updatedAt: h.clock.t,
    tool: null, lastToolAt: null, turnStartedAt: h.clock.t });
  await h.step(5);
  assert.ok(tellCalls(h) >= 2, "tried again");
  refuse(h, false);
  await h.step(5);
  assert.equal(h.of("hold_resumed_in_place").length, 1);
  const n = tellCalls(h);
  await h.step(20);
  assert.equal(tellCalls(h), n);
  assert.equal(h.detail(HELD).untold, undefined);
  assert.equal(h.job(HELD).state, "running");
  h.check();
});
// mutations: the exit code ignored → hold_resumed_in_place at once; no retry → it stays 0; `untold` kept → told again

test("a tell that keeps being refused is reported to the lead once, and still tried", async (t) => {
  const { h, id } = await held(t, { realTell: true });
  await stopWorker(h, HELD, id); // idle at its prompt, so no heartbeat clock runs
  refuse(h, true);
  h.signal("approve");
  await h.step(60);
  assert.equal(h.of("tell_failed").length, 1);
  assert.match(lead.line(h.q("SELECT * FROM events WHERE kind='tell_failed'")[0]).text, /^\[Engine\] could not reach .*is waiting on the user/);
  assert.ok(lead.KINDS.includes("tell_failed"));
  assert.equal(h.notes.filter((x) => x.startsWith("[Engine] could not reach ")).length, 1);
  assert.equal(h.of("hold_resumed_in_place").length, 0);
  refuse(h, false);
  h.clock.t += 600;
  await h.step(2);
  assert.equal(h.of("hold_resumed_in_place").length, 1);
});
// mutations: no report → no tell_failed; report on every try → more than one; give up → never delivered

test("an undelivered report nudge does not count against the worker", async (t) => {
  const h = mk(t, { realTell: true });
  h.add();
  await h.until(() => h.running(HELD));
  refuse(h, true);
  await ready(h, HELD);
  h.clock.t += 600; // past the report grace
  await h.step(2);
  assert.equal(h.job(HELD).state, "running");
  refuse(h, false);
  h.clock.t += 20;
  await h.step(2);
  assert.ok(h.clock.t - h.detail(HELD).told_at <= 20, "the report grace counts from the delivery");
  assert.equal(h.job(HELD).state, "running");
});
// mutations: no `untold` guard in evaluate → no_report before delivery; told_at not restamped → no_report right after it

test("a nudge that can never be delivered ends the attempt after it was reported", async (t) => {
  const h = mk(t, { realTell: true });
  h.add();
  await h.until(() => h.running(HELD));
  refuse(h, true);
  await ready(h, HELD);
  await h.step(60);
  assert.equal(h.of("tell_failed").length, 1);
  assert.equal(h.of("job_failed")[0].detail.reason, "no_report");
});
// mutation: the guard holds after the report too → the job never ends

// the worker stays busy in one turn with no tool (its heartbeat goes on) for `seconds` more
const busyFor = async (h, jobId, seconds) => {
  const j = h.job(jobId);
  const turnStartedAt = h.clock.t;
  const beat = async () => {
    h.backend.push({ handle: { job: j.id, window: j.window, pane: j.pane }, type: "status", state: "busy", updatedAt: h.clock.t,
      tool: null, lastToolAt: null, turnStartedAt });
    await h.step();
  };
  await beat();
  h.clock.t += seconds - 60;
  for (let i = 0; i < 14; i++) await beat();
};

test("an undelivered no-progress nudge does not count against the worker", async (t) => {
  const h = mk(t, { realTell: true });
  h.add();
  await h.until(() => h.running(HELD));
  refuse(h, true);
  await busyFor(h, HELD, core.NO_PROGRESS_S);
  assert.equal(h.detail(HELD).untold.stamp, "nudged_at");
  const nudged = h.detail(HELD).nudged_at;
  const j = h.job(HELD);
  h.clock.t = nudged + 310; // past the nudge grace, the report to the lead not yet made
  h.backend.push({ handle: { job: j.id, window: j.window, pane: j.pane }, type: "status", state: "busy", updatedAt: h.clock.t,
    tool: null, lastToolAt: null, turnStartedAt: nudged - core.NO_PROGRESS_S });
  await h.step();
  assert.equal(h.of("tell_failed").length, 0);
  assert.equal(h.of("job_failed").length, 0);
});
// mutation: no `waitsForTell` guard on the no_progress failure → the job fails before the worker was told

test("a no-progress nudge never replaces an undelivered approval", async (t) => {
  const { h } = await held(t, { realTell: true });
  refuse(h, true);
  h.signal("approve");
  await h.step(2);
  await busyFor(h, HELD, core.NO_PROGRESS_S + 30);
  assert.equal(h.detail(HELD).untold.stamp, "answered");
  assert.equal(h.detail(HELD).nudged_at, undefined);
});
// mutation: no `waitsForTell` guard on the nudge → `untold` holds the nudge and the approval is lost

test("a report nudge never replaces an undelivered approval, also after it was reported", async (t) => {
  const { h, id } = await held(t, { realTell: true });
  await stopWorker(h, HELD, id); // idle at its prompt, so no heartbeat clock runs
  refuse(h, true);
  h.signal("approve");
  await h.step(60);
  assert.equal(h.of("tell_failed").length, 1);
  await ready(h, HELD);
  assert.equal(h.job(HELD).state, "running");
  assert.equal(h.of("report_nudge").length, 0);
  assert.equal(h.detail(HELD).untold.stamp, "answered");
});
// mutation: no `answered`/`retold` clause in waitsForTell → the nudge takes the approval's place

test("a report nudge never replaces an undelivered retold answer", async (t) => {
  const { h, id } = await held(t, { realTell: true });
  h.signal("approve");
  await h.step(2);
  refuse(h, true);
  await stopWorker(h, HELD, id); // the blocked report it wrote on being held: told again, and refused
  await h.step(60);
  assert.equal(h.of("tell_failed").length, 1);
  await ready(h, HELD);
  assert.equal(h.job(HELD).state, "running");
  assert.equal(h.of("report_nudge").length, 0);
  assert.equal(h.detail(HELD).untold.stamp, "retold");
});

test("a worker held again is not typed the old answer", async (t) => {
  const { h } = await held(t, { realTell: true });
  refuse(h, true);
  h.signal("approve");
  await h.step(2);
  assert.equal(hook(h, HELD, bash("git push origin other")).decision, "deny");
  await h.step();
  assert.ok(h.detail(HELD).held);
  refuse(h, false);
  const n = tellCalls(h);
  await h.step(10);
  assert.equal(tellCalls(h), n);
});
// mutation: no `held` skip in retryTells → the old answer is typed to a worker that waits for a new one

test("a retried job does not inherit the failed one's undelivered line", async (t) => {
  const { h } = await held(t, { realTell: true });
  refuse(h, true);
  h.signal("approve");
  await h.step(2);
  const j = h.job(HELD);
  assert.ok(h.detail(HELD).untold);
  h.backend.push({ handle: { job: j.id, window: j.window, pane: j.pane }, type: "gone" });
  await h.step(2);
  assert.equal(h.job(HELD).state, "failed");
  assert.equal(h.detail("demo:implement1:2").untold, undefined);
});
// mutation: `untold` kept in the retry carry → the new worker is typed an approval it never asked for
