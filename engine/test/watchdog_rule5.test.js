"use strict";
// Watchdog rule 5, a pane that is still there after its close, or after its engine job ended, is closed
// (watchdog/rule5.js): real ticks on a scratch engine db with recording seams.
const test = require("node:test");
const assert = require("node:assert/strict");
const edb = require("../lib/engine/db");
const pt = require("../lib/engine/panetable");
const panes = require("../lib/engine/panes");
const { CAPS, P, lead, worker, teammate, world, engine, tick, events, fired, typed } = require("./watchdog_helpers");

const rule5 = () => require("../lib/engine/watchdog/rule5");
const mk = (t, panes, o = {}) => world(t, { panes, rules: [rule5()], ...o });

// when the next tick runs, less `ago`
const before = (w, ago) => w.t + CAPS.tick_s - ago;
// a close of the agent that is in the pane now
function closed(w, pane, ago) {
  pt.upsertPane(w.db, { pane, project: P });
  pt.markClosed(w.db, pane, "failed", before(w, ago), w.panes.find((p) => p.pane === pane));
}
const job = (w, o = {}) => edb.put(w.db, "jobs", { id: "j1", spec: "sp", kind: "implement", state: "done", pane: "%7", window: "job1", ended_at: before(w, 31), ...o });
const jobPane = (o = {}) => worker({ pane: "%7", pid: 77, window: "job1", role: "job", name: "job1", ...o });
const closes = (w) => fired(w).filter((e) => e.action === "close");
const exits = (w, pane) => typed(w, pane).filter((s) => s === "/exit").length;
const timers = (w) => w.db.prepare("SELECT subject FROM watch_timers WHERE rule=5").all().map((r) => r.subject);

test("a pane still there 31 s after its close gets one close", async (t) => {
  const w = mk(t, [lead(), worker()]);
  closed(w, "%3", CAPS.r5_close_s + 1);
  await tick(w);
  assert.deepEqual(closes(w).map((e) => [e.rule, e.pane, e.target, e.ok]), [[5, "%3", "%3", true]]);
  assert.equal(exits(w, "%3"), 1);
  assert.equal(exits(w, "%1"), 0);
});

test("29 s after its close nothing is done, and 2 s later it is", async (t) => {
  const w = mk(t, [lead(), worker()]);
  closed(w, "%3", CAPS.r5_close_s - 1);
  await tick(w);
  assert.deepEqual(fired(w), []);
  w.t += 2 - CAPS.tick_s;
  await tick(w, engine(w)); // a new engine object: the same one skips a tick under tick_s after its last
  assert.equal(closes(w).length, 1);
});

test("a pane that is gone from the snapshot, or `gone` in it, is not closed", async (t) => {
  for (const panes of [[lead()], [lead(), worker({ state: "gone" })]]) {
    const w = mk(t, panes);
    closed(w, "%3", 600);
    await tick(w);
    assert.deepEqual(fired(w), [], JSON.stringify(panes.map((p) => p.state)));
  }
});

test("one close per stretch, though the pane stays and its closed_at moves with the close", async (t) => {
  const w = mk(t, [lead(), worker()]);
  // the process outlives every step, so the close fails and the pane stays in the snapshot
  w.ctx.pidCommand = () => "claude";
  closed(w, "%3", 31);
  for (let i = 0; i < 20; i++) await tick(w);
  // mutation: no stage guard -> a close every tick
  assert.deepEqual(closes(w).map((e) => e.outcome), ["failed"]);
  assert.equal(events(w, "pane_close").length, 1);
});

test("a restarted engine does not close the same stretch again", async (t) => {
  const w = mk(t, [lead(), worker()]);
  closed(w, "%3", 31);
  await tick(w);
  w.t += 10 * CAPS.r5_close_s;
  await tick(w, engine(w));
  assert.equal(closes(w).length, 1);
});

test("when the pane goes the timer is dropped, and a later close that does not take is closed again", async (t) => {
  const w = mk(t, [lead(), worker()]);
  closed(w, "%3", 31);
  await tick(w);
  assert.deepEqual(timers(w), ["%3"]);
  w.panes = [lead()];
  await tick(w);
  assert.deepEqual(timers(w), []);
  w.panes = [lead(), worker()];
  w.keys.length = 0;
  closed(w, "%3", 31);
  await tick(w);
  assert.equal(closes(w).length, 2);
});

test("a pane turned `gone` drops its timer too", async (t) => {
  const w = mk(t, [lead(), worker()]);
  closed(w, "%3", 31);
  await tick(w);
  w.panes = [lead(), worker({ state: "gone" })];
  await tick(w);
  assert.deepEqual(timers(w), []);
});

test("a pane that was never closed and holds no finished job is left alone", async (t) => {
  const w = mk(t, [lead(), worker(), teammate({ task_in_progress: true })]);
  for (let i = 0; i < 5; i++) await tick(w);
  assert.deepEqual(fired(w), []);
});

test("a finished job's pane still there 31 s after it ended is closed, whatever it ended as", async (t) => {
  for (const state of ["done", "failed", "escalated"]) {
    const w = mk(t, [lead(), jobPane()]);
    job(w, { state });
    await tick(w);
    assert.deepEqual(closes(w).map((e) => e.pane), ["%7"], state);
  }
});

test("29 s after the job ended nothing is done", async (t) => {
  const w = mk(t, [lead(), jobPane()]);
  job(w, { ended_at: before(w, CAPS.r5_close_s - 1) });
  await tick(w);
  assert.deepEqual(fired(w), []);
});

test("a running job, or one with no end time, closes nothing", async (t) => {
  for (const o of [{ state: "running" }, { state: "running", ended_at: null }, { state: "pending", ended_at: null }]) {
    const w = mk(t, [lead(), jobPane()]);
    job(w, o);
    await tick(w);
    assert.deepEqual(fired(w), [], JSON.stringify(o));
  }
});

test("the stretch starts at the newest finished job's end", async (t) => {
  const w = mk(t, [lead(), jobPane()]);
  job(w, { id: "new", ended_at: before(w, 5) });
  job(w, { id: "old", ended_at: before(w, 600) });
  await tick(w);
  assert.deepEqual(fired(w), []);
});

test("a pane a running job holds is not closed for an earlier job's end", async (t) => {
  const w = mk(t, [lead(), jobPane()]);
  job(w, { id: "old" });
  job(w, { id: "now", state: "running", ended_at: null });
  await tick(w);
  assert.deepEqual(fired(w), []);
});

test("a pane id that came back under another window is not the finished job's", async (t) => {
  // tmux reuses pane ids after a server restart
  const w = mk(t, [lead({ pane: "%7" })]);
  job(w);
  await tick(w);
  assert.deepEqual(fired(w), []);
});

test("a teammate with its task in progress is closed and its lead is told", async (t) => {
  const w = mk(t, [lead({ teammates: ["m1"] }), teammate({ task_in_progress: true })]);
  closed(w, "%4", 31);
  await tick(w);
  assert.deepEqual(typed(w, "%1"), ["[Engine] swap teammate m1 (rule 5)"]);
  assert.equal(exits(w, "%4"), 1);
  assert.deepEqual(fired(w).map((e) => e.action), ["tell_lead", "close"]);
  await tick(w);
  assert.equal(typed(w, "%1").length, 1);
});

test("a teammate with no task in progress is only closed", async (t) => {
  const w = mk(t, [lead({ teammates: ["m1"] }), teammate({ task_in_progress: false })]);
  closed(w, "%4", 31);
  await tick(w);
  assert.deepEqual(typed(w, "%1"), []);
  assert.deepEqual(fired(w).map((e) => e.action), ["close"]);
});

test("the line goes to the teammate's own lead", async (t) => {
  const w = mk(t, [lead({ pane: "%2", pid: 22, session: "other" }), lead({ teammates: ["m1"] }), teammate({ task_in_progress: true })]);
  closed(w, "%4", 31);
  await tick(w);
  assert.equal(typed(w, "%1").length, 1);
  assert.deepEqual(typed(w, "%2"), []);
});

test("every role is closed, and a usage-limit hold does not hold the rule", async (t) => {
  for (const row of [lead(), worker(), teammate(), jobPane()]) {
    const w = mk(t, [row], { limit_hold: true });
    closed(w, row.pane, 31);
    await tick(w);
    assert.deepEqual(closes(w).map((e) => e.pane), [row.pane], row.role);
  }
});

// a real panes.close of a process that outlives every step: it ends "failed" and the pane stays
async function closeFails(w, pane) {
  const dies = w.ctx.pidCommand;
  w.ctx.pidCommand = () => "claude";
  const r = await panes.close(w.ctx, pane, w.t);
  w.ctx.pidCommand = dies;
  w.keys.length = 0;
  w.kills.length = 0;
  assert.equal(r.outcome, "failed");
}

// tmux reuses pane ids after a server restart or a reboot, and these agents are not started through panes.start
test("a pane id that came back under another agent is not closed for the old one's close", async (t) => {
  const cases = {
    "a busy teammate": teammate({ pane: "%3", pid: 900, session_id: "sid-new", state: "spinner", task_in_progress: true }),
    "a busy running job": jobPane({ pane: "%3", pid: 901, session_id: "sid-new", state: "spinner" }),
    "another process, session id not yet known": worker({ pid: 902, session_id: null }),
    "another session in the surviving pane process (started by hand)": worker({ session_id: "sid-new" }),
    "another process under the old session id (resumed by hand)": worker({ pid: 903 }),
  };
  for (const [name, row] of Object.entries(cases)) {
    const w = mk(t, [lead({ teammates: ["m1"] }), worker()]);
    closed(w, "%3", 600);
    w.panes = [lead({ teammates: ["m1"] }), row];
    if (row.role === "job") job(w, { pane: "%3", state: "running", ended_at: null });
    await tick(w);
    await tick(w);
    assert.deepEqual(fired(w), [], name);
    assert.deepEqual(w.keys, [], name);
    const known = pt.getPane(w.db, "%3");
    assert.deepEqual([known.closed_at, known.close_outcome], [null, null], name);
  }
});

test("a real close that failed still counts for the same agent", async (t) => {
  const w = mk(t, [lead(), worker()]);
  await closeFails(w, "%3");
  w.t += CAPS.r5_close_s;
  await tick(w);
  assert.deepEqual(closes(w).map((e) => e.pane), ["%3"]);
});

test("after a real close, another agent under the same pane id is left alone", async (t) => {
  const w = mk(t, [lead(), worker()]);
  await closeFails(w, "%3");
  w.panes = [lead(), worker({ pid: 900, session_id: "sid-new", state: "spinner" })];
  w.t += CAPS.r5_close_s;
  await tick(w);
  assert.deepEqual(fired(w), []);
});

test("a session id that was not known at the close, or is not known now, leaves the process id to decide", async (t) => {
  for (const [at, later] of [[null, "sid-w"], ["sid-w", null]]) {
    const w = mk(t, [lead(), worker({ session_id: at })]);
    closed(w, "%3", 31);
    w.panes = [lead(), worker({ session_id: later })];
    await tick(w);
    assert.equal(closes(w).length, 1, `${at} -> ${later}`);
  }
});

test("a close made with no snapshot counts for the session the table knew, and no other", async (t) => {
  for (const [sid, want] of [["sid-w", 1], ["sid-new", 0]]) {
    const w = mk(t, [lead(), worker()]);
    await tick(w); // the table now knows %3's session
    const run = w.ctx.run;
    w.ctx.run = () => ({ status: 1, stdout: "" });
    w.ctx.hasPane = () => true;
    w.ctx.tick = "no-snapshot";
    assert.equal((await panes.close(w.ctx, "%3", w.t)).outcome, "failed");
    w.ctx.run = run;
    w.keys.length = 0;
    w.panes = [lead(), worker({ session_id: sid })];
    w.t += CAPS.r5_close_s;
    await tick(w);
    assert.equal(closes(w).length, want, sid);
  }
});

test("a close that knew nothing about the agent closes nothing later", async (t) => {
  const w = mk(t, [lead(), worker()]);
  pt.upsertPane(w.db, { pane: "%3", project: P });
  pt.markClosed(w.db, "%3", "failed", before(w, 600));
  await tick(w);
  assert.deepEqual(fired(w), []);
});

test("a `gone` row, which has no process id, does not erase the close", async (t) => {
  const w = mk(t, [lead(), worker()]);
  closed(w, "%3", 600);
  w.panes = [lead(), worker({ state: "gone", pid: 0 })];
  await tick(w);
  assert.notEqual(pt.getPane(w.db, "%3").closed_at, null);
});

test("the rule table lists rule 5", () => {
  assert.ok(require("../lib/engine/watchdog/rules").includes(rule5()));
});
