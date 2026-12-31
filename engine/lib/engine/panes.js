"use strict";
// Pane lifecycle: start (one launch path, `tmux-ctl _launch`), a verified close (ask, check the process is gone, retry
// once, kill by PID; a pane that shows a permission or question dialog, when the close begins or before the retry, is
// not asked, only killed by PID; Claude Code's own "Background work is running" exit dialog is confirmed), restart (that close, then that start), the context swap's entry (swap.js runs it) and the health read.
// Every outside effect goes through a ctx seam so tests run on an injected clock:
//   ctx = { db, project, caps, run, clock:{now, sleep(s)}, tmux(argv) -> {status, stdout} or nothing, hasPane(pane), pidCommand(pid), kill(pid, sig),
//           launch(argv, env) -> {status, stdout, stderr} }
const cp = require("node:child_process");
const path = require("node:path");
const { cleanEnv } = require("./env");
const edb = lazyDb();
const pt = require("./panetable");
const snapshot = require("./snapshot");
const { KEY_RE } = require("../threads/store");

function lazyDb() { return new Proxy({}, { get: (_, k) => require("./db")[k] }); }

const POLL_S = 1;
const DIALOG = new Set(["permission", "question"]);   // states in which Enter answers a dialog: no key is typed there

// Claude Code asks this on `/exit` while a shell, monitor, agent, teammate or scheduled task runs, with no setting to turn
// it off (2.1.358). Matched only as the last thing on the screen (a session that printed it has its input box below) and
// only with "Exit and stop tasks" selected, so Enter means that. Enter is the plain exit: the session stops its tasks,
// notes each in its transcript and runs its SessionEnd hooks. Text that no longer matches is left to the retry and kill.
const EXIT_DIALOG = /^[ \t]*Background work is running[ \t]*$[\s\S]*?^[ \t]*❯ 1\. Exit and stop tasks[ \t]*\n(?:[ \t]*\d\. (?:Move to background and exit|Stay)[ \t]*\n)*\s*enter to confirm · esc to cancel(?![\s\S]*\S)/m;

const realClock = { now: () => Date.now() / 1000, sleep: (s) => new Promise((r) => setTimeout(r, s * 1000)) };

// The default seams: tmux through tmux-ctl's own server choice, the process table through `ps`, signals to one PID.
// The server: tmux-ctl's own choice (TMUX_DASH_TMUX_ARGS, e.g. "-L agent-board"), read before the env is cleaned.
const tmuxBase = () => (process.env.TMUX_DASH_TMUX_ARGS || "").split(/\s+/).filter(Boolean);
const defaults = {
  clock: realClock,
  tmux: (argv) => { const r = cp.spawnSync("tmux", [...tmuxBase(), ...argv], { env: cleanEnv(), encoding: "utf8", timeout: 10000 }); return { status: r.error ? -1 : r.status, stdout: r.stdout || "" }; },
  hasPane: (pane) => {
    const r = cp.spawnSync("tmux", [...tmuxBase(), "display-message", "-p", "-t", pane, "#{pane_id}"], { env: cleanEnv(), encoding: "utf8", timeout: 10000 });
    return r.status === 0 && r.stdout.trim() === pane;
  },
  pidCommand: (pid) => {
    const r = cp.spawnSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8", timeout: 10000 });
    const c = r.status === 0 ? r.stdout.trim() : "";
    return c || null;
  },
  kill: (pid, sig) => { try { process.kill(pid, sig); } catch (_) { /* already gone */ } },
  // argv = ["tmux-ctl", "_launch", …]: the tmux-ctl of this install (the engine lives in its checkout), unless TC_TMUX_CTL says otherwise
  launch: (argv, env) => {
    const r = cp.spawnSync(process.env.TC_TMUX_CTL || path.resolve(__dirname, "../../../bin/tmux-ctl"), argv.slice(1), { env, encoding: "utf8", timeout: 60000 });
    return { status: r.error ? -1 : r.status, stdout: r.stdout || "", stderr: r.stderr || (r.error ? r.error.message : "") };
  },
};
const seam = (ctx, k) => ctx[k] || defaults[k];

// One line typed into a pane, then Enter.
function typeLine(ctx, pane, text) {
  const tmux = seam(ctx, "tmux");
  tmux(["send-keys", "-t", pane, "-l", text]);
  tmux(["send-keys", "-t", pane, "Enter"]);
}

function snapRow(ctx, pane, now) {
  const s = snapshot.read(ctx, now);
  return (s && s.panes.find((p) => p.pane === pane)) || null;
}

async function close(ctx, pane, now) {
  const clock = seam(ctx, "clock");
  const pidCommand = seam(ctx, "pidCommand");
  const hasPane = seam(ctx, "hasPane");
  const tmux = seam(ctx, "tmux");
  const kill = seam(ctx, "kill");
  const closeS = ctx.caps.r5_close_s, graceS = ctx.caps.r4_kill_grace_s;
  const row = snapRow(ctx, pane, now);
  const pid = row && Number.isInteger(row.pid) && row.pid > 0 ? row.pid : 0;
  const cmd0 = pid ? pidCommand(pid) : null;
  // Gone: the root PID no longer runs the command it ran when the close began (a reused PID is not the agent); with no PID, no tmux pane.
  const gone = () => (pid ? pidCommand(pid) !== cmd0 : !hasPane(pane));
  // `asked`: this wait follows a `/exit`, so the exit dialog on the screen is confirmed, once.
  const waitGone = async (secs, asked) => {
    const end = clock.now() + secs;
    let confirm = asked;
    while (clock.now() < end) {
      if (gone()) return true;
      if (confirm && exitDialog()) { tmux(["send-keys", "-t", pane, "Enter"]); confirm = false; }
      await clock.sleep(Math.min(POLL_S, end - clock.now()));
    }
    return gone();
  };
  const exitDialog = () => {
    const r = tmux(["capture-pane", "-p", "-t", pane, "-S", "-200"]);
    return !!r && EXIT_DIALOG.test(r.stdout || "");
  };
  const ask = () => { tmux(["send-keys", "-t", pane, "-l", "/exit"]); tmux(["send-keys", "-t", pane, "Enter"]); };
  // By PID, and only while it still runs the command it ran when the close began. Without a PID there is nothing to kill.
  const killByPid = async () => {
    if (!pid) return "failed";
    kill(pid, "SIGTERM");
    if (await waitGone(graceS)) return "killed";
    kill(pid, "SIGKILL");
    return (await waitGone(graceS)) ? "killed" : "failed";
  };

  let outcome;
  if (gone()) outcome = "exited";
  // A pane that shows a dialog gets no key: `/exit` would be typed into the dialog and its Enter would answer it.
  else if (row && DIALOG.has(row.state)) outcome = await killByPid();
  else {
    ask();
    if (await waitGone(closeS, true)) outcome = "exited";
    else {
      // The wait was long enough for a dialog to open: the pane is read again, past the caller's tick cache (a caller
      // that keeps track of the snapshots it has worked on reads the cache after the close, as park.js does).
      if (ctx.tick !== undefined) ctx.tick = `${ctx.tick}+x`;
      const again = snapRow(ctx, pane, clock.now());
      if (again && DIALOG.has(again.state)) outcome = await killByPid();
      else {
        ask();
        outcome = (await waitGone(closeS, true)) ? "retried" : await killByPid();
      }
    }
  }
  const t = clock.now();
  const tab = pt.getPane(ctx.db, pane);
  if (!tab) pt.upsertPane(ctx.db, { pane, project: ctx.project });
  // who was closed: the snapshot's row from when the close began; with none, the session the table last saw there
  pt.markClosed(ctx.db, pane, outcome, t, row || { session_id: tab && tab.session_id });
  edb.event(ctx.db, { kind: "pane_close", ts: t, pane, outcome, verified: outcome !== "failed" });
  return { outcome, verified: outcome !== "failed" };
}

const ROLES = ["lead", "worker", "job", "thinker"];
const LEAD_WINDOW = "claude";
const usage = (msg) => Object.assign(new Error(msg), { usage: true });
const lastLine = (text) => String(text || "").split("\n").map((l) => l.trim()).filter(Boolean).pop() || "";

// The `tmux-ctl _launch` call for opts. Its environment is this process's without a Claude session's variables (env.js),
// with the caller's own for _launch (launchEnv: a job's ENGINE_*), the session, and a lead's marker, set on purpose.
function launchCall(opts) {
  const { role } = opts;
  if (role === "teammate") throw usage("cannot start a teammate: only its lead can");
  if (!ROLES.includes(role)) throw usage(`the role must be one of ${ROLES.join("|")}`);
  const window = opts.window || (role === "lead" ? LEAD_WINDOW : "");
  if (!window) throw usage(`a ${role} needs a window name`);
  if (role === "thinker" && !KEY_RE.test(opts.thread || "")) throw usage(`a thinker needs a thread key idea:<slug>, not ${opts.thread || "nothing"}`);
  const argv = ["tmux-ctl", "_launch", "--role", role, "--window", window];
  const add = (flag, v) => { if (v) argv.push(flag, String(v)); };
  if (role === "thinker") add("--thread", opts.thread);
  add("--dir", opts.dir);
  add("--resume", opts.resume);
  if (opts.name && opts.name !== window) argv.push("--name", opts.name);
  add("--model", opts.model);
  add("--effort", opts.effort);
  for (const kv of Array.isArray(opts.env) ? opts.env : Object.entries(opts.env || {}).map(([k, v]) => `${k}=${v}`)) argv.push("--env", kv);
  if (opts.trust) argv.push("--trust");
  add("--brief", opts.brief);
  const env = cleanEnv({ ...process.env, ...(opts.launchEnv || {}) });
  if (opts.session) env.TC_SESSION = opts.session;
  if (role === "lead") env.AGENT_BOARD_LEAD = "1";
  return { argv, env, window };
}

// Start a lead, worker, job or thinker pane and record it. opts = { role, window, session, thread (a thinker's key), dir, brief, name, resume, model, effort,
// env (K=V list or object, for the agent's process), trust, launchEnv (for _launch itself), dryRun }.
// -> { pane, window, worktree, printed: { out, err } } (printed: what _launch wrote to each stream). dryRun runs _launch's own checks and starts nothing.
// Throws _launch's last line when it refuses; then no row and no event are written.
function start(ctx, opts, now) {
  const { argv, env, window } = launchCall(opts);
  if (opts.dryRun) env.TC_AGENT_DRYRUN = "1";
  const r = seam(ctx, "launch")(argv, env) || { status: -1 };
  if (r.status !== 0) throw new Error(lastLine(r.stderr) || lastLine(r.stdout) || `tmux-ctl _launch failed (status ${r.status})`);
  if (opts.dryRun) return { dry: true, window };
  const m = /^launched (%\d+)\t(.*)$/m.exec(r.stdout || "");
  if (!m) throw new Error(`tmux-ctl _launch named no pane: ${lastLine(r.stdout) || "(no output)"}`);
  const [, pane, root] = m;
  // every column: a pane id that comes back (a lead respawned in place) is a new pane with nothing of the old one
  pt.upsertPane(ctx.db, { pane, project: ctx.project, session: opts.session || null, window, role: opts.role, name: opts.name || window,
    worktree: root || opts.dir || null, brief: opts.brief || null, session_id: opts.resume || null, owner: null, started_at: now, closed_at: null, close_outcome: null });
  edb.event(ctx.db, { kind: "pane_start", ts: now, pane, window, role: opts.role, session: opts.session || null, resume: opts.resume || null });
  const printed = { out: r.stdout || "", err: r.stderr || "" };
  return { pane, window, worktree: root, printed };
}

const SWAP_REASON = /^(context \d+K|rule [56])$/;

// A teammate cannot be started by the engine: its lead is asked to replace it, with one typed line. Never into a dialog.
function askLead(ctx, snap, row, tab, reason) {
  if (!SWAP_REASON.test(reason)) throw usage(`the reason must be context <N>K, rule 5 or rule 6, not ${reason}`);
  const name = (row && row.name) || tab.name;
  const session = (row && row.session) || tab.session;
  const all = snap ? snap.panes : [];
  const named = all.find((p) => p.role === "lead" && p.session === session && p.state !== "gone" && (p.teammates || []).includes(name));
  // who started it comes first: a thinker's helper can share its name with one of the lead's
  const owner = (row && row.owner) || (tab && tab.owner) || null;
  const started = all.find((p) => p.pane === owner && (p.role === "lead" || p.role === "thinker") && p.state !== "gone");
  const lead = started ? owner : named ? named.pane : (tab && tab.owner) || null;
  const leadRow = all.find((p) => p.pane === lead);
  if (!lead || (leadRow && leadRow.state === "gone")) throw new Error(`no lead found for teammate ${name}`);
  if (leadRow && DIALOG.has(leadRow.state)) return { asked: null, lead, held: `the ${leadRow.role === "thinker" ? "thinker" : "lead"} has a ${leadRow.state} dialog open` };
  typeLine(ctx, lead, `[Engine] swap teammate ${name} (${reason})`);
  return { asked: name, lead };
}

// What a pane is now, and the start that would put an agent in its place: the snapshot first, then the pane table.
// -> { snap, row, tab, role, o }, o = start()'s { role, window, session, dir, brief, name, resume }. Throws unknown_pane.
function describe(ctx, pane, now) {
  const snap = snapshot.read(ctx, now);
  const row = (snap && snap.panes.find((p) => p.pane === pane)) || null;
  const tab = (ctx.db && pt.getPane(ctx.db, pane)) || null;
  if (!row && !tab) throw Object.assign(new Error(`unknown pane ${pane}`), { code: "unknown_pane" });
  const live = (k) => (row && row[k]) || (tab && tab[k]) || null;   // what the pane is now: the snapshot first
  const role = live("role");
  // a lead starts from its session root (_launch's rule), never from where it has cd'd to
  const dir = (tab && tab.worktree) || (role !== "lead" && row && row.cwd) || undefined;
  const resume = live("session_id") || undefined;
  // a lead's brief is its first message (project start's greeting, restore's reboot prompt), not a task to pick up again:
  // a resumed lead has had it, and sent again it would be acted on again. A lead with no session to resume starts new with it.
  const brief = (!(role === "lead" && resume) && tab && tab.brief) || undefined;
  const o = { role, window: live("window"), session: live("session") || undefined, dir, brief, name: live("name") || undefined, resume };
  return { snap, row, tab, role, o };
}

const letGo = (ctx, pane) => seam(ctx, "tmux")(["set-option", "-p", "-u", "-t", pane, "remain-on-exit"]);

// The verified close of `pane`, then the start `o` in its place: what a restart is, and a context swap with its own
// brief. Before anything is closed, _launch's own dry run says whether that start would be refused. A close that is
// not verified starts nothing. `pid` is the pane's root pid in the snapshot; `beforeClose()` runs when the close is
// about to begin (from then on time passes: a caller's snapshot is stale), `onClosed(c)` after a verified close,
// before the start. -> { outcome, verified, started: start()'s result or null, at: when it started }.
// A lead's pane is held (remain-on-exit) through its close: the claude window can be its session's only one, and a
// close that ends in a kill of the pane's root process would take the window and the session with it. Held, the dead
// pane stays for the start to respawn, and it is let go of on every way out. A hold tmux refuses closes nothing.
// Only a pane with a root pid in the snapshot is held: without one the close never kills, and it reads "gone" from
// the pane no longer being there, which a held pane would never show.
async function replace(ctx, pane, now, o, { pid = 0, beforeClose, onClosed } = {}) {
  start(ctx, { ...o, dryRun: true }, now);
  const tmux = seam(ctx, "tmux");
  const held = o.role === "lead" && Number.isInteger(pid) && pid > 0;
  if (held) {
    const h = tmux(["set-option", "-p", "-t", pane, "remain-on-exit", "on"]);
    if (h && h.status !== 0) throw new Error(`could not hold pane ${pane} (tmux set-option -p remain-on-exit, status ${h.status}): its close could take the window, so nothing was closed`);
  }
  try {
    if (beforeClose) beforeClose();
    const c = await close(ctx, pane, now);
    if (!c.verified) return { ...c, started: null };
    if (onClosed) onClosed(c);
    const at = seam(ctx, "clock").now();
    return { ...c, started: start(ctx, o, at), at };
  } finally {
    if (held) letGo(ctx, pane);
  }
}

// Restart = the verified close, then the start: same window, worktree and brief, resumed when a session id is recorded
// (a resumed lead without its brief: describe). -> { old, pane, window, outcome, verified, resume }; for a teammate { asked, lead[, held] }.
// A job's pane is refused (code job_pane): its engine job owns it (core.js holds the pane in the job row, resumes or
// retries it and gives it its ENGINE_* variables), so a second owner here would start a pane the job does not know.
async function restart(ctx, pane, now, opts = {}) {
  const { snap, row, tab, role, o } = describe(ctx, pane, now);
  if (role === "teammate") return askLead(ctx, snap, row, tab, opts.reason || "rule 6");
  if (role === "job") throw Object.assign(new Error(`${pane} is a job's pane: its engine job owns it (the engine resumes or retries the job), so it is not restarted here`), { code: "job_pane" });
  const resume = o.resume || null;
  const r = await replace(ctx, pane, now, o, { pid: row ? row.pid : 0 });
  if (!r.verified) return { old: pane, pane: null, window: o.window, outcome: r.outcome, verified: false, resume };
  edb.event(ctx.db, { kind: "pane_restart", ts: r.at, pane: r.started.pane, old: pane, outcome: r.outcome, resume });
  return { old: pane, pane: r.started.pane, window: o.window, outcome: r.outcome, verified: true, resume };
}

// The context swap on demand (`engine pane swap <pane> [--doc <doc>]`): swap.js holds the steps and their state.
function swap(ctx, pane, now, opts) { return require("./swap").request(ctx, pane, now, opts); }

function health(ctx, pane) {
  const now = seam(ctx, "clock").now();
  return { snapshot: snapRow(ctx, pane, now), table: (ctx.db && pt.getPane(ctx.db, pane)) || null };
}

module.exports = { start, close, restart, swap, health, describe, replace, askLead, typeLine, letGo, seam };
