"use strict";
// Today's path (TC_DESK=0): these tests pin the engine's own path; the desk's own tests are desk_*.test.js.
process.env.TC_DESK = "0";
// File passes (engine-keeps-going plan Task 3): one approval of a file hold lets any job of that spec write that file
// under that rule for an hour from the pass's creation; a Bash approval stays one exact call, used once.
// The hook is the real decision (hold.decide) in a child process with the job's ENGINE_* environment, at a chosen time.
// Isolation: a temp TC_ENGINE_DIR and TC_STATE (tmpEnv), the fake backend, temp directories for the worktree and the
// "main checkout"; nothing here reaches tmux.
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const { tmpEnv } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const rebuild = require("../lib/engine/rebuild");
const hold = require("../lib/engine/hold");
const dbm = require("../lib/engine/db");

const PROJECT = "fpass";
const SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const SPEC_B = "docs/superpowers/specs/2026-01-02-other-design.md";
const HELD = "demo:implement1:1";
const RESUMED = "demo:implement1:2";
const PROTECTED_REL = "docs/superpowers/improve/protected.txt";
const MIN = 60;

const REAL_ENGINE = path.join(os.homedir(), ".local/state/agent-board/engine");
const realList = () => { try { return fs.readdirSync(REAL_ENGINE).sort().join("\n"); } catch (_) { return ""; } };
const REAL_BEFORE = realList();

const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const BLOCKED = (id) => report({ status: "blocked", commits: [], concerns: [`awaiting approval ${id}`] });
const BUSY = [{ status: "busy", at: 1 }];
const task = (subject) => ({
  subject,
  description: `Do ${subject}.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\``,
});
const write = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };

// The fake backend plus raw events pushed by the test.
function wrap(inner, clock) {
  const extra = [];
  return {
    calls: inner.calls,
    start: (job) => inner.start(job),
    close: (h) => inner.close(h),
    usage: (h, opts) => inner.usage(h, opts),
    resume: (h, text, job) => inner.resume(h, text, job),
    push: (ev) => extra.push({ due: clock.t, make: () => ev }),
    poll() {
      const due = extra.filter((e) => e.due <= clock.t);
      for (const e of due) extra.splice(extra.indexOf(e), 1);
      return inner.poll().concat(due.map((e) => e.make()));
    },
  };
}

// `o.protected`: the worktree is a git repository (its own main checkout) with these lines in protected.txt.
function mk(t, o = {}) {
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "efp-"));
  write(wt, `${PLAN}.tasks.json`, JSON.stringify({ tasks: [task("T1")] }));
  write(wt, SPEC, "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  if (o.protected) {
    cp.execFileSync("git", ["-C", wt, "init", "-q", "-b", "main"]);
    write(wt, PROTECTED_REL, o.protected);
  }
  // the main checkout the worktree belongs to, as far as a write is concerned: a directory outside the worktree
  const main = path.join(env.root, "main");
  write(main, "docs/x.md", "a\nc\n");
  write(main, "docs/y.md", "a\n");
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: Math.floor(Date.now() / 1000) };
  const backend = wrap(fake.createBackend({ script: { implement1: BUSY }, now: () => clock.t }), clock);
  const eng = core.start({
    project: PROJECT, repo: wt, backend, tmuxCtl: ctl, now: () => clock.t,
    integrate: async () => ({ outcome: "merged" }), revert: async () => {}, finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
  });
  const h = { env, wt, main, clock, eng, db: eng.db, backend };
  Object.assign(h, {
    add: () => eng.addSpec({ id: SPEC, plan: PLAN, worktree: wt, branch: "spec-demo", integration: "keep", push: 0, batch: "b1" }),
    async step(n = 1) { for (let i = 0; i < n; i++) { clock.t += 5; await eng.tick(); assert.equal(eng.halted, null); } },
    async until(pred, max = 200) {
      for (let i = 0; i < max; i++) { if (pred()) return; await h.step(); }
      assert.fail(`not reached after ${max} ticks; events: ${h.events().map((e) => e.kind).join(" ")}`);
    },
    q: (sql, ...a) => h.db.prepare(sql).all(...a),
    events: () => h.q("SELECT * FROM events ORDER BY seq").map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    of: (kind) => h.events().filter((e) => e.kind === kind),
    spec: (id = SPEC) => h.q("SELECT * FROM specs WHERE id=?", id)[0],
    job: (id) => h.q("SELECT * FROM jobs WHERE id=?", id)[0],
    wait: () => inbox.openWaitFor(h.db, SPEC),
    signal: (answer, note) => assert.equal(inbox.signal(h.db, SPEC, answer, note, clock.t).rc, 0),
    approvals: () => h.q("SELECT * FROM inbox WHERE source='approval' ORDER BY id").map((r) => ({ ...r, payload: JSON.parse(r.payload) })),
    passes: () => h.q("SELECT * FROM holds ORDER BY created_at"),
    running: (id) => !!h.job(id) && h.job(id).state === "running",
    check: () => { const r = rebuild.check(PROJECT); assert.deepEqual(r.diffs, []); assert.equal(r.rc, 0); },
  });
  t.after(() => { eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return h;
}

// The worker's tool call reaching the PreToolUse decision at the time `now`, with the job's environment (`env` overrides).
const HOOK_AT = `const hold = require(${JSON.stringify(path.join(__dirname, "..", "lib", "engine", "hold.js"))});
let s = ""; process.stdin.on("data", (c) => { s += c; }); process.stdin.on("end", () => {
  let r;
  try { r = hold.decide(null, JSON.parse(s), process.env, Number(process.env.HOOK_NOW)); } catch (e) { r = { decision: "deny", reason: "check failed: " + e.message }; }
  process.stdout.write(JSON.stringify(r) + "\\n"); });`;
function hookAt(h, jobId, call, now, env = {}) {
  const job = h.job(jobId);
  const input = { tool_name: call.tool, tool_input: call.input, cwd: h.wt, ...(job && job.session_id ? { session_id: job.session_id } : {}) };
  const r = cp.spawnSync(process.execPath, ["-e", HOOK_AT], { input: JSON.stringify(input), encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: h.env.root, ENGINE_JOB: jobId, ENGINE_PROJECT: PROJECT, ENGINE_DIR: h.env.engineDir,
      ENGINE_WORKTREE: h.wt, HOOK_NOW: String(now), ...env } });
  assert.equal(r.status, 0, r.stderr);
  const d = JSON.parse(r.stdout);
  return { decision: d.decision, reason: d.reason, id: d.hold_id };
}

const edit = (file, from = "a", to = "b") => ({ tool: "Edit", input: { file_path: file, old_string: from, new_string: to } });
const bash = (command) => ({ tool: "Bash", input: { command, description: "as the model wrote it" } });
const real = (p) => path.join(fs.realpathSync(path.dirname(p)), path.basename(p));

// The held worker does as the deny reason says: it writes its report (blocked) and stops.
async function stopWorker(h, jobId, id) {
  const j = h.job(jobId);
  write("/", j.report, BLOCKED(id));
  h.backend.push({ handle: { job: j.id, window: j.window, pane: j.pane }, type: "status", state: "ready", updatedAt: h.clock.t,
    tool: null, lastToolAt: null, turnStartedAt: h.clock.t });
  await h.step();
  // inside the grace neither ends the held job: it hands over once the grace has passed
  h.clock.t += core.HOLD_KEEP_TURN_S;
  await h.step(2);
}

// A running implement job whose worker made `callOf(h)`: the hook denied it and the core parked the spec.
async function held(t, callOf, o = {}) {
  const h = mk(t, o);
  h.add();
  await h.until(() => h.running(HELD));
  const call = callOf(h);
  const r = hookAt(h, HELD, call, h.clock.t);
  assert.equal(r.decision, "deny", r.reason);
  await h.step();
  assert.equal(h.spec().state, "awaiting_you");
  return { h, id: r.id, call };
}
// ... and the user approved it: the resumed job runs and the pass exists.
async function approved(t, callOf, o = {}) {
  const x = await held(t, callOf, o);
  await stopWorker(x.h, HELD, x.id);
  x.h.signal("approve");
  await x.h.until(() => x.h.running(RESUMED));
  const passes = x.h.passes();
  assert.equal(passes.length, 1);
  return { ...x, pass: passes[0] };
}
const X = (h) => edit(path.join(h.main, "docs/x.md"));

// ---- a file pass: (spec, rule, realpath), one hour from its creation --------------------------------------------------

test("a reworded edit of the approved path passes within 3600 s of the pass's creation and is held after", async (t) => {
  const { h, id, pass } = await approved(t, X);
  const file = path.join(h.main, "docs/x.md");
  assert.deepEqual({ hold_id: pass.hold_id, spec: pass.spec, tool: pass.tool, rule: pass.rule, path: pass.path },
    { hold_id: id, spec: SPEC, tool: "Edit", rule: "write_outside", path: real(file) });
  assert.equal(pass.expires_at, pass.created_at + 3600);
  // a second job of the spec edits the same file with other strings, 10 min later
  const reworded = edit(file, "c", "d");
  assert.notEqual(hold.callHash(reworded.tool, reworded.input), pass.call_hash);
  const at10 = hookAt(h, RESUMED, reworded, pass.created_at + 10 * MIN);
  assert.deepEqual([at10.decision, at10.id], ["allow", id]);
  const used = h.of("hold_pass_used");
  assert.equal(used.length, 1);
  assert.deepEqual({ job: used[0].job, spec: used[0].spec, hold: used[0].detail.hold, rule: used[0].detail.rule, path: used[0].detail.path },
    { job: RESUMED, spec: SPEC, hold: id, rule: "write_outside", path: real(file) });
  // again at 59 min, and one second before the hour is up
  assert.equal(hookAt(h, RESUMED, edit(file, "e", "f"), pass.created_at + 59 * MIN).decision, "allow");
  assert.equal(hookAt(h, RESUMED, reworded, pass.created_at + 3599).decision, "allow");
  assert.equal(h.of("hold_pass_used").length, 3);
  assert.equal(h.approvals().length, 1);
  // 61 min after the pass was created: held, with a new approval row
  const late = hookAt(h, RESUMED, reworded, pass.created_at + 61 * MIN);
  assert.equal(late.decision, "deny");
  assert.notEqual(late.id, id);
  const rows = h.approvals();
  assert.equal(rows.length, 2);
  assert.deepEqual({ hold_id: rows[1].payload.hold_id, rule: rows[1].payload.rule, path: rows[1].payload.path },
    { hold_id: late.id, rule: "write_outside", path: real(file) });
  assert.equal(h.passes().length, 1);
  await h.step();
  assert.equal(h.wait().step, `core:hold:${late.id}`);
  h.check();
});

test("the pass allows the exact held call too, more than once", async (t) => {
  const { h, call, pass } = await approved(t, X);
  assert.equal(hookAt(h, RESUMED, call, pass.created_at + 1).decision, "allow");
  assert.equal(hookAt(h, RESUMED, call, pass.created_at + 2).decision, "allow");
  assert.equal(h.of("hold_pass_used").length, 2);
  h.check();
});

test("another path under the same rule is held", async (t) => {
  const { h, id, pass } = await approved(t, X);
  const other = hookAt(h, RESUMED, edit(path.join(h.main, "docs/y.md")), pass.created_at + MIN);
  assert.equal(other.decision, "deny");
  assert.notEqual(other.id, id);
  assert.equal(h.approvals()[1].payload.rule, "write_outside");
  assert.equal(h.of("hold_pass_used").length, 0);
  h.check();
});

test("the same path under another rule is held: a write_outside pass does not cover an improve_protected call", async (t) => {
  const { h, pass } = await approved(t, X);
  assert.equal(pass.rule, "write_outside");
  // the same file seen from a job whose worktree is the main checkout itself, where the file is protected
  cp.execFileSync("git", ["-C", h.main, "init", "-q", "-b", "main"]);
  write(h.main, PROTECTED_REL, "docs/x.md\n");
  const r = hookAt(h, RESUMED, X(h), pass.created_at + MIN, { ENGINE_WORKTREE: h.main });
  assert.equal(r.decision, "deny", "the pass was made for another rule");
  const row = h.approvals()[1].payload;
  assert.deepEqual([row.rule, row.path], ["improve_protected:0", pass.path]);
  assert.equal(h.of("hold_pass_used").length, 0);
});

test("the same path under another rule is held: an improve_protected pass does not cover a write_outside call, nor a changed protected list", async (t) => {
  const P = (h) => edit(path.join(h.wt, "docs/p.md"));
  const { h, pass } = await approved(t, P, { protected: "docs/p.md\n" });
  assert.deepEqual([pass.rule, pass.path, pass.tool], ["improve_protected:0", real(path.join(h.wt, "docs/p.md")), "Edit"]);
  // the pass works for its own rule
  assert.equal(hookAt(h, RESUMED, edit(path.join(h.wt, "docs/p.md"), "c", "d"), pass.created_at + MIN).decision, "allow");
  // the same file from a job whose worktree is elsewhere: write_outside
  const outside = hookAt(h, RESUMED, P(h), pass.created_at + MIN, { ENGINE_WORKTREE: h.main });
  assert.equal(outside.decision, "deny");
  assert.deepEqual([h.approvals()[1].payload.rule, h.approvals()[1].payload.path], ["write_outside", pass.path]);
  // the protected list changed: the rule id no longer matches, so the user is asked again
  write(h.wt, PROTECTED_REL, "docs/first.md\ndocs/p.md\n");
  const moved = hookAt(h, RESUMED, P(h), pass.created_at + MIN);
  assert.equal(moved.decision, "deny");
  assert.deepEqual([h.approvals()[2].payload.rule, h.approvals()[2].payload.path], ["improve_protected:1", pass.path]);
  assert.equal(h.of("hold_pass_used").length, 1);
});

test("another spec's job is held", async (t) => {
  const { h, pass } = await approved(t, X);
  // a job of another spec (the rows and their events, as the core writes them)
  const OTHER = "other:implement1:1";
  dbm.tx(h.db, () => {
    const spec = { ...h.spec(), id: SPEC_B, position: 9, state: "done", outcome: "kept" };
    const job = { ...h.job(RESUMED), id: OTHER, spec: SPEC_B, state: "done" };
    dbm.put(h.db, "specs", spec);
    dbm.put(h.db, "jobs", job);
    dbm.event(h.db, { spec: SPEC_B, kind: "spec_added", ts: h.clock.t, rows: [{ table: "specs", row: spec }, { table: "jobs", row: job }] });
  });
  const r = hookAt(h, OTHER, edit(path.join(h.main, "docs/x.md"), "c", "d"), pass.created_at + MIN);
  assert.equal(r.decision, "deny");
  const row = h.approvals()[1];
  assert.deepEqual([row.spec, row.payload.rule, row.payload.path], [SPEC_B, "write_outside", pass.path]);
  assert.equal(h.of("hold_pass_used").length, 0);
  // the spec the pass was made for still has it
  assert.equal(hookAt(h, RESUMED, edit(path.join(h.main, "docs/x.md"), "c", "d"), pass.created_at + MIN).decision, "allow");
  h.check();
});

test("a symlink to the approved file resolves to the same pass; a path that only looks the same (a different realpath) is held", async (t) => {
  // the approved path goes through a directory symlink: <root>/cur -> v1
  const viaCur = (h) => {
    write(h.env.root, "v1/x.md", "a\n");
    write(h.env.root, "v2/x.md", "a\n");
    fs.symlinkSync(path.join(h.env.root, "v1"), path.join(h.env.root, "cur"));
    return edit(path.join(h.env.root, "cur/x.md"));
  };
  const { h, id, call, pass } = await approved(t, viaCur);
  const root = fs.realpathSync(h.env.root);
  assert.equal(pass.path, path.join(root, "v1/x.md"));
  // a symlink to the approved file, and the file by its real name
  fs.symlinkSync(path.join(h.env.root, "v1/x.md"), path.join(h.env.root, "link.md"));
  assert.deepEqual(hookAt(h, RESUMED, edit(path.join(h.env.root, "link.md"), "c", "d"), pass.created_at + MIN).id, id);
  assert.equal(hookAt(h, RESUMED, edit(path.join(root, "v1/x.md"), "c", "d"), pass.created_at + MIN).decision, "allow");
  // the same words, another file: cur now points at v2
  fs.unlinkSync(path.join(h.env.root, "cur"));
  fs.symlinkSync(path.join(h.env.root, "v2"), path.join(h.env.root, "cur"));
  const moved = hookAt(h, RESUMED, call, pass.created_at + MIN);
  assert.equal(moved.decision, "deny", "the exact held call, but its file is another one now");
  assert.equal(h.approvals()[1].payload.path, path.join(root, "v2/x.md"));
  assert.equal(h.of("hold_pass_used").length, 2);
  h.check();
});

test("a file pass does not allow a Bash call, and a write tool with another name on the approved path uses it", async (t) => {
  const { h, pass } = await approved(t, X);
  const file = path.join(h.main, "docs/x.md");
  assert.equal(hookAt(h, RESUMED, bash(`rm -rf ${h.main}/docs`), pass.created_at + MIN).decision, "deny");
  assert.equal(hookAt(h, RESUMED, { tool: "Write", input: { file_path: file, content: "new" } }, pass.created_at + MIN).decision, "allow");
});

// ---- no pass is born expired ---------------------------------------------------------------------------------------

test("a pass from an answer held 2 h is valid for 3600 s from its creation", async (t) => {
  const { h, id, call } = await held(t, X);
  await stopWorker(h, HELD, id);
  // a lead-run spec has the turn: the answer is stored on the wait and applied when the turn is free
  h.eng.addSpec({ id: SPEC_B, plan: PLAN, runner: "lead", state: "running", position: 9 });
  h.signal("approve");
  await h.step();
  assert.equal(h.of("answer_held").length, 1);
  assert.equal(h.spec().state, "awaiting_you");
  const answered = h.q("SELECT answered_at FROM waits WHERE step=?", `core:hold:${id}`)[0].answered_at;
  assert.ok(answered);
  assert.equal(h.passes().length, 0);
  // two hours later the lead's spec ends
  h.clock.t = answered + 7200 - 5;
  dbm.tx(h.db, () => {
    const row = { ...h.spec(SPEC_B), state: "done", outcome: "kept" };
    dbm.put(h.db, "specs", row);
    dbm.event(h.db, { spec: SPEC_B, kind: "spec_done", ts: h.clock.t, rows: [{ table: "specs", row }] });
  });
  await h.until(() => h.running(RESUMED));
  const pass = h.passes()[0];
  assert.ok(pass.created_at >= answered + 7200, `created ${pass.created_at - answered} s after the answer`);
  assert.equal(pass.expires_at, pass.created_at + 3600);
  assert.equal(hookAt(h, RESUMED, call, answered + 7200 + 60).decision, "allow");
  assert.equal(hookAt(h, RESUMED, call, pass.created_at + 3601).decision, "deny");
  h.check();
});

// ---- a Bash pass: the exact call, once -------------------------------------------------------------------------------

const PUSH = () => bash("git push origin main");

test("a Bash pass allows its exact call once, then the call is held again", async (t) => {
  const { h, id, call, pass } = await approved(t, PUSH);
  assert.deepEqual([pass.tool, pass.rule, pass.path, pass.used_at], ["Bash", "git_push", null, null]);
  assert.equal(pass.expires_at, pass.created_at + 3600);
  const first = hookAt(h, RESUMED, { ...call, input: { ...call.input, description: "retried, worded differently" } }, pass.created_at + MIN);
  assert.deepEqual([first.decision, first.id], ["allow", id]);
  assert.equal(h.passes()[0].used_at, pass.created_at + MIN);
  const second = hookAt(h, RESUMED, call, pass.created_at + MIN + 1);
  assert.equal(second.decision, "deny");
  assert.notEqual(second.id, id);
  assert.equal(h.of("hold_pass_used").length, 1);
  h.check();
});

test("a Bash pass does not allow a different command", async (t) => {
  const { h, call, pass } = await approved(t, PUSH);
  assert.equal(hookAt(h, RESUMED, bash("git push origin main --force"), pass.created_at + MIN).decision, "deny");
  assert.equal(hookAt(h, RESUMED, bash("git push origin other"), pass.created_at + MIN).decision, "deny");
  assert.equal(h.passes()[0].used_at, null);
  assert.equal(hookAt(h, RESUMED, call, pass.created_at + MIN).decision, "allow");
});

// ---- calls dropped behind the first hold of a job --------------------------------------------------------------------

test("a second file call on the approved path dropped as job already held needs no second question; a dropped call on another path is asked when retried", async (t) => {
  const { h, id } = await held(t, X);
  const same = edit(path.join(h.main, "docs/x.md"), "c", "d");
  const other = edit(path.join(h.main, "docs/y.md"));
  // the worker goes on after the first deny: both calls are denied and dropped behind the first hold
  const d1 = hookAt(h, HELD, same, h.clock.t);
  const d2 = hookAt(h, HELD, other, h.clock.t);
  assert.deepEqual([d1.decision, d2.decision], ["deny", "deny"]);
  await h.step();
  const skipped = h.of("hold_skipped");
  assert.deepEqual(skipped.map((e) => ({ hold: e.detail.hold, behind: e.detail.behind, reason: e.detail.reason, rule: e.detail.rule, path: e.detail.path, call_hash: e.detail.call_hash })), [
    { hold: d1.id, behind: id, reason: "job already held", rule: "write_outside", path: real(path.join(h.main, "docs/x.md")), call_hash: hold.callHash(same.tool, same.input) },
    { hold: d2.id, behind: id, reason: "job already held", rule: "write_outside", path: real(path.join(h.main, "docs/y.md")), call_hash: hold.callHash(other.tool, other.input) },
  ]);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM waits")[0].n, 1);
  await stopWorker(h, HELD, id);
  h.signal("approve");
  await h.until(() => h.running(RESUMED));
  const pass = h.passes()[0];
  // the resumed worker makes the dropped calls again
  assert.equal(hookAt(h, RESUMED, same, pass.created_at + MIN).decision, "allow");
  assert.equal(h.approvals().length, 3, "no new approval row for the approved path");
  const again = hookAt(h, RESUMED, other, pass.created_at + MIN);
  assert.equal(again.decision, "deny");
  await h.step();
  assert.equal(h.spec().state, "awaiting_you");
  assert.equal(h.wait().step, `core:hold:${again.id}`);
  assert.equal(h.wait().question, `Edit: ${path.join(h.main, "docs/y.md")}`);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM waits")[0].n, 2);
  h.check();
});

// ---- an old database -------------------------------------------------------------------------------------------------

test("a database created before this change opens, gains the columns and its old pass rows still work for their exact call", (t) => {
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "efp-old-"));
  t.after(() => { env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  const OLD_HOLDS = "CREATE TABLE IF NOT EXISTS holds(hold_id TEXT PRIMARY KEY, spec TEXT, job TEXT, call_hash TEXT, tool TEXT, input TEXT, created_at REAL, expires_at REAL, used_at REAL);";
  const oldSchema = dbm.SCHEMA.split("\n").map((l) => (/^CREATE TABLE IF NOT EXISTS holds\(/.test(l) ? OLD_HOLDS : l)).join("\n");
  assert.ok(oldSchema.includes(OLD_HOLDS));
  const now = 1000000;
  const file = path.join(env.root, "elsewhere", "x.txt");
  const calls = { push: bash("git push origin main"), write: { tool: "Write", input: { file_path: file, content: "x" } } };
  fs.mkdirSync(env.engineDir, { recursive: true });
  const old = new DatabaseSync(paths.dbPath(PROJECT));
  old.exec(oldSchema);
  const ins = (table, row) => {
    const keys = Object.keys(row);
    old.prepare(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(...keys.map((k) => row[k]));
    old.prepare("INSERT INTO events (ts, spec, job, kind, detail) VALUES (?,?,?,?,?)").run(now, SPEC, null, "seed", JSON.stringify({ rows: [{ table, row }] }));
  };
  ins("jobs", { id: HELD, spec: SPEC, kind: "implement", task: 1, state: "running", attempt: 1 });
  for (const [id, c] of Object.entries(calls)) {
    ins("holds", { hold_id: `old-${id}`, spec: SPEC, job: HELD, call_hash: hold.callHash(c.tool, c.input), tool: c.tool, input: JSON.stringify(c.input),
      created_at: now, expires_at: now + 3600, used_at: null });
  }
  assert.deepEqual(old.prepare("PRAGMA table_info(holds)").all().map((c) => c.name).filter((n) => n === "rule" || n === "path"), []);
  old.close();

  const d = dbm.open(PROJECT);
  t.after(() => d.close());
  assert.deepEqual(d.prepare("PRAGMA table_info(holds)").all().map((c) => c.name),
    ["hold_id", "spec", "job", "call_hash", "tool", "input", "created_at", "expires_at", "used_at", "rule", "path"]);
  assert.deepEqual(d.prepare("SELECT hold_id, rule, path FROM holds ORDER BY hold_id").all().map((r) => ({ ...r })),
    [{ hold_id: "old-push", rule: null, path: null }, { hold_id: "old-write", rule: null, path: null }]);
  const henv = { ENGINE_JOB: HELD, ENGINE_PROJECT: PROJECT, ENGINE_DIR: env.engineDir, ENGINE_WORKTREE: wt };
  const decide = (c, at) => hold.decide(d, { tool_name: c.tool, tool_input: c.input, cwd: wt }, henv, at);
  // an old file pass is its exact call, once: it has no rule and no path to cover anything else
  assert.equal(decide({ tool: "Write", input: { file_path: file, content: "other words" } }, now + 60).decision, "deny");
  assert.deepEqual(decide(calls.write, now + 60), { decision: "allow", hold_id: "old-write" });
  assert.equal(decide(calls.write, now + 61).decision, "deny");
  assert.deepEqual(decide(calls.push, now + 60), { decision: "allow", hold_id: "old-push" });
  assert.equal(decide(calls.push, now + 61).decision, "deny");
  const r = rebuild.check(PROJECT);
  assert.deepEqual(r.diffs, []);
  assert.equal(r.rc, 0);
});

test("a database made now has the two columns in the same place as a migrated one", (t) => {
  const env = tmpEnv();
  t.after(() => env.restore());
  const d = dbm.open(PROJECT);
  t.after(() => d.close());
  assert.deepEqual(d.prepare("PRAGMA table_info(holds)").all().map((c) => c.name),
    ["hold_id", "spec", "job", "call_hash", "tool", "input", "created_at", "expires_at", "used_at", "rule", "path"]);
});

// ---- leak check ----------------------------------------------------------------------------------------------------

test("leak check: the real engine directory was not touched", () => {
  assert.equal(realList(), REAL_BEFORE, "the real engine dir has the same files as before the tests");
  assert.equal(fs.existsSync(REAL_ENGINE) && fs.readdirSync(REAL_ENGINE).some((f) => f.startsWith(`${PROJECT}.`)), false);
});
