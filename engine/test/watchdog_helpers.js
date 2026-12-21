"use strict";
// Shared by the watchdog tests (watchdog_core.test.js and one file per rule). Every outside effect of a tick is a ctx
// seam (the snapshot, keys, kills, launches, the clock, cards); the database is a real engine db in a scratch engine
// dir, so the CLI (`engine signal pane:<id> <option>`) and a second engine object open the same one.
const os = require("node:os");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const edb = require("../lib/engine/db");
const caps = require("../lib/engine/watch_caps");
const cli = require("../lib/engine/cli");
const watchdog = require("../lib/engine/watchdog");

const CAPS = { ...caps.DEFAULTS };
const P = "p";

const lead = (o = {}) => ({ pane: "%1", pid: 11, window: "claude", role: "lead", name: "claude", session: "s", session_id: "sid-l", state: "prompt", since: 0,
  asked: false, context_tokens: 1000, teammates: [], cwd: "/repo", ...o });
const worker = (o = {}) => ({ pane: "%3", pid: 33, window: "w1", role: "worker", name: "w1", session: "s", session_id: "sid-w", state: "prompt", since: 0,
  asked: false, context_tokens: 1000, teammates: [], cwd: "/repo/wt", ...o });
const teammate = (o = {}) => ({ pane: "%4", pid: 44, window: "✦ m1", role: "teammate", name: "m1", session: "s", session_id: "sid-m", state: "prompt", since: 0,
  asked: false, context_tokens: 1000, teammates: [], cwd: "/repo", ...o });

// A world: one engine db on disk, a mutable snapshot and recording seams. `engine(w)` is a new engine object on the
// same database: what an engine restart is.
function world(t, { panes = [lead(), worker()], limit_hold = false, rules = [] } = {}) {
  const env = tmpEnv();
  const db = edb.open(P);
  const w = { t: 1000, db, env, panes, limit_hold, snapProject: P, rules, keys: [], kills: [], launches: [], posts: [], cards: [], warns: [], spawns: 0 };
  w.ctx = engine(w);
  t.after(() => { try { db.close(); } catch (_) { /* closed */ } env.restore(); });
  return w;
}
function engine(w, extra = {}) {
  return {
    db: w.db, project: P, caps: CAPS,
    run: () => { w.spawns++; return { status: 0, stdout: JSON.stringify({ ts: w.t, project: w.snapProject, limit_hold: w.limit_hold, panes: w.panes, runs: [] }) }; },
    clock: { now: () => w.t, sleep: async (s) => { w.t += s; } },
    tmux: (argv) => { w.keys.push(argv); return { status: 0 }; },
    hasPane: () => false,
    // a pane's root process lives until /exit is typed into that pane, or it is signalled
    pidCommand: (pid) => { const p = w.panes.find((x) => x.pid === pid); return p && !w.keys.some((k) => k[2] === p.pane && k.includes("/exit")) && !w.kills.some((k) => k[0] === pid) ? "claude" : null; },
    kill: (pid, sig) => { w.kills.push([pid, sig]); },
    launch: (argv, env) => { const dry = env.TC_AGENT_DRYRUN === "1"; if (!dry) w.launches.push(argv); return { status: 0, stdout: dry ? "DRYRUN\n" : "launched %9\t/repo/wt\n", stderr: "" }; },
    post: (text) => { w.posts.push(text); },
    card: (wait) => { w.cards.push(wait); },
    warn: (m) => { w.warns.push(m); },
    rootOf: () => "/repo", handoffs: path.join(w.env.root, "handoffs"), briefDir: path.join(w.env.root, "briefs"),
    get rules() { return w.rules; },
    ...extra,
  };
}
// One watchdog tick, tick_s after the last.
async function tick(w, ctx = w.ctx) { w.t += CAPS.tick_s; return watchdog.tick(ctx, w.t); }
const events = (w, kind) => w.db.prepare("SELECT kind, spec, detail FROM events ORDER BY seq").all()
  .map((e) => { const d = JSON.parse(e.detail); delete d.rows; return { event: e.kind, ...d }; }).filter((e) => !kind || e.event === kind);
const fired = (w) => events(w, "watchdog");
const waitRows = (w) => w.db.prepare("SELECT * FROM watch_waits ORDER BY created_at, id").all();
const typed = (w, pane) => w.keys.filter((k) => k[0] === "send-keys" && k[2] === pane && k[3] === "-l").map((k) => k[4]);
// a rule that returns the same actions on every tick
const always = (n, actions) => ({ n, check: () => actions.map((a) => ({ ...a })) });
const io = () => { const o = { outs: [], errs: [], out: (s) => o.outs.push(s), err: (s) => o.errs.push(s), cwd: os.tmpdir() }; return o; };
const signal = (args) => { const o = io(); return cli.main(["signal", ...args, "--project", P], o).then((rc) => ({ rc, out: o.outs.join("\n"), err: o.errs.join("") })); };

module.exports = { CAPS, P, lead, worker, teammate, world, engine, tick, events, fired, waitRows, typed, always, io, signal };
