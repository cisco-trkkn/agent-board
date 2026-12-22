"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const { syntheticDb, git } = require("./replay_helpers");
const { inputs, INPUT_KINDS } = require("../lib/replay/inputs");
const policy = require("../lib/engine/policy");

const PLANS = "docs/superpowers/plans";

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "replay-inputs-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return syntheticDb(dir);
}
const read = ({ db, repo }) => inputs(db, { repo });
const byId = (result) => new Map(result.specs.map((s) => [s.spec.id, s]));
function sql(file, ...statements) {
  const db = new DatabaseSync(file);
  for (const s of statements) db.exec(s);
  db.close();
}
const sha = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

test("events are the eight input kinds in seq order, detail parsed", (t) => {
  const s = scratch(t);
  sql(s.db, "UPDATE events SET detail='not json' WHERE kind='stale_result'");
  sql(s.db, "INSERT INTO specs(id, runner, plan, branch, created_at) VALUES ('spec-quiet', NULL, 'nowhere.md', 'x', 50)",
    "INSERT INTO events(ts, spec, kind, detail) VALUES (1000, 'spec-quiet', 'spec_added', '{}')");
  const result = read(s);
  assert.deepStrictEqual(INPUT_KINDS, ["spec_started", "stale_result", "job_done", "job_failed", "check_result", "architect_decision", "integrated", "signal"]);
  assert.deepStrictEqual(result.specs.map((x) => x.spec.id), ["spec-first", "spec-second"]); // created_at order
  const first = byId(result).get("spec-first");
  assert.deepStrictEqual(first.events.map((e) => e.kind),
    ["spec_started", "stale_result", "job_done", "check_result", "job_failed", "architect_decision"]);
  assert.deepStrictEqual(first.events.map((e) => e.seq), [...first.events.map((e) => e.seq)].sort((a, b) => a - b));
  assert.deepStrictEqual(first.events[1].detail, {});
  assert.deepStrictEqual(first.events[2].detail, { rows: [], task: 1, applied: true, changed: ["src/teapot.js"] });
  assert.strictEqual(first.events[2].job, "spec-first:self_apply:1:1");
  assert.deepStrictEqual(first.jobs.map((j) => j.id), ["spec-first:self_apply:1:1", "spec-first:implement:2:1", "spec-first:architect::1"]);
  assert.strictEqual(first.jobs[2].task, null);
  assert.strictEqual(first.spec.plan, `${PLANS}/first.md`);
  const used = new Set(result.specs.flatMap((x) => x.events.map((e) => e.kind)));
  assert.deepStrictEqual([...used].sort(), [...INPUT_KINDS].sort());
  assert.strictEqual(result.maxSeq, Math.max(...result.specs.flatMap((x) => x.events.map((e) => e.seq))));
  assert.strictEqual(result.maxSeq, 14);
});

test("specs come in created_at order, not id order", (t) => {
  const s = scratch(t);
  sql(s.db, "UPDATE specs SET created_at=50 WHERE id='spec-second'");
  assert.deepStrictEqual(read(s).specs.map((x) => x.spec.id), ["spec-second", "spec-first"]);
});

test("a repo that is missing or no git repository fails by name", (t) => {
  const s = scratch(t);
  for (const repo of [path.join(s.repo, "absent"), os.tmpdir()]) {
    assert.throws(() => inputs(s.db, { repo }), { message: `replay: not a git repository: ${repo}` });
  }
});

test("tasks carry patch, commit, description and gate as plan(spec) builds them", (t) => {
  const s = scratch(t);
  const raw = (name) => JSON.parse(fs.readFileSync(path.join(s.repo, PLANS, `${name}.md.tasks.json`), "utf8")).tasks;
  const descriptions = raw("first").map((x) => x.description);
  const result = byId(read(s));
  const patch = '--- a/src/teapot.js\n+++ b/src/teapot.js\n@@ -1 +1 @@\n-module.exports = "cold";\n+module.exports = "warm";\n';
  assert.deepStrictEqual(result.get("spec-first").tasks, [
    { n: 1, subject: "pour the tea", tier: "mechanical", files: ["src/teapot.js"], verifyCommand: "node --test pour.test.js",
      patch, commit: "fix(teapot): warm the pot", description: descriptions[0], gate: false },
    { n: 2, subject: "taste it", tier: "standard", files: ["src/taste.js", "test/taste.test.js"], verifyCommand: "node --test taste.test.js",
      patch: null, commit: "feat(teapot): taste the tea", description: descriptions[1], gate: true },
    { n: 3, subject: "buy more leaves", tier: "frontier", files: [], verifyCommand: "true", leadOnly: true,
      patch: null, commit: "chore: task 3", description: descriptions[2], gate: false },
  ]);
  const second = result.get("spec-second").tasks;
  assert.strictEqual(second.length, 1);
  assert.strictEqual(second[0].review, "skip");
  assert.strictEqual(second[0].commit, "chore: task 1");
});

test("a plan text missing at the ref leaves patch null", (t) => {
  const s = scratch(t);
  git(s.repo, "rm", "-q", `${PLANS}/first.md`);
  git(s.repo, "commit", "-q", "-m", "drop the plan text");
  git(s.repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  const first = byId(read(s)).get("spec-first");
  assert.strictEqual(first.ref, "origin/main");
  assert.deepStrictEqual(first.tasks.map((x) => [x.patch, x.commit]), [[null, "chore: task 1"], [null, "chore: task 2"], [null, "chore: task 3"]]);
});

test("the plan is taken from origin/main, then the branch, then origin/<branch>, then any ref", async (t) => {
  await t.test("origin/main wins over the branch", (t) => {
    const s = scratch(t);
    git(s.repo, "checkout", "-q", "-b", "work/first");
    const file = path.join(s.repo, PLANS, "first.md.tasks.json");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replaceAll("pour the tea", "spill the tea"));
    git(s.repo, "commit", "-q", "-am", "another version");
    const first = byId(read(s)).get("spec-first");
    assert.strictEqual(first.ref, "origin/main");
    assert.strictEqual(first.tasks[0].subject, "pour the tea");
  });
  await t.test("the branch", (t) => {
    assert.strictEqual(byId(read(scratch(t))).get("spec-second").ref, "work/second");
  });
  await t.test("origin/<branch>", (t) => {
    const s = scratch(t);
    git(s.repo, "update-ref", "refs/remotes/origin/work/second", "work/second");
    git(s.repo, "branch", "-q", "-D", "work/second");
    assert.strictEqual(byId(read(s)).get("spec-second").ref, "origin/work/second");
  });
  await t.test("the newest commit on any ref that has the file", (t) => {
    const s = scratch(t);
    const commit = git(s.repo, "rev-parse", "work/second");
    git(s.repo, "checkout", "-q", "-b", "later", commit);
    git(s.repo, "rm", "-q", `${PLANS}/second.md.tasks.json`); // the newest commit touching the file no longer has it
    git(s.repo, "commit", "-q", "-m", "drop the tasks");
    git(s.repo, "checkout", "-q", "main");
    git(s.repo, "branch", "-q", "-D", "work/second");
    const second = byId(read(s)).get("spec-second");
    assert.strictEqual(second.ref, commit);
    assert.strictEqual(second.tasks[0].subject, "describe the kettle");
  });
});

test("a spec with no plan fails by name", (t) => {
  const s = scratch(t);
  git(s.repo, "branch", "-q", "-D", "work/second");
  assert.throws(() => read(s), { message: `replay: no plan for spec spec-second (${PLANS}/second.md)` });
});

test("a plan that does not compile fails by name", (t) => {
  const s = scratch(t);
  git(s.repo, "checkout", "-q", "work/second");
  fs.writeFileSync(path.join(s.repo, PLANS, "second.md.tasks.json"), '{"tasks":[{"subject":"no verify","description":""}]}');
  git(s.repo, "commit", "-q", "-am", "break the plan");
  git(s.repo, "checkout", "-q", "main");
  assert.throws(() => read(s), { message: `replay: no plan for spec spec-second (${PLANS}/second.md)` });
});

test("the retry table is the recorded rows, or the defaults and says so", (t) => {
  const result = byId(read(scratch(t)));
  const first = result.get("spec-first");
  assert.strictEqual(first.retrySource, "recorded");
  assert.deepStrictEqual(first.retry, {
    bounce: { max_attempts: 4, backoff_s: [0], timeout_min: null, no_retry_on: [], on_exhausted: "architect" },
    review: { max_attempts: 3, backoff_s: [15], timeout_min: 20, no_retry_on: ["usage_limit"], on_exhausted: "park" },
  });
  const second = result.get("spec-second");
  assert.strictEqual(second.retrySource, "default");
  assert.deepStrictEqual(Object.keys(second.retry), Object.keys(policy.DEFAULT_RETRY));
  for (const k of Object.keys(policy.DEFAULT_RETRY)) assert.deepStrictEqual(second.retry[k], policy.retryFor({}, k));
});

test("a lead-run spec is left out", (t) => {
  const s = scratch(t);
  assert.ok(!byId(read(s)).has("spec-lead"));
  sql(s.db, "UPDATE specs SET runner=NULL WHERE id='spec-lead'");
  assert.ok(byId(read(s)).has("spec-lead")); // it has input events: only its runner kept it out
});

test("the database is not written", (t) => {
  const s = scratch(t);
  const before = sha(s.db);
  read(s);
  assert.strictEqual(sha(s.db), before);
  assert.deepStrictEqual(fs.readdirSync(path.dirname(s.db)).sort(), ["engine.sqlite", "repo"]);
});
