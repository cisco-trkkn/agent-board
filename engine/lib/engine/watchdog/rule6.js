"use strict";
// Watchdog rule 6: a lead, worker or teammate with no transcript file r6_transcript_s after its start (the pane table's
// started_at). It is restarted once (a teammate: panes.restart types its lead the swap line). With still no transcript
// r6_transcript_s later, or when that restart failed, the user is asked.
// A stretch is one start in one pane, kept as the timer's data.since. The timer's `since` is when its stage was reached:
// stage 0 seen, 1 restarted, 2 asked. A restart is not a new stretch: its timer follows the agent to the new pane id (or
// to the new start, for a lead respawned in place) at stage 1.
const pt = require("../panetable");
const { lastFiring } = require("./index");

const N = 6;
const COND = "no_transcript";
const ROLES = new Set(["lead", "worker", "teammate"]);

const dataOf = (timer) => { try { return JSON.parse(timer.data) || {}; } catch (_) { return {}; } };

function check(snap, mem, now, caps, ctx) {
  const rows = new Map(snap.panes.map((p) => [p.pane, p]));
  const startOf = (pane) => { const known = pt.getPane(ctx.db, pane); return known ? known.started_at : null; };

  // a restart that gave the agent a new pane id: its timer moves there
  for (const m of mem.list()) {
    if (m.stage !== 1 || dataOf(m).carried) continue;
    const f = lastFiring(ctx.db, N, m.subject);
    if (!f || f.action !== "restart" || !f.new_pane || f.new_pane === m.subject || !rows.has(f.new_pane)) continue;
    mem.set(f.new_pane, COND, { since: m.since, stage: 1, data: JSON.stringify({ since: startOf(f.new_pane), carried: true }) });
    mem.drop(m.subject, COND);
  }

  const holding = new Set();
  const actions = [];
  for (const row of snap.panes) {
    const started = startOf(row.pane);
    if (!ROLES.has(row.role) || row.transcript_exists !== false || started === null) continue;
    let timer = mem.get(row.pane, COND);
    let data = timer ? dataOf(timer) : null;
    // a restart that failed can leave its pane `gone`: that one is still asked about
    const f = timer && timer.stage === 1 ? lastFiring(ctx.db, N, row.pane) : null;
    const failed = Boolean(data && data.failed) || Boolean(f && f.action === "restart" && !f.ok);
    if (row.state === "gone" && !failed) continue;
    holding.add(row.pane);

    if (timer && data.since !== started) {
      if (timer.stage === 1 && !data.carried && f && f.new_pane === row.pane) {
        data = { since: started, carried: true };   // respawned in place by our restart
        mem.set(row.pane, COND, { since: timer.since, stage: 1, data: JSON.stringify(data) });
      } else {
        mem.clear(row.pane, COND);
        timer = null;
      }
    }
    const stage = timer ? timer.stage : 0;
    const at = (n, extra = {}) => mem.set(row.pane, COND, { since: now, stage: n, data: JSON.stringify({ since: started, ...extra }) });
    const mins = Math.floor((now - started) / 60);
    const base = { subject: row.pane, cond: COND, target: row.pane };
    if (stage === 0 && now - started >= caps.r6_transcript_s) {
      actions.push({ ...base, kind: "restart", reason: "rule 6", text: `${row.name} (${row.pane}) has no transcript ${mins} min after its start: restart` });
      at(1);
    } else if (stage === 1 && (failed || now - Math.max(started, timer.since) >= caps.r6_transcript_s)) {
      const why = failed ? "and its restart failed" : "after one restart";
      actions.push({ ...base, kind: "ask", text: `${row.name} (${row.pane}) still has no transcript ${why}`, options: ["restart", "close", "leave"] });
      at(2, failed ? { failed: true } : {});
    } else if (!timer) at(0);
  }
  // the transcript is there, or the pane is gone: its next agent starts afresh
  const asked = ctx.db.prepare("SELECT subject FROM watch_waits WHERE rule=? AND cond=? AND cleared_at IS NULL").all(N, COND);
  for (const subject of new Set([...mem.list().map((m) => m.subject), ...asked.map((w) => w.subject)])) {
    if (!holding.has(subject)) mem.clear(subject, COND);
  }
  return actions;
}

module.exports = { n: N, check };
