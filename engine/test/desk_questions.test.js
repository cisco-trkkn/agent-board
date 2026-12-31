"use strict";
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const inbox = require("../lib/engine/inbox");
const store = require("../lib/questions/store");
const questions = require("../lib/desk/questions");
const actions = require("../lib/desk/actions");
const text = require("../lib/questions/text");
const desk = require("../lib/desk");
const pause = require("../lib/engine/pause");
const { context: tickContext } = require("../lib/questions/tick");

const A = "docs/superpowers/specs/2026-01-01-alpha-design.md";
const PERM = { source: "permission", subject: "demo · w1", key: "p12-abc", question: "Do you want to proceed?", options: ["allow", "deny"] };
function mk() {
  const e = tmpEnv();
  homeChannel("p");
  const db = dbm.open("p");
  const clock = { t: 1000 };
  // atomic and emit nest as the core's do: atomic holds the write lock, an emit inside it joins that transaction
  let inTx = false;
  const race = []; // each runs once, before the next transaction takes the lock: another process's write
  const atomic = (fn) => {
    if (inTx) return fn();
    for (const f of race.splice(0)) f();
    return dbm.tx(db, () => { inTx = true; try { return fn(); } finally { inTx = false; } });
  };
  const emit = (kind, { rows = [], ...extra } = {}) => atomic(() => {
    for (const [table, row] of rows) dbm.put(db, table, row);
    dbm.event(db, { ...extra, kind, rows: rows.map(([table, row]) => ({ table, row })), ts: clock.t });
  });
  const dctx = { db, now: () => clock.t, emit, atomic, project: "p", effects: [], engineRunning: true, config: {} };
  const ops = () => { const dir = path.join(e.state, "discord", "p", "outbox"); let n = []; try { n = fs.readdirSync(dir); } catch (_) { /* none yet */ }
    return n.filter((x) => x.endsWith(".json")).sort().map((x) => JSON.parse(fs.readFileSync(path.join(dir, x), "utf8"))); };
  const pings = () => ops().filter((o) => o.op === "post");
  const pinned = () => ops().filter((o) => o.op === "needs_you");
  const cards = () => db.prepare("SELECT detail FROM events WHERE kind='desk' ORDER BY seq").all().map((x) => JSON.parse(x.detail).card).filter(Boolean);
  const wait = (w) => emit("test_seed", { rows: [["waits", { step: "core:park:1", kind: "needs_you", options: "approve|deny|fail",
    recommendation: JSON.stringify({ option: "approve", why: "w", confidence: "low" }), asked_at: clock.t, answered_at: null, answer: null, note: null, ...w }]] });
  const card = (id, w, o = {}) => emit("test_seed", { rows: [["desk_cards", { id, type: "question", src_row: null, action: null, args: null, hash: null,
    options: w.options || "approve|deny|fail", spec: w.spec, wait: w.id, state_key: null, text: "q", created_at: clock.t, expires_at: null, used_at: null, ...o }]] });
  const q = (id) => ({ ...store.get(db, id) });
  const waitRow = (id) => ({ ...db.prepare("SELECT * FROM waits WHERE id=?").get(id) });
  const close = (id, o) => emit("test_seed", { rows: [["waits", { ...waitRow(id), ...o }]] });
  return { e, db, race, clock, dctx, ops, pings, pinned, cards, wait, waitRow, close, card, q, emit, done() { db.close(); e.restore(); } };
}

// ops() sorts by file name, whose order within one millisecond is random: the newest is the one not seen before
const fresh = (h, seen) => { const all = h.pinned().map((o) => JSON.stringify(o)); for (const s of seen) all.splice(all.indexOf(s), 1); seen.push(...all); return all.map((s) => JSON.parse(s)); };

test("a board row gets one full card with its q buttons, once", () => {
  const h = mk();
  try {
    store.create(h.db, PERM, 1000);
    questions.tick(h.dctx);
    questions.tick(h.dctx);
    const cs = h.cards();
    assert.equal(cs.length, 1);
    assert.equal(cs[0].type, "question");
    assert.deepEqual(cs[0].buttons.map((b) => b.custom_id), ["ab:desk:q1:opt:0", "ab:desk:q1:opt:1"]);
    assert.equal(h.q(1).card, cs[0].id);
  } finally { h.done(); }
});

test("an open wait gets one linked row, and its answer closes it with who answered", () => {
  const h = mk();
  try {
    h.wait({ id: "w1", spec: A, question: "merge alpha?\nevidence…" });
    h.card("c1", { id: "w1", spec: A });
    questions.tick(h.dctx);
    const r = store.byWait(h.db, "w1");
    assert.deepEqual([r.source, r.subject, r.spec, r.question, r.options, r.card, r.key],
      ["park", "alpha", A, "merge alpha?", "approve|deny|fail", "c1", "wait:w1"]);
    questions.tick(h.dctx);
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM questions").get().n, 1);
    h.close("w1", { answered_at: 1010, answer: "approve" });
    inbox.insert(h.db, { source: "user", source_id: "s1", spec: A, kind: "signal", payload: { answer: "approve", note: "from Discord", wait: "w1" } }, 1010);
    questions.tick(h.dctx);
    assert.deepEqual([h.q(r.id).answer, h.q(r.id).answered_at, h.q(r.id).answered_by], ["approve", 1010, "you on Discord"]);
    h.wait({ id: "w2", spec: A, question: "again?" });
    questions.tick(h.dctx);
    h.close("w2", { answered_at: 1011, answer: "dropped", note: "dropped by the user" });
    questions.tick(h.dctx);
    const d = store.byWait(h.db, "w2");
    assert.deepEqual([d.withdrawn_reason, d.withdrawn_at, d.answer], ["dropped by the user", 1011, null]);
  } finally { h.done(); }
});

test("who answered: the terminal, the engine, a lead's wait; every closing word without an answer withdraws", () => {
  const h = mk();
  try {
    for (const id of ["w1", "w2"]) h.wait({ id, spec: A, question: "q?" });
    h.wait({ id: "w3", spec: "lead:L1", step: "desk:lead", question: "q?" });
    for (const id of ["w4", "w5", "w6"]) h.wait({ id, spec: A, question: "q?" });
    questions.tick(h.dctx);
    inbox.insert(h.db, { source: "user", source_id: "s1", spec: A, kind: "signal", payload: { answer: "deny", wait: "w1" } }, 1001);
    h.close("w1", { answered_at: 1001, answer: "deny" });
    h.close("w2", { answered_at: 1001, answer: "approve" });
    h.close("w3", { answered_at: 1001, answer: "approve" });
    h.close("w4", { answered_at: 1001, answer: "closed", note: "the spec ended" });
    h.close("w5", { answered_at: 1001, answer: "job_ended" });
    h.close("w6", { answered_at: 1001, answer: "worker_busy" });
    questions.tick(h.dctx);
    const by = (id) => store.byWait(h.db, id);
    assert.deepEqual(["w1", "w2", "w3"].map((id) => by(id).answered_by), ["the terminal", "the engine", "you on Discord"]);
    assert.deepEqual(["w4", "w5", "w6"].map((id) => by(id).withdrawn_reason), ["the spec ended", "the spec was closed", "the spec was closed"]);
  } finally { h.done(); }
});

test("a hold wait links as hold with approve|deny; an on-demand lead's wait as lead; a later card is attached", () => {
  const h = mk();
  try {
    h.wait({ id: "w1", spec: A, step: "core:hold:h1", question: "push?" });
    h.wait({ id: "w2", spec: "lead:L1", step: "desk:lead", question: "which?", options: "yes|no",
      recommendation: JSON.stringify({ option: "yes", why: "w", confidence: "low" }) });
    questions.tick(h.dctx);
    const a = store.byWait(h.db, "w1");
    const b = store.byWait(h.db, "w2");
    assert.deepEqual([a.source, a.options, a.card], ["hold", "approve|deny", null]);
    assert.deepEqual([b.source, b.subject, b.spec, b.options], ["lead", "on-demand lead", null, "yes|no"]);
    h.card("c1", { id: "w1", spec: A });
    questions.tick(h.dctx);
    assert.equal(h.q(a.id).card, "c1");
    assert.equal(h.cards().length, 0); // a wait's full card is questionCards' job
  } finally { h.done(); }
});

test("an answered row's card is edited with its closing line; a withdrawal after the answer also posts a reply", () => {
  const h = mk();
  try {
    store.create(h.db, PERM, 1000);
    questions.tick(h.dctx);
    const id = h.q(1).card;
    store.save(h.db, "answered", store.answered(h.q(1), "allow", "<@77>", 1005), 1005);
    questions.tick(h.dctx);
    assert.deepEqual(h.cards().at(-1), { id, type: "question", edit: true,
      text: "demo · w1: Do you want to proceed?\nanswered allow at 00:16Z by <@77>", buttons: [] });
    const n = h.cards().length;
    questions.tick(h.dctx);
    assert.equal(h.cards().length, n);
    store.save(h.db, "withdrawn", store.withdrawn(h.q(1), "the prompt changed", 1020), 1020);
    h.clock.t = 1021;
    questions.tick(h.dctx);
    const added = h.cards().slice(n);
    assert.equal(added.length, 2);
    assert.ok(added.some((c) => c.type === "reply" && c.text === "ℹ️ q1 demo · w1: withdrawn: the prompt changed"));
    assert.ok(added.some((c) => c.edit && c.id === id && c.text.endsWith("withdrawn: the prompt changed")));
    questions.tick(h.dctx);
    assert.equal(h.cards().length, n + 2);
  } finally { h.done(); }
});

const ask = (h, key, t) => store.create(h.db, { ...PERM, key }, t);
const at = (h, t) => { h.clock.t = t; questions.tick(h.dctx); };

test("a burst pings once; a later row gets its own ping", () => {
  const h = mk();
  try {
    ask(h, "k1", 1000); ask(h, "k2", 1005); ask(h, "k3", 1010);
    at(h, 1015);
    assert.deepEqual(h.pings(), []);
    at(h, 1030);
    assert.deepEqual(h.pings(), [{ op: "post", text: "3 new questions (see Needs you, pinned)", tier: "decision", mention_user: true }]);
    at(h, 1031);
    assert.equal(h.pings().length, 1);
    ask(h, "k4", 1031);
    at(h, 1040);
    assert.equal(h.pings().length, 1);
    at(h, 1052);
    assert.equal(h.pings().length, 2);
    assert.ok(h.pings().some((p) => p.text.startsWith("new question: demo · w1: ")));
  } finally { h.done(); }
});

test("a steady trickle is pinged by 120 s", () => {
  const h = mk();
  try {
    for (let t = 1000; t <= 1120; t += 10) { ask(h, `k${t}`, t); at(h, t); }
    assert.ok(h.pings().length >= 1);
  } finally { h.done(); }
});

const hm = (t) => pause.fmt(t, t);
// the board of a database with nothing but its open questions
const boardText = (needs, t) => `${needs}\n\nDoing\nlead side unknown\n\nNext: nothing\n\nDone since you last wrote: nothing\n\nupdated ${hm(t)}`;

test("the Needs you op follows the open set and is written only on change", () => {
  const h = mk();
  try {
    const seen = [];
    questions.tick(h.dctx);
    const empty = boardText("Nothing needs you", 1000);
    assert.deepEqual(fresh(h, seen), [{ op: "needs_you", text: empty, rows: [], full: empty }]);
    h.clock.t = 1031;
    questions.tick(h.dctx);
    assert.deepEqual(fresh(h, seen), []);
    store.create(h.db, PERM, 1000);
    questions.tick(h.dctx);
    const [op, ...more] = fresh(h, seen);
    assert.deepEqual(more, []);
    assert.ok(op.text.startsWith("Needs you (1)"));
    assert.deepEqual(op.rows, [[{ label: "1. allow", style: 2, custom_id: "ab:desk:q1:opt:0" },
      { label: "1. deny", style: 2, custom_id: "ab:desk:q1:opt:1" }]]);
    store.save(h.db, "answered", store.answered(h.q(1), "allow", "<@77>", 1031), 1031);
    h.clock.t = 1062;
    questions.tick(h.dctx);
    assert.deepEqual(fresh(h, seen).map((o) => o.text), [boardText("Nothing needs you", 1062)]);
  } finally { h.done(); }
});

// mutation: show the raw option in onQuestionTap or buttonsOf -> the label assertions fail
test("a memory row's pinned buttons and tap reply show labels; the stored answer stays a", () => {
  const h = mk();
  try {
    store.create(h.db, { source: "memory", subject: "memory k3v7ab", key: "memory:p:k3v7ab", question: "Which entry is right?",
      options: ["a", "b", "both"] }, 1000);
    questions.tick(h.dctx);
    assert.deepEqual(h.pinned().at(-1).rows[0].map((b) => b.label), ["1. A is right", "1. B is right", "1. Both are true"]);
    inbox.insert(h.db, { source: "button", source_id: "s9", kind: "tap", payload: { custom_id: "ab:desk:q1:opt:0", message_id: "m", author_id: "1" } }, 1001);
    desk.handle(h.dctx, h.db.prepare("SELECT * FROM inbox WHERE source_id='s9'").get());
    assert.ok(h.cards().some((c) => c.type === "reply" && c.text === "ℹ️ answered q1 (memory k3v7ab): A is right"), JSON.stringify(h.cards()));
    assert.equal(h.q(1).answer, "a");
  } finally { h.done(); }
});

// The board ops one tick at t writes
const step = (h, seen, t) => { h.clock.t = t; questions.tick(h.dctx); return fresh(h, seen); };
const state = (h, key) => Number((h.db.prepare("SELECT value FROM desk_state WHERE key=?").get(key) || {}).value);

test("a change inside 30 s waits for the first tick after it", () => {
  const h = mk();
  try {
    const seen = [];
    assert.equal(step(h, seen, 1000).length, 1); // the first ever write is immediate
    store.create(h.db, PERM, 1000);
    assert.deepEqual(step(h, seen, 1001), []);
    assert.deepEqual(step(h, seen, 1029), []);
    const [op, ...more] = step(h, seen, 1030);
    assert.deepEqual(more, []);
    assert.ok(op.text.startsWith("Needs you (1)"), op.text);
    assert.equal(state(h, "needs_you_at"), 1030);
    assert.deepEqual(step(h, seen, 1070), []);
  } finally { h.done(); }
});

test("no change, no op: the updated line is not part of the change, a line with the word updated is", () => {
  const h = mk();
  try {
    const seen = [];
    store.create(h.db, { ...PERM, question: "keep the updated file?" }, 1000);
    assert.equal(step(h, seen, 1000).length, 1);
    assert.deepEqual(step(h, seen, 1100), []);
    store.save(h.db, "asked", { ...h.q(1), question: "drop the updated file?" }, 1100);
    const [op] = step(h, seen, 1140);
    assert.ok(op && op.text.includes("drop the updated file?"), JSON.stringify(op));
  } finally { h.done(); }
});

// mutation: drop the heartbeat branch -> the 1600 assertion fails
test("a heartbeat every 10 minutes while the engine runs", () => {
  const h = mk();
  try {
    const seen = [];
    step(h, seen, 1000);
    assert.deepEqual(step(h, seen, 1599), []);
    assert.deepEqual(step(h, seen, 1600).map((o) => o.text), [boardText("Nothing needs you", 1600)]);
    assert.deepEqual([state(h, "needs_you_at"), state(h, "board_engine_at")], [1600, 1600]);
    assert.deepEqual(step(h, seen, 2199), []);
    assert.equal(step(h, seen, 2200).length, 1);
  } finally { h.done(); }
});

test("a minute of aging writes nothing", () => {
  const h = mk();
  try {
    const seen = [];
    store.create(h.db, PERM, 1000);
    const [op] = step(h, seen, 1000);
    assert.ok(op.text.includes("<t:1000:R>"), op.text);
    for (const t of [1060, 1180]) assert.deepEqual(step(h, seen, t), [], String(t));
  } finally { h.done(); }
});

// mutations: compare >= 5 minutes -> the 1600 assertion fails; header from needs_you_at -> the three later ticks write
test("with no engine the header says engine stopped after 10 minutes, once", () => {
  const h = mk();
  try {
    const seen = [];
    store.create(h.db, PERM, 1000);
    step(h, seen, 1000);
    h.dctx.engineRunning = false;
    for (const t of [1300, 1600]) assert.deepEqual(step(h, seen, t), [], `not before 10 minutes: ${t}`);
    const header = `engine stopped since ${hm(1000)}\n\n`;
    const [op, ...more] = step(h, seen, 1601);
    assert.deepEqual(more, []);
    assert.ok(op.text.startsWith(`${header}Needs you (1)`), op.text);
    for (const t of [1700, 2300, 3000]) assert.deepEqual(step(h, seen, t), [], String(t));
    store.save(h.db, "answered", store.answered(h.q(1), "allow", "<@77>", 3000), 3000);
    const [later, ...rest] = step(h, seen, 3040);
    assert.deepEqual(rest, []);
    assert.equal(later.text, header + boardText("Nothing needs you", 3040));
    // a change with no engine is throttled too
    store.create(h.db, { ...PERM, key: "k2" }, 3040);
    assert.deepEqual(step(h, seen, 3050), []);
    assert.ok(step(h, seen, 3070)[0].text.startsWith(`${header}Needs you (1)`));
    assert.equal(state(h, "board_engine_at"), 1000);
    // the engine is back: its first tick drops the header, after the throttle
    h.dctx.engineRunning = true;
    assert.deepEqual(step(h, seen, 3080), []);
    const [back] = step(h, seen, 3100);
    assert.ok(back.text.startsWith("Needs you (1)"), back.text);
    assert.equal(state(h, "board_engine_at"), 3100);
  } finally { h.done(); }
});

// mutation: heartbeat from needs_you_at -> the engine's return writes nothing
test("an engine that returns refreshes its time with nothing changed, so a second stop names it", () => {
  const h = mk();
  try {
    const seen = [];
    const min = (m) => 1000 + m * 60;
    step(h, seen, min(0));
    h.dctx.engineRunning = false;
    store.create(h.db, PERM, min(9));
    assert.equal(step(h, seen, min(9)).length, 1);
    h.dctx.engineRunning = true;
    assert.equal(step(h, seen, min(10)).length, 1);
    assert.equal(state(h, "board_engine_at"), min(10));
    h.dctx.engineRunning = false;
    for (const m of [18, 19, 20]) assert.deepEqual(step(h, seen, min(m)), [], `no header yet: ${m}`);
    const [op] = step(h, seen, min(20) + 1);
    assert.ok(op.text.startsWith(`engine stopped since ${hm(min(10))}\n\n`), op.text);
  } finally { h.done(); }
});

// mutation: stamp board_engine_at on every repost -> the engine time moves to 1700 and the next header is gone
test("status with no engine still reposts, under the stopped header", () => {
  const h = mk();
  try {
    const seen = [];
    step(h, seen, 1000);
    h.dctx.engineRunning = false;
    for (const t of [1700, 1800]) {
      h.clock.t = t;
      questions.repost(h.dctx);
      const [op] = fresh(h, seen);
      assert.equal(op.repost, true);
      assert.ok(op.text.startsWith(`engine stopped since ${hm(1000)}\n\n`), op.text);
    }
    assert.equal(state(h, "board_engine_at"), 1000);
  } finally { h.done(); }
});

test("a stop a day old or more shows its date", () => {
  const h = mk();
  try {
    const seen = [];
    step(h, seen, 1000);
    h.dctx.engineRunning = false;
    const [op] = step(h, seen, 1000 + 86400);
    const dated = pause.fmt(1000, 1000 - 86400);
    assert.notEqual(dated, hm(1000));
    assert.ok(op.text.startsWith(`engine stopped since ${dated}\n\n`), op.text);
  } finally { h.done(); }
});

// mutation: leave the catch silent -> no line
test("a board that cannot be written prints one line with the error and the tick goes on", (t) => {
  const h = mk();
  try {
    fs.mkdirSync(path.join(h.e.state, "discord", "p"), { recursive: true });
    fs.writeFileSync(path.join(h.e.state, "discord", "p", "outbox"), "a file where the folder goes");
    const err = [];
    const spy = t.mock.method(process.stderr, "write", (s) => { err.push(String(s)); return true; });
    try { questions.tick(h.dctx); } finally { spy.mock.restore(); }
    assert.equal(err.length, 1, err.join(""));
    assert.match(err[0], /^engine: desk: board not written: .*(EEXIST|ENOTDIR).*\n$/);
  } finally { h.done(); }
});

test("with no engine and no engine time yet, the 10 minutes start at the first render", () => {
  const h = mk();
  try {
    const seen = [];
    h.dctx.engineRunning = false;
    assert.ok(step(h, seen, 1000)[0].text.startsWith("Nothing needs you"));
    assert.equal(state(h, "board_engine_at"), 1000);
    assert.deepEqual(step(h, seen, 1600), []);
    assert.ok(step(h, seen, 1601)[0].text.startsWith(`engine stopped since ${hm(1000)}\n\n`));
  } finally { h.done(); }
});

test("the board shows the lead file and the mark, and a garbled one never stops it", () => {
  const h = mk();
  try {
    const seen = [];
    const file = (name, body) => { const dir = path.join(h.e.state, "discord", "p"); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), body); };
    file("lead-board.json", JSON.stringify({ ts: 1000, tasks: [{ id: "1", subject: "tidy the docs", status: "in_progress" }],
      agents: [], spec_floor: null, completed: [{ subject: "old work", ts: 500 }, { subject: "new work", ts: 900 }] }));
    file("bridge-state.json", JSON.stringify({ user_seen_at: 600 }));
    const [op] = step(h, seen, 1000);
    assert.ok(op.text.includes("Doing\ntidy the docs\n"), op.text);
    assert.ok(op.text.includes("new work: done") && !op.text.includes("old work"), op.text);
    file("lead-board.json", "{not json");
    file("bridge-state.json", "[");
    const [next] = step(h, seen, 1040);
    assert.ok(next.text.includes("Doing\nlead side unknown\n"), next.text);
  } finally { h.done(); }
});

test("the engine's desk context says the engine runs, the question tick's says it does not", () => {
  assert.equal(desk.context({}).engineRunning, true);
  assert.equal(desk.context({ engineRunning: false }).engineRunning, false);
  const h = mk();
  try { assert.equal(tickContext(h.db, "p", () => 1).dctx.engineRunning, false); } finally { h.done(); }
});

test("a hold on the pinned board names the file and why, and its row keeps the full question", () => {
  const h = mk();
  try {
    const question = "Write: /Users/francisco.ruiz/agent-board/.claude/worktrees/k2-effectiveness-measure/docs/superpowers/metrics/gates/K2.md";
    h.wait({ id: "w3", spec: A, step: "core:hold:h1", question });
    h.emit("awaiting_you", { spec: A, step: "core:hold:h1", stored: { call_hash: "abc", rule: "improve_protected:0" } });
    h.wait({ id: "w4", spec: "docs/superpowers/specs/2026-01-01-beta-design.md", step: "core:hold:h2", question: "Edit: /r/proj/claude/worker.md" });
    h.emit("test_seed", { rows: [["settings", { key: "repo", value: "/r/proj/.git", updated_at: 1 }]] });
    questions.tick(h.dctx);
    const [op] = h.pinned();
    assert.match(op.text, /: approve write to docs\/superpowers\/metrics\/gates\/K2\.md \(protected file\) · /);
    assert.match(op.text, /: approve edit of claude\/worker\.md · /);
    assert.equal(h.db.prepare("SELECT question FROM questions WHERE wait='w3'").get().question, question);
  } finally { h.done(); }
});

test("a hold row's pinned buttons are its card's own, and a used card gives none", () => {
  const h = mk();
  try {
    h.wait({ id: "w3", spec: A, step: "core:hold:h1", question: "push?" });
    h.emit("awaiting_you", { spec: A, step: "core:hold:h1", stored: { call_hash: "abc", rule: "git_push" } });
    const w = h.waitRow("w3");
    h.card("c3", { id: "w3", spec: A }, { options: "approve|deny", hash: actions.holdHash(h.db, w) });
    const tag = actions.holdTag(h.db, w);
    const seen = [];
    questions.tick(h.dctx);
    assert.deepEqual(fresh(h, seen)[0].rows.flat().map((b) => b.custom_id), [`ab:desk:c3:hold:approve:${tag}`, `ab:desk:c3:hold:deny:${tag}`]);
    const c = h.db.prepare("SELECT * FROM desk_cards WHERE id='c3'").get();
    h.emit("test_seed", { rows: [["desk_cards", { ...c, used_at: 1001 }]] });
    h.clock.t = 1031;
    questions.tick(h.dctx);
    const [op] = fresh(h, seen);
    assert.deepEqual(op.rows, []);
    assert.ok(op.text.startsWith("Needs you (1)"));
  } finally { h.done(); }
});

test("afterDrain runs the question loop", async () => {
  const h = mk();
  try {
    store.create(h.db, PERM, 1000);
    await desk.afterDrain(h.dctx, { skip: async () => true });
    assert.equal(h.cards().filter((c) => c.type === "question").length, 1);
  } finally { h.done(); }
});

// The board process, on its own connection: it writes a row between the tick's read and the tick's write.
function other(h, what, change) {
  const db2 = dbm.open("p");
  h.race.push(() => { try { store.save(db2, what, change({ ...store.get(db2, 1) }), h.clock.t); } finally { db2.close(); } });
}
const pull = (h) => other(h, "withdrawn", (row) => store.withdrawn(row, "the prompt changed", h.clock.t));

test("a row withdrawn while its card is being posted stays withdrawn and gets no card", () => {
  const h = mk();
  try {
    store.create(h.db, PERM, 1000);
    pull(h);
    questions.tick(h.dctx);
    assert.deepEqual([h.q(1).withdrawn_reason, h.q(1).card, h.cards().length], ["the prompt changed", null, 0]);
  } finally { h.done(); }
});

test("a row applied while its card is being closed stays applied", () => {
  const h = mk();
  try {
    store.create(h.db, PERM, 1000);
    questions.tick(h.dctx);
    store.save(h.db, "answered", store.answered(h.q(1), "allow", "<@77>", 1005), 1005);
    other(h, "applied", (row) => store.applied(row, "keys sent", 1006));
    questions.tick(h.dctx);
    assert.deepEqual([h.q(1).applied_at, h.q(1).applied, h.q(1).closed_at, store.forBoard(h.db).length], [1006, "keys sent", 1000, 0]);
  } finally { h.done(); }
});

test("a row withdrawn while it is being pinged stays withdrawn", () => {
  const h = mk();
  try {
    store.create(h.db, PERM, 1000);
    questions.tick(h.dctx);
    h.clock.t = 1030;
    pull(h);
    questions.ping(h.dctx);
    assert.equal(h.q(1).withdrawn_reason, "the prompt changed");
  } finally { h.done(); }
});

test("a wait's row withdrawn under the tick stays withdrawn: at the card attach and at the close", () => {
  for (const stage of ["attach", "close"]) {
    const h = mk();
    try {
      h.wait({ id: "w1", spec: A, question: "q?" });
      questions.tick(h.dctx);
      if (stage === "attach") h.card("c1", { id: "w1", spec: A });
      else h.close("w1", { answered_at: 1001, answer: "approve" });
      pull(h);
      questions.linkWaits(h.dctx);
      // the card id lands on the fresh row, which keeps its withdrawal
      assert.deepEqual([h.q(1).withdrawn_reason, h.q(1).card, h.q(1).answered_at], ["the prompt changed", stage === "attach" ? "c1" : null, null], stage);
    } finally { h.done(); }
  }
});

test("a wait linked by another tick is not linked twice", () => {
  const h = mk();
  try {
    h.wait({ id: "w1", spec: A, question: "q?" });
    const db2 = dbm.open("p");
    h.race.push(() => { try { store.create(db2, { source: "park", subject: "alpha", spec: A, wait: "w1", key: "wait:w1", question: "q?", options: ["approve"] }, 1000); } finally { db2.close(); } });
    questions.linkWaits(h.dctx);
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM questions").get().n, 1);
  } finally { h.done(); }
});

test("a changed answer on a held wait is copied to its row; a drop of it withdraws the row", () => {
  const h = mk();
  try {
    h.wait({ id: "w1", spec: A, step: "core:hold:h1", question: "push?" });
    questions.tick(h.dctx);
    h.close("w1", { answered_at: 1001, answer: "approve" });
    questions.tick(h.dctx);
    assert.deepEqual([h.q(1).answer, h.q(1).answered_by], ["approve", "the engine"]);
    h.close("w1", { answered_at: 1005, answer: "deny" });
    inbox.insert(h.db, { source: "user", source_id: "s2", spec: A, kind: "signal", payload: { answer: "deny", note: "from Discord", wait: "w1" } }, 1005);
    questions.tick(h.dctx);
    assert.deepEqual([h.q(1).answer, h.q(1).answered_at, h.q(1).answered_by], ["deny", 1005, "you on Discord"]);
    const n = h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind LIKE 'question%'").get().n;
    questions.tick(h.dctx);
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind LIKE 'question%'").get().n, n);
    h.close("w1", { answered_at: 1009, answer: "dropped" });
    questions.tick(h.dctx);
    assert.deepEqual([h.q(1).withdrawn_at, h.q(1).withdrawn_reason], [1009, "the spec was closed"]);
  } finally { h.done(); }
});

test("needsLines numbers the lines that fit the budget, each link counted as LINK_LEN, with their rows", () => {
  const item = (id) => ({ row: { id, source: "hold", subject: "s", question: "q?", card: `c${id}`, asked_at: 1000 },
    buttons: [{ label: "ok", style: 2, custom_id: `ab:desk:q${id}:opt:0` }] });
  const items = [1, 2, 3].map(item);
  const one = "1. s: q? · <t:1000:R> ";
  const cost = one.length + text.LINK_LEN + 1; // the newline
  const two = text.needsLines(items, 2 * cost);
  assert.deepEqual(two.lines, [`${one}{{c1}}`, "2. s: q? · <t:1000:R> {{c2}}"]);
  assert.deepEqual([two.shown, two.rows.map((r) => r[0].label)], [2, ["1. ok", "2. ok"]]);
  assert.equal(text.needsLines(items, 2 * cost - 1).shown, 1);
});

test("spares: the number changes without a ping", () => {
  const h = mk();
  try {
    const dctx = { ...h.dctx, project: "agent-board" };
    const dir = path.join(h.e.state, "discord", "agent-board", "outbox");
    const seen = new Set();
    const written = (t) => {
      h.clock.t = t;
      questions.tick(dctx);
      let names = [];
      try { names = fs.readdirSync(dir).filter((n) => n.endsWith(".json") && !seen.has(n)); } catch (_) { /* none yet */ }
      return names.map((n) => { seen.add(n); return JSON.parse(fs.readFileSync(path.join(dir, n), "utf8")); });
    };
    const spare = (name, state) => {
      const d = path.join(h.e.state, "discord", "_spare", name);
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, "spare.json"), JSON.stringify({ added: 1, state }));
    };
    spare("spare-1", "ok");
    spare("spare-2", "ok");
    const [two] = written(1000);
    assert.doesNotMatch(two.text, /Spare bots/);
    spare("spare-2", "claimed");
    const one = written(1031);
    assert.deepEqual(one.map((o) => [o.op, o.repost]), [["needs_you", undefined]]); // an edit of the pinned message, no post
    assert.match(one[0].text, /^Spare bots: 1 left, top up at the Mac$/m);
    spare("spare-1", "bad");
    const none = written(1062);
    assert.deepEqual(none.map((o) => o.op), ["needs_you"]);
    assert.match(none[0].text, /^Spare bots: 0 left, top up at the Mac$/m);
  } finally { h.done(); }
});
