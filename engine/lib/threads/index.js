"use strict";
// What the desk does with an idea thread (spec S3 b threads §1, §2): `think`, the rows of a thread, its commands and
// the "which to park" question. Only the record changes here; no session is started. `tctx` is the desk's dctx with
// `caps` (the core's {db, now, emit, atomic, effects, project}). desk/index.js requires this file, so it is required
// here only inside the functions that need it.
const inbox = require("../engine/inbox");
const queue = require("../engine/queue");
const actions = require("../desk/actions");
const cards = require("../desk/cards");
const { threadWord, optionWord } = require("../desk/match");
const { never, NEVER_REPLY } = require("../desk/schema");
const outbox = require("../questions/outbox");
const store = require("./store");
const { say, home } = require("./say");

const DELETED = "deleted in Discord";
const CHANGED = "state changed; ask again";
const PARKED = "parked; reply to reopen";
const parse = (s) => { if (s && typeof s === "object") return s; try { return JSON.parse(s); } catch (_) { return null; } };
const at = (t) => `<t:${Math.floor(t)}:R>`;
const freeSlot = (tctx) => store.active(tctx.db).length < tctx.caps.t_max;
const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;
const desk = () => require("../desk");

// A change of a thread's fields that is not a move.
function update(tctx, key, fields) {
  tctx.emit("thread_updated", { rows: [["threads", { ...store.get(tctx.db, key), ...fields, key }]] });
}

// The op that makes a thread in Discord. Sent again for a thread the bridge knows, it only sends `thread_opened` again.
function askThread(tctx, key) {
  const t = store.get(tctx.db, key);
  const op = { op: "idea_thread", key, title: t.title,
    home_text: `Opened the thread "${t.title}" (${store.active(tctx.db).length} of ${tctx.caps.t_max} active)` };
  tctx.effects.push(async () => outbox.write(tctx.project, op));
}

// A thread that just took a slot: one that Discord does not know yet gets its thread made.
function opened(tctx, key) {
  if (!store.get(tctx.db, key).thread_id) askThread(tctx, key);
}

// Freed slots go to the thread that has waited longest.
function grantSlots(tctx) {
  const next = tctx.db.prepare("SELECT key FROM threads WHERE state='parked' AND wants_slot IS NOT NULL ORDER BY wants_slot, rowid LIMIT 1");
  for (let row = next.get(); row && freeSlot(tctx); row = next.get()) {
    store.takeSlot(tctx, row.key);
    opened(tctx, row.key);
  }
}

// The unused slot card that still asks for `key` with the threads that are active now, if there is one.
function askedFor(tctx, key, keys) {
  return tctx.db.prepare("SELECT args FROM desk_cards WHERE type='slot' AND used_at IS NULL").all()
    .map((c) => parse(c.args)).some((a) => a.for === key && a.keys.join() === keys.join());
}

// "Which thread should park?": one button per active thread, in the home channel or in the thread that waits.
function askSlot(tctx, key, threadKey) {
  const running = store.active(tctx.db);
  const keys = running.map((t) => t.key);
  if (askedFor(tctx, key, keys)) return;
  const waiting = store.get(tctx.db, key).title;
  desk().post(tctx, "slot", (id) => cards.slot(id, waiting, running.map((t) => t.title), threadKey),
    { args: JSON.stringify({ for: key, keys, ...(threadKey ? { thread: threadKey } : {}) }) });
}

// A parked thread -> `opening`, or `wants_slot` and the question in its own thread.
function requestOpen(tctx, key) {
  grantSlots(tctx); // an older wait goes first
  const t = store.get(tctx.db, key);
  if (!t || t.state !== "parked") return;
  if (store.takeSlot(tctx, key)) opened(tctx, key);
  else askSlot(tctx, key, key);
}

// An active thread -> `parking`; the session writes its summary and ends.
function requestPark(tctx, key, reason) {
  const t = store.get(tctx.db, key);
  if (!t || t.state !== "active") return false;
  store.move(tctx, key, "parking", { park_reason: reason, park_asked: null, park_tries: 0, reopen: 0 });
  return true;
}

// Parks a thread that holds a slot: an opening one has no session to ask for a summary.
function park(tctx, t, reason) {
  if (t.state === "active") return requestPark(tctx, t.key, reason);
  if (t.state !== "opening") return false;
  store.move(tctx, t.key, "parked", { park_reason: reason });
  return true;
}

function think(dctx, text) {
  const idea = String(text || "").trim();
  if (!idea) return;
  grantSlots(dctx);
  const t = store.create(dctx, idea);
  if (store.takeSlot(dctx, t.key)) opened(dctx, t.key);
  else askSlot(dctx, t.key, null);
}

// A tap on the slot card: its button's thread parks, and the waiting one opens when a slot is free.
function onSlotTap(dctx, card, i, srcRow = null) {
  const { for: key, keys, thread } = parse(card.args);
  const answer = (text) => { desk().reply(dctx, "answer", text, { row: srcRow }, thread ? { thread_key: thread } : {}); };
  const wanting = store.get(dctx.db, key);
  if (!wanting || wanting.state !== "parked" || wanting.wants_slot === null) return answer(CHANGED);
  const chosen = keys[i] === undefined ? null : store.get(dctx.db, keys[i]);
  if (card.used_at === null && chosen && park(dctx, chosen, "slot")) {
    dctx.emit("desk", { step: "slot", row: srcRow, rows: [["desk_cards", { ...card, used_at: dctx.now() }]],
      card: { ...cards.shut(card, `parking "${chosen.title}"`), ...(thread ? { thread_key: thread } : {}) } });
    answer(`parking "${chosen.title}"; "${wanting.title}" opens when a slot is free`);
    return grantSlots(dctx);
  }
  if (!freeSlot(dctx)) return answer(CHANGED);
  return grantSlots(dctx);
}

// The spec's place in the queue, from 1: among the specs that have not ended, the running and planning ones included.
// `status` and the queued line both say this one. 0: the spec is not among them.
const place = (db, specId) => db.prepare("SELECT id FROM specs WHERE state != 'done' ORDER BY position, created_at").all().findIndex((r) => r.id === specId) + 1;

// The linked spec's line of `status`, or "".
function specLine(db, t) {
  const s = t.spec ? db.prepare("SELECT * FROM specs WHERE id=?").get(t.spec)
    : db.prepare("SELECT * FROM specs WHERE thread=? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(t.key);
  if (!s) return "";
  const line = `\nspec ${actions.slug(s.id)}: ${s.state}`;
  if (s.state === "done") return `${line} (${s.outcome})`;
  if (s.state !== "queued") return line;
  return `${line}, ${ordinal(place(db, s.id))} in line`;
}

function statusText(db, t) {
  const since = t.state === "active" ? `idle since ${at(t.last_activity)}` : `since ${at(t.state_since)}`;
  const head = t.state === "parked" ? `parked ${since}${t.wants_slot === null ? "" : ", waiting for a free slot"}` : `${t.state}, ${since}`;
  return head + specLine(db, t);
}

function command(dctx, t, word, p, rowId) {
  if (word.action === "status") return say(dctx, t.key, statusText(dctx.db, t));
  if (word.action === "idea") {
    const res = actions.run(dctx, "idea", word.args, p);
    if (!res.react) return say(dctx, t.key, res.text);
    return desk().reply(dctx, "action", res.text, { row: rowId, action: "idea", args: word.args },
      { react: res.react, react_to: res.react_to, thread_key: t.key });
  }
  if (word.action === "reopen") {
    if (t.state === "parked") return requestOpen(dctx, t.key);
    if (t.state === "parking") return update(dctx, t.key, { reopen: 1 });
    return say(dctx, t.key, "this thread is already open");
  }
  // park: it also takes back a wait for a slot, and a reply that would have reopened
  if (t.state === "parked") {
    if (t.wants_slot !== null) update(dctx, t.key, { wants_slot: null });
    return say(dctx, t.key, "this thread is already parked");
  }
  if (t.state === "parking") {
    update(dctx, t.key, { reopen: 0 });
    return say(dctx, t.key, "this thread is already parking");
  }
  park(dctx, t, "command");
  if (t.state === "opening") { say(dctx, t.key, PARKED); grantSlots(dctx); }
  return undefined;
}

// A typed option or button label replying to the card of a board or lead row of this thread (no wait) does what its button does. The row
// is the thread's by its own key, else its spec's, as its card is placed (desk inThread). -> true when it was taken.
function answeredRow(dctx, t, p, rowId) {
  const { db } = dctx;
  const card = db.prepare("SELECT * FROM desk_cards WHERE id=? AND type='question' AND wait IS NULL").get(String(p.reply_card));
  const q = card ? db.prepare("SELECT * FROM questions WHERE card=?").get(card.id) : null;
  const option = optionWord(card, p.text, q && q.source);
  if (!option) return false;
  const spec = q && q.spec ? db.prepare("SELECT thread FROM specs WHERE id=?").get(q.spec) : null;
  if (!q || (q.thread || (spec && spec.thread)) !== t.key) return false;
  if (never(p.text)) say(dctx, t.key, NEVER_REPLY);
  else desk().answerQuestion(dctx, q, option, p.author_id, rowId);
  return true;
}

// An option word that answers a card of this thread (planner's call 3): the card it replies to, else the thread's only
// open one. -> true when the message was taken.
function answered(dctx, t, p, rowId) {
  const { db } = dctx;
  const mine = `SELECT c.* FROM desk_cards c JOIN specs s ON s.id = c.spec WHERE c.type='question' AND s.thread=?`;
  let card = p.reply_card ? db.prepare(`${mine} AND c.id=?`).get(t.key, String(p.reply_card)) : null;
  if (!card) {
    const open = db.prepare(`${mine} AND c.used_at IS NULL`).all(t.key).filter((c) => (inbox.openWaitFor(db, c.spec) || {}).id === c.wait);
    card = open.length === 1 ? open[0] : null;
  }
  const option = card ? optionWord(card, p.text) : undefined;
  if (!option) return false;
  const w = inbox.openWaitFor(db, card.spec);
  if (!w || w.id !== card.wait) say(dctx, t.key, CHANGED);
  else if (actions.holdHash(db, w)) say(dctx, t.key, NEVER_REPLY);
  else desk().respond(dctx, { action: "answer", args: { spec: card.spec, option } }, rowId, { thread_key: t.key });
  return true;
}

function onMessage(dctx, t, row, p) {
  // Discord takes no post in a deleted thread, so this is a stale row: stored, it would open a session nobody can reach
  if (t.note === DELETED) return { drop: `thread ${t.key} was deleted in Discord` };
  const text = String(p.text || "").trim();
  const files = p.files || [];
  // a message with a file is the thinker's, whatever its words: a command would lose the file
  if (!files.length) {
    if (p.reply_card && answeredRow(dctx, t, p, row.id)) return;
    if (answered(dctx, t, p, row.id)) return;
    const word = threadWord(text);
    if (word) { command(dctx, t, word, p, row.id); return; }
  }
  if (!store.addMessage(dctx, t.key, { id: p.message_id, author: p.author_id, text: p.text, files, ts: p.ts })) return;
  update(dctx, t.key, { last_activity: dctx.now(), ...(t.state === "parking" ? { reopen: 1 } : {}) });
  if (t.state === "parked") requestOpen(dctx, t.key);
}

function onDeleted(dctx, t, p) {
  if (t.note === DELETED) return undefined;
  if (t.thread_id && t.thread_id !== p.thread_id) return { drop: `an older thread of ${t.key}` };
  const parked = park(dctx, t, "deleted");
  update(dctx, t.key, { note: DELETED, wants_slot: null, reopen: 0 });
  home(dctx, `The thread "${t.title}" was deleted in Discord; it is parked.`);
  if (parked) grantSlots(dctx);
  return undefined;
}

// The thinker asks for a fresh session (`engine thread refresh`, at a context warning): a park that reopens at once and
// keeps its slot. Asked again while that park runs, it is the same refresh.
function onRefresh(tctx, t) {
  if (t.state === "parking") return undefined;
  if (t.state !== "active") return { drop: `thread ${t.key} is ${t.state}` };
  store.move(tctx, t.key, "parking", { park_reason: "refresh", park_asked: null, park_tries: 0, reopen: 1 });
  return undefined;
}

// An inbox row of a thread: thread_message, thread_opened, thread_deleted or thread_refresh.
function onRow(tctx, row) {
  const p = parse(row.payload) || {};
  const t = store.get(tctx.db, String(p.thread_key));
  if (!t) return { drop: `no thread ${p.thread_key}` };
  if (row.kind === "thread_message") return onMessage(tctx, t, row, p);
  if (row.kind === "thread_refresh") return onRefresh(tctx, t);
  if (row.kind === "thread_opened") {
    if (t.thread_id !== p.thread_id) update(tctx, t.key, { thread_id: p.thread_id });
    return undefined;
  }
  if (row.kind === "thread_deleted") return onDeleted(tctx, t, p);
  return { drop: `not a thread row: ${row.kind}` };
}

const threadOf = (db, key) => store.get(db, key);
const said = (tctx, key, text) => say(tctx, key, text);

// A spec of a thread, engine-run with no plan, waits for one.
const needsPlan = (spec) => !!spec.thread && spec.runner === "engine" && !spec.plan;

// A spec that waits for its plan, or was set aside for it: it never started, so a stop of it ends it at once.
const unplanned = (spec) => spec.state === "planning" || needsPlan(spec);
// What a spec's thread hears about its plan; a thread deleted in Discord hears nothing.
function saySpec(tctx, spec, text) {
  const t = spec.thread ? store.get(tctx.db, spec.thread) : null;
  if (t && t.note !== DELETED) say(tctx, spec.thread, text);
}
const planAside = (tctx, spec, reason) => saySpec(tctx, spec, `The spec is set aside: ${reason}. Answer its question to try again or to drop it.`);
const planStopped = (tctx, spec, outcome) => saySpec(tctx, spec, `The spec was stopped before it had a plan: ${outcome}.`);

// The line a thread says when its spec is in the queue: its place among the specs that have not ended.
function queuedLine(db, specId) {
  const n = place(db, specId);
  return `Spec queued${n ? `, ${ordinal(n)} in line` : ""}. Thread parked, reply to reopen.`;
}

// The thread's spec is queued (the core's enqueue): linked, and the thread is asked to park (reason `queued`; the park says
// the line when it ends). A thread that is not active has no park to ask for: the line is said now, once.
function specQueued(tctx, key, specId, reason) {
  const t = store.get(tctx.db, key);
  if (!t) return;
  update(tctx, key, { spec: specId });
  if (reason) say(tctx, key, `The spec runs under the lead: ${reason}.`);
  if (t.state === "active") requestPark(tctx, key, "queued");
  else say(tctx, key, queuedLine(tctx.db, specId));
}

// Work the threads still have: the engine does not end as idle while a thread holds a slot or waits for one, or a
// message waits to be handed over or read (deliver.js gives up on the messages of a thread that parks: they are `failed`).
const busy = (db) => !!(db.prepare("SELECT 1 FROM threads WHERE state != 'parked' OR wants_slot IS NOT NULL LIMIT 1").get()
  || db.prepare("SELECT 1 FROM thread_messages WHERE state IN ('new','sent','queued') LIMIT 1").get());

module.exports = { DELETED, PARKED, threadOf, said, needsPlan, unplanned, planAside, planStopped, queuedLine, specQueued, onRow, think, requestPark, requestOpen, onSlotTap, grantSlots, askThread, update, busy };
