"use strict";
// S2 Task 17 (spec acceptance 1-4): one scratch spec through the engine with all four S2 paths: task 1 self-applies and
// skips its review, task 2's patch no longer applies (fallback to an implement job, reviewed), task 3 is flagged and
// stays inside its declared files (review skipped), task 4 is flagged and also changes engine/lib/x.js (review forced).
// In-process, fake backend, a real repository; the scripted workers of tasks 2, 3 and 4 make real commits.
const test = require("node:test");
const { before, after } = test;
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv, gitRepo } = require("./engine_helpers");

for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "TC_SESSION"]) delete process.env[k];

const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const policy = require("../lib/engine/policy");
const cli = require("../lib/engine/cli");
const paths = require("../lib/engine/paths");

const PROJECT = "s2e2e";
const SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const PASS = report({ verdict: "pass", findings: [] });
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }, { tokens: 100 }];

// what each scripted implement worker commits, one commit per inner list
const WORK = {
  2: [["f2.txt"]],
  3: [["engine/test/t3.test.js", "docs/y.md"]],
  4: [["engine/lib/x.js"], ["engine/test/t4.test.js", "docs/z.md"]],
};

function mk(t) {
  const env = tmpEnv();
  const repo = gitRepo();
  const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(repo.dir, rel)), { recursive: true }); fs.writeFileSync(path.join(repo.dir, rel), text); };
  w(".gitignore", ".superpowers/\n");
  w("f2.txt", "one\n\ntwo\nthree\n");
  repo.git("add", "-A");
  repo.git("commit", "-q", "-m", "files");
  // task 1's patch: a new docs/x.md, as real git diff output
  w("docs/x.md", "new\n");
  repo.git("add", "-N", "docs/x.md");
  const patch1 = repo.git("diff");
  repo.git("reset", "-q");
  fs.rmSync(path.join(repo.dir, "docs/x.md"));
  // task 2's patch is made against f2.txt, which then changes: it no longer applies
  w("f2.txt", "one\n\ntwo\nTHREE\n");
  const patch2 = repo.git("diff");
  repo.git("checkout", "--", "f2.txt");
  w("f2.txt", "one\n\ntwo\nother\n");
  const defs = [
    { tier: "mechanical", files: ["docs/x.md"], flag: true, patch: patch1 },
    { tier: "mechanical", files: ["f2.txt"], flag: false, patch: patch2 },
    { tier: "standard", files: ["engine/test/t3.test.js", "docs/y.md"], flag: true },
    { tier: "standard", files: ["engine/test/t4.test.js", "docs/z.md"], flag: true },
  ];
  const planText = ["# Plan", "", `**Spec:** ${SPEC}`, ""];
  defs.forEach((d, i) => {
    planText.push(`### Task ${i + 1}: T${i + 1}`, "");
    if (d.patch) planText.push("**Patch:**", "", "```diff", d.patch.replace(/\n$/, ""), "```", "");
    if (i === 0) planText.push("Commit: `git commit -m \"feat(demo): task one\"`", "");
    else if (i === 1) planText.push("Commit: `git commit -m \"feat(demo): task two\"`", "");
  });
  w(PLAN, planText.join("\n"));
  w(`${PLAN}.tasks.json`, JSON.stringify({ tasks: defs.map((d, i) => ({
    subject: `T${i + 1}`,
    description: `Do T${i + 1}.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: d.tier, files: d.files, ...(d.flag ? { review: "skip" } : {}) })}\n\`\`\``,
  })) }));
  w(SPEC, "# Demo\n\n## Decisions\n\n- D1: keep it small.\n\n## Design\n\nbody\n");
  repo.git("add", "-A");
  repo.git("commit", "-q", "-m", "spec and plan");
  const base = repo.git("rev-parse", "HEAD").trim();

  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: 1000 };
  const script = { final_review: worker(PASS) };
  for (let i = 1; i <= 4; i++) { script[`implement${i}`] = worker(DONE); script[`review${i}`] = worker(PASS); }
  const backend = fake.createBackend({ script, now: () => clock.t });
  const start = backend.start;
  const poll = backend.poll;
  const working = new Map();
  backend.start = async (job) => { if (job.kind === "implement") working.set(job.id, job); return start(job); };
  backend.poll = (...a) => {
    const evs = poll(...a);
    for (const ev of evs) {
      const job = ev.type === "report" && working.get(ev.handle.job);
      if (!job) continue;
      working.delete(job.id);
      (WORK[job.task] || []).forEach((files, k) => {
        files.forEach((f) => w(f, `${job.task}.${k}\n`));
        repo.git("add", "-A");
        repo.git("commit", "-q", "-m", `work ${job.task}.${k}`);
      });
    }
    return evs;
  };
  const eng = core.start({
    project: PROJECT, repo: repo.dir, backend, now: () => clock.t, tmuxCtl: ctl,
    integrate: async () => ({ outcome: "kept spec-demo" }), finalize: async () => {}, revert: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
  });
  t.after(() => { eng.stop(); env.restore(); repo.cleanup(); });
  const db = eng.db;
  return {
    eng, db, repo, base, clock,
    async run() {
      eng.addSpec({ id: SPEC, plan: PLAN, worktree: repo.dir, branch: "spec-demo", integration: "keep", push: 0 });
      for (let i = 0; i < 600; i++) {
        if (db.prepare("SELECT state FROM specs WHERE id=?").get(SPEC).state === "done") return;
        clock.t += 5;
        await eng.tick();
      }
      assert.fail(`not finished; events: ${db.prepare("SELECT kind FROM events ORDER BY seq").all().map((e) => e.kind).join(" ")}`);
    },
    events: (kind) => db.prepare("SELECT * FROM events ORDER BY seq").all().map((e) => ({ ...e, detail: JSON.parse(e.detail) })).filter((e) => !kind || e.kind === kind),
    jobs: (kind) => db.prepare("SELECT * FROM jobs WHERE kind=? ORDER BY rowid").all(kind),
    spec: () => db.prepare("SELECT * FROM specs WHERE id=?").get(SPEC),
  };
}

let shared;
const cleanups = [];
before(async () => { shared = mk({ after: (f) => cleanups.push(f) }); await shared.run(); });
after(() => { for (const f of cleanups) f(); });
const run = async () => shared;

test("the job rows", async (t) => {
  const h = await run(t);
  const tasks = (kind) => h.jobs(kind).map((j) => j.task);
  assert.deepEqual(tasks("self_apply"), [1, 2]);
  assert.deepEqual(tasks("implement"), [2, 3, 4]);
  assert.deepEqual(tasks("review"), [2, 4]);
  assert.equal(h.jobs("final_review").length, 1);
  assert.equal(h.jobs("implement").filter((j) => j.task === 1).length, 0, "task 1 cost no model job");
  assert.equal(h.jobs("review").filter((j) => j.task === 1).length, 0);
});

test("the events", async (t) => {
  const h = await run(t);
  assert.deepEqual(h.events("self_applied").map((e) => e.detail.task), [1]);
  assert.deepEqual(h.events("self_apply_failed").map((e) => e.detail.task), [2]);
  assert.deepEqual(h.events("review_skipped").map((e) => e.detail.task), [1, 3]);
  assert.deepEqual(h.events("task_complete").map((e) => e.detail.task).sort(), [1, 2, 3, 4]);
});

test("the briefs", async (t) => {
  const h = await run(t);
  const rules = (f) => fs.readFileSync(path.join(paths.jobRulesDir(), f), "utf8").replace(/\n+$/, "");
  const rows = [...h.jobs("implement"), ...h.jobs("review"), ...h.jobs("final_review")];
  assert.equal(rows.length, 6);
  for (const j of rows) {
    const text = fs.readFileSync(j.brief, "utf8");
    assert.ok(text.startsWith(rules(paths.JOB_RULES[j.kind])), `${j.id} starts with its rule text`);
    assert.ok(!text.includes("worker.md"), `${j.id} does not mention worker.md`);
  }
  const t2 = h.jobs("implement").find((j) => j.task === 2);
  assert.match(fs.readFileSync(t2.brief, "utf8"), /did not apply cleanly/);
});

test("the spend", async (t) => {
  const h = await run(t);
  const dispatched = h.events("dispatched").length;
  assert.equal(dispatched, 6);
  assert.equal(h.spec().spent_attempts, dispatched);
  const cap = policy.scaledBudget(4).attempts;
  const out = [];
  const rc = await cli.main(["status", SPEC, "--project", PROJECT], { out: (s) => out.push(s), err: (s) => out.push(s), cwd: h.repo.dir });
  assert.equal(rc, 0, out.join("\n"));
  const text = out.join("\n");
  assert.ok(text.includes(`attempts 6/${cap}`), text);
  assert.ok(text.includes("self-applied 1 · self-apply failed 1 · reviews skipped 2"), text);
});

test("the repository", async (t) => {
  const h = await run(t);
  const log = h.repo.git("log", "--format=%s", `${h.base}..HEAD`).split("\n").filter(Boolean).reverse();
  assert.equal(log[0], "feat(demo): task one");
  assert.equal(log.length, 5, log.join("\n")); // task 1's, task 2's patch fallback commit, task 3's, task 4's two
  const complete = h.events("task_complete");
  assert.equal(complete.length, 4);
  assert.equal(h.repo.git("status", "--porcelain"), "");
});
