"use strict";
// Task 8 (engine-keeps-going): `metrics record` runs once when an engine-run spec ends, as a child the tick does not wait
// for, with a kill timer. In-process core + queue.step on the fake backend with an injected clock; opts.spawnMetrics
// returns a fake child, so no tmux-ctl runs. The stub tmux-ctl only answers `metrics start`. Nothing here opens
// ~/.local/state/agent-board, tmux or Discord.
process.env.TC_DESK = "0";
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "AGENT_BOARD_LEAD"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { tmpEnv } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const queue = require("../lib/engine/queue");

const PROJECT = "mrec";
const spec = (n) => `docs/superpowers/specs/2026-01-01-${n}-design.md`;
const plan = (n) => `docs/superpowers/plans/2026-01-01-${n}.md`;
const [S1, S2] = ["one", "two"].map(spec);
const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const PASS = report({ verdict: "pass", findings: [] });
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 3 }, { status: "ready", at: 5 }];
const GOOD = { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) };
const task = (meta = {}) => ({
  subject: "T1",
  description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"], ...meta })}\n\`\`\``,
});
const T0 = Date.UTC(2026, 0, 1, 20, 0, 0) / 1000;

// A fake child: kill() records its signal; the test (or a timer) emits `exit`.
function child() {
  const c = new EventEmitter();
  c.stderr = new EventEmitter();
  c.killed = null;
  c.kill = (sig) => { c.killed = sig; return true; };
  return c;
}

function mk(t, o = {}) {
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "emrec-"));
  for (const d of ["plans", "specs"]) fs.mkdirSync(path.join(wt, "docs/superpowers", d), { recursive: true });
  for (const n of ["one", "two"]) {
    fs.writeFileSync(path.join(wt, `${plan(n)}.tasks.json`), JSON.stringify({ tasks: [o.gated && n === "one" ? task({ userGate: true }) : task()] }));
    fs.writeFileSync(path.join(wt, spec(n)), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  }
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: T0 };
  const spawned = [];
  const h = { env, wt, ctl, clock, spawned };
  const start = () => core.start({
    project: PROJECT, repo: wt, backend: fake.createBackend({ script: GOOD, now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
    integrate: async (s) => ({ outcome: `kept ${s.branch}` }), revert: async () => {}, finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
    spawnMetrics: (cmd, args, so) => { const c = child(); const r = { cmd, args, so, child: c }; spawned.push(r); if (o.onSpawn) o.onSpawn(r); return c; },
    metricsTimeoutMs: o.timeoutMs,
  });
  h.eng = start();
  h.restart = async () => { h.eng.stop(); h.eng = start(); await h.eng.resume(); }; // a new engine on the same database
  Object.assign(h, {
    enqueue: (name, payload = {}) => queue.enqueue(h.eng.db, spec(name), { runner: "engine", integration: "keep", push: 0, batch: "b1", worktree: wt, branch: `spec-${name}`, plan: plan(name), ...payload }, clock.t),
    async step(n = 1) { for (let i = 0; i < n; i++) { clock.t += 5; await queue.step(h.eng, PROJECT); assert.equal(h.eng.halted, null); } },
    async until(pred, what, max = 600) {
      for (let i = 0; i < max; i++) { if (pred()) return; await h.step(); }
      assert.fail(`not reached after ${max} ticks: ${what}`);
    },
    spec: (id) => h.eng.db.prepare("SELECT * FROM specs WHERE id=?").get(id),
    done: (id) => (h.spec(id) || {}).state === "done",
    parked: (id) => { const s = h.spec(id) || {}; return s.state === "awaiting_you" && s.outcome === null; },
    steps: () => h.eng.db.prepare("SELECT * FROM steps WHERE kind LIKE 'metrics_record%' ORDER BY key").all(),
    step1: (key) => h.eng.db.prepare("SELECT * FROM steps WHERE key=?").get(key),
    events: (kind) => h.eng.db.prepare("SELECT * FROM events WHERE kind=? ORDER BY seq").all(kind),
  });
  t.after(() => { h.eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return h;
}
const tick = () => new Promise((r) => setImmediate(r));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// Mutation: "await the child inside the tick" -> the ending tick takes 3 s and the step is `done` at once.
test("the tick that ends a spec does not wait for the record", async (t) => {
  const h = mk(t, { onSpawn: (r) => { setTimeout(() => r.child.emit("exit", 0, null), 3000); } });
  h.enqueue("one");
  h.enqueue("two");
  let ending = 0;
  for (let i = 0; i < 600 && !h.done(S1); i++) {
    const t0 = Date.now();
    await h.step();
    ending = Date.now() - t0; // the last one is the tick that ended the spec
  }
  assert.ok(h.done(S1));
  assert.ok(ending < 1000, `the ending tick took ${ending} ms`);
  const key = `metrics_record:${S1}`;
  assert.equal(h.step1(key).state, "intent");
  assert.equal(h.spawned.length, 1);
  const sp = h.spawned[0];
  assert.equal(sp.cmd, h.ctl, "the command is the engine's tmux-ctl");
  assert.deepEqual(sp.args.slice(0, 6), ["metrics", "record", S1, "--batch", "b1", "--outcome"]);
  assert.deepEqual([sp.args[6], sp.args[7], sp.args[9]], ["kept spec-one", "--budget", "--engine-jobs"]);
  assert.equal(sp.args.length, 11);
  assert.ok(Array.isArray(JSON.parse(sp.args[8]).attempts) && typeof JSON.parse(sp.args[10]) === "object");
  assert.equal(sp.so.cwd, h.wt, "the record runs in the engine's repo");
  assert.deepEqual([sp.so.env.TC_ENGINE_DIR, sp.so.env.TC_STATE], [h.env.engineDir, h.env.state], "in the engine's own state directory");
  assert.deepEqual(sp.so.stdio, ["ignore", "ignore", "pipe"]);
  await h.step();
  assert.notEqual(h.spec(S2).state, "queued", "the next queued spec starts on the next tick");
  await pause(3200);
  assert.equal(h.step1(key).state, "done");
});

// Mutation: "drop the kill timer" -> the step stays at intent.
test("a record that runs past the limit is killed and failed", async (t) => {
  const h = mk(t, { timeoutMs: 200 });
  h.enqueue("one");
  await h.until(() => h.done(S1), "the spec done");
  assert.equal(h.spawned.length, 1);
  await pause(450);
  assert.equal(h.spawned[0].child.killed, "SIGKILL");
  const s = h.step1(`metrics_record:${S1}`);
  assert.equal(s.state, "failed");
  assert.equal(JSON.parse(s.result).error, "metrics record: timed out after 0.2 s");
  assert.equal(h.events("step_failed").length, 1);
  assert.equal(h.events("spec_parked").length + h.events("awaiting_you").length, 0, "nothing parks");
  assert.deepEqual([h.spec(S1).state, h.spec(S1).outcome], ["done", "kept spec-one"]);
  assert.equal(await h.eng.finish(), true, "the queue ends normally");
});

test("a failing record is a failed step and nothing else", async (t) => {
  const h = mk(t);
  h.enqueue("one");
  await h.until(() => h.done(S1), "the spec done");
  h.spawned[0].child.stderr.emit("data", Buffer.from("boom: no usage\nsecond line\n"));
  h.spawned[0].child.emit("exit", 1, null);
  const s = h.step1(`metrics_record:${S1}`);
  assert.equal(s.state, "failed");
  assert.equal(JSON.parse(s.result).error, "metrics record: boom: no usage");
  assert.deepEqual([h.spec(S1).state, h.spec(S1).outcome], ["done", "kept spec-one"]);
});

test("a park records nothing", async (t) => {
  const h = mk(t, { gated: true });
  h.enqueue("one");
  await h.until(() => h.parked(S1), "the spec parked");
  await h.step(5);
  assert.deepEqual(h.steps(), []);
  assert.equal(h.spawned.length, 0);
});

test("no batch: nothing is recorded", async (t) => {
  const h = mk(t);
  h.enqueue("one", { batch: "" });
  await h.until(() => h.done(S1), "the spec done");
  await h.step(3);
  assert.equal(h.spawned.length, 0);
});

test("a dropped engine-run spec is recorded once with its drop outcome", async (t) => {
  const h = mk(t, { gated: true });
  h.enqueue("one");
  await h.until(() => h.parked(S1), "the spec parked");
  assert.deepEqual(queue.drop(h.eng.db, S1, "not wanted", h.clock.t), { rc: 0 });
  await h.until(() => h.done(S1), "the drop applied");
  await h.step(3);
  assert.equal(h.spawned.length, 1);
  assert.equal(h.spawned[0].args[6], "not wanted");
  assert.deepEqual(h.steps().map((s) => [s.key, s.kind]), [[`metrics_record:${S1}`, "metrics_record"]]);
});

// Mutation: remove the `have.state === "done"` guard in recordMetrics -> the replayed end spawns a second child.
test("one record per spec end: a spec whose step is done is not recorded again by a replay", async (t) => {
  const h = mk(t);
  h.enqueue("one");
  await h.until(() => h.done(S1), "the spec done");
  h.spawned[0].child.emit("exit", 0, null);
  assert.equal(h.step1(`metrics_record:${S1}`).state, "done");
  // the replay: the engine died after the record's step was done and before the spec's end was written, so the new
  // engine finds `integrated` with no `spec_done` and applies the end again
  h.eng.stop();
  const db = new (require("node:sqlite").DatabaseSync)(path.join(h.env.engineDir, `${PROJECT}.sqlite`));
  db.exec("UPDATE specs SET state='integrating', outcome=NULL WHERE state='done'; DELETE FROM events WHERE kind='spec_done'");
  db.close();
  await h.restart();
  await h.until(() => h.done(S1), "the end applied again");
  await h.step(5);
  assert.equal(h.spawned.length, 1, "no second record");
  assert.equal(h.step1(`metrics_record:${S1}`).state, "done");
});

// Mutation: "the stop record is a spawnSync" -> spawnMetrics is never called.
test("engine stop records each parked spec once, through the non-blocking helper", async (t) => {
  const h = mk(t, { gated: true });
  h.enqueue("one");
  await h.until(() => h.parked(S1), "the spec parked");
  const wait = h.eng.db.prepare("SELECT id FROM waits WHERE spec=? AND answered_at IS NULL").get(S1);
  const fin = h.eng.finish({ force: true });
  await tick();
  assert.equal(h.spawned.length, 1);
  assert.match(h.spawned[0].args[6], /^failed — awaiting you: /);
  let settled = false;
  fin.then(() => { settled = true; });
  await pause(50);
  assert.equal(settled, false, "finish waits for the record in flight");
  h.spawned[0].child.emit("exit", 0, null);
  assert.equal(await fin, true);
  const s = h.step1(`metrics_record:${S1}:parked:${wait.id}`);
  assert.deepEqual([s.kind, s.state], ["metrics_record_parked", "done"]);
  assert.equal(await h.eng.finish({ force: true }), true);
  assert.equal(h.spawned.length, 1);
});

test("the engine does not exit with a record in flight: finish() returns true only after it settled", async (t) => {
  const h = mk(t, { timeoutMs: 300 });
  h.enqueue("one");
  await h.until(() => h.done(S1), "the spec done");
  let settled = false;
  const fin = h.eng.finish().then((r) => { settled = true; return r; });
  await pause(100);
  assert.equal(settled, false, "the record is still running");
  assert.equal(await fin, true, "bounded by the limit");
  assert.equal(h.step1(`metrics_record:${S1}`).state, "failed");
});

test("a record left at intent by a kill runs again at resume", async (t) => {
  const h = mk(t);
  h.enqueue("one");
  await h.until(() => h.done(S1), "the spec done");
  assert.equal(h.step1(`metrics_record:${S1}`).state, "intent");
  // the kill: the old engine stops with its child unfinished; a new one on the same database resumes
  h.eng.stop();
  assert.equal(h.spawned.length, 1);
  const eng2 = core.start({
    project: PROJECT, repo: h.wt, backend: fake.createBackend({ script: GOOD, now: () => h.clock.t }), now: () => h.clock.t,
    tmuxCtl: (() => { const p = path.join(h.env.root, "tmux-ctl-has"); fs.writeFileSync(p, "#!/bin/sh\n[ \"$1 $2\" = \"metrics has\" ] && exit 1\necho fresh\n", { mode: 0o755 }); return p; })(),
    integrate: async () => ({}), revert: async () => {}, finalize: async () => {}, tell: () => {}, notify: () => {},
    transcriptRoot: path.join(h.env.root, "transcripts"), sleep: async () => {},
    spawnMetrics: (cmd, args) => { const c = child(); h.spawned.push({ cmd, args, child: c }); return c; },
  });
  t.after(() => eng2.stop());
  await eng2.resume();
  assert.equal(h.spawned.length, 2);
  assert.deepEqual(h.spawned[1].args.slice(0, 3), ["metrics", "record", S1]);
  assert.equal(h.spawned[1].args[6], "kept spec-one");
  h.spawned[1].child.emit("exit", 0, null);
  assert.equal(eng2.db.prepare("SELECT state FROM steps WHERE key=?").get(`metrics_record:${S1}`).state, "done");
});

test("leak check: the real engine directory was not touched", () => {
  const real = path.join(os.homedir(), ".local/state/agent-board/engine");
  assert.equal(fs.existsSync(real) && fs.readdirSync(real).some((f) => f.startsWith(`${PROJECT}.`)), false);
});
