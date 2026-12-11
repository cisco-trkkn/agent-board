"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { tmpEnv, gitRepo } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const integrate = require("../lib/engine/integrate");
const ledger = require("../lib/engine/ledger");
const steps = require("../lib/engine/steps");

const cleanups = [];
test.after(() => { for (const c of cleanups.reverse()) { try { c(); } catch (_) { /* ignore */ } } });

// Main repo with engine.json committed, a bare `origin`, a feature branch in its own worktree, a fake
// tmux-ctl and a fake gh/glab that log argv.
function setup({ test: testCmd = "true", remoteUrl, integration = "merge", push = 1, branch = "feat-a" } = {}) {
  const e = tmpEnv();
  cleanups.push(() => e.restore());
  const g = gitRepo();
  cleanups.push(() => g.cleanup());
  const bare = path.join(e.root, "remote.git");
  cp.execFileSync("git", ["init", "-q", "--bare", bare]);
  g.git("remote", "add", "origin", bare);
  fs.mkdirSync(path.join(g.dir, "docs/superpowers"), { recursive: true });
  fs.writeFileSync(path.join(g.dir, "docs/superpowers/engine.json"), JSON.stringify({ test: testCmd }));
  g.git("add", "docs/superpowers/engine.json");
  g.git("commit", "-q", "-m", "engine.json");
  g.git("push", "-q", "origin", "main");
  const base = g.git("rev-parse", "HEAD").trim();
  const wt = path.join(e.root, "wt");
  g.git("worktree", "add", "-q", "-b", branch, wt, "main");
  fs.writeFileSync(path.join(wt, "feature.txt"), "f\n");
  cp.execFileSync("git", ["-C", wt, "add", "feature.txt"]);
  cp.execFileSync("git", ["-C", wt, "commit", "-q", "-m", "feat"]);
  const bin = path.join(e.root, "bin");
  fs.mkdirSync(bin);
  const log = path.join(e.root, "calls.log");
  for (const n of ["gh", "glab"]) fs.writeFileSync(path.join(bin, n), `#!/bin/sh\necho "${n} $@" >> "${log}"\necho https://example.test/pr/1\n`, { mode: 0o755 });
  const tc = path.join(bin, "tmux-ctl");
  fs.writeFileSync(tc, `#!/bin/sh\necho "tmux-ctl $@" >> "${log}"\nexit 0\n`, { mode: 0o755 });
  if (remoteUrl) g.git("remote", "set-url", "origin", remoteUrl);
  const db = dbm.open("p");
  const spec = { id: "s1", integration, push, batch: "b1", branch, worktree: wt, base, plan: "docs/superpowers/plans/2026-11-23-demo.md" };
  const ctx = { db, repo: g.dir, worktree: wt, tmuxCtl: tc, tasks: [], now: 1, env: { PATH: `${bin}:${process.env.PATH}` } };
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean) : []);
  const keys = () => db.prepare("SELECT key, state FROM steps ORDER BY created_at, key").all();
  return { e, g, db, spec, ctx, bare, wt, calls, keys, base };
}

// The `metrics record` call as the stub logs it: the outcome, then --budget and --engine-jobs in the Global Constraints shape.
const record = (outcome, budget = '{"attempts":[0,60],"tokens":[0,5000000],"lower_bound":false}', jobs = "{}") =>
  `tmux-ctl metrics record s1 --batch b1 --outcome ${outcome} --budget ${budget} --engine-jobs ${jobs}`;
const msgs = (g) => g.git("log", "--format=%B%x00", "main").split("\0");

test("merge: tests before and after, merge commit with trailer, ledger, metrics record, worktree removed", async () => {
  const s = setup();
  s.db.prepare("INSERT INTO events (ts, spec, kind, detail) VALUES (1, 's1', 'dispatched', ?)").run(JSON.stringify({ task: 1, window: "w", tier: "standard", model: "sonnet" }));
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "merged");
  assert.ok(fs.existsSync(path.join(s.g.dir, "feature.txt")));
  const key = `merge:feat-a@${s.base}`;
  assert.ok(msgs(s.g).some((m) => m.split("\n").includes(`Engine-Step: ${key}`)));
  assert.ok(msgs(s.g).some((m) => m.split("\n").includes("Engine-Step: commit_ledger:s1")));
  const ledgerFile = path.join(s.g.dir, "docs/superpowers/ledgers/2026-11-23-demo/progress.md");
  assert.match(fs.readFileSync(ledgerFile, "utf8"), /Task 1: dispatched w \(standard, sonnet\)/);
  assert.deepEqual(s.calls(), [record("merged")]);
  assert.ok(!fs.existsSync(s.wt));
  assert.ok(s.g.git("branch", "--list", "feat-a").includes("feat-a"));
  assert.deepEqual(s.keys().map((k) => k.state), ["done", "done", "done", "done"]);
  assert.deepEqual(s.keys().map((k) => k.key).sort(), [key, "commit_ledger:s1", "metrics_record:s1", "worktree_remove:s1"].sort());
  // a second run reuses every step: no new commit, no second metrics call
  const head = s.g.git("rev-parse", "HEAD");
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "merged");
  assert.equal(s.g.git("rev-parse", "HEAD"), head);
  assert.equal(s.calls().length, 1);
});

test("tests red before: nothing merged", async () => {
  const s = setup({ test: "false" });
  const r = await integrate.run(s.ctx, s.spec);
  const { log, ...rest } = r;
  assert.deepEqual(rest, { outcome: "tests_red_before", command: "false", rc: 1, failed: { tail: [] }, rerun: { state: "none", why: "no test_rerun command" } });
  assert.ok(fs.existsSync(log), String(log));
  assert.ok(!fs.existsSync(path.join(s.g.dir, "feature.txt")));
  assert.deepEqual(s.keys(), []);
  assert.deepEqual(s.calls(), []);
});

test("without engine.json test: every task's verifyCommand in order", async () => {
  const s = setup();
  fs.unlinkSync(path.join(s.g.dir, "docs/superpowers/engine.json"));
  s.g.git("commit", "-q", "-am", "drop engine.json");
  const mark = path.join(s.e.root, "order");
  s.ctx.tasks = [{ n: 1, verifyCommand: `echo one >> ${mark}` }, { n: 2, verifyCommand: `echo two >> ${mark}` }];
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "merged");
  assert.equal(fs.readFileSync(mark, "utf8"), "one\ntwo\none\ntwo\n");
  s.ctx.tasks = [{ n: 1, verifyCommand: "false" }];
  const s2 = setup();
  fs.unlinkSync(path.join(s2.g.dir, "docs/superpowers/engine.json"));
  s2.g.git("commit", "-q", "-am", "drop");
  s2.ctx.tasks = [{ n: 1, verifyCommand: "false" }];
  assert.equal((await integrate.run(s2.ctx, s2.spec)).outcome, "tests_red_before");
});

test("live checkout dirty: parked, nothing changed; .claude/ and metrics lines do not count", async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.g.dir, "scratch.txt"), "x");
  const r = await integrate.run(s.ctx, s.spec);
  assert.deepEqual(r, { outcome: "parked", question: "live checkout is mid-change: dirty: scratch.txt", recommendation: { option: "approve", why: "approve retries once the live checkout is clean", confidence: "low" } });
  assert.deepEqual(s.keys(), []);
  assert.ok(!fs.existsSync(path.join(s.g.dir, "feature.txt")));
  fs.unlinkSync(path.join(s.g.dir, "scratch.txt"));
  fs.mkdirSync(path.join(s.g.dir, ".claude"));
  fs.writeFileSync(path.join(s.g.dir, ".claude/x"), "x");
  fs.mkdirSync(path.join(s.g.dir, "docs/superpowers/metrics"), { recursive: true });
  fs.writeFileSync(path.join(s.g.dir, "docs/superpowers/metrics/runs.jsonl"), "{}\n");
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "merged");
});

test("tests red after the merge: tests_red, then revert commit, branch kept, never a reset", async () => {
  // green in the worktree, red in the main checkout
  const s = setup({ test: `[ "$(basename "$PWD")" = wt ]` });
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "tests_red");
  assert.equal(s.g.git("rev-parse", "HEAD").trim(), r.merge);
  assert.deepEqual(s.calls(), []);
  const rv = integrate.revert(s.ctx, s.spec);
  assert.equal(rv.outcome, "reverted");
  assert.equal(rv.merge, r.merge);
  assert.ok(!fs.existsSync(path.join(s.g.dir, "feature.txt")));
  assert.equal(s.g.git("rev-parse", "HEAD").trim(), rv.revert);
  assert.equal(s.g.git("rev-parse", "HEAD~1").trim(), r.merge, "a revert commit on top, history kept");
  assert.ok(msgs(s.g)[0].split("\n").includes(`Engine-Step: revert:${r.merge}`));
  assert.ok(s.g.git("branch", "--list", "feat-a").includes("feat-a"));
  assert.ok(fs.existsSync(s.wt), "worktree untouched");
  const before = s.g.git("rev-parse", "HEAD");
  integrate.revert(s.ctx, s.spec);
  assert.equal(s.g.git("rev-parse", "HEAD"), before, "revert step written once");
  assert.equal(s.db.prepare("SELECT count(*) c FROM steps WHERE key=?").get(`revert:${r.merge}`).c, 1);
});

// The watch, the merge and the pull of a GitHub PR are engine_pr_watch.test.js's; here gh only has to let them pass.
test("mr on github.com: push then gh pr create, then the merge of the green PR", async () => {
  const s = setup({ integration: "mr", remoteUrl: null });
  fs.writeFileSync(path.join(s.e.root, "bin/gh"), `#!/bin/sh
echo "gh $@" >> "${path.join(s.e.root, "calls.log")}"
case "$2" in
  create) echo https://example.test/pr/1 ;;
  checks) echo '[{"name":"ci","state":"SUCCESS","bucket":"pass"}]' ;;
  view) echo '{"state":"MERGED","number":1,"mergeCommit":{"oid":"abc1234"},"headRefOid":"def5678"}' ;;
esac
`, { mode: 0o755 });
  s.g.git("remote", "set-url", "--push", "origin", s.bare);
  s.g.git("config", "url." + s.bare + ".insteadOf", "https://github.com/o/r.git");
  s.g.git("remote", "set-url", "origin", "https://github.com/o/r.git");
  let at = 1000; // the watch merges on a look 60 s after its first one
  let sleeps = 0;
  s.ctx.now = () => at;
  s.ctx.sleep = async () => { at += 61; if ((sleeps += 1) > 5) throw new Error("the watch never ended"); };
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "merged abc1234 (PR #1)");
  assert.ok(s.g.git("--git-dir", s.bare, "branch", "--list", "feat-a").includes("feat-a"));
  assert.ok(s.calls().includes("gh pr create --base main --head feat-a --fill"));
  assert.ok(s.calls().includes(record("merged abc1234 (PR #1)")));
  assert.ok(!fs.existsSync(path.join(s.g.dir, "feature.txt")), "mr does not merge locally");
  assert.ok(fs.existsSync(s.wt), "mr keeps the worktree");
  assert.equal(s.keys().filter((k) => k.key.startsWith("push:")).length, 1);
  assert.deepEqual(s.keys().filter((k) => k.state !== "done"), []);
});

test("mr elsewhere: glab mr create", async () => {
  const s = setup({ integration: "mr" });
  assert.match((await integrate.run(s.ctx, s.spec)).outcome, /^mr https:/);
  assert.ok(s.calls().includes("glab mr create --target-branch main --source-branch feat-a --fill --yes"));
  assert.ok(!s.calls().some((c) => c.startsWith("gh ")));
});

test("mr without push consent: parked, no push, no gh", async () => {
  const s = setup({ integration: "mr", push: 0 });
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "parked");
  assert.match(r.question, /no stored consent/);
  assert.equal(r.recommendation, undefined, "the policy default (stop_class: deny) applies");
  assert.equal(s.g.git("--git-dir", s.bare, "branch", "--list", "feat-a").trim(), "");
  assert.deepEqual(s.calls(), []);
});

test("mr never pushes main or master", async () => {
  for (const branch of ["main", "master"]) {
    const s = setup({ integration: "mr", branch: branch === "main" ? "wt-main" : "master" });
    s.spec.branch = branch;
    const before = s.g.git("--git-dir", s.bare, "rev-parse", "main").trim();
    const r = await integrate.run(s.ctx, { ...s.spec, base: s.base });
    assert.equal(r.outcome, "parked", branch);
    assert.match(r.question, /protected branch/);
    assert.deepEqual(s.calls(), []);
    assert.equal(s.g.git("--git-dir", s.bare, "rev-parse", "main").trim(), before);
  }
});

test("keep: kept <branch>, no merge, no push", async () => {
  const s = setup({ integration: "keep" });
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "kept feat-a");
  assert.ok(!fs.existsSync(path.join(s.g.dir, "feature.txt")));
  assert.equal(s.g.git("--git-dir", s.bare, "branch", "--list", "feat-a").trim(), "");
  assert.deepEqual(s.calls(), [record("kept feat-a")]);
  assert.ok(fs.existsSync(s.wt));
  assert.deepEqual(s.keys().map((k) => k.key.split(":")[0]).sort(), ["commit_ledger", "metrics_record"]);
});

const hasLedger = (g, ref) => g.git("log", "--format=%B%x00", ref).split("\0").some((m) => m.split("\n").includes("Engine-Step: commit_ledger:s1"));

test("mr: ledger commit is on the spec branch before the push, main gets none, resume does not commit again", async () => {
  const s = setup({ integration: "mr" });
  const mainHead = s.g.git("rev-parse", "main").trim();
  assert.match((await integrate.run(s.ctx, s.spec)).outcome, /^mr https:/);
  assert.ok(hasLedger(s.g, "feat-a"), "ledger on the spec branch");
  assert.ok(hasLedger(s.g, "refs/heads/feat-a") && s.g.git("--git-dir", s.bare, "log", "--format=%B", "feat-a").includes("Engine-Step: commit_ledger:s1"), "the push carried the ledger commit");
  assert.equal(s.g.git("rev-parse", "main").trim(), mainHead, "main has no new commit");
  assert.ok(fs.existsSync(path.join(s.wt, "docs/superpowers/ledgers/2026-11-23-demo/progress.md")));
  assert.ok(!fs.existsSync(path.join(s.g.dir, "docs/superpowers/ledgers")));
  // resume: a done commit_ledger row is put back to intent (killed after the commit); the CHECK reads the spec branch and finds it
  const branchHead = s.g.git("rev-parse", "feat-a").trim();
  s.db.prepare("UPDATE steps SET state='intent' WHERE key='commit_ledger:s1'").run();
  const rec = require("../lib/engine/steps").reconcile(s.db, { repo: s.g.dir, mainRepo: s.g.dir, target: "main", tmuxCtl: s.ctx.tmuxCtl });
  assert.deepEqual(rec.rerun, []);
  assert.equal(s.db.prepare("SELECT state FROM steps WHERE key=?").get("commit_ledger:s1").state, "done");
  assert.equal(s.g.git("rev-parse", "feat-a").trim(), branchHead);
});

test("keep: ledger commit is on the spec branch, main unchanged", async () => {
  const s = setup({ integration: "keep" });
  const mainHead = s.g.git("rev-parse", "main").trim();
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "kept feat-a");
  assert.ok(hasLedger(s.g, "feat-a"));
  assert.ok(!hasLedger(s.g, "main"));
  assert.equal(s.g.git("rev-parse", "main").trim(), mainHead);
});

// ---- ledger ----------------------------------------------------------------------------------------------

test("ledger.render lines are counted by metrics.py ledger_fields", async () => {
  const ev = [
    { kind: "dispatched", detail: { task: 1, window: "w1", tier: "standard", model: "sonnet" } },
    { kind: "green_check", detail: { task: 1, sha: "abc1234" } },
    { kind: "review", detail: { task: 1, findings: 2, text: "missing guard" } },
    { kind: "fix_round", detail: { task: 1, round: 1 } },
    { kind: "review", detail: { task: 1, findings: 1 } },
    { kind: "fix_round", detail: { task: 1, round: 2 } },
    { kind: "review", detail: { task: 1, findings: 0 } },
    { kind: "minor", detail: JSON.stringify({ task: 1, text: "naming" }) },
    { kind: "ruling", detail: { text: "proceed", cost: "a finding left open" } },
    { kind: "ruling", detail: { text: "retry", cost: "one more run" } },
    { kind: "fix_wave", detail: {} },
    { kind: "task_complete", detail: { task: 1, first: "a1", last: "b2" } },
    { kind: "step_done", detail: {} },
  ];
  const text = ledger.render(ev);
  for (const l of [
    "Task 1: dispatched w1 (standard, sonnet)", "Task 1: green check ok (verify rc 0) — abc1234", "Task 1: fix round 1",
    "Task 1: minor (deferred): naming", "Ruling: proceed — a finding left open", "Final review: fix wave",
    "Task 1: complete (commits a1..b2, review clean)",
  ]) assert.ok(text.split("\n").includes(l), l);
  const py = `import json,sys\nsys.path.insert(0, ${JSON.stringify(path.resolve(__dirname, "../../board"))})\nimport metrics\nprint(json.dumps(metrics.ledger_fields(sys.stdin.read(), "")))`;
  const r = cp.spawnSync("python3", ["-I", "-c", py], { input: text, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { bounces: 2, fix_rounds: 2, fix_wave: true, rulings: 2, parked: 1, final_findings: 0,
    red_after_merge: false, final_review_crit_imp: 0 }); // the two guardrail fields of the improve loop (its plan's Task 5)
});

// ---- task 8b: a failed spec's ledger goes on the spec branch ---------------------------------------------------
// Mutation run for this guard: `outcome.startsWith("failed")` dropped from the onSpecBranch test in commitLedger ->
// the merge-integration case fails (the ledger lands on main, and main's HEAD moves).
for (const outcome of ["failed — implement1: gone", "failed", "denied: user gate: task 1 T1"]) {
  test(`finalize(${outcome}) on a merge spec: ledger on the spec branch, main untouched, resume does not commit again`, async () => {
    const s = setup({ integration: "merge" });
    const mainHead = s.g.git("rev-parse", "main").trim();
    integrate.finalize(s.ctx, s.spec, outcome);
    assert.ok(hasLedger(s.g, "feat-a"), "ledger on the spec branch");
    assert.ok(!hasLedger(s.g, "main"));
    assert.equal(s.g.git("rev-parse", "main").trim(), mainHead, "main's HEAD unchanged");
    assert.ok(!fs.existsSync(path.join(s.g.dir, "docs/superpowers/ledgers")), "main checkout untouched");
    assert.ok(fs.existsSync(s.wt), "worktree kept");
    const branchHead = s.g.git("rev-parse", "feat-a").trim();
    integrate.finalize(s.ctx, s.spec, outcome); // resume after a done commit_ledger
    assert.equal(s.g.git("rev-parse", "feat-a").trim(), branchHead, "no second ledger commit");
  });
}

// The core records metrics itself, off the tick (Task 8): its ctx carries noMetrics, and finalize spawns no record.
test("finalize with ctx.noMetrics spawns no metrics record; the other callers' default still records", () => {
  const s = setup({ remoteUrl: null });
  integrate.finalize({ ...s.ctx, noMetrics: true }, s.spec, "kept feat-a");
  assert.ok(!s.calls().some((c) => c.startsWith("tmux-ctl")), s.calls().join("|"));
  assert.ok(!s.keys().some((k) => k.key.startsWith("metrics_record")));
  integrate.finalize(s.ctx, s.spec, "kept feat-a");
  assert.equal(s.calls().filter((c) => c.startsWith("tmux-ctl metrics record")).length, 1);
});

// Measurement never blocks a spec: no batch -> no `metrics record`; a failing record leaves its step failed.
for (const integration of ["keep", "mr", "merge"]) {
  test(`${integration} with no batch: metrics record is not run, the outcome is reached`, async () => {
    const s = setup({ integration, remoteUrl: null });
    s.spec.batch = null; // `mr` on the local bare origin goes the glab way: set auto-merge, no watch
    const r = await integrate.run(s.ctx, s.spec);
    assert.match(r.outcome, integration === "keep" ? /^kept / : integration === "mr" ? /^mr / : /^merged$/);
    assert.ok(!s.calls().some((c) => c.startsWith("tmux-ctl")), s.calls().join("|"));
    assert.ok(!s.keys().some((k) => k.key.startsWith("metrics_record")));
  });
}

test("merge with a batch and a failing metrics record: step failed, outcome reached, worktree still removed", async () => {
  const s = setup();
  fs.writeFileSync(s.ctx.tmuxCtl, `#!/bin/sh\necho "tmux-ctl $@" >> "${path.join(s.e.root, "calls.log")}"\necho "metrics: record: unknown batch b1" >&2\nexit 1\n`, { mode: 0o755 });
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "merged");
  assert.equal(s.keys().find((k) => k.key === "metrics_record:s1").state, "failed");
  assert.equal(s.keys().find((k) => k.key === "worktree_remove:s1").state, "done");
  assert.ok(!fs.existsSync(s.wt));
  const ev = s.db.prepare("SELECT detail FROM events WHERE spec='s1' AND kind='step_failed'").all();
  assert.equal(ev.length, 1);
  assert.match(ev[0].detail, /metrics record failed/);
  assert.equal(s.calls().length, 1); // no retry
});

test("metrics record carries the spec's budget spend, lower_bound from an ended job with null tokens, and the engine jobs by session id", async () => {
  const s = setup({ integration: "keep", push: 0 });
  const put = (table, row) => dbm.put(s.db, table, row);
  put("specs", { id: "s1", plan: s.spec.plan, state: "running", integration: "keep", push: 0, batch: "b1", created_at: 1, updated_at: 1,
    budget_attempts: 9, budget_tokens: 900, spent_attempts: 4, spent_tokens: 250 });
  const job = (id, kind, extra) => put("jobs", { id, spec: "s1", kind, task: null, tier: "standard", model: "sonnet", effort: "medium", state: "done", attempt: 1,
    started_at: 1, ended_at: 2, needs_you_total: 0, detail: "{}", ...extra });
  job("s1:implement1:1", "implement", { session_id: "sess-a", tokens: 100 });
  job("s1:architect:1", "architect", { session_id: "sess-b", tokens: null });
  job("s1:review1:1", "review", { tokens: 5 });
  const argv = integrate.metricsRecordArgv(s.ctx, s.spec, "kept feat-a");
  assert.deepEqual(argv.slice(0, 7), ["metrics", "record", "s1", "--batch", "b1", "--outcome", "kept feat-a"]);
  assert.deepEqual(JSON.parse(argv[argv.indexOf("--budget") + 1]), { attempts: [4, 9], tokens: [250, 900], lower_bound: true });
  assert.deepEqual(JSON.parse(argv[argv.indexOf("--engine-jobs") + 1]), { "sess-a": "implement", "sess-b": "architect" });
});

// ---- queue-fixes D10: async runs, the suite lock and the main lock -----------------------------------------------
// Mutations run for these guards (each made the named test fail):
//   locks.take always answers true                  fails "two runs started together: their suites never overlap"
//   the main lock is not taken (runIntegrate)        fails "the second merge waits for the main lock"
const locks = require("../lib/engine/locks");
const realTimeout = setTimeout; // `pause` keeps working in a test that mocks the timers
const pause = (ms) => new Promise((r) => realTimeout(r, ms));
const lockWaits = (db, spec) => db.prepare("SELECT detail FROM events WHERE spec=? AND kind='lock_wait' ORDER BY seq").all(spec).map((e) => JSON.parse(e.detail).text);
const lockRows = (db) => db.prepare("SELECT name, holder FROM locks ORDER BY name").all().map((r) => ({ ...r }));
const lines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean) : []);
const until = async (pred, what) => { for (let i = 0; i < 400; i++) { if (pred()) return; await pause(25); } assert.fail(`not reached: ${what}`); };
// A directory a stub suite waits in: removed at the end of the file's tests, which ends any stub still looping.
function gateDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eint-gate-"));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const waitFor = (gate, file) => `while [ -d "${gate}" ] && [ ! -f "${gate}/${file}" ]; do sleep 0.05; done`;

// A second spec (s2, branch feat-b, its own worktree) beside setup()'s s1, on the same repo and database.
function second(s) {
  const wt = path.join(s.e.root, "wt2");
  s.g.git("worktree", "add", "-q", "-b", "feat-b", wt, "main");
  fs.writeFileSync(path.join(wt, "other.txt"), "o\n");
  cp.execFileSync("git", ["-C", wt, "add", "other.txt"]);
  cp.execFileSync("git", ["-C", wt, "commit", "-q", "-m", "feat b"]);
  const spec = { ...s.spec, id: "s2", branch: "feat-b", worktree: wt, plan: "docs/superpowers/plans/2026-11-23-other.md" };
  return { spec, wt, ctx: { ...s.ctx, worktree: wt } };
}
const tick = { sleep: () => pause(20), now: () => Date.now() / 1000 };

test("run and runTests return promises, and a running suite does not block the event loop", async () => {
  const s = setup({ test: "sleep 0.4", integration: "keep" });
  let timers = 0;
  const iv = setInterval(() => { timers++; }, 20);
  const p = integrate.runTests(s.ctx, s.wt, s.spec);
  assert.ok(p instanceof Promise);
  assert.deepEqual(lockRows(s.db), [{ name: "suite", holder: "s1" }], "the suite lock is held for the run");
  const r = await p;
  clearInterval(iv);
  assert.equal(r.ok, true);
  assert.ok(timers >= 5, `timers fired during the suite: ${timers}`);
  assert.deepEqual(lockRows(s.db), [], "released at the run's end");
  const q = integrate.run(s.ctx, s.spec);
  assert.ok(q instanceof Promise);
  assert.equal((await q).outcome, "kept feat-a");
});

// Mutation: withLock releases only after `fn` returns (no `finally`) → this test fails (the aborted run keeps both locks).
test("a red suite, a failing command and a run that throws release the locks", async () => {
  const s = setup({ test: "exit 3" });
  const r = await integrate.runTests(s.ctx, s.wt, s.spec);
  assert.deepEqual({ ok: r.ok, command: r.command, rc: r.rc }, { ok: false, command: "exit 3", rc: 3 });
  assert.deepEqual(lockRows(s.db), []);
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "tests_red_before");
  assert.deepEqual(lockRows(s.db), []);

  // a run that throws while it holds both locks: green in the worktree, aborted during the post-merge run
  const gate = gateDir();
  const t = setup({ test: `[ "$(basename "$PWD")" = wt ] && exit 0; touch "${gate}/main"; ${waitFor(gate, "go")}` });
  const ac = new AbortController();
  const p = integrate.run({ ...t.ctx, signal: ac.signal }, t.spec);
  const rejected = assert.rejects(p, /engine stopped/);
  await until(() => fs.existsSync(path.join(gate, "main")), "the post-merge suite runs");
  assert.deepEqual(lockRows(t.db), [{ name: "main", holder: "s1" }, { name: "suite", holder: "s1" }]);
  ac.abort();
  await rejected;
  assert.deepEqual(lockRows(t.db), []);
});

test("two runs started together: their suites never overlap, and the second has a lock_wait naming the first", async () => {
  const s = setup({ integration: "keep" });
  const log = path.join(s.e.root, "suite.log");
  const stub = `echo "S $(basename "$PWD") $(date +%s)" >> "${log}"; sleep 0.3; echo "E $(basename "$PWD") $(date +%s)" >> "${log}"`;
  fs.writeFileSync(path.join(s.g.dir, "docs/superpowers/engine.json"), JSON.stringify({ test: stub }));
  s.g.git("commit", "-q", "-am", "stub suite");
  const b = second(s);
  const [r1, r2] = await Promise.all([integrate.run({ ...s.ctx, ...tick }, s.spec), integrate.run({ ...b.ctx, ...tick }, b.spec)]);
  assert.equal(r1.outcome, "kept feat-a");
  assert.equal(r2.outcome, "kept feat-b");
  const seen = lines(log).map((l) => l.split(" ").slice(0, 2).join(" "));
  assert.deepEqual(seen, ["S wt", "E wt", "S wt2", "E wt2"], "one suite at a time");
  assert.deepEqual(lockWaits(s.db, "s2"), ["waiting for the test lock (s1)"], "one event for the whole wait");
  assert.deepEqual(lockWaits(s.db, "s1"), []);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM events WHERE spec='s2' AND kind='lock_taken'").get().n, 1);
  assert.deepEqual(lockRows(s.db), []);
});

test("the second merge waits for the main lock until the first post-merge run ends", async () => {
  const s = setup();
  const gate = path.join(s.e.root, "gate");
  fs.mkdirSync(gate);
  const log = path.join(s.e.root, "main.log");
  // in the main checkout: logs the number of merge commits at its start and end, red until gate/main-ok exists;
  // in s2's worktree: holds the suite until gate/go exists; in s1's worktree: green at once
  const stub = `d=$(basename "$PWD"); if [ "$d" = wt2 ]; then while [ -d "${gate}" ] && [ ! -f "${gate}/go" ]; do sleep 0.05; done; exit 0; fi; ` +
    `if [ "$d" = wt ]; then exit 0; fi; echo "S $(git rev-list --merges --count HEAD)" >> "${log}"; sleep 0.3; ` +
    `echo "E $(git rev-list --merges --count HEAD)" >> "${log}"; [ -f "${gate}/main-ok" ]`;
  fs.writeFileSync(path.join(s.g.dir, "docs/superpowers/engine.json"), JSON.stringify({ test: stub }));
  s.g.git("commit", "-q", "-am", "stub suite");
  const b = second(s);
  const ctx1 = { ...s.ctx, ...tick };
  cleanups.push(() => fs.writeFileSync(path.join(gate, "go"), "")); // a failed assertion must not leave the stub suite waiting
  // s1 merges and its post-merge run is red: the merge step is done, so its next run starts at the main lock
  assert.equal((await integrate.run(ctx1, s.spec)).outcome, "tests_red");
  assert.deepEqual(lines(log), ["S 1", "E 1"]);
  assert.deepEqual(lockRows(s.db), []);
  fs.writeFileSync(path.join(gate, "main-ok"), "");
  // s2's pre-merge run holds the suite; s1 takes the main lock and waits for the suite
  const p2 = integrate.run({ ...b.ctx, ...tick }, b.spec);
  await until(() => lockRows(s.db).some((r) => r.name === "suite" && r.holder === "s2"), "s2 holds the suite lock");
  const p1 = integrate.run(ctx1, s.spec);
  await until(() => lockWaits(s.db, "s1").length === 1, "s1 waits for the suite lock");
  assert.deepEqual(lockRows(s.db), [{ name: "main", holder: "s1" }, { name: "suite", holder: "s2" }]);
  assert.deepEqual(lockWaits(s.db, "s1"), ["waiting for the test lock (s2)"]);
  // s2's pre-merge run ends: its merge must wait for s1's post-merge run
  fs.writeFileSync(path.join(gate, "go"), "");
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.outcome, "merged");
  assert.equal(r2.outcome, "merged");
  assert.deepEqual(lockWaits(s.db, "s2"), ["waiting for the main lock (s1)"]);
  assert.deepEqual(lines(log), ["S 1", "E 1", "S 1", "E 1", "S 2", "E 2"], "s1's post-merge run saw one merge from start to end");
  assert.equal(Number(s.g.git("rev-list", "--merges", "--count", "main").trim()), 2);
  assert.deepEqual(lockRows(s.db), []);
});

test("a stopped engine (ctx.signal aborted) ends the run without merging and kills the suite", async () => {
  const gate = path.join(os.tmpdir(), `eint-gate-${process.pid}`);
  cleanups.push(() => fs.rmSync(gate, { recursive: true, force: true }));
  fs.mkdirSync(gate, { recursive: true });
  const s = setup({ test: `echo $$ > "${gate}/pid"; while [ -d "${gate}" ] && [ ! -f "${gate}/go" ]; do sleep 0.05; done` });
  const ac = new AbortController();
  const p = integrate.run({ ...s.ctx, ...tick, signal: ac.signal }, s.spec);
  await until(() => fs.existsSync(path.join(gate, "pid")), "the suite runs");
  const pid = Number(fs.readFileSync(path.join(gate, "pid"), "utf8"));
  ac.abort();
  await assert.rejects(p, /engine stopped/);
  assert.ok(!fs.existsSync(path.join(s.g.dir, "feature.txt")), "nothing merged");
  assert.deepEqual(s.keys(), []);
  await until(() => { try { process.kill(pid, 0); return false; } catch (_) { return true; } }, "the suite's shell is gone");
});

// ---- queue-fixes D10 fix round 1: the whole suite is killed, and the lock's age is per command ---------------------
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (_) { return false; } };
// A suite whose shell starts a child sleeper and waits for it. `started()` waits for both pids; the test's own cleanup
// kills them by pid, so a failed assertion leaves no process.
function sleeperSuite(t) {
  const gate = gateDir();
  const file = path.join(gate, "pids");
  const pids = () => lines(file).join(" ").split(" ").filter(Boolean).map(Number);
  t.after(() => { for (const p of pids()) if (alive(p)) process.kill(p, "SIGKILL"); });
  return {
    test: `sleep 30 & echo "$$ $!" > "${file}"; wait`,
    // the same, with a shell and a child that both ignore SIGTERM; the child writes the pids once it does
    ignoresTerm: `trap '' TERM; /bin/sh -c 'trap "" TERM; echo "$PPID $$" > "${file}"; exec sleep 30' & wait`,
    async started() {
      await until(() => pids().length === 2, "the suite runs");
      const [shellPid, sleeper] = pids();
      assert.ok(alive(sleeper));
      return { shellPid, sleeper };
    },
  };
}

// Mutation: the stop kills the shell only (`child.kill` instead of the process group) → this test fails.
test("a stopped engine kills the suite's child processes too", async (t) => {
  const suite = sleeperSuite(t);
  const s = setup({ test: suite.test });
  const ac = new AbortController();
  const rejected = assert.rejects(integrate.runTests({ ...s.ctx, signal: ac.signal }, s.wt, s.spec), /engine stopped/);
  const { shellPid, sleeper } = await suite.started();
  ac.abort();
  await until(() => !alive(sleeper) && !alive(shellPid), "the suite's shell and its child are gone");
  await rejected;
});

// Mutations: the timeout kills the shell only (`child.kill` instead of the process group) → this test fails; the exit
// status alone decides a run past the timeout → this test fails (the suite traps the kill and exits 0).
test("a suite past the test timeout is killed with its child processes, and the run is red", async (t) => {
  const suite = sleeperSuite(t);
  const s = setup({ test: `trap 'exit 0' TERM; ${suite.test}` });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let result = null;
  integrate.runTests(s.ctx, s.wt, s.spec).then((r) => { result = r; });
  const { shellPid, sleeper } = await suite.started();
  t.mock.timers.tick(integrate.TEST_TIMEOUT - 1);
  await pause(100);
  assert.ok(alive(sleeper) && result === null, "not killed before the timeout");
  t.mock.timers.tick(1);
  await until(() => !alive(sleeper) && !alive(shellPid), "the suite's shell and its child are gone");
  await until(() => result !== null, "the run ends");
  assert.equal(result.ok, false);
  assert.deepEqual(lockRows(s.db), []);
});

// Mutation: no locks.touch before each command → this test fails (both locks expire during the second command).
test("a run of two commands, each near the test timeout, keeps its locks from expiring", async () => {
  const gate = gateDir();
  const s = setup();
  fs.unlinkSync(path.join(s.g.dir, "docs/superpowers/engine.json"));
  s.g.git("commit", "-q", "-am", "drop engine.json");
  const command = (n) => `touch "${gate}/at${n}"; ${waitFor(gate, `go${n}`)}`;
  let clock = 1000;
  const ctx = { ...s.ctx, now: () => clock, tasks: [{ n: 1, verifyCommand: command(1) }, { n: 2, verifyCommand: command(2) }] };
  const near = integrate.TEST_TIMEOUT / 1000 - 60;
  const maxAge = integrate.TEST_TIMEOUT / 1000 + 600; // the age at which the core expires a lock
  locks.take(s.db, "main", "s1", clock); // as in a post-merge run, which holds both
  const p = integrate.runTests(ctx, s.wt, s.spec);
  for (const n of [1, 2]) {
    await until(() => fs.existsSync(path.join(gate, `at${n}`)), `command ${n} runs`);
    clock += near;
    assert.deepEqual(locks.expire(s.db, maxAge, clock), [], `no lock expired during command ${n}`);
    fs.writeFileSync(path.join(gate, `go${n}`), "");
  }
  assert.equal((await p).ok, true);
  assert.ok(2 * near > maxAge, "the whole run is longer than the lock's age limit");
});

// The suite leads its own process group, so a closed terminal's SIGHUP reaches the engine only.
// Mutation: no SIGHUP handler while a suite runs → this test fails (the suite outlives the engine).
test("a hangup of the engine's terminal kills the running suite, and still ends the engine", async (t) => {
  const suite = sleeperSuite(t);
  const s = setup({ test: suite.test });
  const lib = path.resolve(__dirname, "../lib/engine");
  const script = `const integrate = require("${lib}/integrate"); const db = require("${lib}/db").open("p");
    integrate.runTests({ db, repo: ${JSON.stringify(s.g.dir)} }, ${JSON.stringify(s.wt)}, { id: "s1" }).then(() => process.exit(0));`;
  const engine = cp.spawn(process.execPath, ["-e", script], { detached: true, stdio: "ignore" });
  let ended = null;
  engine.on("exit", (code, signal) => { ended = { code, signal }; });
  t.after(() => { if (!ended) engine.kill("SIGKILL"); });
  const { shellPid, sleeper } = await suite.started();
  process.kill(-engine.pid, "SIGHUP"); // as the terminal does: to its foreground process group
  await until(() => ended !== null, "the engine's process ends");
  assert.deepEqual(ended, { code: null, signal: "SIGHUP" });
  await until(() => !alive(sleeper) && !alive(shellPid), "the suite's shell and its child are gone");
});

// A stop is followed at once by the engine's exit (cli.js), so the SIGKILL cannot be a timer of the engine's process.
// Mutations: no SIGKILL after the SIGTERM → this test fails; the SIGKILL as a setTimeout in the engine → this test fails.
test("a suite that traps SIGTERM is killed 10 s after the stop, even when the engine has exited", async (t) => {
  const suite = sleeperSuite(t);
  const s = setup({ test: suite.ignoresTerm });
  const lib = path.resolve(__dirname, "../lib/engine");
  const script = `const integrate = require("${lib}/integrate"); const db = require("${lib}/db").open("p");
    const ac = new AbortController(); process.once("SIGINT", () => { ac.abort(); process.exit(130); });
    integrate.runTests({ db, repo: ${JSON.stringify(s.g.dir)}, signal: ac.signal }, ${JSON.stringify(s.wt)}, { id: "s1" }).catch(() => {});`;
  const engine = cp.spawn(process.execPath, ["-e", script], { stdio: "ignore" });
  let ended = null;
  engine.on("exit", (code) => { ended = { code, at: Date.now() }; });
  t.after(() => { if (!ended) engine.kill("SIGKILL"); });
  const { shellPid, sleeper } = await suite.started();
  engine.kill("SIGINT");
  await until(() => ended !== null, "the engine's process ends");
  assert.equal(ended.code, 130);
  await pause(5000);
  assert.ok(alive(shellPid) && alive(sleeper), "the suite ignores the SIGTERM and has its 10 s");
  while ((alive(shellPid) || alive(sleeper)) && Date.now() - ended.at < 25000) await pause(100);
  assert.ok(!alive(shellPid) && !alive(sleeper), "the suite's shell and its child are gone");
});

// ---- queue-fixes D2, D11, D13: test logs, one rerun of the failed jobs, the evidence of a red run -----------------
// Mutations run for these guards (each made the named test fail):
//   no rerun: a red first run decides            fails "a red pre-merge run whose one rerun passes"
//   the rerun takes the suite lock again          fails "the rerun runs under the same hold of the suite lock"
//   the post-merge run has no rerun              fails "a red post-merge run whose rerun passes"
//   no flake event                               fails "a red pre-merge run whose one rerun passes"
//   a shell that never ran counts as still red    fails "a rerun that cannot start is `no rerun: …`"
//   every red rerun is still red (no ran check)   fails the three "did not run" tests below
//   the usage why ignores the rc                  fails "a red rerun whose log names none of the failed jobs did not run"
//   any mention of a job name counts as a run     fails "a red rerun whose log names none of the failed jobs did not run"
//   a usage line is judged before the job lines   fails "a rerun that names a failed job ran, whatever else its log says"
//   the FAIL n/m summary line does not count      fails "a rerun that names a failed job ran, whatever else its log says"
//   test_rerun null takes the default             fails "test_rerun: used as given, null disables it"
//   nothing appended to the log                  fails "runTests resolves {ok, command, rc, log, tail, output}"
//   a tail of 41 lines                           fails "runTests resolves {ok, command, rc, log, tail, output}"
const policy = require("../lib/engine/policy");
const evidence = require("../lib/engine/evidence");

const logsDir = (s) => path.join(s.e.engineDir, "logs");
const read = (f) => fs.readFileSync(f, "utf8");
const flakes = (db) => db.prepare("SELECT spec, detail FROM events WHERE kind='flake' ORDER BY seq").all()
  .map((e) => ({ spec: e.spec, ...JSON.parse(e.detail) }));

// A stub project suite in the main repo's engine.json. `suite.sh` is red in the directories named in `redIn` (their
// basenames): noise lines on stdout, one stderr line, then all.zsh's two FAIL lines (none with `summary: false`).
// `rerun.sh` appends its arguments, one per line, to `rerun.args` and exits `rerunRc`; `before` and `rerunBody` are
// extra shell lines of the two scripts. `config` replaces keys of engine.json.
function stubSuite(s, { redIn = ["wt"], summary = true, rerunRc = 0, before = "", rerunBody = "", config = {} } = {}) {
  const root = s.e.root;
  const suite = path.join(root, "suite.sh");
  const rerun = path.join(root, "rerun.sh");
  const args = path.join(root, "rerun.args");
  fs.writeFileSync(suite, [
    `d=$(basename "$PWD")`,
    before,
    `case " ${redIn.join(" ")} " in *" $d "*) ;; *) echo "green in $d"; exit 0 ;; esac`,
    `i=1; while [ $i -le 40 ]; do echo "noise $i in $d"; i=$((i+1)); done`,
    summary ? `echo "FAIL zsh/test_x.zsh (3s) /x.log"; echo "FAIL 1/3: zsh/test_x.zsh"` : `echo "not ok 7 - boom"`,
    `echo "stderr of $d" >&2`,
    `exit 1`,
  ].join("\n"));
  fs.writeFileSync(rerun, [`printf '%s\\n' "$@" >> "${args}"`, `echo "rerun output"; echo "rerun stderr" >&2`, rerunBody, `exit ${rerunRc}`].join("\n"));
  const cfg = { test: `sh ${suite}`, test_rerun: `sh ${rerun} {jobs}`, ...config };
  fs.writeFileSync(path.join(s.g.dir, "docs/superpowers/engine.json"), JSON.stringify(cfg));
  s.g.git("commit", "-q", "-am", "stub suite");
  return { suite: `sh ${suite}`, args: () => lines(args) };
}

// all.zsh's result line for a failed job, which a red rerun that ran prints; and its usage line, which an all.zsh from
// before `--job` prints on stderr before it exits 2.
const RED_LINE = `echo "FAIL zsh/test_x.zsh (2s) /y.log"`;
const USAGE_LINE = `echo "usage: all.zsh [--suite board|zsh|tools|skills|statusline|hooks|engine]… [--serial] [-j N] [--list]" >&2`;
const NO_JOB_FLAG = "the branch's all.zsh does not take --job (usage, rc 2)";
const NAMES_NONE = "its log names none of the failed jobs";
// The pre-merge run of a stub suite whose red rerun does `rerunBody` and exits `rerunRc`.
async function redRerun(rerunBody, rerunRc) {
  const s = setup();
  stubSuite(s, { rerunBody, rerunRc });
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "tests_red_before");
  assert.ok(!fs.existsSync(path.join(s.g.dir, "feature.txt")), "nothing merged");
  assert.deepEqual(flakes(s.db), []);
  return r;
}

test("runTests resolves {ok, command, rc, log, tail, output}; the log holds stdout then stderr; tail is the last 40 lines", async () => {
  const s = setup();
  const stub = stubSuite(s);
  const r = await integrate.runTests(s.ctx, s.wt, s.spec, "before");
  assert.deepEqual(Object.keys(r).sort(), ["command", "log", "ok", "output", "rc", "tail"]);
  assert.deepEqual({ ok: r.ok, command: r.command, rc: r.rc }, { ok: false, command: stub.suite, rc: 1 });
  assert.equal(path.dirname(r.log), logsDir(s));
  assert.match(path.basename(r.log), /^s1-tests-before-\d+\.log$/);
  assert.equal(read(r.log), r.output);
  assert.ok(r.output.startsWith("noise 1 in wt\n"), r.output.slice(0, 80));
  assert.ok(r.output.endsWith("FAIL 1/3: zsh/test_x.zsh\nstderr of wt\n"), r.output.slice(-120));
  assert.equal(r.tail.length, 40);
  assert.deepEqual(r.tail, r.output.trimEnd().split("\n").slice(-40));
  const green = await integrate.runTests(s.ctx, s.g.dir, s.spec, "after");
  assert.deepEqual({ ok: green.ok, command: green.command, rc: green.rc, output: green.output, tail: green.tail },
    { ok: true, command: stub.suite, rc: 0, output: "green in " + path.basename(s.g.dir) + "\n", tail: ["green in " + path.basename(s.g.dir)] });
  assert.match(path.basename(green.log), /^s1-tests-after-\d+\.log$/);
  assert.equal(read(green.log), green.output);
});

// Mutation: skip the rerun (a red first run decides) → this test fails (tests_red_before instead of merged).
test("a red pre-merge run whose one rerun passes: merged, one flake event, the rerun named the failed job", async () => {
  const s = setup();
  const stub = stubSuite(s);
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "merged");
  assert.ok(fs.existsSync(path.join(s.g.dir, "feature.txt")));
  assert.deepEqual(stub.args(), ["--job", "zsh/test_x.zsh"], "one rerun, of the failed job only");
  const f = flakes(s.db);
  assert.equal(f.length, 1);
  assert.deepEqual({ spec: f[0].spec, phase: f[0].phase, jobs: f[0].jobs }, { spec: "s1", phase: "before", jobs: ["zsh/test_x.zsh"] });
  assert.equal(f[0].logs.length, 2);
  assert.match(path.basename(f[0].logs[0]), /^s1-tests-before-\d+\.log$/);
  assert.match(path.basename(f[0].logs[1]), /^s1-tests-rerun-\d+\.log$/);
  assert.ok(read(f[0].logs[0]).includes("noise 40 in wt") && read(f[0].logs[0]).includes("stderr of wt"));
  assert.equal(read(f[0].logs[1]), "rerun output\nrerun stderr\n");
  assert.deepEqual(lockRows(s.db), []);
});

test("a red pre-merge run whose rerun is red: tests_red_before with command, rc, log, failed and rerun; no output; nothing merged", async () => {
  const s = setup();
  const stub = stubSuite(s, { rerunRc: 3, rerunBody: RED_LINE });
  const r = await integrate.run(s.ctx, s.spec);
  const { log, rerun, ...rest } = r;
  assert.deepEqual(rest, { outcome: "tests_red_before", command: stub.suite, rc: 1, failed: { jobs: ["zsh/test_x.zsh"] } });
  assert.ok(read(log).includes("FAIL 1/3: zsh/test_x.zsh") && read(log).includes("stderr of wt"));
  assert.deepEqual({ state: rerun.state, rc: rerun.rc }, { state: "still_red", rc: 3 });
  assert.match(path.basename(rerun.log), /^s1-tests-rerun-\d+\.log$/);
  assert.equal(read(rerun.log), "rerun output\nFAIL zsh/test_x.zsh (2s) /y.log\nrerun stderr\n");
  assert.ok(evidence.question("red", r).includes(`rerun: still red alone (${rerun.log})`), evidence.question("red", r));
  assert.deepEqual(stub.args(), ["--job", "zsh/test_x.zsh"], "one rerun only");
  assert.deepEqual(flakes(s.db), []);
  assert.ok(!fs.existsSync(path.join(s.g.dir, "feature.txt")));
  assert.deepEqual(s.keys(), []);
});

test("a rerun's exit status is judged by test_ok, like the first run's", async () => {
  const s = setup({ integration: "keep" });
  stubSuite(s, { rerunRc: 4, config: { test_ok: [0, 4] } });
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "kept feat-a");
  assert.equal(flakes(s.db).length, 1);
});

test("no FAIL n/total line in the output: no rerun, and failed is the last 10 lines", async () => {
  const s = setup();
  const stub = stubSuite(s, { summary: false });
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "tests_red_before");
  assert.deepEqual(r.rerun, { state: "none", why: "no FAIL line in the output" });
  assert.equal(r.rerun.log, undefined);
  assert.deepEqual(r.failed, { tail: [...[33, 34, 35, 36, 37, 38, 39, 40].map((i) => `noise ${i} in wt`), "not ok 7 - boom", "stderr of wt"] });
  assert.deepEqual(stub.args(), []);
});

test("test_rerun null: no rerun, whatever the output says", async () => {
  const s = setup();
  const stub = stubSuite(s, { config: { test_rerun: null } });
  const r = await integrate.run(s.ctx, s.spec);
  assert.deepEqual(r.rerun, { state: "none", why: "no test_rerun command" });
  assert.equal(r.rerun.log, undefined);
  assert.deepEqual(r.failed, { jobs: ["zsh/test_x.zsh"] });
  assert.deepEqual(stub.args(), []);
});

test("a rerun that cannot start is `no rerun: …`", async () => {
  // the suite removes its own directory, so the rerun has no directory to start in
  const s = setup();
  const stub = stubSuite(s, { before: `[ "$d" = wt ] && rm -rf "$PWD"` });
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "tests_red_before");
  assert.equal(r.rerun.state, "none");
  assert.match(r.rerun.why, /^the rerun did not start: .*ENOENT/);
  assert.ok(r.rerun.log && fs.existsSync(r.rerun.log), "the rerun's log path");
  assert.deepEqual(stub.args(), []);
});

// Mutation: no ran check → this test fails (still_red).
test("a rerun that prints all.zsh's usage line and exits 2 did not run: `no rerun`, never `still red alone`", async () => {
  const r = await redRerun(USAGE_LINE, 2);
  assert.deepEqual(r.rerun, { state: "none", why: NO_JOB_FLAG, log: r.rerun.log });
  assert.ok(fs.existsSync(r.rerun.log));
  const q = evidence.question("project tests are red before the merge", r, { option: "fail", why: "w", confidence: "low" });
  assert.ok(q.includes(`rerun: no rerun: ${NO_JOB_FLAG}`), q);
  assert.ok(!q.includes("still red alone"), q);
  assert.ok(q.includes("failing: zsh/test_x.zsh") && q.includes(`logs: ${r.log}, ${r.rerun.log}`), q);
});

test("a red rerun whose log names none of the failed jobs did not run", async () => {
  const cases = {
    "it says nothing about the jobs": ["", 1],
    "killed before its summary": ["kill -KILL $$", 0],
    "an unknown job": [`echo "all.zsh: unknown job 'zsh/test_x.zsh' (all.zsh --list names them)" >&2`, 2],
    "a usage line with another rc": [USAGE_LINE, 1],
    "the job's name outside a result line": [`echo "again --job zsh/test_x.zsh"; echo "  zsh/test_x.zsh 3s"`, 1],
    "result lines of another job": [`echo "FAIL zsh/test_y.zsh (1s) /y.log"; echo "FAIL 1/1: zsh/test_y.zsh"`, 1],
  };
  for (const [name, [body, rc]] of Object.entries(cases)) {
    const r = await redRerun(body, rc);
    assert.deepEqual(r.rerun, { state: "none", why: NAMES_NONE, log: r.rerun.log }, name);
    assert.ok(fs.existsSync(r.rerun.log), name);
  }
});

test("a rerun that names a failed job ran, whatever else its log says", async () => {
  const cases = {
    "its FAIL line alone, then the runner is killed": [`${RED_LINE}; kill -KILL $$`, 0],
    "the summary line alone": [`echo "FAIL 1/1: zsh/test_x.zsh"`, 1],
    "a usage line in the failed job's log tail": [`${RED_LINE}; ${USAGE_LINE}`, 2],
  };
  for (const [name, [body, rc]] of Object.entries(cases)) {
    const r = await redRerun(body, rc);
    assert.equal(r.rerun.state, "still_red", name);
    assert.ok(fs.existsSync(r.rerun.log), name);
  }
});

// The real script as a branch from before `--job` has it: today's all.zsh without its two `--job` argument lines.
test("with an all.zsh that does not take --job: its real usage line and rc 2 give `no rerun`", async () => {
  const s = setup({ integration: "keep", test: "zsh tools/tests/all.zsh" });
  const dir = path.join(s.wt, "tools/tests");
  fs.mkdirSync(dir, { recursive: true });
  const script = fs.readFileSync(path.resolve(__dirname, "../../tools/tests/all.zsh"), "utf8");
  const old = script.split("\n").filter((l) => !/^\s*--job(=\*)?\)/.test(l));
  assert.equal(script.split("\n").length - old.length, 2, "the two --job cases of all.zsh's argument loop");
  fs.writeFileSync(path.join(dir, "all.zsh"), old.join("\n"));
  fs.writeFileSync(path.join(dir, "test_red.zsh"), "exit 1\n");
  Object.assign(s.ctx.env, { TC_TEST_ROOT: s.wt, TMPDIR: s.e.root });
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "tests_red_before");
  assert.deepEqual(r.failed, { jobs: ["zsh/test_red.zsh"] });
  assert.deepEqual(r.rerun, { state: "none", why: NO_JOB_FLAG, log: r.rerun.log });
  assert.ok(fs.existsSync(r.rerun.log));
  const log = fs.readdirSync(logsDir(s)).find((f) => /^s1-tests-rerun-\d+\.log$/.test(f));
  assert.match(read(path.join(logsDir(s), log)), /^usage: all\.zsh /);
});

test("a red post-merge run whose rerun passes: the merge stays, outcome merged, a flake with phase after", async () => {
  const s = setup();
  const dir = path.basename(s.g.dir);
  const stub = stubSuite(s, { redIn: [dir] });
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "merged");
  assert.ok(fs.existsSync(path.join(s.g.dir, "feature.txt")), "the merge stays");
  assert.deepEqual(stub.args(), ["--job", "zsh/test_x.zsh"]);
  const f = flakes(s.db);
  assert.deepEqual(f.map((x) => [x.phase, x.jobs]), [["after", ["zsh/test_x.zsh"]]]);
  assert.match(path.basename(f[0].logs[0]), /^s1-tests-after-\d+\.log$/);
  assert.match(path.basename(f[0].logs[1]), /^s1-tests-rerun-\d+\.log$/);
  assert.ok(read(f[0].logs[0]).includes(`stderr of ${dir}`));
  assert.ok(!fs.existsSync(s.wt), "the spec is finalized as merged");
});

test("a red post-merge run and red rerun: tests_red with the merge, the log and the evidence", async () => {
  const s = setup();
  const dir = path.basename(s.g.dir);
  const stub = stubSuite(s, { redIn: [dir], rerunRc: 1, rerunBody: RED_LINE });
  const r = await integrate.run(s.ctx, s.spec);
  const { log, rerun, merge, ...rest } = r;
  assert.deepEqual(rest, { outcome: "tests_red", command: stub.suite, rc: 1, failed: { jobs: ["zsh/test_x.zsh"] } });
  assert.equal(merge, s.g.git("rev-parse", "HEAD").trim());
  assert.match(path.basename(log), /^s1-tests-after-\d+\.log$/);
  assert.ok(read(log).includes(`noise 1 in ${dir}`));
  assert.equal(rerun.state, "still_red");
});

// Mutation: the rerun takes the suite lock again (released between the two runs) → this test fails (s2's suite runs first).
test("the rerun runs under the same hold of the suite lock, with the lock's age refreshed", async () => {
  const gate = gateDir();
  const s = setup({ integration: "keep" });
  const log = path.join(s.e.root, "suite.log");
  stubSuite(s, {
    before: `echo "S $d" >> "${log}"; [ "$d" = wt ] && { ${waitFor(gate, "go1")}; }`,
    rerunBody: `echo "R $(basename "$PWD")" >> "${log}"; ${waitFor(gate, "go2")}`,
  });
  const b = second(s);
  let clock = 1000;
  const timed = { sleep: () => pause(20), now: () => clock };
  const p1 = integrate.run({ ...s.ctx, ...timed }, s.spec);
  await until(() => lines(log).length === 1, "s1's suite runs");
  const p2 = integrate.run({ ...b.ctx, ...timed }, b.spec);
  await until(() => lockWaits(s.db, "s2").length === 1, "s2 waits");
  clock = 2000;
  fs.writeFileSync(path.join(gate, "go1"), "");
  await until(() => lines(log).includes("R wt"), "s1's rerun runs");
  assert.deepEqual(s.db.prepare("SELECT name, holder, taken_at FROM locks").all().map((r) => ({ ...r })), [{ name: "suite", holder: "s1", taken_at: 2000 }]);
  fs.writeFileSync(path.join(gate, "go2"), "");
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.outcome, "kept feat-a");
  assert.equal(r2.outcome, "kept feat-b");
  assert.deepEqual(lines(log), ["S wt", "R wt", "S wt2"]);
});

// The rerun rests on all.zsh's own output and flags, so this one runs the real script, on a scratch project in the
// spec's worktree: one green job, one that fails the first time only, and later one that always fails.
test("with the real all.zsh and the default test_rerun: a failed job is rerun alone with --job", async () => {
  const s = setup({ integration: "keep", test: "zsh tools/tests/all.zsh" });
  const mark = path.join(s.e.root, "ran");
  const dir = path.join(s.wt, "tools/tests");
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.resolve(__dirname, "../../tools/tests/all.zsh"), path.join(dir, "all.zsh"));
  fs.writeFileSync(path.join(dir, "test_flaky.zsh"), `echo run >> "${mark}"; [ "$(grep -c run "${mark}")" -gt 1 ]\n`);
  fs.writeFileSync(path.join(dir, "test_green.zsh"), "echo ok\n");
  // its root, else an outer run's from the environment; its TMPDIR, because a red run keeps its run dir there
  Object.assign(s.ctx.env, { TC_TEST_ROOT: s.wt, TMPDIR: s.e.root });
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "kept feat-a");
  const [f] = flakes(s.db);
  assert.deepEqual(f.jobs, ["zsh/test_flaky.zsh"]);
  assert.match(read(f.logs[0]), /^FAIL 1\/2: zsh\/test_flaky\.zsh$/m);
  assert.match(read(f.logs[1]), /^ALL PASS 1 jobs in /m);

  fs.writeFileSync(path.join(dir, "test_red.zsh"), "exit 1\n");
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "tests_red_before");
  assert.deepEqual(r.failed, { jobs: ["zsh/test_red.zsh"] });
  assert.equal(r.rerun.state, "still_red");
  assert.match(read(r.rerun.log), /^FAIL 1\/1: zsh\/test_red\.zsh$/m);
});

test("test_rerun: used as given, null disables it, and the all.zsh default applies only when the key is absent", () => {
  const s = setup();
  const file = path.join(s.g.dir, "docs/superpowers/engine.json");
  const rerun = (cfg) => { fs.writeFileSync(file, JSON.stringify(cfg)); return policy.loadConfig(s.g.dir).test_rerun; };
  const dflt = "zsh tools/tests/all.zsh {jobs}";
  assert.equal(rerun({ test: "make t", test_rerun: "make one {jobs}" }), "make one {jobs}");
  assert.equal(rerun({ test: "zsh tools/tests/all.zsh", test_rerun: null }), null);
  for (const cmd of ["zsh tools/tests/all.zsh", "  zsh tools/tests/all.zsh \n"]) assert.equal(rerun({ test: cmd }), dflt, JSON.stringify(cmd));
  // a command that chains more would merge on a green rerun of all.zsh alone, with the rest never run
  for (const more of [" && npm test", "; npm test", " || true", "\nnpm test", " | tee log", " & npm test", " --serial"]) {
    assert.equal(rerun({ test: `zsh tools/tests/all.zsh${more}` }), null, JSON.stringify(more));
  }
  for (const cmd of ["npm test && zsh tools/tests/all.zsh", "tools/tests/all.zsh", "zsh /repo/tools/tests/all.zsh", "make t", "zsh tools/tests/all.zsh.bak"]) {
    assert.equal(rerun({ test: cmd }), null, cmd);
  }
  assert.equal(rerun({}), null);
  const raw = JSON.stringify({ test: "zsh tools/tests/all.zsh" });
  fs.writeFileSync(file, raw);
  assert.equal(policy.loadConfig(s.g.dir).raw, raw, "raw is the file's text, so the default does not change the policy hash");
  fs.unlinkSync(file);
  assert.equal(policy.loadConfig(s.g.dir).test_rerun, null);
});

// ---- integrations (engine.json) --------------------------------------------------------------------------------

// Mutation: the check dropped from runIntegrate -> the test command writes its marker and the merge happens.
test("runIntegrate parks a disallowed integration before any test, merge or push", async () => {
  const s = setup();
  const mark = path.join(s.e.root, "tested");
  fs.writeFileSync(path.join(s.g.dir, "docs/superpowers/engine.json"), JSON.stringify({ test: `touch "${mark}"`, integrations: ["mr", "keep"] }));
  s.g.git("commit", "-q", "-am", "integrations");
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "parked");
  assert.match(r.question, /not allowed by engine\.json/);
  assert.ok(!fs.existsSync(mark), "no test ran");
  assert.ok(!fs.existsSync(path.join(s.g.dir, "feature.txt")), "nothing merged");
  assert.deepEqual(s.keys(), []);
  assert.deepEqual(s.calls(), []);
});

test("loadConfig integrations: all three by default, the file's list as given, anything else throws", () => {
  const s = setup();
  const file = path.join(s.g.dir, "docs/superpowers/engine.json");
  const load = (cfg) => { fs.writeFileSync(file, JSON.stringify(cfg)); return policy.loadConfig(s.g.dir).integrations; };
  assert.deepEqual(load({}), ["merge", "mr", "keep"]);
  assert.deepEqual(load({ integrations: ["mr", "keep"] }), ["mr", "keep"]);
  for (const bad of [["merge", "push"], "mr", null]) {
    assert.throws(() => load({ integrations: bad }), /engine\.json integrations must be a list of merge\|mr\|keep/, JSON.stringify(bad));
  }
  fs.unlinkSync(file);
  assert.deepEqual(policy.loadConfig(s.g.dir).integrations, ["merge", "mr", "keep"]);
});

// ---- queue-fixes final wave: a red post-merge merge is isolated, and reverted under the main lock ------------------
// Mutations run for these guards (each made the named test fail) are listed above each test.
const paths = require("../lib/engine/paths");
const mergesOnMain = (g) => Number(g.git("rev-list", "--merges", "--count", "main").trim());
// a row of the specs table: how the wait learns that a red spec was decided
const specState = (db, id, state) => dbm.tx(db, () => dbm.put(db, "specs", { id, state, integration: "merge", push: 0, position: 0, runner: "engine", created_at: 1, updated_at: 1 }));
const integrated = (db, spec, outcome) => dbm.tx(db, () => dbm.event(db, { spec, kind: "integrated", ts: 1, outcome }));
// green in a spec worktree, red in the main checkout while `<gate>/red` exists
const redOnMain = (gate) => `[ "$(git rev-parse --abbrev-ref HEAD)" != main ] || [ ! -f "${gate}/red" ]`;
// setup() whose project test is red on main until `<gate>/red` is removed
function redSetup() {
  const gate = gateDir();
  fs.writeFileSync(path.join(gate, "red"), "");
  const s = setup({ test: redOnMain(gate) });
  return { ...s, gate };
}
// A run that must still be waiting: `stop()` ends it, so a failed assertion leaves nothing looping.
function waiting(ctx, spec) {
  const ac = new AbortController();
  const run = { settled: false, res: null, stop: () => ac.abort() };
  run.promise = integrate.run({ ...ctx, ...tick, signal: ac.signal }, spec).then((r) => { run.settled = true; run.res = r; return r; });
  run.promise.catch(() => {});
  cleanups.push(() => ac.abort());
  return run;
}

// Mutations: no red-merge check before the main lock → s2 merges while s1 is red; only the `integrated` event read →
// the same (core writes it a tick after the run released the lock); the lock held while it waits → a main lock row.
test("a merge waits while another spec's post-merge run is red and undecided, holds no lock, and says which spec", async () => {
  const s = redSetup();
  const b = second(s);
  assert.equal((await integrate.run({ ...s.ctx, ...tick }, s.spec)).outcome, "tests_red");
  assert.equal(mergesOnMain(s.g), 1);
  fs.rmSync(path.join(s.gate, "red"));
  const run = waiting(b.ctx, b.spec);
  await until(() => lockWaits(s.db, "s2").length === 1, "s2 waits");
  await pause(150); // several re-checks
  assert.equal(run.settled, false);
  assert.equal(mergesOnMain(s.g), 1, "s2 did not merge onto the red main");
  assert.deepEqual(lockRows(s.db), [], "no lock is held while it waits");
  assert.deepEqual(lockWaits(s.db, "s2"), ["waiting for the red merge (s1) to be decided"], "one event for the whole wait");
  assert.equal(locks.waitingText(s.db, "s2"), "waiting for the red merge (s1) to be decided");
  specState(s.db, "s1", "done"); // decided
  assert.equal((await run.promise).outcome, "merged");
  assert.equal(mergesOnMain(s.g), 2);
  assert.equal(locks.waitingText(s.db, "s2"), null);
  assert.deepEqual(lockRows(s.db), []);
});

// Mutation: `integrated` with outcome tests_red not counted → the first run merges; a later green post-merge run not
// counted → the last run never ends.
test("an `integrated` tests_red event alone makes a merge wait; a later green post-merge run of that spec ends the wait", async () => {
  const s = setup();
  const b = second(s);
  integrated(s.db, "s1", "tests_red");
  const run = waiting(b.ctx, b.spec);
  await until(() => lockWaits(s.db, "s2").length === 1, "s2 waits");
  await pause(100);
  assert.equal(mergesOnMain(s.g), 0);
  dbm.tx(s.db, () => dbm.event(s.db, { spec: "s1", kind: "post_merge", ts: 2, ok: true }));
  assert.equal((await run.promise).outcome, "merged");
});

// Mutation: the wait applied to a spec that already merged → two red specs wait for each other and neither run ends.
test("a spec whose own merge is already on main is not held back by another red merge: no two specs wait for each other", async () => {
  const s = redSetup();
  assert.equal((await integrate.run({ ...s.ctx, ...tick }, s.spec)).outcome, "tests_red");
  integrated(s.db, "s2", "tests_red"); // another spec is red too
  const again = waiting(s.ctx, s.spec); // s1's integrate runs again, as after a restart
  await until(() => again.settled, "s1's run ends");
  assert.equal(again.res.outcome, "tests_red");
  const post = s.db.prepare("SELECT detail FROM events WHERE spec='s1' AND kind='post_merge' ORDER BY seq").all().map((e) => JSON.parse(e.detail).ok);
  assert.deepEqual(post, [false, false]);
  assert.deepEqual(lockWaits(s.db, "s1"), []);
});

// A post-commit hook that writes the lock rows it sees: what is held while the revert commits.
function lockSpy(s) {
  const hooks = path.join(s.e.root, "hooks");
  const seen = path.join(s.e.root, "locks.seen");
  fs.mkdirSync(hooks);
  const code = `const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(process.argv[1],{readOnly:true});` +
    `require("node:fs").writeFileSync(process.argv[2],JSON.stringify(d.prepare("SELECT name, holder FROM locks ORDER BY name").all()))`;
  fs.writeFileSync(path.join(hooks, "post-commit"), `#!/bin/sh\nexec "${process.execPath}" -e '${code}' "${paths.dbPath("p")}" "${seen}" 2>/dev/null\n`, { mode: 0o755 });
  s.g.git("config", "core.hooksPath", hooks);
  return () => JSON.parse(fs.readFileSync(seen, "utf8"));
}

// Mutations: the revert takes no lock → it reverts under another's lock and the hook sees no row; the lock not released
// → a row is left; a `lock_wait` per attempt → two events; the lock asked for a step already done → `waiting` again.
test("the revert holds the main lock, and while another spec holds it the revert answers `waiting` and changes nothing", async () => {
  const s = redSetup();
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "tests_red");
  const merge = s.g.git("rev-parse", "HEAD").trim();
  const held = lockSpy(s);
  locks.take(s.db, locks.MAIN, "other", 1);
  for (let i = 0; i < 2; i++) assert.deepEqual(integrate.revert(s.ctx, s.spec), { outcome: "waiting", merge });
  assert.equal(s.g.git("rev-parse", "HEAD").trim(), merge);
  assert.equal(s.g.git("status", "--porcelain").trim(), "");
  assert.deepEqual(lockWaits(s.db, "s1"), ["waiting for the main lock (other)"]);
  assert.equal(locks.waitingText(s.db, "s1"), "waiting for the main lock (other)");
  locks.release(s.db, locks.MAIN, "other");
  assert.equal(integrate.revert(s.ctx, s.spec).outcome, "reverted");
  assert.deepEqual(held(), [{ name: "main", holder: "s1" }]);
  assert.deepEqual(lockRows(s.db), []);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM events WHERE spec='s1' AND kind='lock_taken'").get().n, 1);
  locks.take(s.db, locks.MAIN, "other", 2);
  assert.equal(integrate.revert(s.ctx, s.spec).outcome, "reverted", "a finished revert needs no lock");
});

// A red merge on main, then a commit that changes the merged file: reverting the merge conflicts.
async function conflicting() {
  const s = redSetup();
  fs.writeFileSync(path.join(s.g.dir, "other.txt"), "kept\n");
  s.g.git("add", "other.txt");
  s.g.git("commit", "-q", "-m", "other");
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "tests_red");
  fs.writeFileSync(path.join(s.g.dir, "feature.txt"), "changed since\n");
  s.g.git("commit", "-q", "-am", "later");
  return { ...s, head: s.g.git("rev-parse", "HEAD").trim(), merge: s.g.git("rev-parse", "HEAD~1").trim() };
}
const inProgress = (s) => ["REVERT_HEAD", "MERGE_HEAD", "sequencer"].filter((f) => fs.existsSync(path.join(s.g.dir, ".git", f)));
const status = (s) => s.g.git("status", "--porcelain").replace(/\n$/, "");

// Mutation: no `git revert --abort` after a failed revert → REVERT_HEAD and an unmerged feature.txt are left.
test("a conflicting revert fails and leaves no revert in progress: HEAD unmoved, status clean, lock released", async () => {
  const s = await conflicting();
  const r = integrate.revert(s.ctx, s.spec);
  assert.equal(r.outcome, "parked"); assert.equal(r.options, "approve|fail"); assert.deepEqual(r.recommendation, policy.SITE_RECS.revert_blocked);
  assert.match(r.question, /^revert of s1's merge [0-9a-f]{12} not done: git revert failed: /);
  assert.deepEqual(inProgress(s), []);
  assert.equal(status(s), "");
  assert.equal(s.g.git("rev-parse", "HEAD").trim(), s.head);
  assert.deepEqual(lockRows(s.db), []);
  assert.equal(s.db.prepare("SELECT state FROM steps WHERE key=?").get(`revert:${s.merge}`).state, "failed");
});

// Mutation: the abort only around `git revert`, not the commit → the staged revert and REVERT_HEAD are left.
test("a revert whose commit fails is aborted too", async () => {
  const s = redSetup();
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "tests_red");
  const hooks = path.join(s.e.root, "hooks");
  fs.mkdirSync(hooks);
  fs.writeFileSync(path.join(hooks, "pre-commit"), "#!/bin/sh\necho refused >&2\nexit 1\n", { mode: 0o755 });
  s.g.git("config", "core.hooksPath", hooks);
  const r = integrate.revert(s.ctx, s.spec);
  assert.equal(r.outcome, "parked"); assert.equal(r.options, "approve|fail"); assert.deepEqual(r.recommendation, policy.SITE_RECS.revert_blocked);
  assert.match(r.question, /not done: git commit failed: refused/);
  assert.deepEqual(inProgress(s), []);
  assert.equal(status(s), "");
});

// `git revert --abort` drops every staged change, the user's too (git 2.54). Mutation: the staged-change check removed
// → after the conflicting revert's abort other.txt is back to "kept" and nothing is staged.
test("a staged change of the user's in the main checkout: no revert is started, and the change stays staged", async () => {
  const s = await conflicting();
  fs.writeFileSync(path.join(s.g.dir, "other.txt"), "the user's\n");
  s.g.git("add", "other.txt");
  const r = integrate.revert(s.ctx, s.spec);
  assert.equal(r.outcome, "parked"); assert.equal(r.options, "approve|fail"); assert.deepEqual(r.recommendation, policy.SITE_RECS.revert_blocked);
  assert.match(r.question, /not done: the main checkout is mid-change: staged: other\.txt$/);
  assert.equal(status(s), "M  other.txt");
  assert.equal(fs.readFileSync(path.join(s.g.dir, "other.txt"), "utf8"), "the user's\n");
  assert.deepEqual(inProgress(s), []);
  assert.deepEqual(lockRows(s.db), []);
});

// The engine's own folders do not make the checkout dirty, but a revert would still take what is staged in them: a clean
// one commits it, a conflicting one's abort drops it. Mutation: the staged check left to checkoutRefusal, which skips
// those folders.
for (const [how, setup] of [
  ["clean", async () => {
    const s = redSetup();
    assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "tests_red");
    return s;
  }],
  ["conflicting", conflicting],
]) {
  test(`a file staged under docs/superpowers/metrics/: the ${how} revert is not started, and the file stays staged`, async () => {
    const s = await setup();
    const file = "docs/superpowers/metrics/runs.jsonl";
    fs.mkdirSync(path.join(s.g.dir, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(s.g.dir, file), "the user's\n");
    s.g.git("add", "-f", file);
    const head = s.g.git("rev-parse", "HEAD");
    const index = s.g.git("ls-files", "-s");
    const r = integrate.revert(s.ctx, s.spec);
    assert.equal(s.g.git("rev-parse", "HEAD"), head);
    assert.equal(s.g.git("ls-files", "-s"), index);
    assert.equal(status(s), `A  ${file}`);
    assert.equal(fs.readFileSync(path.join(s.g.dir, file), "utf8"), "the user's\n");
    assert.equal(r.outcome, "parked"); assert.equal(r.options, "approve|fail"); assert.deepEqual(r.recommendation, policy.SITE_RECS.revert_blocked);
    assert.match(r.question, /not done: the main checkout is mid-change: staged: docs\/superpowers\/metrics\/runs\.jsonl$/);
    assert.deepEqual(inProgress(s), []);
    assert.deepEqual(lockRows(s.db), []);
  });
}

// Mutation: the in-progress check removed → the failing revert's abort ends the user's own revert.
test("another revert in progress in the main checkout is left alone", async () => {
  const s = await conflicting();
  // the user's own revert of the same history's merge-less commit, stopped on a conflict
  fs.writeFileSync(path.join(s.g.dir, "feature.txt"), "changed again\n");
  s.g.git("commit", "-q", "-am", "later 2");
  const theirs = s.g.git("rev-parse", "HEAD~1").trim();
  assert.throws(() => s.g.git("revert", "--no-commit", theirs), /Command failed/);
  const before = status(s);
  const r = integrate.revert(s.ctx, s.spec);
  assert.equal(r.outcome, "parked"); assert.equal(r.options, "approve|fail"); assert.deepEqual(r.recommendation, policy.SITE_RECS.revert_blocked);
  assert.match(r.question, /not done: the main checkout is mid-change: REVERT_HEAD [0-9a-f]{12} in progress$/);
  assert.equal(fs.readFileSync(path.join(s.g.dir, ".git/REVERT_HEAD"), "utf8").trim(), theirs);
  assert.equal(status(s), before);
});

// The engine was killed between `git revert --no-commit` and the commit: its step row is at intent. Mutations: an
// intent row not counted (`own` always false), or the in-progress or staged check applied to its own revert → it throws
// instead of finishing.
test("the engine's own half-done revert (killed before the commit) is finished", async () => {
  const s = redSetup();
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "tests_red");
  const merge = s.g.git("rev-parse", "HEAD").trim();
  steps.begin(s.db, { key: `revert:${merge}`, spec: "s1", kind: "revert", facts: { merge } }, { now: 1 });
  s.g.git("revert", "-m", "1", "--no-commit", merge);
  const r = integrate.revert(s.ctx, s.spec);
  assert.equal(r.outcome, "reverted");
  assert.equal(s.g.git("rev-parse", "HEAD~1").trim(), merge);
  assert.equal(status(s), "");
  assert.deepEqual(inProgress(s), []);
});

// Mutation: no branch check before the revert → the revert commit lands on `other`.
test("a revert while the main checkout is on another branch parks and starts nothing", async () => {
  const s = redSetup();
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "tests_red");
  s.g.git("checkout", "-q", "-b", "other");
  const before = userState(s);
  const r = integrate.revert(s.ctx, s.spec);
  assert.match(r.question, /not done: the main checkout is on other, not main$/);
  assert.deepEqual(userState(s), before);
  assert.deepEqual(lockRows(s.db), []);
});

// Mutation: no MERGE_HEAD check → `git revert` refuses and the old code threw; the park must name it.
test("a user merge under way: the revert parks naming MERGE_HEAD and the merge stays", async () => {
  const s = redSetup();
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "tests_red");
  s.g.git("branch", "side"); s.g.git("checkout", "-q", "side"); s.g.git("commit", "-q", "--allow-empty", "-m", "side");
  const side = s.g.git("rev-parse", "HEAD").trim();
  s.g.git("checkout", "-q", "main"); s.g.git("merge", "-q", "--no-ff", "--no-commit", "side");
  const r = integrate.revert(s.ctx, s.spec);
  assert.match(r.question, new RegExp(`mid-change: MERGE_HEAD ${side.slice(0, 12)} in progress$`));
  assert.equal(s.g.git("rev-parse", "MERGE_HEAD").trim(), side);
});

// Mutation: no staged-tree comparison on resume → the extra file is committed into the revert.
test("the engine's own half-done revert with one more file staged by the user parks and aborts nothing", async () => {
  const s = redSetup();
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "tests_red");
  const merge = s.g.git("rev-parse", "HEAD").trim();
  steps.begin(s.db, { key: `revert:${merge}`, spec: "s1", kind: "revert", facts: { merge } }, { now: 1 });
  s.g.git("revert", "-m", "1", "--no-commit", merge);
  fs.writeFileSync(path.join(s.g.dir, "mine.txt"), "m\n"); s.g.git("add", "mine.txt");
  const before = userState(s);
  const r = integrate.revert(s.ctx, s.spec);
  assert.match(r.question, new RegExp(`not done: a revert of ${merge.slice(0, 12)} is under way with changes it did not make: `));
  assert.deepEqual(userState(s), before);
  assert.equal(s.g.git("rev-parse", "HEAD").trim(), merge);
  assert.ok(fs.existsSync(path.join(s.g.dir, ".git/REVERT_HEAD")));
});

// What the user's own revert (or cherry-pick) holds in the main checkout, byte for byte.
function userState(s) {
  const bytes = (f) => (fs.existsSync(path.join(s.g.dir, f)) ? fs.readFileSync(path.join(s.g.dir, f), "latin1") : null);
  return { head: s.g.git("rev-parse", "HEAD"), status: s.g.git("status", "--porcelain"), index: s.g.git("ls-files", "-s"),
    ...Object.fromEntries(["feature.txt", "other.txt", ".git/MERGE_HEAD", ".git/REVERT_HEAD", ".git/CHERRY_PICK_HEAD", ".git/MERGE_MSG"].map((f) => [f, bytes(f)])) };
}

// The user reverts the red merge by hand: it leaves the REVERT_HEAD the engine's own revert would. Mutations: a
// REVERT_HEAD of this merge taken as the engine's own whatever the step row says, or the row read after `run` has begun
// it → their resolution is reset; any step row taken as the engine's own (not only one at intent) → the second try,
// after the first one's `failed` row, resets it.
for (const [how, resolve] of [
  ["conflicted and half resolved", () => {}],
  ["resolved and not committed", (s) => s.g.git("add", "feature.txt")],
]) {
  test(`the user's own revert of the red merge, ${how}, survives byte for byte and the engine parks`, async () => {
    const s = await conflicting();
    assert.throws(() => s.g.git("revert", "-m", "1", s.merge), /Command failed/);
    fs.writeFileSync(path.join(s.g.dir, "feature.txt"), "the user's resolution\n");
    resolve(s);
    const before = userState(s);
    assert.equal(before[".git/REVERT_HEAD"].trim(), s.merge);
    for (let i = 0; i < 2; i++) {
      const r = integrate.revert(s.ctx, s.spec);
      assert.deepEqual(userState(s), before); // their work first: what the engine said matters less
      assert.equal(r.outcome, "parked"); assert.equal(r.options, "approve|fail"); assert.deepEqual(r.recommendation, policy.SITE_RECS.revert_blocked);
      assert.match(r.question, /not done: the main checkout is mid-change: REVERT_HEAD [0-9a-f]{12} in progress$/);
    }
    assert.equal(s.db.prepare("SELECT state FROM steps WHERE key=?").get(`revert:${s.merge}`).state, "failed");
    assert.deepEqual(lockRows(s.db), []);
  });
}

// A cherry-pick resolved to ours leaves a clean index, and `git revert` refuses over the unstaged edit without starting:
// `git revert --abort` would still end the cherry-pick (git 2.54). Mutation: the abort run after every failure.
test("a revert git refuses to start aborts nothing: the user's cherry-pick stays under way", async () => {
  const s = redSetup();
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "tests_red");
  const commit = (text, message) => {
    fs.writeFileSync(path.join(s.g.dir, "other.txt"), text);
    s.g.git("add", "other.txt");
    s.g.git("commit", "-q", "-m", message);
  };
  commit("base\n", "base");
  s.g.git("checkout", "-q", "-b", "side");
  commit("side\n", "side");
  s.g.git("checkout", "-q", "main");
  commit("main\n", "main");
  assert.throws(() => s.g.git("cherry-pick", "side"), /Command failed/);
  s.g.git("checkout", "-q", "--ours", "other.txt");
  s.g.git("add", "other.txt");
  fs.writeFileSync(path.join(s.g.dir, "feature.txt"), "the user's edit\n");
  const before = userState(s);
  assert.equal(before.status, " M feature.txt\n");
  assert.ok(before[".git/CHERRY_PICK_HEAD"]);
  const r = integrate.revert(s.ctx, s.spec);
  assert.equal(r.outcome, "parked"); assert.equal(r.options, "approve|fail"); assert.deepEqual(r.recommendation, policy.SITE_RECS.revert_blocked);
  assert.match(r.question, /not done: the main checkout is mid-change: CHERRY_PICK_HEAD [0-9a-f]{12} in progress$/);
  assert.deepEqual(userState(s), before);
});

// Mutation: no touch of its own locks while a run waits → the main lock keeps its first time and expires.
test("a holder of the main lock that waits for the suite keeps its lock fresh, so it does not expire", async () => {
  const s = redSetup();
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "tests_red"); // its next run starts at the main lock
  locks.take(s.db, locks.SUITE, "s9", 1000);
  const clock = { t: 1000 };
  const ac = new AbortController();
  const p = integrate.run({ ...s.ctx, sleep: () => pause(20), now: () => clock.t, signal: ac.signal }, s.spec);
  p.catch(() => {});
  cleanups.push(() => ac.abort());
  await until(() => lockWaits(s.db, "s1").length >= 1 && lockRows(s.db).some((r) => r.name === "main"), "s1 holds main and waits for the suite");
  clock.t = 1000 + 3000; // past the 40 minutes a lock may be old
  await until(() => locks.holderOf(s.db, locks.MAIN).taken_at === clock.t, "the main lock's age is refreshed while it waits");
  assert.deepEqual(locks.expire(s.db, 2400, clock.t).map((r) => r.name), ["suite"], "only the idle suite row is old");
  assert.equal(locks.holderOf(s.db, locks.MAIN).holder, "s1");
  ac.abort();
  await assert.rejects(p, /engine stopped/);
});

// ---- queue-fixes final wave, amended: a merge does not wait for a red spec that waits for the user ------------------
// Mutations run for these guards are listed above each test.
const RED_MAIN = { option: "approve", why: "decide that spec first; approve then tries the merge again", confidence: "medium" };
const redPark = (spec, merge) => ({ outcome: "parked", options: "approve|fail", recommendation: RED_MAIN,
  question: `main is red after ${spec}'s merge ${merge.slice(0, 12)}: decide ${spec} first` });
// s1's wait row, as core's park() writes it; `answered` closes it
const waitRow = (db, answered = null) => dbm.tx(db, () => dbm.put(db, "waits", { id: "s1@1#1", spec: "s1", step: "architect:tests_red_after_merge::j", question: "q",
  options: "approve|deny|fail", asked_at: 1, answered_at: answered && 2, answer: answered, note: null, kind: "architect_park",
  recommendation: JSON.stringify({ option: "fail", why: "w", confidence: "high" }) }));
const signalled = (db) => dbm.tx(db, () => dbm.event(db, { spec: "s1", kind: "signal", ts: 3, wait: "s1@1#1", answer: "fail" }));
const parkedSpec = (db, outcome = null) => dbm.tx(db, () => dbm.put(db, "specs", { id: "s1", state: "awaiting_you", outcome, integration: "merge", push: 0, position: 0,
  runner: "engine", created_at: 1, updated_at: 1 }));
// s1 merged and red on main, s2 ready to merge
async function redS1() {
  const s = redSetup();
  const b = second(s);
  assert.equal((await integrate.run({ ...s.ctx, ...tick }, s.spec)).outcome, "tests_red");
  fs.rmSync(path.join(s.gate, "red"));
  return { s, b, merge: s.g.git("rev-parse", "HEAD").trim() };
}

// Mutations: a parked red spec waited for like any other → the run never ends; the park without its options → the
// result differs; the park taking the lock → a lock row.
for (const [how, answered, outcome] of [["parked with an open wait", null, null], ["ended by a queue without a decision", null, "failed — awaiting you: q"],
  // a needs-you wait its worker ended: the spec stays parked until the turn is free, so a merge holding the turn must not wait
  ["parked on a wait its worker ended", "worker_busy", null]]) {
  test(`a merge parks at once when the red spec is ${how}: the question names it and its merge, and nothing is merged`, async () => {
    const { s, b, merge } = await redS1();
    parkedSpec(s.db, outcome);
    waitRow(s.db, answered);
    const run = waiting(b.ctx, b.spec);
    await until(() => run.settled, "s2's run ends");
    assert.deepEqual(run.res, redPark("s1", merge));
    assert.deepEqual(policy.SITE_RECS.red_main, RED_MAIN);
    assert.equal(mergesOnMain(s.g), 1);
    assert.deepEqual(lockRows(s.db), []);
    assert.deepEqual(lockWaits(s.db, "s2"), []);
    assert.deepEqual((await integrate.run({ ...b.ctx, ...tick }, b.spec)), redPark("s1", merge), "asked again: parked again");
  });
}

// Mutation: only the oldest red spec looked at → s2 waits for s0 and the run never ends, though s1 waits for the user.
test("of two red specs the parked one decides: the merge parks, though an older red one is still being decided", async () => {
  const s = setup();
  const b = second(s);
  for (const [spec, merge] of [["s0", "0".repeat(40)], ["s1", "abc123def456".padEnd(40, "7")]]) {
    dbm.tx(s.db, () => dbm.event(s.db, { spec, kind: "integrated", ts: 1, outcome: "tests_red", merge }));
  }
  parkedSpec(s.db);
  waitRow(s.db);
  const run = waiting(b.ctx, b.spec);
  await until(() => run.settled, "s2's run ends");
  assert.deepEqual(run.res, redPark("s1", "abc123def456"));
  assert.equal(mergesOnMain(s.g), 0);
});

// Mutations: every awaiting_you red spec read as parked → s2 parks while s1's answer is being applied; no `lock_left`
// and a parked red spec still named by waitingText → the status line says s2 waits after it parked.
test("a merge waits while the red spec's answer is being applied, and parks when that spec parks again", async () => {
  const { s, b, merge } = await redS1();
  parkedSpec(s.db); // answered `fail`: the signal is written, its revert is still to run
  waitRow(s.db, "fail");
  signalled(s.db);
  const run = waiting(b.ctx, b.spec);
  await until(() => lockWaits(s.db, "s2").length === 1, "s2 waits");
  await pause(150);
  assert.equal(run.settled, false);
  assert.equal(locks.waitingText(s.db, "s2"), "waiting for the red merge (s1) to be decided");
  dbm.tx(s.db, () => dbm.put(s.db, "waits", { id: "s1@4#2", spec: "s1", step: "core:policy", question: "q2", options: "approve|deny|fail", asked_at: 4,
    answered_at: null, answer: null, note: null, kind: "policy_change", recommendation: JSON.stringify({ option: "approve", why: "w", confidence: "low" }) }));
  await until(() => run.settled, "s2's run ends");
  assert.deepEqual(run.res, redPark("s1", merge));
  assert.equal(locks.waitingText(s.db, "s2"), null);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM events WHERE spec='s2' AND kind='lock_left'").get().n, 1);
  locks.take(s.db, locks.MAIN, "other", 1);
  assert.equal(locks.waitingText(s.db, "s2"), null);
});

// ---- engine git safety: the merge ---------------------------------------------------------------------------

const sha12 = (s) => s.slice(0, 12);
// The user's own operation under way in the main checkout, as git leaves it. -> the sha its head file names.
function userOp(s, kind) {
  const commit = (file, text, msg) => { fs.writeFileSync(path.join(s.g.dir, file), text); s.g.git("add", file); s.g.git("commit", "-q", "-m", msg); return s.g.git("rev-parse", "HEAD").trim(); };
  if (kind === "MERGE_HEAD") { // an empty side commit merged --no-commit: a clean status, a merge under way
    s.g.git("branch", "side"); s.g.git("checkout", "-q", "side");
    s.g.git("commit", "-q", "--allow-empty", "-m", "side"); const side = s.g.git("rev-parse", "HEAD").trim();
    s.g.git("checkout", "-q", "main"); s.g.git("merge", "-q", "--no-ff", "--no-commit", "side");
    return side;
  }
  commit("other.txt", "base\n", "base");
  if (kind === "CHERRY_PICK_HEAD") {
    s.g.git("checkout", "-q", "-b", "side"); const side = commit("other.txt", "side\n", "side");
    s.g.git("checkout", "-q", "main"); commit("other.txt", "main\n", "main");
    assert.throws(() => s.g.git("cherry-pick", "side"), /Command failed/);
    return side;
  }
  const first = commit("other.txt", "one\n", "one"); // REVERT_HEAD: a revert that conflicts with a later change
  commit("other.txt", "two\n", "two");
  assert.throws(() => s.g.git("revert", "--no-edit", first), /Command failed/);
  return first;
}
// the facts a step's newest intent row stored (the row's `result` is JSON text)
const intentFacts = (s, key) => JSON.parse(JSON.parse(s.db.prepare("SELECT detail FROM events WHERE kind='step_intent' AND json_extract(detail, '$.key')=? ORDER BY seq DESC LIMIT 1").get(key).detail).rows[0].row.result);

// Mutation: drop the underWay check before the merge → the engine's merge runs; for MERGE_HEAD the old abort ends the user's merge.
for (const kind of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"]) {
  test(`a ${kind} under way before the merge: parked naming it, nothing written, the user's state byte for byte`, async () => {
    const s = setup();
    const theirs = userOp(s, kind);
    const before = userState(s);
    assert.ok(before[`.git/${kind}`]);
    const r = await integrate.run(s.ctx, s.spec);
    assert.deepEqual(r, { outcome: "parked", question: `live checkout is mid-change: ${kind} ${sha12(theirs)} in progress`, recommendation: policy.SITE_RECS.live_checkout });
    assert.deepEqual(userState(s), before);
    assert.deepEqual(s.keys(), []);
  });
}

// Mutation: `git merge --abort` after every failed merge (the code before this task) → the user's MERGE_HEAD is gone.
test("a merge the user starts after the checks: the engine's merge is refused and the user's merge is left alone", async () => {
  const s = setup();
  let side = null;
  let theirs = null;
  s.ctx.beforeMerge = () => { side = userOp(s, "MERGE_HEAD"); theirs = userState(s); };
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "parked");
  assert.equal(r.question, `merge failed: merge refused, left as found: MERGE_HEAD ${sha12(side)}: fatal: You have not concluded your merge (MERGE_HEAD exists).`);
  assert.equal(s.g.git("rev-parse", "MERGE_HEAD").trim(), side);
  assert.deepEqual(userState(s), theirs);
});

// Mutation: ownOperation always false → MERGE_HEAD and an unmerged feature.txt are left.
test("the engine's own conflicted merge is aborted, and its intent facts hold pre and sha", async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.g.dir, "feature.txt"), "main's\n");
  s.g.git("add", "feature.txt"); s.g.git("commit", "-q", "-m", "main's feature");
  const pre = s.g.git("rev-parse", "HEAD").trim();
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.outcome, "parked");
  assert.match(r.question, /^merge failed: merge conflict: /);
  assert.deepEqual(inProgress(s), []);
  assert.equal(status(s), "");
  assert.deepEqual(intentFacts(s, `merge:feat-a@${s.base}`), { branch: "feat-a", target: "main", pre, sha: s.g.git("rev-parse", "feat-a").trim() });
});

// An engine killed after `git merge` and before its commit: the intent row and the half-done merge.
function killedMerge(s, { facts = (f) => f } = {}) {
  const key = `merge:feat-a@${s.base}`;
  const pre = s.g.git("rev-parse", "HEAD").trim();
  const sha = s.g.git("rev-parse", "feat-a").trim();
  steps.begin(s.db, { key, spec: "s1", kind: "merge", facts: facts({ branch: "feat-a", target: "main", pre, sha }) }, { now: 1 });
  s.g.git("merge", "-q", "--no-ff", "--no-commit", sha);
  return { pre, sha };
}
const mergeParents = (s) => s.g.git("log", "-1", "--merges", "--format=%P", "main").trim().split(" ");

// Mutation: no own-merge abort on restart → parked `live checkout is mid-change: MERGE_HEAD … in progress`.
test("killed during its own merge: the restarted engine aborts it under the proof and merges again", async () => {
  const s = setup();
  const { pre, sha } = killedMerge(s);
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "merged");
  assert.deepEqual(mergeParents(s), [pre, sha]);
});

// main renamed a file the branch changed: the merge stages the new name, which `git diff pre sha` with rename detection
// does not list. Mutation: the diffs of the proof without --no-renames → its own merge reads as the user's and parks.
test("killed during its own merge across a rename on main: still proven its own, aborted and merged again", async () => {
  const s = setup();
  const lines = Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n");
  const write = (dir, file, text) => fs.writeFileSync(path.join(dir, file), text);
  write(s.g.dir, "old.txt", `${lines}\n`);
  s.g.git("add", "old.txt"); s.g.git("commit", "-q", "-m", "old");
  cp.execFileSync("git", ["-C", s.wt, "merge", "-q", "--no-edit", "main"], { stdio: "ignore" });
  write(s.wt, "old.txt", `${lines}\nbranch\n`);
  cp.execFileSync("git", ["-C", s.wt, "commit", "-q", "-am", "change old"]);
  s.g.git("mv", "old.txt", "new.txt"); s.g.git("commit", "-q", "-m", "rename");
  const { pre, sha } = killedMerge(s);
  assert.equal((await integrate.run(s.ctx, s.spec)).outcome, "merged");
  assert.deepEqual(mergeParents(s), [pre, sha]);
});

// Mutation: no staged-path check in ownOperation → the merge is aborted and redone, outcome merged.
// Mutation: a row whose facts lack pre taken as own → merged.
for (const [how, arrange, facts] of [
  ["one more path staged by the user", (s) => { fs.writeFileSync(path.join(s.g.dir, "mine.txt"), "m\n"); s.g.git("add", "mine.txt"); }, (f) => f],
  ["an intent row with no recorded pre", () => {}, ({ pre, ...f }) => f],
]) {
  test(`killed during its own merge, ${how}: parked naming MERGE_HEAD, nothing aborted`, async () => {
    const s = setup();
    const { sha } = killedMerge(s, { facts });
    arrange(s);
    const before = userState(s);
    const r = await integrate.run(s.ctx, s.spec);
    assert.equal(r.question, `live checkout is mid-change: MERGE_HEAD ${sha12(sha)} in progress`);
    assert.deepEqual(userState(s), before);
  });
}

// An engine killed after its merge conflicted and before its abort: main changed the branch's file too.
function killedConflict(s, { style = null } = {}) {
  if (style) s.g.git("config", "merge.conflictStyle", style);
  fs.writeFileSync(path.join(s.g.dir, "feature.txt"), "main's\n");
  s.g.git("add", "feature.txt"); s.g.git("commit", "-q", "-m", "main's feature");
  const key = `merge:feat-a@${s.base}`;
  const pre = s.g.git("rev-parse", "HEAD").trim();
  const sha = s.g.git("rev-parse", "feat-a").trim();
  steps.begin(s.db, { key, spec: "s1", kind: "merge", facts: { branch: "feat-a", target: "main", pre, sha } }, { now: 1 });
  assert.throws(() => s.g.git("merge", "--no-ff", "-m", "m", sha), /Command failed/);
  return { pre, sha };
}

// Mutation: the expected merge computed with other labels than git merge's (`pre` for `HEAD`) → the untouched markers
// read as the user's and the spec parks on MERGE_HEAD.
for (const style of [null, "diff3"]) {
  test(`killed during its own conflicted merge, untouched (${style || "default"} markers): aborted and merged again, which conflicts`, async () => {
    const s = setup();
    killedConflict(s, { style });
    const r = await integrate.run(s.ctx, s.spec);
    assert.match(r.question, /^merge failed: merge conflict: /);
    assert.deepEqual(inProgress(s), []);
    assert.equal(status(s), "");
  });
}

// main deleted the file the branch changed: unmerged, with no markers. Mutation: conflicted paths expected at stage 0.
test("killed during its own modify/delete conflict, untouched: aborted and merged again", async () => {
  const s = setup();
  const write = (dir, file, text) => fs.writeFileSync(path.join(dir, file), text);
  write(s.g.dir, "old.txt", "base\n");
  s.g.git("add", "old.txt"); s.g.git("commit", "-q", "-m", "old");
  cp.execFileSync("git", ["-C", s.wt, "merge", "-q", "--no-edit", "main"], { stdio: "ignore" });
  write(s.wt, "old.txt", "branch\n");
  cp.execFileSync("git", ["-C", s.wt, "commit", "-q", "-am", "change old"]);
  s.g.git("rm", "-q", "old.txt"); s.g.git("commit", "-q", "-m", "delete old");
  const key = `merge:feat-a@${s.base}`;
  const pre = s.g.git("rev-parse", "HEAD").trim();
  const sha = s.g.git("rev-parse", "feat-a").trim();
  steps.begin(s.db, { key, spec: "s1", kind: "merge", facts: { branch: "feat-a", target: "main", pre, sha } }, { now: 1 });
  assert.throws(() => s.g.git("merge", "--no-ff", "-m", "m", sha), /Command failed/);
  const r = await integrate.run(s.ctx, s.spec);
  assert.match(r.question, /^merge failed: merge conflict: /);
  assert.deepEqual(inProgress(s), []);
  assert.equal(status(s), "");
});

// The user's work on a file inside the engine's half-done merge: every staged path is still one of the merge's.
// Mutation: restart abort on the staged path names alone → `git merge --abort` throws the work away.
const edit = (s) => fs.writeFileSync(path.join(s.g.dir, "feature.txt"), "the user's resolution\n");
const editAndAdd = (s) => { edit(s); s.g.git("add", "feature.txt"); };
for (const [how, kill, work] of [
  ["a conflict the user resolved and did not stage", killedConflict, edit],
  ["a conflict the user resolved and staged", killedConflict, editAndAdd],
  ["a conflict the user staged as it was, markers and all", killedConflict, (s) => s.g.git("add", "feature.txt")],
  ["a merged file the user edited and did not stage", killedMerge, edit],
  ["a merged file the user edited and staged", killedMerge, editAndAdd],
  ["a merged file the user staged and then put back in the work tree", killedMerge, (s) => {
    const merged = fs.readFileSync(path.join(s.g.dir, "feature.txt"));
    editAndAdd(s);
    fs.writeFileSync(path.join(s.g.dir, "feature.txt"), merged);
  }],
  ["a merged file the user deleted", killedMerge, (s) => fs.unlinkSync(path.join(s.g.dir, "feature.txt"))],
]) {
  test(`killed during its own merge, ${how}: parked naming MERGE_HEAD, the work kept`, async () => {
    const s = setup();
    const { sha } = kill(s);
    work(s);
    const before = userState(s);
    const r = await integrate.run(s.ctx, s.spec);
    assert.equal(r.outcome, "parked");
    assert.equal(r.question, `live checkout is mid-change: MERGE_HEAD ${sha12(sha)} in progress`);
    assert.deepEqual(userState(s), before);
  });
}

// The branch deleted a file, and the user has written one at that path since: untracked, so the proofs pass it and git's
// own refusal to abort over it keeps it.
test("killed during its own merge, a file written where the merge deleted one: parked naming MERGE_HEAD, the file kept", async () => {
  const s = setup();
  const file = path.join(s.g.dir, "gone.txt");
  fs.writeFileSync(file, "base\n");
  s.g.git("add", "gone.txt"); s.g.git("commit", "-q", "-m", "gone");
  cp.execFileSync("git", ["-C", s.wt, "merge", "-q", "--no-edit", "main"], { stdio: "ignore" });
  cp.execFileSync("git", ["-C", s.wt, "rm", "-q", "gone.txt"]);
  cp.execFileSync("git", ["-C", s.wt, "commit", "-q", "-m", "delete it"]);
  const { sha } = killedMerge(s);
  fs.writeFileSync(file, "the user's new file\n");
  const before = userState(s);
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.question, `live checkout is mid-change: MERGE_HEAD ${sha12(sha)} in progress`);
  assert.deepEqual(userState(s), before);
  assert.equal(fs.readFileSync(file, "utf8"), "the user's new file\n");
});

// Same, with the user's file gitignored: git's abort overwrites an ignored file, so the proof must see it.
test("killed during its own merge, a gitignored file written where the merge deleted one: parked naming MERGE_HEAD, the file kept", async () => {
  const s = setup();
  const file = path.join(s.g.dir, "gone.txt");
  fs.writeFileSync(file, "base\n");
  s.g.git("add", "gone.txt"); s.g.git("commit", "-q", "-m", "gone");
  cp.execFileSync("git", ["-C", s.wt, "merge", "-q", "--no-edit", "main"], { stdio: "ignore" });
  cp.execFileSync("git", ["-C", s.wt, "rm", "-q", "gone.txt"]);
  cp.execFileSync("git", ["-C", s.wt, "commit", "-q", "-m", "delete it"]);
  const { sha } = killedMerge(s);
  fs.appendFileSync(path.join(s.g.dir, ".git", "info", "exclude"), "gone.txt\n");
  fs.writeFileSync(file, "mine\n");
  const before = userState(s);
  const r = await integrate.run(s.ctx, s.spec);
  assert.equal(r.question, `live checkout is mid-change: MERGE_HEAD ${sha12(sha)} in progress`);
  assert.deepEqual(userState(s), before);
  assert.equal(fs.readFileSync(file, "utf8"), "mine\n");
});
