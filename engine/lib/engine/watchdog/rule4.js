"use strict";
// Watchdog rule 4: a run past its cap that does nothing. A candidate run of the snapshot (one with a run record, or a
// teammate pane's own) whose CPU time has not risen and whose PID set is the same on r4_flat_samples snapshots spanning
// r4_flat_s gets SIGTERM, and SIGKILL r4_kill_grace_s later for what is left of it. Its caller is told once: the agent
// in its pane, or the lead. A thinker takes the lead's place for its own runs and its helpers'. Every role's runs, and
// under a usage-limit hold too: a hung run costs nothing to end.
// The subject is the run's id. The timer's data { pids, cpu_s, n, first_at, cmd } is the current stretch; its stage:
// 0 sampling, 1 TERM sent (`since` is when), 2 KILL done with.
// Thinkers: covered: a hung run started from a thinker's pane, or its helper's, goes to that thinker or names it.
const pt = require("../panetable");
const { redact } = require("../redact");

const N = 4;
const COND = "overdue";
const CMD_CUT = 80;

const dataOf = (timer) => { try { return JSON.parse(timer.data) || {}; } catch (_) { return {}; } };
const setKey = (pids) => [...pids].sort((a, b) => a - b).join(",");

// The line that tells the run's caller: typed to its agent when it has a pane, else to the lead. A thinker's own run is
// its to decide about; its helper reports to it, and a run of the helper's in the shared window is told to it.
function tell(run, cmd, snap, ctx) {
  const what = `[Engine] killed ${cmd} after ${Math.floor(run.elapsed_s / 60)} min (cap ${Math.floor(run.cap_s / 60)} min) in ${run.window}`;
  const to = run.tell || {};
  const live = (pane) => (pane ? snap.panes.find((p) => p.pane === pane && p.state !== "gone") : undefined);
  const caller = live(to.pane);
  const starter = caller && caller.role === "thinker" ? caller : live(caller && caller.owner);
  const thinker = starter && starter.role === "thinker" ? starter : null;
  if (to.to === "agent" && to.pane && caller !== thinker) return { kind: "type", target: to.pane, text: `${what}: report to ${thinker ? "your thinker" : "the lead"}` };
  if (thinker) return { kind: "type", target: thinker.pane, text: `${what}, no progress: check its log.` };
  const known = pt.getPane(ctx.db, run.pane);
  return { kind: "tell_lead", ...(known && known.owner ? { target: known.owner } : {}), text: `${what}, no progress: check its log.` };
}

function check(snap, mem, now, caps, ctx) {
  const holding = new Set();
  const actions = [];
  for (const run of snap.runs || []) {
    if (run.candidate !== true) continue;
    const full = redact(run.cmd);
    const cmd = full.slice(0, CMD_CUT);
    const base = { subject: run.id, cond: COND };
    let timer = mem.get(run.id, COND);
    const data = timer ? dataOf(timer) : {};
    if (timer && data.cmd !== full) timer = null;   // the id was reused by another command

    if (timer && timer.stage >= 1) {
      holding.add(run.id);
      if (timer.stage === 1 && now - timer.since >= caps.r4_kill_grace_s) {
        const left = run.pids.filter((p) => data.pids.includes(p));
        if (left.length) actions.push({ ...base, kind: "kill", target: left, signal: "SIGKILL", text: `SIGKILL, still there after SIGTERM: ${cmd} in ${run.window}` });
        mem.set(run.id, COND, { since: now, stage: 2, data: timer.data });
      }
      continue;
    }

    if (!(run.elapsed_s > run.cap_s)) continue;
    holding.add(run.id);
    const same = timer !== null && setKey(run.pids) === setKey(data.pids) && !(run.cpu_s > data.cpu_s);
    const next = same ? { ...data, n: data.n + 1 } : { pids: run.pids, cpu_s: run.cpu_s, n: 1, first_at: now, cmd: full };
    const due = next.n >= caps.r4_flat_samples && now - next.first_at >= caps.r4_flat_s;
    if (due) {
      actions.push({ ...base, kind: "kill", target: run.pids, signal: "SIGTERM", text: `SIGTERM, past its cap with no progress: ${cmd} in ${run.window}`,
        log: { window: run.window, bg_window: run.bg_window, cmd: run.cmd, cap_s: run.cap_s, elapsed_s: run.elapsed_s } });
      actions.push({ ...base, ...tell(run, cmd, snap, ctx) });
    }
    mem.set(run.id, COND, { since: due || !same ? now : timer.since, stage: due ? 1 : 0, data: JSON.stringify(next) });
  }
  // gone, no longer a candidate, or under its cap again (a new process under an old id)
  for (const t of mem.list()) if (!holding.has(t.subject)) mem.drop(t.subject, t.cond);
  return actions;
}

module.exports = { n: N, check };
