"use strict";
// Watchdog rule 1: a lead, worker or teammate idle at its prompt with work pending and no live teammates. One nudge
// once it has been idle r1_idle_s; one question to the user when it is still idle r1_ask_s after the nudge.
// A stretch is one stay at the prompt (the snapshot row's `since`, kept as the timer's data.since). The timer's `since`
// is when its stage was reached: stage 0 seen, 1 nudged, 2 asked.
// A paused engine (manual, timed or usage threshold) leaves the lead alone: it has nothing to go on with.
// Only cond `idle` is touched: rule 1's `swap-dialog` question is the context swap's (swap.js).
// Thinkers: not covered (an idle thinker waits for its user; the thread loop parks it). A thinker's helper is a teammate.
const pause = require("../pause");
const queue = require("../queue");

const N = 1;
const COND = "idle";
const ROLES = new Set(["lead", "worker", "teammate"]);

// What the pane has left to do, or null. `turn`: the lead-run spec whose turn is open. `plan`: the spec that waits for
// the lead's plan (`planning`, with none handed over yet). `queued`: the engine's queue is not finished. Then a lead's
// pending tasks wait for it, and only one in progress is work for now. A `planning` spec is such a queue: `plan` goes first.
function work(row, turn, plan, queued) {
  if (row.role === "lead" && turn) return `unclaimed your turn for ${turn}`;
  if (row.role === "lead" && plan) return `unwritten plan for ${plan}`;
  if (row.role === "lead" && queued) return row.in_progress_tasks > 0 ? `${row.in_progress_tasks} of ${row.open_tasks} open tasks in progress` : null;
  return row.open_tasks > 0 ? `${row.open_tasks} open tasks` : null;
}

const stretchOf = (timer) => { try { return JSON.parse(timer.data).since; } catch (_) { return undefined; } };

function check(snap, mem, now, caps, ctx) {
  const turn = ctx.db.prepare("SELECT id FROM specs WHERE runner='lead' AND state='running' ORDER BY position, id LIMIT 1").get();
  const plan = ctx.db.prepare("SELECT id FROM specs WHERE state='planning' AND plan IS NULL ORDER BY position, id LIMIT 1").get();
  // the questions not cleared yet: one can outlive its timer (a usage-limit hold drops the timers)
  const asked = new Map(ctx.db.prepare("SELECT subject, created_at FROM watch_waits WHERE rule=? AND cond=? AND cleared_at IS NULL ORDER BY created_at")
    .all(N, COND).map((w) => [w.subject, w.created_at]));
  const queued = queue.unfinished(ctx.db).length > 0;
  const paused = pause.active(ctx.db, now).some((p) => p.kind !== "usage_limit");
  const idle = new Set();
  const actions = [];
  for (const row of snap.panes) {
    if (!ROLES.has(row.role) || row.state !== "prompt" || (row.teammates || []).length) continue;
    if (paused && row.role === "lead") continue;
    const what = work(row, turn && turn.id, plan && plan.id, queued);
    if (!what) continue;
    idle.add(row.pane);
    let timer = mem.get(row.pane, COND);
    if (timer ? stretchOf(timer) !== row.since : asked.get(row.pane) < row.since) {
      mem.clear(row.pane, COND);
      timer = null;
    }
    const stage = timer ? timer.stage : 0;
    const at = (n) => mem.set(row.pane, COND, { since: now, stage: n, data: JSON.stringify({ since: row.since }) });
    const mins = Math.floor((now - row.since) / 60);
    const base = { subject: row.pane, cond: COND, target: row.pane };
    if (stage === 0 && now - row.since >= caps.r1_idle_s) {
      actions.push({ ...base, kind: "type", text: `[Engine] idle ${mins} min with work pending: ${what}` });
      at(1);
    } else if (stage === 1 && now - timer.since >= caps.r1_ask_s) {
      actions.push({ ...base, kind: "ask", text: `${row.name} (${row.pane}) idle ${mins} min with work pending: ${what}`, options: ["nudge", "close", "leave"] });
      at(2);
    } else if (!timer) at(0);
  }
  // the condition is over, or the pane is gone: its next agent is asked about afresh
  const known = new Set([...mem.list().filter((m) => m.cond === COND).map((m) => m.subject), ...asked.keys()]);
  for (const pane of known) if (!idle.has(pane)) mem.clear(pane, COND);
  return actions;
}

module.exports = { n: N, check };
