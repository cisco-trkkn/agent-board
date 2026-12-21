"use strict";
// Engine-core step 7 (spec §3) and the revert of §4. Every outside action that cannot simply be repeated is a `steps` row.
// ctx = {db, repo (main checkout), worktree, tmuxCtl, tasks?, now?, env?, target?, sleep?, signal?}.
// `run` and `runTests` are async (queue-fixes D10): the suite runs as a child process while the engine keeps ticking.
// `sleep()` is one tick's pause (a lock wait re-checks after it) and `signal` an AbortSignal the engine aborts when it stops.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const steps = require("./steps");
const locks = require("./locks");
const { tx, event } = require("./db");
const ledger = require("./ledger");
const improve = require("../improve");
const evidence = require("./evidence");
const paths = require("./paths");
const { loadConfig, integrationAllowed, SITE_RECS } = require("./policy");

const TEST_TIMEOUT = 30 * 60 * 1000;
const PULL_TIMEOUT_MS = 60000; // each of the pull's fetch and merge
const TAIL_LINES = 40; // the `tail` of a test run's result
const PROTECTED = new Set(["main", "master"]);
// A terminal outcome that is not a success: `failed — …` and `denied: <question>` (the only strings the engine emits).
const isFailure = (outcome) => /^(failed|denied)/.test(String(outcome));
const target = (ctx) => ctx.target || "main";
const envOf = (ctx) => ({ ...process.env, ...(ctx.env || {}) });
const tmuxCtl = (ctx) => ctx.tmuxCtl || process.env.TC_TMUX_CTL || path.join(ctx.repo, "bin/tmux-ctl");
const spawn = (ctx, cmd, args, opts = {}) => cp.spawnSync(cmd, args, { encoding: "utf8", timeout: 60000, env: envOf(ctx), ...opts });
const git = (ctx, dir, args) => spawn(ctx, "git", ["-C", dir, ...args]);
const must = (r, what) => {
  if (r.error || r.status !== 0) throw new Error(`${what} failed: ${(r.error && r.error.message) || (r.stderr || r.stdout || "").trim()}`);
  return (r.stdout || "").trim();
};
const parked = (question, recommendation) => (recommendation ? { outcome: "parked", question, recommendation } : { outcome: "parked", question });
// The park of a merge behind a red spec that waits for the user: asked, not waited out, so the turn is free for it.
const redParked = ({ spec, merge }) => ({ ...parked(`main is red after ${spec}'s merge ${String(merge).slice(0, 12)}: decide ${spec} first`,
  SITE_RECS.red_main), options: "approve|fail" });
const stepOpts = (ctx) => ({ now: ctx.now });
const run = (ctx, spec, kind, key, facts, act) =>
  steps.run(ctx.db, { key, spec: spec.id, kind, facts }, act, stepOpts(ctx));

// ---- locks (queue-fixes D10) --------------------------------------------------------------------------------

const LOCK_POLL_MS = 5000; // a ctx without `sleep` (a direct call): the engine's own tick
const nowOf = (ctx) => (typeof ctx.now === "function" ? ctx.now() : typeof ctx.now === "number" ? ctx.now : Date.now() / 1000);
const pause = (ctx) => (typeof ctx.sleep === "function" ? ctx.sleep() : new Promise((r) => setTimeout(r, LOCK_POLL_MS)));
// The engine stopped while this run was awaiting: nothing more is done, and the `integrate` row stays at intent.
const live = (ctx) => { if (ctx.signal && ctx.signal.aborted) throw new Error("engine stopped"); };
const specEvent = (ctx, spec, kind, fields) => tx(ctx.db, () => event(ctx.db, { spec: spec.id, kind, ts: nowOf(ctx), ...fields }));

// A `lock_wait` event says what the spec waits for (its text is the status line); a `lock_taken` or a `lock_left` ends
// the wait.
const saidWait = (ctx, spec, lock, holder) => specEvent(ctx, spec, "lock_wait", { lock, holder, text: locks.waitText(lock, holder) });
const saidTaken = (ctx, spec, name) => specEvent(ctx, spec, "lock_taken", { lock: name, text: `${name} lock taken` });
const saidLeft = (ctx, spec, name) => specEvent(ctx, spec, "lock_left", { lock: name, text: `stopped waiting for the ${name} lock` });

// Takes the lock for the spec, waiting one tick at a time while another spec holds it, and, with `redOf`, while that
// names a spec whose red merge is being decided (the lock is then left alone). One `lock_wait` per thing waited for. What
// the spec holds already (the main lock, while it waits for the suite) stays fresh while it waits. -> null once taken;
// the red spec, with nothing taken, as soon as it waits for the user.
async function takeLock(ctx, spec, name, redOf = null) {
  let waitingFor = null;
  for (;;) {
    live(ctx);
    const red = redOf ? redOf() : null;
    if (red && red.parked) {
      if (waitingFor) saidLeft(ctx, spec, name);
      return red;
    }
    if (!red && locks.take(ctx.db, name, spec.id, nowOf(ctx))) break;
    const have = locks.holderOf(ctx.db, name);
    const [lock, holder] = have && have.holder !== spec.id ? [name, have.holder] : [locks.RED, red.spec];
    if (waitingFor !== lock) saidWait(ctx, spec, lock, holder);
    waitingFor = lock;
    for (const held of [locks.SUITE, locks.MAIN]) locks.touch(ctx.db, held, spec.id, nowOf(ctx));
    await pause(ctx);
  }
  if (waitingFor) saidTaken(ctx, spec, name);
  return null;
}

// One try at the lock, for a caller that cannot await (the revert, inside the core's tick) and tries again later.
function tryLock(ctx, spec, name) {
  const e = locks.lastLockEvent(ctx.db, spec.id);
  const waiting = !!e && e.kind === "lock_wait" && JSON.parse(e.detail).lock === name;
  if (locks.take(ctx.db, name, spec.id, nowOf(ctx))) {
    if (waiting) saidTaken(ctx, spec, name);
    return true;
  }
  if (!waiting) saidWait(ctx, spec, name, locks.holderOf(ctx.db, name).holder);
  return false;
}

// Runs `fn` holding the lock; with `redOf`, a red spec that waits for the user gives the park instead. The release never
// throws: a stopped engine's database is closed, and its start clears the table.
async function withLock(ctx, spec, name, fn, redOf = null) {
  const red = await takeLock(ctx, spec, name, redOf);
  if (red) return redParked(red);
  try { return await fn(); } finally {
    try { locks.release(ctx.db, name, spec.id); } catch (_) { /* the database is closed */ }
  }
}

// ---- tests ------------------------------------------------------------------------------------------------

const EXIT_GRACE_MS = 1000; // after the shell's exit, how long its output pipes may stay open (a process the suite left behind)
const KILL_GRACE_S = 10; // after a SIGTERM, how long the suite's process group has before the SIGKILL
// Waits for the group `$1` to end and sends SIGKILL to what is left after the grace. A process of its own, because a
// stopped engine exits at once (cli.js) and no timer of its would fire.
const KILL_WATCH = `n=0; while kill -0 -- "-$1" 2>/dev/null; do if [ $n -ge ${KILL_GRACE_S * 10} ]; then kill -KILL -- "-$1"; exit; fi; sleep 0.1; n=$((n+1)); done`;

// SIGTERM to the process group `pgid`, then SIGKILL after the grace if any of it is still alive.
function killGroup(pgid) {
  try { process.kill(-pgid, "SIGTERM"); } catch (_) { return; } // the group is gone
  cp.spawn("/bin/sh", ["-c", KILL_WATCH, "sh", String(pgid)], { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
}

// `zsh -c <command>` in `cwd` as a child process: -> {status, error, unstarted, output}, the output being its stdout
// then its stderr; `unstarted` marks an `error` of a shell that never ran. The shell leads its own process group,
// and the group is killed at TEST_TIMEOUT and when the engine stops, so the suite's own processes go with it. A closed
// terminal's SIGHUP no longer reaches that group: while the suite runs, the engine kills it and then takes the signal.
function shell(ctx, command, cwd) {
  return new Promise((resolve) => {
    const stop = ctx.signal;
    const out = ["", ""]; // stdout, stderr
    let done = false;
    let timedOut = false;
    let timer = null;
    let limit = null;
    let child = null;
    const kill = () => { if (child && child.pid) killGroup(child.pid); };
    const onAbort = () => { kill(); end(null, new Error("engine stopped")); };
    const onHup = () => { kill(); process.removeListener("SIGHUP", onHup); process.kill(process.pid, "SIGHUP"); };
    const end = (status, error, unstarted = false) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(limit);
      if (stop) stop.removeEventListener("abort", onAbort);
      process.removeListener("SIGHUP", onHup);
      const [a, b] = out;
      resolve({ status, error, unstarted, output: a && b && !a.endsWith("\n") ? `${a}\n${b}` : a + b });
    };
    // a suite past the timeout is red whatever it exits with
    const why = (sig) => (timedOut ? new Error("test timeout") : sig ? new Error(`killed by ${sig}`) : null);
    if (stop && stop.aborted) { end(null, new Error("engine stopped")); return; }
    try {
      child = cp.spawn("zsh", ["-c", command], { cwd, env: envOf(ctx), stdio: ["ignore", "pipe", "pipe"], detached: true });
    } catch (e) { end(null, e, true); return; }
    if (stop) stop.addEventListener("abort", onAbort);
    process.on("SIGHUP", onHup);
    limit = setTimeout(() => { timedOut = true; kill(); }, TEST_TIMEOUT);
    [child.stdout, child.stderr].forEach((s, i) => { s.setEncoding("utf8"); s.on("data", (d) => { out[i] += d; }); });
    child.on("error", (e) => end(null, e, true));
    child.on("exit", (code, sig) => { if (!done) timer = setTimeout(() => end(code, why(sig)), EXIT_GRACE_MS); });
    child.on("close", (code, sig) => end(code, why(sig)));
  });
}

const tailOf = (output) => output.replace(/\n+$/, "").split("\n").slice(-TAIL_LINES);

// One test run: each command as `zsh -c` in `cwd`, up to the first red one, with the output kept in
// `<engine dir>/logs/<spec slug>-tests-<phase>-<ts>.log` (queue-fixes D2). The caller holds the suite lock.
// -> {ok, command, rc, log, tail, output}; `error` is set when a command's shell never started.
async function logged(ctx, cwd, spec, phase, cmds, okCodes) {
  const log = path.join(paths.engineDir(), "logs", `${paths.specSlug(spec.id)}-tests-${phase}-${Date.now()}.log`);
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.writeFileSync(log, "");
  let output = "";
  let command = null;
  let rc = null;
  const result = (ok) => ({ ok, command, rc, log, tail: tailOf(output), output });
  for (const c of cmds) {
    // each command has its own TEST_TIMEOUT: the age of the locks the run holds counts from its latest command
    for (const name of [locks.SUITE, locks.MAIN]) locks.touch(ctx.db, name, spec.id, nowOf(ctx));
    const r = await shell(ctx, c, cwd);
    command = c;
    rc = r.status;
    output += r.output;
    fs.appendFileSync(log, r.output); // command by command, so a stopped engine keeps what ran
    live(ctx);
    if (r.unstarted) return { ...result(false), error: r.error.message };
    if (r.error || !okCodes.includes(r.status)) return result(false);
  }
  return result(true);
}

// The project test command, else every task's verifyCommand in order; a lead-only task's work is not on the branch.
const testCommands = (ctx, cfg) => (cfg.test ? [cfg.test] : (ctx.tasks || []).filter((t) => !t.leadOnly).map((t) => t.verifyCommand).filter(Boolean));

// One run of the project tests. It holds the suite lock for `spec` (at most one project suite at a time, engine-wide).
function runTests(ctx, cwd, spec, phase = "before") {
  const cfg = loadConfig(ctx.repo);
  const cmds = testCommands(ctx, cfg);
  return withLock(ctx, spec, locks.SUITE, () => logged(ctx, cwd, spec, phase, cmds, cfg.test_ok));
}

// One red run gets one rerun of its failed jobs alone (D11), under the same hold of the suite lock. -> the run that
// decides; a red one carries `failed` and `rerun`, the evidence of the ask (D13). A red rerun that did not run its jobs
// is `no rerun`, never `still red`.
function testsWithRerun(ctx, cwd, spec, phase) {
  const cfg = loadConfig(ctx.repo);
  const cmds = testCommands(ctx, cfg);
  return withLock(ctx, spec, locks.SUITE, async () => {
    const first = await logged(ctx, cwd, spec, phase, cmds, cfg.test_ok);
    if (first.ok) return first;
    const red = (rerun) => ({ ...first, failed: evidence.failing(first.output), rerun });
    if (!cfg.test_rerun) return red({ state: "none", why: "no test_rerun command" });
    const jobs = evidence.summaryJobs(first.output);
    if (!jobs) return red({ state: "none", why: "no FAIL line in the output" });
    const again = await logged(ctx, cwd, spec, "rerun", [evidence.rerunArgv(cfg.test_rerun, jobs)], cfg.test_ok);
    if (again.error) return red({ state: "none", why: `the rerun did not start: ${again.error}`, log: again.log });
    if (!again.ok) {
      const { ran, why } = evidence.rerunRan(again.output, jobs, again.rc);
      return red(ran ? { state: "still_red", log: again.log, rc: again.rc } : { state: "none", why, log: again.log });
    }
    const logs = [first.log, again.log];
    specEvent(ctx, spec, "flake", { phase, jobs, logs, text: `flaky: ${jobs.join(", ")}` });
    return { ...again, ok: true, flake: { jobs, logs } };
  });
}

// What a red run leaves in the integrate result and its event (the output itself stays in the log).
const evidenceOf = ({ command, rc, log, failed, rerun }) => ({ command, rc, log, failed, rerun });

// ---- live checkout (Queue mode's check) -----------------------------------------------------------------------

function liveCheckoutBusy(ctx) {
  const st = git(ctx, ctx.repo, ["status", "--porcelain"]);
  if (st.error || st.status !== 0) return "cannot read live checkout status";
  const dirty = st.stdout.split("\n").filter(Boolean).filter((l) => {
    const p = l.slice(3).replace(/^"|"$/g, "");
    return !(p.startsWith(".claude/") || p.startsWith("docs/superpowers/metrics/"));
  });
  if (dirty.length) return "dirty";
  const real = fs.realpathSync(ctx.repo);
  const pg = spawn(ctx, "pgrep", ["-x", "git"]);
  const pids = (pg.stdout || "").split("\n").filter(Boolean).filter((p) => Number(p) !== process.pid);
  if (pids.length) {
    const ls = spawn(ctx, "lsof", ["-a", "-d", "cwd", "-Fpn", "-p", pids.join(",")]);
    for (const l of (ls.stdout || "").split("\n")) if (l.startsWith("n") && l.slice(1) === real) return "busy";
  }
  return null;
}

// ---- git state of the main checkout (engine git safety) --------------------------------------------------------

const OP_HEADS = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"];
const ignoredPath = (p) => p.startsWith(".claude/") || p.startsWith("docs/superpowers/metrics/");
const sha12 = (s) => String(s).slice(0, 12);
// The sha `name` (a head file or ref) resolves to in the main checkout, or null.
function headOf(ctx, name) {
  const r = git(ctx, ctx.repo, ["rev-parse", "-q", "--verify", `${name}^{commit}`]);
  return r.status === 0 ? r.stdout.trim() : null;
}
// The operations under way: [{head, sha}] for each head file present.
const underWay = (ctx) => OP_HEADS.map((head) => ({ head, sha: headOf(ctx, head) })).filter((o) => o.sha);
const named = (ops) => ops.map((o) => `${o.head} ${sha12(o.sha)}`).join(", ");
// The paths a `git diff` names, a rename as both of its paths; null when git cannot say.
function diffPaths(ctx, args) {
  const r = git(ctx, ctx.repo, ["diff", "--name-only", "--no-renames", "-z", ...args]);
  return r.status === 0 ? [...new Set(r.stdout.split("\0").filter(Boolean))] : null;
}
// Staged paths, unmerged ones included; null when git cannot say.
const stagedPaths = (ctx) => diffPaths(ctx, ["--cached"]);
// Unstaged and untracked paths (porcelain Y column not blank), the engine's own folders left out.
function dirtyPaths(ctx) {
  const r = git(ctx, ctx.repo, ["status", "--porcelain"]);
  if (r.status !== 0) return [];
  return r.stdout.split("\n").filter((l) => l.length > 3 && l[1] !== " ").map((l) => l.slice(3).replace(/^"|"$/g, "")).filter((p) => !ignoredPath(p));
}
// What the main checkout holds besides HEAD: "MERGE_HEAD <sha12>; staged: a, b; dirty: c", or "nothing".
function leftState(ctx) {
  const ops = underWay(ctx);
  const staged = stagedPaths(ctx) || [];
  const dirty = dirtyPaths(ctx);
  const parts = [ops.length ? named(ops) : null, staged.length ? `staged: ${staged.join(", ")}` : null, dirty.length ? `dirty: ${dirty.join(", ")}` : null];
  return parts.filter(Boolean).join("; ") || "nothing";
}
// The proof that the operation under way is the engine's own: `head` names `sha`, ORIG_HEAD and HEAD are `pre`, no
// other head file exists, and nothing is staged outside what differs between `pre` and `sha`.
function ownOperation(ctx, { head, sha, pre }) {
  if (!sha || !pre || headOf(ctx, head) !== sha || headOf(ctx, "ORIG_HEAD") !== pre || headOf(ctx, "HEAD") !== pre) return false;
  if (underWay(ctx).some((o) => o.head !== head)) return false;
  const changed = diffPaths(ctx, [pre, sha]);
  const staged = stagedPaths(ctx);
  if (changed === null || staged === null) return false;
  const mine = new Set(changed);
  return staged.every((p) => mine.has(p));
}
// The second proof for a merge found after a restart, when the user has had time to work in it: the index and the
// merge's files are still what `git merge <sha>` on HEAD leaves, conflicts included. false when git cannot say.
function untouchedMerge(ctx, sha) {
  // `HEAD` and the full sha are the names `git merge <sha>` writes on its conflict markers
  const m = git(ctx, ctx.repo, ["merge-tree", "--write-tree", "--no-messages", "-z", "HEAD", sha]);
  if (m.error || (m.status !== 0 && m.status !== 1)) return false; // 1: with conflicts
  const [tree, ...conflicts] = m.stdout.split("\0").filter(Boolean); // each conflict as `ls-files -s` prints it
  const nameOf = (entry) => entry.slice(entry.indexOf("\t") + 1);
  const unmerged = new Set(conflicts.map(nameOf));
  const listed = git(ctx, ctx.repo, ["ls-tree", "-r", "-z", "--full-tree", tree]);
  const index = git(ctx, ctx.repo, ["ls-files", "-s", "-z"]);
  if (listed.status !== 0 || index.status !== 0) return false;
  const merged = listed.stdout.split("\0").filter(Boolean).filter((e) => !unmerged.has(nameOf(e)))
    .map((e) => { const [mode, , oid] = e.slice(0, e.indexOf("\t")).split(" "); return `${mode} ${oid} 0\t${nameOf(e)}`; });
  const lines = (entries) => entries.sort().join("\0");
  if (lines([...merged, ...conflicts]) !== lines(index.stdout.split("\0").filter(Boolean))) return false;
  return workTreeHolds(ctx, tree, [diffPaths(ctx, ["HEAD", sha]), diffPaths(ctx, ["HEAD", tree]), [...unmerged]]);
}
// Whether the files named in `lists` are in the main checkout's work tree as `tree` has them, read through a throwaway
// index so git applies its own filters, modes and links. A file the user wrote where the merge deleted one is untracked:
// `git merge --abort` refuses to overwrite it unless it is gitignored, which it overwrites: so no file may exist at a
// path `tree` lacks.
function workTreeHolds(ctx, tree, lists) {
  if (lists.includes(null)) return false;
  const mine = new Set(lists.flat());
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "engine-merge-"));
  try {
    const own = (args) => spawn(ctx, "git", ["-C", ctx.repo, ...args], { env: { ...envOf(ctx), GIT_INDEX_FILE: path.join(tmp, "index") } });
    if (own(["read-tree", tree]).status !== 0 || own(["update-index", "-q", "--refresh"]).error) return false;
    const differs = own(["diff-files", "--name-only", "--ignore-submodules=all", "-z"]);
    if (differs.status !== 0 || differs.stdout.split("\0").some((p) => mine.has(p))) return false;
    const held = own(["ls-files", "-z"]);
    if (held.status !== 0) return false;
    const inTree = new Set(held.stdout.split("\0"));
    const exists = (p) => { try { fs.lstatSync(path.join(ctx.repo, p)); return true; } catch { return false; } };
    return ![...mine].some((p) => !inTree.has(p) && exists(p));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
// Why the engine may not start an operation in the main checkout, or null: one under way, a dirty or busy checkout.
function checkoutRefusal(ctx) {
  const ops = underWay(ctx);
  if (ops.length) return `${named(ops)} in progress`;
  const busy = liveCheckoutBusy(ctx);
  if (busy === "dirty") return leftState(ctx);
  if (busy === "busy") return "a git process is running in it";
  return busy;
}

// ---- steps --------------------------------------------------------------------------------------------------

function mergeKey(ctx, spec) {
  const have = ctx.db.prepare("SELECT key FROM steps WHERE spec=? AND kind='merge' AND key LIKE ? ORDER BY created_at LIMIT 1")
    .get(spec.id, `merge:${spec.branch}@%`);
  if (have) return have.key;
  const base = spec.base || must(git(ctx, ctx.repo, ["merge-base", spec.branch, target(ctx)]), "merge-base");
  return `merge:${spec.branch}@${base}`;
}

function doMerge(ctx, spec) {
  const key = mergeKey(ctx, spec);
  const row = steps.getRow(ctx.db, key);
  const done = !!row && row.state === "done";
  if (!done) {
    // an engine killed during its own merge left it half done: aborted under both proofs, then merged again
    const was = row && row.state === "intent" ? row.result || {} : {};
    if (ownOperation(ctx, { head: "MERGE_HEAD", sha: was.sha, pre: was.pre }) && untouchedMerge(ctx, was.sha)) git(ctx, ctx.repo, ["merge", "--abort"]);
    const why = checkoutRefusal(ctx);
    if (why) return parked(`live checkout is mid-change: ${why}`, SITE_RECS.live_checkout);
    const cur = must(git(ctx, ctx.repo, ["rev-parse", "--abbrev-ref", "HEAD"]), "rev-parse");
    if (cur !== target(ctx)) return parked(`live checkout is on ${cur}, not ${target(ctx)}`, SITE_RECS.live_checkout);
  }
  try {
    const facts = { branch: spec.branch, target: target(ctx) };
    // what the proof needs: HEAD before the merge, and the commit merged
    if (!done) {
      facts.pre = must(git(ctx, ctx.repo, ["rev-parse", "HEAD"]), "rev-parse");
      facts.sha = must(git(ctx, ctx.repo, ["rev-parse", "--verify", `${spec.branch}^{commit}`]), "rev-parse");
    }
    const r = run(ctx, spec, "merge", key, facts, () => {
      const { pre, sha } = facts;
      if (typeof ctx.beforeMerge === "function") ctx.beforeMerge(); // test seam: what the user does between the checks and the merge
      const m = git(ctx, ctx.repo, ["merge", "--no-ff", "-m", `Merge branch '${spec.branch}'\n\nEngine-Step: ${key}`, sha]);
      if (m.status !== 0) {
        const first = (m.stdout || m.stderr || "").trim().split("\n")[0];
        // a merge git refused to start, or one the user started since the checks, is not the engine's to abort
        if (!ownOperation(ctx, { head: "MERGE_HEAD", sha, pre })) throw new Error(`merge refused, left as found: ${leftState(ctx)}: ${first}`);
        git(ctx, ctx.repo, ["merge", "--abort"]);
        throw new Error(`merge conflict: ${first}`);
      }
      return { branch: spec.branch, target: target(ctx), merge: must(git(ctx, ctx.repo, ["rev-parse", "HEAD"]), "rev-parse") };
    });
    return { merge: r.result.merge };
  } catch (e) {
    return parked(`merge failed: ${e.message}`);
  }
}

function mrGuard(spec) {
  if (!spec.push) return parked("push not permitted: no stored consent");
  if (PROTECTED.has(spec.branch)) return parked(`push not permitted: ${spec.branch} is a protected branch`);
  return null;
}

// `round` (the ci_fix jobs the spec has started) keys the push: round 0 is the push that opens the PR, and each later
// round pushes its ci_fix job's commits once. The PR is created once.
function doMr(ctx, spec, round = 0) {
  const g = mrGuard(spec);
  if (g) return g;
  commitLedger(ctx, spec); // before the push, so the PR carries it
  const sha = must(git(ctx, ctx.repo, ["rev-parse", spec.branch]), "rev-parse");
  const url = must(git(ctx, ctx.repo, ["config", "--get", "remote.origin.url"]), "remote url");
  run(ctx, spec, "push", roundKey(`push:${spec.id}:${spec.branch}`, round), { remote: "origin", ref: `refs/heads/${spec.branch}`, sha }, () => {
    must(git(ctx, ctx.repo, ["push", "origin", `${spec.branch}:refs/heads/${spec.branch}`]), "push");
    return { remote: "origin", ref: `refs/heads/${spec.branch}`, sha };
  });
  const github = /github\.com/.test(url);
  const argv = github
    ? ["gh", ["pr", "create", "--base", target(ctx), "--head", spec.branch, "--fill"]]
    : ["glab", ["mr", "create", "--target-branch", target(ctx), "--source-branch", spec.branch, "--fill", "--yes"]];
  const r = run(ctx, spec, "mr_create", `mr_create:${spec.id}`, { branch: spec.branch }, () => {
    const out = must(spawn(ctx, argv[0], argv[1], { cwd: ctx.repo }), argv[0]);
    const m = out.match(/https?:\/\/\S+/g);
    return { url: m ? m[m.length - 1] : out.split("\n").pop() };
  });
  return { url: r.result.url, github };
}

// ---- the PR after `mr create` (queue-fixes D12) -------------------------------------------------------------

const PR_POLL_S = 60; // a PR's checks are looked at no more often than this
const CI_LOG_MAX = 200 * 1024; // bytes of failed-job logs kept for a ci_fix job: the end, where the failure is
const CONFLICT = /is not mergeable: the merge commit cannot be cleanly created/; // gh's words for a PR that conflicts

// The CI-fix round of a spec (testing-model spec §3): how many ci_fix jobs it has started. Each job carries its number
// (`round` in its detail), so a retried or resumed job, a second row, is still one round.
function ciRound(ctx, spec) {
  let n = 0;
  for (const j of ctx.db.prepare("SELECT detail FROM jobs WHERE spec=? AND kind='ci_fix'").all(spec.id)) {
    let d = null;
    try { d = JSON.parse(j.detail); } catch (_) { /* no detail */ }
    if (d && Number.isInteger(d.round) && d.round > n) n = d.round;
  }
  return n;
}
// Round 0 keeps the key a spec already in flight has; a later round has its own.
const roundKey = (key, round) => (round ? `${key}:${round}` : key);
const ciLogPath = (ctx, spec, round) => path.join(paths.workspace(spec.worktree || ctx.worktree), "logs", `ci-red-${round}.log`);
// What a red PR gives the strategy instead of a park: it starts the ci_fix job, integrate never does.
const ciRed = (ctx, spec, url, round, mode, checks) => ({ outcome: "ci_red", mode, url, logs: ciLogPath(ctx, spec, round), round, checks });

// Writes the round's logs file: the last CI_LOG_MAX bytes of `text`.
function writeCiLog(ctx, spec, round, text) {
  const file = ciLogPath(ctx, spec, round);
  const buf = Buffer.from(String(text));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf.length > CI_LOG_MAX ? buf.subarray(buf.length - CI_LOG_MAX) : buf);
}

// The GitHub Actions runs of the red checks, from their links (`…/actions/runs/<run id>/job/<job id>`), each once.
const runsOf = (red) => [...new Set(red.map((c) => (/\/actions\/runs\/(\d+)/.exec(String(c.link || "")) || [])[1]).filter(Boolean))];

// `gh run view <id> --log-failed` of each run, one after the other; what gh could not give is said in its place.
function failedLogs(ctx, runs) {
  return runs.map((id) => {
    const r = spawn(ctx, "gh", ["run", "view", id, "--log-failed"], { cwd: ctx.repo, timeout: 120000, maxBuffer: 256 * 1024 * 1024 });
    return r.error || r.status !== 0 ? `(no failed logs for run ${id}: ${steps.ghWhy(r)})\n` : r.stdout;
  }).join("");
}

// A park about a PR: the question of an ask (D13), answered with approve or fail.
const prParked = (what, rec) => ({ ...parked(evidence.question(what, {}, rec), rec), options: "approve|fail" });
const linesOf = (r) => String(r.stderr || r.stdout || (r.error && r.error.message) || "").split("\n").map((l) => l.trim()).filter(Boolean);
const lastLine = (r) => linesOf(r).pop() || `exit ${r.status}`;
// What a refused `gh pr merge` says: its last line, and gh's reason when hint lines follow it.
function refusal(r) {
  const last = lastLine(r);
  const reason = linesOf(r).find((l) => l.includes("is not mergeable"));
  return reason && reason !== last ? `${last} (${reason})` : last;
}

// One look at the PR: {head} (merge that commit) | "wait" | {red: [the red checks]} | {noAnswer: why}. gh exits 8 while
// checks are pending and still prints them, so its JSON is read first. All green, or no check at all (the pre-merge
// suite was green), merges only once the watch is `settled`: right after `pr create`, CI may not have registered every
// check yet. The head is read before the checks, so a push after that read is refused by the merge.
function checksOf(ctx, url, settled) {
  const view = steps.askPr(ctx, url);
  const r = spawn(ctx, "gh", ["pr", "checks", url, "--json", "name,state,bucket,link"], { cwd: ctx.repo });
  let list = null;
  try { list = JSON.parse(r.stdout); } catch (_) { /* no JSON: stderr says why */ }
  if (!Array.isArray(list)) {
    if (!/no checks reported/.test(r.stderr || "")) return { noAnswer: steps.ghWhy(r) };
    list = [];
  }
  const red = list.filter((c) => c.bucket === "fail" || c.bucket === "cancel");
  if (red.length) return { red };
  if (!(settled && list.every((c) => c.bucket === "pass" || c.bucket === "skipping"))) return "wait";
  const head = view.pr && view.pr.head;
  return head ? { head } : { noAnswer: view.why || "gh pr view named no head commit" };
}

// Whether the red checks' runs can be acted on: every run `completed` (one job of a run fails minutes before the run
// ends, and gh gives no logs and no rerun of an unfinished run), and, after the round's rerun, past the attempt the
// rerun was made at (until then the red is the old attempt's). -> {attempts: {<run id>: n}}, or null: look again later.
function runsReady(ctx, runs, reran) {
  const attempts = {};
  for (const id of runs) {
    const { run: r } = steps.askRun(ctx, id);
    if (!r || r.status !== "completed") return null;
    const was = reran && reran.attempts ? reran.attempts[id] : undefined;
    if (was !== undefined && !(r.attempt > was)) return null;
    attempts[id] = r.attempt;
  }
  return { attempts };
}

// The one rerun of a round's red checks: `gh run rerun <run id> --failed` for each run, as one step row, so a restarted
// engine does not rerun again. The row's facts are the red check names, the runs and each run's attempt before the
// rerun: steps.CHECKS.ci_rerun reads a restart from them, and a step that runs again (killed midway, or reset after an
// ask) keeps them and reruns only the runs still at that attempt. The failed logs are read first, as a green rerun
// leaves none. -> the row's result {checks, runs, attempts, at}, or null when there is nothing to rerun or gh
// refused: the red is then taken as it is.
function rerunFailed(ctx, spec, round, red, attempts) {
  const key = `ci_rerun:${spec.id}:${round}`;
  const have = steps.getRow(ctx.db, key);
  if (have && have.state === "done") return have.result;
  const kept = have && have.result && have.result.attempts ? have.result : null; // an unfinished rerun's facts
  const runs = runsOf(red);
  if (!kept) writeCiLog(ctx, spec, round, runs.length ? failedLogs(ctx, runs) : `no GitHub Actions run among the red checks: ${red.map((c) => `${c.name} ${c.link || ""}`.trim()).join(", ")}\n`);
  if (!kept && (!runs.length || (have && have.state === "failed"))) return null;
  const facts = kept ? { checks: kept.checks, runs: kept.runs, attempts: kept.attempts, at: kept.at }
    : { checks: red.map((c) => c.name), runs, attempts, at: nowOf(ctx) };
  try {
    return run(ctx, spec, "ci_rerun", key, facts, () => {
      for (const id of facts.runs) {
        const { run: now, why } = steps.askRun(ctx, id);
        if (!now) throw new Error(`gh run view ${id}: ${why}`);
        if (now.attempt > facts.attempts[id]) continue; // rerun before the engine stopped
        const r = spawn(ctx, "gh", ["run", "rerun", id, "--failed"], { cwd: ctx.repo });
        if (r.error || r.status !== 0) throw new Error(`gh run rerun ${id}: ${steps.ghWhy(r)}`);
      }
      return facts;
    }).result;
  } catch (_) { return null; } // steps.run wrote the failed row
}

// Watches the checks until they decide: {head} to merge that commit, {ciRed} for the strategy, else {park}. The `pr_watch` row
// (`pr_watch:<spec>` in round 0, `pr_watch:<spec>:<n>` after the spec's n-th ci_fix job) is at intent while it watches
// and holds the watch's start, so a restarted engine keeps the timeout; it is done once the watch has decided, and an
// approve starts a new watch. No lock is held: the spec holds no turn while it waits (core's integrateOnly).
// Red checks get one rerun of their failed jobs per round, and the watch goes on: red again is a real failure (`fix`),
// green is a flaky test (`quarantine`), which is not merged. Red is acted on only when its runs are ready (runsReady):
// until then the watch looks again, under the same timeout.
async function prWatch(ctx, spec, url, round = 0) {
  const minutes = loadConfig(ctx.repo).pr_watch_timeout_min;
  const desc = { key: roundKey(`pr_watch:${spec.id}`, round), spec: spec.id, kind: "pr_watch" };
  const have = steps.getRow(ctx.db, desc.key);
  const resumed = !!have && have.state === "intent";
  const since = resumed ? have.result.since : nowOf(ctx);
  if (!resumed) steps.begin(ctx.db, { ...desc, facts: { url, since } }, stepOpts(ctx));
  const decided = (decision, answer) => {
    steps.finish(ctx.db, desc, { url, since, decision }, stepOpts(ctx));
    return answer;
  };
  const park = (decision, asked) => decided(decision, { park: asked });
  const rerunOf = () => { const r = steps.getRow(ctx.db, `ci_rerun:${spec.id}:${round}`); return r && r.state === "done" ? r.result : null; };
  for (;;) {
    live(ctx);
    const at = nowOf(ctx);
    const seen = checksOf(ctx, url, at - since >= PR_POLL_S);
    const reran = rerunOf();
    if (seen.head && reran) return decided("flaky", { ciRed: ciRed(ctx, spec, url, round, "quarantine", reran.checks) });
    if (seen.head) return decided("merge", { head: seen.head });
    const ready = seen.red ? runsReady(ctx, runsOf(seen.red), reran) : null;
    if (ready) {
      const names = seen.red.map((c) => c.name);
      if (reran) { // red again: the logs of this attempt replace the first one's
        const runs = runsOf(seen.red);
        if (runs.length) writeCiLog(ctx, spec, round, failedLogs(ctx, runs));
        return decided("red", { ciRed: ciRed(ctx, spec, url, round, "fix", names) });
      }
      if (!rerunFailed(ctx, spec, round, seen.red, ready.attempts)) return decided("red", { ciRed: ciRed(ctx, spec, url, round, "fix", names) });
    } else if (at - since >= minutes * 60) {
      const what = `checks still pending after ${minutes} min on ${url}`;
      // gh was silent on this look: the ask carries why, as waiting longer will not help (D13)
      if (seen.noAnswer) return park("pending", prParked(`${what} (gh gave no answer: ${seen.noAnswer})`, SITE_RECS.pr_noanswer));
      const rec = { ...SITE_RECS.pr_pending, why: SITE_RECS.pr_pending.why.replace("<n>", minutes) };
      return park("pending", prParked(what, rec));
    }
    while (nowOf(ctx) - at < PR_POLL_S) {
      await pause(ctx);
      live(ctx);
    }
  }
}

// `gh pr merge <url> --merge --match-head-commit <head>`, once: a PR that already reads MERGED (an engine killed after
// the merge, or a merge by hand) completes the step, and a PR that cannot be read is not merged, as it may be merged
// already. `head` is the commit the watch saw green. -> {sha, number}, or the park; a refusal because the PR conflicts
// with its base is a `ci_red` in rebase mode instead, with gh's words as its logs file.
function prMerge(ctx, spec, url, head, round = 0) {
  try {
    return run(ctx, spec, "pr_merge", `pr_merge:${spec.id}`, { url }, () => {
      let { pr, why } = steps.askPr(ctx, url);
      if (!pr) throw Object.assign(new Error(why), { unread: true });
      if (pr.state !== "MERGED") {
        const m = spawn(ctx, "gh", ["pr", "merge", url, "--merge", "--match-head-commit", head], { cwd: ctx.repo });
        if (m.error || m.status !== 0) throw new Error(refusal(m));
        ({ pr } = steps.askPr(ctx, url));
        // exit 0 is not a merge: with a merge queue gh only queues the PR
        if (!pr || pr.state !== "MERGED") throw new Error(`it exited 0 but the PR reads ${pr ? pr.state : "nothing (gh pr view failed)"}`);
      }
      return { url, sha: pr.sha, number: pr.number };
    }).result;
  } catch (e) {
    if (e.unread) return prParked(`cannot tell whether ${url} is merged: ${e.message}`, SITE_RECS.pr_noanswer);
    if (CONFLICT.test(e.message)) {
      writeCiLog(ctx, spec, round, `gh pr merge refused on ${url}: ${e.message}\n`);
      return ciRed(ctx, spec, url, round, "rebase", []);
    }
    return prParked(`gh pr merge refused on ${url}: ${e.message}`, SITE_RECS.pr_refused);
  }
}

// Why a `git pull` failed: git puts the fetch progress on stderr and CONFLICT on stdout, so both are read for its last
// fatal, error or CONFLICT line, with the file names indented under it; else the last line of the two.
function pullReason(r, timeoutMs) {
  if (r.error && r.error.code === "ETIMEDOUT") return `timed out after ${Math.round(timeoutMs / 1000)} s`;
  if (r.error) return r.error.message;
  if (r.signal) return `killed by ${r.signal}`;
  const lines = `${r.stdout}\n${r.stderr}`.split("\n");
  let at = -1;
  lines.forEach((l, i) => { if (/^(fatal|error|CONFLICT)/.test(l)) at = i; });
  if (at < 0) return lines.map((l) => l.trim()).filter(Boolean).pop() || `exit ${r.status}`;
  const files = [];
  for (let i = at + 1; /^\s+\S/.test(lines[i] || ""); i += 1) files.push(lines[i].trim());
  return files.length ? `${lines[at].trim()} ${files.join(", ")}` : lines[at].trim();
}

// Brings the target in the main checkout up to the merge on the remote, when it is clean and on the target. The caller
// holds the main lock. Fetch and merge are two processes, each with a timeout: a kill of `git pull` leaves its merge
// child running. It never aborts what it cannot prove its own: a failed merge is aborted only under ownOperation,
// else what it left is named. No step row: a repeated pull changes nothing. -> why nothing moved, or null.
function pullTarget(ctx) {
  const why = checkoutRefusal(ctx);
  if (why) return why;
  const cur = (git(ctx, ctx.repo, ["rev-parse", "--abbrev-ref", "HEAD"]).stdout || "").trim();
  if (cur !== target(ctx)) return `on ${cur}`;
  const pre = headOf(ctx, "HEAD");
  const tmo = ctx.pullTimeoutMs || PULL_TIMEOUT_MS;
  // LC_ALL=C: the reason is read from git's own words
  const env = { ...envOf(ctx), LC_ALL: "C" };
  const f = spawn(ctx, "git", ["-C", ctx.repo, "fetch", "origin", target(ctx)], { env, timeout: tmo });
  // a fetch moves nothing in the checkout
  if (f.error || f.status !== 0) return `pull failed: ${pullReason(f, tmo)}`;
  const sha = headOf(ctx, "FETCH_HEAD");
  const m = spawn(ctx, "git", ["-C", ctx.repo, "merge", "--no-edit", "FETCH_HEAD"], { env, timeout: tmo });
  if (!m.error && m.status === 0) return null;
  const reason = pullReason(m, tmo);
  if (ownOperation(ctx, { head: "MERGE_HEAD", sha, pre })) {
    git(ctx, ctx.repo, ["merge", "--abort"]);
    return `pull failed: ${reason}`;
  }
  const left = leftState(ctx);
  return `pull failed: ${reason}${left === "nothing" ? "" : `; left as found: ${left}`}`;
}

// GitHub: watch the checks, merge, pull. The PR's checks were the post-merge run. -> {outcome}: a park's is "parked",
// a red or conflicting PR's "ci_red".
async function landPr(ctx, spec, url, round) {
  let head = null; // a finished merge step needs none
  if ((steps.getRow(ctx.db, `pr_merge:${spec.id}`) || {}).state !== "done") {
    const watched = await prWatch(ctx, spec, url, round);
    if (watched.park) return watched.park;
    if (watched.ciRed) return watched.ciRed;
    head = watched.head;
  }
  const merged = prMerge(ctx, spec, url, head, round);
  if (merged.outcome === "parked" || merged.outcome === "ci_red") return merged;
  const why = await withLock(ctx, spec, locks.MAIN, async () => pullTarget(ctx));
  return { outcome: `merged ${merged.sha} (PR #${merged.number})${why ? `; local ${target(ctx)} not pulled: ${why}` : ""}` };
}

// GitLab: auto-merge set once; GitLab merges when the pipeline succeeds. -> {outcome} (a park's is "parked").
function autoMerge(ctx, spec, url) {
  try {
    run(ctx, spec, "mr_automerge", `mr_automerge:${spec.id}`, { url }, () => {
      const r = spawn(ctx, "glab", ["mr", "merge", url, "--auto-merge", "--yes"], { cwd: ctx.repo });
      if (r.error || r.status !== 0) throw new Error(lastLine(r));
      return { url };
    });
  } catch (e) {
    return prParked(`glab mr merge refused on ${url}: ${e.message}`, SITE_RECS.pr_refused);
  }
  return { outcome: `mr ${url} (auto-merge set)` };
}

// The ledger commit: `merge` -> the target branch in the main checkout (after the merge); `mr` and `keep` -> the
// spec branch in the spec worktree, so the main checkout never moves (for `mr` it runs before the push).
// `specBranch` (a dropped spec): the spec branch whatever the stored answer and the outcome, and only in a checkout
// that is on that branch. The spec's worktree may be gone, or be the user's by now: nothing is written anywhere else.
function commitLedger(ctx, spec, outcome = "", { specBranch = false } = {}) {
  const rel = path.join("docs/superpowers/ledgers", path.basename(spec.plan || spec.id).replace(/\.md$/, ""));
  const file = path.join(rel, "progress.md");
  // A failed or denied spec never merged: its ledger goes on the spec branch whatever the stored answer.
  const onSpecBranch = specBranch || spec.integration === "mr" || spec.integration === "keep" || isFailure(outcome);
  const dir = onSpecBranch ? (spec.worktree || ctx.worktree) : ctx.repo;
  const branch = onSpecBranch ? spec.branch : target(ctx);
  run(ctx, spec, "commit_ledger", `commit_ledger:${spec.id}`, { branch, dir }, () => {
    if (specBranch) {
      const cur = git(ctx, dir, ["rev-parse", "--abbrev-ref", "HEAD"]);
      if (cur.error || cur.status !== 0 || cur.stdout.trim() !== branch) throw new Error(`no checkout of ${branch} at ${dir}: the ledger is not committed`);
    }
    const events = ctx.db.prepare("SELECT kind, detail FROM events WHERE spec=? ORDER BY seq").all(spec.id);
    fs.mkdirSync(path.join(dir, rel), { recursive: true });
    fs.writeFileSync(path.join(dir, file), ledger.render(events));
    must(git(ctx, dir, ["add", "--", file]), "git add");
    must(git(ctx, dir, ["commit", "-q", "-m", `docs(ledger): ${spec.id} progress\n\nEngine-Step: commit_ledger:${spec.id}`, "--", file]), "git commit");
    return { file, branch, dir };
  });
}

// The argv (after tmux-ctl) of `metrics record` for a spec's end: the outcome, its budget spend and the session id -> job
// kind of its engine jobs, so the metrics side can tell engine jobs from the lead's (Global Constraints). One builder:
// the parked-failed record of Task 8 calls it too.
function metricsRecordArgv(ctx, spec, outcome) {
  const cur = ctx.db.prepare("SELECT * FROM specs WHERE id=?").get(spec.id) || spec;
  const caps = loadConfig(ctx.repo).budget;
  const pick = (v, d) => (v === undefined || v === null ? d : v);
  const jobs = ctx.db.prepare("SELECT session_id, kind, ended_at, started_at, tokens FROM jobs WHERE spec=? ORDER BY rowid").all(spec.id);
  const engineJobs = {};
  for (const j of jobs) if (j.session_id) engineJobs[j.session_id] = j.kind;
  const budget = {
    attempts: [pick(cur.spent_attempts, 0), pick(cur.budget_attempts, caps.attempts)],
    tokens: [pick(cur.spent_tokens, 0), pick(cur.budget_tokens, caps.tokens)],
    lower_bound: jobs.some((j) => j.ended_at !== null && j.started_at !== null && j.tokens === null),
  };
  return ["metrics", "record", spec.id, "--batch", String(spec.batch), "--outcome", outcome,
    "--budget", JSON.stringify(budget), "--engine-jobs", JSON.stringify(engineJobs)];
}

// commit_ledger, metrics_record (only with a batch; its failure is recorded, never thrown), worktree_remove (only when `removeWorktree`).
// `dropped` (`engine drop` of a parked spec): the ledger goes on the spec branch whatever the outcome says, and a ledger
// that cannot be committed is a failed step like a failed record: the user's drop still ends the spec.
function finalize(ctx, spec, outcome, { removeWorktree = false, dropped = false } = {}) {
  if (dropped) {
    try { commitLedger(ctx, spec, outcome, { specBranch: true }); } catch (_) { /* steps.run already wrote the failed row and its step_failed event */ }
  } else {
    commitLedger(ctx, spec, outcome);
  }
  // Measurement never blocks a spec: no batch -> no step at all; a failing record stays a failed step and finalize goes on.
  if (!ctx.noMetrics && spec.batch != null && spec.batch !== "") { // noMetrics: the engine core records off the tick
    try {
      run(ctx, spec, "metrics_record", `metrics_record:${spec.id}`, { spec: spec.id, batch: spec.batch }, () => {
        must(spawn(ctx, tmuxCtl(ctx), metricsRecordArgv(ctx, spec, outcome), { cwd: ctx.repo }), "metrics record");
        return { spec: spec.id, batch: spec.batch, outcome };
      });
    } catch (_) { /* steps.run already wrote the failed row and its step_failed event */ }
  }
  if (removeWorktree) {
    const wt = spec.worktree || ctx.worktree;
    run(ctx, spec, "worktree_remove", `worktree_remove:${spec.id}`, { path: wt }, () => {
      must(git(ctx, ctx.repo, ["worktree", "remove", wt]), "worktree remove");
      return { path: wt };
    });
  }
}

// ---- the improve loop's merge entry (improve plan Task 10, rulings A16 and A17) -------------------------------------------

// The sha of the commit on `ref` whose message has the line `Engine-Step: <key>`, or null.
function stepCommit(ctx, key, ref) {
  const r = git(ctx, ctx.repo, ["log", ref, "--format=%H%n%B%x00"]);
  if (r.error || r.status !== 0) return null;
  const want = `Engine-Step: ${key}`;
  for (const rec of r.stdout.split("\0")) {
    const lines = rec.trim().split("\n");
    if (lines.slice(1).some((l) => l.trim() === want)) return lines[0];
  }
  return null;
}

// {state, class, ...} of a proposal from `tmux-ctl improve show <id> --json`, or null.
function proposalOf(ctx, id) {
  const args = ["improve", ...(ctx.project ? ["--project", ctx.project] : []), "show", id, "--json"];
  const r = spawn(ctx, tmuxCtl(ctx), args, { cwd: ctx.repo });
  if (r.error || r.status !== 0) return null;
  try {
    const p = JSON.parse(r.stdout);
    return p && typeof p === "object" && typeof p.state === "string" ? p : null;
  } catch (_) { return null; }
}

// The first protected path the one commit of `branch` (over `base`) touches, or null.
function protectedPath(ctx, base, branch) {
  const names = must(git(ctx, ctx.repo, ["diff", "--name-only", "--no-renames", base, branch]), "git diff").split("\n").filter(Boolean);
  for (const p of names) {
    if (!improve.isProtected(p)) continue;
    const diff = git(ctx, ctx.repo, ["diff", "-U0", "--no-renames", base, branch, "--", p]);
    const old = git(ctx, ctx.repo, ["show", `${base}:${p}`]);
    if (diff.status !== 0 || improve.isProtected(p, { hunks: improve.hunksOf(diff.stdout), src: old.status === 0 ? old.stdout : "" })) return p;
  }
  return null;
}

// Rebases `branch` onto the target in a worktree of its own, never in the live checkout.
function rebaseOnto(ctx, branch) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "improve-merge-"));
  const wt = path.join(tmp, "wt");
  try {
    must(git(ctx, ctx.repo, ["worktree", "add", "-q", wt, branch]), "worktree add");
    const r = git(ctx, wt, ["rebase", target(ctx)]);
    if (r.status !== 0) {
      git(ctx, wt, ["rebase", "--abort"]);
      throw new Error(`rebase conflict: ${branch} no longer applies on ${target(ctx)}`);
    }
  } finally {
    git(ctx, ctx.repo, ["worktree", "remove", "--force", wt]);
    fs.rmSync(tmp, { recursive: true, force: true });
    git(ctx, ctx.repo, ["worktree", "prune"]);
  }
}

// Lands the one commit of `improve/<id>` on the target: rebase in its own worktree, then `merge --ff-only`, so the commit
// with `Proposal: <id>` and `Engine-Step: <key>` is the commit on the target and no merge commit exists (ruling A16).
// One `steps` row, kind `merge`, key `key`. ctx = {db, repo, tmuxCtl?, project?, env?, now?, target?}.
// -> {outcome: "merged", commit} | {outcome: "waiting"|"refused"|"failed", why}. Nothing is written for waiting and refused.
function mergeBranch(ctx, { branch, key, proposal }) {
  const tgt = target(ctx);
  const refused = (why) => ({ outcome: "refused", why });
  if (!/^improve\/[A-Za-z0-9._-]+$/.test(String(branch))) return refused(`${branch} is not an improve branch`);
  if (!/^[A-Za-z0-9_-]+$/.test(String(proposal))) return refused(`bad proposal id ${proposal}`);
  if (!new RegExp(`^improve:${proposal}[@:]`).test(String(key))) return refused(`key must start with improve:${proposal}`);
  const have = steps.getRow(ctx.db, key);
  if (have && have.state === "done") return { outcome: "merged", commit: have.result.commit, reused: true };
  const desc = { key, spec: null, kind: "merge" };
  // resume (spec 10.4): the commit is already on the target, the row was never finished
  const landed = stepCommit(ctx, key, tgt);
  if (landed) {
    steps.finish(ctx.db, desc, { branch, target: tgt, commit: landed, reconciled: true }, stepOpts(ctx));
    return { outcome: "merged", commit: landed };
  }
  if (git(ctx, ctx.repo, ["rev-parse", "-q", "--verify", `refs/heads/${branch}`]).status !== 0) return { outcome: "failed", why: `no branch ${branch}` };
  let base;
  try {
    base = must(git(ctx, ctx.repo, ["merge-base", tgt, branch]), "merge-base");
    const n = Number(must(git(ctx, ctx.repo, ["rev-list", "--count", `${base}..${branch}`]), "rev-list"));
    if (n !== 1) return refused(`${branch} has ${n} commits, want 1`);
    const msg = must(git(ctx, ctx.repo, ["log", "-1", "--format=%B", branch]), "git log").split("\n").map((l) => l.trim());
    if (!msg.includes(`Proposal: ${proposal}`)) return refused(`${branch} has no Proposal: ${proposal} trailer`);
    if (!msg.includes(`Engine-Step: ${key}`)) return refused(`${branch} has no Engine-Step: ${key} trailer`);
    const p = proposalOf(ctx, proposal);
    if (!p) return refused(`cannot read proposal ${proposal}`);
    const hit = protectedPath(ctx, base, branch);
    if (hit && !(p.state === "promoted" && p.class !== "protected")) return refused(`protected path ${hit}`);
  } catch (e) {
    return { outcome: "failed", why: e.message };
  }
  if (liveCheckoutBusy(ctx)) return { outcome: "waiting", why: "live checkout is mid-change" };
  const cur = git(ctx, ctx.repo, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (cur.status !== 0 || cur.stdout.trim() !== tgt) return { outcome: "waiting", why: `live checkout is on ${(cur.stdout || "").trim() || "?"}, not ${tgt}` };
  try {
    const r = steps.run(ctx.db, { ...desc, facts: { branch, target: tgt } }, () => {
      if (base !== must(git(ctx, ctx.repo, ["rev-parse", tgt]), "rev-parse")) rebaseOnto(ctx, branch);
      must(git(ctx, ctx.repo, ["merge", "--ff-only", "-q", branch]), "merge --ff-only");
      return { branch, target: tgt, commit: must(git(ctx, ctx.repo, ["rev-parse", "HEAD"]), "rev-parse") };
    }, stepOpts(ctx));
    return { outcome: "merged", commit: r.result.commit };
  } catch (e) {
    return { outcome: "failed", why: e.message };
  }
}

// ---- entry points -------------------------------------------------------------------------------------------

async function runIntegrate(ctx, spec) {
  if (!integrationAllowed(loadConfig(ctx.repo), spec.integration)) return parked(`integration ${spec.integration} is not allowed by engine.json integrations`);
  const wt = spec.worktree || ctx.worktree;
  const merged = spec.integration === "merge";
  const stepDone = (key) => (steps.getRow(ctx.db, key) || {}).state === "done";
  // past its merge, or with its PR open, the spec is not tested again here: the post-merge run or the PR's checks follow
  const tested = merged ? stepDone(mergeKey(ctx, spec)) : spec.integration === "mr" && stepDone(`mr_create:${spec.id}`);
  if (!tested) {
    const before = await testsWithRerun(ctx, wt, spec, "before");
    if (!before.ok) return { outcome: "tests_red_before", ...evidenceOf(before) };
  }
  let outcome;
  if (merged) {
    // the main lock: one merge into the main checkout at a time, from the merge to the end of its post-merge run. A
    // spec not on the target yet also waits while another spec's red merge is being decided, and parks when that spec
    // waits for the user; one that is on it does neither, so no two specs can wait for each other.
    const redOf = tested ? null : () => locks.redMerge(ctx.db, spec.id);
    const m = await withLock(ctx, spec, locks.MAIN, async () => {
      const done = doMerge(ctx, spec);
      if (done.outcome === "parked") return done;
      const after = await testsWithRerun(ctx, ctx.repo, spec, "after");
      // written while the lock is held: the core's `integrated` comes a tick later, and the next merge must see this
      specEvent(ctx, spec, "post_merge", { ok: after.ok, merge: done.merge, text: `tests ${after.ok ? "green" : "red"} after the merge` });
      return after.ok ? done : { outcome: "tests_red", merge: done.merge, ...evidenceOf(after) };
    }, redOf);
    if (m.outcome) return m;
    outcome = "merged";
  } else if (spec.integration === "mr") {
    const round = ciRound(ctx, spec);
    const m = doMr(ctx, spec, round);
    if (m.outcome === "parked") return m;
    const landed = m.github ? await landPr(ctx, spec, m.url, round) : autoMerge(ctx, spec, m.url);
    if (landed.outcome === "parked" || landed.outcome === "ci_red") return landed; // ci_red: the strategy starts a ci_fix job
    outcome = landed.outcome;
  } else if (spec.integration === "keep") {
    outcome = `kept ${spec.branch}`;
  } else {
    return parked(`unknown integration answer: ${spec.integration}`);
  }
  finalize(ctx, spec, outcome, { removeWorktree: merged });
  return { outcome };
}

// The commit a revert in progress in the main checkout is of, or null.
function revertHead(ctx) {
  const r = git(ctx, ctx.repo, ["rev-parse", "-q", "--verify", "REVERT_HEAD"]);
  return r.status === 0 ? r.stdout.trim() : null;
}

// `git revert` of the merge and its commit. It throws; `revert` turns the throw into the revert park. A revert in progress
// is the engine's own only when it is of this merge and `own`: the step row was at intent before this attempt (the engine
// was killed before its commit). It is then finished only when the staged tree is exactly the revert's. Any other start
// needs a checkout that is the engine's to change: no operation under way, nothing staged or dirty, on the target branch.
// A failure aborts the revert of this merge it leaves, and nothing else: `--abort` also drops staged changes, and after a
// revert git refused to start it would end the user's cherry-pick.
function revertMerge(ctx, sha, key, own) {
  const theirs = revertHead(ctx);
  const commit = () => must(git(ctx, ctx.repo, ["commit", "-q", "-m", `Revert merge ${sha12(sha)}\n\nEngine-Step: ${key}`]), "git commit");
  if (own && theirs === sha) {
    const m = git(ctx, ctx.repo, ["merge-tree", "--write-tree", `--merge-base=${sha}`, "HEAD", `${sha}^1`]);
    const w = git(ctx, ctx.repo, ["write-tree"]);
    const want = m.status === 0 ? m.stdout.split("\n")[0].trim() : null;
    if (!want || w.status !== 0 || w.stdout.trim() !== want) {
      throw new Error(`a revert of ${sha12(sha)} is under way with changes it did not make: ${leftState(ctx)}`);
    }
    commit();
    return { merge: sha, revert: must(git(ctx, ctx.repo, ["rev-parse", "HEAD"]), "rev-parse") };
  }
  const why = checkoutRefusal(ctx);
  if (why) throw new Error(`the main checkout is mid-change: ${why}`);
  // checkoutRefusal passes what is staged in the engine's own folders, which the revert would commit or its abort drop
  const staged = stagedPaths(ctx);
  if (staged === null) throw new Error("cannot read what is staged in the main checkout");
  if (staged.length) throw new Error(`the main checkout is mid-change: staged: ${staged.join(", ")}`);
  const cur = git(ctx, ctx.repo, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const branch = cur.status === 0 ? cur.stdout.trim() : "?";
  if (branch !== target(ctx)) throw new Error(`the main checkout is on ${branch}, not ${target(ctx)}`);
  try {
    must(git(ctx, ctx.repo, ["revert", "-m", "1", "--no-commit", sha]), "git revert");
    commit();
  } catch (e) {
    if (revertHead(ctx) === sha) git(ctx, ctx.repo, ["revert", "--abort"]);
    throw e;
  }
  return { merge: sha, revert: must(git(ctx, ctx.repo, ["rev-parse", "HEAD"]), "rev-parse") };
}

// Reverts the spec's merge under the main lock. -> {outcome: "reverted"}; {outcome: "waiting"} while another spec holds
// the lock (the caller tries again on a later tick); or the revert park {outcome: "parked", question, recommendation,
// options: "approve|fail", merge}, never a throw for a git failure.
function revert(ctx, spec) {
  const row = ctx.db.prepare("SELECT key FROM steps WHERE spec=? AND kind='merge' AND state='done' ORDER BY created_at DESC LIMIT 1").get(spec.id);
  if (!row) return parked("no merge to revert");
  const sha = steps.getRow(ctx.db, row.key).result.merge;
  const key = `revert:${sha}`;
  const was = (steps.getRow(ctx.db, key) || {}).state; // read before `run`, which writes the row at intent
  const finished = was === "done"; // a finished revert is only reported
  if (!finished && !tryLock(ctx, spec, locks.MAIN)) return { outcome: "waiting", merge: sha };
  try {
    const r = run(ctx, spec, "revert", key, { merge: sha }, () => revertMerge(ctx, sha, key, was === "intent"));
    return { outcome: "reverted", merge: sha, revert: r.result.revert };
  } catch (e) {
    return { ...parked(`revert of ${spec.id}'s merge ${sha12(sha)} not done: ${e.message}`, SITE_RECS.revert_blocked), options: "approve|fail", merge: sha };
  } finally {
    locks.release(ctx.db, locks.MAIN, spec.id);
  }
}

module.exports = { isFailure, run: runIntegrate, revert, finalize, metricsRecordArgv, runTests, withLock, liveCheckoutBusy, underWay, leftState, ownOperation, checkoutRefusal, mergeBranch, TEST_TIMEOUT };
