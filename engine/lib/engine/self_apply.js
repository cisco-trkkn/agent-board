"use strict";
// Self-apply (S2): apply a plan task's patch in a worktree, run its Verify, commit on green. On any failure from the
// apply on, the worktree is left exactly as it was found (only the patch's own paths are ever touched).
// The patch's paths are both sides of a rename or a copy (plan_patch.patchPaths).
// The git commands used: apply --3way --index, diff --cached --quiet, status --porcelain -- <paths>, rev-parse,
// cat-file -e, reset -q -- <paths>, checkout -- <paths>, commit -q -m, and log/show to read.
//
// The approval hold. A worker's Write, Edit, MultiEdit and NotebookEdit calls pass a PreToolUse hook (hold.js) that
// asks the user before a write to a held path: the protected set of the improvement loop and the engine.json holds.
// This module writes in the engine's own process, where no hook runs, so it never applies a patch that names such a
// path: the result is red at stage precheck, and the task's implement job, a worker, meets the hold as before.
const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { patchPaths } = require("../plan_patch");
const hold = require("./hold");
const policy = require("./policy");

const DEFAULT_TIMEOUT_MS = 600000;

// One line of at most 200 characters: the last non-empty line of the output, whitespace collapsed.
function oneLine(prefix, output) {
  const lines = String(output || "").split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const last = lines.length ? lines[lines.length - 1] : "";
  return `${prefix}${last ? `: ${last}` : ""}`.slice(0, 200);
}

const FILE_TOOLS = ["Write", "Edit", "MultiEdit", "NotebookEdit"];

// The first of `paths` that a file tool of a worker in `wt` would be held on, as {path, rule}; null when none is;
// {error} when the rules cannot be read. The rules are read as the hook reads them (hold.js decide): the engine.json
// and the protected set of the worktree's main checkout.
function heldPath(wt, paths) {
  let rules;
  let config;
  let repo;
  try {
    const common = cp.spawnSync("git", ["-C", wt, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8", timeout: 60000 });
    if (common.error || common.status !== 0) throw new Error("no main checkout found");
    repo = path.dirname(common.stdout.trim());
    config = policy.loadConfig(repo);
    rules = hold.rulesFor(config, repo);
  } catch (e) {
    return { error: String((e && e.message) || e).split("\n")[0] };
  }
  const allow = () => hold.allowRoots(config, repo, wt);
  for (const p of paths) {
    for (const tool of FILE_TOOLS) {
      const rule = hold.match(rules, { tool_name: tool, tool_input: { file_path: path.join(wt, p) }, cwd: wt }, wt, allow);
      if (rule) return { path: p, rule: rule.id };
    }
  }
  return null;
}

function run({ wt, patch, verifyCommand, subject, scratch, env, timeoutMs }) {
  const runEnv = env || process.env;
  const limit = timeoutMs || DEFAULT_TIMEOUT_MS;
  const logPath = /\.patch$/.test(scratch) ? scratch.replace(/\.patch$/, ".log") : `${scratch}.log`;
  fs.mkdirSync(path.dirname(scratch), { recursive: true });
  fs.writeFileSync(logPath, "");
  const note = (text) => fs.appendFileSync(logPath, text);

  const git = (...args) => {
    const r = cp.spawnSync("git", args, { cwd: wt, env: runEnv, encoding: "utf8", timeout: 60000 });
    note(`$ git ${args.join(" ")}\n${r.stdout || ""}${r.stderr || ""}`);
    return r;
  };
  const red = (stage, reason) => ({ applied: false, stage, reason: String(reason).slice(0, 200), log: logPath });

  // A shell command with its output going to the log; a timeout kills its whole process group.
  const shell = (cmd) => {
    const fd = fs.openSync(logPath, "a");
    let r;
    try {
      fs.writeSync(fd, `$ ${cmd}\n`);
      r = cp.spawnSync("zsh", ["-c", cmd], { cwd: wt, env: runEnv, stdio: ["ignore", fd, fd], timeout: limit, killSignal: "SIGKILL", detached: true });
    } finally { fs.closeSync(fd); }
    const timedOut = !!(r.error && r.error.code === "ETIMEDOUT");
    if (timedOut || r.error) { try { process.kill(-r.pid, "SIGKILL"); } catch (e) { /* already gone */ } }
    const out = fs.readFileSync(logPath, "utf8");
    return { ok: !r.error && r.status === 0, timedOut, status: r.status, error: r.error, out: out.slice(out.lastIndexOf(`$ ${cmd}\n`) + cmd.length + 3) };
  };

  if (!verifyCommand || !String(verifyCommand).trim()) return red("precheck", "no verifyCommand");

  const pp = patchPaths(patch);
  if (pp.error) return red("apply", pp.error);
  const paths = pp.paths;

  const held = heldPath(wt, paths);
  if (held && held.error) return red("precheck", `the hold rules cannot be read: ${held.error}`);
  if (held) return red("precheck", `the patch names a held path: ${held.path} (hold rule ${held.rule})`);

  if (git("diff", "--cached", "--quiet").status !== 0) return red("precheck", "the index has staged changes");
  const st = git("status", "--porcelain", "--", ...paths);
  if (st.status !== 0) return red("precheck", oneLine("git status failed", st.stderr));
  if ((st.stdout || "").trim()) return red("precheck", "a path the patch touches has uncommitted changes");

  const baseR = git("rev-parse", "HEAD");
  if (baseR.status !== 0) return red("precheck", oneLine("git rev-parse failed", baseR.stderr));
  const base = baseR.stdout.trim();
  const inHead = paths.filter((p) => git("cat-file", "-e", `HEAD:${p}`).status === 0);
  const existed = new Set(paths.filter((p) => fs.existsSync(path.join(wt, p))));

  const restore = () => {
    git("reset", "-q", "--", ...paths);
    if (inHead.length) git("checkout", "--", ...inHead);
    for (const p of paths) {
      if (inHead.includes(p) || existed.has(p)) continue;
      const abs = path.join(wt, p);
      fs.rmSync(abs, { force: true });
      // an empty directory the patch created goes too
      for (let d = path.dirname(abs); d !== wt && d.startsWith(wt + path.sep); d = path.dirname(d)) {
        try { fs.rmdirSync(d); } catch (e) { break; }
      }
    }
  };
  const fail = (stage, reason) => { restore(); return red(stage, reason); };

  fs.writeFileSync(scratch, patch);
  const ap = git("apply", "--3way", "--index", scratch);
  if (ap.status !== 0) return fail("apply", oneLine("git apply failed", ap.stderr));
  if (git("diff", "--cached", "--quiet").status === 0) return fail("apply", "the patch changes nothing");

  let v = shell(verifyCommand);
  if (v.timedOut) return fail("verify", `timed out after ${limit} ms`);
  if (!v.ok) return fail("verify", oneLine(`rc ${v.status === null ? "?" : v.status}`, v.out));
  if (fs.existsSync(path.join(wt, ".agent-ci.yml"))) {
    v = shell("agent-ci check");
    if (v.timedOut) return fail("verify", `timed out after ${limit} ms (agent-ci check)`);
    if (!v.ok) return fail("verify", oneLine(`rc ${v.status === null ? "?" : v.status} (agent-ci check)`, v.out));
  }

  const cm = git("commit", "-q", "-m", subject);
  if (cm.status !== 0) return fail("commit", oneLine("git commit failed", `${cm.stderr}${cm.stdout}`));
  const head = git("rev-parse", "HEAD");
  return { applied: true, sha: head.stdout.trim(), base, changed: paths };
}

module.exports = { run };
