"use strict";
// The desk's question loop (S4 b spec): every open wait gets its linked question row and closes it when answered, every
// other open row gets its full card once, a closed row's card gets its closing line, a burst of new rows pings once, and
// the pinned "Needs you" op follows the open set. Runs in afterDrain (after questionCards) and in `engine question tick`.
// Rows are written as `question` events (no spec); cards as `desk` events, which the feed turns into card lines.
const crypto = require("node:crypto");
const store = require("../questions/store");
const text = require("../questions/text");
const outbox = require("../questions/outbox");
const paths = require("../engine/paths");
const actions = require("./actions");

const BURST_S = 20; // a ping waits until the newest unpinged question is this old
const BURST_MAX_S = 120; // and never longer than this after the oldest
const CLOSED_WAIT = ["dropped", "closed", "job_ended", "worker_busy"]; // a wait closed with no answer: its row is withdrawn
const firstLine = (s) => String(s ?? "").split("\n")[0];
const isHold = (w) => String(w.step || "").startsWith("core:hold:");
const cardOf = (db, waitId) => db.prepare("SELECT * FROM desk_cards WHERE type='question' AND wait=? ORDER BY rowid DESC LIMIT 1").get(waitId) || null;

// who answered a wait: the desk's signal carries the note "from Discord"; any other signal came from the terminal
function waitAnsweredBy(db, w) {
  const s = db.prepare("SELECT payload FROM inbox WHERE source='user' AND kind='signal' AND json_extract(payload, '$.wait')=? ORDER BY id DESC LIMIT 1").get(w.id);
  if (!s) return String(w.spec).startsWith("lead:") ? "you on Discord" : "the engine";
  let p = null;
  try { p = JSON.parse(s.payload); } catch (_) { p = null; }
  return p && p.note === "from Discord" ? "you on Discord" : "the terminal";
}

// The board process writes these rows from its own connection: every write here re-reads its row inside its transaction,
// skips it if it no longer qualifies, and writes onto that fresh row, never onto one read before the lock.
function linkWaits(dctx) {
  const { db, now, emit } = dctx;
  for (const w of db.prepare("SELECT * FROM waits WHERE answered_at IS NULL ORDER BY asked_at, id").all()) {
    const c = cardOf(db, w.id);
    const seen = store.byWait(db, w.id);
    if (seen && (seen.card || !c)) continue;
    const lead = String(w.spec).startsWith("lead:");
    dctx.atomic(() => {
      const have = store.byWait(db, w.id);
      if (have) {
        if (!have.card && c) emit("question", { step: "q_card", rows: [["questions", { ...have, card: c.id }]] });
        return;
      }
      const row = store.build(db, { source: isHold(w) ? "hold" : lead ? "lead" : "park", subject: lead ? "on-demand lead" : paths.specSlug(w.spec),
        spec: lead ? null : w.spec, wait: w.id, key: `wait:${w.id}`, question: firstLine(w.question),
        options: isHold(w) ? ["approve", "deny"] : String(w.options || "approve|deny|fail").split("|").filter(Boolean), card: c ? c.id : null }, now());
      emit("question", { step: "q_linked", rows: [["questions", row]] });
    });
  }
  // an answered row is looked at again: Change answer replaces a held wait's answer, and a drop closes it
  const behind = db.prepare("SELECT q.id AS qid, w.id AS wid FROM questions q JOIN waits w ON w.id = q.wait WHERE q.withdrawn_at IS NULL "
    + "AND w.answered_at IS NOT NULL AND (q.answered_at IS NULL OR q.answered_at <> w.answered_at OR q.answer <> w.answer) ORDER BY q.id").all();
  for (const { qid, wid } of behind) {
    dctx.atomic(() => {
      const q = store.get(db, qid);
      const w = db.prepare("SELECT * FROM waits WHERE id=?").get(wid);
      if (!q || q.withdrawn_at !== null || !w || w.answered_at === null) return;
      if (q.answered_at === w.answered_at && q.answer === w.answer) return;
      const done = CLOSED_WAIT.includes(w.answer) ? store.withdrawn(q, w.note || "the spec was closed", w.answered_at)
        : store.answered(q, w.answer, waitAnsweredBy(db, w), w.answered_at);
      emit("question", { step: done.withdrawn_at !== null ? "q_withdrawn" : "q_answered", rows: [["questions", done]] });
    });
  }
}

const NEEDS_CARD = "SELECT * FROM questions WHERE wait IS NULL AND card IS NULL AND answered_at IS NULL AND withdrawn_at IS NULL";
const NEEDS_CLOSE = "SELECT * FROM questions WHERE wait IS NULL AND card IS NOT NULL AND (answered_at IS NOT NULL OR withdrawn_at IS NOT NULL) "
  + "AND (closed_at IS NULL OR (withdrawn_at IS NOT NULL AND withdrawn_at > closed_at))";

function fullCards(dctx) {
  const { db, emit } = dctx;
  const index = require("./index"); // here: index.js requires this file
  for (const { id: rowId } of db.prepare(`${NEEDS_CARD} ORDER BY id`).all()) {
    dctx.atomic(() => {
      const q = db.prepare(`${NEEDS_CARD} AND id=?`).get(rowId);
      if (!q) return;
      const c = index.post(dctx, "question_card", (id) => text.card(id, q), { spec: q.spec, options: q.options }, { question: store.qid(q) });
      emit("question", { step: "q_card", rows: [["questions", { ...q, card: c.id }]] });
    });
  }
}

function closedCards(dctx) {
  const { db, now, emit } = dctx;
  const index = require("./index");
  for (const { id: rowId } of db.prepare(`${NEEDS_CLOSE} ORDER BY id`).all()) {
    dctx.atomic(() => {
      const q = db.prepare(`${NEEDS_CLOSE} AND id=?`).get(rowId);
      if (!q) return;
      const c = db.prepare("SELECT * FROM desk_cards WHERE id=?").get(q.card);
      const t = now();
      if (c) emit("desk", { step: "question_closed", question: store.qid(q), card: text.closed(q.card, q), rows: [["desk_cards", { ...c, used_at: c.used_at === null ? t : c.used_at }]] });
      if (q.withdrawn_at !== null && q.answered_at !== null) index.reply(dctx, "question_withdrawn", `${store.qid(q)} ${q.subject}: ${text.closedLine(q)}`, { question: store.qid(q) });
      emit("question", { step: "q_closed", rows: [["questions", { ...q, closed_at: t }]] });
    });
  }
}

function ping(dctx) {
  const { db, now, emit } = dctx;
  const due = db.prepare("SELECT * FROM questions WHERE pinged_at IS NULL AND answered_at IS NULL AND withdrawn_at IS NULL ORDER BY asked_at, id").all();
  if (!due.length) return;
  const t = now();
  const newest = Math.max(...due.map((q) => q.asked_at));
  if (t - newest < BURST_S && t - due[0].asked_at < BURST_MAX_S) return;
  outbox.write(dctx.project, text.ping(due)); // before the mark: a crash between the two pings twice, never not at all
  dctx.atomic(() => emit("question", { step: "q_pinged", rows: due.map((q) => ["questions", { ...store.get(db, q.id), pinged_at: t }]) }));
}

// The buttons a row shows on the pinned card: a hold's or park's are its full card's own (the same tap path, holdTag
// included); a board or lead row's are its q buttons. null: none (no card yet, a used card, more than 5 options).
function buttonsOf(db, q) {
  const opts = String(q.options || "").split("|").filter(Boolean);
  if (!q.card || opts.length > 5) return null;
  if (!q.wait) return opts.map((o, i) => ({ label: o, style: 2, custom_id: `ab:desk:q${q.id}:opt:${i}` }));
  const c = db.prepare("SELECT * FROM desk_cards WHERE id=?").get(q.card);
  if (!c || c.used_at !== null) return null;
  if (q.source === "hold") {
    const w = db.prepare("SELECT * FROM waits WHERE id=?").get(q.wait);
    const tag = w ? actions.holdTag(db, w) : null;
    if (!tag || String(c.hash || "").slice(0, 12) !== tag) return null;
    return [{ label: "approve", style: 3, custom_id: `ab:desk:${c.id}:hold:approve:${tag}` }, { label: "deny", style: 2, custom_id: `ab:desk:${c.id}:hold:deny:${tag}` }];
  }
  return String(c.options || "").split("|").filter(Boolean).map((o, i) => ({ label: o, style: 2, custom_id: `ab:desk:${c.id}:opt:${i}` }));
}

function needsYou(dctx) {
  const { db, now, emit } = dctx;
  const op = text.needsYou(store.openRows(db).map((row) => ({ row, buttons: buttonsOf(db, row) })));
  const hash = crypto.createHash("sha1").update(JSON.stringify(op)).digest("hex");
  const last = db.prepare("SELECT value FROM desk_state WHERE key='needs_you_hash'").get();
  if (last && last.value === hash) return;
  outbox.write(dctx.project, op);
  dctx.atomic(() => emit("question", { step: "q_needs_you", rows: [["desk_state", { key: "needs_you_hash", value: hash, updated_at: now() }]] }));
}

function tick(dctx) {
  if (!dctx.project) return; // a bare desk pass with no project (desk_hold_answered.test.js deskPass): no table work
  linkWaits(dctx);
  fullCards(dctx);
  closedCards(dctx);
  try { ping(dctx); needsYou(dctx); } catch (_) { /* an outbox that cannot be written: the next tick tries again */ }
}

module.exports = { tick, linkWaits, fullCards, closedCards, ping, needsYou, buttonsOf, BURST_S, BURST_MAX_S };
