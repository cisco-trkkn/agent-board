"use strict";
// The desk (desk spec §2): drains the user's messages and button taps, one inbox row per transaction with its event.
// Commands are matched in code (match.js); anything else is the resident lead's, and only its `message` event is kept.
// A read action is answered at once, a change gets a Confirm card first, and a direct one (`think`, `idea`) runs at
// once. The rows of an idea thread go to threads/. Every home message, action, confirm and answer is one `desk` event.
// The core calls handle() inside its drain and afterDrain() after it.
const inbox = require("../engine/inbox");
const queue = require("../engine/queue");
const cards = require("./cards");
const pass = require("./pass");
const { match, optionWord } = require("./match");
const { ACTIONS, never, NEVER_REPLY } = require("./schema");
const actions = require("./actions");
const threads = require("../threads");
const watchCaps = require("../engine/watch_caps");
const store = require("../questions/store");
const qtext = require("../questions/text");

const parse = (s) => { if (s && typeof s === "object") return s; try { return JSON.parse(s); } catch (_) { return null; } };
const RESUMED = "already resumed; nothing to change";
const ENDED = "spec ended; nothing to change";
const REFUSED = "not done: refused";
const waitEvent = (db, kind, waitId) => !!db.prepare("SELECT 1 FROM events WHERE kind=? AND json_extract(detail, '$.wait')=? LIMIT 1").get(kind, waitId);
// the wait's answer was held and then applied (a signal event names it): only then could a Change answer button exist
const resumed = (db, waitId) => waitEvent(db, "answer_held", waitId) && waitEvent(db, "signal", waitId);
const ended = (db, spec) => !!db.prepare("SELECT 1 FROM specs WHERE id=? AND state='done'").get(spec);
// The closing line of a card's closed question row (the wait's linked row), else null: the honest reply to a tap on it
const closedOf = (db, card) => { const q = card && card.wait ? store.byWait(db, card.wait) : null; return q ? qtext.closedLine(q) : null; };
// The same for a Confirm card of an answer: the newest linked row of its spec's waits. null for any other card.
function closedOfConfirm(db, card) {
  const spec = card && card.type === "confirm" && card.action === "answer" ? (parse(card.args) || {}).spec : null;
  const q = spec ? db.prepare("SELECT q.* FROM questions q JOIN waits w ON w.id = q.wait WHERE w.spec=? ORDER BY q.id DESC LIMIT 1").get(spec) : null;
  return q ? qtext.closedLine(q) : null;
}
// the reply to a press on a question card that can no longer answer anything
const stale = (db, card) => (card && resumed(db, card.wait) ? RESUMED
  : card && ended(db, card.spec) && waitEvent(db, "answer_held", card.wait) ? ENDED : closedOf(db, card) || "state changed; ask again");
const TAP = /^ab:desk:(c[0-9]{1,9}):(?:(confirm|cancel):([0-9a-f]{12})|opt:([0-9]{1,2})|hold:(approve|deny):([0-9a-f]{12})|change:([0-9a-f]{12}))$/;
// A tap on a question-table row's option (S4 b): the same pattern as the bridge's QTAP_RE (tools/discord-bridge/lib/desk.js)
const QTAP = /^ab:desk:q([0-9]{1,9}):opt:([0-9]{1,2})$/;

// Rules whose Approve tap only asks for a Confirm tap: the call cannot be taken back (engine-keeps-going Task 10)
const CONFIRM_FIRST = ["git_push", "pr_merge", "git_reset_hard", "git_branch_force_delete", "git_clean"];

const specIds = (db) => db.prepare("SELECT id FROM specs ORDER BY position, created_at").all().map((r) => r.id);
const cardRow = (db, id) => (id ? db.prepare("SELECT * FROM desk_cards WHERE id=?").get(String(id)) || null : null);

// The card with the idea thread it belongs in: `own` (a question's own key), else its spec's. A card that names one keeps
// it; with neither it is the home channel's (S3 b threads §7).
function inThread(db, card, spec, own) {
  if (card.thread_key) return card;
  const key = own || (spec ? (db.prepare("SELECT thread FROM specs WHERE id=?").get(spec) || {}).thread : null);
  return key ? { ...card, thread_key: key } : card;
}

// One card: its desk_cards row and its `desk` event (the feed line the bridge posts). `row` fills the row's own columns.
// dctx.about: {spec, thread} of what the card being handled is about, for a reply that names neither.
function post(dctx, step, build, row = {}, extra = {}) {
  const { db, now, emit } = dctx;
  const id = `c${db.prepare("SELECT COUNT(*) AS n FROM desk_cards").get().n + 1}`;
  const built = build(id);
  const about = dctx.about || {};
  const spec = row.spec || (extra.args || {}).spec || extra.spec || about.spec;
  const card = inThread(db, built, spec, about.thread);
  const r = { id, type: card.type, src_row: null, action: null, args: null, hash: null, options: null, spec: null, wait: null,
    state_key: null, text: card.text, created_at: now(), expires_at: null, used_at: null, ...row };
  emit("desk", { step, rows: [["desk_cards", r]], card, ...extra });
  return r;
}
const reply = (dctx, step, text, extra = {}, react = {}) => post(dctx, step, (id) => cards.reply(id, text, react), {}, extra);

// `status` reposts the pinned board and posts no card. With no project (a bare desk pass) there is no board to repost, so
// the reply holds its full text. A board that cannot be drawn or written is answered too, never left silent.
function status(dctx, a, srcRow) {
  const row = { row: srcRow, action: a.action, args: a.args };
  try {
    if (!dctx.project) {
      const board = require("./board");
      const data = board.gather(dctx.db, dctx.now(), { config: dctx.config || {}, lead: null, seenAt: null });
      return reply(dctx, "action", board.render(data, { updated: dctx.now() }).full, row);
    }
    require("./questions").repost(dctx); // here: questions.js requires this file
  } catch (e) {
    const why = String(e && e.message).split("\n")[0];
    process.stderr.write(`engine: desk: status: ${why}\n`);
    return reply(dctx, "action", `the board could not be drawn: ${why.slice(0, 120)}`, row);
  }
  dctx.emit("desk", { step: "action", ...row });
  return undefined;
}

const sourceOf = (db, srcRow) => (srcRow ? parse((db.prepare("SELECT payload FROM inbox WHERE id=?").get(srcRow) || {}).payload) : null);

// A read answers now; a direct action runs now; a change gets a Confirm card bound to {action, args} (pass.js).
// card: more fields for that Confirm card (`thread_key`).
function respond(dctx, a, srcRow, card = {}) {
  const def = ACTIONS[a.action];
  if (a.action === "think") return threads.think(dctx, a.args.text);
  if (def.kind === "direct") {
    const res = actions.run(dctx, a.action, a.args, sourceOf(dctx.db, srcRow));
    return reply(dctx, "action", res.text, { row: srcRow, action: a.action, args: a.args },
      res.react && res.react_to ? { react: res.react, react_to: res.react_to } : {});
  }
  if (a.action === "status") return status(dctx, a, srcRow);
  if (def.kind === "read") {
    const text = actions.readText(dctx.db, a.action, a.args, dctx.now());
    return reply(dctx, "action", text, { row: srcRow, action: a.action, args: a.args });
  }
  const hash = pass.hashOf(a.action, a.args);
  return post(dctx, "confirm", (id) => ({ ...cards.confirm(id, actions.summary(a.action, a.args, dctx.db), pass.tag(hash)), ...card }),
    { src_row: srcRow, action: a.action, args: JSON.stringify(a.args), hash, state_key: actions.stateKey(dctx.db, a.action, a.args),
      expires_at: dctx.now() + pass.PASS_S }, { row: srcRow, action: a.action, args: a.args });
}

function onMessage(dctx, row, p) {
  const { db, emit } = dctx;
  const text = String(p.text || "").trim();
  emit("desk", { step: "message", row: row.id, text: text.slice(0, 200) });
  if (!text) return { drop: "empty message" };
  const replyCard = cardRow(db, p.reply_card);
  if (replyCard) dctx = { ...dctx, about: { spec: replyCard.spec } };
  // the table row of a board or lead row's card (no wait)
  const asked = replyCard && replyCard.wait === null ? db.prepare("SELECT * FROM questions WHERE card=?").get(replyCard.id) : null;
  const option = optionWord(replyCard, text, asked && asked.source);
  const skip = !!p.reaction && text === "skip"; // a ⏭️ reaction (the bridge marks its row `reaction`)
  const typed = match(text, { specs: specIds(db), replyCard }); // null: no command word and no unused card's option
  // only a command word, a card's option word or a reaction is the desk's; any other text, never-list or not, is the
  // resident lead's and gets nothing from here
  if (!typed && !option && !skip) return undefined;
  // a direct action only stores its text, so the never-list has nothing to keep from it
  if (never(text) && !(typed && !option && ACTIONS[typed.action] && ACTIONS[typed.action].kind === "direct")) { reply(dctx, "action", NEVER_REPLY, { row: row.id, action: "never" }); return undefined; }
  // a board or lead row's card has no wait: the typed option does what its button does
  if (option && replyCard.wait === null) {
    return answerQuestion(dctx, asked, option, p.author_id, row.id);
  }
  // an option word replying to a question card answers that card's own wait, never one asked since (desk spec §5, §6)
  if (option) {
    const w = inbox.openWaitFor(db, replyCard.spec);
    if (!w || w.id !== replyCard.wait) { reply(dctx, "answer", "state changed; ask again", { row: row.id }); return undefined; }
  }
  // a ⏭️ reaction skips the spec that is running; 🛑 and ▶️ are plain commands
  let running = null;
  if (skip) {
    running = db.prepare("SELECT id FROM specs WHERE state IN ('running','final_review','integrating','planning') ORDER BY position, created_at LIMIT 1").get();
    if (!running) { reply(dctx, "action", "no spec is running", { row: row.id }); return undefined; }
  }
  const m = running ? { action: "skip", args: { spec: running.id } } : typed;
  if (m && m.error) { reply(dctx, "action", m.error, { row: row.id }); return undefined; }
  if (m) respond(dctx, m, row.id);
  return undefined;
}

// An answer to a table row, tapped or typed: an open board or lead row is answered here; the board applies a board row's
// answer (board/questions.py), a lead row's goes to the lead's window as a lead line. A hold or park row is never answered.
function answerQuestion(dctx, q, option, authorId, rowId) {
  const { db, now, emit } = dctx;
  const say = (text) => { reply(dctx, "answer", text, { row: rowId }); return undefined; };
  if (!q || q.wait !== null || q.source === "hold" || q.source === "park") return say("state changed; ask again");
  dctx = { ...dctx, about: { spec: q.spec, thread: q.thread } };
  const closedLine = qtext.closedLine(q);
  if (closedLine) return say(closedLine);
  if (option === undefined) return say("state changed; ask again");
  const done = store.answered(q, option, authorId ? `<@${authorId}>` : "you on Discord", now());
  emit("desk", { step: "question_answered", row: rowId, question: store.qid(q), option, rows: [["questions", done]],
    ...(q.source === "lead" ? { lead_line: `[Desk] answer: ${store.qid(q)}: ${option}` } : {}) });
  return say(`answered ${store.qid(q)} (${q.subject}): ${qtext.labelOf(q.source, option)}`);
}

// A tap on a table row's option (a hold or park row never has q buttons)
function onQuestionTap(dctx, row, p, m) {
  const q = store.get(dctx.db, m[1]);
  return answerQuestion(dctx, q, q ? String(q.options || "").split("|")[Number(m[2])] : undefined, p.author_id, row.id);
}

function onTap(dctx, row, p) {
  const { db, now, emit } = dctx;
  const qm = QTAP.exec(String(p.custom_id || ""));
  if (qm) return onQuestionTap(dctx, row, p, qm);
  const m = TAP.exec(String(p.custom_id || ""));
  if (!m) return { drop: "not a desk button" };
  const card = cardRow(db, m[1]);
  // a tap on the pinned board too: what the card is about says where the reply goes
  if (card) dctx = { ...dctx, about: { spec: card.spec || (parse(card.args) || {}).spec } };
  const t = now();
  const use = (c) => ["desk_cards", { ...c, used_at: t }];
  // the edit of a used card, sent with the event that uses it
  const shut = (c, line, done) => inThread(db, cards.shut(c, line, done), c.spec || (parse(c.args) || {}).spec);
  if (card && card.type === "slot") {
    if (m[4] === undefined) return { drop: "not a desk button" };
    threads.onSlotTap(dctx, card, Number(m[4]), row.id);
    return undefined;
  }
  if (m[7] !== undefined) { // Change answer: a fresh hold card for the same wait while its answer is held
    const w = card && card.type === "question" ? inbox.answerableWait(db, card.spec) : null;
    const tag = w && w.id === card.wait && w.answered_at !== null ? actions.holdTag(db, w) : null;
    if (!tag || tag !== m[7]) { reply(dctx, "answer", stale(db, card), { row: row.id }); return undefined; }
    for (const c of db.prepare("SELECT * FROM desk_cards WHERE type='question' AND wait=? AND used_at IS NULL").all(w.id)) {
      emit("desk", { step: "change_closed", spec: c.spec, wait: w.id, card: inThread(db, { id: c.id, type: "question", edit: true, text: c.text, buttons: [] }, c.spec), rows: [use(c)] });
    }
    // a Confirm card asked before this press must not replace the answer given after it
    for (const c of db.prepare("SELECT * FROM desk_cards WHERE type='confirm' AND action='answer' AND used_at IS NULL").all()) {
      const a = parse(c.args) || {};
      if (a.spec !== w.spec || a.hold !== tag) continue;
      emit("desk", { step: "change_closed", spec: w.spec, wait: w.id, card: inThread(db, { id: c.id, type: "confirm", edit: true, text: c.text, buttons: [] }, w.spec), rows: [use(c)] });
    }
    post(dctx, "question", (id) => cards.question(id, w, tag), { spec: w.spec, wait: w.id, options: "approve|deny", hash: actions.holdHash(db, w) },
      { spec: w.spec, wait: w.id, change: true });
    return undefined;
  }
  if (m[5] !== undefined) { // a hold card's Approve or Deny: only for the open wait and call the card was made for
    const w = card && card.type === "question" && card.used_at === null ? inbox.answerableWait(db, card.spec) : null;
    const full = w && w.id === card.wait ? actions.holdHash(db, w) : null;
    if (!full || full.slice(0, 12) !== m[6] || String(card.hash || "").slice(0, 12) !== m[6]) {
      reply(dctx, "answer", stale(db, card), { row: row.id });
      return undefined;
    }
    const args = { spec: card.spec, option: m[5], hold: m[6] };
    // no rule: a hold parked before the rule was stored, which could be any of them
    const rule = actions.holdRule(db, w);
    if (m[5] === "approve" && (!rule || CONFIRM_FIRST.includes(rule))) { // the card stays usable until the Confirm tap
      respond(dctx, { action: "answer", args }, row.id);
      return undefined;
    }
    const res = actions.run(dctx, "answer", args, p);
    if (res.ok) emit("desk", { step: "answer", row: row.id, spec: card.spec, rows: [use(card)], card: shut(card, `answered ${m[5]}`),
      option: m[5], hold: w.step.slice("core:hold:".length) });
    reply(dctx, "answer", res.text, { row: row.id });
    return undefined;
  }
  if (m[4] !== undefined) { // a question card's option: the tap is the confirm
    const w = card && card.type === "question" ? inbox.openWaitFor(db, card.spec) : null;
    const option = card ? String(card.options || "").split("|")[Number(m[4])] : undefined;
    if (!card || card.used_at !== null || !w || w.id !== card.wait || option === undefined) {
      reply(dctx, "answer", closedOf(db, card) || "state changed; ask again", { row: row.id });
      return undefined;
    }
    // a hold card answers only through its hold buttons; the card is used only once the answer went through
    const res = actions.run(dctx, "answer", { spec: card.spec, option }, p);
    if (res.ok) emit("desk", { step: "answer", row: row.id, spec: card.spec, rows: [use(card)], card: shut(card, `answered ${cards.optionLabel(w, option)}`), option });
    reply(dctx, "answer", res.text, { row: row.id });
    return undefined;
  }
  const bad = pass.check(card, m[3], t);
  if (bad) { reply(dctx, "confirm", closedOfConfirm(db, card) || bad, { row: row.id }); return undefined; }
  const args = JSON.parse(card.args);
  if (m[2] === "cancel") {
    emit("desk", { step: "cancel", row: row.id, rows: [use(card)], card: shut(card, "cancelled", false), action: card.action });
    reply(dctx, "confirm", "cancelled", { row: row.id });
    return undefined;
  }
  if (actions.stateKey(db, card.action, args) !== card.state_key) {
    emit("desk", { step: "confirm", row: row.id, rows: [use(card)], card: shut(card, "not done: the state changed", false), action: card.action, args, stale: true });
    reply(dctx, "confirm", closedOfConfirm(db, card) || "state changed; ask again", { row: row.id });
    return undefined;
  }
  if (card.action === "answer" && args.hold) { // the Confirm of a destructive git hold: it answers the hold and uses its card too
    const w = inbox.answerableWait(db, args.spec);
    const hc = w ? db.prepare("SELECT * FROM desk_cards WHERE type='question' AND wait=? AND used_at IS NULL").get(w.id) : null;
    const res = hc && String(hc.hash || "").startsWith(args.hold) ? actions.run(dctx, "answer", args, p) : { text: "state changed; ask again" };
    if (res.ok) {
      emit("desk", { step: "confirm", row: row.id, rows: [use(card), use(hc)], card: shut(card, "confirmed"), action: card.action, args });
      emit("desk", { step: "shut", spec: args.spec, wait: w.id, card: shut(hc, `answered ${args.option}`) }); // an event carries one card
    } else emit("desk", { step: "confirm", row: row.id, rows: [use(card)], card: shut(card, REFUSED, false), action: card.action, args });
    reply(dctx, "confirm", res.text, { row: row.id });
    return undefined;
  }
  // the card is used before the action runs; its edit waits for the result
  emit("desk", { step: "confirm", row: row.id, rows: [use(card)], action: card.action, args });
  const w = card.action === "answer" ? inbox.answerableWait(db, args.spec) : null; // before the answer closes it
  const res = actions.run(dctx, card.action, args, sourceOf(db, card.src_row));
  emit("desk", { step: "shut", card: res.refused ? shut(card, REFUSED, false) : shut(card, "confirmed") });
  if (w && !res.refused) { // a typed answer closes its question's card, as a tap on that card does
    for (const c of db.prepare("SELECT * FROM desk_cards WHERE type='question' AND wait=? AND used_at IS NULL").all(w.id)) {
      emit("desk", { step: "shut", spec: c.spec, wait: w.id, rows: [use(c)], card: shut(c, `answered ${cards.optionLabel(w, args.option)}`) });
    }
  }
  reply(dctx, "action", res.text, { row: row.id, action: card.action, args }, res.react && res.react_to ? { react: res.react, react_to: res.react_to } : {});
  return undefined;
}

function handle(dctx, row) {
  const p = parse(row.payload) || {};
  if (row.source === "user" && row.kind === "message") return onMessage(dctx, row, p);
  if (row.source === "button" && row.kind === "tap") return onTap(dctx, row, p);
  if (row.source === "bridge" || String(row.kind).startsWith("thread_")) return threads.onRow(dctx, row);
  if (row.source === "lead") return require("./lead").onRow(dctx, row, p);
  return { drop: `not a desk row: ${row.source}/${row.kind}` };
}

// A question card for every open wait that has none: an engine park (D13's question text) or a lead's ask.
function questionCards(dctx) {
  const { db } = dctx;
  const open = db.prepare("SELECT w.* FROM waits w WHERE w.answered_at IS NULL AND NOT EXISTS (SELECT 1 FROM desk_cards c WHERE c.type='question' AND c.wait=w.id) ORDER BY w.asked_at").all();
  for (const w of open) {
    const hash = actions.holdHash(db, w); // an approval hold: Approve and Deny bound to this wait and call
    const g = queue.graceOf(db, db.prepare("SELECT * FROM specs WHERE id=?").get(w.spec));
    const grace = g && g.wait === w.id ? `Waiting on you, ${queue.graceText(g, dctx.now())}.` : null;
    dctx.atomic(() => post(dctx, "question", (id) => cards.question(id, w, hash && hash.slice(0, 12), grace),
      { spec: w.spec, wait: w.id, options: hash ? "approve|deny" : w.options || "approve|deny|fail", ...(hash ? { hash } : {}) },
      { spec: w.spec.startsWith("lead:") ? null : w.spec, wait: w.id }));
  }
}

// The spec a held answer of `spec` waits for: the turn's holder, as `engine status` names it, never `spec` itself. With
// none (the turn just freed, the answer not applied yet) it is the one the lead line named; null when no line names one
// (an `answer_held` written before that line existed).
function holderOfTurn(db, spec, text) {
  const h = queue.holder(db, spec);
  if (h) return h.id;
  const named = /; resumes after (.*?)(?: \(replaces [^)]*\))?$/.exec(String(text || ""));
  return named ? named[1] : null;
}

// What a held answer waits for when no spec holds the turn against it and its lead line names none (core.js onSignal):
// the spec at the turn yields to it, so it waits for the next tick, or for the pause (and the job that spec still
// runs). The card says it in the line's own words. null for any other line.
const NO_SPEC = /; (resumes next|resumes after the pause(?: and .+'s \S+ job)?)(?: \(replaces [^)]*\))?$/;
const waitsForNoSpec = (db, spec, text) => (queue.holder(db, spec) ? null : (NO_SPEC.exec(String(text || "")) || [])[1] || null);

// A database with no cursor yet starts it at its newest event, before the engine's first drain (as lead.begin does for
// the lead file): the cards of answers held before then are history, and an answer drained at that start still counts.
function beginAnswered({ db, now, emit }) {
  if (db.prepare("SELECT 1 FROM desk_state WHERE key='answered_seq'").get()) return;
  const max = db.prepare("SELECT MAX(seq) AS s FROM events").get().s;
  if (!max) return;
  emit("desk_cursor", { rows: [["desk_state", { key: "answered_seq", value: String(max), updated_at: now() }]] });
}
function beginResumed({ db, now, emit }) {
  if (db.prepare("SELECT 1 FROM desk_state WHERE key='resumed_seq'").get()) return;
  const max = db.prepare("SELECT MAX(seq) AS s FROM events").get().s;
  if (!max) return;
  emit("desk_cursor", { rows: [["desk_state", { key: "resumed_seq", value: String(max), updated_at: now() }]] });
}

// Every answer held since the cursor (desk_state `answered_seq`: the last `answer_held` event handled) edits its wait's
// question card and uses it, so a later tap on it is stale. The edit and the cursor are one event. An answer that is no
// longer the one the spec can be answered on (applied, or a newer question) edits nothing.
function answeredCards(dctx) {
  const { db, now, emit } = dctx;
  const cursor = db.prepare("SELECT value FROM desk_state WHERE key='answered_seq'").get();
  for (const e of db.prepare("SELECT seq, detail FROM events WHERE kind='answer_held' AND seq > ? ORDER BY seq").all(cursor ? Number(cursor.value) : 0)) {
    const d = JSON.parse(e.detail);
    const c = db.prepare("SELECT * FROM desk_cards WHERE type='question' AND wait=? ORDER BY rowid DESC LIMIT 1").get(d.wait);
    if (!c) continue; // an answered wait gets no card later: nothing to come back for
    const open = inbox.answerableWait(db, c.spec);
    if (!open || open.id !== d.wait) continue;
    const when = waitsForNoSpec(db, c.spec, d.text);
    const holder = when ? null : holderOfTurn(db, c.spec, d.text);
    if (!when && !holder) continue;
    // the wait row as this event wrote it: a later answer has its own event, and its own time
    const w = d.rows.find((r) => r.table === "waits").row;
    const t = now();
    const card = inThread(db, cards.edited(c.id, c.text.split("\n")[0], d.answer, w.answered_at, holder, actions.holdTag(db, open), when), c.spec);
    dctx.atomic(() => emit("desk", { step: "answered", spec: c.spec, wait: d.wait, card, rows: [
      ["desk_cards", { ...c, used_at: c.used_at === null ? t : c.used_at }],
      ["desk_state", { key: "answered_seq", value: String(e.seq), updated_at: t }]] }));
  }
}

// Every spec resumed on a held answer, or ended without applying it (skip, drop), since the cursor (desk_state
// `resumed_seq`: the last such event handled): all question cards of its hold wait lose their buttons. The cursor is
// seeded like `answered_seq`.
function resumedCards(dctx) {
  const { db, now, emit } = dctx;
  const cursor = db.prepare("SELECT value FROM desk_state WHERE key='resumed_seq'").get();
  const events = db.prepare("SELECT seq, kind, spec, detail FROM events WHERE kind IN ('signal','fail_spec','spec_done','spec_dropped') AND seq > ? ORDER BY seq");
  for (const e of events.all(cursor ? Number(cursor.value) : 0)) {
    const d = JSON.parse(e.detail);
    const t = now();
    const cursorRow = ["desk_state", { key: "resumed_seq", value: String(e.seq), updated_at: t }];
    const applied = e.kind === "signal";
    // the wait this event closes: the signal's own, or the ended spec's newest one (none applied)
    const waitId = applied ? (String(d.step).startsWith("core:hold:") ? d.wait : null)
      : (db.prepare("SELECT id FROM waits WHERE spec=? AND step LIKE 'core:hold:%' ORDER BY asked_at DESC, rowid DESC LIMIT 1").get(e.spec) || {}).id;
    const held = waitId && (applied || !waitEvent(db, "signal", waitId))
      ? db.prepare("SELECT detail FROM events WHERE kind='answer_held' AND json_extract(detail, '$.wait')=? ORDER BY seq DESC LIMIT 1").get(waitId) : null;
    const cs = held ? db.prepare("SELECT * FROM desk_cards WHERE type='question' AND wait=? ORDER BY rowid").all(waitId) : [];
    if (!cs.length) { dctx.atomic(() => emit("desk_cursor", { rows: [cursorRow] })); continue; }
    const answer = applied ? d.answer : JSON.parse(held.detail).answer;
    dctx.atomic(() => cs.forEach((c, i) => emit("desk", { step: applied ? "resumed" : "ended", spec: c.spec, wait: waitId,
      card: inThread(db, cards.closed(c.id, c.text.split("\n")[0], answer, applied ? "resumed" : "the spec ended"), c.spec),
      rows: [["desk_cards", { ...c, used_at: c.used_at === null ? t : c.used_at }], ...(i === cs.length - 1 ? [cursorRow] : [])] })));
  }
}

// A skip of a spec the engine is running: ended through the core's own path (hooks.skip), then the mark is cleared.
async function skips(dctx, hooks) {
  const { db, now, emit } = dctx;
  for (const m of db.prepare("SELECT * FROM desk_state WHERE key LIKE 'skip:%' AND value IS NOT NULL ORDER BY updated_at").all()) {
    const id = m.key.slice("skip:".length);
    const s = db.prepare("SELECT * FROM specs WHERE id=?").get(id);
    if (s && s.state !== "done") {
      // the merge can land between the tap and here: the same refusal as at the tap
      if (actions.mergedAlready(db, s)) dctx.atomic(() => reply(dctx, "action", actions.tooLate(id), { action: "skip", spec: id }));
      // false: the revert of its red merge waits for the main lock (queue-fixes D10): the mark stays for the next tick
      else if ((await hooks.skip(s, m.value)) === false) continue;
    }
    emit("desk", { step: "skipped", spec: id, rows: [["desk_state", { key: m.key, value: null, updated_at: now() }]] });
  }
}

async function afterDrain(dctx, hooks) {
  await skips(dctx, hooks);
  threads.grantSlots(dctx); // a thread parked since the last tick frees its slot
  answeredCards(dctx);
  resumedCards(dctx);
  questionCards(dctx); // last: a wait opened above gets its card in the same tick
  require("./questions").tick(dctx); // S4 b: the question table, its cards, the pinned list and the ping
}

const paused = (db) => actions.paused(db);
// Work the desk still has: the engine's queue loop does not end while this is true (core finish; the queue's own end
// does not wait for it). Besides open work, the
// engine lingers LINGER_S after the last desk event and while a Confirm card can still be tapped, so the user's next
// message or tap does not need a new engine start. A wait with no question card yet is work too: an integrate run parks
// its spec after the desk's turn in the tick (queue-fixes D10), and the queue must not end before the card is posted.
// No one serves a queued lead ask or a pending reading an old database still holds, so neither is work.
const LINGER_S = () => { const v = process.env.TC_DESK_LINGER_S; return v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : 120; };
const busy = (db, t) => !!(db.prepare("SELECT 1 FROM desk_state WHERE key LIKE 'skip:%' AND value IS NOT NULL LIMIT 1").get()
  || db.prepare("SELECT 1 FROM desk_cards WHERE type='confirm' AND used_at IS NULL AND expires_at >= ? LIMIT 1").get(t)
  || db.prepare("SELECT 1 FROM waits w WHERE w.answered_at IS NULL AND NOT EXISTS (SELECT 1 FROM desk_cards c WHERE c.type='question' AND c.wait=w.id) LIMIT 1").get()
  || db.prepare("SELECT 1 FROM events WHERE kind='desk' AND ts >= ? LIMIT 1").get(t - LINGER_S()));
// New desk inbox rows (start --preflight counts them as work).
const pendingRows = (db) => db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE state='new' AND (source IN ('button','lead','bridge') OR (source='user' AND kind IN ('message','thread_message')))").get().n;

// The core's handles: {db, now, emit, atomic, get, all, project, repo, tmuxCtl, env, effects, session, tmuxArgs}.
// caps: the watchdog limits (`t_max` for the idea threads).
// engineRunning: the board's heartbeat and "engine stopped" header read it (questions/tick.js passes false).
function context(o) {
  const dctx = { engineRunning: true, caps: watchCaps.DEFAULTS, ...o };
  if (dctx.db) { beginAnswered(dctx); beginResumed(dctx); }
  return dctx;
}

module.exports = { LINGER_S, handle, afterDrain, paused, busy, pendingRows, context, respond, answerQuestion, post, reply, inThread, TAP, QTAP };
