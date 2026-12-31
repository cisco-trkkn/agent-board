"use strict";
// The one question table (S4 b spec): every decision question the user is asked, one row each, many open per subject.
// The row builders are pure; `create` and `save` write a row with its event (the CLI's writers); the desk writes the rows
// it builds through its own emit. A row is open until it is answered or withdrawn; the board marks a row it applied.
const { tx, put, event } = require("../engine/db");

const SOURCES = ["hold", "park", "lead", "permission", "merge", "scout", "prompt", "memory"];
const BOARD = ["permission", "merge", "scout", "prompt", "memory"]; // the board applies these answers (board/questions.py)
const OPTION_RE = /^[A-Za-z0-9._-]{1,40}$/;
const QID_RE = /^q([0-9]{1,9})$/;
const CLIP = { subject: 120, question: 1500, evidence: 1500, reason: 300 };

const nowS = (now) => (now !== undefined ? now : Date.now() / 1000);
const clip = (s, n) => { const t = String(s ?? ""); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const qid = (row) => `q${row.id}`;
const parseQid = (s) => { const m = QID_RE.exec(String(s)); return m ? Number(m[1]) : null; };

const get = (db, id) => db.prepare("SELECT * FROM questions WHERE id=?").get(Number(id)) || null;
const byWait = (db, waitId) => db.prepare("SELECT * FROM questions WHERE wait=? ORDER BY id DESC LIMIT 1").get(waitId) || null;
// the row a writer's key names while it still matters: open, or answered and not applied yet
const live = (db, key) => db.prepare("SELECT * FROM questions WHERE key=? AND withdrawn_at IS NULL AND applied_at IS NULL ORDER BY id DESC LIMIT 1").get(key) || null;
const openRows = (db) => db.prepare("SELECT * FROM questions WHERE answered_at IS NULL AND withdrawn_at IS NULL ORDER BY asked_at, id").all();
const forBoard = (db) => db.prepare(`SELECT * FROM questions WHERE answered_at IS NOT NULL AND applied_at IS NULL AND withdrawn_at IS NULL
  AND source IN (${BOARD.map(() => "?").join(",")}) ORDER BY answered_at, id`).all(...BOARD);

// A new row, not written; its id is the next one, so build it inside the transaction that writes it.
// f: {source, subject, question, options: [..], key?, spec?, wait?, evidence?, ref? (an object), card?, thread? (an idea key)}
function build(db, f, now) {
  if (!SOURCES.includes(f.source)) throw new Error(`not a question source: ${f.source}`);
  const id = db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS n FROM questions").get().n;
  return { id, source: f.source, subject: clip(f.subject, CLIP.subject), spec: f.spec ?? null, wait: f.wait ?? null, key: f.key ?? null,
    question: clip(f.question, CLIP.question), options: f.options.join("|"), evidence: f.evidence ? clip(f.evidence, CLIP.evidence) : null,
    ref: f.ref === undefined || f.ref === null ? null : JSON.stringify(f.ref), card: f.card ?? null, asked_at: nowS(now),
    answered_at: null, answer: null, answered_by: null, applied_at: null, applied: null, withdrawn_at: null, withdrawn_reason: null,
    pinged_at: null, closed_at: null, ...(f.thread ? { thread: f.thread } : {}) };
}
const answered = (row, option, by, now) => ({ ...row, answered_at: nowS(now), answer: option, answered_by: by });
const withdrawn = (row, reason, now) => ({ ...row, withdrawn_at: nowS(now), withdrawn_reason: clip(reason, CLIP.reason) });
const applied = (row, result, now) => ({ ...row, applied_at: nowS(now), applied: clip(result, CLIP.reason) });

function written(db, what, row, now) {
  put(db, "questions", row);
  const stored = get(db, row.id);
  event(db, { kind: `question_${what}`, ts: nowS(now), rows: [{ table: "questions", row: stored }], question: qid(stored) });
  return stored;
}

// One changed row and its event (kind question_<what>), in one transaction. -> the row as stored
const save = (db, what, row, now) => tx(db, () => written(db, what, row, now));
// The same write, for a caller already inside a transaction that read the row (a read-check-write must hold the lock).
const saveIn = (db, what, row, now) => written(db, what, row, now);

// A writer's new row, unless its key names a live row. -> {row, existing}
function create(db, f, now) {
  return tx(db, () => {
    const have = f.key ? live(db, f.key) : null;
    if (have) return { row: have, existing: true };
    return { row: written(db, "opened", build(db, f, now), now), existing: false };
  });
}

module.exports = { SOURCES, BOARD, OPTION_RE, qid, parseQid, get, byWait, live, openRows, forBoard, build, answered, withdrawn, applied, save, saveIn, create };
