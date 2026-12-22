"use strict";

// The table-driven strategy: spec_driven.js's decide, as rows (step_table.js) run by the small runner below.
//
// decide(state, event) -> command[] is pure: no I/O, no clock, nothing kept between calls. It is the same fold as
// the old file's: a model built fresh for the call, every earlier event of state.events run through the table (a row
// with the new event's own seq is skipped), then the new event; only the new event's commands are returned.
//
// where(state) is the same fold over the whole history. It answers with the step labels the rows wrote on the way.
//
// Kept as code here, outside the rows: the fold, the two forms of an event, an unknown event kind answers nothing,
// lead-only tasks are not in the model, and a task tier that is not one of the three counts as standard.

const old = require("./spec_driven");
const { WHEN, OUTS, SETS, TASK_LABELS, SPEC_LABELS } = require("./step_rules");
const { TABLE } = require("./step_table");

const { batchable, selfApplies, BOUNCE_MAX_LINES, BATCH_MAX, BATCH_EXCLUDE, RESUME_FIX_ROUNDS, SMALL_FIX, TIERS, CASES } = old;

// The eight inputs the core sends. The table's other points are reached from rows only, never from an event.
const INPUTS = ["spec_started", "stale_result", "job_done", "job_failed", "check_result", "architect_decision", "integrated", "signal"];

// ---- the model -----------------------------------------------------------------------------------------------------

const tierOf = (task) => (TIERS.includes(task.tier) ? task.tier : "standard");

function newModel(state) {
  const tasks = new Map();
  for (const task of state.tasks || []) {
    if (task.leadOnly) continue; // the lead's: no job, no batch, not waited for by the final review
    tasks.set(task.n, {
      n: task.n, plan: task,
      tier: tierOf(task), // the tier its implement and fix jobs run on; retry_higher_tier raises it
      started: false, held: false, reviewed: false, passed: false,
      open: null, // blocking findings waiting for (or in) a fix round
      reds: 0, lastRed: "", rounds: 0, fixStats: null,
      fresh: false, session: undefined, // session = the job whose session a bounce or a fix round resumes
      lastJob: undefined, lastFix: undefined,
    });
  }
  return {
    state, tasks,
    failures: {}, failReason: {}, tierUsed: new Set(),
    wave: [], residual: [], waveJob: undefined,
    ruling: "", blocked: "",
    integrated: {}, // the last integrate's result: a red post-merge run's evidence
    // the CI-fix loop: ci_fix jobs started, the red result the newest one answers, the round whose park is asked, and
    // the ci_fix jobs whose job_done was seen
    ciFix: 0, ciRed: null, ciParked: null, ciDone: new Set(),
    trace: [], // the ids of the rows that fired, in order
    steps: { spec: null, tasks: new Map([...tasks.keys()].map((n) => [n, "waiting"])) }, // the step labels, for where()
  };
}

// ---- the runner ----------------------------------------------------------------------------------------------------

const holds = (when, m, a) => (when || []).every((name) => (name[0] === "!" ? !WHEN[name.slice(1)](m, a) : !!WHEN[name](m, a)));

// The step label of a row (`to`): the row's task when it is a task label and the row has a task, else the spec.
// Labels are written here and in the label_ changes, and read by where() only.
function label(m, a, to) {
  if (TASK_LABELS.includes(to) && m.tasks.has(a.task)) m.steps.tasks.set(a.task, to);
  else if (SPEC_LABELS.includes(to)) m.steps.spec = to;
}

function run(point, m, a, out) {
  for (const row of TABLE[point]) {
    if (!holds(row.when, m, a)) continue;
    for (const o of row.out || []) out.push(...OUTS[o](m, a));
    for (const s of row.set || []) SETS[s](m, a);
    m.trace.push(row.id); label(m, a, row.to);
    if (row.then === "next") continue;
    return row.then ? run(row.then, m, a, out) : out;
  }
  return out;
}

// ---- the fold ------------------------------------------------------------------------------------------------------

// An events row {kind, job, detail} or a flat event {type, ...fields} -> {name, seq, d, job}.
function normalise(e) {
  const isRow = e.detail !== null && typeof e.detail === "object";
  const d = isRow ? e.detail : e;
  const job = d.job === undefined || d.job === null ? (isRow ? e.job : undefined) : d.job;
  return { name: isRow ? e.kind : e.type || e.kind, seq: e.seq, d, job: job === null ? undefined : job };
}

function step(m, e) {
  return INPUTS.includes(e.name) ? run(e.name, m, { d: e.d, job: e.job }, []) : [];
}

// -> the model after the whole history, the new event's commands, and where its rows start in the trace
function fold(state, event) {
  const m = newModel(state);
  const cur = normalise(event);
  for (const row of state.events || []) {
    if (cur.seq !== undefined && cur.seq !== null && row.seq === cur.seq) continue;
    step(m, normalise(row));
  }
  const from = m.trace.length;
  return { m, out: step(m, cur), from };
}

// Where the spec and each task stand after the whole history, and the id of the last row that fired.
function where(state) {
  const m = newModel(state);
  for (const row of state.events || []) step(m, normalise(row));
  const tasks = Object.fromEntries([...m.steps.tasks].map(([n, to]) => [String(n), to]));
  return { spec: m.steps.spec, tasks, row: m.trace.length ? m.trace[m.trace.length - 1] : null };
}

function decide(state, event) {
  return fold(state, event).out;
}

// The ids of the rows that fired for `event` (not for the earlier events), in order.
function fired(state, event) {
  const { m, from } = fold(state, event);
  return m.trace.slice(from);
}

module.exports = { decide, fired, where, batchable, selfApplies, BOUNCE_MAX_LINES, BATCH_MAX, BATCH_EXCLUDE, RESUME_FIX_ROUNDS, SMALL_FIX, TIERS, CASES };
