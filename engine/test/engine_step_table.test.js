// tier: fast
"use strict";
// The step table (spec 2026-12-22-engine-step-table-design, sections 6 to 8): its 99 rows and their order, that every
// name a row uses exists, the four traps the builder check found, and that decide keeps nothing between calls.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const old = require("../lib/engine/strategy/spec_driven");
const table = require("../lib/engine/strategy/table_driven");
const rules = require("../lib/engine/strategy/step_rules");
const { TABLE } = require("../lib/engine/strategy/step_table");
const { DEFAULT_RETRY, retryFor } = require("../lib/engine/policy");
const { same, deepFreeze, clone } = require("./strategy_compare");

const DIR = path.join(__dirname, "..", "lib", "engine", "strategy");
const source = (file) => fs.readFileSync(path.join(DIR, file), "utf8");

// Spec section 8: the rows of each point, in order.
const IDS = {
  spec_started: ["start.check"],
  stale_result: ["stale.refresh", "stale.fresh"],
  advance: ["adv.fix_open", "adv.review_held", "adv.next_patch", "adv.next_task", "adv.final_review", "adv.wait"],
  fix_round: ["fix.exhausted", "fix.round_fresh", "fix.round_resume"],
  check_result: ["check.no_task", "check.green", "check.red_count", "check.red_architect", "check.red_fix"],
  after_green: ["green.re_review_small", "green.re_review", "green.skip_review", "green.forced_note", "green.hold"],
  job_done: ["done.read", "done.ci_fix_again", "done.ci_fix_seen", "done.clear_failures", "done.verdict", "done.patch_no_task",
    "done.patch_applied", "done.patch_failed", "done.not_worker", "done.session", "done.wave_job", "done.blocked", "done.fix_stats",
    "done.worker"],
  after_worker: ["worker.refresh", "worker.ci_fix", "worker.fix_wave", "worker.task", "worker.no_task"],
  after_verdict: ["verdict.read", "review.read", "review.nobody", "review.verdict", "verdict.minors", "verdict.clean", "final.findings",
    "rereview.residual"],
  job_failed: ["failed.read", "failed.model_limit", "failed.trust_dialog", "failed.no_retry_blocked", "failed.no_retry", "failed.count",
    "failed.twice", "failed.retry"],
  integrated: ["merge.read", "merge.ci_red", "merge.tests_red", "merge.tests_red_before", "merge.done"],
  ci_red: ["ci.stale", "ci.read", "ci.ask", "ci.count", "ci.fix"],
  architect_decision: ["arch.read", "arch.proceed", "arch.retry", "arch.park", "arch.fail_spec", "arch.unknown"],
  proceed: ["proceed.verify_red", "proceed.fix_rounds", "proceed.blocked", "proceed.failed_verdict", "proceed.failed_worker",
    "proceed.failed_other", "proceed.residual", "proceed.tests_red", "proceed.nothing"],
  retry_higher: ["retry.no_job", "retry.used", "retry.top", "retry.mark", "retry.ci_fix", "retry.task_note", "retry.batch_note",
    "retry.wave_note", "retry.start"],
  signal: ["signal.not_mine", "signal.approve_integrate", "signal.ci_count", "signal.approve_ci", "signal.approve_architect",
    "signal.deny", "signal.fail", "signal.other"],
};

const rows = () => Object.values(TABLE).flat();

// ---- the table's shape ---------------------------------------------------------------------------------------------

test("the table holds the 99 rows of spec section 8, by point and in order, and each id once", () => {
  // mutation: swap ci.ask and ci.count in the table → the deepEqual fails
  assert.equal(Object.values(IDS).flat().length, 99);
  assert.deepEqual(Object.fromEntries(Object.entries(TABLE).map(([point, list]) => [point, list.map((r) => r.id)])), IDS);
  assert.deepEqual(Object.keys(TABLE), Object.keys(IDS));
  const ids = rows().map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const [point, list] of Object.entries(TABLE)) for (const r of list) assert.equal(r.at, point, r.id);
});

test("every name a row uses is a rule, and every rule is used by a row", () => {
  // mutation: misspell one `out` name in a row → the first loop fails
  const used = { WHEN: new Set(), OUTS: new Set(), SETS: new Set() };
  for (const r of rows()) {
    for (const name of r.when || []) used.WHEN.add(name.replace(/^!/, ""));
    for (const name of r.out || []) used.OUTS.add(name);
    for (const name of r.set || []) used.SETS.add(name);
  }
  for (const group of ["WHEN", "OUTS", "SETS"]) {
    for (const name of used[group]) assert.equal(typeof rules[group][name], "function", `${group}.${name} is not in step_rules.js`);
    assert.deepEqual(Object.keys(rules[group]).filter((name) => !used[group].has(name)), [], `unused ${group}`);
  }
});

test("every then is a stop, next or a point, and every point ends with a row that always matches and does not go on", () => {
  // mutation: give adv.wait a `when` → the last-row check fails
  for (const r of rows()) {
    assert.ok(r.then === undefined || r.then === "next" || Object.keys(TABLE).includes(r.then), `${r.id}: then ${r.then}`);
  }
  for (const [point, list] of Object.entries(TABLE)) {
    const last = list[list.length - 1];
    assert.ok(last.when === undefined || last.when.length === 0, `${point} ends with ${last.id}, which has a when`);
    assert.notEqual(last.then, "next", `${point} ends with ${last.id}, which goes on`);
  }
});

test("step_table.js is data only, and the three files' require lists are pinned", () => {
  // mutation: add require("node:fs") to step_rules.js → the second deepEqual fails
  const isText = (v) => typeof v === "string";
  for (const r of rows()) {
    for (const [key, v] of Object.entries(r)) {
      assert.ok(["id", "at", "when", "out", "set", "to", "then"].includes(key), `${r.id}: key ${key}`);
      assert.ok(v === undefined || isText(v) || (Array.isArray(v) && v.every(isText)), `${r.id}.${key}`);
    }
  }
  assert.doesNotMatch(source("step_table.js"), /\brequire\b|=>|\bfunction\b/);
  const requires = (file) => [...source(file).matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(requires("step_table.js"), []);
  assert.deepEqual(requires("step_rules.js"), ["../evidence", "../policy", "./spec_driven"]);
  assert.deepEqual(requires("table_driven.js"), ["./spec_driven", "./step_rules", "./step_table"]);
  // plan_patch is loaded on first use, through a name the list above does not see
  assert.equal([...source("step_rules.js").matchAll(/\brequire\(/g)].length, 4);
  assert.equal([...source("table_driven.js").matchAll(/\brequire\(/g)].length, 3);
});

test("the six constants the old file does not export are copied unchanged", () => {
  // mutation: CI_FIX_MAX = 3 in step_rules.js → fails
  const text = source("spec_driven.js");
  for (const name of ["WORKERS", "VERDICTS", "CI_FIX_MAX", "RETRY_ALIAS", "BLOCKING", "TESTS_RED_BEFORE"]) {
    const line = text.match(new RegExp(`^const ${name} = (.+?);`, "m"));
    assert.ok(line, `const ${name} in spec_driven.js`);
    assert.deepStrictEqual(rules[name], new Function(`return (${line[1]});`)(), name);
  }
});

test("table_driven exports the old file's names with the old file's values", () => {
  for (const name of Object.keys(old)) {
    if (name === "decide") continue;
    assert.equal(table[name], old[name], name);
  }
  assert.equal(typeof table.decide, "function");
  assert.equal(typeof table.fired, "function");
});

// ---- the four traps ------------------------------------------------------------------------------------------------

const RETRY = Object.fromEntries(Object.keys(DEFAULT_RETRY).map((k) => [k, retryFor({}, k)]));
const stateOf = (tasks, events = [], jobs = []) => ({ spec: { id: "s", state: "running" }, tasks, jobs, events, retry: RETRY });
const row = (seq, kind, detail = {}, job = null) => ({ seq, kind, job, detail });
const T = (n, tier, over = {}) => ({ n, subject: `task ${n}`, tier, files: [`src/f${n}.js`], verifyCommand: `test ${n}`, ...over });
// the table's answer, which must also be the old code's
const both = (state, event) => same(old.decide, table.decide, state, event).cmds;

test("trap ci.fix: round is the count after the increment, and only the third red result parks", () => {
  const red = (seq) => row(seq, "integrated", { outcome: "ci_red", url: "u", checks: ["a"] });
  const fix = (round) => ({ type: "start_job", kind: "ci_fix", tier: "standard", round, url: "u", checks: ["a"] });
  assert.deepStrictEqual(both(stateOf([]), red(1)), [fix(1)]);
  assert.deepStrictEqual(both(stateOf([], [red(1)]), red(2)), [fix(2)]);
  const third = both(stateOf([], [red(1), red(2)]), red(3));
  assert.equal(third.length, 1);
  assert.equal(third[0].type, "park");
  assert.equal(third[0].step, "ci_red:2");
  assert.equal(third[0].options, "approve|fail");
  assert.deepStrictEqual(table.fired(stateOf([]), red(1)), ["merge.read", "merge.ci_red", "ci.read", "ci.count", "ci.fix"]);
  assert.deepStrictEqual(table.fired(stateOf([], [red(1), red(2)]), red(3)), ["merge.read", "merge.ci_red", "ci.read", "ci.ask"]);
});

test("trap review.read: the covered tasks are worked out once, before the verdict changes held and reviewed", () => {
  const tasks = [T(1, "mechanical"), T(2, "mechanical"), T(3, "mechanical")];
  const held = [row(1, "check_result", { task: 1, ok: true }), row(2, "check_result", { task: 2, ok: true })];
  const blocking = { severity: "important", task: 2, text: "b" };
  const verdict = row(3, "job_done", { kind: "review", status: { findings: [blocking, { severity: "minor", task: 1, text: "m" },
    { severity: "minor", task: 9, text: "elsewhere" }] } });
  // both held tasks are covered: the minor of a task not covered goes to the first, and task 2 gets its fix round
  assert.deepStrictEqual(both(stateOf(tasks, held), verdict), [
    { type: "log", kind: "deferred", text: "m", task: 1 },
    { type: "log", kind: "deferred", text: "elsewhere", task: 1 },
    { type: "start_job", kind: "fix", task: 2, tier: "mechanical", round: 1, findings: [blocking] },
  ]);
  assert.deepStrictEqual(table.fired(stateOf(tasks, held), verdict), ["done.read", "done.clear_failures", "done.verdict", "verdict.read",
    "review.read", "review.verdict", "adv.fix_open", "fix.round_fresh"]);
  // task 1 passed with that verdict and task 2 did not: after its fix is green, task 2 is re-reviewed alone
  const after = [...held, verdict, row(4, "check_result", { task: 2, ok: true })];
  assert.deepStrictEqual(both(stateOf(tasks, after.slice(0, 3)), after[3]), [{ type: "start_job", kind: "review", task: 2, tier: "standard" }]);
  // A blocking finding on the first covered task stays with it. If the covered tasks were worked out again after
  // task 1 is no longer held, task 2 would be the only one covered and would be handed the finding too.
  const onFirst = row(3, "job_done", { kind: "review", status: { findings: [{ severity: "critical", task: 1, text: "c" }] } });
  assert.deepStrictEqual(both(stateOf(tasks, held), onFirst), [
    { type: "start_job", kind: "fix", task: 1, tier: "mechanical", round: 1, findings: [{ severity: "critical", task: 1, text: "c" }] },
  ]);
  const fixed = [...held, onFirst, row(4, "check_result", { task: 1, ok: true })];
  const pass = row(5, "job_done", { kind: "review", task: 1, status: { findings: [] } });
  // task 2 has no open finding: the next job is task 3's implement, not a fix of task 2
  assert.deepStrictEqual(both(stateOf(tasks, fixed), pass), [{ type: "start_job", kind: "implement", task: 3, tier: "mechanical" }]);
  // a verdict that covers nobody answers nothing
  assert.deepStrictEqual(both(stateOf(tasks), row(1, "job_done", { kind: "review", status: { findings: [blocking] } })), []);
  assert.deepStrictEqual(table.fired(stateOf(tasks), row(1, "job_done", { kind: "review", status: {} })),
    ["done.read", "done.clear_failures", "done.verdict", "verdict.read", "review.read", "review.nobody"]);
});

test("trap done.patch_applied: applied must be true itself, so applied 1 starts implement with patch_failed", () => {
  const tasks = [T(1, "mechanical", { patch: "diff", review: "skip" })];
  const applied = (v) => row(1, "job_done", { kind: "self_apply", task: 1, applied: v, stage: "apply", reason: "r", log: "l", changed: [] }, "s:self_apply1:1");
  assert.deepStrictEqual(both(stateOf(tasks), applied(1)), [
    { type: "start_job", kind: "implement", task: 1, tier: "mechanical", patch_failed: { stage: "apply", reason: "r", log: "l" } },
  ]);
  assert.deepStrictEqual(table.fired(stateOf(tasks), applied(1)), ["done.read", "done.clear_failures", "done.patch_failed"]);
  assert.deepStrictEqual(table.fired(stateOf(tasks), applied(true)).slice(0, 3), ["done.read", "done.clear_failures", "done.patch_applied"]);
  assert.deepStrictEqual(both(stateOf(tasks), applied(true))[0], { type: "ledger", kind: "review_skipped", task: 1, files: 0 });
});

test("trap proceed.verify_red: after_green gets no diff, whatever changed the event carries", () => {
  const tasks = [T(1, "standard", { review: "skip", files: ["test/a.test.js"] })];
  const started = [row(1, "spec_started"), row(2, "stale_result", { stale: false })];
  const green = row(3, "check_result", { task: 1, ok: true, changed: ["test/a.test.js"] });
  const proceed = row(3, "architect_decision", { case: "verify_red", decision: "proceed", ruling: "go on", task: 1, changed: ["test/a.test.js"] });
  // with the diff, a green check skips the review
  assert.deepStrictEqual(both(stateOf(tasks, started), green)[0], { type: "ledger", kind: "review_skipped", task: 1, files: 1 });
  // the same diff on the architect's proceed is not read: the review is forced
  assert.deepStrictEqual(both(stateOf(tasks, started), proceed), [
    { type: "record_ruling", text: "go on", cost_if_wrong: undefined, by: "architect" },
    { type: "log", kind: "deferred", text: "parked (verify_red): ", task: 1 },
    { type: "log", kind: "review_forced", task: 1, text: "review: skip overridden for task 1: the diff is unknown" },
    { type: "start_job", kind: "review", task: 1, tier: "standard" },
  ]);
});

// ---- clean, the retry row, unknown kinds ---------------------------------------------------------------------------

test("null fields are dropped from the four cleaned commands only", () => {
  const ruled = row(1, "architect_decision", { case: "blocked", decision: "retry_higher_tier", ruling: "r", cost_if_wrong: null, task: null });
  assert.deepStrictEqual(both(stateOf([]), ruled), [
    { type: "record_ruling", text: "r", cost_if_wrong: null, by: "architect" },
    { type: "log", kind: "refused", text: "retry_higher_tier refused: no job to re-run" },
    { type: "escalate", case: "blocked" },
  ]);
  assert.deepStrictEqual(both(stateOf([]), row(1, "integrated", {})), [{ type: "set_state", state: "done", outcome: undefined }]);
});

test("a missing retry row throws the old message at the same input", () => {
  const { bounce, ...retry } = RETRY;
  const state = { ...stateOf([T(1, "standard")]), retry };
  const red = row(1, "check_result", { task: 1, ok: false, text: "not ok" });
  assert.throws(() => table.decide(state, red), { message: "spec_driven: state.retry.bounce is missing" });
  assert.deepStrictEqual(same(old.decide, table.decide, state, red), { threw: "spec_driven: state.retry.bounce is missing" });
  // the same event as an earlier row throws too: the fold runs it
  assert.deepStrictEqual(same(old.decide, table.decide, { ...state, events: [red] }, row(2, "spec_started")),
    { threw: "spec_driven: state.retry.bounce is missing" });
});

test("an event kind that is not one of the eight answers nothing, a point's name included", () => {
  for (const kind of ["note_added", "constructor", "advance", "proceed", "ci_red", "__proto__"]) {
    assert.deepStrictEqual(both(stateOf([T(1, "standard")]), row(1, kind, { task: 1, ok: true })), [], kind);
    assert.deepStrictEqual(table.fired(stateOf([T(1, "standard")]), row(1, kind, {})), [], kind);
    assert.deepStrictEqual(both(stateOf([T(1, "standard")]), { type: kind, task: 1 }), [], kind);
  }
});

// The generated histories (engine_generated.test.js) fire 97 of the 99 rows. These are the other two.
test("the two rows no generated history reaches answer as the old code does", () => {
  const tasks = [T(1, "mechanical", { patch: "diff" })];
  const stray = row(1, "job_done", { kind: "self_apply", task: 99, applied: true, changed: [] });
  assert.deepStrictEqual(both(stateOf(tasks), stray), []);
  assert.deepStrictEqual(table.fired(stateOf(tasks), stray), ["done.read", "done.clear_failures", "done.patch_no_task"]);
  // failed_twice on a job that is neither a worker nor a reviewer: the log only
  const jobs = [{ id: "s:self_apply1:1", spec: "s", kind: "self_apply", task: 1, tier: "mechanical", state: "failed" }];
  const proceed = row(1, "architect_decision", { case: "failed_twice", decision: "proceed", ruling: "r" }, "s:self_apply1:1");
  assert.deepStrictEqual(both(stateOf(tasks, [], jobs), proceed), [
    { type: "record_ruling", text: "r", cost_if_wrong: undefined, by: "architect" },
    { type: "log", kind: "deferred", text: "parked (failed_twice): self_apply failed twice (undefined)", task: 1 },
  ]);
  assert.deepStrictEqual(table.fired(stateOf(tasks, [], jobs), proceed), ["arch.read", "arch.proceed", "proceed.failed_other"]);
});

// ---- decide and fired ----------------------------------------------------------------------------------------------

test("decide keeps nothing between calls", () => {
  // mutation: keep the model in a module variable → the second answer differs
  const tasks = [T(1, "standard"), T(2, "standard")];
  const events = [row(1, "spec_started"), row(2, "stale_result", { stale: false }),
    row(3, "job_done", { status: { status: "done" } }, "s:implement1:1")];
  const jobs = [{ id: "s:implement1:1", spec: "s", kind: "implement", task: 1, tier: "standard", state: "done" }];
  const state = deepFreeze(clone(stateOf(tasks, events, jobs)));
  const event = deepFreeze(clone(row(4, "check_result", { task: 1, ok: false, text: "red" })));
  const first = table.decide(state, event);
  assert.deepStrictEqual(first, [{ type: "start_job", kind: "fix", task: 1, tier: "standard", resume_of: "s:implement1:1", findings: "red", bounce: 1 }]);
  assert.deepStrictEqual(table.decide(state, event), first);
  // another spec's history in between
  const other = stateOf([T(1, "mechanical"), T(7, "frontier")], [row(1, "check_result", { task: 1, ok: false, text: "x" }),
    row(2, "integrated", { outcome: "ci_red", url: "u", checks: [] })]);
  table.decide(deepFreeze(clone(other)), deepFreeze(clone(row(3, "check_result", { task: 1, ok: false, text: "y" }))));
  table.fired(deepFreeze(clone(other)), deepFreeze(clone(row(3, "integrated", { outcome: "ci_red", url: "u", checks: [] }))));
  assert.deepStrictEqual(table.decide(state, event), first);
  assert.deepStrictEqual(table.decide(state, event), old.decide(state, event));
});

test("fired returns the ids of the rows that fired for the event only, in order", () => {
  const tasks = [T(1, "standard")];
  const started = row(1, "spec_started");
  const fresh = row(2, "stale_result", { stale: false });
  assert.deepStrictEqual(table.fired(stateOf(tasks), started), ["start.check"]);
  assert.deepStrictEqual(table.fired(stateOf(tasks, [started]), fresh), ["stale.fresh", "adv.next_task"]);
  // the event's own row in state.events is skipped, as decide skips it
  assert.deepStrictEqual(table.fired(stateOf(tasks, [started, fresh]), fresh), ["stale.fresh", "adv.next_task"]);
  // delivered again under a new seq, the task is already started
  assert.deepStrictEqual(table.fired(stateOf(tasks, [started, fresh]), { ...fresh, seq: 3 }), ["stale.fresh", "adv.wait"]);
});
