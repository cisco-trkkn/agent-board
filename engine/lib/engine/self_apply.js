"use strict";
// Self-apply (S2): apply a plan task's patch in a worktree, run its Verify, commit on green. On any failure from the
// apply on, the worktree is left exactly as it was found (only the patch's own paths are ever touched).
// The git commands used: apply --3way --index, diff --cached --quiet, status --porcelain -- <paths>, rev-parse,
// cat-file -e, reset -q -- <paths>, checkout -- <paths>, commit -q -m, and log/show to read.
const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { patchPaths } = require("../plan_patch");

const DEFAULT_TIMEOUT_MS = 600000;

// One line of at most 200 characters: the last non-empty line of the output, whitespace collapsed.
function oneLine(prefix, output) {
  const lines = String(output || "").split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const last = lines.length ? lines[lines.length - 1] : "";
  return `${prefix}${last ? `: ${last}` : ""}`.slice(0, 200);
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
