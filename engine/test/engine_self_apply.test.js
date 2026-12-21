"use strict";
// S2 Task 8 (spec C6, D2): the core runs a `self_apply` job in its own process. No backend, no model, no budget
// attempt; one `job_done` that the strategy answers; a kill at any point leaves one commit at most and no half-applied
// worktree. In-process runs on the fake backend in real repositories; two kill tests with real child processes.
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
const selfApplyLib = require("../lib/engine/self_apply");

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
// def: {tier = "mechanical", verify = "true", patch = true, stale = false, creates, rename}; `stale` changes f<n>.txt
// after its patch was made, so the patch no longer applies; `rename` makes the patch a rename of f<n>.txt to that path
// (`git diff -M` output), with no edit.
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
    if (d.rename) {
      repo.git("mv", `f${i + 1}.txt`, d.rename);
      const moved = repo.git("diff", "--cached", "-M");
      repo.git("reset", "-q");
      repo.git("checkout", "--", `f${i + 1}.txt`);
      fs.rmSync(path.join(repo.dir, d.rename));
      assert.match(moved, /^rename from /m, "the fixture is a rename patch");
      return moved;
    }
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

// ---- green ------------------------------------------------------------------------------------------------------------

// mutation: hand the pending self_apply job to the backend (drop dispatch's branch) -> starts() has self_apply1
test("a clean patch with a green Verify: one commit, one self_apply job row, no implement job row", async (t) => {
  const h = mk(t, [{}]);
  h.add();
  await h.finished();
  assert.deepEqual(h.wt.subjects(h.p.base), ["feat(demo): task 1"]);
  assert.equal(h.wt.read("f1.txt"), "one\n\ntwo\nTHREE\n");
  assert.equal(h.wt.status(), "");
  const rows = h.jobs("self_apply");
  assert.equal(rows.length, 1);
  const j = rows[0];
  assert.deepEqual([j.id, j.model, j.state, j.base, j.head, j.tokens], [JOB, "none", "done", h.p.base, h.wt.head(), 0]);
  assert.ok(j.started_at !== null && j.ended_at !== null && j.ended_at >= j.started_at);
  assert.equal(h.jobs("implement").length, 0);
  assert.deepEqual(h.starts(), ["review1", "final_review"], "the backend never started the task's own job");
  assert.deepEqual(h.result(), { kind: "self_apply", task: 1, applied: true, sha: h.wt.head(), base: h.p.base, changed: ["f1.txt"] });
  assert.equal(h.events().filter((e) => e.kind === "job_failed").length, 0);
});

// mutation: reserve an attempt for the job like any other (run it after the budget block) -> spent_attempts is 3
test("self-apply spends no budget attempt", async (t) => {
  const h = mk(t, [{}]);
  h.add();
  await h.finished();
  assert.equal(h.of("dispatched").length, 2);
  assert.equal(h.spec().spent_attempts, h.of("dispatched").length);
  assert.equal(h.events().filter((e) => e.job === JOB && ["budget_reserve", "dispatched"].includes(e.kind)).length, 0);
  assert.equal(h.job(JOB).tokens, 0);
  assert.equal(h.spec().spent_tokens, 200, "the two reviewers' tokens only");
  const out = [];
  const rc = await cli.main(["status", SPEC, "--project", PROJECT], { out: (s) => out.push(s), err: (s) => out.push(s), cwd: h.wt.dir });
  assert.equal(rc, 0, out.join("\n"));
  assert.ok(out.some((l) => /attempts 2\//.test(l)), out.join("\n"));
  assert.ok(!out.join("\n").includes("(lower bound)"), out.join("\n"));
});

test("a spec at its attempts cap still self-applies, and parks at the next model job", async (t) => {
  const h = mk(t, [{ tier: "standard", patch: false }, {}], { config: { budget: { attempts: 2 } } });
  h.add();
  await h.until(() => h.spec().state === "awaiting_you");
  assert.equal(h.wait().step, "core:budget:cap");
  assert.match(h.wait().question, /^budget reached: attempts 2\/2,/);
  assert.deepEqual(h.starts(), ["implement1", "review1"], "task 2's review is the job the cap stops");
  assert.deepEqual(h.wt.subjects(h.p.base), ["feat(demo): task 2"]);
  assert.equal(h.job("demo:self_apply2:1").state, "done");
  assert.equal(h.of("self_applied").length, 1);
  assert.equal(h.spec().spent_attempts, 2);
});

// ---- red: the fallback ------------------------------------------------------------------------------------------------

// mutation: leave the patch's paths as a failed run left them (skip self_apply.run's cleanup) -> the status is not empty
for (const c of [
  { name: "a patch that does not apply: clean worktree, self_apply_failed, one implement job", def: { stale: true }, stage: "apply", reason: /^git apply failed/, file: "one\n\ntwo\nother\n" },
  { name: "a patch whose Verify is red: clean worktree, self_apply_failed, one implement job", def: { verify: "false", creates: "new1.txt" }, stage: "verify", reason: /^rc 1/, file: "one\n\ntwo\nthree\n" },
]) {
  test(c.name, async (t) => {
    const h = mk(t, [c.def]);
    h.add();
    await h.until(() => h.seen.some((s) => s.kind === "implement"));
    const at = h.seen.find((s) => s.kind === "implement");
    assert.deepEqual([at.status, at.head], ["", h.p.base], "when the implement job is dispatched");
    assert.equal(h.wt.read("f1.txt"), c.file);
    assert.equal(fs.existsSync(path.join(h.wt.dir, "new1.txt")), false);
    const r = h.result();
    assert.deepEqual([r.kind, r.task, r.applied, r.stage], ["self_apply", 1, false, c.stage]);
    assert.match(r.reason, c.reason);
    assert.ok(r.reason.length <= 200 && !r.reason.includes("\n"));
    assert.ok(fs.readFileSync(r.log, "utf8").length > 0, "the log holds what git and Verify printed");
    const failed = h.of("self_apply_failed");
    assert.equal(failed.length, 1);
    assert.deepEqual([failed[0].detail.task, failed[0].detail.stage, failed[0].detail.reason], [1, c.stage, r.reason]);
    assert.equal(h.of("self_applied").length, 0);
    const j = h.job(JOB);
    assert.deepEqual([j.state, j.base, j.head, j.tokens], ["done", h.p.base, null, 0]);
    assert.equal(h.jobs("self_apply").length, 1);
    assert.equal(h.jobs("implement").length, 1);
    assert.equal(h.events().filter((e) => e.kind === "job_failed").length, 0, "never a job_failed for this kind");
    assert.equal(ledger.render(h.events()).split("\n").filter((l) => l === `Task 1: self-apply failed (${c.stage}): ${r.reason}`).length, 1);
  });
}

// ---- the review and the ledger ----------------------------------------------------------------------------------------

// mutation: keep the review package's scope at WORKER_KINDS -> the range starts at "(branch start)" and the line is gone
test("the review after a self-apply covers its commit", async (t) => {
  const h = mk(t, [{}]);
  h.add();
  await h.finished();
  const head = h.wt.head();
  const brief = fs.readFileSync(h.jobs("review")[0].brief, "utf8");
  assert.ok(brief.includes(`Commit range: ${h.p.base}..${head}\n`), brief);
  assert.ok(brief.includes(`\n- ${JOB}: self-applied from the plan's patch, commit ${head}\n`), brief);
  const fin = fs.readFileSync(h.jobs("final_review")[0].brief, "utf8");
  assert.ok(fin.includes(`Commit range: ${h.p.base}..${head}\n`), "the final review starts at the first job of the spec, a self-apply");
  assert.ok(fin.includes(`\n- ${JOB}: self-applied from the plan's patch, commit ${head}\n`), fin);
  assert.ok(!brief.includes("brief null"), brief);
});

// mutation: leave task_complete's `first` query at kind='implement' -> first is "-"
test("a self-applied task's events", async (t) => {
  const h = mk(t, [{}]);
  h.add();
  await h.finished();
  const sha = short(h.wt.head());
  const pick = (kind) => h.of(kind).map((e) => { const { rows, cause, idx, ...d } = e.detail; return d; });
  assert.deepEqual(pick("self_applied"), [{ task: 1, sha }]);
  assert.deepEqual(pick("green_check"), [{ task: 1, sha, rc: 0 }]);
  assert.deepEqual(pick("task_complete"), [{ task: 1, first: short(h.p.base), last: sha }]);
  const kinds = h.events().map((e) => e.kind);
  assert.ok(kinds.indexOf("self_applied") < kinds.indexOf("green_check") && kinds.indexOf("green_check") < kinds.indexOf("task_complete"));
  assert.equal(h.of("check_requested").filter((e) => e.detail.check === "verify").length, 0, "no second Verify of a self-applied task");
  const lines = ledger.render(h.events()).split("\n");
  assert.ok(lines.includes(`Task 1: self-applied from the plan's patch (${sha})`), lines.join("\n"));
  assert.ok(lines.includes(`Task 1: green check ok (verify rc 0) — ${sha}`), lines.join("\n"));
  assert.ok(lines.includes(`Task 1: complete (commits ${short(h.p.base)}..${sha}, review clean)`), lines.join("\n"));
});

// ---- when it runs -----------------------------------------------------------------------------------------------------

// mutation: pick the pending self_apply job of a spec in any state -> the commit lands while the spec is parked
test("a parked spec does not self-apply", async (t) => {
  const h = mk(t, [{}], { strategy: parkFirst });
  h.add();
  await h.until(() => h.spec().state === "awaiting_you");
  await h.ticks(5);
  assert.deepEqual([h.job(JOB).state, h.job(JOB).started_at], ["pending", null]);
  assert.equal(h.wt.head(), h.p.base);
  assert.equal(h.wt.status(), "");
  h.signal("approve");
  await h.until(() => h.job(JOB).state === "done");
  assert.deepEqual(h.wt.subjects(h.p.base), ["feat(demo): task 1"]);
});

// mutation: run the self-apply before dispatch's pausedNow() check -> the commit lands under the pause
test("a pause holds a self-apply; a usage-limit pause does not", async (t) => {
  const h = mk(t, [{ tier: "standard", patch: false }, {}]);
  h.add();
  await h.until(() => h.seen.some((s) => s.kind === "review"));
  inbox.insert(h.db, { source: "user", source_id: "pause:1", kind: "pause", payload: {} }, h.clock.t);
  await h.until(() => h.jobs("self_apply").length === 1); // the running review ends; its answer asks for task 2's self-apply
  await h.ticks(5);
  assert.deepEqual([h.jobs("self_apply")[0].state, h.jobs("self_apply")[0].started_at], ["pending", null]);
  assert.equal(h.wt.head(), h.p.base);
  inbox.insert(h.db, { source: "user", source_id: "resume:1", kind: "resume", payload: {} }, h.clock.t);
  await h.until(() => h.of("self_applied").length === 1);
  assert.deepEqual(h.wt.subjects(h.p.base), ["feat(demo): task 2"]);

  const u = mk(t, [{}]);
  u.db.prepare("INSERT INTO timers (id, spec, job, kind, due_at, payload, fired_at) VALUES ('usage:1', NULL, NULL, 'usage_reset', ?, NULL, NULL)").run(u.clock.t + 100000);
  u.add();
  await u.until(() => u.of("self_applied").length === 1);
  await u.ticks(5);
  assert.deepEqual(u.wt.subjects(u.p.base), ["feat(demo): task 1"]);
  assert.deepEqual(u.starts(), [], "the review is a model job: it waits for the reset");
});

test("a second spec's worktree is never touched", async (t) => {
  const h = mk(t, [{}]);
  const other = build([{}], { name: "other" });
  t.after(() => other.cleanup());
  h.add();
  h.eng.addSpec({ id: other.spec, plan: other.plan, worktree: other.dir, branch: "spec-other", integration: "keep", push: 0 });
  await h.until(() => h.of("self_applied").length === 1);
  assert.deepEqual([other.head(), other.status()], [other.base, ""]);
  assert.equal(fs.existsSync(path.join(other.dir, ".superpowers")), false, "nothing of the first spec's was written there");
  await h.finished();
  assert.deepEqual([other.head(), other.status()], [other.base, ""], "still, at the first spec's end");
  await h.finished(other.spec);
  assert.deepEqual(h.wt.subjects(h.p.base), ["feat(demo): task 1"]);
  assert.deepEqual(other.subjects(other.base), ["feat(other): task 1"]);
});

// mutation: run in wtOf(spec), which is the main checkout once the worktree is gone -> the commit lands on main
test("a spec whose worktree is gone never self-applies in the main checkout", async (t) => {
  const gone = build([{}]);
  t.after(() => gone.cleanup());
  const h = mk(t, [{}], { wt: gone, strategy: parkFirst }); // the engine's own repository has the same files: the patch would apply there
  h.add();
  await h.until(() => h.spec().state === "awaiting_you");
  fs.rmSync(gone.dir, { recursive: true, force: true });
  h.signal("approve");
  await h.until(() => h.job(JOB).state === "done");
  const r = h.result();
  assert.deepEqual([r.applied, r.stage, r.reason], [false, "precheck", "the spec's worktree is gone"]);
  const main = gitView(h.p.dir);
  assert.deepEqual([main.head(), main.status()], [h.p.base, ""]);
  assert.equal(fs.existsSync(path.join(h.p.dir, ".superpowers", "engine", "self-apply")), false);
});

// ---- the database stays replayable, and nothing is left behind ---------------------------------------------------------

test("engine rebuild --check is clean after a spec with a green and a red self-apply", async (t) => {
  const h = mk(t, [{}, { stale: true }]);
  h.add();
  await h.finished();
  assert.deepEqual([h.of("self_applied").length, h.of("self_apply_failed").length], [1, 1]);
  assert.deepEqual(h.jobs("self_apply").map((j) => [j.task, j.state, j.head === null]), [[1, "done", false], [2, "done", true]]);
  assert.deepEqual(h.starts(), ["implement2", "review", "final_review"]);
  assert.deepEqual(rebuild.check(PROJECT), { rc: 0, diffs: [] });
});

test("a self_apply job leaves no pane, no window and no watchdog row", async (t) => {
  const h = mk(t, [{}, { stale: true }]);
  h.add();
  await h.finished();
  for (const j of h.jobs("self_apply")) {
    assert.deepEqual([j.pane, j.window, j.brief, j.report, j.session_id], [null, null, null, null, null], j.id);
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM timers WHERE job=?").get(j.id).n, 0, "no deadline timer");
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM steps WHERE key LIKE ?").get(`%${j.id}%`).n, 0, "no start_worker and no close_window step");
    assert.equal(h.backend.calls.filter((c) => (c.job && c.job.id === j.id) || (c.handle && c.handle.job === j.id)).length, 0, "the backend never heard of it");
  }
  for (const table of ["watch_waits", "watch_timers", "panes"]) assert.equal(h.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table);
});

// ---- the restart rule --------------------------------------------------------------------------------------------------

// The kill of an engine between the job's intent and self_apply.run's own prechecks, in-process: the run throws, the
// engine halts with the intent written, and a new engine goes on from the rows.
// mutation: restore the patch's paths at every restart, begun apply or not -> the edit is gone
test("stopped before the apply, then restarted: an uncommitted edit in a patch path survives byte for byte, and the task falls back", async (t) => {
  const h = mk(t, [{}], { selfApply: () => { throw new Error("killed here"); } });
  const mine = "one\n\ntwo\nthree, and mine\n";
  fs.writeFileSync(path.join(h.wt.dir, "f1.txt"), mine);
  h.add();
  await h.until(() => h.eng.halted);
  assert.equal(h.of("self_apply_started").length, 1);
  assert.deepEqual([h.job(JOB).state, h.job(JOB).base, h.job(JOB).ended_at], ["pending", h.p.base, null], "the intent, with base");
  await h.restart();
  await h.until(() => h.seen.some((s) => s.kind === "implement"));
  assert.equal(h.wt.read("f1.txt"), mine);
  assert.deepEqual([h.result().applied, h.result().stage], [false, "precheck"]);
  assert.equal(h.of("self_apply_started").length, 1, "one intent for the job");
  assert.equal(h.wt.head(), h.p.base);
});

// The kill of an engine during Verify, in-process: the patch is applied and staged for real, then the run throws.
// mutation: settle a cut-short self-apply only from dispatch (drop resume()'s loop) -> the staged patch stays while paused
test("a restart puts a half-applied patch back at once, pause or not, and runs it again only when the spec may run a job", async (t) => {
  const half = (o) => {
    fs.mkdirSync(path.dirname(o.scratch), { recursive: true });
    fs.writeFileSync(o.scratch, o.patch);
    cp.execFileSync("git", ["-C", o.wt, "apply", "--3way", "--index", o.scratch]);
    throw new Error("killed here");
  };
  const h = mk(t, [{ creates: "new1.txt" }], { selfApply: half });
  h.add();
  await h.until(() => h.eng.halted);
  assert.match(h.wt.status(), /^M  f1\.txt$/m, "the patch is applied and staged");
  assert.match(h.wt.status(), /^A  new1\.txt$/m);
  inbox.insert(h.db, { source: "user", source_id: "pause:1", kind: "pause", payload: {} }, h.clock.t);
  await h.restart();
  assert.deepEqual([h.wt.status(), h.wt.head()], ["", h.p.base], "put back by the restart itself");
  assert.equal(fs.existsSync(path.join(h.wt.dir, "new1.txt")), false);
  await h.ticks(5);
  assert.deepEqual([h.job(JOB).state, h.wt.head()], ["pending", h.p.base], "paused: it does not run again yet");
  inbox.insert(h.db, { source: "user", source_id: "resume:1", kind: "resume", payload: {} }, h.clock.t);
  await h.until(() => h.job(JOB).state === "done");
  assert.equal(h.result().applied, true);
  assert.deepEqual(h.wt.subjects(h.p.base), ["feat(demo): task 1"]);
  assert.equal(h.wt.status(), "");
  assert.equal(h.of("self_apply_started").length, 1);
});

// mutation: take the patch's paths from `git apply --numstat` alone -> `D  f1.txt` stays staged after the restart
test("a restart puts a half-applied rename patch back: the old file is there again and nothing is staged", async (t) => {
  const half = (o) => {
    fs.mkdirSync(path.dirname(o.scratch), { recursive: true });
    fs.writeFileSync(o.scratch, o.patch);
    cp.execFileSync("git", ["-C", o.wt, "apply", "--3way", "--index", o.scratch]);
    throw new Error("killed here");
  };
  const h = mk(t, [{ rename: "g1.txt" }], { selfApply: half });
  h.add();
  await h.until(() => h.eng.halted);
  assert.match(h.wt.status(), /^R  f1\.txt -> g1\.txt$/m, "the rename is applied and staged");
  inbox.insert(h.db, { source: "user", source_id: "pause:1", kind: "pause", payload: {} }, h.clock.t);
  await h.restart();
  assert.deepEqual([h.wt.status(), h.wt.head()], ["", h.p.base], "put back by the restart itself");
  assert.equal(h.wt.read("f1.txt"), "one\n\ntwo\nthree\n");
  assert.equal(fs.existsSync(path.join(h.wt.dir, "g1.txt")), false);
});

// The kill of an engine between the commit and the event, in-process: the real self-apply commits, then the run throws.
// mutation: read the landed commit's files with rename detection on -> changed is ["g1.txt"], the old path is missing
test("a cut-short self-apply whose rename commit landed ends green with both of its paths as changed", async (t) => {
  const h = mk(t, [{ rename: "g1.txt" }], { selfApply: (o) => { assert.equal(selfApplyLib.run(o).applied, true); throw new Error("killed here"); } });
  h.add();
  await h.until(() => h.eng.halted);
  assert.deepEqual(h.wt.subjects(h.p.base), ["feat(demo): task 1"], "the commit landed");
  await h.restart();
  await h.until(() => h.job(JOB).state === "done");
  assert.equal(h.result().applied, true);
  assert.deepEqual([...h.result().changed].sort(), ["f1.txt", "g1.txt"]);
  assert.deepEqual(h.wt.subjects(h.p.base), ["feat(demo): task 1"], "one commit");
});

// ---- a held path ---------------------------------------------------------------------------------------------------------

// mutation: drop self_apply.run's hold check -> the patch is committed by the engine and no implement job starts
test("a patch that names a held path is not applied: the task falls back to an implement job, with the reason in its brief", async (t) => {
  const h = mk(t, [{}], { config: { holds: [{ tool: "Write|Edit|MultiEdit|NotebookEdit", pattern: "^f1\\.txt$" }] } });
  h.add();
  await h.until(() => h.seen.some((s) => s.kind === "implement"));
  const at = h.seen.find((s) => s.kind === "implement");
  assert.deepEqual([at.status, at.head], ["", h.p.base], "when the implement job is dispatched");
  const r = h.result();
  assert.deepEqual([r.applied, r.stage, r.reason], [false, "precheck", "the patch names a held path: f1.txt (hold rule config:0)"]);
  assert.equal(h.of("self_applied").length, 0);
  assert.equal(h.jobs("implement").length, 1);
  const brief = fs.readFileSync(h.jobs("implement")[0].brief, "utf8");
  assert.ok(brief.includes("The plan's patch was not applied: the patch names a held path: f1.txt (hold rule config:0)"), brief);
});

// A project for `engine run` as a child process: the main repository, the spec's worktree on its own branch, a stub
// tmux-ctl and a scripted fake backend (the pattern of engine_budget.test.js). defs(env) -> the plan's tasks.
function childProject(t, defs, preloadText) {
  const env = tmpEnv();
  const p = build(defs(env), { config: { retry: { implement: { backoff_s: [0] } } } });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "esa-wt-"));
  fs.rmSync(dir, { recursive: true });
  p.git("worktree", "add", "-q", "-b", "spec-demo", dir);
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\nif [ \"$1 $2 $3\" = \"metrics has start\" ]; then exit 1; fi\necho fresh\nexit 0\n", { mode: 0o755 });
  const scriptFile = path.join(env.root, "script.json");
  fs.writeFileSync(scriptFile, JSON.stringify(scriptFor(1)));
  const childEnv = { ...process.env, HOME: env.root, TC_ENGINE_DIR: env.engineDir, TC_STATE: env.state, TC_PROJECT: PROJECT, TC_TMUX_CTL: ctl };
  if (preloadText) {
    const preload = path.join(env.root, "preload.js");
    fs.writeFileSync(preload, preloadText);
    childEnv.NODE_OPTIONS = `--require=${preload}`;
  }
  for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "TC_SESSION"]) delete childEnv[k];
  const peek = (fn) => { const d = dbm.open(PROJECT); try { return fn(d); } finally { d.close(); } };
  t.after(() => { try { p.git("worktree", "remove", "--force", dir); } catch (_) { /* gone */ } p.cleanup(); env.restore(); });
  const wt = { dir, ...gitView(dir) };
  return {
    env, p, wt, peek,
    // `engine run` until the child dies of the SIGKILL the test planted in it
    async runUntilKilled() {
      const child = cp.spawn("node", [ENGINE, "run", SPEC, "--integration", "keep", "--backend", "fake", "--script", scriptFile], { cwd: dir, env: childEnv, stdio: "ignore" });
      t.after(() => { try { child.kill("SIGKILL"); } catch (_) { /* gone */ } });
      let timer;
      const ended = await Promise.race([new Promise((r) => child.once("exit", (code, signal) => r({ code, signal }))),
        new Promise((r) => { timer = setTimeout(() => r({ timeout: true }), 120000); })]);
      clearTimeout(timer); // a pending timer would keep the test process up
      assert.deepEqual(ended, { code: null, signal: "SIGKILL" }, "the engine was killed at the planted point");
    },
    resume() {
      const r = cp.spawnSync("node", [ENGINE, "resume", "--backend", "fake", "--script", scriptFile], { cwd: dir, env: childEnv, encoding: "utf8", timeout: 120000 });
      assert.equal(r.status, 0, r.stderr + r.stdout);
    },
    end: () => peek((d) => ({
      spec: d.prepare("SELECT state FROM specs").get().state,
      job: { ...d.prepare("SELECT state, base, head, tokens FROM jobs WHERE id=?").get(JOB) },
      results: d.prepare("SELECT detail FROM events WHERE kind='job_done' AND job=?").all(JOB).map((e) => JSON.parse(e.detail).applied),
      intents: d.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='self_apply_started'").get().n,
      implement: d.prepare("SELECT COUNT(*) AS n FROM jobs WHERE kind='implement'").get().n,
      applied: d.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='self_applied'").get().n,
      failed: d.prepare("SELECT COUNT(*) AS n FROM events WHERE kind IN ('job_failed','self_apply_failed','engine_error')").get().n,
    })),
  };
}
const mine = (subjects) => subjects.filter((s) => s === "feat(demo): task 1");

// mutation: run the self-apply again whatever HEAD says -> "the patch changes nothing", a red result and an implement job
test("killed between the commit and the event, then resumed: one commit, the job done green, no implement job", async (t) => {
  // the engine dies as self_apply.run returns its green result: the commit is made, no event says so
  const c = childProject(t, () => [{ creates: "new1.txt" }], `"use strict";
const fs = require("node:fs");
const sa = require(${JSON.stringify(path.resolve(__dirname, "../lib/engine/self_apply.js"))});
const run = sa.run;
sa.run = (o) => {
  const r = run(o);
  if (r.applied) { process.kill(process.pid, "SIGKILL"); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000); }
  return r;
};
`);
  await c.runUntilKilled();
  assert.deepEqual(mine(c.wt.subjects(c.p.base)), ["feat(demo): task 1"], "the commit landed before the kill");
  const cut = c.peek((d) => ({ job: { ...d.prepare("SELECT state, base, head, ended_at FROM jobs WHERE id=?").get(JOB) },
    done: d.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='job_done'").get().n }));
  assert.deepEqual(cut, { job: { state: "pending", base: c.p.base, head: null, ended_at: null }, done: 0 }, "the kill landed between the commit and the event");
  const head = c.wt.head();
  c.resume();
  const end = c.end();
  assert.equal(end.spec, "done");
  assert.deepEqual(end.job, { state: "done", base: c.p.base, head, tokens: 0 });
  assert.deepEqual(end.results, [true], "one job_done, green");
  assert.deepEqual([end.intents, end.implement, end.applied, end.failed], [1, 0, 1, 0]);
  assert.deepEqual(mine(c.wt.subjects(c.p.base)), ["feat(demo): task 1"], "one commit");
  assert.equal(c.wt.status(), "");
});

// mutation: run again without putting the patch's paths back -> a red precheck (the index has staged changes), the
// staged change and new1.txt stay, and the task goes to an implement job on a dirty worktree
test("killed before the commit, then resumed: no stray change, and the task ends self-applied or in an implement job, with one commit at most", async (t) => {
  // the task's Verify kills the engine the first time it runs: the patch is applied and staged, nothing is committed
  const c = childProject(t, (env) => {
    const mark = path.join(env.root, "killed-once");
    return [{ creates: "new1.txt", verify: `[ -e ${mark} ] || { : > ${mark}; kill -9 $PPID; }` }];
  });
  await c.runUntilKilled();
  assert.equal(c.wt.head(), c.p.base, "nothing committed");
  assert.match(c.wt.status(), /^M  f1\.txt$/m, "the kill landed with the patch applied");
  assert.match(c.wt.status(), /^A  new1\.txt$/m);
  c.resume();
  const end = c.end();
  assert.equal(end.spec, "done");
  assert.equal(c.wt.status(), "", "no stray change");
  assert.ok(mine(c.wt.subjects(c.p.base)).length <= 1, "one commit at most");
  // here the second Verify is green, so the task ends self-applied
  assert.deepEqual(mine(c.wt.subjects(c.p.base)), ["feat(demo): task 1"]);
  assert.deepEqual(end.results, [true]);
  assert.deepEqual([end.job.state, end.job.base, end.job.tokens], ["done", c.p.base, 0]);
  assert.deepEqual([end.intents, end.implement, end.applied, end.failed], [1, 0, 1, 0]);
  assert.equal(c.wt.read("new1.txt"), "new\n");
});

// ---- leak check ----------------------------------------------------------------------------------------------------

test("leak check: the real engine directory was not touched", () => {
  const real = path.join(os.homedir(), ".local/state/agent-board/engine");
  assert.equal(fs.existsSync(real) && fs.readdirSync(real).some((f) => f.startsWith(`${PROJECT}.`)), false);
});
