"use strict";
// The engine's one look at the panes: `tmux-ctl panes --json`, read at most once per tick, then adopted into the pane table.
const cp = require("node:child_process");
const path = require("node:path");
const { cleanEnv } = require("./env");
const pt = require("./panetable");

const ARGV = ["tmux-ctl", "panes", "--json"];
const MISSES_GONE = 2;   // consecutive snapshots a pane may be absent from before the view calls it gone

const tmuxCtlPath = () => process.env.TC_TMUX_CTL || path.resolve(__dirname, "../../../bin/tmux-ctl");

// ctx.run(argv) -> {status, stdout}. The default runs the tmux-ctl of this install with the leaked variables removed.
// With `project`, its snapshot is that project's: without TC_SESSION a caller outside a pane (the board) gets the one of
// tmux's default session.
function defaultRun(argv, project) {
  const env = project ? { ...cleanEnv(), TC_SESSION: project } : cleanEnv();
  const r = cp.spawnSync(tmuxCtlPath(), argv.slice(1), { env, encoding: "utf8", timeout: 30000, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.error ? -1 : r.status, stdout: r.stdout || "" };
}

const warn = (msg) => process.stderr.write(`snapshot: ${msg}\n`);

// -> the snapshot (with `gone`: pane ids absent from the last two snapshots) or null when the spawn or the parse failed.
// Cached on ctx per tick (ctx.tick; without one, per `now`). A snapshot older than the last one read is ignored: the newer stays.
function read(ctx, now) {
  const key = ctx.tick !== undefined ? ctx.tick : now;
  const st = ctx._snap || (ctx._snap = { key: undefined, snap: null, ts: -Infinity, misses: new Map() });
  if (st.key === key && st.tried) return st.snap;
  st.key = key; st.tried = true; st.snap = null;
  let r;
  try { r = (ctx.run || defaultRun)(ARGV); } catch (e) { r = { status: -1, stdout: "", err: e.message }; }
  if (!r || r.status !== 0) { warn(`tmux-ctl panes --json failed (status ${r && r.status})`); return null; }
  let s;
  try { s = JSON.parse(r.stdout); } catch (e) { warn(`tmux-ctl panes --json gave bad json: ${e.message}`); return null; }
  if (!s || typeof s !== "object" || Array.isArray(s) || !Array.isArray(s.panes) || typeof s.ts !== "number") { warn("tmux-ctl panes --json gave no snapshot object"); return null; }
  if (s.ts < st.ts) { st.snap = st.last; return st.snap; }
  const seen = new Set(s.panes.map((p) => p.pane));
  for (const id of seen) st.misses.set(id, 0);
  for (const [id, n] of st.misses) if (!seen.has(id)) st.misses.set(id, n + 1);
  s.gone = [...st.misses].filter(([, n]) => n >= MISSES_GONE).map(([id]) => id);
  st.ts = s.ts; st.last = s; st.snap = s;
  return s;
}

// Is the agent in snapshot row `p` the one the table's close was of? The root pid and the session id, each compared when
// both sides know it; they must all match, and at least one must be there to compare.
function closedAgent(known, p) {
  const pids = Boolean(known.closed_pid && p.pid > 0);
  const sids = Boolean(known.closed_sid && p.session_id);
  return (pids || sids) && (!pids || known.closed_pid === p.pid) && (!sids || known.closed_sid === p.session_id);
}
const NOT_CLOSED = { closed_at: null, close_outcome: null, closed_pid: null, closed_sid: null };

// Upsert every pane of the snapshot; a teammate's owner is the starter the row names (`owner`), else the pane of the lead
// whose `teammates` names it.
// A pane the snapshot no longer lists stays open in the table: closing is panes.js's.
// A closed pane id that holds another agent (a new tmux server reuses ids; an agent started by hand) is open again.
function adopt(db, snap, now) {
  const leadOf = new Map();
  for (const p of snap.panes) for (const n of p.teammates || []) leadOf.set(`${p.session}\0${n}`, p.pane);
  for (const p of snap.panes) {
    const row = { pane: p.pane, project: snap.project, session: p.session, window: p.window, role: p.role, name: p.name };
    if (p.session_id) row.session_id = p.session_id;
    if (p.role === "teammate") {
      const owner = p.owner || leadOf.get(`${p.session}\0${p.name}`);
      if (owner) row.owner = owner;
    }
    const known = pt.getPane(db, p.pane);
    if (!known) row.started_at = now;
    else if (known.closed_at !== null && p.state !== "gone" && !closedAgent(known, p)) Object.assign(row, NOT_CLOSED);
    pt.upsertPane(db, row);
  }
}

module.exports = { read, adopt, defaultRun };
