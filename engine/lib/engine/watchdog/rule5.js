"use strict";
// Watchdog rule 5: a pane still there r5_close_s after its close (the pane table's closed_at), or after its engine job
// ended. It gets one verified close (panes.close: retry, then kill by PID). A teammate with its task in progress is
// replaced by its lead, who is told. Every role, and under a usage-limit hold too.
// The timer's stage 1 is the stretch's one close; it stays until the pane goes or is started anew. That close writes a
// new closed_at, which is therefore not a new stretch.
// Thinkers: covered: a thinker's pane still there after its close is closed.
const pt = require("../panetable");

const N = 5;
const COND = "unclosed";

// When the job that last held this pane ended, or null: a job still running there holds it, and a finished job of
// another window is not this pane's (tmux reuses pane ids after a server restart).
function jobEnd(db, row) {
  if (db.prepare("SELECT 1 FROM jobs WHERE pane=? AND state='running'").get(row.pane)) return null;
  const job = db.prepare("SELECT window, ended_at FROM jobs WHERE pane=? AND ended_at IS NOT NULL AND state!='running' ORDER BY ended_at DESC LIMIT 1").get(row.pane);
  return job && (!job.window || job.window === row.window) ? job.ended_at : null;
}

function check(snap, mem, now, caps, ctx) {
  const holding = new Set();
  const actions = [];
  for (const row of snap.panes) {
    if (row.state === "gone") continue;
    const known = pt.getPane(ctx.db, row.pane);
    const ends = [known ? known.closed_at : null, jobEnd(ctx.db, row)].filter((t) => t !== null);
    if (!ends.length) continue;
    holding.add(row.pane);
    const since = Math.min(...ends);
    if (mem.get(row.pane, COND) || now - since < caps.r5_close_s) continue;
    if (row.role === "teammate" && row.task_in_progress) {
      actions.push({ subject: row.pane, cond: COND, kind: "tell_lead", ...(known && known.owner ? { target: known.owner } : {}), text: `[Engine] swap teammate ${row.name} (rule 5)` });
    }
    actions.push({ subject: row.pane, cond: COND, kind: "close", target: row.pane });
    mem.set(row.pane, COND, { since, stage: 1 });
  }
  for (const m of mem.list()) if (!holding.has(m.subject)) mem.drop(m.subject, m.cond);
  return actions;
}

module.exports = { n: N, check };
