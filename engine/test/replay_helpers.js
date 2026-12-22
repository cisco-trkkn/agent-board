"use strict";
// Helpers of the replay tests. syntheticDb(dir) makes, under `dir`, a git repo with plans and a database with the
// engine's schema. All of its text is invented: nothing here comes from a recorded run.
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const { SCHEMA, putRaw, event } = require("../lib/engine/db");

const PLANS = "docs/superpowers/plans";

function git(repo, ...args) {
  const r = cp.spawnSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid",
    "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

const task = (subject, meta, extra = "") => ({ subject, status: "pending",
  description: `Invented work: ${subject}.\n${extra}\n\`\`\`json:metadata\n${JSON.stringify(meta)}\n\`\`\`\n` });

function writePlan(repo, name, md, tasks) {
  fs.mkdirSync(path.join(repo, PLANS), { recursive: true });
  fs.writeFileSync(path.join(repo, PLANS, `${name}.md`), md);
  fs.writeFileSync(path.join(repo, PLANS, `${name}.md.tasks.json`), JSON.stringify({ tasks }, null, 2));
  git(repo, "add", PLANS);
  git(repo, "commit", "-q", "-m", `docs(plan): ${name}`);
}

const FIRST_MD = `# Teapot plan

### Task 1: pour the tea

**Patch:**

\`\`\`diff
--- a/src/teapot.js
+++ b/src/teapot.js
@@ -1 +1 @@
-module.exports = "cold";
+module.exports = "warm";
\`\`\`

\`\`\`bash
git commit -m "fix(teapot): warm the pot"
\`\`\`

### Task 2: taste it

Commit as \`feat(teapot): taste the tea\`.

### Task 3: buy more leaves
`;

const FIRST_TASKS = [
  task("pour the tea", { modelTier: "mechanical", files: ["src/teapot.js"], verifyCommand: "node --test pour.test.js" }),
  task("taste it", { modelTier: "standard", files: ["src/taste.js", "test/taste.test.js"], verifyCommand: "node --test taste.test.js", userGate: true }),
  task("buy more leaves", { modelTier: "frontier", files: [], verifyCommand: "true", leadOnly: true }),
];

const SECOND_MD = `# Kettle plan

### Task 1: describe the kettle
`;

const SECOND_TASKS = [
  task("describe the kettle", { modelTier: "mechanical", files: ["docs/kettle.md"], verifyCommand: "test -f docs/kettle.md", review: "skip" }),
];

function makeRepo(repo) {
  fs.mkdirSync(path.join(repo, "src"), { recursive: true });
  cp.spawnSync("git", ["init", "-q", "-b", "main", repo]);
  fs.writeFileSync(path.join(repo, "src", "teapot.js"), 'module.exports = "cold";\n');
  git(repo, "add", "src");
  writePlan(repo, "first", FIRST_MD, FIRST_TASKS);
  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(repo, "checkout", "-q", "-b", "work/second");
  writePlan(repo, "second", SECOND_MD, SECOND_TASKS);
  git(repo, "checkout", "-q", "main");
}

// The rows spec_started carries (core.js emit): the spec's row, and the retry table as stored.
const retryEntry = (kind, max_attempts, backoff, timeout_min, noRetryOn, on_exhausted) => ({ table: "retry_policies",
  row: { kind, max_attempts, backoff_s: JSON.stringify(backoff), timeout_min, no_retry_on: JSON.stringify(noRetryOn), on_exhausted } });

function makeDb(file) {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  const spec = (id, position, runner, created_at, plan, branch) => {
    const row = { id, position, runner, integration: "pr", state: "done", branch, plan: `${PLANS}/${plan}.md`, created_at, updated_at: created_at };
    putRaw(db, "specs", row);
    return row;
  };
  // inserted newest first: the order of the result comes from created_at
  const lead = spec("spec-lead", 3, "lead", 300, "first", "work/lead");
  const second = spec("spec-second", 2, null, 200, "second", "work/second");
  const first = spec("spec-first", 1, "engine", 100, "first", "work/first");
  // inserted out of id order: jobs come by rowid
  const job = (id, specId, kind, taskN, tier) => putRaw(db, "jobs", { id, spec: specId, kind, task: taskN, tier, state: "done", attempt: 1 });
  job("spec-first:self_apply:1:1", "spec-first", "self_apply", 1, "mechanical");
  job("spec-first:implement:2:1", "spec-first", "implement", 2, "standard");
  job("spec-first:architect::1", "spec-first", "architect", null, "frontier");
  job("spec-second:implement:1:1", "spec-second", "implement", 1, "mechanical");
  job("spec-lead:implement:1:1", "spec-lead", "implement", 1, "mechanical");

  const add = (specId, kind, fields = {}, jobId = null, rows = []) => event(db, { spec: specId, job: jobId, kind, rows, ts: 1000, ...fields });
  add("spec-first", "spec_added", { queued: true });
  add("spec-lead", "spec_started", { text: "spec-lead" }, null, [{ table: "specs", row: lead }]);
  add("spec-first", "spec_started", { text: "spec-first" }, null, [{ table: "specs", row: first },
    retryEntry("bounce", 4, [0], null, [], "architect"), retryEntry("review", 3, [15], 20, ["usage_limit"], "park")]);
  add("spec-second", "spec_started", { text: "spec-second" }, null, [{ table: "specs", row: second }]);
  add("spec-first", "stale_result", { stale: false });
  add("spec-first", "dispatched", { window: "w-demo" }, "spec-first:self_apply:1:1");
  add("spec-first", "job_done", { task: 1, applied: true, changed: ["src/teapot.js"] }, "spec-first:self_apply:1:1");
  add("spec-first", "check_result", { task: 2, ok: false, text: "one cup is empty" });
  add("spec-lead", "job_done", { task: 1, status: { status: "done" } }, "spec-lead:implement:1:1");
  add("spec-first", "job_failed", { task: 2, reason: "timeout" }, "spec-first:implement:2:1");
  add("spec-second", "job_done", { task: 1, status: { status: "done", commits: [], concerns: [] } }, "spec-second:implement:1:1");
  add("spec-second", "integrated", { outcome: "tests_red_before", command: "node --test", rc: 1 });
  add("spec-second", "signal", { step: "integrate", answer: "approve", note: null });
  // the spec created first has the last event: maxSeq is over all specs, not the last one listed
  add("spec-first", "architect_decision", { case: "failed_twice", decision: "park", ruling: "ask about the cups", task: 2,
    cost_if_wrong: null }, "spec-first:implement:2:1");
  db.close();
}

function syntheticDb(dir) {
  const repo = path.join(dir, "repo");
  const file = path.join(dir, "engine.sqlite");
  makeRepo(repo);
  makeDb(file);
  return { db: file, repo };
}

// The committed fixture, or the file ENGINE_REPLAY_FIXTURE names.
const FIXTURE = process.env.ENGINE_REPLAY_FIXTURE || path.join(__dirname, "fixtures", "decide_replay.json");

// Every decision of `specInputs`, rebuilt or read from a fixture: event i with the events 0 to i, as core.js
// stateFor gives them. `spec` is the spec's position; `stored` the fixture's commands, else undefined.
function* decisions(specInputs) {
  for (const [spec, input] of specInputs.entries()) {
    for (const [i, event] of input.events.entries()) {
      const state = { spec: input.spec, tasks: input.tasks, jobs: input.jobs, events: input.events.slice(0, i + 1), retry: input.retry };
      yield { spec, seq: event.seq, state, event, stored: input.commands && input.commands[i] };
    }
  }
}

module.exports = { syntheticDb, git, FIXTURE, decisions };
