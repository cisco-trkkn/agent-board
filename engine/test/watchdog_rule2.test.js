"use strict";
// Watchdog rule 2, teammate idle or gone with its task in progress (watchdog/rule2.js): real ticks on a scratch engine
// db with recording seams.
const test = require("node:test");
const assert = require("node:assert/strict");
const { CAPS, lead, worker, teammate, world, engine, tick, fired, waitRows, typed } = require("./watchdog_helpers");

const rule2 = () => require("../lib/engine/watchdog/rule2");

// the first tick of a world is at 1015
const NOW = 1000 + CAPS.tick_s;
const IDLE = NOW - CAPS.r2_teammate_s;
const mk = (t, panes) => world(t, { panes, rules: [rule2()] });
const boss = (o = {}) => lead({ teammates: ["m1"], ...o });
const mate = (o = {}) => teammate({ since: IDLE, task_in_progress: true, last_report: "tests green", ...o });
const gone = (o = {}) => mate({ state: "gone", since: NOW, ...o });
const acted = (w) => fired(w).map((e) => [e.rule, e.action, e.pane, e.target]);
// ticks until `s` seconds of the engine's clock have passed
const pass = async (w, s) => { for (let i = 0; i < Math.ceil(s / CAPS.tick_s); i++) await tick(w); };
const IDLE_LINE = "[Engine] teammate m1 idle 30 min with its task in progress; last report: tests green";
const GONE_LINE = "[Engine] teammate m1 is gone with its task in progress";

test("a teammate idle 30 min with its task in progress: its lead is told, with the name and last report", async (t) => {
  // a second lead in another session: only the pane table's owner says which one is m1's
  const w = mk(t, [lead({ pane: "%2", pid: 22, session: "other" }), boss(), mate()]);
  await tick(w);
  assert.deepEqual(typed(w, "%1"), [IDLE_LINE]);
  assert.deepEqual(typed(w, "%2"), []);
  assert.deepEqual(typed(w, "%4"), [], "nothing is typed into the teammate");
  assert.deepEqual(acted(w), [[2, "tell_lead", "%4", "%1"]]);
  assert.equal(waitRows(w).length, 0);
});

test("a teammate with no owner in the pane table: no target, the session's lead is told", async (t) => {
  const w = mk(t, [lead(), mate()]);
  await tick(w);
  assert.deepEqual(acted(w), [[2, "tell_lead", "%4", null]]);
  assert.deepEqual(typed(w, "%1"), [IDLE_LINE]);
});

test("with no last report the line ends 'last report: none'", async (t) => {
  const w = mk(t, [boss(), mate({ last_report: null })]);
  await tick(w);
  assert.deepEqual(typed(w, "%1"), ["[Engine] teammate m1 idle 30 min with its task in progress; last report: none"]);
});

test("idle 29 min is not told yet; at 30 min it is", async (t) => {
  const w = mk(t, [boss(), mate({ since: IDLE + 60 })]);
  await tick(w);
  assert.deepEqual(fired(w), []);
  await pass(w, 60);
  assert.deepEqual(typed(w, "%1"), [IDLE_LINE]);
});

test("nothing without a task in progress, at a spinner or a dialog, or for a lead or a worker", async (t) => {
  for (const [why, row] of [
    ["no task in progress", mate({ task_in_progress: false })],
    ["spinner", mate({ state: "spinner" })],
    ["permission dialog", mate({ state: "permission" })],
    ["gone without a task", gone({ task_in_progress: false })],
    ["worker", worker({ since: IDLE, task_in_progress: true })],
    ["gone worker", worker({ state: "gone", since: IDLE, task_in_progress: true })],
    ["job", mate({ role: "job" })],
    ["lead", lead({ pane: "%4", since: IDLE, task_in_progress: true })],
  ]) {
    const w = mk(t, [boss(), row]);
    await tick(w);
    assert.deepEqual(w.keys, [], why);
    assert.deepEqual(fired(w), [], why);
    w.db.close(); w.env.restore();
  }
});

test("a gone teammate with its task in progress: its lead is told on the first tick", async (t) => {
  const w = mk(t, [lead(), gone()]);
  await tick(w);
  // mutation: apply the 30-min timer to gone -> nothing at 0 s
  assert.deepEqual(typed(w, "%1"), [GONE_LINE]);
  assert.deepEqual(acted(w), [[2, "tell_lead", "%4", null]]);
});

test("a teammate that goes after its idle nudge: its owner, remembered from before, is told it is gone", async (t) => {
  const w = mk(t, [lead({ pane: "%2", pid: 22, session: "other" }), boss(), mate()]);
  await tick(w);
  w.panes = [w.panes[0], lead(), gone({ since: w.t })];
  await tick(w);
  await tick(w);
  assert.deepEqual(typed(w, "%1"), [IDLE_LINE, GONE_LINE]);
  assert.deepEqual(acted(w)[1], [2, "tell_lead", "%4", "%1"]);
});

test("one nudge per stretch: later ticks and a restarted engine send no second one", async (t) => {
  for (const row of [mate(), gone()]) {
    const w = mk(t, [boss(), row]);
    await tick(w); await tick(w); await tick(w);
    const ctx = engine(w);
    await tick(w, ctx); await tick(w, ctx);
    assert.equal(typed(w, "%1").length, 1, row.state);
    w.db.close(); w.env.restore();
  }
});

const timers = (w) => w.db.prepare("SELECT subject FROM watch_timers WHERE rule=2").all().map((r) => r.subject);

test("the condition over, or the pane out of the snapshot: the timer is cleared", async (t) => {
  for (const [why, panes] of [
    ["spinner", [boss(), mate({ state: "spinner" })]],
    ["task done", [boss(), mate({ task_in_progress: false })]],
    ["pane vanished", [boss()]],
  ]) {
    const w = mk(t, [boss(), mate()]);
    await tick(w);
    assert.deepEqual(timers(w), ["%4"], why);
    w.panes = panes;
    await tick(w);
    assert.deepEqual(timers(w), [], why);
    w.db.close(); w.env.restore();
  }
});

test("a new `since` is a new stretch, even with no tick in between at work", async (t) => {
  const w = mk(t, [boss(), mate()]);
  await tick(w);
  w.panes = [boss(), mate({ since: w.t })];
  await tick(w);
  assert.equal(typed(w, "%1").length, 1, "the new stretch is not 30 min old yet");
  await pass(w, CAPS.r2_teammate_s);
  assert.equal(typed(w, "%1").length, 2);
});
