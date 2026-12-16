"use strict";
// engine-desk-controls Part 2: the budget park's recommendation. Pure: policy.budgetRecommendation over a spec's
// budget_reserve / task_complete / fix_round events in seq order.
const test = require("node:test");
const assert = require("node:assert/strict");
const policy = require("../lib/engine/policy");

const APPROVE = { option: "approve", why: "budget too small for a plan this size", confidence: "medium" };
const LOOP = { option: "fail", why: "the spec is looping", confidence: "medium" };
const ev = (kind, task = null) => ({ kind, task });

// mutation: put back the old rule (approve only when the last three completed tasks had no fix round) -> this fails
test("S1 a's real history at its budget park (steady completions, some fix rounds) recommends approve", () => {
  const events = require("./fixtures/s1a-budget-events.json").map(([kind, task]) => ev(kind, task));
  assert.equal(events.length, 59);
  assert.deepEqual(policy.budgetRecommendation(events), APPROVE);
});

// mutation: make budgetRecommendation always approve -> this fails
test("fix rounds with no task completed in the last 10 attempts recommend fail: the spec is looping", () => {
  const loop = Array.from({ length: 12 }, () => [ev("budget_reserve"), ev("fix_round", 7)]).flat();
  assert.deepEqual(policy.budgetRecommendation([ev("task_complete", 1), ...loop]), LOOP, "a completion 12 attempts ago is outside the window");
  assert.deepEqual(policy.budgetRecommendation(loop), LOOP);
});

test("a completion within the last 10 attempts, or with fewer than 10 attempts at all, recommends approve", () => {
  const nine = Array.from({ length: 9 }, () => ev("budget_reserve"));
  assert.deepEqual(policy.budgetRecommendation([ev("budget_reserve"), ev("task_complete", 1), ...nine]), APPROVE);
  assert.deepEqual(policy.budgetRecommendation([ev("budget_reserve"), ev("task_complete", 1), ev("budget_reserve")]), APPROVE);
  assert.deepEqual(policy.budgetRecommendation([]), LOOP);
});
