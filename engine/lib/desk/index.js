"use strict";
// The desk (desk spec §2): drains the user's messages and button taps, one inbox row per transaction with its event.
// Step 1 matches commands in code (match.js); anything else is the resident lead's, and only its `message` event is kept.
// With on-demand leads on (paths.deskLeads) it is instead left as a pending reading for the model (read.js, after the
// drain). Step 3 answers a read action at once and puts a Confirm card in front of a change. Every message, reading,
// action, confirm and answer is one `desk` event. The core calls handle() inside its drain and afterDrain() after it.
const inbox = require("../engine/inbox");
const queue = require("../engine/queue");
const paths = require("../engine/paths");
const cards = require("./cards");
const pass = require("./pass");
const { match, optionWord } = require("./match");
const { ACTIONS, never, NEVER_REPLY } = require("./schema");
const actions = require("./actions");
const store = require("../questions/store");
const qtext = require("../questions/text");

const parse = (s) => { if (s && typeof s === "object") return s; try { return JSON.parse(s); } catch (_) { return null; } };
const RESUMED = "already resumed; nothing to change";
const ENDED = "spec ended; nothing to change";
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

// One card: its desk_cards row and its `desk` event (the feed line the bridge posts). `row` fills the row's own columns.
function post(dctx, step, build, row = {}, extra = {}) {
  const { db, now, emit } = dctx;
  const id = `c${db.prepare("SELECT COUNT(*) AS n FROM desk_cards").get().n + 1}`;
  const card = build(id);
  const r = { id, type: card.type, src_row: null, action: null, args: null, hash: null, options: null, spec: null, wait: null,
    state_key: null, text: card.text, created_at: now(), expires_at: null, used_at: null, ...row };
  emit("desk", { step, rows: [["desk_cards", r]], card, ...extra });
  return r;
}
const reply = (dctx, step, text, extra = {}, react = {}) => post(dctx, step, (id) => cards.reply(id, text, react), {}, extra);

// A read answers now; a change gets a Confirm card bound to {action, args} (pass.js). `say` carries the model's reply.
function respond(dctx, a, srcRow, modelReply) {
  const def = ACTIONS[a.action];
  if (def.kind === "read") {
    const text = a.action === "say" ? modelReply : actions.readText(dctx.db, a.action, a.args, dctx.now(), dctx.config);
    return reply(dctx, "action", text, { row: srcRow, action: a.action, args: a.args });
  }
  const hash = pass.hashOf(a.action, a.args);
  return post(dctx, "confirm", (id) => cards.confirm(id, actions.summary(a.action, a.args, dctx.db), pass.tag(hash)),
    { src_row: srcRow, action: a.action, args: JSON.stringify(a.args), hash, state_key: actions.stateKey(dctx.db, a.action, a.args),
      expires_at: dctx.now() + pass.PASS_S }, { row: srcRow, action: a.action, args: a.args });
}

function onMessage(dctx, row, p) {
  const { db, now, emit } = dctx;
  const text = String(p.text || "").trim();
  emit("desk", { step: "message", row: row.id, text: text.slice(0, 200) });
  if (!text) return { drop: "empty message" };
  const leads = paths.deskLeads();
  const replyCard = cardRow(db, p.reply_card);
  const option = optionWord(replyCard, text);
  const skip = !!p.reaction && text === "skip"; // a ⏭️ reaction (the bridge marks its row `reaction`)
  const typed = match(text, { specs: specIds(db), replyCard }); // null: no command word and no unused card's option
  // leads off: only a command word, a card's option word or a reaction is the desk's; any other text, never-list or not,
  // is the resident lead's and gets nothing from here
  if (!leads && !typed && !option && !skip) return undefined;
  if (never(text)) { reply(dctx, "action", NEVER_REPLY, { row: row.id, action: "never" }); return undefined; }
  // an option word replying to a question card answers that card's own wait, never one asked since (desk spec §5, §6)
  if (option) {
    const w = inbox.openWaitFor(db, replyCard.spec);
    if (!w || w.id !== replyCard.wait) { reply(dctx, "answer", "state changed; ask again", { row: row.id }); return undefined; }
  }
  // a ⏭️ reaction skips the spec that is running; 🛑 and ▶️ are plain commands
  let running = null;
  if (skip) {
    running = db.prepare("SELECT id FROM specs WHERE state IN ('running','integrating') ORDER BY position, created_at LIMIT 1").get();
    if (!running) { reply(dctx, "action", "no spec is running", { row: row.id }); return undefined; }
  }
  const m = running ? { action: "skip", args: { spec: running.id } } : typed;
  if (m && m.error) { reply(dctx, "action", m.error, { row: row.id }); return undefined; }
  if (m) { respond(dctx, m, row.id); return undefined; }
  if (!leads) return undefined;
  // a reply to an open on-demand lead question that is not one of its options goes to the lead as text
  if (replyCard && replyCard.type === "question" && String(replyCard.spec).startsWith("lead:")) {
    const w = inbox.openWaitFor(db, replyCard.spec);
    if (w && w.id === replyCard.wait) {
      reply(dctx, "answer", require("./lead").answer(dctx, w, "reply", text), { row: row.id });
      return undefined;
    }
  }
  const t = now();
  emit("desk", { step: "reading_queued", row: row.id, rows: [["desk_reads", { id: row.id, text: text.slice(0, 4000), reply_card: replyCard ? replyCard.id : null,
    message_id: p.message_id ? String(p.message_id) : null, state: "pending", tries: 0, result: null, created_at: t, updated_at: t }]] });
  return undefined;
}

// A tap on a table row's option: an open board or lead row is answered here; the board applies a board row's answer
// (board/questions.py), a lead row's goes to the lead's window as a lead line. A hold or park row never has q buttons.
function onQuestionTap(dctx, row, p, m) {
  const { db, now, emit } = dctx;
  const say = (text) => { reply(dctx, "answer", text, { row: row.id }); return undefined; };
  const q = store.get(db, m[1]);
  if (!q || q.wait !== null || q.source === "hold" || q.source === "park") return say("state changed; ask again");
  const closedLine = qtext.closedLine(q);
  if (closedLine) return say(closedLine);
  const option = String(q.options || "").split("|")[Number(m[2])];
  if (option === undefined) return say("state changed; ask again");
  const done = store.answered(q, option, p.author_id ? `<@${p.author_id}>` : "you on Discord", now());
  emit("desk", { step: "question_answered", row: row.id, question: store.qid(q), option, rows: [["questions", done]],
    ...(q.source === "lead" ? { lead_line: `[Desk] answer: ${store.qid(q)}: ${option}` } : {}) });
  return say(`answered ${store.qid(q)} (${q.subject}): ${option}`);
}

function onTap(dctx, row, p) {
  const { db, now, emit } = dctx;
  const qm = QTAP.exec(String(p.custom_id || ""));
  if (qm) return onQuestionTap(dctx, row, p, qm);
  const m = TAP.exec(String(p.custom_id || ""));
  if (!m) return { drop: "not a desk button" };
  const card = cardRow(db, m[1]);
  const t = now();
  const use = (c) => ["desk_cards", { ...c, used_at: t }];
  if (m[7] !== undefined) { // Change answer: a fresh hold card for the same wait while its answer is held
    const w = card && card.type === "question" ? inbox.answerableWait(db, card.spec) : null;
    const tag = w && w.id === card.wait && w.answered_at !== null ? actions.holdTag(db, w) : null;
    if (!tag || tag !== m[7]) { reply(dctx, "answer", stale(db, card), { row: row.id }); return undefined; }
    for (const c of db.prepare("SELECT * FROM desk_cards WHERE type='question' AND wait=? AND used_at IS NULL").all(w.id)) {
      emit("desk", { step: "change_closed", spec: c.spec, wait: w.id, card: { id: c.id, type: "question", edit: true, text: c.text, buttons: [] }, rows: [use(c)] });
    }
    // a Confirm card asked before this press must not replace the answer given after it
    for (const c of db.prepare("SELECT * FROM desk_cards WHERE type='confirm' AND action='answer' AND used_at IS NULL").all()) {
      const a = parse(c.args) || {};
      if (a.spec !== w.spec || a.hold !== tag) continue;
      emit("desk", { step: "change_closed", spec: w.spec, wait: w.id, card: { id: c.id, type: "confirm", edit: true, text: c.text, buttons: [] }, rows: [use(c)] });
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
    if (res.ok) emit("desk", { step: "answer", row: row.id, spec: card.spec, rows: [use(card)], option: m[5], hold: w.step.slice("core:hold:".length) });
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
    if (res.ok) emit("desk", { step: "answer", row: row.id, spec: card.spec, rows: [use(card)], option });
    reply(dctx, "answer", res.text, { row: row.id });
    return undefined;
  }
  const bad = pass.check(card, m[3], t);
  if (bad) { reply(dctx, "confirm", closedOfConfirm(db, card) || bad, { row: row.id }); return undefined; }
  const args = JSON.parse(card.args);
  if (m[2] === "cancel") {
    emit("desk", { step: "cancel", row: row.id, rows: [use(card)], action: card.action });
    reply(dctx, "confirm", "cancelled", { row: row.id });
    return undefined;
  }
  if (actions.stateKey(db, card.action, args) !== card.state_key) {
    emit("desk", { step: "confirm", row: row.id, rows: [use(card)], action: card.action, args, stale: true });
    reply(dctx, "confirm", closedOfConfirm(db, card) || "state changed; ask again", { row: row.id });
    return undefined;
  }
  if (card.action === "answer" && args.hold) { // the Confirm of a destructive git hold: it answers the hold and uses its card too
    const w = inbox.answerableWait(db, args.spec);
    const hc = w ? db.prepare("SELECT * FROM desk_cards WHERE type='question' AND wait=? AND used_at IS NULL").get(w.id) : null;
    const res = hc && String(hc.hash || "").startsWith(args.hold) ? actions.run(dctx, "answer", args, p) : { text: "state changed; ask again" };
    if (res.ok) emit("desk", { step: "confirm", row: row.id, rows: [use(card), use(hc)], action: card.action, args });
    reply(dctx, "confirm", res.text, { row: row.id });
    return undefined;
  }
  emit("desk", { step: "confirm", row: row.id, rows: [use(card)], action: card.action, args });
  const src = card.src_row ? parse((db.prepare("SELECT payload FROM inbox WHERE id=?").get(card.src_row) || {}).payload) : null;
  const res = actions.run(dctx, card.action, args, src);
  reply(dctx, "action", res.text, { row: row.id, action: card.action, args }, res.react && res.react_to ? { react: res.react, react_to: res.react_to } : {});
  return undefined;
}

function handle(dctx, row) {
  const p = parse(row.payload) || {};
  if (row.source === "user" && row.kind === "message") return onMessage(dctx, row, p);
  if (row.source === "button" && row.kind === "tap") return onTap(dctx, row, p);
  if (row.source === "lead") return require("./lead").onRow(dctx, row, p);
  return { drop: `not a desk row: ${row.source}/${row.kind}` };
}

// A question card for every open wait that has none: an engine park (D13's question text) or an on-demand lead's ask.
function questionCards(dctx) {
  const { db } = dctx;
  const open = db.prepare("SELECT w.* FROM waits w WHERE w.answered_at IS NULL AND NOT EXISTS (SELECT 1 FROM desk_cards c WHERE c.type='question' AND c.wait=w.id) ORDER BY w.asked_at").all();
  for (const w of open) {
    const hash = actions.holdHash(db, w); // an approval hold: Approve and Deny bound to this wait and call
    dctx.atomic(() => post(dctx, "question", (id) => cards.question(id, w, hash && hash.slice(0, 12)),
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
    const card = cards.edited(c.id, c.text.split("\n")[0], d.answer, w.answered_at, holder, actions.holdTag(db, open), when);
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
      card: cards.closed(c.id, c.text.split("\n")[0], answer, applied ? "resumed" : "the spec ended"),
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
      if (actions.mergedAlready(db, s)) dctx.atomic(() => reply(dctx, "action", actions.tooLate(id), { action: "skip" }));
      // false: the revert of its red merge waits for the main lock (queue-fixes D10): the mark stays for the next tick
      else if ((await hooks.skip(s, m.value)) === false) continue;
    }
    emit("desk", { step: "skipped", spec: id, rows: [["desk_state", { key: m.key, value: null, updated_at: now() }]] });
  }
}

async function afterDrain(dctx, hooks) {
  await skips(dctx, hooks);
  if (dctx.readPending) await dctx.readPending(dctx, respond); // read.js (the model's reading), wired by context() with leads on
  if (dctx.leadStep) await dctx.leadStep(dctx); // lifecycle.js (the on-demand lead's window), wired by context() with leads on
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
// With on-demand leads off no one serves a lead ask or a reading, so a left-over row of either is not work.
const LINGER_S = () => { const v = process.env.TC_DESK_LINGER_S; return v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : 120; };
const leadWork = (db) => db.prepare("SELECT 1 FROM lead_asks WHERE state IN ('queued','starting','running','wrapping') LIMIT 1").get()
  || db.prepare("SELECT 1 FROM desk_reads WHERE state='pending' LIMIT 1").get();
const busy = (db, t) => !!((paths.deskLeads() && leadWork(db))
  || db.prepare("SELECT 1 FROM desk_state WHERE key LIKE 'skip:%' AND value IS NOT NULL LIMIT 1").get()
  || db.prepare("SELECT 1 FROM desk_cards WHERE type='confirm' AND used_at IS NULL AND expires_at >= ? LIMIT 1").get(t)
  || db.prepare("SELECT 1 FROM waits w WHERE w.answered_at IS NULL AND NOT EXISTS (SELECT 1 FROM desk_cards c WHERE c.type='question' AND c.wait=w.id) LIMIT 1").get()
  || db.prepare("SELECT 1 FROM events WHERE kind='desk' AND ts >= ? LIMIT 1").get(t - LINGER_S()));
// New desk inbox rows (start --preflight counts them as work).
const pendingRows = (db) => db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE state='new' AND (source IN ('button','lead') OR (source='user' AND kind='message'))").get().n;

function leadForSpec(dctx, spec) { return require("./lead").request(dctx, `[Engine] your turn: ${spec.id}`, spec.id, "lead_turn"); }

// The core's handles: {db, now, emit, atomic, get, all, project, repo, tmuxCtl, env, effects, session, tmuxArgs, routing}
// plus the seams a test passes (model, lead). With on-demand leads on, read.js adds readPending, lifecycle.js leadStep.
function context(o) {
  const dctx = { ...o };
  if (dctx.db) { beginAnswered(dctx); beginResumed(dctx); }
  if (paths.deskLeads()) {
    require("./read").wire(dctx);
    require("./lifecycle").wire(dctx);
  }
  return dctx;
}

module.exports = { LINGER_S, handle, afterDrain, paused, busy, pendingRows, leadForSpec, context, respond, post, reply, TAP, QTAP };
