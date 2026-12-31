"use strict";
// Engine worker folder trust (spec 2026-11-25-engine-worker-trust, D4-D6).
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");

// The question line of Claude Code's folder-trust dialog, as it shows on the screen. A pane that shows it is waiting
// for an answer nobody gives. test/trust_dialog_fixtures.test.js holds it against real captures.
const DIALOG_LINE = "Is this a project you created or one you trust?";

// The dialog of Claude Code 2.1.358: a title, the sentence under the folder, the accepting option. All three are needed, as
// a title this short is easy to quote. A worktree or subfolder of a repository gets the "repository" wording; the third
// pair (a repository that is the home folder) is read from the binary, not from a capture.
const WARNING_LINE = "Files here can run code without asking";
const TITLED = [
  ["Trust this folder?", "Yes, I trust this folder"],
  ["Trust this repository?", "Yes, I trust this repository"],
  ["Trust this repository and your home folder?", "Yes, I trust this repository and my home folder"],
];

// The dialog's accepting option, drawn below the question. A pane can quote the question (a brief, a document on the
// screen); the dialog is the question with this row after it.
const OPTION_LINE = "Yes, I trust this folder";

// Whether a pane's captured text shows the dialog. A narrow pane wraps the question, so every run of whitespace
// (newlines included) counts as one space.
function shows(text) {
  const flat = String(text || "").replace(/\s+/g, " ");
  return [[DIALOG_LINE, OPTION_LINE], ...TITLED.map(([title, yes]) => [title, WARNING_LINE, yes])].some((parts) => {
    let at = 0;
    return parts.every((part) => {
      const i = flat.indexOf(part, at);
      at = i + part.length;
      return i >= 0;
    });
  });
}

const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };

// The folder Claude Code keys trust on: the main checkout of <dir>'s repo, else <dir> itself. The same rule as
// tools/lib/trust.py resolve_root, which writes the entry. Read-only. Throws when git cannot tell (any failure but
// "not a git repository"): the folder itself could then be the wrong name.
function rootOf(dir) {
  // an inherited GIT_DIR (a git hook) would answer for that repo instead of <dir>'s
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR"].includes(k)));
  env.LC_ALL = "C"; // "not a git repository" is matched in git's English
  const revParse = (...args) => { // git's answer, or "" outside a repository
    const r = cp.spawnSync("git", ["-C", dir, "rev-parse", "--path-format=absolute", ...args], { env, encoding: "utf8", timeout: 60000 });
    if (r.error) throw new Error(`cannot run git: ${r.error.message}`);
    if (r.status === 0) return r.stdout.replace(/\n$/, "");
    const lines = String(r.stderr || "").trim().split("\n").filter(Boolean);
    if (lines.some((l) => l.includes("not a git repository"))) return "";
    throw new Error(lines.find((l) => l.startsWith("fatal:")) || lines[0] || `git rev-parse exited ${r.status}`);
  };
  const common = revParse("--git-common-dir");
  if (path.basename(common) === ".git") return real(path.dirname(common));
  // a submodule or a bare repo's worktree keeps its git dir elsewhere: its own top level
  return real((common && revParse("--show-toplevel")) || dir);
}

// The root as a question names it: rootOf's answer, or the folder with the reason git could not tell.
function rootLabel(dir) {
  try { return rootOf(dir); } catch (e) { return `${real(dir)} (root unknown: ${String((e && e.message) || e)})`; }
}

// The settings files under <root> that parse and hold a top-level `hooks` key (trust.py declared_hooks).
function declaredHooks(root) {
  const found = [];
  for (const name of ["settings.json", "settings.local.json"]) {
    const p = path.join(root, ".claude", name);
    let settings;
    try { settings = JSON.parse(fs.readFileSync(p, "utf8")); } catch { continue; }
    if (settings && typeof settings === "object" && !Array.isArray(settings) && "hooks" in settings) found.push(p);
  }
  return found;
}

// The lines of `tmux-ctl agent --trust` output that are about the folder's trust (tools/lib/trust.py's own, and agent's
// note when trust failed); its `started worker …` line is not one.
const LOG_LINE = /^(trusted |already trusted |hooks declared in: |could not trust |refusing to trust |~\/\.claude\.json does not parse|tmux-ctl: agent: trust failed)/;

// What the park asks (D4), with the hooks the user did not see a warning for (D6).
const question = (root, dir, hooks) =>
  `Claude Code asks to trust ${root} (folder ${dir})${hooks && hooks.length ? `; hooks declared in: ${hooks.join(", ")}` : ""}`;

module.exports = { DIALOG_LINE, OPTION_LINE, LOG_LINE, shows, rootOf, rootLabel, declaredHooks, question };
