"use strict";
// Queue-fixes D12: after `mr create`, a GitHub `mr` spec watches the PR's checks and merges it when they are green; a
// GitLab one sets auto-merge once. gh and glab are stub scripts on PATH that answer from files, `origin` is a local bare
// repository behind a github.com / gitlab.com URL (`insteadOf`), and the watch's clock is the test's: no network.
// Each test names the mutation of the production code that makes it fail.
const nodeTest = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const { tmpEnv, gitRepo } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const integrate = require("../lib/engine/integrate");
const steps = require("../lib/engine/steps");
const locks = require("../lib/engine/locks");
const policy = require("../lib/engine/policy");

const cleanups = [];
nodeTest.after(() => { for (const c of cleanups.reverse()) { try { c(); } catch (_) { /* ignore */ } } });
// every test has a limit: a watch that never ends fails its test instead of hanging the run
const test = (name, fn) => nodeTest(name, { timeout: 30000 }, fn);

const GH_URL = "https://github.com/o/r/pull/7";
const GL_URL = "https://gitlab.com/o/r/-/merge_requests/3";
const SHA = "0123456789abcdef0123456789abcdef01234567";
const check = (name, bucket) => ({ name, state: bucket.toUpperCase(), bucket });
// a check of a GitHub Actions run: its link names the run, as `gh pr checks --json link` gives it
const runCheck = (name, bucket, run) => ({ ...check(name, bucket), link: `https://github.com/o/r/actions/runs/${run}/job/${run}9` });
const HEAD = "aaaa111122223333444455556666777788889999";
const OPEN = { state: "OPEN", number: 7, mergeCommit: null, headRefOid: HEAD };
const MERGED = { state: "MERGED", number: 7, mergeCommit: { oid: SHA }, headRefOid: HEAD };
const MERGE_ARGV = `gh pr merge ${GH_URL} --merge --match-head-commit ${HEAD}`;
const VIEW_ARGV = `gh pr view ${GH_URL} --json state,number,mergeCommit,headRefOid`;

// The gh stub: it logs argv and answers from files in `d`. `pr merge` fails with merge_rc/merge_err when they exist,
// else runs `on_merge` (a test's real merge in the bare origin) or writes merged.json over view.json. `run rerun` fails
// with rerun_rc, else leaves `reran`: from then on `pr checks` answers checks_rerun.json and `run view` log_rerun.txt,
// when those exist. `run view <id> --json status,attempt` answers run.json (run_rerun.json after that run's rerun), else a
// completed run at attempt 1 (2 after a rerun); `--log-failed` of a run that is not completed is refused, as is its rerun.
const ghStub = (d, log) => `#!/bin/sh
echo "gh $*" >> "${log}"
d="${d}"
run_json() { # $1: the run id; a run is past its rerun once the file reran_<id> exists
  if [ -f "$d/reran_$1" ]; then
    if [ -f "$d/run_rerun.json" ]; then cat "$d/run_rerun.json"; else echo '{"status":"completed","attempt":2}'; fi
  elif [ -f "$d/run.json" ]; then cat "$d/run.json"; else echo '{"status":"completed","attempt":1}'; fi
}
case "$1 $2" in
  "pr create") echo "${GH_URL}" ;;
  "pr checks")
    [ -f "$d/now" ] && cat "$d/now" >> "$d/checked_at"
    [ -f "$d/checks_err" ] && cat "$d/checks_err" >&2
    if [ -f "$d/reran" ] && [ -f "$d/checks_rerun.json" ]; then cat "$d/checks_rerun.json"
    elif [ -f "$d/checks.json" ]; then cat "$d/checks.json"; fi
    [ -f "$d/pushed.json" ] && mv "$d/pushed.json" "$d/view.json" # a push that lands after this answer
    if [ -f "$d/checks_rc" ]; then exit "$(cat "$d/checks_rc")"; fi ;;
  "pr view")
    if [ -f "$d/view_budget" ]; then # how many more views are answered
      n=$(cat "$d/view_budget"); [ "$n" -gt 0 ] || { echo "HTTP 502" >&2; exit 1; }; echo $((n - 1)) > "$d/view_budget"
    fi
    [ -f "$d/view.json" ] || { echo "HTTP 502" >&2; exit 1; }
    cat "$d/view.json" ;;
  "pr merge")
    if [ -f "$d/merge_rc" ]; then cat "$d/merge_err" >&2; exit "$(cat "$d/merge_rc")"; fi
    if [ -x "$d/on_merge" ]; then "$d/on_merge"; else cp "$d/merged.json" "$d/view.json"; fi ;;
  "run rerun")
    if [ -f "$d/rerun_rc" ]; then echo "run $3 cannot be rerun" >&2; exit "$(cat "$d/rerun_rc")"; fi
    if run_json "$3" | grep -qv '"completed"'; then echo "run $3 cannot be rerun; This workflow is already running" >&2; exit 1; fi
    : > "$d/reran"; : > "$d/reran_$3" ;;
  "run view")
    if [ "$4" = "--json" ]; then
      [ -f "$d/run_err" ] && { cat "$d/run_err" >&2; exit 1; }
      run_json "$3"
    elif run_json "$3" | grep -qv '"completed"'; then echo "run $3 is still in progress; logs will be available when it is complete" >&2; exit 1
    elif [ -f "$d/reran" ] && [ -f "$d/log_rerun.txt" ]; then cat "$d/log_rerun.txt"
    elif [ -f "$d/log_failed.txt" ]; then cat "$d/log_failed.txt"; fi ;;
esac
`;
const glabStub = (d, log) => `#!/bin/sh
echo "glab $*" >> "${log}"
d="${d}"
case "$1 $2" in
  "mr create") echo "${GL_URL}" ;;
  "mr merge") if [ -f "$d/merge_rc" ]; then cat "$d/merge_err" >&2; exit "$(cat "$d/merge_rc")"; fi ;;
esac
`;

// engine_integrate.test.js's setup(), with: gh/glab stubs that answer from files, an `mr` spec with push consent, a
// github.com (or gitlab.com) origin URL that git rewrites to the bare repository, and a fake clock.
function setup({ remoteUrl = "https://github.com/o/r.git", config = {}, tick = 7, pullTimeoutMs } = {}) {
  const e = tmpEnv();
  cleanups.push(() => e.restore());
  const g = gitRepo();
  cleanups.push(() => g.cleanup());
  const bare = path.join(e.root, "remote.git");
  cp.execFileSync("git", ["init", "-q", "--bare", bare]);
  g.git("remote", "add", "origin", bare);
  const suiteRuns = path.join(e.root, "suite_runs");
  fs.mkdirSync(path.join(g.dir, "docs/superpowers"), { recursive: true });
  fs.writeFileSync(path.join(g.dir, "docs/superpowers/engine.json"), JSON.stringify({ test: `echo run >> "${suiteRuns}"`, ...config }));
  g.git("add", "docs/superpowers/engine.json");
  g.git("commit", "-q", "-m", "engine.json");
  g.git("push", "-q", "origin", "main");
  const base = g.git("rev-parse", "HEAD").trim();
  const wt = path.join(e.root, "wt");
  g.git("worktree", "add", "-q", "-b", "feat-a", wt, "main");
  fs.writeFileSync(path.join(wt, "feature.txt"), "f\n");
  cp.execFileSync("git", ["-C", wt, "add", "feature.txt"]);
  cp.execFileSync("git", ["-C", wt, "commit", "-q", "-m", "feat"]);
  g.git("config", `url.${bare}.insteadOf`, remoteUrl);
  g.git("remote", "set-url", "origin", remoteUrl);
  const bin = path.join(e.root, "bin");
  const d = path.join(e.root, "forge");
  fs.mkdirSync(bin);
  fs.mkdirSync(d);
  const log = path.join(e.root, "calls.log");
  fs.writeFileSync(path.join(bin, "gh"), ghStub(d, log), { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "glab"), glabStub(d, log), { mode: 0o755 });
  const tc = path.join(bin, "tmux-ctl");
  fs.writeFileSync(tc, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const db = dbm.open("p");
  const spec = { id: "s1", integration: "mr", push: 1, batch: null, branch: "feat-a", worktree: wt, base, plan: "docs/superpowers/plans/2026-11-23-demo.md" };
  const put = (name, value) => fs.writeFileSync(path.join(d, name), typeof value === "string" ? value : JSON.stringify(value));
  const drop = (...names) => { for (const n of names) fs.rmSync(path.join(d, n), { force: true }); };
  put("view.json", OPEN);
  put("merged.json", MERGED);
  put("checks.json", [check("ci/test", "pass")]);
  const clock = { t: 1000, sleeps: 0, onSleep: null };
  put("now", `${clock.t}\n`);
  const sleep = async () => {
    clock.sleeps += 1;
    if (clock.sleeps > 400) throw new Error("the watch never ended");
    clock.t += tick;
    put("now", `${clock.t}\n`);
    if (clock.onSleep) clock.onSleep();
  };
  // an empty config dir: a call that reached a real gh or glab would have no login
  const env = { PATH: `${bin}:${process.env.PATH}`, GH_CONFIG_DIR: d, GLAB_CONFIG_DIR: d };
  const ctx = { db, repo: g.dir, worktree: wt, tmuxCtl: tc, tasks: [], now: () => clock.t, sleep, env, ...(pullTimeoutMs ? { pullTimeoutMs } : {}) };
  const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean) : []);
  const calls = (prefix = "") => lines(log).filter((c) => c.startsWith(prefix));
  const checkedAt = () => lines(path.join(d, "checked_at")).map(Number);
  const row = (key) => steps.getRow(db, key);
  const head = () => g.git("rev-parse", "HEAD").trim();
  const checks = (...list) => put("checks.json", list);
  // `gh pr checks` as gh answers when it has no check to show
  const noChecks = () => { drop("checks.json"); put("checks_err", "no checks reported on the 'feat-a' branch\n"); put("checks_rc", "1"); };
  const pending = () => { checks(check("ci/test", "pending")); put("checks_rc", "8"); };
  // the spec has started `n` ci_fix jobs: the watch that follows is round `n`
  const ciFixJobs = (n) => { for (let i = 1; i <= n; i += 1) dbm.put(db, "jobs", { id: `s1:ci_fix:${i}`, spec: "s1", kind: "ci_fix", state: "done", detail: JSON.stringify({ round: i }) }); };
  const ciLog = (round) => path.join(wt, ".superpowers/engine/logs", `ci-red-${round}.log`);
  return { e, g, db, spec, ctx, bare, wt, d, put, drop, calls, checkedAt, row, head, checks, noChecks, pending, clock, ciFixJobs, ciLog,
    suiteRuns: () => lines(suiteRuns).length, run: () => integrate.run(ctx, spec) };
}

const gaps = (times) => times.slice(1).map((t, i) => t - times[i]);

// ---- GitHub: the watch and the merge ------------------------------------------------------------------------------

// Mutations: `skipping` counted as not green → the watch never ends; no `done`-merge check before the watch → the
// second run polls again.
test("all checks pass or skipping: gh pr merge once, the outcome names the merge commit and the PR number", async () => {
  const s = setup();
  s.checks(check("ci/test", "pass"), check("ci/docs", "skipping"));
  assert.deepEqual(await s.run(), { outcome: `merged ${SHA} (PR #7)` });
  assert.deepEqual(s.calls("gh pr checks"), Array(2).fill(`gh pr checks ${GH_URL} --json name,state,bucket,link`), "a first look never merges");
  assert.deepEqual(s.calls("gh pr merge"), [MERGE_ARGV]);
  const look = [VIEW_ARGV, `gh pr checks ${GH_URL} --json name,state,bucket,link`];
  assert.deepEqual(s.calls("gh pr ").slice(1), [...look, ...look, VIEW_ARGV, MERGE_ARGV, VIEW_ARGV],
    "each look reads the head before the checks; the step views before and after the merge");
  assert.equal(s.row("pr_watch:s1").state, "done");
  assert.deepEqual([s.row("pr_merge:s1").state, s.row("pr_merge:s1").result], ["done", { url: GH_URL, sha: SHA, number: 7 }]);
  assert.ok(fs.existsSync(s.wt), "mr keeps the worktree");
  const calls = s.calls();
  assert.deepEqual(await s.run(), { outcome: `merged ${SHA} (PR #7)` });
  assert.deepEqual(s.calls(), calls, "a finished merge is neither watched nor merged again");
});

// Mutations: the `no checks reported` match dropped → parks as pending; "no checks" counted as green on the watch's
// first look (CI not registered yet right after `pr create`) → one poll, merged at t=1000.
test("no checks reported (rc 1): merges, but not on the first look after the PR is opened", async () => {
  const s = setup();
  s.noChecks();
  const mergesWhileWaiting = [];
  s.clock.onSleep = () => mergesWhileWaiting.push(s.calls("gh pr merge").length);
  assert.deepEqual(await s.run(), { outcome: `merged ${SHA} (PR #7)` });
  assert.deepEqual(s.checkedAt(), [1000, 1063], "the first look waits, the later one merges");
  assert.deepEqual(mergesWhileWaiting, Array(9).fill(0), "nothing merged between the two looks");
  assert.equal(s.calls("gh pr merge").length, 1);
});

// A slower CI job may not be registered yet right after `pr create`. Mutation: green counted on the watch's first look →
// merged at t=1000 after one look.
test("green on the first look waits; green on a look 60 s later merges", async () => {
  const s = setup();
  s.checks(check("lint", "pass"));
  const mergesWhileWaiting = [];
  s.clock.onSleep = () => mergesWhileWaiting.push(s.calls("gh pr merge").length);
  assert.deepEqual(await s.run(), { outcome: `merged ${SHA} (PR #7)` });
  assert.deepEqual(s.checkedAt(), [1000, 1063]);
  assert.deepEqual(mergesWhileWaiting, Array(9).fill(0), "nothing merged between the two looks");
  assert.equal(s.calls("gh pr merge").length, 1);
});

// Mutation: an empty list read as all green → merged on the first look.
test("an empty check list is no check either", async () => {
  const s = setup();
  s.checks();
  assert.deepEqual(await s.run(), { outcome: `merged ${SHA} (PR #7)` });
  assert.equal(s.checkedAt().length, 2, String(s.checkedAt()));
});

// Mutation: the timeout decided before the checks are read → parks as pending instead of merging.
test("no checks reported merges even when the watch's timeout is as short as one poll", async () => {
  const s = setup({ config: { pr_watch_timeout_min: 1 } });
  s.noChecks();
  assert.deepEqual(await s.run(), { outcome: `merged ${SHA} (PR #7)` });
});

// ---- red checks: one rerun, then a ci_red result for the strategy (testing-model spec §3) ---------------------------

const ciRed = (s, mode, checks, round = 0) => ({ outcome: "ci_red", mode, url: GH_URL, logs: s.ciLog(round), round, checks });
const logOf = (s, round = 0) => fs.readFileSync(s.ciLog(round), "utf8");

// Mutations: the rerun step not keyed → a second `gh run rerun` on the second run; a red look parks as before → outcome
// parked; the logs read before the rerun only → the file holds the first attempt's text.
test("red, and red again after the rerun: ci_red in fix mode with the failed logs in a file; exactly one gh run rerun", async () => {
  const s = setup();
  s.checks(runCheck("ci/test", "fail", 101), runCheck("ci/docs", "pass", 101));
  s.put("log_failed.txt", "first attempt: FAIL test_a\n");
  s.put("log_rerun.txt", "second attempt: FAIL test_a\n");
  assert.deepEqual(await s.run(), ciRed(s, "fix", ["ci/test"]));
  assert.equal(logOf(s), "second attempt: FAIL test_a\n");
  assert.deepEqual(s.calls("gh run rerun"), ["gh run rerun 101 --failed"]);
  assert.deepEqual([...new Set(s.calls("gh run view"))].sort(), ["gh run view 101 --json status,attempt", "gh run view 101 --log-failed"]);
  assert.deepEqual(s.calls("gh pr merge"), []);
  assert.deepEqual(s.checkedAt(), [1000, 1063], "the look after the rerun is a poll later");
  assert.equal(s.row("pr_watch:s1").state, "done", "the watch decided");
  assert.equal(s.suiteRuns(), 1);
  // the same round again (the engine stopped before the result was recorded): the same answer, no second rerun
  assert.deepEqual(await s.run(), ciRed(s, "fix", ["ci/test"]));
  assert.equal(s.calls("gh run rerun").length, 1);
  assert.equal(s.suiteRuns(), 1, "the PR exists: the pre-merge suite is not run again");
});

// Mutations: a green look after a rerun merges → `gh pr merge` is logged; the names taken from the green look → [].
test("red, then green after the rerun: ci_red in quarantine mode naming the checks that failed; no gh pr merge", async () => {
  const s = setup();
  s.checks(runCheck("ci/test", "fail", 101), runCheck("lint", "cancel", 102), runCheck("ci/docs", "pass", 101));
  s.put("checks_rerun.json", [runCheck("ci/test", "pass", 101), runCheck("lint", "pass", 102), runCheck("ci/docs", "pass", 101)]);
  s.put("log_failed.txt", "FAIL test_flaky\n");
  s.put("log_rerun.txt", "");
  assert.deepEqual(await s.run(), ciRed(s, "quarantine", ["ci/test", "lint"]));
  assert.equal(logOf(s), "FAIL test_flaky\nFAIL test_flaky\n", "the failed attempt's logs, one read per run");
  assert.deepEqual(s.calls("gh run rerun"), ["gh run rerun 101 --failed", "gh run rerun 102 --failed"], "each run once");
  assert.deepEqual(s.calls("gh pr merge"), []);
  assert.equal(s.row("pr_merge:s1"), undefined);
});

// One job of a run fails minutes before the run ends, and gh gives no logs and no rerun of an unfinished run.
// Mutation: the red look acted on at once → `gh run rerun` (refused) and `--log-failed` are called while the run is in
// progress, and the result is fix mode with no logs.
test("a red check whose run is still in progress waits: no logs and no rerun until the run is completed", async () => {
  const s = setup({ config: { pr_watch_timeout_min: 10 } });
  s.checks(runCheck("ci/test", "fail", 101), runCheck("ci/slow", "pending", 101));
  s.put("checks_rc", "8");
  s.put("run.json", { status: "in_progress", attempt: 1 });
  s.put("checks_rerun.json", [runCheck("ci/test", "pass", 101), runCheck("ci/slow", "pass", 101)]);
  s.put("log_failed.txt", "FAIL test_flaky\n");
  const early = [];
  s.clock.onSleep = () => {
    if (s.clock.t < 1200) { early.push(...s.calls("gh run rerun"), ...s.calls("gh run view").filter((c) => c.endsWith("--log-failed"))); return; }
    s.put("run.json", { status: "completed", attempt: 1 });
  };
  assert.deepEqual(await s.run(), ciRed(s, "quarantine", ["ci/test"]));
  assert.deepEqual(early, [], "nothing but looks while the run was in progress");
  assert.ok(s.checkedAt().filter((t) => t < 1200).length >= 3, String(s.checkedAt()));
  assert.deepEqual(s.calls("gh run rerun"), ["gh run rerun 101 --failed"]);
  assert.equal(logOf(s), "FAIL test_flaky\n");
});

// After the rerun: a red look is the rerun's answer only once the run is completed at a later attempt. Mutation: the
// attempt not compared → the first look after the rerun (still attempt 1's red) is fix mode at t=1063.
test("after the rerun, red is decided only when the run has completed its new attempt", async () => {
  const s = setup({ config: { pr_watch_timeout_min: 10 } });
  s.checks(runCheck("ci/test", "fail", 101));
  s.put("log_failed.txt", "first attempt\n");
  s.put("log_rerun.txt", "second attempt\n");
  s.put("run_rerun.json", { status: "completed", attempt: 1 }); // GitHub has not started the new attempt yet
  s.clock.onSleep = () => {
    if (s.clock.t >= 1300) s.put("run_rerun.json", { status: "completed", attempt: 2 });
    else if (s.clock.t >= 1150) s.put("run_rerun.json", { status: "in_progress", attempt: 2 });
  };
  assert.deepEqual(await s.run(), ciRed(s, "fix", ["ci/test"]));
  assert.ok(s.clock.t >= 1300, `decided at ${s.clock.t}`);
  assert.equal(logOf(s), "second attempt\n");
  assert.equal(s.calls("gh run rerun").length, 1);
});

// Mutation: the in-progress wait outside the timeout → the watch never ends.
test("a run that never completes parks as pending at the watch's timeout", async () => {
  const s = setup({ config: { pr_watch_timeout_min: 2 } });
  s.checks(runCheck("ci/test", "fail", 101));
  s.put("run.json", { status: "in_progress", attempt: 1 });
  assert.match((await s.run()).question, /^checks still pending after 2 min on /);
  assert.deepEqual(s.calls("gh run rerun"), []);
});

// ---- the rerun step across a restart (steps.CHECKS.ci_rerun) ---------------------------------------------------------

// The engine was killed inside the rerun step: the row is at intent with the attempts it saw before `gh run rerun`.
const killedInRerun = (s, runs = { 101: 1 }) => {
  steps.begin(s.db, { key: "ci_rerun:s1:0", spec: "s1", kind: "ci_rerun", facts: { checks: ["ci/test"], runs: Object.keys(runs), attempts: runs, at: 1000 } });
  return () => steps.reconcile(s.db, { repo: s.g.dir, env: s.ctx.env });
};

// Mutations: no CHECKS.ci_rerun → the row parks as unknown; a bare not_done → a second `gh run rerun`, which GitHub
// refuses on a run that is rerunning, and fix mode for a flaky test.
test("killed after gh run rerun: reconcile reads the run's new attempt and finishes the step; the watch does not rerun again", async () => {
  const s = setup();
  s.checks(runCheck("ci/test", "fail", 101));
  await assert.rejects((async () => { s.ctx.signal = AbortSignal.abort(); await s.run(); })(), /engine stopped/);
  delete s.ctx.signal;
  const reconcile = killedInRerun(s);
  s.put("reran", ""); // GitHub took the rerun: the run is at attempt 2
  s.put("reran_101", "");
  s.put("checks_rerun.json", [runCheck("ci/test", "pass", 101)]);
  assert.deepEqual(reconcile(), { rerun: [], park: [] });
  assert.deepEqual([s.row("ci_rerun:s1:0").state, s.row("ci_rerun:s1:0").result],
    ["done", { checks: ["ci/test"], runs: ["101"], attempts: { 101: 1 }, at: 1000, reconciled: true }]);
  assert.deepEqual(await s.run(), ciRed(s, "quarantine", ["ci/test"]));
  assert.deepEqual(s.calls("gh run rerun"), []);
});

// Mutations: an unchanged attempt answered done → no rerun is ever made; the resumed step rerunning a run that already
// has its new attempt → two `gh run rerun` calls for run 101.
test("killed before gh run rerun: reconcile says not done and the watch reruns only the runs still at their old attempt", async () => {
  const s = setup();
  s.checks(runCheck("ci/test", "fail", 101), runCheck("lint", "fail", 102));
  await assert.rejects((async () => { s.ctx.signal = AbortSignal.abort(); await s.run(); })(), /engine stopped/);
  delete s.ctx.signal;
  const reconcile = killedInRerun(s, { 101: 1, 102: 1 });
  assert.deepEqual(reconcile().rerun.map((r) => r.key), ["ci_rerun:s1:0"]);
  s.put("reran_101", ""); // run 101 was rerun before the kill (attempt 2), run 102 was not
  s.put("checks_rerun.json", [runCheck("ci/test", "pass", 101), runCheck("lint", "pass", 102)]);
  assert.deepEqual(await s.run(), ciRed(s, "quarantine", ["ci/test"]), "the names the killed step recorded");
  assert.deepEqual(s.calls("gh run rerun"), ["gh run rerun 102 --failed"]);
});

// Mutation: a gh that cannot answer read as not_done → the row is rerun blind instead of asked about.
test("reconcile of ci_rerun cannot tell when gh gives no answer", async () => {
  const s = setup();
  const reconcile = killedInRerun(s);
  s.put("run_err", "HTTP 502\n");
  assert.deepEqual(reconcile(), { rerun: [], park: [{ key: "ci_rerun:s1:0", question: "could not tell whether ci_rerun:s1:0 ran" }] });
});

// Mutation: a refused rerun thrown out of the integrate → the run rejects instead of answering.
test("a rerun gh refuses, and red checks that name no Actions run, are fix mode at once", async () => {
  const refused = setup();
  refused.checks(runCheck("ci/test", "fail", 101));
  refused.put("rerun_rc", "1");
  refused.put("log_failed.txt", "FAIL test_a\n");
  assert.deepEqual(await refused.run(), ciRed(refused, "fix", ["ci/test"]));
  assert.equal(logOf(refused), "FAIL test_a\n");
  assert.equal(refused.checkedAt().length, 1);
  const external = setup();
  external.checks(check("external/status", "fail"));
  assert.deepEqual(await external.run(), ciRed(external, "fix", ["external/status"]));
  assert.deepEqual(external.calls("gh run"), []);
});

// Mutation: the whole output kept → the file is 300 KB and starts with the head.
test("the logs file keeps the last 200 KB of gh's output", async () => {
  const s = setup();
  s.checks(runCheck("ci/test", "fail", 101));
  s.put("rerun_rc", "1");
  s.put("log_failed.txt", `HEAD${"x".repeat(300 * 1024)}TAIL\n`);
  await s.run();
  assert.equal(fs.statSync(s.ciLog(0)).size, 200 * 1024);
  assert.ok(logOf(s).endsWith("TAIL\n") && !logOf(s).includes("HEAD"));
});

// Mutation: every refusal read as a conflict → the policy refusal above stops parking; none → this one parks.
test("gh pr merge refused because the PR conflicts: ci_red in rebase mode, with gh's words in the logs file", async () => {
  const s = setup();
  const reason = "X Pull request o/r#7 is not mergeable: the merge commit cannot be cleanly created.";
  s.put("merge_rc", "1");
  s.put("merge_err", `${reason}\nTo have the pull request merged after all the requirements have been met, add the \`--auto\` flag.\n`);
  assert.deepEqual(await s.run(), ciRed(s, "rebase", []));
  assert.ok(logOf(s).includes(reason), logOf(s));
  assert.equal(s.calls("gh pr merge").length, 1);
});

// The watch after a ci_fix job. Mutations: the round left out of the push key → the job's commit is never pushed; out of
// the watch key → `pr_watch:s1:1` is missing; `tested` not read from mr_create → a second suite run or `gh pr create`.
test("after a ci_fix job: its commit is pushed under push:<spec>:<branch>:1 and watched under pr_watch:<spec>:1; green merges", async () => {
  const s = setup();
  s.checks(runCheck("ci/test", "fail", 101));
  s.put("rerun_rc", "1");
  assert.equal((await s.run()).outcome, "ci_red");
  const pushed = () => cp.execFileSync("git", ["-C", s.bare, "rev-parse", "refs/heads/feat-a"], { encoding: "utf8" }).trim();
  const before = pushed();
  s.ciFixJobs(1);
  fs.writeFileSync(path.join(s.wt, "fix.txt"), "fixed\n");
  cp.execFileSync("git", ["-C", s.wt, "add", "fix.txt"]);
  cp.execFileSync("git", ["-C", s.wt, "commit", "-q", "-m", "fix(ci): the red test"]);
  const fix = cp.execFileSync("git", ["-C", s.wt, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  s.checks(runCheck("ci/test", "pass", 103));
  assert.deepEqual(await s.run(), { outcome: `merged ${SHA} (PR #7)` });
  assert.notEqual(before, fix);
  assert.equal(pushed(), fix, "the job's commit is on the remote branch");
  assert.equal(s.row("push:s1:feat-a:1").result.sha, fix);
  assert.equal(s.row("pr_watch:s1:1").state, "done");
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM steps WHERE kind='push'").get().n, 2, "one push per round");
  assert.equal(s.calls("gh pr create").length, 1, "the PR is not opened again");
  assert.equal(s.suiteRuns(), 1, "no before-merge test run");
  assert.equal(s.calls("gh pr merge").length, 1);
});

// Mutation: the round counted from the jobs table's rows → a retried job (a second row of round 1) makes it round 2.
test("a ci_fix job that was retried is still one round", async () => {
  const s = setup();
  s.checks(runCheck("ci/test", "fail", 101));
  s.put("rerun_rc", "1");
  await s.run();
  s.ciFixJobs(1);
  dbm.put(s.db, "jobs", { id: "s1:ci_fix:9", spec: "s1", kind: "ci_fix", state: "done", detail: JSON.stringify({ round: 1 }) });
  assert.equal((await s.run()).round, 1);
});

// Mutations: a restart takes a new start for the round's watch → two looks after the restart; the round read from the
// watch rows → a `pr_watch:s1:2` row appears.
test("a stopped engine mid-watch of round 1: the restarted one resumes pr_watch:<spec>:1 with its start, and starts no round 2", async () => {
  const s = setup({ config: { pr_watch_timeout_min: 1 } });
  s.checks(runCheck("ci/test", "fail", 101));
  s.put("rerun_rc", "1");
  await s.run();
  s.ciFixJobs(1);
  s.pending();
  const started = s.clock.t;
  const stop = new AbortController();
  s.ctx.signal = stop.signal;
  s.clock.onSleep = () => { if (s.clock.t >= started + 20) stop.abort(); };
  await assert.rejects(s.run(), /engine stopped/);
  assert.deepEqual([s.row("pr_watch:s1:1").state, s.row("pr_watch:s1:1").result], ["intent", { url: GH_URL, since: started }]);
  delete s.ctx.signal;
  s.clock.onSleep = null;
  s.clock.t = started + 100;
  s.put("now", `${s.clock.t}\n`);
  const looks = s.checkedAt().length;
  assert.match((await s.run()).question, /^checks still pending after 1 min on /);
  assert.equal(s.checkedAt().length, looks + 1, "one look: the watch kept its start, so it is past the timeout");
  assert.deepEqual(s.db.prepare("SELECT key FROM steps WHERE kind='pr_watch' ORDER BY key").all().map((r) => r.key), ["pr_watch:s1", "pr_watch:s1:1"]);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM steps WHERE kind='push'").get().n, 2);
});


// Mutation: only `fail` counted as red → the cancelled check is not named.
test("a cancelled check is red too, and a red check wins over a pending one", async () => {
  const s = setup();
  s.checks(check("ci/test", "fail"), check("lint", "cancel"), check("e2e", "pending"));
  assert.deepEqual((await s.run()).checks, ["ci/test", "lint"]);
});

// Mutations: no wait between polls → more than one look per 60 s; no timeout → the watch never ends; the start of a
// decided watch kept for the next one → the second watch parks on its first look.
test("pending past pr_watch_timeout_min parks, with at most one look per 60 s; an approve watches that long again", async () => {
  const s = setup({ config: { pr_watch_timeout_min: 1 } });
  s.pending();
  const r = await s.run();
  assert.deepEqual(r, { outcome: "parked", options: "approve|fail",
    recommendation: { option: "approve", why: "approve watches the checks for another 1 minutes", confidence: "medium" },
    question: `checks still pending after 1 min on ${GH_URL} — I recommend approve (medium): approve watches the checks for another 1 minutes` });
  assert.deepEqual(s.calls("gh pr merge"), []);
  assert.equal(s.checkedAt().length, 2, String(s.checkedAt()));
  assert.ok(gaps(s.checkedAt()).every((g) => g >= 60), String(s.checkedAt()));
  assert.equal((await s.run()).outcome, "parked");
  assert.equal(s.checkedAt().length, 4, String(s.checkedAt()));
});

// Mutation: poll on every tick → the looks are 7 s apart.
test("a longer watch looks once a minute until the checks are green", async () => {
  const s = setup({ config: { pr_watch_timeout_min: 10 } });
  s.pending();
  s.clock.onSleep = () => { if (s.clock.t >= 1200) { s.checks(check("ci/test", "pass")); s.drop("checks_rc"); } };
  assert.deepEqual(await s.run(), { outcome: `merged ${SHA} (PR #7)` });
  assert.equal(s.checkedAt().length, 5, String(s.checkedAt()));
  assert.ok(gaps(s.checkedAt()).every((g) => g >= 60 && g < 70), String(s.checkedAt()));
});

const NOANSWER = { option: "approve", why: "fix gh (auth, network, PATH) first; approve watches again", confidence: "medium" };
const NOANSWER_TAIL = `I recommend approve (medium): ${NOANSWER.why}`;
// `gh pr checks` failing without an answer
const silent = (s, err) => { s.drop("checks.json"); s.put("checks_err", `${err}\n`); s.put("checks_rc", "1"); };

// Mutations: a gh error (no JSON) read as green → merged although gh answered nothing; its last line dropped → the plain
// "still pending" question with the pr_pending recommendation.
test("a gh that gives no answer is not green: the park quotes its last line and says to fix gh first", async () => {
  const s = setup({ config: { pr_watch_timeout_min: 1 } });
  silent(s, "error connecting to api.github.com\nHTTP 401: Bad credentials");
  assert.deepEqual(await s.run(), { outcome: "parked", options: "approve|fail", recommendation: NOANSWER,
    question: `checks still pending after 1 min on ${GH_URL} (gh gave no answer: HTTP 401: Bad credentials) — ${NOANSWER_TAIL}` });
  assert.deepEqual(policy.SITE_RECS.pr_noanswer, NOANSWER);
  assert.deepEqual(s.calls("gh pr merge"), []);
});

// Mutation: spawnSync's own message quoted → `spawnSync gh ENOENT`.
test("a gh that is not on the engine's PATH parks with `spawn gh ENOENT`", async () => {
  const s = setup({ config: { pr_watch_timeout_min: 1 } });
  s.checks(check("ci/test", "fail"));
  await s.run(); // the PR is opened while gh is there
  assert.deepEqual(["/usr/bin/gh", "/bin/gh"].filter((f) => fs.existsSync(f)), [], "no real gh on the PATH below");
  fs.rmSync(path.join(s.e.root, "bin/gh"));
  s.ctx.env.PATH = `${path.join(s.e.root, "bin")}:/usr/bin:/bin`;
  assert.equal((await s.run()).question, `checks still pending after 1 min on ${GH_URL} (gh gave no answer: spawn gh ENOENT) — ${NOANSWER_TAIL}`);
});

// Mutation: an earlier look's error kept after gh answers again → "gh gave no answer" about checks that are pending.
test("only the timeout look's silence is quoted: a gh that answers again parks as plain pending", async () => {
  const s = setup({ config: { pr_watch_timeout_min: 1 } });
  silent(s, "HTTP 502");
  s.clock.onSleep = () => { s.drop("checks_err"); s.pending(); };
  const r = await s.run();
  assert.ok(r.question.startsWith(`checks still pending after 1 min on ${GH_URL} — `), r.question);
  assert.equal(r.recommendation.why, "approve watches the checks for another 1 minutes");
});

test("the default pr_watch_timeout_min is 60, with or without an engine.json", () => {
  const s = setup();
  assert.equal(policy.loadConfig(s.g.dir).pr_watch_timeout_min, 60);
  fs.rmSync(path.join(s.g.dir, "docs/superpowers/engine.json"));
  assert.equal(policy.loadConfig(s.g.dir).pr_watch_timeout_min, 60);
});

// Mutation: a restart takes a new start for the watch → two looks after the restart instead of one.
test("a stopped engine leaves the watch at intent; the restarted one keeps its start for the timeout", async () => {
  const s = setup({ config: { pr_watch_timeout_min: 1 } });
  s.pending();
  const stop = new AbortController();
  s.ctx.signal = stop.signal;
  s.clock.onSleep = () => { if (s.clock.t >= 1020) stop.abort(); };
  await assert.rejects(s.run(), /engine stopped/);
  assert.deepEqual([s.row("pr_watch:s1").state, s.row("pr_watch:s1").result], ["intent", { url: GH_URL, since: 1000 }]);
  assert.equal(s.checkedAt().length, 1);
  delete s.ctx.signal;
  s.clock.onSleep = null;
  s.clock.t = 1100;
  s.put("now", "1100\n");
  assert.deepEqual(steps.reconcile(s.db, { repo: s.g.dir, env: s.ctx.env }).rerun.map((r) => r.key), ["pr_watch:s1"]);
  assert.match((await s.run()).question, /^checks still pending after 1 min on /);
  assert.deepEqual(s.checkedAt(), [1000, 1100]);
});

// Mutation: the park's question without the command's last line → no match.
test("a refused gh pr merge parks naming its last line; an approve tries the merge again", async () => {
  const s = setup();
  s.put("merge_rc", "1");
  s.put("merge_err", "X is not mergeable: the base branch policy prohibits the merge\n");
  const r = await s.run();
  assert.deepEqual(r, { outcome: "parked", options: "approve|fail", recommendation: policy.SITE_RECS.pr_refused,
    question: `gh pr merge refused on ${GH_URL}: X is not mergeable: the base branch policy prohibits the merge — I recommend approve (low): approve tries the merge again once the PR is mergeable` });
  assert.equal(s.row("pr_merge:s1").state, "failed");
  s.drop("merge_rc", "merge_err");
  assert.deepEqual(await s.run(), { outcome: `merged ${SHA} (PR #7)` });
  assert.equal(s.calls("gh pr merge").length, 2);
});

// gh 2.102.0 prints the reason first and hints after it. Mutation: only the last line named → the reason is lost.
test("a refusal whose last line is a hint names the `is not mergeable` line too", async () => {
  const s = setup();
  const reason = "X Pull request o/r#7 is not mergeable: the base branch policy prohibits the merge.";
  const hint = "To use administrator privileges to immediately merge the pull request, add the `--admin` flag.";
  s.put("merge_rc", "1");
  s.put("merge_err", `${reason}\nTo have the pull request merged after all the requirements have been met, add the \`--auto\` flag.\n${hint}\n`);
  assert.ok((await s.run()).question.startsWith(`gh pr merge refused on ${GH_URL}: ${hint} (${reason}) — `));
});

// A merge queue or auto-merge: gh exits 0 and the PR stays open. Mutation: no view after the merge → "merged null".
test("a gh pr merge that exits 0 and leaves the PR open is not reported as merged", async () => {
  const s = setup();
  s.put("merged.json", OPEN);
  const r = await s.run();
  assert.equal(r.outcome, "parked");
  assert.ok(r.question.startsWith(`gh pr merge refused on ${GH_URL}: it exited 0 but the PR reads OPEN — `), r.question);
  assert.equal(s.row("pr_merge:s1").state, "failed");
  s.put("view.json", MERGED); // the queue merged it
  assert.deepEqual(await s.run(), { outcome: `merged ${SHA} (PR #7)` });
  assert.equal(s.calls("gh pr merge").length, 1);
});

// ---- the head the checks belong to (queue-fixes final wave) ------------------------------------------------------

// Mutations: the head read after the checks → the pushed commit is passed; no --match-head-commit → the argv differs.
test("a push right after the green look: the merge pins the head read before the checks, gh refuses, the spec parks", async () => {
  const s = setup();
  const PUSHED = "bbbb111122223333444455556666777788889999";
  s.clock.onSleep = () => { if (s.clock.t >= 1060) s.put("pushed.json", { ...OPEN, headRefOid: PUSHED }); }; // after the settled look's answer
  s.put("merge_rc", "1");
  s.put("merge_err", "GraphQL: Head branch was modified. Review and try the merge again. (mergePullRequest)\n");
  const r = await s.run();
  assert.deepEqual(s.calls("gh pr merge"), [MERGE_ARGV]);
  assert.deepEqual([r.outcome, r.recommendation], ["parked", policy.SITE_RECS.pr_refused]);
  assert.ok(r.question.startsWith(`gh pr merge refused on ${GH_URL}: GraphQL: Head branch was modified.`), r.question);
});

// Mutation: a green look without a head merges (or merges unpinned) → `gh pr merge` is logged.
test("green checks with a head that cannot be read are not merged: the watch goes on and parks quoting gh", async () => {
  const s = setup({ config: { pr_watch_timeout_min: 1 } });
  s.drop("view.json");
  assert.deepEqual(await s.run(), { outcome: "parked", options: "approve|fail", recommendation: NOANSWER,
    question: `checks still pending after 1 min on ${GH_URL} (gh gave no answer: HTTP 502) — ${NOANSWER_TAIL}` });
  assert.deepEqual(s.calls("gh pr merge"), []);
});

// Mutation: a view without headRefOid read as a head → merged with `--match-head-commit null`.
test("a view that names no head commit is not a head either", async () => {
  const s = setup({ config: { pr_watch_timeout_min: 1 } });
  s.put("view.json", { state: "OPEN", number: 7, mergeCommit: null });
  assert.match((await s.run()).question, /\(gh gave no answer: gh pr view named no head commit\)/);
  assert.deepEqual(s.calls("gh pr merge"), []);
});

// ---- crash safety -----------------------------------------------------------------------------------------------

// The engine was killed after `gh pr merge`: the step is at intent and GitHub reads MERGED.
const killedAfterMerge = async () => {
  const s = setup();
  await s.run();
  s.db.prepare("UPDATE steps SET state='intent', result=? WHERE key='pr_merge:s1'").run(JSON.stringify({ url: GH_URL }));
  return s;
};

// Mutation: drop the MERGED check inside the step → `gh pr merge` is logged twice.
test("killed after gh pr merge: the rerun step reads MERGED, completes and does not merge again", async () => {
  const s = await killedAfterMerge();
  assert.deepEqual(await s.run(), { outcome: `merged ${SHA} (PR #7)` });
  assert.equal(s.calls("gh pr merge").length, 1);
  assert.deepEqual(s.row("pr_merge:s1").result, { url: GH_URL, sha: SHA, number: 7 });
});

// Mutations: CHECKS.pr_merge gone → the row parks as unknown; its MERGED answered not_done → still at intent.
test("killed after gh pr merge: reconcile finishes the step from the PR's view", async () => {
  const s = await killedAfterMerge();
  const rec = steps.reconcile(s.db, { repo: s.g.dir, env: s.ctx.env });
  assert.deepEqual(rec, { rerun: [], park: [] });
  assert.deepEqual([s.row("pr_merge:s1").state, s.row("pr_merge:s1").result], ["done", { url: GH_URL, sha: SHA, number: 7, reconciled: true }]);
  assert.deepEqual(await s.run(), { outcome: `merged ${SHA} (PR #7)` });
  assert.equal(s.calls("gh pr merge").length, 1);
});

// The engine was killed after `gh pr merge` and GitHub cannot be read on the restart. Mutation: a failed first view
// counted as not merged → `gh pr merge` is logged twice.
test("killed after gh pr merge and the view fails once: parks without merging; an approve views again", async () => {
  const s = await killedAfterMerge();
  s.put("view_budget", "2\n"); // the watch's two looks are answered, the step's view is not
  assert.deepEqual(await s.run(), { outcome: "parked", options: "approve|fail", recommendation: NOANSWER,
    question: `cannot tell whether ${GH_URL} is merged: HTTP 502 — ${NOANSWER_TAIL}` });
  assert.equal(s.calls("gh pr merge").length, 1);
  assert.equal(s.row("pr_merge:s1").state, "failed");
  s.drop("view_budget");
  s.put("view.json", MERGED);
  assert.deepEqual(await s.run(), { outcome: `merged ${SHA} (PR #7)` });
  assert.equal(s.calls("gh pr merge").length, 1);
});

// Mutation: any state but MERGED answered not_done → the unreadable and the CLOSED views are rerun.
test("reconcile of pr_merge: OPEN is not done, any other answer or none is unknown", async () => {
  const s = await killedAfterMerge();
  const rec = () => steps.reconcile(s.db, { repo: s.g.dir, env: s.ctx.env });
  s.put("view.json", OPEN);
  assert.deepEqual([rec().rerun.map((r) => r.key), rec().park], [["pr_merge:s1"], []]);
  s.put("view.json", { state: "CLOSED", number: 7, mergeCommit: null });
  assert.deepEqual([rec().rerun, rec().park.map((p) => p.key)], [[], ["pr_merge:s1"]]);
  s.drop("view.json");
  assert.deepEqual([rec().rerun, rec().park.map((p) => p.key)], [[], ["pr_merge:s1"]]);
});

// ---- the local target branch after a GitHub merge ------------------------------------------------------------------

// `gh pr merge` that really merges feat-a into the bare origin's main with a merge commit, and reports its sha.
function realOrigin(s) {
  const script = `#!/bin/sh
set -e
export GIT_AUTHOR_NAME=T GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=T GIT_COMMITTER_EMAIL=t@example.com
g() { git --git-dir "${s.bare}" "$@"; }
tree=$(g merge-tree --write-tree main feat-a)
sha=$(g commit-tree "$tree" -p main -p feat-a -m "Merge pull request #7 from o/feat-a")
g update-ref refs/heads/main "$sha"
printf '{"state":"MERGED","number":7,"mergeCommit":{"oid":"%s"}}' "$sha" > "${s.d}/view.json"
`;
  s.put("on_merge", script);
  fs.chmodSync(path.join(s.d, "on_merge"), 0o755);
  return () => s.g.git("--git-dir", s.bare, "rev-parse", "main").trim();
}
const localCommit = (s, file, text) => {
  fs.writeFileSync(path.join(s.g.dir, file), text);
  s.g.git("add", file);
  s.g.git("commit", "-q", "-m", `local ${file}`);
  return s.head();
};
const mergeHead = (s) => fs.existsSync(path.join(s.g.dir, ".git/MERGE_HEAD"));

// Mutation: no pull after the merge → HEAD stays where it was.
test("a clean main checkout on main is pulled to the merge", async () => {
  const s = setup();
  const origin = realOrigin(s);
  const r = await s.run();
  assert.deepEqual(r, { outcome: `merged ${origin()} (PR #7)` });
  assert.equal(s.head(), origin());
  assert.ok(fs.existsSync(path.join(s.g.dir, "feature.txt")));
  assert.equal(s.suiteRuns(), 1, "no post-merge suite run");
});

// Mutation: drop --no-rebase → pull.rebase=true rewrites the local commit.
test("the pull is a merge, whatever pull.rebase says: a local commit on main is kept", async () => {
  const s = setup();
  const origin = realOrigin(s);
  s.g.git("config", "pull.rebase", "true");
  const mine = localCommit(s, "local.txt", "l\n");
  assert.deepEqual(await s.run(), { outcome: `merged ${origin()} (PR #7)` });
  assert.deepEqual(s.g.git("log", "-1", "--format=%P", "HEAD").trim().split(" "), [mine, origin()]);
});

// Mutation: drop the liveCheckoutBusy check → the pull moves HEAD past an unrelated dirty file.
test("a dirty main checkout: merged on GitHub, local main not moved, and the outcome says so", async () => {
  const s = setup();
  const origin = realOrigin(s);
  fs.writeFileSync(path.join(s.g.dir, "scratch.txt"), "x");
  const before = s.head();
  assert.deepEqual(await s.run(), { outcome: `merged ${origin()} (PR #7); local main not pulled: dirty: scratch.txt` });
  assert.equal(s.calls("gh pr merge").length, 1);
  assert.equal(s.head(), before);
});

// Mutation: drop the branch check → the checked-out branch is merged with main.
test("a main checkout on another branch is not pulled", async () => {
  const s = setup();
  const origin = realOrigin(s);
  s.g.git("checkout", "-q", "-b", "other");
  const before = s.head();
  assert.deepEqual(await s.run(), { outcome: `merged ${origin()} (PR #7); local main not pulled: on other` });
  assert.equal(s.head(), before);
});

// Mutations: drop the `merge --abort` after a failed pull → the checkout is left mid-merge; the reason taken from
// stderr's last line → a fetch progress line instead of git's CONFLICT (which is on stdout).
test("a pull that conflicts is aborted: the checkout is left as it was", async () => {
  const s = setup();
  const origin = realOrigin(s);
  const mine = localCommit(s, "feature.txt", "mine\n");
  const r = await s.run();
  assert.equal(r.outcome, `merged ${origin()} (PR #7); local main not pulled: pull failed: CONFLICT (add/add): Merge conflict in feature.txt`);
  assert.equal(s.head(), mine);
  assert.ok(!mergeHead(s));
  assert.equal(s.g.git("status", "--porcelain").trim(), "");
});

// docs/superpowers/metrics/ does not count as dirty, so the pull is tried and git refuses to overwrite the file.
// Mutations: the reason taken from stderr's last line → `Aborting`; the file lines under git's error line dropped.
test("a pull that would overwrite a dirty file names git's error line and the file", async () => {
  const s = setup();
  const origin = realOrigin(s);
  const file = "docs/superpowers/metrics/runs.jsonl";
  fs.mkdirSync(path.join(s.g.dir, path.dirname(file)), { recursive: true });
  localCommit(s, file, "1\n");
  s.g.git("push", "-q", "origin", "main");
  s.g.git("-C", s.wt, "merge", "-q", "--no-edit", "main");
  fs.writeFileSync(path.join(s.wt, file), "1\n2\n");
  s.g.git("-C", s.wt, "commit", "-q", "-m", "runs", "--", file);
  fs.writeFileSync(path.join(s.g.dir, file), "mine\n");
  const before = s.head();
  assert.deepEqual(await s.run(), { outcome: `merged ${origin()} (PR #7); local main not pulled: pull failed: `
    + `error: Your local changes to the following files would be overwritten by merge: ${file}` });
  assert.equal(s.head(), before);
  assert.equal(fs.readFileSync(path.join(s.g.dir, file), "utf8"), "mine\n");
});

// A hook's refusal has no fatal, error or CONFLICT line. Mutation: no fallback to the last line → `exit 1`.
test("a failed pull with no error line is named by its last line", async () => {
  const s = setup();
  const origin = realOrigin(s);
  const mine = localCommit(s, "local.txt", "l\n");
  s.g.git("config", "core.hooksPath", ".git/hooks");
  fs.writeFileSync(path.join(s.g.dir, ".git/hooks/pre-merge-commit"), "#!/bin/sh\necho 'hook says no' >&2\nexit 1\n", { mode: 0o755 });
  assert.deepEqual(await s.run(), { outcome: `merged ${origin()} (PR #7); local main not pulled: pull failed: `
    + "Not committing merge; use 'git commit' to complete the merge." });
  assert.equal(s.head(), mine);
  assert.ok(!mergeHead(s));
});

// A merge the user left uncommitted with a clean status. Mutation: drop the MERGE_HEAD check → the failed pull's
// `merge --abort` throws the user's merge away.
test("a merge in progress in the main checkout is left alone", async () => {
  const s = setup();
  const origin = realOrigin(s);
  s.g.git("branch", "side");
  s.g.git("checkout", "-q", "side");
  localCommit(s, "side.txt", "s\n");
  s.g.git("checkout", "-q", "main");
  s.g.git("merge", "-q", "--no-ff", "--no-commit", "-s", "ours", "side");
  assert.equal(s.g.git("status", "--porcelain").trim(), "", "a clean status, a merge under way");
  assert.deepEqual(await s.run(), { outcome: `merged ${origin()} (PR #7); local main not pulled: MERGE_HEAD ${s.g.git("rev-parse", "MERGE_HEAD").trim().slice(0, 12)} in progress` });
  assert.ok(mergeHead(s));
});

// A merge the user starts while the pull fetches, after the MERGE_HEAD check: the pull then refuses to merge. The
// upload-pack hook runs inside that fetch. Mutation: `merge --abort` after every failed pull → their merge is gone.
test("a merge the user starts while the pull fetches is left alone", async () => {
  const s = setup();
  const origin = realOrigin(s);
  s.g.git("branch", "side");
  s.g.git("checkout", "-q", "side");
  const side = localCommit(s, "side.txt", "s\n");
  s.g.git("checkout", "-q", "main");
  const hook = path.join(s.d, "upload-pack");
  fs.writeFileSync(hook, `#!/bin/sh
env -u GIT_DIR git -C "${s.g.dir}" merge -q --no-ff --no-commit -s ours side >&2 || exit 1
exec git upload-pack "$@"
`, { mode: 0o755 });
  s.g.git("config", "remote.origin.uploadpack", hook);
  const r = await s.run();
  assert.ok(mergeHead(s), "their merge is still under way");
  assert.equal(s.g.git("rev-parse", "MERGE_HEAD").trim(), side);
  assert.equal(r.outcome, `merged ${origin()} (PR #7); local main not pulled: pull failed: `
    + `fatal: You have not concluded your merge (MERGE_HEAD exists).; left as found: MERGE_HEAD ${side.slice(0, 12)}`);
});

// The constraint's race: a pull killed by its timeout mid-merge. git 2.54 leaves the merged paths staged with no
// MERGE_HEAD, so nothing proves the merge the engine's own: it is left, and named. Mutations: no timeout on the merge
// spawn → it waits for the hook and merges; the state not named → the outcome ends at the reason.
test("a pull killed by its timeout mid-merge: the spec stays merged, the outcome names what was left", async () => {
  const s = setup({ pullTimeoutMs: 1000 });
  const origin = realOrigin(s);
  const mine = localCommit(s, "local.txt", "l\n");
  s.g.git("config", "core.hooksPath", ".git/hooks");
  fs.writeFileSync(path.join(s.g.dir, ".git/hooks/pre-merge-commit"), "#!/bin/sh\nsleep 3\n", { mode: 0o755 });
  // the PR carries the ledger commit the push step made (commitLedger), so the merge stages it too
  const ledger = "docs/superpowers/ledgers/2026-11-23-demo/progress.md";
  const r = await s.run();
  assert.equal(r.outcome, `merged ${origin()} (PR #7); local main not pulled: pull failed: timed out after 1 s; left as found: staged: ${ledger}, feature.txt`);
  assert.equal(s.head(), mine);
  assert.deepEqual(s.g.git("diff", "--cached", "--name-only").trim().split("\n"), [ledger, "feature.txt"]);
});

// Mutation: pull without the main lock → the checkout moves while another spec holds it.
test("the pull waits for the main lock", async () => {
  const s = setup();
  const origin = realOrigin(s);
  const before = s.head();
  locks.take(s.db, locks.MAIN, "other", s.clock.t);
  const seen = [];
  s.clock.onSleep = () => {
    if (!s.calls("gh pr merge").length) return; // the watch's own sleeps
    seen.push(s.head());
    if (seen.length === 3) locks.release(s.db, locks.MAIN, "other");
  };
  assert.deepEqual(await s.run(), { outcome: `merged ${origin()} (PR #7)` });
  assert.deepEqual(seen.slice(0, 3), [before, before, before]);
  assert.equal(s.head(), origin());
  assert.equal(locks.holderOf(s.db, locks.MAIN), null);
});

// ---- GitLab -----------------------------------------------------------------------------------------------------

// Mutation: the glab call outside a keyed step → logged twice after the second run.
test("GitLab: glab mr merge --auto-merge --yes once, and the outcome says auto-merge set", async () => {
  const s = setup({ remoteUrl: "https://gitlab.com/o/r.git" });
  assert.deepEqual(await s.run(), { outcome: `mr ${GL_URL} (auto-merge set)` });
  assert.deepEqual(s.calls("glab mr merge"), [`glab mr merge ${GL_URL} --auto-merge --yes`]);
  assert.equal(s.row("mr_automerge:s1").state, "done");
  assert.deepEqual(s.calls("gh "), []);
  assert.equal(s.row("pr_watch:s1"), undefined);
  assert.deepEqual(await s.run(), { outcome: `mr ${GL_URL} (auto-merge set)` });
  assert.equal(s.calls("glab mr merge").length, 1);
});

// Mutation: a failed glab call swallowed → "auto-merge set" although glab refused.
test("a refused glab mr merge parks naming its last line; an approve tries again", async () => {
  const s = setup({ remoteUrl: "https://gitlab.com/o/r.git" });
  s.put("merge_rc", "1");
  s.put("merge_err", "ERROR\n405 Method Not Allowed\n");
  const r = await s.run();
  assert.deepEqual([r.outcome, r.options, r.recommendation], ["parked", "approve|fail", policy.SITE_RECS.pr_refused]);
  assert.ok(r.question.startsWith(`glab mr merge refused on ${GL_URL}: 405 Method Not Allowed — `), r.question);
  s.drop("merge_rc", "merge_err");
  assert.deepEqual(await s.run(), { outcome: `mr ${GL_URL} (auto-merge set)` });
  assert.equal(s.calls("glab mr merge").length, 2);
});
