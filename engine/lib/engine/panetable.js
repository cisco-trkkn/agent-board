"use strict";
// Pane lifecycle rows: panes, watch_waits and watch_timers (engine db).
const crypto = require("node:crypto");

const PANE_COLS = ["pane", "project", "session", "window", "role", "name", "worktree", "brief", "session_id", "owner",
  "started_at", "closed_at", "close_outcome", "closed_pid", "closed_sid"];

// Insert a pane, or update only the columns `row` names.
function upsertPane(db, row) {
  const cols = PANE_COLS.filter((c) => row[c] !== undefined);
  const sets = cols.filter((c) => c !== "pane").map((c) => `${c}=excluded.${c}`);
  const sql = `INSERT INTO panes(${cols.join(",")}) VALUES(${cols.map(() => "?").join(",")}) ` +
    `ON CONFLICT(pane) DO ${sets.length ? `UPDATE SET ${sets.join(",")}` : "NOTHING"}`;
  db.prepare(sql).run(...cols.map((c) => row[c]));
}

function getPane(db, pane) { return db.prepare("SELECT * FROM panes WHERE pane=?").get(pane); }

function livePanes(db, project) {
  return db.prepare("SELECT * FROM panes WHERE project=? AND closed_at IS NULL ORDER BY started_at, pane").all(project);
}

// `agent` = { pid, session_id }: who was closed, as far as the closer knows. tmux reuses pane ids, so snapshot.adopt
// keeps the close only while the pane still holds that agent.
function markClosed(db, pane, outcome, now, agent = {}) {
  db.prepare("UPDATE panes SET closed_at=?, close_outcome=?, closed_pid=?, closed_sid=? WHERE pane=?")
    .run(now, outcome, agent.pid > 0 ? agent.pid : null, agent.session_id || null, pane);
}

// A wait is open while it is neither answered nor cleared; one open wait per (rule, subject, cond).
function openWait(db, { rule, subject, cond, question, options }, now) {
  const have = db.prepare("SELECT id FROM watch_waits WHERE rule=? AND subject=? AND cond=? AND answered_at IS NULL AND cleared_at IS NULL").get(rule, subject, cond);
  if (have) return { id: have.id, created: false };
  const h = crypto.createHash("sha1").update(`${subject}\0${cond}`).digest("hex").slice(0, 8);
  const id = `ww-${rule}-${h}-${now}`;
  db.prepare("INSERT INTO watch_waits(id, rule, subject, cond, question, options, created_at) VALUES(?,?,?,?,?,?,?)")
    .run(id, rule, subject, cond, question ?? null, options ?? null, now);
  return { id, created: true };
}

function answerWait(db, id, answer, now) {
  db.prepare("UPDATE watch_waits SET answered_at=?, answer=? WHERE id=?").run(now, answer, id);
}

// The condition is over. An answered wait is cleared too: until then it covers its condition (watchdog/waits.js), so
// that an answer is not followed by the same question.
function clearWaits(db, rule, subject, cond, now) {
  db.prepare("UPDATE watch_waits SET cleared_at=? WHERE rule=? AND subject=? AND cond=? AND cleared_at IS NULL")
    .run(now, rule, subject, cond);
}

function openWaits(db) {
  return db.prepare("SELECT * FROM watch_waits WHERE answered_at IS NULL AND cleared_at IS NULL ORDER BY created_at, id").all();
}

function timer(db, rule, subject, cond) {
  return db.prepare("SELECT * FROM watch_timers WHERE rule=? AND subject=? AND cond=?").get(rule, subject, cond);
}

function setTimer(db, rule, subject, cond, { since, stage, data }) {
  db.prepare("INSERT OR REPLACE INTO watch_timers(rule, subject, cond, since, stage, data) VALUES(?,?,?,?,?,?)")
    .run(rule, subject, cond, since ?? null, stage ?? 0, data ?? null);
}

function dropTimer(db, rule, subject, cond) {
  db.prepare("DELETE FROM watch_timers WHERE rule=? AND subject=? AND cond=?").run(rule, subject, cond);
}

module.exports = { upsertPane, getPane, livePanes, markClosed, openWait, answerWait, clearWaits, openWaits, timer, setTimer, dropTimer };
