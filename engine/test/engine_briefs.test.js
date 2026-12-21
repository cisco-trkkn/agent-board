"use strict";
// S2 Task 3: every brief opens with its kind's rule file from the engine's checkout, then `---`, then the job's own part.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv, gitRepo } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const paths = require("../lib/engine/paths");

const SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";

const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const PASS = report({ verdict: "pass", findings: [] });
const FINDING = report({ verdict: "findings", findings: [{ severity: "important", task: 1, text: "fix it" }] });
const worker = (text, tokens) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }, ...(tokens === undefined ? [] : [{ tokens }])];
const task = (subject) => ({
  subject,
  description: `Do ${subject}.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\``,
});
const tasks = (n) => Array.from({ length: n }, (_, i) => task(`T${i + 1}`));
const scriptFor = (n, tokens) => {
  const s = { final_review: worker(PASS, tokens) };
  for (let i = 1; i <= n; i++) { s[`implement${i}`] = worker(DONE, tokens); s[`review${i}`] = worker(PASS, tokens); }
  return s;
};

const SEP = "\n\n---\n\n";
const rule = (f) => fs.readFileSync(path.join(paths.jobRulesDir(), f), "utf8").replace(/\n+$/, "");

function mk(t, o = {}) {
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "ebrf-"));
  fs.mkdirSync(path.join(wt, "docs/superpowers/plans"), { recursive: true });
  fs.mkdirSync(path.join(wt, "docs/superpowers/specs"), { recursive: true });
  fs.writeFileSync(path.join(wt, `${PLAN}.tasks.json`), JSON.stringify({ tasks: o.tasks || tasks(1) }));
  fs.writeFileSync(path.join(wt, SPEC), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n\n## Design\n\nbody\n");
  if (o.wtRules) { fs.mkdirSync(path.join(wt, "claude/jobs"), { recursive: true }); fs.writeFileSync(path.join(wt, "claude/jobs/implement.md"), "WORKTREE RULES\n"); }
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: 1000 };
  const backend = fake.createBackend({ script: o.script || scriptFor(1), now: () => clock.t });
  const rulesDir = o.jobRulesDir;
  const eng = core.start({
    project: "demo", repo: wt, backend, now: () => clock.t, tmuxCtl: ctl, ...(rulesDir ? { jobRulesDir: rulesDir } : {}),
    integrate: o.integrate || (async () => ({ outcome: "kept spec-demo" })), finalize: async () => {}, revert: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
  });
  const h = {
    env, wt, eng, db: eng.db,
    add: () => eng.addSpec({ id: SPEC, plan: PLAN, worktree: wt, branch: "spec-demo", integration: "keep", push: 0 }),
    async until(pred, max = 400) {
      for (let i = 0; i < max; i++) { if (pred()) return; clock.t += 5; await eng.tick(); }
      assert.fail(`not reached after ${max} ticks; jobs: ${h.jobs().map((j) => j.id + ":" + j.state).join(" ")}`);
    },
    jobs: (kind) => h.db.prepare("SELECT * FROM jobs ORDER BY rowid").all().filter((j) => !kind || j.kind === kind),
    briefs: (kind) => h.jobs(kind).map((j) => fs.readFileSync(j.brief, "utf8")),
    done: () => h.db.prepare("SELECT state FROM specs WHERE id=?").get(SPEC).state === "done",
  };
  t.after(() => { eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return h;
}

const finish = (h) => h.until(() => h.done() || h.db.prepare("SELECT state FROM specs WHERE id=?").get(SPEC).state === "awaiting_you");

test("an implement brief opens with implement.md", async (t) => {
  const h = mk(t); h.add(); await finish(h);
  const [b] = h.briefs("implement");
  assert.ok(b.startsWith(rule("implement.md") + SEP + "# implement job "), b.slice(0, 300));
});

test("a fix brief opens with implement.md", async (t) => {
  const h = mk(t, { script: { ...scriptFor(1), review1: worker(FINDING) } }); h.add();
  await h.until(() => h.jobs("fix").length > 0);
  const fixes = h.briefs("fix");
  assert.ok(fixes.length > 0, h.jobs().map((j) => j.id).join(" "));
  assert.ok(fixes[0].startsWith(rule("implement.md") + SEP + "# fix job "), fixes[0].slice(0, 300));
});

test("a review brief and a final_review brief open with review.md", async (t) => {
  const h = mk(t); h.add(); await finish(h);
  const all = [...h.briefs("review"), ...h.briefs("final_review")];
  assert.equal(all.length, 2);
  for (const b of all) assert.ok(b.startsWith(rule("review.md") + SEP + "# "), b.slice(0, 300));
});

const DECIDE = report({ decision: "fail_spec", ruling: "r", cost_if_wrong: "c" });
const BLOCKED = report({ status: "blocked", commits: [], concerns: ["stuck"] });
const redPr = { outcome: "ci_red", mode: "fix", url: "https://github.com/o/r/pull/7", logs: "/e/logs/ci-red-0.log", round: 0, checks: ["test"] };

async function briefsOfAllKinds(t) {
  const a = mk(t, { script: { implement1: worker(BLOCKED), architect: worker(DECIDE) } });
  a.add(); await a.until(() => a.jobs("architect").some((j) => j.state === "done"));
  let n = 0;
  const c = mk(t, { script: { ...scriptFor(1), ci_fix: worker(DONE) }, integrate: async () => (++n === 1 ? redPr : { outcome: "merged abc" }) });
  c.add(); await c.until(() => c.done());
  const f = mk(t, { script: { ...scriptFor(1), review1: worker(FINDING) } });
  f.add(); await f.until(() => f.jobs("fix").length > 0);
  return [...a.briefs(), ...c.briefs(), ...f.briefs(), ...mk(t).briefs()];
}

test("an architect brief and a ci_fix brief open with diagnose.md", async (t) => {
  const a = mk(t, { script: { implement1: worker(BLOCKED), architect: worker(DECIDE) } });
  a.add(); await a.until(() => a.jobs("architect").length > 0);
  const [ab] = a.briefs("architect");
  assert.ok(ab.startsWith(rule("diagnose.md") + SEP + "# Architect case: blocked"), ab.slice(0, 300));
  let n = 0;
  const c = mk(t, { script: { ...scriptFor(1), ci_fix: worker(DONE) }, integrate: async () => (++n === 1 ? redPr : { outcome: "merged abc" }) });
  c.add(); await c.until(() => c.jobs("ci_fix").length > 0);
  const [cb] = c.briefs("ci_fix");
  assert.ok(cb.startsWith(rule("diagnose.md") + SEP + "# ci_fix job "), cb.slice(0, 300));
  assert.ok(cb.includes("The engine pushes your commits and watches the PR's checks again."));
});

test("two implement briefs of one spec share the prefix byte for byte", async (t) => {
  const h = mk(t, { tasks: tasks(2), script: scriptFor(2) }); h.add(); await finish(h);
  const [x, y] = h.briefs("implement");
  assert.ok(x && y);
  const cut = (b) => b.indexOf(SEP) + SEP.length;
  assert.equal(x.slice(0, cut(x)), y.slice(0, cut(y)));
  assert.ok(cut(x) > SEP.length);
  assert.notEqual(x.slice(cut(x)), y.slice(cut(y)));
});

test("the rule text comes from the engine's checkout, not the worktree", async (t) => {
  const withWt = mk(t, { wtRules: true }); withWt.add(); await finish(withWt);
  const without = mk(t); without.add(); await finish(without);
  const [a] = withWt.briefs("implement"), [b] = without.briefs("implement");
  assert.ok(a.startsWith(rule("implement.md") + SEP));
  assert.ok(!a.includes("WORKTREE RULES"));
  // the headers name different worktrees, so compare what comes before them
  assert.equal(a.slice(0, a.indexOf(SEP)), b.slice(0, b.indexOf(SEP)));
});

test("a missing rule file fails the start", (t) => {
  const env = tmpEnv();
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "ebrf-rules-"));
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "ebrf-"));
  t.after(() => { env.restore(); fs.rmSync(empty, { recursive: true, force: true }); fs.rmSync(wt, { recursive: true, force: true }); });
  const backend = fake.createBackend({ script: {}, now: () => 1 });
  assert.throws(() => core.start({ project: "demo", repo: wt, backend, jobRulesDir: empty }),
    (e) => e.message === `engine: job rule file missing: ${path.join(empty, "implement.md")}`);
});

test("no brief names worker.md, and the no-agents line is there once", async (t) => {
  const briefs = await briefsOfAllKinds(t);
  assert.ok(briefs.length >= 8, String(briefs.length));
  const line = "You start no agents (no subagents, teammates or reviewers)";
  for (const b of briefs) {
    assert.ok(!b.includes("worker.md"), b.slice(0, 200));
    assert.equal(b.split(line).length - 1, 1, b.slice(0, 200));
    assert.ok(b.indexOf(line) > b.indexOf(SEP) + SEP.length);
  }
  assert.ok(!fs.readFileSync(path.join(__dirname, "../lib/engine/core.js"), "utf8").includes("worker.md"));
});
