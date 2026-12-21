"use strict";
// Today's path (TC_DESK=0): these tests pin the engine's own feed tiers; the desk's own tests are desk_*.test.js.
process.env.TC_DESK = "0";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { tmpEnv, gitRepo } = require("./engine_helpers");
const core = require("../lib/engine/core");
const architect = require("../lib/engine/architect");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const policy = require("../lib/engine/policy");
const rebuild = require("../lib/engine/rebuild");

const SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const NOISE = /^(inbox_|timer_fired$|deadline$|step_|job_session$)/;

const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const BLOCKED = report({ status: "blocked", commits: [], concerns: ["needs a secret"] });
const PASS = report({ verdict: "pass", findings: [] });
const FINDINGS = (task, severity = "important") => report({ verdict: "findings", findings: [{ severity, task, text: `wrong in ${task}` }] });
const DECIDE = (decision) => report({ decision, ruling: `ruling ${decision}`, cost_if_wrong: `cost of ${decision}`,
  ...(decision === "park" ? { recommend: { option: "fail", why: "the plan is wrong", confidence: "high" } } : {}) });
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }];

const task = (subject, meta = {}) => ({
  subject,
  description: `Do ${subject}.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"], ...meta })}\n\`\`\``,
});

// A session is resumed only while its transcript shows a small context (engine_fix_session.test.js): a canned one,
// where Claude Code would keep it.
function smallSession(root, session) {
  const dir = path.join(root, "-scratch-slug");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${session}.jsonl`),
    JSON.stringify({ type: "assistant", isSidechain: false, requestId: "r1", message: { usage: { input_tokens: 1000 } } }) + "\n");
}

// The fake backend plus two test seams: raw events pushed by the test, and scripted reports for resumed sessions
// (fake.resume plays no script: the report path is read from the brief text, as a worker would).
function wrap(inner, clock, transcripts) {
  const extra = [];
  const w = {
    calls: inner.calls,
    resumeReports: [],
    async start(job) {
      const h = await inner.start(job);
      if (transcripts) smallSession(transcripts, h.session_id);
      return h;
    },
    close: (h) => inner.close(h),
    usage: (h, o) => inner.usage(h, o),
    async resume(h, text) {
      const nh = await inner.resume(h, text);
      const m = /Report file: (\S+)/.exec(text);
      const rep = w.resumeReports.shift();
      if (m && rep) {
        extra.push({ due: clock.t + 1, make: () => {
          fs.mkdirSync(path.dirname(m[1]), { recursive: true });
          fs.writeFileSync(m[1], rep);
          return { handle: nh, type: "status", state: "ready", updatedAt: clock.t, tool: null, lastToolAt: null, turnStartedAt: clock.t };
        } });
      }
      return nh;
    },
    push: (ev) => extra.push({ due: clock.t, make: () => ev }),
    poll() {
      const out = inner.poll();
      const due = extra.filter((e) => e.due <= clock.t);
      for (const e of due) extra.splice(extra.indexOf(e), 1);
      return out.concat(due.map((e) => e.make()));
    },
  };
  return w;
}

function mk(t, o = {}) {
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "ecore-"));
  fs.mkdirSync(path.join(wt, "docs/superpowers/plans"), { recursive: true });
  fs.mkdirSync(path.join(wt, "docs/superpowers/specs"), { recursive: true });
  fs.writeFileSync(path.join(wt, `${PLAN}.tasks.json`), JSON.stringify({ tasks: o.tasks || [task("T1")] }));
  fs.writeFileSync(path.join(wt, SPEC), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n\n## Design\n\nbody\n");
  if (o.config) fs.writeFileSync(path.join(wt, "docs/superpowers/engine.json"), JSON.stringify(o.config));
  const ctl = path.join(env.root, "tmux-ctl");
  // o.metrics: the exit code of `metrics start` (default 0); o.has: the exit code of `metrics has ...` (default 0)
  const metricsStub = `if [ "$1 $2" = "metrics start" ]; then exit ${o.metrics || 0}; fi\nif [ "$1 $2" = "metrics has" ]; then exit ${o.has || 0}; fi\n`;
  fs.writeFileSync(ctl, `#!/bin/sh\necho "$@" >> "${env.root}/ctl.log"\n${metricsStub}echo ${o.stale ? "stale" : "fresh"}\nexit ${o.stale ? 1 : 0}\n`, { mode: 0o755 });
  const clock = { t: 1000 };
  const script = o.script || {};
  // o.smallSessions: every started session has a transcript below the resume limit
  const backend = wrap(fake.createBackend({ script, now: () => clock.t }), clock, o.smallSessions && path.join(env.root, "transcripts"));
  const tells = [];
  const notes = [];
  const integrations = [];
  const finals = [];
  const reverts = [];
  const eng = core.start({
    project: o.project || "demo", repo: wt, backend, now: () => clock.t, tmuxCtl: ctl,
    // o.real: the engine's own integrate (the project tests of the engine.json that o.config wrote)
    integrate: o.real ? undefined : o.integrate || (async (spec) => { integrations.push(spec.id); return { outcome: "merged" }; }),
    revert: o.revert || (async (spec) => { reverts.push(spec.id); }),
    finalize: o.finalize || (async (spec, outcome) => { finals.push(outcome); }), strategy: o.strategy,
    tell: (handle, text) => tells.push({ window: handle.window, text }),
    notify: (text) => notes.push(text),
    transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; }, integrateGraceMs: o.integrateGraceMs,
  });
  const h = {
    env, wt, clock, script, backend, tells, notes, integrations, finals, reverts, eng, db: eng.db,
    add: (extra = {}) => eng.addSpec({ id: SPEC, plan: PLAN, worktree: wt, branch: "spec-demo", integration: "keep", push: 0, batch: "b1", ...extra }),
    async step(n = 1, dt = 5) { for (let i = 0; i < n; i++) { clock.t += dt; await eng.tick(); } },
    async until(pred, max = 400) {
      for (let i = 0; i < max; i++) { if (pred()) return; clock.t += 5; await eng.tick(); }
      assert.fail(`not reached after ${max} ticks; events: ${h.kinds().join(" ")}`);
    },
    events: () => eng.db.prepare("SELECT * FROM events ORDER BY seq").all().map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    kinds: () => h.events().map((e) => e.kind).filter((k) => !NOISE.test(k)),
    of: (kind) => h.events().filter((e) => e.kind === kind),
    spec: () => eng.db.prepare("SELECT * FROM specs WHERE id=?").get(SPEC),
    jobs: () => eng.db.prepare("SELECT * FROM jobs ORDER BY rowid").all(),
    job: (id) => eng.db.prepare("SELECT * FROM jobs WHERE id=?").get(id),
    wait: () => inbox.openWaitFor(eng.db, SPEC),
    signal: (answer, note) => assert.equal(inbox.signal(eng.db, SPEC, answer, note, clock.t).rc, 0),
    feed: () => fs.readFileSync(paths.feedPath(o.project || "demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l)),
    done: () => (h.spec() || {}).state === "done",
  };
  t.after(() => { eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return h;
}

const status = (handle, state, clock, extra = {}) =>
  ({ handle, type: "status", state, updatedAt: clock.t, tool: null, lastToolAt: null, turnStartedAt: clock.t, ...extra });
const handleOf = (h, id) => { const j = h.job(id); return { job: j.id, window: j.window, pane: j.pane }; };

// ---- the whole run -----------------------------------------------------------------------------------------

test("three-task plan runs from spec_started to done: outcome from integrate, every window closed, event sequence", async (t) => {
  const script = { final_review: worker(PASS) };
  for (const n of [1, 2, 3]) { script[`implement${n}`] = worker(DONE); script[`review${n}`] = worker(PASS); }
  const h = mk(t, { tasks: [task("T1"), task("T2"), task("T3")], script });
  h.add();
  await h.until(h.done);
  assert.equal(h.spec().outcome, "merged");
  assert.deepEqual(h.integrations, [SPEC]);
  const perTask = ["job_created", "budget_reserve", "dispatched", "job_done", "check_requested", "check_result", "green_check",
    "job_created", "budget_reserve", "dispatched", "job_done", "review", "task_complete"];
  assert.deepEqual(h.kinds(), [
    "spec_added", "spec_started", "check_requested", "stale_result",
    ...perTask, ...perTask, ...perTask,
    "spec_state", "job_created", "budget_reserve", "dispatched", "job_done",
    "spec_state", "integrate_requested", "integrated", "spec_done",
  ]);
  const ids = h.jobs().map((j) => j.id);
  assert.deepEqual(ids, ["demo:implement1:1", "demo:review1:1", "demo:implement2:1", "demo:review2:1",
    "demo:implement3:1", "demo:review3:1", "demo:final_review:1"]);
  const started = h.backend.calls.filter((c) => c.method === "start").map((c) => c.job.id);
  const closed = h.backend.calls.filter((c) => c.method === "close").map((c) => c.handle.job);
  assert.deepEqual(started, ids);
  assert.deepEqual(closed, ids);
  for (const j of h.jobs()) {
    assert.equal(j.state, "done");
    assert.equal(j.tools, "all");
    assert.equal(j.mcp, "all");
    assert.ok(fs.readFileSync(j.brief, "utf8").includes(`Report file: ${j.report}`));
  }
  // the job handed to the backend carries what the contract needs
  const first = h.backend.calls[0].job;
  for (const k of ["id", "kind", "model", "effort", "brief", "report", "worktree"]) assert.ok(first[k], k);
  assert.equal(first.model, "sonnet");
  assert.equal(h.job("demo:final_review:1").tier, "frontier");
  // every event reached the feed, in order, and the tables replay from the events
  assert.equal(h.feed().length, h.events().length);
  assert.deepEqual(h.feed().map((l) => l.kind), h.events().map((e) => e.kind));
  assert.deepEqual(rebuild.check("demo").diffs, []);
  // retry_policies rows were written through events
  assert.equal(h.db.prepare("SELECT max_attempts FROM retry_policies WHERE kind='bounce'").get().max_attempts, 3);
});

test("a stale manifest starts a refresh job first", async (t) => {
  const h = mk(t, { stale: true, script: { refresh: worker(DONE), implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) } });
  h.add();
  await h.until(h.done);
  assert.equal(h.of("stale_result")[0].detail.stale, true);
  assert.equal(h.jobs()[0].id, "demo:refresh:1");
  assert.match(fs.readFileSync(path.join(h.env.root, "ctl.log"), "utf8"), /^registry stale docs\/superpowers\/specs\/2026-01-01-demo-design\.md$/m);
});

// ---- finish rules (spec section 2) ---------------------------------------------------------------------------

test("finish: ready with a valid report is done and the window is closed by the pane the engine started", async (t) => {
  const h = mk(t, { script: { implement1: worker(DONE) } });
  h.add();
  await h.until(() => h.of("job_done").length === 1);
  const j = h.job("demo:implement1:1");
  assert.equal(j.state, "done");
  await h.step();
  const close = h.backend.calls.find((c) => c.method === "close");
  assert.equal(close.handle.pane, j.pane);
  assert.equal(h.db.prepare("SELECT state FROM steps WHERE key='close_window:demo:implement1:1'").get().state, "done");
  assert.equal(h.tells.length, 0);
  const end = h.of("job_done")[0].detail;
  assert.equal(end.context_tokens, null);
  assert.match(end.context_missing, /no transcript/);
});

test("finish: ready without a report is told the report path once; a second ready fails the attempt", async (t) => {
  const h = mk(t, { script: { implement1: [{ status: "busy", at: 1 }, { status: "ready", at: 2 }, { status: "busy", at: 11 }, { status: "ready", at: 12 }] } });
  h.add();
  await h.until(() => h.tells.length === 1);
  const j = h.job("demo:implement1:1");
  assert.equal(j.state, "running");
  assert.ok(h.tells[0].text.includes(j.report));
  assert.equal(h.tells[0].window, j.window);
  await h.until(() => h.of("job_failed").length === 1);
  assert.equal(h.of("job_failed")[0].detail.reason, "no_report");
  assert.equal(h.tells.length, 1);
  assert.equal(h.job("demo:implement1:1").state, "failed");
});

test("finish: a window gone without a report fails the attempt; gone with a valid report is done", async (t) => {
  const h = mk(t, { script: { implement1: [{ gone: true, at: 2 }] } });
  h.add();
  await h.until(() => h.of("job_failed").length === 1);
  assert.equal(h.of("job_failed")[0].detail.reason, "gone");
  h.script.implement1 = [{ report: DONE, at: 1 }, { gone: true, at: 2 }];
  await h.until(() => h.of("job_done").length === 1);
  assert.equal(h.of("job_done")[0].job, "demo:implement1:2");
});

// ---- timeouts (spec 10.1) ------------------------------------------------------------------------------------
// Mutations run for these guards (each made the named test fail; see the task report):
//   HEARTBEAT_S 120 -> 1200            fails "heartbeat_timeout"
//   NUDGE_GRACE_S 300 -> 3000          fails "no_progress"
//   TOOL_LIMIT_S.Bash 900 -> 9000      fails "tool_timeout"
//   job deadline ignores timeout_min   fails "job_timeout"
//   needs-you guard removed in evaluate fails "no clock runs while needs-you"
// Further mutations (pump ordering, one open wait, one row per state change, the retry and limit guards) are in the report.

const firstFail = (h) => h.of("job_failed")[0];

test("heartbeat_timeout: no status for 2 minutes after the start fails the attempt, not before", async (t) => {
  const h = mk(t, { script: { implement1: [] } });
  h.add();
  await h.until(() => h.job("demo:implement1:1") && h.job("demo:implement1:1").state === "running");
  const t0 = h.job("demo:implement1:1").started_at;
  await h.until(() => h.clock.t >= t0 + 115);
  assert.equal(h.of("job_failed").length, 0);
  await h.step(2);
  assert.equal(firstFail(h).detail.reason, "heartbeat_timeout");
  assert.ok(firstFail(h).ts >= t0 + 120 && firstFail(h).ts <= t0 + 125);
  // the deadline is a timers row
  assert.ok(h.db.prepare("SELECT COUNT(*) AS n FROM timers WHERE kind='deadline' AND job='demo:implement1:1'").get().n >= 1);
});

// A worker that keeps its heartbeat fresh: one status per tick, built by `shape`.
async function beat(h, id, seconds, shape) {
  const end = h.clock.t + seconds;
  while (h.clock.t < end && h.job(id).state === "running") {
    h.backend.push(status(handleOf(h, id), "busy", h.clock, shape()));
    await h.step();
  }
}

test("no_progress: busy with no tool for 15 minutes is nudged once, then fails 5 minutes later", async (t) => {
  const h = mk(t, { script: { implement1: [] } });
  h.add();
  const id = "demo:implement1:1";
  await h.until(() => h.job(id) && h.job(id).state === "running");
  const t0 = h.job(id).started_at;
  const hung = () => ({ tool: null, lastToolAt: null, turnStartedAt: t0 });
  await beat(h, id, 890, hung);
  assert.equal(h.tells.length, 0);
  await beat(h, id, 30, hung);
  assert.equal(h.tells.length, 1);
  assert.ok(h.tells[0].text.includes(h.job(id).report));
  assert.equal(h.of("job_failed").length, 0);
  await beat(h, id, 270, hung);
  assert.equal(h.of("job_failed").length, 0);
  await beat(h, id, 40, hung);
  assert.equal(firstFail(h).detail.reason, "no_progress");
  assert.equal(h.tells.length, 1);
});

test("tool_timeout: a Bash call running 15 minutes fails the attempt", async (t) => {
  const h = mk(t, { script: { implement1: [] } });
  h.add();
  const id = "demo:implement1:1";
  await h.until(() => h.job(id) && h.job(id).state === "running");
  const t0 = h.clock.t;
  const bash = () => ({ tool: "Bash", lastToolAt: t0, turnStartedAt: t0 });
  await beat(h, id, 890, bash);
  assert.equal(h.of("job_failed").length, 0);
  await beat(h, id, 30, bash);
  assert.equal(firstFail(h).detail.reason, "tool_timeout");
  assert.equal(h.tells.length, 0);
  // ~180 heartbeats in one state are one worker row (spec section 12: one row per change of state)
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE source='worker'").get().n, 1);
});

test("job_timeout: the kind's timeout_min from engine.json ends a live, progressing job", async (t) => {
  const h = mk(t, { script: { implement1: [] }, config: { retry: { implement: { timeout_min: 3 } } } });
  h.add();
  const id = "demo:implement1:1";
  await h.until(() => h.job(id) && h.job(id).state === "running");
  const t0 = h.job(id).started_at;
  const live = () => ({ tool: "Read", lastToolAt: h.clock.t, turnStartedAt: h.clock.t });
  await beat(h, id, 170, live);
  assert.equal(h.of("job_failed").length, 0);
  await beat(h, id, 30, live);
  assert.equal(firstFail(h).detail.reason, "job_timeout");
  assert.ok(firstFail(h).ts >= t0 + 180);
});

test("no clock runs while needs-you: parks after 10 minutes, un-parks without a signal when the worker is busy again", async (t) => {
  const h = mk(t, { script: { implement1: [] }, config: { retry: { implement: { timeout_min: 3 } } } });
  h.add();
  const id = "demo:implement1:1";
  await h.until(() => h.job(id) && h.job(id).state === "running");
  h.backend.push(status(handleOf(h, id), "needs-you", h.clock));
  await h.step();
  assert.ok(h.job(id).needs_you_since);
  const since = h.job(id).needs_you_since;
  // silent for 9.5 minutes: past the heartbeat (2 min) and the job timeout (3 min), nothing fires
  await h.until(() => h.clock.t >= since + 590);
  assert.equal(h.of("job_failed").length, 0);
  assert.equal(h.spec().state, "running");
  await h.step(3);
  assert.equal(h.spec().state, "awaiting_you");
  assert.equal(h.wait().question, `permission prompt in ${h.job(id).window}`);
  await h.step(60); // still parked, still no timeout
  assert.equal(h.of("job_failed").length, 0);
  assert.equal(h.backend.calls.filter((c) => c.method === "close").length, 0);
  // the user answers the prompt in the window: the worker goes busy
  h.backend.push(status(handleOf(h, id), "busy", h.clock, { tool: "Read", lastToolAt: h.clock.t }));
  await h.step();
  assert.equal(h.spec().state, "running");
  assert.equal(h.wait(), null);
  assert.equal(h.of("signal").length, 0);
  const j = h.job(id);
  assert.equal(j.needs_you_since, null);
  assert.ok(j.needs_you_total >= 900);
  assert.equal(j.state, "running");
  // its time there is subtracted: the 3-minute job timeout has not fired although wall time is far past it
  await beat(h, id, 20, () => ({ tool: "Read", lastToolAt: h.clock.t, turnStartedAt: h.clock.t }));
  assert.equal(h.of("job_failed").length, 0);
});

// ---- retry policies (spec 10.2) ------------------------------------------------------------------------------

test("retry: attempts and the backoff timer come from engine.json; the job waits in backoff", async (t) => {
  const h = mk(t, { script: { implement1: [{ gone: true, at: 1 }] },
    config: { retry: { implement: { max_attempts: 3, backoff_s: [40, 70], on_exhausted: "park" } } } });
  h.add();
  await h.until(() => h.of("job_failed").length === 1);
  const failedAt = h.of("job_failed")[0].ts;
  const second = h.job("demo:implement1:2");
  assert.equal(second.state, "backoff");
  const timer = h.db.prepare("SELECT * FROM timers WHERE kind='retry' AND job=?").get(second.id);
  assert.equal(timer.due_at, failedAt + 40);
  await h.until(() => h.clock.t >= failedAt + 35);
  assert.equal(h.job(second.id).state, "backoff");
  await h.until(() => h.of("job_failed").length === 2);
  assert.ok(h.job(second.id).started_at >= failedAt + 40);
  const third = h.db.prepare("SELECT * FROM timers WHERE kind='retry' AND job='demo:implement1:3'").get();
  assert.equal(third.due_at, h.of("job_failed")[1].ts + 70);
  // on_exhausted: park
  await h.until(() => h.of("job_failed").length === 3);
  await h.step();
  assert.equal(h.job("demo:implement1:4"), undefined);
  assert.equal(h.spec().state, "awaiting_you");
  assert.match(h.wait().question, /implement1 failed: gone/);
  // approve runs it once more
  h.script.implement1 = worker(DONE);
  h.signal("approve");
  await h.until(() => h.of("job_done").length === 1);
  assert.equal(h.of("job_done")[0].job, "demo:implement1:4");
});

test("retry: on_exhausted architect escalates failed_twice after the default two attempts", async (t) => {
  const h = mk(t, { script: { implement1: [{ gone: true, at: 1 }], architect: worker(DECIDE("fail_spec")) } });
  h.add();
  await h.until(h.done);
  assert.equal(h.of("job_failed").length, 2);
  assert.equal(h.of("escalated")[0].detail.case, "failed_twice");
  assert.equal(h.spec().outcome, "failed — ruling fail_spec");
});

test("retry: on_exhausted fail_spec fails the spec", async (t) => {
  const h = mk(t, { script: { implement1: [{ gone: true, at: 1 }] },
    config: { retry: { implement: { max_attempts: 1, on_exhausted: "fail_spec" } } } });
  h.add();
  await h.until(h.done);
  assert.equal(h.of("job_failed").length, 1);
  assert.equal(h.spec().outcome, "failed — implement1: gone");
  assert.equal(h.of("fail_spec").length, 1);
  assert.equal(h.feed().find((l) => l.kind === "fail_spec").tier, "critical");
});

test("retry: no_retry_on blocked goes straight to on_exhausted, with no second attempt", async (t) => {
  // default policy: blocked is in no_retry_on, on_exhausted architect
  const a = mk(t, { script: { implement1: worker(BLOCKED), architect: worker(DECIDE("fail_spec")) } });
  a.add();
  await a.until(a.done);
  assert.equal(a.of("escalated")[0].detail.case, "blocked");
  assert.equal(a.jobs().filter((j) => j.kind === "implement").length, 1);
  // on_exhausted park
  const b = mk(t, { project: "demo2", script: { implement1: worker(BLOCKED) }, config: { retry: { implement: { on_exhausted: "park" } } } });
  b.add();
  await b.until(() => b.spec().state === "awaiting_you");
  assert.match(b.wait().question, /implement1 failed: blocked/);
  assert.equal(b.jobs().length, 1);
  assert.equal(b.of("job_failed")[0].detail.reason, "blocked");
  // blocked taken out of no_retry_on: it is retried like any failure
  const c = mk(t, { project: "demo3", script: { implement1: worker(BLOCKED) }, config: { retry: { implement: { no_retry_on: [], backoff_s: [0] } } } });
  c.add();
  await c.until(() => c.jobs().filter((j) => j.kind === "implement").length === 2);
  assert.equal(c.of("job_failed")[0].detail.reason, "blocked");
});

// ---- the architect (spec section 4) --------------------------------------------------------------------------

const RED = { verifyCommand: "echo 'not ok 1 - boom'; exit 1" };
const CASE_RUNS = {
  blocked: { decision: "fail_spec", script: { implement1: worker(BLOCKED) } },
  failed_twice: { decision: "park", script: { implement1: [{ gone: true, at: 1 }] } },
  verify_red: { decision: "proceed", tasks: [task("T1", RED)], script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) },
    resumes: [DONE, DONE] },
  fix_rounds_exhausted: { decision: "proceed", config: { retry: { fix_round: { max_attempts: 1 } } },
    script: { implement1: worker(DONE), review1: worker(FINDINGS(1)), final_review: worker(PASS) }, resumes: [DONE] },
  residual_findings: { decision: "retry_higher_tier",
    script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(FINDINGS(1)), fix_wave: worker(DONE), re_review: worker(FINDINGS(1)) } },
  tests_red_after_merge: { decision: "fail_spec", script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) },
    integrate: async () => ({ outcome: "tests_red", merge: "abc" }) },
};

for (const [kase, run] of Object.entries(CASE_RUNS)) {
  test(`architect: ${kase} starts one frontier architect job with a case file; ${run.decision} is fed back and recorded as a ruling`, async (t) => {
    const calls = [];
    const h = mk(t, { tasks: run.tasks, config: run.config, integrate: run.integrate, smallSessions: true,
      script: { ...run.script, architect: worker(DECIDE(run.decision)) },
      revert: async (spec) => { calls.push(["revert", spec.id]); return { outcome: "reverted" }; },
      finalize: async (spec, outcome) => { calls.push(["finalize", outcome]); } });
    h.backend.resumeReports.push(...(run.resumes || []));
    h.add();
    await h.until(() => h.of("architect_decision").length === 1);
    assert.equal(h.of("escalated").length, 1);
    assert.equal(h.of("escalated")[0].detail.case, kase);
    const arch = h.jobs().filter((j) => j.kind === "architect");
    assert.equal(arch.length, 1);
    assert.equal(arch[0].tier, "frontier");
    assert.equal(arch[0].model, "fable");
    const file = fs.readFileSync(arch[0].brief, "utf8");
    assert.ok(file.split("\n\n---\n\n")[1].startsWith(`# Architect case: ${kase}`)); // after the rule file
    for (const head of ["## Task or finding", "## Report", "## Review", "## Spec decisions", "## Events so far", "## Your answer"]) assert.ok(file.includes(head), head);
    assert.ok(file.includes("D1: keep it small."));
    assert.ok(/\d+ spec_started/.test(file));
    assert.ok(file.includes(`Report file: ${arch[0].report}`));
    const dec = h.of("architect_decision")[0].detail;
    assert.equal(dec.case, kase);
    assert.equal(dec.decision, run.decision);
    assert.equal(dec.cost_if_wrong, `cost of ${run.decision}`);
    await h.step(2);
    const ruling = h.of("ruling").find((e) => e.detail.by === "architect");
    assert.equal(ruling.detail.text, `ruling ${run.decision}`);
    assert.equal(ruling.detail.cost_if_wrong, `cost of ${run.decision}`);
    if (run.decision === "park") {
      assert.equal(h.spec().state, "awaiting_you");
      assert.equal(h.wait().question, "ruling park");
      return;
    }
    if (kase === "residual_findings") { // the fix wave runs again one tier up
      await h.until(() => h.jobs().filter((j) => j.kind === "fix_wave").length === 2);
      assert.equal(h.jobs().filter((j) => j.kind === "fix_wave")[1].tier, "frontier");
      return;
    }
    await h.until(h.done);
    if (run.decision === "proceed") assert.equal(h.spec().outcome, "merged");
    if (run.decision === "fail_spec") assert.equal(h.spec().outcome, "failed — ruling fail_spec");
    if (kase === "tests_red_after_merge") assert.deepEqual(calls, [["revert", SPEC], ["finalize", "failed — ruling fail_spec"]]);
    if (kase === "verify_red") {
      const reds = h.of("check_result").filter((e) => !e.detail.ok);
      assert.equal(reds.length, 3);
      assert.ok(reds[0].detail.bounce_bytes > 0);
      assert.ok(reds[0].detail.text.includes("not ok 1 - boom"));
      assert.ok(file.includes("not ok 1 - boom"));
      assert.equal(h.backend.calls.filter((c) => c.method === "resume").length, 2);
    }
  });
}

test("architect: proceed after tests red after the merge finalizes, then ends the spec with the strategy's outcome", async (t) => {
  const calls = [];
  const h = mk(t, { script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS), architect: worker(DECIDE("proceed")) },
    integrate: async () => ({ outcome: "tests_red", merge: "abc" }),
    revert: async () => { calls.push("revert"); }, finalize: async (spec, outcome) => { calls.push(`finalize ${outcome}`); } });
  h.add();
  await h.until(h.done);
  assert.equal(h.spec().outcome, "tests_red — proceed: ruling proceed");
  assert.deepEqual(calls, ["finalize tests_red — proceed: ruling proceed"]);
});

// ---- queue-fixes D2, D11, D13: the evidence of a red run reaches the event, the ask and the architect -------------
// Mutations run for these guards (each made the named test fail):
//   the park question stays bare                   fails "a red run and a red rerun park with a question"
//   the integrated event drops the evidence        fails "the integrated event carries the evidence"
//   the architect's case file has no evidence      fails "the integrated event carries the evidence"
//   no log pruning at start                       fails "an engine's start deletes test logs older than 14 days"
//   the architect's park is the bare ruling      fails "a tests_red park by the architect"
//   the exhausted park is the bare failure        fails "a tests_red park by an exhausted architect job"
//   the refused-twice park is the bare refusal    fails "a tests_red park by a second refusal"
//   a denied core park names the whole question   fails both of the last two
const EVIDENCE = { command: "zsh tools/tests/all.zsh", rc: 1, log: "/e/logs/demo-tests-after-1.log", failed: { jobs: ["zsh/test_x.zsh"] },
  rerun: { state: "still_red", log: "/e/logs/demo-tests-rerun-2.log", rc: 1 } };
const GREEN_RUN = { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) };

test("tests red after the merge: the integrated event carries the evidence and the architect's case file names the job and the log", async (t) => {
  const h = mk(t, { script: { ...GREEN_RUN, architect: worker(DECIDE("park")) }, integrate: async () => ({ outcome: "tests_red", merge: "abc", ...EVIDENCE }) });
  h.add();
  await h.until(() => h.spec().state === "awaiting_you");
  const d = h.of("integrated")[0].detail;
  assert.deepEqual({ command: d.command, rc: d.rc, log: d.log, failed: d.failed, rerun: d.rerun }, EVIDENCE);
  const file = fs.readFileSync(h.jobs().find((j) => j.kind === "architect").brief, "utf8");
  assert.ok(file.includes("The project tests are red after the merge (merge commit abc)."), file);
  assert.ok(file.includes("failing: zsh/test_x.zsh"), file);
  assert.ok(file.includes("/e/logs/demo-tests-after-1.log"), file);
  assert.ok(file.includes("rerun: still red alone (/e/logs/demo-tests-rerun-2.log)"), file);
});

// the three parks of a red post-merge run (the merge is in main): each names the failing job, the rerun and the logs
async function redPark(t, architect) {
  const calls = [];
  const h = mk(t, { script: { ...GREEN_RUN, architect }, integrate: async () => ({ outcome: "tests_red", merge: "abc", ...EVIDENCE }),
    revert: async () => { calls.push("revert"); }, finalize: async (spec, outcome) => { calls.push(`finalize ${outcome}`); } });
  h.add();
  await h.until(() => h.spec().state === "awaiting_you");
  const q = h.wait().question;
  assert.ok(q.length <= 1500, String(q.length));
  for (const part of ["command: zsh tools/tests/all.zsh (rc 1)", "failing: zsh/test_x.zsh", "rerun: still red alone (/e/logs/demo-tests-rerun-2.log)",
    "logs: /e/logs/demo-tests-after-1.log, /e/logs/demo-tests-rerun-2.log"]) assert.ok(q.includes(part), `${part} in ${q}`);
  const deny = async () => {
    h.signal("deny");
    await h.until(h.done);
    assert.deepEqual(calls, ["revert", `finalize ${h.spec().outcome}`]);
    return h.spec().outcome;
  };
  return { h, q, deny };
}

test("a tests_red park by the architect carries the evidence, within 1500 characters of a long ruling", async (t) => {
  const ruling = `revert the merge? ${"r".repeat(2000)}`;
  const answer = report({ decision: "park", ruling, cost_if_wrong: "a day", recommend: { option: "fail", why: `broken ${"w".repeat(2000)}`, confidence: "high" } });
  const { h, q, deny } = await redPark(t, worker(answer));
  assert.match(h.wait().step, /^architect:tests_red_after_merge:/);
  assert.ok(q.startsWith("revert the merge? rrr") && q.includes("I recommend fail (high): broken www"), q);
  assert.equal(await deny(), `denied: ${ruling}`);
});

test("a tests_red park by an exhausted architect job carries the evidence; deny names the failure alone", async (t) => {
  const { h, q, deny } = await redPark(t, [{ gone: true, at: 1 }]);
  assert.match(h.wait().step, /^core:exhausted:/);
  assert.match(q, /^architect failed: gone — /);
  assert.ok(q.endsWith("I recommend approve (low): approve runs the job once more"), q);
  assert.equal(await deny(), "denied: architect failed: gone");
});

test("a tests_red park by a second refusal carries the evidence; deny names the refusal alone", async (t) => {
  const { h, q, deny } = await redPark(t, worker(DECIDE("retry_higher_tier")));
  assert.equal(h.wait().step, "core:refused:tests_red_after_merge");
  assert.match(q, /^retry_higher_tier refused twice for tests_red_after_merge — /);
  assert.ok(q.endsWith("I recommend approve (low): approve sends the case to the architect once more"), q);
  assert.equal(await deny(), "denied: retry_higher_tier refused twice for tests_red_after_merge");
});

test("an integrated event without evidence has none of its fields", async (t) => {
  const h = mk(t, { script: GREEN_RUN });
  h.add();
  await h.until(h.done);
  const d = h.of("integrated")[0].detail;
  for (const k of ["command", "rc", "log", "failed", "rerun"]) assert.ok(!(k in d), k);
});

// the engine's own integrate on a `keep` spec: the pre-merge run of a stub suite, in the spec's worktree
const stubConfig = (lines) => ({ test: `${lines}; exit 1`, test_rerun: "echo again {jobs}; echo 'FAIL zsh/test_x.zsh (3s) /x.log'; exit 1" });

test("a red run and a red rerun park with a question naming the job, the rerun log and both log paths", async (t) => {
  const h = mk(t, { real: true, script: GREEN_RUN, config: stubConfig("echo 'FAIL zsh/test_x.zsh (3s) /x.log'; echo 'FAIL 1/3: zsh/test_x.zsh'") });
  h.add();
  await h.until(() => h.spec().state === "awaiting_you");
  const d = h.of("integrated")[0].detail;
  const q = h.wait().question;
  assert.equal(d.outcome, "tests_red_before");
  assert.match(d.log, /demo-tests-before-\d+\.log$/);
  assert.match(d.rerun.log, /demo-tests-rerun-\d+\.log$/);
  assert.equal(fs.readFileSync(d.rerun.log, "utf8"), "again --job zsh/test_x.zsh\nFAIL zsh/test_x.zsh (3s) /x.log\n");
  assert.ok(q.startsWith("project tests are red before the merge — "), q);
  for (const part of ["failing: zsh/test_x.zsh", `rerun: still red alone (${d.rerun.log})`, `logs: ${d.log}, ${d.rerun.log}`]) assert.ok(q.includes(part), `${part} in ${q}`);
});

test("a red run with no FAIL line parks with `no rerun` and the last 10 lines", async (t) => {
  const h = mk(t, { real: true, script: GREEN_RUN, config: stubConfig("for i in 1 2 3 4 5 6 7 8 9 10 11 12; do echo \"line $i\"; done") });
  h.add();
  await h.until(() => h.spec().state === "awaiting_you");
  const q = h.wait().question;
  assert.ok(q.includes("rerun: no rerun: no FAIL line in the output"), q);
  assert.ok(q.includes(`last lines: ${[3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => `line ${i}`).join(" | ")}`), q);
});

test("an engine's start deletes test logs older than 14 days and keeps newer ones", (t) => {
  const env = tmpEnv();
  t.after(() => env.restore());
  const dir = path.join(env.engineDir, "logs");
  fs.mkdirSync(dir, { recursive: true });
  const file = (name, days) => {
    const f = path.join(dir, name);
    fs.writeFileSync(f, "x\n");
    const at = new Date(Date.now() - days * 86400 * 1000);
    fs.utimesSync(f, at, at);
  };
  file("a-tests-before-1.log", 15);
  file("b-tests-rerun-2.log", 400);
  file("c-tests-after-3.log", 13);
  file("d-tests-before-4.log", 0);
  file("notes.txt", 30);
  const eng = core.start({ project: "demo", repo: env.root, backend: fake.createBackend({ script: {} }), tmuxCtl: "/usr/bin/true" });
  eng.stop();
  assert.deepEqual(fs.readdirSync(dir).sort(), ["c-tests-after-3.log", "d-tests-before-4.log", "notes.txt"]);
});

test("architect: a refused retry_higher_tier goes back with the refusal in the case file; a second refusal parks", async (t) => {
  // a frontier task cannot go a tier up, so every retry_higher_tier is refused
  const h = mk(t, { tasks: [task("T1", { modelTier: "frontier" })], script: { implement1: worker(BLOCKED), architect: worker(DECIDE("retry_higher_tier")) } });
  h.add();
  await h.until(() => h.spec().state === "awaiting_you");
  const arch = h.jobs().filter((j) => j.kind === "architect");
  assert.equal(arch.length, 2);
  assert.ok(!fs.readFileSync(arch[0].brief, "utf8").includes("was refused"));
  assert.match(fs.readFileSync(arch[1].brief, "utf8"), /Your earlier answer was refused \(retry_higher_tier refused: no tier above frontier\)/);
  assert.equal(h.wait().question, "retry_higher_tier refused twice for demo:implement1:1");
  assert.equal(h.of("refused").length, 2);
});

test("architect.build: the case file holds the finding, report, review, decisions and events, and the refusal when given", () => {
  const text = architect.build({ kase: "blocked", spec: "s.md", job: "j:implement1:1", task: 1, finding: "F", report: "R", review: "",
    decisions: architect.decisions("# S\n\n## Decisions\n\n- one\n- two\n\n## Next\n\nx\n"),
    events: [{ seq: 1, kind: "spec_started", job: null, detail: "{}" }, { seq: 2, kind: "timer_fired", detail: "{}" },
      { seq: 3, kind: "job_failed", job: "j", detail: JSON.stringify({ reason: "gone" }) }], reportPath: "/tmp/r.md" });
  assert.match(text, /## Task or finding\n\nF\n/);
  assert.match(text, /## Report\n\nR\n/);
  assert.match(text, /## Review\n\n\(none\)\n/);
  assert.match(text, /## Spec decisions\n\n- one\n- two\n/);
  assert.match(text, /## Events so far\n\n1 spec_started\n3 job_failed j reason=gone\n/);
  assert.ok(!text.includes("timer_fired"));
  assert.ok(!text.includes("## Next"));
  assert.deepEqual(architect.CASES, require("../lib/engine/strategy/spec_driven").CASES);
});

// ---- parking and signals (spec 10.3) ---------------------------------------------------------------------------

// A strategy that parks on a stop-class step (a push to a shared branch), as spec section 4 requires of one.
const stopClass = {
  decide(state, event) {
    const e = event.detail && typeof event.detail === "object" ? { name: event.kind, ...event.detail } : event;
    if (e.name === "spec_started") return [{ type: "park", question: "push to the shared branch release", step: "push", kind: "stop_class" }];
    if (e.name === "signal" && e.step === "push") {
      if (e.answer === "approve") return [{ type: "set_state", state: "done", outcome: "pushed" }];
      if (e.answer === "deny") return [{ type: "set_state", state: "done", outcome: "kept (push skipped)" }];
      return [{ type: "set_state", state: "done", outcome: `failed — ${e.note}` }];
    }
    return [];
  },
};

for (const [answer, outcome] of [["approve", "pushed"], ["deny", "kept (push skipped)"], ["fail", "failed — not tonight"]]) {
  test(`parking: a stop-class case parks the spec; ${answer} is applied on the next tick as a user ruling`, async (t) => {
    const h = mk(t, { strategy: stopClass });
    h.add();
    await h.step(2);
    assert.equal(h.spec().state, "awaiting_you");
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM waits WHERE answered_at IS NULL").get().n, 1);
    assert.equal(h.wait().question, "push to the shared branch release");
    assert.equal(h.wait().step, "push");
    const line = h.feed().find((l) => l.kind === "awaiting_you");
    assert.equal(line.tier, "decision");
    assert.ok(line.text.includes("push to the shared branch release"));
    assert.ok(line.text.includes(`tmux-ctl engine signal ${SPEC} approve|deny|fail`));
    h.signal(answer, answer === "fail" ? "not tonight" : undefined);
    await h.step();
    assert.equal(h.spec().state, "done");
    assert.equal(h.spec().outcome, outcome);
    assert.equal(h.wait(), null);
    const rulings = h.of("ruling");
    assert.equal(rulings.length, 1);
    assert.equal(rulings[0].detail.by, "user");
    assert.ok(rulings[0].detail.text.startsWith(answer));
    assert.equal(h.of("signal")[0].detail.step, "push");
    assert.equal(h.of("spec_done").length + h.of("fail_spec").length, 1); // one set_state done, the strategy's
  });
}

const GATED = () => [task("T1", { userGate: true })];

test("parking: a user-gate task parks before its job; approve resumes at the stored step", async (t) => {
  const h = mk(t, { tasks: GATED(), script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) } });
  h.add();
  await h.step(3);
  assert.equal(h.spec().state, "awaiting_you");
  assert.equal(h.wait().question, "user gate: task 1 T1");
  assert.equal(h.jobs().length, 0);
  assert.equal(h.feed().find((l) => l.kind === "awaiting_you").tier, "decision");
  h.signal("approve");
  await h.step();
  assert.equal(h.spec().state, "running");
  assert.equal(h.jobs()[0].id, "demo:implement1:1");
  await h.until(h.done);
  assert.equal(h.spec().outcome, "merged");
  assert.equal(h.of("ruling").filter((e) => e.detail.by === "user").length, 1);
});

test("parking: deny on a user gate fails with denied: <question>; fail fails with the note", async (t) => {
  const a = mk(t, { tasks: GATED() });
  a.add();
  await a.until(() => a.spec().state === "awaiting_you");
  a.signal("deny");
  await a.step();
  assert.equal(a.spec().outcome, "denied: user gate: task 1 T1");
  assert.equal(a.jobs().length, 0);
  const b = mk(t, { project: "demo2", tasks: GATED() });
  b.add();
  await b.until(() => b.spec().state === "awaiting_you");
  b.signal("fail", "wrong week");
  await b.step();
  assert.equal(b.spec().outcome, "failed — wrong week");
  assert.equal(b.of("ruling")[0].detail.by, "user");
});

test("parking: under run() the engine keeps ticking until the answer arrives; a signal for a spec that is not waiting is dropped", async (t) => {
  const h = mk(t, { tasks: GATED(), script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) } });
  h.add();
  inbox.insert(h.db, { source: "user", source_id: "early", spec: SPEC, kind: "signal", payload: { answer: "approve", note: null } }, h.clock.t);
  let ticksParked = 0;
  const origTick = h.eng.tick;
  h.eng.tick = async () => {
    await origTick();
    if (h.spec().state === "awaiting_you" && ++ticksParked === 4) h.signal("approve");
  };
  const outcome = await h.eng.run(SPEC);
  assert.equal(outcome, "merged");
  assert.ok(ticksParked >= 4);
  const early = h.db.prepare("SELECT state, reason FROM inbox WHERE source_id='early'").get();
  assert.equal(early.state, "dropped");
  assert.match(early.reason, /not waiting/);
});

test("parking: integrate that parks opens a wait; approve runs integrate again", async (t) => {
  let n = 0;
  const h = mk(t, { script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) },
    integrate: async () => (++n === 1 ? { outcome: "parked", question: "live checkout is mid-change" } : { outcome: "merged" }) });
  h.add();
  await h.until(() => h.spec().state === "awaiting_you");
  assert.equal(h.wait().question, "live checkout is mid-change");
  await h.step(3);
  assert.equal(n, 1);
  h.signal("approve");
  await h.until(h.done);
  assert.equal(n, 2);
  assert.equal(h.spec().outcome, "merged");
});

// ---- policy version (spec 10.5) --------------------------------------------------------------------------------

test("policy: a spec stamped with version 0 parks with the rules-changed question; approve re-stamps and continues", async (t) => {
  const h = mk(t, { script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) } });
  h.add();
  await h.step();
  const hash = policy.policyHash(policy.loadConfig(h.wt));
  assert.equal(h.spec().policy_version, policy.POLICY_VERSION);
  assert.equal(h.spec().policy_hash, hash);
  h.db.prepare("UPDATE specs SET policy_version=0 WHERE id=?").run(SPEC);
  await h.step();
  assert.equal(h.spec().state, "awaiting_you");
  assert.equal(h.wait().question, `engine rules changed (0:${hash.slice(0, 8)}→${policy.POLICY_VERSION}:${hash.slice(0, 8)}): continue under the new rules?`);
  h.signal("approve");
  await h.step();
  assert.equal(h.spec().policy_version, policy.POLICY_VERSION);
  assert.notEqual(h.spec().state, "awaiting_you");
  await h.until(h.done);
  assert.equal(h.spec().outcome, "merged");
});

test("policy: another hash parks too; deny fails the spec with policy changed", async (t) => {
  const h = mk(t, { script: { implement1: [] } });
  h.add();
  await h.step();
  const hash = h.spec().policy_hash;
  h.db.prepare("UPDATE specs SET policy_hash='0123456789abcdef' WHERE id=?").run(SPEC);
  await h.step();
  assert.equal(h.wait().question, `engine rules changed (${policy.POLICY_VERSION}:01234567→${policy.POLICY_VERSION}:${hash.slice(0, 8)}): continue under the new rules?`);
  h.signal("deny");
  await h.step();
  assert.equal(h.spec().state, "done");
  assert.equal(h.spec().outcome, "failed — policy changed");
});

test("policy: an answer and a finished job drained in one tick are each decided in turn", async (t) => {
  const h = mk(t, { script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) } });
  h.add();
  await h.step(); // implement1 is dispatched; its report and ready arrive with the next poll
  assert.equal(h.job("demo:implement1:1").state, "running");
  h.db.prepare("UPDATE specs SET policy_version=0 WHERE id=?").run(SPEC);
  // the answer is already in the inbox when the tick parks the spec, ahead of the worker's rows
  inbox.insert(h.db, { source: "user", source_id: "quick", spec: SPEC, kind: "signal", payload: { answer: "approve", note: null } }, h.clock.t);
  await h.step();
  assert.equal(h.db.prepare("SELECT state FROM inbox WHERE source_id='quick'").get().state, "done");
  assert.equal(h.spec().policy_version, policy.POLICY_VERSION);
  assert.equal(h.of("policy_restamped").length, 1);
  assert.equal(h.of("job_done").length, 1);
  assert.equal(h.of("check_result").length, 1); // the job's own commands were applied too
  await h.until(h.done);
  assert.equal(h.spec().outcome, "merged");
  assert.equal(h.of("awaiting_you").length, 1);
});

test("parking: one open wait per spec; a permission prompt waits its turn behind an open question", async (t) => {
  const h = mk(t, { script: { implement1: [] } });
  h.add();
  const id = "demo:implement1:1";
  await h.until(() => h.job(id) && h.job(id).state === "running");
  h.backend.push(status(handleOf(h, id), "needs-you", h.clock));
  await h.step();
  h.db.prepare("UPDATE specs SET policy_version=0 WHERE id=?").run(SPEC);
  await h.step();
  assert.match(h.wait().question, /^engine rules changed/);
  await h.step(130); // 10 minutes of needs-you pass while the policy question is open
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM waits").get().n, 1);
  assert.match(h.wait().question, /^engine rules changed/);
  h.signal("approve");
  await h.step(14);
  assert.equal(h.wait().question, `permission prompt in ${h.job(id).window}`);
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM waits WHERE answered_at IS NULL").get().n, 1);
});

// ---- usage and model limits (Error handling) -------------------------------------------------------------------

test("usage limit: dispatch pauses until the reset time the status-line tap reports, and fires once", async (t) => {
  const h = mk(t, { script: { implement1: [{ status: "usage_limit", at: 1 }] } });
  h.add();
  await h.until(() => h.job("demo:implement1:1") && h.job("demo:implement1:1").state === "running");
  const reset = h.clock.t + 1800;
  fs.mkdirSync(path.join(h.env.state, "statusline"), { recursive: true });
  fs.writeFileSync(path.join(h.env.state, "statusline", "old.json"), JSON.stringify({ received_at: 5,
    rate_limits: { five_hour: { used_percentage: 100, resets_at: h.clock.t + 99999 } } }));
  fs.writeFileSync(path.join(h.env.state, "statusline", "new.json"), JSON.stringify({ received_at: h.clock.t,
    rate_limits: { five_hour: { used_percentage: 100, resets_at: reset }, seven_day: { used_percentage: 40, resets_at: reset + 5000 } } }));
  await h.until(() => h.of("job_failed").length === 1);
  assert.equal(h.of("job_failed")[0].detail.reason, "usage_limit");
  const timers = () => h.db.prepare("SELECT * FROM timers WHERE kind='usage_reset'").all();
  assert.equal(timers().length, 1);
  assert.equal(timers()[0].due_at, reset);
  assert.equal(h.job("demo:implement1:2").state, "backoff");
  assert.match(h.notes[0], /^\[Engine\] paused: usage limit until /);
  h.script.implement1 = worker(DONE);
  await h.until(() => h.clock.t >= reset - 10);
  assert.equal(h.backend.calls.filter((c) => c.method === "start").length, 1); // nothing dispatched while paused
  await h.until(() => h.of("job_done").length === 1);
  assert.equal(h.of("job_done")[0].job, "demo:implement1:2");
  assert.ok(h.job("demo:implement1:2").started_at >= reset);
  assert.equal(h.of("usage_resumed").length, 1);
  assert.equal(timers().length, 1);
  // outside the retry count: no escalation, the retry is attempt try 1 again
  assert.equal(h.of("escalated").length, 0);
});

// Mutation: failAttempt on any limit state (no validReport check) -> the job fails as usage_limit.
test("usage limit: a job with a valid report finishes as done even when its pane shows a limit line", async (t) => {
  const h = mk(t, { script: { implement1: [{ status: "busy", at: 1 }, { status: "usage_limit", at: 2 }, { report: DONE, at: 2 }, { status: "ready", at: 3 }] } });
  h.add();
  await h.until(() => h.of("job_done").length === 1);
  assert.equal(h.of("job_failed").length, 0);
  assert.equal(h.of("usage_limit").length, 0);
});

test("usage limit: without a tap reading the timer is one hour out", async (t) => {
  const h = mk(t, { script: { implement1: [{ status: "usage_limit", at: 1 }] } });
  h.add();
  await h.until(() => h.of("job_failed").length === 1);
  assert.equal(h.db.prepare("SELECT due_at FROM timers WHERE kind='usage_reset'").get().due_at, h.of("job_failed")[0].ts + 3600);
});

test("usage limit: a tap reading of 100% pauses dispatch before any start, until its reset", async (t) => {
  const h = mk(t, { script: { implement1: worker(DONE) } });
  const reset = h.clock.t + 600;
  fs.mkdirSync(path.join(h.env.state, "statusline"), { recursive: true });
  fs.writeFileSync(path.join(h.env.state, "statusline", "s.json"), JSON.stringify({ received_at: h.clock.t,
    rate_limits: { seven_day: { used_percentage: 100, resets_at: reset } } }));
  h.add();
  await h.until(() => h.clock.t >= reset - 10);
  assert.equal(h.backend.calls.length, 0);
  assert.equal(h.of("usage_limit").length, 1);
  assert.equal(h.of("job_failed").length, 0);
  fs.rmSync(path.join(h.env.state, "statusline", "s.json"));
  await h.until(() => h.of("job_done").length === 1);
  assert.ok(h.job("demo:implement1:1").started_at >= reset);
});

test("model_limit: the job reruns once on Opus outside the count, with a model_fallback event", async (t) => {
  const h = mk(t, { tasks: [task("T1", { modelTier: "frontier" })], script: { implement1: [{ status: "model_limit", at: 1 }] } });
  h.add();
  await h.until(() => h.of("model_fallback").length === 1);
  assert.equal(h.job("demo:implement1:1").model, "fable");
  const again = h.job("demo:implement1:2");
  assert.equal(again.model, "opus");
  assert.equal(h.of("job_failed")[0].detail.reason, "model_limit");
  h.script.implement1 = [{ gone: true, at: 1 }];
  await h.until(() => h.of("job_failed").length === 2);
  // the first counted failure: one more attempt follows (2 allowed), so the fallback was outside the count
  await h.until(() => h.of("job_failed").length === 3);
  assert.equal(h.of("model_fallback").length, 1);
  assert.equal(h.jobs().filter((j) => j.kind === "implement").length, 3);
  await h.until(() => h.of("escalated").length === 1);
  assert.equal(h.of("escalated")[0].detail.case, "failed_twice");
});

// ---- internal errors, the lock, resume -------------------------------------------------------------------------

test("an internal error stops dispatching, records engine_error and leaves everything as it is", async (t) => {
  const h = mk(t, { script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) },
    integrate: async () => { throw new Error("git exploded"); } });
  h.add();
  await assert.rejects(h.eng.run(SPEC), /engine stopped: git exploded/);
  assert.equal(h.of("engine_error").length, 1);
  assert.equal(h.of("engine_error")[0].detail.error, "git exploded");
  assert.equal(h.feed().find((l) => l.kind === "engine_error").tier, "critical");
  assert.match(h.notes[0], /^\[Engine\] stopped: git exploded/);
  const before = h.events().length;
  await h.step(3);
  assert.equal(h.events().length, before);
  assert.equal(h.spec().state, "integrating");
});

// Mutation run for this guard: `if (alive(pid)) throw` removed -> this test fails (no throw).
test("lock: a second start for the same project throws engine already running (pid <n>); a dead pid's lock is taken over", async (t) => {
  const h = mk(t);
  assert.equal(fs.readFileSync(paths.lockPath("demo"), "utf8").split("\n")[0], String(process.pid));
  assert.throws(() => core.start({ project: "demo", repo: h.wt, backend: h.backend }), new RegExp(`^Error: engine already running \\(pid ${process.pid}\\)$`));
  h.eng.stop();
  assert.equal(fs.existsSync(paths.lockPath("demo")), false);
  const dead = cp.spawnSync(process.execPath, ["-e", "console.log(process.pid)"], { encoding: "utf8" }).stdout.trim();
  fs.writeFileSync(paths.lockPath("demo"), `${dead}\n`);
  const again = core.start({ project: "demo", repo: h.wt, backend: h.backend });
  assert.equal(fs.readFileSync(paths.lockPath("demo"), "utf8").split("\n")[0], String(process.pid));
  again.stop();
});

test("resume: a running job whose window is gone is finished from its valid report, else run again as a new attempt", async (t) => {
  const h = mk(t, { script: { implement1: [{ status: "busy", at: 1 }] } });
  h.add();
  await h.until(() => h.job("demo:implement1:1") && h.job("demo:implement1:1").state === "running");
  const j = h.job("demo:implement1:1");
  h.eng.stop();
  // a new engine process: a fresh backend that knows no window
  const clock = h.clock;
  const mkEngine = () => core.start({ project: "demo", repo: h.wt, now: () => clock.t, tmuxCtl: path.join(h.env.root, "tmux-ctl"),
    backend: wrap(fake.createBackend({ script: { implement1: worker(DONE) }, now: () => clock.t }), clock),
    integrate: async () => ({ outcome: "merged" }), finalize: async () => {}, tell: () => {}, notify: () => {}, transcriptRoot: h.env.root });
  const e2 = mkEngine();
  await e2.resume();
  clock.t += 5; await e2.tick();
  const q = (sql, ...a) => e2.db.prepare(sql).all(...a);
  assert.equal(q("SELECT state FROM jobs WHERE id=?", j.id)[0].state, "failed");
  assert.equal(JSON.parse(q("SELECT detail FROM events WHERE kind='job_failed'")[0].detail).reason, "gone");
  assert.equal(q("SELECT kind FROM events WHERE kind='resumed'").length, 1);
  // the second attempt is started; kill again after its report exists
  for (let i = 0; i < 20 && !q("SELECT 1 FROM jobs WHERE id='demo:implement1:2' AND state='running'").length; i++) { clock.t += 5; await e2.tick(); }
  const j2 = q("SELECT * FROM jobs WHERE id='demo:implement1:2'")[0];
  assert.equal(j2.state, "running");
  fs.mkdirSync(path.dirname(j2.report), { recursive: true });
  fs.writeFileSync(j2.report, DONE);
  e2.stop();
  const e3 = mkEngine();
  await e3.resume();
  clock.t += 5; await e3.tick();
  assert.equal(e3.db.prepare("SELECT state FROM jobs WHERE id=?").get(j2.id).state, "done");
  assert.equal(e3.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE kind='implement'").get().n, 2); // not run twice
  assert.deepEqual(rebuild.check("demo").diffs, []);
  e3.stop();
});

// ---- fix round 1 (findings I1, I2, I4, I5) ---------------------------------------------------------------------
// Mutations run for these guards (each made the named test fail; see the fix report):
//   finalize called only after tests_red            fails "finalize: every terminal outcome"
//   revert called for every failed outcome          fails "finalize: every terminal outcome"
//   endNeedsYou rows dropped in failAttempt         fails "a job that fails while its permission-prompt wait is open"
//   endNeedsYou rows dropped in finishJob           fails "a job that finishes while its permission-prompt wait is open"
//   the ready exemption from the heartbeat removed  fails "a ready worker that stops refreshing its status"
//   the catch around backend.close removed          fails "a window that cannot be closed"

test("finalize: every terminal outcome is finalized once (merged, failed, denied); revert only after tests red", async (t) => {
  const a = mk(t, { script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) } });
  a.add();
  await a.until(a.done);
  await a.step(3);
  assert.deepEqual(a.finals, ["merged"]);
  assert.deepEqual(a.reverts, []);
  const b = mk(t, { project: "demo2", script: { implement1: [{ gone: true, at: 1 }] },
    config: { retry: { implement: { max_attempts: 1, on_exhausted: "fail_spec" } } } });
  b.add();
  await b.until(b.done);
  await b.step(3);
  assert.deepEqual(b.finals, ["failed — implement1: gone"]);
  assert.deepEqual(b.reverts, []);
  const c = mk(t, { project: "demo3", tasks: GATED() });
  c.add();
  await c.until(() => c.spec().state === "awaiting_you");
  c.signal("deny");
  await c.step(3);
  assert.deepEqual(c.finals, ["denied: user gate: task 1 T1"]);
  assert.deepEqual(c.reverts, []);
});

async function parkedPrompt(t, o = {}) {
  const h = mk(t, { script: { implement1: [] }, config: { retry: { implement: { backoff_s: [0] } } }, ...o });
  h.add();
  const id = "demo:implement1:1";
  await h.until(() => h.job(id) && h.job(id).state === "running");
  h.backend.push(status(handleOf(h, id), "needs-you", h.clock));
  await h.step();
  await h.until(() => h.spec().state === "awaiting_you");
  assert.equal(h.wait().step, `core:needs_you:${id}`);
  return { h, id };
}

async function runningJob(t, o = {}) {
  const h = mk(t, { script: { implement1: [] }, ...o });
  h.add();
  const id = "demo:implement1:1";
  await h.until(() => h.job(id) && h.job(id).state === "running");
  return { h, id };
}

test("backend events match a job by handle.job: a gone for an earlier attempt that held the same pane id does not fail the new attempt", async (t) => {
  const { h, id } = await runningJob(t, { config: { retry: { implement: { backoff_s: [0] } } } });
  h.backend.push({ handle: handleOf(h, id), type: "gone" });
  const id2 = "demo:implement1:2";
  await h.until(() => h.job(id2) && h.job(id2).state === "running");
  h.db.prepare("UPDATE jobs SET pane=? WHERE id=?").run(h.job(id2).pane, id); // the pane id is reused
  h.backend.push({ handle: handleOf(h, id), type: "gone" });
  await h.step(3);
  assert.equal(h.job(id2).state, "running");
  assert.equal(h.of("job_failed").length, 1);
});

test("backend events match a job by handle.job: a gone for the same job on a different pane is stale and ignored", async (t) => {
  const { h, id } = await runningJob(t);
  h.backend.push({ handle: { job: id, window: h.job(id).window, pane: "%stale" }, type: "gone" });
  await h.step(3);
  assert.equal(h.job(id).state, "running");
  assert.equal(h.of("job_failed").length, 0);
});

test("backend events match a job by handle.job: the job's own gone still fails it", async (t) => {
  const { h, id } = await runningJob(t, { config: { retry: { implement: { backoff_s: [0] } } } });
  h.backend.push({ handle: handleOf(h, id), type: "gone" });
  await h.step();
  assert.equal(firstFail(h).detail.reason, "gone");
});

test("backend events without handle.job still match the running job by pane", async (t) => {
  const { h, id } = await runningJob(t, { config: { retry: { implement: { backoff_s: [0] } } } });
  h.backend.push({ handle: { pane: h.job(id).pane }, type: "gone" });
  await h.step();
  assert.equal(firstFail(h).detail.reason, "gone");
});

test("a job that fails while its permission-prompt wait is open closes the wait and un-parks the spec", async (t) => {
  const { h, id } = await parkedPrompt(t);
  h.script.implement1 = worker(DONE);
  h.backend.push({ handle: handleOf(h, id), type: "gone" });
  await h.step();
  assert.equal(firstFail(h).detail.reason, "gone");
  assert.equal(h.wait(), null);
  assert.equal(h.spec().state, "running");
  assert.equal(h.db.prepare("SELECT answer FROM waits WHERE step=?").get(`core:needs_you:${id}`).answer, "job_ended");
  const j = h.job(id);
  assert.equal(j.needs_you_since, null);
  assert.ok(j.needs_you_total >= 600);
  // the retry is not stuck behind a question about a dead window
  await h.until(() => h.of("job_done").length === 1);
  assert.equal(h.of("job_done")[0].job, "demo:implement1:2");
  assert.equal(h.of("signal").length, 0);
  assert.deepEqual(rebuild.check("demo").diffs, []);
});

test("a job that finishes while its permission-prompt wait is open closes the wait and un-parks the spec", async (t) => {
  const { h, id } = await parkedPrompt(t, { project: "demo2" });
  fs.mkdirSync(path.dirname(h.job(id).report), { recursive: true });
  fs.writeFileSync(h.job(id).report, DONE);
  h.backend.push({ handle: handleOf(h, id), type: "gone" });
  await h.step();
  assert.equal(h.job(id).state, "done");
  assert.equal(h.job(id).needs_you_since, null);
  assert.equal(h.wait(), null);
  assert.notEqual(h.spec().state, "awaiting_you");
  assert.equal(h.of("check_requested").filter((e) => e.detail.check === "verify").length, 1); // the run went on
});

test("a ready worker that stops refreshing its status ends no_report at the report grace, not heartbeat_timeout", async (t) => {
  const h = mk(t, { script: { implement1: [{ status: "busy", at: 1 }, { status: "ready", at: 2 }] } });
  h.add();
  await h.until(() => h.tells.length === 1);
  const told = h.of("report_nudge")[0].ts;
  await h.until(() => h.clock.t >= told + 290); // silent for far more than the 120 s heartbeat
  assert.equal(h.of("job_failed").length, 0);
  await h.step(3);
  assert.equal(firstFail(h).detail.reason, "no_report");
  assert.ok(firstFail(h).ts >= told + 300 && firstFail(h).ts <= told + 305);
});

test("a window that cannot be closed is recorded as a failed step and does not stop the engine", async (t) => {
  const h = mk(t, { script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) } });
  let tried = 0;
  h.backend.close = async () => { tried++; throw new Error("no such pane"); };
  h.add();
  await h.until(h.done);
  await h.step(3);
  assert.equal(h.eng.halted, null);
  assert.equal(h.of("engine_error").length, 0);
  assert.equal(tried, 3); // once per job, not again every tick
  const failed = h.of("step_failed").filter((e) => e.detail.step_kind === "close_window");
  assert.equal(failed.length, 3);
  assert.equal(failed[0].detail.error, "no such pane");
  assert.equal(h.db.prepare("SELECT state FROM steps WHERE key='close_window:demo:implement1:1'").get().state, "failed");
  assert.deepEqual(rebuild.check("demo").diffs, []);
});

// ---- real runs of the platform calls the core's decisions rest on ----------------------------------------------

test("context tokens: python3 ctxsize.py reads the job's transcript; a missing one is null with its reason", (t) => {
  const env = tmpEnv();
  t.after(() => env.restore());
  const root = path.join(env.root, "projects");
  fs.mkdirSync(path.join(root, "-some-proj"), { recursive: true });
  const line = { type: "assistant", isSidechain: false, requestId: "r1",
    message: { usage: { input_tokens: 10, cache_read_input_tokens: 2000, cache_creation_input_tokens: 300, output_tokens: 5 } } };
  fs.writeFileSync(path.join(root, "-some-proj", "sess-1.jsonl"), JSON.stringify(line) + "\n");
  assert.deepEqual(core.contextTokens({ session_id: "sess-1" }, root), { context_tokens: 2310 });
  assert.deepEqual(core.contextTokens({ session_id: "nope" }, root), { context_tokens: null, context_missing: "no transcript for session nope" });
  assert.deepEqual(core.contextTokens({ session_id: null }, root), { context_tokens: null, context_missing: "no session id" });
});

test("fix_stats: measured with git over the review's head to HEAD", (t) => {
  const g = gitRepo();
  t.after(() => g.cleanup());
  fs.mkdirSync(path.join(g.dir, "test"));
  fs.writeFileSync(path.join(g.dir, "a.js"), "one\ntwo\nthree\n");
  fs.writeFileSync(path.join(g.dir, "test/a.test.js"), "test('x', () => {});\ntest('y', () => {});\n");
  g.git("add", "."); g.git("commit", "-q", "-m", "base");
  const base = g.git("rev-parse", "HEAD").trim();
  fs.writeFileSync(path.join(g.dir, "a.js"), "one\nTWO\nthree\nfour\n");
  fs.writeFileSync(path.join(g.dir, "b.js"), "new\n");
  fs.writeFileSync(path.join(g.dir, "test/a.test.js"), "test('x', () => {});\n");
  g.git("add", "."); g.git("commit", "-q", "-m", "fix");
  assert.deepEqual(core.fixStats(g.dir, base), { lines: 5, files: 3, added: 1, tests_removed: 1 });
  assert.equal(core.fixStats(g.dir, null), null);
});

// ---- task 8b: adopted jobs get a fresh heartbeat window on resume ---------------------------------------------
// Mutation run for this guard: the `resumed_at` / re-arm rows removed from the adopted branch of resume() ->
// this test fails (the job is failed heartbeat_timeout on the first tick after resume).
test("resume: an adopted job's heartbeat and no-progress deadlines are re-armed from the resume time", async (t) => {
  const h = mk(t, { script: { implement1: [{ status: "busy", at: 1 }] } });
  h.add();
  await h.until(() => h.job("demo:implement1:1") && h.job("demo:implement1:1").state === "running");
  const j = h.job("demo:implement1:1");
  h.eng.stop();
  const clock = h.clock;
  clock.t += 600; // the engine was down for 10 minutes: the last status is that old
  const backend = wrap(fake.createBackend({ script: {}, now: () => clock.t }), clock);
  backend.adopt = async () => true;
  const e2 = core.start({ project: "demo", repo: h.wt, now: () => clock.t, tmuxCtl: path.join(h.env.root, "tmux-ctl"), backend,
    integrate: async () => ({ outcome: "merged" }), finalize: async () => {}, tell: () => {}, notify: () => {}, transcriptRoot: h.env.root });
  t.after(() => e2.stop());
  const state = () => e2.db.prepare("SELECT state FROM jobs WHERE id=?").get(j.id).state;
  const reason = () => e2.db.prepare("SELECT detail FROM events WHERE kind='job_failed'").all().map((e) => JSON.parse(e.detail).reason);
  await e2.resume();
  assert.equal(e2.db.prepare("SELECT detail FROM events WHERE kind='resumed'").all().map((e) => JSON.parse(e.detail).watched)[0], 1);
  clock.t += 5; await e2.tick();
  assert.equal(state(), "running", "stale status from before the restart does not fail the job");
  for (let i = 0; i < 20; i++) { clock.t += 5; await e2.tick(); } // 105 s after resume
  assert.equal(state(), "running");
  for (let i = 0; i < 4; i++) { clock.t += 5; await e2.tick(); } // past 120 s after resume plus a tick
  assert.deepEqual(reason(), ["heartbeat_timeout"]);
  assert.deepEqual(rebuild.check("demo").diffs, []);
});

// Mutation: handleOf without resumedMs, or the dispatch not storing it -> the restarted engine adopts the pane as a
// fresh launch.
test("resume: a resumed pane's launch time is stored with the job and handed back to adopt", async (t) => {
  const h = mk(t, { smallSessions: true, script: { implement1: worker(DONE), review1: worker(FINDINGS(1)) } });
  const resume = h.backend.resume;
  h.backend.resume = async (...a) => ({ ...(await resume(...a)), resumedMs: 1234567 });
  h.add();
  await h.until(() => h.jobs().some((j) => j.kind === "fix" && j.state === "running"));
  assert.equal(h.backend.calls.filter((c) => c.method === "resume").length, 1);
  h.eng.stop();
  const clock = h.clock;
  const backend = wrap(fake.createBackend({ script: {}, now: () => clock.t }), clock);
  const adopted = [];
  backend.adopt = async (job, handle) => { adopted.push([job.kind, handle.resumedMs]); return true; };
  const e2 = core.start({ project: "demo", repo: h.wt, now: () => clock.t, tmuxCtl: path.join(h.env.root, "tmux-ctl"), backend,
    integrate: async () => ({ outcome: "merged" }), finalize: async () => {}, tell: () => {}, notify: () => {}, transcriptRoot: h.env.root });
  t.after(() => e2.stop());
  await e2.resume();
  assert.deepEqual(adopted, [["fix", 1234567]]);
});

// ---- final review fixes (I1, I3) ----------------------------------------------------------------------------
// Mutations run for these guards: the /^failed/ revert test of core.js back in place -> the I1 core test fails (no revert);
// the adoption row built from the pending job again -> the I3 test fails (brief and report null).

test("I1: tests red after the merge, architect parks, user denies -> the merge is reverted, then the denied spec is finalized", async (t) => {
  const calls = [];
  const h = mk(t, { script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS), architect: worker(DECIDE("park")) },
    integrate: async () => ({ outcome: "tests_red", merge: "abc" }),
    revert: async (spec) => { calls.push(["revert", spec.id]); return { outcome: "reverted" }; },
    finalize: async (spec, outcome) => { calls.push(["finalize", outcome]); } });
  h.add();
  await h.until(() => h.spec().state === "awaiting_you");
  h.signal("deny");
  await h.until(h.done);
  assert.match(h.spec().outcome, /^denied: /);
  assert.deepEqual(calls.map((c) => c[0]), ["revert", "finalize"]);
  assert.equal(h.of("fail_spec").length, 1);
});

test("I3: a worker adopted after a crash during dispatch gets its brief and report paths and can finish", async (t) => {
  const h = mk(t, { script: { implement1: [{ status: "busy", at: 1 }] } });
  h.add();
  await h.until(() => h.job("demo:implement1:1") && h.job("demo:implement1:1").state === "running");
  const j = h.job("demo:implement1:1");
  h.eng.stop();
  // the state at the crash: the job still pending (the `dispatched` event never committed), the step row says the window exists
  const d = require("../lib/engine/db").open("demo");
  d.exec(`UPDATE jobs SET state='pending', brief=NULL, report=NULL, base=NULL, pane=NULL, started_at=NULL WHERE id='${j.id}'`);
  d.exec(`DELETE FROM steps WHERE key='start_worker:${j.id}'`);
  d.prepare("INSERT INTO steps (key, spec, kind, state, result, created_at, updated_at) VALUES (?,?,?,?,?,1,1)")
    .run(`start_worker:${j.id}`, SPEC, "start_worker", "done", JSON.stringify({ reconciled: true, job: j.id, window: j.window, pane: "%77" }));
  d.close();
  const clock = h.clock;
  const backend = wrap(fake.createBackend({ script: {}, now: () => clock.t }), clock);
  backend.adopt = async () => true;
  const e2 = core.start({ project: "demo", repo: h.wt, now: () => clock.t, tmuxCtl: path.join(h.env.root, "tmux-ctl"), backend,
    integrate: async () => ({ outcome: "merged" }), finalize: async () => {}, tell: () => {}, notify: () => {}, transcriptRoot: h.env.root });
  t.after(() => e2.stop());
  await e2.resume();
  const row = e2.db.prepare("SELECT * FROM jobs WHERE id=?").get(j.id);
  assert.equal(row.state, "running");
  assert.equal(row.pane, "%77");
  assert.ok(row.brief && row.brief.endsWith(".md"), `brief ${row.brief}`);
  assert.ok(row.report && row.report.endsWith(".md"), `report ${row.report}`);
  fs.mkdirSync(path.dirname(row.report), { recursive: true });
  fs.writeFileSync(row.report, DONE);
  backend.push(status({ job: row.id, window: row.window, pane: row.pane }, "ready", clock));
  clock.t += 5; await e2.tick();
  assert.equal(e2.db.prepare("SELECT state FROM jobs WHERE id=?").get(j.id).state, "done");
});

// The core with the real integrate.js on a scratch repo for a `merge` spec: no fake integrate, finalize or revert.
function realMerge(t, { tasks, script, test: testCmd = "true", env: extraEnv }) {
  const env = tmpEnv();
  const g = gitRepo();
  fs.mkdirSync(path.join(g.dir, "docs/superpowers"), { recursive: true });
  fs.writeFileSync(path.join(g.dir, "docs/superpowers/engine.json"), JSON.stringify({ test: testCmd }));
  fs.writeFileSync(path.join(g.dir, ".gitignore"), ".superpowers/\n");
  g.git("add", "docs/superpowers/engine.json", ".gitignore");
  g.git("commit", "-q", "-m", "engine.json");
  const wt = path.join(env.root, "wt");
  g.git("worktree", "add", "-q", "-b", "spec-demo", wt, "main");
  fs.mkdirSync(path.join(wt, "docs/superpowers/plans"), { recursive: true });
  fs.mkdirSync(path.join(wt, "docs/superpowers/specs"), { recursive: true });
  fs.writeFileSync(path.join(wt, `${PLAN}.tasks.json`), JSON.stringify({ tasks }));
  fs.writeFileSync(path.join(wt, SPEC), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  cp.execFileSync("git", ["-C", wt, "add", "docs"]);
  cp.execFileSync("git", ["-C", wt, "commit", "-q", "-m", "feat"]);
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const clock = { t: 1000 };
  const backend = wrap(fake.createBackend({ script, now: () => clock.t }), clock);
  const eng = core.start({ project: "demo", repo: g.dir, backend, now: () => clock.t, tmuxCtl: ctl, tell: () => {}, notify: () => {},
    transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; }, env: extraEnv });
  t.after(() => { eng.stop(); g.cleanup(); env.restore(); });
  const spec = () => eng.db.prepare("SELECT * FROM specs WHERE id=?").get(SPEC);
  return { g, wt, eng, clock, spec,
    add: () => eng.addSpec({ id: SPEC, plan: PLAN, worktree: wt, branch: "spec-demo", integration: "merge", push: 0, batch: null }),
    async until(pred, max = 400) { for (let i = 0; i < max && !pred(); i++) { clock.t += 5; await eng.tick(); } assert.ok(pred(), `not reached; spec ${JSON.stringify(spec())}; events ${eng.db.prepare("SELECT kind, detail FROM events ORDER BY seq DESC LIMIT 8").all().map((e) => e.kind + " " + e.detail.slice(0, 160)).join(" // ")}`); },
    hasLedger: (ref) => g.git("ls-tree", "-r", "--name-only", ref).split("\n").some((f) => f.endsWith("progress.md")) };
}

test("real integrate, merge spec: a done spec merges and its ledger lands on main", async (t) => {
  const r = realMerge(t, { tasks: [task("T1")], script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) } });
  r.add();
  await r.until(() => r.spec().state === "done");
  assert.equal(r.spec().outcome, "merged");
  assert.ok(r.hasLedger("main"));
});

test("I1: a denied merge spec (real integrate) puts its ledger on the spec branch and never moves main", async (t) => {
  const r = realMerge(t, { tasks: GATED(), script: {} });
  const main = r.g.git("rev-parse", "main").trim();
  r.add();
  await r.until(() => r.spec().state === "awaiting_you");
  assert.equal(inbox.signal(r.eng.db, SPEC, "deny", undefined, r.clock.t).rc, 0);
  await r.until(() => r.spec().state === "done");
  assert.match(r.spec().outcome, /^denied: /);
  assert.equal(r.g.git("rev-parse", "main").trim(), main, "main did not move");
  assert.ok(r.hasLedger("spec-demo"), "ledger on the spec branch");
  assert.ok(!r.hasLedger("main"));
});

// ---- part 2, task 1: part 1 follow-ups (M1, M6, M9) --------------------------------------------------------------
// Mutations run for these guards (each made the named test fail):
//   M1: wtOf always returns spec.worktree        fails "M1: a merge spec whose worktree is gone"
//   M6: pumpAll() moved after drainAll() in tick fails "M6: a tick applies the commands of an undecided input"
//   M9: the six kinds parked like any other step fails "M9: an intent step of a measurement or notice kind never parks"
//   M9: metricsStart not called in startQueued   fails "M9: the core runs metrics start"

test("M1: a merge spec whose worktree is gone resumes from the plan and git state in repo, to done, with no engine_error", async (t) => {
  const r = realMerge(t, { tasks: [task("T1")], script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) } });
  // the first engine runs the real integrate to its end (merge, ledger, worktree removed), then dies before `integrated` is written
  const realIntegrate = require("../lib/engine/integrate");
  const e1 = core.start({ project: "demo2", repo: r.g.dir, backend: wrap(fake.createBackend({ script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) }, now: () => r.clock.t }), r.clock),
    now: () => r.clock.t, tmuxCtl: path.join(path.dirname(r.wt), "tmux-ctl"), tell: () => {}, notify: () => {}, transcriptRoot: path.dirname(r.wt), sleep: async () => {},
    integrate: async (spec) => {
      await realIntegrate.run({ db: e1.db, repo: r.g.dir, worktree: spec.worktree, tmuxCtl: path.join(path.dirname(r.wt), "tmux-ctl"), now: () => r.clock.t }, spec);
      throw new Error("crash after the merge");
    } });
  t.after(() => e1.stop());
  e1.addSpec({ id: SPEC, plan: PLAN, worktree: r.wt, branch: "spec-demo", integration: "merge", push: 0, batch: null });
  for (let i = 0; i < 400 && !e1.halted; i++) { r.clock.t += 5; await e1.tick(); }
  assert.match(e1.halted, /crash after the merge/);
  assert.equal(e1.db.prepare("SELECT state FROM specs WHERE id=?").get(SPEC).state, "integrating");
  assert.ok(!fs.existsSync(r.wt), "the real finalize removed the worktree");
  const crashSeq = e1.db.prepare("SELECT MAX(seq) AS s FROM events").get().s; // the deliberate crash is the last event so far
  e1.stop();
  r.eng.stop(); // the unused engine of the helper holds its own project; the second engine is another process's view of "demo2"
  const e2 = core.start({ project: "demo2", repo: r.g.dir, backend: wrap(fake.createBackend({ script: {}, now: () => r.clock.t }), r.clock),
    now: () => r.clock.t, tmuxCtl: path.join(path.dirname(r.wt), "tmux-ctl"), tell: () => {}, notify: () => {}, transcriptRoot: path.dirname(r.wt), sleep: async () => {} });
  t.after(() => e2.stop());
  await e2.resume();
  for (let i = 0; i < 40 && e2.db.prepare("SELECT state FROM specs WHERE id=?").get(SPEC).state !== "done"; i++) { r.clock.t += 5; await e2.tick(); }
  assert.equal(e2.halted, null, String(e2.halted));
  assert.deepEqual(e2.db.prepare("SELECT detail FROM events WHERE kind='engine_error' AND seq>?").all(crashSeq).map((x) => x.detail), []);
  assert.equal(e2.db.prepare("SELECT state, outcome FROM specs WHERE id=?").get(SPEC).state, "done");
});

test("M6: a tick applies the commands of an undecided input before it drains a worker row", async (t) => {
  const h = mk(t);
  h.add();
  // a worker row waits in the inbox when the spec starts: spec_started is an input none of whose commands is applied yet
  inbox.insert(h.db, { source: "worker", source_id: "w1", spec: SPEC, job: null, kind: "status", payload: { pane: "%1", state: "busy" } }, h.clock.t);
  await h.step(1);
  const ev = h.events();
  const started = ev.find((e) => e.kind === "spec_started");
  const cmd = ev.find((e) => e.detail.cause === started.seq);
  const row = ev.find((e) => e.kind === "inbox_worker");
  assert.ok(cmd, "the input's command was applied");
  assert.ok(cmd.seq < row.seq, `command event seq ${cmd.seq} before the worker row's seq ${row.seq}`);
});

test("M9: the core runs metrics start as the metrics_start step before spec_started, and a failed start never stops the spec", async (t) => {
  const h = mk(t);
  h.add();
  await h.step(1);
  const ev = h.events().map((e) => e.kind);
  assert.deepEqual(ev.slice(0, 4), ["spec_added", "step_intent", "step_done", "spec_started"]);
  const log = fs.readFileSync(path.join(h.env.root, "ctl.log"), "utf8");
  assert.equal(log.split("\n").filter((l) => l.startsWith("metrics start ")).length, 1);
  assert.match(log, new RegExp(`metrics start ${SPEC} --batch b1 --worktree ${h.wt}`));
  assert.equal(h.db.prepare("SELECT state FROM steps WHERE key=?").get(`metrics_start:${SPEC}`).state, "done");

  const f = mk(t, { metrics: 1 });
  f.add();
  await f.step(2);
  assert.equal(f.halted, undefined);
  assert.equal(f.db.prepare("SELECT state FROM steps WHERE key=?").get(`metrics_start:${SPEC}`).state, "failed");
  const kinds = f.events().map((e) => e.kind);
  assert.ok(kinds.indexOf("step_failed") < kinds.indexOf("spec_started"), "failed step, then the spec started");
  assert.equal(f.of("engine_error").length, 0);
});

test("M9: an intent step of a measurement or notice kind never parks on resume: unknown fails it, not_done reruns the start", async (t) => {
  const steps = require("../lib/engine/steps");
  const KINDS = ["metrics_start", "metrics_record", "metrics_ask", "artifact", "awake_off", "registry_report"];
  const h = mk(t, { has: 2 }); // `metrics has` answers 2: unknown
  h.add();
  for (const kind of KINDS) steps.begin(h.db, { key: `${kind}:x`, spec: SPEC, kind, facts: { spec: SPEC, batch: "b1" } }, { now: h.clock.t });
  await h.eng.resume();
  for (const kind of KINDS) {
    const row = h.db.prepare("SELECT state FROM steps WHERE key=?").get(`${kind}:x`);
    assert.equal(row.state, "failed", `${kind} is failed, not parked`);
  }
  assert.equal(h.of("step_failed").length, KINDS.length);
  assert.equal(h.wait(), null, "no wait was opened");
  assert.notEqual(h.spec().state, "awaiting_you");

  const n = mk(t, { has: 1 }); // not_done: the start runs again
  n.add();
  steps.begin(n.db, { key: `metrics_start:${SPEC}`, spec: SPEC, kind: "metrics_start", facts: { spec: SPEC, batch: "b1" } }, { now: n.clock.t });
  await n.eng.resume();
  assert.equal(n.db.prepare("SELECT state FROM steps WHERE key=?").get(`metrics_start:${SPEC}`).state, "done");
  assert.equal(fs.readFileSync(path.join(n.env.root, "ctl.log"), "utf8").split("\n").filter((l) => l.startsWith("metrics start ")).length, 1);
  const o = mk(t, { has: 1 }); // not_done for another kind: left to its owner, still at intent, not parked
  o.add();
  steps.begin(o.db, { key: "metrics_record:x", spec: SPEC, kind: "metrics_record", facts: { spec: SPEC, batch: "b1" } }, { now: o.clock.t });
  await o.eng.resume();
  assert.equal(o.db.prepare("SELECT state FROM steps WHERE key=?").get("metrics_record:x").state, "intent");
  assert.equal(o.wait(), null);
});

// Mutations: the NEVER_PARK branch moved after the `!s.spec` skip in resume() -> both rows stay at intent;
// "commit_report" dropped from NEVER_PARK -> the commit_report row stays at intent (git cannot tell in a plain dir: unknown).
test("M9 (pre-flight ruling 9): a spec-less awake_off or commit_report step left at intent is failed on resume, never parked or skipped", async (t) => {
  const steps = require("../lib/engine/steps");
  const h = mk(t);
  for (const kind of ["awake_off", "commit_report"]) steps.begin(h.db, { key: `${kind}:night`, kind, facts: {} }, { now: h.clock.t });
  await h.eng.resume();
  for (const kind of ["awake_off", "commit_report"]) assert.equal(h.db.prepare("SELECT state FROM steps WHERE key=?").get(`${kind}:night`).state, "failed", kind);
  assert.equal(h.of("step_failed").length, 2);
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM waits").get().n, 0, "nothing parked");
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM steps WHERE state='intent'").get().n, 0, "the done-spec intent count no longer includes them");
});

// ---- queue-fixes D10: integrate-only answers, integrate across ticks, the suite and main locks ---------------------
// Mutations run for these guards (each made the named test fail):
//   onSignal applies only when the turn is free (integrateOnly dropped)   fails "an answer to a spec parked at step integrate" and "parked by core:integrate"
//   holder() counts an integrating integrate-only spec                    fails "an answer to a spec parked at step integrate" (the third spec does not start)
//   act() awaits the integrate to its end                                 fails "an answer to a spec parked at step integrate" (A's dispatch ticks move)
//   onSignal applies every answer at once                                 fails "a spec parked at a user gate"
//   locks.clearAll not called in core.start                               fails "a lock row left by a killed engine"
//   locks.expire not called in the tick                                   fails "a lock older than the test timeout plus 10 minutes"
//   the integrate step row finished when the run starts                   fails "kill mid-suite"
const locks = require("../lib/engine/locks");
const SPEC_B = "docs/superpowers/specs/2026-01-02-other-design.md";
const PLAN_B = "docs/superpowers/plans/2026-01-02-other.md";
const SPEC_C = "docs/superpowers/specs/2026-01-03-third-design.md";
const PLAN_C = "docs/superpowers/plans/2026-01-03-third.md";
const GOOD2 = () => ({ implement1: worker(DONE), review1: worker(PASS), implement2: worker(DONE), review2: worker(PASS), final_review: worker(PASS) });

// mk() with spec B (one task) ahead of spec A (mk's own spec, two tasks) and a plan for a third spec C.
// o.integrateB(n, spec): the n-th integrate of B; every other integrate merges at once.
function pair(t, o = {}) {
  const calls = { b: 0 };
  const h = mk(t, { tasks: [task("T1"), task("T2")], script: GOOD2(), integrateGraceMs: 1, ...o,
    integrate: (spec) => (spec.id === SPEC_B ? o.integrateB(++calls.b, spec) : Promise.resolve({ outcome: "merged" })) });
  for (const [sp, pl] of [[SPEC_B, PLAN_B], [SPEC_C, PLAN_C]]) {
    fs.writeFileSync(path.join(h.wt, `${pl}.tasks.json`), JSON.stringify({ tasks: o.tasksB && sp === SPEC_B ? o.tasksB : [task("T1")] }));
    fs.writeFileSync(path.join(h.wt, sp), "# Other\n\n## Decisions\n\n- D1: keep it small.\n");
  }
  h.calls = calls;
  h.addB = () => h.eng.addSpec({ id: SPEC_B, plan: PLAN_B, worktree: h.wt, branch: "spec-other", integration: "merge", push: 0, batch: "b1" });
  h.addC = () => h.eng.addSpec({ id: SPEC_C, plan: PLAN_C, worktree: h.wt, branch: "spec-third", integration: "keep", push: 0, batch: "b1" });
  h.specOf = (id) => h.db.prepare("SELECT * FROM specs WHERE id=?").get(id);
  h.ofSpec = (kind, id) => h.of(kind).filter((e) => e.spec === id);
  h.signalB = (answer = "approve") => assert.equal(inbox.signal(h.db, SPEC_B, answer, undefined, h.clock.t).rc, 0);
  // B parked and A at work on its first job
  h.arrange = async () => {
    h.addB();
    h.add();
    await h.until(() => h.specOf(SPEC_B).state === "awaiting_you" && h.job("demo:implement1:1") && h.job("demo:implement1:1").state === "running");
  };
  return h;
}

// Ticks to A's end; `at(i)` runs before tick i. -> {job id: the tick its `dispatched` event was written in} for A.
async function ticksOfA(h, at = () => {}) {
  const seen = {};
  for (let i = 1; i <= 200 && h.spec().state !== "done"; i++) {
    await at(i);
    await h.step();
    for (const e of h.ofSpec("dispatched", SPEC)) if (!(e.job in seen)) seen[e.job] = i;
  }
  assert.equal(h.spec().state, "done");
  return seen;
}

test("an answer to a spec parked at step integrate is applied at once; it integrates beside the running spec, which is not delayed", async (t) => {
  // the control run: B stays parked, A runs to its end
  const c = pair(t, { integrateB: async () => ({ outcome: "tests_red_before" }) });
  await c.arrange();
  assert.equal(inbox.openWaitFor(c.db, SPEC_B).step, "integrate");
  const control = await ticksOfA(c);
  assert.equal(c.specOf(SPEC_B).state, "awaiting_you");
  c.eng.stop();

  // the same run with B approved while A's first job runs; B's integrate stays pending until the test releases it
  let release;
  const h = pair(t, { integrateB: (n) => (n === 1 ? Promise.resolve({ outcome: "tests_red_before" }) : new Promise((r) => { release = r; })) });
  await h.arrange();
  const dispatched = await ticksOfA(h, async (i) => {
    if (i === 1) h.signalB();
    if (i !== 2) return;
    // one tick after the signal: applied, not held, and B integrates while A is running
    assert.equal(h.ofSpec("signal", SPEC_B).length, 1);
    assert.equal(h.ofSpec("answer_held", SPEC_B).length, 0);
    assert.equal(h.specOf(SPEC_B).state, "integrating");
    assert.equal(h.calls.b, 2, "B's integrate started");
    assert.equal(h.spec().state, "running");
  });
  assert.deepEqual(dispatched, control, "each of A's jobs is dispatched on the tick it was without B's integrate");
  assert.equal(Object.keys(dispatched).length, 5);
  assert.equal(h.specOf(SPEC_B).state, "integrating");
  assert.equal(h.db.prepare("SELECT state FROM steps WHERE spec=? AND kind='integrate' ORDER BY created_at DESC LIMIT 1").get(SPEC_B).state, "intent",
    "the integrate row stays at intent until its result is emitted");
  // the queue is not at its end while B integrates, and B does not hold the turn: a third spec starts
  assert.equal(await h.eng.finish(), false);
  h.addC();
  await h.step();
  assert.equal(h.specOf(SPEC_C).state, "running", "the integrating spec is not the turn holder");
  release({ outcome: "merged" });
  await h.until(() => h.specOf(SPEC_B).state === "done");
  assert.equal(h.specOf(SPEC_B).outcome, "merged");
  assert.notEqual(h.specOf(SPEC_C).state, "done", "B finished while the third spec was still running");
  assert.equal(h.eng.halted, null);
});

test("a spec parked at a user gate while another holds the turn still gets answer_held", async (t) => {
  const h = pair(t, { tasksB: GATED(), integrateB: async () => ({ outcome: "merged" }) });
  await h.arrange();
  assert.equal(inbox.openWaitFor(h.db, SPEC_B).step, "core:gate:1");
  h.signalB();
  await h.step();
  assert.equal(h.ofSpec("answer_held", SPEC_B).length, 1);
  assert.equal(h.ofSpec("signal", SPEC_B).length, 0);
  assert.equal(h.specOf(SPEC_B).state, "awaiting_you");
});

test("a spec parked by core:integrate (prev_state integrating) is integrate-only too: its answer is applied at once", async (t) => {
  const h = pair(t, { integrateB: async (n) => (n === 1 ? { outcome: "parked", question: "live checkout is mid-change" } : { outcome: "merged" }) });
  await h.arrange();
  assert.equal(inbox.openWaitFor(h.db, SPEC_B).step, "core:integrate");
  assert.equal(h.ofSpec("awaiting_you", SPEC_B)[0].detail.prev_state, "integrating");
  h.signalB();
  await h.step(2);
  assert.equal(h.ofSpec("signal", SPEC_B).length, 1);
  assert.equal(h.ofSpec("answer_held", SPEC_B).length, 0);
  assert.equal(h.calls.b, 2);
  assert.equal(h.specOf(SPEC_B).state, "done");
  assert.equal(h.specOf(SPEC_B).outcome, "merged");
  assert.equal(h.spec().state, "running", "A was at work the whole time");
});

test("a lock row left by a killed engine is gone after core.start", async (t) => {
  const h = mk(t);
  h.eng.stop();
  const dbm = require("../lib/engine/db");
  const d = dbm.open("demo");
  d.prepare("INSERT INTO locks (name, holder, taken_at) VALUES ('suite', 'gone-spec', 1), ('main', 'gone-spec', 1)").run();
  d.close();
  const e2 = core.start({ project: "demo", repo: h.wt, backend: h.backend, now: () => h.clock.t, tell: () => {}, notify: () => {} });
  t.after(() => e2.stop());
  assert.equal(e2.db.prepare("SELECT COUNT(*) AS n FROM locks").get().n, 0);
});

test("a lock older than the test timeout plus 10 minutes is cleared on a tick, with one lock_expired event", async (t) => {
  const h = mk(t);
  const limit = 30 * 60 + 10 * 60;
  locks.take(h.db, "suite", "old-spec", h.clock.t - limit - 1);
  locks.take(h.db, "main", "young-spec", h.clock.t - limit + 60);
  await h.step();
  assert.deepEqual(h.db.prepare("SELECT name, holder FROM locks").all().map((r) => ({ ...r })), [{ name: "main", holder: "young-spec" }]);
  await h.step(2);
  const ev = h.of("lock_expired");
  assert.equal(ev.length, 1);
  assert.equal(ev[0].spec, "old-spec");
  assert.equal(ev[0].detail.lock, "suite");
  assert.equal(ev[0].detail.holder, "old-spec");
  assert.match(ev[0].detail.text, /suite lock.*old-spec/);
});

// Lead ruling R1: the `integrate` steps row stays at intent while its run goes on across ticks, so an engine killed
// mid-suite runs the integrate again on restart, once.
test("kill mid-suite: the restarted engine runs the integrate again and the spec ends merged, with one merge commit and no stale lock", async (t) => {
  const gate = fs.mkdtempSync(path.join(os.tmpdir(), "ecore-gate-"));
  t.after(() => fs.rmSync(gate, { recursive: true, force: true }));
  const runs = () => (fs.existsSync(path.join(gate, "runs")) ? fs.readFileSync(path.join(gate, "runs"), "utf8").split("\n").filter(Boolean) : []);
  // red until gate/pass exists; then each run records itself and waits for gate/go (or for the gate dir to go away)
  const stub = `[ -f "${gate}/pass" ] || exit 1; echo "$$" >> "${gate}/runs"; while [ -d "${gate}" ] && [ ! -f "${gate}/go" ]; do sleep 0.05; done`;
  const r = realMerge(t, { tasks: [task("T1")], script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) }, test: stub });
  const base = r.g.git("merge-base", "spec-demo", "main").trim();
  r.add();
  // the pre-merge run is red: the spec parks at step `integrate`, which makes it integrate-only
  await r.until(() => r.spec().state === "awaiting_you");
  assert.equal(inbox.openWaitFor(r.eng.db, SPEC).step, "integrate");
  fs.writeFileSync(path.join(gate, "pass"), "");
  assert.equal(inbox.signal(r.eng.db, SPEC, "approve", undefined, r.clock.t).rc, 0);
  await r.until(() => runs().length === 1);
  assert.equal(locks.holderOf(r.eng.db, "suite").holder, SPEC);
  const row = () => new (require("node:sqlite").DatabaseSync)(paths.dbPath("demo"), { readOnly: true });
  const peek = (sql) => { const d = row(); try { return d.prepare(sql).all().map((x) => ({ ...x })); } finally { d.close(); } };
  assert.deepEqual(peek("SELECT state FROM steps WHERE kind='integrate' ORDER BY created_at DESC LIMIT 1"), [{ state: "intent" }]);
  const firstShell = Number(runs()[0]);
  r.eng.stop(); // the kill: the suite is still running
  assert.deepEqual(peek("SELECT name FROM locks"), [{ name: "suite" }], "the killed engine left its lock row");

  const e2 = core.start({ project: "demo", repo: r.g.dir, backend: wrap(fake.createBackend({ script: {}, now: () => r.clock.t }), r.clock), now: () => r.clock.t,
    tmuxCtl: path.join(path.dirname(r.wt), "tmux-ctl"), tell: () => {}, notify: () => {}, transcriptRoot: path.dirname(r.wt), sleep: async () => { r.clock.t += 5; } });
  t.after(() => e2.stop());
  const spec = () => e2.db.prepare("SELECT * FROM specs WHERE id=?").get(SPEC);
  assert.equal(e2.db.prepare("SELECT COUNT(*) AS n FROM locks").get().n, 0, "the start cleared the stale lock");
  await e2.resume();
  const until = async (pred, what) => { for (let i = 0; i < 400 && !pred(); i++) { r.clock.t += 5; await e2.tick(); } assert.ok(pred(), `${what}; halted ${e2.halted}; spec ${JSON.stringify(spec())}`); };
  await until(() => runs().length === 2, "the restarted engine runs the pre-merge suite again");
  assert.equal(spec().state, "integrating");
  fs.writeFileSync(path.join(gate, "go"), "");
  await until(() => spec().state === "done", "the spec ends");
  assert.equal(spec().outcome, "merged");
  assert.equal(e2.halted, null);
  const merges = r.g.git("log", "--merges", "--format=%B%x00", "main").split("\0").map((m) => m.trim()).filter(Boolean);
  assert.equal(merges.length, 1, "exactly one merge commit");
  assert.ok(merges[0].split("\n").includes(`Engine-Step: merge:spec-demo@${base}`), merges[0]);
  assert.equal(e2.db.prepare("SELECT COUNT(*) AS n FROM locks").get().n, 0, "no stale lock row");
  assert.equal(runs().length, 3, "the killed pre-merge run, then one pre-merge and one post-merge run");
  assert.equal(e2.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='integrated' AND spec=?").get(SPEC).n, 2, "tests_red_before, then merged: the killed run emitted nothing");
  assert.throws(() => process.kill(firstShell, 0), "the killed engine's suite shell is gone");
});

// A run in the engine that waits for a lock is woken by the tick: the real core and the real integrate.js, two specs
// approved together. Mutation: no wakeWaiters() in the tick → this test fails (the second suite never starts).
test("two integrate-only specs approved together: the second waits for the test lock, says so in engine status, and runs after the first", async (t) => {
  const gate = fs.mkdtempSync(path.join(os.tmpdir(), "ecore-gate-"));
  t.after(() => fs.rmSync(gate, { recursive: true, force: true })); // a failed assertion must not leave a stub suite waiting
  const log = path.join(gate, "log");
  const lines = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean) : []);
  // red until gate/pass exists; then each run logs its start, waits for gate/go-<worktree> and logs its end
  const stub = `[ -f "${gate}/pass" ] || exit 1; d=$(basename "$PWD"); echo "S $d" >> "${log}"; ` +
    `while [ -d "${gate}" ] && [ ! -f "${gate}/go-$d" ]; do sleep 0.05; done; echo "E $d" >> "${log}"`;
  const r = realMerge(t, { tasks: [task("T1")], script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) }, test: stub });
  const wt2 = path.join(path.dirname(r.wt), "wt2");
  r.g.git("worktree", "add", "-q", "-b", "spec-other", wt2, "main");
  fs.mkdirSync(path.join(wt2, "docs/superpowers/plans"), { recursive: true });
  fs.mkdirSync(path.join(wt2, "docs/superpowers/specs"), { recursive: true });
  fs.writeFileSync(path.join(wt2, `${PLAN_B}.tasks.json`), JSON.stringify({ tasks: [task("T1")] }));
  fs.writeFileSync(path.join(wt2, SPEC_B), "# Other\n\n## Decisions\n\n- D1: keep it small.\n");
  cp.execFileSync("git", ["-C", wt2, "add", "docs"]);
  cp.execFileSync("git", ["-C", wt2, "commit", "-q", "-m", "feat other"]);
  r.eng.addSpec({ id: SPEC, plan: PLAN, worktree: r.wt, branch: "spec-demo", integration: "keep", push: 0, batch: null });
  r.eng.addSpec({ id: SPEC_B, plan: PLAN_B, worktree: wt2, branch: "spec-other", integration: "keep", push: 0, batch: null });
  const specOf = (id) => r.eng.db.prepare("SELECT * FROM specs WHERE id=?").get(id);
  await r.until(() => [SPEC, SPEC_B].every((id) => specOf(id).state === "awaiting_you"));
  for (const id of [SPEC, SPEC_B]) assert.equal(inbox.openWaitFor(r.eng.db, id).step, "integrate");
  fs.writeFileSync(path.join(gate, "pass"), "");
  for (const id of [SPEC, SPEC_B]) assert.equal(inbox.signal(r.eng.db, id, "approve", undefined, r.clock.t).rc, 0);

  const waits = () => r.eng.db.prepare("SELECT spec, detail FROM events WHERE kind='lock_wait' ORDER BY seq").all()
    .map((e) => [e.spec, JSON.parse(e.detail).text]);
  await r.until(() => lines().length === 1 && waits().length === 1);
  assert.deepEqual(waits(), [[SPEC_B, `waiting for the test lock (${SPEC})`]]);
  const SP = "  attempts 3/60 · tokens 0/5000000";
  const status = () => {
    const out = cp.spawnSync(process.execPath, [path.resolve(__dirname, "../bin/engine.js"), "status", "--project", "demo"], { encoding: "utf8" });
    assert.equal(out.status, 0, out.stderr);
    return out.stdout.trim().split("\n");
  };
  assert.deepEqual(status(), [`${SPEC}  integrating  -  keep${SP}`, `${SPEC_B}  integrating  -  keep${SP}  waiting for the test lock (${SPEC})`]);
  assert.deepEqual(lines(), ["S wt"], "the second suite has not started while the first runs");

  fs.writeFileSync(path.join(gate, "go-wt"), "");
  await r.until(() => lines().length === 3);
  assert.deepEqual(lines(), ["S wt", "E wt", "S wt2"]);
  assert.equal(status().find((l) => l.startsWith(SPEC_B)), `${SPEC_B}  integrating  -  keep${SP}`, "the wait is over");
  fs.writeFileSync(path.join(gate, "go-wt2"), "");
  await r.until(() => [SPEC, SPEC_B].every((id) => specOf(id).state === "done"));
  assert.deepEqual(lines(), ["S wt", "E wt", "S wt2", "E wt2"], "one suite at a time");
  assert.deepEqual([specOf(SPEC).outcome, specOf(SPEC_B).outcome], ["kept spec-demo", "kept spec-other"]);
  assert.equal(waits().length, 1);
  assert.equal(r.eng.db.prepare("SELECT COUNT(*) AS n FROM locks").get().n, 0);
  assert.equal(r.eng.halted, null);
});

// The engine emits an integrate's result in a later tick than the one that starts the run, so the order of the events does
// not depend on how long the integrate takes: the last job's window is closed first, then `integrated` and `spec_done`.
// Mutation: restore the 50 ms timer (the starting tick waits for the run) → the fast case fails.
for (const [speed, ticks] of [["fast", 0], ["slow", 10]]) {
  test(`a ${speed} integrate: the last window is closed before the integrated event`, async (t) => {
    let release = null;
    const integrate = ticks ? () => new Promise((r) => { release = r; }) : async () => ({ outcome: "merged" });
    const h = mk(t, { script: { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) }, integrate, integrateGraceMs: 1 });
    h.add();
    await h.until(() => h.of("integrate_requested").length === 1);
    if (ticks) {
      await h.step(ticks);
      assert.equal(h.of("integrated").length, 0);
      release({ outcome: "merged" });
    }
    await h.until(h.done);
    const mine = (e) => ["integrate_requested", "integrated", "spec_done"].includes(e.kind)
      || (e.kind.startsWith("step_") && String(e.detail.key).startsWith("close_window:demo:final_review"));
    assert.deepEqual(h.events().filter(mine).map((e) => e.kind), ["integrate_requested", "step_intent", "step_done", "integrated", "spec_done"]);
  });
}

// Queue-fixes D12: a spec watching its PR's checks holds no turn, the park its watch raises offers approve|fail, and an
// approve is applied at once. The real core and integrate.js; gh is a stub on the engine's PATH, origin a bare repository.
// Mutations: integrateOnly without the pr_watch row → A is never dispatched while B watches; core's act() drops the
// park's options → the wait offers approve|deny|fail.
test("a spec in pr_watch does not hold the turn while another spec runs; an approve to its park is applied at once", async (t) => {
  const forge = fs.mkdtempSync(path.join(os.tmpdir(), "ecore-forge-"));
  t.after(() => fs.rmSync(forge, { recursive: true, force: true }));
  const url = "https://github.com/o/r/pull/7";
  const answer = (bucket, rc) => {
    fs.writeFileSync(path.join(forge, "checks.json"), JSON.stringify([{ name: "ci/test", state: bucket.toUpperCase(), bucket }]));
    fs.writeFileSync(path.join(forge, "checks_rc"), String(rc));
  };
  answer("pending", 8);
  fs.writeFileSync(path.join(forge, "view.json"), JSON.stringify({ state: "OPEN", number: 7, mergeCommit: null, headRefOid: "abc999" }));
  fs.writeFileSync(path.join(forge, "gh"), `#!/bin/sh
d="${forge}"
echo "$1 $2" >> "$d/calls"
case "$1 $2" in
  "pr create") echo "${url}" ;;
  "pr checks") cat "$d/checks.json"; exit "$(cat "$d/checks_rc")" ;;
  "pr view") cat "$d/view.json" ;;
  "pr merge")
    if [ -f "$d/merge_refused" ]; then echo "X is not mergeable: the base branch policy prohibits the merge" >&2; exit 1; fi
    echo '{"state":"MERGED","number":7,"mergeCommit":{"oid":"abc123"}}' > "$d/view.json" ;;
esac
`, { mode: 0o755 });
  const script = GOOD2();
  const r = realMerge(t, { tasks: [task("T1"), task("T2")], script, env: { PATH: `${forge}:${process.env.PATH}`, GH_CONFIG_DIR: forge } });
  const bare = path.join(forge, "remote.git");
  cp.execFileSync("git", ["init", "-q", "--bare", bare]);
  r.g.git("remote", "add", "origin", bare);
  r.g.git("push", "-q", "origin", "main");
  r.g.git("config", `url.${bare}.insteadOf`, "https://github.com/o/r.git");
  r.g.git("remote", "set-url", "origin", "https://github.com/o/r.git");
  const wt2 = path.join(path.dirname(r.wt), "wt2");
  r.g.git("worktree", "add", "-q", "-b", "spec-other", wt2, "main");
  fs.mkdirSync(path.join(wt2, "docs/superpowers/plans"), { recursive: true });
  fs.mkdirSync(path.join(wt2, "docs/superpowers/specs"), { recursive: true });
  fs.writeFileSync(path.join(wt2, `${PLAN_B}.tasks.json`), JSON.stringify({ tasks: [task("T1")] }));
  fs.writeFileSync(path.join(wt2, SPEC_B), "# Other\n\n## Decisions\n\n- D1: keep it small.\n");
  cp.execFileSync("git", ["-C", wt2, "add", "docs"]);
  cp.execFileSync("git", ["-C", wt2, "commit", "-q", "-m", "feat other"]);
  const db = () => r.eng.db;
  const specOf = (id) => db().prepare("SELECT * FROM specs WHERE id=?").get(id);
  const ofB = (kind) => db().prepare("SELECT * FROM events WHERE spec=? AND kind=?").all(SPEC_B, kind);
  const watch = () => db().prepare("SELECT state FROM steps WHERE kind='pr_watch' AND spec=?").get(SPEC_B);
  const dispatchedA = () => !!db().prepare("SELECT 1 FROM jobs WHERE spec=? AND state='running'").get(SPEC);

  r.eng.addSpec({ id: SPEC_B, plan: PLAN_B, worktree: wt2, branch: "spec-other", integration: "mr", push: 1, batch: null });
  r.eng.addSpec({ id: SPEC, plan: PLAN, worktree: r.wt, branch: "spec-demo", integration: "keep", push: 0, batch: null });
  await r.until(() => specOf(SPEC_B).state === "integrating");
  assert.equal(specOf(SPEC).state, "queued");
  script.implement1 = [{ status: "busy", at: 1 }]; // A's first job stays at work for the rest of the test
  await r.until(dispatchedA);
  assert.equal(specOf(SPEC_B).state, "integrating");
  assert.equal(watch().state, "intent", "B is still watching");

  // the park is a refused merge: red checks no longer park, they start a ci_fix job (testing-model spec §3)
  fs.writeFileSync(path.join(forge, "merge_refused"), "");
  answer("pass", 0);
  await r.until(() => specOf(SPEC_B).state === "awaiting_you");
  const wait = inbox.openWaitFor(db(), SPEC_B);
  assert.deepEqual([wait.step, wait.options], ["core:integrate", "approve|fail"]);
  assert.ok(wait.question.startsWith(`gh pr merge refused on ${url}: `), wait.question);
  assert.equal(specOf(SPEC).state, "running", "A holds the turn");

  fs.rmSync(path.join(forge, "merge_refused"));
  assert.equal(inbox.signal(db(), SPEC_B, "approve", undefined, r.clock.t).rc, 0);
  r.clock.t += 5;
  await r.eng.tick();
  assert.equal(ofB("signal").length, 1, "applied at once");
  assert.equal(ofB("answer_held").length, 0);
  await r.until(() => specOf(SPEC_B).state === "done");
  assert.equal(specOf(SPEC_B).outcome, "merged abc123 (PR #7)");
  assert.equal(specOf(SPEC).state, "running");
  assert.ok(dispatchedA(), "A was at work the whole time");
  assert.equal(r.eng.halted, null);
});

// ---- queue-fixes final wave: the ask reaches the feed whole ----------------------------------------------------------
// Mutations: the feed line cut at 300 characters -> the log paths and the end are gone; park() always puts the
// recommendation first -> it is in the line twice.
test("an ask with evidence is one whole feed line: both log paths, the end of the question, the recommendation once", async (t) => {
  const evidence = require("../lib/engine/evidence");
  const run = { ...EVIDENCE, log: `/e/${"deep/".repeat(30)}demo-tests-before-1.log`, rerun: { state: "still_red", log: `/e/${"deep/".repeat(30)}demo-tests-rerun-2.log`, rc: 1 } };
  const h = mk(t, { script: GREEN_RUN, integrate: async () => ({ outcome: "tests_red_before", ...run }) });
  h.add();
  await h.until(() => h.spec().state === "awaiting_you");
  const q = h.wait().question;
  assert.ok(q.length > 300 && q.length <= evidence.QUESTION_MAX, String(q.length));
  const [line] = h.feed().filter((l) => l.kind === "awaiting_you");
  assert.equal(line.tier, "decision");
  assert.equal(line.text, `awaiting_you: ${q} — answer with: tmux-ctl engine signal ${SPEC} approve|deny|fail`);
  for (const part of [run.log, run.rerun.log, "approve runs the project tests again"]) assert.ok(line.text.includes(part), part);
  assert.equal(line.text.split("I recommend").length, 2, line.text);
  assert.ok(line.text.length < 2000, "one Discord message");
});

// ---- queue-fixes final wave: a red post-merge merge is isolated until it is decided --------------------------------
// The real core and the real integrate.js, two merge specs in their own worktrees. The project test is red in the
// branch named by a file in `gate` (`red-main`: every post-merge run). Mutations run for these guards:
//   the wait for a red merge removed                          fails every test of A parked or being decided
//   a parked red spec waited for like any other               fails "A parked red, then B approved" and "B holding the turn parks"
//   integrateOnly without the `prev_state integrating` rule   fails "B holding the turn parks" (answer_held)
//   the revert awaited inside the tick                        fails "a revert that waits for the main lock" (the tick never returns)
//   a pending revert not counted by atEnd                     fails "a revert that waits for the main lock" (finish() ends the queue)
//   pump marks a pending command applied                      fails "a revert that waits for the main lock" (A is never done)
function redPair(t, o = {}) {
  const gate = fs.mkdtempSync(path.join(os.tmpdir(), "ecore-red-"));
  t.after(() => fs.rmSync(gate, { recursive: true, force: true }));
  const flag = (name, on = true) => (on ? fs.writeFileSync(path.join(gate, name), "") : fs.rmSync(path.join(gate, name), { force: true }));
  const stub = `[ ! -f "${gate}/red-$(git rev-parse --abbrev-ref HEAD)" ]`;
  const script = { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS), architect: o.architect || worker(DECIDE("park")) };
  const r = realMerge(t, { tasks: [task("T1")], script, test: stub });
  fs.writeFileSync(path.join(r.wt, "a.txt"), "a\n");
  cp.execFileSync("git", ["-C", r.wt, "add", "a.txt"]);
  cp.execFileSync("git", ["-C", r.wt, "commit", "-q", "-m", "a"]);
  const wt2 = path.join(path.dirname(r.wt), "wt2");
  r.g.git("worktree", "add", "-q", "-b", "spec-other", wt2, "main");
  fs.mkdirSync(path.join(wt2, "docs/superpowers/plans"), { recursive: true });
  fs.mkdirSync(path.join(wt2, "docs/superpowers/specs"), { recursive: true });
  fs.writeFileSync(path.join(wt2, `${PLAN_B}.tasks.json`), JSON.stringify({ tasks: [task("T1")] }));
  fs.writeFileSync(path.join(wt2, SPEC_B), "# Other\n\n## Decisions\n\n- D1: keep it small.\n");
  fs.writeFileSync(path.join(wt2, "b.txt"), "b\n");
  cp.execFileSync("git", ["-C", wt2, "add", "docs", "b.txt"]);
  cp.execFileSync("git", ["-C", wt2, "commit", "-q", "-m", "b"]);
  const p = { ...r, flag, engine: r.eng };
  const db = () => p.engine.db;
  p.addA = () => p.engine.addSpec({ id: SPEC, plan: PLAN, worktree: r.wt, branch: "spec-demo", integration: "merge", push: 0, batch: null });
  p.addB = () => p.engine.addSpec({ id: SPEC_B, plan: PLAN_B, worktree: wt2, branch: "spec-other", integration: "merge", push: 0, batch: null });
  p.spec = (id) => db().prepare("SELECT * FROM specs WHERE id=?").get(id);
  p.of = (kind, id) => db().prepare("SELECT * FROM events WHERE spec=? AND kind=? ORDER BY seq").all(id, kind);
  p.signal = (id, answer) => assert.equal(inbox.signal(db(), id, answer, undefined, r.clock.t).rc, 0);
  p.until = async (pred, what) => {
    for (let i = 0; i < 400 && !pred(); i++) { r.clock.t += 5; await p.engine.tick(); }
    assert.ok(pred(), `not reached: ${what}; halted ${p.engine.halted}; events ${db().prepare("SELECT spec, kind, detail FROM events ORDER BY seq DESC LIMIT 8").all().map((e) => `${e.kind} ${e.detail.slice(0, 160)}`).join(" // ")}`);
  };
  p.ticks = async (n) => { for (let i = 0; i < n; i++) { r.clock.t += 5; await p.engine.tick(); } };
  p.merges = () => r.g.git("log", "--first-parent", "--reverse", "--format=%s", "main").split("\n").filter((s) => /^(Merge branch|Revert merge)/.test(s))
    .map((s) => s.replace(/^Revert merge .*/, "revert").replace(/^Merge branch '(.*)'$/, "$1"));
  p.waitingText = (id) => locks.waitingText(db(), id);
  p.restart = async () => {
    p.engine.stop();
    p.engine = core.start({ project: "demo", repo: r.g.dir, backend: wrap(fake.createBackend({ script, now: () => r.clock.t }), r.clock), now: () => r.clock.t,
      tmuxCtl: path.join(path.dirname(r.wt), "tmux-ctl"), tell: () => {}, notify: () => {}, transcriptRoot: path.dirname(r.wt), sleep: async () => { r.clock.t += 5; } });
    const started = p.engine;
    t.after(() => started.stop());
    await started.resume();
  };
  return p;
}
const RED_WAIT = `waiting for the red merge (${SPEC}) to be decided`;
const redQuestion = (p) => `main is red after ${SPEC}'s merge ${JSON.parse(p.of("integrated", SPEC)[0].detail).merge.slice(0, 12)}: decide ${SPEC} first`;
// B's open wait is the park for A's red merge
function assertRedPark(p) {
  const w = inbox.openWaitFor(p.engine.db, SPEC_B);
  assert.deepEqual([w.step, w.options, w.question], ["core:integrate", "approve|fail", redQuestion(p)]);
  assert.deepEqual(p.merges(), ["spec-demo"], "B did not merge onto the red main");
  assert.equal(p.waitingText(SPEC_B), null);
}
// The forced end (`engine stop`): with a spec still parked the engine idles, so the end is reached through force.
const end = async (p) => {
  assert.equal(await p.engine.finish(), false, "not forced: a parked spec keeps the engine up");
  for (let i = 0; i < 40; i++) { if (await p.engine.finish({ force: true })) return; await p.ticks(1); }
  assert.fail("the queue did not reach its end");
};

test("A parked red, then B approved: B parks naming A's merge, again on each approve, and a forced end closes the queue", async (t) => {
  const p = redPair(t);
  p.flag("red-spec-other"); // B's pre-merge run parks it, which makes it integrate-only
  p.addB();
  p.flag("red-main");
  p.addA();
  await p.until(() => p.spec(SPEC_B).state === "awaiting_you" && p.spec(SPEC).state === "awaiting_you", "both parked");
  assert.match(inbox.openWaitFor(p.engine.db, SPEC).step, /^architect:tests_red_after_merge:/);
  p.flag("red-spec-other", false);
  p.flag("red-main", false);
  for (let n = 2; n <= 3; n++) {
    p.signal(SPEC_B, "approve");
    await p.until(() => p.of("awaiting_you", SPEC_B).length === n && p.spec(SPEC_B).state === "awaiting_you", `B parked ${n} times`);
    assertRedPark(p);
  }
  await end(p);
  assert.match(p.spec(SPEC_B).outcome, /^failed — awaiting you: main is red after /);
  assert.equal(p.of("parked_failed", SPEC).length, 1, "A is closed by the forced end without a decision");
  // A ended as failed while it waits for the user is still undecided: B approved parks again
  p.signal(SPEC_B, "approve");
  await p.until(() => p.of("awaiting_you", SPEC_B).length === 4 && p.spec(SPEC_B).state === "awaiting_you", "B parks behind the ended A");
  assertRedPark(p);
  // A decided, then B approved: the revert, then B's merge
  p.signal(SPEC, "deny");
  await p.until(() => p.spec(SPEC).state === "done", "A ends");
  p.signal(SPEC_B, "approve");
  await p.until(() => p.spec(SPEC_B).state === "done", "B ends");
  assert.match(p.spec(SPEC).outcome, /^denied: /);
  assert.equal(p.spec(SPEC_B).outcome, "merged");
  assert.deepEqual(p.merges(), ["spec-demo", "revert", "spec-other"]);
  assert.equal(p.engine.halted, null);
});

for (const restart of [false, true]) {
  test(`B holding the turn parks when it reaches its merge behind a parked A${restart ? ", and A's answer after a restart goes on" : ""}: the turn is free`, async (t) => {
    const p = redPair(t);
    p.flag("red-main");
    p.addA();
    p.addB();
    await p.until(() => p.spec(SPEC).state === "awaiting_you", "A parked");
    p.flag("red-main", false);
    await p.until(() => p.spec(SPEC_B).state === "awaiting_you", "B parks");
    assertRedPark(p);
    p.engine.addSpec({ id: SPEC_C, plan: PLAN, worktree: p.wt, branch: "spec-third", integration: "keep", push: 0, batch: null });
    await p.ticks(1);
    assert.equal(p.spec(SPEC_C).state, "running", "B holds no turn: the next spec starts");
    if (restart) await p.restart();
    p.signal(SPEC, "deny");
    await p.ticks(1);
    assert.equal(p.of("answer_held", SPEC).length, 0, "A's answer is applied at once, though another spec holds the turn");
    await p.until(() => p.spec(SPEC).state === "done", "A ends");
    p.signal(SPEC_B, "fail");
    await p.until(() => p.spec(SPEC_B).state === "done", "B ends");
    assert.match(p.spec(SPEC_B).outcome, /^failed — /);
    assert.deepEqual(p.merges(), ["spec-demo", "revert"]);
    assert.equal(p.engine.halted, null);
  });
}

// an architect that stays at work for 300 s of the fake clock, then decides
const slowArchitect = (decision) => [{ status: "busy", at: 1 }, { status: "busy", at: 100 }, { status: "busy", at: 200 },
  { report: DECIDE(decision), at: 300 }, { status: "ready", at: 301 }];
for (const decision of ["fail_spec", "park"]) {
  test(`B waits while A's architect is at work, and ${decision === "park" ? "parks when A parks" : "merges after A's revert"}`, async (t) => {
    const p = redPair(t, { architect: slowArchitect(decision) });
    p.flag("red-spec-other");
    p.addB();
    p.flag("red-main");
    p.addA();
    await p.until(() => p.spec(SPEC_B).state === "awaiting_you" && p.of("escalated", SPEC).length === 1, "B parked, A escalated");
    p.flag("red-spec-other", false);
    p.flag("red-main", false);
    p.signal(SPEC_B, "approve");
    await p.until(() => p.waitingText(SPEC_B) === RED_WAIT, "B waits for A");
    await p.ticks(5);
    assert.equal(p.spec(SPEC_B).state, "integrating");
    assert.deepEqual(p.merges(), ["spec-demo"]);
    assert.equal(await p.engine.finish(), false);
    if (decision === "park") {
      await p.until(() => p.of("awaiting_you", SPEC_B).length === 2, "B parks");
      assertRedPark(p);
      await end(p);
    } else {
      await p.until(() => p.spec(SPEC).state === "done" && p.spec(SPEC_B).state === "done", "both end");
      assert.equal(p.spec(SPEC_B).outcome, "merged");
      assert.deepEqual(p.merges(), ["spec-demo", "revert", "spec-other"]);
    }
    assert.equal(p.engine.halted, null);
  });
}

for (const restart of [false, true]) {
  test(`a revert that waits for the main lock does not block the tick or end the queue${restart ? ", and runs after a restart" : ""}`, async (t) => {
    const p = redPair(t);
    p.flag("red-main");
    p.addA();
    await p.until(() => p.spec(SPEC).state === "awaiting_you", "A parked");
    locks.take(p.engine.db, locks.MAIN, "other", p.clock.t);
    p.signal(SPEC, "fail"); // A stays awaiting_you until the revert is done
    await p.ticks(5);
    assert.equal(p.spec(SPEC).state, "awaiting_you");
    assert.equal(p.waitingText(SPEC), "waiting for the main lock (other)");
    assert.equal(p.of("lock_wait", SPEC).filter((e) => JSON.parse(e.detail).lock === "main").length, 1);
    assert.equal(await p.engine.finish(), false, "a pending revert keeps the queue open");
    assert.deepEqual(p.merges(), ["spec-demo"]);
    if (restart) await p.restart(); // the start clears the lock table
    else locks.release(p.engine.db, locks.MAIN, "other");
    await p.until(() => p.spec(SPEC).state === "done", "A ends");
    assert.deepEqual(p.merges(), ["spec-demo", "revert"]);
    assert.equal(p.engine.db.prepare("SELECT COUNT(*) AS n FROM locks").get().n, 0);
    assert.equal(p.of("fail_spec", SPEC).length, 1);
    assert.equal(p.of("ruling", SPEC).filter((e) => JSON.parse(e.detail).by === "user").length, 1, "no command is applied twice");
    assert.equal(p.engine.halted, null);
  });
}

// ---- the CI-fix loop (testing-model spec §3) ------------------------------------------------------------------------

// Mutations: the ci_red fields left out of the `integrated` event → the strategy's job has no mode; out of the job's
// detail → the brief names no logs file; ci_fix without a report shape → the job never ends and the run times out.
test("a red PR: the ci_red result starts one ci_fix job with the mode and the logs in its brief; its end integrates again", async (t) => {
  const red = { outcome: "ci_red", mode: "quarantine", url: "https://github.com/o/r/pull/7", logs: "/e/logs/ci-red-0.log", round: 0, checks: ["test"] };
  let n = 0;
  const h = mk(t, { script: { ...GREEN_RUN, ci_fix: worker(DONE) }, integrate: async () => (++n === 1 ? red : { outcome: "merged abc (PR #7)" }) });
  h.add();
  await h.until(h.done);
  assert.equal(n, 2, "one integrate per round");
  assert.equal(h.spec().outcome, "merged abc (PR #7)");
  const jobs = h.jobs().filter((j) => j.kind === "ci_fix");
  assert.deepEqual(jobs.map((j) => [j.tier, j.state]), [["standard", "done"]]);
  const d = JSON.parse(jobs[0].detail);
  assert.deepEqual([d.round, d.mode, d.logs, d.url, d.checks], [1, "quarantine", red.logs, red.url, ["test"]]);
  const brief = fs.readFileSync(jobs[0].brief, "utf8");
  assert.ok(brief.includes(red.logs) && brief.includes(red.url), brief);
  const own = brief.slice(brief.indexOf("\n\n---\n\n") + 7); // the job's own part: the rule file prefix is not counted
  assert.ok(Buffer.byteLength(own) <= 2048, `${Buffer.byteLength(own)} bytes`);
  assert.equal(h.spec().spent_attempts, 4, "the ci_fix job reserves an attempt like any job");
});
