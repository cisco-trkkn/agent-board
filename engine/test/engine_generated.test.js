"use strict";
// The comparison helpers (strategy_compare.js) and the history generator (strategy_histories.js), tried against the
// old strategy, then the old strategy against the step table, and the count of the table's rows that fire. No
// database, no backend, no process.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const old = require("../lib/engine/strategy/spec_driven");
const table = require("../lib/engine/strategy/table_driven");
const { TABLE } = require("../lib/engine/strategy/step_table");
const { DEFAULT_RETRY, retryFor } = require("../lib/engine/policy");
const { same, sameStored, run } = require("./strategy_compare");
const { SEEDS, history, shape, REACH } = require("./strategy_histories");
const { FIXTURE, decisions: recordedDecisions } = require("./replay_helpers");

const RETRY = Object.fromEntries(Object.keys(DEFAULT_RETRY).map((k) => [k, retryFor({}, k)]));

// ---- wrapped strategies: three ways a new one could differ ---------------------------------------------------------

const dropUndefined = (cmds) => cmds.map((c) => Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)));
const WRAPPERS = {
  dropsUndefinedKeys: (s, e) => dropUndefined(old.decide(s, e)),
  swapsFirstTwo: (s, e) => {
    const out = old.decide(s, e);
    return out.length < 2 ? out : [out[1], out[0], ...out.slice(2)];
  },
  swallowsThrows: (s, e) => {
    try { return old.decide(s, e); } catch { return []; }
  },
};

// Three more, each a way a table could differ only on the rows the core writes, or only at a boundary. A row event
// has a `detail` object; the flat form carries its fields itself and is left alone.
const isRow = (e) => e.detail !== null && typeof e.detail === "object";
// a job_done whose kind is only on the job row
const kindFromRow = (e) => (isRow(e) ? e.kind === "job_done" && !e.detail.kind : e.type === "job_done" && !e.kind);
const ROW_WRAPPERS = {
  ignoresRowJob: (s, e) => {
    const bare = (row) => (isRow(row) ? { ...row, job: null } : row);
    return old.decide({ ...s, events: s.events.map(bare) }, bare(e));
  },
  ignoresJobRowKind: (s, e) => (kindFromRow(e) ? [] : old.decide({ ...s, events: s.events.filter((r) => !kindFromRow(r)) }, e)),
  smallFixLines19: (s, e) => {
    const { lines } = old.SMALL_FIX;
    old.SMALL_FIX.lines = 19;
    try { return old.decide(s, e); } finally { old.SMALL_FIX.lines = lines; }
  },
};

// ---- the comparison ------------------------------------------------------------------------------------------------

const TASKS = [{ n: 1, subject: "task 1", tier: "standard", files: ["src/a.js"], verifyCommand: "test 1" }];
const stateOf = (retry = RETRY) => ({ spec: { id: "s", state: "running" }, tasks: TASKS, jobs: [], events: [], retry });
const ruled = { seq: 1, kind: "architect_decision", job: null, detail: { case: "blocked", decision: "fail_spec", ruling: "r" } };

test("same passes the old code against itself", () => {
  const out = same(old.decide, old.decide, stateOf(), { seq: 1, kind: "spec_started", job: null, detail: {} });
  assert.deepStrictEqual(out, { cmds: [{ type: "run_check", check: "stale" }] });
});

test("same tells a missing key from an undefined one", () => {
  assert.throws(() => same(old.decide, WRAPPERS.dropsUndefinedKeys, stateOf(), ruled), assert.AssertionError);
});

test("same is strict: a number is not its string, null is not undefined", () => {
  const gives = (task) => () => [{ type: "run_check", task }];
  const textTask = (s, e) => old.decide(s, e).map((c) => (typeof c.task === "number" ? { ...c, task: String(c.task) } : c));
  const green = { seq: 1, kind: "check_result", job: null, detail: { task: 1, ok: true } };
  assert.equal(typeof run(old.decide, stateOf(), green).cmds[0].task, "number");
  assert.throws(() => same(old.decide, textTask, stateOf(), green), assert.AssertionError);
  assert.throws(() => same(gives(null), gives(undefined), stateOf(), green), assert.AssertionError);
});

test("sameStored cannot tell them apart", () => {
  const stored = JSON.parse(JSON.stringify(old.decide(stateOf(), ruled)));
  assert.deepStrictEqual(sameStored(WRAPPERS.dropsUndefinedKeys, stateOf(), ruled, stored), { cmds: stored });
});

test("same fails when only one side throws", () => {
  const { bounce, ...retry } = RETRY;
  const red = { seq: 1, kind: "check_result", job: null, detail: { task: 1, ok: false, text: "not ok" } };
  assert.match(run(old.decide, stateOf(retry), red).threw, /^spec_driven: state\.retry\.bounce/);
  assert.throws(() => same(old.decide, () => [], stateOf(retry), red), assert.AssertionError);
  assert.throws(() => same(() => [], old.decide, stateOf(retry), red), assert.AssertionError);
  assert.throws(() => same(old.decide, () => { throw new Error("another"); }, stateOf(retry), red), assert.AssertionError);
  assert.deepStrictEqual(same(old.decide, old.decide, stateOf(retry), red), run(old.decide, stateOf(retry), red));
});

// ---- the generated histories ---------------------------------------------------------------------------------------

const oldStep = (s, e) => run(old.decide, s, e);

// every seed's history against the old code, made once: what reads it does not write to it
let made;
const oldHistories = () => (made = made || SEEDS.map((seed) => history(seed, oldStep)));

test("the same seed gives the same history", () => {
  const twenty = () => SEEDS.slice(0, 20).map((seed) => history(seed, oldStep));
  assert.deepStrictEqual(twenty(), twenty());
});

test("a history ends on done, at the cap, when nothing is left to answer, or on a throw", () => {
  const ends = new Set();
  for (const [i, h] of oldHistories().entries()) {
    const seed = SEEDS[i];
    ends.add(h.ended);
    const last = h.decisions[h.decisions.length - 1];
    const isDone = (last.cmds || []).some((c) => c.type === "set_state" && c.state === "done");
    assert.equal(h.ended === "done", isDone, `seed ${seed}`);
    assert.equal(h.ended === "threw", last.threw !== undefined, `seed ${seed}`);
    assert.ok(h.decisions.length <= 200 && h.tasks.length <= 8, `seed ${seed}`);
    if (h.ended === "cap") assert.equal(h.decisions.length, 200, `seed ${seed}`);
  }
  // no seed runs to 200 events by itself, so the cap is tried with a small max
  for (const end of ["done", "quiet", "threw"]) assert.ok(ends.has(end), end);
  const short = SEEDS.map((seed) => history(seed, oldStep, { max: 3 })).find((h) => h.ended === "cap");
  assert.equal(short.decisions.length, 3);
});

test("the fixed seeds reach every command shape", (t) => {
  const seen = new Set();
  let decisions = 0;
  let empty = 0;
  let retryThrows = 0;
  for (const h of oldHistories()) {
    for (const d of h.decisions) {
      decisions += 1;
      if (d.threw !== undefined) retryThrows += d.threw.startsWith("spec_driven: state.retry.") ? 1 : 0;
      else {
        if (!d.cmds.length) empty += 1;
        d.cmds.forEach((c) => seen.add(shape(c)));
      }
    }
  }
  t.diagnostic(`generated: ${SEEDS.length} histories, ${decisions} decisions`);
  assert.deepStrictEqual(REACH.filter((r) => !seen.has(r)), []);
  assert.ok(empty > 0, "a decision returns []");
  assert.ok(retryThrows > 0, "a decision throws on a missing retry row");
});

test("some histories have a retry limit below the default", () => {
  const retries = SEEDS.map((seed) => history(seed, oldStep, { max: 1 }).retry);
  for (const kind of ["bounce", "fix_round", "implement"]) {
    assert.ok(retries.some((retry) => retry[kind] && retry[kind].max_attempts < RETRY[kind].max_attempts), kind);
  }
});

test("some histories override on_exhausted and no_retry_on, as a project's config can", () => {
  const retries = SEEDS.map((seed) => history(seed, oldStep, { max: 1 }).retry);
  for (const kind of ["implement", "fix", "review"]) {
    const rows = retries.map((retry) => retry[kind]).filter(Boolean);
    for (const value of ["architect", "park", "fail_spec"]) assert.ok(rows.some((r) => r.on_exhausted === value), `${kind} ${value}`);
    const lists = new Set(rows.map((r) => JSON.stringify(r.no_retry_on)));
    assert.ok(lists.has("[]") && lists.size >= 4, `${kind}: ${lists.size} lists`);
  }
});

test("about 80% of job events have the core's row shape", () => {
  let all = 0;
  let asCore = 0;
  for (const h of oldHistories().slice(0, 200)) {
    for (const { event } of h.decisions) {
      if (!isRow(event) || !["job_done", "job_failed"].includes(event.kind) || !event.job) continue;
      all += 1;
      if (event.detail.job === undefined && (event.detail.kind === undefined || event.detail.kind === "self_apply")) asCore += 1;
    }
  }
  assert.ok(asCore / all > 0.7 && asCore / all < 0.9, `${asCore} of ${all}`);
});

test("the histories carry the noise of spec section 10", () => {
  const seen = new Set();
  for (const h of oldHistories()) {
    for (const { state, event } of h.decisions) {
      const flat = event.detail === undefined;
      const d = flat ? event : event.detail;
      const name = flat ? event.type : event.kind;
      if (flat) seen.add("flat");
      if (state.events.some((r) => r.seq === event.seq)) seen.add("own row in state.events");
      if (state.events.some((r) => r.seq !== event.seq && r.kind === name && !flat && JSON.stringify(r.detail) === JSON.stringify(d))) seen.add("repeat");
      if (d.task === 99) seen.add("unknown task");
      if (/:ghost\d*:/.test(String(d.job || event.job))) seen.add("unknown job");
      if (d.step === "core:gate:1") seen.add("core park");
      if (name === "note_added" || name === "constructor") seen.add("unknown kind");
      for (const k of ["task", "note", "cost_if_wrong", "text"]) if (d[k] === null) seen.add(`null ${k}`);
      if (d.applied === 1) seen.add("applied 1");
      if (d.case === "verify_red" && d.decision === "proceed" && d.changed) seen.add("changed on proceed");
      if (d.decision === "shrug") seen.add("unknown decision");
    }
  }
  assert.deepStrictEqual([...seen].sort(), ["applied 1", "changed on proceed", "core park", "flat", "null cost_if_wrong", "null note",
    "null task", "null text", "own row in state.events", "repeat", "unknown decision", "unknown job", "unknown kind", "unknown task"]);
});

test("the old code equals itself over every seed", () => {
  for (const seed of SEEDS) history(seed, (s, e) => same(old.decide, old.decide, s, e));
});

// The proof of spec section 10: every decision of every seed, old against new, in memory (a key holding undefined
// differs from a missing key; a throw must be the same throw). A difference names its seed and step.
test("the table returns what the old code returns over every seed", (t) => {
  assert.notStrictEqual(table.decide, old.decide);
  let decisions = 0;
  let threw = 0;
  for (const seed of SEEDS) {
    const h = history(seed, (s, e) => same(old.decide, table.decide, s, e));
    decisions += h.decisions.length;
    threw += h.decisions.filter((d) => d.threw !== undefined).length;
  }
  t.diagnostic(`old against table: ${SEEDS.length} histories, ${decisions} decisions, ${threw} of them the same throw, 0 differences`);
  assert.equal(SEEDS.length, 2000);
  assert.ok(decisions > 40000, `${decisions} decisions`);
});

const caught = (compare) => SEEDS.some((seed) => {
  try {
    history(seed, compare);
    return false;
  } catch (err) {
    assert.match(err.message, new RegExp(`^seed ${seed} step \\d+: `));
    assert.ok(err.cause instanceof assert.AssertionError, err.message);
    return true;
  }
});

test("each wrapped strategy is caught", () => {
  for (const [name, wrapped] of Object.entries(WRAPPERS)) {
    assert.ok(caught((s, e) => same(old.decide, wrapped, s, e)), name);
  }
});

// how many of the first `of` seeds catch a strategy
const caughtBy = (wrapped, of) => SEEDS.slice(0, of).filter((seed) => {
  try {
    history(seed, (s, e) => same(old.decide, wrapped, s, e));
    return false;
  } catch (err) {
    assert.ok(err.cause instanceof assert.AssertionError, err.message);
    return true;
  }
}).length;

test("many seeds catch a strategy that reads the job or its kind from detail only", () => {
  for (const name of ["ignoresRowJob", "ignoresJobRowKind"]) {
    const n = caughtBy(ROW_WRAPPERS[name], 400);
    assert.ok(n >= 200, `${name}: ${n} of 400`);
  }
});

test("some seeds catch a small-fix line limit one too low", () => {
  const n = caughtBy(ROW_WRAPPERS.smallFixLines19, 2000);
  assert.ok(n >= 10, `${n} of 2000`);
});

// The job's kind is on the job row: the core's job_failed carries none in its detail (core.js failAttempt).
const ignoresFailedJobRowKind = (s, e) => {
  if (!isRow(e) || e.kind !== "job_failed" || e.detail.kind) return old.decide(s, e);
  return old.decide({ ...s, jobs: s.jobs.map((j) => (j.id === e.job ? { ...j, kind: undefined } : j)) }, e);
};

test("many seeds catch a strategy that ignores the job row's kind on job_failed", () => {
  const n = caughtBy(ignoresFailedJobRowKind, 400);
  assert.ok(n >= 200, `${n} of 400`);
});

test("sameStored misses only the undefined key", () => {
  const stored = (wrapped) => (s, e) => {
    const was = run(old.decide, s, e);
    sameStored(wrapped, s, e, was.cmds || was);
    return was;
  };
  assert.equal(caught(stored(WRAPPERS.dropsUndefinedKeys)), false, "dropsUndefinedKeys");
  assert.equal(caught(stored(WRAPPERS.swapsFirstTwo)), true, "swapsFirstTwo");
  assert.equal(caught(stored(WRAPPERS.swallowsThrows)), true, "swallowsThrows");
});

test("a failure names its seed and step", () => {
  let k = 0;
  const third = () => {
    k += 1;
    if (k === 3) assert.fail("boom");
    return { cmds: [{ type: "run_check", check: "stale" }] };
  };
  assert.throws(() => history(7, third), { message: "seed 7 step 3: boom" });
});

// ---- the row count -------------------------------------------------------------------------------------------------

// Rows no recorded and no generated decision can fire: row id -> why, with the code line. A row listed here that
// does fire fails the test.
const NO_HIT = {};

// The rows with no recorded case (spec section 10): only the generator can reach them.
const NOT_RECORDED = ["fix.exhausted", "proceed.fix_rounds", "merge.tests_red", "proceed.tests_red"];

const ROW_IDS = Object.values(TABLE).flat().map((row) => row.id);

// row id -> {generated, recorded}: the decisions whose own event fired it. A decision that throws fires nothing.
let counted;
function rowHits() {
  if (counted) return counted;
  const hits = new Map(ROW_IDS.map((id) => [id, { generated: 0, recorded: 0 }]));
  const count = (source, { state, event }) => {
    for (const id of table.fired(state, event)) hits.get(id)[source] += 1;
  };
  for (const h of oldHistories()) {
    for (const d of h.decisions) if (d.threw === undefined) count("generated", d);
  }
  for (const d of recordedDecisions(JSON.parse(fs.readFileSync(FIXTURE, "utf8")).specs)) count("recorded", d);
  counted = hits;
  return hits;
}

test("every row fires in a recorded or a generated decision", (t) => {
  const hits = rowHits();
  assert.equal(hits.size, ROW_IDS.length, "row ids are unique");
  const where = (source) => ROW_IDS.filter((id) => hits.get(id)[source] > 0);
  const neither = ROW_IDS.filter((id) => !hits.get(id).generated && !hits.get(id).recorded);
  t.diagnostic(`rows: ${ROW_IDS.length}, with generated hits ${where("generated").length}, `
    + `with recorded hits ${where("recorded").length}, with neither ${neither.length}`);
  for (const id of ROW_IDS) {
    const { generated, recorded } = hits.get(id);
    if (!generated !== !recorded) t.diagnostic(`only ${generated ? "generated" : "recorded"}: ${id} (${generated || recorded})`);
  }
  t.diagnostic(`scope: these counts are about the ${SEEDS.length} fixed seeds and the committed fixture, not every possible history`);
  assert.deepStrictEqual(neither, Object.keys(NO_HIT));
});

test("the four rows with no recorded case have generated hits", () => {
  const hits = rowHits();
  assert.deepStrictEqual(NOT_RECORDED.filter((id) => !(hits.get(id) && hits.get(id).generated > 0)), []);
});
