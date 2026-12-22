"use strict";
// Generated histories (spec section 10): a seeded generator that plays the engine core's part against any strategy.
// The strategy is passed in as `step(state, event) -> {cmds} | {threw}`: this file requires none. Everything comes
// from the seed, so one seed is one history.
const { DEFAULT_RETRY, retryFor } = require("../lib/engine/policy");

const SEEDS = Array.from({ length: 2000 }, (_, i) => i + 1);

// Every command shape the fixed seeds have to reach.
const REACH = [
  "start_job:refresh", "start_job:implement", "start_job:implement:patch_failed", "start_job:self_apply",
  "start_job:fix:round", "start_job:fix:bounce", "start_job:fix:plain", "start_job:review", "start_job:review:tasks",
  "start_job:final_review", "start_job:fix_wave", "start_job:re_review", "start_job:ci_fix",
  "escalate:fix_rounds_exhausted", "escalate:blocked", "escalate:verify_red", "escalate:residual_findings",
  "escalate:tests_red_after_merge", "escalate:failed_twice", "park:integrate", "park:ci_red", "park:architect",
  "log:deferred", "log:refused", "log:review_forced", "ledger:review_skipped", "ledger:lead_task_skipped",
  "set_state:final_review", "set_state:integrating", "set_state:done", "run_check:stale", "run_check:task",
  "request_integrate", "record_ruling",
];

function shape(cmd) {
  switch (cmd.type) {
    case "start_job": {
      let out = `start_job:${cmd.kind}`;
      // only a fix gets ":round": every ci_fix carries a round, so REACH's start_job:ci_fix has none
      if (cmd.kind === "fix" && cmd.round !== undefined) out += ":round";
      if (cmd.bounce !== undefined) out += ":bounce";
      if (cmd.kind === "fix" && cmd.round === undefined && cmd.bounce === undefined) out += ":plain";
      if (cmd.kind === "review" && cmd.tasks !== undefined) out += ":tasks";
      if (cmd.kind === "implement" && cmd.patch_failed !== undefined) out += ":patch_failed";
      return out;
    }
    case "escalate": return `escalate:${cmd.case}`;
    case "park": return `park:${String(cmd.step).split(":")[0]}`;
    case "log":
    case "ledger": return `${cmd.type}:${cmd.kind}`;
    case "set_state": return `set_state:${cmd.state}`;
    case "run_check": return `run_check:${cmd.check === "stale" ? "stale" : "task"}`;
    default: return cmd.type;
  }
}

// ---- the draws -----------------------------------------------------------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dice(seed) {
  const next = mulberry32(seed);
  const int = (n) => Math.floor(next() * n);
  const pick = (list) => list[int(list.length)];
  const chance = (p) => next() < p;
  // [[weight, value], ...]
  const weighted = (table) => {
    let at = next() * table.reduce((sum, [w]) => sum + w, 0);
    for (const [w, v] of table) {
      at -= w;
      if (at < 0) return v;
    }
    return table[table.length - 1][1];
  };
  return { int, pick, chance, weighted };
}

const SOURCE_FILES = ["src/a.js", "src/b.js", "lib/c.py", ".github/workflows/ci.yml", "ci/run.sh", "config/app.json",
  "db/migrations/1.sql", "claude/rules.md", ".env"];
const TEST_AND_DOC_FILES = ["test/a.test.js", "tests/test_b.py", "docs/notes.md", "README.md"];
const ANY_FILE = SOURCE_FILES.concat(TEST_AND_DOC_FILES);

const some = (r, list, max) => [...new Set(Array.from({ length: r.int(max + 1) }, () => r.pick(list)))];

function drawTask(r, n) {
  const skip = r.chance(0.2);
  const patched = r.chance(0.2);
  const task = { n, subject: `task ${n}` };
  const tier = patched && r.chance(0.7) ? "mechanical"
    : r.weighted([[5, "mechanical"], [3, "standard"], [1, "frontier"], [1, undefined], [1, "turbo"]]);
  if (tier !== undefined) task.tier = tier;
  if (r.chance(0.9)) task.files = some(r, skip && r.chance(0.8) ? TEST_AND_DOC_FILES : r.chance(0.7) ? SOURCE_FILES.slice(0, 3) : ANY_FILE, 3);
  if (r.chance(0.9)) task.verifyCommand = r.chance(0.95) ? `test ${n}` : " ";
  if (skip) task.review = "skip";
  if (patched) task.patch = `--- a/f${n}\n+++ b/f${n}\n`;
  if (r.chance(0.07)) task.gate = true;
  if (r.chance(0.1)) task.leadOnly = true;
  return task;
}

const SMALL_LIMITS = ["bounce", "fix_round", "implement", "fix", "refresh", "ci_fix", "review", "final_review"];
// The kinds whose row is read when a job fails, and every on_exhausted core.js applies: "architect" by the strategy,
// "park" and "fail_spec" by the core.
const JOB_ROWS = ["implement", "fix", "refresh", "ci_fix", "review", "final_review"];
const ON_EXHAUSTED = ["architect", "park", "fail_spec"];

function drawRetry(r) {
  const retry = Object.fromEntries(Object.keys(DEFAULT_RETRY).map((k) => [k, retryFor({}, k)]));
  if (r.chance(0.5)) {
    for (const k of SMALL_LIMITS) retry[k] = { ...retry[k], max_attempts: 1 + r.int(2) };
  }
  // a project's engine.json `retry` can override any field of a row; no_retry_on is any list of reasons
  if (r.chance(0.2)) {
    for (const k of JOB_ROWS) {
      if (r.chance(0.5)) retry[k] = { ...retry[k], on_exhausted: r.pick(ON_EXHAUSTED) };
      if (r.chance(0.3)) retry[k] = { ...retry[k], no_retry_on: some(r, FAIL_REASONS, 3) };
    }
  }
  if (r.chance(0.02)) delete retry[r.pick(SMALL_LIMITS)];
  return retry;
}

// ---- the answers ---------------------------------------------------------------------------------------------------

const REVIEWERS = ["review", "final_review", "re_review"];
const FAIL_REASONS = ["model_limit", "trust_dialog", "blocked", "timeout", "gone", "usage_limit"];
const DECISIONS = [[35, "proceed"], [30, "retry_higher_tier"], [20, "park"], [6, "fail_spec"], [4, "shrug"]];

const diffOf = (r, task) => r.weighted([
  [4, (task && task.files) || []],
  [2, some(r, TEST_AND_DOC_FILES, 3)],
  [2, some(r, ANY_FILE, 3)],
]);

function findingsOf(r, tasks) {
  if (r.chance(0.65)) return [];
  return Array.from({ length: 1 + r.int(3) }, (_, i) => {
    const f = { severity: r.pick(["critical", "important", "minor"]), text: r.chance(0.05) ? null : `finding ${i}` };
    const task = r.weighted([[8, tasks.length ? r.pick(tasks).n : undefined], [1, undefined], [1, 99], [0.5, null]]);
    if (task !== undefined) f.task = task;
    return f;
  });
}

function jobAnswer(r, tasks, { cmd, job }) {
  const { kind } = cmd;
  const base = { job: job.id, kind, task: job.task };
  // the core never fails a self_apply: its job_done says whether the patch applied
  if (kind !== "self_apply" && r.chance(0.1)) return { kind: "job_failed", detail: { ...base, reason: r.pick(FAIL_REASONS) } };
  if (kind === "self_apply") {
    const task = tasks.find((t) => t.n === job.task);
    const result = r.chance(0.65)
      ? { applied: r.chance(0.05) ? 1 : true, ...(r.chance(0.9) ? { changed: diffOf(r, task) } : {}) }
      : { applied: false, stage: r.pick(["apply", "verify", "commit"]), reason: "it did not apply", log: "/log/patch" };
    return { kind: "job_done", detail: { ...base, ...result } };
  }
  if (REVIEWERS.includes(kind)) {
    const findings = findingsOf(r, tasks);
    return { kind: "job_done", detail: { ...base, status: { verdict: findings.length ? "findings" : "pass", findings } } };
  }
  const status = r.chance(0.9) ? { status: "done", commits: ["abc"], concerns: [] }
    : { status: "blocked", concerns: r.chance(0.8) ? ["no access", "no fixture"] : [] };
  const detail = { ...base, status };
  if (kind === "fix" && r.chance(0.7)) {
    const stats = r.weighted([
      [3, { lines: 5, files: 1, added: 0, tests_removed: 0 }],
      // each side of the small-fix rule's limits, with nothing else that would rule it out
      [4, { lines: r.pick([19, 20, 21]), files: r.pick([1, 2, 3]), added: 0, tests_removed: 0 }],
      [3, { lines: r.int(60), files: r.int(5), added: r.int(2), tests_removed: r.int(2) }],
    ]);
    if (r.chance(0.8)) detail.fix_stats = stats;
    else status.fix_stats = stats;
  }
  return { kind: "job_done", detail };
}

function checkAnswer(r, tasks, { cmd }) {
  if (cmd.check === "stale") return { kind: "stale_result", detail: { stale: r.chance(0.2) } };
  const task = tasks.find((t) => t.n === cmd.task);
  if (r.chance(0.75)) {
    return { kind: "check_result", detail: { task: cmd.task, ok: true, ...(r.chance(0.85) ? { changed: diffOf(r, task) } : {}) } };
  }
  const text = r.weighted([[8, `not ok ${cmd.task}\nfull log: /log/${cmd.task}`], [1, null], [1, undefined]]);
  return { kind: "check_result", detail: { task: cmd.task, ok: false, ...(text === undefined ? {} : { text }) } };
}

function architectAnswer(r, { cmd }) {
  const detail = { case: cmd.case, decision: r.weighted(DECISIONS), ruling: "the ruling" };
  if (cmd.job !== undefined) detail.job = cmd.job;
  if (cmd.task !== undefined && r.chance(0.8)) detail.task = cmd.task;
  const cost = r.weighted([[6, "the cost"], [2, null], [2, undefined]]);
  if (cost !== undefined) detail.cost_if_wrong = cost;
  if (r.chance(0.3)) detail.recommend = { option: "approve", why: "it can go on", confidence: "low" };
  if (cmd.case === "verify_red" && detail.decision === "proceed" && r.chance(0.3)) detail.changed = ["docs/notes.md"];
  return { kind: "architect_decision", detail };
}

function signalAnswer(r, { cmd }) {
  const detail = { step: cmd.step, answer: r.weighted([[60, "approve"], [10, "deny"], [10, "fail"], [20, "later"]]) };
  const note = r.weighted([[5, "a note"], [2, null], [3, undefined]]);
  if (note !== undefined) detail.note = note;
  return { kind: "signal", detail };
}

function integratedAnswer(r, ciRound) {
  const outcome = r.weighted([[40, "merged"], [12, "tests_red"], [14, "tests_red_before"], [34, "ci_red"]]);
  const detail = { outcome };
  if (outcome === "tests_red_before" || outcome === "tests_red") {
    detail.command = "zsh tools/tests/all.zsh";
    detail.rc = r.pick([1, 2, null]);
    detail.log = "/log/tests";
    detail.failed = r.chance(0.5) ? { jobs: ["board", "engine"] } : { tail: ["not ok 1", "1 failed"] };
    if (r.chance(0.6)) detail.rerun = r.chance(0.5) ? { state: "still_red", log: "/log/rerun" } : { state: "none", why: "no rerun command" };
  }
  if (outcome === "ci_red") {
    const round = r.weighted([[8, ciRound], [1, undefined], [1, Math.max(0, ciRound - 1)]]);
    if (round !== undefined) detail.round = round;
    detail.url = "https://example.test/pr/1";
    detail.checks = r.chance(0.8) ? ["unit", "lint"] : [];
    detail.mode = r.pick(["checks", "conflict"]);
    detail.logs = ["/log/ci"];
  }
  return { kind: "integrated", detail };
}

function answer(r, tasks, item, ciRound) {
  switch (item.cmd.type) {
    case "start_job": return jobAnswer(r, tasks, item);
    case "run_check": return checkAnswer(r, tasks, item);
    case "escalate": return architectAnswer(r, item);
    case "park": return signalAnswer(r, item);
    default: return integratedAnswer(r, ciRound);
  }
}

// An input no command asked for.
function noise(r, events, jobs) {
  const patches = jobs.filter((j) => j.kind === "self_apply");
  const what = r.weighted([[events.length ? 4 : 0, "repeat"], [2, "task"], [2, "job"], [1, "park"], [1, "kind"],
    [1, "patch"], [patches.length ? 1 : 0, "patch_case"]]);
  if (what === "repeat") {
    const row = r.pick(events);
    // under its own seq (state.events already holds it) or delivered as a second event
    const detail = row.job ? { ...row.detail, job: row.job } : row.detail;
    return { kind: row.kind, detail, ...(r.chance(0.5) ? { seq: row.seq } : {}) };
  }
  if (what === "task") {
    return r.chance(0.5) ? { kind: "check_result", detail: { task: 99, ok: r.chance(0.5) } }
      : { kind: "job_done", detail: { job: "s:implement99:1", kind: "implement", task: 99, status: { status: "done" } } };
  }
  if (what === "job") {
    const detail = { job: "s:ghost:1", status: { status: "done" } };
    if (r.chance(0.5)) return { kind: "job_done", detail: { ...detail, kind: "implement", task: null } };
    return { kind: "architect_decision", detail: { job: detail.job, case: "blocked", decision: r.weighted(DECISIONS), ruling: "r", task: null } };
  }
  // a patch result for a task the plan does not have (any more)
  if (what === "patch") {
    return { kind: "job_done", detail: { job: "s:self_apply99:1", kind: "self_apply", task: 99, applied: r.chance(0.5) } };
  }
  // failed_twice "proceed" on a job that is neither a worker nor a reviewer; the core never fails a self_apply
  if (what === "patch_case") {
    return { kind: "architect_decision", detail: { job: r.pick(patches).id, case: "failed_twice", decision: "proceed", ruling: "r" } };
  }
  if (what === "park") return { kind: "signal", detail: { step: "core:gate:1", answer: r.pick(["approve", "deny", "fail"]), note: null } };
  return { kind: r.pick(["note_added", "constructor"]), detail: { text: null } };
}

// ---- the events row ------------------------------------------------------------------------------------------------

// What the core writes (db.event): the job in its own column, and a `kind` in detail only where the emitter passes
// one, which is self_apply's job_done and a signal's (its wait's kind). The rest keep the existing harness's shape, job
// and kind in detail.
function detailOf(r, event, detail, waitKind) {
  if (!r.chance(0.8)) return detail;
  const { job, kind, ...fields } = detail;
  if (kind === "self_apply") fields.kind = kind;
  if (event === "signal" && waitKind !== undefined) fields.kind = waitKind;
  return fields;
}

// ---- the history ---------------------------------------------------------------------------------------------------

// -> {seed, tasks, retry, decisions: [{state, event, cmds | threw}], ended: "done" | "cap" | "quiet" | "threw"}.
// What `step` throws (a comparison that failed) is thrown on, with the seed and the step (1-based) in its message.
function history(seed, step, opts = {}) {
  const max = opts.max === undefined ? 200 : opts.max;
  const r = dice(seed);
  const tasks = Array.from({ length: r.int(9) }, (_, i) => drawTask(r, i + 1));
  const retry = drawRetry(r);
  const jobs = [];
  const events = [];
  const pending = []; // commands not answered yet, each {cmd, job?}
  const decisions = [];
  let seq = 0;
  let ciRound = 0;

  const startJob = (cmd) => {
    const task = cmd.task === undefined ? null : cmd.task;
    const job = { id: `s:${cmd.kind}${task === null ? "" : task}:${jobs.length + 1}`, spec: "s", kind: cmd.kind, task, tier: cmd.tier, state: "running" };
    jobs.push(job);
    pending.push({ cmd, job });
    if (cmd.kind === "ci_fix") ciRound = cmd.round;
  };

  // one decision: the event goes to `step`, its row to the log, its commands to the pending list
  const feed = ({ kind, detail, seq: again }, waitKind) => {
    const n = again === undefined ? ++seq : again;
    const row = { seq: n, ts: n, spec: "s", job: detail.job || null, kind, detail: { rows: [], ...detailOf(r, kind, detail, waitKind) } };
    const state = { spec: { id: "s", state: "running" }, tasks, jobs: jobs.slice(), events: events.slice(), retry };
    if (again === undefined && r.chance(0.03)) state.events.push(row);
    // the flat form has no job column, so it carries every field itself
    const event = r.chance(0.03) ? { type: kind, seq: n, rows: [], ...detail } : row;
    let result;
    try {
      result = step(state, event);
    } catch (err) {
      throw new Error(`seed ${seed} step ${decisions.length + 1}: ${err.message}`, { cause: err });
    }
    decisions.push({ state, event, ...result });
    if (again === undefined) events.push(row);
    return result;
  };

  const apply = (cmds) => {
    for (const cmd of cmds) {
      if (cmd.type === "start_job") startJob(cmd);
      else if (["run_check", "escalate", "park", "request_integrate"].includes(cmd.type)) pending.push({ cmd });
    }
  };
  const isDone = (cmds) => cmds.some((c) => c.type === "set_state" && c.state === "done");

  let next = { kind: "spec_started", detail: {} };
  let item = null;
  for (;;) {
    const result = feed(next, item ? item.cmd.kind : undefined);
    const end = (ended) => ({ seed, tasks, retry, decisions, ended });
    if (result.threw !== undefined) return end("threw");
    apply(result.cmds);
    if (isDone(result.cmds)) return end("done");
    if (item && next.kind === "job_failed" && !result.cmds.length) startJob(item.cmd); // the core's own retry
    if (item && next.kind === "signal" && next.detail.answer === "later") pending.push(item); // still waiting
    if (decisions.length >= max) return end("cap");
    if (r.chance(0.08)) {
      item = null;
      next = noise(r, events, jobs);
    } else {
      if (!pending.length) return end("quiet");
      [item] = pending.splice(r.int(pending.length), 1);
      next = answer(r, tasks, item, ciRound);
    }
  }
}

module.exports = { SEEDS, history, shape, REACH };
