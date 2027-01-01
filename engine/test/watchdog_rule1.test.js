"use strict";
// Watchdog rule 1, idle with work pending (watchdog/rule1.js): real ticks on a scratch engine db with recording seams.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const edb = require("../lib/engine/db");
const pt = require("../lib/engine/panetable");
const waits = require("../lib/engine/watchdog/waits");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const { CAPS, P, lead, worker, teammate, world, engine, tick, events, fired, waitRows, typed, signal } = require("./watchdog_helpers");

const rule1 = () => require("../lib/engine/watchdog/rule1");

// the first tick of a world is at 1015
const NOW = 1000 + CAPS.tick_s;
const idleFor = (s) => NOW - s;
const IDLE = idleFor(CAPS.r1_idle_s);
const spec = (w, id, o = {}) => edb.put(w.db, "specs", { id, position: 0, runner: "lead", state: "running", integration: "keep", push: 0, created_at: 1, updated_at: 1, ...o });
const mk = (t, panes) => world(t, { panes, rules: [rule1()] });
const acted = (w) => fired(w).map((e) => [e.rule, e.action, e.pane]);
// ticks until `s` seconds of the engine's clock have passed
const pass = async (w, s, ctx) => { for (let i = 0; i < Math.ceil(s / CAPS.tick_s); i++) await tick(w, ctx); };
const ASK_TICKS = CAPS.r1_ask_s;

test("a lead idle 15 min with a lead-run running spec is nudged once, naming the unclaimed turn", async (t) => {
  const w = mk(t, [lead({ since: IDLE })]);
  spec(w, "docs/x.md");
  await tick(w);
  assert.deepEqual(typed(w, "%1"), ["[Engine] idle 15 min with work pending: unclaimed your turn for docs/x.md"]);
  assert.deepEqual(acted(w), [[1, "type", "%1"]]);
  assert.equal(waitRows(w).length, 0, "the nudge comes first, not the question");
});

test("a lead's unclaimed turn is named before its open tasks; with no such turn the tasks are", async (t) => {
  const w = mk(t, [lead({ since: IDLE, open_tasks: 3 })]);
  spec(w, "docs/x.md");
  await tick(w);
  assert.deepEqual(typed(w, "%1"), ["[Engine] idle 15 min with work pending: unclaimed your turn for docs/x.md"]);
  // an engine-run spec, and a lead-run spec that is not running, are no turn of the lead's
  const w2 = mk(t, [lead({ since: IDLE, open_tasks: 3, in_progress_tasks: 1 })]);
  spec(w2, "docs/engine.md", { runner: "engine" });
  spec(w2, "docs/done.md", { state: "done" });
  await tick(w2);
  assert.deepEqual(typed(w2, "%1"), ["[Engine] idle 15 min with work pending: 1 of 3 open tasks in progress"]);
});

// While the engine's queue is not finished, a lead's pending tasks are no work of its own yet (spec 2026-12-23-false-alarms).
const QUEUED = [
  ["a running engine spec", (w) => spec(w, "docs/engine.md", { runner: "engine" })],
  ["a queued spec", (w) => spec(w, "docs/engine.md", { runner: "engine", state: "queued" })],
  ["a parked spec", (w) => spec(w, "docs/engine.md", { runner: "engine", state: "awaiting_you" })],
];
for (const [name, open] of QUEUED) {
  // mutation: count open_tasks for the lead whatever the queue -> nudged, then asked about
  test(`with ${name}, a lead with only pending tasks gets no nudge and no question past both limits`, async (t) => {
    const w = mk(t, [lead({ since: IDLE, open_tasks: 3, in_progress_tasks: 0 })]);
    open(w);
    await tick(w);
    await pass(w, ASK_TICKS + CAPS.tick_s);
    assert.deepEqual(w.keys, []);
    assert.deepEqual(fired(w), []);
    assert.equal(waitRows(w).length, 0);
  });
}

// mutation: skip the lead whenever a queue is open -> neither row gets anything
for (const [name, row, runner, what] of [
  ["one task in progress", { open_tasks: 3, in_progress_tasks: 1 }, "engine", "1 of 3 open tasks in progress"],
  ["an unclaimed turn", { open_tasks: 3, in_progress_tasks: 0 }, "lead", "unclaimed your turn for docs/x.md"],
]) {
  test(`with a queue running, a lead with ${name} gets the nudge and then the question`, async (t) => {
    const w = mk(t, [lead({ since: IDLE, ...row })]);
    spec(w, "docs/x.md", { runner });
    await tick(w);
    assert.deepEqual(typed(w, "%1"), [`[Engine] idle 15 min with work pending: ${what}`]);
    await pass(w, ASK_TICKS);
    assert.deepEqual(waitRows(w).map((r) => [r.subject, r.question]), [["%1", `claude (%1) idle 30 min with work pending: ${what}`]]);
  });
}

// mutation: apply the queue rule to every role -> the worker is not nudged
test("a queue changes nothing for a worker or a teammate: their pending tasks count", async (t) => {
  const w = mk(t, [worker({ since: IDLE, open_tasks: 2, in_progress_tasks: 0 }), teammate({ since: IDLE, open_tasks: 4, in_progress_tasks: 0 })]);
  spec(w, "docs/engine.md", { runner: "engine" });
  await tick(w);
  assert.deepEqual(typed(w, "%3"), ["[Engine] idle 15 min with work pending: 2 open tasks"]);
  assert.deepEqual(typed(w, "%4"), ["[Engine] idle 15 min with work pending: 4 open tasks"]);
});

test("a queue that starts clears the question about pending tasks; when it ends the lead is nudged again", async (t) => {
  const w = await asked(t, [lead({ since: IDLE, open_tasks: 3, in_progress_tasks: 0 })]);
  spec(w, "docs/engine.md", { runner: "engine" });
  await tick(w);
  assert.ok(waitRows(w)[0].cleared_at);
  assert.equal(typed(w, "%1").length, 1);
  w.db.prepare("UPDATE specs SET state='done'").run();
  await tick(w); await tick(w);
  assert.equal(typed(w, "%1").length, 2);
  assert.match(typed(w, "%1")[1], /with work pending: 3 open tasks$/);
});

test("a worker or a teammate idle 15 min with open tasks is nudged with their count", async (t) => {
  const w = mk(t, [worker({ since: IDLE, open_tasks: 2 }), teammate({ since: IDLE, open_tasks: 4 })]);
  await tick(w);
  assert.deepEqual(typed(w, "%3"), ["[Engine] idle 15 min with work pending: 2 open tasks"]);
  assert.deepEqual(typed(w, "%4"), ["[Engine] idle 15 min with work pending: 4 open tasks"]);
});

test("a lead's unclaimed turn is not a worker's or a teammate's work", async (t) => {
  const w = mk(t, [worker({ since: IDLE }), teammate({ since: IDLE })]);
  spec(w, "docs/x.md");
  await tick(w);
  assert.deepEqual(w.keys, []);
});

test("idle 14 min is not nudged yet; at 15 min it is", async (t) => {
  const w = mk(t, [worker({ since: idleFor(CAPS.r1_idle_s - 60), open_tasks: 2 })]);
  await tick(w);
  assert.deepEqual(w.keys, []);
  assert.deepEqual(fired(w), []);
  await pass(w, 60);
  assert.deepEqual(typed(w, "%3"), ["[Engine] idle 15 min with work pending: 2 open tasks"]);
});

test("a lead with live teammates is not idle", async (t) => {
  const w = mk(t, [lead({ since: IDLE, open_tasks: 2, teammates: ["m1"] })]);
  spec(w, "docs/x.md");
  await tick(w);
  // mutation: ignore `teammates` -> the nudge is typed
  assert.deepEqual(w.keys, []);
  assert.deepEqual(fired(w), []);
});

test("no nudge at a spinner, for a job, or with no work pending", async (t) => {
  for (const [why, row] of [
    ["spinner", worker({ since: IDLE, open_tasks: 2, state: "spinner" })],
    ["permission dialog", worker({ since: IDLE, open_tasks: 2, state: "permission" })],
    ["job", worker({ since: IDLE, open_tasks: 2, role: "job" })],
    ["worker with no open task", worker({ since: IDLE, open_tasks: 0 })],
    ["lead with no turn and no task", lead({ since: IDLE })],
  ]) {
    const w = mk(t, [row]);
    await tick(w);
    assert.deepEqual(w.keys, [], why);
    assert.deepEqual(fired(w), [], why);
    w.db.close(); w.env.restore();
  }
});

test("one nudge per stretch: later ticks and a restarted engine send no second one", async (t) => {
  const w = mk(t, [worker({ since: IDLE, open_tasks: 2 })]);
  await tick(w); await tick(w); await tick(w);
  assert.equal(typed(w, "%3").length, 1);
  const ctx = engine(w);
  await tick(w, ctx); await tick(w, ctx);
  assert.equal(typed(w, "%3").length, 1);
});

test("still idle r1_ask_s after the nudge: the user is asked once", async (t) => {
  const w = mk(t, [worker({ since: IDLE, open_tasks: 2 })]);
  await tick(w);
  await pass(w, ASK_TICKS - CAPS.tick_s);
  assert.equal(waitRows(w).length, 0, "not before r1_ask_s has passed since the nudge");
  await tick(w);
  assert.deepEqual(waitRows(w).map((r) => [r.rule, r.subject, r.options]), [[1, "%3", "nudge|close|leave"]]);
  assert.equal(waitRows(w)[0].question, "w1 (%3) idle 30 min with work pending: 2 open tasks");
  assert.deepEqual(events(w, "watch_ask").map((e) => e.options), [["nudge", "close", "leave"]]);
  await tick(w); await tick(w);
  await tick(w, engine(w));
  assert.equal(waitRows(w).length, 1);
  assert.deepEqual(acted(w), [[1, "type", "%3"], [1, "ask", "%3"]]);
});

// nudged and asked about: one wait for %3
async function asked(t, panes = [lead(), worker({ since: IDLE, open_tasks: 2 })]) {
  const w = mk(t, panes);
  await tick(w);
  await pass(w, ASK_TICKS);
  assert.equal(waitRows(w).length, 1);
  return w;
}
const timers = (w) => w.db.prepare("SELECT subject FROM watch_timers WHERE rule=1").all().map((r) => r.subject);

test("a pane that leaves its prompt loses its timer and its question; back idle it is a new stretch", async (t) => {
  const w = await asked(t);
  w.panes = [lead(), worker({ state: "spinner", since: w.t, open_tasks: 2 })];
  await tick(w);
  assert.deepEqual(timers(w), []);
  assert.ok(waitRows(w)[0].cleared_at);
  w.panes = [lead(), worker({ since: w.t, open_tasks: 2 })];
  await pass(w, CAPS.r1_idle_s);
  assert.equal(typed(w, "%3").length, 2, "nudged again after r1_idle_s");
});

test("work that is no longer pending clears the question", async (t) => {
  const w = await asked(t);
  w.panes = [lead(), worker({ since: IDLE, open_tasks: 0 })];
  await tick(w);
  assert.deepEqual(timers(w), []);
  assert.ok(waitRows(w)[0].cleared_at);
});

test("a new `since` with no tick in between at work is a new stretch: the old question is cleared and the stage starts over", async (t) => {
  const w = await asked(t);
  const since = w.t;   // the agent worked and came back to its prompt between two ticks
  w.panes = [lead(), worker({ since, open_tasks: 2 })];
  await tick(w);
  assert.ok(waitRows(w)[0].cleared_at);
  assert.equal(typed(w, "%3").length, 1, "the new stretch is not 15 min old yet");
  await pass(w, CAPS.r1_idle_s);
  assert.equal(typed(w, "%3").length, 2);
  await pass(w, ASK_TICKS);
  assert.equal(waitRows(w).length, 2);
});

test("a pane that vanished has its answered question cleared, so a new agent on its id is asked afresh", async (t) => {
  const w = await asked(t);
  assert.equal((await signal(["pane:%3", "leave"])).rc, 0);
  await tick(w);
  assert.equal(waitRows(w)[0].cleared_at, null, "answered and still idle: it covers the condition");
  w.panes = [lead()];
  await tick(w);
  // mutation: clear only subjects with a timer that the snapshot still shows -> the wait stays covered
  assert.ok(waitRows(w)[0].cleared_at);
  assert.deepEqual(timers(w), []);
});

test("a question with no timer left (a usage-limit hold drops them) is cleared once its pane is gone", async (t) => {
  const w = await asked(t);
  w.limit_hold = true;
  await tick(w);
  assert.deepEqual(timers(w), []);
  w.limit_hold = false;
  w.panes = [lead()];
  await tick(w);
  // mutation: walk the timers only -> the wait stays covered
  assert.ok(waitRows(w)[0].cleared_at);
});

test("a question from before the pane's current stretch is cleared even with no timer to compare with", async (t) => {
  const w = await asked(t);
  w.limit_hold = true;
  await tick(w);   // the timers are dropped; the agent then works and comes back to its prompt, all under the hold
  w.panes = [lead(), worker({ since: w.t, open_tasks: 2 })];
  w.limit_hold = false;
  await tick(w);
  // mutation: compare stretches through the timer only -> the old question covers the new stretch
  assert.ok(waitRows(w)[0].cleared_at);
});

test("the context swap's dialog question is rule 1's too, and is left to the swap to clear", async (t) => {
  const w = mk(t, [lead({ state: "permission" })]);
  waits.ask(w.ctx, { rule: 1, subject: "%1", cond: "swap-dialog", text: "a dialog is open", options: ["nudge", "close", "leave"] }, w.t);
  w.ctx.swap = false;
  await tick(w);
  assert.equal(waitRows(w)[0].cleared_at, null);
});

test("the rule table lists rules 1 to 10", () => {
  assert.deepEqual(require("../lib/engine/watchdog/rules").map((r) => r.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test("the core's watchdog runs the rule table when no `rules` override is given", async (t) => {
  const old = process.env.TC_DESK; process.env.TC_DESK = "0";
  t.after(() => { if (old === undefined) delete process.env.TC_DESK; else process.env.TC_DESK = old; });
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "wdr1-"));
  const w = { t: 1000, env, panes: [worker({ since: IDLE, open_tasks: 2 })], limit_hold: false, snapProject: P, keys: [], kills: [], launches: [], posts: [], cards: [], warns: [], spawns: 0 };
  const { db: _db, project: _p, caps: _c, card: _card, ...seams } = Object.getOwnPropertyDescriptors(engine(w));
  delete seams.rules;
  const eng = core.start({ project: P, repo: wt, backend: fake.createBackend({ script: {}, now: () => w.t }), now: () => w.t, tmuxCtl: "/nonexistent/tmux-ctl",
    tell: () => {}, notify: (s) => w.warns.push(s), sleep: async () => {}, desk: false, watchdog: Object.defineProperties({}, seams) });
  w.db = eng.db;
  t.after(() => { eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  w.t += CAPS.tick_s;
  await eng.tick();
  // mutation: core's watchdog ctx has no `rules` -> the registry is empty and nothing is typed
  assert.deepEqual(typed(w, "%3"), ["[Engine] idle 15 min with work pending: 2 open tasks"]);
  assert.equal(pt.timer(w.db, 1, "%3", "idle").stage, 1);
});

// engine-desk-controls Part 3 (main), carried onto S1's idle nag: a paused engine does not nag the lead.
const pauseRow = (w, key, value) => w.db.prepare("INSERT OR REPLACE INTO desk_state (key, value, updated_at) VALUES (?, ?, 0)").run(key, value);
for (const [name, key, value] of [["a manual pause", "paused", "1"], ["a timed pause", "pause_until", "999999"],
  ["a usage-threshold pause", "usage_pause:weekly", JSON.stringify({ used: 70, at: 65, resets_at: 999999 })]]) {
  // mutation: drop the pause check in rule 1 -> the paused lead is nudged
  test(`under ${name} an idle lead is left alone, a worker and a teammate are not; it is nudged once the pause ends`, async (t) => {
    const w = mk(t, [lead({ since: IDLE, open_tasks: 3 }), worker({ since: IDLE, open_tasks: 2 })]);
    pauseRow(w, key, value);
    await tick(w);
    assert.deepEqual(typed(w, "%1"), []);
    assert.deepEqual(typed(w, "%3"), ["[Engine] idle 15 min with work pending: 2 open tasks"]);
    pauseRow(w, key, null);
    await pass(w, CAPS.tick_s);
    assert.equal(typed(w, "%1").length, 1);
  });
}
