"use strict";
// S2 Task 11 (spec C3, acceptance 4): the core reports a flagged task's diff in its green check, and a skipped review
// leaves `review_skipped` and `task_complete` events and their ledger lines. In-process runs on the fake backend in a
// real repository; the scripted worker makes real commits in the worktree.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv, gitRepo } = require("./engine_helpers");

for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "TC_SESSION"]) delete process.env[k];

const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const rebuild = require("../lib/engine/rebuild");
const ledger = require("../lib/engine/ledger");

const PROJECT = "rsdemo";
const SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const PASS = report({ verdict: "pass", findings: [] });
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }, { tokens: 100 }];
const scriptFor = (n) => {
  const s = { review: worker(PASS), final_review: worker(PASS) };
  for (let i = 1; i <= n; i++) { s[`implement${i}`] = worker(DONE); s[`review${i}`] = worker(PASS); }
  return s;
};

// defs[i]: {flag = true, commits: [[file,...], ...], moves: [[from, to], ...]} one commit per inner list, then one per
// move (`git mv`), made when the task's implement job ends. o.files: files of the branch before the spec starts.
function mk(t, defs, o = {}) {
  const env = tmpEnv();
  const repo = gitRepo();
  const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(repo.dir, rel)), { recursive: true }); fs.writeFileSync(path.join(repo.dir, rel), text); };
  w(".gitignore", ".superpowers/\n");
  w(PLAN, ["# Plan", "", `**Spec:** ${SPEC}`, "", ...defs.flatMap((d, i) => [`### Task ${i + 1}: T${i + 1}`, ""])].join("\n"));
  w(`${PLAN}.tasks.json`, JSON.stringify({ tasks: defs.map((d, i) => ({
    subject: `T${i + 1}`,
    description: `Do T${i + 1}.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: [`engine/test/t${i + 1}.test.js`], ...(d.flag === false ? {} : { review: "skip" }) })}\n\`\`\``,
  })) }));
  w(SPEC, "# Demo\n\n## Decisions\n\n- D1: keep it small.\n\n## Design\n\nbody\n");
  if (o.config) w("docs/superpowers/engine.json", JSON.stringify(o.config));
  (o.files || []).forEach((f) => w(f, `// ${f}\nconst a = 1;\nconst b = 2;\nmodule.exports = { a, b };\n`));
  repo.git("add", "-A");
  repo.git("commit", "-q", "-m", "spec and plan");
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: 1000 };
  const backend = fake.createBackend({ script: scriptFor(defs.length), now: () => clock.t });
  // the worker's commits land when its report is polled, after the engine recorded the job's base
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
      (defs[job.task - 1].commits || []).forEach((files, k) => {
        files.forEach((f) => w(f, `${job.task}.${k}\n`));
        repo.git("add", "-A");
        repo.git("commit", "-q", "-m", `work ${job.task}.${k}`);
      });
      (defs[job.task - 1].moves || []).forEach(([from, to], k) => {
        fs.mkdirSync(path.dirname(path.join(repo.dir, to)), { recursive: true });
        repo.git("mv", from, to);
        repo.git("commit", "-q", "-m", `move ${job.task}.${k}`);
      });
    }
    return evs;
  };
  const open = () => core.start({
    project: PROJECT, repo: repo.dir, backend, now: () => clock.t, tmuxCtl: ctl,
    integrate: async () => ({ outcome: "kept spec-demo" }), finalize: async () => {}, revert: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
  });
  const h = {
    eng: open(),
    get db() { return h.eng.db; },
    add: () => h.eng.addSpec({ id: SPEC, plan: PLAN, worktree: repo.dir, branch: "spec-demo", integration: "keep", push: 0 }),
    async restart() { h.eng.stop(); h.eng = open(); await h.eng.resume(); },
    async until(pred, max = 400) {
      for (let i = 0; i < max; i++) { if (pred()) return; clock.t += 5; await h.eng.tick(); }
      assert.fail(`not reached after ${max} ticks; events: ${h.events().map((e) => e.kind).join(" ")}`);
    },
    events: () => h.db.prepare("SELECT * FROM events ORDER BY seq").all().map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    of: (kind) => h.events().filter((e) => e.kind === kind),
    state: () => h.db.prepare("SELECT state FROM specs WHERE id=?").get(SPEC).state,
    jobs: (kind) => h.db.prepare("SELECT * FROM jobs WHERE kind=? ORDER BY rowid").all(kind),
    wait: () => inbox.openWaitFor(h.db, SPEC),
    finished: () => h.until(() => h.state() === "done"),
    head: () => repo.git("rev-parse", "HEAD").trim(),
    base: repo.git("rev-parse", "HEAD").trim(),
    lines: () => ledger.render(h.events()).split("\n"),
  };
  t.after(() => { h.eng.stop(); env.restore(); repo.cleanup(); });
  return h;
}
const TEST_AND_DOC = [["engine/test/t1.test.js", "docs/x.md"]];

test("a flagged task whose worker changed only its declared test and a doc gets no review job", async (t) => {
  const h = mk(t, [{ commits: [["engine/test/t1.test.js"], ["docs/x.md"]] }]);
  h.add();
  await h.finished();
  assert.equal(h.jobs("review").length, 0);
  assert.equal(h.jobs("final_review").length, 1);
  const green = h.of("check_result").filter((e) => e.detail.ok);
  assert.deepEqual(green.map((e) => e.detail.changed), [["docs/x.md", "engine/test/t1.test.js"]]);
});

test("a task without the flag gets no changed key", async (t) => {
  const h = mk(t, [{ flag: false, commits: TEST_AND_DOC }]);
  h.add();
  await h.finished();
  assert.equal(h.jobs("review").length, 1);
  const green = h.of("check_result").filter((e) => e.detail.ok);
  assert.equal(green.length, 1);
  assert.ok(!("changed" in green[0].detail));
});

// mutation: changed = git diff --name-only HEAD~1..HEAD -> the first commit's engine/lib/x.js is missed, no review job
test("the same task whose worker also changed engine/lib/x.js gets a review job", async (t) => {
  const h = mk(t, [{ commits: [["engine/lib/x.js"], ["engine/test/t1.test.js", "docs/x.md"]] }]);
  h.add();
  await h.finished();
  assert.equal(h.jobs("review").length, 1);
  assert.equal(h.of("review_skipped").length, 0);
  const logs = h.of("log").filter((e) => /engine\/lib\/x\.js/.test(e.detail.text || ""));
  assert.equal(logs.length, 1);
  assert.equal(logs[0].detail.log_kind, "review_forced");
});

// git's rename detection lists a moved file by its new name alone: a code file that left the branch would pass as a doc
// mutation: changed = git diff --name-only <base>..HEAD (renames detected) -> changed is ["docs/x.md"], no review job
test("a flagged task whose worker moved a code file under docs/ still gets a review job", async (t) => {
  const h = mk(t, [{ moves: [["engine/lib/x.js", "docs/x.md"]] }], { files: ["engine/lib/x.js"] });
  h.add();
  await h.finished();
  const green = h.of("check_result").filter((e) => e.detail.ok);
  assert.deepEqual(green.map((e) => e.detail.changed), [["docs/x.md", "engine/lib/x.js"]]);
  assert.equal(h.jobs("review").length, 1);
  assert.equal(h.of("review_skipped").length, 0);
  const forced = h.of("log").filter((e) => e.detail.log_kind === "review_forced");
  assert.equal(forced.length, 1);
  assert.match(forced[0].detail.text, /engine\/lib\/x\.js/);
});

test("a skipped review's events", async (t) => {
  const h = mk(t, [{ commits: TEST_AND_DOC }]);
  h.add();
  await h.until(() => h.of("check_result").length === 1);
  await h.restart();
  await h.finished();
  const sk = h.of("review_skipped");
  assert.equal(sk.length, 1);
  assert.equal(sk[0].detail.task, 1);
  assert.equal(sk[0].detail.files, 2);
  const tc = h.of("task_complete");
  assert.equal(tc.length, 1);
  assert.deepEqual([tc[0].detail.task, tc[0].detail.first, tc[0].detail.last, tc[0].detail.review], [1, h.base.slice(0, 12), h.head().slice(0, 12), "skipped"]);
});

test("the ledger renders a skipped review", async (t) => {
  const h = mk(t, [{ commits: TEST_AND_DOC }, { flag: false, commits: [["engine/lib/y.js"]] }]);
  h.add();
  await h.finished();
  const lines = h.lines();
  assert.ok(lines.includes("Task 1: review skipped (2 file(s), declared tests and docs only)"), lines.join("\n"));
  assert.ok(lines.some((l) => /^Task 1: complete \(commits [0-9a-f]+\.\.[0-9a-f]+, review skipped\)$/.test(l)), lines.join("\n"));
  assert.ok(lines.some((l) => /^Task 2: complete \(commits [0-9a-f]+\.\.[0-9a-f]+, review clean\)$/.test(l)), lines.join("\n"));
  assert.deepEqual(rebuild.check(PROJECT), { rc: 0, diffs: [] });
});

test("the budget recommendation counts a skipped task as complete", async (t) => {
  const h = mk(t, [1, 2, 3].map((n) => ({ commits: [[`engine/test/t${n}.test.js`, "docs/x.md"]] })), { config: { budget: { attempts: 3 } } });
  h.add();
  await h.until(() => h.state() === "awaiting_you");
  assert.equal(h.wait().step, "core:budget:cap");
  assert.equal(h.jobs("review").length, 0);
  assert.equal(JSON.parse(h.wait().recommendation).option, "approve");
});
