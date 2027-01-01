"use strict";
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const inbox = require("../lib/engine/inbox");
const store = require("../lib/questions/store");
const questions = require("../lib/desk/questions");
const actions = require("../lib/desk/actions");
const desk = require("../lib/desk");

const A = "docs/superpowers/specs/2026-01-01-alpha-design.md";
const PERM = { source: "permission", subject: "demo · w1", key: "p12-abc", question: "Do you want to proceed?", options: ["allow", "deny"] };
const STALE = "state changed; ask again";

function mk() {
  const e = tmpEnv();
  homeChannel("p");
  const db = dbm.open("p");
  const clock = { t: 1000 };
  let inTx = false;
  const atomic = (fn) => (inTx ? fn() : dbm.tx(db, () => { inTx = true; try { return fn(); } finally { inTx = false; } }));
  const emit = (kind, { rows = [], ...extra } = {}) => atomic(() => {
    for (const [table, row] of rows) dbm.put(db, table, row);
    dbm.event(db, { ...extra, kind, rows: rows.map(([table, row]) => ({ table, row })), ts: clock.t });
  });
  const dctx = { db, now: () => clock.t, emit, atomic, project: "p", effects: [] };
  const events = () => db.prepare("SELECT detail FROM events WHERE kind='desk' ORDER BY seq").all().map((x) => JSON.parse(x.detail));
  // cards.reply puts every reply in the message shape (the info icon); the assertions below read the words
  const replies = () => events().map((d) => d.card).filter((c) => c && c.type === "reply").map((c) => { assert.ok(c.text.startsWith("ℹ️ "), c.text); return c.text.slice("ℹ️ ".length); });
  const wait = (w) => emit("test_seed", { rows: [["waits", { step: "core:park:1", kind: "needs_you", options: "approve|deny|fail",
    recommendation: JSON.stringify({ option: "approve", why: "w", confidence: "low" }), asked_at: clock.t, answered_at: null, answer: null, note: null, ...w }]] });
  const card = (id, w, o = {}) => emit("test_seed", { rows: [["desk_cards", { id, type: "question", src_row: null, action: null, args: null, hash: null,
    options: w.options || "approve|deny|fail", spec: w.spec, wait: w.id, state_key: null, text: "q", created_at: clock.t, expires_at: null, used_at: null, ...o }]] });
  const q = (id) => ({ ...store.get(db, id) });
  const waitRow = (id) => ({ ...db.prepare("SELECT * FROM waits WHERE id=?").get(id) });
  const close = (id, o) => emit("test_seed", { rows: [["waits", { ...waitRow(id), ...o }]] });
  // the wait is answered from Discord at `t`, and the question loop copies that onto its linked row
  const answer = (id, option, t) => {
    close(id, { answered_at: t, answer: option });
    inbox.insert(db, { source: "user", source_id: `s-${id}-${t}`, spec: A, kind: "signal", payload: { answer: option, note: "from Discord", wait: id } }, t);
    questions.tick(dctx);
  };
  let n = 0;
  const tap = (custom_id, author = "77") => desk.handle(dctx, { id: 900 + ++n, source: "button", kind: "tap",
    payload: JSON.stringify({ custom_id, message_id: "m", author_id: author }) });
  // the user's typed reply to a card, as the bridge's inbox row carries it
  const type = (reply_card, text, author = "77") => desk.handle(dctx, { id: 900 + ++n, source: "user", kind: "message",
    payload: JSON.stringify({ text, reply_card, author_id: author }) });
  return { db, clock, dctx, events, replies, wait, card, close, answer, q, waitRow, emit, tap, type, done() { db.close(); e.restore(); } };
}

test("a tap answers a lead row once and sends the lead its line", () => {
  const h = mk();
  try {
    store.create(h.db, { source: "lead", subject: "lead", question: "ship?", options: ["yes", "no"] }, 1000);
    h.tap("ab:desk:q1:opt:0");
    assert.deepEqual([h.q(1).answer, h.q(1).answered_by, h.q(1).answered_at], ["yes", "<@77>", 1000]);
    assert.equal(h.events().find((d) => d.step === "question_answered").lead_line, "[Desk] answer: q1: yes");
    assert.equal(h.replies().at(-1), "answered q1 (lead): yes");
    h.clock.t = 1100;
    h.tap("ab:desk:q1:opt:1");
    assert.equal(h.replies().at(-1), "answered yes at 00:16Z by <@77>");
    assert.deepEqual([h.q(1).answer, h.q(1).answered_at], ["yes", 1000]);
  } finally { h.done(); }
});

test("a board row's tap writes no lead line, and a tap with no author is still recorded", () => {
  const h = mk();
  try {
    store.create(h.db, PERM, 1000);
    h.tap("ab:desk:q1:opt:1", null);
    assert.deepEqual([h.q(1).answer, h.q(1).answered_by], ["deny", "you on Discord"]);
    assert.equal(h.events().find((d) => d.step === "question_answered").lead_line, undefined);
    assert.equal(h.replies().at(-1), "answered q1 (demo · w1): deny");
  } finally { h.done(); }
});

test("a withdrawn, unknown, out-of-range or engine-owned row is not answered", () => {
  const h = mk();
  try {
    store.create(h.db, PERM, 1000);
    store.save(h.db, "withdrawn", store.withdrawn(h.q(1), "gone", 1001), 1001);
    h.tap("ab:desk:q1:opt:0");
    assert.equal(h.replies().at(-1), "withdrawn: gone");
    h.tap("ab:desk:q99:opt:0");
    assert.equal(h.replies().at(-1), STALE);
    store.create(h.db, { ...PERM, key: "k2" }, 1000);
    h.tap("ab:desk:q2:opt:5");
    assert.equal(h.replies().at(-1), STALE);
    assert.equal(h.q(2).answered_at, null);
    for (const [id, source] of [[3, "hold"], [4, "park"]]) { // no wait, so only the source check refuses them
      h.emit("test_seed", { rows: [["questions", store.build(h.db, { source, subject: "alpha", question: "push?", options: ["approve", "deny"] }, 1000)]] });
      h.tap(`ab:desk:q${id}:opt:0`);
      assert.equal(h.replies().at(-1), STALE, source);
      assert.equal(h.q(id).answered_at, null, source);
    }
  } finally { h.done(); }
});

test("a stale option tap on a wait's card names the answer; an open row keeps the old reply", () => {
  const h = mk();
  try {
    h.wait({ id: "w1", spec: A, question: "merge alpha?" });
    h.card("c1", { id: "w1", spec: A }, { used_at: 1000 });
    questions.tick(h.dctx);
    h.tap("ab:desk:c1:opt:0");
    assert.equal(h.replies().at(-1), STALE); // used card, row still open
    h.answer("w1", "approve", 1000);
    h.tap("ab:desk:c1:opt:0");
    assert.equal(h.replies().at(-1), "answered approve at 00:16Z by you on Discord");
  } finally { h.done(); }
});

test("stale hold and Change answer taps name the answer; already resumed keeps precedence", () => {
  const h = mk();
  try {
    h.wait({ id: "w1", spec: A, step: "core:hold:h1", question: "push?" });
    h.emit("awaiting_you", { spec: A, step: "core:hold:h1", stored: { call_hash: "abc", rule: "git_push" } });
    const tag = actions.holdTag(h.db, h.waitRow("w1"));
    h.card("c1", { id: "w1", spec: A }, { options: "approve|deny", hash: actions.holdHash(h.db, h.waitRow("w1")) });
    questions.tick(h.dctx);
    h.answer("w1", "deny", 1000);
    const line = "answered deny at 00:16Z by you on Discord";
    h.tap(`ab:desk:c1:hold:approve:${tag}`);
    assert.equal(h.replies().at(-1), line);
    h.tap("ab:desk:c1:change:000000000000");
    assert.equal(h.replies().at(-1), line);
    h.emit("answer_held", { spec: A, wait: "w1" });
    h.emit("signal", { spec: A, wait: "w1" });
    h.tap("ab:desk:c1:change:000000000000");
    assert.equal(h.replies().at(-1), "already resumed; nothing to change");
  } finally { h.done(); }
});

// a wait with its full card and linked row, and a Confirm card for answering it
function withConfirm(h) {
  h.wait({ id: "w1", spec: A, question: "merge alpha?" });
  h.card("c1", { id: "w1", spec: A });
  questions.tick(h.dctx);
  desk.respond(h.dctx, { action: "answer", args: { spec: A, option: "approve" } }, null);
  const c = h.db.prepare("SELECT * FROM desk_cards WHERE type='confirm'").get();
  return `ab:desk:${c.id}:confirm:${c.hash.slice(0, 12)}`;
}

test("an expired or used answer Confirm card names the answer; an open row keeps expired", () => {
  const h = mk();
  try {
    const id = withConfirm(h);
    h.clock.t = 2000;
    h.tap(id);
    assert.equal(h.replies().at(-1), "expired; ask again"); // row still open
    h.answer("w1", "deny", 1500);
    h.tap(id);
    assert.equal(h.replies().at(-1), "answered deny at 00:25Z by you on Discord");
    const c = h.db.prepare("SELECT * FROM desk_cards WHERE type='confirm'").get();
    h.emit("test_seed", { rows: [["desk_cards", { ...c, used_at: 1600 }]] });
    h.clock.t = 1000;
    h.tap(id);
    assert.equal(h.replies().at(-1), "answered deny at 00:25Z by you on Discord");
  } finally { h.done(); }
});

test("a still-live answer Confirm card whose question was answered elsewhere names the answer", () => {
  const h = mk();
  try {
    const id = withConfirm(h);
    h.answer("w1", "deny", 1001);
    h.tap(id);
    assert.equal(h.replies().at(-1), "answered deny at 00:16Z by you on Discord");
  } finally { h.done(); }
});

// a table row with its full card (c1), as the question tick makes it
function asked(h, row) {
  store.create(h.db, row, 1000);
  questions.tick(h.dctx);
}
const answeredEvents = (h) => h.events().filter((d) => d.step === "question_answered");

test("a typed option replying to a board row's card answers it", () => {
  const h = mk();
  try {
    asked(h, PERM);
    h.type("c1", "Allow");
    assert.equal(h.replies().at(-1), "answered q1 (demo · w1): allow");
    assert.deepEqual([h.q(1).answer, h.q(1).answered_by, h.q(1).answered_at], ["allow", "<@77>", 1000]);
    assert.equal(answeredEvents(h)[0].lead_line, undefined);
  } finally { h.done(); }
});

test("a typed reply to a lead row's card sends the lead the same line a tap does", () => {
  const h = mk();
  try {
    asked(h, { source: "lead", subject: "lead", question: "ship?", options: ["yes", "no"] });
    h.type("c1", "yes");
    assert.equal(answeredEvents(h)[0].lead_line, "[Desk] answer: q1: yes");
    assert.equal(h.replies().at(-1), "answered q1 (lead): yes");
  } finally { h.done(); }
});

test("a typed reply to a closed row replies its closed line and keeps the first answer", () => {
  const h = mk();
  try {
    asked(h, PERM);
    h.type("c1", "allow");
    h.clock.t = 1100;
    h.type("c1", "deny");
    assert.equal(h.replies().at(-1), "answered allow at 00:16Z by <@77>");
    questions.tick(h.dctx); // the card is closed now: a later reply still says how
    h.type("c1", "deny");
    assert.equal(h.replies().at(-1), "answered allow at 00:16Z by <@77>");
    assert.deepEqual([h.q(1).answer, h.q(1).answered_at], ["allow", 1000]);
    store.create(h.db, { ...PERM, key: "k2" }, 1100);
    questions.tick(h.dctx);
    store.save(h.db, "withdrawn", store.withdrawn(h.q(2), "gone", 1101), 1101);
    h.type(h.q(2).card, "allow");
    assert.equal(h.replies().at(-1), "withdrawn: gone");
    assert.equal(h.q(2).answered_at, null);
  } finally { h.done(); }
});

test("a repeated typed reply and a tap for one card store one answer and one event", () => {
  const h = mk();
  try {
    asked(h, { source: "lead", subject: "lead", question: "ship?", options: ["yes", "no"] });
    h.type("c1", "yes");
    h.type("c1", "yes");
    h.tap("ab:desk:q1:opt:1");
    h.tap("ab:desk:q1:opt:0");
    assert.equal(answeredEvents(h).length, 1);
    assert.equal(h.q(1).answer, "yes");
    store.create(h.db, { ...PERM, key: "k2" }, 1000); // the tap first, then the typed reply
    questions.tick(h.dctx);
    h.tap("ab:desk:q2:opt:1");
    h.type(h.q(2).card, "allow");
    assert.equal(h.replies().at(-1), "answered deny at 00:16Z by <@77>");
    assert.equal(answeredEvents(h).length, 2);
    assert.equal(h.q(2).answer, "deny");
  } finally { h.done(); }
});

test("a typed button label answers a memory card, in any case", () => {
  for (const [text, option] of [["Both are true", "both"], ["  a IS right ", "a"]]) {
    const h = mk();
    try {
      asked(h, { source: "memory", subject: "memory", question: "which?", options: ["a", "b", "both"] });
      h.type("c1", text);
      assert.equal(h.q(1).answer, option, text);
      assert.equal(h.replies().length, 1);
    } finally { h.done(); }
  }
});

test("a typed option never approves a hold, and a wait's card keeps its old path", () => {
  const h = mk();
  try {
    h.wait({ id: "w1", spec: A, step: "core:hold:h1", question: "push?" });
    h.emit("awaiting_you", { spec: A, step: "core:hold:h1", stored: { call_hash: "abc", rule: "git_push" } });
    h.card("c1", { id: "w1", spec: A }, { options: "approve|deny", hash: actions.holdHash(h.db, h.waitRow("w1")) });
    questions.tick(h.dctx); // the hold's linked row points at this card
    h.type("c1", "approve");
    // the old path offers a Confirm card; confirming it is refused, as the hold answers only on its buttons
    const c = h.db.prepare("SELECT * FROM desk_cards WHERE type='confirm'").get();
    h.tap(`ab:desk:${c.id}:confirm:${c.hash.slice(0, 12)}`);
    assert.equal(h.replies().at(-1), "not from Discord; use the terminal");
    assert.equal(h.waitRow("w1").answered_at, null);
    assert.equal(h.q(1).answered_at, null);
    assert.equal(answeredEvents(h).length, 0);
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE kind='signal'").get().n, 0);
  } finally { h.done(); }
});

test("a typed option replying to a card with no question row is stale", () => {
  const h = mk();
  try {
    h.card("c1", { id: null, spec: null }, { options: "allow|deny" });
    h.type("c1", "allow");
    assert.equal(h.replies().at(-1), STALE);
    assert.equal(answeredEvents(h).length, 0);
  } finally { h.done(); }
});

test("the engine and the bridge share one q tap pattern", () => {
  assert.equal(desk.QTAP.source, "^ab:desk:q([0-9]{1,9}):opt:([0-9]{1,2})$");
});
