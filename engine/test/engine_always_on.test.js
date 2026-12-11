"use strict";
// The always-on loop (S1 part b): `queue.run` with alwaysOn keeps ticking after the queue finished, calls onFinished once
// per queue_finished, and ends only on a stop row (0) or a halt (1). In-process: core + queue.run on the fake backend with an injected clock, a temp
// TC_ENGINE_DIR and a stub tmux-ctl. Nothing here opens ~/.local/state/agent-board, tmux or Discord.
process.env.TC_DESK = "0"; // lead lines are published as with no desk; a test that needs the desk passes desk: true
delete process.env.TC_DESK_LEADS;
delete process.env.TC_DESK_LINGER_S;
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
const policy = require("../lib/engine/policy");
const queue = require("../lib/engine/queue");
const rebuild = require("../lib/engine/rebuild");
const desk = require("../lib/desk");

const PROJECT = "alwayson";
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
const readLines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const T0 = Date.UTC(2026, 0, 1, 20, 0, 0) / 1000;
const MIN = 60;
const yieldLoop = () => new Promise((r) => setImmediate(r));
const QUIT = new Error("the test is over");

// o.specs: {one: {tasks, script}, two: ...}, as engine_queue_parking.test.js: one plan and one scripted worker set per
// spec. The pause between two ticks moves the clock by h.dt and yields to the event loop, so a `queue.run` that idles
// lets the test look at it; h.quit ends such a loop (its pause throws).
function mk(t, o = {}) {
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "eidle-"));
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
  const loops = [];
  const h = { env, wt, clock, dt: 5, quit: false, fin: [], finals: [] };
  const start = () => {
    const eng = core.start({
      project: PROJECT, repo: wt, backend, now: () => clock.t, tmuxCtl: ctl, report: o.report,
      integrate: async (s) => ({ outcome: `kept ${s.branch}` }), revert: async () => {}, finalize: async (s, outcome) => { h.finals.push([s.id, outcome]); },
      tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"),
      sleep: async () => { if (h.quit) throw QUIT; clock.t += h.dt; await yieldLoop(); },
      desk: o.desk, deskModel: { call: () => ({ error: "no model in this test" }) }, deskLead: { occupied: () => ({ busy: true }) },
    });
    const finish = eng.finish;
    eng.finish = async (...a) => { const r = await finish(...a); h.fin.push(r); return r; }; // every answer the loop got
    return eng;
  };
  h.eng = start();
  Object.assign(h, {
    enqueue: (name, payload = {}) => queue.enqueue(h.eng.db, spec(name), { runner: "engine", integration: "keep", push: 0, batch: "b1", worktree: wt, branch: `spec-${name}`, plan: plan(name), ...payload }, clock.t),
    // one tick by hand, as queue.run makes it
    async step(n = 1, dt = 5) { for (let i = 0; i < n; i++) { clock.t += dt; await queue.step(h.eng, PROJECT); assert.equal(h.eng.halted, null); } },
    async stepUntil(pred, what, max = 600) {
      for (let i = 0; i < max; i++) { if (pred()) return; await h.step(); }
      assert.fail(`not reached after ${max} ticks: ${what}; events: ${h.kinds().join(" ")}`);
    },
    // the loop of `engine start`: l.rc is its code once it resolved
    run(opts = {}) {
      const l = { rc: undefined, err: null };
      l.p = queue.run(h.eng, { project: PROJECT, ...opts }).then((rc) => { l.rc = rc; }, (e) => { l.err = e; });
      loops.push(l);
      return l;
    },
    // lets a running loop work until pred holds
    async until(pred, what, max = 50000) {
      for (let i = 0; i < max; i++) { if (pred()) return; await yieldLoop(); }
      assert.fail(`not reached: ${what}; events: ${h.kinds().join(" ")}`);
    },
    // n more turns of the loop (each ends with one finish())
    async turns(n) { const to = h.fin.length + n; await h.until(() => h.fin.length >= to, `${n} more turns of the loop`); return h.fin.slice(to - n, to); },
    // a new engine on the same database, as `engine start` after a kill: lead.begin, resume
    async restart() { h.eng.stop(); h.eng = start(); lead.begin(PROJECT, h.eng.db); await h.eng.resume(); },
    events: () => h.eng.db.prepare("SELECT * FROM events ORDER BY seq").all().map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    kinds: () => h.events().map((e) => e.kind).filter((k) => !/^(inbox_|timer_fired$|deadline$|step_|job_session$)/.test(k)),
    of: (kind, id) => h.events().filter((e) => e.kind === kind && (id === undefined || e.spec === id)),
    spec: (id) => h.eng.db.prepare("SELECT * FROM specs WHERE id=?").get(id),
    wait: (id) => inbox.openWaitFor(h.eng.db, id),
    stopRow: () => inbox.insert(h.eng.db, { source: "user", source_id: `stop:${h.clock.t}`, kind: "stop", payload: {} }, h.clock.t),
    signal: (id, answer = "approve") => inbox.signal(h.eng.db, id, answer, undefined, clock.t),
    texts: () => readLines(path.join(env.engineDir, `${PROJECT}.lead.jsonl`)).map((l) => l.text),
    cards: (type) => readLines(path.join(env.state, "feed", `${PROJECT}.jsonl`)).filter((l) => l.kind === "card").map((l) => l.card).filter((c) => !type || c.type === type),
    parked: (id) => { const s = h.spec(id) || {}; return s.state === "awaiting_you" && s.outcome === null; },
    done: (id) => (h.spec(id) || {}).state === "done",
    // nothing of a queue's end is in the database
    noEnd() {
      assert.deepEqual(h.events().map((e) => e.kind).filter((k) => /^(parked_failed|queue_finished)$/.test(k)), []);
      assert.deepEqual(h.eng.db.prepare("SELECT key FROM steps WHERE kind='metrics_record_parked' OR (kind='metrics_record' AND spec IN (SELECT id FROM specs WHERE state<>'done'))").all().map((r) => r.key), []); // a park records nothing; a spec that ended (answered) is recorded
    },
  });
  t.after(async () => {
    h.quit = true;
    await Promise.all(loops.map((l) => l.p));
    h.eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true });
  });
  return h;
}


const loop = (h) => {
  const calls = { n: 0 };
  const l = h.run({ alwaysOn: true, onFinished: () => { calls.n++; } });
  return { l, calls };
};
const ticks = (h) => { let n = 0; const tick = h.eng.tick; h.eng.tick = async (...a) => { n++; return tick.apply(h.eng, a); }; return () => n; };

test("keeps ticking with no queue", async (t) => {
  const h = mk(t, { specs: { one: {} } });
  const count = ticks(h);
  const { l, calls } = loop(h);
  await h.until(() => count() >= 5 || l.rc !== undefined, "5 ticks");
  assert.equal(l.rc, undefined);
  assert.ok(count() >= 5);
  assert.equal(calls.n, 0);
  h.stopRow();
  await h.until(() => l.rc !== undefined || l.err, "resolve");
  assert.equal(l.rc, 0);
});

test("queue finished once per queue", async (t) => {
  const h = mk(t, { specs: { one: {}, two: {} } });
  const count = ticks(h);
  const { l, calls } = loop(h);
  h.enqueue("one");
  await h.until(() => calls.n === 1 || l.rc !== undefined, "first queue finished");
  const at = count();
  await h.until(() => count() >= at + 6 || l.rc !== undefined, "6 more idle ticks");
  assert.equal(calls.n, 1);
  assert.equal(l.rc, undefined);
  h.enqueue("two");
  await h.until(() => calls.n === 2 || l.rc !== undefined, "second queue finished");
  assert.equal(h.of("queue_finished").length, 2);
  const at2 = count();
  await h.until(() => count() >= at2 + 3 || l.rc !== undefined, "3 more idle ticks");
  assert.equal(calls.n, 2);
  h.stopRow();
  await h.until(() => l.rc !== undefined || l.err, "resolve");
  assert.equal(l.rc, 0);
});

test("a queue finished before this start is not announced", async (t) => {
  const h = mk(t, { specs: { one: {} } });
  h.enqueue("one");
  const first = loop(h);
  await h.until(() => first.calls.n === 1 || first.l.rc !== undefined, "queue finished");
  h.stopRow();
  await h.until(() => first.l.rc !== undefined || first.l.err, "resolve");
  await h.restart();
  const { l, calls } = loop(h);
  await h.turns(5);
  assert.equal(calls.n, 0);
  h.quit = true;
  await l.p;
});

test("engine stop ends the loop", async (t) => {
  const h = mk(t, { specs: { one: {} } });
  const { l } = loop(h);
  await h.turns(3);
  h.stopRow();
  await h.until(() => l.rc !== undefined || l.err, "resolve");
  assert.equal(l.rc, 0);
  assert.equal(h.of("engine_stopped").length, 1);
});

test("halted returns 1", async (t) => {
  const h = mk(t, { specs: { one: {} } });
  const { l } = loop(h);
  await h.turns(2);
  Object.defineProperty(h.eng, "halted", { get: () => new Error("boom") });
  await h.until(() => l.rc !== undefined || l.err, "resolve");
  assert.equal(l.rc, 1);
});

test("preflight with nothing queued is 0", async (t) => {
  const env = tmpEnv(); // an empty project: no database, nothing queued
  t.after(() => env.restore());
  const out = []; const err = [];
  const rc = await cli.main(["start", "--preflight", "--project", PROJECT], { out: (s) => out.push(s), err: (s) => err.push(s), cwd: os.tmpdir() });
  assert.deepEqual([rc, err.join("")], [0, ""]);
});
