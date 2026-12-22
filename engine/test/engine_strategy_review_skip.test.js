"use strict";
// Table tests for `review: skip` in the spec-driven strategy: events in, commands out, every input deep-frozen.
const { test } = require("node:test");
const assert = require("node:assert/strict");

const { decide } = require(`../lib/engine/strategy/${process.env.ENGINE_STRATEGY || "spec_driven"}`);
const { DEFAULT_RETRY, retryFor } = require("../lib/engine/policy");

const RETRY = Object.fromEntries(Object.keys(DEFAULT_RETRY).map((k) => [k, retryFor({}, k)]));
const clone = (v) => JSON.parse(JSON.stringify(v));
function deepFreeze(v) {
  if (v && typeof v === "object" && !Object.isFrozen(v)) { Object.freeze(v); Object.values(v).forEach(deepFreeze); }
  return v;
}
const DOCS = ["docs/a.md", "engine/test/a.test.js"];
const S = (n, over = {}) => ({ n, subject: `task ${n}`, tier: "standard", files: ["engine/test/a.test.js", "docs/a.md"], review: "skip", ...over });
const M = (n, over = {}) => ({ n, subject: `task ${n}`, tier: "mechanical", files: [`src/f${n}.js`], ...over });
const implement = (task, tier) => ({ type: "start_job", kind: "implement", task, tier });
const review = (task, tier = "standard") => ({ type: "start_job", kind: "review", task, tier });
const batch = (...tasks) => ({ type: "start_job", kind: "review", tier: "standard", tasks });
const skipped = (task, files) => ({ type: "ledger", kind: "review_skipped", task, files });
const forced = (task, text) => ({ type: "log", kind: "review_forced", task, text: `review: skip overridden for task ${task}: ${text}` });
const FINAL = [{ type: "set_state", state: "final_review" }, { type: "start_job", kind: "final_review", tier: "frontier" }];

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
    implemented(task) { return h.feed("job_done", { job: h.last("implement", task).id, kind: "implement", task, status: { status: "done", commits: ["c"], concerns: [] } }); },
    check(task, ok = true, extra = {}) { return h.feed("check_result", { task, ok, ...extra }); },
  };
  return h;
}
const run = (tasks, changed) => {
  const h = harness(tasks);
  h.start(); h.implemented(1);
  return h.check(1, true, changed === undefined ? {} : { changed });
};

test("a flagged task whose diff is its declared tests and docs is passed with no review job", () => {
  // mutation: skipAllowed(t.plan, changed || []) elsewhere is covered below; here drop the skip branch → a review job starts
  assert.deepEqual(run([S(1), S(2)], DOCS), [skipped(1, 2), implement(2, "standard")]);
  assert.deepEqual(run([S(1)], DOCS), [skipped(1, 2), ...FINAL]);
});

test("the same task whose diff touches engine/lib/** gets its review", () => {
  assert.deepEqual(run([S(1)], [...DOCS, "engine/lib/x.js"]), [forced(1, "engine/lib/x.js"), review(1)]);
  assert.deepEqual(run([S(1)], ["engine/lib/x.js", "engine/lib/y.js"]), [forced(1, "engine/lib/x.js and 1 more"), review(1)]);
});

test("an undeclared test file or a claude/ rule file forces the review", () => {
  assert.deepEqual(run([S(1)], ["engine/test/other.test.js"]), [forced(1, "engine/test/other.test.js"), review(1)]);
  assert.deepEqual(run([S(1)], ["claude/jobs/review.md"]), [forced(1, "claude/jobs/review.md"), review(1)]);
});

test("a flagged task with no changed list is reviewed", () => {
  // mutation: skipAllowed(t.plan, changed || []) → this fails
  assert.deepEqual(run([S(1)]), [forced(1, "the diff is unknown"), review(1)]);
});

test("the flag never adds a review and an unflagged task is untouched", () => {
  const u = S(1, { review: undefined });
  for (const changed of [undefined, DOCS, ["engine/lib/x.js"]]) {
    const out = run([u], changed);
    assert.deepEqual(out, [review(1)]);
    assert.ok(!out.some((c) => c.type === "log" || c.type === "ledger"));
  }
});

test("a skipped task never joins a batch", () => {
  const h = harness([M(1, { review: "skip", files: DOCS }), M(2), M(3)]);
  h.start(); h.implemented(1);
  assert.deepEqual(h.check(1, true, { changed: DOCS }), [skipped(1, 2), implement(2, "mechanical")]);
  h.implemented(2);
  assert.deepEqual(h.check(2), [implement(3, "mechanical")]);
  h.implemented(3);
  assert.deepEqual(h.check(3), [batch(2, 3)]);
  assert.deepEqual(h.feed("job_done", { job: h.jobs.at(-1).id, kind: "review", status: { verdict: "pass", findings: [] } }), FINAL);
});

test("a flagged mechanical task whose override fires is batched like any mechanical task", () => {
  const h = harness([M(1, { review: "skip", files: DOCS }), M(2)]);
  h.start(); h.implemented(1);
  assert.deepEqual(h.check(1, true, { changed: ["engine/lib/x.js"] }), [forced(1, "engine/lib/x.js"), implement(2, "mechanical")]);
  h.implemented(2);
  assert.deepEqual(h.check(2), [batch(1, 2)]);
});

test("a self-applied flagged task skips its review from the job's changed list", () => {
  const h = harness([S(1, { tier: "mechanical", patch: "diff", verifyCommand: "t" })]);
  h.start();
  const out = h.feed("job_done", { job: h.last("self_apply", 1).id, kind: "self_apply", task: 1, applied: true, changed: DOCS });
  assert.deepEqual(out, [skipped(1, 2), ...FINAL]);
  assert.ok(!out.some((c) => c.kind === "review"));
});

test("the re-check after a fix round is never skipped", () => {
  // mutation: drop the not-yet-reviewed condition → the re-review does not start
  const h = harness([S(1)]);
  h.start(); h.implemented(1);
  assert.deepEqual(h.check(1, true, { changed: ["engine/lib/x.js"] }), [forced(1, "engine/lib/x.js"), review(1)]);
  h.feed("job_done", { job: h.last("review", 1).id, kind: "review", task: 1, status: { verdict: "fail", findings: [{ severity: "important", task: 1, text: "bad" }] } });
  h.feed("job_done", { job: h.last("fix", 1).id, kind: "fix", task: 1, status: { status: "done", commits: ["c"], concerns: [] } });
  const out = h.check(1, true, { changed: DOCS });
  assert.deepEqual(out.map((c) => c.kind), ["review"]);
  assert.equal(out[0].task, 1);
});

test("proceed on verify_red reviews the task", () => {
  const h = harness([S(1)]);
  h.start(); h.implemented(1);
  const out = h.feed("answered", { step: "x", answer: "proceed", case: "verify_red", task: 1 });
  assert.ok(out.every((c) => c.kind !== "review_skipped"));
});
