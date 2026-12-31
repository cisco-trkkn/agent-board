"use strict";
// A thread's messages reach its thinker (spec S3 b threads §2). The user's text goes into a file, `messages/<n>.md`,
// and only the pointer line `[Desk] message: read <file>` is typed into the pane. The rules of the typing probe
// (docs/superpowers/notes/2026-12-22-s3b-typing-probe.md, "Verdict"): a pause before Enter; then the proof that the
// line was taken, read from the session's transcript; the first retry is Enter alone (a stranded line sits in the
// input box, and typed again it would merge with itself); and no new line while the last one has no proof.
//
// A message row: `new` (stored), `sent` (typed, or named in a start brief: then `tries` is 0), `queued` (the session
// took the line mid-turn and has not read it yet: never typed again, not delivered), `delivered` (the session read it)
// or `failed` (given up for this session; the next session's brief names it). A session that ends with `queued` rows
// never read them: they go to the next brief like any other undelivered message.
//
// A message enters log.md once, when it first gets its file: before any session can answer it, so the log reads in
// conversation order. A message no session took is in the log too, and in the next brief's file.
//
// Before any key goes into a pane, that pane is read again (`sure`): the tick's snapshot can be a minute old by then
// (the watchdog awaits its closes after reading it), and Enter in a dialog that opened meanwhile answers the dialog.
// The waits count engine ticks, like the idle clock (`waited`): sleep adds nothing to them.
// The file is given to the rows before the line is typed, and `sent` is written after: an engine that dies in between
// types a second line for the same file, never a second file.
// `l` is the loop's context: { t: the desk's context (db, emit, atomic, effects, caps, project), w: the watchdog's }.
const fs = require("node:fs");
const path = require("node:path");
const panes = require("../engine/panes");
const snapshot = require("../engine/snapshot");
const store = require("./store");
const { say } = require("./say");

const TYPE_PAUSE_S = 0.4;   // between the text and Enter: with none, a first line can stay in the input box
const TAIL = 8 * 1024 * 1024;   // bytes of a transcript read from its end
const TYPABLE = new Set(["prompt", "spinner"]);   // never `permission` or `question`: Enter there answers the dialog
const DELETED = "deleted in Discord";   // threads/index.js's note of a deleted thread: nothing is posted to it
const FAILED = "I could not hand your message to the session; it is kept for the next one.";
const line = (file) => `[Desk] message: read ${file}`;
const iso = (ts) => new Date(ts * 1000).toISOString().replace(/\.\d+Z$/, "Z");
const parse = (s) => { try { return JSON.parse(s); } catch (_) { return null; } };

function tail(file) {
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const buf = Buffer.alloc(Math.min(size, TAIL));
    fs.readSync(fd, buf, 0, buf.length, size - buf.length);
    return buf.toString("utf8");
  } catch (_) { return ""; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

// What a `user` row says in the user's own words: its text, without tool results (a Read of the pointer file names it too).
const typedText = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.filter((x) => x && x.type === "text").map((x) => x.text).join("\n") : "");

// How many transcript rows show `text` as taken: a `user` row (typed at the prompt, or queued and then sent), a
// `queue-operation` `enqueue` row (typed mid-turn) or a `queued_command` attachment (absorbed with a tool result).
// A line taken mid-turn has two such rows, so a caller compares counts or asks for more than none.
function taken(file, text) {
  if (!file) return 0;
  const raw = JSON.stringify(text).slice(1, -1);
  let n = 0;
  for (const row of tail(file).split("\n")) {
    if (!row.includes(raw)) continue;
    const r = parse(row);
    if (!r || typeof r !== "object") continue;
    if (r.type === "user") n += r.message && typedText(r.message.content).includes(text) ? 1 : 0;
    else if (r.type === "queue-operation") n += r.operation === "enqueue" && String(r.content || "").includes(text) ? 1 : 0;
    else if (r.type === "attachment") n += r.attachment && r.attachment.type === "queued_command" && String(r.attachment.prompt || "").includes(text) ? 1 : 0;
  }
  return n;
}

// What the transcript says of a typed line: "read" (a `user` row or an absorbed line: the model has it), "queued" (the
// `enqueue` row alone: taken, so never typed again, but not read), or null. Assistant rows after the `enqueue` row
// prove nothing: they are most often the reply the model was already writing when the line came.
function proof(file, text) {
  if (!file) return null;
  const raw = JSON.stringify(text).slice(1, -1);
  let queued = false;
  for (const row of tail(file).split("\n")) {
    if (!row.includes(raw)) continue;
    const r = parse(row);
    if (!r || typeof r !== "object") continue;
    if (r.type === "user" && r.message && typedText(r.message.content).includes(text)) return "read";
    if (r.type === "attachment" && r.attachment && r.attachment.type === "queued_command" && String(r.attachment.prompt || "").includes(text)) return "read";
    if (r.type === "queue-operation" && r.operation === "enqueue" && String(r.content || "").includes(text)) queued = true;
  }
  return queued ? "queued" : null;
}

// The live session of a thread in a snapshot: the row with role `thinker` and that `thread`, never a stored pane id.
// A pane whose close failed twice (park.js) is not it: its thread has moved on.
const thinkersOf = (snap, key, mem) => snap.panes.filter((x) => x.role === "thinker" && x.thread === key && x.state !== "gone" && !mem.unclosable.has(x.pane));
const thinkerOf = (snap, key, mem) => thinkersOf(snap, key, mem)[0] || null;

// The panes as they are now, read past the tick's cache. -> { snap, p: the thread's thinker } or null.
function look(l, key) {
  const { w, t } = l;
  w.tick = `${w.tick}+k${++l.mem.looks}`;
  const snap = snapshot.read(w, panes.seam(w, "clock").now());
  if (!snap || snap.project !== t.project) return null;
  l.mem.last = snap;   // the loop works once per snapshot: this one is not a new tick's
  const p = thinkerOf(snap, key, l.mem);
  return p ? { snap, p } : null;
}

// Is `pane` still the thread's thinker, and does `ok(snap, row)` hold for it right now? Asked before every key.
function sure(l, key, pane, ok) {
  const s = look(l, key);
  return !!s && s.p.pane === pane && ok(s.snap, s.p);
}

// Seconds of engine ticks since the wait `name` of a thread got this `anchor` (what it waits on: a file and its try,
// a park request). Each loop tick adds at most two tick lengths (loop.js: mem.dt), and none under a usage limit; an
// engine start begins every wait again. So a wait ends later than the wall clock says, never earlier.
function waited(l, key, name, anchor) {
  const { waits, n, dt } = l.mem;
  const k = `${key}|${name}`;
  let e = waits.get(k);
  if (!e || e.anchor !== anchor) { e = { anchor, secs: 0, n }; waits.set(k, e); }
  else if (e.n !== n) { e.secs += dt; e.n = n; }
  return e.secs;
}

const mayType = (snap, p) => !snap.limit_hold && TYPABLE.has(p.state);
const enter = (w, pane) => { panes.seam(w, "tmux")(["send-keys", "-t", pane, "Enter"]); };
async function typeLine(w, pane, text) {
  panes.seam(w, "tmux")(["send-keys", "-t", pane, "-l", text]);
  await panes.seam(w, "clock").sleep(TYPE_PAUSE_S);
  enter(w, pane);
}

const filesOf = (m) => (parse(m.files) || []).map((f) => (typeof f === "string" ? { name: path.basename(f), path: f } : { name: f.name || path.basename(String(f.path)), path: String(f.path) }));
const messagesDir = (project, key) => path.join(store.dirOf(project, key), "messages");

function nextFile(l, key) {
  const dir = messagesDir(l.t.project, key);
  let names = [];
  try { names = fs.readdirSync(dir); } catch (_) { /* none yet */ }
  const used = [...names, ...l.t.db.prepare("SELECT DISTINCT file FROM thread_messages WHERE key=? AND file IS NOT NULL").all(key).map((r) => path.basename(r.file))];
  const max = Math.max(0, ...used.map((f) => Number((/^(\d+)\.md$/.exec(f) || [])[1]) || 0));
  return path.join(dir, `${max + 1}.md`);
}

// The batch file. It never names itself: a Read of it must not look like the typed line.
function writeBatch(key, file, rows) {
  const parts = [`# Messages from the user in the thread ${key}`, "",
    "Each is a message the user wrote to you. Act on them in order. A message id you have already handled is a repeat: skip it.", ""];
  for (const m of rows) {
    parts.push(`## message ${m.id}`, `time: ${iso(m.ts)}`, `author: ${m.author}`, ...filesOf(m).map((f) => `file: ${f.path}`), "", String(m.text || ""), "");
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, parts.join("\n"));
}

function logAppend(project, key, m) {
  const dir = store.dirOf(project, key);
  const names = filesOf(m).map((f) => f.name);
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, "log.md"), `## ${iso(m.ts)} user\n${m.text || ""}\n${names.length ? `files: ${names.join(", ")}\n` : ""}\n`);
}

const set = (l, key, step, rows, fields) => {
  if (rows.length) l.t.emit("thread_delivery", { key, step, rows: rows.map((m) => ["thread_messages", { ...m, ...fields }]) });
};
// The rows that have no file yet get this one, and go into the log.
function giveFile(l, key, step, rows, file, fields = {}) {
  const first = rows.filter((m) => !m.file);
  set(l, key, step, rows, { ...fields, file });
  for (const m of first) logAppend(l.t.project, key, m);
}
const waiting = (db, key) => store.undelivered(db, key).filter((m) => m.state !== "failed");

const delivered = (l, key, rows) => set(l, key, "delivered", rows, { state: "delivered" });

// One pass for the thread `th` and its live thinker `p`. `typing: false` only looks for proof (a parking session gets
// no new message; the next one's brief names them). -> { waiting: a typed line was not taken yet, pending: messages
// that are not delivered and not given up, gaveUp: a typed line got no proof in its time on this pass }.
async function tick(l, th, p, snap, now, { typing = true } = {}) {
  const { db, caps } = l.t;
  const key = th.key;
  let gaveUp = false;
  const out = () => ({ waiting: waiting(db, key).some((m) => m.state === "sent" && m.tries > 0), pending: waiting(db, key).length > 0, gaveUp });
  // lines the session took mid-turn: has it read them by now?
  const queued = waiting(db, key).filter((m) => m.state === "queued");
  for (const file of new Set(queued.map((m) => m.file))) {
    if (proof(p.transcript, line(file)) === "read") delivered(l, key, queued.filter((m) => m.file === file));
  }
  const sent = waiting(db, key).filter((m) => m.state === "sent" && m.tries > 0);
  if (sent.length) {
    const batch = sent.filter((m) => m.file === sent[0].file);
    const [{ file, tries }] = batch;
    const got = proof(p.transcript, line(file));
    if (got === "read") delivered(l, key, batch);
    else if (got === "queued") set(l, key, "queued", batch, { state: "queued" });
    else if (waited(l, key, "deliver", `${file}|${tries}`) < caps.t_deliver_s) return out();
    else if (tries >= caps.t_deliver_tries || !typing) {
      set(l, key, "failed", batch, { state: "failed" });
      gaveUp = true;
      if (typing && th.note !== DELETED) say(l.t, key, FAILED);
      return out();
    } else {
      if (!mayType(snap, p) || !sure(l, key, p.pane, mayType)) return out();
      if (tries === 1) enter(l.w, p.pane); else await typeLine(l.w, p.pane, line(file));
      set(l, key, "retry", batch, { tries: tries + 1, sent_at: now });
      waited(l, key, "deliver", `${file}|${tries + 1}`);   // the next wait starts here
      return out();
    }
  }
  const fresh = waiting(db, key).filter((m) => m.state === "new");
  if (!fresh.length || !typing || !mayType(snap, p) || !sure(l, key, p.pane, mayType)) return out();
  // rows that have their file but were never marked sent: the engine died after typing, so the same file again
  const begun = fresh.filter((m) => m.file);
  const batch = begun.length ? begun.filter((m) => m.file === begun[0].file) : fresh;
  const file = begun.length ? begun[0].file : nextFile(l, key);
  if (!begun.length) giveFile(l, key, "file", batch, file);
  writeBatch(key, file, batch);
  const rows = waiting(db, key).filter((m) => m.file === file);
  const got = proof(p.transcript, line(file));
  if (got === "read") { delivered(l, key, rows); return out(); }
  if (got === "queued") { set(l, key, "queued", rows, { state: "queued" }); return out(); }
  await typeLine(l.w, p.pane, line(file));
  set(l, key, "sent", rows, { state: "sent", tries: 1, sent_at: now });
  waited(l, key, "deliver", `${file}|1`);
  return out();
}

// Every message without proof goes into one file for a start brief to name. -> the file, or null with none.
function forBrief(l, key, now) {
  const rows = store.undelivered(l.t.db, key);
  if (!rows.length) return null;
  const file = nextFile(l, key);
  writeBatch(key, file, rows);
  giveFile(l, key, "briefed", rows, file, { state: "sent", tries: 0, sent_at: now });
  return file;
}

// The session's transcript shows its brief: the messages the brief named are delivered. `also` (the thread's move to
// `active`) is written in the same transaction: an engine that dies between the two would leave rows that are `sent`
// by a brief in an active thread, which no pass looks at again.
function briefShown(l, key, also = () => {}) {
  const rows = store.undelivered(l.t.db, key).filter((m) => m.state === "sent" && m.tries === 0);
  l.t.atomic(() => { also(); delivered(l, key, rows); });
}

// A thread that parks keeps what was not handed over for its next session, and the engine stops waiting on it.
function keep(l, key) {
  set(l, key, "kept", waiting(l.t.db, key), { state: "failed" });
}

module.exports = { TYPE_PAUSE_S, FAILED, line, taken, proof, thinkersOf, thinkerOf, sure, waited, typeLine, enter, mayType, tick, forBrief, briefShown, keep, waiting };
