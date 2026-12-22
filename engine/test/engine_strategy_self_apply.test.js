"use strict";
// Table tests for the self_apply job in the spec-driven strategy: events in, commands out, every input deep-frozen.
const { test } = require("node:test");
const assert = require("node:assert/strict");

const { decide, selfApplies } = require(`../lib/engine/strategy/${process.env.ENGINE_STRATEGY || "spec_driven"}`);
const { DEFAULT_RETRY, retryFor } = require("../lib/engine/policy");

const RETRY = Object.fromEntries(Object.keys(DEFAULT_RETRY).map((k) => [k, retryFor({}, k)]));
const clone = (v) => JSON.parse(JSON.stringify(v));
function deepFreeze(v) {
  if (v && typeof v === "object" && !Object.isFrozen(v)) { Object.freeze(v); Object.values(v).forEach(deepFreeze); }
  return v;
}

const M = (n, over = {}) => ({ n, subject: `task ${n}`, tier: "mechanical", files: [`src/f${n}.js`], verifyCommand: `test ${n}`, patch: `diff ${n}`, ...over });
const selfApply = (task) => ({ type: "start_job", kind: "self_apply", task, tier: "mechanical" });
const implement = (task, tier, extra) => ({ type: "start_job", kind: "implement", task, tier, ...extra });
const batch = (...tasks) => ({ type: "start_job", kind: "review", tier: "standard", tasks });
const FAIL = { stage: "verify", reason: "test 1 red", log: "/tmp/log" };

function harness(tasks) {
  const jobs = [], events = [];
  let seq = 0;
  const h = {
    jobs, events,
    feed(kind, detail = {}) {
      const event = { seq: ++seq, ts: seq, spec: "s", job: detail.job || null, kind, detail: { rows: [], ...detail } };
      const state = { spec: { id: "s", state: "running" }, tasks, jobs, events, retry: RETRY };
      const cmds = decide(deepFreeze(clone(state)), deepFreeze(clone(event)));
      events.push(event);
      for (const c of cmds) {
        if (c.type !== "start_job") continue;
        jobs.push({ id: `s:${c.kind}${c.task === undefined ? "" : c.task}:${jobs.length + 1}`, spec: "s", kind: c.kind, task: c.task === undefined ? null : c.task, tier: c.tier, state: "running" });
      }
      return cmds;
    },
    last(kind, task) { return [...jobs].reverse().find((x) => x.kind === kind && x.task === task); },
    start() { h.feed("spec_started"); return h.feed("stale_result", { stale: false }); },
    applied(task) { return h.feed("job_done", { job: h.last("self_apply", task).id, kind: "self_apply", task, applied: true, sha: "abc", base: "b", changed: ["x"] }); },
    red(task, f = FAIL) { return h.feed("job_done", { job: h.last("self_apply", task).id, kind: "self_apply", task, applied: false, ...f }); },
    done(kind, task) { return h.feed("job_done", { job: h.last(kind, task).id, kind, task, status: { status: "done", commits: ["c"], concerns: [] } }); },
    failed(kind, task) { return h.feed("job_failed", { job: h.last(kind, task).id, kind, task, reason: "gone" }); },
  };
  return h;
}

test("a mechanical task with a patch starts a self_apply job, not an implement job", () => {
  // mutation: drop the selfApplies branch in advance → an implement job starts
  assert.deepEqual(harness([M(1)]).start(), [selfApply(1)]);
});

test("no self_apply for: a standard task with a patch, a mechanical task with patch null, an empty or blank verifyCommand, a user-gate task", () => {
  const cases = [
    [M(1, { tier: "standard" }), "standard"],
    [M(1, { patch: null }), "mechanical"],
    [M(1, { verifyCommand: "" }), "mechanical"],
    [M(1, { verifyCommand: "   " }), "mechanical"],
    [M(1, { gate: true }), "mechanical"],
  ];
  for (const [task, tier] of cases) {
    assert.equal(selfApplies(task), false);
    assert.deepEqual(harness([task]).start(), [implement(1, tier)]);
  }
});

test("self_apply green: the task is held for review exactly as after a green check", () => {
  const h = harness([M(1), M(2)]);
  assert.deepEqual(h.start(), [selfApply(1)]);
  assert.deepEqual(h.applied(1), [selfApply(2)]);
  const out = h.applied(2);
  assert.deepEqual(out, [batch(1, 2)]);
  assert.ok(!out.some((c) => c.type === "run_check"));
});

test("self_apply red: one implement job on the task's tier, with patch_failed", () => {
  const h = harness([M(1)]);
  h.start();
  assert.deepEqual(h.red(1), [implement(1, "mechanical", { patch_failed: FAIL })]);
});

test("after the fallback the flow is today's", () => {
  const h = harness([M(1)]);
  h.start();
  h.red(1);
  assert.deepEqual(h.done("implement", 1), [{ type: "run_check", task: 1 }]);
  const implId = h.last("implement", 1).id;
  const red = h.feed("check_result", { task: 1, ok: false, text: "not ok" });
  assert.equal(red[0].kind, "fix");
  assert.equal(red[0].resume_of, implId);
  h.done("fix", 1);
  assert.deepEqual(h.feed("check_result", { task: 1, ok: true }), [{ type: "start_job", kind: "review", task: 1, tier: "standard" }]);
});

test("a self_apply result never counts as a failure", () => {
  // implement allows two attempts: the first failed attempt after a red self-apply must not escalate
  const h = harness([M(1)]);
  h.start();
  h.red(1);
  assert.deepEqual(h.failed("implement", 1), []);
  const out = h.feed("job_failed", { job: h.last("implement", 1).id, kind: "implement", task: 1, reason: "gone" });
  assert.equal(out[0] && out[0].case, "failed_twice");
});

test("replaying the same events gives the same commands", () => {
  const run = (red) => {
    const h = harness([M(1), M(2)]);
    const out = [h.start()];
    out.push(red ? h.red(1) : h.applied(1));
    return out;
  };
  for (const red of [false, true]) assert.deepEqual(run(red), run(red));
});
