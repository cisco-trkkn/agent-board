"use strict";
// Watchdog rule 10: in queue mode the keep-awake hold (the snapshot's awake_live) is re-taken when it has dropped. A
// stretch is a run of ticks with the hold dropped and the queue unfinished. Its timer's stage: 0 the first tick (grace),
// 1 the re-take sent, 2 the one retry of a failed re-take sent. Nothing more until the stretch ends.
const queue = require("../queue");
const { lastFiring } = require("./index");

const N = 10;
const SUBJECT = "awake";
const COND = "dropped";

function check(snap, mem, now, caps, ctx) {
  if (snap.awake_live !== false || !queue.unfinished(ctx.db).length) { mem.drop(SUBJECT, COND); return []; }
  const timer = mem.get(SUBJECT, COND);
  if (!timer) { mem.set(SUBJECT, COND, { since: now }); return []; }
  if (timer.stage >= 2) return [];
  if (timer.stage === 1) {
    const f = lastFiring(ctx.db, N, SUBJECT);
    if (!f || f.ok !== false) return [];
  }
  mem.set(SUBJECT, COND, { since: timer.since, stage: timer.stage + 1 });
  return [{ subject: SUBJECT, cond: COND, kind: "awake", text: "the keep-awake hold dropped while the queue runs: re-take" }];
}

module.exports = { n: N, check };
