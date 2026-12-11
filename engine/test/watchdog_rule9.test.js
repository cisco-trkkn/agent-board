"use strict";
// Watchdog rule 9, Discord MCP reconnect (watchdog/rule9.js): real ticks on a scratch engine db with recording seams.
const test = require("node:test");
const assert = require("node:assert/strict");
const pt = require("../lib/engine/panetable");
const { CAPS, P, lead, worker, teammate, world, engine, tick, fired, typed } = require("./watchdog_helpers");

const rule9 = () => require("../lib/engine/watchdog/rule9");
const LINE = "/mcp reconnect plugin:discord:discord";
const down = (o = {}) => lead({ mcp_discord: "disconnected", ...o });
const bare = (o = {}) => lead({ mcp_discord: "none", ...o });   // a lead with no channel

// A world whose snapshot carries the two Discord fields (w.token, w.held).
function mk(t, panes, { token = true, held = null } = {}) {
  const w = world(t, { panes, rules: [rule9()] });
  w.token = token;
  w.held = held;
  w.ctx = ctxOf(w);
  return w;
}
const ctxOf = (w) => engine(w, {
  run: () => ({ status: 0, stdout: JSON.stringify({ ts: w.t, project: P, limit_hold: false, discord_token: w.token, discord_held: w.held, panes: w.panes, runs: [] }) }),
});
// The pane table says `row` started `ago` seconds before the next tick.
const startedAgo = (w, row, ago) => pt.upsertPane(w.db, { pane: row.pane, project: P, session: row.session, window: row.window, role: row.role, name: row.name,
  session_id: row.session_id, started_at: w.t + CAPS.tick_s - ago });
const old = (t, panes, o) => { const w = mk(t, panes, o); for (const p of panes) startedAgo(w, p, CAPS.r9_mcp_s); return w; };
const acted = (w) => fired(w).map((e) => [e.rule, e.action, e.pane]);
const timers = (w) => w.db.prepare("SELECT subject FROM watch_timers WHERE rule=9").all().map((r) => r.subject);
const later = (w, s = CAPS.r9_mcp_s) => { w.t += s; return tick(w); };

test("a disconnected lead at its prompt gets the reconnect typed once: the line, a 0.3 s settle, Enter", async (t) => {
  const w = old(t, [down()]);
  const at = [];
  const tmux = w.ctx.tmux;
  w.ctx.tmux = (argv) => { at.push(w.t); return tmux(argv); };
  await tick(w);
  assert.deepEqual(w.keys, [["send-keys", "-t", "%1", "-l", LINE], ["send-keys", "-t", "%1", "Enter"]]);
  assert.ok(Math.abs(at[1] - at[0] - 0.3) < 1e-6, `settle was ${at[1] - at[0]}`);
  assert.deepEqual(acted(w), [[9, "mcp", "%1"]]);
  await tick(w);
  await tick(w, ctxOf(w));   // an engine restart
  assert.equal(typed(w, "%1").length, 1);
  assert.deepEqual(w.warns, []);
});

test("a lead started less than r9_mcp_s ago is left to finish starting", async (t) => {
  const w = mk(t, [down()]);
  startedAgo(w, down(), CAPS.r9_mcp_s - 1);
  await tick(w);
  assert.deepEqual(acted(w), []);
  await tick(w);
  assert.deepEqual(acted(w), [[9, "mcp", "%1"]]);
});

test("a working lead is reconnected only once it is back at its prompt", async (t) => {
  const w = old(t, [down({ state: "spinner" })]);
  await tick(w);
  await later(w);
  assert.deepEqual(w.keys, []);
  w.panes = [down()];
  await tick(w);
  assert.deepEqual(acted(w), [[9, "mcp", "%1"]]);
});

test("a lead still disconnected r9_mcp_s after the reconnect is restarted once", async (t) => {
  const w = old(t, [down()]);
  await tick(w);
  w.t += CAPS.r9_mcp_s - CAPS.tick_s - 1;
  await tick(w);
  assert.deepEqual(acted(w), [[9, "mcp", "%1"]]);
  await tick(w);
  assert.deepEqual(acted(w), [[9, "mcp", "%1"], [9, "restart", "%1"]]);
  assert.equal(fired(w)[1].ok, true);
  assert.equal(w.launches.length, 1);
  w.panes = [down({ pane: "%9", pid: 99 })];
  await later(w);
  await later(w);
  assert.equal(acted(w).length, 2);
});

test("a lead respawned in the same pane is not restarted again either", async (t) => {
  const w = old(t, [down()]);
  w.ctx.launch = (argv, env) => ({ status: 0, stdout: env.TC_AGENT_DRYRUN === "1" ? "DRYRUN\n" : "launched %1\t/repo\n", stderr: "" });
  await tick(w);
  await later(w);
  w.panes = [down({ pid: 99 })];
  await later(w);
  await later(w);
  assert.deepEqual(acted(w), [[9, "mcp", "%1"], [9, "restart", "%1"]]);
});

test("a working lead is not restarted", async (t) => {
  const w = old(t, [down()]);
  await tick(w);
  w.panes = [down({ state: "spinner" })];
  await later(w);
  assert.deepEqual(acted(w), [[9, "mcp", "%1"]]);
  w.panes = [down()];
  await tick(w);
  assert.deepEqual(acted(w), [[9, "mcp", "%1"], [9, "restart", "%1"]]);
});

// the restart gives the lead a new pane id (the launch seam's %9) and a new start: still the same stretch
for (const [name, next] of [["disconnected", down], ["without a channel", bare]]) {
  test(`a restarted lead that comes back ${name} is not restarted again`, async (t) => {
    const w = old(t, [down()], { held: false });
    await tick(w);
    await later(w);
    w.panes = [next({ pane: "%9", pid: 99 })];
    for (let i = 0; i < 4; i++) await later(w);
    assert.deepEqual(acted(w), [[9, "mcp", "%1"], [9, "restart", "%1"]]);
    assert.equal(w.launches.length, 1);
  });
}

test("a restarted lead that no tick lists for a while keeps its stretch", async (t) => {
  const w = old(t, [down()]);
  await tick(w);
  await later(w);
  w.panes = [];
  await tick(w);
  w.panes = [down({ pane: "%9", pid: 99 })];
  await later(w);
  await later(w);
  assert.equal(acted(w).length, 2);
});

test("a connected lead is left alone and its timer is dropped: the next disconnect is a new stretch", async (t) => {
  const w = old(t, [down()]);
  await tick(w);
  assert.deepEqual(timers(w), ["%1"]);
  w.panes = [lead({ mcp_discord: "connected" })];
  await later(w);
  assert.deepEqual(timers(w), []);
  assert.equal(acted(w).length, 1);
  w.panes = [down()];
  await tick(w);
  assert.deepEqual(acted(w), [[9, "mcp", "%1"], [9, "mcp", "%1"]]);
});

test("a lead started anew after the reconnect is reconnected, not restarted", async (t) => {
  const w = old(t, [down()]);
  await tick(w);
  w.t += CAPS.r9_mcp_s;
  startedAgo(w, down(), CAPS.r9_mcp_s);
  await tick(w);
  assert.deepEqual(acted(w), [[9, "mcp", "%1"], [9, "mcp", "%1"]]);
});

test("a lead pane that goes takes its timer with it", async (t) => {
  const w = old(t, [down()]);
  await tick(w);
  w.panes = [];
  await tick(w);
  assert.deepEqual(timers(w), []);
});

test("workers and teammates never fire", async (t) => {
  const w = old(t, [worker({ mcp_discord: "disconnected" }), teammate({ mcp_discord: "disconnected" }), worker({ pane: "%5", pid: 55, mcp_discord: "none" })], { held: false });
  await tick(w);
  await later(w);
  await later(w);
  assert.deepEqual(acted(w), []);
  assert.deepEqual(w.keys, []);
});

test("a lead with no channel, a token and a free bot is restarted on the second idle tick, once", async (t) => {
  const w = old(t, [bare()], { held: false });
  await tick(w);
  assert.deepEqual(acted(w), []);
  await tick(w);
  assert.deepEqual(acted(w), [[9, "restart", "%1"]]);
  assert.equal(w.launches.length, 1);
  w.panes = [bare({ pane: "%9", pid: 99 })];
  for (let i = 0; i < 4; i++) await tick(w);
  assert.equal(acted(w).length, 1);
});

test("the two idle ticks have to be consecutive", async (t) => {
  const w = old(t, [bare()], { held: false });
  await tick(w);
  w.panes = [bare({ state: "spinner" })];
  await tick(w);
  w.panes = [bare()];
  await tick(w);
  assert.deepEqual(acted(w), []);
  await tick(w);
  assert.deepEqual(acted(w), [[9, "restart", "%1"]]);
});

test("a restart for no channel still leaves the new lead its one reconnect", async (t) => {
  const w = old(t, [bare()], { held: false });
  await tick(w);
  await tick(w);
  w.panes = [down({ pane: "%9", pid: 99 })];
  await later(w);
  await later(w);
  await later(w);
  assert.deepEqual(acted(w), [[9, "restart", "%1"], [9, "mcp", "%9"]]);
});

for (const [name, o] of [["the bot is held", { held: true }], ["nobody asked who holds the bot", { held: null }], ["the project has no token", { token: false, held: false }]]) {
  test(`a lead with no channel is left alone when ${name}`, async (t) => {
    const w = old(t, [bare()], o);
    await tick(w);
    await tick(w);
    await later(w);
    assert.deepEqual(acted(w), []);
    assert.deepEqual(timers(w), []);
  });
}

test("rule 9 is in the engine's rule table", () => {
  assert.ok(require("../lib/engine/watchdog/rules").includes(rule9()));
});
