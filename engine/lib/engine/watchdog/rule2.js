"use strict";
// Watchdog rule 2: a teammate whose task is in progress, at its prompt for r2_teammate_s or gone. Its lead (the pane
// table's owner) is told once per stretch; a gone teammate at once.
// A stretch is one stay in a state (the snapshot row's `since`, kept as the timer's data.since). Cond is `idle` or `gone`.
// Thinkers: the thinker itself is not covered; its helpers are, and the line goes to it (their owner).
const pt = require("../panetable");

const N = 2;

// The condition a row is in, or null.
function condOf(row, now, caps) {
  if (row.role !== "teammate" || !row.task_in_progress) return null;
  if (row.state === "gone") return "gone";
  return row.state === "prompt" && now - row.since >= caps.r2_teammate_s ? "idle" : null;
}

const stretchOf = (timer) => { try { return JSON.parse(timer.data).since; } catch (_) { return undefined; } };

function check(snap, mem, now, caps, ctx) {
  const holding = new Set();
  const actions = [];
  for (const row of snap.panes) {
    const cond = condOf(row, now, caps);
    if (!cond) continue;
    holding.add(`${row.pane}\0${cond}`);
    const timer = mem.get(row.pane, cond);
    if (timer && stretchOf(timer) === row.since) continue;
    const known = pt.getPane(ctx.db, row.pane);
    const text = cond === "gone" ? `[Engine] teammate ${row.name} is gone with its task in progress`
      : `[Engine] teammate ${row.name} idle ${Math.floor((now - row.since) / 60)} min with its task in progress; last report: ${row.last_report || "none"}`;
    actions.push({ subject: row.pane, cond, kind: "tell_lead", ...(known && known.owner ? { target: known.owner } : {}), text });
    mem.set(row.pane, cond, { since: now, stage: 1, data: JSON.stringify({ since: row.since }) });
  }
  // the condition is over, or the pane is gone from the snapshot
  for (const m of mem.list()) if (!holding.has(`${m.subject}\0${m.cond}`)) mem.clear(m.subject, m.cond);
  return actions;
}

module.exports = { n: N, check };
