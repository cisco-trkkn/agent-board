"use strict";
const fs = require("node:fs");
const path = require("node:path");

const home = () => process.env.HOME || require("node:os").homedir();

function engineDir() {
  return process.env.TC_ENGINE_DIR || path.join(home(), ".local/state/agent-board/engine");
}
const dbPath = (project) => path.join(engineDir(), `${project}.sqlite`);
const lockPath = (project) => path.join(engineDir(), `${project}.lock`);
function stateDir() {
  if (process.env.TC_STATE) return process.env.TC_STATE;
  const tmp = (process.env.TMPDIR || "/tmp").replace(/\/+$/, "");
  return `${tmp}/tmux-ctl-${process.getuid()}`;
}
const statusDir = () => path.join(stateDir(), "agent-status");
function feedPath(project) {
  const base = process.env.TC_STATE || path.join(home(), ".local/state/agent-board");
  return path.join(base, "feed", `${project}.jsonl`);
}
// The engine desk is on for a project: TC_DESK is not 0 and its Discord bridge.json names a home channel. The one rule:
// board/tc_env.py desk_on is the same.
function deskOn(project) {
  if (process.env.TC_DESK === "0" || !project) return false;
  const base = process.env.TC_STATE || path.join(home(), ".local/state/agent-board");
  try { return !!JSON.parse(fs.readFileSync(path.join(base, "discord", project, "bridge.json"), "utf8")).channel; } catch (_) { return false; }
}
// The desk's on-demand leads and the model's reading of free text are off unless TC_DESK_LEADS is 1 (production never
// sets it): off, the desk acts only on command words, card option words and taps, and the rest is the resident lead's.
function deskLeads() {
  return process.env.TC_DESK_LEADS === "1";
}
const workspace = (worktree) => path.join(worktree, ".superpowers", "engine");

function specSlug(spec) {
  const [file, frag] = String(spec).split("#");
  let s = path.basename(file).replace(/\.md$/, "").replace(/^\d{4}-\d{2}-\d{2}-/, "").replace(/-design$/, "");
  const m = frag && /^part-(\d+)$/.exec(frag);
  if (m) s += `-p${m[1]}`;
  return s;
}

module.exports = { engineDir, dbPath, lockPath, stateDir, statusDir, feedPath, deskOn, deskLeads, workspace, specSlug };
