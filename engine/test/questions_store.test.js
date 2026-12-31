"use strict";
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const { tmpEnv } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const rebuild = require("../lib/engine/rebuild");
const store = require("../lib/questions/store");

const F = { source: "permission", subject: "demo · w1", key: "p12-abc", question: "Do you want to proceed?", options: ["allow", "deny"],
  evidence: "rm -rf build", ref: { pane: "%12" } };
const withDb = (fn) => { const e = tmpEnv(); const d = dbm.open("p"); try { return fn(d, e); } finally { d.close(); e.restore(); } };
const seed = (d, row) => dbm.tx(d, () => { dbm.put(d, "questions", row); dbm.event(d, { kind: "question", rows: [{ table: "questions", row }] }); });

test("a fresh database has the questions table with its columns", () => withDb((d) => {
  assert.deepEqual(d.prepare("PRAGMA table_info(questions)").all().map((c) => c.name), ["id", "source", "subject", "spec", "wait", "key",
    "question", "options", "evidence", "ref", "card", "asked_at", "answered_at", "answer", "answered_by", "applied_at", "applied",
    "withdrawn_at", "withdrawn_reason", "pinged_at", "closed_at", "thread"]);
}));

test("create writes a row and its question_opened event; ids count up from 1", () => withDb((d) => {
  const a = store.create(d, F, 100);
  const b = store.create(d, { ...F, key: "p13-def" }, 101);
  assert.deepEqual([a.existing, a.row.id, b.row.id, store.qid(b.row)], [false, 1, 2, "q2"]);
  assert.deepEqual({ ...a.row }, { id: 1, source: "permission", subject: "demo · w1", spec: null, wait: null, key: "p12-abc",
    question: "Do you want to proceed?", options: "allow|deny", evidence: "rm -rf build", ref: '{"pane":"%12"}', card: null, asked_at: 100,
    answered_at: null, answer: null, answered_by: null, applied_at: null, applied: null, withdrawn_at: null, withdrawn_reason: null,
    pinged_at: null, closed_at: null, thread: null });
  const ev = d.prepare("SELECT kind, spec, detail FROM events ORDER BY seq").all();
  assert.deepEqual(ev.map((x) => [x.kind, x.spec, JSON.parse(x.detail).question]), [["question_opened", null, "q1"], ["question_opened", null, "q2"]]);
}));

// mutation: drop the live(key) check in create -> the second create gets id 2 and this test fails
test("a writer's key names one live row: create returns it until it is applied or withdrawn", () => withDb((d) => {
  const a = store.create(d, F, 100);
  const again = store.create(d, F, 101);
  assert.deepEqual([again.existing, again.row.id], [true, 1]);
  store.save(d, "answered", store.answered(a.row, "allow", "<@1>", 102), 102);
  assert.deepEqual([store.create(d, F, 103).existing, store.create(d, F, 103).row.id], [true, 1]); // answered, not applied: still live
  store.save(d, "applied", store.applied(store.get(d, 1), "pressed Yes", 104), 104);
  const c = store.create(d, F, 105);
  assert.deepEqual([c.existing, c.row.id], [false, 2]);
  store.save(d, "withdrawn", store.withdrawn(c.row, "answered at the terminal", 106), 106);
  assert.equal(store.create(d, F, 107).row.id, 3);
  assert.equal(d.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='question_opened'").get().n, 3);
}));

test("openRows, forBoard and byWait read the right rows", () => withDb((d) => {
  const lead = store.create(d, { source: "lead", subject: "lead", question: "ship?", options: ["yes", "no"] }, 100).row;
  const perm = store.create(d, F, 101).row;
  const merge = store.create(d, { ...F, source: "merge", key: "merge:7:abcd1234", options: ["merge", "keep"] }, 102).row;
  store.save(d, "answered", store.answered(lead, "yes", "<@1>", 103), 103);
  store.save(d, "answered", store.answered(perm, "allow", "<@1>", 104), 104);
  assert.deepEqual(store.openRows(d).map((r) => r.id), [merge.id]);
  assert.deepEqual(store.forBoard(d).map((r) => r.id), [perm.id]); // a lead answer is the engine's to deliver
  seed(d, store.build(d, { source: "hold", subject: "alpha", wait: "a@1", key: "wait:a@1", question: "push?", options: ["approve", "deny"] }, 105));
  assert.equal(store.byWait(d, "a@1").id, 4);
  assert.equal(store.byWait(d, "b@1"), null);
  assert.equal(store.parseQid("q12"), 12);
  assert.equal(store.parseQid("12"), null);
}));

test("a memory row is the board's to apply once it is answered", () => withDb((d) => {
  const m = store.create(d, { source: "memory", subject: "memory k3v7ab", key: "memory:p:k3v7ab", question: "Which entry is right?",
    options: ["a", "b", "both"] }, 100).row;
  assert.deepEqual(store.forBoard(d), []);
  store.save(d, "answered", store.answered(m, "a", "<@1>", 101), 101);
  assert.deepEqual(store.forBoard(d).map((r) => [r.source, r.answer]), [["memory", "a"]]);
}));

test("build refuses a source outside the eight paths", () => withDb((d) => {
  assert.throws(() => store.build(d, { ...F, source: "ops" }, 1), /not a question source: ops/);
}));

test("rebuild --check replays the questions table", () => withDb(() => {
  const d = dbm.open("p");
  try {
    const a = store.create(d, F, 100).row;
    store.save(d, "withdrawn", store.withdrawn(a, "gone", 101), 101);
  } finally { d.close(); }
  assert.deepEqual(rebuild.check("p").diffs, []);
}));
