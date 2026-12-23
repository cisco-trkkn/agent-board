"use strict";
// Watchdog rule 3: a lead, worker or teammate at a spinner whose output-token count (the statusLine tap's) stands still.
// A warning once it has for r3_warn_s (to its lead; a lead's own is a feed line), one Escape at r3_escape_s, one
// question to the user at r3_ask_s; the last two also wait that long after the step before. No screen text is read. An unknown count is never flat, and neither is a pane whose
// claude has a Bash tool command running (a long command writes no tokens).
// The Escape is reported to the pane's lead, and a pane that reaches its prompt within ESC_GRACE_S of it is told once
// to go on: an interrupted agent would otherwise sit idle.
// A stretch starts at the first tick that saw the current count at a spinner (the timer's data { tokens, since }). The
// timer's stage: 0 seen, 1 warned, 2 Escape sent, 3 asked.
// Thinkers: not covered (a thinker's own spinner is left alone); its helpers are, and their lines go to it.
const pt = require("../panetable");

const N = 3;
const COND = "flat";
const ROLES = new Set(["lead", "worker", "teammate"]);
const ESC_GRACE_S = 600;   // the stall watch's esc_grace_s: later than this, the prompt is not the Escape's doing
// a shell started by claude's Bash tool (board/overview.py's _is_bash_tool)
const BASH_TOOL = /^(?:\S*\/)?-?(?:zsh|bash|sh)\s(?:.*\s)?-c\s.*\/\.claude\/shell-snapshots\//s;

const counted = (row) => row.tokens_src !== "unknown" && Number.isFinite(row.output_tokens);
const runsTool = (row) => (row.procs || []).some((p) => BASH_TOOL.test(p.cmd));
const dataOf = (timer) => { try { return JSON.parse(timer.data) || {}; } catch (_) { return {}; } };

function check(snap, mem, now, caps, ctx) {
  const holding = new Set();
  const actions = [];
  for (const row of snap.panes) {
    if (!ROLES.has(row.role)) continue;
    const timer = mem.get(row.pane, COND);
    const data = timer ? dataOf(timer) : {};
    const base = { subject: row.pane, cond: COND };
    if (row.state === "prompt" && timer && timer.stage === 2 && now - timer.since <= ESC_GRACE_S) {
      const next = row.role === "lead" ? "continue the queue" : "re-read your brief and report to the lead";
      actions.push({ ...base, kind: "type", target: row.pane, text: `[Engine] you were interrupted after ${Math.floor((timer.since - data.since) / 60)} min with no output: ${next}` });
    }
    if (row.state !== "spinner" || !counted(row) || runsTool(row)) continue;
    holding.add(row.pane);
    const at = (stage, since) => mem.set(row.pane, COND, { since: now, stage, data: JSON.stringify({ tokens: row.output_tokens, since }) });
    if (data.tokens !== row.output_tokens) {
      // also with no timer: a question can outlive it (a usage-limit hold drops the timers)
      mem.clear(row.pane, COND);
      at(0, now);
      continue;
    }
    const flat = now - data.since;
    const inStage = now - timer.since;   // each step also waits its own gap: after a sleep, `flat` alone would fire all three at once
    const what = `spinner flat ${Math.floor(flat / 60)} min (output tokens unchanged)`;
    const toLead = (text) => {
      const known = pt.getPane(ctx.db, row.pane);
      actions.push({ ...base, kind: "tell_lead", ...(known && known.owner ? { target: known.owner } : {}), text });
    };
    if (timer.stage === 0 && flat >= caps.r3_warn_s) {
      const text = `[Engine] ${row.name} ${what}`;
      if (row.role === "lead") actions.push({ ...base, kind: "feed", text });
      else toLead(text);
      at(1, data.since);
    } else if (timer.stage === 1 && flat >= caps.r3_escape_s && inStage >= caps.r3_escape_s - caps.r3_warn_s) {
      actions.push({ ...base, kind: "escape", target: row.pane, text: `one Escape: ${row.name} ${what}` });
      if (row.role !== "lead") toLead(`[Engine] interrupted ${row.name} after ${Math.floor(flat / 60)} min with no progress: read its report or replace it`);
      at(2, data.since);
    } else if (timer.stage === 2 && flat >= caps.r3_ask_s && inStage >= caps.r3_ask_s - caps.r3_escape_s) {
      actions.push({ ...base, kind: "ask", target: row.pane, text: `${row.name} (${row.pane}) ${what}`, options: ["escape", "close", "leave"] });
      at(3, data.since);
    }
  }
  // no longer at a spinner with a known count and no tool running, or gone from the snapshot; a question with no timer counts too
  const asked = ctx.db.prepare("SELECT subject FROM watch_waits WHERE rule=? AND cond=? AND cleared_at IS NULL").all(N, COND);
  const known = new Set([...mem.list(), ...asked].map((m) => m.subject));
  for (const pane of known) if (!holding.has(pane)) mem.clear(pane, COND);
  return actions;
}

module.exports = { n: N, check };
