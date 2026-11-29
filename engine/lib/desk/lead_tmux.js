"use strict";
// The on-demand lead's window on the real tmux server: window `claude` of the project's session (dctx.session).
// A missing window is created (how: created; closing kills it); a window at a shell prompt gets the launch line typed
// into it (how: typed; closing types /exit). A window running anything else is occupied: the ask waits.
const cp = require("node:child_process");
const path = require("node:path");
const paths = require("../engine/paths");
const { readStatusFiles } = require("../engine/backend/claude_tmux");

const SHELL = /^-?(zsh|bash|sh|fish|dash)$/;
// the engine's own checkout holds the launcher: the project's repo (the window's cwd) may be any repo
const LAUNCHER = path.resolve(__dirname, "../../../bin/claude-orchestrator");
const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

function create({ session, tmuxArgs = [], repo, project }) {
  const bin = process.env.TC_TMUX_BIN || "tmux";
  const env = { ...process.env };
  if (tmuxArgs.length) delete env.TMUX; // -L/-S name the server; without them the engine's own pane's server (its $TMUX) is the project's
  const tmux = (args) => cp.spawnSync(bin, [...tmuxArgs, ...args], { env, encoding: "utf8", timeout: 15000 });
  const target = `=${session}:=claude`; // both exact: a bare `claude` would also match claude-next by its prefix
  const cmd = (id, brief) => `${q(process.env.TC_DESK_LEAD_CMD || LAUNCHER)} ${q(`Read ${brief} and follow it.`)}`;
  const row = () => {
    const r = tmux(["list-panes", "-t", target, "-F", "#{pane_id}\t#{pane_current_command}"]);
    if (r.status !== 0) return null;
    const [pane, command] = String(r.stdout).split("\n")[0].split("\t");
    return pane ? { pane, command } : null;
  };
  return {
    occupied() { const r = row(); return { busy: !!r && !SHELL.test(r.command), what: r ? r.command : null }; },
    start({ id, brief }) {
      if (!session) throw new Error("no project session (TC_SESSION)");
      const have = row();
      // the engine's own state dirs go with it: the window's shell may predate them (a scratch or restored server)
      const vars = { TC_DISCORD: "0", TC_DESK_LEAD: id, TC_PROJECT: project,
        ...(process.env.TC_ENGINE_DIR ? { TC_ENGINE_DIR: process.env.TC_ENGINE_DIR } : {}), ...(process.env.TC_STATE ? { TC_STATE: process.env.TC_STATE } : {}) };
      if (have) {
        const line = `${Object.entries(vars).map(([k, v]) => `${k}=${q(v)}`).join(" ")} ${cmd(id, brief)}`;
        const s = tmux(["send-keys", "-t", have.pane, "-l", line]);
        if (s.status !== 0) throw new Error(`send-keys: ${(s.stderr || "").trim()}`);
        tmux(["send-keys", "-t", have.pane, "Enter"]);
        return { window: "claude", pane: have.pane, how: "typed" };
      }
      const e = Object.entries(vars).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
      const r = tmux(["new-window", "-d", "-P", "-F", "#{pane_id}", "-t", `=${session}:`, "-n", "claude", "-c", repo, ...e, cmd(id, brief)]);
      if (r.status !== 0) throw new Error(`new-window: ${(r.stderr || "").trim()}`);
      return { window: "claude", pane: String(r.stdout).trim(), how: "created" };
    },
    alive(pane) { // a pane of window claude only: pane ids repeat after a server restart, and close() kills the pane's window
      const r = tmux(["list-panes", "-t", target, "-F", "#{pane_id}"]);
      return r.status === 0 && String(r.stdout).split("\n").includes(pane);
    },
    status(pane) {
      let best = null;
      for (const rec of readStatusFiles(paths.statusDir()).records) if (rec.pane === pane && (!best || (rec.updatedAt || 0) >= (best.updatedAt || 0))) best = rec;
      return best;
    },
    close({ pane, how }) {
      if (how === "typed") { tmux(["send-keys", "-t", pane, "-l", "/exit"]); tmux(["send-keys", "-t", pane, "Enter"]); return; }
      tmux(["kill-window", "-t", pane]);
    },
  };
}

module.exports = { create, SHELL };
