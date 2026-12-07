"use strict";
// A stale wait is posted again (queue-fixes D14): at 30 minutes, then every 60 while it stays, never twice across a
// restart, and listed in <project>.stale.json for the tasks window. Fake backend, injected clock, a scratch git repo
// and a temp TC_ENGINE_DIR; nothing here calls the real tmux-ctl.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv, gitRepo } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const queue = require("../lib/engine/queue");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const policy = require("../lib/engine/policy");
const rebuild = require("../lib/engine/rebuild");

const spec = (name) => `docs/superpowers/specs/2026-01-01-${name}-design.md`;
const plan = (name) => `docs/superpowers/plans/2026-01-01-${name}.md`;
const [S1, S2] = ["one", "two"].map(spec);
const gated = () => ({
  subject: "T1",
  description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"], userGate: true })}\n\`\`\``,
});
const Q1 = "user gate: task 1 T1";
const T_START = Date.UTC(2026, 0, 1, 20, 0, 0) / 1000;
const MIN = 60;
const posted = (n, id, question) => `[Engine] still awaiting you (${n} min): ${id}: ${question}`;
const lines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

function mk(t) {
  const env = tmpEnv();
  const repo = gitRepo();
  const wt = repo.dir;
  const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true }); fs.writeFileSync(path.join(wt, rel), text); };
  for (const n of ["one", "two"]) {
    w(`${plan(n)}.tasks.json`, JSON.stringify({ tasks: [gated()] }));
    w(spec(n), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  }
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const clock = { t: T_START };
  const backend = fake.createBackend({ script: {}, now: () => clock.t });
  const startEng = () => core.start({
    project: "demo", repo: wt, backend, now: () => clock.t, tmuxCtl: ctl,
    integrate: async (s) => ({ outcome: `kept ${s.branch}` }), revert: async () => {}, finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
  });
  const staleFile = path.join(env.engineDir, "demo.stale.json");
  const h = {
    env, clock, staleFile, eng: startEng(),
    restart() { h.eng.stop(); h.eng = startEng(); }, // a kill and a start: the lock is released, the database stays
    enqueue: (name, payload = {}) => queue.enqueue(h.eng.db, spec(name), { runner: "engine", integration: "keep", push: 0, batch: "b1", worktree: wt, branch: `spec-${name}`, plan: plan(name), ...payload }, clock.t),
    // one tick (and its lead lines) at the time given; the clock only moves forward
    async at(t) { assert.ok(t >= clock.t, `the clock goes back: ${t} < ${clock.t}`); clock.t = t; await queue.step(h.eng, "demo"); assert.equal(h.eng.halted, null); },
    async until(pred, what, max = 200) {
      for (let i = 0; i < max; i++) { if (pred()) return; await h.at(clock.t + 5); }
      assert.fail(`not reached: ${what}`);
    },
    events: () => h.eng.db.prepare("SELECT * FROM events ORDER BY seq").all().map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    of: (kind, id) => h.events().filter((e) => e.kind === kind && (id === undefined || e.spec === id)),
    alerts: (id) => h.of("stale_wait", id).map((e) => e.detail.text),
    spec: (id) => h.eng.db.prepare("SELECT * FROM specs WHERE id=?").get(id),
    wait: (id) => h.eng.db.prepare("SELECT * FROM waits WHERE spec=? ORDER BY asked_at DESC LIMIT 1").get(id),
    // the forced end (`engine stop`, core finish({ force: true })): a parked spec keeps the engine up otherwise
    async end() {
      for (let i = 0; i < 200; i++) {
        await h.at(clock.t + 5);
        if (await h.eng.finish({ force: true })) return;
      }
      assert.fail("the queue did not reach its end");
    },
    signal: (id, answer = "approve") => assert.deepEqual(inbox.signal(h.eng.db, id, answer, undefined, clock.t), { rc: 0 }),
    // the file the tasks window reads; no half-written copy is ever left beside it
    stale() {
      assert.deepEqual(fs.readdirSync(env.engineDir).filter((f) => f.endsWith(".tmp")), []);
      return JSON.parse(fs.readFileSync(staleFile, "utf8"));
    },
    // spec one parked at its user gate: returns the time its wait was asked
    async parkOne() {
      h.enqueue("one");
      await h.until(() => (h.spec(S1) || {}).state === "awaiting_you", "spec one parked");
      return h.wait(S1).asked_at;
    },
    // a lead-run spec parked by an open wait of its own
    parkLead(question) {
      h.eng.addSpec({ id: S2, plan: plan("two"), runner: "lead", state: "awaiting_you", position: 5 });
      return inbox.openWait(h.eng.db, { spec: S2, step: "core:step:x", question, kind: "cannot_tell", recommendation: policy.ASK_DEFAULTS.cannot_tell }, clock.t);
    },
  };
  t.after(() => { h.eng.stop(); env.restore(); repo.cleanup(); });
  return h;
}

// Mutations: "compare with asked_at instead of alerted_at for the repeat" -> an alert at 60 min; "alert from age 0"
// or "> instead of >= at the first alert" -> the 30 min boundary assertions fail; "set alerted_at without an event" ->
// the event has no row and the replay differs.
test("an open wait is posted at 30 min, again at 90 and 150, not at 60", async (t) => {
  const h = mk(t);
  const t0 = await h.parkOne();
  await h.at(t0 + 30 * MIN - 1);
  assert.deepEqual(h.alerts(), []);
  await h.at(t0 + 30 * MIN);
  assert.deepEqual(h.alerts(), [posted(30, S1, Q1)]);
  assert.equal(h.wait(S1).alerted_at, t0 + 30 * MIN);
  const e = h.of("stale_wait")[0];
  assert.deepEqual([e.spec, e.detail.age_min, e.detail.question], [S1, 30, Q1]);
  assert.deepEqual(e.detail.rows, [{ table: "waits", row: { ...h.wait(S1) } }], "the event carries the updated row");
  await h.at(t0 + 30 * MIN + 5);
  await h.at(t0 + 60 * MIN);
  await h.at(t0 + 90 * MIN - 1);
  assert.equal(h.alerts().length, 1);
  await h.at(t0 + 90 * MIN);
  assert.deepEqual(h.alerts().slice(1), [posted(90, S1, Q1)]);
  await h.at(t0 + 120 * MIN);
  await h.at(t0 + 150 * MIN);
  assert.deepEqual(h.alerts().slice(2), [posted(150, S1, Q1)]);
  assert.equal(rebuild.check("demo").rc, 0, "a replay of the events reaches the same waits table");
});

// Mutation: "keep the last alert time in memory" -> a second alert right after the restart.
test("a restarted engine does not post the same alert again", async (t) => {
  const h = mk(t);
  const t0 = await h.parkOne();
  await h.at(t0 + 30 * MIN);
  assert.equal(h.alerts().length, 1);
  h.clock.t = t0 + 31 * MIN;
  h.restart();
  await h.at(t0 + 31 * MIN);
  await h.at(t0 + 60 * MIN);
  await h.at(t0 + 90 * MIN - 1);
  assert.deepEqual(h.alerts(), [posted(30, S1, Q1)]);
  await h.at(t0 + 90 * MIN);
  assert.deepEqual(h.alerts(), [posted(30, S1, Q1), posted(90, S1, Q1)]);
});

// Spec one parks, the lead-run spec two takes the turn and keeps it, the answer for one is then held.
async function holdOne(h, answerAfter) {
  h.enqueue("one"); h.enqueue("two", { runner: "lead" });
  await h.until(() => (h.spec(S1) || {}).state === "awaiting_you" && (h.spec(S2) || {}).state === "running", "one parked, the lead's turn");
  const asked = h.wait(S1).asked_at;
  await h.at(asked + answerAfter - 5);
  h.signal(S1);
  await h.at(asked + answerAfter);
  assert.equal(h.of("answer_held", S1).length, 1);
  assert.equal(h.spec(S1).state, "awaiting_you");
  return { asked, answered: h.wait(S1).answered_at };
}

// Mutation: "count a held answer's age from answered_at and post it" -> an alert 30 min after the answer.
test("a held answer is never posted", async (t) => {
  const h = mk(t);
  const { asked, answered } = await holdOne(h, 10 * MIN);
  await h.at(asked + 30 * MIN);
  await h.at(answered + 30 * MIN);
  await h.at(answered + 90 * MIN);
  await h.at(answered + 150 * MIN);
  assert.deepEqual(h.alerts(), []);
  assert.deepEqual(h.stale(), {});
  assert.equal(rebuild.check("demo").rc, 0);
});

// Mutation: "post a held answer once the last alert is 60 min old" -> a second alert after the answer.
test("an alerted wait answered later is not posted again", async (t) => {
  const h = mk(t);
  h.enqueue("one"); h.enqueue("two", { runner: "lead" });
  await h.until(() => (h.spec(S1) || {}).state === "awaiting_you" && (h.spec(S2) || {}).state === "running", "one parked, the lead's turn");
  const asked = h.wait(S1).asked_at;
  await h.at(asked + 30 * MIN);
  await h.at(asked + 80 * MIN - 5);
  h.signal(S1);
  await h.at(asked + 80 * MIN);
  assert.equal(h.of("answer_held", S1).length, 1);
  assert.deepEqual(h.stale(), {}, "the answered wait leaves the list");
  const answered = h.wait(S1).answered_at;
  await h.at(answered + 10 * MIN);
  await h.at(answered + 30 * MIN);
  await h.at(answered + 90 * MIN);
  assert.deepEqual(h.alerts(), [posted(30, S1, Q1)]);
  assert.deepEqual(h.stale(), {});
});

// Mutation: "skip lead-run specs" -> no alert.
test("a lead-run spec's open wait is posted too", async (t) => {
  const h = mk(t);
  const w = h.parkLead("did the push run?");
  await h.at(w.asked_at + 30 * MIN);
  assert.deepEqual(h.alerts(), [posted(30, S2, "did the push run?")]);
});

// Mutation: "any answered wait of a parked spec counts as held" -> a lead-run spec answered `fail` (it stays
// awaiting_you, its answer applied) is posted forever.
test("an answer applied at once is not a held answer, though a lead-run spec stays awaiting_you", async (t) => {
  const h = mk(t);
  const w = h.parkLead("did the push run?");
  h.signal(S2, "fail");
  await h.at(w.asked_at + 5);
  assert.equal(h.of("signal", S2).length, 1);
  assert.equal(h.spec(S2).state, "awaiting_you");
  await h.at(w.asked_at + 100 * MIN);
  assert.deepEqual(h.alerts(), []);
  assert.deepEqual(h.stale(), {});
});

// Mutations: "feed.js: no stale_wait in the decision tier" -> tier routine; "keep the `stale_wait: ` prefix" or "cut the
// line at 300 characters" -> the feed text differs; "lead.js: no stale_wait text" -> no lead line.
test("the feed line is a decision with the text alone, the lead line is the same text", async (t) => {
  const h = mk(t);
  const question = `tests are red:\n${"x".repeat(400)}\nlog: /tmp/end-of-question.log`;
  const w = h.parkLead(question);
  await h.at(w.asked_at + 30 * MIN);
  const want = posted(30, S2, `tests are red: ${"x".repeat(400)} log: /tmp/end-of-question.log`);
  const feed = lines(paths.feedPath("demo")).filter((l) => l.kind === "stale_wait");
  assert.deepEqual(feed.map((l) => [l.tier, l.text]), [["decision", want]]);
  assert.deepEqual(lines(path.join(h.env.engineDir, "demo.lead.jsonl")).map((l) => l.text), [want]);
});

// Mutations: "write the file only when the specs listed change" -> min stays 30; "write straight to the file" -> the inode
// stays; "write on every tick" -> the inode changes within a minute; "never remove an entry" -> the spec stays listed.
test("stale.json lists a stale spec with its minutes, atomically, and drops it once the wait is answered", async (t) => {
  const h = mk(t);
  const t0 = await h.parkOne();
  const ino = () => fs.statSync(h.staleFile).ino;
  assert.deepEqual(h.stale(), {});
  const empty = ino();
  await h.at(t0 + 30 * MIN - 1);
  assert.deepEqual(h.stale(), {});
  assert.equal(ino(), empty, "an unchanged list is not written again");
  await h.at(t0 + 30 * MIN);
  assert.deepEqual(h.stale(), { [S1]: { since: t0, min: 30 } });
  const first = ino();
  assert.notEqual(first, empty, "replaced by a rename, not rewritten in place");
  await h.at(t0 + 30 * MIN + 30);
  assert.equal(ino(), first);
  await h.at(t0 + 45 * MIN);
  assert.deepEqual(h.stale(), { [S1]: { since: t0, min: 45 } });
  h.signal(S1, "fail");
  await h.at(t0 + 46 * MIN);
  assert.equal(h.spec(S1).state, "done");
  assert.deepEqual(h.stale(), {});
});

// Mutation: "list a held answer" -> the spec is in stale.json on the tick its answer is stored.
test("a held answer leaves stale.json on the tick it is stored", async (t) => {
  const h = mk(t);
  const { answered } = await holdOne(h, 40 * MIN);
  assert.deepEqual(h.stale(), {});
  await h.at(answered + 40 * MIN);
  assert.deepEqual(h.stale(), {});
  assert.deepEqual(queue.done(h.eng.db, S2, "merged abc1234", h.clock.t), { rc: 0 });
  await h.at(h.clock.t + 5); // the lead's turn ends
  await h.at(h.clock.t + 5); // the held answer is applied
  assert.equal(h.of("signal", S1).length, 1);
  assert.deepEqual(h.stale(), {});
});

// Mutation: "skip a spec once it has any answered wait" -> a new open wait is never posted.
test("a held answer replaced by an open question is posted again", async (t) => {
  const h = mk(t);
  const { answered } = await holdOne(h, 10 * MIN);
  await h.at(answered + 60 * MIN);
  assert.deepEqual(h.alerts(), []);
  const asked2 = h.clock.t + 10;
  inbox.openWait(h.eng.db, { spec: S1, step: "core:step:y", question: "second?", kind: "cannot_tell", recommendation: policy.ASK_DEFAULTS.cannot_tell }, asked2);
  await h.at(asked2 + 30 * MIN - 1);
  assert.deepEqual(h.alerts(), []);
  await h.at(asked2 + 30 * MIN);
  assert.deepEqual(h.alerts(), ["[Engine] still awaiting you (30 min): " + S1 + ": second?"]);
  assert.deepEqual(h.stale(), { [S1]: { since: asked2, min: 30 } });
});

// A file left by an engine that stopped is replaced on the first tick. Mutation: "write only when the list differs from
// an empty one at start" -> the old entry stays.
test("the first tick of an engine replaces a leftover stale.json", async (t) => {
  const h = mk(t);
  fs.mkdirSync(h.env.engineDir, { recursive: true });
  fs.writeFileSync(h.staleFile, JSON.stringify({ [S1]: { since: 1, min: 99 } }));
  await h.at(h.clock.t + 5);
  assert.deepEqual(h.stale(), {});
});

// Mutations: "let a failed write throw" -> the engine halts (`at` asserts it did not); "leave the .tmp of a failed write"
// -> one is found; "take a failed write as written" -> the file never appears.
test("a stale.json that cannot be written does not stop the engine, and is written once it can be", async (t) => {
  const h = mk(t);
  fs.mkdirSync(h.staleFile, { recursive: true }); // a directory in its place: the rename fails
  const t0 = await h.parkOne();
  await h.at(t0 + 30 * MIN);
  assert.equal(h.alerts().length, 1);
  assert.deepEqual(fs.readdirSync(h.env.engineDir).filter((f) => f.endsWith(".tmp")), []);
  fs.rmdirSync(h.staleFile);
  await h.at(t0 + 30 * MIN + 5);
  assert.deepEqual(h.stale(), { [S1]: { since: t0, min: 30 } });
});

// A forced end fails a spec still parked (failParked): its open wait is over for D14, and no tick follows to say so.
// Until then the spec keeps its entry: the engine idles and the reminders go on (engine_idle.test.js).
// Mutations: "do not rewrite the file at the queue's end" -> the entry stays; "list a failed spec's open wait" -> a
// later engine lists and posts it again.
test("a forced end with a spec still parked drops its entry, and a later engine does not post it", async (t) => {
  const h = mk(t);
  const t0 = await h.parkOne();
  await h.at(t0 + 30 * MIN);
  assert.deepEqual(h.stale(), { [S1]: { since: t0, min: 30 } });
  assert.equal(await h.eng.finish(), false, "not forced: it idles");
  assert.deepEqual(h.stale(), { [S1]: { since: t0, min: 30 } });
  await h.end();
  assert.equal(h.of("parked_failed", S1).length, 1);
  assert.deepEqual(h.stale(), {});
  h.clock.t = t0 + 100 * MIN;
  h.restart();
  await h.at(t0 + 100 * MIN);
  assert.deepEqual(h.stale(), {});
  assert.deepEqual(h.alerts(), [posted(30, S1, Q1)]);
});

// Mutation: "post a held answer" -> the failed spec's held answer is posted 30 min after it.
test("a parked spec a forced end failed, answered in a later queue, the answer held, is not posted", async (t) => {
  const h = mk(t);
  await h.parkOne();
  await h.end();
  h.enqueue("two", { runner: "lead", batch: "b2" });
  await h.until(() => (h.spec(S2) || {}).state === "running", "the lead's turn");
  h.signal(S1);
  await h.at(h.clock.t + 5);
  assert.equal(h.of("answer_held", S1).length, 1);
  const answered = h.wait(S1).answered_at;
  await h.at(answered + 30 * MIN);
  assert.deepEqual(h.alerts(), []);
  assert.deepEqual(h.stale(), {});
});
