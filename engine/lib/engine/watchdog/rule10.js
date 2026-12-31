"use strict";
// Watchdog rule 10: in queue mode, or with an idea thread active, the keep-awake hold (the snapshot's awake_live) is
// re-taken when it has dropped. A stretch is a run of ticks with the hold dropped and work pending. Its timer's stage:
// 0 the first tick (grace), 1 the re-take sent, 2 the one retry of a failed re-take sent. Nothing more until the stretch
// ends. When the last active thread parks and the queue is finished, the hold is released once: the timer
// ("awake", "threads") says a thread has been active. A queue still unfinished then releases it at its own end. The
// timer's stage 1 is the release sent: it stays one more tick, so a failed release is retried once.
// Thinkers: covered as threads: an opening, active or parking thread keeps the Mac awake.
const queue = require("../queue");
const threads = require("../../threads/store");
const { lastFiring } = require("./index");

const N = 10;
const SUBJECT = "awake";
const COND = "dropped";
const THREADS = "threads";

// With no thread active: the release to send on this tick, if any.
function releaseDue(mem, queued, now, ctx) {
  const timer = mem.get(SUBJECT, THREADS);
  if (!timer) return null;
  const sent = timer.stage === 1;
  const f = sent ? lastFiring(ctx.db, N, SUBJECT) : null;
  if (queued || (sent && !(f && f.ok === false))) { mem.drop(SUBJECT, THREADS); return null; }
  if (sent) mem.drop(SUBJECT, THREADS);
  else mem.set(SUBJECT, THREADS, { since: now, stage: 1 });
  return { subject: SUBJECT, cond: THREADS, kind: "awake", off: true, text: "the last idea thread parked and the queue is finished: release" };
}

function check(snap, mem, now, caps, ctx) {
  const talking = threads.active(ctx.db).length > 0;
  const queued = queue.unfinished(ctx.db).length > 0;
  if (talking) mem.set(SUBJECT, THREADS, { since: now });
  else {
    const release = releaseDue(mem, queued, now, ctx);
    if (release) { mem.drop(SUBJECT, COND); return [release]; }
  }
  if (snap.awake_live !== false || !(talking || queued)) { mem.drop(SUBJECT, COND); return []; }
  const timer = mem.get(SUBJECT, COND);
  if (!timer) { mem.set(SUBJECT, COND, { since: now }); return []; }
  if (timer.stage >= 2) return [];
  if (timer.stage === 1) {
    const f = lastFiring(ctx.db, N, SUBJECT);
    if (!f || f.ok !== false) return [];
  }
  mem.set(SUBJECT, COND, { since: timer.since, stage: timer.stage + 1 });
  return [{ subject: SUBJECT, cond: COND, kind: "awake", text: `the keep-awake hold dropped while ${queued ? "the queue runs" : "an idea thread is active"}: re-take` }];
}

module.exports = { n: N, check };
