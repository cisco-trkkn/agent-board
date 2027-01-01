"use strict";
// Watchdog rule 6, an agent with no transcript file r6_transcript_s after its start is restarted once, then asked about
// (watchdog/rule6.js): real ticks on a scratch engine db with recording seams.
const test = require("node:test");
const assert = require("node:assert/strict");
const edb = require("../lib/engine/db");
const inbox = require("../lib/engine/inbox");
const pt = require("../lib/engine/panetable");
const { CAPS, P, lead, worker, teammate, world, engine, tick, events, fired, waitRows, typed, signal } = require("./watchdog_helpers");

const rule6 = () => require("../lib/engine/watchdog/rule6");
const S = CAPS.r6_transcript_s;
const bare = (o = {}) => worker({ transcript_exists: false, ...o });
const okLead = (o = {}) => lead({ transcript_exists: true, ...o });
const mk = (t, panes, o = {}) => world(t, { panes, rules: [rule6()], ...o });

// the pane table says `pane` started `ago` before the next tick
const started = (w, pane, ago) => pt.upsertPane(w.db, { pane, project: P, started_at: w.t + CAPS.tick_s - ago });
// move the clock so that the next tick runs `age` after `pane` started
const at = (w, pane, age) => { w.t = pt.getPane(w.db, pane).started_at + age - CAPS.tick_s; };
const acts = (w) => fired(w).map((e) => [e.rule, e.action, e.pane, e.ok]);
const restarts = (w) => fired(w).filter((e) => e.action === "restart");
const asks = (w) => fired(w).filter((e) => e.action === "ask");
const timers = (w) => w.db.prepare("SELECT subject, stage FROM watch_timers WHERE rule=6 AND cond='no_transcript' ORDER BY subject").all().map((r) => [r.subject, r.stage]);
const openAsks = (w) => waitRows(w).filter((r) => r.cleared_at === null);

// a world whose worker %3 has just been restarted by the rule into %9
async function restarted(t) {
  const w = mk(t, [okLead(), bare()]);
  started(w, "%3", S + 1);
  await tick(w);
  w.panes = [okLead(), bare({ pane: "%9", pid: 99 })];
  return w;
}

test("no transcript 61 s after its start: one restart", async (t) => {
  const w = mk(t, [okLead(), bare()]);
  started(w, "%3", S + 1);
  await tick(w);
  assert.deepEqual(acts(w), [[6, "restart", "%3", true]]);
  assert.equal(restarts(w)[0].new_pane, "%9");
  assert.equal(w.launches.length, 1);
});

test("59 s after its start nothing is done, and 2 s later it is", async (t) => {
  const w = mk(t, [okLead(), bare()]);
  started(w, "%3", S - 1);
  await tick(w);
  assert.deepEqual(fired(w), []);
  at(w, "%3", S + 1);
  await tick(w, engine(w));
  assert.equal(restarts(w).length, 1);
});

test("a pane the engine did not start is timed from when it was first seen", async (t) => {
  const w = mk(t, [okLead(), bare()]);
  await tick(w); // snapshot.adopt sets started_at
  assert.equal(pt.getPane(w.db, "%3").started_at, w.t);
  at(w, "%3", S - 1);
  await tick(w);
  assert.deepEqual(fired(w), []);
  at(w, "%3", S + CAPS.tick_s);
  await tick(w);
  assert.equal(restarts(w).length, 1);
});

test("the transcript appears: the timer is dropped and nothing is done", async (t) => {
  const w = mk(t, [okLead(), bare()]);
  started(w, "%3", 30);
  await tick(w);
  assert.deepEqual(timers(w), [["%3", 0]]);
  w.panes = [okLead(), worker({ transcript_exists: true })];
  at(w, "%3", S + 100);
  await tick(w);
  assert.deepEqual(timers(w), []);
  assert.deepEqual(fired(w), []);
});

test("a lead with no transcript is restarted too", async (t) => {
  const w = mk(t, [lead({ transcript_exists: false })]);
  started(w, "%1", S + 1);
  await tick(w);
  assert.deepEqual(restarts(w).map((e) => [e.pane, e.ok]), [["%1", true]]);
});

// a lead started with no first message: Claude Code writes the transcript at the first user message, so until then
// there is none, and the tap has no usage either
const untouched = (o = {}) => lead({ transcript_exists: false, context_tokens: null, ...o });

test("a lead waiting at its prompt for its first message is left alone", async (t) => {
  for (const context_tokens of [null, 0]) {
    const w = mk(t, [untouched({ context_tokens })]);
    started(w, "%1", S + 15);
    await tick(w);
    w.t += S;
    await tick(w);
    assert.deepEqual(fired(w), [], `context_tokens ${context_tokens}`);
    assert.deepEqual(timers(w), []);
    assert.equal(w.launches.length, 0);
  }
});

test("a lead seen waiting stays left alone when its status record goes stale", async (t) => {
  const w = mk(t, [untouched()]);
  started(w, "%1", S + 1);
  await tick(w);
  w.panes = [untouched({ session_id: null })]; // after sleep
  w.t += 600;
  await tick(w, engine(w)); // kept in the database
  await tick(w);
  assert.deepEqual(fired(w), []);
});

// a lead that waited 10 min for its first message
async function waited(t) {
  const w = mk(t, [untouched()]);
  started(w, "%1", 1);
  for (let i = 0; i < 600 / CAPS.tick_s; i++) await tick(w);
  assert.deepEqual(fired(w), []);
  return w;
}
// what a tick sees when the wait ends with no transcript yet: the first turn (Claude Code writes the file a moment after
// the message), a picker the user opened, or usage from a turn that wrote none
const AFTER_WAIT = [{ state: "spinner" }, { state: "question" }, { context_tokens: 1000 }];

test("a lead that waited is not restarted by the first tick that sees it out of its wait", async (t) => {
  for (const o of AFTER_WAIT) {
    const w = await waited(t);
    w.panes = [untouched(o)];
    await tick(w);
    assert.deepEqual(fired(w), [], JSON.stringify(o));
    assert.equal(w.launches.length, 0, JSON.stringify(o));
  }
});

test("a lead that stops waiting and still has no transcript r6_transcript_s later is restarted, once", async (t) => {
  for (const o of AFTER_WAIT) {
    const w = await waited(t);
    w.panes = [untouched(o)];
    await tick(w);
    w.t += S - 1 - CAPS.tick_s;
    await tick(w); // S - 1 after it was first seen so
    assert.deepEqual(fired(w), [], JSON.stringify(o));
    await tick(w);
    await tick(w);
    assert.deepEqual(restarts(w).map((e) => e.pane), ["%1"], JSON.stringify(o));
  }
});

test("a lead whose transcript appears in its first turn is left alone", async (t) => {
  const w = await waited(t);
  w.panes = [untouched({ state: "spinner" })];
  await tick(w);
  w.panes = [okLead({ state: "spinner" })];
  w.t += S;
  await tick(w);
  assert.deepEqual(fired(w), []);
  assert.deepEqual(timers(w), []);
});

test("a lead that waits again is timed afresh the next time it stops waiting", async (t) => {
  const w = await waited(t);
  for (let n = 0; n < 3; n++) {
    w.panes = [untouched({ state: "question" })];
    for (let i = 0; i < 3; i++) await tick(w); // a picker, open 30 s
    w.panes = [untouched()];
    await tick(w);
    // mutation: the timer kept through the wait -> a restart at the next picker's first tick
    assert.deepEqual(timers(w), []);
  }
  assert.deepEqual(fired(w), []);
});

test("ticks that did not run are not held against a lead found in its first turn", async (t) => {
  const w = mk(t, [untouched()]);
  started(w, "%1", 1);
  await tick(w);
  w.t += 600; // the engine was down, or the machine slept
  w.panes = [untouched({ state: "spinner" })];
  await tick(w, engine(w));
  assert.deepEqual(fired(w), []);
});

test("a lead that never came up, or sits in a dialog, is still restarted", async (t) => {
  for (const o of [{ session_id: null }, { state: "question" }]) {
    const w = mk(t, [untouched(o)]);
    started(w, "%1", S + 1);
    await tick(w);
    assert.equal(restarts(w).length, 1, JSON.stringify(o));
  }
});

// a new lead at "Trust this folder?": the screen shows a dialog, and Claude Code has written no status record yet
const AT_DIALOG = ["question", "permission"];
const atDialog = (state) => untouched({ state, session_id: null });

test("a new lead waiting for the user at a startup dialog is left alone", async (t) => {
  for (const state of AT_DIALOG) {
    const w = mk(t, [atDialog(state)]);
    started(w, "%1", S + 1);
    for (let i = 0; i < (3 * S) / CAPS.tick_s; i++) await tick(w);
    assert.deepEqual(fired(w), [], state);
    assert.deepEqual(w.kills, [], state);
    assert.deepEqual(w.keys, [], state);
    assert.deepEqual(timers(w), [], state);
  }
});

test("a lead whose startup dialog was answered has r6_transcript_s from then", async (t) => {
  for (const state of AT_DIALOG) {
    const w = mk(t, [atDialog(state)]);
    started(w, "%1", S + 1);
    await tick(w);
    w.t += 3 * S;
    await tick(w);
    w.panes = [untouched({ session_id: null })]; // answered, no status record yet
    await tick(w);
    assert.deepEqual(fired(w), [], state);
    w.panes = [untouched({ state: "spinner", session_id: null })];
    await tick(w);
    w.t += S - 1 - CAPS.tick_s;
    await tick(w); // S - 1 after it was first seen out of its wait
    assert.deepEqual(fired(w), [], state);
    await tick(w);
    assert.deepEqual(restarts(w).map((e) => e.pane), ["%1"], state);
  }
});

test("a worker is given its first message at its start: no usage is no excuse", async (t) => {
  const w = mk(t, [okLead(), bare({ context_tokens: null })]);
  started(w, "%3", S + 1);
  await tick(w);
  assert.equal(restarts(w).length, 1);
});

test("a restarted lead that comes up waiting is not asked about", async (t) => {
  const w = mk(t, [untouched({ session_id: null })]);
  w.ctx.launch = (argv, env) => ({ status: 0, stdout: env.TC_AGENT_DRYRUN === "1" ? "DRYRUN\n" : "launched %1\t/repo\n", stderr: "" });
  started(w, "%1", S + 1);
  await tick(w);
  w.panes = [untouched({ pid: 12 })];
  at(w, "%1", S + 1);
  await tick(w);
  await tick(w);
  assert.deepEqual(acts(w), [[6, "restart", "%1", true]]);
  assert.deepEqual(openAsks(w), []);
  assert.deepEqual(timers(w), []);
});

test("an engine job's pane, and a pane that is gone, are left alone", async (t) => {
  for (const o of [{ role: "job" }, { state: "gone" }]) {
    const w = mk(t, [okLead(), bare(o)]);
    started(w, "%3", 600);
    await tick(w);
    await tick(w);
    assert.deepEqual(fired(w), [], JSON.stringify(o));
    assert.deepEqual(timers(w), [], JSON.stringify(o));
  }
});

test("still none 61 s after the restart: one question, restart|close|leave, and no second restart", async (t) => {
  const w = await restarted(t);
  at(w, "%9", S - 1);
  await tick(w);
  assert.equal(fired(w).length, 1, "the new pane has S seconds of its own");
  at(w, "%9", S + 1);
  await tick(w, engine(w));
  // mutation: no stage carried to the new pane -> a second restart instead of the ask
  assert.deepEqual(acts(w), [[6, "restart", "%3", true], [6, "ask", "%9", true]]);
  assert.deepEqual(openAsks(w).map((r) => [r.subject, r.options]), [["%9", "restart|close|leave"]]);
  for (let i = 0; i < 10; i++) await tick(w, engine(w));
  assert.equal(fired(w).length, 2);
  assert.equal(w.launches.length, 1);
});

test("the restart's new pane is a new subject: the old one's timer goes", async (t) => {
  const w = await restarted(t);
  await tick(w);
  assert.deepEqual(timers(w), [["%9", 1]]);
});

test("the old pane listed as gone after the restart changes nothing", async (t) => {
  const w = await restarted(t);
  w.panes = [okLead(), bare({ state: "gone", pid: 0 }), bare({ pane: "%9", pid: 99 })];
  at(w, "%9", S + 1);
  await tick(w);
  assert.deepEqual(asks(w).map((e) => e.pane), ["%9"]);
  assert.equal(restarts(w).length, 1);
});

test("the restarted agent's transcript appears: no question", async (t) => {
  const w = await restarted(t);
  await tick(w);
  w.panes = [okLead(), worker({ pane: "%9", pid: 99, transcript_exists: true })];
  at(w, "%9", S + 100);
  await tick(w);
  assert.deepEqual(timers(w), []);
  assert.equal(fired(w).length, 1);
});

test("a lead restarted in its own pane is asked about, not restarted again", async (t) => {
  const w = mk(t, [lead({ transcript_exists: false })]);
  w.ctx.launch = (argv, env) => {
    if (env.TC_AGENT_DRYRUN !== "1") w.launches.push(argv);
    return { status: 0, stdout: env.TC_AGENT_DRYRUN === "1" ? "DRYRUN\n" : "launched %1\t/repo\n", stderr: "" };
  };
  started(w, "%1", S + 1);
  await tick(w);
  w.panes = [lead({ pid: 12, transcript_exists: false })];
  at(w, "%1", S - 1);
  await tick(w);
  assert.equal(fired(w).length, 1);
  at(w, "%1", S + 1);
  await tick(w, engine(w));
  assert.deepEqual(acts(w), [[6, "restart", "%1", true], [6, "ask", "%1", true]]);
  assert.equal(w.launches.length, 1);
});

test("a later start in the same pane is a new agent: restarted once in its turn", async (t) => {
  const w = mk(t, [okLead(), bare()]);
  started(w, "%3", 30);
  await tick(w);
  w.t += 600;
  started(w, "%3", 10);
  await tick(w);
  assert.deepEqual(fired(w), []);
  at(w, "%3", S + 1);
  await tick(w);
  assert.equal(restarts(w).length, 1);
});

test("a restart whose close failed is followed by the question, not by another try", async (t) => {
  const w = mk(t, [okLead(), bare()]);
  w.ctx.pidCommand = () => "claude"; // outlives every step
  started(w, "%3", S + 1);
  await tick(w);
  await tick(w);
  assert.deepEqual(acts(w), [[6, "restart", "%3", false], [6, "ask", "%3", true]]);
  for (let i = 0; i < 10; i++) await tick(w);
  assert.equal(fired(w).length, 2);
  assert.equal(events(w, "pane_close").length, 1);
});

test("a restart that closed the pane and could not start it still asks, though the pane is gone", async (t) => {
  const w = mk(t, [okLead(), bare()]);
  w.ctx.launch = (argv, env) => (env.TC_AGENT_DRYRUN === "1" ? { status: 0, stdout: "DRYRUN\n" } : { status: 1, stderr: "no room" });
  started(w, "%3", S + 1);
  await tick(w);
  w.panes = [okLead(), bare({ state: "gone", pid: 0 })];
  await tick(w);
  await tick(w);
  assert.deepEqual(acts(w), [[6, "restart", "%3", false], [6, "ask", "%3", true]]);
  assert.equal(openAsks(w).length, 1);
});

test("a teammate's lead is told to swap it, and the user is asked if nothing changes", async (t) => {
  const w = mk(t, [okLead({ teammates: ["m1"] }), teammate({ transcript_exists: false })]);
  started(w, "%4", S + 1);
  await tick(w);
  assert.deepEqual(typed(w, "%1"), ["[Engine] swap teammate m1 (rule 6)"]);
  assert.deepEqual(restarts(w).map((e) => [e.pane, e.ok, e.outcome]), [["%4", true, "asked_lead"]]);
  assert.deepEqual(typed(w, "%4"), []);
  assert.equal(w.launches.length, 0);
  await tick(w);
  assert.equal(fired(w).length, 1, "the lead has S seconds to do it");
  w.t += S;
  await tick(w);
  assert.deepEqual(asks(w).map((e) => e.pane), ["%4"]);
  assert.equal(typed(w, "%1").length, 1);
});

test("the question is cleared when the transcript appears, or the pane goes", async (t) => {
  for (const later of [[okLead(), worker({ pane: "%9", pid: 99, transcript_exists: true })], [okLead()]]) {
    const w = await restarted(t);
    at(w, "%9", S + 1);
    await tick(w);
    assert.equal(openAsks(w).length, 1);
    w.panes = later;
    await tick(w);
    assert.deepEqual(openAsks(w), []);
    assert.deepEqual(timers(w), []);
  }
});

test("the answer `close` closes the pane that was asked about", async (t) => {
  const w = await restarted(t);
  at(w, "%9", S + 1);
  await tick(w);
  assert.equal((await signal(["pane:%9", "close"])).rc, 0);
  await tick(w);
  assert.deepEqual(typed(w, "%9"), ["/exit"]);
});

test("a start that has had its transcript is never restarted, whatever later snapshots say", async (t) => {
  const w = mk(t, [okLead(), worker({ transcript_exists: true })]);
  started(w, "%3", 600);
  await tick(w);
  // panes.py says false when the agent-status record is missing or stale (after sleep, just after /clear or /resume)
  w.panes = [okLead(), bare({ state: "spinner" })];
  await tick(w);
  w.t += 600;
  await tick(w, engine(w)); // kept in the database: an engine restart does not forget it
  assert.deepEqual(fired(w), []);
  assert.equal(w.launches.length, 0);
});

test("a pane missing from a snapshot keeps the transcript it had", async (t) => {
  const w = mk(t, [okLead(), worker({ transcript_exists: true })]);
  started(w, "%3", 600);
  await tick(w);
  w.panes = [okLead()];
  await tick(w);
  w.panes = [okLead(), bare()];
  await tick(w);
  assert.deepEqual(fired(w), []);
});

test("a new start in a pane that had a transcript is timed afresh", async (t) => {
  const w = mk(t, [okLead(), worker({ transcript_exists: true })]);
  started(w, "%3", 600);
  await tick(w);
  w.panes = [okLead(), bare()];
  started(w, "%3", S + 1);
  await tick(w);
  assert.equal(restarts(w).length, 1);
});

test("the restarted pane missing from a snapshot, at once or later, is not restarted again", async (t) => {
  for (const before of [0, 1]) {
    const w = await restarted(t);
    const listed = w.panes;
    for (let i = 0; i < before; i++) await tick(w);
    w.panes = [okLead()];
    await tick(w);
    w.panes = listed;
    at(w, "%9", S + 1);
    await tick(w);
    await tick(w);
    assert.deepEqual(acts(w), [[6, "restart", "%3", true], [6, "ask", "%9", true]], `ticks before: ${before}`);
    assert.equal(w.launches.length, 1);
  }
});

test("a pane that drops out after the question comes back to a question, never to another restart", async (t) => {
  const w = await restarted(t);
  const listed = w.panes;
  at(w, "%9", S + 1);
  await tick(w);
  w.panes = [okLead()];
  await tick(w);
  w.panes = listed;
  for (let i = 0; i < 10; i++) await tick(w);
  assert.equal(restarts(w).length, 1);
  assert.equal(w.launches.length, 1);
  assert.equal(openAsks(w).length, 1);
});

test("the new agent exits at once and no pane is listed: the user is still asked, once", async (t) => {
  for (const gone of [[], [bare({ pane: "%9", state: "gone", pid: 0 })]]) {
    const w = await restarted(t);
    w.panes = [okLead(), ...gone];
    at(w, "%9", S - 1);
    await tick(w);
    assert.equal(fired(w).length, 1, "not before the new start's time is up");
    at(w, "%9", S + 1);
    await tick(w);
    for (let i = 0; i < 10; i++) await tick(w, engine(w));
    assert.deepEqual(acts(w), [[6, "restart", "%3", true], [6, "ask", "%9", true]]);
    assert.deepEqual(openAsks(w).map((r) => r.subject), ["%9"]);
  }
});

test("a restart that could not start asks, though no snapshot lists the pane at all", async (t) => {
  const w = mk(t, [okLead(), bare()]);
  w.ctx.launch = (argv, env) => (env.TC_AGENT_DRYRUN === "1" ? { status: 0, stdout: "DRYRUN\n" } : { status: 1, stderr: "no room" });
  started(w, "%3", S + 1);
  await tick(w);
  w.panes = [okLead()];
  for (let i = 0; i < 10; i++) await tick(w);
  assert.deepEqual(acts(w), [[6, "restart", "%3", false], [6, "ask", "%3", true]]);
  assert.equal(openAsks(w).length, 1);
});

test("a question about an unlisted pane is cleared when the agent turns up with its transcript", async (t) => {
  const w = await restarted(t);
  w.panes = [okLead()];
  at(w, "%9", S + 1);
  await tick(w);
  assert.equal(openAsks(w).length, 1);
  w.panes = [okLead(), worker({ pane: "%9", pid: 99, transcript_exists: true })];
  await tick(w);
  assert.deepEqual(openAsks(w), []);
  assert.deepEqual(timers(w), []);
});

test("a teammate whose pane goes after its lead was told is the lead's swap: no question", async (t) => {
  const w = mk(t, [okLead({ teammates: ["m1"] }), teammate({ transcript_exists: false })]);
  started(w, "%4", S + 1);
  await tick(w);
  w.panes = [okLead()];
  w.t += S;
  await tick(w);
  await tick(w);
  assert.deepEqual(asks(w), []);
  assert.deepEqual(timers(w), []);
});

test("a question held back by a parked spec is asked, once, when the park is answered", async (t) => {
  const w = mk(t, [lead({ transcript_exists: false })]);
  w.ctx.launch = (argv, env) => ({ status: 0, stdout: env.TC_AGENT_DRYRUN === "1" ? "DRYRUN\n" : "launched %1\t/repo\n", stderr: "" });
  edb.put(w.db, "specs", { id: "docs/x.md", position: 0, runner: "lead", state: "parked", integration: "keep", push: 0, created_at: 1, updated_at: 1 });
  const park = inbox.openWait(w.db, { spec: "docs/x.md", step: "s", question: "go on?", kind: "needs_you", recommendation: { option: "approve", why: "it can", confidence: "high" } }, w.t);
  started(w, "%1", S + 1);
  await tick(w);
  w.panes = [lead({ pid: 12, transcript_exists: false })];
  at(w, "%1", S + 1);
  await tick(w);
  for (let i = 0; i < 5; i++) await tick(w, engine(w));
  assert.deepEqual(openAsks(w), [], "the park's own question asks the user");
  w.db.prepare("UPDATE waits SET answered_at=?, answer='approve' WHERE id=?").run(w.t, park.id);
  for (let i = 0; i < 10; i++) await tick(w, engine(w));
  assert.deepEqual(acts(w), [[6, "restart", "%1", true], [6, "ask", "%1", true]]);
  assert.deepEqual(openAsks(w).map((r) => r.subject), ["%1"]);
});

test("the rule table lists rule 6", () => {
  assert.ok(require("../lib/engine/watchdog/rules").includes(rule6()));
});
