"use strict";
// The engine core (spec sections 2, 4, 9, 10 and Error handling): one tick moves due timers and worker status
// changes into the inbox, drains it, advances each spec and dispatches the next job.
//
// How it stays restartable:
// - Every strategy input (spec_started, stale_result, job_done, job_failed, check_result, architect_decision,
//   integrated, signal) is one `events` row with its fields in `detail`. The commands that answer it are applied one
//   transaction each, and each of their events carries `cause` (the input's seq) and `idx`. The strategy is pure, so
//   after a crash `pump` recomputes the commands of the last input and applies the ones without an event.
// - Work outside the database that a command asks for is a row first: a `pending` job, or a `steps` row at `intent`
//   of kind `check`, `stale_check` or `integrate`. The tick acts on those rows, so nothing lives only in memory.
// - An integrate runs across ticks (queue-fixes D10): the tick starts it and a later tick emits its result. Its `steps`
//   row stays at `intent` until that result is emitted, so a restarted engine runs it again; the run in flight and the
//   suite and main locks it holds (locks.js) are memory and runtime rows a start clears.
// - The revert of a red merge waits for the main lock across ticks too: its `done` command has no event until the revert
//   has run, so a later tick (or a restarted engine) applies it again. A revert that is refused parks the spec on
//   `core:revert`: that park's event is the `done` command's event and stores the outcome the spec was ending with, so
//   the revert is asked again only by the answer's own `signal` input, before or after a restart.
// - `engine drop` of an engine-run spec that is parked ends outside the drain too: the drain only accepts it
//   (`drop_accepted`, which closes the spec's question), and that event is pumped like an input. Its one command reverts
//   a red merge that is still on main, finalizes and ends the spec, so a tick, or a restarted engine, completes it.
// - A worker's latest status (heartbeat, tool, turn times) is memory only: it is re-read from the backend.
// - A `self_apply` job (S2) is run by the engine itself, from `dispatch`: its row gets `base` and `started_at` before the
//   worktree is touched and its one `job_done` comes with the row's end, so a restarted engine reads git to finish it or
//   to put its patch's paths back and run it again (`settleSelfApply`).
// - An approval hold (spec 13) is an `approval` inbox row written by the worker's PreToolUse hook (hold.js). Its drain
//   marks the job held and parks the spec; the answer is a `signal` like any other, and its commands (the pass row, the
//   resume job) are pumped like any other, so a crash between them applies only the missing one.
// - A hold park keeps the spec's turn for HOLD_KEEP_TURN_S: the held job stays `running` with `keep` and `held_at` in its
//   detail and one `hold_keep` timer row. An answer in that time is typed into the same window; else the job ends.
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const { open, tx, put, event } = require("./db");
const paths = require("./paths");
const policy = require("./policy");
const evidence = require("./evidence");
const { compile } = require("./compile");
const planPatch = require("../plan_patch");
const selfApply = require("./self_apply");
const report = require("./report");
const bounce = require("./bounce");
const inbox = require("./inbox");
const steps = require("./steps");
const locks = require("./locks");
const feed = require("./feed");
const realIntegrate = require("./integrate");
const architect = require("./architect");
const hold = require("./hold");
const trust = require("./trust");
const schedule = require("./schedule");
const specDriven = require("./strategy/table_driven");
const queue = require("./queue");
const improve = require("../improve");
const desk = require("../desk");
const pause = require("./pause");
const { stopLine, stopLineDue } = require("../desk/actions");
const { cleanEnv } = require("./env");
const watchCaps = require("./watch_caps");
const watchdog = require("./watchdog");
const snapshot = require("./snapshot");
const watchWaits = require("./watchdog/waits");
const threads = require("../threads");
const threadLoop = require("../threads/loop");

const TICK_S = 5;
const HEARTBEAT_S = 120; // no status for this long fails the attempt
const NO_PROGRESS_S = 900; // busy with no tool for this long: one nudge
const TELL_RETRY_S = 15; // a refused `tmux-ctl tell` is tried again after this
const TELL_TRIES = 8; // this many refusals are reported to the lead
const TELL_SLOW_S = 300; // and it is tried this often from then on
const NUDGE_GRACE_S = 300; // still no progress this long after the nudge: the attempt fails
const TOOL_LIMIT_S = { Bash: 900 }; // a tool's own limit plus 5 minutes
const TOOL_LIMIT_DEFAULT_S = 900;
const NEEDS_YOU_PARK_S = 600;
const HOLD_KEEP_TURN_S = 600;
const REPORT_GRACE_S = 300; // told the report path and still idle without one
const USAGE_FALLBACK_S = 3600;
const CHECK_TIMEOUT_MS = 30 * 60 * 1000;
const INTEGRATE_GRACE_MS = 50; // how long a later tick waits for an integrate run still going: ticks that follow each other at once give it time
const LOCK_MAX_AGE_S = realIntegrate.TEST_TIMEOUT / 1000 + 600; // a lock older than the test timeout plus 10 minutes is cleared

const INPUTS = ["spec_started", "stale_result", "job_done", "job_failed", "check_result", "architect_decision", "integrated", "signal"];
const PUMPED = [...INPUTS, "drop_accepted"]; // what pump answers with commands: the strategy's inputs, and an accepted drop (the core's own)
const PK = { specs: "id", jobs: "id", steps: "key", timers: "id", waits: "id", retry_policies: "kind", inbox: "id", holds: "hold_id",
  desk_cards: "id", desk_reads: "id", desk_state: "key", lead_asks: "id", questions: "id",
  threads: "key", thread_messages: "id" };
const PASS_S = 3600; // an approval's pass is good for one hour from its creation, when the answer is applied (never from answered_at)
const MY_STEPS = ["check", "stale_check", "integrate"];
const NEVER_PARK = ["metrics_start", "metrics_record", "metrics_ask", "artifact", "awake_off", "registry_report", "commit_report", "metrics_record_parked", "queue_report", "schedule_run", "plist_remove"]; // measurement and notices
const WORKER_KINDS = ["refresh", "implement", "fix", "fix_wave", "ci_fix"];
const RETRY_ALIAS = { fix_wave: "fix", re_review: "final_review" };
const BLOCKING = ["critical", "important"];
const DEFAULT_MODELS = { mechanical: "haiku", standard: "sonnet", frontier: "fable" };
const DEFAULT_EFFORT = { mechanical: "low", standard: "medium", frontier: "high" };
const STATUS_SHAPES = {
  worker: '{"status": "done" | "blocked", "commits": ["<sha>"], "concerns": ["<text>"]}',
  reviewer: '{"verdict": "pass" | "findings", "findings": [{"severity": "critical" | "important" | "minor", "task": <n>, "text": "<text>"}]}',
};
const STOP = Symbol("stop drain");
const { ENDED_AT_PROMPT } = queue; // how a needs-you wait closes without the user
const RED_RUN_FIELDS = ["command", "rc", "log", "failed", "rerun"]; // of an integrate result whose tests are red
const CI_RED_FIELDS = ["mode", "url", "logs", "round", "checks"]; // of an integrate result whose PR is red (`ci_red`)
const TEST_LOG_DAYS = 14; // how long a merge test run's log is kept (queue-fixes D2)
const PLAN_KEY = "plan_wait:"; // desk_state: the deadline of a spec that waits for the lead's plan
// the plan question's recommendation, given at the call: policy.js's tables stay as they are (the policy hash)
const PLAN_REC = { option: "retry", why: "retry asks the lead again at the spec's next turn", confidence: "low" };
const STALE_S = 1800; // an unanswered wait this old is posted again (queue-fixes D14)
const STALE_REPEAT_S = 3600; // and again this long after the last post, while it stays
const NOT_LEAD = "COALESCE(runner, 'engine') != 'lead'"; // a lead-run spec never reaches the strategy, a job or the policy check (R7)

const parse = (s) => {
  if (s === null || s === undefined) return null;
  if (typeof s === "object") return s;
  try { return JSON.parse(s); } catch (_) { return null; }
};
const fileName = (id) => String(id).replace(/[:/]/g, "_");
const short = (sha) => (sha ? String(sha).slice(0, 12) : "-");
const readOr = (p, or = "") => { try { return fs.readFileSync(p, "utf8"); } catch (_) { return or; } };

// ---- the ci_fix brief (testing-model spec §3) -----------------------------------------------------------------------

// An engine job starts no agents (hold.js denies the call): every brief says so, right after its report contract.
const NO_AGENTS_LINE = "You start no agents (no subagents, teammates or reviewers): the engine reviews this job's work in its own review job.";

// The report contract of one job: the fresh brief and every resume text of that job say it in these words.
function reportSection(reportPath, reviewer) {
  return ["## Report", "", `Report file: ${reportPath}`, "", "Write your report there. Its last fenced block must be:", "",
    "```json:status", reviewer ? STATUS_SHAPES.reviewer : STATUS_SHAPES.worker, "```", "", NO_AGENTS_LINE, ""].join("\n");
}

const CI_BRIEF_CHECKS = 6; // red checks a ci_fix brief names; the rest are counted
const CI_FIX_MODES = {
  fix: ({ logs }) => ["## The PR's checks are red", "",
    "They are still red after one rerun of the failed jobs, so this is a real failure.", "",
    `Failed-step logs (their last 200 KB): ${logs}`, "",
    "Read the logs from their end, find the failing test or step, and fix its cause. Run that test's own file here when you can;",
    "do not run the whole suite (CI does). Do not quarantine, skip or delete a test to get green."],
  quarantine: ({ logs, today }) => ["## Flaky tests: quarantine them", "",
    "These checks failed and then passed on a rerun of the same commit.", "",
    `Logs of the failed attempt (their last 200 KB): ${logs}`, "",
    `In each test file the logs show failing, add \`# quarantine: ${today} <why>\` (\`// quarantine: ${today} <why>\` in JS) within its`,
    "first 5 lines: all.zsh then runs it without gating on it. Change nothing else in those files.",
    "A file run inside a directory job (claude/skills/*/tests, claude/statusline/tests) is not covered by the header: fix that test instead."],
  rebase: ({ logs }) => ["## The PR conflicts with its base branch", "",
    `\`gh pr merge\` refused it; what gh said: ${logs}`, "",
    "Run `git fetch origin`, then `git merge origin/main` in this worktree, resolve the conflicts and commit the merge.",
    "Do not rebase or amend pushed commits: the engine's push is not forced. Run the tests of the files you resolved."],
};

// The brief of a ci_fix job, at most 2 KB (program §3 lever 3): what is red, where the logs are, and what the mode asks.
// The logs are a file, never inlined. f = {job, spec, plan, worktree, branch, url, mode, round, checks, logs, today, reportPath}.
function ciFixBrief(f) {
  const checks = Array.isArray(f.checks) ? f.checks.map((c) => String(c).slice(0, 60)) : [];
  const more = checks.length - CI_BRIEF_CHECKS;
  const named = checks.slice(0, CI_BRIEF_CHECKS).join(", ") + (more > 0 ? `, … and ${more} more` : "");
  const mode = CI_FIX_MODES[f.mode] || CI_FIX_MODES.fix;
  return [`# ci_fix job ${f.job}`, "",
    `Spec: ${f.spec}`, `Plan: ${f.plan}`, `Worktree: ${f.worktree}`, `Branch: ${f.branch}`, `PR: ${f.url}`, `CI-fix job: ${f.round}`,
    ...(named ? [`Red checks: ${named}`] : []), "",
    "The engine pushes your commits and watches the PR's checks again.", "",
    ...mode(f), "",
    reportSection(f.reportPath, false)].join("\n");
}

// ---- the lock (spec section 9) -------------------------------------------------------------------------------

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

function takeLock(project) {
  const file = paths.lockPath(project);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const pid = parseInt(readOr(file).split("\n")[0], 10);
  if (Number.isInteger(pid) && pid > 0 && alive(pid)) throw new Error(`engine already running (pid ${pid})`);
  fs.writeFileSync(file, `${process.pid}\n`);
  return file;
}

// ---- readers of the platform (each has one unpatched test) ------------------------------------------------------

// E3: the job's final context size, from its session's transcript, or null with the reason.
function contextTokens(job, root) {
  if (!job.session_id) return { context_tokens: null, context_missing: "no session id" };
  const base = root || path.join(process.env.CLAUDE_CONFIG_DIR || path.join(process.env.HOME || "", ".claude"), "projects");
  let file = null;
  try {
    for (const d of fs.readdirSync(base)) {
      const p = path.join(base, d, `${job.session_id}.jsonl`);
      if (fs.existsSync(p)) { file = p; break; }
    }
  } catch (_) { /* no projects directory */ }
  if (!file) return { context_tokens: null, context_missing: `no transcript for session ${job.session_id}` };
  const script = path.resolve(__dirname, "../../../board/ctxsize.py");
  const r = cp.spawnSync("python3", ["-I", script, "last", file], { encoding: "utf8", timeout: 20000 });
  const n = parseInt((r.stdout || "").trim(), 10);
  if (r.error || !Number.isInteger(n)) return { context_tokens: null, context_missing: "no context size in the transcript" };
  return { context_tokens: n };
}

const git = (dir, args) => cp.spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", timeout: 60000 });
// The files a flagged task changed: `git diff --name-only --no-renames <base>..HEAD`, base the first self_apply or
// implement job's. --no-renames: a moved file is listed by its old path too (with rename detection a code file moved
// under docs/ would read as a doc). Null when there is no such base or git fails (the strategy then reads the diff as unknown).
function changedFiles(db, specId, dir, n) {
  const first = db.prepare("SELECT base FROM jobs WHERE spec=? AND kind IN ('self_apply','implement') AND task=? ORDER BY rowid LIMIT 1").get(specId, n);
  if (!first || !first.base) return null;
  const r = git(dir, ["diff", "--name-only", "--no-renames", `${first.base}..HEAD`]);
  return r.error || r.status !== 0 ? null : r.stdout.split("\n").filter(Boolean);
}
function gitHead(dir) {
  const r = git(dir, ["rev-parse", "HEAD"]);
  return r.error || r.status !== 0 ? null : r.stdout.trim();
}

// What a fix round changed, base..HEAD, in the units of the strategy's SMALL_FIX; null when it cannot be measured.
function fixStats(dir, base) {
  if (!base) return null;
  const num = git(dir, ["diff", "--numstat", `${base}..HEAD`]);
  const added = git(dir, ["diff", "--diff-filter=A", "--name-only", `${base}..HEAD`]);
  const body = git(dir, ["diff", "-U0", `${base}..HEAD`]);
  if ([num, added, body].some((r) => r.error || r.status !== 0)) return null;
  const rows = num.stdout.split("\n").filter(Boolean).map((l) => l.split("\t"));
  const lines = rows.reduce((n, [a, d]) => n + (parseInt(a, 10) || 0) + (parseInt(d, 10) || 0), 0);
  const removed = body.stdout.split("\n").filter((l) => /^-\s*(test|it|describe)\s*\(|^-\s*def test_|^-\s*@test\b/.test(l)).length;
  return { lines, files: rows.length, added: added.stdout.split("\n").filter(Boolean).length, tests_removed: removed };
}

// The newest status-line tap file's reset time for a window at 100%, or null.
function tapReset(t) {
  const dir = path.join(paths.stateDir(), "statusline");
  let newest = null;
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith(".json")); } catch (_) { return null; }
  for (const f of names) {
    const o = parse(readOr(path.join(dir, f), "null"));
    if (o && typeof o === "object" && o.rate_limits && (!newest || (o.received_at || 0) > (newest.received_at || 0))) newest = o;
  }
  if (!newest) return null;
  const full = Object.values(newest.rate_limits).filter((w) => w && w.used_percentage >= 100 && w.resets_at > t);
  return full.length ? Math.max(...full.map((w) => w.resets_at)) : null;
}

// Removes the test logs older than TEST_LOG_DAYS. Best effort: a log that cannot be read or removed stays.
function pruneTestLogs() {
  const dir = path.join(paths.engineDir(), "logs");
  const oldest = Date.now() - TEST_LOG_DAYS * 86400 * 1000;
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith(".log")); } catch (_) { return; }
  for (const f of names) {
    try { if (fs.statSync(path.join(dir, f)).mtimeMs < oldest) fs.rmSync(path.join(dir, f)); } catch (_) { /* gone, or not ours to remove */ }
  }
}

// ---- the engine ------------------------------------------------------------------------------------------------

function start(opts) {
  const { project, repo, backend } = opts;
  if (!project || !repo) throw new Error("core.start needs project and repo");
  const lockFile = takeLock(project);
  let db;
  try { db = open(project); } catch (e) { fs.rmSync(lockFile, { force: true }); throw e; }
  locks.clearAll(db); // this process is the project's one engine: a lock row here was left by a killed one
  pruneTestLogs();

  const now = opts.now || (() => Date.now() / 1000);
  const strategy = opts.strategy || specDriven;
  const config = opts.config || policy.loadConfig(repo);
  const hash = policy.policyHash(config);
  const tmuxCtl = opts.tmuxCtl || process.env.TC_TMUX_CTL || path.join(repo, "bin/tmux-ctl");
  const env = { ...process.env, ...(opts.env || {}) };
  const engineRouting = parse(readOr(path.join(repo, "docs/superpowers/model-routing.json"), "null")) || {};
  // the rule files of the job kinds, read once from the engine's own checkout
  const rulesDir = opts.jobRulesDir || paths.jobRulesDir();
  const jobRules = {};
  for (const f of new Set(Object.values(paths.JOB_RULES))) {
    const file = path.join(rulesDir, f);
    let text = "";
    try { text = fs.readFileSync(file, "utf8").replace(/\n+$/, ""); } catch (_) { /* reported below */ }
    if (!text) { fs.rmSync(lockFile, { force: true }); db.close(); throw new Error(`engine: job rule file missing: ${file}`); }
    jobRules[f] = text;
  }
  // returns why the line was not typed (tmux-ctl tell refused or failed) as a string; anything else is a delivery
  const tell = opts.tell || ((handle, text) => {
    const r = cp.spawnSync(tmuxCtl, ["tell", handle.window, text], { env, encoding: "utf8" });
    return r.status === 0 ? null : String(r.stderr || (r.error && r.error.message) || `exit ${r.status}`).trim().split("\n")[0];
  });
  const notify = opts.notify || ((text) => process.stderr.write(`${text}\n`));
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  // a worktree that is gone (a merged spec's, removed by its finalize) is read from the main checkout, where its work now is
  const wtOf = (spec) => (spec.worktree && fs.existsSync(spec.worktree) ? spec.worktree : repo);
  // What a run in flight needs from the engine: a pause that ends at the next tick (a lock wait re-checks each tick, on
  // the engine's own clock) and the signal that the engine stopped.
  const stopping = new AbortController();
  let tickWaiters = [];
  const nextTick = () => new Promise((r) => { if (stopped) r(); else tickWaiters.push(r); });
  const wakeWaiters = () => { for (const r of tickWaiters.splice(0)) r(); };
  const ictx = (spec, signal = stopping.signal) => ({ db, repo, worktree: wtOf(spec), tmuxCtl, tasks: plan(spec).tasks, env: opts.env, now, sleep: nextTick, signal, noMetrics: true }); // noMetrics: the core records (recordMetrics), off the tick
  // `skip` is one run's own signal (a desk skip); the engine's stop ends every run
  const integrateFn = opts.integrate || ((spec, skip) => realIntegrate.run(ictx(spec, AbortSignal.any([stopping.signal, skip])), spec));
  const revertFn = opts.revert || ((spec) => realIntegrate.revert(ictx(spec), spec));
  const finalizeFn = opts.finalize || ((spec, outcome, o) => realIntegrate.finalize(ictx(spec), spec, outcome, o)); // ictx carries noMetrics: the core records the metrics itself (recordMetrics)

  const status = new Map(); // job id -> the latest status event (memory only)
  const lastState = new Map(); // job id -> the state of the last worker row offered
  const pumped = new Map(); // spec id -> seq of the last input whose commands are all applied
  const plans = new Map();
  const closed = new Set();
  const integrating = new Map(); // `integrate` step key -> its run in flight {spec, ctl, tick, promise, settled, res, err} (memory only)
  const reverting = new Set(); // specs whose revert waits for the main lock (memory only: the next pump says it again)
  let ticks = 0;
  const startedAt = now(); // an `engine stop` row received before it is stale
  let planTurn = null; // the needs-plan spec startQueued found at its turn this tick: planTick asks the lead for its plan
  const leadGone = new Map(); // planning spec id -> the first tick in a row with no live lead (memory only)
  let stopAsked = false; // a stop row was accepted: queue.run ends the queue with finish({ force: true })
  const graceMs = opts.integrateGraceMs === undefined ? INTEGRATE_GRACE_MS : opts.integrateGraceMs;
  const effects = []; // actions to run after the drain's transaction commits (a tell)
  let inTx = false;
  let produced = false; // an input event was written since the last pump
  let halted = null;
  let stopped = false;
  let publishedSeq = (db.prepare("SELECT MAX(seq) AS s FROM events").get().s) || 0;
  let staleWritten = null; // the stale.json text this engine wrote last; null: the first tick writes whatever is there
  // The desk (desk spec): on for a project with a home channel unless TC_DESK=0 (paths.deskOn; opts.desk overrides, for
  // tests). Off, its rows are dropped and nothing changes.
  const deskOn = opts.desk !== undefined ? !!opts.desk : paths.deskOn(project);

  // ---- rows and events ----

  const get = (table, id) => db.prepare(`SELECT * FROM ${table} WHERE ${PK[table]}=?`).get(id) || null;
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const W = (fn) => (inTx ? fn() : tx(db, fn));
  // One state change: the rows and their one event, in one transaction (the drain's own when inside it).
  function emit(kind, { spec = null, job = null, rows = [], kind: detailKind, ...extra } = {}) { // a `kind` in the fields is the detail's
    W(() => {
      const full = rows.map(([table, row]) => { put(db, table, row); return { table, row: get(table, row[PK[table]]) }; });
      event(db, { spec, job, kind, rows: full, ts: now(), ...extra, detailKind });
    });
    if (PUMPED.includes(kind)) produced = true;
  }
  const detailOf = (job) => parse(job.detail) || {};
  // The trial variants of an engine-run spec (improve spec section 4): the list its `improve_variants` event stored.
  const variantsOf = (specId) => {
    const e = db.prepare("SELECT detail FROM events WHERE spec=? AND kind='improve_variants' ORDER BY seq DESC LIMIT 1").get(specId);
    return (e && (parse(e.detail) || {}).variants) || [];
  };
  const withDetail = (job, d) => ({ ...job, detail: JSON.stringify(d) });
  const handleOf = (job) => {
    const resumedMs = detailOf(job).pane_resumed_ms; // set when the pane was launched by a resume
    return { job: job.id, window: job.window, pane: job.pane, session_id: job.session_id || undefined, ...(resumedMs ? { resumedMs } : {}) };
  };
  const lastEvent = (spec, kind) => {
    const e = db.prepare("SELECT * FROM events WHERE spec=? AND kind=? ORDER BY seq DESC LIMIT 1").get(spec, kind);
    return e ? { ...e, detail: parse(e.detail) || {} } : null;
  };

  // Several emits outside the drain in one transaction (the desk's cards and the watchdog's writes); inside the drain, its own.
  const atomic = (fn) => (inTx ? fn() : tx(db, () => { inTx = true; try { return fn(); } finally { inTx = false; } }));
  const caps = watchCaps.load(watchCaps.capsFile(repo));
  const dctx = deskOn ? desk.context({ db, now, emit, atomic, get, all, project, repo, tmuxCtl, env, effects, caps, session: opts.session,
    tmuxArgs: opts.tmuxArgs, config }) : null;

  // The watchdog (S1 goal 2): on when opts.watchdog is given (`engine start`, `run` and `resume` give it for a backend
  // with panes; a caller of core.start that passes none runs none, and reads no snapshot). An object replaces its
  // seams (tests): panes.js's, the snapshot's `run`, `rules`, `caps`. Its context outlives the ticks: the snapshot's
  // cache and the watchdog's own pace are kept on it. A question's card goes through the desk's card writer.
  const wctx = !opts.watchdog ? null : {
    db, project, repo, caps,
    clock: { now, sleep: (s) => new Promise((r) => setTimeout(r, s * 1000)) },
    run: (argv) => {
      const r = cp.spawnSync(tmuxCtl, argv.slice(1), { env: cleanEnv({ ...env, ...(opts.session ? { TC_SESSION: opts.session } : {}) }), encoding: "utf8", timeout: 30000, maxBuffer: 64 * 1024 * 1024 });
      return { status: r.error ? -1 : r.status, stdout: r.stdout || "" };
    },
    ctl: (argv) => {
      const r = cp.spawnSync(tmuxCtl, argv, { env: cleanEnv(env), encoding: "utf8", timeout: 60000 });
      return { status: r.error ? -1 : r.status, stdout: r.stdout || "", stderr: r.stderr || (r.error ? r.error.message : "") };
    },
    card: deskOn ? (wait) => watchWaits.card(dctx, wait) : null,
    carded: (wait) => watchWaits.hasCard(db, wait),
    rules: require("./watchdog/rules"),
    ...(typeof opts.watchdog === "object" ? opts.watchdog : {}),
  };
  // The thread loop (S3 b threads): it needs the desk (thread rows, posts) and the watchdog's panes and snapshot.
  const lctx = dctx && wctx ? { t: dctx, w: wctx, session: opts.session } : null;

  // The feed's view of the event's spec (its thread), with the plan's task count for the line `Started, <n> tasks`.
  function threadOfEvent(e) {
    let about = {};
    try {
      about = feed.about(db, e);
      if (about.thread && e.kind === "spec_started") about.tasks = plan(get("specs", e.spec)).tasks.length;
    } catch (_) { /* best effort, as the feed itself */ }
    return about;
  }

  function flush() {
    for (const e of all("SELECT * FROM events WHERE seq>? ORDER BY seq", publishedSeq)) {
      publishedSeq = e.seq;
      feed.publish(project, e, threadOfEvent(e));
      if (opts.onEvent) { try { opts.onEvent(e); } catch (_) { /* a printer never stops the engine */ } }
    }
  }

  // ---- the plan ----

  function plan(spec) {
    if (plans.has(spec.id)) return plans.get(spec.id);
    const file = path.resolve(wtOf(spec), `${spec.plan}.tasks.json`);
    const text = readOr(file, null);
    const c = compile(text);
    if (c.error) throw new Error(`${spec.id}: ${c.error}`);
    const doc = JSON.parse(text);
    const raw = Array.isArray(doc) ? doc : doc.tasks;
    const planText = readOr(path.resolve(wtOf(spec), String(spec.plan)), null); // read once: the plans cache keeps the result
    const tasks = c.tasks.map((t, i) => ({ ...t, patch: planText === null ? null : planPatch.patchOf(planText, t.n),
      commit: planPatch.commitSubject(planText === null ? "" : planText, t.n), description: String((raw[i] || {}).description || ""),
      gate: /"userGate"\s*:\s*true/.test(String((raw[i] || {}).description || "")) }));
    const p = { tasks, byN: new Map(tasks.map((t) => [t.n, t])) };
    plans.set(spec.id, p);
    return p;
  }
  const leadTasks = (spec) => plan(spec).tasks.filter((t) => t.leadOnly);
  const retryRow = (kind) => policy.retryFor(config, policy.DEFAULT_RETRY[kind] || (config.retry || {})[kind] ? kind : RETRY_ALIAS[kind] || kind);
  const retryTable = () => {
    const out = {};
    for (const k of new Set([...Object.keys(policy.DEFAULT_RETRY), ...Object.keys(config.retry || {})])) out[k] = policy.retryFor(config, k);
    return out;
  };
  const slugOf = (spec) => paths.specSlug(spec.id);
  const label = (job) => `${job.kind}${job.task === null || job.task === undefined ? "" : job.task}`;

  // ---- parking (spec 10.3) ----

  // What a core park of an architect case asks. After a red post-merge run it carries that run's evidence (queue-fixes
  // D13), and `short_question` keeps the reason alone: what a denied answer names.
  function caseAsk(specId, kase, reason, rec) {
    if (kase !== "tests_red_after_merge") return { question: reason };
    const run = (lastEvent(specId, "integrated") || { detail: {} }).detail;
    return { question: evidence.question(reason, run, rec), short_question: reason };
  }

  // extra: {kind (required), recommendation?, options?, stored?, ...tag}. The recommendation is the site's, else the kind's default.
  function park(spec, question, step, extra = {}) {
    const { kind, recommendation, options: opts, ...rest } = extra;
    if (!kind) throw new Error("park needs a kind");
    if (inbox.openWaitFor(db, spec.id)) return false;
    const t = now();
    const rec = policy.recommendationFor(kind, recommendation);
    const options = opts || "approve|deny|fail";
    const n = db.prepare("SELECT COUNT(*) AS n FROM waits WHERE spec=?").get(spec.id).n;
    const wait = { id: `${spec.id}@${t}#${n + 1}`, spec: spec.id, step, question, options,
      asked_at: t, answered_at: null, answer: null, note: null, kind, recommendation: JSON.stringify(rec) };
    const grace = graceRows(spec, wait, step, t);
    const command = `tmux-ctl engine signal ${spec.id} ${options}`;
    // the text says the recommendation once: a question with evidence (evidence.question) already ends with it
    const lead = question.includes(`I recommend ${rec.option} (${rec.confidence}): `) ? "" : `I recommend: ${rec.option} (${rec.confidence}): ${rec.why} — `;
    emit("awaiting_you", { spec: spec.id, rows: [["waits", wait], ["specs", { ...spec, state: "awaiting_you", updated_at: t }], ...grace],
      question, step, prev_state: spec.state, command, kind, recommendation: rec,
      text: `${lead}${question} — answer with: ${command}`, ...rest });
    return true;
  }

  // The turn a running spec keeps while it waits on the user (engine-hold-grace-wait): the row that says until when.
  // None for a lead-run spec, for a park that needs no turn (the merge and its revert), for a spec that was not at the
  // turn, or with the grace set to 0.
  function graceRows(spec, wait, step, t) {
    const min = graceMin();
    if (!(min > 0) || spec.runner === "lead" || !["running", "final_review"].includes(spec.state) || step === "core:revert" || step === "core:integrate"
      || db.prepare("SELECT 1 FROM steps WHERE spec=? AND kind='pr_watch' LIMIT 1").get(spec.id) || queue.atTurn(db, spec.id)) return [];
    return [["desk_state", { key: queue.HOLD_KEY + spec.id, value: JSON.stringify({ wait: wait.id, until: t + min * 60 }), updated_at: t }]];
  }
  // TC_HOLD_GRACE_MIN outranks engine.json: the tests set it to 0 (engine_helpers.tmpEnv).
  function graceMin() {
    const v = process.env.TC_HOLD_GRACE_MIN;
    return v === undefined || v === "" ? config.hold_grace_min || 0 : Number(v) || 0;
  }
  // A grace past its end: the row goes, and startQueued moves on in this same tick. Wall-clock, pause or not. A signal
  // not drained yet (the engine was down) is applied first, so an answer given in time resumes its spec.
  function graceTick() {
    const t = now();
    for (const r of all("SELECT key, value FROM desk_state WHERE key LIKE 'turn_hold:%' AND value IS NOT NULL")) {
      const id = r.key.slice(queue.HOLD_KEY.length);
      const spec = get("specs", id);
      const g = queue.graceOf(db, spec);
      if (!g || g.until > t || db.prepare("SELECT 1 FROM inbox WHERE state='new' AND spec=? AND kind='signal' LIMIT 1").get(id)) continue;
      emit("grace_ended", { spec: id, rows: [["desk_state", { key: r.key, value: null, updated_at: t }]], wait: g.wait,
        text: `${id} still awaits you: the queue moves on` });
    }
  }

  // ---- jobs ----

  function newJob(spec, c, detail) {
    const task = c.task === undefined ? null : c.task;
    const n = db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE spec=? AND kind=? AND task IS ?").get(spec.id, c.kind, task).n;
    const tier = c.tier || "standard";
    const routing = improve.routing(variantsOf(spec.id), engineRouting); // a routing trial patches the map of this spec's jobs only
    return {
      id: `${slugOf(spec)}:${c.kind}${task === null ? "" : task}:${n + 1}`, spec: spec.id, kind: c.kind, task, tier,
      // a self_apply job is the engine's own work: no model runs it
      model: c.kind === "self_apply" ? "none" : c.model || (typeof routing[tier] === "string" && routing[tier]) || DEFAULT_MODELS[tier] || "sonnet",
      effort: (routing.effort && routing.effort[tier] !== "inherit" && routing.effort[tier]) || DEFAULT_EFFORT[tier] || "medium",
      state: c.state || "pending", attempt: n + 1, brief: null, report: null, window: null, pane: null, session_id: null,
      base: null, head: null, tools: "all", mcp: "all", started_at: null, ended_at: null, needs_you_since: null,
      needs_you_total: 0, detail: JSON.stringify(detail),
    };
  }
  const cancelTimers = (jobId) => all("SELECT * FROM timers WHERE job=? AND fired_at IS NULL", jobId).map((r) => ["timers", { ...r, fired_at: now() }]);

  // ---- budget (spec 8b) ----

  const capsOf = (spec) => ({ attempts: spec.budget_attempts == null ? config.budget.attempts : spec.budget_attempts,
    tokens: spec.budget_tokens == null ? config.budget.tokens : spec.budget_tokens });
  const reachedOf = (spec) => { const c = capsOf(spec); return { attempts: (spec.spent_attempts || 0) >= c.attempts, tokens: (spec.spent_tokens || 0) >= c.tokens }; };

  // The job's tokens at its end: the backend's answer, or null with the reason. A job that never started has none to read.
  function usageOf(job) {
    if (job.started_at === null || job.started_at === undefined) return null;
    if (typeof backend.usage !== "function") return { tokens: null, reason: "the backend reports no usage" };
    try {
      const u = backend.usage(handleOf(job), { since: job.started_at });
      if (u && Number.isInteger(u.tokens)) return { tokens: u.tokens };
      return { tokens: null, reason: (u && u.reason) || "the backend gave no token count" };
    } catch (e) {
      return { tokens: null, reason: `usage failed: ${String((e && e.message) || e)}` };
    }
  }
  // Writes the job's tokens into the rows of its end event: the job row, and the spec row (merged into the one
  // endNeedsYou already returns). Returns the event fields.
  function tokenRows(job, rows) {
    const u = usageOf(job);
    if (!u) return {};
    const jr = rows.find((r) => r[0] === "jobs" && r[1].id === job.id);
    if (jr) jr[1] = { ...jr[1], tokens: u.tokens };
    if (u.tokens) {
      const sr = rows.find((r) => r[0] === "specs");
      if (sr) sr[1] = { ...sr[1], spent_tokens: (sr[1].spent_tokens || 0) + u.tokens };
      else { const spec = get("specs", job.spec); rows.push(["specs", { ...spec, spent_tokens: (spec.spent_tokens || 0) + u.tokens }]); }
    }
    return u.tokens === null ? { tokens: null, tokens_missing: u.reason, lower_bound: true } : { tokens: u.tokens };
  }
  // The cap recommendation (engine-desk-controls Part 2): policy.budgetRecommendation over the spec's attempts.
  function capRecommendation(spec) {
    return policy.budgetRecommendation(all("SELECT kind, json_extract(detail, '$.task') AS task FROM events WHERE spec=? AND kind IN ('budget_reserve','task_complete','fix_round') ORDER BY seq", spec.id));
  }

  // Arms the job's one deadline timer at `due`; returns the rows to write (the job row carries the timer's id).
  function deadlineRows(job, d, due) {
    const n = (d.dl || 0) + 1;
    const id = `dl:${job.id}:${n}`;
    const nd = { ...d, dl: n, deadline: id };
    return { rows: [...cancelTimers(job.id), ["timers", { id, spec: job.spec, job: job.id, kind: "deadline", due_at: due, payload: null, fired_at: null }],
      ["jobs", withDetail(job, nd)]], detail: nd };
  }

  // The next time one of the job's clocks can run out (spec 10.1), given its latest status.
  function nextDue(job, d, t) {
    const st = status.get(job.id);
    const ref0 = Math.max(job.started_at || 0, d.resumed_at || 0);
    const idle = !!st && st.state === "ready"; // an idle worker refreshes nothing: the report grace governs it, not the heartbeat
    const cands = idle ? [] : [Math.max(st ? st.updatedAt || 0 : 0, ref0) + HEARTBEAT_S];
    const pol = retryRow(job.kind);
    if (pol.timeout_min) cands.push(job.started_at + (job.needs_you_total || 0) + pol.timeout_min * 60);
    if (st && st.tool) cands.push(Math.max(st.lastToolAt || 0, ref0) + (TOOL_LIMIT_S[st.tool] || TOOL_LIMIT_DEFAULT_S));
    if (st && st.state === "busy" && !st.tool) cands.push(Math.max(st.lastToolAt || 0, st.turnStartedAt || 0, ref0) + NO_PROGRESS_S);
    if (d.nudged_at) cands.push(d.nudged_at + NUDGE_GRACE_S);
    if (d.told_at) cands.push(d.told_at + REPORT_GRACE_S);
    const future = cands.filter((c) => c > t);
    return future.length ? Math.min(...future) : t + TICK_S;
  }

  // ---- lines for a job's agent ----
  // `stamp` names what a delivery starts: `nudged_at` or `told_at` (the clock of that nudge), `answered` (the approval
  // answer of a hold kept in place), `retold` (that answer again). A refused line stays in the job's detail as `untold`
  // and retryTells types it again; TELL_TRIES refusals are reported to the lead once, and it is still tried.
  function say(jobId, text, stamp) {
    const job = get("jobs", jobId);
    const why = tell(handleOf(job), text);
    if (typeof why === "string") keepUntold(job, { text, stamp, tries: 0 }, why);
    else delivered(job, stamp);
  }
  function keepUntold(job, u, why) {
    const tries = u.tries + 1;
    const failed = tries === TELL_TRIES;
    const reported = tries >= TELL_TRIES;
    const untold = { ...u, tries, reported, next: now() + (reported ? TELL_SLOW_S : TELL_RETRY_S) };
    const text = failed ? `[Engine] could not reach ${job.window} after ${tries} tries (still trying): ${why}` : `not told yet: ${job.id}: ${why}`;
    emit(failed ? "tell_failed" : "tell_undelivered", { spec: job.spec, job: job.id, why, tries, text,
      rows: [["jobs", withDetail(job, { ...detailOf(job), untold })]] });
    if (failed) notify(text);
  }
  // The clocks and the log move only when the line was typed. job: the row as it is now.
  function delivered(job, stamp) {
    const t = now();
    const { untold, ...d } = detailOf(job);
    const nd = { ...d };
    if (untold && (stamp === "nudged_at" || stamp === "told_at")) nd[stamp] = t; // their grace counts from the delivery
    if (stamp === "answered" || stamp === "retold") nd.answered = { ...d.answered, at: t };
    const rows = !untold ? [] : job.needs_you_since === null ? deadlineRows(job, nd, nextDue(job, nd, t)).rows : [["jobs", withDetail(job, nd)]];
    if (stamp === "answered") {
      emit("hold_resumed_in_place", { spec: job.spec, job: job.id, rows, hold: d.answered.hold, hold_answer: d.answered.answer,
        text: `${d.answered.answer}: ${job.id} goes on` });
    } else if (untold) {
      emit("tell_delivered", { spec: job.spec, job: job.id, rows, text: `told: ${job.id}` });
    }
  }
  function retryTells() {
    for (const j of all("SELECT * FROM jobs WHERE state='running' ORDER BY rowid")) {
      const u = detailOf(j).untold;
      if (!u || detailOf(j).held || now() < u.next) continue; // held again: its next answer says what matters
      const why = tell(handleOf(j), u.text);
      if (typeof why === "string") keepUntold(j, u, why);
      else delivered(j, u.stamp);
    }
  }
  // While an undelivered line is being tried, its agent is not judged on it; an answer is never overwritten by a nudge.
  const waitsForTell = (d) => !!d.untold && (d.untold.stamp === "answered" || d.untold.stamp === "retold" || !d.untold.reported);

  // A deadline fired: fail the attempt with the clock that ran out, nudge, park, or arm the next deadline.
  function evaluate(job, t) {
    const d = detailOf(job);
    if (job.needs_you_since !== null) { // every clock is stopped (spec section 2)
      if (d.parked) return;
      if (t - job.needs_you_since < NEEDS_YOU_PARK_S) {
        emit("deadline", { spec: job.spec, job: job.id, rows: deadlineRows(job, d, job.needs_you_since + NEEDS_YOU_PARK_S).rows });
        return;
      }
      // one open wait per spec: when another question is open, ask again in a minute
      if (park(get("specs", job.spec), `permission prompt in ${job.window}`, `core:needs_you:${job.id}`, { kind: "needs_you" })) {
        emit("needs_you_parked", { spec: job.spec, job: job.id, rows: [["jobs", withDetail(job, { ...d, parked: true })]] });
      } else {
        emit("deadline", { spec: job.spec, job: job.id, rows: deadlineRows(job, d, t + 60).rows });
      }
      return;
    }
    const st = status.get(job.id);
    const ref0 = Math.max(job.started_at || 0, d.resumed_at || 0);
    const pol = retryRow(job.kind);
    const idle = !!st && st.state === "ready";
    if (!idle && t - Math.max(st ? st.updatedAt || 0 : 0, ref0) >= HEARTBEAT_S) return failAttempt(job, "heartbeat_timeout");
    if (pol.timeout_min && t - job.started_at - (job.needs_you_total || 0) >= pol.timeout_min * 60) return failAttempt(job, "job_timeout");
    if (st && st.tool && t - Math.max(st.lastToolAt || 0, ref0) >= (TOOL_LIMIT_S[st.tool] || TOOL_LIMIT_DEFAULT_S)) return failAttempt(job, "tool_timeout");
    if (!waitsForTell(d) && d.told_at && st && st.state === "ready" && t - d.told_at >= REPORT_GRACE_S) return failAttempt(job, "no_report");
    const stuck = st && st.state === "busy" && !st.tool &&
      t - Math.max(st.lastToolAt || 0, st.turnStartedAt || 0, ref0) >= NO_PROGRESS_S;
    let nd = d;
    if (stuck && !waitsForTell(d) && d.nudged_at && t - d.nudged_at >= NUDGE_GRACE_S) return failAttempt(job, "no_progress");
    if (stuck && !d.nudged_at && !waitsForTell(d)) {
      nd = { ...d, nudged_at: t };
      effects.push(() => say(job.id, `No progress for 15 minutes. Finish the job and write your report to ${job.report}`, "nudged_at"));
    } else if (!stuck && d.nudged_at) {
      nd = { ...d, nudged_at: null };
    }
    const r = deadlineRows(job, nd, nextDue(job, nd, t));
    emit(nd.nudged_at && !d.nudged_at ? "nudged" : "deadline", { spec: job.spec, job: job.id, rows: r.rows });
  }

  // A job that ends while it sat at a permission prompt: its needs-you clock stops, and a park that asked about its
  // window is closed with the spec back in the state it was parked from (as `needs_you_end` does). Returns the job
  // fields to merge and the rows to write with the job's end.
  function endNeedsYou(job, t) {
    if (job.needs_you_since === null) return { fields: {}, rows: [] };
    const fields = { needs_you_since: null, needs_you_total: (job.needs_you_total || 0) + (t - job.needs_you_since) };
    const rows = [];
    const wait = inbox.openWaitFor(db, job.spec);
    if (wait && wait.step === `core:needs_you:${job.id}`) {
      const spec = get("specs", job.spec);
      const prev = (lastEvent(spec.id, "awaiting_you") || { detail: {} }).detail.prev_state || "running";
      rows.push(["waits", { ...wait, answered_at: t, answer: "job_ended", note: null }]);
      if (spec.state === "awaiting_you" && turnFreeFor(spec.id)) rows.push(["specs", { ...spec, state: prev, outcome: null, updated_at: t }]);
    }
    return { fields, rows };
  }

  // A failed attempt (spec 10.2): the job ends, and its retry policy decides what follows. The retry row is written
  // with the failure, so a crash cannot lose it.
  function failAttempt(job, reason0) {
    if (detailOf(job).held) return endHeld(job, reason0);
    const t = now();
    const d = detailOf(job);
    const pol = retryRow(job.kind);
    const reason = reason0 === "model_limit" && d.model_fallback ? "model_limit_after_fallback" : reason0;
    const tryN = d.try || 1;
    const spec = get("specs", job.spec);
    const ny = endNeedsYou(job, t);
    const rows = [...cancelTimers(job.id), ["jobs", { ...job, ...ny.fields, state: "failed", ended_at: t, head: gitHead(wtOf(spec)) }], ...ny.rows];
    const proto = { kind: job.kind, task: job.task === null ? undefined : job.task, tier: job.tier, model: job.model };
    const carry = { ...d, untold: undefined, deadline: undefined, dl: undefined, nudged_at: undefined, told_at: undefined, parked: undefined, resumed_at: undefined, reserved: undefined, pane_resumed_ms: undefined };
    let next = null;
    let exhausted = false;
    let asked = {}; // trust_dialog: what the park asks, kept with the failure so the replay of its commands reads no disk
    const after = [];
    if (reason === "trust_dialog") { // no retry and no architect case: the spec parks (expand), and the answer starts the job again
      const dir = wtOf(spec);
      const root = trust.rootLabel(dir); // the folder with the reason when git cannot tell: such a label declares no hooks
      asked = { dir, root, hooks: trust.declaredHooks(root) };
    } else if (reason === "model_limit") { // rerun once on Opus, outside the count
      next = newJob(spec, { ...proto, model: "opus" }, { ...carry, model_fallback: true });
      after.push(() => emit("model_fallback", { spec: spec.id, job: next.id, from: job.model, to: "opus", text: `${job.id} hit the model limit: rerun on opus` }));
    } else if (reason === "usage_limit") { // no retry count; dispatch waits for the reset
      next = newJob(spec, { ...proto, state: "backoff" }, { ...carry, wait_usage: true });
      const until = pauseForUsage(spec.id, rows);
      after.push(() => emit("usage_limit", { spec: spec.id, job: job.id, until, text: `usage limit until ${new Date(until * 1000).toISOString()}` }));
    } else if ((pol.no_retry_on || []).includes(reason) || tryN >= pol.max_attempts) {
      exhausted = true;
    } else {
      next = newJob(spec, { ...proto, state: "backoff" }, { ...carry, try: tryN + 1 });
      const list = Array.isArray(pol.backoff_s) ? pol.backoff_s : [pol.backoff_s || 0];
      const wait = Number(list[Math.min(tryN - 1, list.length - 1)]) || 0;
      rows.push(["timers", { id: `retry:${next.id}`, spec: spec.id, job: next.id, kind: "retry", due_at: t + wait, payload: null, fired_at: null }]);
    }
    if (next) rows.push(["jobs", next]);
    const spend = tokenRows(job, rows);
    emit("job_failed", { spec: spec.id, job: job.id, rows, task: job.task === null ? undefined : job.task, reason, try: tryN,
      exhausted, on_exhausted: pol.on_exhausted, retry: next ? next.id : null, text: `${label(job)} failed: ${reason}`, ...asked, ...spend, ...contextTokens(job, opts.transcriptRoot) });
    for (const f of after) f();
    status.delete(job.id);
  }

  // Sets the usage_reset timer unless one is pending; returns its due time. `rows` receives the timer row.
  function pauseForUsage(specId, rows) {
    const t = now();
    const have = db.prepare("SELECT * FROM timers WHERE kind='usage_reset' AND fired_at IS NULL ORDER BY due_at LIMIT 1").get();
    if (have) return have.due_at;
    const until = tapReset(t) || t + USAGE_FALLBACK_S;
    rows.push(["timers", { id: `usage:${t}`, spec: specId, job: null, kind: "usage_reset", due_at: until, payload: null, fired_at: null }]);
    effects.push(() => notify(`[Engine] paused: usage limit until ${new Date(until * 1000).toISOString()}`));
    return until;
  }
  const usagePaused = () => !!db.prepare("SELECT 1 FROM timers WHERE kind='usage_reset' AND fired_at IS NULL LIMIT 1").get();
  // A user's pause (manual, timed, threshold), desk on or off; the usage limit keeps its own usagePaused() path. A pause
  // row not yet drained counts too: startQueued runs before the drain, so one written while the engine was down holds.
  const pausedNow = () => pause.active(db, now()).some((p) => p.kind !== "usage_limit")
    || !!db.prepare("SELECT 1 FROM inbox WHERE state='new' AND source='user' AND kind='pause' LIMIT 1").get();
  // A timed pause ends on its own; a usage threshold starts or ends one.
  function pauseTick() {
    const t = now();
    const r = db.prepare("SELECT value FROM desk_state WHERE key='pause_until'").get();
    if (r && r.value && Number(r.value) <= t) {
      emit("engine_resumed", { rows: [["desk_state", { key: "pause_until", value: null, updated_at: t }]], reason: "timer",
        text: pause.resumedText("timer", pause.active(db, t), t) });
    }
    thresholdTick();
  }
  let unknownUsageLogged = false; // usage_unknown is logged once per engine start
  // The soft pause at a usage threshold (engine-desk-controls Part 5): it only holds new jobs and specs (pausedNow), a
  // running job finishes. A limit whose threshold was turned off resumes as "by you", else as "limit reset".
  function thresholdTick() {
    const t = now();
    const c = pause.check(db, t, config, pause.tap(t));
    if (c.unknown && !unknownUsageLogged) {
      emit("usage_unknown", { text: "usage unknown: no status-line tap with rate_limits from the last 15 min; thresholds not checked" });
      unknownUsageLogged = true;
    }
    const running = !!db.prepare("SELECT 1 FROM jobs j JOIN specs s ON s.id=j.spec WHERE j.state='running' AND s.state!='awaiting_you' LIMIT 1").get();
    for (const s of c.start) {
      const [table, row] = pause.startRow(s, t);
      // a tap still carrying the reset the pause already has: it holds, and was said
      const have = db.prepare("SELECT value FROM desk_state WHERE key=?").get(row.key);
      if (have && have.value && (parse(have.value) || {}).resets_at === s.resets_at) continue;
      emit("usage_threshold", { rows: [[table, row]], limit: s.limit, used: s.used, at: s.at, resets_at: s.resets_at, text: pause.thresholdLine(s, t, running) });
    }
    const set = pause.thresholds(db, config);
    for (const lim of c.clear) {
      const reason = set[lim] === null ? "by you" : "limit reset";
      const left = pause.active(db, t).filter((p) => !c.clear.includes(p.limit));
      emit("engine_resumed", { rows: pause.clearRows(lim, t), reason, limit: lim, text: pause.resumedText(reason, left, t) });
    }
  }
  let pauseWritten = null; // the pause file's content this engine wrote last
  let stoppedByUser = false;
  function writePause() {
    try {
      const text = pause.fileText(db, now(), stoppedByUser);
      if (text === pauseWritten) return;
      pause.writeFile(project, text, now());
      pauseWritten = text;
    } catch (_) { /* best effort: the board then nags */ }
  }

  // A held job whose hold still keeps the spec's turn (the grace), and the spec it keeps it for, or null.
  const keeping = (job) => !!job && job.state === "running" && !!detailOf(job).keep;
  const keptSpec = () => {
    const j = all("SELECT j.* FROM jobs j JOIN specs s ON s.id=j.spec WHERE j.state='running' AND s.state!='done'").find(keeping);
    return j ? get("specs", j.spec) : null;
  };

  // Every end of a held job (A5: a valid report, ready, its window gone, any timeout): it is `escalated`, with no
  // retry, no architect case and no input for the strategy. The answer to its hold starts the job that goes on.
  function endHeld(job, how) {
    const t = now();
    const spec = get("specs", job.spec);
    const ny = endNeedsYou(job, t);
    const rows = [...cancelTimers(job.id), ["jobs", { ...job, ...ny.fields, state: "escalated", ended_at: t, head: gitHead(wtOf(spec)) }], ...ny.rows];
    const spend = tokenRows(job, rows);
    emit("held_job_ended", { spec: job.spec, job: job.id, rows, hold: detailOf(job).held, how, text: `${label(job)} held: ${how}`,
      ...spend, ...contextTokens(job, opts.transcriptRoot) });
    status.delete(job.id);
  }
  // A held worker is told to write its report and stop: its window is closed once the report is there, ready or not.
  // Inside the grace neither ends it.
  function endHeldWithReport() {
    for (const j of all("SELECT * FROM jobs WHERE state='running' ORDER BY rowid")) {
      if (detailOf(j).held && !keeping(j) && validReport(j)) endHeld(j, "report");
    }
  }

  // A job ended with a valid report.
  function finishJob(job, st) {
    if (detailOf(job).held) return endHeld(job, "report");
    const t = now();
    const spec = get("specs", job.spec);
    const d = detailOf(job);
    const wt = wtOf(spec);
    if (WORKER_KINDS.includes(job.kind) && st.status === "blocked") {
      const pol = retryRow(job.kind);
      // blocked is a failure unless the policy sends it straight to the architect, which the strategy does on job_done
      if (!(pol.no_retry_on || []).includes("blocked") || pol.on_exhausted !== "architect") return failAttempt(job, "blocked");
    }
    const ny = endNeedsYou(job, t);
    const done = { ...job, ...ny.fields, state: "done", ended_at: t, head: gitHead(wt) };
    const rows = [...cancelTimers(job.id), ["jobs", done], ...ny.rows];
    const ctx = { ...tokenRows(job, rows), ...contextTokens(job, opts.transcriptRoot) };
    status.delete(job.id);
    if (job.kind === "architect") {
      emit("architect_decision", { spec: spec.id, job: d.target || null, rows, case: d.case, task: d.task === null ? undefined : d.task,
        decision: st.decision, ruling: st.ruling, cost_if_wrong: st.cost_if_wrong, recommend: st.recommend, architect_job: job.id,
        text: `${st.decision}: ${st.ruling}`, ...ctx });
      return;
    }
    const extra = {};
    if (job.kind === "fix") {
      const review = db.prepare("SELECT head FROM jobs WHERE spec=? AND kind='review' AND state='done' AND (task IS ? OR task IS NULL) ORDER BY rowid DESC LIMIT 1")
        .get(spec.id, job.task);
      extra.fix_stats = fixStats(wt, review && review.head);
    }
    emit("job_done", { spec: spec.id, job: job.id, rows, task: job.task === null ? undefined : job.task, status: st,
      text: `${label(job)} ${st.status || st.verdict}`, ...extra, ...ctx });
  }
  // A hold answered in place may reach a worker still busy, which then writes the "awaiting approval <id>" report the
  // deny reason asked for. That report is stale until the worker has been told its answer again.
  const staleHoldReport = (job, st) => {
    const a = detailOf(job).answered;
    return !!a && !a.retold && !!st && st.status === "blocked" && st.concerns.some((c) => c.includes(`awaiting approval ${a.hold}`));
  };
  const writtenReport = (job) => (job.report ? report.parse(readOr(job.report, null), job.kind) : null);
  const validReport = (job) => {
    const st = writtenReport(job);
    return staleHoldReport(job, st) ? null : st;
  };

  // ---- inbox handlers (each runs inside the drain's transaction for its row) ----

  function onWorker(row) {
    const job = row.job ? get("jobs", row.job) : null;
    const p = parse(row.payload) || {};
    if (!job || job.state !== "running") return { drop: "job already finished" };
    if (p.pane !== job.pane) return { drop: "stale pane" };
    const t = now();
    if (row.kind === "gone") {
      const st = validReport(job);
      if (st) finishJob(job, st); else failAttempt(job, "gone");
      return undefined;
    }
    if (p.state === "model_limit" || p.state === "usage_limit") {
      const st = validReport(job); // a finished job whose pane also shows a limit line is done, not a limit failure
      if (st) finishJob(job, st); else failAttempt(job, p.state);
      return undefined;
    }
    if (p.state === "trust_dialog") { // Claude Code's folder-trust dialog, which nobody answers: no 2-minute wait (engine worker trust D4)
      failAttempt(job, "trust_dialog");
      return undefined;
    }
    if (keeping(job)) return undefined; // it waits at its prompt for the answer: no status of it ends or times it
    let cur = job;
    if (p.state === "needs-you") {
      if (cur.needs_you_since === null) {
        const d = detailOf(cur);
        const r = deadlineRows({ ...cur, needs_you_since: t }, { ...d, parked: false }, t + NEEDS_YOU_PARK_S);
        emit("needs_you", { spec: cur.spec, job: cur.id, rows: r.rows, text: `permission prompt in ${cur.window}` });
      }
      return undefined;
    }
    if (cur.needs_you_since !== null) { // answered in the window: the clocks run again, and a park for it ends
      const d = { ...detailOf(cur), parked: false, resumed_at: t };
      cur = { ...cur, needs_you_total: (cur.needs_you_total || 0) + (t - cur.needs_you_since), needs_you_since: null };
      const r = deadlineRows(cur, d, nextDue(cur, d, t));
      const spec = get("specs", cur.spec);
      const wait = inbox.openWaitFor(db, cur.spec);
      if (spec.state === "awaiting_you" && wait && wait.step === `core:needs_you:${cur.id}`) {
        const prev = (lastEvent(spec.id, "awaiting_you") || { detail: {} }).detail.prev_state || "running";
        r.rows.push(["waits", { ...wait, answered_at: t, answer: "worker_busy", note: null }]);
        if (turnFreeFor(spec.id)) r.rows.push(["specs", { ...spec, state: prev, outcome: null, updated_at: t }]); // else `unparked` at its turn
      }
      emit("needs_you_end", { spec: cur.spec, job: cur.id, rows: r.rows });
      cur = get("jobs", cur.id);
    }
    if (p.state !== "ready") return undefined;
    if (detailOf(cur).held) { endHeld(cur, validReport(cur) ? "report" : "ready"); return undefined; }
    // a stop from before an in-place answer, drained after it: the answer's own turn has not ended yet
    if (detailOf(cur).answered && p.updatedAt <= detailOf(cur).answered.at) return undefined;
    if (staleHoldReport(cur, writtenReport(cur))) { // it stopped as the deny reason said: say the answer again
      const d = detailOf(cur);
      fs.rmSync(cur.report, { force: true });
      emit("hold_answer_retold", { spec: cur.spec, job: cur.id, hold: d.answered.hold,
        rows: [["jobs", withDetail(cur, { ...d, answered: { ...d.answered, retold: true } })]], text: `telling again: ${cur.id}` });
      effects.push(() => say(cur.id, d.answered.text, "retold"));
      return undefined;
    }
    const st = validReport(cur);
    if (st) { finishJob(cur, st); return undefined; }
    const d = detailOf(cur);
    if (waitsForTell(d)) return undefined; // it has not heard the last line yet
    if (d.told_at) { failAttempt(cur, "no_report"); return undefined; }
    const nd = { ...d, told_at: t };
    const r = deadlineRows(cur, nd, nextDue(cur, nd, t));
    emit("report_nudge", { spec: cur.spec, job: cur.id, rows: r.rows, text: `no report yet: ${cur.report}` });
    effects.push(() => say(cur.id, `Your report is missing or has no valid json:status block. Write it to ${cur.report}`, "told_at"));
    return undefined;
  }

  function onTimer(row) {
    const t = now();
    if (row.kind === "retry") {
      const job = row.job ? get("jobs", row.job) : null;
      if (!job || job.state !== "backoff") return { drop: "job is not in backoff" };
      emit("retry_due", { spec: job.spec, job: job.id, rows: [["jobs", { ...job, state: "pending" }]] });
      return undefined;
    }
    if (row.kind === "usage_reset") {
      const rows = all("SELECT * FROM jobs WHERE state='backoff'").filter((j) => detailOf(j).wait_usage)
        .map((j) => ["jobs", withDetail({ ...j, state: "pending" }, { ...detailOf(j), wait_usage: false })]);
      const left = pause.active(db, t).filter((p) => p.kind !== "usage_limit"); // the limit is the pause ending here
      emit("usage_resumed", { spec: row.spec, rows, text: pause.resumedText("limit reset", left, t) });
      return undefined;
    }
    if (row.kind === "deadline") {
      const job = row.job ? get("jobs", row.job) : null;
      if (!job || job.state !== "running") return { drop: "job already finished" };
      if (detailOf(job).deadline !== String(row.source_id).split("@")[0]) return { drop: "superseded deadline" };
      evaluate(job, t);
      return undefined;
    }
    if (row.kind === "hold_keep") {
      const job = row.job ? get("jobs", row.job) : null;
      if (!keeping(job) || String(row.source_id).split("@")[0] !== detailOf(job).keep) return { drop: "hold already answered or ended" };
      const hold_id = detailOf(job).held;
      const g = queue.graceOf(db, get("specs", job.spec)); // the turn's own grace (engine-hold-grace-wait) may run on
      const after = g && g.until > t ? `the spec keeps its turn for ${Math.ceil((g.until - t) / 60)} more min` : "the queue moves on";
      emit("hold_grace_expired", { spec: job.spec, job: job.id, hold: hold_id, text: `no answer in ${HOLD_KEEP_TURN_S / 60} min: worker released, ${after}` });
      endHeld(job, "grace_expired");
      return undefined;
    }
    return { drop: `no handler for timer kind ${row.kind}` };
  }

  // ---- the turn across parked specs (spec section 11) ----

  const newestWait = (specId) => db.prepare("SELECT * FROM waits WHERE spec=? ORDER BY asked_at DESC, rowid DESC LIMIT 1").get(specId) || null;
  // Parked specs whose wait is answered and not applied yet, oldest answer first: queue.js, as `engine status` and the
  // desk ask which spec a held answer waits for.
  const heldSpecs = () => queue.held(db);
  // Who is at work and who holds the turn: queue.js, so that `engine status` names the same spec.
  const integrateOnly = (spec) => queue.integrateOnly(db, spec);
  const active = () => queue.active(db);
  // a hold inside its grace holds the turn too, though its spec is parked: the held job's (keptSpec, its worker is still
  // at its prompt) and the parked spec's own (queue.graceOf, inside queue.atTurn)
  const holder = (but) => {
    const s = queue.atTurn(db, but);
    if (s) return s;
    const kept = keptSpec();
    return kept && kept.id !== but ? kept : null;
  };
  // Whether a parked spec may go on now: no other spec holds the turn and no other answered spec is ahead of it. The spec
  // whose turn a hold or a grace keeps goes on whatever answer waits behind it.
  const turnFreeFor = (specId) => (keptSpec() || {}).id === specId
    || (!holder(specId) && (!!queue.graceOf(db, get("specs", specId)) || !heldSpecs().some((h) => h.spec.id !== specId)));
  // The spec at the turn when it is about to give it to an answered park: the oldest held answer, the one the turn
  // goes to, is one it yields to (queue.yields). startQueued takes the turn at the next tick, once no job of that spec
  // runs: no job of its starts meanwhile, or it would keep the turn after all.
  const yielding = () => {
    const s = holder();
    const first = s && heldSpecs()[0];
    return first && queue.yields(db, s, first.wait.answered_at) ? s : null;
  };
  // A queued spec that gave its turn to an answered park and has not had it back: it started once already.
  const yielded = (specId) => (db.prepare("SELECT kind FROM events WHERE spec=? AND kind IN ('spec_added','turn_yielded','turn_returned') ORDER BY seq DESC LIMIT 1")
    .get(specId) || {}).kind === "turn_yielded";
  // A needs-you wait its worker ended while the spec is still parked: the job's end is decided when the spec is unparked.
  function waitsForUnpark(spec) {
    if (spec.state !== "awaiting_you" || inbox.openWaitFor(db, spec.id)) return false;
    const w = newestWait(spec.id);
    return !!w && ENDED_AT_PROMPT.includes(w.answer);
  }

  // The `signal` input: the answer applied. `wait` is the answered row (its answered_at is when the user answered).
  function writeSignal(spec, wait) {
    const asked = (lastEvent(spec.id, "awaiting_you") || { detail: {} }).detail;
    const rows = [["waits", wait]];
    // a denied hold goes on too (spec 13): the spec leaves the park with the signal itself, as an approve does, so a
    // crash before the resume job is created cannot hand the turn to another spec
    const goesOn = wait.answer === "approve" || (wait.answer === "deny" && String(wait.step).startsWith("core:hold:"));
    if (goesOn) {
      const next = { ...spec, state: asked.prev_state || "running", outcome: null, updated_at: now() };
      // a policy approval stamps the policy the question named, in this event: no later tick asks the same question again
      if (wait.step === "core:policy" && wait.answer === "approve" && asked.stored && asked.stored.policy_version !== undefined) {
        next.policy_version = asked.stored.policy_version;
        next.policy_hash = asked.stored.policy_hash;
      }
      rows.push(["specs", next]);
    }
    emit("signal", { spec: spec.id, rows, answer: wait.answer, note: wait.note, step: wait.step, question: wait.question, wait: wait.id, kind: wait.kind,
      recommendation: parse(wait.recommendation), stored: asked.stored, short_question: asked.short_question, answered_at: wait.answered_at,
      text: `${wait.answer}: ${wait.question}` });
  }

  function onSignal(row) {
    const t = now();
    const spec = row.spec ? get("specs", row.spec) : null;
    const p = parse(row.payload) || {};
    // a row of an older CLI names no wait: it answers an open one only, and replaces no held answer
    const wait = !spec ? null : p.wait ? inbox.answerableWait(db, spec.id) : inbox.openWaitFor(db, spec.id);
    if (!spec || spec.state !== "awaiting_you" || !wait) return { drop: "spec is not waiting" };
    if (queue.dropPending(db, spec.id)) return { drop: "spec is being dropped" }; // a signal queued before the drop
    if (p.wait && p.wait !== wait.id) return { drop: "wait changed" };
    if (!String(wait.options || "approve|deny|fail").split("|").includes(p.answer)) return { drop: `unknown answer ${p.answer}` };
    const answered = { ...wait, answered_at: t, answer: p.answer, note: p.note === undefined ? null : p.note };
    if (wait.step === "core:plan") { planAnswer(spec, answered); return undefined; }
    if (integrateOnly(spec) || turnFreeFor(spec.id)) { writeSignal(spec, answered); return undefined; }
    // another spec holds the turn: the answer is stored on the wait at once and applied when the turn is free; until
    // then a later answer replaces it. With no spec at work, the answered spec ahead of this one goes first.
    // The line names what the answer waits for and nothing else (the desk's card reads it): a spec at the turn that
    // yields (queue.yields) is not waited for, only the job it still runs and a pause, which holds the turn where it
    // is (startQueued); with neither, the answer is applied next. The turn goes to the oldest held answer: this one
    // (given now) when no other spec's is held.
    const at = holder(spec.id);
    const others = heldSpecs().filter((h) => h.spec.id !== spec.id);
    const keeps = at && !queue.yields(db, at, others.length ? others[0].wait.answered_at : t);
    const ahead = keeps ? at : (others[0] || {}).spec;
    const job = ahead ? null : queue.runningJob(db, at.id);
    const jobText = job ? `${at.id}'s ${label(job)} job` : "";
    const after = ahead ? `resumes after ${ahead.id}`
      : pausedNow() ? `resumes after the pause${job ? ` and ${jobText}` : ""}`
        : job ? `resumes after ${jobText}` : "resumes next";
    const replaces = wait.answered_at === null ? "" : ` (replaces ${wait.answer})`;
    emit("answer_held", { spec: spec.id, rows: [["waits", answered]], answer: answered.answer, note: answered.note, wait: wait.id,
      text: `[Engine] answered: ${spec.id}: ${answered.answer}; ${after}${replaces}` });
    return undefined;
  }

  // ---- the queue's rows (spec section 6) ----

  const specRow = (s) => {
    const t = now();
    const row = { position: 0, runner: "engine", integration: "keep", push: 0, batch: null, state: "queued", outcome: null, worktree: repo,
      branch: null, strategy: "spec-driven", backend: "claude-tmux", policy_version: null, policy_hash: null, base: null,
      created_at: t, updated_at: t, ...s };
    // a cap from engine.json is stored now; with none, it stays null until spec_started sets it from the plan's size
    const fromFile = (k) => (config.budget_keys || []).includes(k);
    if (row.budget_attempts === undefined || row.budget_attempts === null) row.budget_attempts = fromFile("attempts") ? config.budget.attempts : null;
    if (row.budget_tokens === undefined || row.budget_tokens === null) row.budget_tokens = fromFile("tokens") ? config.budget.tokens : null;
    row.spent_attempts = row.spent_attempts || 0;
    row.spent_tokens = row.spent_tokens || 0;
    return row;
  };

  // What the thread code needs of the core, with the desk on or off.
  const tctx = () => dctx || { db, now, emit, atomic, effects, project, caps };

  // A drained `enqueue` row becomes the spec, at the end of the queue. A spec the enqueue already found the engine
  // cannot run arrives as lead-run with the reason.
  function onEnqueue(row) {
    const p = parse(row.payload) || {};
    // a thread's spec (S3 b threads): the thread hears why a row was dropped, and is not parked for it
    const refuse = (why) => {
      if (p.thread && threads.threadOf(db, p.thread)) threads.said(tctx(), p.thread, `The spec was not queued: ${why}.`);
      return { drop: why };
    };
    if (!row.spec) return refuse("no spec");
    if (get("specs", row.spec)) return refuse("spec already added");
    // a row of an earlier queue whose `engine start` failed (the lead ran that queue itself): the newest enqueue row names the live batch.
    // Each thinker makes its own batch, so a row with a thread is neither judged nor the one that names it (planner's call 7).
    const newest = db.prepare("SELECT payload FROM inbox WHERE kind='enqueue' AND json_extract(payload, '$.thread') IS NULL ORDER BY id DESC LIMIT 1").get();
    const live = newest ? (parse(newest.payload) || {}).batch : undefined;
    if (!p.thread && live !== undefined && p.batch !== live) return { drop: "stale batch" };
    const or = (v) => (v === undefined ? null : v);
    const runner = p.runner === "lead" ? "lead" : "engine";
    const spec = specRow({ id: row.spec, position: db.prepare("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM specs").get().p, runner,
      integration: p.integration || "keep", push: p.push ? 1 : 0, batch: or(p.batch), gate: or(p.gate), worktree: or(p.worktree), branch: or(p.branch),
      plan: or(p.plan), backend: opts.backendKind || "claude-tmux", budget_attempts: or(p.budget_attempts), budget_tokens: or(p.budget_tokens),
      thread: or(p.thread) });
    emit("spec_added", { spec: spec.id, rows: [["specs", spec]], runner, queued: true, text: spec.id });
    if (p.reason) emit("handed_to_lead", { spec: spec.id, reason: p.reason, text: p.reason });
    if (p.thread) threads.specQueued(tctx(), p.thread, spec.id, p.reason);
    return undefined;
  }

  // `engine done`: the lead finished its spec. The lead recorded its own metrics and ledger; the engine only ends the turn.
  function onDone(row) {
    const spec = row.spec ? get("specs", row.spec) : null;
    if (!spec || spec.runner !== "lead" || spec.state !== "running") return { drop: "no lead turn open" };
    const p = parse(row.payload) || {};
    const outcome = String(p.outcome);
    const branch = p.branch ? { branch: String(p.branch) } : {}; // `engine done --branch`: the spec's own branch; without it the enqueued one stays
    emit(realIntegrate.isFailure(outcome) ? "fail_spec" : "spec_done", { spec: spec.id, rows: [["specs", { ...spec, state: "done", outcome, ...branch, updated_at: now() }]],
      outcome, by: "lead", text: outcome });
    return undefined;
  }

  // `engine stop` (Task 6): a row older than this start was written for an earlier engine; one that finds a spec at work
  // is dropped (the command refuses it up front, but a spec may have become active since). Accepted, it makes the loop
  // end with finish({ force: true }).
  function onStop(row) {
    if (row.received_at < startedAt) return { drop: "stale stop" };
    if (queue.stopRefusal(db)) return { drop: "not idle" };
    stopAsked = true;
    return undefined;
  }

  // `engine drop`: the user closes a spec that runs no job. The wait it is parked on, open or answered, is answered
  // `dropped` and that answer is never applied (heldSpecs, onSignal and startQueued leave a spec with a pending drop alone;
  // skipEnded stops an input not pumped yet). A revert that waits for the main lock is not cancelled: it ends the spec.
  // An open question of the spec's on-demand lead (`lead:<ask>`) is moot and closed too: nobody is left to hear its
  // answer. A lead at work on the spec only learns of the drop from a lead line, as with the desk's skip.
  // A queued spec and a lead-run spec end here. An engine-run spec that is parked has started: its end is finalized, after
  // the revert of a red merge, and neither can run inside the drain's transaction. The drain accepts that drop, and pump
  // answers `drop_accepted` with the one command that ends the spec (engine git safety).
  function onDrop(row) {
    const why = queue.dropRefusal(db, row.spec) || (reverting.has(row.spec) ? "the revert of its red merge is waiting" : null);
    if (why) { // `engine drop` has returned already: the feed and `engine status` say it was refused
      emit("drop_refused", { spec: row.spec, why, text: `drop of ${row.spec} refused: ${why}` });
      return { drop: why };
    }
    const spec = get("specs", row.spec);
    const t = now();
    const outcome = String((parse(row.payload) || {}).outcome);
    const answered = []; // the questions the drop closes, written with its event
    const wait = newestWait(spec.id);
    if (wait && (spec.state === "awaiting_you" || wait.answered_at === null)) {
      answered.push(["waits", { ...wait, answered_at: t, answer: "dropped", note: null }]);
    }
    for (const w of all("SELECT w.* FROM waits w JOIN lead_asks a ON w.spec='lead:' || a.id WHERE a.spec=? AND w.answered_at IS NULL", spec.id)) {
      answered.push(["waits", { ...w, answered_at: t, answer: "dropped", note: null }]);
    }
    // a spec that waits for its plan, or was set aside for it, never started: nothing to finalize, it ends here
    const unplanned = threads.unplanned(spec);
    if (spec.runner !== "lead" && spec.state === "awaiting_you" && !unplanned) {
      emit("drop_accepted", { spec: spec.id, rows: answered, outcome, by: "user", text: outcome });
      return undefined;
    }
    emit("spec_dropped", { spec: spec.id, rows: [["specs", { ...spec, state: "done", outcome, updated_at: t }], ...answered], outcome, by: "user", text: outcome });
    if (spec.runner !== "lead") effects.push(() => recordMetrics(spec, outcome, `metrics_record:${spec.id}`)); // after the drain commits: the step has its own transaction
    // a lead at work on it (its own spec, or the plan it was asked for) is told to stop
    if (((spec.runner === "lead" && spec.state === "running") || spec.state === "planning") && stopLineDue(db, spec.id)) {
      emit("desk", { step: "drop", spec: spec.id, lead_line: stopLine(`[Engine] drop: ${spec.id} was dropped by the user (${outcome}).`) });
    }
    if (unplanned) {
      leadGone.delete(spec.id);
      threads.planStopped(tctx(), spec, outcome);
    }
    return undefined;
  }

  // `engine set-integration`: the user changes a queued spec's integration and push. The command refused a spec that
  // had started; one may have started since, and its integrate step may already use the old value: refused here too.
  // The event carries the spec row, so `engine rebuild` replays the change.
  function onSetIntegration(row) {
    const why = queue.setIntegrationRefusal(db, row.spec);
    if (why) {
      emit("set_integration_refused", { spec: row.spec, why, text: `set-integration of ${row.spec} refused: ${why}` });
      return { drop: why };
    }
    const spec = get("specs", row.spec);
    const p = parse(row.payload) || {};
    const push = p.push ? 1 : 0;
    emit("integration_set", { spec: spec.id, rows: [["specs", { ...spec, integration: p.integration, push, updated_at: now() }]],
      integration: p.integration, push, text: `${p.integration}${push ? " with push" : ""}` });
    return undefined;
  }

  // A drained `approval` row (spec 13): the hook denied a stop-class call of a running job. The job is marked held and
  // the spec parks with the exact call; what the answer needs (the job and the call) is stored with the park.
  function onHold(row) {
    const p = parse(row.payload) || {};
    const nn = (v) => (v === undefined ? null : v);
    // the realpath the hook resolved for a write tool's target; a Bash call has none (its pass is the exact call)
    const filePath = (x) => (x.tool === "Bash" || typeof x.path !== "string" ? null : x.path);
    const id = p.hold_id || row.source_id;
    const job = row.job ? get("jobs", row.job) : null;
    const spec = job ? get("specs", job.spec) : row.spec ? get("specs", row.spec) : null;
    if (spec && spec.state === "done") return { drop: "spec done" };
    if (!job || !spec || job.state !== "running") return { drop: "job not running" };
    const question = hold.question(p.tool, p.input);
    const d = detailOf(job);
    // A7: one open question per spec, and one hold per job (its worker was told to stop after the first)
    const why = d.held ? "job already held" : spec.state === "awaiting_you" || inbox.openWaitFor(db, spec.id) ? "spec already waiting" : null;
    if (why) {
      // the dropped call is recorded with the park it was dropped behind: a file call on the approved (rule, path) is
      // covered by that park's pass; any other is held and asked on its own when the resumed worker makes it again
      emit("hold_skipped", { spec: spec.id, job: job.id, hold: id, behind: d.held || null, reason: why, question, tool: p.tool, rule: nn(p.rule),
        path: filePath(p), call_hash: nn(p.call_hash), text: `${why}: ${question}` });
      return { drop: why };
    }
    emit("held", { spec: spec.id, job: job.id, rows: [["jobs", withDetail({ ...job, session_id: p.session_id || job.session_id }, { ...d, held: id })]],
      hold: id, tool: p.tool, rule: p.rule, path: filePath(p), call_hash: p.call_hash, text: question });
    const parked = park(spec, question, `core:hold:${id}`, { kind: "stop_class", options: "approve|deny|fail", job: job.id, hold: id,
      stored: { job: job.id, tool: p.tool, input: p.input === undefined ? null : p.input, call_hash: p.call_hash, rule: nn(p.rule), path: filePath(p) } });
    if (!parked) return undefined;
    // the park is out (card, lead line); the turn stays with this spec for the grace. No deadline while it waits.
    const t = now();
    const cur = get("jobs", job.id);
    const keep = `keep:${id}`;
    const until = t + HOLD_KEEP_TURN_S;
    const g = queue.graceOf(db, get("specs", spec.id));
    const wait = Math.round((Math.max(until, g ? g.until : 0) - t) / 60); // the two timers stack: the queue waits for the later
    emit("hold_kept_turn", { spec: spec.id, job: job.id, hold: id, until, text: `keeping the worker ${HOLD_KEEP_TURN_S / 60} min; the queue waits up to ${wait} min`,
      rows: [["jobs", withDetail(cur, { ...detailOf(cur), keep, held_at: t, deadline: undefined })], ...cancelTimers(job.id),
        ["timers", { id: keep, spec: spec.id, job: job.id, kind: "hold_keep", due_at: until, payload: null, fired_at: null }]] });
    return undefined;
  }

  function handler(row) {
    if (produced) throw STOP; // one undecided input at a time: pump before the next row
    if (row.source === "approval") return onHold(row);
    if (row.source === "schedule") return schedule.handleRow(db, row, { project, tmuxArgs: opts.tmuxArgs, now: now() });
    if (row.source === "worker") return onWorker(row);
    if (row.source === "timer") return onTimer(row);
    if (row.source === "button" || row.source === "lead" || row.source === "bridge"
      || (row.source === "user" && (row.kind === "message" || row.kind === "thread_message" || row.kind === "thread_refresh"))) {
      if (deskOn && wctx && watchWaits.deskRow(dctx, row)) return undefined; // a watchdog question's card: its tap, or its option word
      return deskOn ? desk.handle(dctx, row) : { drop: process.env.TC_DESK === "0" ? "desk off (TC_DESK=0)" : "desk off (no home channel)" };
    }
    if (row.source === "user") {
      if (row.kind === "signal") return onSignal(row);
      if (row.kind === "enqueue") return onEnqueue(row);
      if (row.kind === "done") return onDone(row);
      if (row.kind === "drop") return onDrop(row);
      if (row.kind === "plan_ready") return onPlanReady(row);
      if (row.kind === "set_integration") return onSetIntegration(row);
      if (row.kind === "stop") return onStop(row);
      if (row.kind === "pause") { pause.pauseNow(emit, db, now(), Number((parse(row.payload) || {}).until) || null); return undefined; }
      if (row.kind === "resume") { pause.resumeNow(emit, db, now()); return undefined; }
      if (row.kind === "threshold") {
        const { at, window } = parse(row.payload) || {};
        if (!(at === "off" || (Number.isInteger(at) && at >= 1 && at <= 100)) || !Object.hasOwn(pause.LIMITS, window)) return { drop: "bad threshold row" };
        pause.setThreshold(emit, now(), window, at);
        return undefined;
      }
      return { drop: `unknown user row kind ${row.kind}` };
    }
    return { drop: `no handler for source ${row.source}` };
  }

  async function drainAll() {
    for (;;) {
      let more = false;
      produced = false;
      inTx = true;
      try { inbox.drain(db, handler, now()); } catch (e) { if (e !== STOP) throw e; more = true; } finally { inTx = false; }
      for (const f of effects.splice(0)) await f();
      await pumpAll();
      if (!more) return;
    }
  }

  // ---- stale waits (queue-fixes D14) ----

  // <project>.stale.json, what the tasks window shows red. Best effort: a failed write is tried again next tick.
  function writeStale(listed) {
    const text = `${JSON.stringify(listed)}\n`;
    if (text === staleWritten) return;
    const file = path.join(paths.engineDir(), `${project}.stale.json`);
    const tmp = `${file}.tmp`;
    try {
      fs.writeFileSync(tmp, text);
      fs.renameSync(tmp, file);
      staleWritten = text;
    } catch (_) {
      try { fs.rmSync(tmp, { force: true }); } catch (__) { /* nothing to clean */ }
    }
  }

  // Posts every spec, engine-run or lead-run, that has waited for the user for STALE_S since the question, then every
  // STALE_REPEAT_S. The wait row keeps the last post's time, so a restart posts nothing twice. An answered wait (a held
  // answer, waiting for its turn) is settled: the user has spoken, so it gets no post and no stale.json entry (spec §7).
  // An open wait whose spec a forced end failed (failParked: only it gives a parked spec an outcome) is over: the
  // morning report lists it.
  function staleWaits() {
    const t = now();
    const listed = {};
    for (const spec of all("SELECT * FROM specs WHERE state='awaiting_you' ORDER BY position, created_at")) {
      const wait = inbox.answerableWait(db, spec.id);
      if (!wait || wait.answered_at !== null || spec.outcome !== null) continue;
      const since = wait.asked_at;
      if (t - since < STALE_S) continue;
      const min = Math.floor((t - since) / 60);
      listed[spec.id] = { since, min };
      if (wait.alerted_at !== null && t - wait.alerted_at < STALE_REPEAT_S) continue;
      const text = `[Engine] still awaiting you (${min} min): ${spec.id}: ${wait.question}`.replace(/\s+/g, " ").trim();
      emit("stale_wait", { spec: spec.id, rows: [["waits", { ...wait, alerted_at: t }]], age_min: min, question: wait.question, text });
    }
    writeStale(listed);
  }

  // ---- commands ----

  function stateFor(spec, upto) {
    const evs = all("SELECT * FROM events WHERE spec=? AND seq<=? ORDER BY seq", spec.id, upto)
      .filter((e) => INPUTS.includes(e.kind)).map((e) => ({ ...e, detail: parse(e.detail) || {} }));
    return { spec, tasks: plan(spec).tasks, jobs: all("SELECT * FROM jobs WHERE spec=? ORDER BY rowid", spec.id), events: evs, retry: retryTable() };
  }
  const done = (outcome) => ({ type: "set_state", state: "done", outcome });
  const dropped = (outcome) => ({ ...done(outcome), dropped: true }); // the end of an accepted drop

  // What the core itself does with an answer to one of its own parks (step `core:<what>:<rest>`).
  function coreSignal(d) {
    const [, what, ...rest] = String(d.step).split(":");
    const id = rest.join(":");
    if (what === "hold" && d.answer !== "fail") { // approve: the pass, then the resume; deny: the resume with the note
      const h = d.stored || {};
      const resume = { type: "hold_resume", hold: id, job: h.job, answer: d.answer, note: d.note };
      return d.answer === "approve" ? [{ type: "hold_pass", hold: id, ...h }, resume] : [resume];
    }
    if (what === "trust") { // approve|fail: trust the folder and start the job again, or end the spec
      const s = d.stored || {};
      return d.answer === "approve" ? [{ type: "trust_retry", job: s.job || id, dir: s.dir, root: s.root }] : [done(`failed — folder not trusted: ${s.root}`)];
    }
    if (what === "revert") { // approve|fail: the spec ends as it was ending (a drop as a drop), its revert asked again first; or it ends with the red merge left
      const s = d.stored || {};
      return d.answer === "approve" ? [s.dropped ? dropped(s.outcome) : done(s.outcome)]
        : [{ ...done(`failed — the revert of ${short(s.merge)} was refused; the red merge is still on main`), revert: false }];
    }
    if (d.answer !== "approve") {
      if (what === "policy") return [done("failed — policy changed")];
      return [done(d.answer === "deny" ? `denied: ${d.short_question || d.question}` : `failed — ${d.note === null || d.note === undefined ? "" : d.note}`)];
    }
    if (what === "gate" && d.stored) return [{ ...d.stored, gate_ok: true }];
    if (what === "refused" && d.stored) return [{ ...d.stored, refusal: undefined }];
    if (what === "policy") return [{ type: "restamp", stored: d.stored }];
    if (what === "step") return [{ type: "step_retry", key: id }];
    if (what === "exhausted") return [{ type: "retry_job", job: id }];
    if (what === "needs_you") return [{ type: "needs_you_again", job: id }];
    if (what === "budget") return id === "cap" ? [{ type: "extend_budget" }] : []; // an unknown cost: tokens stay null, the spec goes on
    return []; // integrate: its steps row is still at intent, so it runs again
  }

  // The strategy's commands for an input, plus the core's own: ledger lines, user gates, exhausted retry policies.
  function expand(spec, ev, cmds) {
    const d = ev.detail;
    const p = plan(spec);
    const out = [];
    if (ev.kind === "signal") {
      out.push({ type: "record_ruling", by: "user", cost_if_wrong: "the user's own call",
        text: `${d.answer}${d.note ? ` (${d.note})` : ""}: ${d.question}`,
        kind: d.kind, recommended: d.recommendation ? d.recommendation.option : null, answer: d.answer, answered_at: d.answered_at,
        followed: !!d.recommendation && d.answer === d.recommendation.option }, { type: "metrics_ask", wait: d.wait });
      if (String(d.step).startsWith("core:")) return out.concat(coreSignal(d));
    }
    if (ev.kind === "check_result" && d.ok) out.push({ type: "ledger", kind: "green_check", task: d.task, sha: short(d.sha), rc: 0 });
    if (ev.kind === "job_done" && d.kind === "self_apply") { // its Verify ran inside the self-apply: a green one is the task's green check
      if (d.applied === true) out.push({ type: "ledger", kind: "self_applied", task: d.task, sha: short(d.sha) }, { type: "ledger", kind: "green_check", task: d.task, sha: short(d.sha), rc: 0 });
      else out.push({ type: "ledger", kind: "self_apply_failed", task: d.task, stage: d.stage, reason: d.reason });
    }
    const job = ev.job ? get("jobs", ev.job) : null;
    if (ev.kind === "job_done" && job && job.kind === "review") {
      const tasks = detailOf(job).tasks || [job.task];
      const blocking = ((d.status || {}).findings || []).filter((f) => BLOCKING.includes(f.severity));
      for (const n of tasks) {
        const mine = blocking.filter((f) => f.task === n || (!tasks.includes(f.task) && n === tasks[0]));
        out.push({ type: "ledger", kind: "review", task: n, findings: mine.length, text: mine.length ? mine[0].text : undefined });
        if (!mine.length) {
          const first = db.prepare("SELECT base FROM jobs WHERE spec=? AND kind IN ('self_apply','implement') AND task=? ORDER BY rowid LIMIT 1").get(spec.id, n);
          out.push({ type: "ledger", kind: "task_complete", task: n, first: short(first && first.base), last: short(job.head) });
        }
      }
    }
    cmds.forEach((c, i) => {
      const prev = cmds[i - 1];
      const next = cmds[i + 1];
      if (c.type === "start_job" && c.kind === "implement" && (p.byN.get(c.task) || {}).gate) {
        out.push({ type: "park", question: `user gate: task ${c.task} ${p.byN.get(c.task).subject}`, step: `core:gate:${c.task}`, stored: c, kind: "user_gate" });
      } else if (c.type === "ledger" && c.kind === "review_skipped") {
        const first = db.prepare("SELECT base FROM jobs WHERE spec=? AND kind IN ('self_apply','implement') AND task=? ORDER BY rowid LIMIT 1").get(spec.id, c.task);
        out.push(c, { type: "ledger", kind: "task_complete", task: c.task, first: short(first && first.base), last: short(d.sha), review: "skipped" });
      } else if (c.type === "start_job" && c.kind === "fix" && c.round) {
        out.push({ type: "ledger", kind: "fix_round", task: c.task, round: c.round }, c);
      } else if (c.type === "start_job" && c.kind === "fix_wave") {
        out.push({ type: "ledger", kind: "fix_wave" }, c);
      } else if (c.type === "log" && c.kind === "refused" && next && next.type === "escalate") {
        out.push({ ...c, job: next.job, case: next.case });
      } else if (c.type === "escalate" && prev && prev.type === "log" && prev.kind === "refused") {
        out.push({ ...c, refusal: prev.text });
      } else {
        out.push(c);
      }
    });
    if (ev.kind === "job_failed" && d.exhausted && job) {
      const what = `${label(job)} failed: ${d.reason}`;
      const rec = policy.SITE_RECS.exhausted;
      if (d.on_exhausted === "park") out.push({ type: "park", ...caseAsk(spec.id, detailOf(job).case, what, rec), step: `core:exhausted:${job.id}`, kind: "architect_park", recommendation: rec });
      if (d.on_exhausted === "fail_spec") out.push(done(`failed — ${label(job)}: ${d.reason}`));
    }
    if (ev.kind === "job_failed" && d.reason === "trust_dialog" && job) {
      out.push({ type: "park", question: trust.question(d.root, d.dir, d.hooks), step: `core:trust:${job.id}`, kind: "trust", options: "approve|fail",
        recommendation: policy.SITE_RECS.trust, stored: { job: job.id, dir: d.dir, root: d.root } });
    }
    // 8b: a finished job whose cost cannot be measured parks the spec (only a finished job; a failed attempt is a lower bound)
    if ((ev.kind === "job_done" || ev.kind === "architect_decision") && d.tokens_missing && !out.some((c) => c.type === "set_state" && c.state === "done")) {
      const id = ev.kind === "job_done" ? ev.job : d.architect_job;
      out.push({ type: "park", question: `cost unknown for job ${id}`, step: `core:budget:unknown:${id}`, kind: "budget", recommendation: policy.SITE_RECS.cost_unknown });
    }
    return out;
  }

  // ---- the revert park (engine git safety) ----

  // The revert of the spec's red merge. Never a throw: a revert that throws is the revert park too.
  async function tryRevert(spec) {
    try { return (await revertFn(spec)) || {}; } catch (e) {
      return { outcome: "parked", question: `revert of ${spec.id}'s merge not done: ${String((e && e.message) || e)}` };
    }
  }
  // Parks the spec on `core:revert` (approve|fail). `stored` is what its end needs: the outcome it was ending with and the
  // merge. Nothing but rows and this event keeps it, so a restarted engine finds the same park and tries no revert until
  // the answer. One open question per spec: one still open (the architect's, when a desk skip ends the spec) is closed in
  // the same transaction, because the spec's end is decided and only the revert is left.
  function parkRevert(spec, r, stored, tag) {
    atomic(() => {
      const open = inbox.openWaitFor(db, spec.id);
      if (open) {
        emit("wait_closed", { spec: spec.id, rows: [["waits", { ...open, answered_at: now(), answer: "closed", note: "the revert of its red merge is refused" }]],
          wait: open.id, text: `closed: ${open.question}` });
      }
      park(get("specs", spec.id), r.question || `revert of ${spec.id}'s merge not done`, "core:revert", { kind: "stop_class",
        recommendation: r.recommendation || policy.SITE_RECS.revert_blocked, options: r.options || "approve|fail", stored, ...tag });
    });
  }
  // The merge a drop reverts: the spec's newest integrate result is red after its merge, that merge's step is done and no
  // revert of it is. -> the merge commit, or null when no merge of the spec is left on main.
  function redMerge(specId) {
    const merged = lastEvent(specId, "integrated");
    if (!merged || merged.detail.outcome !== "tests_red") return null;
    const step = db.prepare("SELECT result FROM steps WHERE spec=? AND kind='merge' AND state='done' ORDER BY created_at DESC LIMIT 1").get(specId);
    const sha = step ? (parse(step.result) || {}).merge || merged.detail.merge : null;
    if (!sha) return null;
    return (get("steps", `revert:${sha}`) || {}).state === "done" ? null : sha;
  }
  // The spec's end is decided and waits on the revert park: an input that comes meanwhile (the end of a job that was at
  // work when a desk skip ended the spec) applies no command. The answer's signal is the next input that does.
  const revertParked = (specId) => (inbox.openWaitFor(db, specId) || {}).step === "core:revert";

  // Applies one command. Returns false when it cannot be applied yet and has written no event: a later tick tries again.
  async function apply(spec, c, tag) {
    const t = now();
    const base = { spec: spec.id, ...tag };
    if (c.type === "start_job") {
      const job = newJob(spec, c, { try: 1, findings: c.findings, resume_of: c.resume_of, bounce: c.bounce, round: c.round, tasks: c.tasks,
        mode: c.mode, logs: c.logs, url: c.url, checks: c.checks, patch_failed: c.patch_failed }); // checks and before: a ci_fix job's; patch_failed: why the self-apply before an implement job failed
      emit("job_created", { ...base, job: job.id, rows: [["jobs", job]], task: c.task, tier: job.tier });
    } else if (c.type === "run_check") {
      const stale = c.check === "stale";
      const row = { key: `${stale ? "stale" : "check"}:${spec.id}:${stale ? "" : c.task}:${tag.cause}`, spec: spec.id, kind: stale ? "stale_check" : "check",
        state: "intent", result: JSON.stringify({ task: c.task === undefined ? null : c.task }), created_at: t, updated_at: t };
      emit("check_requested", { ...base, rows: [["steps", row]], task: c.task, check: stale ? "stale" : "verify" });
    } else if (c.type === "request_integrate") {
      const row = { key: `integrate:${spec.id}:${tag.cause}`, spec: spec.id, kind: "integrate", state: "intent", result: "{}", created_at: t, updated_at: t };
      emit("integrate_requested", { ...base, rows: [["steps", row]] });
    } else if (c.type === "park") {
      const extra = { options: c.options, stored: c.stored, short_question: c.short_question, kind: c.kind, recommendation: c.recommendation || policy.SITE_RECS[c.site], ...tag };
      if (!park(spec, c.question, c.step, extra)) emit("park_skipped", { ...base, question: c.question, step: c.step });
    } else if (c.type === "escalate") {
      applyEscalate(spec, c, base);
    } else if (c.type === "record_ruling") {
      emit("ruling", { ...base, text: c.text, cost_if_wrong: c.cost_if_wrong, by: c.by,
        ...(c.by === "user" ? { kind: c.kind, recommended: c.recommended, answer: c.answer, followed: c.followed, answered_at: c.answered_at } : {}) });
    } else if (c.type === "metrics_ask") {
      metricsAsk(spec, c, base);
    } else if (c.type === "set_state" && c.state === "done") {
      const merged = lastEvent(spec.id, "integrated");
      // section 4: a spec that fails after tests red after its merge reverts that merge, under the main lock. A revert
      // that is refused parks the spec instead of ending it (engine git safety): the park's event stands for this
      // command, and the answer's signal ends the spec (coreSignal). `revert: false` is that answer's `fail`.
      // A drop reverts whatever its outcome says, while the red merge is on main; its park stores that it is a drop.
      const red = c.dropped ? redMerge(spec.id) !== null
        : c.revert !== false && !!merged && merged.detail.outcome === "tests_red" && realIntegrate.isFailure(c.outcome);
      if (red) {
        const r = await tryRevert(spec);
        if (r.outcome === "waiting") { reverting.add(spec.id); return false; }
        reverting.delete(spec.id);
        if (r.outcome === "parked") {
          parkRevert(spec, r, { outcome: c.outcome, merge: r.merge || merged.detail.merge, ...(c.dropped ? { dropped: true } : {}) }, tag);
          return undefined;
        }
      }
      // the lead-only tasks of a spec that ends well go to the lead (read before finalize, which may remove the worktree)
      const lead = c.dropped || realIntegrate.isFailure(c.outcome) ? [] : leadTasks(spec);
      // every terminal outcome, failed and denied included, gets its ledger archive and metrics record. This runs before
      // the event commits; finalize's steps are keyed per spec, so a replay after a crash runs none of them twice.
      // A dropped spec's ledger stays on its branch and its worktree stays, whatever its outcome says (`dropped`).
      if (c.dropped) await finalizeFn(spec, c.outcome, { dropped: true }); else await finalizeFn(spec, c.outcome);
      if (spec.runner !== "lead") recordMetrics(spec, c.outcome, `metrics_record:${spec.id}`);
      const rows = [["specs", { ...spec, state: "done", outcome: c.outcome === undefined ? null : c.outcome, updated_at: t }]];
      const wait = inbox.openWaitFor(db, spec.id);
      if (wait) rows.push(["waits", { ...wait, answered_at: t, answer: "closed", note: "the spec ended" }]);
      // one transaction: a kill can neither end the spec without the hand-over nor hand over twice
      atomic(() => {
        if (c.dropped) emit("spec_dropped", { ...base, rows, outcome: c.outcome, by: "user", text: String(c.outcome) });
        else emit(realIntegrate.isFailure(c.outcome) ? "fail_spec" : "spec_done", { ...base, rows, outcome: c.outcome, text: String(c.outcome) });
        // no `cause`: pump counts the events that carry it as applied commands
        if (lead.length) {
          emit("lead_tasks", { spec: spec.id, tasks: lead.map((x) => ({ n: x.n, subject: x.subject })),
            text: `[Engine] lead tasks: ${spec.id}: ${lead.map((x) => `Task ${x.n}`).join(", ")}` });
        }
      });
    } else if (c.type === "set_state") {
      emit("spec_state", { ...base, rows: [["specs", { ...spec, state: c.state, updated_at: t }]], state: c.state });
    } else if (c.type === "log") {
      const kind = c.kind === "deferred" ? "minor" : c.kind === "refused" ? "refused" : "log";
      emit(kind, { ...base, text: c.text, task: c.task, log_kind: c.kind, case: c.case, target: c.job });
    } else if (c.type === "ledger") {
      const { type, kind, ...fields } = c;
      emit(kind, { ...base, ...fields });
    } else if (c.type === "restamp") {
      // a park that named its policy was stamped by the signal itself; an older park (no stored) stamps the current one
      const stamp = !c.stored && (spec.policy_version !== policy.POLICY_VERSION || spec.policy_hash !== hash);
      const rows = [...(stamp ? [["specs", { ...spec, policy_version: policy.POLICY_VERSION, policy_hash: hash, updated_at: t }]] : []), ...retryRows()];
      emit("policy_restamped", { ...base, rows });
    } else if (c.type === "step_retry") {
      const s = get("steps", c.key);
      emit("step_reset", { ...base, rows: s ? [["steps", { ...s, state: "failed", updated_at: t }]] : [], key: c.key });
    } else if (c.type === "retry_job") {
      const old = get("jobs", c.job);
      const job = newJob(spec, { kind: old.kind, task: old.task === null ? undefined : old.task, tier: old.tier, model: old.model },
        { ...detailOf(old), try: 1, untold: undefined, deadline: undefined, dl: undefined, nudged_at: undefined, told_at: undefined, reserved: undefined });
      emit("job_created", { ...base, job: job.id, rows: [["jobs", job]], task: old.task === null ? undefined : old.task, tier: job.tier, retry_of: old.id });
    } else if (c.type === "extend_budget") {
      const cur = get("specs", spec.id);
      const caps = capsOf(cur);
      const hit = reachedOf(cur);
      const next = { attempts: hit.attempts ? Math.ceil(caps.attempts * 1.5) : caps.attempts, tokens: hit.tokens ? Math.ceil(caps.tokens * 1.5) : caps.tokens };
      emit("budget_extended", { ...base, rows: [["specs", { ...cur, budget_attempts: next.attempts, budget_tokens: next.tokens, updated_at: t }]],
        attempts: next.attempts, tokens: next.tokens, text: `budget extended: attempts ${next.attempts}, tokens ${next.tokens}` });
    } else if (c.type === "hold_pass") {
      // the pass (spec 13), good for PASS_S from now, its creation: an answer that waited for the turn loses none of it.
      // A file pass (tool not Bash, path set) is found by hold.js by spec, rule and path and stays usable until it
      // expires; a Bash pass by spec and call hash, and hold.js sets used_at and allows the call once.
      const file = c.tool !== "Bash" && typeof c.path === "string";
      const row = { hold_id: c.hold, spec: spec.id, job: c.job === undefined ? null : c.job, call_hash: c.call_hash === undefined ? null : c.call_hash,
        tool: c.tool === undefined ? null : c.tool, input: JSON.stringify(c.input === undefined ? null : c.input), created_at: t,
        expires_at: t + PASS_S, used_at: null, rule: c.rule === undefined ? null : c.rule, path: file ? c.path : null };
      emit("hold_pass", { ...base, job: row.job, rows: [["holds", row]], hold: c.hold, expires_at: row.expires_at, text: `approval ${c.hold} granted` });
    } else if (c.type === "hold_resume") {
      // the job that goes on after a hold: the held job's kind, task, tier and model. dispatch() resumes the held
      // session with resume_text, or starts a fresh worker whose brief carries the held call and the answer.
      const old = c.job ? get("jobs", c.job) : null;
      if (!old) {
        emit("hold_resume_skipped", { ...base, hold: c.hold, text: `no held job for approval ${c.hold}` });
      } else {
        const inPlace = keeping(old) && detailOf(old).held === c.hold;
        const note = c.note === null || c.note === undefined || String(c.note).trim() === "" ? "no reason given" : c.note;
        const text = c.answer === "approve" ? `approval ${c.hold} granted: retry the held call exactly as before`
          : `denied: ${note}. Continue without it, or report blocked.`;
        if (inPlace) { // inside the grace: the held worker is still at its prompt and goes on there
          // a report it wrote on being held would finish the job at its next `ready`
          if (old.report) fs.rmSync(old.report, { force: true });
          const d = detailOf(old);
          const nd = { ...d, held: undefined, keep: undefined, held_at: undefined, resumed_at: t, nudged_at: undefined, told_at: undefined,
            untold: undefined, answered: { hold: c.hold, answer: c.answer, text, at: t } };
          // held time is not job time; the new deadline cancels the hold_keep timer
          const r = deadlineRows({ ...old, needs_you_total: (old.needs_you_total || 0) + (t - d.held_at) }, nd, t + HEARTBEAT_S);
          // the command's own event (it carries `cause`); hold_resumed_in_place is written when the line was typed
          emit("hold_answered_in_place", { ...base, job: old.id, rows: r.rows, hold: c.hold, hold_answer: c.answer, text: `${c.answer}: telling ${old.id}` });
          say(old.id, text, "answered");
          return undefined;
        }
        const job = newJob(spec, { kind: old.kind, task: old.task === null ? undefined : old.task, tier: old.tier, model: old.model },
          { ...detailOf(old), try: 1, untold: undefined, deadline: undefined, dl: undefined, nudged_at: undefined, told_at: undefined, reserved: undefined, parked: undefined,
            resumed_at: undefined, held: undefined, keep: undefined, held_at: undefined, resume_of: old.id, hold: c.hold, hold_answer: c.answer, resume_text: text });
        emit("job_created", { ...base, job: job.id, rows: [["jobs", job]], task: old.task === null ? undefined : old.task, tier: job.tier,
          resume_of: old.id, hold: c.hold, hold_answer: c.answer });
      }
    } else if (c.type === "trust_retry") {
      // The answer to a trust park (engine worker trust D4): `tmux-ctl trust <dir>`, the stuck pane killed, then the same
      // job again. Both run before the one event and outside any transaction; run twice after a crash they change
      // nothing more. `try` and `reserved` are carried: the fresh attempt is outside the retry count and reserves no
      // attempt. A trust that fails is recorded and the job starts anyway: the dialog shows again and parks again.
      const old = c.job ? get("jobs", c.job) : null;
      if (!old) {
        emit("trust_retry_skipped", { ...base, text: `no job for the trust answer: ${c.job}` });
      } else {
        const r = cp.spawnSync(tmuxCtl, ["trust", String(c.dir)], { env, encoding: "utf8", timeout: 60000 });
        const trusted = !r.error && r.status === 0;
        const output = `${r.stdout || ""}\n${r.stderr || ""}\n${(r.error && r.error.message) || ""}`.split("\n").map((l) => l.trim()).filter(Boolean).join("; ");
        let kill = null;
        if (old.pane && typeof backend.kill === "function") {
          try { await backend.kill(handleOf(old)); } catch (e) { kill = String((e && e.message) || e); }
        }
        const job = newJob(spec, { kind: old.kind, task: old.task === null ? undefined : old.task, tier: old.tier, model: old.model },
          { ...detailOf(old), untold: undefined, deadline: undefined, dl: undefined, nudged_at: undefined, told_at: undefined, parked: undefined, resumed_at: undefined });
        emit("job_created", { ...base, job: job.id, rows: [["jobs", job]], task: old.task === null ? undefined : old.task, tier: job.tier,
          trust_retry_of: old.id, trusted, trust_output: output, ...(kill ? { kill_error: kill } : {}),
          text: trusted ? `${output}: ${job.id}` : `trust failed (${output}): ${job.id}` });
      }
    } else if (c.type === "needs_you_again") {
      const job = get("jobs", c.job);
      const rows = job && job.state === "running" && job.needs_you_since !== null
        ? deadlineRows({ ...job, needs_you_since: t, needs_you_total: (job.needs_you_total || 0) + (t - job.needs_you_since) },
          { ...detailOf(job), parked: false }, t + NEEDS_YOU_PARK_S).rows : [];
      emit("needs_you", { ...base, job: c.job, rows });
    } else {
      emit("command_ignored", { ...base, command: c.type });
    }
  }

  // escalate: one architect job on the frontier tier (spec section 4). A refused retry_higher_tier goes back once
  // with the refusal in the case file; the second refusal for the same job parks the spec.
  function applyEscalate(spec, c, base) {
    if (!architect.CASES.includes(c.case)) {
      if (!park(spec, `unknown escalation case: ${c.case}`, "core:case", { kind: "architect_park", recommendation: policy.SITE_RECS.unknown_case, ...base })) emit("park_skipped", { ...base, case: c.case });
      return;
    }
    if (c.refusal) {
      const since = (lastEvent(spec.id, "signal") || { seq: 0 }).seq;
      const n = all("SELECT * FROM events WHERE spec=? AND kind='refused' AND seq>?", spec.id, since)
        .map((e) => parse(e.detail) || {}).filter((d) => d.case === c.case && d.target === c.job).length;
      if (n >= 2) {
        const rec = policy.SITE_RECS.refused;
        const { question, short_question } = caseAsk(spec.id, c.case, `retry_higher_tier refused twice for ${c.job === undefined ? c.case : c.job}`, rec);
        if (!park(spec, question, `core:refused:${c.case}`, { stored: c, short_question, kind: "architect_park", recommendation: rec, ...base })) emit("park_skipped", { ...base, question });
        return;
      }
    }
    const job = newJob(spec, { kind: "architect", tier: "frontier" }, { try: 1, case: c.case, target: c.job, task: c.task, refusal: c.refusal });
    const rows = [["jobs", job]];
    const target = c.job ? get("jobs", c.job) : null;
    if (target && target.state !== "running") rows.push(["jobs", { ...target, state: "escalated" }]);
    emit("escalated", { ...base, job: job.id, rows, case: c.case, target: c.job, task: c.task, text: `${c.case}${c.job ? ` ${c.job}` : ""}` });
  }

  // A desk `skip` (desk spec §3) outranks whatever the core still has to do for the spec. Both tests read the rows, so a
  // restarted engine answers them the same way. Pending: the skip's mark waits for its tick, and stays while the revert
  // of a red merge waits for the main lock. With the desk off nothing would clear a mark, so it holds nothing back.
  const skipPending = (specId) => deskOn && !!db.prepare("SELECT 1 FROM desk_state WHERE key=? AND value IS NOT NULL").get(`skip:${specId}`);
  // Ended: a desk `fail_spec` or an `engine drop` ended the spec. An input it left unpumped (a held spec's finished job, a
  // `done` that waited for a lock) or one that comes later (its job's end) applies no command.
  const skipEnded = (spec) => spec.state === "done"
    && !!db.prepare("SELECT 1 FROM events WHERE spec=? AND (kind='spec_dropped' OR (kind='fail_spec' AND json_extract(detail, '$.by')='desk')) LIMIT 1").get(spec.id);

  // Applies the commands of the spec's last input event (or accepted drop) that have no event yet. Returns whether it applied any.
  async function pump(specId) {
    const marks = PUMPED.map(() => "?").join(",");
    const last = db.prepare(`SELECT * FROM events WHERE spec=? AND kind IN (${marks}) ORDER BY seq DESC LIMIT 1`).get(specId, ...PUMPED);
    if (!last || pumped.get(specId) === last.seq) return false;
    const ev = { ...last, detail: parse(last.detail) || {} };
    // the answer to a plan question was applied with its event (planAnswer): the spec has no plan for the strategy to read
    if (ev.kind === "signal" && ev.detail.step === "core:plan") { pumped.set(specId, ev.seq); return false; }
    const spec = get("specs", specId);
    if (skipPending(specId) || skipEnded(spec) || revertParked(specId)) return false;
    // an accepted drop is the core's own to answer: the strategy is not asked, and an input it left unpumped is over
    const cmds = ev.kind === "drop_accepted" ? [dropped(ev.detail.outcome)] : expand(spec, ev, strategy.decide(stateFor(spec, ev.seq), ev));
    const applied = all("SELECT detail FROM events WHERE spec=? AND seq>?", specId, ev.seq).filter((r) => (parse(r.detail) || {}).cause === ev.seq).length;
    for (let i = applied; i < cmds.length; i++) {
      if ((await apply(get("specs", specId), cmds[i], { cause: ev.seq, idx: i })) === false) return i > applied;
    }
    pumped.set(specId, ev.seq);
    return applied < cmds.length;
  }
  async function pumpAll() {
    produced = false;
    let any = false;
    for (const s of all(`SELECT id FROM specs WHERE state!='queued' AND ${NOT_LEAD} ORDER BY position, created_at`)) {
      if (waitsForUnpark(get("specs", s.id))) continue; // no job of a spec without the turn is created
      if (await pump(s.id)) any = true;
    }
    return any;
  }

  // ---- acting on rows: checks, integrate, windows, dispatch ----

  // Acts on one row. Returns false only for an integrate still running: its row stays at intent and the tick goes on.
  async function act(spec, st) {
    const t = now();
    const wt = wtOf(spec);
    const finished = (result) => ["steps", { ...st, state: "done", result: JSON.stringify(result), updated_at: t }];
    if (st.kind === "stale_check") {
      const r = cp.spawnSync(tmuxCtl, ["registry", "stale", spec.id], { cwd: wt, env, encoding: "utf8", timeout: 120000 });
      const stale = (r.stdout || "").split("\n")[0].trim() === "stale";
      emit("stale_result", { spec: spec.id, rows: [finished({ stale })], stale, text: stale ? "stale" : "fresh" });
    } else if (st.kind === "check") {
      const n = (parse(st.result) || {}).task;
      const task = plan(spec).byN.get(n);
      let r = cp.spawnSync("zsh", ["-c", task.verifyCommand], { cwd: wt, env, encoding: "utf8", timeout: CHECK_TIMEOUT_MS });
      let output = `${r.stdout || ""}${r.stderr || ""}`;
      let ok = !r.error && r.status === 0;
      if (ok && fs.existsSync(path.join(wt, ".agent-ci.yml"))) {
        r = cp.spawnSync("agent-ci", ["check"], { cwd: wt, env, encoding: "utf8", timeout: CHECK_TIMEOUT_MS });
        output += `${r.stdout || ""}${r.stderr || ""}`;
        ok = !r.error && r.status === 0;
      }
      const log = path.join(paths.workspace(wt), "logs", `check-${n}-${st.key.split(":").pop()}.log`);
      fs.mkdirSync(path.dirname(log), { recursive: true });
      fs.writeFileSync(log, output);
      if (ok) {
        const sha = gitHead(wt);
        const changed = task.review === "skip" ? changedFiles(db, spec.id, wt, n) : undefined;
        emit("check_result", { spec: spec.id, rows: [finished({ task: n, ok: true })], task: n, ok: true, sha, rc: 0, ...(changed ? { changed } : {}) });
      } else {
        const b = bounce.text(output, log);
        emit("check_result", { spec: spec.id, rows: [finished({ task: n, ok: false })], task: n, ok: false, text: b.text, bounce_bytes: b.bytes,
          rc: r.status === undefined ? null : r.status });
      }
    } else if (st.kind === "integrate") {
      let run = integrating.get(st.key);
      if (!run) {
        run = { spec: spec.id, ctl: new AbortController(), settled: false, tick: ticks };
        run.promise = (async () => integrateFn(spec, run.ctl.signal))().then((res) => { run.res = res || {}; }, (err) => { run.err = err; }).then(() => { run.settled = true; });
        integrating.set(st.key, run);
      }
      // The result is emitted by a later tick than the one that started the run, however fast the run was: the tick that
      // starts it goes on to close the last job's window first, so the order of the events never depends on the run's time.
      if (run.tick === ticks) return false;
      if (!run.settled) {
        let timer;
        await Promise.race([run.promise, new Promise((r) => { timer = setTimeout(r, graceMs); })]);
        clearTimeout(timer);
      }
      if (!run.settled) return false;
      integrating.delete(st.key);
      if (run.err) throw run.err;
      const res = run.res;
      if (res.outcome === "parked") {
        park(get("specs", spec.id), res.question, "core:integrate", { kind: "stop_class", recommendation: res.recommendation, options: res.options });
        return true;
      }
      // a red test run's evidence goes with the result, for the ask and the architect (queue-fixes D13)
      const proof = Object.fromEntries([...RED_RUN_FIELDS, ...CI_RED_FIELDS].filter((k) => res[k] !== undefined).map((k) => [k, res[k]]));
      emit("integrated", { spec: spec.id, rows: [finished(res)], outcome: res.outcome, merge: res.merge, ...proof, text: String(res.outcome) });
    }
    return true;
  }

  // A desk `skip` of a spec the engine runs (desk spec §3). An integrate in flight (queue-fixes D10) is ended first: its
  // signal aborts, so its suite is killed and nothing merges after the skip, and its row ends as failed. Then the spec
  // ends through apply's own path, which says false while a revert waits for the main lock: the desk asks again.
  async function skipSpec(spec, outcome) {
    for (const [key, run] of [...integrating]) {
      if (run.spec !== spec.id) continue;
      integrating.delete(key);
      run.ctl.abort();
      wakeWaiters(); // a run waiting for a lock re-checks now, and ends
      await run.promise;
      emit("integrate_aborted", { spec: spec.id, rows: [["steps", { ...get("steps", key), state: "failed", updated_at: now() }]], text: outcome });
    }
    return apply(get("specs", spec.id), done(outcome), { by: "desk" });
  }

  async function advance() {
    for (let moved = true; moved;) {
      moved = await pumpAll();
      for (const s of all(`SELECT * FROM specs WHERE state NOT IN ('queued','done','awaiting_you') AND ${NOT_LEAD} ORDER BY position, created_at`)) {
        const marks = MY_STEPS.map(() => "?").join(",");
        const st = db.prepare(`SELECT * FROM steps WHERE spec=? AND state='intent' AND kind IN (${marks}) ORDER BY created_at, key LIMIT 1`).get(s.id, ...MY_STEPS);
        if (!st || skipPending(s.id)) continue; // a spec being skipped starts no check and no integrate
        if (!(await act(s, st))) continue; // an integrate still running: the next spec's row
        moved = true;
        break; // pump before the next row
      }
    }
  }

  async function closeWindows() {
    for (const j of all("SELECT j.* FROM jobs j JOIN specs s ON s.id=j.spec WHERE j.state='running' AND s.state='done'")) {
      emit("job_cancelled", { spec: j.spec, job: j.id, rows: [...cancelTimers(j.id), ["jobs", { ...j, state: "failed", ended_at: now() }]], text: "the spec ended" });
    }
    for (const j of all("SELECT * FROM jobs WHERE state IN ('done','failed','escalated') AND pane IS NOT NULL ORDER BY rowid")) {
      if (closed.has(j.id)) continue;
      const desc = { key: `close_window:${j.id}`, spec: j.spec, kind: "close_window", facts: { pane: j.pane } };
      const have = steps.getRow(db, desc.key);
      if (!(have && have.state === "done")) {
        steps.begin(db, desc, { now });
        let error = null;
        // a window this engine cannot close (a handle from an earlier process, a dead tmux server) is a failed step,
        // not an engine error: the run goes on and the window is left for the user
        try { await backend.close(handleOf(j)); } catch (e) { error = String((e && e.message) || e); }
        if (error === null) {
          steps.finish(db, desc, { pane: j.pane }, { now });
        } else {
          emit("step_failed", { spec: j.spec, job: j.id, rows: [["steps", { ...get("steps", desc.key), state: "failed", result: JSON.stringify({ error }), updated_at: now() }]],
            key: desc.key, step_kind: "close_window", error, text: `could not close ${j.window}: ${error}` });
        }
      }
      closed.add(j.id);
    }
  }

  function taskText(spec, n) {
    const task = plan(spec).byN.get(n);
    if (!task) return "";
    return [`## Task ${task.n}: ${task.subject}`, "", task.description, "", `Files: ${task.files.join(", ") || "-"}`, `Verify: \`${task.verifyCommand}\``, ""].join("\n");
  }

  const withRules = (kind, body) => `${jobRules[paths.JOB_RULES[kind]]}\n\n---\n\n${body}`;

  // The one line an implement job carries after a failed self-apply (S2 Global Constraints "Fallback brief line").
  function patchFailedLine(f) {
    const log = f.log ? ` (log: ${f.log})` : "";
    if (f.stage === "apply") return `The plan's patch did not apply cleanly: ${f.reason}${log}`;
    if (f.stage === "verify") return `The plan's patch applied but Verify was red: ${f.reason}${log}`;
    return `The plan's patch was not applied: ${f.reason}`;
  }

  function briefFor(spec, job, reportPath) {
    const d = detailOf(job);
    if (job.kind === "architect") return withRules(job.kind, architectBrief(spec, job, d, reportPath));
    if (job.kind === "ci_fix") {
      return withRules(job.kind, ciFixBrief({ job: job.id, spec: spec.id, plan: spec.plan, worktree: wtOf(spec), branch: spec.branch, url: d.url, mode: d.mode,
        round: d.round, checks: d.checks, logs: d.logs, today: new Date(now() * 1000).toISOString().slice(0, 10), reportPath }));
    }
    const reviewer = ["review", "re_review", "final_review"].includes(job.kind);
    const tasks = d.tasks || (job.task === null ? [] : [job.task]);
    const out = [`# ${job.kind} job ${job.id}`, "",
      `Spec: ${spec.id}`, `Plan: ${spec.plan}`, `Worktree: ${wtOf(spec)}`, `Branch: ${spec.branch}`, ""];
    if (reviewer) {
      // a self_apply job is a task's first job as an implement job is: its base starts the range. It has no brief and no
      // report, only its commit; a red one left nothing to review.
      const worked = (j) => WORKER_KINDS.includes(j.kind) || j.kind === "self_apply";
      const scope = tasks.length ? all("SELECT * FROM jobs WHERE spec=? ORDER BY rowid", spec.id).filter((j) => tasks.includes(j.task) && worked(j))
        : all("SELECT * FROM jobs WHERE spec=? ORDER BY rowid", spec.id).filter(worked);
      const first = scope.find((j) => j.base);
      out.push("## Review package", "", `Commit range: ${first ? first.base : spec.base || "(branch start)"}..${gitHead(wtOf(spec)) || "HEAD"}`, "");
      for (const j of scope) {
        if (j.kind !== "self_apply") out.push(`- ${j.id}: brief ${j.brief}, report ${j.report}`);
        else if (j.head) out.push(`- ${j.id}: self-applied from the plan's patch, commit ${j.head}`);
      }
      if (job.kind !== "review") {
        const parked = all("SELECT * FROM events WHERE spec=? AND kind IN ('minor','awaiting_you') ORDER BY seq", spec.id).map((e) => `- ${architect.eventLine(e)}`);
        out.push("", "## Deferred and parked so far", "", parked.join("\n") || "(none)");
        const lead = leadTasks(spec).map((t) => `Task ${t.n}`).join(", ");
        if (lead) out.push("", "## Left to the lead", "", `${lead} are lead-only (run after integration): their work is not on this branch, and its absence is no finding.`);
      }
      out.push("");
    }
    const trial = improve.overlay(variantsOf(spec.id)); // worker and reviewer briefs only, never the architect's (A13)
    if (trial) out.push(trial);
    if (job.kind === "implement" && d.patch_failed) out.push(patchFailedLine(d.patch_failed), "");
    for (const n of tasks) out.push(taskText(spec, n));
    if (d.findings !== undefined && d.findings !== null) {
      out.push(d.bounce ? `## The verify command is red (bounce ${d.bounce})` : "## Findings to fix", "",
        typeof d.findings === "string" ? d.findings : d.findings.map((f) => `- [${f.severity}] task ${f.task}: ${f.text}`).join("\n"), "");
    }
    if (d.resume_of) {
      const prev = get("jobs", d.resume_of);
      if (prev) out.push(`Earlier work on this task: brief ${prev.brief}, report ${prev.report}`, "");
    }
    if (d.hold) { // a fresh worker after a hold whose session could not be resumed (spec 13)
      const prev = d.resume_of ? get("jobs", d.resume_of) : null;
      const asked = db.prepare("SELECT question FROM waits WHERE step=? ORDER BY asked_at DESC LIMIT 1").get(`core:hold:${d.hold}`);
      out.push("## Held call", "", `The earlier worker on this job was stopped at a call that needed the user's approval (${d.hold}).`, "",
        `Earlier report: ${prev && prev.report ? prev.report : "(none)"}`, `Call: ${asked ? asked.question : "(unknown)"}`,
        `Answer: ${d.hold_answer === "approve" ? "approved: retry the held call exactly as before" : d.resume_text}`, "");
    }
    out.push(reportSection(reportPath, reviewer));
    return withRules(job.kind, out.join("\n"));
  }

  function architectBrief(spec, job, d, reportPath) {
    const target = d.target ? get("jobs", d.target) : null;
    const taskN = d.task === undefined || d.task === null ? (target ? target.task : null) : d.task;
    const lastOf = (kind, pred) => { const e = all("SELECT * FROM events WHERE spec=? AND kind=? ORDER BY seq DESC", spec.id, kind)
      .map((x) => ({ ...x, detail: parse(x.detail) || {} })).find(pred || (() => true)); return e ? e.detail : {}; };
    const findings = (list) => (list || []).map((f) => `- [${f.severity}] task ${f.task}: ${f.text}`).join("\n");
    const review = db.prepare("SELECT * FROM jobs WHERE spec=? AND kind IN ('review','re_review','final_review') AND state IN ('done','escalated') ORDER BY rowid DESC LIMIT 1").get(spec.id);
    let finding = taskN === null ? "" : taskText(spec, taskN);
    if (d.case === "verify_red") finding += `\nThe verify command is red:\n\n${lastOf("check_result", (e) => e.detail.ok === false).text || ""}`;
    if (d.case === "fix_rounds_exhausted" || d.case === "residual_findings") {
      const verdict = review ? report.parse(readOr(review.report, ""), review.kind) : null;
      finding += `\nOpen findings:\n\n${findings(verdict && verdict.findings)}`;
    }
    if (d.case === "blocked") finding += `\nThe implementer reported blocked: ${(((lastOf("job_done", (e) => e.job === d.target).status) || {}).concerns || []).join("; ")}`;
    if (d.case === "failed_twice") finding += `\nFailures: ${all("SELECT * FROM events WHERE spec=? AND kind='job_failed' ORDER BY seq", spec.id).map((e) => `${e.job} ${(parse(e.detail) || {}).reason}`).join(", ")}`;
    if (d.case === "tests_red_after_merge") {
      const run = lastOf("integrated");
      finding += `\n${evidence.question(`The project tests are red after the merge (merge commit ${run.merge || "unknown"}).`, run, null)}`;
    }
    const caseFile = architect.build({
      kase: d.case, spec: spec.id, job: d.target, task: taskN, finding,
      report: target ? readOr(target.report, "") : "", review: review ? readOr(review.report, "") : "",
      decisions: architect.decisions(readOr(path.resolve(wtOf(spec), String(spec.id).split("#")[0]), "")),
      events: all("SELECT * FROM events WHERE spec=? ORDER BY seq", spec.id), reportPath, refusal: d.refusal,
    });
    return `${caseFile}\n${NO_AGENTS_LINE}\n`;
  }

  // The brief and report paths of a job, the same for a fresh dispatch and for a worker adopted after a crash.
  function jobPaths(spec, job) {
    const ws = paths.workspace(wtOf(spec));
    return { brief: path.join(ws, "briefs", `${fileName(job.id)}.md`), report: path.join(ws, "reports", `${fileName(job.id)}.md`) };
  }

  // A job that names an earlier session (resume_of) resumes it only while that session's context is small: below
  // engine.json fix_resume_max_tokens; at or above it, or unreadable, the job starts a fresh worker. `note` writes the
  // job's one fix_session event, which says which and why; a dispatch run again after a crash writes no second one.
  function resumeCheck(spec, job, prev) {
    const limit = config.fix_resume_max_tokens === undefined ? 100000 : config.fix_resume_max_tokens;
    const tokens = prev ? contextTokens(prev, opts.transcriptRoot).context_tokens : null;
    const small = tokens !== null && tokens < limit;
    const session = !!(prev && prev.pane && prev.session_id);
    const note = (resumed) => {
      if (db.prepare("SELECT 1 FROM events WHERE job=? AND kind='fix_session' LIMIT 1").get(job.id)) return;
      let why = "context size unknown";
      if (resumed) why = `${tokens} tokens < ${limit}`;
      else if (tokens !== null && !small) why = `${tokens} tokens ≥ ${limit}`;
      else if (small) why = `${session ? "resume refused" : "no session to resume"} (${tokens} tokens < ${limit})`;
      emit("fix_session", { spec: spec.id, job: job.id, resumed, tokens, limit, text: `${label(job)} ${resumed ? "resumed" : "fresh"}: ${why}` });
    };
    return { resume: session && small, note };
  }

  // ---- self-apply (S2 C6): a job the engine runs itself, with no backend, no model and no budget attempt ----
  //
  // The restart rule. The job's row gets `base` and `started_at` (self_apply_started) before the worktree is touched,
  // and its one job_done is written with the row's end. A row found started and not ended was cut short (a kill, or an
  // error that stopped the engine), and git says how far it got:
  // - HEAD^ is `base` and HEAD's subject is the task's commit subject: the commit landed, and the job ends green.
  // - else, when the job's patch file is there, the apply had begun: self_apply.run writes that file after its own
  //   prechecks (a clean index, clean patch paths) and right before `git apply`. The patch's paths are put back as its
  //   cleanup does, and the self-apply runs again. Without the file nothing was touched, so nothing is put back: an
  //   uncommitted edit that the precheck is there to protect survives a restart too.
  // Only the patch's own paths inside the spec's worktree are ever named, with reset -q, checkout -- and a file removal.
  const selfApplyRun = opts.selfApply || ((o) => selfApply.run(o));
  const selfApplyScratch = (wt, job) => path.join(paths.workspace(wt), "self-apply", `${fileName(job.id)}.patch`);
  // The patch's paths, as git parses them (the old path of a rename or a copy too); none for text that is no patch
  // (self_apply.run then says why).
  const patchPathsIn = (wt, task) => (planPatch.patchPaths(task.patch || "").paths || [])
    .filter((p) => path.resolve(wt, p).startsWith(path.resolve(wt) + path.sep));

  // The job's end and its result, in one transaction. Never a job_failed: the strategy answers a red result itself.
  function endSelfApply(job, res) {
    const green = res.applied === true;
    const done = { ...job, state: "done", ended_at: now(), tokens: 0, ...(green ? { base: res.base || job.base, head: res.sha } : {}) };
    const fields = green ? { applied: true, sha: res.sha, base: done.base, changed: res.changed || [] }
      : { applied: false, stage: res.stage, reason: String(res.reason === undefined ? "" : res.reason).split("\n")[0].slice(0, 200), log: res.log === undefined ? null : res.log };
    emit("job_done", { spec: job.spec, job: job.id, rows: [["jobs", done]], kind: "self_apply", task: job.task, ...fields });
  }

  // A self-apply that was cut short: ends it green when its commit is on the branch (-> true), else puts back what a
  // begun apply left (-> false: it runs again from dispatch, when its spec may run a job).
  function settleSelfApply(job) {
    const spec = get("specs", job.spec);
    if (!spec || !spec.worktree || !fs.existsSync(spec.worktree)) return false;
    const wt = spec.worktree;
    const task = plan(spec).byN.get(job.task) || {};
    const head = gitHead(wt);
    const parent = git(wt, ["rev-parse", "--verify", "-q", "HEAD^"]);
    const subject = git(wt, ["log", "-1", "--format=%s"]);
    if (job.base && head && parent.status === 0 && parent.stdout.trim() === job.base && subject.status === 0 && subject.stdout.replace(/\r?\n$/, "") === task.commit) {
      const names = git(wt, ["diff", "--name-only", "--no-renames", "-z", job.base, head]); // both paths of a rename, as self_apply.run reports them
      endSelfApply(job, { applied: true, sha: head, base: job.base, changed: names.status === 0 ? names.stdout.split("\0").filter(Boolean) : [] });
      return true;
    }
    const scratch = selfApplyScratch(wt, job);
    if (!fs.existsSync(scratch)) return false;
    const touched = patchPathsIn(wt, task);
    if (touched.length) {
      const onDisk = detailOf(job).on_disk || []; // the patch paths that were files before the job started
      const inHead = touched.filter((p) => git(wt, ["cat-file", "-e", `HEAD:${p}`]).status === 0);
      git(wt, ["reset", "-q", "--", ...touched]); // before the checkout: a conflicted path refuses it
      if (inHead.length) git(wt, ["checkout", "--", ...inHead]);
      for (const p of touched) {
        if (inHead.includes(p) || onDisk.includes(p)) continue;
        const abs = path.join(wt, p);
        fs.rmSync(abs, { force: true });
        for (let dir = path.dirname(abs); dir !== wt && dir.startsWith(wt + path.sep); dir = path.dirname(dir)) { // a directory the patch made
          try { fs.rmdirSync(dir); } catch (_) { break; }
        }
      }
    }
    fs.rmSync(scratch, { force: true });
    return false;
  }

  // Runs the pending self_apply job dispatch picked: the task's patch, Verify and commit subject from the plan, in the
  // spec's own worktree. Synchronous, like the check step, and under its timeout.
  function runSelfApply(job0) {
    let job = job0;
    const spec = get("specs", job.spec);
    // never the main checkout wtOf falls back to
    if (!spec.worktree || !fs.existsSync(spec.worktree)) return endSelfApply(job, { applied: false, stage: "precheck", reason: "the spec's worktree is gone" });
    const wt = spec.worktree;
    const task = plan(spec).byN.get(job.task) || {};
    const scratch = selfApplyScratch(wt, job);
    if (job.started_at !== null) {
      if (settleSelfApply(job)) return undefined;
    } else {
      fs.rmSync(scratch, { force: true }); // the mark of a begun apply is this run's own, never an older file's
      const onDisk = patchPathsIn(wt, task).filter((p) => fs.existsSync(path.join(wt, p)));
      emit("self_apply_started", { spec: spec.id, job: job.id, task: job.task,
        rows: [["jobs", withDetail({ ...job, base: gitHead(wt), started_at: now() }, { ...detailOf(job), on_disk: onDisk })]] });
      job = get("jobs", job.id);
    }
    const res = selfApplyRun({ wt, patch: task.patch || "", verifyCommand: task.verifyCommand, subject: task.commit, scratch, env, timeoutMs: CHECK_TIMEOUT_MS });
    return endSelfApply(job, res || { applied: false, stage: "apply", reason: "no result" });
  }

  async function dispatch() {
    // concurrency 1 for the spec that holds the turn; a parked spec's worker still at its prompt does not block the next spec (A3)
    if (db.prepare("SELECT 1 FROM jobs j JOIN specs s ON s.id=j.spec WHERE j.state='running' AND s.state!='awaiting_you' LIMIT 1").get()) return;
    if (keptSpec()) return; // a hold keeps the turn: an integrate-only spec's pending job waits too
    thresholdTick(); // again: this tick's rows may have set a threshold
    if (pausedNow()) return; // any pause: a running job finishes, no new one starts
    const giving = yielding(); // it gives the turn to an answered park at the next tick: its next job waits for its return
    const job = all(`SELECT j.* FROM jobs j JOIN specs s ON s.id=j.spec WHERE j.state='pending' AND s.state NOT IN ('queued','done','awaiting_you') AND ${NOT_LEAD.replace("runner", "s.runner")} ORDER BY j.rowid`)
      .find((j) => !skipPending(j.spec) && !(giving && j.spec === giving.id));
    if (!job) return;
    if (job.kind === "self_apply") { runSelfApply(job); return; } // the engine's own work: no usage limit holds it, and it reserves no attempt
    if (!usagePaused()) { // the status-line tap reads 100%: pause before spending a start
      const until = tapReset(now());
      if (until) {
        const rows = [];
        pauseForUsage(job.spec, rows);
        emit("usage_limit", { spec: job.spec, rows, until, text: `usage limit until ${new Date(until * 1000).toISOString()}` });
        for (const f of effects.splice(0)) await f();
      }
    }
    if (usagePaused()) return;
    const spec = get("specs", job.spec);
    const wt = wtOf(spec);
    const d = detailOf(job);
    if (!d.reserved) { // 8b: a job reserves one attempt, once; a job that already did (a crash after the reserve) does not again
      const hit = reachedOf(spec);
      if (hit.attempts || hit.tokens) {
        const c = capsOf(spec);
        park(spec, `budget reached: attempts ${spec.spent_attempts || 0}/${c.attempts}, tokens ${spec.spent_tokens || 0}/${c.tokens}`, "core:budget:cap",
          { kind: "budget", options: "approve|fail", recommendation: capRecommendation(spec) });
        return;
      }
      emit("budget_reserve", { spec: spec.id, job: job.id, attempt: job.attempt, rows: [["specs", { ...spec, spent_attempts: (spec.spent_attempts || 0) + 1 }],
        ["jobs", withDetail(job, { ...d, reserved: true })]], text: `attempt ${(spec.spent_attempts || 0) + 1}/${capsOf(spec).attempts}: ${job.id}` });
      d.reserved = true; // the rows written below carry the detail on
      job.detail = JSON.stringify(d);
    }
    const ready = { ...job, ...jobPaths(spec, job), window: `${slugOf(spec)}·${label(job)}` };
    const text = briefFor(spec, ready, ready.report);
    fs.mkdirSync(path.dirname(ready.brief), { recursive: true });
    fs.mkdirSync(path.dirname(ready.report), { recursive: true });
    fs.writeFileSync(ready.brief, text);
    const desc = { key: `start_worker:${job.id}`, spec: spec.id, kind: "start_worker", facts: { window: ready.window, job: job.id } };
    steps.begin(db, desc, { now });
    let handle = null;
    let how = "start";
    try {
      const prev = d.resume_of ? get("jobs", d.resume_of) : null;
      const fresh = { id: ready.id, kind: ready.kind, task: ready.task, model: ready.model, effort: ready.effort,
        brief: ready.brief, report: ready.report, worktree: wt, window: ready.window, ...(spec.thread ? { thread: spec.thread } : {}) };
      const trialEnv = improve.envFor(variantsOf(spec.id), job); // Code Mode: mechanical-tier implement jobs of a trial spec
      if (trialEnv) fresh.env = trialEnv;
      // fix rounds and answered holds resume the worker's own session when it can be resumed and is still small; the
      // session is told the brief, or after a hold the answer alone. The new job goes along (A6): the window gets its
      // ENGINE_JOB.
      const check = d.resume_of ? resumeCheck(spec, job, prev) : null;
      if (check && check.resume) {
        try { handle = await backend.resume(handleOf(prev), d.hold ? `${d.resume_text}\n\n${reportSection(ready.report, ["review", "re_review", "final_review"].includes(job.kind))}` : text, fresh); how = "resume"; } catch (_) { handle = null; }
      }
      if (check) check.note(how === "resume");
      if (!handle) handle = await backend.start(fresh);
    } catch (e) {
      const t = now();
      const row = get("steps", desc.key);
      const error = String((e && e.message) || e);
      emit("step_failed", { spec: spec.id, rows: [["steps", { ...row, state: "failed", result: JSON.stringify({ error }), updated_at: t }]], key: desc.key, step_kind: "start_worker", error });
      emit("job_running", { spec: spec.id, job: job.id, rows: [["jobs", { ...ready, state: "running", started_at: t }]], text: `start failed: ${error}` });
      failAttempt(get("jobs", job.id), "start_failed");
      return;
    }
    const t = now();
    const running = { ...ready, state: "running", started_at: t, window: handle.window || ready.window, pane: handle.pane,
      session_id: handle.session_id || null, base: gitHead(wt) };
    lastState.delete(job.id);
    d.pane_resumed_ms = handle.resumedMs; // undefined for a fresh start; adopt() gets it back through handleOf
    const r = deadlineRows(running, d, t + HEARTBEAT_S);
    emit("dispatched", { spec: spec.id, job: job.id, rows: r.rows, task: job.task === null ? "-" : job.task, window: running.window,
      tier: job.tier, model: job.model, how, text: `${running.window} (${job.tier}, ${job.model})` });
    // what the launch said about the folder's trust (engine worker trust D6): the user saw no dialog, the log names it
    if (Array.isArray(handle.trust) && handle.trust.length) {
      emit("worker_trust", { spec: spec.id, job: job.id, lines: handle.trust, text: handle.trust.join("; ") });
    }
    steps.finish(db, desc, { window: running.window, pane: handle.pane, job: job.id }, { now });
  }

  // ---- the tick's first steps ----

  const retryRows = () => Object.entries(retryTable()).map(([kind, r]) => ["retry_policies", { kind, max_attempts: r.max_attempts === undefined ? null : r.max_attempts,
    backoff_s: JSON.stringify(r.backoff_s === undefined ? [] : r.backoff_s), timeout_min: r.timeout_min === undefined ? null : r.timeout_min,
    no_retry_on: JSON.stringify(r.no_retry_on || []), on_exhausted: r.on_exhausted || null }]);

  // `metrics record` of a spec's end, once per key, as a child the tick does not wait for (Task 8). The step is begun at
  // once (intent, with the outcome as a fact, so a kill leaves what resume needs); the child's exit writes its result in
  // its own transaction, and a kill timer fails a record that runs past the limit. It never blocks or parks a spec.
  const recording = new Map(); // step key -> { child, timer, settled } of a record in flight (memory only)
  const spawnMetrics = opts.spawnMetrics || cp.spawn;
  const metricsLimitMs = opts.metricsTimeoutMs === undefined ? 300000 : opts.metricsTimeoutMs;
  function recordMetrics(spec, outcome, key, kind = "metrics_record") {
    if (spec.batch === null || spec.batch === undefined || spec.batch === "") return;
    const have = steps.getRow(db, key);
    if ((have && have.state === "done") || recording.has(key)) return;
    const desc = { key, spec: spec.id, kind };
    const result = { spec: spec.id, batch: spec.batch, outcome };
    try { steps.begin(db, { ...desc, facts: result }, { now }); } catch (_) { return; }
    const entry = { child: null, timer: null, over: false };
    recording.set(key, entry);
    entry.settled = new Promise((resolve) => {
      entry.resolve = resolve; // stop() settles a record it abandons, so a finish() waiting on it returns
      let err = "";
      const end = (error) => {
        if (entry.over) return;
        entry.over = true;
        clearTimeout(entry.timer);
        recording.delete(key);
        try { if (error) steps.fail(db, steps.getRow(db, key) || desc, `metrics record: ${error}`, { now }); else steps.finish(db, desc, result, { now }); } catch (_) { /* the engine stopped: the step stays at intent for resume */ }
        resolve();
      };
      try {
        entry.child = spawnMetrics(tmuxCtl, realIntegrate.metricsRecordArgv({ db, repo }, spec, outcome), { cwd: repo, env, stdio: ["ignore", "ignore", "pipe"] });
      } catch (e) { end(String((e && e.message) || e).split("\n")[0]); return; }
      const c = entry.child;
      if (c.stderr) c.stderr.on("data", (d) => { if (err.length < 4096) err += String(d); });
      c.on("error", (e) => end(String((e && e.message) || e).split("\n")[0]));
      c.on("exit", (code, sig) => end(code === 0 ? null : err.trim().split("\n")[0] || (sig ? `killed by ${sig}` : `exit ${code}`)));
      entry.timer = setTimeout(() => {
        try { c.kill("SIGKILL"); } catch (_) { /* already gone */ }
        end(`timed out after ${metricsLimitMs / 1000} s`);
      }, metricsLimitMs);
    });
  }
  const recordsSettled = () => Promise.all([...recording.values()].map((e) => e.settled));

  // One `ask` metrics line per user answer (spec 8a). The step row makes a replay run the command once; a failed
  // command is a failed step and the spec goes on. The ask_recorded event always follows (the pump's one command, one event).
  function metricsAsk(spec, c, base) {
    const w = get("waits", c.wait);
    const rec = (w && parse(w.recommendation)) || {};
    const iso = (s) => new Date(s * 1000).toISOString();
    const json = { spec: spec.id, batch: spec.batch === undefined ? null : spec.batch, kind: w ? w.kind : null, recommended: rec.option === undefined ? null : rec.option,
      confidence: rec.confidence === undefined ? null : rec.confidence, answer: w ? w.answer : null,
      followed: !!w && rec.option !== undefined && w.answer === rec.option, asked_at: w ? iso(w.asked_at) : null, answered_at: w && w.answered_at ? iso(w.answered_at) : null };
    let ok = true;
    try {
      steps.run(db, { key: `metrics_ask:${c.wait}`, spec: spec.id, kind: "metrics_ask", facts: { wait: c.wait } }, () => {
        const hasBatch = spec.batch !== null && spec.batch !== undefined && spec.batch !== "";
        const r = cp.spawnSync(tmuxCtl, ["metrics", "append", "ask", "--json", JSON.stringify(json), ...(hasBatch ? ["--batch", String(spec.batch)] : [])],
          { cwd: repo, env, encoding: "utf8", timeout: 60000 });
        if (r.error || r.status !== 0) throw new Error(`metrics append ask: ${(r.stderr || (r.error && r.error.message) || "").trim().split("\n")[0]}`);
        return { wait: c.wait };
      }, { now });
    } catch (_) { ok = false; /* recorded as a failed step */ }
    emit("ask_recorded", { ...base, wait: c.wait, ok });
  }

  // Measurement never blocks a spec: a failed metrics start stays a failed step (steps.run wrote the error and its
  // step_failed event) and the run goes on.
  function metricsStart(spec) {
    if (spec.batch === null || spec.batch === undefined || spec.batch === "") return;
    try {
      steps.run(db, { key: `metrics_start:${spec.id}`, spec: spec.id, kind: "metrics_start", facts: { spec: spec.id, batch: spec.batch } }, () => {
        const trial = improve.ids(variantsOf(spec.id));
        const r = cp.spawnSync(tmuxCtl, ["metrics", "start", spec.id, "--batch", String(spec.batch), "--worktree", String(spec.worktree),
          ...(trial.length ? ["--variants", trial.join(",")] : [])],
          { cwd: repo, env, encoding: "utf8", timeout: 60000 });
        if (r.error || r.status !== 0) throw new Error(`metrics start: ${(r.stderr || (r.error && r.error.message) || "").trim().split("\n")[0]}`);
        return { spec: spec.id, batch: spec.batch };
      }, { now });
    } catch (_) { /* recorded as a failed step */ }
  }

  // The trials of an engine-run spec, asked once when it starts: `tmux-ctl improve variants <spec> --json`. The answer
  // is kept in one improve_variants event (none for a spec in no trial), which the briefs, the routing, the job env and
  // metrics start read. A failing call is one improve_variants_error event and the spec runs with no variants.
  // Only the loop's own repo is asked (improve.isLoopRepo): a spec of any other project runs with no variants.
  function loadVariants(spec) {
    if (!improve.isLoopRepo(repo, env)) return;
    if (lastEvent(spec.id, "improve_variants") || lastEvent(spec.id, "improve_variants_error")) return;
    const r = improve.fetch({ tmuxCtl, spec: spec.id, cwd: repo, env: { ...env, TC_PROJECT: project } });
    if (r.error) { emit("improve_variants_error", { spec: spec.id, error: r.error, text: r.error }); return; }
    if (!r.variants.length) return;
    // a challenger copy goes only into the spec's own worktree, never into the main checkout wtOf falls back to
    const own = spec.worktree && fs.existsSync(spec.worktree) && path.resolve(spec.worktree) !== path.resolve(repo) ? spec.worktree : null;
    const a = improve.apply({ repo, worktree: own, variants: r.variants });
    emit("improve_variants", { spec: spec.id, variants: a.variants, dropped: a.dropped,
      text: `${improve.ids(a.variants).join(",") || "none"}${a.dropped.length ? ` (dropped ${a.dropped.map((d) => `${d.id}: ${d.reason}`).join("; ")})` : ""}` });
  }

  // The gate of a lead-run spec (spec section 6): `metrics gate <id>`, once, as a step; its answer is the gate_result event.
  function gateOf(spec) {
    const have = lastEvent(spec.id, "gate_result");
    if (have) return have.detail;
    const res = steps.run(db, { key: `gate:${spec.id}`, spec: spec.id, kind: "gate", facts: { gate: spec.gate } }, () => {
      const r = cp.spawnSync(tmuxCtl, ["metrics", "gate", String(spec.gate)], { cwd: repo, env, encoding: "utf8", timeout: 120000 });
      const line = `${r.stdout || ""}\n${r.stderr || ""}\n${(r.error && r.error.message) || ""}`.split("\n").map((l) => l.trim()).find(Boolean) || "";
      return { gate: spec.gate, rc: r.error || r.status === null ? -1 : r.status, line };
    }, { now }).result;
    emit("gate_result", { spec: spec.id, gate: res.gate, rc: res.rc, line: res.line, text: `gate ${res.gate}: exit ${res.rc}` });
    return res;
  }

  // A lead-run spec at its turn: its gate first, then the lead_turn the lead line is derived from. The spec is then
  // `running` with no policy version, and the engine waits for the `done` row (R7).
  function leadTurn(spec) {
    if (spec.gate !== null && spec.gate !== undefined && spec.gate !== "") {
      const g = gateOf(spec);
      if (g.rc !== 0) {
        const outcome = `failed — gate ${g.gate}: ${g.line}`;
        recordMetrics(spec, outcome, `metrics_record:${spec.id}`); // the lead never started: nobody else records it
        emit("fail_spec", { spec: spec.id, rows: [["specs", { ...spec, state: "done", outcome, updated_at: now() }]], outcome, text: outcome });
        return;
      }
    }
    emit("lead_turn", { spec: spec.id, rows: [["specs", { ...spec, state: "running", updated_at: now() }]], text: spec.id });
  }

  // The turn: at most one spec is past `queued` and not parked or done. When none is, an answered parked spec gets it
  // first (oldest answer first), then the next queued spec by position.
  // Answered parks first (engine-desk-controls Part 4): an answered park also goes ahead of the spec at the turn while
  // that spec has only planned or set up (queue.yields). That spec goes back to `queued` with its row, its jobs and its
  // steps as they are, and no job of its is ended: one still running (a refresh job) keeps the turn until it ends. At
  // its next turn it is `running` again (turn_returned), with no second start.
  function startQueued() {
    planTurn = null;
    if (pausedNow()) return; // any pause: no spec starts, yields or returns, and no held answer is applied
    const at = holder();
    if (at && at.state === "planning") { // it keeps the turn until its plan is in (it starts here) or it is set aside
      if (at.plan && !queue.dropPending(db, at.id)) startPlanned(at);
      return;
    }
    if (at && (!yielding() || queue.runningJob(db, at.id))) return;
    const held = heldSpecs()[0];
    if (held) {
      atomic(() => { // the turn given and taken in one transaction
        if (at) emit("turn_yielded", { spec: at.id, rows: [["specs", { ...at, state: "queued", updated_at: now() }]], to: held.spec.id, text: `to ${held.spec.id}` });
        if (ENDED_AT_PROMPT.includes(held.wait.answer)) {
          const prev = (lastEvent(held.spec.id, "awaiting_you") || { detail: {} }).detail.prev_state || "running";
          emit("unparked", { spec: held.spec.id, rows: [["specs", { ...held.spec, state: prev, outcome: null, updated_at: now() }]], answer: held.wait.answer, text: held.wait.answer });
        } else {
          writeSignal(held.spec, held.wait);
        }
      });
      return;
    }
    const spec = all("SELECT * FROM specs WHERE state='queued' ORDER BY position, created_at").find((s) => !queue.dropPending(db, s.id));
    if (!spec) return;
    // a thread's spec with no plan (engine-run): its turn is the lead's to write the plan. The ask waits for this tick's
    // snapshot (planTick: nothing is asked under a usage-limit hold), and no spec behind it starts meanwhile.
    if (threads.needsPlan(spec)) { planTurn = spec.id; return; }
    if (spec.runner === "lead") { leadTurn(spec); return; }
    if (yielded(spec.id)) { // back from its yield: everything it had is still there, and nothing starts a second time
      emit("turn_returned", { spec: spec.id, rows: [["specs", { ...spec, state: "running", updated_at: now() }]], text: spec.id });
      return;
    }
    const added = lastEvent(spec.id, "spec_added");
    if (added && added.detail.queued) { // a queue's spec whose plan no longer compiles is handed to the lead; its turn comes on the next tick
      try { plan(spec); } catch (e) {
        const reason = String((e && e.message) || e);
        emit("handed_to_lead", { spec: spec.id, rows: [["specs", { ...spec, runner: "lead", updated_at: now() }]], reason, text: reason });
        return;
      }
    }
    startSpec(spec);
  }

  function startSpec(spec) {
    const compiled = plan(spec); // a plan the engine cannot compile is an error before anything starts
    loadVariants(spec); // engine-run specs only: a lead-run spec carries no trial
    metricsStart(spec); // not for a lead-run spec: the lead runs its own (R17)
    const t = now();
    const scaled = policy.scaledBudget(compiled.tasks.length);
    emit("spec_started", { spec: spec.id, rows: [["specs", { ...spec, state: "running", policy_version: policy.POLICY_VERSION, policy_hash: hash, updated_at: t,
      budget_attempts: spec.budget_attempts == null ? scaled.attempts : spec.budget_attempts,
      budget_tokens: spec.budget_tokens == null ? scaled.tokens : spec.budget_tokens }], ...retryRows()],
      text: spec.id });
  }

  // ---- the lead writes the plan (S3 b threads §5) ----

  // A thread's spec with no plan, at its turn, is `planning`: the lead is asked once (the `plan_asked` event is its lead
  // line and the record that it was sent), `engine plan-ready` hands the plan back, and the spec then starts as any
  // engine-run spec. It holds the turn, runs no job and never reaches the strategy.
  // The deadline is the row `desk_state` `plan_wait:<spec>` ({deadline, held_since}), so it holds across a restart. A
  // pause, a usage pause or a usage-limit hold stops both clocks: `held_since` is set at its first tick, and at its end
  // the deadline moves by its length. The lead-gone clock is kept in memory: it starts at the first tick with no live
  // lead in the snapshot and starts again from zero after a lead, a hold or an engine restart.
  const planWaitOf = (specId) => parse((get("desk_state", PLAN_KEY + specId) || {}).value) || null;
  const planWaitRow = (specId, w, t) => ["desk_state", { key: PLAN_KEY + specId, value: JSON.stringify(w), updated_at: t }];
  const planRefused = (spec, plan, reason) => emit("plan_refused", { spec: spec.id, rows: [["specs", { ...spec, plan: null, updated_at: now() }]], plan, reason,
    text: `${plan}: ${reason}` });

  // A drained `plan_ready` row: the command checked the plan, and it is checked again here (it may have changed since).
  // A refusal is a `plan_refused` event, which is the lead's line `[Engine] plan refused: <spec>: <reason>`; the deadline stays.
  // The plan, and the checkout the lead wrote it in, are recorded; the spec starts at the next tick (startQueued).
  function onPlanReady(row) {
    const spec = row.spec ? get("specs", row.spec) : null;
    if (!spec || spec.state !== "planning" || spec.plan) return { drop: "no plan is wanted" };
    const p = parse(row.payload) || {};
    const wt = p.worktree && fs.existsSync(p.worktree) ? p.worktree : wtOf(spec);
    const c = p.plan ? compile(readOr(path.resolve(wt, `${p.plan}.tasks.json`), null)) : { error: "no plan named" };
    if (c.error) { planRefused(spec, p.plan || null, c.error); return { drop: c.error }; }
    emit("plan_taken", { spec: spec.id, rows: [["specs", { ...spec, plan: p.plan, worktree: wt, branch: p.branch || spec.branch, updated_at: now() }]],
      plan: p.plan, text: p.plan });
    return undefined;
  }

  // The planning spec whose plan is in: it starts. A plan that no longer compiles is refused, and the lead's time goes on.
  function startPlanned(spec) {
    try { plan(spec); } catch (e) { // plan() names the spec first; the lead line names it once
      const msg = String((e && e.message) || e);
      planRefused(spec, spec.plan, msg.startsWith(`${spec.id}: `) ? msg.slice(spec.id.length + 2) : msg);
      return;
    }
    leadGone.delete(spec.id);
    startSpec(spec);
  }

  // Set aside with a question (retry|drop): the spec leaves the turn, and the queue goes on with the next one.
  function planAside(spec, gone) {
    const min = Math.round((gone ? caps.t_lead_gone_s : caps.t_plan_s) / 60);
    const reason = gone ? `no lead running for ${min} min to write the plan` : `no plan from the lead after ${min} min`;
    leadGone.delete(spec.id);
    if (!park(spec, `${reason}: try again, or drop it?`, "core:plan", { kind: "architect_park", options: "retry|drop", recommendation: PLAN_REC })) return;
    threads.planAside(tctx(), spec, reason);
  }

  // The answer to the plan question, applied at once whoever holds the turn: `retry` needs no turn (the spec is queued
  // again at its place, and asked again at its turn), and `drop` ends a spec that never started. pump leaves it alone.
  function planAnswer(spec, wait) {
    const retry = wait.answer === "retry";
    const outcome = retry ? null : "dropped — no plan";
    emit("signal", { spec: spec.id, rows: [["waits", wait], ["specs", { ...spec, state: retry ? "queued" : "done", outcome, updated_at: now() }]],
      answer: wait.answer, note: wait.note, step: wait.step, question: wait.question, wait: wait.id, kind: wait.kind,
      recommendation: parse(wait.recommendation), answered_at: wait.answered_at, text: `${wait.answer}: ${wait.question}` });
    if (retry) return;
    emit("spec_dropped", { spec: spec.id, outcome, by: "user", text: outcome });
    effects.push(() => recordMetrics(spec, outcome, `metrics_record:${spec.id}`));
    threads.planStopped(tctx(), spec, outcome);
  }

  // After the watchdog's tick, on its snapshot: the ask of the spec startQueued found at its turn, then the clocks of
  // every spec that waits for its plan.
  function planTick() {
    const t = now();
    const read = wctx ? snapshot.read(wctx, t) : null;
    const snap = read && read.project === project ? read : null;
    const held = pausedNow() || usagePaused() || !!(snap && snap.limit_hold);
    const asked = planTurn ? get("specs", planTurn) : null;
    planTurn = null;
    // the drain since startQueued may have ended the spec, or given the turn to an answered park
    if (asked && !held && asked.state === "queued" && threads.needsPlan(asked) && !queue.dropPending(db, asked.id) && !holder()) {
      emit("plan_asked", { spec: asked.id, rows: [["specs", { ...asked, state: "planning", updated_at: t }],
        planWaitRow(asked.id, { deadline: t + caps.t_plan_s, held_since: null }, t)], deadline: t + caps.t_plan_s, text: asked.id });
    }
    // no snapshot says nothing about the lead: the lead-gone clock neither runs nor starts again
    const live = snap ? snap.panes.some((p) => p.role === "lead" && p.state !== "gone") : null;
    for (const spec of all("SELECT * FROM specs WHERE state='planning' ORDER BY position, created_at")) {
      // its plan is in (it starts next tick), is on its way (a plan_ready row not drained yet: no deadline overtakes it),
      // or the spec is being dropped
      if (spec.plan || queue.planPending(db, spec.id) || queue.dropPending(db, spec.id)) continue;
      let w = planWaitOf(spec.id) || { deadline: t + caps.t_plan_s, held_since: null };
      if (held) {
        leadGone.delete(spec.id);
        if (w.held_since === null) emit("plan_held", { spec: spec.id, rows: [planWaitRow(spec.id, { ...w, held_since: t }, t)] });
        continue;
      }
      if (w.held_since !== null) {
        w = { deadline: w.deadline + (t - w.held_since), held_since: null };
        emit("plan_unheld", { spec: spec.id, rows: [planWaitRow(spec.id, w, t)], deadline: w.deadline });
      }
      if (live === true) leadGone.delete(spec.id);
      else if (live === false && !leadGone.has(spec.id)) leadGone.set(spec.id, t);
      if (t >= w.deadline) planAside(spec, false);
      else if (leadGone.has(spec.id) && t - leadGone.get(spec.id) >= caps.t_lead_gone_s) planAside(spec, true);
    }
  }

  // ---- the end of the queue (spec section 11) ----

  // Nothing is runnable: no spec is at work (an open lead turn is; so is a spec that integrates without the turn), none
  // is queued, no parked spec has an answer waiting, no revert waits for its lock and the inbox is empty.
  const atEnd = () => !reverting.size && !active().length && !db.prepare("SELECT 1 FROM specs WHERE state='queued' LIMIT 1").get() && !heldSpecs().length
    && !db.prepare("SELECT 1 FROM inbox WHERE state='new' LIMIT 1").get();
  // A spec of the engine's own that waits on the user and that no end has failed keeps the engine up (engine-keeps-going,
  // decision A1): nothing is runnable, yet the ticks go on (inbox, desk, timers, stale_wait reminders) and an answer
  // resumes the spec within one tick. A lead-run spec is the lead's to end, as for failParked and heldSpecs.
  const parked = () => !!db.prepare(`SELECT 1 FROM specs WHERE state='awaiting_you' AND outcome IS NULL AND ${NOT_LEAD} LIMIT 1`).get();
  // Desk work (a waiting lead ask, an open confirm card, the linger) keeps the engine running after the queue's end; it
  // never holds that end back: the report and the awake off it brings run as soon as nothing of the queue's is left.
  const queueOpen = () => {
    const fin = db.prepare("SELECT MAX(seq) AS s FROM events WHERE kind='queue_finished'").get().s || 0;
    return !!db.prepare("SELECT 1 FROM events WHERE kind='spec_added' AND seq>? AND json_extract(detail, '$.queued')=1 LIMIT 1").get(fin);
  };

  // A spec still parked at a forced end (finish({ force: true }): the user stopped the engine) is completed as failed,
  // but its state, wait, worktree and windows stay: a later signal resumes it, and finalize records it again (R6: this
  // record is its own step kind, with no check). An end that is not forced finds no such spec: it idles instead.
  function failParked() {
    for (const spec of all(`SELECT * FROM specs WHERE state='awaiting_you' AND outcome IS NULL AND ${NOT_LEAD} ORDER BY position, created_at`)) {
      const wait = inbox.openWaitFor(db, spec.id);
      if (!wait) continue;
      const outcome = `failed — awaiting you: ${wait.question}`;
      recordMetrics(spec, outcome, `metrics_record:${spec.id}:parked:${wait.id}`, "metrics_record_parked");
      emit("parked_failed", { spec: spec.id, rows: [["specs", { ...spec, outcome, updated_at: now() }]], question: wait.question, outcome, text: outcome });
    }
  }

  // The report hook is a step keyed per queue end, and never blocks it: a failure is a report_failed event and a
  // queue_finished with no report. A step left at intent runs the hook again (queue.reportHooks gives no reportPath, so the
  // check answers not_done; a hook with a reportPath whose file exists would be taken as done), and the hook must be idempotent.
  async function queueReport() {
    if (!opts.report) return null;
    const fin = db.prepare("SELECT MAX(seq) AS s FROM events WHERE kind='queue_finished'").get().s || 0;
    const key = `queue_report:${fin}`;
    const have = steps.getRow(db, key);
    if (have && have.state === "done") return (parse(have.result) || {}).path || null;
    const ctx = { db, repo, project, tmuxCtl, env, now };
    const desc = { key, spec: null, kind: "queue_report" };
    try {
      steps.begin(db, { ...desc, facts: { path: typeof opts.reportPath === "function" ? opts.reportPath(ctx) : null } }, { now });
      const out = await opts.report(ctx);
      const p = typeof out === "string" && out ? out : null;
      steps.finish(db, desc, { path: p }, { now });
      return p;
    } catch (e) {
      const msg = String((e && e.message) || e).split("\n")[0];
      try { steps.fail(db, steps.getRow(db, key) || desc, msg, { now }); } catch (_) { /* the event below is the record */ }
      emit("report_failed", { error: msg, text: `report failed: ${msg}` });
      return null;
    }
  }

  function policyCheck() {
    for (const s of all(`SELECT * FROM specs WHERE state NOT IN ('queued','done','awaiting_you') AND policy_version IS NOT NULL AND ${NOT_LEAD}`)) {
      if (s.policy_version === policy.POLICY_VERSION && s.policy_hash === hash) continue;
      const tag = (v, h) => `${v}:${String(h).slice(0, 8)}`;
      park(s, `engine rules changed (${tag(s.policy_version, s.policy_hash)}→${tag(policy.POLICY_VERSION, hash)}): continue under the new rules?`, "core:policy", { kind: "policy_change", stored: { policy_version: policy.POLICY_VERSION, policy_hash: hash } });
    }
  }

  function pollBackend() {
    const offered = [];
    for (const ev of backend.poll()) {
      const h = ev.handle || {};
      // by job id when the handle has one (pane ids repeat across processes and tmux restarts). A resumed session's
      // handle carries the job it resumed, with a pane that job never had: that one is matched by pane. An event whose
      // job is known and whose pane is that job's own is for an earlier attempt and is ignored.
      let job;
      if (h.job) {
        const named = get("jobs", h.job);
        if (named && named.state === "running") job = named.pane && h.pane && named.pane !== h.pane ? null : named;
        else if (named && named.pane === h.pane) job = null;
        else job = named ? db.prepare("SELECT * FROM jobs WHERE pane=? AND state='running'").get(h.pane) : null;
      } else {
        job = db.prepare("SELECT * FROM jobs WHERE pane=? AND state='running'").get(h.pane);
      }
      if (!job) continue;
      if (h.session_id && h.session_id !== job.session_id) emit("job_session", { spec: job.spec, job: job.id, rows: [["jobs", { ...job, session_id: h.session_id }]] });
      if (ev.type === "status") {
        status.set(job.id, ev);
        if (lastState.get(job.id) === ev.state) continue; // one row per change of state
        lastState.set(job.id, ev.state);
      } else if (ev.type !== "gone") {
        continue;
      }
      offered.push({ ...ev, handle: { ...h, job: job.id, spec: job.spec } });
    }
    if (offered.length) inbox.workerRows(db, offered, now());
  }

  function fail(e) {
    const msg = String((e && e.message) || e);
    halted = msg;
    inTx = false;
    try { tx(db, () => event(db, { kind: "engine_error", ts: now(), error: msg, text: msg })); } catch (_) { /* the database itself is the error */ }
    try { notify(`[Engine] stopped: ${msg}`); } catch (_) { /* best effort */ }
  }

  // ---- the public face ----

  const E = {
    db,
    get halted() { return halted; },
    get stopAsked() { return stopAsked; },
    // the end written by a stop (after queue_finished): the lead's `[Engine] stopped: by the user`
    cancelStop() { stopAsked = false; },
    recordStop() {
      emit("engine_stopped", { by: "user", text: "by the user" });
      stoppedByUser = true;
      writePause();
      flush();
    },

    addSpec(s) {
      const row = specRow(s);
      emit("spec_added", { spec: row.id, rows: [["specs", row]], text: row.id });
      flush();
      return get("specs", row.id);
    },

    // One tick (spec section 10). After an internal error it does nothing: `engine resume` continues.
    async tick() {
      if (halted || stopped) return;
      ticks += 1;
      try {
        wakeWaiters(); // a run waiting for a lock re-checks now
        for (const l of locks.expire(db, LOCK_MAX_AGE_S, now())) {
          emit("lock_expired", { spec: l.holder, lock: l.name, holder: l.holder, taken_at: l.taken_at, text: `${l.name} lock expired (held by ${l.holder})` });
        }
        pauseTick();
        graceTick();
        startQueued();
        policyCheck();
        inbox.moveDueTimers(db, now());
        pollBackend();
        await pumpAll(); // the commands of an input decided last tick come before the next row
        await drainAll();
        if (deskOn) {
          await desk.afterDrain(dctx, { skip: skipSpec });
          for (const f of effects.splice(0)) await f();
        }
        staleWaits();
        endHeldWithReport();
        retryTells();
        await advance();
        // scheduled runs are not jobs: their windows open and their ends are recorded here, and neither waits for the command
        const sctx = { project, tmuxArgs: opts.tmuxArgs, now: now() };
        schedule.runIntents(db, sctx);
        schedule.finishRuns(db, sctx);
        await closeWindows();
        await dispatch();
        // last, on its own pace (at most once per tick_s), so a close it awaits (up to ~80 s; the next tick, with its
        // inbox and holds, waits for it) holds up nothing of this tick. Its error is one stderr line and never the
        // engine's: the queue goes on with a watchdog that failed a tick.
        if (wctx) {
          try { await watchdog.tick(wctx, now()); } catch (e) { process.stderr.write(`watchdog: ${String((e && e.message) || e).split("\n")[0]}\n`); }
        }
        // the idea threads, on the snapshot the watchdog just read: sessions are started, fed, parked and closed. Its
        // posts are outbox writes, run here. Like the watchdog's, its error is one stderr line.
        // a spec that waits for the lead's plan: asked, and its clocks moved, on that same snapshot
        // Only its own effects (a thread post) run here, and a failing one is one stderr line, never the engine's error;
        // what the watchdog left runs where it did before.
        const mark = effects.length;
        atomic(planTick);
        for (const f of effects.splice(mark)) { try { await f(); } catch (e) { process.stderr.write(`plan: ${String((e && e.message) || e).split("\n")[0]}\n`); } }
        if (lctx) {
          try { await threadLoop.tick(lctx, now()); } catch (e) { process.stderr.write(`threads: ${String((e && e.message) || e).split("\n")[0]}\n`); }
          for (const f of effects.splice(0)) { try { await f(); } catch (e) { process.stderr.write(`threads: ${String((e && e.message) || e).split("\n")[0]}\n`); } }
        }
      } catch (e) {
        fail(e);
      } finally {
        if (!stopped) { writePause(); flush(); }
      }
    },

    // The end of the queue, when nothing is runnable and no spec waits on the user (else false, and nothing is written:
    // the engine idles): an open queue gets its report (opts.report) and its queue_finished. A queue that already has
    // one gets no second. True when the engine may stop too: the desk has no work left.
    // force (`engine stop`): the end is written with specs still parked, each failed with its wait kept. A spec at
    // work, integrating or queued still answers false.
    async finish({ force = false } = {}) {
      if (halted || stopped) return false;
      try {
        if (!atEnd() || (!force && parked())) return false;
        failParked();
        await recordsSettled(); // the engine does not exit with a record in flight (each is bounded by its limit)
        staleWaits(); // the specs just failed leave stale.json here: no tick follows
        if (queueOpen()) {
          const report = await queueReport();
          emit("queue_finished", { report, text: report || "no report" });
        }
        // an open thread, one waiting for a slot or a message not handed over yet is work too: only a running engine serves them
        // (`engine stop` does not wait for them: they are served again at the next start)
        return !(deskOn && (desk.busy(db, now()) || (!force && threads.busy(db))));
      } catch (e) {
        fail(e);
        return false;
      } finally {
        if (!stopped) flush();
      }
    },

    // Resolves when every `metrics record` in flight has settled (each is bounded by its limit): a command that ends the engine
    // without a queue end (`engine resume` with every spec done) waits on it, or stop() would kill the record.
    settled: () => recordsSettled(),

    // The pause between two ticks.
    wait: () => sleep(opts.tickMs === undefined ? TICK_S * 1000 : opts.tickMs),

    // Runs one spec to its outcome in the foreground; a parked spec keeps the engine ticking until it is answered.
    async run(specId) {
      for (;;) {
        await E.tick();
        const s = get("specs", specId);
        if (s && s.state === "done") { await recordsSettled(); return s.outcome; } // the record outlives the tick, not the command
        if (halted) throw new Error(`engine stopped: ${halted}`);
        await E.wait();
      }
    },

    // Recovery (spec section 9), before the first tick of a restarted engine: reconcile intent steps, then look at
    // every job marked running. The ticks that follow fire due timers, drain the inbox and compare the policy.
    async resume() {
      try {
        // a kill between a job's `dispatched` and its step's result: the job's row is the proof the start ran, so the
        // step is finished from it, not left to a window check that cannot answer once the window is gone
        for (const s of all("SELECT * FROM steps WHERE kind='start_worker' AND state='intent'")) {
          const job = get("jobs", (parse(s.result) || {}).job);
          if (job && job.state !== "pending") steps.finish(db, s, { window: job.window, pane: job.pane, job: job.id }, { now });
        }
        const rec = steps.reconcile(db, opts.stepsCtx || { repo, mainRepo: repo, tmuxCtl, session: opts.session, tmuxArgs: opts.tmuxArgs, project, env: opts.env }, { now });
        for (const r of rec.rerun) {
          const sp = r.kind === "metrics_start" && r.spec ? get("specs", r.spec) : null;
          if (sp) metricsStart(sp); // the start never ran
          if (r.kind === "metrics_record" && r.spec && (r.result || {}).outcome !== undefined) { // the record never ran
            const rs = get("specs", r.spec);
            if (rs) recordMetrics(rs, r.result.outcome, r.key);
          }
          if (r.kind === "plist_remove") require("./launchd").rerunPlistRemove(db, r); // the unlink never ran
        }
        for (const p of rec.park) {
          const s = get("steps", p.key);
          if (s && NEVER_PARK.includes(s.kind)) { // measurement and notices never park: the unknown row is failed
            steps.fail(db, s, `could not tell whether ${s.key} ran`, { now });
            continue;
          }
          if (!s || MY_STEPS.includes(s.kind) || s.kind === "gate" || !s.spec) continue; // the core's own rows are simply run again
          const spec = get("specs", s.spec);
          if (spec && spec.state !== "done") park(spec, p.question, `core:step:${p.key}`, { kind: "cannot_tell" });
        }
        // a start_worker step the check found done: its pane is adopted
        for (const s of all("SELECT * FROM steps WHERE kind='start_worker' AND state='done'")) {
          const res = parse(s.result) || {};
          const job = res.reconciled && res.job ? get("jobs", res.job) : null;
          if (!job || job.state !== "pending" || !res.pane) continue;
          const t = now();
          const spec = get("specs", job.spec);
          const running = { ...job, ...jobPaths(spec, job), state: "running", started_at: t, window: res.window, pane: res.pane, base: gitHead(wtOf(spec)) };
          emit("dispatched", { spec: job.spec, job: job.id, rows: deadlineRows(running, detailOf(job), t + HEARTBEAT_S).rows, task: job.task === null ? "-" : job.task,
            window: res.window, tier: job.tier, model: job.model, how: "adopted" });
        }
        // a self-apply a kill cut short: ended green from its commit, or its half-applied patch put back (the restart rule)
        for (const job of all("SELECT * FROM jobs WHERE kind='self_apply' AND state='pending' AND started_at IS NOT NULL ORDER BY rowid")) settleSelfApply(job);
        let watched = 0;
        for (const job of all("SELECT * FROM jobs WHERE state='running' ORDER BY rowid")) {
          const spec = get("specs", job.spec);
          let ok = false;
          if (typeof backend.adopt === "function") {
            try { ok = !!(await backend.adopt({ ...job, worktree: wtOf(spec) }, handleOf(job))); } catch (_) { ok = false; }
          }
          if (keeping(job)) { // the grace goes on: no deadline, so its hold_keep timer stays. A gone window hands over now.
            if (ok) { watched++; emit("adopted", { spec: job.spec, job: job.id }); } else endHeld(job, "gone");
            continue;
          }
          if (ok) { // its heartbeat and no-progress clocks restart now: a status that went stale while the engine was down is not a hang
            watched++;
            const t = now();
            const d = { ...detailOf(job), resumed_at: t, nudged_at: null };
            emit("adopted", { spec: job.spec, job: job.id, rows: deadlineRows(job, d, nextDue(job, d, t)).rows });
            continue;
          }
          // its window is gone for this engine: finished from its report when valid, else a new attempt (the drain decides)
          inbox.insert(db, { source: "worker", source_id: `${job.id}:${job.pane}:gone:resume:${now()}`, spec: job.spec, job: job.id, kind: "gone",
            payload: { pane: job.pane, window: job.window } }, now());
        }
        emit("resumed", { rerun: rec.rerun.map((r) => r.key), parked: rec.park.map((p) => p.key), watched });
        halted = null;
      } catch (e) {
        fail(e);
      } finally {
        flush();
      }
    },

    stop() {
      if (stopped) return;
      stopped = true;
      for (const e of recording.values()) { clearTimeout(e.timer); e.over = true; try { e.child && e.child.kill("SIGKILL"); } catch (_) { /* gone */ } if (e.resolve) e.resolve(); } // the step stays at intent: resume runs it again
      stopping.abort(); // a run in flight ends at its next await: its suite is killed and nothing more is written
      wakeWaiters();
      try { flush(); } catch (_) { /* best effort */ }
      try { db.close(); } catch (_) { /* already closed */ }
      if (readOr(lockFile).split("\n")[0] === String(process.pid)) fs.rmSync(lockFile, { force: true });
    },
  };
  writePause(); // a new engine is not one the user stopped
  return E;
}

module.exports = { PK, start, takeLock, contextTokens, fixStats, tapReset, ciFixBrief, TICK_S, HEARTBEAT_S, NO_PROGRESS_S, NUDGE_GRACE_S, TOOL_LIMIT_S, NEEDS_YOU_PARK_S, HOLD_KEEP_TURN_S };
