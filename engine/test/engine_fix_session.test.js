"use strict";
// Today's path (TC_DESK=0): the engine's own events and feed; the desk has its own tests.
process.env.TC_DESK = "0";
// A job resumes a session only when it is small (engine-keeps-going Task 18): before backend.resume the engine reads the
// earlier session's last context size (board/ctxsize.py, run for real on a canned transcript) and resumes only below
// engine.json fix_resume_max_tokens (100000); at or above it, or unreadable, the job starts fresh. One fix_session
// event per job that had a session to resume.
//
// Mutations run against these tests (each made the named test fail; see the task report):
//   compare with <= instead of <        fails "100,000 tokens: fresh"
//   treat an unknown size as resumable  fails "no transcript: fresh"
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { tmpEnv } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const policy = require("../lib/engine/policy");
const rebuild = require("../lib/engine/rebuild");

const PROJECT = "fixsess";
const SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const HOLD_BIN = path.join(__dirname, "..", "bin", "hold.js");
const IMPL = "demo:implement1:1";
const RESUMED = "demo:implement1:2";
const FIX = "demo:fix1:1";

const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const FINDINGS = report({ verdict: "findings", findings: [{ severity: "important", task: 1, text: "wrong in 1" }] });
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }];
const BUSY = [{ status: "busy", at: 1 }];
// implement finishes, its review has a finding: fix round 1 is dispatched with resume_of the implement job
const TO_FIX = { implement1: worker(DONE), review1: worker(FINDINGS), fix1: BUSY };

const TASK = {
  subject: "T1",
  description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\``,
};

// One engine on a scratch database, the fake backend (it records every start and resume call). `onStart` sees a job the
// moment the backend is asked to start it.
function mk(t, o = {}) {
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "efix-"));
  fs.mkdirSync(path.join(wt, "docs/superpowers/plans"), { recursive: true });
  fs.mkdirSync(path.join(wt, "docs/superpowers/specs"), { recursive: true });
  fs.writeFileSync(path.join(wt, `${PLAN}.tasks.json`), JSON.stringify({ tasks: [TASK] }));
  fs.writeFileSync(path.join(wt, SPEC), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  if (o.config) fs.writeFileSync(path.join(wt, "docs/superpowers/engine.json"), JSON.stringify(o.config));
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, `#!/bin/sh\necho fresh\nexit 0\n`, { mode: 0o755 });
  const transcripts = path.join(env.root, "transcripts");
  const clock = { t: Math.floor(Date.now() / 1000) }; // the real time: the hold hook child reads the real clock
  const inner = fake.createBackend({ script: o.script || TO_FIX, now: () => clock.t });
  const h = { env, wt, clock, transcripts, startedAfter: {} };
  const extra = [];
  const backend = {
    ...inner,
    start(job) {
      h.startedAfter[job.id] = h.of("fix_session").map((e) => e.job);
      return inner.start(job);
    },
    push: (ev) => extra.push(ev),
    poll: () => inner.poll().concat(extra.splice(0)),
  };
  const eng = core.start({
    project: PROJECT, repo: wt, backend, tmuxCtl: ctl, now: () => clock.t,
    integrate: async () => ({ outcome: "merged" }), revert: async () => {}, finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: transcripts, sleep: async () => { clock.t += 5; },
  });
  Object.assign(h, {
    eng, backend,
    add: () => eng.addSpec({ id: SPEC, plan: PLAN, worktree: wt, branch: "spec-demo", integration: "keep", push: 0, batch: "b1" }),
    async step(n = 1) { for (let i = 0; i < n; i++) { clock.t += 5; await eng.tick(); } },
    async until(pred, max = 300) {
      for (let i = 0; i < max; i++) { if (pred()) return; clock.t += 5; await eng.tick(); }
      assert.fail(`not reached after ${max} ticks; events: ${h.events().map((e) => e.kind).join(" ")}`);
    },
    q: (sql, ...a) => eng.db.prepare(sql).all(...a),
    events: () => h.q("SELECT * FROM events ORDER BY seq").map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    of: (kind) => h.events().filter((e) => e.kind === kind),
    job: (id) => h.q("SELECT * FROM jobs WHERE id=?", id)[0],
    running: (id) => !!h.job(id) && h.job(id).state === "running",
    calls: (method, id) => inner.calls.filter((c) => c.method === method && (!id || c.job.id === id)),
    check: () => { const r = rebuild.check(PROJECT); assert.deepEqual(r.diffs, []); assert.equal(r.rc, 0); },
  });
  t.after(() => { eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return h;
}

// A canned transcript where Claude Code keeps it, <root>/<slug>/<session id>.jsonl; the tokens split over the three
// usage fields that make up a context size. `usage: false`: an assistant line that carries none. `synthetic: true`: the
// line Claude Code writes after a rate limit or API error follows, a "<synthetic>" assistant turn with all-zero usage.
function transcript(h, session, tokens, { usage = true, synthetic = false } = {}) {
  const dir = path.join(h.transcripts, "-scratch-slug");
  fs.mkdirSync(dir, { recursive: true });
  const message = usage ? { usage: { input_tokens: 7, cache_read_input_tokens: tokens - 12, cache_creation_input_tokens: 5, output_tokens: 999 } } : {};
  const lines = [{ type: "assistant", isSidechain: false, requestId: "r1", message }];
  if (synthetic) lines.push({ type: "assistant", isSidechain: false, requestId: "r2", isApiErrorMessage: true, error: "rate_limit", apiErrorStatus: 429,
    message: { model: "<synthetic>", usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } });
  fs.writeFileSync(path.join(dir, `${session}.jsonl`), lines.map((l) => JSON.stringify(l) + "\n").join(""));
}

// Runs to the dispatch of fix round 1, the implementer's transcript written while its job still runs.
async function toFix(t, tokens, o = {}) {
  const h = mk(t, o);
  h.add();
  await h.until(() => h.running(IMPL));
  if (tokens !== null) transcript(h, h.job(IMPL).session_id, tokens, o);
  await h.until(() => h.running(FIX));
  return h;
}

const sessionEvents = (h, id) => h.of("fix_session").filter((e) => e.job === id);

function assertResumed(h, tokens, limit = 100000) {
  assert.equal(h.calls("resume").length, 1);
  assert.equal(h.calls("resume")[0].job.id, FIX);
  assert.equal(h.calls("start", FIX).length, 0);
  const ev = sessionEvents(h, FIX);
  assert.equal(ev.length, 1);
  assert.deepEqual([ev[0].detail.resumed, ev[0].detail.tokens, ev[0].detail.limit], [true, tokens, limit]);
  assert.equal(ev[0].detail.text, `fix1 resumed: ${tokens} tokens < ${limit}`);
  const dispatched = h.of("dispatched").find((e) => e.job === FIX);
  assert.equal(dispatched.detail.how, "resume");
  assert.ok(ev[0].seq < dispatched.seq);
}

function assertFresh(h, tokens, text, limit = 100000) {
  assert.equal(h.calls("resume").length, 0);
  assert.equal(h.calls("start", FIX).length, 1);
  const ev = sessionEvents(h, FIX);
  assert.equal(ev.length, 1);
  assert.deepEqual([ev[0].detail.resumed, ev[0].detail.tokens, ev[0].detail.limit], [false, tokens, limit]);
  assert.equal(ev[0].detail.text, text);
  assert.ok(h.startedAfter[FIX].includes(FIX), "the event is written before the worker starts");
  assert.equal(h.of("dispatched").find((e) => e.job === FIX).detail.how, "start");
}

test("99,999 tokens: resumed", async (t) => {
  const h = await toFix(t, 99999);
  assertResumed(h, 99999);
  assert.deepEqual(sessionEvents(h, IMPL), []); // an implement job has no session to resume
  assert.equal(h.of("fix_session").length, 1); // and neither has the review
  h.check();
});

test("100,000 tokens: fresh", async (t) => {
  const h = await toFix(t, 100000);
  assertFresh(h, 100000, "fix1 fresh: 100000 tokens ≥ 100000");
  h.check();
});

test("150,000 tokens: fresh", async (t) => {
  const h = await toFix(t, 150000);
  assertFresh(h, 150000, "fix1 fresh: 150000 tokens ≥ 100000");
  // the fresh worker's brief: the task text, the findings, and where the earlier work is
  const brief = fs.readFileSync(h.job(FIX).brief, "utf8");
  const prev = h.job(IMPL);
  assert.ok(brief.includes("Do T1."), brief);
  assert.ok(brief.includes("## Findings to fix") && brief.includes("wrong in 1"), brief);
  assert.ok(brief.includes(`Earlier work on this task: brief ${prev.brief}, report ${prev.report}`), brief);
  h.check();
});

test("150,000 tokens then a rate-limit line: fresh, by the last real turn", async (t) => {
  const h = await toFix(t, 150000, { synthetic: true });
  assertFresh(h, 150000, "fix1 fresh: 150000 tokens ≥ 100000");
  h.check();
});

test("no transcript: fresh", async (t) => {
  const h = await toFix(t, null);
  assertFresh(h, null, "fix1 fresh: context size unknown");
  h.check();
});

test("a transcript with no usage line: fresh", async (t) => {
  const h = await toFix(t, 5000, { usage: false });
  assertFresh(h, null, "fix1 fresh: context size unknown");
  h.check();
});

test("a resume the backend refuses starts fresh, and the one event says so with the tokens read", async (t) => {
  const h = await toFix(t, 99999, { script: { ...TO_FIX, resume_fails: true } });
  assert.equal(h.calls("resume").length, 1);
  assert.equal(h.calls("start", FIX).length, 1);
  const ev = sessionEvents(h, FIX);
  assert.equal(ev.length, 1);
  assert.deepEqual([ev[0].detail.resumed, ev[0].detail.tokens, ev[0].detail.limit], [false, 99999, 100000]);
  assert.equal(ev[0].detail.text, "fix1 fresh: resume refused (99999 tokens < 100000)");
  assert.ok(h.startedAfter[FIX].includes(FIX));
  h.check();
});

test("every fix job with a session to resume gets one fix_session event; the round-4 fresh fixer gets none", async (t) => {
  const h = mk(t, { script: { implement1: worker(DONE), review1: worker(FINDINGS), fix1: worker(DONE) } });
  h.add();
  const fixes = () => h.q("SELECT * FROM jobs WHERE kind='fix' ORDER BY rowid");
  await h.until(() => fixes().length >= 4 && fixes()[3].state !== "pending", 600);
  const four = fixes().slice(0, 4);
  assert.deepEqual(four.map((j) => !!JSON.parse(j.detail).resume_of), [true, true, true, false]);
  assert.deepEqual(four.map((j) => sessionEvents(h, j.id).length), [1, 1, 1, 0]);
  assert.deepEqual([...new Set(h.of("fix_session").map((e) => e.job))].sort(), four.slice(0, 3).map((j) => j.id).sort());
  h.check();
});

test("engine.json fix_resume_max_tokens raises the limit: 150,000 tokens resumes under 200000", async (t) => {
  const h = await toFix(t, 150000, { config: { fix_resume_max_tokens: 200000 } });
  assertResumed(h, 150000, 200000);
  h.check();
});

test("loadConfig: fix_resume_max_tokens defaults to 100000, with and without an engine.json; a bad value throws", (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "efixc-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  assert.equal(policy.loadConfig(repo).fix_resume_max_tokens, 100000);
  fs.mkdirSync(path.join(repo, "docs/superpowers"), { recursive: true });
  const load = (o) => { fs.writeFileSync(path.join(repo, "docs/superpowers/engine.json"), JSON.stringify(o)); return policy.loadConfig(repo); };
  assert.equal(load({}).fix_resume_max_tokens, 100000);
  assert.equal(load({ fix_resume_max_tokens: 1 }).fix_resume_max_tokens, 1);
  for (const bad of [0, -5, 1.5, "100000", null, true]) {
    assert.throws(() => load({ fix_resume_max_tokens: bad }), { message: "engine.json fix_resume_max_tokens must be a positive integer" }, JSON.stringify(bad));
  }
});

test("a held worker's restart follows the same limit: 150,000 tokens is not resumed, and the fresh brief carries the held call", async (t) => {
  const h = mk(t, { script: { implement1: BUSY } });
  h.add();
  await h.until(() => h.running(IMPL));
  const held = h.job(IMPL);
  transcript(h, held.session_id, 150000);
  // the worker's push reaching the real hook
  const r = cp.spawnSync(process.execPath, [HOLD_BIN], { encoding: "utf8",
    input: JSON.stringify({ tool_name: "Bash", tool_input: { command: "git push origin main" }, cwd: h.wt, session_id: held.session_id }),
    env: { PATH: process.env.PATH, HOME: h.env.root, ENGINE_JOB: IMPL, ENGINE_PROJECT: PROJECT, ENGINE_DIR: h.env.engineDir, ENGINE_WORKTREE: h.wt } });
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "deny", r.stderr);
  await h.step();
  fs.mkdirSync(path.dirname(held.report), { recursive: true });
  fs.writeFileSync(held.report, report({ status: "blocked", commits: [], concerns: ["awaiting approval"] }));
  // inside the grace the report ends nothing: the job hands over once the grace has passed
  h.clock.t += core.HOLD_KEEP_TURN_S;
  await h.step(2);
  assert.equal(h.job(IMPL).state, "escalated");
  assert.equal(inbox.signal(h.eng.db, SPEC, "approve", undefined, h.clock.t).rc, 0);
  await h.until(() => h.running(RESUMED));
  assert.equal(h.calls("resume").length, 0);
  assert.equal(h.calls("start", RESUMED).length, 1);
  const ev = sessionEvents(h, RESUMED);
  assert.equal(ev.length, 1);
  assert.deepEqual([ev[0].detail.resumed, ev[0].detail.tokens], [false, 150000]);
  const brief = fs.readFileSync(h.job(RESUMED).brief, "utf8");
  assert.ok(brief.includes("## Held call"), brief);
  assert.ok(brief.includes("Bash: git push origin main"), brief);
  h.check();
});

// ---- leak check ----------------------------------------------------------------------------------------------------

test("leak check: the real engine directory was not touched", () => {
  const real = path.join(os.homedir(), ".local/state/agent-board/engine");
  assert.equal(fs.existsSync(real) && fs.readdirSync(real).some((f) => f.startsWith(`${PROJECT}.`)), false);
});
