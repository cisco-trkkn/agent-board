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
const workspace = (worktree) => path.join(worktree, ".superpowers", "engine");

function specSlug(spec) {
  const [file, frag] = String(spec).split("#");
  let s = path.basename(file).replace(/\.md$/, "").replace(/^\d{4}-\d{2}-\d{2}-/, "").replace(/-design$/, "");
  const m = frag && /^part-(\d+)$/.exec(frag);
  if (m) s += `-p${m[1]}`;
  return s;
}

// The rule file of each job kind, in claude/jobs of the engine's own checkout (never the spec's worktree).
const JOB_RULES = {
  implement: "implement.md", fix: "implement.md", fix_wave: "implement.md", refresh: "implement.md",
  review: "review.md", re_review: "review.md", final_review: "review.md",
  architect: "diagnose.md", ci_fix: "diagnose.md",
};
const jobRulesDir = () => path.resolve(__dirname, "../../../claude/jobs");

module.exports = { JOB_RULES, jobRulesDir, engineDir, dbPath, lockPath, stateDir, statusDir, feedPath, deskOn, workspace, specSlug };
