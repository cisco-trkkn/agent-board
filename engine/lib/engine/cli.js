"use strict";
// The engine's command line (spec sections 5 and 6): run, status, events, resume, signal, rebuild, the queue's
// enqueue, start, done, drop and set-integration, and merge-branch (the improve loop's merge entry).
// main(argv, io) resolves to the exit code; io = {out, err, cwd} (defaults: stdout, stderr, process.cwd()).
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const crypto = require("node:crypto");
const paths = require("./paths");
const feed = require("./feed");
const { compile } = require("./compile");
const { findPlan, mainRoot } = require("../registry/git");
const { loadConfig, integrationRefusal, DEFAULT_BUDGET } = require("./policy");
const pause = require("./pause");

// node:sqlite prints an experimental warning on load: these load only when a subcommand needs the database, so a
// usage error stays one clean line.
const lazy = (name) => new Proxy({}, { get: (_, k) => require(name)[k] });
const db = lazy("./db");
const inbox = lazy("./inbox");
const rebuild = lazy("./rebuild");
const lead = lazy("./lead");
const queue = lazy("./queue");
const schedule = lazy("./schedule");
const locks = lazy("./locks");
const repoStore = lazy("./repo");
const desk = lazy("../desk");
const deskLead = lazy("../desk/lead");
const watchWaits = lazy("./watchdog/waits");

const SUBS = ["run", "status", "events", "resume", "signal", "rebuild", "enqueue", "start", "done", "drop", "plan-ready", "set-integration", "schedule", "wake", "merge-branch",
  "repo", "inbox-add", "thread", "ask", "question", "say", "pane", "keepalive", "note", "pause", "unpause", "stop"];
const USAGE = `engine: usage: engine <${SUBS.join("|")}> ...\n`;
const ANSWERS = ["approve", "deny", "fail", "retry", "drop"]; // retry|drop: the plan question (core:plan); inbox.signal checks the wait's own options
const OK_OUTCOME = /^(merged|mr|kept)/;
// Bookkeeping events the foreground printer hides: three deadline re-arms per job every two minutes, timer and inbox
// plumbing, session id updates and the step journal's intent/done pair. `engine events` prints everything.
const QUIET = /^(deadline|timer_fired|inbox_.*|job_session|step_intent|step_done)$/;
const TICK_MS_FAKE = 100;

const VALUE_FLAGS = new Set(["--integration", "--batch", "--project", "--backend", "--note", "--script", "--budget-attempts", "--budget-tokens",
  "--runner", "--gate", "--worktree", "--outcome", "--rule", "--skip-if-weekly-usage", "--key", "--proposal", "--session", "--branch",
  "--until", "--for", "--at", "--window", "--thread"]);
const BOOL_FLAGS = new Set(["--push", "--waiting", "--check", "--apply", "--preflight", "--here", "--unfinished", "--dry-run", "--lead", "--keepalive", "--json"]);

// `extra`: value flags only this subcommand takes.
function parseArgs(argv, extra) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (VALUE_FLAGS.has(a) || (extra && extra.has(a))) {
      if (i + 1 >= argv.length || argv[i + 1].startsWith("--")) return { error: `${a} needs a value` };
      flags[a.slice(2)] = argv[++i];
    } else if (BOOL_FLAGS.has(a)) {
      flags[a.slice(2)] = true;
    } else if (a.startsWith("--")) {
      return { error: `unknown option ${a}` };
    } else {
      pos.push(a);
    }
  }
  return { pos, flags };
}

const pad = (n) => String(n).padStart(2, "0");
function hms(ts) {
  const d = new Date(ts * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function iso(ts) { return new Date(ts * 1000).toISOString(); }

function parseJson(s) {
  if (s && typeof s === "object") return s;
  try { return JSON.parse(s); } catch (_) { return {}; }
}

function shortText(detail) {
  const d = detail && typeof detail === "object" ? detail : {};
  for (const k of ["text", "question", "reason", "error", "outcome", "window", "key"]) {
    if (typeof d[k] === "string" && d[k]) return d[k].replace(/\s+/g, " ").slice(0, 140);
  }
  return "";
}

// <HH:MM:SS> <kind> <job or -> <short text>
function eventLine(e) {
  const t = shortText(parseJson(e.detail));
  return `${hms(e.ts)} ${e.kind} ${e.job || "-"}${t ? " " + t : ""}`;
}

function dbExists(project) { return fs.existsSync(paths.dbPath(project)); }

function engineRunning(project) {
  let pid;
  try { pid = parseInt(fs.readFileSync(paths.lockPath(project), "utf8").split("\n")[0], 10); } catch (_) { return false; }
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

function git(dir, args) {
  const r = cp.spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

// The tmux-ctl of this install (the engine lives in its checkout), unless TC_TMUX_CTL says otherwise.
const tmuxCtlPath = () => process.env.TC_TMUX_CTL || path.resolve(__dirname, "../../../bin/tmux-ctl");

// ---- backend and core ------------------------------------------------------------------------------------------

function makeBackend(kind, flags, session, tmuxCtl, project) {
  if (kind === "fake") {
    let script = {};
    if (flags.script) script = JSON.parse(fs.readFileSync(flags.script, "utf8"));
    return { backend: require("./backend/fake").createBackend({ script }), tickMs: TICK_MS_FAKE };
  }
  if (kind === "claude-tmux") {
    if (!session) throw Object.assign(new Error("run it from a tmux session (TC_SESSION is not set)"), { usage: true });
    const tmuxArgs = (process.env.TMUX_DASH_TMUX_ARGS || "").split(/\s+/).filter(Boolean);
    const backend = require("./backend/claude_tmux").createBackend({ session, tmuxCtl, statusDir: paths.statusDir(), tmuxArgs, project });
    return { backend, tmuxArgs };
  }
  throw Object.assign(new Error(`unknown backend ${kind} (claude-tmux|fake)`), { usage: true });
}

// A lead notification: printed in the foreground and published as a feed decision line (the board and the Discord
// bridge show feed lines). `tmux-ctl tell` refuses the lead's window, so it is not used.
function notifier(project, out) {
  return (text) => {
    out(text);
    feed.publish(project, { ts: Date.now() / 1000, spec: null, job: null, kind: "park", detail: { text } });
  };
}

function startCore(ctx, flags, backendKind, extra = {}) {
  const core = require("./core");
  const tmuxCtl = tmuxCtlPath();
  const session = process.env.TC_SESSION || "";
  const { backend, tickMs, tmuxArgs } = makeBackend(backendKind, flags, session, tmuxCtl, ctx.project);
  // the watchdog watches panes: a fake backend (tests, scripts) has none, and its engine reads no snapshot
  const eng = core.start({
    project: ctx.project, repo: ctx.repo, backend, tmuxCtl, session, tmuxArgs, tickMs, backendKind, watchdog: backendKind !== "fake", ...queue.reportHooks, ...extra,
    notify: notifier(ctx.project, ctx.out),
    onEvent: (e) => { if (!QUIET.test(e.kind)) ctx.out(eventLine(e)); },
  });
  return eng;
}

function resolveProject(flags, io) {
  const p = flags.project || process.env.TC_PROJECT;
  if (!p) { io.err("engine: no project: run it from a tmux session or pass --project\n"); return null; }
  return p;
}

// ---- run -------------------------------------------------------------------------------------------------------

function yourTurn(io, spec, why) {
  io.err(`engine: ${why}\n`);
  io.out(`[Engine] your turn: ${spec}`);
  return 3;
}

// --budget-attempts and --budget-tokens as spec columns, or {error}.
function budgetFlags(flags) {
  const budget = {};
  for (const [flag, col] of [["budget-attempts", "budget_attempts"], ["budget-tokens", "budget_tokens"]]) {
    if (flags[flag] === undefined) continue;
    if (!/^[1-9]\d*$/.test(flags[flag])) return { error: `--${flag} needs a positive integer, got ${flags[flag]}` };
    budget[col] = Number(flags[flag]);
  }
  return { budget };
}

// Whether the engine can run the spec from this checkout: {plan} or {why} (spec Error handling).
function planCheck(worktree, spec) {
  const found = findPlan(worktree, spec);
  if (!found) return { why: `no plan names ${spec} on its **Spec:** line` };
  if (found.ref) return { why: `its plan is on branch ${found.ref}, not in this checkout: run from that worktree` };
  const tasksFile = path.resolve(worktree, `${found.path}.tasks.json`);
  const c = compile(fs.existsSync(tasksFile) ? fs.readFileSync(tasksFile, "utf8") : null);
  if (c.error) return { why: `${found.path}: ${c.error}` };
  return { plan: found.path };
}

async function runSpec(eng, specId, io) {
  const stop = () => { eng.stop(); process.exit(130); };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    const outcome = await eng.run(specId);
    io.out(`outcome: ${outcome}`);
    return OK_OUTCOME.test(String(outcome)) ? 0 : 1;
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
  }
}

// `mr` pushes the branch by what it is: asking for it is the consent.
const pushConsent = (flags) => (flags.push || flags.integration === "mr" ? 1 : 0);

async function cmdRun(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length !== 1 || !["merge", "mr", "keep"].includes(p.flags.integration)) {
    io.err(`engine: run: ${p.error || "usage: engine run <spec> --integration merge|mr|keep [--push (implied by mr)] [--batch <id>] [--budget-attempts N] [--budget-tokens N] [--project P] [--backend claude-tmux|fake]"}\n`);
    return 2;
  }
  const spec = p.pos[0];
  const { budget, error } = budgetFlags(p.flags);
  if (error) { io.err(`engine: run: ${error}\n`); return 2; }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  const backendKind = p.flags.backend || "claude-tmux";

  const worktree = git(io.cwd, ["rev-parse", "--show-toplevel"]);
  if (!worktree) { io.err("engine: run: not inside a git checkout\n"); return 2; }
  const specFile = spec.split("#")[0];
  if (!fs.existsSync(path.resolve(worktree, specFile))) { io.err(`engine: run: no such spec file: ${specFile}\n`); return 2; }

  const repo = mainRoot(worktree);
  const refusal = integrationRefusal(loadConfig(repo), p.flags.integration);
  if (refusal) { io.err(`engine: run: ${refusal}\n`); return 2; }

  const found = planCheck(worktree, spec);
  if (found.why) return yourTurn(io, spec, found.why);

  const eng = startCore({ project, repo, out: io.out }, p.flags, backendKind);
  try {
    const have = eng.db.prepare("SELECT * FROM specs WHERE id=?").get(spec);
    if (have && have.state === "done") {
      io.out(`outcome: ${have.outcome}`);
      return OK_OUTCOME.test(String(have.outcome)) ? 0 : 1;
    }
    // one unfinished spec at a time: a spec in awaiting_you that already has an outcome (the end of a queue) is finished
    const other = eng.db.prepare("SELECT id, state FROM specs WHERE id!=? AND state!='done' AND NOT (state='awaiting_you' AND outcome IS NOT NULL) ORDER BY position, created_at LIMIT 1").get(spec);
    if (other) { io.err(`engine: run: ${other.id} is unfinished (${other.state}): use engine resume\n`); return 1; }
    if (have) { io.err(`engine: run: ${spec} is already in the database (${have.state}): use engine resume\n`); return 1; }
    eng.addSpec({
      id: spec, plan: found.plan, worktree, branch: git(worktree, ["branch", "--show-current"]) || null,
      integration: p.flags.integration, push: pushConsent(p.flags), batch: p.flags.batch || null, backend: backendKind, ...budget,
    });
    if (!eng.db.prepare("SELECT 1 FROM specs WHERE id=?").get(spec)) { io.err(`engine: run: could not insert ${spec}\n`); return 1; }
    // the core runs `metrics start` itself, as the metrics_start step, when the spec starts
    return await runSpec(eng, spec, io);
  } finally {
    eng.stop();
  }
}

// ---- status, events --------------------------------------------------------------------------------------------

// `  waiting for the test lock (<spec>)` for a spec whose integrate run waits for a lock (queue-fixes D10), else "".
function lockWait(d, s) {
  if (["done", "awaiting_you", "queued"].includes(s.state)) return "";
  const text = locks.waitingText(d, s.id);
  return text ? `  ${text}` : "";
}

// `  drop refused: <why>` for a spec whose newest refused drop has no later drop waiting for the engine, else "".
function dropRefused(d, s) {
  if (s.state === "done" || d.prepare("SELECT 1 FROM inbox WHERE spec=? AND kind='drop' AND state='new' LIMIT 1").get(s.id)) return "";
  const e = d.prepare("SELECT json_extract(detail, '$.why') AS why FROM events WHERE spec=? AND kind='drop_refused' ORDER BY seq DESC LIMIT 1").get(s.id);
  return e ? `  drop refused: ${e.why}` : "";
}

// The wait of a parked spec that holds an answer not applied yet (engine-keeps-going: answered = settled), else null.
function heldAnswer(d, s) {
  if (s.state !== "awaiting_you") return null;
  const w = inbox.answerableWait(d, s.id);
  return w && w.answered_at !== null ? w : null;
}

// `, waits for <spec>`, naming the turn's holder. Empty when there is none: the tick that applies the answer has not
// run yet.
function waitsFor(d) {
  const h = queue.holder(d);
  return h ? `, waits for ${h.id}` : "";
}

// `holding the queue: moves on in N min` for a parked spec in its grace (engine-hold-grace-wait), else "".
function graceLine(d, s) {
  const g = queue.graceOf(d, s);
  return g ? queue.graceText(g, Date.now() / 1000) : "";
}

// The state `engine status` prints: a parked spec with a held answer reads as answered, one in its grace says how long.
function shownState(d, s) {
  const w = heldAnswer(d, s);
  if (w) return `answered (${w.answer})${waitsFor(d)}`;
  const g = graceLine(d, s);
  return g ? `${s.state}, ${g}` : s.state;
}

// "attempts <spent>/<cap> · tokens <spent>/<cap>" of a spec row; a row without its own cap shows the configured one.
function spendText(d, s, cfg) {
  const b = (cfg && cfg.budget) || DEFAULT_BUDGET;
  const a = s.budget_attempts == null ? b.attempts : s.budget_attempts;
  const t = s.budget_tokens == null ? b.tokens : s.budget_tokens;
  const lower = d.prepare("SELECT 1 FROM jobs WHERE spec=? AND ended_at IS NOT NULL AND started_at IS NOT NULL AND tokens IS NULL LIMIT 1").get(s.id);
  return `attempts ${s.spent_attempts || 0}/${a} · tokens ${s.spent_tokens || 0}/${t}${lower ? " (lower bound)" : ""}`;
}

function configOf(io) {
  try { return loadConfig(mainRoot(git(io.cwd, ["rev-parse", "--show-toplevel"]) || io.cwd)); } catch (_) { return {}; }
}

function cmdStatus(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length > 1) { io.err(`engine: status: ${p.error || "usage: engine status [<spec>] | status --waiting | status --unfinished"}\n`); return 2; }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  if (p.flags.unfinished) { // exit 0 and the spec ids when a queue is unfinished, else exit 1 and nothing
    if (!dbExists(project)) return 1;
    const u = db.open(project);
    let ids;
    try { ids = queue.unfinished(u); } finally { u.close(); }
    for (const id of ids) io.out(id);
    return ids.length ? 0 : 1;
  }
  if (!dbExists(project)) { io.out(p.flags.waiting ? "nothing is waiting" : "no specs"); return 0; }
  const d = db.open(project);
  try {
    if (p.flags.waiting) {
      const rows = d.prepare("SELECT w.*, s.state AS spec_state FROM waits w JOIN specs s ON s.id=w.spec WHERE w.answered_at IS NULL AND s.state='awaiting_you' ORDER BY w.asked_at").all();
      // a held answer closed its wait (R18): the spec is still parked, with nothing left to answer
      const held = d.prepare("SELECT * FROM specs WHERE state='awaiting_you' ORDER BY position, created_at").all()
        .map((s) => heldAnswer(d, s)).filter(Boolean);
      if (!rows.length && !held.length) { io.out("nothing is waiting"); return 0; }
      for (const h of held) {
        io.out(h.spec);
        io.out(`  answered: ${h.answer}${h.note ? ` (${h.note})` : ""}${waitsFor(d)}`);
      }
      for (const w of rows) {
        io.out(w.spec);
        let rec = null;
        try { rec = JSON.parse(w.recommendation); } catch (_) { rec = null; }
        if (rec) io.out(`  I recommend: ${rec.option} (${rec.confidence}): ${rec.why}`);
        io.out(`  question: ${w.question}`);
        io.out(`  options:  ${w.options}`);
        io.out(`  asked at: ${iso(w.asked_at)}`);
        const g = graceLine(d, d.prepare("SELECT * FROM specs WHERE id=?").get(w.spec));
        if (g) io.out(`  ${g}`);
        io.out(`  answer:   tmux-ctl engine signal ${w.spec} ${w.options}`);
      }
      return 0;
    }
    if (p.pos.length === 0) {
      const f = pause.readFile(project);
      if (f && f.stopped_by_user && !engineRunning(project)) io.out("stopped: by the user");
      const cfg = configOf(io);
      for (const l of pause.describe(d, Date.now() / 1000, cfg)) io.out(l);
      const specs = d.prepare("SELECT * FROM specs ORDER BY position, created_at").all();
      if (!specs.length) { io.out("no specs"); return 0; }
      for (const s of specs) io.out(`${s.id}  ${shownState(d, s)}  ${s.outcome || "-"}  ${s.integration}${s.push ? "+push" : ""}  ${spendText(d, s, cfg)}${lockWait(d, s)}${dropRefused(d, s)}`);
      return 0;
    }
    const s = d.prepare("SELECT * FROM specs WHERE id=?").get(p.pos[0]);
    if (!s) { io.err(`engine: status: no such spec ${p.pos[0]}\n`); return 1; }
    io.out(`${s.id}  ${shownState(d, s)}  ${s.outcome || "-"}${lockWait(d, s)}${dropRefused(d, s)}`);
    io.out(`  integration ${s.integration}${s.push ? " +push" : ""}  batch ${s.batch || "-"}  branch ${s.branch || "-"}  worktree ${s.worktree || "-"}`);
    io.out(`  ${spendText(d, s, configOf(io))}`);
    const n = (kind) => d.prepare("SELECT COUNT(*) AS n FROM events WHERE spec=? AND kind=?").get(s.id, kind).n;
    io.out(`  self-applied ${n("self_applied")} · self-apply failed ${n("self_apply_failed")} · reviews skipped ${n("review_skipped")}`);
    io.out("jobs:");
    for (const j of d.prepare("SELECT * FROM jobs WHERE spec=? ORDER BY rowid").all(s.id)) {
      io.out(`  ${j.id}  ${j.state}  ${j.model}/${j.effort}  attempt ${j.attempt}${j.window ? "  " + j.window : ""}`);
    }
    io.out("last events:");
    const last = d.prepare("SELECT * FROM events WHERE spec=? ORDER BY seq DESC LIMIT 8").all(s.id).reverse();
    for (const e of last) io.out(`  ${eventLine(e)}`);
    return 0;
  } finally { d.close(); }
}

function cmdEvents(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length !== 1) { io.err(`engine: events: ${p.error || "usage: engine events <spec>"}\n`); return 2; }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  if (!dbExists(project)) { io.err(`engine: events: no events for ${p.pos[0]}\n`); return 1; }
  const d = db.open(project);
  try {
    const rows = d.prepare("SELECT * FROM events WHERE spec=? ORDER BY seq").all(p.pos[0]);
    if (!rows.length) { io.err(`engine: events: no events for ${p.pos[0]}\n`); return 1; }
    for (const e of rows) io.out(eventLine(e));
    return 0;
  } finally { d.close(); }
}

// ---- resume, signal, rebuild -----------------------------------------------------------------------------------

// The foreground loop of `engine start` and `engine resume`: resume (spec section 9), then tick until nothing is
// runnable and no spec waits on the user (while one does, the engine idles: queue.run). The lead lines are published
// after every tick. Resolves to queue.run's code.
async function runLoop(eng, project, opts = {}) {
  const stop = () => { eng.stop(); process.exit(130); };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    lead.begin(project, eng.db); // before resume and the first drain: nothing older than this start becomes a lead line
    await eng.resume();
    return await queue.run(eng, { project, ...opts });
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
  }
}

async function cmdResume(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length) { io.err(`engine: resume: ${p.error || "usage: engine resume [--project P] [--backend claude-tmux|fake]"}\n`); return 2; }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  if (!dbExists(project)) { io.out("nothing to resume"); return 0; }
  const peek = db.open(project);
  let open;
  let intents;
  try {
    open = peek.prepare("SELECT id, backend FROM specs WHERE state!='done' ORDER BY position, created_at").all();
    intents = peek.prepare("SELECT COUNT(*) AS n FROM steps WHERE state='intent'").get().n;
  } finally { peek.close(); }
  if (!open.length && !intents) { io.out("nothing to resume"); return 0; }
  const repo = mainRoot(git(io.cwd, ["rev-parse", "--show-toplevel"]) || io.cwd);
  const eng = startCore({ project, repo, out: io.out }, p.flags, p.flags.backend || (open[0] || {}).backend || "claude-tmux");
  try {
    if (!open.length) { // every spec is done, but a step (a close_window) was left at intent: reconcile it and stop
      await eng.resume();
      await eng.tick();
      await eng.settled(); // a record the resume ran again finishes before the engine stops
      io.out(`reconciled ${intents} step(s)`);
      return 0;
    }
    // the queue's loop: every runnable spec goes to its outcome, and while a parked spec waits on the user the engine
    // idles until `engine signal` answers it. A spec still `awaiting_you` in the summary below was failed by an earlier
    // forced end (`engine stop`) with its wait kept, or the loop stopped on an error: it is listed with its question.
    let rc = await runLoop(eng, project);
    for (const s of open) {
      const cur = eng.db.prepare("SELECT state, outcome FROM specs WHERE id=?").get(s.id);
      if (cur.state === "done") {
        io.out(`outcome: ${cur.outcome}`);
        if (!OK_OUTCOME.test(String(cur.outcome))) rc = 1;
      } else {
        const w = inbox.openWaitFor(eng.db, s.id);
        io.out(cur.state === "awaiting_you" && w ? `awaiting you: ${s.id}: ${w.question}` : `${s.id}: ${cur.state}`);
      }
    }
    return rc;
  } finally {
    eng.stop();
  }
}

const SIGNAL_USAGE = "usage: engine signal <spec> approve|deny|fail [--note <text>] | engine signal pane:<id> <option>";

// `engine signal pane:<id> <option>`: the answer to a watchdog question (S1 settled point 5). <id> is the pane (or the
// item, or the wait's own id) its card names; the option is one of that question's. The answer is stored at once and
// the engine's next watchdog tick acts on it. Exit 2: no open question for the id, or not one of its options.
function cmdSignalPane(p, io) {
  const [target, option] = p.pos;
  const key = target.slice("pane:".length);
  if (!key || p.flags.note !== undefined) { io.err(`engine: signal: ${SIGNAL_USAGE}\n`); return 2; }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  if (!dbExists(project)) { io.err(`engine: signal: no open watchdog question for ${target}\n`); return 2; }
  const d = db.open(project);
  try {
    const r = watchWaits.answer(d, key, option, Date.now() / 1000);
    if (r.rc !== 0) { io.err(`engine: signal: ${r.msg}\n`); return r.rc; }
  } finally { d.close(); }
  io.out(`signalled ${target}: ${option}`);
  if (!engineRunning(project)) io.out("no engine is running: the answer is acted on when one runs (tmux-ctl engine start)");
  return 0;
}

function cmdSignal(args, io) {
  const p = parseArgs(args);
  if (!p.error && p.pos.length === 2 && p.pos[0].startsWith("pane:")) return cmdSignalPane(p, io);
  if (p.error || p.pos.length !== 2 || !ANSWERS.includes(p.pos[1])) {
    io.err(`engine: signal: ${p.error || SIGNAL_USAGE}\n`);
    return 2;
  }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  const [spec, answer] = p.pos;
  if (!dbExists(project)) { io.err(`engine: signal: no open wait for ${spec}\n`); return 2; }
  const d = db.open(project);
  try {
    const r = inbox.signal(d, spec, answer, p.flags.note, Date.now() / 1000);
    if (r.rc !== 0) { io.err(`engine: signal: ${r.msg}\n`); return r.rc; }
  } finally { d.close(); }
  io.out(`signalled ${spec}: ${answer}`);
  if (!engineRunning(project)) io.out("no engine is running: tmux-ctl engine resume continues it");
  return 0;
}

// ---- the queue: enqueue, start, done, drop (spec section 6) ----------------------------------------------------

const START_RUNNING = 4; // `engine start` when an engine already runs for the project (R5): not a failure for the caller
const ENQUEUE_USAGE = "usage: engine enqueue <spec> --runner lead|engine --integration merge|mr|keep [--push (implied by mr)] --batch <id> [--thread <key>] [--gate <id>] [--worktree <path>] [--budget-attempts N] [--budget-tokens N] [--project P]";

// The real path of a file that need not exist yet: symlinks are resolved in the part that does, and a link to nothing
// is followed to where it leads. `hops` ends a loop of links.
function realPath(file, hops = 0) {
  try { return fs.realpathSync.native(file); } catch (_) { /* something on the way is not there */ }
  const up = path.dirname(file);
  if (up === file) return file;
  let to = null;
  try { to = fs.readlinkSync(file); } catch (_) { /* not a link */ }
  if (to !== null && hops < 40) return realPath(path.resolve(realPath(up, hops), to), hops + 1);
  return path.join(realPath(up, hops), path.basename(file));
}

// Why `file` is not a spec of this project (`{why}`), or its path relative to the top level of the checkout that holds
// it (`{rel}`). The repo is the main checkout of `dir`; `checkout` is the checkout `dir` is in, which for a linked
// worktree may lie outside the main checkout's folder, and comes first so its spec is relative to that worktree. A `dir`
// outside git owns no spec.
function specOf(dir, checkout, file) {
  const inGit = git(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"]) !== null;
  const repo = inGit ? mainRoot(dir) : dir;
  const target = realPath(file);
  const root = inGit ? [checkout, repo].find((r) => r && target.startsWith(realPath(r) + path.sep)) : null;
  return root ? { rel: path.relative(realPath(root), target) } : { why: `${file} is outside ${repo}: enqueue it in its own project` };
}

// Writes one inbox row and nothing else. A spec of this repo that the engine cannot run is queued for the lead, never
// refused: a queue is enqueued unattended, and a refused spec would drop out of it. A spec outside the repo is refused:
// no lead of this project can run it, and it would hold the queue's turn.
// Why a thread's spec is not accepted (planner's call 8: refused, never queued for the lead), or null: the thread is not
// known, or the spec is not a committed, unchanged file of a git checkout.
function threadSpecRefusal(project, key, worktree, rel) {
  if (!dbExists(project)) return `no thread ${key}`;
  const d = db.open(project);
  try { if (!require("../threads/store").get(d, key)) return `no thread ${key}`; } finally { d.close(); }
  if (!worktree) return "a thread's spec must be in a git checkout";
  if (!fs.existsSync(path.resolve(worktree, rel))) return `no such spec file: ${rel}`;
  if (git(worktree, ["ls-files", "--", rel]) !== rel) return `${rel} is not committed: commit it first`;
  if (git(worktree, ["status", "--porcelain", "--", rel])) return `${rel} has uncommitted changes: commit it first`;
  return null;
}

function cmdEnqueue(args, io) {
  const p = parseArgs(args);
  const f = p.flags || {};
  if (p.error || p.pos.length !== 1 || !["lead", "engine"].includes(f.runner) || !["merge", "mr", "keep"].includes(f.integration) || !f.batch) {
    io.err(`engine: enqueue: ${p.error || ENQUEUE_USAGE}\n`);
    return 2;
  }
  const { budget, error } = budgetFlags(f);
  if (error) { io.err(`engine: enqueue: ${error}\n`); return 2; }
  const project = resolveProject(f, io);
  if (!project) return 2;
  const spec = p.pos[0];
  const from = f.worktree ? path.resolve(io.cwd, f.worktree) : io.cwd;
  const worktree = git(from, ["rev-parse", "--show-toplevel"]);
  if (f.worktree && !worktree) { io.err(`engine: enqueue: --worktree ${f.worktree} is not a git checkout\n`); return 2; }
  const found = specOf(from, worktree, path.resolve(io.cwd, spec.split("#")[0]));
  if (found.why) { io.err(`engine: enqueue: ${found.why}\n`); return 2; }
  const stored = found.rel + (spec.includes("#") ? spec.slice(spec.indexOf("#")) : "");
  const refusal = worktree && integrationRefusal(loadConfig(mainRoot(worktree)), f.integration); // no checkout: no engine.json to read
  if (refusal) { io.err(`engine: enqueue: ${refusal}\n`); return 2; }
  const thread = f.thread || process.env.TC_THREAD || null;
  const threadRefusal = thread && threadSpecRefusal(project, thread, worktree, found.rel);
  if (threadRefusal) { io.err(`engine: enqueue: ${threadRefusal}\n`); return 2; }
  let runner = f.runner;
  let why = null;
  let plan = null;
  if (runner === "engine") {
    if (f.gate) why = "a gated spec runs under the lead";
    else if (!worktree) why = "not inside a git checkout";
    else if (!fs.existsSync(path.resolve(worktree, found.rel))) why = `no such spec file: ${found.rel}`;
    else ({ why = null, plan = null } = planCheck(worktree, stored));
    // a thread's spec without a usable plan waits for one (the lead writes it); only a gate sends it to the lead
    if (why && thread && !f.gate) why = null;
    if (why) runner = "lead";
  }
  const d = db.open(project);
  try {
    const bad = repoStore.check(d, worktree || from, "enqueue");
    if (bad) { io.err(`engine: enqueue: ${stored} is not in ${project}'s repo ${repoStore.shown(bad.stored || "")}\n`); return 2; }
    const have = d.prepare("SELECT state FROM specs WHERE id=?").get(stored);
    if (have) { io.err(`engine: enqueue: ${stored} is already in the database (${have.state})\n`); return 1; }
    // the branch is the spec's own only when its checkout is: --worktree given, or an engine request (enqueued from its worktree)
    queue.enqueue(d, stored, { runner, integration: f.integration, push: pushConsent(f), batch: f.batch, gate: f.gate || null, worktree: worktree || null, ...(thread ? { thread } : {}),
      branch: (worktree && (f.worktree || f.runner === "engine") && git(worktree, ["branch", "--show-current"])) || null, plan, ...budget, ...(why ? { reason: why } : {}) }, Date.now() / 1000);
  } finally { d.close(); }
  if (why) io.err(`engine: enqueue: ${why}: queued for the lead\n`);
  io.out(`queued ${stored} (${runner}${thread && runner === "engine" && !plan ? ", needs a plan" : ""})`);
  return 0;
}

// --preflight: 0 when the lock is free (an always-on engine needs nothing queued); 2 on a repo refusal; 4 when an engine
// already runs (R5: for the caller that is as good as started).
function startRefusal(project, repoDir, save) {
  if (!dbExists(project) && !save) return null;
  const d = db.open(project);
  try {
    const bad = repoStore.check(d, repoDir, "start", { save });
    return bad ? `${repoStore.shown(bad.here || repoDir)} is not ${project}'s repo ${repoStore.shown(bad.stored || "")}: tmux-ctl engine repo <path> resets it` : null;
  } finally { d.close(); }
}

// The keep-alive leaves an engine the user stopped alone: the newest user `engine_stopped` is newer than the newest
// `engine_started` (written by `engine start` itself).
function stoppedByUser(project) {
  if (!dbExists(project)) return false;
  const d = db.open(project);
  try {
    const at = (sql) => d.prepare(sql).get().m;
    const stop = at("SELECT max(ts) m FROM events WHERE kind='engine_stopped' AND json_extract(detail,'$.by')='user'");
    if (stop === null || stop === undefined) return false;
    const started = at("SELECT max(ts) m FROM events WHERE kind='engine_started'");
    return started === null || started === undefined || stop > started;
  } finally { d.close(); }
}

function preflight(project, io, repoDir, keepalive) {
  const refusal = startRefusal(project, repoDir, false);
  if (refusal) { io.err(`engine: start: ${refusal}\n`); return 2; }
  if (engineRunning(project)) { io.err(`engine: start: an engine is already running for ${project}\n`); return START_RUNNING; }
  if (keepalive && stoppedByUser(project)) { io.err("engine: start: stopped by the user: the keep-alive leaves it\n"); return 0; }
  return 0; // the engine stays up with nothing queued: the watchdog and the inbox run every tick
}

async function cmdStart(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length) { io.err(`engine: start: ${p.error || "usage: engine start [--preflight] [--here] [--keepalive] [--project P] [--backend claude-tmux|fake] [--script F]"}\n`); return 2; }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  const repo = mainRoot(git(io.cwd, ["rev-parse", "--show-toplevel"]) || io.cwd);
  if (p.flags.preflight) return preflight(project, io, repo, !!p.flags.keepalive);
  const running = () => { io.err(`engine: start: an engine is already running for ${project}\n`); return START_RUNNING; };
  if (engineRunning(project)) return running();
  const refusal = startRefusal(project, repo, true);
  if (refusal) { io.err(`engine: start: ${refusal}\n`); return 2; }
  let eng;
  try { eng = startCore({ project, repo, out: io.out }, p.flags, p.flags.backend || "claude-tmux"); } catch (e) {
    if (/^engine already running/.test(String(e && e.message))) return running(); // another start took the lock in between
    throw e;
  }
  try {
    db.event(eng.db, { kind: "engine_started", ts: Date.now() / 1000, text: "engine started" });
    const rc = await runLoop(eng, project, { alwaysOn: true, onFinished: () => io.out("queue finished") });
    if (rc === 1) io.out("engine stopped: tmux-ctl engine start continues it");
    return rc;
  } finally {
    eng.stop();
  }
}

function cmdRepo(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length !== 1) { io.err(`engine: repo: ${p.error || "usage: engine repo <path> [--project P]"}\n`); return 2; }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  const dir = path.resolve(io.cwd, p.pos[0]);
  const common = repoStore.commonDir(dir);
  if (!common) { io.err(`engine: repo: ${p.pos[0]} is not a git checkout\n`); return 2; }
  const d = db.open(project);
  try {
    const busy = d.prepare("SELECT id, state FROM specs WHERE state NOT IN ('done','awaiting_you') ORDER BY position LIMIT 1").get();
    if (busy) { io.err(`engine: repo: ${busy.id} is ${busy.state}: reset the repo when nothing is queued or running\n`); return 1; }
    repoStore.record(d, common, "user");
  } finally { d.close(); }
  io.out(`${project}'s repo is ${repoStore.shown(common)}`);
  return 0;
}

function cmdDone(args, io) {
  const p = parseArgs(args);
  const usage = () => { io.err(`engine: done: ${p.error || "usage: engine done <spec> --outcome <text> [--branch <branch>] | engine done --lead"}\n`); return 2; };
  if (p.flags.lead) { // the on-demand lead declares its ask finished: only then does the desk wrap a free-form one up
    if (p.error || p.pos.length || p.flags.outcome || p.flags.branch) return usage();
    const project = resolveProject(p.flags, io);
    if (!project) return 2;
    const refusal = (d) => (deskLead.active(d) ? null : NO_LEAD);
    if (!dbExists(project)) { io.err(`engine: done: ${NO_LEAD}\n`); return 1; }
    const rc = leadRow(io, "lead_done", {}, project, refusal, "done");
    if (rc === 0) io.out("noted: the desk wraps you up once you have been idle at your prompt for 10 minutes");
    return rc;
  }
  if (p.error || p.pos.length !== 1 || !p.flags.outcome) return usage();
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  const spec = p.pos[0];
  if (!dbExists(project)) { io.err(`engine: done: no lead turn open for ${spec}\n`); return 2; }
  const d = db.open(project);
  try {
    const r = queue.done(d, spec, p.flags.outcome, Date.now() / 1000, p.flags.branch);
    if (r.rc !== 0) { io.err(`engine: done: ${r.msg}\n`); return r.rc; }
  } finally { d.close(); }
  io.out(`done ${spec}: ${p.flags.outcome}`);
  if (!engineRunning(project)) io.out("no engine is running: tmux-ctl engine start continues the queue");
  return 0;
}

const DROP_USAGE = 'usage: engine drop <spec> --outcome "<text starting with failed, kept, merged or dropped>" [--project P]';
const DROP_OUTCOME = /^(failed|kept|merged|dropped)\b/;

// Ends a queued, parked or lead-run spec with the user's outcome: one inbox row, which the engine drains. A pending answer
// of the spec is not applied.
function cmdDrop(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length !== 1 || !DROP_OUTCOME.test(p.flags.outcome || "")) {
    io.err(`engine: drop: ${p.error ? `${p.error}: ` : ""}${DROP_USAGE}\n`);
    return 2;
  }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  const spec = p.pos[0];
  if (!dbExists(project)) { io.err(`engine: drop: ${spec} is not in the queue\n`); return 1; }
  const d = db.open(project);
  try {
    const r = queue.drop(d, spec, p.flags.outcome, Date.now() / 1000);
    if (r.rc !== 0) { io.err(`engine: drop: ${r.msg}\n`); return r.rc; }
  } finally { d.close(); }
  io.out(`drop of ${spec} sent: the engine applies it at its next tick; engine status and the feed show the result`);
  if (!engineRunning(project)) io.out("no engine is running: tmux-ctl engine start applies the drop");
  return 0;
}

const PLAN_READY_USAGE = "usage: engine plan-ready <spec> [--project P]";

// The lead hands over the plan of a spec that is `planning` (`[Engine] plan wanted: <spec>`), from the checkout it wrote
// it in: the check of an enqueue with a plan (planCheck), the plan and its tasks committed and unchanged, and `registry
// validate`. One inbox row; the core checks the plan again when it drains it, records the checkout and starts the spec.
function cmdPlanReady(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length !== 1) { io.err(`engine: plan-ready: ${p.error || PLAN_READY_USAGE}\n`); return 2; }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  const spec = p.pos[0];
  const refuse = (why) => { io.err(`engine: plan-ready: ${why}\n`); return 1; };
  if (!dbExists(project)) return refuse(`${spec} is not in the queue`);
  const d = db.open(project);
  try {
    const state = queue.planRefusal(d, spec);
    if (state) return refuse(state);
    const worktree = git(io.cwd, ["rev-parse", "--show-toplevel"]);
    if (!worktree) return refuse("not inside a git checkout: run it from the spec's worktree");
    const bad = repoStore.check(d, worktree, "plan-ready"); // as `engine enqueue`: a checkout of another repo is not the spec's
    if (bad) return refuse(`${spec} is not in ${project}'s repo ${repoStore.shown(bad.stored || "")}`);
    const found = planCheck(worktree, spec);
    if (found.why) return refuse(found.why);
    for (const rel of [found.plan, `${found.plan}.tasks.json`]) {
      if (git(worktree, ["ls-files", "--", rel]) !== rel) return refuse(`${rel} is not committed: commit it first`);
      if (git(worktree, ["status", "--porcelain", "--", rel])) return refuse(`${rel} has uncommitted changes: commit it first`);
    }
    const lines = [];
    let rc;
    try { rc = require("../registry/validate").main([found.plan], { cwd: worktree, out: (l) => lines.push(l) }); } catch (e) {
      return refuse(`registry validate: ${String((e && e.message) || e).split("\n")[0]}`);
    }
    if (rc) return refuse(`registry validate: ${lines[0] || `exit ${rc}`}`);
    const n = d.prepare("SELECT COUNT(*) AS n FROM inbox WHERE spec=? AND source='user' AND kind='plan_ready'").get(spec).n;
    inbox.insert(d, { source: "user", source_id: n ? `plan_ready:${spec}#${n + 1}` : `plan_ready:${spec}`, spec, kind: "plan_ready",
      payload: { plan: found.plan, worktree, branch: git(worktree, ["branch", "--show-current"]) || null } }, Date.now() / 1000);
    io.out(`plan of ${spec} sent: ${found.plan}; the engine checks it again and starts the spec at its next ticks`);
  } finally { d.close(); }
  if (!engineRunning(project)) io.out("no engine is running: tmux-ctl engine start takes the plan");
  return 0;
}

const SET_INTEGRATION_USAGE = "usage: engine set-integration <spec> merge|mr|keep [--push (implied by mr)] [--project P]";

// Changes a queued spec's integration and push: one inbox row, which the engine drains. engine.json `integrations`
// refuses a value as it does for `engine enqueue`; push is `--push`, or implied by mr, else 0.
function cmdSetIntegration(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length !== 2 || !["merge", "mr", "keep"].includes(p.pos[1])) {
    io.err(`engine: set-integration: ${p.error ? `${p.error}: ` : ""}${SET_INTEGRATION_USAGE}\n`);
    return 2;
  }
  const [spec, integration] = p.pos;
  const top = git(io.cwd, ["rev-parse", "--show-toplevel"]);
  const refusal = top && integrationRefusal(loadConfig(mainRoot(top)), integration); // no checkout: no engine.json to read
  if (refusal) { io.err(`engine: set-integration: ${refusal}\n`); return 2; }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  if (!dbExists(project)) { io.err(`engine: set-integration: ${spec} is not in the queue\n`); return 2; }
  const push = pushConsent({ push: p.flags.push, integration });
  let lead = false;
  const d = db.open(project);
  try {
    const r = queue.setIntegration(d, spec, integration, push, Date.now() / 1000);
    if (r.rc !== 0) { io.err(`engine: set-integration: ${r.msg}\n`); return r.rc; }
    lead = d.prepare("SELECT runner FROM specs WHERE id=?").get(spec).runner === "lead";
  } finally { d.close(); }
  io.out(`set-integration of ${spec} sent: ${integration}${push ? " with push" : ""}; the engine applies it at its next tick`);
  if (lead) io.out(`${spec} is lead-run: the lead integrates from its task's metadata.queue, not from the engine; set "integration": "${integration}" and "push": ${!!push} there too`);
  if (!engineRunning(project)) io.out("no engine is running: tmux-ctl engine start applies the change");
  return 0;
}

// `engine stop`: one inbox row asking the running engine to end its idle queue on purpose. Refused with no engine, or
// while a spec is at work, integrating or queued (the core asks the same question again when it drains the row).
function cmdStop(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length) { io.err(`engine: stop: ${p.error || "usage: engine stop [--project P]"}\n`); return 2; }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  if (!dbExists(project) || !engineRunning(project)) { io.err(`engine: stop: no engine is running for ${project}\n`); return 1; }
  const d = db.open(project);
  try {
    const why = queue.stopRefusal(d);
    if (why) { io.err(`engine: stop: ${why}\n`); return 1; }
    inbox.insert(d, { source: "user", source_id: `stop:${crypto.randomUUID()}`, kind: "stop", payload: {} }, Date.now() / 1000);
  } finally { d.close(); }
  io.out("stop asked");
  return 0;
}

// `engine pause` / `engine unpause` (engine-desk-controls Parts 3, 5): one inbox row the engine applies, now when it runs,
// else at its next start. Plain pause holds until unpause; --until HH:MM (local, next occurrence) or --for <n>h|<n>m end
// it; --at <1-100>|off [--window weekly|5h] sets a usage threshold instead.
const PAUSE_USAGE = "usage: engine pause [--until HH:MM | --for <n>h|<n>m | --at <1-100>|off [--window weekly|5h]] [--project P]";
const NOT_RUNNING_PAUSE = "no engine is running: it applies at the next tmux-ctl engine start";
function pauseRow(project, kind, payload, io) {
  if (!dbExists(project)) { io.err(`engine: ${kind === "resume" ? "unpause" : "pause"}: no engine database for ${project}\n`); return 1; }
  const d = db.open(project);
  try { inbox.insert(d, { source: "user", source_id: `${kind}:${crypto.randomUUID()}`, kind, payload }, Date.now() / 1000); } finally { d.close(); }
  if (!engineRunning(project)) io.out(NOT_RUNNING_PAUSE);
  return 0;
}
function cmdPause(args, io) {
  const p = parseArgs(args);
  const usage = (why) => { io.err(`engine: pause: ${why || PAUSE_USAGE}\n`); return 2; };
  if (p.error || p.pos.length) return usage(p.error);
  const f = p.flags;
  const timed = [f.until, f.for].filter((v) => v !== undefined);
  if (timed.length > 1 || (timed.length && f.at !== undefined) || (f.window !== undefined && f.at === undefined)) return usage();
  const t = Date.now() / 1000;
  let kind = "pause";
  let payload = {};
  if (f.at !== undefined) {
    const at = f.at === "off" ? "off" : /^(100|[1-9][0-9]?)$/.test(f.at) ? Number(f.at) : null;
    const window = f.window === undefined ? "weekly" : f.window;
    if (at === null || !["weekly", "5h"].includes(window)) return usage();
    kind = "threshold";
    payload = { at, window };
  } else if (timed.length) {
    const okShape = f.until !== undefined ? /^[0-9]{1,2}:[0-9]{2}$/.test(f.until) : /^[0-9]{1,4}[hm]$/.test(f.for);
    const until = okShape ? pause.parseWhen(timed[0], t) : null;
    if (until === null) return usage(`not a time: ${timed[0]}`);
    payload = { until };
  }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  const rc = pauseRow(project, kind, payload, io);
  if (rc === 0) io.out(kind === "threshold" ? `threshold sent: ${payload.window} ${payload.at === "off" ? "off" : `${payload.at}%`}`
    : `pause sent${payload.until ? `: until ${pause.fmt(payload.until, t)}` : ""}`);
  return rc;
}
function cmdUnpause(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length) { io.err(`engine: unpause: ${p.error || "usage: engine unpause [--project P]"}\n`); return 2; }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  const rc = pauseRow(project, "resume", {}, io);
  if (rc === 0) io.out("unpause sent");
  return rc;
}

const SCHEDULE_USAGE ="usage: engine schedule add <name> --rule \"<rule>\" [--skip-if-weekly-usage <0-100|none>] -- <command...> | list | rm <name> | run-now <name> | migrate [--dry-run]";
const lt = (n) => String(n).padStart(2, "0");
// Local time as YYYY-MM-DD HH:MM.
function localTime(ts) {
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${lt(d.getMonth() + 1)}-${lt(d.getDate())} ${lt(d.getHours())}:${lt(d.getMinutes())}`;
}

// The words after the first `--` are the command, never flags.
async function cmdSchedule(args, io) {
  const cut = args.indexOf("--");
  const head = cut < 0 ? args : args.slice(0, cut);
  const words = cut < 0 ? [] : args.slice(cut + 1);
  const p = parseArgs(head);
  const usage = (why) => { io.err(`engine: schedule: ${why || SCHEDULE_USAGE}\n`); return 2; };
  if (p.error) return usage(`${p.error}\n${SCHEDULE_USAGE}`);
  const [verb, name, ...extra] = p.pos;
  if (!["add", "list", "rm", "run-now", "migrate"].includes(verb) || extra.length) return usage();
  if (verb === "migrate") {
    if (name || words.length) return usage();
    const dry = !!p.flags["dry-run"];
    const project = dry ? (p.flags.project || process.env.TC_PROJECT || null) : resolveProject(p.flags, io);
    if (!dry && !project) return 2;
    return await require("./launchd").migrate({ dryRun: dry, project, io });
  }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  if (verb === "add") {
    const f = p.flags;
    if (!name || !f.rule || !words.length || !words.join("").length) return usage();
    let skip = 85;
    if (f["skip-if-weekly-usage"] !== undefined) {
      const v = f["skip-if-weekly-usage"];
      if (v === "none") skip = null;
      else if (/^\d+$/.test(v) && Number(v) <= 100) skip = Number(v);
      else return usage();
    }
    const command = words.length === 1 ? words[0] : schedule.shellJoin(words);
    const cwd = git(io.cwd, ["rev-parse", "--show-toplevel"]) || io.cwd;
    const d = db.open(project);
    try {
      const now = Date.now() / 1000;
      let r;
      try { r = schedule.add(d, { name, rule: f.rule, command, skip_if_weekly_usage: skip, cwd }, now); } catch (e) {
        if (e.code === "bad_input") return usage(`${e.message}\n${SCHEDULE_USAGE}`);
        io.err(`engine: schedule: ${e.message}\n`);
        return 1;
      }
      if (r.status === "unchanged") io.out(`unchanged ${name}`);
      else io.out(`added ${name}: ${f.rule.trim()}, next ${localTime(r.due_at)}`);
      return 0;
    } finally { d.close(); }
  }
  if (words.length) return usage();
  if (verb === "list" && name) return usage();
  if ((verb === "rm" || verb === "run-now") && !name) return usage();
  if (verb === "run-now") return await runNow(project, name, io);
  if (!dbExists(project)) {
    if (verb === "list") { io.out("no schedules"); return 0; }
    io.err(`engine: schedule: no schedule ${name}\n`);
    return 1;
  }
  const d = db.open(project);
  try {
    if (verb === "list") {
      const rows = schedule.list(d);
      if (!rows.length) io.out("no schedules");
      for (const r of rows) io.out(`${r.name}  ${r.rule}  next ${localTime(r.due_at)}  ${r.command}`);
      return 0;
    }
    try { schedule.rm(d, name, Date.now() / 1000); } catch (e) { io.err(`engine: schedule: ${e.message}\n`); return 1; }
    io.out(`removed ${name}`);
    return 0;
  } finally { d.close(); }
}

// Inserts the run-now row (spec 14). With no engine running the short pass of `engine wake` for this project runs it now
// and waits like a wake; with one running, its next tick drains the row.
async function runNow(project, name, io) {
  if (!dbExists(project)) { io.err(`engine: schedule: no schedule ${name}\n`); return 1; }
  const d = db.open(project);
  try {
    const cur = d.prepare("SELECT * FROM timers WHERE id=? AND kind='schedule'").get(`schedule:${name}`);
    if (!cur || cur.fired_at !== null) { io.err(`engine: schedule: no schedule ${name}\n`); return 1; }
    const t = Date.now() / 1000;
    const payload = { ...JSON.parse(cur.payload), force: true };
    inbox.insert(d, { source: "schedule", source_id: `${name}@now:${Math.floor(t)}`, kind: "run", payload }, t);
  } finally { d.close(); }
  if (engineRunning(project)) { io.out(`queued for the running engine: ${name}`); return 0; }
  return await require("./wake").run({ io, project });
}

async function cmdWake(args, io) {
  if (!args.length) return await require("./wake").run({ io });
  const sub = args[0];
  if (args.length > 1 || !["install", "status", "uninstall"].includes(sub)) { io.err("engine: wake: usage: engine wake [install|status|uninstall]\n"); return 2; }
  return require("./launchd")[sub](io);
}

function cmdKeepalive(args, io) {
  const p = parseArgs(args);
  const verb = p.pos[0];
  if (p.error || p.pos.length !== 1 || !["install", "status", "uninstall"].includes(verb)) {
    io.err(`engine: keepalive: ${p.error || "usage: engine keepalive install|status|uninstall [--project P] [--session S]"}\n`);
    return 2;
  }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  const repo = mainRoot(git(io.cwd, ["rev-parse", "--show-toplevel"]) || io.cwd);
  const o = { project, session: p.flags.session || project, repo };
  const ld = require("./launchd");
  return verb === "install" ? ld.keepAliveInstall(io, o) : verb === "status" ? ld.keepAliveStatus(io, o) : ld.keepAliveUninstall(io, o);
}

function cmdRebuild(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length || !!p.flags.check === !!p.flags.apply) {
    io.err(`engine: rebuild: ${p.error || "usage: engine rebuild --check|--apply"}\n`);
    return 2;
  }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  if (!dbExists(project)) { io.err("engine: rebuild: no database for this project\n"); return 2; }
  if (p.flags.check) {
    const r = rebuild.check(project);
    for (const line of r.diffs) io.out(line);
    io.out(r.rc === 0 ? "replay matches the live tables" : `${r.diffs.length} difference(s) between the replay and the live tables`);
    return r.rc;
  }
  const r = rebuild.apply(project);
  if (r.rc !== 0) { io.err(`engine: rebuild: ${r.msg}\n`); return r.rc; }
  io.out(`tables rebuilt from the events; backup ${r.backup}`);
  return 0;
}

// ---- merge-branch: the improve loop's one write to main (improve plan Task 10) -------------------------------------------

const MERGE_WAITING = 3; // the live checkout is mid-change or off the target branch: nothing was written, ask again later

// Exit 0 `merged <branch>: <sha>`; 2 refused (`protected path <p>`) or usage; 3 waiting; 1 failed (a rebase conflict).
function cmdMergeBranch(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length !== 1 || !p.flags.key || !p.flags.proposal) {
    io.err(`engine: merge-branch: ${p.error || "usage: engine merge-branch <branch> --key <key> --proposal <id> [--project P]"}\n`);
    return 2;
  }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  const top = git(io.cwd, ["rev-parse", "--show-toplevel"]);
  if (!top) { io.err("engine: merge-branch: not inside a git checkout\n"); return 2; }
  const d = db.open(project);
  try {
    const r = require("./integrate").mergeBranch({ db: d, repo: mainRoot(top), tmuxCtl: tmuxCtlPath(), project },
      { branch: p.pos[0], key: p.flags.key, proposal: p.flags.proposal });
    if (r.outcome === "merged") { io.out(`merged ${p.pos[0]}: ${r.commit}`); return 0; }
    io.err(`engine: merge-branch: ${r.outcome === "waiting" ? "waiting: " : ""}${r.why}\n`);
    return r.outcome === "refused" ? 2 : r.outcome === "waiting" ? MERGE_WAITING : 1;
  } finally { d.close(); }
}

// ---- the desk's writers (desk spec §2, §4): one inbox row each, nothing else -------------------------------------

const SNOWFLAKE = /^[0-9]{5,25}$/;
const readStdin = (io) => (typeof io.stdin === "function" ? io.stdin() : fs.readFileSync(0, "utf8"));

// The bridge's path in: `engine inbox-add --source user|button|bridge --source-id <id> [--kind K]`, the row's payload as
// JSON on stdin. A repeated delivery (the same source id) is one row. Prints `added` or `duplicate`, then `engine not
// running` when no engine runs (the bridge then asks the user with a Start prompt).
// `--kind` marks an idea thread's row (S3 b threads §2); without it a user row is a home message and a button row a tap.
// Each kind has one source. `thread_refresh` and `plan_ready` rows have commands of their own.
const THREAD_KINDS = { thread_message: "user", thread_opened: "bridge", thread_deleted: "bridge" };
const INBOX_FLAGS = new Set(["--source", "--source-id", "--kind"]);
const INBOX_USAGE = "usage: engine inbox-add --source user|button|bridge --source-id <id> [--kind thread_message|thread_opened|thread_deleted] [--project P] < payload.json";
const str = (v, max) => typeof v === "string" && v.length <= max;

// Real paths on both sides, so that a link cannot point out of the folder. `.native` resolves `..` after a link as the
// system does when it opens the file; the plain realpathSync drops `link/..` from the text first.
function inThreadFiles(dir, f) {
  if (!f || typeof f.name !== "string" || !Number.isInteger(f.size) || f.size < 0 || typeof f.path !== "string" || !path.isAbsolute(f.path)) return false;
  try {
    const real = fs.realpathSync.native(f.path);
    return real.startsWith(fs.realpathSync.native(dir) + path.sep) && fs.statSync(real).isFile();
  } catch (_) { return false; } // a file or folder that is not there
}

// What is wrong with a thread row, or null. Whether the key has a thread is the core's check: it drops the row.
function threadRefusal(kind, sid, p, project) {
  const { KEY_RE, dirOf } = require("../threads/store");
  if (typeof p.thread_key !== "string" || !KEY_RE.test(p.thread_key)) return "thread_key is idea:<slug>";
  if (kind !== "thread_message") {
    return SNOWFLAKE.test(String(p.thread_id)) && sid === `${kind.slice("thread_".length)}:${p.thread_id}` ? null
      : `a ${kind} payload is {thread_key, thread_id}, and its source id is ${kind.slice("thread_".length)}:<thread_id>`;
  }
  const shape = "a thread_message payload is {thread_key, message_id (the source id), author_id, text, ts, reply_card?, files: [{path, name, size}]}";
  if (!SNOWFLAKE.test(sid) || p.message_id !== sid || !p.author_id || !str(p.author_id, 30) || !str(p.text, 4000) || !Number.isFinite(p.ts)
    || !replyCard(p.reply_card) || !Array.isArray(p.files)) return shape;
  if (p.files.length > 10) return "more than 10 files";
  if (!p.text && !p.files.length) return "a message has a text or a file";
  const dir = path.join(dirOf(project, p.thread_key), "files");
  return p.files.every((f) => inThreadFiles(dir, f)) ? null : `every file is {path, name, size} and lies in ${dir}`;
}

const replyCard = (v) => v === undefined || v === null || /^c[0-9]{1,9}$/.test(v);

function cmdInboxAdd(args, io) {
  const usage = (why) => { io.err(`engine: inbox-add: ${why || INBOX_USAGE}\n`); return 2; };
  const q = parseArgs(args, INBOX_FLAGS);
  if (q.error || q.pos.length) return usage(q.error);
  const { source, kind } = q.flags;
  const sid = String(q.flags["source-id"]);
  const known = kind === undefined ? ["user", "button"].includes(source) && SNOWFLAKE.test(sid)
    : Object.hasOwn(THREAD_KINDS, kind) && THREAD_KINDS[kind] === source;
  if (!known) return usage();
  const project = resolveProject(q.flags, io);
  if (!project) return 2;
  let payload;
  try { payload = JSON.parse(readStdin(io)); } catch (_) { return usage("the payload on stdin is not JSON"); }
  if (!payload || typeof payload !== "object") return usage("the payload is not an object");
  if (kind !== undefined) {
    const why = threadRefusal(kind, sid, payload, project);
    if (why) return usage(why);
  } else {
    const ok = str(String(payload.message_id ?? ""), 30) && str(String(payload.author_id ?? ""), 30)
      && (source === "user" ? str(payload.text, 4000) && replyCard(payload.reply_card)
        : str(payload.custom_id, 100) && payload.custom_id.startsWith("ab:desk:"));
    if (!ok) return usage(`a ${source} payload is {${source === "user" ? "text, message_id, author_id, reply_card?" : "custom_id (ab:desk:…), message_id, author_id"}}`);
  }
  const d = db.open(project);
  let dup;
  try {
    dup = !!d.prepare("SELECT 1 FROM inbox WHERE source=? AND source_id=?").get(source, sid);
    inbox.insert(d, { source, source_id: sid, kind: kind || (source === "user" ? "message" : "tap"), payload }, Date.now() / 1000);
  } finally { d.close(); }
  io.out(dup ? "duplicate" : "added");
  if (!engineRunning(project)) io.out("engine not running");
  return 0;
}

// ---- idea threads (S3 b threads): `engine thread list [--json]` and `engine thread refresh [--thread <key>]` -----------------

const THREAD_USAGE = "usage: engine thread list [--json] | engine thread refresh [--thread <key>] [--project P] (--thread defaults to TC_THREAD)";

// The threads as the table has them, read-only: no database, or one from before the threads, has none, and nothing is created or migrated.
function readThreads(project) {
  if (!dbExists(project)) return [];
  const d = new (require("node:sqlite").DatabaseSync)(paths.dbPath(project), { readOnly: true });
  try {
    return d.prepare("SELECT t.key, t.state, t.state_since AS since, t.pane, t.spec, " +
      "(SELECT COUNT(*) FROM thread_messages m WHERE m.key = t.key AND m.state != 'delivered') AS waiting " +
      "FROM threads t ORDER BY t.created_at, t.rowid").all().map((r) => ({ ...r }));
  } catch (e) {
    if (/no such table/.test(String(e.message))) return [];
    throw e;
  } finally { d.close(); }
}

function threadList(q, project, io) {
  const rows = readThreads(project);
  if (q.flags.json) io.out(JSON.stringify(rows));
  else if (!rows.length) io.out("no threads");
  else for (const r of rows) io.out([r.key, r.state, new Date(r.since * 1000).toISOString(), r.pane || "-", r.spec || "-", r.waiting].join("\t"));
  return 0;
}

// One `thread_refresh` row for an active thread; the desk turns it into a park that reopens at once. Two rows before the
// engine reads them are one refresh (desk/threads onRefresh), so a second ask is not refused while the thread is active.
function threadRefresh(q, project, io) {
  const key = q.flags.thread || process.env.TC_THREAD;
  if (!key) { io.err(`engine: thread: ${THREAD_USAGE}\n`); return 2; }
  const none = () => { io.err(`engine: thread: no thread ${key}\n`); return 1; };
  if (!dbExists(project)) return none();
  const d = db.open(project);
  let state;
  try {
    state = db.tx(d, () => {
      const t = require("../threads/store").get(d, key);
      if (!t) return null;
      if (t.state === "active") inbox.insert(d, { source: "user", source_id: require("node:crypto").randomUUID(), kind: "thread_refresh", payload: { thread_key: key } }, Date.now() / 1000);
      return t.state;
    });
  } finally { d.close(); }
  if (state === null) return none();
  if (state !== "active") { io.err(`engine: thread: ${key} is ${state}: only an active thread can refresh\n`); return 1; }
  if (!engineRunning(project)) io.out("no engine is running: the refresh waits for the engine's next start");
  return 0;
}

function cmdThread(args, io) {
  const [verb, ...rest] = args;
  const q = parseArgs(rest);
  if (q.error || q.pos.length || !["list", "refresh"].includes(verb)) { io.err(`engine: thread: ${q.error ? `${q.error}; ` : ""}${THREAD_USAGE}\n`); return 2; }
  const project = resolveProject(q.flags, io);
  if (!project) return 2;
  return verb === "list" ? threadList(q, project, io) : threadRefresh(q, project, io);
}

// The on-demand lead's calls: `ask --lead "<q>" --option a --option b [--recommend a --why "<r>"]`,
// `say "<line>"`, `note --file <path>`, `done --lead`. Each is one `lead` row; the desk drops it when no on-demand lead runs.
// `refusal(db)` is read in the insert's own transaction: a reason it returns is printed, and no row is written (exit 1).
function leadRow(io, kind, payload, project, refusal = () => null, sub = kind) {
  const d = db.open(project);
  let why;
  try {
    why = db.tx(d, () => {
      const no = refusal(d);
      if (!no) inbox.insert(d, { source: "lead", source_id: require("node:crypto").randomUUID(), kind, payload }, Date.now() / 1000);
      return no;
    });
  } finally { d.close(); }
  if (why) { io.err(`engine: ${sub}: ${why}\n`); return 1; }
  if (!engineRunning(project)) io.out("no engine is running: the desk reads this when it starts");
  return 0;
}

const NO_LEAD = "no on-demand lead is running";

// The desk drops a question when no on-demand lead is at work, or when that lead has one open: neither may read as sent.
// A question the desk has not read yet counts as open.
function askRefusal(d) {
  const ask = deskLead.active(d);
  if (!ask) return NO_LEAD;
  const open = inbox.openWaitFor(d, deskLead.waitSpec(ask))
    || d.prepare("SELECT 1 FROM inbox WHERE source='lead' AND kind='ask' AND state='new' LIMIT 1").get();
  return open ? "a question is already open; wait for its answer" : null;
}

// The resident lead's decision question (S4 b): one `lead` row of the question table, many open at once. The desk draws
// its card and the pinned list; the answer comes back to the lead's window as `[Desk] answer: q<n>: <option>`.
function residentAsk(io, project, { question, options, recommend, why }) {
  if (!paths.deskOn(project)) { io.err(`engine: ask: the desk is off for ${project} (no home channel, or TC_DESK=0): ask in the terminal\n`); return 1; }
  const d = db.open(project);
  try {
    const evidence = recommend === null ? null : `I recommend ${recommend}${why === null ? "" : `: ${why}`}`;
    const { row } = require("../questions/store").create(d, { source: "lead", subject: "lead", question, options, evidence }, Date.now() / 1000);
    io.out(`asked q${row.id}: the answer comes to this window as [Desk] answer: q${row.id}: <option>`);
    return 0;
  } finally { d.close(); }
}

function cmdAsk(args, io) {
  // The desk rewrites what it cannot show (an unknown recommendation, options past ten): the lead is told here instead.
  const usage = (why) => { io.err(`engine: ask: ${why ? `${why}; ` : ""}usage: engine ask --lead "<question>" --option <a> --option <b> [--recommend <a> [--why "<reason>"]] [--project P] | engine ask "<question>" (the same options, for the resident lead)\n`); return 2; };
  const options = [];
  let question = null; let recommend = null; let why = null; let lead = false; let project = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--lead") lead = true;
    else if (["--option", "--recommend", "--why", "--project"].includes(a)) {
      const v = args[++i];
      if (v === undefined || !v.trim() || v.startsWith("--")) return usage(`${a} needs a value`);
      if (a === "--option") options.push(v);
      else if (a === "--recommend") recommend = v;
      else if (a === "--why") why = v;
      else project = v;
    } else if (a.startsWith("--") || question !== null) return usage();
    else question = a;
  }
  if (question === null) return usage();
  if (!question.trim()) return usage("the question is empty");
  if (options.some((o) => !/^[A-Za-z0-9._-]{1,40}$/.test(o))) return usage("options are 1-40 characters of A-Za-z0-9._-");
  if (options.length < 2) return usage("give at least two options");
  if (options.length > 10) return usage("give at most 10 options");
  if (recommend !== null && !options.includes(recommend)) return usage("--recommend must be one of the options");
  if (why !== null && recommend === null) return usage("--why needs --recommend");
  const p = resolveProject({ project }, io);
  if (!p) return 2;
  if (!lead) return residentAsk(io, p, { question, options, recommend, why });
  if (!dbExists(p)) { io.err(`engine: ask: ${NO_LEAD}\n`); return 1; } // and no database is made for a refused ask
  const rc = leadRow(io, "ask", { question, options, recommend, why }, p, askRefusal);
  if (rc === 0) io.out("asked: the answer comes to this window as [Desk] answer: <option>");
  return rc;
}

function cmdSay(args, io) {
  const p = parseArgs(args);
  if (p.error || p.pos.length !== 1 || !p.pos[0].trim()) { io.err('engine: say: usage: engine say "<line>" [--project P]\n'); return 2; }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  return leadRow(io, "say", { line: p.pos[0].slice(0, 1500) }, project);
}

function cmdNote(args, io) {
  const i = args.indexOf("--file");
  const file = i >= 0 ? args[i + 1] : null;
  const p = parseArgs(args.filter((a, k) => k !== i && k !== i + 1));
  if (!file || p.error || p.pos.length) { io.err("engine: note: usage: engine note --file <path> [--project P]\n"); return 2; }
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  let text;
  try { text = fs.readFileSync(path.resolve(io.cwd, file), "utf8"); } catch (e) { io.err(`engine: note: cannot read ${file}: ${e.code || e.message}\n`); return 1; }
  if (!text.trim()) { io.err("engine: note: the note is empty\n"); return 1; }
  leadRow(io, "note", { text: text.slice(0, 12000), file: path.resolve(io.cwd, file) }, project);
  io.out(`noted ${text.length > 12000 ? "(cut to 12000 characters) " : ""}${file}`);
  return 0;
}

// ---- pane -------------------------------------------------------------------------------------------------------

const PANE_USAGE = "usage: engine pane close|health <pane> [--project P] | pane restart <pane> [--reason \"context <N>K|rule 5|rule 6\"] [--project P] | " +
  "pane swap <pane> [--doc <doc>] [--require-engine] [--project P] | " +
  "pane start --role lead|worker|job --window <w> [--session <s>] [--dir <worktree>] [--brief <file>] [--name <n>] [--resume <sid>] [--model <m>] [--effort <e>] [--env K=V]… [--trust] [--project P]";
const PANE_FLAGS = new Set(["--role", "--window", "--session", "--dir", "--brief", "--name", "--resume", "--model", "--effort", "--reason", "--doc"]);
const PANE_OWN = { "--reason": "restart", "--doc": "swap" };   // the one verb, besides none, that takes the flag
const PANE_ROLES = ["lead", "worker", "job"];

// io.paneCtx (tests) replaces the seams; health opens the database only when the project has one.
async function cmdPane(args, io) {
  const usage = (why) => { io.err(`engine: pane: ${why ? why + ": " : ""}${PANE_USAGE}\n`); return 2; };
  // --env repeats: one K=V for the agent's process each time
  const envs = []; const rest = [];
  let trust = false;   // no value either, and pane start's alone
  let needEngine = false;   // swap's alone: record nothing when no engine would act on it
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--trust") { trust = true; continue; }
    if (args[i] === "--require-engine") { needEngine = true; continue; }
    if (args[i] !== "--env") { rest.push(args[i]); continue; }
    if (!/^[A-Z][A-Z0-9_]*=/.test(args[i + 1] || "")) return usage("--env needs NAME=value");
    envs.push(args[++i]);
  }
  const p = parseArgs(rest, PANE_FLAGS);
  if (p.error) return usage(p.error);
  const [verb, pane] = p.pos;
  const f = p.flags;
  if (verb === "start") {
    if (p.pos.length !== 1 || !PANE_ROLES.includes(f.role) || (!f.window && f.role !== "lead") || f.reason || f.doc) return usage();
  } else if (!["close", "health", "restart", "swap"].includes(verb) || p.pos.length !== 2 || envs.length || trust
    || [...PANE_FLAGS].some((k) => f[k.slice(2)] !== undefined && PANE_OWN[k] !== verb)) return usage();
  if (f.doc !== undefined && !f.doc.trim()) return usage("--doc needs a path");
  if (needEngine && verb !== "swap") return usage();
  const project = resolveProject(p.flags, io);
  if (!project) return 2;
  const panes = require("./panes");
  const caps = require("./watch_caps");
  const top = git(io.cwd, ["rev-parse", "--show-toplevel"]) || io.cwd;
  const d = verb !== "health" || dbExists(project) ? db.open(project) : null;
  try {
    const run = (argv) => require("./snapshot").defaultRun(argv, project);   // --project's panes, whoever calls
    const ctx = { db: d, project, caps: caps.load(caps.capsFile(mainRoot(top))), run, ...(io.paneCtx || {}) };
    const now = Date.now() / 1000;
    if (verb === "health") {
      const h = panes.health(ctx, pane);
      if (!h.snapshot && !h.table) { io.err(`engine: pane: unknown pane ${pane}\n`); return 2; }
      io.out(JSON.stringify(h, null, 2));
      return 0;
    }
    if (verb === "start") {
      const at = (x) => (x ? path.resolve(io.cwd, x) : undefined);
      const r = panes.start(ctx, { role: f.role, window: f.window, session: f.session || process.env.TC_SESSION || undefined, dir: at(f.dir), brief: at(f.brief),
        name: f.name, resume: f.resume, model: f.model, effort: f.effort, env: envs, trust }, now);
      // what _launch said besides its `launched` line (the trust lines, a warning), each on the stream it used
      for (const l of r.printed.out.split("\n")) if (l && !l.startsWith("launched ")) io.out(l);
      if (r.printed.err) io.err(r.printed.err);
      io.out(`started ${r.pane} in ${r.window}`);
      return 0;
    }
    if (verb === "restart") {
      let r;
      try { r = await panes.restart(ctx, pane, now, { reason: f.reason }); } catch (e) {
        if (e.code === "unknown_pane") { io.err(`engine: pane: unknown pane ${pane}\n`); return 2; }
        if (e.code === "job_pane") { io.err(`engine: pane: restart: ${e.message}\n`); return 2; }   // refused: nothing was closed
        throw e;
      }
      if ("asked" in r) {   // a teammate: its lead replaces it
        if (!r.asked) { io.err(`engine: pane: restart: ${r.held}: its lead was not asked\n`); return 1; }
        io.out(`asked lead to replace ${r.asked}`);
        return 0;
      }
      if (!r.verified) { io.err(`engine: pane: restart: the close of ${pane} was not verified (${r.outcome}): nothing started\n`); return 1; }
      io.out(`restarted ${r.old} -> ${r.pane} (${r.outcome}, resume ${r.resume || "none"})`);
      return 0;
    }
    if (verb === "swap") {
      // the swap is recorded and this returns at once: the caller may be the pane itself (the relay alias), whose turn
      // must end before it is closed. The running engine's ticks do the rest.
      const doc = f.doc ? path.resolve(io.cwd, f.doc) : undefined;
      if (needEngine && !engineRunning(project)) {
        io.err(`engine: pane: swap: no engine is running for ${project}: nothing queued (tmux-ctl engine start)\n`);
        return 1;
      }
      let r;
      try { r = panes.swap(ctx, pane, ctx.clock ? ctx.clock.now() : now, { doc }); } catch (e) {
        if (!["unknown_pane", "no_doc", "job_pane", "gone_pane"].includes(e.code)) throw e;
        io.err(`engine: pane: ${e.code === "unknown_pane" ? "" : "swap: "}${e.message}\n`);
        return 2;
      }
      if ("asked" in r) {   // a teammate: its lead replaces it
        if (!r.asked) { io.err(`engine: pane: swap: ${r.held}: its lead was not asked\n`); return 1; }
        io.out(`asked lead to replace ${r.asked}`);
        return 0;
      }
      if (r.already) io.out(`swap of ${pane} already in progress (step ${r.step})`);
      else if (r.doc) io.out(`swap of ${pane} queued from ${r.doc}: it is swapped when its turn ends`);
      else if (r.typed) io.out(`swap of ${pane} started: asked for its handoff doc`);
      else io.out(`swap of ${pane} queued: the swap line is typed at its next prompt`);
      if (!engineRunning(project)) io.err(`engine: pane: swap: no engine is running for ${project}: the swap goes on when one runs\n`);
      return 0;
    }
    const r = await panes.close(ctx, pane, now);
    io.out(`closed ${pane}: ${r.outcome}${r.verified ? "" : " (not verified)"}`);
    return r.verified ? 0 : 1;
  } finally { if (d) d.close(); }
}

// ---- entry -----------------------------------------------------------------------------------------------------

async function main(argv, io0) {
  const io = {
    out: (s) => process.stdout.write(s + "\n"),
    err: (s) => process.stderr.write(s),
    cwd: process.cwd(),
    ...(io0 || {}),
  };
  const sub = argv[0];
  if (!SUBS.includes(sub)) { io.err(USAGE); return 2; }
  const rest = argv.slice(1);
  try {
    switch (sub) {
      case "run": return await cmdRun(rest, io);
      case "status": return cmdStatus(rest, io);
      case "events": return cmdEvents(rest, io);
      case "resume": return await cmdResume(rest, io);
      case "signal": return cmdSignal(rest, io);
      case "enqueue": return cmdEnqueue(rest, io);
      case "start": return await cmdStart(rest, io);
      case "done": return cmdDone(rest, io);
      case "drop": return cmdDrop(rest, io);
      case "plan-ready": return cmdPlanReady(rest, io);
      case "set-integration": return cmdSetIntegration(rest, io);
      case "schedule": return await cmdSchedule(rest, io);
      case "wake": return await cmdWake(rest, io);
      case "merge-branch": return cmdMergeBranch(rest, io);
      case "inbox-add": return cmdInboxAdd(rest, io);
      case "thread": return cmdThread(rest, io);
      case "ask": return cmdAsk(rest, io);
      case "question": return await require("../questions/cli").main(rest, io, { resolveProject, now: () => Date.now() / 1000,
        tick: (project, out) => require("../questions/tick").cli(project, out, engineRunning) });
      case "say": return cmdSay(rest, io);
      case "note": return cmdNote(rest, io);
      case "pane": return await cmdPane(rest, io);
      case "repo": return cmdRepo(rest, io);
      case "keepalive": return cmdKeepalive(rest, io);
      case "pause": return cmdPause(rest, io);
      case "unpause": return cmdUnpause(rest, io);
      case "stop": return cmdStop(rest, io);
      default: return cmdRebuild(rest, io);
    }
  } catch (e) {
    io.err(`engine: ${sub}: ${String(e && e.message ? e.message : e).split("\n")[0]}\n`);
    return e && e.usage ? 2 : 1;
  }
}

module.exports = { main, eventLine, QUIET, USAGE, startCore };
