"use strict";
// The thread loop (spec S3 b threads §1, §5, §6): on an engine tick each idea thread moves on.
//
//   opening   Discord has made the thread (its id is known): one thinker is started, with a brief file as its first
//             message. `active` once the session's transcript shows that brief (the mark of that start, not of an
//             earlier one). No id, or no brief, within t_start_s:
//             the op or the start once more, then `parked` with a line saying why.
//   active    its messages are handed over (deliver.js); after t_idle_s with nothing going on it is asked to park.
//   parking   park.js: the summary, then the close; `parked`, or `opening` again when it was asked to reopen.
//   parked    a session still there (the desk parked a thread that was opening) is closed.
//
// The thinker of a thread is the live snapshot row with role `thinker` and that `thread`, never a stored pane id alone:
// a pane id can come back with another agent in it. A thread whose session is in none of two snapshots in a row has
// crashed: one line in the thread, `parked`, its helpers closed. The next reply starts a session from the last
// summary and the log since.
//
// Under a usage limit (`limit_hold`) the loop stands still: nothing is typed, started or closed, and no clock or wait
// runs, so a session stopped by the limit is neither parked as idle nor closed for a summary it cannot write. It says so
// once in the thread of each stopped thinker. The snapshot ends the hold at the limit's reset (board/panes.py). A thinker
// still at its limit screen then gets its pending messages, or `continue` with none; a screen that still shows the limit
// after that holds the loop again for HOLD_S. Only thinker panes are typed into.
//
// tick(l, now): l = { t: the desk's context (db, emit, atomic, effects, caps, project), w: the watchdog's context (the
// snapshot's cache and panes.js's seams), session: the tmux session }. It works on the watchdog's snapshot, once per
// snapshot, and on one read again after any close. What it keeps in memory (l.mem) starts afresh with the engine: the
// idle clock (planner's call 5: it counts ticks, at most two tick lengths each, so sleep adds nothing and a thread
// parks later, never earlier), the start, delivery and summary waits (counted the same way: `mem.n` is the loop's own
// tick number and `mem.dt` its capped length, read by deliver.js `waited`), and which helper windows have their
// `@tc_thread`.
// The caller runs `l.t.effects` after it: every post is an outbox write made there.
const fs = require("node:fs");
const path = require("node:path");
const panes = require("../engine/panes");
const snapshot = require("../engine/snapshot");
const store = require("./store");
const deliver = require("./deliver");
const park = require("./park");
const index = require("./index");
const { say, home } = require("./say");

const MISSES = 2;   // snapshots in a row without the session before it counts as gone
const STARTS = 2;
const HOLD_S = 30 * 60;   // the hold after a line that did not get a thinker past its limit
const CONTINUE = "continue";
const CRASHED = "The session ended unexpectedly; this thread is parked. Reply to reopen it.";
const NO_BRIEF = `no session showed its brief after ${STARTS} starts`;
const hhmm = (ts) => new Date(ts * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const pausedLine = (limit) => `Paused: usage limit until ${limit.source === "fixed" ? "the reset" : hhmm(limit.until)}. I'll pick this up after the reset.`;
const iso = (ts) => new Date(ts * 1000).toISOString().replace(/\.\d+Z$/, "Z");
const one = (e) => String((e && e.message) || e).split("\n")[0];
const mtime = (file) => { try { return fs.statSync(file).mtimeMs / 1000; } catch (_) { return null; } };
const briefFile = (project, key) => path.join(store.dirOf(project, key), "brief.md");
// The line of a brief that a transcript is searched for. It carries its start's number, so the transcript of an
// earlier session of the thread never shows it. The number lives in the brief file alone: the last start's mark is
// the one on disk, whatever the engine remembers.
const briefMark = (project, key, n) => `Brief: ${briefFile(project, key)} (start ${n})`;
function lastStart(project, key) {
  let text;
  try { text = fs.readFileSync(briefFile(project, key), "utf8"); } catch (_) { return null; }
  for (const row of text.split("\n")) {
    const m = /^Brief: .* \(start (\d+)\)$/.exec(row);
    if (m && row === briefMark(project, key, Number(m[1]))) return { n: Number(m[1]), mark: row };
  }
  return null;
}

function memOf(l) {
  return l.mem || (l.mem = { last: null, at: null, stale: false, n: 0, dt: 0, looks: 0, opening: new Map(), idle: new Map(), miss: new Map(), waits: new Map(),
    tagged: new Set(), closed: new Set(), closeFails: new Map(), unclosable: new Set(), parkLine: new Map(),
    rehold: 0, told: new Map(), probe: new Map() });
}

// Has a session worked on this thread? Its summary, a message it read or one it posted says so. The log's being there
// does not: a message is in it from its hand-over on, before any session read it.
function worked(l, key, log, sumAt) {
  if (sumAt !== null || l.t.db.prepare("SELECT 1 FROM thread_messages WHERE key=? AND state='delivered' LIMIT 1").get(key)) return true;
  try { return /^## \S+ thinker$/m.test(fs.readFileSync(log, "utf8")); } catch (_) { return false; }
}

// The first message of a thinker: what the thread is, and for a thread that had a session the paths to go on from.
function writeBrief(l, th, now) {
  const { project } = l.t;
  const dir = store.dirOf(project, th.key);
  const sum = park.summaryFile(project, th.key);
  const log = path.join(dir, "log.md");
  const sumAt = mtime(sum);
  const logAt = mtime(log);   // before forBrief, which writes the waiting messages into it
  const messages = deliver.forBrief(l, th.key, now);
  const last = lastStart(project, th.key);
  const lines = ["[Desk] thread brief", `Thread: ${th.key}`, `Title: ${th.title}`, `Folder: ${dir}`, briefMark(project, th.key, (last ? last.n : 0) + 1), "", "The idea:", String(th.idea || ""), ""];
  if (!worked(l, th.key, log, sumAt)) lines.push("New idea: no session has worked on this thread yet. Start from the idea.");
  else {
    lines.push("This thread had a session before. Go on from these files alone: read no ledger, plan or source to rebuild context.");
    lines.push(sumAt === null ? "- Summary: none was written" : `- Summary: ${sum}`);
    if (logAt !== null) lines.push(sumAt === null ? `- Log: ${log}, all of it` : `- Log: ${log}, the entries from ${iso(sumAt)} on`);
  }
  if (messages) lines.push(`- Messages not handled yet: ${messages}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(briefFile(project, th.key), `${lines.join("\n")}\n`);
  return briefFile(project, th.key);
}

// An `opening` thread that cannot open: `parked`, with one line saying why (in the home channel when Discord has no thread).
function notOpened(l, th, text, atHome) {
  store.move(l.t, th.key, "parked", { pane: null, session_id: null, park_reason: "start", note: "not started" });
  deliver.keep(l, th.key);
  memOf(l).opening.delete(th.key);
  if (atHome) home(l.t, text); else say(l.t, th.key, text);
}

async function opening(l, th, p, snap, now) {
  const { t } = l;
  const mem = memOf(l);
  const cap = t.caps.t_start_s;
  // o.secs: the start clock, in loop ticks like the idle clock (a sleeping Mac starts and closes nothing)
  const o = mem.opening.get(th.key) || { secs: 0, n: mem.n, resent: false, id: false, starts: 0, err: null };
  mem.opening.set(th.key, o);
  if (o.n !== mem.n) { o.secs += mem.dt; o.n = mem.n; }
  if (!th.thread_id) {
    if (o.secs < cap) return;
    if (o.resent) { notOpened(l, th, `The thread "${th.title}" could not be opened in Discord; it is parked.`, true); return; }
    o.resent = true;
    o.secs = 0;
    index.askThread(t, th.key);
    return;
  }
  if (!o.id) { o.id = true; o.secs = 0; }
  if (p) {
    const last = lastStart(t.project, th.key);
    if (last && deliver.taken(p.transcript, last.mark)) {
      deliver.briefShown(l, th.key, () => store.move(t, th.key, "active", { pane: p.pane, session_id: p.session_id || null, note: null, last_activity: now }));
      mem.opening.delete(th.key);
      return;
    }
    if (o.secs < cap) return;
    const end = await park.endSession(l, p, snap, now);
    if (end === "retry") return;
    index.update(t, th.key, { pane: null, session_id: null });
    if (end === "failed") park.unclosed(l, th, p.pane);
  }
  if (o.starts >= STARTS) { notOpened(l, th, `The session did not start (${o.err || NO_BRIEF}); this thread is parked. Reply to try again.`, false); return; }
  if (o.starts > 0 && !p && o.secs < cap) return;   // a start that was refused: the next one in its time
  o.starts += 1;
  o.secs = 0;
  o.err = null;
  const brief = writeBrief(l, th, now);
  try {
    const r = panes.start(l.w, { role: "thinker", window: `idea-${th.key.slice("idea:".length)}`, session: l.session, thread: th.key, brief }, now);
    index.update(t, th.key, { pane: r.pane });
  } catch (e) { o.err = one(e); }
}

// The helpers a gone thinker left: the pane table knows whose they were (the snapshot names no owner once it is gone).
function orphans(l, th, snap) {
  if (!th.pane) return [];
  const mine = new Map(l.t.db.prepare("SELECT pane, name FROM panes WHERE owner=? AND role='teammate' AND closed_at IS NULL").all(th.pane).map((r) => [r.pane, r.name]));
  return snap.panes.filter((x) => x.role === "teammate" && x.state !== "gone" && mine.get(x.pane) === x.name);
}

async function crashed(l, th, snap, now) {
  const { t } = l;
  for (const h of orphans(l, th, snap)) await park.close(l, h.pane, now);
  const deleted = th.note === index.DELETED;
  store.move(t, th.key, "parked", { pane: null, session_id: null, park_reason: "crashed", park_asked: null, park_tries: 0, reopen: 0, note: deleted ? index.DELETED : "crashed" });
  deliver.keep(l, th.key);
  if (!deleted) say(t, th.key, CRASHED);
}

// A parked thread has no session: one that is still there is closed, once (and once more when that close failed).
async function parked(l, th, p, snap, now) {
  const mem = memOf(l);
  for (const m of [mem.opening, mem.idle, mem.miss, mem.parkLine, mem.told, mem.probe]) m.delete(th.key);
  if (p && (!mem.closed.has(p.pane) || mem.closeFails.has(p.pane)) && (await park.endSession(l, p, snap, now)) === "failed") {
    index.update(l.t, th.key, { note: park.CLOSE_FAILED });
    park.unclosed(l, th, p.pane);
  }
  if (th.pane) index.update(l.t, th.key, { pane: null, session_id: null });
  if (th.wants_slot === null) deliver.keep(l, th.key);
}

// The helper windows of a thinker carry its thread key (the cards of a helper's prompts follow it into the thread).
function tagHelpers(l, th, p, snap) {
  const mem = memOf(l);
  for (const h of snap.panes) {
    if (h.role !== "teammate" || h.owner !== p.pane || h.state === "gone" || mem.tagged.has(h.pane)) continue;
    panes.seam(l.w, "tmux")(["set-option", "-w", "-t", h.pane, "@tc_thread", th.key]);
    mem.tagged.add(h.pane);
  }
}

// Idle (§6): at its prompt, no message either way (the user's: last_activity; the thinker's: log.md's time), nothing
// to hand over, no live helper of its own, and no teammate whose starter is not known.
function idleFor(l, th, p, snap, pending, dt) {
  const mem = memOf(l);
  const seen = `${th.last_activity}|${mtime(path.join(store.dirOf(l.t.project, th.key), "log.md"))}`;
  const was = mem.idle.get(th.key);
  const quiet = p.state === "prompt" && !pending
    && !snap.panes.some((x) => x.role === "teammate" && x.state !== "gone" && (!x.owner || x.owner === p.pane));
  const secs = was && was.seen === seen && quiet ? was.secs + dt : 0;
  mem.idle.set(th.key, { seen, secs });
  return secs;
}

// One line in the thread of each thinker stopped at its limit, once per reset time.
function tellPaused(l, keys, snap, now) {
  const mem = memOf(l);
  for (const key of keys) {
    const p = store.get(l.t.db, key).state === "parked" ? null : deliver.thinkerOf(snap, key, mem);
    if (!p || !p.limit || p.limit.until <= now || mem.told.get(key) === p.limit.until) continue;
    mem.told.set(key, p.limit.until);
    say(l.t, key, pausedLine(p.limit));
  }
}

// No hold, and an active thinker still shows its limit line: with messages pending, typing them is what wakes it
// (deliver.js); with none, `continue` is typed, proven and retried as any other line (a `user` row of the transcript).
// A limit screen that is still there t_deliver_s after the line was taken, or a line never taken, starts the hold again
// once the thinker is at its prompt.
async function unstick(l, th, p, snap, now, pending) {
  const { t, w } = l;
  const mem = memOf(l);
  const { key } = th;
  if (!p.limit) { mem.probe.delete(key); return; }
  const atLimit = (s, row) => deliver.mayType(s, row) && row.state === "prompt" && !!row.limit;
  const probe = mem.probe.get(key);
  const holdAgain = () => { mem.rehold = now + HOLD_S; mem.probe.delete(key); };
  if (pending) { mem.probe.set(key, { taken: true, from: mem.n }); return; }
  if (!probe) {
    if (!atLimit(snap, p) || !deliver.sure(l, key, p.pane, atLimit)) return;
    const base = deliver.taken(p.transcript, CONTINUE);
    await deliver.typeLine(w, p.pane, CONTINUE);
    mem.probe.set(key, { base, tries: 1, from: mem.n });
    deliver.waited(l, key, "limit", `${mem.n}|1`);
    return;
  }
  if (!probe.taken && deliver.taken(p.transcript, CONTINUE) > probe.base) { mem.probe.set(key, { taken: true, from: mem.n }); return; }
  const secs = deliver.waited(l, key, "limit", probe.taken ? `${probe.from}|taken` : `${probe.from}|${probe.tries}`);
  if (secs < t.caps.t_deliver_s) return;
  if (probe.taken || probe.tries >= t.caps.t_deliver_tries) { if (p.state === "prompt") holdAgain(); return; }   // working: no hold
  if (!atLimit(snap, p) || !deliver.sure(l, key, p.pane, atLimit)) return;
  if (probe.tries === 1) deliver.enter(w, p.pane); else await deliver.typeLine(w, p.pane, CONTINUE);
  probe.tries += 1;
  deliver.waited(l, key, "limit", `${probe.from}|${probe.tries}`);
}

// The session an `opening` thread waits for, when more than one thinker row carries its key (an earlier session that
// could not be closed is still on its pane): the one that shows the last start's brief, else the pane that start
// gave, else the first.
function openingRow(l, th, snap) {
  const rows = deliver.thinkersOf(snap, th.key, memOf(l));
  if (rows.length < 2) return rows[0] || null;
  const last = lastStart(l.t.project, th.key);
  return (last && rows.find((x) => deliver.taken(x.transcript, last.mark))) || rows.find((x) => x.pane === th.pane) || rows[0];
}

async function step(l, th, snap, now, dt) {
  const { t } = l;
  const mem = memOf(l);
  const p = th.state === "opening" ? openingRow(l, th, snap) : deliver.thinkerOf(snap, th.key, mem);
  if (th.state === "parked") return parked(l, th, p, snap, now);
  if (p) mem.miss.delete(th.key);
  else if (th.state !== "opening" || th.pane) {
    const n = (mem.miss.get(th.key) || 0) + 1;
    mem.miss.set(th.key, n);
    if (n < MISSES) return undefined;
    mem.miss.delete(th.key);
    mem.opening.delete(th.key);
    // a parking session that wrote its summary and ended by itself has parked
    if (th.state === "parking" && park.summaryOk(t.project, th.key, th.state_since)) return park.finish(l, th, null, snap, now, { summary: true });
    return crashed(l, th, snap, now);
  }
  if (th.state === "opening") return opening(l, th, p, snap, now);
  if (th.pane !== p.pane) { index.update(t, th.key, { pane: p.pane, session_id: p.session_id || null }); th = store.get(t.db, th.key); }
  tagHelpers(l, th, p, snap);
  if (th.state === "active") {
    const d = await deliver.tick(l, th, p, snap, now);
    await unstick(l, th, p, snap, now, d.pending);
    if (idleFor(l, th, p, snap, d.pending, dt) < t.caps.t_idle_s || !index.requestPark(t, th.key, "idle")) return undefined;
    mem.idle.delete(th.key);
    return park.tick(l, store.get(t.db, th.key), p, snap, now, d.waiting);
  }
  const d = await deliver.tick(l, th, p, snap, now, { typing: false });
  // a message that was typed and never taken must not be lost with the session: the next one gets it
  if (d.gaveUp && th.note !== index.DELETED) index.update(t, th.key, { reopen: 1 });
  return park.tick(l, store.get(t.db, th.key), p, snap, now, d.waiting);
}

async function tick(l, now) {
  const { t, w } = l;
  const keys = store.list(t.db).map((r) => r.key).filter((k) => store.KEY_RE.test(k));
  if (!keys.length) return;
  const mem = memOf(l);
  let snap = snapshot.read(w, now);
  if (!snap || snap.project !== t.project || snap === mem.last) return;
  const dt = mem.at === null ? 0 : Math.max(0, Math.min(now - mem.at, 2 * t.caps.tick_s));
  mem.last = snap;
  mem.at = now;
  mem.stale = false;
  if (!snap.panes.some((x) => x.role === "thinker" && x.limit)) mem.rehold = 0;
  if (snap.limit_hold || now < mem.rehold) {   // nothing moves, and this tick's time is in no clock
    mem.probe.clear();
    tellPaused(l, keys, snap, now);
    return;
  }
  mem.n += 1;
  mem.dt = dt;
  let reads = 0;
  for (const key of keys) {
    if (mem.stale) {
      // a close took time and changed the panes: the rest of this tick works on a snapshot read again
      mem.stale = false;
      w.tick = `${w.tick}+t${++reads}`;
      snap = snapshot.read(w, panes.seam(w, "clock").now());
      if (!snap || snap.project !== t.project) break;
      mem.last = snap;
    }
    try { await step(l, store.get(t.db, key), snap, now, dt); } catch (e) { process.stderr.write(`threads: ${key}: ${one(e)}\n`); }
  }
  index.grantSlots(t);   // a thread parked here frees its slot for the one that has waited longest
}

module.exports = { tick, CRASHED };
