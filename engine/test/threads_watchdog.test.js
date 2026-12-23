// tier: fast
"use strict";
// The watchdog, the swap and the keep-awake hold with idea threads (spec S3 b): no lead rule acts on a thinker, a line
// about a thinker's helper goes to that thinker, and an active thread keeps the Mac awake. Every `ctl` call and every
// key is a recording seam, so no tick here can take or release a real hold.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { P, CAPS, lead, teammate, world, engine, tick, fired, typed } = require("./watchdog_helpers");
const { tmpEnv, gitRepo } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const pt = require("../lib/engine/panetable");
const panes = require("../lib/engine/panes");
const swap = require("../lib/engine/swap");
const rules = require("../lib/engine/watchdog/rules");
const qr = require("../lib/engine/queue_report");

const thinker = (slug, o = {}) => ({ pane: "%5", pid: 55, window: `idea-${slug}`, role: "thinker", name: `idea-${slug}`, thread: `idea:${slug}`, session: "s",
  session_id: `sid-${slug}`, state: "prompt", since: 0, asked: false, context_tokens: 1000, teammates: [], cwd: "/repo", ...o });
const mate = (name, pane, owner, o = {}) => teammate({ pane, pid: Number(pane.slice(1)) * 11, name, window: `✦ ${name}`, owner, session_id: `sid-${name}`, ...o });

const thread = (db, slug, state) => dbm.put(db, "threads", { key: `idea:${slug}`, title: slug, idea: slug, state, state_since: 0, last_activity: 0, created_at: 0 });
const setThread = (w, slug, state) => w.db.prepare("UPDATE threads SET state=? WHERE key=?").run(state, `idea:${slug}`);
const spec = (w, state) => w.db.prepare("INSERT INTO specs (id, position, runner, state, created_at, updated_at) VALUES ('a',1,'engine',?,0,0)").run(state);

// ---- rule 10: an active thread keeps the Mac awake ------------------------------------------------------------

const rule10 = require("../lib/engine/watchdog/rule10");
const ON = ["awake", "on", "--queue", "--lid"];
const OFF = ["awake", "off"];   // no --all: a Discord lead's own hold stays
function hold(t, { live = false } = {}) {
  const w = world(t, { panes: [], rules: [rule10] });
  w.live = live;
  w.calls = [];
  w.start = () => engine(w, {
    run: () => ({ status: 0, stdout: JSON.stringify({ ts: w.t, project: P, limit_hold: false, awake_live: w.live, panes: [], runs: [] }) }),
    ctl: (argv) => { w.calls.push(argv); return { status: 0, stdout: "awake: off\n", stderr: "" }; },
  });
  w.ctx = w.start();
  return w;
}
const ticks = async (w, n) => { for (let i = 0; i < n; i++) await tick(w); };

for (const state of ["opening", "active", "parking"]) {
  test(`rule 10: a thread in state ${state} has the dropped hold re-taken, with no queue`, async (t) => {
    const w = hold(t);
    thread(w.db, "a", state);
    await ticks(w, 2);
    assert.deepEqual(w.calls, [ON]);
  });
}

test("rule 10: a parked thread alone holds nothing and releases nothing", async (t) => {
  const w = hold(t);
  thread(w.db, "a", "parked");
  await ticks(w, 4);
  assert.deepEqual(w.calls, []);
});

test("rule 10: awake off runs once, when the last active thread parks and the queue is finished", async (t) => {
  const w = hold(t, { live: true });
  thread(w.db, "a", "active");
  thread(w.db, "b", "active");
  await ticks(w, 2);
  setThread(w, "a", "parked");
  await ticks(w, 2);
  assert.deepEqual(w.calls, [], "one thread is still active");
  setThread(w, "b", "parked");
  await ticks(w, 3);
  await tick(w, w.start());   // an engine restart
  assert.deepEqual(w.calls, [OFF]);
  const [e] = fired(w);
  assert.deepEqual([e.rule, e.action, e.item, e.ok], [10, "awake", "awake", true]);
  assert.match(e.text, /released/);
});

test("rule 10: a queue that finishes while a thread is active leaves the release to the last thread", async (t) => {
  const w = hold(t, { live: true });
  spec(w, "running");
  thread(w.db, "a", "active");
  await ticks(w, 2);
  w.db.prepare("UPDATE specs SET state='done'").run();
  await ticks(w, 2);
  assert.deepEqual(w.calls, []);
  setThread(w, "a", "parked");
  await ticks(w, 3);
  assert.deepEqual(w.calls, [OFF]);
});

test("rule 10: threads that park while the queue runs leave the hold to the queue's own end", async (t) => {
  const w = hold(t, { live: true });
  spec(w, "running");
  thread(w.db, "a", "active");
  await tick(w);
  setThread(w, "a", "parked");
  await tick(w);
  w.db.prepare("UPDATE specs SET state='done'").run();
  await ticks(w, 3);
  assert.deepEqual(w.calls, []);
});

// ---- the queue report's own awake off -------------------------------------------------------------------------

for (const [name, state, offs] of [["an active thread", "active", 0], ["a parked thread", "parked", 1]]) {
  test(`queue report: with ${name} awake off is called ${offs} times`, (t) => {
    const env = tmpEnv();
    const repo = gitRepo();
    const db = dbm.open("demo");
    t.after(() => { db.close(); env.restore(); repo.cleanup(); });
    const log = path.join(env.root, "ctl.log");
    const ctl = path.join(env.root, "tmux-ctl");
    fs.writeFileSync(ctl, `#!/bin/sh\necho "$@" >> "${log}"\nexit 0\n`, { mode: 0o755 });
    thread(db, "a", state);
    qr.write({ db, repo: repo.dir, project: "demo", tmuxCtl: ctl, env: {}, now: () => 1000 });
    const calls = fs.readFileSync(log, "utf8").split("\n");
    assert.equal(calls.filter((l) => l === "awake off").length, offs);
  });
}

// ---- whose line it is -----------------------------------------------------------------------------------------

// the lead and two thinkers, each with one helper
const three = (o = {}) => [
  lead({ teammates: ["ml"], ...o.lead }),
  thinker("a", { pane: "%5", pid: 55, teammates: ["ma"], ...o.a }),
  thinker("b", { pane: "%6", pid: 66, teammates: ["mb"], ...o.b }),
  mate("ml", "%7", "%1", o.ml), mate("ma", "%8", "%5", o.ma), mate("mb", "%9", "%6", o.mb),
];
const OWNERS = [["%1", "ml"], ["%5", "ma"], ["%6", "mb"]];

test("ten ticks of every rule and the swap: two thinkers and the lead, each with a busy helper, no line in a wrong pane", async (t) => {
  const busy = { state: "spinner", task_in_progress: true, context_tokens: 400000, output_tokens: 5, tokens_src: "tap", procs: [] };
  const w = world(t, { panes: three({ ml: busy, ma: busy, mb: busy, a: { context_tokens: 400000 } }), rules });
  const caps = { ...CAPS, r2_teammate_s: CAPS.tick_s, r3_warn_s: 2 * CAPS.tick_s };
  w.ctx = engine(w, { caps, ctl: () => ({ status: 0, stdout: "", stderr: "" }) });
  for (let i = 0; i < 10; i++) {
    if (i === 5) for (const p of w.panes) if (p.role === "teammate") Object.assign(p, { state: "prompt", since: w.t });
    await tick(w);
  }
  for (const [owner, own] of OWNERS) {
    const lines = typed(w, owner);
    // the swap line (rule 2 and rule 3 too) about its own helper, and nothing about another's
    assert.ok(lines.some((l) => l.includes(`swap teammate ${own} `)), `${owner}: ${lines.join(" | ")}`);
    assert.ok(lines.some((l) => l.includes(`${own} spinner flat`)), `${owner}: ${lines.join(" | ")}`);
    assert.ok(lines.some((l) => l.includes(`teammate ${own} idle`)), `${owner}: ${lines.join(" | ")}`);
    for (const l of lines) assert.match(l, new RegExp(`\\b${own}\\b`), `${owner} got: ${l}`);
  }
  assert.deepEqual(typed(w, "%7").concat(typed(w, "%8"), typed(w, "%9")), []);
  assert.deepEqual(w.warns, []);
});

test("a line about a thinker's helper is not typed into its thinker's open dialog, and goes to no one else", async (t) => {
  const panesNow = three({ a: { state: "question" }, ma: { state: "gone", task_in_progress: true } });
  const w = world(t, { panes: panesNow, rules });
  w.ctx = engine(w, { ctl: () => ({ status: 0, stdout: "", stderr: "" }) });
  await tick(w);
  assert.deepEqual(w.keys, []);
  assert.deepEqual(fired(w).map((e) => [e.rule, e.action, e.ok]), [[2, "tell_lead", false]]);
});

test("the swap line about a thinker's helper goes to the thinker, also when the lead has a helper of that name", (t) => {
  const w = world(t, { panes: three({ a: { teammates: ["ml"] }, ma: { name: "ml" } }) });
  const snap = { panes: w.panes };
  const helper = w.panes.find((p) => p.pane === "%8");
  assert.deepEqual(panes.askLead(w.ctx, snap, helper, null, "rule 6"), { asked: "ml", lead: "%5" });
  // the helper gone from the snapshot: the pane table still says whose it is
  assert.deepEqual(panes.askLead(w.ctx, snap, null, { name: "ml", session: "s", owner: "%5" }, "rule 6"), { asked: "ml", lead: "%5" });
  assert.deepEqual(typed(w, "%1"), []);
});

test("a thinker's working helper does not hold the lead's swap, whatever its name; the lead's own does", async (t) => {
  const run = async (mlState, maName) => {
    const w = world(t, { panes: three({ lead: { context_tokens: 400000 }, ml: { state: mlState }, ma: { name: maName, state: "spinner" } }) });
    await swap.tick(w.ctx, w.t);
    return typed(w, "%1");
  };
  assert.deepEqual(await run("prompt", "ma"), [swap.SWAP_LINE]);
  assert.deepEqual(await run("prompt", "ml"), [swap.SWAP_LINE]);
  assert.deepEqual(await run("spinner", "ma"), []);
});

test("a thinker is never swapped and never nudged", async (t) => {
  const w = world(t, { panes: [thinker("a", { context_tokens: 400000, open_tasks: 3, since: 0 })], rules });
  w.ctx = engine(w, { ctl: () => ({ status: 0, stdout: "", stderr: "" }) });
  for (let i = 0; i < 3; i++) { w.t += CAPS.r1_idle_s; await tick(w); }
  assert.deepEqual(w.keys, []);
});

// ---- runs (rule 4) and a pane still there after its close (rule 5) --------------------------------------------

const hung = (o = {}) => ({ id: "%5:900", window: "p-bg:tests", bg_window: "tests", pane: "%20", pid: 900, pids: [900], cpu_s: 1, cmd: "sleep 999", elapsed_s: 5000,
  cap_s: 60, candidate: true, tell: { to: "lead", pane: null, name: null }, ...o });
for (const [name, run] of [["the thinker's own window", hung({ window: "idea-a" })], ["a run record of the thinker's pane", hung({ tell: { to: "agent", name: "idea-a", pane: "%5" } })]]) {
  test(`rule 4: a hung run in ${name} is reported to that thinker, not the lead`, async (t) => {
    const w = world(t, { panes: [lead(), thinker("a")], rules: [require("../lib/engine/watchdog/rule4")] });
    w.ctx = engine(w, { run: () => ({ status: 0, stdout: JSON.stringify({ ts: w.t, project: P, limit_hold: false, panes: w.panes, runs: [run] }) }) });
    for (let i = 0; i < 20 && !w.kills.length; i++) { w.t += CAPS.r4_flat_s; await tick(w); }
    assert.deepEqual(w.kills, [[900, "SIGTERM"]]);
    assert.deepEqual(typed(w, "%1"), []);
    assert.equal(typed(w, "%5").length, 1);
    assert.match(typed(w, "%5")[0], /^\[Engine\] killed sleep 999 /);
    assert.doesNotMatch(typed(w, "%5")[0], /lead/);
  });
}

test("rule 5: a thinker's pane still there after its close is closed", async (t) => {
  const w = world(t, { panes: [thinker("a")], rules: [require("../lib/engine/watchdog/rule5")] });
  pt.upsertPane(w.db, { pane: "%5", project: P, role: "thinker", window: "idea-a", started_at: 1 });
  pt.markClosed(w.db, "%5", "failed", 1, { pid: 55, session_id: "sid-a" });
  await tick(w);
  assert.ok(typed(w, "%5").includes("/exit"));
});
