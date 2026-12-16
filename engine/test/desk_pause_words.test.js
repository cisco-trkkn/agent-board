// tier: fast
"use strict";
// engine-desk-controls Parts 3 and 5: the desk's pause words (match, validate, actions). A scratch database and a
// scratch TC_STATE (tmpEnv); TZ is fixed so "07:00" is checked in a zone that is not UTC.
process.env.TZ = "America/New_York";
const test = require("node:test");
const assert = require("node:assert/strict");
const { tmpEnv } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const pause = require("../lib/engine/pause");
const { match } = require("../lib/desk/match");
const { validate } = require("../lib/desk/schema");
const actions = require("../lib/desk/actions");

// 2026-01-15 12:00 in New York (17:00Z)
const NOON = Date.UTC(2026, 0, 15, 17, 0, 0) / 1000;
const S = "docs/superpowers/specs/2026-11-25-engine-desk-design.md";

function mk(t) {
  const env = tmpEnv();
  const db = dbm.open("desk-pause-words-test");
  const emit = (kind, d) => {
    for (const [, r] of d.rows) db.prepare("INSERT OR REPLACE INTO desk_state (key, value, updated_at) VALUES (?, ?, ?)").run(r.key, r.value, r.updated_at);
  };
  const dctx = { db, emit, now: () => NOON };
  const state = (k) => (db.prepare("SELECT value FROM desk_state WHERE key=?").get(k) || {}).value;
  const run = (text) => { const m = match(text, { specs: [] }); return actions.run(dctx, m.action, m.args, null).text; };
  t.after(() => { db.close(); env.restore(); });
  return { db, state, run };
}

test("the pause words parse", () => {
  const is = (text, want) => assert.deepEqual(match(text, { specs: [S] }), want, text);
  is("pause", { action: "pause", args: {} });
  is("pause until 07:00", { action: "pause", args: { until: "07:00" } });
  is("Pause 2h", { action: "pause", args: { for: "2h" } });
  is("pause 30m", { action: "pause", args: { for: "30m" } });
  is("pause at 65%", { action: "threshold", args: { at: 65, window: "weekly" } });
  is("pause at 50% 5h", { action: "threshold", args: { at: 50, window: "5h" } });
  is("pause at off", { action: "threshold", args: { at: "off", window: "weekly" } });
  is("pause at off 5h", { action: "threshold", args: { at: "off", window: "5h" } });
  is("pause at 100 weekly", { action: "threshold", args: { at: 100, window: "weekly" } });
  for (const bad of ["pause at 101%", "pause at 0", "pause at", "pause at 50% 1h", "pause until 25:00", "pause until", "pause 0h", "pause 2d"]) {
    assert.match(match(bad, { specs: [S] }).error, /^usage: pause/, bad);
  }
  is("pause the queue please", null);
  is("pause now", null);
});

// mutation: match a reply's text loosely against the card's options -> a pause word could answer the hold
test("a reply to a hold card never turns a pause word into an answer", () => {
  const replyCard = { type: "question", used_at: null, spec: S, options: "approve|deny" };
  for (const text of ["pause", "pause until 07:00", "pause 2h", "pause at 65%", "pause at off 5h"]) {
    assert.notEqual(match(text, { specs: [S], replyCard }).action, "answer", text);
  }
  assert.deepEqual(match("pause at 65%", { specs: [S], replyCard }), { action: "threshold", args: { at: 65, window: "weekly" } });
});

test("validate accepts threshold {at, window} and refuses at 0, at 101, window 1h", () => {
  const v = (args) => validate({ action: "threshold", args, reply: "" });
  assert.deepEqual(v({ at: 65, window: "weekly" }), { action: "threshold", args: { at: 65, window: "weekly" }, reply: "", kind: "change" });
  assert.deepEqual(v({ at: "off", window: "5h" }).args, { at: "off", window: "5h" });
  for (const at of [0, 101, 1.5, "65"]) assert.deepEqual(v({ at, window: "5h" }), { error: "at must be 1..100 or off" }, String(at));
  assert.deepEqual(v({ at: 65, window: "1h" }), { error: "window must be weekly or 5h" });
});

test("run applies pause until, pause for, threshold and resume through pause.js", (t) => {
  const h = mk(t);
  assert.equal(h.run("pause until 07:00"), "[Engine] paused: by you until 07:00");
  assert.equal(h.state("pause_until"), String(pause.parseWhen("07:00", NOON)));
  assert.equal(h.run("pause 2h"), "[Engine] paused: by you until 14:00");
  assert.equal(h.state("pause_until"), String(NOON + 7200));
  assert.equal(h.run("pause"), "[Engine] paused: by you");
  assert.equal(h.state("paused"), "1");
  assert.equal(h.run("pause at 50% 5h"), "threshold 5h: 50%");
  assert.equal(h.state("threshold:5h"), "50");
  assert.equal(h.run("pause at off"), "threshold weekly: off");
  assert.equal(h.state("threshold:weekly"), "off");
  assert.equal(h.run("resume"), "[Engine] resumed: by you");
  assert.equal(h.state("paused"), "0");
  assert.equal(h.state("pause_until"), null);
});

// mutation: keep the `paused` row under a timed pause -> the engine does not resume at the time the line names
test("a timed pause replaces an indefinite one and says so", (t) => {
  for (const [text, hm] of [["pause 2h", "14:00"], ["pause until 07:00", "07:00"]]) {
    const h = mk(t);
    h.run("pause");
    assert.equal(h.run(text), `[Engine] paused: by you until ${hm}; it replaces the pause without an end`, text);
    assert.equal(h.state("paused"), "0", text);
    assert.equal(h.run("resume"), "[Engine] resumed: by you");
    assert.equal(h.run(text), `[Engine] paused: by you until ${hm}`, `${text}: nothing else holds`);
  }
});

test("the confirm summary and state key follow the pause", (t) => {
  const h = mk(t);
  assert.equal(actions.summary("pause", { until: "07:00" }), "pause until 07:00: no new job starts; a running job finishes");
  assert.equal(actions.summary("pause", { for: "2h" }), "pause for 2h: no new job starts; a running job finishes");
  assert.equal(actions.summary("threshold", { at: 65, window: "weekly" }), "pause at 65% (weekly usage): the running job finishes first");
  assert.equal(actions.summary("threshold", { at: "off", window: "5h" }), "pause at off (5h usage): the running job finishes first");
  const keys = [actions.stateKey(h.db, "resume", {})];
  for (const text of ["pause 2h", "pause at 65%", "pause"]) { h.run(text); keys.push(actions.stateKey(h.db, "resume", {})); }
  assert.equal(new Set(keys).size, 4, "each change moves the key");
});

// mutation: drop the describe lines from statusText -> this test fails
test("status starts with the pause and threshold lines", (t) => {
  const h = mk(t);
  const config = { usage_thresholds: { weekly: 65 } };
  assert.match(actions.readText(h.db, "status", {}, NOON, {}), /^0 specs\n/);
  h.run("pause until 07:00");
  assert.match(actions.readText(h.db, "status", {}, NOON, config), /^paused: by you until 07:00\nthresholds: weekly 65%\n0 specs\n/);
});
