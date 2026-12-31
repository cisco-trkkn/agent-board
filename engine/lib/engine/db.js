"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const paths = require("./paths");
const policy = require("./policy");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS specs(id TEXT PRIMARY KEY, position INT, runner TEXT, integration TEXT, push INT, batch TEXT,
  state TEXT, outcome TEXT, worktree TEXT, branch TEXT, plan TEXT, strategy TEXT DEFAULT 'spec-driven',
  backend TEXT DEFAULT 'claude-tmux', policy_version INT, policy_hash TEXT, base TEXT, created_at REAL, updated_at REAL);
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, spec TEXT, kind TEXT, task INT, tier TEXT, model TEXT, effort TEXT,
  state TEXT, attempt INT, brief TEXT, report TEXT, window TEXT, pane TEXT, session_id TEXT, base TEXT, head TEXT,
  tools TEXT DEFAULT 'all', mcp TEXT DEFAULT 'all', started_at REAL, ended_at REAL, needs_you_since REAL,
  needs_you_total REAL DEFAULT 0, detail TEXT);
CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, spec TEXT, job TEXT, kind TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS steps(key TEXT PRIMARY KEY, spec TEXT, kind TEXT, state TEXT, result TEXT, created_at REAL, updated_at REAL);
CREATE TABLE IF NOT EXISTS timers(id TEXT PRIMARY KEY, spec TEXT, job TEXT, kind TEXT, due_at REAL, payload TEXT, fired_at REAL);
CREATE TABLE IF NOT EXISTS waits(id TEXT PRIMARY KEY, spec TEXT, step TEXT, question TEXT, options TEXT DEFAULT 'approve|deny|fail',
  asked_at REAL, answered_at REAL, answer TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS retry_policies(kind TEXT PRIMARY KEY, max_attempts INT, backoff_s TEXT, timeout_min REAL, no_retry_on TEXT, on_exhausted TEXT);
CREATE TABLE IF NOT EXISTS inbox(id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT, source_id TEXT, spec TEXT, job TEXT, kind TEXT,
  payload TEXT, received_at REAL, state TEXT DEFAULT 'new', handled_at REAL, reason TEXT, UNIQUE(source, source_id));
CREATE TABLE IF NOT EXISTS holds(hold_id TEXT PRIMARY KEY, spec TEXT, job TEXT, call_hash TEXT, tool TEXT, input TEXT, created_at REAL, expires_at REAL, used_at REAL, rule TEXT, path TEXT);
CREATE TABLE IF NOT EXISTS desk_cards(id TEXT PRIMARY KEY, type TEXT, src_row INT, action TEXT, args TEXT, hash TEXT, options TEXT,
  spec TEXT, wait TEXT, state_key TEXT, text TEXT, created_at REAL, expires_at REAL, used_at REAL);
CREATE TABLE IF NOT EXISTS desk_reads(id INTEGER PRIMARY KEY, text TEXT, reply_card TEXT, message_id TEXT, state TEXT, tries INT DEFAULT 0,
  result TEXT, created_at REAL, updated_at REAL);
CREATE TABLE IF NOT EXISTS desk_state(key TEXT PRIMARY KEY, value TEXT, updated_at REAL);
CREATE TABLE IF NOT EXISTS lead_asks(id TEXT PRIMARY KEY, ask TEXT, spec TEXT, reading TEXT, state TEXT, window TEXT, pane TEXT, how TEXT,
  brief TEXT, note TEXT, reason TEXT, created_at REAL, started_at REAL, note_asked_at REAL, ended_at REAL);
CREATE TABLE IF NOT EXISTS proposals(id TEXT PRIMARY KEY, source TEXT, kind TEXT, target TEXT, patch TEXT, evidence TEXT, class TEXT, state TEXT, outcome TEXT, created_at REAL, updated_at REAL, trial_started_at REAL, trial_len INTEGER DEFAULT 5, commit_sha TEXT, dedupe_key TEXT UNIQUE, title TEXT, shrinks_reads INTEGER DEFAULT 0, reason TEXT);
CREATE TABLE IF NOT EXISTS locks(name TEXT PRIMARY KEY, holder TEXT, taken_at REAL);
CREATE TABLE IF NOT EXISTS panes(pane TEXT PRIMARY KEY, project TEXT, session TEXT, window TEXT, role TEXT, name TEXT, worktree TEXT, brief TEXT, session_id TEXT, owner TEXT, started_at REAL, closed_at REAL, close_outcome TEXT, closed_pid INT, closed_sid TEXT);
CREATE TABLE IF NOT EXISTS watch_waits(id TEXT PRIMARY KEY, rule INT, subject TEXT, cond TEXT, question TEXT, options TEXT, created_at REAL, answered_at REAL, answer TEXT, cleared_at REAL);
CREATE TABLE IF NOT EXISTS watch_timers(rule INT, subject TEXT, cond TEXT, since REAL, stage INT, data TEXT, PRIMARY KEY(rule, subject, cond));
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT, updated_at REAL);
CREATE TABLE IF NOT EXISTS questions(id INTEGER PRIMARY KEY, source TEXT, subject TEXT, spec TEXT, wait TEXT, key TEXT, question TEXT,
  options TEXT, evidence TEXT, ref TEXT, card TEXT, asked_at REAL, answered_at REAL, answer TEXT, answered_by TEXT, applied_at REAL,
  applied TEXT, withdrawn_at REAL, withdrawn_reason TEXT, pinged_at REAL, closed_at REAL);
CREATE TABLE IF NOT EXISTS threads(key TEXT PRIMARY KEY, title TEXT, idea TEXT, thread_id TEXT, state TEXT, state_since REAL, pane TEXT,
  session_id TEXT, spec TEXT, note TEXT, wants_slot REAL, last_activity REAL, summary TEXT, park_reason TEXT, park_asked REAL,
  park_tries INT DEFAULT 0, reopen INT DEFAULT 0, created_at REAL);
CREATE TABLE IF NOT EXISTS thread_messages(id TEXT PRIMARY KEY, key TEXT, author TEXT, text TEXT, files TEXT, ts REAL, state TEXT,
  file TEXT, tries INT DEFAULT 0, sent_at REAL);
`;
// `locks` (locks.js) is runtime state: no event carries its rows, so `engine rebuild` does not replay it.

// Columns added to tables that older databases already have (part 2: spec 8a, 8b; `alerted_at`: queue-fixes D14;
// `holds.rule` and `holds.path`: a file pass is found by them, engine-keeps-going Task 3; `thread`: the idea thread a
// spec or a question belongs to, S3 b threads).
const ADDED = [["specs", "gate", "TEXT"], ["specs", "budget_attempts", "INT"], ["specs", "budget_tokens", "INT"],
  ["specs", "spent_attempts", "INT DEFAULT 0"], ["specs", "spent_tokens", "INT DEFAULT 0"], ["jobs", "tokens", "INT"],
  ["waits", "kind", "TEXT"], ["waits", "recommendation", "TEXT"], ["waits", "alerted_at", "REAL"],
  ["holds", "rule", "TEXT"], ["holds", "path", "TEXT"], ["panes", "closed_pid", "INT"], ["panes", "closed_sid", "TEXT"],
  ["specs", "thread", "TEXT"], ["questions", "thread", "TEXT"]];

function migrate(db) {
  for (const [table, col, type] of ADDED) {
    if (db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) continue;
    // another process opening the same database between the check and the ALTER adds the column first: that is the goal met
    try { db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`); } catch (e) { if (!/duplicate column name/.test(String(e.message))) throw e; }
  }
  // An open part 1 wait has no kind: it becomes a cannot_tell wait with that kind's default, and an event
  // carries the filled row so that a replay (rebuild) reaches the same table.
  if (!db.prepare("SELECT 1 FROM waits WHERE answered_at IS NULL AND kind IS NULL").get()) return;
  const rec = JSON.stringify(policy.ASK_DEFAULTS.cannot_tell);
  tx(db, () => {
    // read again under the write lock: another process opening the database may have migrated these rows first
    const open = db.prepare("SELECT * FROM waits WHERE answered_at IS NULL AND kind IS NULL").all();
    for (const w of open) {
      const row = { ...w, kind: "cannot_tell", recommendation: rec };
      putRaw(db, "waits", row);
      event(db, { spec: w.spec, kind: "wait_migrated", rows: [{ table: "waits", row }] });
    }
  });
}

function open(project) {
  fs.mkdirSync(path.dirname(paths.dbPath(project)), { recursive: true });
  const db = new DatabaseSync(paths.dbPath(project));
  db.exec("PRAGMA busy_timeout=5000"); // first: the statements below already wait for another connection's lock
  // The first conversion of a fresh file to WAL fails at once with "database is locked" when another process is doing the
  // same: the busy handler does not wait for it. The loser tries again until the winner is done (the mode then sticks).
  for (let n = 0; ; n++) {
    try { db.exec("PRAGMA journal_mode=WAL"); break; } catch (e) {
      if (n >= 100 || !/locked|busy/i.test(String(e.message))) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

function tx(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

const ident = (s) => {
  if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw new Error(`bad identifier: ${s}`);
  return s;
};

// INSERT OR REPLACE deletes the old row, so absent columns take their default (or NULL).
function putRaw(db, table, row) {
  const keys = Object.keys(row);
  const sql = `INSERT OR REPLACE INTO ${ident(table)} (${keys.map(ident).join(",")}) VALUES (${keys.map(() => "?").join(",")})`;
  db.prepare(sql).run(...keys.map((k) => row[k]));
  return row;
}

// `put` refuses an open wait without a kind and a valid recommendation; an answered row is written as given.
// `putRaw` writes anything (replay and migration).
function put(db, table, row) {
  if (table === "waits" && (row.answered_at === null || row.answered_at === undefined) && policy.waitProblem(row)) {
    throw new Error("wait needs kind and recommendation");
  }
  return putRaw(db, table, row);
}

// `detailKind` is a `kind` field inside the detail (a wait's kind); `kind` itself is the event's.
function event(db, { spec = null, job = null, kind, rows = [], ts, detailKind, ...extra }) {
  const t = ts !== undefined ? ts : Date.now() / 1000;
  const detail = JSON.stringify({ rows, ...extra, ...(detailKind === undefined ? {} : { kind: detailKind }) });
  db.prepare("INSERT INTO events (ts, spec, job, kind, detail) VALUES (?,?,?,?,?)").run(t, spec, job, kind, detail);
}

module.exports = { SCHEMA, open, tx, put, putRaw, event };
