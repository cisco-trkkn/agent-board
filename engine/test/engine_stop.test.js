"use strict";
// `tmux-ctl engine stop` (engine-keeps-going Task 6): one inbox row ends an idle engine on purpose. In-process: core +
// queue.run + cli.main on the fake backend with an injected clock, a temp TC_ENGINE_DIR and a stub tmux-ctl. Nothing here
// opens ~/.local/state/agent-board, tmux or Discord.
process.env.TC_DESK = "0";
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const cli = require("../lib/engine/cli");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const lead = require("../lib/engine/lead");
const queue = require("../lib/engine/queue");

const PROJECT = "stopt";
const spec = (name) => `docs/superpowers/specs/2026-01-01-${name}-design.md`;
const plan = (name) => `docs/superpowers/plans/2026-01-01-${name}.md`;
const [S1, S2] = ["one", "two"].map(spec);
const GATE = "user gate: task 1 T1";
const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const PASS = report({ verdict: "pass", findings: [] });
const worker = (text, k = 1) => [{ status: "busy", at: k }, { report: text, at: 3 * k }, { status: "ready", at: 5 * k }];
const GOOD = (k) => ({ implement1: worker(DONE, k), review1: worker(PASS, k), final_review: worker(PASS, k) });
const task = (meta = {}) => ({
  subject: "T1",
  description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"], ...meta })}\n\`\`\``,
});
const GATED = [task({ userGate: true })];
const T0 = Date.UTC(2026, 0, 1, 20, 0, 0) / 1000;
const yieldLoop = () => new Promise((r) => setImmediate(r));
const readLines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

function mk(t, o) {
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "estop-"));
  for (const d of ["plans", "specs"]) fs.mkdirSync(path.join(wt, "docs/superpowers", d), { recursive: true });
  for (const n of Object.keys(o.specs)) {
    fs.writeFileSync(path.join(wt, `${plan(n)}.tasks.json`), JSON.stringify({ tasks: o.specs[n].tasks || [task()] }));
    fs.writeFileSync(path.join(wt, spec(n)), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  }
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, `#!/bin/sh\necho "$@" >> "${env.root}/ctl.log"\necho fresh\nexit 0\n`, { mode: 0o755 });
  const clock = { t: T0 };
  let cur = null;
  const script = new Proxy({}, { get: (_, key) => ((o.specs[cur] || {}).script || GOOD(1))[key] });
  const inner = fake.createBackend({ script, now: () => clock.t });
  const backend = { ...inner, start: (job) => { cur = String(job.id).split(":")[0]; return inner.start(job); } };
  const h = { env, wt, clock, quit: false, loops: [] };
  const start = () => core.start({
    project: PROJECT, repo: wt, backend, now: () => clock.t, tmuxCtl: ctl,
    integrate: async (s) => ({ outcome: `kept ${s.branch}` }), revert: async () => {}, finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"),
    sleep: async () => { if (h.quit) throw new Error("the test is over"); clock.t += 5; await yieldLoop(); },
   
  });
  h.eng = start();
  Object.assign(h, {
    enqueue: (name) => queue.enqueue(h.eng.db, spec(name), { runner: "engine", integration: "keep", push: 0, batch: "b1", worktree: wt, branch: `spec-${name}`, plan: plan(name) }, clock.t),
    async step(n = 1) { for (let i = 0; i < n; i++) { clock.t += 5; await queue.step(h.eng, PROJECT); assert.equal(h.eng.halted, null); } },
    async stepUntil(pred, what, max = 600) {
      for (let i = 0; i < max; i++) { if (pred()) return; await h.step(); }
      assert.fail(`not reached: ${what}; events: ${h.kinds().join(" ")}`);
    },
    run() {
      const l = { rc: undefined, err: null };
      l.p = queue.run(h.eng, { project: PROJECT }).then((rc) => { l.rc = rc; }, (e) => { l.err = e; });
      h.loops.push(l);
      return l;
    },
    async until(pred, what, max = 50000) {
      for (let i = 0; i < max; i++) { if (pred()) return; await yieldLoop(); }
      assert.fail(`not reached: ${what}; events: ${h.kinds().join(" ")}`);
    },
    async restart() { h.eng.stop(); h.eng = start(); lead.begin(PROJECT, h.eng.db); await h.eng.resume(); },
    // `engine stop` through the command line, with this project's lock held by this process
    async stop() {
      const out = []; const err = [];
      const rc = await cli.main(["stop", "--project", PROJECT], { out: (s) => out.push(s), err: (s) => err.push(s), cwd: wt });
      return { rc, out: out.join("\n"), err: err.join("") };
    },
    rows: () => h.eng.db.prepare("SELECT * FROM inbox WHERE source='user' AND kind='stop' ORDER BY id").all(),
    events: () => h.eng.db.prepare("SELECT * FROM events ORDER BY seq").all().map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    kinds: () => h.events().map((e) => e.kind).filter((k) => !/^(inbox_|timer_fired$|deadline$|step_|job_session$)/.test(k)),
    of: (kind) => h.events().filter((e) => e.kind === kind),
    spec: (id) => h.eng.db.prepare("SELECT * FROM specs WHERE id=?").get(id),
    wait: (id) => inbox.openWaitFor(h.eng.db, id),
    parked: (id) => { const s = h.spec(id) || {}; return s.state === "awaiting_you" && s.outcome === null; },
    texts: () => readLines(path.join(env.engineDir, `${PROJECT}.lead.jsonl`)).map((l) => l.text),
  });
  t.after(async () => {
    h.quit = true;
    await Promise.all(h.loops.map((l) => l.p));
    h.eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true });
  });
  return h;
}

test("stop with no engine exits 1", async (t) => {
  const env = tmpEnv();
  t.after(() => env.restore());
  const run = async () => {
    const out = []; const err = [];
    const rc = await cli.main(["stop", "--project", PROJECT], { out: (s) => out.push(s), err: (s) => err.push(s), cwd: os.tmpdir() });
    return { rc, out: out.join(""), err: err.join("") };
  };
  let r = await run(); // no database
  assert.deepEqual([r.rc, r.err, r.out], [1, `engine: stop: no engine is running for ${PROJECT}\n`, ""]);
  assert.equal(fs.existsSync(path.join(env.engineDir, `${PROJECT}.db`)), false, "no database was created");
  // a database with no live lock
  const h = mk(t, { specs: { one: { tasks: GATED } } });
  h.eng.stop();
  r = await h.stop();
  assert.deepEqual([r.rc, r.err], [1, `engine: stop: no engine is running for ${PROJECT}\n`]);
  h.eng = core.start({ project: PROJECT, repo: h.wt, backend: fake.createBackend({ script: {} }), tell: () => {}, notify: () => {} }); // for the cleanup
});

test("stop with a running spec is refused", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED }, two: { script: GOOD(100) } } });
  h.enqueue("one"); h.enqueue("two");
  await h.stepUntil(() => h.parked(S1) && (h.spec(S2) || {}).state === "running", "one parked, two at work");
  const r = await h.stop();
  assert.deepEqual([r.rc, r.err, h.rows().length], [1, `engine: stop: ${S2} is running: stop ends an idle engine; skip or drop it first\n`, 0]);
  h.eng.db.prepare("UPDATE specs SET state='queued' WHERE id=?").run(S2);
  assert.match((await h.stop()).err, new RegExp(`${S2} is queued: stop ends`));
  h.eng.db.prepare("UPDATE specs SET state='integrating' WHERE id=?").run(S2);
  assert.match((await h.stop()).err, new RegExp(`${S2} is integrating: stop ends`));
  // mutation: name the active states without final_review -> the stop is asked and nothing happens
  h.eng.db.prepare("UPDATE specs SET state='final_review' WHERE id=?").run(S2);
  const f = await h.stop();
  assert.deepEqual([f.rc, f.err], [1, `engine: stop: ${S2} is final_review: stop ends an idle engine; skip or drop it first\n`]);
  assert.equal(h.rows().length, 0);
});

test("stop ends an idle engine with its parked specs failed and the lead line", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED } } });
  h.enqueue("one");
  const l = h.run();
  await h.until(() => h.parked(S1) || l.rc !== undefined, "the spec parked");
  const r = await h.stop();
  assert.deepEqual([r.rc, r.out, h.rows().length], [0, "stop asked", 1]);
  assert.match(h.rows()[0].source_id, /^stop:[0-9a-f-]{36}$/);
  await h.until(() => l.rc !== undefined || l.err, "queue.run to resolve");
  assert.equal(l.err, null);
  assert.equal(l.rc, 0);
  assert.deepEqual([h.spec(S1).state, h.spec(S1).outcome], ["awaiting_you", `failed — awaiting you: ${GATE}`]);
  assert.equal(h.wait(S1).question, GATE, "the wait is still open");
  const fin = h.of("queue_finished"); const stopped = h.of("engine_stopped");
  assert.equal(fin.length, 1);
  assert.equal(stopped.length, 1);
  assert.ok(fin[0].seq < stopped[0].seq, "engine_stopped comes after queue_finished");
  assert.deepEqual([stopped[0].detail.by, stopped[0].detail.text], ["user", "by the user"]);
  assert.equal(h.texts().at(-1), "[Engine] stopped: by the user");
  assert.equal(h.eng.stopAsked, true);
  h.eng.stop();
  assert.equal(fs.existsSync(path.join(h.env.engineDir, `${PROJECT}.lock`)), false, "the lock file is gone");
});

// Mutation: "the drain-time idle check is removed" -> the row is accepted and the engine ends with a spec at work.
test("a stop drained after a spec became active is dropped", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED }, two: { script: GOOD(100) } } });
  h.enqueue("one"); h.enqueue("two");
  await h.stepUntil(() => h.parked(S1) && (h.spec(S2) || {}).state === "running", "one parked, two at work");
  inbox.insert(h.eng.db, { source: "user", source_id: "stop:late", kind: "stop", payload: {} }, Date.now() / 1000);
  await h.step();
  const row = h.eng.db.prepare("SELECT state, reason FROM inbox WHERE source_id='stop:late'").get();
  assert.deepEqual({ ...row }, { state: "dropped", reason: "not idle" });
  assert.equal(h.eng.stopAsked, false);
  assert.equal(h.of("queue_finished").length + h.of("parked_failed").length + h.of("engine_stopped").length, 0);
  assert.equal(h.parked(S1), true);
});

// Mutation: "queue.run keeps stopAsked after finish says false" -> the engine ends when the new spec is done.
test("a stop accepted while idle is cancelled once a spec becomes active", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED }, two: { script: GOOD(1) } } });
  h.enqueue("one");
  await h.stepUntil(() => h.parked(S1), "the spec parked");
  assert.equal((await h.stop()).rc, 0);
  await h.step();
  assert.equal(h.eng.stopAsked, true, "the stop was accepted");
  h.enqueue("two");
  const l = h.run();
  await h.until(() => (h.spec(S2) || {}).state === "done" || l.rc !== undefined, "the second spec done");
  for (let i = 0; i < 20; i++) await yieldLoop();
  assert.equal(l.rc, undefined, "the engine keeps idling");
  assert.equal(h.eng.stopAsked, false);
  assert.equal(h.of("queue_finished").length + h.of("parked_failed").length + h.of("engine_stopped").length, 0);
  assert.equal(h.parked(S1), true);
});

test("two stops end the queue once", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED } } });
  h.enqueue("one");
  await h.stepUntil(() => h.parked(S1), "the spec parked");
  assert.equal((await h.stop()).rc, 0);
  assert.equal((await h.stop()).rc, 0);
  assert.equal(h.rows().length, 2);
  const l = h.run();
  await h.until(() => l.rc !== undefined || l.err, "queue.run to resolve");
  assert.equal(l.rc, 0);
  assert.equal(h.of("queue_finished").length, 1);
  assert.equal(h.of("engine_stopped").length, 1);
  assert.equal(h.of("parked_failed").length, 1);
  assert.deepEqual(h.texts().filter((x) => /stopped/.test(x)), ["[Engine] stopped: by the user"]);
});

// Mutation: "the start-time check is removed" -> the old row ends the engine.
test("a stop row older than this start is dropped as stale", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED } } });
  h.enqueue("one");
  inbox.insert(h.eng.db, { source: "user", source_id: "stop:old", kind: "stop", payload: {} }, T0 - 60);
  await h.stepUntil(() => h.parked(S1), "the spec parked");
  const row = h.eng.db.prepare("SELECT state, reason FROM inbox WHERE source_id='stop:old'").get();
  assert.deepEqual({ ...row }, { state: "dropped", reason: "stale stop" });
  assert.equal(h.eng.stopAsked, false);
  await h.step(3);
  assert.equal(h.of("queue_finished").length, 0);
  assert.equal(await h.eng.finish(), false, "the engine keeps running");
});

test("a stopped spec resumes on a signal and a start", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED } } });
  h.enqueue("one");
  await h.stepUntil(() => h.parked(S1), "the spec parked");
  assert.equal((await h.stop()).rc, 0);
  const l = h.run();
  await h.until(() => l.rc !== undefined || l.err, "the stop");
  assert.equal(l.rc, 0);
  h.eng.stop();
  const sig = [];
  assert.equal(await cli.main(["signal", S1, "approve", "--project", PROJECT], { out: (x) => sig.push(x), err: (x) => sig.push(x), cwd: h.wt }), 0, sig.join());
  await h.restart();
  assert.equal(h.eng.stopAsked, false);
  const l2 = h.run();
  await h.until(() => l2.rc !== undefined || l2.err, "the resumed queue");
  assert.equal(l2.err, null);
  assert.equal(l2.rc, 0);
  assert.deepEqual([h.spec(S1).state, h.spec(S1).outcome], ["done", "kept spec-one"]);
});

test("engine with no subcommand lists pause, unpause and stop at the end of its usage line", async () => {
  const err = [];
  assert.equal(await cli.main([], { out: () => {}, err: (s) => err.push(s), cwd: os.tmpdir() }), 2);
  assert.match(err.join(""), /\|note\|pause\|unpause\|stop> \.\.\.\n$/);
});

test("leak check: the real engine directory was not touched", () => {
  const real = path.join(os.homedir(), ".local/state/agent-board/engine");
  assert.equal(fs.existsSync(real) && fs.readdirSync(real).some((f) => f.startsWith(`${PROJECT}.`)), false);
});
