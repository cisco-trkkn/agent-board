"use strict";
// Watchdog rule 7, red CI on an engine PR (watchdog/rule7.js): real ticks on a scratch engine db with recording seams.
const test = require("node:test");
const assert = require("node:assert/strict");
const edb = require("../lib/engine/db");
const pt = require("../lib/engine/panetable");
const { world, engine, tick, fired } = require("./watchdog_helpers");

const rule7 = () => require("../lib/engine/watchdog/rule7");
const URL = "https://github.com/o/r/pull/7";
const mk = (t) => world(t, { rules: [rule7()] });
const integrated = (w, o = {}) => edb.event(w.db, { kind: "integrated", spec: "docs/x.md", ts: w.t, outcome: "ci_red", url: URL, round: 0,
  checks: ["test", "lint"], mode: "fix", logs: "x", ...o });
const cursor = (w) => Number(pt.timer(w.db, 7, "cursor", "seq").data);
const maxSeq = (w) => w.db.prepare("SELECT MAX(seq) AS m FROM events").get().m;

test("posts once with failed check names", async (t) => {
  const w = mk(t);
  await tick(w);
  integrated(w);
  await tick(w);
  await tick(w);
  assert.deepEqual(w.posts, [`CI red on ${URL}: test, lint`]);
  assert.deepEqual(fired(w).map((e) => [e.rule, e.action, e.item, e.cond, e.text]), [[7, "post", `pr:${URL}`, "round-0", `CI red on ${URL}: test, lint`]]);
  assert.equal(w.db.prepare("SELECT spec FROM events WHERE kind='watchdog'").get().spec, "docs/x.md");
});

test("an integration that is not red posts nothing", async (t) => {
  const w = mk(t);
  await tick(w);
  integrated(w, { outcome: "merged" });
  await tick(w);
  assert.deepEqual(w.posts, []);
});

test("a red PR with no failed check (a conflict with its base) is posted with its url alone", async (t) => {
  const w = mk(t);
  await tick(w);
  integrated(w, { mode: "rebase", checks: [] });
  await tick(w);
  assert.deepEqual(w.posts, [`CI red on ${URL}`]);
});

test("replay posts once", async (t) => {
  const w = mk(t);
  await tick(w);
  const before = cursor(w);
  integrated(w);
  await tick(w);
  assert.ok(cursor(w) > before, "the cursor moved past the event");
  pt.setTimer(w.db, 7, "cursor", "seq", { data: String(before) });
  await tick(w);
  pt.setTimer(w.db, 7, "cursor", "seq", { data: String(before) });
  await tick(w, engine(w)); // an engine restart
  assert.equal(w.posts.length, 1);
});

test("same round twice posts once", async (t) => {
  const w = mk(t);
  await tick(w);
  integrated(w);
  integrated(w); // both read on one tick
  await tick(w);
  integrated(w); // and one on a later tick
  await tick(w);
  assert.equal(w.posts.length, 1);
});

test("new round posts again", async (t) => {
  const w = mk(t);
  await tick(w);
  integrated(w);
  await tick(w);
  integrated(w, { round: 1, checks: ["test"] });
  await tick(w);
  assert.deepEqual(w.posts, [`CI red on ${URL}: test, lint`, `CI red on ${URL}: test`]);
});

test("events are read in seq order, whatever their times say", async (t) => {
  const w = mk(t);
  await tick(w);
  integrated(w, { ts: 900, round: 0, checks: ["first"] });
  integrated(w, { ts: 100, round: 1, checks: ["second"] });
  integrated(w, { ts: 500, round: 2, checks: ["third"] });
  await tick(w);
  assert.deepEqual(w.posts, ["first", "second", "third"].map((c) => `CI red on ${URL}: ${c}`));
});

test("starts at the current max seq", async (t) => {
  const w = mk(t);
  integrated(w); // history from before the rule's first run
  const old = maxSeq(w);
  await tick(w);
  assert.deepEqual(w.posts, []);
  assert.equal(cursor(w), old);
  integrated(w, { round: 1 });
  await tick(w);
  assert.equal(w.posts.length, 1);
});

test("starts at 0 on a database with no event", async (t) => {
  const w = mk(t);
  await tick(w);
  assert.equal(cursor(w), 0);
  integrated(w);
  await tick(w);
  assert.equal(w.posts.length, 1);
});

test("rule 7 is in the engine's rule table", () => {
  assert.ok(require("../lib/engine/watchdog/rules").includes(rule7()));
});
