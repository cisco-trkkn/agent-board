"use strict";
// A thread parks (spec S3 b threads §6): its thinker is asked for a summary with one typed line, at its prompt, asked
// once more after t_summary_s, and closed after another t_summary_s whether or not the summary came. A summary counts
// when summary.md is newer than the request (the start of `parking`; for a refresh, the session's own start) and has
// the line `Thread: <key>`. The close is panes.close, of the thinker's helpers first and then of the thinker.
// A thread with `reopen` set (a message came while it parked, or a refresh) goes on to `opening` and keeps its slot.
// Nothing is posted to a thread deleted in Discord.
// The waits count engine ticks (deliver.js `waited`), so sleep adds nothing to them, and the pane is read again before
// the park line or its Enter is typed (deliver.js `sure`). A close that fails is tried once more on the next tick;
// after the second failure the thread moves on, the home channel is told, and that pane is never taken for the
// thread's session again.
const fs = require("node:fs");
const path = require("node:path");
const panes = require("../engine/panes");
const pt = require("../engine/panetable");
const snapshot = require("../engine/snapshot");
const store = require("./store");
const deliver = require("./deliver");
const { say, home } = require("./say");
const index = require("./index");

const MISSING = "parked; the summary is missing, so the next session starts from the one before and the log. Reply to reopen.";
const FRESH = "Fresh session, same thread.";
const CLOSE_FAILED = "close failed";   // the thread's note
const CLOSE_TRIES = 2;
const atPromptNow = (snap, p) => !snap.limit_hold && p.state === "prompt";
const summaryFile = (project, key) => path.join(store.dirOf(project, key), "summary.md");
const line = (project, key) => `[Desk] park: write your summary to ${summaryFile(project, key)} now, with the line "Thread: ${key}", then end your turn`;

function summaryOk(project, key, since) {
  const file = summaryFile(project, key);
  try {
    if (fs.statSync(file).mtimeMs / 1000 < since) return false;
    return fs.readFileSync(file, "utf8").split("\n").some((l) => l.trim().replace(/\s+/g, " ") === `Thread: ${key}`);
  } catch (_) { return false; }
}

// What the summary has to be newer than.
function requestedAt(l, th) {
  if (th.park_reason !== "refresh") return th.state_since;
  const tab = th.pane ? pt.getPane(l.t.db, th.pane) : null;
  return tab && tab.started_at ? tab.started_at : th.state_since;
}

// The verified close of one pane. After it the snapshot no longer says what the panes are: the loop reads it again.
// Before it too: panes.close types no `/exit` into a pane that shows a dialog, and it knows that from the snapshot of
// its tick, which can be a close or two old by now. The new tick key makes it read the panes as they are.
// What it read (once more before a second `/exit`) stays in the snapshot's cache, and it still shows the closed
// session: it is stored as the one the loop has worked on, or an engine tick between two watchdog ticks would run the
// loop on it and take the closed session for the thread's next one.
async function close(l, pane, now) {
  l.mem.closed.add(pane);
  l.mem.stale = true;
  l.w.tick = `${l.w.tick}+c${++l.mem.looks}`;
  let r;
  try { r = await panes.close(l.w, pane, now); } catch (e) { r = { outcome: "failed", verified: false, error: String((e && e.message) || e).split("\n")[0] }; }
  const seen = snapshot.read(l.w, now);   // the cache's: panes.close has read under this key
  if (seen) l.mem.last = seen;
  return r;
}

// The session of a thread ends: its live helpers first (rows whose `owner` is its pane), then the thinker.
async function closeSession(l, p, snap, now) {
  for (const h of snap.panes.filter((x) => x.role === "teammate" && x.owner === p.pane && x.state !== "gone")) await close(l, h.pane, now);
  return close(l, p.pane, now);
}

// closeSession, with its result looked at. -> "closed"; "retry" (it failed: the caller does nothing more on this tick
// and comes back on the next); or "failed" (it failed again: the pane is given up, see `unclosed`).
async function endSession(l, p, snap, now) {
  const { closeFails, unclosable } = l.mem;
  const r = await closeSession(l, p, snap, now);
  if (r.verified) { closeFails.delete(p.pane); return "closed"; }
  const n = (closeFails.get(p.pane) || 0) + 1;
  if (n < CLOSE_TRIES) { closeFails.set(p.pane, n); return "retry"; }
  closeFails.delete(p.pane);
  unclosable.add(p.pane);
  return "failed";
}

// The one line about a session that could not be closed: only the user can end it now.
function unclosed(l, th, pane) {
  home(l.t, `The session of the thread "${th.title}" could not be closed (pane ${pane}); close its window by hand.`);
}

// The end of a park: the session is closed (p: its live row, or null when it is gone already) and the thread is
// `parked`, or `opening` again when it was asked to reopen.
async function finish(l, th, p, snap, now, { summary }) {
  const { t } = l;
  const end = p ? await endSession(l, p, snap, now) : "closed";
  if (end === "retry") return;
  const stuck = end === "failed";
  const cur = store.get(t.db, th.key);
  const deleted = cur.note === index.DELETED;
  const fields = { pane: null, session_id: null, park_asked: null, park_tries: 0, reopen: 0,
    summary: summary ? summaryFile(t.project, th.key) : cur.summary, note: deleted ? index.DELETED : stuck ? CLOSE_FAILED : summary ? null : "no summary" };
  l.mem.parkLine.delete(th.key);
  if (cur.reopen && !deleted) {
    store.move(t, th.key, "opening", fields);
    if (cur.park_reason === "refresh") say(t, th.key, FRESH);
  } else {
    store.move(t, th.key, "parked", fields);
    deliver.keep(l, th.key);
    if (!deleted && cur.park_reason === "queued") { // the thread's spec entered the queue (Task 16)
      say(t, th.key, index.queuedLine(t.db, cur.spec));
      if (!summary) say(t, th.key, MISSING);
    } else if (!deleted) say(t, th.key, summary ? index.PARKED : MISSING);
  }
  if (stuck) unclosed(l, cur, p.pane);
}

async function ask(l, th, p, now, n) {
  const text = line(l.t.project, th.key);
  const count = deliver.taken(p.transcript, text);
  await deliver.typeLine(l.w, p.pane, text);
  index.update(l.t, th.key, { park_asked: now, park_tries: n });
  deliver.waited(l, th.key, "park", `${n}|${now}`);   // the wait for the summary starts here
  l.mem.parkLine.set(th.key, { pane: p.pane, count, retried: false });
}

// One pass for a `parking` thread and its live thinker `p`. `waiting`: a typed message line has no proof yet, and no
// new line is typed before it has. The loop does not come here under a usage limit: no wait runs, nothing is typed.
async function tick(l, th, p, snap, now, waiting) {
  const { t } = l;
  const cap = t.caps.t_summary_s;
  if (summaryOk(t.project, th.key, requestedAt(l, th))) return finish(l, th, p, snap, now, { summary: true });
  const atPrompt = atPromptNow(snap, p) && !waiting;
  const sure = () => deliver.sure(l, th.key, p.pane, atPromptNow);
  if (!th.park_tries) {
    const unasked = deliver.waited(l, th.key, "park", `0|${th.state_since}`);
    if (atPrompt) return sure() ? ask(l, th, p, now, 1) : undefined;
    // never at its prompt (a dialog nobody answers, a turn that does not end): it is closed all the same
    if (unasked >= 2 * cap) return finish(l, th, p, snap, now, { summary: false });
    return undefined;
  }
  // the line was typed and no row shows it: it may sit in the input box, and Enter alone sends it
  const typed = l.mem.parkLine.get(th.key);
  if (typed && !typed.retried && typed.pane === p.pane && atPrompt && deliver.taken(p.transcript, line(t.project, th.key)) <= typed.count && sure()) {
    typed.retried = true;
    deliver.enter(l.w, p.pane);
  }
  if (deliver.waited(l, th.key, "park", `${th.park_tries}|${th.park_asked}`) < cap) return undefined;
  if (th.park_tries >= 2) return finish(l, th, p, snap, now, { summary: false });
  if (atPrompt) return sure() ? ask(l, th, p, now, 2) : undefined;
  index.update(t, th.key, { park_asked: now, park_tries: 2 });   // at work, perhaps on the summary: the second wait runs without a second line
  deliver.waited(l, th.key, "park", `2|${now}`);
  return undefined;
}

module.exports = { MISSING, FRESH, CLOSE_FAILED, line, summaryFile, summaryOk, close, closeSession, endSession, unclosed, finish, tick };
