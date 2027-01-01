"use strict";
// Watchdog rule 6: a lead, worker or teammate with no transcript file r6_transcript_s after its start (the pane table's
// started_at). It is restarted once (a teammate: panes.restart types its lead the swap line). With still no transcript
// r6_transcript_s later, or when that restart failed, the user is asked.
// A stretch is one start in one pane, kept as the timer's data.since. The timer's `since` is when its stage was reached:
// stage 0 seen, 1 restarted, 2 asking: the question is returned on every tick until a wait covers it, because waits.ask
// makes none while the agent's spec is parked. A restart is not a new stretch: its timer follows the agent to the new pane id (or
// to the new start, for a lead respawned in place) at stage 1, and is kept while no snapshot lists that agent: one that
// exited at once, or never started, is still asked about. A teammate's pane that goes is its lead's doing: dropped.
// A lead may be started with no first message, and Claude Code writes the transcript at the first user message. So a lead
// at its prompt, with a fresh status record and no token usage, is waiting for that message and not stuck. Usage with no
// transcript means it took a turn and is writing none.
// A new lead may also wait for the user before it has a status record, at a startup dialog such as "Trust this folder?":
// state question or permission, no session_id and no usage. It is left alone and gets IDLE too, so the time after the
// answer is counted from when it is seen out of the wait. No key goes to it. A lead with a session_id is timed as before.
// The wait ends with no transcript yet: the file is written a moment after the first message, and a picker may be opened
// before it. So a start that was seen waiting is not timed from started_at, long past by then, but from the first tick
// that saw it out of the wait: it has r6_transcript_s from there, and afresh each time it is seen waiting again.
// Three marks outlive the timer, each for one (pane, started_at):
//   SEEN   this start has had its transcript. panes.py also says false when the agent-status record is missing or stale
//          (after sleep, just after /clear or /resume), so the rule never fires for such a start again.
//   IDLE   this lead has been seen waiting like that: a status record that goes stale later does not make it stuck.
//   SPENT  this start has had its restart, or came from one: whatever drops its timer, it is never restarted again.
// Thinkers: not covered (the thread loop starts and replaces thinkers); their helpers are, as teammates.
const pt = require("../panetable");
const waits = require("./waits");
const { lastFiring } = require("./index");

const N = 6;
const COND = "no_transcript";
const SEEN = "transcript_seen";
const SPENT = "restarted";
const IDLE = "awaiting_first_message";
const ROLES = new Set(["lead", "worker", "teammate"]);

const dataOf = (timer) => { try { return JSON.parse(timer.data) || {}; } catch (_) { return {}; } };

function check(snap, mem, now, caps, ctx) {
  const rows = new Map(snap.panes.map((p) => [p.pane, p]));
  const tabOf = (pane) => pt.getPane(ctx.db, pane) || null;
  const timers = () => mem.list().filter((m) => m.cond === COND);
  const marked = (pane, mark, started) => { const m = mem.get(pane, mark); return Boolean(m) && dataOf(m).since === started; };
  const setMark = (pane, mark, started) => { if (!marked(pane, mark, started)) mem.set(pane, mark, { since: now, data: JSON.stringify({ since: started }) }); };

  // a restart that gave the agent a new pane id or a new start: its timer moves there, listed yet or not
  for (const m of timers()) {
    const was = dataOf(m);
    if (m.stage !== 1 || was.carried) continue;
    const f = lastFiring(ctx.db, N, m.subject);
    const tab = f && f.action === "restart" && f.new_pane ? tabOf(f.new_pane) : null;
    if (!tab || (f.new_pane === m.subject && tab.started_at === was.since)) continue;
    if (f.new_pane !== m.subject) mem.drop(m.subject, COND);
    mem.set(f.new_pane, COND, { since: m.since, stage: 1, data: JSON.stringify({ since: tab.started_at, carried: true }) });
    setMark(f.new_pane, SPENT, tab.started_at);
  }

  const holding = new Set();
  const actions = [];
  for (const pane of new Set([...rows.keys(), ...timers().map((m) => m.subject)])) {
    const row = rows.get(pane) || null;
    const tab = tabOf(pane);
    const started = tab ? tab.started_at : null;
    const role = row ? row.role : tab && tab.role;
    if (!ROLES.has(role) || started === null) continue;
    if (row && row.transcript_exists === true) setMark(pane, SEEN, started);
    if ((row && row.transcript_exists !== false) || marked(pane, SEEN, started)) continue;
    if (role === "lead" && row && (row.state === "question" || row.state === "permission") && !row.session_id && !row.context_tokens) {
      setMark(pane, IDLE, started);
      continue;
    }
    if (role === "lead" && row && row.state === "prompt" && !row.context_tokens) {
      if (row.session_id) { setMark(pane, IDLE, started); continue; }
      if (marked(pane, IDLE, started)) continue;
    }

    let timer = mem.get(pane, COND);
    if (timer && dataOf(timer).since !== started) {   // another start in this pane
      mem.clear(pane, COND);
      timer = null;
    }
    const data = timer ? dataOf(timer) : {};
    const f = timer && timer.stage === 1 && !data.carried ? lastFiring(ctx.db, N, pane) : null;
    const failed = Boolean(data.failed) || Boolean(f && f.action === "restart" && !f.ok);
    const away = !row || row.state === "gone";
    // a pane that is not there is followed only after our restart of it, or once asked about as such
    const followed = Boolean(timer) && role !== "teammate" && (timer.stage === 1 || Boolean(data.away || data.failed));
    if (away && !followed) continue;
    holding.add(pane);

    const at = (n, extra = {}) => mem.set(pane, COND, { since: now, stage: n, data: JSON.stringify({ since: started, ...extra }) });
    const name = (row && row.name) || tab.name;
    const mins = Math.floor((now - started) / 60);
    // a start seen waiting has its time from the tick that first saw it stop: its stage-0 timer, which every waiting tick drops
    const from = marked(pane, IDLE, started) ? (timer ? timer.since : now) : started;
    const base = { subject: pane, cond: COND, target: pane };
    const due = Boolean(timer) && timer.stage === 1 && (failed || now - Math.max(started, timer.since) >= caps.r6_transcript_s);
    const unasked = Boolean(timer) && timer.stage === 2 && !waits.covering(ctx.db, N, pane, COND);
    if (!timer && marked(pane, SPENT, started)) at(1, { carried: true });
    else if ((!timer || timer.stage === 0) && now - from >= caps.r6_transcript_s) {
      actions.push({ ...base, kind: "restart", reason: "rule 6", text: `${name} (${pane}) has no transcript ${mins} min after its start: restart` });
      at(1);
      setMark(pane, SPENT, started);
    } else if (due || unasked) {
      const why = failed ? "and its restart failed" : "after one restart";
      actions.push({ ...base, kind: "ask", text: `${name} (${pane}) still has no transcript ${why}`, options: ["restart", "close", "leave"] });
      if (due) at(2, { ...(failed ? { failed: true } : {}), ...(away ? { away: true } : {}) });
    } else if (!timer) at(0);
  }
  // the transcript is there, or the pane went by other hands: its next agent starts afresh
  const asked = ctx.db.prepare("SELECT subject FROM watch_waits WHERE rule=? AND cond=? AND cleared_at IS NULL").all(N, COND);
  for (const subject of new Set([...timers().map((m) => m.subject), ...asked.map((w) => w.subject)])) {
    if (!holding.has(subject)) mem.clear(subject, COND);
  }
  return actions;
}

module.exports = { n: N, check };
