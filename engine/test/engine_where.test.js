// tier: fast
"use strict";
// where(state) of the table-driven strategy (spec 2026-12-22-engine-step-table-design, section 9b): the step label of
// the spec and of every task, and the last row that fired, on written-out histories.
const { test } = require("node:test");
const assert = require("node:assert/strict");

const strategy = require("../lib/engine/strategy/table_driven");
const { DEFAULT_RETRY, retryFor } = require("../lib/engine/policy");
const { deepFreeze, clone } = require("./strategy_compare");

const RETRY = Object.fromEntries(Object.keys(DEFAULT_RETRY).map((k) => [k, retryFor({}, k)]));

const task = (tier, over = {}) => (n) => ({ n, subject: `task ${n}`, tier, files: [`src/f${n}.js`], verifyCommand: `test ${n}`, ...over });
const S = task("standard");
const M = task("mechanical");
const P = task("mechanical", { patch: "diff" });
const plan = (...kinds) => kinds.map((kind, i) => kind(i + 1));

const used = new Set(); // "task:<label>" and "spec:<label>" of every asserted answer

// Plays the engine core: keeps the event log and the job rows, feeds decide() one event at a time.
function harness(tasks) {
  const jobs = [];
  const events = [];
  let seq = 0;
  const h = {
    state: () => deepFreeze(clone({ spec: { id: "s", state: "running" }, tasks, jobs, events, retry: RETRY })),
    feed(kind, detail = {}) {
      const event = { seq: ++seq, ts: seq, spec: "s", job: detail.job || null, kind, detail: { rows: [], ...detail } };
      const cmds = strategy.decide(h.state(), deepFreeze(clone(event)));
      events.push(event);
      for (const c of cmds) {
        if (c.type !== "start_job") continue;
        const n = c.task === undefined ? null : c.task;
        jobs.push({ id: `s:${c.kind}${n === null ? "" : n}:${jobs.length + 1}`, spec: "s", kind: c.kind, task: n, tier: c.tier, state: "running" });
      }
      return cmds;
    },
    start: (stale = false) => { h.feed("spec_started"); h.feed("stale_result", { stale }); },
    done(kind, n, status, extra = {}) {
      const job = [...jobs].reverse().find((j) => j.kind === kind && (n === undefined || j.task === n));
      assert.ok(job, `no ${kind} job for task ${n}`);
      const fallback = /review/.test(kind) ? { verdict: "pass", findings: [] } : { status: "done", concerns: [] };
      h.feed("job_done", { job: job.id, kind, task: job.task, status: status || fallback, ...extra });
    },
    check: (n, ok) => h.feed("check_result", ok ? { task: n, ok: true } : { task: n, ok: false, text: `not ok ${n}` }),
    // implement <n> reported done and its check came back green
    green(n) { h.done("implement", n); h.check(n, true); },
  };
  return h;
}

// where(h) is exactly {spec, tasks, row}; the labels count as used.
function at(h, spec, tasks, row) {
  const got = strategy.where(h.state());
  assert.deepStrictEqual(got, { spec, tasks, row });
  if (got.spec !== null) used.add(`spec:${got.spec}`);
  for (const label of Object.values(got.tasks)) used.add(`task:${label}`);
}

const important = (n) => ({ verdict: "findings", findings: [{ severity: "important", task: n, text: "wrong" }] });

test("1: an empty history", () => {
  at(harness(plan(S)), null, { 1: "waiting" }, null);
});

test("2: started", () => {
  const h = harness(plan(S));
  h.feed("spec_started");
  at(h, "stale_check", { 1: "waiting" }, "start.check");
});

test("3: a stale plan", () => {
  const h = harness(plan(S));
  h.start(true);
  at(h, "refreshing", { 1: "waiting" }, "stale.refresh");
});

test("4: a fresh plan", () => {
  const h = harness(plan(S, S));
  h.start();
  at(h, "tasks", { 1: "implementing", 2: "waiting" }, "adv.next_task");
});

test("5: the worker is done", () => {
  const h = harness(plan(S, S));
  h.start();
  h.done("implement", 1);
  at(h, "tasks", { 1: "checking", 2: "waiting" }, "worker.task");
});

test("6: a red check", () => {
  const h = harness(plan(S, S));
  h.start();
  h.done("implement", 1);
  h.check(1, false);
  at(h, "tasks", { 1: "bouncing", 2: "waiting" }, "check.red_fix");
});

test("7: the third red check", () => {
  const h = harness(plan(S, S));
  h.start();
  h.done("implement", 1);
  h.check(1, false);
  h.done("fix", 1);
  h.check(1, false);
  h.done("fix", 1);
  h.check(1, false);
  at(h, "architect", { 1: "architect", 2: "waiting" }, "check.red_architect");
});

test("8: a batch that is still growing", () => {
  const h = harness(plan(M, M));
  h.start();
  h.green(1);
  at(h, "tasks", { 1: "held", 2: "implementing" }, "adv.next_task");
});

test("9: a batch review with a finding on the first task", () => {
  const h = harness(plan(M, M));
  h.start();
  h.green(1);
  h.green(2);
  at(h, "tasks", { 1: "in_review", 2: "in_review" }, "adv.review_held");
  h.done("review", undefined, important(1));
  at(h, "tasks", { 1: "fixing", 2: "passed" }, "fix.round_resume");
});

test("10: a plan patch, then its review passes", () => {
  const h = harness(plan(P));
  h.start();
  at(h, "tasks", { 1: "applying" }, "adv.next_patch");
  h.done("self_apply", 1, undefined, { applied: true, changed: ["src/f1.js"] });
  h.done("review", 1);
  at(h, "final_review", { 1: "passed" }, "adv.final_review");
});

test("11: a final finding, then a PR that stays red", () => {
  const h = harness(plan(P));
  h.start();
  h.done("self_apply", 1, undefined, { applied: true, changed: ["src/f1.js"] });
  h.done("review", 1);
  h.done("final_review", undefined, important(1));
  at(h, "fix_wave", { 1: "passed" }, "final.findings");
  h.done("fix_wave");
  at(h, "re_review", { 1: "passed" }, "worker.fix_wave");
  h.done("re_review");
  at(h, "integrating", { 1: "passed" }, "verdict.clean");
  const red = () => h.feed("integrated", { outcome: "ci_red", url: "u", checks: ["a"] });
  red();
  at(h, "ci_fix", { 1: "passed" }, "ci.fix");
  h.done("ci_fix");
  red();
  h.done("ci_fix");
  red();
  at(h, "asking", { 1: "passed" }, "ci.ask");
});

test("12: merged, a lead-only task, and a check for a task the plan does not have", () => {
  const h = harness(plan(S, task("standard", { leadOnly: true })));
  h.start();
  h.green(1);
  h.done("review", 1);
  h.done("final_review");
  h.feed("integrated", { outcome: "merged" });
  h.check(9, true);
  at(h, "done", { 1: "passed" }, "check.no_task");
});

test("an event for a task the plan does not have answers and never throws", () => {
  const h = harness(plan(S));
  h.start();
  h.feed("job_done", { kind: "implement", task: 9, status: { status: "done" } });
  h.feed("job_failed", { kind: "implement", task: 9, reason: "gone" });
  h.feed("architect_decision", { case: "verify_red", decision: "proceed", ruling: "r", task: 9 });
  h.feed("job_done", { kind: "review", task: 9, status: important(9) });
  assert.deepStrictEqual(Object.keys(strategy.where(h.state()).tasks), ["1"]);
  h.feed("job_done", { kind: "fix", task: 9, status: { status: "blocked" } });
  at(h, "architect", { 1: "implementing" }, "done.blocked");
});

// Runs last: the tests of this file run in order.
test("the histories use all 21 labels", () => {
  assert.equal(used.size, 21, [...used].sort().join(" "));
});
