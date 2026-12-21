"use strict";
// Watchdog rule 3, a spinner whose output tokens do not move (watchdog/rule3.js): real ticks on a scratch engine db
// with recording seams.
const test = require("node:test");
const assert = require("node:assert/strict");
const pt = require("../lib/engine/panetable");
const { CAPS, lead, worker, teammate, world, engine, tick, fired, waitRows, typed, signal } = require("./watchdog_helpers");

const rule3 = () => require("../lib/engine/watchdog/rule3");

const spin = (row, o = {}) => row({ state: "spinner", output_tokens: 500, tokens_src: "tap", ...o });
const mk = (t, panes) => world(t, { panes, rules: [rule3()] });
// ticks until `s` seconds of the engine's clock have passed
const pass = async (w, s, ctx) => { for (let i = 0; i < Math.ceil(s / CAPS.tick_s); i++) await tick(w, ctx); };
const acted = (w) => fired(w).map((e) => [e.rule, e.action, e.pane]);
const escapes = (w, pane) => w.keys.filter((k) => k[0] === "send-keys" && k[2] === pane && k[3] === "Escape").length;
const timers = (w) => w.db.prepare("SELECT subject FROM watch_timers WHERE rule=3").all().map((r) => r.subject);
const WARN = "[Engine] w1 spinner flat 15 min (output tokens unchanged)";
// the first tick, which starts the stretch, then `s` seconds of it
const flat = async (w, s) => { await tick(w); await pass(w, s); };

test("a worker flat for 15 min is warned about once, to its lead; not a tick sooner", async (t) => {
  const w = mk(t, [lead(), spin(worker)]);
  await flat(w, CAPS.r3_warn_s - CAPS.tick_s);
  assert.deepEqual(fired(w), []);
  await tick(w);
  assert.deepEqual(typed(w, "%1"), [WARN]);
  assert.deepEqual(acted(w), [[3, "tell_lead", "%3"]]);
  await tick(w); await tick(w);
  await tick(w, engine(w));
  assert.equal(typed(w, "%1").length, 1);
});

test("the stretch is timed from the first tick that saw the value, not from the pane's `since`", async (t) => {
  const w = mk(t, [lead(), spin(worker, { since: 0 })]);
  await tick(w);
  assert.deepEqual(fired(w), []);
  const timer = pt.timer(w.db, 3, "%3", "flat");
  assert.deepEqual(JSON.parse(timer.data), { tokens: 500, since: w.t });
});

test("a teammate's warn goes to the lead that owns it", async (t) => {
  const w = mk(t, [lead(), lead({ pane: "%2", pid: 22, name: "other", session: "s2" }), spin(teammate, { session: "s3" })]);
  pt.upsertPane(w.db, { pane: "%4", project: "p", session: "s3", role: "teammate", name: "m1", owner: "%2", started_at: w.t });
  await flat(w, CAPS.r3_warn_s);
  assert.deepEqual(typed(w, "%2"), ["[Engine] m1 spinner flat 15 min (output tokens unchanged)"]);
  assert.deepEqual(typed(w, "%1"), []);
});

test("a lead's own warn is a feed line: nothing is typed", async (t) => {
  const w = mk(t, [spin(lead)]);
  await flat(w, CAPS.r3_warn_s);
  assert.deepEqual(acted(w), [[3, "feed", "%1"]]);
  assert.equal(fired(w)[0].text, "[Engine] claude spinner flat 15 min (output tokens unchanged)");
  assert.deepEqual(w.keys, []);
});

test("one Escape at 30 min and one question at 60 min", async (t) => {
  const w = mk(t, [lead(), spin(worker)]);
  await flat(w, CAPS.r3_escape_s - CAPS.tick_s);
  assert.equal(escapes(w, "%3"), 0);
  await tick(w);
  assert.equal(escapes(w, "%3"), 1);
  await pass(w, CAPS.r3_ask_s - CAPS.r3_escape_s - CAPS.tick_s);
  assert.equal(waitRows(w).length, 0);
  await tick(w);
  assert.deepEqual(waitRows(w).map((r) => [r.rule, r.subject, r.cond, r.options]), [[3, "%3", "flat", "escape|close|leave"]]);
  assert.equal(waitRows(w)[0].question, "w1 (%3) spinner flat 60 min (output tokens unchanged)");
  await tick(w); await tick(w);
  await tick(w, engine(w));
  assert.equal(escapes(w, "%3"), 1);
  assert.deepEqual(acted(w), [[3, "tell_lead", "%3"], [3, "escape", "%3"], [3, "tell_lead", "%3"], [3, "ask", "%3"]]);
});

test("after a gap between ticks (sleep, engine down) the Escape and the question still wait their turn", async (t) => {
  const w = mk(t, [lead(), spin(worker)]);
  await tick(w);
  w.t += 7200;
  await tick(w);
  assert.deepEqual(acted(w), [[3, "tell_lead", "%3"]]);
  // the Escape: no sooner than r3_escape_s - r3_warn_s after the warning
  await pass(w, CAPS.r3_escape_s - CAPS.r3_warn_s - CAPS.tick_s);
  assert.equal(escapes(w, "%3"), 0);
  await tick(w);
  assert.equal(escapes(w, "%3"), 1);
  // the question: no sooner than r3_ask_s - r3_escape_s after the Escape
  await pass(w, CAPS.r3_ask_s - CAPS.r3_escape_s - CAPS.tick_s);
  assert.equal(waitRows(w).length, 0);
  await tick(w);
  assert.equal(waitRows(w).length, 1);
});

const TOOL = "/bin/zsh -c source /Users/u/.claude/shell-snapshots/snapshot-zsh-1-a.sh && eval 'npm test'";
const procs = (...cmds) => [{ pid: 33, ppid: 1, cpu_s: 1, cmd: "claude" }, ...cmds.map((cmd, i) => ({ pid: 100 + i, ppid: 33, cpu_s: 0, cmd }))];

test("a pane with a live Bash tool command is not flat, however long the command runs", async (t) => {
  const w = mk(t, [lead(), spin(worker, { procs: procs(TOOL) })]);
  await flat(w, CAPS.r3_ask_s);
  assert.deepEqual(fired(w), []);
  assert.deepEqual(timers(w), []);
  // the command is over: a stretch starts then
  w.panes = [lead(), spin(worker, { procs: procs() })];
  await flat(w, CAPS.r3_warn_s - CAPS.tick_s);
  assert.deepEqual(fired(w), []);
  await tick(w);
  assert.deepEqual(typed(w, "%1"), [WARN]);
});

test("other child processes do not exempt a pane", async (t) => {
  const w = mk(t, [lead(), spin(worker, { procs: procs("node /x/mcp-server.js", "/bin/zsh -c /x/start.sh", "tail -f /Users/u/.claude/shell-snapshots/x.sh") })]);
  await flat(w, CAPS.r3_warn_s);
  assert.deepEqual(typed(w, "%1"), [WARN]);
});

const TOLD = "[Engine] interrupted w1 after 30 min with no progress: read its report or replace it";
const CONTINUE = "[Engine] you were interrupted after 30 min with no output: re-read your brief and report to the lead";

test("the Escape is reported to the lead, and the interrupted pane is told to go on once it is at its prompt", async (t) => {
  const w = mk(t, [lead(), spin(worker)]);
  await flat(w, CAPS.r3_escape_s);
  assert.deepEqual(typed(w, "%1"), [WARN, TOLD]);
  assert.deepEqual(typed(w, "%3"), []);
  w.panes = [lead(), spin(worker, { state: "prompt" })];
  await tick(w, engine(w));
  assert.deepEqual(typed(w, "%3"), [CONTINUE]);
  assert.deepEqual(timers(w), []);
  await tick(w); await tick(w);
  assert.equal(typed(w, "%3").length, 1);
});

test("an interrupted lead is told to continue the queue", async (t) => {
  const w = mk(t, [spin(lead)]);
  await flat(w, CAPS.r3_escape_s);
  assert.deepEqual(typed(w, "%1"), []);
  w.panes = [spin(lead, { state: "prompt" })];
  await tick(w);
  assert.deepEqual(typed(w, "%1"), ["[Engine] you were interrupted after 30 min with no output: continue the queue"]);
});

test("a pane that reaches its prompt long after the Escape is not typed into", async (t) => {
  const w = mk(t, [lead(), spin(worker)]);
  await flat(w, CAPS.r3_escape_s);
  await pass(w, 600);
  w.panes = [lead(), spin(worker, { state: "prompt" })];
  await tick(w);
  assert.deepEqual(typed(w, "%3"), []);
  assert.deepEqual(timers(w), []);
});

test("a pane at its prompt before any Escape is not typed into", async (t) => {
  const w = mk(t, [lead(), spin(worker)]);
  await flat(w, CAPS.r3_warn_s);
  w.panes = [lead(), spin(worker, { state: "prompt" })];
  await tick(w);
  assert.deepEqual(typed(w, "%3"), []);
});

test("the user's `escape` answer sends an Escape and the question is not asked again", async (t) => {
  const w = mk(t, [lead(), spin(worker)]);
  await flat(w, CAPS.r3_ask_s);
  assert.equal((await signal(["pane:%3", "escape"])).rc, 0);
  await tick(w); await tick(w);
  assert.equal(escapes(w, "%3"), 2);
  assert.equal(waitRows(w).length, 1);
});

test("a change of tokens starts a new stretch and clears the question", async (t) => {
  const w = mk(t, [lead(), spin(worker)]);
  await flat(w, CAPS.r3_ask_s);
  w.panes = [lead(), spin(worker, { output_tokens: 501 })];
  await tick(w);
  assert.ok(waitRows(w)[0].cleared_at);
  assert.deepEqual(JSON.parse(pt.timer(w.db, 3, "%3", "flat").data), { tokens: 501, since: w.t });
  await pass(w, CAPS.r3_warn_s - CAPS.tick_s);
  assert.equal(typed(w, "%1").length, 2, "the new stretch is not 15 min old yet");
  await tick(w);
  assert.equal(typed(w, "%1").length, 3);
});

test("tokens that keep moving never fire, whatever the screen shows: the rule reads no screen text", async (t) => {
  const w = mk(t, [lead()]);
  for (let i = 0; i < (2 * CAPS.r3_ask_s) / CAPS.tick_s; i++) {
    w.panes = [lead(), spin(worker, { output_tokens: 500 + Math.floor(i / 10), spinner: "✻ Cooking… (1h 2m · ↓ 1.2k tokens)" })];
    await tick(w);
  }
  assert.deepEqual(fired(w), []);
});

test("an unknown count is never flat", async (t) => {
  for (const [why, o] of [
    ["null tokens", { output_tokens: null }],
    ["no tokens field", { output_tokens: undefined }],
    ["unknown source", { tokens_src: "unknown" }],
  ]) {
    const w = mk(t, [lead(), spin(worker, o)]);
    await flat(w, 7200);
    // mutation: treat null as a value -> fires
    assert.deepEqual(fired(w), [], why);
    assert.deepEqual(timers(w), [], why);
    w.db.close(); w.env.restore();
  }
});

test("a job never fires", async (t) => {
  const w = mk(t, [lead(), spin(worker, { role: "job" })]);
  await flat(w, CAPS.r3_ask_s);
  assert.deepEqual(fired(w), []);
});

test("back at its prompt the timer is dropped and the question cleared; spinning again is a new stretch", async (t) => {
  const w = mk(t, [lead(), spin(worker)]);
  await flat(w, CAPS.r3_ask_s);
  w.panes = [lead(), spin(worker, { state: "prompt" })];
  await tick(w);
  assert.deepEqual(timers(w), []);
  assert.ok(waitRows(w)[0].cleared_at);
  w.panes = [lead(), spin(worker)];
  await flat(w, CAPS.r3_warn_s - CAPS.tick_s);
  assert.equal(typed(w, "%1").length, 2);
  await tick(w);
  assert.equal(typed(w, "%1").length, 3);
});

test("a question with no timer left (a usage-limit hold drops them) is cleared once its pane is gone", async (t) => {
  const w = mk(t, [lead(), spin(worker)]);
  await flat(w, CAPS.r3_ask_s);
  w.limit_hold = true;
  await tick(w);
  assert.deepEqual(timers(w), []);
  w.limit_hold = false;
  w.panes = [lead()];
  await tick(w);
  // mutation: walk the timers only -> the wait stays covered
  assert.ok(waitRows(w)[0].cleared_at);
});

test("after a usage-limit hold the stretch starts over and the old question no longer covers it", async (t) => {
  const w = mk(t, [lead(), spin(worker)]);
  await flat(w, CAPS.r3_ask_s);
  w.limit_hold = true;
  await tick(w);
  w.limit_hold = false;
  await flat(w, CAPS.r3_ask_s);
  assert.equal(waitRows(w).length, 2);
  assert.ok(waitRows(w)[0].cleared_at);
});

test("the rule table lists rule 3", () => {
  assert.ok(require("../lib/engine/watchdog/rules").includes(rule3()));
});
