"use strict";
// Pane lifecycle: a verified close (ask, check the process is gone, retry once, kill by PID) and the health read.
// Every outside effect goes through a ctx seam so tests run on an injected clock:
//   ctx = { db, project, caps, run, clock:{now, sleep(s)}, tmux(argv), hasPane(pane), pidCommand(pid), kill(pid, sig) }
const cp = require("node:child_process");
const { cleanEnv } = require("./env");
const edb = lazyDb();
const pt = require("./panetable");
const snapshot = require("./snapshot");

function lazyDb() { return new Proxy({}, { get: (_, k) => require("./db")[k] }); }

const POLL_S = 1;

const realClock = { now: () => Date.now() / 1000, sleep: (s) => new Promise((r) => setTimeout(r, s * 1000)) };

// The default seams: tmux through tmux-ctl's own server choice, the process table through `ps`, signals to one PID.
// The server: tmux-ctl's own choice (TMUX_DASH_TMUX_ARGS, e.g. "-L agent-board"), read before the env is cleaned.
const tmuxBase = () => (process.env.TMUX_DASH_TMUX_ARGS || "").split(/\s+/).filter(Boolean);
const defaults = {
  clock: realClock,
  tmux: (argv) => { cp.spawnSync("tmux", [...tmuxBase(), ...argv], { env: cleanEnv(), encoding: "utf8", timeout: 10000 }); },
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
};
const seam = (ctx, k) => ctx[k] || defaults[k];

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
  const waitGone = async (secs) => {
    const end = clock.now() + secs;
    while (clock.now() < end) {
      if (gone()) return true;
      await clock.sleep(Math.min(POLL_S, end - clock.now()));
    }
    return gone();
  };
  const ask = () => { tmux(["send-keys", "-t", pane, "-l", "/exit"]); tmux(["send-keys", "-t", pane, "Enter"]); };

  let outcome;
  if (gone()) outcome = "exited";
  else {
    ask();
    if (await waitGone(closeS)) outcome = "exited";
    else {
      ask();
      if (await waitGone(closeS)) outcome = "retried";
      else if (!pid) outcome = "failed";
      else {
        kill(pid, "SIGTERM");
        if (await waitGone(graceS)) outcome = "killed";
        else {
          kill(pid, "SIGKILL");
          outcome = (await waitGone(graceS)) ? "killed" : "failed";
        }
      }
    }
  }
  const t = clock.now();
  if (!pt.getPane(ctx.db, pane)) pt.upsertPane(ctx.db, { pane, project: ctx.project });
  pt.markClosed(ctx.db, pane, outcome, t);
  edb.event(ctx.db, { kind: "pane_close", ts: t, pane, outcome, verified: outcome !== "failed" });
  return { outcome, verified: outcome !== "failed" };
}

function health(ctx, pane) {
  const now = seam(ctx, "clock").now();
  return { snapshot: snapRow(ctx, pane, now), table: (ctx.db && pt.getPane(ctx.db, pane)) || null };
}

module.exports = { close, health };
