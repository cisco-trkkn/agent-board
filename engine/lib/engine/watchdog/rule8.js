"use strict";
// Watchdog rule 8: a running spec with no progress for r8_progress_s. The user is asked once (status, drop, leave).
// Progress is the spec's newest event that is not the watchdog's own. A stretch starts at that event and is kept as
// the timer's data (its seq): newer progress, or a spec no longer running, clears the timer and its question. The
// question is returned on every tick until a wait covers it, because waits.ask makes none while the spec is parked.
// Under a usage limit (the snapshot's hold, or a usage_limit event whose reset is ahead) nothing is asked or cleared,
// nor while the engine is paused; a stretch starts no earlier than the last `engine_resumed`.
// Thinkers: not covered (it looks at specs, not panes).
const pause = require("../pause");
const waits = require("./waits");

const N = 8;
const COND = "no_progress";

function check(snap, mem, now, caps, ctx) {
  const { db } = ctx;
  if (snap.limit_hold || db.prepare("SELECT 1 FROM events WHERE kind='usage_limit' AND json_extract(detail, '$.until') > ? LIMIT 1").get(now)) return [];
  if (pause.active(db, now).some((p) => p.kind !== "usage_limit")) return [];
  const resumed = db.prepare("SELECT max(ts) AS ts FROM events WHERE kind='engine_resumed'").get().ts;
  const newest = db.prepare("SELECT seq, ts FROM events WHERE spec=? AND kind NOT IN ('watchdog','watch_ask','watch_answer') ORDER BY seq DESC LIMIT 1");
  const holding = new Set();
  const actions = [];
  for (const { id } of db.prepare("SELECT id FROM specs WHERE state='running' ORDER BY position, created_at").all()) {
    const last = newest.get(id);
    if (!last) continue;
    const since = resumed === null ? last.ts : Math.max(last.ts, resumed);
    if (now - since < caps.r8_progress_s) continue;
    const subject = `spec:${id}`;
    holding.add(subject);
    const timer = mem.get(subject, COND);
    // newer progress that is already old: the last stretch's question goes now, this one's is asked on the next tick
    if (timer && timer.data !== String(last.seq)) mem.clear(subject, COND);
    mem.set(subject, COND, { since, data: String(last.seq) });
    if (!waits.covering(db, N, subject, COND)) {
      actions.push({ subject, cond: COND, kind: "ask", spec: id, text: `${id} has had no progress for ${Math.floor((now - since) / 60)} min`, options: ["status", "drop", "leave"] });
    }
  }
  const asked = db.prepare("SELECT subject FROM watch_waits WHERE rule=? AND cond=? AND cleared_at IS NULL").all(N, COND);
  for (const subject of new Set([...mem.list().map((m) => m.subject), ...asked.map((w) => w.subject)])) {
    if (!holding.has(subject)) mem.clear(subject, COND);
  }
  return actions;
}

module.exports = { n: N, check };
