"use strict";
// The record of the idea threads (spec S3 b threads §1): every change of `threads` and `thread_messages` goes through
// `tctx.emit`, so `engine rebuild` replays it. `tctx` is the core's {db, now, emit, atomic, effects, caps, project}.
const os = require("node:os");
const path = require("node:path");

const KEY_RE = /^idea:[a-z0-9][a-z0-9-]{0,29}$/;
const SLUG_MAX = 30;
const TITLE_MAX = 90;
const MOVES = { opening: ["active", "parked"], active: ["parking", "parked"], parking: ["parked", "opening"], parked: ["opening"] };

// Whole words joined by `-` while they fit; a first word that alone is too long is cut.
function joined(words, max) {
  let slug = words[0].slice(0, max);
  for (const w of words.slice(1)) {
    if (slug.length + 1 + w.length > max) break;
    slug += `-${w}`;
  }
  return slug;
}

function slugFor(idea, taken) {
  const words = String(idea).toLowerCase().match(/[a-z0-9]+/g) || ["idea"];
  const used = new Set(taken);
  let slug = joined(words, SLUG_MAX);
  for (let n = 2; used.has(slug); n++) slug = `${joined(words, SLUG_MAX - `-${n}`.length)}-${n}`;
  return slug;
}

// Cut by code points, so that the limit never splits a character in two.
const titleFor = (idea) => [...String(idea).replace(/\s+/g, " ").trim()].slice(0, TITLE_MAX).join("");

const base = () => process.env.TC_STATE || path.join(process.env.HOME || os.homedir(), ".local/state/agent-board");
const dirOf = (project, key) => path.join(base(), "threads", project, key.slice("idea:".length));

const get = (db, key) => db.prepare("SELECT * FROM threads WHERE key=?").get(key) || null;
const byThreadId = (db, id) => db.prepare("SELECT * FROM threads WHERE thread_id=?").get(id) || null;
const list = (db) => db.prepare("SELECT * FROM threads ORDER BY created_at, rowid").all();
// the states that count toward `t_max`
const active = (db) => db.prepare("SELECT * FROM threads WHERE state IN ('opening','active','parking') ORDER BY created_at, rowid").all();

const badMove = (key, from, to) => new Error(`thread ${key}: ${from} -> ${to}`);

function create(tctx, idea) {
  return tctx.atomic(() => {
    const key = `idea:${slugFor(idea, list(tctx.db).map((r) => r.key.slice("idea:".length)))}`;
    const t = tctx.now();
    const row = { key, title: titleFor(idea), idea, state: "parked", state_since: t, last_activity: t, created_at: t };
    tctx.emit("thread_created", { rows: [["threads", row]] });
    return get(tctx.db, key);
  });
}

// A parked thread goes to `opening` only through takeSlot, which counts the slot; `parking -> opening` keeps its own.
function move(tctx, key, to, fields = {}) {
  return tctx.atomic(() => {
    const row = get(tctx.db, key);
    const from = row ? row.state : "none";
    if (!row || !MOVES[from].includes(to)) throw badMove(key, from, to);
    tctx.emit("thread_moved", { rows: [["threads", { ...row, ...fields, key, state: to, state_since: tctx.now() }]], from, to });
    return get(tctx.db, key);
  });
}

// The count and the move are one transaction: two messages at once cannot both take the last slot.
function takeSlot(tctx, key) {
  return tctx.atomic(() => {
    const row = get(tctx.db, key);
    if (!row || row.state !== "parked") throw badMove(key, row ? row.state : "none", "opening");
    if (active(tctx.db).length < tctx.caps.t_max) {
      move(tctx, key, "opening", { wants_slot: null });
      return true;
    }
    if (row.wants_slot === null) tctx.emit("thread_wants_slot", { rows: [["threads", { ...row, wants_slot: tctx.now() }]] });
    return false;
  });
}

// `m`: {id (the Discord message id), author, text, files, ts}. False for an id that is already stored.
function addMessage(tctx, key, m) {
  return tctx.atomic(() => {
    if (tctx.db.prepare("SELECT 1 FROM thread_messages WHERE id=?").get(m.id)) return false;
    const row = { id: m.id, key, author: m.author, text: m.text, files: JSON.stringify(m.files || []), ts: m.ts, state: "new" };
    tctx.emit("thread_message", { rows: [["thread_messages", row]] });
    return true;
  });
}

// Every message without proof of delivery, oldest first: `new`, `sent` and `failed` (kept for the next session).
const undelivered = (db, key) => db.prepare("SELECT * FROM thread_messages WHERE key=? AND state != 'delivered' ORDER BY ts, rowid").all(key);

module.exports = { KEY_RE, slugFor, titleFor, dirOf, get, byThreadId, list, active, create, move, takeSlot, addMessage, undelivered };
