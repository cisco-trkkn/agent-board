"use strict";
// The on-demand lead's rows (desk spec §4): the `lead_asks` queue, the lead's own inbox rows (`engine ask --lead`,
// `engine say`, `engine note`, `engine done --lead`) and the answers the desk sends it as lead lines. The window's lifecycle is lifecycle.js.
// Runs inside the caller's transaction, as actions.js does.
const NOTE_MAX = 12000; // about 3K tokens

const active = (db) => db.prepare("SELECT * FROM lead_asks WHERE state IN ('starting','running','wrapping') ORDER BY created_at LIMIT 1").get() || null;
const waitSpec = (ask) => `lead:${ask.id}`;

// A new ask, queued; the lifecycle starts it when no lead runs. -> the reply text.
function request(dctx, ask, spec, reading) {
  const { db, now, emit } = dctx;
  const cur = active(db) || db.prepare("SELECT * FROM lead_asks WHERE state='queued' ORDER BY created_at LIMIT 1").get();
  if (spec && db.prepare("SELECT 1 FROM lead_asks WHERE spec=? AND state NOT IN ('done','dropped')").get(spec)) return `a lead is already asked for ${spec}`;
  const id = `L${db.prepare("SELECT COUNT(*) AS n FROM lead_asks").get().n + 1}`;
  const row = { id, ask: String(ask).slice(0, 2000), spec: spec || null, reading: reading === undefined ? null : JSON.stringify(reading), state: "queued",
    window: null, pane: null, how: null, brief: null, note: null, reason: null, created_at: now(), started_at: null, note_asked_at: null, ended_at: null };
  emit("desk", { step: "lead_queued", spec: spec || null, rows: [["lead_asks", row]], ask: row.ask });
  return cur ? `queued behind: ${cur.ask.slice(0, 80)}` : `starting an on-demand lead: ${row.ask.slice(0, 200)}`;
}

// The answer to a `lead:<ask>` wait: the wait closes, and the lead hears it as a lead line. A failed ask's wait
// (retry|drop) is the lifecycle's: retry queues the ask again, drop ends it. -> the reply text.
function answer(dctx, wait, option, text) {
  const { db, now, emit } = dctx;
  const t = now();
  const id = String(wait.spec).slice("lead:".length);
  const ask = db.prepare("SELECT * FROM lead_asks WHERE id=?").get(id);
  const rows = [["waits", { ...wait, answered_at: t, answer: option, note: text === null || text === undefined ? null : String(text).slice(0, 1000) }]];
  if (ask && ask.state === "failed") {
    rows.push(["lead_asks", { ...ask, state: option === "retry" ? "queued" : "dropped", reason: option === "retry" ? null : ask.reason, ended_at: option === "retry" ? null : t }]);
    emit("desk", { step: "answer", spec: null, rows, option, ask: id });
    return option === "retry" ? "the on-demand lead starts again" : "dropped the ask";
  }
  const line = option === "reply" ? `[Desk] reply: ${String(text).replace(/\s+/g, " ").slice(0, 1000)}` : `[Desk] answer: ${option}`;
  emit("desk", { step: "answer", rows, option, ask: id, lead_line: line });
  return option === "reply" ? "sent to the on-demand lead" : `answered the on-demand lead: ${option}`;
}

// A row from the lead's own CLI calls. ask: {question, options, recommend?, why?}; say: {line}; note: {text, file}.
function onRow(dctx, row, p) {
  const { db, now, emit } = dctx;
  const ask = active(db);
  if (!ask) return { drop: "no on-demand lead is running" };
  const t = now();
  if (row.kind === "ask") {
    const options = Array.isArray(p.options) ? p.options.map(String).filter((o) => /^[A-Za-z0-9._-]{1,40}$/.test(o)).slice(0, 10) : [];
    if (!p.question || options.length < 2) return { drop: "ask needs a question and two options" };
    const spec = waitSpec(ask);
    if (db.prepare("SELECT 1 FROM waits WHERE spec=? AND answered_at IS NULL").get(spec)) return { drop: "a question of this lead is already open" };
    const option = options.includes(p.recommend) ? p.recommend : options[0];
    const rec = { option, why: typeof p.why === "string" && p.why.trim() ? p.why.slice(0, 300) : "the lead's first option", confidence: "low" };
    const n = db.prepare("SELECT COUNT(*) AS n FROM waits WHERE spec=?").get(spec).n;
    const wait = { id: `${spec}@${t}#${n + 1}`, spec, step: "desk:lead", question: String(p.question).slice(0, 1400), options: options.join("|"),
      asked_at: t, answered_at: null, answer: null, note: null, kind: "needs_you", recommendation: JSON.stringify(rec) };
    emit("desk", { step: "lead_ask", rows: [["waits", wait]], ask: ask.id, question: wait.question });
    return undefined;
  }
  if (row.kind === "say") {
    require("./index").reply(dctx, "lead_say", `on-demand lead: ${String(p.line || "").slice(0, 1500)}`, { ask: ask.id });
    return undefined;
  }
  if (row.kind === "note") {
    const text = String(p.text || "").slice(0, NOTE_MAX);
    if (!text.trim()) return { drop: "empty note" };
    emit("desk", { step: "lead_note", rows: [["lead_asks", { ...ask, note: text }]], ask: ask.id, file: p.file || null });
    return undefined;
  }
  if (row.kind === "lead_done") { // the lead says its ask is finished: lifecycle.js wraps a free-form one up only after this
    emit("desk", { step: "lead_declared", ask: ask.id });
    return undefined;
  }
  return { drop: `unknown lead row ${row.kind}` };
}

module.exports = { request, answer, onRow, active, waitSpec, NOTE_MAX };
