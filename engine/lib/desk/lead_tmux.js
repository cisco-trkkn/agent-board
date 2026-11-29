"use strict";
// The on-demand lead's window on the real tmux server: window `claude` of the project's session (dctx.session).
// A missing window is created (how: created; closing kills it); a window at a shell prompt gets the launch line typed
// into it (how: typed; closing types /exit into a ready lead, else respawns the pane's shell). A window running anything
// else is occupied: the ask waits. With no project session there is no window and no tmux call.
// A pane value is <pane id>@<tmux server pid>: ids start again when the server does, so a pane of another server is gone
// to every call here, and nothing is read from it or done to it.
// A tmux call that errors or times out says nothing about the pane: every method then throws an error with `unknown`
// set (start only for its first look; a launch that fails is a failed start).
const cp = require("node:child_process");
const path = require("node:path");
const paths = require("../engine/paths");
const { readStatusFiles } = require("../engine/backend/claude_tmux");

const SHELL = /^-?(zsh|bash|sh|fish|dash)$/;
// what tmux answers when the thing asked about is not there (3.8); any other failure is no answer
const GONE = /^(can't find (session|window|pane)|no server running on |error connecting to .* \(No such file or directory\))/;
// the engine's own checkout holds the launcher: the project's repo (the window's cwd) may be any repo
const LAUNCHER = path.resolve(__dirname, "../../../bin/claude-orchestrator");
const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
const PANE = "#{pane_id}@#{pid}"; // the value this seam hands out and takes back
const idOf = (pane) => String(pane).split("@")[0]; // what tmux and TMUX_PANE call it
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function create({ session, tmuxArgs = [], repo, project }) {
  const bin = process.env.TC_TMUX_BIN || "tmux";
  const env = { ...process.env };
  if (tmuxArgs.length) delete env.TMUX; // -L/-S name the server; without them the engine's own pane's server (its $TMUX) is the project's
  const tmux = (args) => cp.spawnSync(bin, [...tmuxArgs, ...args], { env, encoding: "utf8", timeout: 15000 });
  // -> its output, or null when tmux answers that the target is not there
  const answer = (args) => {
    const r = tmux(args);
    if (r.status === 0) return String(r.stdout);
    if (r.status !== null && GONE.test(String(r.stderr))) return null;
    const why = (r.error && r.error.code) || r.signal || String(r.stderr || "").trim() || `exit ${r.status}`;
    throw Object.assign(new Error(`tmux ${args[0]}: ${why}`), { unknown: true });
  };
  const target = `=${session}:=claude`; // both exact: a bare `claude` would also match claude-next by its prefix
  const cmd = (id, brief) => `${q(process.env.TC_DESK_LEAD_CMD || LAUNCHER)} ${q(`Read ${brief} and follow it.`)}`;
  const rows = () => { // the panes of window claude
    if (!session) return [];
    const out = answer(["list-panes", "-t", target, "-F", `${PANE}\t#{pane_current_command}`]);
    return (out || "").split("\n").filter(Boolean).map((l) => { const [pane, command] = l.split("\t"); return { pane, command }; });
  };
  // a pane of window claude, of this server, only: close() kills a created pane's window
  const alive = (pane) => rows().some((r) => r.pane === pane);
  const status = (pane) => {
    if (!alive(pane)) return null;
    const id = idOf(pane);
    let best = null;
    for (const rec of readStatusFiles(paths.statusDir()).records) if (rec.pane === id && (!best || (rec.updatedAt || 0) >= (best.updatedAt || 0))) best = rec;
    return best;
  };
  // what tmux itself runs in a new window. Passed to respawn-pane: bare, it re-runs the pane's start command, which after
  // a lead restart launches a lead.
  const loginShell = () => {
    const s = String(tmux(["show-options", "-gv", "default-shell"]).stdout || "").trim();
    return s.startsWith("/") ? s : process.env.SHELL || "/bin/sh";
  };
  return {
    occupied() { const r = rows()[0]; return r ? { busy: !SHELL.test(r.command), what: r.command, pane: r.pane } : { busy: false, what: null }; },
    start({ id, brief }) {
      if (!session) throw new Error("no project session (TC_SESSION)");
      const have = rows()[0];
      // the engine's own state dirs go with it: the window's shell may predate them (a scratch or restored server)
      const vars = { TC_DISCORD: "0", TC_DESK_LEAD: id, TC_PROJECT: project,
        ...(process.env.TC_ENGINE_DIR ? { TC_ENGINE_DIR: process.env.TC_ENGINE_DIR } : {}), ...(process.env.TC_STATE ? { TC_STATE: process.env.TC_STATE } : {}) };
      if (have) {
        // the shell may be anywhere: the lead works in the project's repo
        const line = `cd -- ${q(repo)} && ${Object.entries(vars).map(([k, v]) => `${k}=${q(v)}`).join(" ")} ${cmd(id, brief)}`;
        const s = tmux(["send-keys", "-t", idOf(have.pane), "-l", line]);
        if (s.status !== 0) throw new Error(`send-keys: ${(s.stderr || "").trim()}`);
        tmux(["send-keys", "-t", idOf(have.pane), "Enter"]);
        return { window: "claude", pane: have.pane, how: "typed" };
      }
      const e = Object.entries(vars).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
      const r = tmux(["new-window", "-d", "-P", "-F", PANE, "-t", `=${session}:`, "-n", "claude", "-c", repo, ...e, cmd(id, brief)]);
      if (r.status !== 0) throw new Error(`new-window: ${(r.stderr || "").trim()}`);
      return { window: "claude", pane: String(r.stdout).trim(), how: "created" };
    },
    alive,
    atShell(pane) { return rows().some((r) => r.pane === pane && SHELL.test(r.command)); },
    status,
    screen(pane) { // what is visible in it
      return alive(pane) ? answer(["capture-pane", "-p", "-t", idOf(pane)]) : null;
    },
    // A typed lead's pane is the user's shell: /exit and Enter only into a lead that is ready at its prompt, by a record
    // of this start. In any other state a dialog may be on screen, which Enter would answer: the pane is respawned.
    close({ pane, how, since }) {
      if (!alive(pane)) return;
      const id = idOf(pane);
      if (how === "created") { answer(["kill-window", "-t", id]); return; }
      const rec = status(pane);
      if (rec && rec.state === "ready" && !(rec.updatedAt < Math.floor(since))) {
        answer(["send-keys", "-t", id, "-l", "/exit"]);
        pause(200); // the text lands before the key, or Enter does not submit it
        answer(["send-keys", "-t", id, "Enter"]);
        return;
      }
      answer(["respawn-pane", "-k", "-t", id, "-c", repo, loginShell(), "-l"]);
    },
  };
}

module.exports = { create, SHELL };
