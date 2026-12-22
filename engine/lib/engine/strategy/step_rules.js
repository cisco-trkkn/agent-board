"use strict";

// What the names in step_table.js do: the conditions (WHEN), the command builders (OUTS) and the model changes
// (SETS). Each is a small pure function of (m, a):
// - m is the model of one decide call: one record per task and the spec-wide fields (table_driven.js builds it).
// - a is the scratch record of one event: a.d (the event's fields) and a.job, and the inputs rows set by name for
//   the rows and points after them: a.task, a.kind, a.status, a.diff, a.row (the job row), a.case, a.red (a red PR
//   result), a.retry (a retry row), a.blocking, a.minors, a.covered and a.cmd (a start_job being put together).
// Shared points (advance, fix_round, after_green, after_worker, after_verdict, ci_red, proceed, retry_higher) read
// m and those named inputs only, never a.d.
//
// The bodies are spec_driven.js's, line for line where a line can throw, so that a bad input gives the old message.

const evidence = require("../evidence");
const { SITE_RECS } = require("../policy");
const { batchable, selfApplies, BATCH_MAX, RESUME_FIX_ROUNDS, SMALL_FIX, TIERS } = require("./spec_driven");
// plan_patch is loaded on first use, as the old file does: the require list of this file is pinned by a test.
const PLAN_PATCH = "../../plan_patch";
const planPatch = () => require(PLAN_PATCH);

// Not exported by spec_driven.js: copied, and engine_step_table.test.js compares them with that file's text.
const BLOCKING = ["critical", "important"];
const WORKERS = ["refresh", "implement", "fix", "fix_wave", "ci_fix"];
const CI_FIX_MAX = 2;
const VERDICTS = ["review", "re_review", "final_review"];
const RETRY_ALIAS = { fix_wave: "fix", re_review: "final_review" };
const TESTS_RED_BEFORE = "project tests are red before the merge";

// The step labels (spec section 13). A label is written beside the commands and read by where(state) only: no
// condition reads one.
const TASK_LABELS = ["waiting", "applying", "implementing", "checking", "bouncing", "held", "in_review", "fixing", "passed", "architect"];
const SPEC_LABELS = ["stale_check", "refreshing", "tasks", "final_review", "fix_wave", "re_review", "integrating", "ci_fix", "asking",
  "architect", "done"];
// the label of a task, or of the spec, that a started job of this kind leaves behind
const TASK_JOB_LABELS = { self_apply: "applying", implement: "implementing", fix: "fixing", review: "in_review" };
const SPEC_JOB_LABELS = { refresh: "refreshing", final_review: "final_review", fix_wave: "fix_wave", re_review: "re_review" };

// ---- helpers -------------------------------------------------------------------------------------------------------

// null and undefined fields are dropped from four commands only: start_job, escalate, the deferred and refused logs
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));
const startJob = (fields) => clean({ type: "start_job", ...fields });
const escalate = (kase, job, task) => clean({ type: "escalate", case: kase, job, task });
const deferred = (text, task) => clean({ type: "log", kind: "deferred", text, task });
const parked = (a, text, n) => deferred(`parked (${a.case}): ${text}`, n);
const done = (outcome) => ({ type: "set_state", state: "done", outcome });
const refuse = (a, why) => [clean({ type: "log", kind: "refused", text: `retry_higher_tier refused: ${why}`, task: a.task }),
  escalate(a.case, a.job, a.task)];

const all = (m) => [...m.tasks.values()];
const taskOf = (m, a) => m.tasks.get(a.task);
const firstOpen = (m) => all(m).find((t) => t.open);
const heldTasks = (m) => all(m).filter((t) => t.held);
const nextTask = (m) => all(m).find((t) => !t.started);
const jobRow = (m, id) => (id === undefined ? undefined : (m.state.jobs || []).find((j) => j.id === id));
const keyOf = (kind, task) => `${kind}:${task === undefined ? "" : task}`;
const opt = (v) => (v === null ? undefined : v);

function policy(m, kind) {
  const retry = m.state.retry || {};
  const row = retry[kind] || retry[RETRY_ALIAS[kind]];
  if (!row || !Number.isInteger(row.max_attempts)) throw new Error(`spec_driven: state.retry.${kind} is missing`);
  return row;
}

function isSmall(s) {
  return !!s && ["lines", "files", "added", "tests_removed"].every((k) => Number.isInteger(s[k])) &&
    s.lines <= SMALL_FIX.lines && s.files <= SMALL_FIX.files && s.added <= SMALL_FIX.added &&
    s.tests_removed <= SMALL_FIX.tests_removed;
}

// The held batch can still grow: there is a next task, fewer than BATCH_MAX are held, and all of them are batchable.
function batchGrows(m) {
  const held = heldTasks(m);
  const next = nextTask(m);
  return next && held.length < BATCH_MAX && held.every((t) => batchable(t.plan)) && batchable(next.plan);
}

// The tasks a review job's verdict speaks for: a re-review covers its one task, a first review every held task.
function covered(m, task) {
  const t = m.tasks.get(task);
  if (t && t.reviewed) return [t];
  const held = heldTasks(m);
  if (t && !held.includes(t)) return [t];
  return held;
}
// A finding belongs to the covered task it names, else to the first one.
const ownerOf = (tasks, f) => tasks.find((t) => t.n === f.task) || tasks[0];

const tierAbove = (row) => (TIERS.includes(row.tier) ? TIERS[TIERS.indexOf(row.tier) + 1] : undefined);
const stepOf = (d) => String(d.step === undefined || d.step === null ? "" : d.step);
// The round a red PR result speaks for: its own, else the number of ci_fix jobs started.
const redRound = (m, a) => (Number.isInteger(a.red.round) ? a.red.round : m.ciFix);
// The ci_fix job that answers the red result in hand: its number is the round of the watch that follows it.
function ciFixJob(m, tier) {
  const d = m.ciRed || {};
  return startJob({ kind: "ci_fix", tier, round: m.ciFix, mode: d.mode, logs: d.logs, url: d.url, checks: d.checks });
}

// ---- conditions ----------------------------------------------------------------------------------------------------

const WHEN = {
  // stale_result
  stale: (m, a) => !!a.d.stale,

  // advance
  a_task_has_open_findings: (m) => !!firstOpen(m),
  held_batch_closed: (m) => heldTasks(m).length > 0 && !batchGrows(m),
  next_task_self_applies: (m) => !!nextTask(m) && selfApplies(nextTask(m).plan),
  a_task_is_not_started: (m) => !!nextTask(m),
  every_task_passed: (m) => all(m).every((t) => t.passed),

  // fix_round
  fix_rounds_exhausted: (m, a) => taskOf(m, a).rounds > policy(m, "fix_round").max_attempts,
  no_session_to_resume: (m, a) => !(taskOf(m, a).rounds <= RESUME_FIX_ROUNDS) || taskOf(m, a).session === undefined,

  // check_result
  event_task_known: (m, a) => m.tasks.has(a.d.task),
  ok: (m, a) => !!a.d.ok,
  reds_at_max: (m, a) => taskOf(m, a).reds >= policy(m, "bounce").max_attempts,

  // after_green
  reviewed_before: (m, a) => !!taskOf(m, a).reviewed,
  small_fix_of_mechanical_task: (m, a) => taskOf(m, a).plan.tier === "mechanical" && isSmall(taskOf(m, a).fixStats),
  review_skip_allowed: (m, a) => !!planPatch().skipAllowed(taskOf(m, a).plan, a.diff),
  review_skip_declared: (m, a) => !!taskOf(m, a).plan && taskOf(m, a).plan.review === "skip",

  // the task and the job kind worked out for the event, or set by the row that came here
  task_known: (m, a) => m.tasks.has(a.task),
  kind_ci_fix: (m, a) => a.kind === "ci_fix",
  kind_self_apply: (m, a) => a.kind === "self_apply",
  kind_fix: (m, a) => a.kind === "fix",
  kind_implement_or_fix: (m, a) => a.kind === "implement" || a.kind === "fix",
  kind_fix_wave: (m, a) => a.kind === "fix_wave",
  kind_refresh: (m, a) => a.kind === "refresh",
  kind_review: (m, a) => a.kind === "review",
  kind_final_review: (m, a) => a.kind === "final_review",
  kind_verdict: (m, a) => VERDICTS.includes(a.kind),
  kind_worker: (m, a) => WORKERS.includes(a.kind),

  // job_done
  ci_fix_job_seen: (m, a) => m.ciDone.has(a.job),
  applied: (m, a) => a.d.applied === true, // true itself: 1 does not count
  status_blocked: (m, a) => a.status.status === "blocked",

  // after_verdict
  nobody_covered: (m, a) => !a.covered.length,
  blocking_findings: (m, a) => a.blocking.length > 0,

  // job_failed
  reason_model_limit: (m, a) => a.d.reason === "model_limit",
  reason_trust_dialog: (m, a) => a.d.reason === "trust_dialog",
  reason_not_retried: (m, a) => {
    const p = a.retry;
    const d = a.d;
    return (p.no_retry_on || []).includes(d.reason);
  },
  reason_blocked: (m, a) => a.d.reason === "blocked",
  exhausted_to_architect: (m, a) => a.retry.on_exhausted === "architect", // park and fail_spec are applied by the core
  failures_at_max: (m, a) => m.failures[keyOf(a.kind, a.task)] >= a.retry.max_attempts,

  // integrated
  outcome_ci_red: (m, a) => a.d.outcome === "ci_red",
  outcome_tests_red: (m, a) => a.d.outcome === "tests_red",
  outcome_tests_red_before: (m, a) => a.d.outcome === "tests_red_before",

  // ci_red
  red_round_stale: (m, a) => redRound(m, a) !== m.ciFix || m.ciParked === redRound(m, a),
  ci_fixes_spent: (m) => !(m.ciFix < CI_FIX_MAX),

  // architect_decision
  decision_proceed: (m, a) => a.d.decision === "proceed",
  decision_retry_higher_tier: (m, a) => a.d.decision === "retry_higher_tier",
  decision_park: (m, a) => a.d.decision === "park",
  decision_fail_spec: (m, a) => a.d.decision === "fail_spec",

  // proceed and retry_higher
  case_verify_red: (m, a) => a.case === "verify_red",
  case_fix_rounds_exhausted: (m, a) => a.case === "fix_rounds_exhausted",
  case_blocked: (m, a) => a.case === "blocked",
  case_failed_twice: (m, a) => a.case === "failed_twice",
  case_residual_findings: (m, a) => a.case === "residual_findings",
  case_tests_red_after_merge: (m, a) => a.case === "tests_red_after_merge",
  job_known: (m, a) => !!a.row,
  job_is_worker: (m, a) => !!a.row && WORKERS.includes(a.row.kind),
  job_is_reviewer: (m, a) => !!a.row && VERDICTS.includes(a.row.kind),
  higher_tier_used: (m, a) => m.tierUsed.has(keyOf(a.row.kind, a.task)),
  no_tier_above: (m, a) => !tierAbove(a.row),
  several_covered: (m, a) => covered(m, a.task).length > 1,

  // signal
  step_is_ours: (m, a) => stepOf(a.d) === "integrate" || stepOf(a.d).startsWith("ci_red:") || stepOf(a.d).startsWith("architect:"),
  step_integrate: (m, a) => stepOf(a.d) === "integrate",
  step_ci_red: (m, a) => stepOf(a.d).startsWith("ci_red:"),
  step_architect: (m, a) => stepOf(a.d).startsWith("architect:"),
  answer_approve: (m, a) => a.d.answer === "approve",
  answer_deny: (m, a) => a.d.answer === "deny",
  answer_fail: (m, a) => a.d.answer === "fail",
};

// ---- command builders: each returns a list of commands -------------------------------------------------------------

const OUTS = {
  // spec_started
  lead_tasks_skipped: (m) => (m.state.tasks || []).filter((t) => t.leadOnly)
    .map((t) => ({ type: "ledger", kind: "lead_task_skipped", task: t.n, text: `Task ${t.n} is lead-only: no job` })),
  check_stale: () => [{ type: "run_check", check: "stale" }],
  start_refresh: () => [startJob({ kind: "refresh", tier: "frontier" })],

  // advance
  start_review_of_held: (m) => {
    const held = heldTasks(m);
    return [held.length === 1
      ? startJob({ kind: "review", task: held[0].n, tier: "standard" })
      : startJob({ kind: "review", tier: "standard", tasks: held.map((t) => t.n) })];
  },
  start_self_apply_of_next: (m) => [startJob({ kind: "self_apply", task: nextTask(m).n, tier: "mechanical" })],
  start_implement_of_next: (m) => [startJob({ kind: "implement", task: nextTask(m).n, tier: nextTask(m).tier })],
  state_final_review: () => [{ type: "set_state", state: "final_review" }],
  start_final_review: () => [startJob({ kind: "final_review", tier: "frontier" })],

  // fix_round
  escalate_fix_rounds_exhausted: (m, a) => [escalate("fix_rounds_exhausted", taskOf(m, a).lastFix, taskOf(m, a).n)],
  start_fix_round: (m, a) => {
    const t = taskOf(m, a);
    return [startJob({ kind: "fix", task: t.n, tier: t.tier, round: t.rounds, findings: t.open })];
  },
  start_fix_round_resumed: (m, a) => {
    const t = taskOf(m, a);
    return [startJob({ kind: "fix", task: t.n, tier: t.tier, round: t.rounds, findings: t.open, resume_of: t.session })];
  },

  // check_result
  escalate_verify_red: (m, a) => [escalate("verify_red", taskOf(m, a).lastJob, taskOf(m, a).n)],
  start_fix_of_red: (m, a) => {
    const t = taskOf(m, a);
    return [startJob({ kind: "fix", task: t.n, tier: t.tier, resume_of: t.session, findings: t.lastRed, bounce: t.reds })];
  },

  // after_green
  start_review_mechanical: (m, a) => [startJob({ kind: "review", task: taskOf(m, a).n, tier: "mechanical" })],
  start_review_standard: (m, a) => [startJob({ kind: "review", task: taskOf(m, a).n, tier: "standard" })],
  ledger_review_skipped: (m, a) => [{ type: "ledger", kind: "review_skipped", task: taskOf(m, a).n, files: a.diff.length }],
  log_review_forced: (m, a) => {
    const t = taskOf(m, a);
    const changed = a.diff;
    const why = Array.isArray(changed) ? planPatch().forcing(t.plan.files, changed) : [];
    const text = !Array.isArray(changed) ? "the diff is unknown"
      : `${why[0]}${why.length > 1 ? ` and ${why.length - 1} more` : ""}`;
    return [{ type: "log", kind: "review_forced", task: t.n, text: `review: skip overridden for task ${t.n}: ${text}` }];
  },

  // job_done and job_failed
  start_implement_after_patch: (m, a) => {
    const t = taskOf(m, a);
    const d = a.d;
    return [startJob({ kind: "implement", task: t.n, tier: t.tier, patch_failed: { stage: d.stage, reason: d.reason, log: d.log } })];
  },
  escalate_blocked: (m, a) => [escalate("blocked", a.job, a.task)],
  escalate_failed_twice: (m, a) => [escalate("failed_twice", a.job, a.task)],

  // after_worker
  request_integrate: () => [{ type: "request_integrate" }],
  start_re_review: (m) => [startJob({ kind: "re_review", tier: "frontier", findings: m.wave })],
  check_task: (m, a) => [{ type: "run_check", task: a.task }],

  // after_verdict
  defer_minors_to_covered: (m, a) => a.minors.map((f) => deferred(f.text, ownerOf(a.covered, f).n)),
  defer_minors: (m, a) => a.minors.map((f) => deferred(f.text, f.task)),
  state_integrating: () => [{ type: "set_state", state: "integrating" }],
  start_fix_wave: (m, a) => {
    const tier = a.blocking.map((f) => m.tasks.get(f.task)).filter(Boolean)
      .reduce((top, t) => (TIERS.indexOf(t.tier) > TIERS.indexOf(top) ? t.tier : top), "standard");
    return [startJob({ kind: "fix_wave", tier, findings: a.blocking })];
  },
  escalate_residual: (m) => [escalate("residual_findings", m.waveJob)],

  // integrated
  escalate_tests_red: () => [escalate("tests_red_after_merge")],
  park_tests_red_before: (m, a) => [{ type: "park", question: evidence.question(TESTS_RED_BEFORE, a.d, SITE_RECS.tests_red), step: "integrate",
    kind: "stop_class", site: "tests_red" }],
  done_with_outcome: (m, a) => [done(a.d.outcome)],

  // ci_red
  park_ci_red: (m, a) => {
    const d = a.red;
    const round = redRound(m, a);
    const checks = Array.isArray(d.checks) ? d.checks : [];
    const what = checks.length ? `checks red on ${d.url}: ${checks.join(", ")}` : `${d.url} conflicts with its base branch`;
    return [{ type: "park", question: evidence.question(what, {}, SITE_RECS.ci_exhausted), step: `ci_red:${round}`, kind: "stop_class",
      site: "ci_exhausted", options: "approve|fail" }];
  },
  start_ci_fix: (m) => [ciFixJob(m, "standard")], // its round is the count, which the row above has raised

  // architect_decision
  record_ruling: (m, a) => [{ type: "record_ruling", text: a.d.ruling, cost_if_wrong: a.d.cost_if_wrong, by: "architect" }],
  park_ruling: (m, a) => {
    const d = a.d;
    const step = `architect:${d.case}:${a.task === undefined ? "" : a.task}:${a.job === undefined ? "" : a.job}`;
    // a park after a red post-merge run carries that run's evidence; a denied answer names the ruling (done_denied)
    const question = d.case === "tests_red_after_merge" ? evidence.question(d.ruling, m.integrated, d.recommend) : d.ruling;
    return [{ type: "park", question, step, kind: "architect_park", ...(d.recommend ? { recommendation: d.recommend } : {}) }];
  },
  done_failed_ruling: (m, a) => [done(`failed — ${a.d.ruling}`)],

  // proceed: the finding is parked as a deferred log line
  defer_red_text: (m, a) => [parked(a, taskOf(m, a).lastRed, taskOf(m, a).n)],
  defer_open_findings: (m, a) => {
    const t = taskOf(m, a);
    return (t.open || []).map((f) => parked(a, f.text, t.n));
  },
  defer_blocked: (m, a) => [parked(a, `${a.row.kind} blocked: ${m.blocked}`, a.task)],
  defer_failed_twice: (m, a) => [parked(a, `${a.row.kind} failed twice (${m.failReason[keyOf(a.row.kind, a.task)]})`, a.task)],
  defer_residual: (m, a) => m.residual.map((f) => parked(a, f.text, f.task)),
  defer_tests_red: (m, a) => [parked(a, "tests red after the merge")],
  done_tests_red_proceed: (m) => [done(`tests_red — proceed: ${m.ruling}`)],

  // retry_higher
  refuse_no_job: (m, a) => refuse(a, "no job to re-run"),
  refuse_used: (m, a) => refuse(a, `already used for ${a.row.kind}${a.task === undefined ? "" : ` ${a.task}`}`),
  refuse_no_tier_above: (m, a) => refuse(a, `no tier above ${a.row.tier}`),
  start_ci_fix_higher: (m, a) => [ciFixJob(m, a.cmd.tier)], // the same round's job again: the count stays
  start_retry: (m, a) => [startJob(a.cmd)],

  // signal
  done_denied: (m, a) => {
    const step = stepOf(a.d);
    const question = step === "integrate" ? TESTS_RED_BEFORE : step.startsWith("ci_red:") ? "the PR's checks are red" : m.ruling;
    return [done(`denied: ${question}`)];
  },
  done_failed_note: (m, a) => [done(`failed — ${a.d.note === undefined || a.d.note === null ? "" : a.d.note}`)],
};

// ---- step labels ---------------------------------------------------------------------------------------------------

// only a task the model has gets a label
function labelTask(m, n, to) {
  if (m.tasks.has(n)) m.steps.tasks.set(n, to);
}
// a task-level job or check was started: the task's label, and the spec is on its tasks
function started(m, n, to) {
  labelTask(m, n, to);
  m.steps.spec = "tasks";
}

// ---- model changes -------------------------------------------------------------------------------------------------

const SETS = {
  // step labels, for the rows that touch a task and the spec, or several tasks. The label_next_ ones go before
  // mark_next_started, which changes which task is next.
  label_next_applying: (m) => started(m, nextTask(m).n, "applying"),
  label_next_implementing: (m) => started(m, nextTask(m).n, "implementing"),
  label_held_in_review: (m) => { for (const t of heldTasks(m)) started(m, t.n, "in_review"); },
  label_implementing: (m, a) => started(m, a.task, "implementing"),
  label_checking: (m, a) => started(m, a.task, "checking"),
  label_in_review: (m, a) => started(m, a.task, "in_review"),
  label_fixing: (m, a) => started(m, a.task, "fixing"),
  // goes after apply_verdict: a task with findings waits for its fix round, the others have passed
  label_verdict: (m, a) => { for (const t of a.covered) labelTask(m, t.n, t.open ? "fixing" : "passed"); },
  label_architect: (m, a) => {
    labelTask(m, a.task, "architect");
    m.steps.spec = "architect";
  },
  // goes after start_retry: the label says what was just started
  label_retry: (m, a) => {
    const { kind, task, tasks, findings } = a.cmd;
    if (Object.hasOwn(SPEC_JOB_LABELS, kind)) {
      m.steps.spec = SPEC_JOB_LABELS[kind];
    } else if (Object.hasOwn(TASK_JOB_LABELS, kind)) {
      // a fix that carries the red check's text is a bounce, one that carries review findings is a fix round
      const label = kind === "fix" && typeof findings === "string" ? "bouncing" : TASK_JOB_LABELS[kind];
      for (const n of tasks || [task]) started(m, n, label);
    }
  },

  // inputs by name, from the event
  task_of_event: (m, a) => { a.task = a.d.task; },
  diff_of_event: (m, a) => { a.diff = a.d.changed; },
  red_of_event: (m, a) => { a.red = a.d; },
  case_of_event: (m, a) => { a.case = a.d.case; },
  no_diff: (m, a) => { a.diff = undefined; },
  // kind, task and status of a job event: from the event, else from the job row
  read_job: (m, a) => {
    const d = a.d;
    const row = jobRow(m, a.job) || {};
    a.kind = d.kind || row.kind;
    a.task = opt(d.task === undefined ? row.task : d.task);
    a.status = d.status || {};
  },
  read_retry_row: (m, a) => { a.retry = policy(m, a.kind); },
  // the job row and the task of a ruling; the ruling is kept and the job's failure count forgotten
  read_ruling: (m, a) => {
    const d = a.d;
    const row = jobRow(m, a.job);
    a.row = row;
    a.task = opt(d.task === undefined && row ? row.task : d.task);
    m.ruling = d.ruling;
    if (row) delete m.failures[keyOf(row.kind, a.task)];
  },
  // case, task and job row from a wait's step "architect:<case>:<task>:<job>"; a job id has colons of its own
  read_step: (m, a) => {
    const [, kase, n, ...rest] = stepOf(a.d).split(":");
    const job = rest.join(":") || undefined;
    a.case = kase;
    a.row = jobRow(m, job);
    a.task = n === "" ? undefined : Number(n);
  },
  kind_of_job: (m, a) => { a.kind = a.row.kind; },
  status_clean_pass: (m, a) => { a.status = { verdict: "pass", findings: [] }; },

  // advance
  task_first_open: (m, a) => { a.task = firstOpen(m).n; },
  mark_next_started: (m) => {
    const next = nextTask(m);
    next.started = true;
    next.fresh = true;
  },

  // the task in hand
  mark_fresh: (m, a) => { taskOf(m, a).fresh = true; },
  mark_passed: (m, a) => { taskOf(m, a).passed = true; },
  mark_held: (m, a) => { taskOf(m, a).held = true; },
  reds_zero: (m, a) => { taskOf(m, a).reds = 0; },
  count_red: (m, a) => {
    const t = taskOf(m, a);
    const d = a.d;
    t.reds += 1;
    t.lastRed = d.text === undefined || d.text === null ? "" : String(d.text);
  },
  clear_open: (m, a) => { taskOf(m, a).open = null; },

  // job_done
  remember_ci_fix_job: (m, a) => { m.ciDone.add(a.job); },
  clear_failures: (m, a) => { delete m.failures[keyOf(a.kind, a.task)]; },
  keep_session: (m, a) => {
    const t = taskOf(m, a);
    t.lastJob = a.job;
    if (a.kind === "fix") t.lastFix = a.job;
    if (t.fresh) { t.session = a.job; t.fresh = false; }
  },
  keep_wave_job: (m, a) => { m.waveJob = a.job; },
  keep_concerns: (m, a) => {
    const status = a.status;
    m.blocked = (status.concerns || []).join("; ");
  },
  keep_fix_stats: (m, a) => { taskOf(m, a).fixStats = a.d.fix_stats || a.status.fix_stats || null; },

  // after_verdict
  split_findings: (m, a) => {
    const status = a.status;
    const findings = Array.isArray(status.findings) ? status.findings : [];
    a.blocking = findings.filter((f) => BLOCKING.includes(f.severity));
    a.minors = findings.filter((f) => !BLOCKING.includes(f.severity));
  },
  // worked out once: apply_verdict changes held and reviewed, which the covered tasks are read from
  read_covered: (m, a) => { a.covered = covered(m, a.task); },
  apply_verdict: (m, a) => {
    for (const t of a.covered) {
      const mine = a.blocking.filter((f) => ownerOf(a.covered, f) === t);
      t.held = false;
      t.reviewed = true;
      t.fixStats = null;
      t.open = mine.length ? mine : null;
      t.passed = !mine.length;
      if (mine.length) t.rounds += 1;
    }
  },
  keep_wave: (m, a) => { m.wave = a.blocking; },
  keep_residual: (m, a) => { m.residual = a.blocking; },

  // job_failed
  count_failure: (m, a) => {
    const key = keyOf(a.kind, a.task);
    m.failures[key] = (m.failures[key] || 0) + 1;
    m.failReason[key] = a.d.reason;
  },

  // integrated and ci_red
  keep_integrated: (m, a) => { m.integrated = a.d; },
  keep_red: (m, a) => { m.ciRed = a.red; },
  mark_round_asked: (m, a) => { m.ciParked = redRound(m, a); },
  count_ci_fix: (m) => { m.ciFix += 1; },

  // proceed
  clear_residual: (m) => { m.residual = []; },

  // retry_higher: the start_job is put together over several rows
  mark_higher_tier_used: (m, a) => { m.tierUsed.add(keyOf(a.row.kind, a.task)); },
  draft_retry: (m, a) => { a.cmd = { kind: a.row.kind, task: a.task, tier: tierAbove(a.row) }; },
  retry_fix_findings: (m, a) => {
    const t = taskOf(m, a);
    if (a.kind === "fix") a.cmd.findings = t.reds > 0 ? t.lastRed : opt(t.open);
  },
  raise_tier: (m, a) => { taskOf(m, a).tier = a.cmd.tier; },
  retry_names_covered: (m, a) => {
    a.cmd.task = undefined;
    a.cmd.tasks = covered(m, a.task).map((x) => x.n);
  },
  retry_wave_findings: (m, a) => {
    a.cmd.findings = m.residual.length ? m.residual : m.wave;
    m.wave = a.cmd.findings;
  },
};

module.exports = { WHEN, OUTS, SETS, TASK_LABELS, SPEC_LABELS, WORKERS, VERDICTS, CI_FIX_MAX, RETRY_ALIAS, BLOCKING, TESTS_RED_BEFORE };
