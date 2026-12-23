"use strict";
// Watchdog rule 9: a lead whose Discord MCP server is down (the snapshot row's mcp_discord). Lead rows only, and only
// at the idle prompt.
//   disconnected   r9_mcp_s after its start: one `/mcp reconnect`. Still disconnected r9_mcp_s after that: one restart.
//   none           (no channel) while the project has a token and nobody holds the bot, on 2 ticks in a row: one restart.
// A stretch runs from the first of these until the lead is seen connected: one reconnect and one restart in all. Its
// timer's data is { since: the start (the pane table's started_at), idle: ticks without a channel, reconnected: when,
// restarted }. A start by other hands is a new stretch. Our own restart is not: its timer follows the lead to the new
// pane id and is kept while no snapshot lists it, so a lead that comes back broken is not restarted over and over.
// Thinkers: not covered (lead rows only: a thinker has no Discord server of its own).
const pt = require("../panetable");
const { lastFiring } = require("./index");

const N = 9;
const COND = "discord";
const IDLE_TICKS = 2;

const dataOf = (timer) => { try { return JSON.parse(timer.data) || {}; } catch (_) { return {}; } };

function check(snap, mem, now, caps, ctx) {
  const timers = () => mem.list().filter((m) => m.cond === COND);
  for (const m of timers()) {
    if (!dataOf(m).restarted) continue;
    const f = lastFiring(ctx.db, N, m.subject);
    if (!f || f.action !== "restart" || !f.new_pane || f.new_pane === m.subject) continue;
    mem.drop(m.subject, COND);
    mem.set(f.new_pane, COND, { since: m.since, data: m.data });
  }

  const actions = [];
  for (const row of snap.panes) {
    if (row.role !== "lead" || row.state === "gone") continue;
    if (row.mcp_discord === "connected") { mem.clear(row.pane, COND); continue; }
    const tab = pt.getPane(ctx.db, row.pane);
    const started = tab ? tab.started_at : null;
    const timer = mem.get(row.pane, COND);
    let data = timer ? dataOf(timer) : {};
    if (!data.restarted && data.since !== started) data = { since: started };

    const prompt = row.state === "prompt";
    const free = row.mcp_discord === "none" && snap.discord_token === true && snap.discord_held === false;
    data.idle = prompt && free ? (data.idle || 0) + 1 : 0;
    const down = prompt && row.mcp_discord === "disconnected";
    const base = { subject: row.pane, cond: COND, target: row.pane };
    const who = `${row.name} (${row.pane})`;
    const restart = (why) => {
      actions.push({ ...base, kind: "restart", reason: "rule 9", text: `${who} ${why}: restart` });
      data.restarted = true;
    };
    if (data.idle >= IDLE_TICKS && !data.restarted) restart("has no Discord channel and nobody holds the bot");
    else if (down && !data.reconnected && started !== null && now - started >= caps.r9_mcp_s) {
      actions.push({ ...base, kind: "mcp", text: `${who} has its Discord MCP server disconnected: reconnect` });
      data.reconnected = now;
    } else if (down && data.reconnected && !data.restarted && now - data.reconnected >= caps.r9_mcp_s) restart("is still disconnected from Discord after a reconnect");

    if (data.idle || data.reconnected || data.restarted) mem.set(row.pane, COND, { since: timer ? timer.since : now, data: JSON.stringify(data) });
    else mem.drop(row.pane, COND);
  }

  // the pane went, or holds something else now
  for (const m of timers()) {
    const row = snap.panes.find((p) => p.pane === m.subject);
    const live = Boolean(row) && row.state !== "gone";
    if (live ? row.role !== "lead" : !dataOf(m).restarted) mem.clear(m.subject, COND);
  }
  return actions;
}

module.exports = { n: N, check };
