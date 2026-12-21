"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const POLICY_VERSION = 2;

const ASK_KINDS = ["stop_class", "needs_you", "architect_park", "policy_change", "cannot_tell", "user_gate", "budget", "trust"];
const CONFIDENCE = ["low", "medium", "high"];
const ASK_DEFAULTS = {
  cannot_tell: { option: "approve", why: "the check cannot see the side effect; it most likely ran", confidence: "low" },
  policy_change: { option: "approve", why: "the new policy was set by the user", confidence: "medium" },
  needs_you: { option: "approve", why: "the worker is waiting on a prompt it raised", confidence: "low" },
  stop_class: { option: "deny", why: "an irreversible step needs your yes", confidence: "medium" },
  user_gate: { option: "approve", why: "the plan marks this task as yours to check", confidence: "low" },
};
// Recommendations the park sites supply themselves (spec 8a table); constants here so the policy hash covers them.
const SITE_RECS = {
  tests_red: { option: "approve", why: "approve runs the project tests again", confidence: "low" },
  live_checkout: { option: "approve", why: "approve retries once the live checkout is clean", confidence: "low" },
  exhausted: { option: "approve", why: "approve runs the job once more", confidence: "low" },
  unknown_case: { option: "fail", why: "the strategy named a case the engine does not know", confidence: "medium" },
  cost_unknown: { option: "approve", why: "count it as unknown and go on", confidence: "low" },
  budget_extend: { option: "approve", why: "budget too small for a plan this size", confidence: "medium" },
  budget_loop: { option: "fail", why: "the spec is looping", confidence: "medium" },
  refused: { option: "approve", why: "approve sends the case to the architect once more", confidence: "low" },
  // a PR's watch and merge (queue-fixes D12); integrate puts pr_watch_timeout_min in place of `<n>`
  pr_red: { option: "approve", why: "approve watches the checks again after a re-run in CI", confidence: "low" },
  pr_pending: { option: "approve", why: "approve watches the checks for another <n> minutes", confidence: "medium" },
  pr_refused: { option: "approve", why: "approve tries the merge again once the PR is mergeable", confidence: "low" },
  pr_noanswer: { option: "approve", why: "fix gh (auth, network, PATH) first; approve watches again", confidence: "medium" },
  // a PR still red after the spec's CI-fix jobs (testing-model spec §3)
  ci_exhausted: { option: "approve", why: "approve runs one more CI-fix job", confidence: "low" },
  // a worker stopped at Claude Code's folder-trust dialog (engine worker trust D4)
  trust: { option: "approve", why: "approve trusts the folder and starts the job again", confidence: "low" },
  // a merge behind another spec's red merge that waits for the user
  red_main: { option: "approve", why: "decide that spec first; approve then tries the merge again", confidence: "medium" },
  // a revert of a red merge the engine may not start or finish in the main checkout
  revert_blocked: { option: "approve", why: "approve tries the revert again once the main checkout is clean; fail leaves the red merge on main", confidence: "low" },
};
const DEFAULT_BUDGET = { attempts: 60, tokens: 5000000 };
// The budget park's recommendation (engine-desk-controls Part 2): approve when a task completed within the spec's last
// BUDGET_WINDOW attempts (its budget_reserve events; all of them when there are fewer), else the spec is looping.
// events: the spec's events in seq order, each {kind, task}.
const BUDGET_WINDOW = 10;

// The default caps for a plan of n tasks (engine-desk-controls Part 2): attempts max(60, 5n), tokens in today's ratio.
function scaledBudget(n) {
  const attempts = Math.max(DEFAULT_BUDGET.attempts, 5 * (Number(n) || 0));
  return { attempts, tokens: Math.round((DEFAULT_BUDGET.tokens * attempts) / DEFAULT_BUDGET.attempts) };
}
function budgetRecommendation(events) {
  const reserves = [];
  events.forEach((e, i) => { if (e.kind === "budget_reserve") reserves.push(i); });
  const from = reserves.length > BUDGET_WINDOW ? reserves[reserves.length - BUDGET_WINDOW] : 0;
  return events.slice(from).some((e) => e.kind === "task_complete") ? SITE_RECS.budget_extend : SITE_RECS.budget_loop;
}
const PR_WATCH_TIMEOUT_MIN = 60; // how long a PR's checks may stay pending before the engine asks
const FIX_RESUME_MAX_TOKENS = 100000; // a job resumes an earlier session only while its context is below this

function recommendationFor(kind, override) {
  if (override) return override;
  if (ASK_DEFAULTS[kind]) return ASK_DEFAULTS[kind];
  throw new Error(`no recommendation for ${kind}`);
}

// Why a wait row is not acceptable, or null. `rec` is the recommendation (object or JSON text), `options` the wait's "a|b|c".
function waitProblem(row) {
  if (!ASK_KINDS.includes(row.kind)) return "kind";
  let rec = row.recommendation;
  if (typeof rec === "string") { try { rec = JSON.parse(rec); } catch { return "recommendation"; } }
  if (!rec || typeof rec !== "object" || Array.isArray(rec)) return "recommendation";
  const options = String(row.options === undefined || row.options === null ? "approve|deny|fail" : row.options).split("|");
  if (!options.includes(rec.option) || typeof rec.why !== "string" || !rec.why.trim() || !CONFIDENCE.includes(rec.confidence)) return "recommendation";
  return null;
}

const row = (max_attempts, backoff, timeout_min, no_retry_on, on_exhausted) =>
  ({ max_attempts, backoff_s: [backoff], timeout_min, no_retry_on, on_exhausted });
const impl = () => row(2, 30, 90, ["blocked", "usage_limit"], "architect");

const DEFAULT_RETRY = {
  implement: impl(), fix: impl(), refresh: impl(), ci_fix: impl(),
  review: row(2, 30, 45, ["usage_limit"], "architect"),
  final_review: row(2, 60, 90, ["usage_limit"], "architect"),
  architect: row(2, 60, 30, ["usage_limit"], "park"),
  bounce: row(3, 0, null, [], "architect"),
  fix_round: row(5, 0, null, [], "architect"),
};

// The command that reruns a red project test run's failed jobs alone (queue-fixes D11): engine.json `test_rerun` as
// given (`null` disables it); without the key, all.zsh's own rerun when `test` is exactly the all.zsh call, else none:
// after a command that chains more, a green rerun would merge with the rest never run.
const ALL_ZSH = "zsh tools/tests/all.zsh";
const testRerun = (j) => (j.test_rerun !== undefined ? j.test_rerun : (String(j.test || "").trim() === ALL_ZSH ? `${ALL_ZSH} {jobs}` : null));

// engine.json hold_grace_min (engine-hold-grace-wait): how many minutes a spec that parked on the user keeps the turn
// before the queue moves on. 0 turns the wait off.
const HOLD_GRACE_MIN = 30;
function holdGraceOf(v) {
  if (v === undefined) return HOLD_GRACE_MIN;
  if (!Number.isInteger(v) || v < 0) throw new Error("engine.json hold_grace_min must be a whole number, 0 or more");
  return v;
}

// The integrations a project may use:engine.json `integrations`, all three without the key. `integrationAllowed` is the
// one question `run`, `enqueue` (the CLI's and the desk's) and the integrate step ask.
const INTEGRATIONS = ["merge", "mr", "keep"];
function integrationsOf(list) {
  if (list === undefined) return [...INTEGRATIONS];
  if (!Array.isArray(list) || !list.every((x) => INTEGRATIONS.includes(x))) throw new Error(`engine.json integrations must be a list of ${INTEGRATIONS.join("|")}`);
  return list;
}
const integrationAllowed = (config, integration) => config.integrations.includes(integration);
// Why the config does not take this integration, as one line for whoever asked, or null.
const integrationRefusal = (config, integration) => (integrationAllowed(config, integration) ? null
  : `integration ${integration} is not allowed in this project (engine.json integrations: ${config.integrations.join(", ")})`);

// engine.json usage_thresholds (engine-desk-controls Part 5): the soft-pause percentage per usage limit; no key is none.
function thresholdsOf(v) {
  if (v === undefined) return {};
  const ok = v !== null && typeof v === "object" && !Array.isArray(v)
    && Object.entries(v).every(([k, n]) => ["weekly", "5h"].includes(k) && Number.isInteger(n) && n >= 1 && n <= 100);
  if (!ok) throw new Error("engine.json usage_thresholds must map weekly or 5h to a whole number 1..100");
  return v;
}

function loadConfig(repo) {
  const file = path.join(repo, "docs/superpowers/engine.json");
  let raw;
  try { raw = fs.readFileSync(file, "utf8"); } catch (e) {
    if (e.code === "ENOENT") return { test: null, test_rerun: null, test_ok: [0], retry: {}, budget: { ...DEFAULT_BUDGET }, budget_keys: [], usage_thresholds: {}, hold_grace_min: HOLD_GRACE_MIN, holds: [], hold_allow_paths: [], pr_watch_timeout_min: PR_WATCH_TIMEOUT_MIN, fix_resume_max_tokens: FIX_RESUME_MAX_TOKENS, integrations: integrationsOf(undefined), raw: "{}" };
    throw e;
  }
  const j = JSON.parse(raw);
  if (j.holds !== undefined && !Array.isArray(j.holds)) throw new Error("engine.json holds must be a list");
  if (j.hold_allow_paths !== undefined && !Array.isArray(j.hold_allow_paths)) throw new Error("engine.json hold_allow_paths must be a list");
  const resumeMax = j.fix_resume_max_tokens === undefined ? FIX_RESUME_MAX_TOKENS : j.fix_resume_max_tokens;
  if (!Number.isInteger(resumeMax) || resumeMax <= 0) throw new Error("engine.json fix_resume_max_tokens must be a positive integer");
  return { fix_resume_max_tokens: resumeMax, holds: j.holds || [], hold_allow_paths: j.hold_allow_paths || [], test: j.test || null, test_rerun: testRerun(j), test_ok: j.test_ok || [0], retry: j.retry || {}, budget: { ...DEFAULT_BUDGET, ...(j.budget || {}) }, budget_keys: Object.keys(j.budget || {}), usage_thresholds: thresholdsOf(j.usage_thresholds), hold_grace_min: holdGraceOf(j.hold_grace_min),
    pr_watch_timeout_min: j.pr_watch_timeout_min || PR_WATCH_TIMEOUT_MIN, integrations: integrationsOf(j.integrations), raw };
}

function retryFor(config, kind) {
  return { ...(DEFAULT_RETRY[kind] || {}), ...((config && config.retry && config.retry[kind]) || {}) };
}

const policyHash = (config) =>
  crypto.createHash("sha256")
    .update((config && config.raw !== undefined ? config.raw : "{}") + "\n" + JSON.stringify({ ASK_DEFAULTS, SITE_RECS })).digest("hex");

module.exports = { POLICY_VERSION, ASK_KINDS, ASK_DEFAULTS, SITE_RECS, DEFAULT_BUDGET, BUDGET_WINDOW, budgetRecommendation, scaledBudget, recommendationFor, waitProblem, DEFAULT_RETRY, loadConfig, integrationAllowed, integrationRefusal, retryFor, policyHash };
