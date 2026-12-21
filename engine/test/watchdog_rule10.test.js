"use strict";
// Watchdog rule 10, the keep-awake hold in queue mode (watchdog/rule10.js): real ticks on a scratch engine db with
// recording seams. The `ctl` seam is always set here, so no tick can take a real hold.
const test = require("node:test");
const assert = require("node:assert/strict");
const { P, world, engine, tick, fired } = require("./watchdog_helpers");

const rule10 = () => require("../lib/engine/watchdog/rule10");
const ARGV = ["awake", "on", "--queue", "--lid"];
const TAKEN = { status: 0, stdout: "awake: on (queue, lid)\nsecond line\n", stderr: "" };
const REFUSED = { status: 1, stdout: "", stderr: "awake: sudo needs a password\nsecond line\n" };

// A world whose snapshot carries awake_live (w.awake), with an unfinished queue unless `queued` is false.
// w.results: what the next `ctl` calls return, the last one over and over.
function mk(t, { queued = true, awake = false, results = [TAKEN], limit_hold = false } = {}) {
  const w = world(t, { rules: [rule10()], limit_hold });
  w.awake = awake;
  w.results = [...results];
  w.calls = [];
  w.ctx = ctxOf(w);
  if (queued) addSpec(w, "running");
  return w;
}
const ctxOf = (w) => engine(w, {
  run: () => ({ status: 0, stdout: JSON.stringify({ ts: w.t, project: P, limit_hold: w.limit_hold, awake_live: w.awake, panes: w.panes, runs: [] }) }),
  ctl: (argv) => { w.calls.push(argv); return w.results.length > 1 ? w.results.shift() : w.results[0]; },
});
const addSpec = (w, state) => w.db.prepare("INSERT INTO specs (id, position, runner, state, created_at, updated_at) VALUES ('a',1,'engine',?,0,0)").run(state);
const timers = (w) => w.db.prepare("SELECT subject FROM watch_timers WHERE rule=10").all().map((r) => r.subject);
const ticks = async (w, n) => { for (let i = 0; i < n; i++) await tick(w); };

test("a dropped hold in queue mode is re-taken once, on the second dropped tick", async (t) => {
  const w = mk(t);
  await tick(w);
  assert.deepEqual(w.calls, []);
  assert.deepEqual(timers(w), ["awake"]);
  await tick(w);
  assert.deepEqual(w.calls, [ARGV]);
  const [e] = fired(w);
  assert.deepEqual([e.rule, e.action, e.item, e.ok, e.text], [10, "awake", "awake", true, "awake hold re-taken: awake: on (queue, lid)"]);
  await ticks(w, 3);
  await tick(w, ctxOf(w));   // an engine restart
  assert.equal(w.calls.length, 1);
  assert.deepEqual(w.warns, []);
});

test("with no queue a dropped hold is left alone", async (t) => {
  const w = mk(t, { queued: false });
  await ticks(w, 3);
  assert.deepEqual(w.calls, []);
  assert.deepEqual(timers(w), []);
});

test("a queue that ends drops the timer", async (t) => {
  const w = mk(t);
  await tick(w);
  w.db.prepare("UPDATE specs SET state='done'").run();
  await ticks(w, 2);
  assert.deepEqual(w.calls, []);
  assert.deepEqual(timers(w), []);
});

for (const [name, awake] of [["live", true], ["not in the snapshot", undefined]]) {
  test(`a hold that is ${name} is left alone`, async (t) => {
    const w = mk(t);
    w.awake = awake;
    await ticks(w, 3);
    assert.deepEqual(w.calls, []);
    assert.deepEqual(timers(w), []);
  });
}

test("the two dropped ticks have to be consecutive, and a hold that comes back starts a new stretch", async (t) => {
  const w = mk(t);
  await tick(w);
  w.awake = true;
  await tick(w);
  assert.deepEqual(timers(w), []);
  w.awake = false;
  await tick(w);
  assert.deepEqual(w.calls, []);
  await tick(w);
  assert.equal(w.calls.length, 1);
  w.awake = true;
  await tick(w);
  w.awake = false;
  await ticks(w, 2);
  assert.equal(w.calls.length, 2);
});

test("a failed re-take is retried once on the next tick, then nothing until the hold changes", async (t) => {
  const w = mk(t, { results: [REFUSED] });
  await ticks(w, 2);
  assert.deepEqual([fired(w)[0].ok, fired(w)[0].text], [false, "awake hold re-take failed: awake: sudo needs a password"]);
  await tick(w);
  assert.equal(w.calls.length, 2);
  await ticks(w, 3);
  assert.equal(w.calls.length, 2);
  w.awake = true;
  await tick(w);
  w.awake = false;
  await ticks(w, 2);
  assert.equal(w.calls.length, 3);
});

test("a retry that succeeds is the last re-take of its stretch", async (t) => {
  const w = mk(t, { results: [REFUSED, TAKEN] });
  await ticks(w, 6);
  assert.deepEqual(fired(w).map((e) => e.ok), [false, true]);
});

test("a usage-limit hold does not hold rule 10", async (t) => {
  const w = mk(t, { limit_hold: true });
  await ticks(w, 2);
  assert.deepEqual(w.calls, [ARGV]);
});

test("rule 10 is in the engine's rule table", () => {
  assert.ok(require("../lib/engine/watchdog/rules").includes(rule10()));
});
