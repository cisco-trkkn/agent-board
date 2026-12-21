"use strict";
// S2 Task 9 (spec C6, D2): the implement job that follows a failed self-apply carries the strategy's patch_failed in its
// row, and its brief has the one reason line. Harness: engine_self_apply.test.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { tmpEnv, gitRepo } = require("./engine_helpers");

// an agent pane's env names the live tmux server: nothing here may reach it
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "TC_SESSION"]) delete process.env[k];

const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const dbm = require("../lib/engine/db");
const rebuild = require("../lib/engine/rebuild");
const ledger = require("../lib/engine/ledger");
const cli = require("../lib/engine/cli");

const PROJECT = "sademo";
const ENGINE = path.resolve(__dirname, "../bin/engine.js");
const specOf = (name) => `docs/superpowers/specs/2026-01-01-${name}-design.md`;
const planOf = (name) => `docs/superpowers/plans/2026-01-01-${name}.md`;
const SPEC = specOf("demo");
const JOB = "demo:self_apply1:1";

const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const PASS = report({ verdict: "pass", findings: [] });
const worker = (text, tokens = 100) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }, { tokens }];
function scriptFor(n) {
  const s = { review: worker(PASS), final_review: worker(PASS) };
  for (let i = 1; i <= n; i++) { s[`implement${i}`] = worker(DONE); s[`review${i}`] = worker(PASS); }
  return s;
}

// A repository whose plan has one task per def. Task n's patch is real `git diff` output: the last line of f<n>.txt
// upper-cased (under an empty context line), plus a new file when the def names one in `creates`.
// def: {tier = "mechanical", verify = "true", patch = true, stale = false, creates}; `stale` changes f<n>.txt after its
// patch was made, so the patch no longer applies.
function build(defs, o = {}) {
  const name = o.name || "demo";
  const repo = gitRepo();
  const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(repo.dir, rel)), { recursive: true }); fs.writeFileSync(path.join(repo.dir, rel), text); };
  w(".gitignore", ".superpowers/\n");
  defs.forEach((d, i) => w(`f${i + 1}.txt`, "one\n\ntwo\nthree\n"));
  repo.git("add", "-A");
  repo.git("commit", "-q", "-m", "files");
  const patches = defs.map((d, i) => {
    if (d.patch === false) return null;
    w(`f${i + 1}.txt`, "one\n\ntwo\nTHREE\n");
    if (d.creates) { w(d.creates, "new\n"); repo.git("add", "-N", d.creates); }
    const patch = repo.git("diff");
    repo.git("reset", "-q");
    repo.git("checkout", "--", `f${i + 1}.txt`);
    if (d.creates) fs.rmSync(path.join(repo.dir, d.creates));
    return patch;
  });
  defs.forEach((d, i) => { if (d.stale) w(`f${i + 1}.txt`, "one\n\ntwo\nother\n"); });
  const planText = ["# Plan", "", `**Spec:** ${specOf(name)}`, ""];
  defs.forEach((d, i) => {
    planText.push(`### Task ${i + 1}: T${i + 1}`, "");
    if (patches[i]) planText.push("**Patch:**", "", "```diff", patches[i].replace(/\n$/, ""), "```", "");
    planText.push(`Commit: \`git commit -m "feat(${name}): task ${i + 1}"\``, "");
  });
  w(planOf(name), planText.join("\n"));
  w(`${planOf(name)}.tasks.json`, JSON.stringify({ tasks: defs.map((d, i) => ({
    subject: `T${i + 1}`,
    description: `Do T${i + 1}.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: d.verify || "true", modelTier: d.tier || "mechanical", files: [`f${i + 1}.txt`] })}\n\`\`\``,
  })) }));
  w(specOf(name), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n\n## Design\n\nbody\n");
  if (o.config) w("docs/superpowers/engine.json", JSON.stringify(o.config));
  repo.git("add", "-A");
  repo.git("commit", "-q", "-m", "spec and plan");
  return { ...repo, name, spec: specOf(name), plan: planOf(name), base: repo.git("rev-parse", "HEAD").trim(), ...gitView(repo.dir) };
}
// What a test asks of a worktree, by real git.
function gitView(dir) {
  const git = (...a) => cp.execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" });
  return {
    head: () => git("rev-parse", "HEAD").trim(),
    status: () => git("status", "--porcelain"),
    subjects: (base) => git("log", "--format=%s", `${base}..HEAD`).split("\n").filter(Boolean),
    read: (f) => fs.readFileSync(path.join(dir, f), "utf8"),
  };
}

// The in-process harness of engine_budget.test.js, on a real repository. o.wt: the spec's worktree, when it is not
// the engine's own repository.
function mk(t, defs, o = {}) {
  const env = tmpEnv();
  const p = build(defs, o);
  const wt = o.wt || p;
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: 1000 };
  const backend = fake.createBackend({ script: o.script || scriptFor(defs.length), now: () => clock.t });
  const seen = []; // the worktree as each backend start found it
  const start = backend.start;
  backend.start = async (job) => { seen.push({ kind: job.kind, task: job.task, head: wt.head(), status: wt.status() }); return start(job); };
  const open = (selfApply) => core.start({
    project: PROJECT, repo: p.dir, backend, now: () => clock.t, tmuxCtl: ctl, strategy: o.strategy, selfApply,
    integrate: async () => ({ outcome: "kept spec-demo" }), finalize: async () => {}, revert: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
  });
  const h = {
    env, p, wt, clock, backend, seen,
    eng: open(o.selfApply),
    get db() { return h.eng.db; },
    add: (extra = {}) => h.eng.addSpec({ id: p.spec, plan: p.plan, worktree: wt.dir, branch: "spec-demo", integration: "keep", push: 0, ...extra }),
    // a new engine on the same database, as after a kill: recovery, then the ticks
    async restart(selfApply) { h.eng.stop(); h.eng = open(selfApply); await h.eng.resume(); },
    async ticks(n) { for (let i = 0; i < n; i++) { clock.t += 5; await h.eng.tick(); } },
    async until(pred, max = 400) {
      for (let i = 0; i < max; i++) { if (pred()) return; clock.t += 5; await h.eng.tick(); }
      assert.fail(`not reached after ${max} ticks; halted: ${h.eng.halted}; events: ${h.events().map((e) => e.kind).join(" ")}`);
    },
    events: () => h.db.prepare("SELECT * FROM events ORDER BY seq").all().map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    of: (kind, spec = p.spec) => h.events().filter((e) => e.kind === kind && e.spec === spec),
    spec: (id = p.spec) => h.db.prepare("SELECT * FROM specs WHERE id=?").get(id),
    job: (id) => h.db.prepare("SELECT * FROM jobs WHERE id=?").get(id),
    jobs: (kind) => h.db.prepare("SELECT * FROM jobs WHERE kind=? ORDER BY rowid").all(kind),
    starts: () => backend.calls.filter((c) => c.method === "start").map((c) => `${c.job.kind}${c.job.task == null ? "" : c.job.task}`),
    // the job's one result event, without the rows it wrote
    result: (id = JOB) => { const [e, ...more] = h.events().filter((x) => x.kind === "job_done" && x.job === id); assert.equal(more.length, 0, "one job_done"); const { rows, ...d } = e.detail; return d; },
    wait: () => inbox.openWaitFor(h.db, p.spec),
    signal: (answer) => assert.equal(inbox.signal(h.db, p.spec, answer, null, clock.t).rc, 0),
    finished: (id = p.spec) => h.until(() => h.spec(id).state === "done"),
  };
  t.after(() => { h.eng.stop(); env.restore(); p.cleanup(); });
  return h;
}
const short = (sha) => sha.slice(0, 12);
// A strategy that asks for task 1's self-apply and parks the spec in the same answer: the job is pending while the spec waits.
const parkFirst = { decide: (s, ev) => (ev.kind === "spec_started"
  ? [{ type: "start_job", kind: "self_apply", task: 1, tier: "mechanical" }, { type: "park", question: "go on?", step: "x", kind: "cannot_tell" }] : []) };


const briefOf = (h, kind = "implement", i = 0) => fs.readFileSync(h.jobs(kind)[i].brief, "utf8");
const LINES = (b) => b.split("\n").filter((l) => l.startsWith("The plan's patch"));
async function failed(t, def, o = {}) {
  const h = mk(t, [def], o);
  h.add();
  await h.until(() => h.jobs("implement").length >= 1 && h.jobs("implement")[0].brief);
  return h;
}
// the line is its own paragraph, after the rule prefix and header, directly before the task text
function assertPlaced(b, line) {
  assert.equal(LINES(b).length, 1, b);
  assert.equal(b.split("The plan's patch").length - 1, 1, "the line is there once");
  assert.ok(b.includes(`\n\n${line}\n\n## Task 1: T1\n`), b);
  assert.ok(b.indexOf("Branch: ") < b.indexOf(line));
}

// mutation: print the line for every implement brief -> "an implement job with no failed self-apply has no such line" fails
test("a patch that does not apply: the brief says did not apply cleanly, with git's reason and the log path", async (t) => {
  const h = await failed(t, { stale: true });
  const r = h.result();
  assert.deepEqual(JSON.parse(h.jobs("implement")[0].detail).patch_failed, { stage: "apply", reason: r.reason, log: r.log });
  assertPlaced(briefOf(h), `The plan's patch did not apply cleanly: ${r.reason} (log: ${r.log})`);
  assert.match(r.reason, /^git apply failed/);
  assert.ok(fs.readFileSync(r.log, "utf8").length > 0, "the log holds git's output");
});

test("a red Verify: the brief says Verify was red, with rc and the log path", async (t) => {
  const h = await failed(t, { verify: "echo verify-output; false" });
  const r = h.result();
  assert.match(r.reason, /^rc 1/);
  assertPlaced(briefOf(h), `The plan's patch applied but Verify was red: ${r.reason} (log: ${r.log})`);
  assert.match(fs.readFileSync(r.log, "utf8"), /verify-output/);
});

test("a red precheck: the brief says was not applied", async (t) => {
  const h = mk(t, [{}]);
  h.add();
  // a precheck failure: an uncommitted edit in a patch path
  fs.writeFileSync(path.join(h.wt.dir, "f1.txt"), "edited\n");
  await h.until(() => h.jobs("implement").length >= 1 && h.jobs("implement")[0].brief);
  const r = h.result();
  assert.equal(r.stage, "precheck");
  assertPlaced(briefOf(h), `The plan's patch was not applied: ${r.reason}`);
});

test("an implement job with no failed self-apply has no such line", async (t) => {
  const h = mk(t, [{ tier: "standard", patch: false }, { patch: false }]);
  h.add();
  await h.finished();
  const impl = h.jobs("implement");
  assert.equal(impl.length, 2);
  for (let i = 0; i < impl.length; i++) assert.equal(briefOf(h, "implement", i).includes("The plan's patch"), false);
});

test("a retry of the fallback job keeps the line", async (t) => {
  const script = scriptFor(1);
  script.implement1 = [{ gone: true, at: 1 }];
  const h = mk(t, [{ stale: true }], { script });
  h.add();
  await h.until(() => h.of("job_failed").length === 1);
  script.implement1 = worker(DONE);
  await h.until(() => h.jobs("implement").length === 2 && h.jobs("implement")[1].brief);
  const r = h.result();
  const line = `The plan's patch did not apply cleanly: ${r.reason} (log: ${r.log})`;
  assertPlaced(briefOf(h, "implement", 0), line);
  assertPlaced(briefOf(h, "implement", 1), line);
});
