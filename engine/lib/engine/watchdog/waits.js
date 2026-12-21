"use strict";
// "Ask the user once" (spec S1, settled point 5): a watchdog question about a pane or an item is one `watch_waits` row
// keyed (rule, subject, cond), one card in the park card's shape, and one `watch_ask` event. It is answered with
// `tmux-ctl engine signal pane:<subject> <option>` (or a tap on its card), and the engine's next watchdog tick does
// what the option says.
//
// A wait's life:
//   open      asked, not answered
//   answered  `answer` is the option. It still covers its condition: nothing is asked again for (rule, subject, cond)
//             until the rule reports the condition cleared (clear), so `leave` is not followed by the same question.
//   cleared   the condition is over; when it comes back the user is asked again.
// An answer the engine has not acted on yet is one watch_timers row (rule -1, the wait's id, cond `answer`): written
// with the answer, dropped when its actions have run. It is in the database, so an answer given while no engine ran
// (or just before one stopped) is acted on by the next one.
const pt = require("../panetable");
const inbox = require("../inbox");
const { redact } = require("../redact");

const edb = new Proxy({}, { get: (_, k) => require("../db")[k] });

const ANSWER_RULE = -1;
const ANSWER_COND = "answer";
const OPTIONS = ["nudge", "close", "escape", "restart", "status", "drop", "leave"];

const isPane = (s) => /^%\d+$/.test(String(s));
// How an event names what it is about: a pane id is `pane`, anything else (a spec, a run, a PR) `item`.
const who = (subject) => (isPane(subject) ? { pane: String(subject) } : { item: String(subject) });
const signalKey = (subject) => `pane:${subject}`;
const flat = (s) => redact(String(s === undefined || s === null ? "" : s).replace(/\s+/g, " ").trim());
const optionsOf = (wait) => String(wait.options || "").split("|").filter(Boolean);
const get = (db, id) => db.prepare("SELECT * FROM watch_waits WHERE id=?").get(id) || null;

// The wait that covers (rule, subject, cond): open, or answered and not cleared yet.
function covering(db, rule, subject, cond) {
  return db.prepare("SELECT * FROM watch_waits WHERE rule=? AND subject=? AND cond=? AND cleared_at IS NULL ORDER BY created_at DESC LIMIT 1").get(rule, String(subject), cond) || null;
}

// The spec an ask is about, when that spec has an open park (its question already asks the user): the action's own
// `spec`, the spec of an item `spec:<id>`, the spec of the engine job running in the pane, or, for a lead's pane, a
// lead-run spec. null when there is none.
function parkedSpec(db, action) {
  const ids = [];
  if (action.spec) ids.push(String(action.spec));
  const s = String(action.subject);
  if (s.startsWith("spec:")) ids.push(s.slice("spec:".length));
  else if (isPane(s)) {
    for (const j of db.prepare("SELECT DISTINCT spec FROM jobs WHERE pane=? AND state='running'").all(s)) ids.push(j.spec);
    const tab = pt.getPane(db, s);
    if (tab && tab.role === "lead") for (const r of db.prepare("SELECT id FROM specs WHERE runner='lead' AND state!='done'").all()) ids.push(r.id);
  }
  return ids.find((id) => id && inbox.openWaitFor(db, id)) || null;
}

// One ask. -> { id, created: true } for a new wait (its card is posted through ctx.card and its `watch_ask` event is
// written); { id, created: false } when a wait already covers the condition; { created: false, suppressed } when the
// subject's spec is parked. action = { rule, subject, cond, text (the question), options: [..] }.
// `identity` ({ pid, session_id, state } of the pane asked about, from the snapshot) goes into the event: the answer is
// acted on only while the pane still holds that agent (a pane id outlives its agent: a swapped lead keeps its pane)
// and is still in that state.
function ask(ctx, action, now, identity = null) {
  const { db } = ctx;
  const { rule, cond } = action;
  const subject = String(action.subject);
  const options = Array.isArray(action.options) ? action.options.map(String) : [];
  const odd = options.filter((o) => !OPTIONS.includes(o));
  if (!options.length || odd.length) throw new Error(`an ask needs options out of ${OPTIONS.join("|")}${odd.length ? `, not ${odd.join(", ")}` : ""}`);
  const have = covering(db, rule, subject, cond);
  if (have) return { id: have.id, created: false };
  const parked = parkedSpec(db, action);
  if (parked) return { created: false, suppressed: `${parked} is parked: its own question asks the user` };
  const question = flat(action.text);
  const command = `tmux-ctl engine signal ${signalKey(subject)} ${options.join("|")}`;
  const w = edb.tx(db, () => {
    const made = pt.openWait(db, { rule, subject, cond, question, options: options.join("|") }, now);
    if (made.created) {
      edb.event(db, { kind: "watch_ask", ts: now, rule, ...who(subject), cond, wait: made.id, question, options, command,
        ...(identity ? { pid: identity.pid ?? null, session_id: identity.session_id ?? null, state: identity.state ?? null } : {}), text: `${question} — answer with: ${command}` });
    }
    return made;
  });
  if (!w.created) return { id: w.id, created: false };
  // the card comes after the wait's own transaction (the core's card writer opens its own): a card that fails to post
  // is one warning, and the next tick's sweep (sweepCards) posts it
  postCard(ctx, get(db, w.id));
  return { id: w.id, created: true };
}

function postCard(ctx, wait) {
  if (!ctx.card) return;
  try { ctx.card(wait); } catch (e) { (ctx.warn || ((m) => process.stderr.write(`watchdog: ${m}\n`)))(`card for ${wait.id}: ${String(e && e.message ? e.message : e).split("\n")[0]}`); }
}

// Every open question has its card: one whose card was never posted (the post failed, the engine died between the
// wait and the card, the desk was off when it was asked) gets it now. ctx.carded(wait) says whether a wait has one;
// without that seam nothing is swept.
function sweepCards(ctx) {
  if (!ctx.card || !ctx.carded) return;
  for (const w of pt.openWaits(ctx.db)) if (!ctx.carded(w)) postCard(ctx, w);
}

// Who a wait asked about: { pid, session_id, state } from its `watch_ask` event, or null (an item, or an ask with no pane row).
function asked(db, id) {
  const e = db.prepare("SELECT detail FROM events WHERE kind='watch_ask' AND json_extract(detail, '$.wait')=? ORDER BY seq DESC LIMIT 1").get(id);
  if (!e) return null;
  try { const d = JSON.parse(e.detail); return "pid" in d || "session_id" in d ? { pid: d.pid ?? null, session_id: d.session_id ?? null, state: d.state ?? null } : null; } catch (_) { return null; }
}

// The condition is over: every wait of the key that is not cleared yet is, answered or not, so a later return asks again.
function clear(db, rule, subject, cond, now) {
  pt.clearWaits(db, rule, String(subject), cond, now);
}

// Answer one open wait: the answer, its marker for the next tick, and the `watch_answer` event, in one transaction
// (the caller's own when `inTx`). -> { rc: 0, wait } or { rc: 2, msg }.
function answerWait(db, id, option, now, { by = "cli", inTx = false } = {}) {
  const run = () => {
    const w = get(db, id);
    if (!w || w.answered_at !== null || w.cleared_at !== null) return { rc: 2, msg: `no open watchdog question ${id}` };
    if (!optionsOf(w).includes(option)) return { rc: 2, msg: `${option} is not an option for ${signalKey(w.subject)} (${w.options})` };
    pt.answerWait(db, w.id, option, now);
    pt.setTimer(db, ANSWER_RULE, w.id, ANSWER_COND, { since: now, stage: 0, data: option });
    edb.event(db, { kind: "watch_answer", ts: now, rule: w.rule, ...who(w.subject), cond: w.cond, wait: w.id, answer: option, by, text: `${option}: ${w.question}` });
    return { rc: 0, wait: get(db, w.id) };
  };
  return inTx ? run() : edb.tx(db, run);
}

// `engine signal pane:<key> <option>`: <key> is a wait's subject (a pane id; an item such as spec:<id>) or a wait's own
// id. Every open wait of that subject that offers the option is answered: `close` or `leave` said of a pane with two
// questions open means the pane. -> { rc: 0, waits } or { rc: 2, msg } (no open wait for the key; not one of its options).
function answer(db, key, option, now, opts = {}) {
  const open = pt.openWaits(db).filter((w) => w.subject === key || w.id === key);
  if (!open.length) return { rc: 2, msg: `no open watchdog question for ${signalKey(key)}` };
  const offer = open.filter((w) => optionsOf(w).includes(option));
  if (!offer.length) return { rc: 2, msg: `${option} is not an option for ${signalKey(key)} (${[...new Set(open.flatMap(optionsOf))].join("|")})` };
  const run = () => offer.map((w) => answerWait(db, w.id, option, now, { ...opts, inTx: true }).wait);
  return { rc: 0, waits: opts.inTx ? run() : edb.tx(db, run) };
}

// The answers not acted on yet, oldest first: [{ wait, option }]. A marker whose wait is gone is dropped.
function pending(db) {
  const out = [];
  for (const m of db.prepare("SELECT subject, data FROM watch_timers WHERE rule=? AND cond=? ORDER BY since, subject").all(ANSWER_RULE, ANSWER_COND)) {
    const wait = get(db, m.subject);
    if (!wait) { pt.dropTimer(db, ANSWER_RULE, m.subject, ANSWER_COND); continue; }
    out.push({ wait, option: m.data });
  }
  return out;
}
const finish = (db, wait) => pt.dropTimer(db, ANSWER_RULE, wait.id, ANSWER_COND);

// What an answer does, as the executor's actions ([] for `leave`: the wait stays answered and covers its condition).
// `answer: true` marks them the user's own (a usage-limit hold drops only what types or Escapes), `wait` and `option`
// go into their events, and `asked` is who the question was about (the executor checks the pane still holds them).
function actionsFor(wait, option, identity = null) {
  const base = { rule: wait.rule, subject: wait.subject, cond: wait.cond, target: wait.subject, answer: true, wait: wait.id, option, asked: identity };
  switch (option) {
    case "nudge": return [{ ...base, kind: "type", text: `[Engine] nudge from the user: ${wait.question}` }];
    case "escape": return [{ ...base, kind: "escape", text: "one Escape (the user's answer)" }];
    case "close": return [{ ...base, kind: "close", text: "close (the user's answer)" }];
    case "restart": return [{ ...base, kind: "restart", text: "restart (the user's answer)" }];
    case "status": return [{ ...base, kind: "status", text: "" }];
    case "drop": return [{ ...base, kind: "drop", text: `dropped: ${wait.question} (the user's answer to the watchdog)` }];
    default: return [];
  }
}

// ---- the desk: the card and its taps ---------------------------------------------------------------------------

// The park card for a watch wait, through the desk's own card writer (desk.post: the desk_cards row and the `desk`
// event the bridge posts): one button per option. Its `spec` is the signal key, which names no spec.
function card(dctx, wait) {
  const desk = require("../../desk");
  const cards = require("../../desk/cards");
  const like = { spec: signalKey(wait.subject), question: wait.question, options: wait.options, recommendation: null, step: "" };
  return dctx.atomic(() => desk.post(dctx, "watch_question", (id) => cards.question(id, like),
    { spec: like.spec, wait: wait.id, options: wait.options }, { wait: wait.id }));
}

const hasCard = (db, wait) => !!db.prepare("SELECT 1 FROM desk_cards WHERE wait=? LIMIT 1").get(wait.id);
const isWatchCard = (c) => !!c && c.type === "question" && String(c.wait || "").startsWith("ww-");

// A desk row (inside the core's drain) that is a watch card's: a tap on one of its buttons, or one of its option words
// in a reply to it. -> true when it was (answered, or refused with "state changed; ask again"); false: the desk's own.
function deskRow(dctx, row) {
  const desk = require("../../desk");
  const { db, now, emit } = dctx;
  let p = row.payload;
  if (typeof p === "string") { try { p = JSON.parse(p); } catch (_) { p = null; } }
  p = p && typeof p === "object" ? p : {};
  const cardOf = (id) => (id ? db.prepare("SELECT * FROM desk_cards WHERE id=?").get(String(id)) || null : null);
  let c; let option;
  if (row.source === "button" && row.kind === "tap") {
    const m = desk.TAP.exec(String(p.custom_id || ""));
    if (!m || m[4] === undefined) return false;
    c = cardOf(m[1]);
    if (!isWatchCard(c)) return false;
    option = String(c.options || "").split("|")[Number(m[4])];
  } else if (row.source === "user" && row.kind === "message") {
    c = cardOf(p.reply_card);
    if (!isWatchCard(c)) return false;
    const text = String(p.text || "").trim().toLowerCase();
    option = String(c.options || "").split("|").filter(Boolean).find((o) => o.toLowerCase() === text);
    if (!option) return false; // any other reply is the resident lead's, as with a park card
  } else return false;
  const t = now();
  const r = c.used_at === null && option !== undefined ? answerWait(db, c.wait, option, t, { by: "desk", inTx: true }) : { rc: 2 };
  if (r.rc !== 0) { desk.reply(dctx, "answer", "state changed; ask again", { row: row.id }); return true; }
  emit("desk", { step: "answer", row: row.id, rows: [["desk_cards", { ...c, used_at: t }]], option, wait: c.wait });
  desk.reply(dctx, "answer", `answered ${c.spec}: ${option}`, { row: row.id });
  return true;
}

module.exports = { ask, answer, answerWait, asked, clear, covering, parkedSpec, pending, finish, actionsFor, card, hasCard, sweepCards, deskRow, who, isPane, signalKey, OPTIONS };
