"use strict";
// The desk's question loop (S4 b spec): every open wait gets its linked question row and closes it when answered, every
// other open row gets its full card once, a closed row's card gets its closing line, a burst of new rows pings once, and
// the pinned board op (S4 d2) follows what the board shows. Runs in afterDrain (after questionCards) and in
// `engine question tick`.
// Rows are written as `question` events (no spec); cards as `desk` events, which the feed turns into card lines.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const store = require("../questions/store");
const text = require("../questions/text");
const outbox = require("../questions/outbox");
const paths = require("../engine/paths");
const repo = require("../engine/repo");
const actions = require("./actions");
const board = require("./board");

const BURST_S = 20; // a ping waits until the newest unpinged question is this old
const BURST_MAX_S = 120; // and never longer than this after the oldest
const BOARD_THROTTLE_S = 30; // at most one board edit in this long
const BOARD_REPOST_S = 30; // a `status` this soon after the last repost edits that board in place
const BOARD_HEARTBEAT_S = 600; // a running engine writes again once its last write is this old
const ENGINE_STOPPED_S = 600; // with no engine, the header says so once the engine's last write is older than this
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
      const c = index.post(dctx, "question_card", (id) => index.inThread(db, text.card(id, q), null, q.thread), { spec: q.spec, options: q.options }, { question: store.qid(q) });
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
      if (c) emit("desk", { step: "question_closed", question: store.qid(q), card: index.inThread(db, text.closed(q.card, q), q.spec, q.thread), rows: [["desk_cards", { ...c, used_at: c.used_at === null ? t : c.used_at }]] });
      if (q.withdrawn_at !== null && q.answered_at !== null) index.reply({ ...dctx, about: { spec: q.spec, thread: q.thread } }, "question_withdrawn", `${store.qid(q)} ${q.subject}: ${text.closedLine(q)}`, { question: store.qid(q) });
      emit("question", { step: "q_closed", rows: [["questions", { ...q, closed_at: t }]] });
    });
  }
}

// The keys of the bridge's idea-threads.json ({thread id: key}): the idea threads that exist in Discord.
function knownThreads(project) {
  try { return new Set(Object.values(JSON.parse(fs.readFileSync(path.join(outbox.dirOf(project), "..", "idea-threads.json"), "utf8")))); } catch (_) { return new Set(); }
}

function ping(dctx) {
  const { db, now, emit } = dctx;
  const due = db.prepare("SELECT * FROM questions WHERE pinged_at IS NULL AND answered_at IS NULL AND withdrawn_at IS NULL ORDER BY asked_at, id").all();
  if (!due.length) return;
  const t = now();
  const newest = Math.max(...due.map((q) => q.asked_at));
  if (t - newest < BURST_S && t - due[0].asked_at < BURST_MAX_S) return;
  // one post per thread and one for the home rows; a thread the bridge does not list is home
  const known = knownThreads(dctx.project);
  const groups = new Map();
  for (const q of due) {
    const key = q.thread || (q.spec ? (db.prepare("SELECT thread FROM specs WHERE id=?").get(q.spec) || {}).thread : null);
    const at = key && known.has(key) ? key : null;
    groups.set(at, [...(groups.get(at) || []), q]);
  }
  // before the mark: a crash between the two pings twice, never not at all
  for (const [key, rows] of groups) outbox.write(dctx.project, text.ping(rows, key));
  dctx.atomic(() => emit("question", { step: "q_pinged", rows: due.map((q) => ["questions", { ...store.get(db, q.id), pinged_at: t }]) }));
}

// The buttons a row shows on the pinned card: a hold's or park's are its full card's own (the same tap path, holdTag
// included); a board or lead row's are its q buttons. null: none (no card yet, a used card, more than 5 options).
function buttonsOf(db, q) {
  const opts = String(q.options || "").split("|").filter(Boolean);
  if (!q.card || opts.length > 5) return null;
  if (!q.wait) return opts.map((o, i) => ({ label: text.labelOf(q.source, o), style: 2, custom_id: `ab:desk:q${q.id}:opt:${i}` }));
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

// The board (desk/board.js) as it is now, from the database and the files. desk_state holds the written board's hash
// (needs_you_hash, the `updated HH:MM` line aside), the time of the last write (needs_you_at), the time of the last write
// by a running engine (board_engine_at), which "engine stopped since" counts from, and the last repost's time
// (board_repost_at). `record` gives the rows for a write of this board, or for none (wrote false).
function draw(dctx) {
  const { db, now } = dctx;
  const t = now();
  const read = (key) => (db.prepare("SELECT value FROM desk_state WHERE key=?").get(key) || {}).value;
  const common = repo.stored(db);
  const items = store.openRows(db).map((row) => ({ row, buttons: buttonsOf(db, row), repo: common && repo.shown(common),
    rule: row.source === "hold" && row.wait ? actions.holdRule(db, db.prepare("SELECT * FROM waits WHERE id=?").get(row.wait)) : null }));
  const data = board.gather(db, t, { config: dctx.config || {}, lead: board.readLead(dctx.project), seenAt: board.readSeen(dctx.project),
    spares: board.readSpares(dctx.project) });
  const stored = read("board_engine_at");
  const engineAt = stored === undefined ? null : Number(stored);
  const stopped = dctx.engineRunning === false && engineAt !== null && t - engineAt > ENGINE_STOPPED_S;
  const op = board.render(data, { updated: t, items, header: stopped ? `engine stopped since ${board.since(engineAt, t)}` : undefined });
  const seen = JSON.stringify({ text: op.text.replace(/\nupdated [^\n]*$/, ""), rows: op.rows }); // only the last line
  const hash = crypto.createHash("sha1").update(seen).digest("hex");
  const row = (key, value) => ["desk_state", { key, value, updated_at: t }];
  const record = (wrote) => [
    ...(wrote ? [row("needs_you_hash", hash), row("needs_you_at", t)] : []),
    // the first render with no engine and no engine time starts the 10 minutes
    ...((wrote && dctx.engineRunning === true) || (dctx.engineRunning === false && engineAt === null) ? [row("board_engine_at", t)] : []),
  ];
  return { t, op, hash, engineAt, read, row, record };
}

// The tick's write: only when what the board shows changes, or for the heartbeat.
function needsYou(dctx) {
  const { t, op, hash, engineAt, read, record } = draw(dctx);
  const at = read("needs_you_at");
  const age = at === undefined ? Infinity : t - Number(at);
  // the heartbeat counts from the engine's own last write: a write with no engine does not put it off
  const beat = dctx.engineRunning === true && (engineAt === null || t - engineAt >= BOARD_HEARTBEAT_S);
  const due = age >= BOARD_THROTTLE_S && (beat || read("needs_you_hash") !== hash);
  if (due) outbox.write(dctx.project, op);
  const rows = record(due);
  if (rows.length) dctx.atomic(() => dctx.emit("question", { step: "q_needs_you", rows }));
}

// `status`: the board is written now, whatever the hash and the throttle, as a repost (a fresh copy at the bottom of the
// channel), or in place when the last repost is under 30 s old.
function repost(dctx) {
  const { t, op, read, row, record } = draw(dctx);
  const last = read("board_repost_at");
  const again = last === undefined || t - Number(last) >= BOARD_REPOST_S;
  outbox.write(dctx.project, again ? { ...op, repost: true } : op);
  const rows = [...record(true), ...(again ? [row("board_repost_at", t)] : [])];
  dctx.atomic(() => dctx.emit("question", { step: "q_needs_you", rows }));
}

function tick(dctx) {
  if (!dctx.project) return; // a bare desk pass with no project (desk_hold_answered.test.js deskPass): no table work
  linkWaits(dctx);
  fullCards(dctx);
  closedCards(dctx);
  try { ping(dctx); needsYou(dctx); } catch (e) { // the outbox, the database or the lead's files: the next tick tries again
    process.stderr.write(`engine: desk: board not written: ${String(e && e.message).split("\n")[0]}\n`);
  }
}

module.exports = { tick, linkWaits, fullCards, closedCards, ping, needsYou, repost, buttonsOf, BURST_S, BURST_MAX_S };
