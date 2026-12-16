"use strict";
// Watchdog rule 8, a queued item with no progress (watchdog/rule8.js): real ticks on a scratch engine db with
// recording seams.
const test = require("node:test");
const assert = require("node:assert/strict");
const edb = require("../lib/engine/db");
const feed = require("../lib/engine/feed");
const { CAPS, world, engine, tick, fired, events, waitRows, signal } = require("./watchdog_helpers");

const rule8 = () => require("../lib/engine/watchdog/rule8");
const SPEC = "docs/x.md";
const SUBJECT = `spec:${SPEC}`;
const mk = (t, o = {}) => world(t, { rules: [rule8()], ...o });
const addSpec = (w, state = "running", runner = "engine") =>
  w.db.prepare("INSERT INTO specs (id, position, runner, state, created_at, updated_at) VALUES (?,1,?,?,0,0)").run(SPEC, runner, state);
const setState = (w, state) => w.db.prepare("UPDATE specs SET state=? WHERE id=?").run(state, SPEC);
// an event of SPEC, `min` minutes before the next tick
const event = (w, min, o = {}) => edb.event(w.db, { kind: "job_done", spec: SPEC, ts: w.t + CAPS.tick_s - min * 60, ...o });
const asks = (w) => events(w, "watch_ask");
const open = (w) => waitRows(w).filter((r) => r.cleared_at === null);

test("a running spec with no progress for 61 min is asked about once", async (t) => {
  const w = mk(t);
  addSpec(w);
  event(w, 61);
  await tick(w);
  await tick(w);
  await tick(w, engine(w)); // an engine restart
  assert.deepEqual(asks(w).map((e) => [e.rule, e.item, e.question, e.options]),
    [[8, SUBJECT, `${SPEC} has had no progress for 61 min`, ["status", "drop", "leave"]]]);
  assert.equal(w.cards.length, 1);
  assert.deepEqual(fired(w).map((e) => [e.rule, e.action, e.item]), [[8, "ask", SUBJECT]]);
});

test("59 min without progress asks nothing", async (t) => {
  const w = mk(t);
  addSpec(w);
  event(w, 59);
  await tick(w);
  assert.deepEqual(asks(w), []);
});

test("the newest row is the one the stretch starts at", async (t) => {
  const w = mk(t);
  addSpec(w);
  event(w, 120);
  event(w, 10);
  await tick(w);
  assert.deepEqual(asks(w), []);
});

for (const state of ["awaiting_you", "queued", "done"]) {
  test(`a spec that is ${state} is not stalled`, async (t) => {
    const w = mk(t);
    addSpec(w, state);
    event(w, 61);
    await tick(w);
    assert.deepEqual(asks(w), []);
  });
}

test("nothing is asked under the snapshot's usage-limit hold", async (t) => {
  const w = mk(t, { limit_hold: true });
  addSpec(w);
  event(w, 61);
  await tick(w);
  assert.deepEqual(asks(w), []);
});

test("nothing is asked while a usage_limit event's until is ahead, whichever spec hit it", async (t) => {
  const w = mk(t);
  addSpec(w);
  event(w, 61);
  edb.event(w.db, { kind: "usage_limit", spec: "docs/other.md", ts: w.t - 7200, until: w.t + 600 });
  await tick(w);
  assert.deepEqual(asks(w), []);
  w.t += 600; // the reset has passed
  await tick(w);
  assert.equal(asks(w).length, 1);
});

for (const kind of ["watchdog", "watch_ask", "watch_answer"]) {
  test(`a ${kind} row is not progress`, async (t) => {
    const w = mk(t);
    addSpec(w);
    event(w, 61);
    event(w, 5, { kind });
    await tick(w);
    assert.deepEqual(asks(w).filter((e) => e.rule === 8).map((e) => e.question), [`${SPEC} has had no progress for 61 min`]);
  });
}

test("new progress clears the wait, and a later stall asks again", async (t) => {
  const w = mk(t);
  addSpec(w);
  event(w, 61);
  await tick(w);
  assert.equal(open(w).length, 1);
  event(w, 0);
  await tick(w);
  assert.equal(open(w).length, 0);
  w.t += CAPS.r8_progress_s;
  await tick(w);
  assert.equal(open(w).length, 1);
  assert.equal(asks(w).length, 2);
});

test("new progress that is itself an hour old starts a new stretch", async (t) => {
  const w = mk(t);
  addSpec(w);
  event(w, 180);
  await tick(w);
  event(w, 90); // seen late: the engine was not ticking
  await tick(w);
  await tick(w);
  assert.deepEqual(open(w).map((r) => r.question), [`${SPEC} has had no progress for 90 min`]);
});

test("a spec that leaves running clears the wait", async (t) => {
  const w = mk(t);
  addSpec(w);
  event(w, 61);
  await tick(w);
  setState(w, "done");
  await tick(w);
  assert.equal(open(w).length, 0);
});

// one ask, answered through the CLI, acted on by the next tick
async function answered(t, option, runner) {
  const w = mk(t);
  addSpec(w, "running", runner);
  event(w, 61);
  await tick(w);
  const r = await signal([`pane:${SUBJECT}`, option]);
  assert.equal(r.rc, 0, r.err);
  await tick(w);
  await tick(w);
  assert.equal(asks(w).length, 1, "an answered stretch is not asked about again");
  assert.deepEqual(w.warns, []);
  return w;
}
const drops = (w) => w.db.prepare("SELECT spec, payload FROM inbox WHERE kind='drop'").all();

test("the answer status posts the spec's engine status", async (t) => {
  const w = await answered(t, "status");
  assert.equal(w.posts.length, 1);
  assert.match(w.posts[0], /docs\/x\.md/);
  assert.deepEqual(fired(w).slice(1).map((e) => [e.action, e.ok, e.option]), [["post", true, "status"]]);
  assert.deepEqual(drops(w), []);
});

test("the answer drop drops the spec through the queue", async (t) => {
  const w = await answered(t, "drop", "lead");
  assert.deepEqual(drops(w).map((d) => [d.spec, JSON.parse(d.payload).outcome]),
    [[SPEC, `dropped: ${SPEC} has had no progress for 61 min (the user's answer to the watchdog)`]]);
  assert.deepEqual(fired(w).slice(1).map((e) => [e.action, e.ok]), [["drop", true]]);
});

// queue.drop takes a running spec only when a lead runs it: for one of the engine's own the refusal is on record
test("the answer drop on an engine-run spec records the queue's refusal", async (t) => {
  const w = await answered(t, "drop");
  assert.deepEqual(drops(w), []);
  assert.deepEqual(fired(w).slice(1).map((e) => [e.action, e.ok, e.error]), [["drop", false, `${SPEC} is running: stop its job first`]]);
});

test("the feed line of a refused drop says it was refused and why", async (t) => {
  const w = await answered(t, "drop");
  const line = feed.line("p", { kind: "watchdog", ts: w.t, spec: SPEC, detail: fired(w)[1] });
  assert.equal(line.text, `watchdog rule 8 drop ${SUBJECT}: drop refused: ${SPEC} is running: stop its job first`);
});

test("the answer leave does nothing", async (t) => {
  const w = await answered(t, "leave");
  assert.deepEqual(w.posts, []);
  assert.deepEqual(drops(w), []);
  assert.equal(fired(w).length, 1);
});

test("rule 8 is in the engine's rule table", () => {
  assert.ok(require("../lib/engine/watchdog/rules").includes(rule8()));
});

// engine-desk-controls Part 3 (main), carried onto S1's standstill check: nothing is asked while the engine is paused,
// and the hour restarts when the pause ends.
const pauseRow = (w, value) => w.db.prepare("INSERT OR REPLACE INTO desk_state (key, value, updated_at) VALUES ('paused', ?, 0)").run(value);
// mutation: drop the pause check in rule 8 -> asked under the pause
test("nothing is asked while the engine is paused", async (t) => {
  const w = mk(t);
  addSpec(w);
  event(w, 61);
  pauseRow(w, "1");
  await tick(w);
  assert.deepEqual(asks(w), []);
});

// mutation: count from the spec's last event only -> asked on the tick after the resume
test("the hour restarts when the pause ends", async (t) => {
  const w = mk(t);
  addSpec(w);
  event(w, 600);
  edb.event(w.db, { kind: "engine_resumed", ts: w.t - 600 });
  await tick(w);
  assert.deepEqual(asks(w), []);
  w.t += 3600;
  await tick(w);
  assert.deepEqual(asks(w).map((e) => e.question), [`${SPEC} has had no progress for 70 min`]);
});
