"use strict";
process.env.TC_DESK = "0";
// A task with `leadOnly: true` in its json:metadata is the lead's: no job, one skip event, and after an integration that
// is not a failure one `[Engine] lead tasks:` line and a list in the queue report.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const queue = require("../lib/engine/queue");
const dbm = require("../lib/engine/db");
const qr = require("../lib/engine/queue_report");
const integrate = require("../lib/engine/integrate");

const SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 3 }, { status: "ready", at: 5 }, { tokens: 10 }];
const DONE = worker(report({ status: "done", commits: ["abc1234"], concerns: [] }));
const PASS = worker(report({ verdict: "pass", findings: [] }));
// implement2 and implement4 have no script: a job started for a lead-only task would never end
const SCRIPT = { implement1: DONE, review1: PASS, implement3: DONE, review3: PASS, final_review: PASS };
const task = (subject, meta = {}) => ({ subject,
  description: `Do ${subject}.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"], ...meta })}\n\`\`\`` });
const MIXED = [task("Task 1: first"), task("Task 2: restart the live engine", { leadOnly: true }),
  task("Task 3: third"), task("Task 4: smoke test after merge", { leadOnly: true, userGate: true })];
const LINE = `[Engine] lead tasks: ${SPEC}: Task 2, Task 4`;

function mk(t, o = {}) {
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "elead-"));
  const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true }); fs.writeFileSync(path.join(wt, rel), text); };
  w(`${PLAN}.tasks.json`, JSON.stringify({ tasks: o.tasks || MIXED }));
  w(SPEC, "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\n", { mode: 0o755 });
  const clock = { t: Date.UTC(2026, 0, 1, 20, 0, 0) / 1000 };
  const boot = () => core.start({
    project: "demo", repo: wt, backend: fake.createBackend({ script: o.script || SCRIPT, now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
    integrate: async () => ({ outcome: o.outcome || "merged abc1234" }), revert: async () => {}, finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
  });
  const h = {
    wt, clock, eng: boot(),
    reboot: async () => { h.eng.stop(); h.eng = boot(); await h.eng.resume(); },
    async step(n = 1) { for (let i = 0; i < n; i++) { clock.t += 5; await queue.step(h.eng, "demo"); } },
    async finished() {
      queue.enqueue(h.eng.db, SPEC, { runner: "engine", integration: "keep", push: 0, batch: "b1", worktree: wt, branch: "spec-demo", plan: PLAN }, clock.t);
      for (let i = 0; i < 400; i++) {
        await h.step();
        if ((h.spec() || {}).state === "done") { await h.step(2); return; }
      }
      assert.fail(`spec not done; events: ${h.events().map((e) => e.kind).join(" ")}`);
    },
    events: () => h.eng.db.prepare("SELECT * FROM events ORDER BY seq").all().map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    of: (kind) => h.events().filter((e) => e.kind === kind),
    spec: () => h.eng.db.prepare("SELECT * FROM specs WHERE id=?").get(SPEC),
    jobs: (kind) => h.eng.db.prepare("SELECT * FROM jobs WHERE kind=? ORDER BY rowid").all(kind),
    leadLines: () => {
      const f = path.join(env.engineDir, "demo.lead.jsonl");
      return (fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean) : []).map((l) => JSON.parse(l).text)
        .filter((x) => x.startsWith("[Engine] lead tasks:"));
    },
    report: () => qr.render({ db: h.eng.db, project: "demo", outputs: {}, now: () => clock.t }),
  };
  t.after(() => { h.eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return h;
}

test("a lead-only task, in the middle or at the end, starts no job; the others run in order; one skip event each", async (t) => {
  const h = mk(t);
  await h.finished();
  assert.deepEqual(h.jobs("implement").map((j) => j.task), [1, 3]);
  assert.deepEqual(h.jobs("review").map((j) => j.task), [1, 3]);
  assert.deepEqual(h.of("lead_task_skipped").map((e) => e.detail.task), [2, 4]);
  assert.equal(h.of("awaiting_you").length, 0, "a lead-only user gate parks nothing");
  assert.equal(h.spec().outcome, "merged abc1234");
});
// mutation: newModel keeps lead-only tasks (drop the `continue`) -> a job for task 2 starts and the spec never ends

test("the final reviewer is told which tasks are the lead's", async (t) => {
  const h = mk(t);
  await h.finished();
  const brief = fs.readFileSync(h.jobs("final_review")[0].brief, "utf8");
  assert.ok(brief.includes("## Left to the lead\n\nTask 2, Task 4 are lead-only"), brief);
});
// mutation: no "Left to the lead" section in briefFor

for (const outcome of ["merged abc1234", "mr https://github.com/o/r/pull/7 (auto-merge set)", "kept spec-demo"]) {
  test(`integration "${outcome.split(" ")[0]}": exactly one lead line naming both tasks in order, also after a restart`, async (t) => {
    const h = mk(t, { outcome });
    await h.finished();
    assert.equal(h.spec().outcome, outcome);
    assert.deepEqual(h.leadLines(), [LINE]);
    await h.reboot();
    await h.step(3);
    assert.deepEqual(h.leadLines(), [LINE]);
    assert.equal(h.of("lead_tasks").length, 1);
  });
}
// mutations: no `lead_tasks` entry in lead.js TEXT -> no line; lead.js tail() returns seq 0 -> two lines after the restart

test("a failed spec sends no lead line and the report lists no lead task", async (t) => {
  const h = mk(t, { outcome: "failed — push refused" });
  await h.finished();
  assert.equal(h.spec().outcome, "failed — push refused");
  assert.equal(h.of("lead_task_skipped").length, 2);
  assert.equal(h.of("lead_tasks").length, 0);
  assert.deepEqual(h.leadLines(), []);
  assert.ok(!h.report().includes("Lead tasks to run"));
});
// mutation: emit lead_tasks without the isFailure test

test("no lead-only task, or leadOnly false: both tasks run, no skip event, no line, no list", async (t) => {
  const h = mk(t, { tasks: [task("Task 1: first"), task("Task 2: second", { leadOnly: false })],
    script: { implement1: DONE, review1: PASS, implement2: DONE, review2: PASS, final_review: PASS } });
  await h.finished();
  assert.deepEqual(h.jobs("implement").map((j) => j.task), [1, 2]);
  assert.equal(h.of("lead_task_skipped").length, 0);
  assert.deepEqual(h.leadLines(), []);
  assert.ok(!h.report().includes("Lead tasks to run"));
  assert.ok(!fs.readFileSync(h.jobs("final_review")[0].brief, "utf8").includes("## Left to the lead"));
});
// mutation: compile marks a task lead-only when the key is present (`"leadOnly" in meta`) -> task 2 gets no job

test("the queue report lists the lead tasks under their spec, with their subjects", async (t) => {
  const h = mk(t);
  await h.finished();
  const md = h.report();
  assert.ok(md.includes("- Lead tasks to run:\n  - Task 2: restart the live engine\n  - Task 4: smoke test after merge\n"), md);
});
// mutation: no lead_tasks block in queue_report.render

test("the project tests without an engine.json test command run no lead-only verify command", async (t) => {
  const env = tmpEnv();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "elead-t-"));
  const db = dbm.open("demo");
  t.after(() => { db.close(); env.restore(); fs.rmSync(dir, { recursive: true, force: true }); });
  const ctx = { db, repo: dir, worktree: dir, tasks: [{ n: 1, verifyCommand: "true" }, { n: 2, verifyCommand: "false", leadOnly: true }] };
  const r = await integrate.runTests(ctx, dir, { id: SPEC });
  assert.equal(r.ok, true, JSON.stringify(r));
});
// mutation: testCommands without the leadOnly filter -> `false` runs and ok is false
