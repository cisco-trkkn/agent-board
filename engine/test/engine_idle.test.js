"use strict";
// The engine idles while specs wait on the user (engine-keeps-going, user decision A1): with nothing runnable and a spec
// parked, `queue.run` keeps ticking, an answer resumes the spec, and the queue's end is written only at a true end or
// through finish({ force: true }). In-process: core + queue.run on the fake backend with an injected clock, a temp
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

const PROJECT = "idlet";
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

// Mutation: "finish fails the parked specs whenever nothing is runnable" (the behaviour before A1) -> the loop resolves.
test("a queue whose only open spec is parked does not end", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED } } });
  h.enqueue("one");
  const l = h.run();
  await h.until(() => h.parked(S1) || l.rc !== undefined, "the spec parked");
  const answers = await h.turns(20);
  assert.equal(l.rc, undefined, "queue.run has not resolved");
  assert.equal(l.err, null);
  assert.deepEqual(answers, Array(20).fill(false), "finish() said false on each of the 20 turns");
  assert.deepEqual([h.spec(S1).state, h.spec(S1).outcome], ["awaiting_you", null]);
  assert.equal(h.wait(S1).question, GATE);
  h.noEnd();
  assert.deepEqual(h.texts(), [`[Engine] awaiting you: ${S1}: ${GATE}`], "no idle line");
  assert.deepEqual(queue.unfinished(h.eng.db), [S1]);
});

// Mutation: "the idle loop stops draining the inbox" -> the spec stays parked and the loop never resolves.
test("an answer that arrives while the engine idles is applied on the next tick", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED } } });
  h.enqueue("one");
  const l = h.run();
  await h.until(() => h.parked(S1) || l.rc !== undefined, "the spec parked");
  await h.turns(5);
  assert.equal(l.rc, undefined);
  const seq = h.events().at(-1).seq;
  const turn = h.fin.length;
  assert.deepEqual(h.signal(S1), { rc: 0 });
  await h.until(() => h.fin.length > turn + 1, "one whole turn after the answer");
  assert.equal(h.of("signal", S1).filter((e) => e.seq > seq).length, 1, "applied within one tick");
  await h.until(() => l.rc !== undefined || l.err, "queue.run to resolve");
  assert.equal(l.rc, 0);
  assert.deepEqual([h.spec(S1).state, h.spec(S1).outcome], ["done", "kept spec-one"]);
  assert.equal(h.of("queue_finished").length, 1);
  assert.equal(h.of("parked_failed").length, 0);
  assert.deepEqual(h.finals, [[S1, "kept spec-one"]]);
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

// Mutation: "the desk is not served while idling" -> the tap stays in the inbox and the loop never resolves.
test("a desk tap answers an idling engine", async (t) => {
  const h = mk(t, { desk: true, specs: { one: { tasks: GATED } } });
  h.enqueue("one");
  const l = h.run();
  await h.until(() => h.cards("question").length === 1 || l.rc !== undefined, "the question card");
  await h.turns(5);
  assert.equal(l.rc, undefined);
  assert.equal(h.parked(S1), true);
  const q = h.cards("question")[0];
  assert.deepEqual(q.buttons.map((b) => b.label), ["approve", "deny", "fail"]);
  inbox.insert(h.eng.db, { source: "button", source_id: "b1", kind: "tap", payload: { custom_id: q.buttons[0].custom_id, message_id: "m", author_id: "1" } }, h.clock.t);
  await h.until(() => l.rc !== undefined || l.err, "queue.run to resolve");
  assert.equal(l.rc, 0);
  assert.deepEqual([h.spec(S1).state, h.spec(S1).outcome], ["done", "kept spec-one"]);
  assert.equal(h.of("queue_finished").length, 1);
  assert.equal(h.cards("question").length, 1);
});

// Mutation: "staleWaits runs only while a spec is at work" -> no stale_wait during the idle.
test("reminders continue while idling: stale_wait at 30, 90 and 150 min", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED } } });
  h.enqueue("one");
  const l = h.run();
  await h.until(() => h.parked(S1) || l.rc !== undefined, "the spec parked");
  const asked = h.wait(S1).asked_at;
  h.dt = 5 * MIN;
  await h.until(() => h.clock.t >= asked + 155 * MIN || l.rc !== undefined, "155 minutes of idling");
  assert.equal(l.rc, undefined, "still idling");
  assert.deepEqual(h.of("stale_wait", S1).map((e) => e.detail.age_min), [30, 90, 150]);
  assert.equal(h.parked(S1), true);
  h.noEnd();
});

// Mutation: "the loop ends once a spec finishes and nothing is runnable" -> it resolves with the second still parked.
test("two parked specs: answering one finishes it and the engine goes on idling for the other", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED }, two: { tasks: GATED } } });
  h.enqueue("one"); h.enqueue("two");
  const l = h.run();
  await h.until(() => (h.parked(S1) && h.parked(S2)) || l.rc !== undefined, "both specs parked");
  assert.deepEqual(h.signal(S2), { rc: 0 });
  await h.until(() => h.done(S2) || l.rc !== undefined, "the answered spec done");
  const answers = await h.turns(20);
  assert.equal(l.rc, undefined, "queue.run has not resolved");
  assert.deepEqual(answers, Array(20).fill(false));
  assert.equal(h.spec(S2).outcome, "kept spec-two");
  assert.deepEqual([h.spec(S1).state, h.spec(S1).outcome], ["awaiting_you", null]);
  h.noEnd();
  // the other one answered: the true end, once
  assert.deepEqual(h.signal(S1), { rc: 0 });
  await h.until(() => l.rc !== undefined || l.err, "queue.run to resolve");
  assert.equal(l.rc, 0);
  assert.equal(h.of("queue_finished").length, 1);
  assert.equal(h.of("parked_failed").length, 0);
});

// Mutation: "a spec that failed keeps the engine up" -> the loop never resolves.
test("a parked spec answered fail ends the queue when nothing else is left", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED } } });
  h.enqueue("one");
  const l = h.run();
  await h.until(() => h.parked(S1) || l.rc !== undefined, "the spec parked");
  await h.turns(3);
  assert.deepEqual(h.signal(S1, "fail"), { rc: 0 });
  await h.until(() => l.rc !== undefined || l.err, "queue.run to resolve");
  assert.equal(l.rc, 0);
  assert.equal(h.spec(S1).state, "done");
  assert.match(h.spec(S1).outcome, /^failed/);
  assert.equal(h.of("queue_finished").length, 1);
  assert.equal(h.of("parked_failed").length, 0);
});

// Mutations: "a restarted engine parks the spec again" -> a second awaiting_you event and lead line; "the desk cards
// every open wait at start" -> a second question card; "OPEN drops a parked spec" -> the preflight exits 1.
test("a restart while idling idles again and repeats no line", async (t) => {
  const h = mk(t, { desk: true, specs: { one: { tasks: GATED } } });
  h.enqueue("one");
  await h.stepUntil(() => h.parked(S1), "the spec parked");
  for (let i = 0; i < 5; i++) { await h.step(); assert.equal(await h.eng.finish(), false); }
  const asked = () => [h.of("awaiting_you").length, h.cards("question").length, h.texts().filter((x) => x.startsWith("[Engine] awaiting you")).length];
  assert.deepEqual(asked(), [1, 1, 1]);
  const wait = h.wait(S1).id;
  // the kill: the lock is free, and the preflight of `tmux-ctl engine start` finds work
  h.eng.stop();
  require("node:child_process").execFileSync("git", ["init", "-q", h.wt]); // the preflight refuses a folder outside the project's repo
  const err = [];
  assert.equal(await cli.main(["start", "--preflight", "--project", PROJECT], { out: () => {}, err: (s) => err.push(s), cwd: h.wt, stdin: () => "" }), 0, err.join(""));
  h.eng = { stop() {} }; // restart() stops the old one
  await h.restart();
  for (let i = 0; i < 20; i++) { await h.step(); assert.equal(await h.eng.finish(), false); }
  assert.deepEqual(asked(), [1, 1, 1]);
  assert.equal(h.wait(S1).id, wait);
  assert.deepEqual([h.spec(S1).state, h.spec(S1).outcome], ["awaiting_you", null]);
  h.noEnd();
  // and it still takes the answer
  assert.deepEqual(h.signal(S1), { rc: 0 });
  await h.stepUntil(() => h.done(S1), "the answered spec done");
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

// Always-on: the loop outlives the queue and ends on a stop row. Mutation: "finish is false whenever a spec ever parked" -> the queue never finishes.
test("with nothing parked and nothing queued the engine idles until stopped", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED }, two: {} } });
  h.enqueue("one"); h.enqueue("two");
  const l = h.run({ alwaysOn: true });
  await h.until(() => (h.parked(S1) && h.done(S2)) || l.rc !== undefined, "one parked, two done");
  assert.equal(l.rc, undefined);
  assert.deepEqual(h.signal(S1), { rc: 0 });
  await h.until(() => h.of("queue_finished").length === 1 || l.rc !== undefined, "the queue finished");
  await h.turns(5);
  assert.equal(l.rc, undefined, "the loop idles after the queue");
  h.stopRow();
  await h.until(() => l.rc !== undefined || l.err, "queue.run to resolve");
  assert.equal(l.rc, 0);
  assert.deepEqual([S1, S2].map((s) => h.spec(s).outcome), ["kept spec-one", "kept spec-two"]);
  assert.equal(h.of("queue_finished").length, 1);
  assert.deepEqual(queue.unfinished(h.eng.db), []);
});

// Ruling F9: the keep-up predicate is the engine's own parked specs, as failParked and heldSpecs. Mutation: "any spec in
// awaiting_you keeps the engine up" -> the loop never resolves.
test("a parked lead-run spec alone does not keep the engine up", async (t) => {
  const h = mk(t, { specs: { one: {} } });
  h.enqueue("one");
  h.eng.addSpec({ id: S2, plan: plan("two"), runner: "lead", state: "awaiting_you", position: 5 });
  inbox.openWait(h.eng.db, { spec: S2, step: "core:step:x", question: "q", kind: "cannot_tell", recommendation: policy.ASK_DEFAULTS.cannot_tell }, h.clock.t);
  const l = h.run();
  await h.until(() => l.rc !== undefined || l.err, "queue.run to resolve");
  assert.equal(l.rc, 0);
  assert.deepEqual([h.spec(S2).state, h.spec(S2).outcome], ["awaiting_you", null]);
  assert.equal(h.of("queue_finished").length, 1);
});

// Mutation: "the desk linger holds the engine while it is busy at all" is today's; "the linger never ends" -> no resolve.
test("the desk linger does not keep an ended queue open past LINGER_S", async (t) => {
  const h = mk(t, { desk: true, specs: { one: {} } });
  h.enqueue("one");
  await h.stepUntil(() => h.done(S1), "the spec done");
  inbox.insert(h.eng.db, { source: "user", source_id: "m1", kind: "message", payload: { text: "status", message_id: "1", author_id: "1", reply_card: null } }, h.clock.t);
  await h.step();
  const last = h.of("desk").at(-1).ts;
  const l = h.run();
  await h.until(() => l.rc !== undefined || l.err, "queue.run to resolve");
  assert.equal(l.rc, 0);
  assert.equal(h.of("queue_finished").length, 1);
  assert.ok(h.of("queue_finished")[0].ts < last + desk.LINGER_S(), "the queue's end did not wait for the linger");
  assert.ok(h.clock.t >= last + desk.LINGER_S(), "the engine lingered");
  assert.ok(h.clock.t <= last + desk.LINGER_S() + 3 * h.dt, `it ended with the linger: ${h.clock.t - last} s after the last desk event`);
});

// The seam `engine stop` uses (Task 6). Mutations: "force is ignored" -> finish({force}) is false and nothing is failed;
// "force closes the wait" -> the wait assertion; "force writes the end every time" -> a second queue_finished.
test("finish({ force: true }) fails the parked specs with their waits kept and writes one queue_finished", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED } }, report: async () => "docs/superpowers/reports/2026-01-01-queue.md" });
  h.enqueue("one");
  await h.stepUntil(() => h.parked(S1), "the spec parked");
  await h.step();
  assert.equal(await h.eng.finish(), false, "not forced: it idles");
  h.noEnd();
  assert.equal(await h.eng.finish({ force: true }), true);
  assert.deepEqual([h.spec(S1).state, h.spec(S1).outcome], ["awaiting_you", `failed — awaiting you: ${GATE}`]);
  assert.equal(h.wait(S1).question, GATE, "the wait is still open");
  assert.equal(h.of("parked_failed", S1).length, 1);
  assert.deepEqual(h.of("queue_finished").map((e) => e.detail.report), ["docs/superpowers/reports/2026-01-01-queue.md"]);
  assert.ok(h.of("parked_failed", S1)[0].seq < h.of("queue_finished")[0].seq);
  const step = h.eng.db.prepare("SELECT kind, state FROM steps WHERE key=?").get(`metrics_record:${S1}:parked:${h.wait(S1).id}`);
  assert.deepEqual([step.kind, step.state], ["metrics_record_parked", "done"]);
  assert.equal(await h.eng.finish({ force: true }), true);
  assert.equal(await h.eng.finish(), true, "a spec the end has failed no longer keeps the engine up");
  assert.equal(h.of("queue_finished").length, 1);
  assert.equal(h.of("parked_failed").length, 1);
  assert.deepEqual(queue.unfinished(h.eng.db), []);
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

// Mutation: "force skips the nothing-runnable check" -> the parked spec is failed while another one is at work.
test("finish({ force: true }) with a running spec returns false and writes nothing", async (t) => {
  const h = mk(t, { specs: { one: { tasks: GATED }, two: { script: GOOD(100) } } });
  h.enqueue("one"); h.enqueue("two");
  await h.stepUntil(() => h.parked(S1) && h.of("dispatched", S2).length === 1, "one parked, two at work");
  const seq = h.events().at(-1).seq;
  assert.equal(await h.eng.finish({ force: true }), false);
  assert.equal(h.events().at(-1).seq, seq, "no event was written");
  assert.deepEqual([h.spec(S1).state, h.spec(S1).outcome], ["awaiting_you", null]);
  h.noEnd();
  // a queued spec holds it back too
  const g = mk(t, { desk: true, specs: { one: { tasks: GATED }, two: {} } });
  g.enqueue("one");
  await g.stepUntil(() => g.parked(S1), "the spec parked");
  inbox.insert(g.eng.db, { source: "user", source_id: "m1", kind: "message", payload: { text: "pause", message_id: "1", author_id: "1", reply_card: null } }, g.clock.t);
  await g.step();
  inbox.insert(g.eng.db, { source: "button", source_id: "b1", kind: "tap", payload: { custom_id: g.cards("confirm").at(-1).buttons[0].custom_id, message_id: "m", author_id: "1" } }, g.clock.t);
  await g.step();
  g.enqueue("two");
  await g.stepUntil(() => (g.spec(S2) || {}).state === "queued", "the second spec queued behind the pause");
  assert.equal(await g.eng.finish({ force: true }), false);
  assert.equal(g.of("parked_failed").length + g.of("queue_finished").length, 0);
});

// ---- leak check ----------------------------------------------------------------------------------------------------

test("leak check: the real engine directory was not touched", () => {
  const real = path.join(os.homedir(), ".local/state/agent-board/engine");
  assert.equal(fs.existsSync(real) && fs.readdirSync(real).some((f) => f.startsWith(`${PROJECT}.`)), false);
});
