"use strict";
// The watchdog core (engine/lib/engine/watchdog/): the runner, its executor, the ask path and the heartbeat. Every
// outside effect is a ctx seam (the snapshot, keys, kills, launches, the clock, cards); the database is a real engine
// db in a scratch engine dir, so the CLI (`engine signal pane:<id> <option>`) and a second engine object open the same one.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const edb = require("../lib/engine/db");
const pt = require("../lib/engine/panetable");
const paths = require("../lib/engine/paths");
const caps = require("../lib/engine/watch_caps");
const feed = require("../lib/engine/feed");
const inbox = require("../lib/engine/inbox");
const cli = require("../lib/engine/cli");
const watchdog = require("../lib/engine/watchdog");
const waits = require("../lib/engine/watchdog/waits");

const CAPS = { ...caps.DEFAULTS };
const P = "p";

const lead = (o = {}) => ({ pane: "%1", pid: 11, window: "claude", role: "lead", name: "claude", session: "s", session_id: "sid-l", state: "prompt", since: 0,
  asked: false, context_tokens: 1000, teammates: [], cwd: "/repo", ...o });
const worker = (o = {}) => ({ pane: "%3", pid: 33, window: "w1", role: "worker", name: "w1", session: "s", session_id: "sid-w", state: "prompt", since: 0,
  asked: false, context_tokens: 1000, teammates: [], cwd: "/repo/wt", ...o });

// A world: one engine db on disk, a mutable snapshot and recording seams. `engine(w)` is a new engine object on the
// same database: what an engine restart is.
function world(t, { panes = [lead(), worker()], limit_hold = false, rules = [] } = {}) {
  const env = tmpEnv();
  const db = edb.open(P);
  const w = { t: 1000, db, env, panes, limit_hold, snapProject: P, rules, keys: [], kills: [], launches: [], posts: [], cards: [], warns: [], spawns: 0 };
  w.ctx = engine(w);
  t.after(() => { try { db.close(); } catch (_) { /* closed */ } env.restore(); });
  return w;
}
function engine(w, extra = {}) {
  return {
    db: w.db, project: P, caps: CAPS,
    run: () => { w.spawns++; return { status: 0, stdout: JSON.stringify({ ts: w.t, project: w.snapProject, limit_hold: w.limit_hold, panes: w.panes, runs: [] }) }; },
    clock: { now: () => w.t, sleep: async (s) => { w.t += s; } },
    tmux: (argv) => { w.keys.push(argv); return { status: 0 }; },
    hasPane: () => false,
    // a pane's root process lives until /exit is typed into that pane, or it is signalled
    pidCommand: (pid) => { const p = w.panes.find((x) => x.pid === pid); return p && !w.keys.some((k) => k[2] === p.pane && k.includes("/exit")) && !w.kills.some((k) => k[0] === pid) ? "claude" : null; },
    kill: (pid, sig) => { w.kills.push([pid, sig]); },
    launch: (argv, env) => { const dry = env.TC_AGENT_DRYRUN === "1"; if (!dry) w.launches.push(argv); return { status: 0, stdout: dry ? "DRYRUN\n" : "launched %9\t/repo/wt\n", stderr: "" }; },
    post: (text) => { w.posts.push(text); },
    card: (wait) => { w.cards.push(wait); },
    warn: (m) => { w.warns.push(m); },
    rootOf: () => "/repo", handoffs: path.join(w.env.root, "handoffs"), briefDir: path.join(w.env.root, "briefs"),
    get rules() { return w.rules; },
    ...extra,
  };
}
// One watchdog tick, tick_s after the last.
async function tick(w, ctx = w.ctx) { w.t += CAPS.tick_s; return watchdog.tick(ctx, w.t); }
const events = (w, kind) => w.db.prepare("SELECT kind, spec, detail FROM events ORDER BY seq").all()
  .map((e) => { const d = JSON.parse(e.detail); delete d.rows; return { event: e.kind, ...d }; }).filter((e) => !kind || e.event === kind);
const fired = (w) => events(w, "watchdog");
const waitRows = (w) => w.db.prepare("SELECT * FROM watch_waits ORDER BY created_at, id").all();
const typed = (w, pane) => w.keys.filter((k) => k[0] === "send-keys" && k[2] === pane && k[3] === "-l").map((k) => k[4]);
const feedLines = () => { try { return fs.readFileSync(paths.feedPath(P), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch (_) { return []; } };
// a rule that returns the same actions on every tick
const always = (n, actions) => ({ n, check: () => actions.map((a) => ({ ...a })) });
const io = () => { const o = { outs: [], errs: [], out: (s) => o.outs.push(s), err: (s) => o.errs.push(s), cwd: os.tmpdir() }; return o; };
const signal = (args) => { const o = io(); return cli.main(["signal", ...args, "--project", P], o).then((rc) => ({ rc, out: o.outs.join("\n"), err: o.errs.join("") })); };

// ---- the runner and the executor -------------------------------------------------------------------------------

test("a stub rule: one watchdog event per action with its rule number, and each action reaches its seam with its target", async (t) => {
  const acts = [
    { subject: "%3", cond: "c", kind: "type", target: "%3", text: "[Engine] hello" },
    { subject: "%3", cond: "c", kind: "escape", target: "%3", text: "one Escape" },
    { subject: "run-1", cond: "c", kind: "kill", target: [4242, 4243], text: "sleep 999" },
    { subject: "%3", cond: "c", kind: "post", target: "thread", text: "CI red on https://x/pr/1: unit" },
    { subject: "%3", cond: "c", kind: "tell_lead", text: "[Engine] teammate w1 is gone with its task in progress" },
    { subject: "%3", cond: "c", kind: "feed", text: "only a feed row" },
    { subject: "%3", cond: "c", kind: "close", target: "%3", text: "close w1" },
  ];
  const w = world(t, { panes: [lead(), worker({ state: "spinner" })], rules: [always(7, acts)] });
  await tick(w);
  const f = fired(w);
  // mutation: write the event only for some kinds -> fewer than 7; drop `rule` from the event -> the map below has undefined
  assert.deepEqual(f.map((e) => [e.rule, e.action]), [[7, "type"], [7, "escape"], [7, "kill"], [7, "post"], [7, "tell_lead"], [7, "feed"], [7, "close"]]);
  assert.deepEqual(f.map((e) => e.pane || e.item), ["%3", "%3", "run-1", "%3", "%3", "%3", "%3"], "a pane subject is `pane`, any other `item`");
  assert.ok(f.every((e) => e.ok === true), JSON.stringify(f));
  assert.deepEqual(typed(w, "%3").slice(0, 1), ["[Engine] hello"], "type: the line, into its target");
  assert.ok(w.keys.some((k) => k.join(" ") === "send-keys -t %3 Escape"), "escape: one Escape key into its target");
  assert.deepEqual(w.kills, [[4242, "SIGTERM"], [4243, "SIGTERM"]], "kill: TERM to each PID of its target, nothing else");
  assert.deepEqual(w.posts, ["CI red on https://x/pr/1: unit"], "post: the text as written");
  assert.deepEqual(typed(w, "%1"), ["[Engine] teammate w1 is gone with its task in progress"], "tell_lead: typed into the session's lead");
  // close: Task 9's verified close (the pane's /exit, a pane_close event, the table row closed)
  assert.ok(typed(w, "%3").includes("/exit"));
  assert.deepEqual(events(w, "pane_close").map((e) => [e.pane, e.outcome, e.verified]), [["%3", "exited", true]]);
  assert.equal(f[6].outcome, "exited");
  assert.equal(pt.getPane(w.db, "%3").close_outcome, "exited");
});

test("restart reaches panes.restart: the verified close, then a start in the same window", async (t) => {
  const w = world(t, { rules: [always(6, [{ subject: "%3", cond: "no-transcript", kind: "restart", target: "%3", text: "no transcript after 60 s" }])] });
  pt.upsertPane(w.db, { pane: "%3", project: P, session: "s", window: "w1", role: "worker", name: "w1", worktree: "/repo/wt", started_at: 1 });
  await tick(w);
  assert.deepEqual(events(w, "pane_restart").map((e) => [e.old, e.pane]), [["%3", "%9"]]);
  assert.equal(w.launches.length, 1);
  assert.deepEqual(w.launches[0].slice(0, 6), ["tmux-ctl", "_launch", "--role", "worker", "--window", "w1"]);
  assert.deepEqual(fired(w).map((e) => [e.rule, e.action, e.ok, e.outcome]), [[6, "restart", true, "exited"]]);
});

test("an action's text is redacted in its watchdog event", async (t) => {
  const w = world(t, { rules: [always(4, [{ subject: "run-1", cond: "c", kind: "feed", text: "killed curl --token abc123 https://x after 30 min" }])] });
  await tick(w);
  // mutation: write action.text as given -> abc123 is in the event
  assert.equal(fired(w)[0].text, "killed curl --token *** https://x after 30 min");
});

test("register() adds a rule to the table the tick runs, in rule order; the function it returns takes it out", async (t) => {
  const w = world(t);
  delete w.ctx.rules; // the registry, not a test's own list
  const off9 = watchdog.register(always(9, [{ subject: "%1", cond: "c", kind: "feed", text: "nine" }]));
  const off2 = watchdog.register(always(5, [{ subject: "%1", cond: "c", kind: "feed", text: "five" }]));
  t.after(() => { off9(); off2(); });
  await tick(w);
  assert.deepEqual(fired(w).map((e) => e.rule), [5, 9]);
  off9(); off2();
  await tick(w);
  assert.equal(fired(w).length, 2, "an unregistered rule no longer runs");
  assert.throws(() => watchdog.register({ n: 11, check: () => [] }), /1\.\.10/);
  assert.throws(() => watchdog.register({ n: 3 }), /check/);
});

test("a rule that throws, or returns a malformed action, is one warning: the other rules still run and nothing of its own is kept", async (t) => {
  const bad = { n: 4, check: (snap, mem) => { mem.set("%1", "c", { since: 1, stage: 1 }); throw new Error("boom"); } };
  const odd = always(5, [{ subject: "%1", cond: "c", kind: "explode", text: "x" }, { cond: "c", kind: "feed", text: "no subject" }]);
  const w = world(t, { rules: [bad, odd, always(8, [{ subject: "spec:a", cond: "c", kind: "feed", text: "fine" }])] });
  await tick(w);
  assert.deepEqual(fired(w).map((e) => [e.rule, e.item]), [[8, "spec:a"]]);
  assert.equal(pt.timer(w.db, 4, "%1", "c"), undefined, "the throwing rule's timer writes are dropped");
  assert.equal(w.warns.length, 3, w.warns.join(" | "));
  assert.match(w.warns[0], /rule 4.*boom/);
});

test("an action's error is redacted in its watchdog event too", async (t) => {
  const w = world(t, { rules: [always(7, [{ subject: "%3", cond: "c", kind: "type", target: "%3", text: "hello" }])] });
  w.ctx.tmux = () => { throw new Error("send-keys failed: curl --token abc123 https://x"); };
  await tick(w);
  const f = fired(w);
  assert.deepEqual(f.map((e) => [e.action, e.ok]), [["type", false]]);
  assert.equal(f[0].error, "send-keys failed: curl --token *** https://x");
});

test("a rule cannot act under another rule's number", async (t) => {
  const w = world(t, { rules: [always(5, [{ rule: 1, subject: "%1", cond: "c", kind: "feed", text: "x" }])] });
  await tick(w);
  assert.deepEqual(fired(w).map((e) => e.rule), [5]);
});

test("safety: nothing is typed or Escaped into a pane with a dialog open, and a pane's root process is never killed", async (t) => {
  const acts = [
    { subject: "%3", cond: "c", kind: "type", target: "%3", text: "[Engine] nudge" },
    { subject: "%3", cond: "c", kind: "escape", target: "%3", text: "esc" },
    { subject: "%3", cond: "c", kind: "tell_lead", text: "[Engine] to the lead" },
    { subject: "run-1", cond: "c", kind: "kill", target: [11, 4242], text: "sleep 999" },
  ];
  const w = world(t, { panes: [lead({ state: "question" }), worker({ state: "permission" })], rules: [always(4, acts)] });
  await tick(w);
  // mutation: drop the dialog guard -> keys are sent; drop the root-pid guard -> [11, SIGTERM] is in the kills
  assert.deepEqual(w.keys, []);
  assert.deepEqual(w.kills, [[4242, "SIGTERM"]], "pid 11 is the lead pane's root process");
  const f = fired(w);
  assert.deepEqual(f.map((e) => [e.action, e.ok]), [["type", false], ["escape", false], ["tell_lead", false], ["kill", true]]);
  assert.match(f[0].skipped, /dialog/);
  assert.match(f[3].skipped, /11/);
});

test("mem: a rule reads its own writes within the tick, sees them committed on the next, and never another rule's", async (t) => {
  const seen = [];
  const r5 = { n: 5, check: (snap, mem, now) => {
    const m = mem.get("%1", "c");
    seen.push(m ? m.stage : null);
    mem.set("%1", "c", { since: m ? m.since : now, stage: (m ? m.stage : 0) + 1, data: "d" });
    seen.push(mem.get("%1", "c").stage);
    return [];
  } };
  const r6 = { n: 6, check: (snap, mem) => { seen.push(["r6", mem.get("%1", "c"), mem.list().length]); return []; } };
  const w = world(t, { rules: [r5, r6] });
  await tick(w);
  await tick(w);
  assert.deepEqual(seen, [null, 1, ["r6", null, 0], 1, 2, ["r6", null, 0]]);
  assert.deepEqual({ ...pt.timer(w.db, 5, "%1", "c") }, { rule: 5, subject: "%1", cond: "c", since: 1015, stage: 2, data: "d" });
});

// ---- the tick itself -------------------------------------------------------------------------------------------

test("each tick appends one watchdog_beat feed line (routine, `tick <n> panes <k>`) and no events row for it", async (t) => {
  const w = world(t);
  await tick(w);
  await tick(w);
  await tick(w);
  const beats = feedLines().filter((l) => l.kind === "watchdog_beat");
  // mutation: write the beat through db.event -> the events table has rows
  assert.deepEqual(beats.map((l) => [l.tier, l.text, l.src, l.project]), [["routine", "tick 1 panes 2", "engine", P], ["routine", "tick 2 panes 2", "engine", P], ["routine", "tick 3 panes 2", "engine", P]]);
  assert.equal(beats[2].ts, w.t);
  assert.equal(w.db.prepare("SELECT COUNT(*) AS n FROM events").get().n, 0);
});

test("the watchdog runs at most once per tick_s of the engine's clock, with one snapshot per run", async (t) => {
  const w = world(t, { rules: [always(5, [{ subject: "%1", cond: "c", kind: "feed", text: "x" }])] });
  await tick(w);
  for (let i = 0; i < 4; i++) { w.t += 3; await watchdog.tick(w.ctx, w.t); } // 12 s of core ticks
  // mutation: no throttle -> 5 spawns and 5 firings
  assert.equal(w.spawns, 1);
  assert.equal(fired(w).length, 1);
  w.t += 3;
  await watchdog.tick(w.ctx, w.t); // 15 s after the first
  assert.equal(w.spawns, 2);
});

test("no snapshot, or another project's: no rule runs, nothing is executed and no beat is written", async (t) => {
  let checks = 0;
  const w = world(t, { rules: [{ n: 5, check: () => { checks++; return [{ subject: "%1", cond: "c", kind: "type", target: "%1", text: "x" }]; } }] });
  w.snapProject = "someone-else";
  await tick(w);
  assert.equal(checks, 0);
  assert.match(w.warns.join("\n"), /someone-else/);
  const bad = engine(w, { run: () => ({ status: 1, stdout: "" }) });
  await tick(w, bad);
  assert.equal(checks, 0);
  assert.deepEqual(w.keys, []);
  assert.deepEqual(feedLines(), []);
});

test("the tick adopts the snapshot's panes into the pane table", async (t) => {
  const w = world(t);
  await tick(w);
  assert.deepEqual(pt.livePanes(w.db, P).map((r) => [r.pane, r.role, r.window]), [["%1", "lead", "claude"], ["%3", "worker", "w1"]]);
});

// fixtures/watchdog/scratch-snapshot.json is `tmux-ctl panes --json` as a real scratch server printed it (origin: the
// README beside it), so the runner is held to the producer's own field names, not only to this file's hand-built rows.
test("a captured scratch-server snapshot drives a tick", async (t) => {
  const text = fs.readFileSync(path.join(__dirname, "fixtures/watchdog/scratch-snapshot.json"), "utf8");
  const ids = JSON.parse(text).panes.map((p) => p.pane);
  assert.equal(ids.length, 2);
  const drive = async (snapText, onError = (e) => { throw e; }) => {
    const w = world(t, { rules: [always(4, ids.map((id) => ({ subject: id, cond: "probe", kind: "type", target: id, text: `to ${id}` })))] });
    await tick(w, engine(w, { project: "tt", run: () => ({ status: 0, stdout: JSON.stringify({ ...JSON.parse(snapText), ts: w.t }) }) })).catch(onError);
    const seen = { rows: pt.livePanes(w.db, "tt").map((r) => [r.pane, r.role]), typed: ids.map((id) => typed(w, id)), keys: w.keys.length };
    w.db.close(); w.env.restore();
    return seen;
  };
  const real = await drive(text);
  assert.deepEqual(real.rows, [[ids[0], "lead"], [ids[1], "teammate"]]);
  assert.deepEqual(real.typed, ids.map((id) => [`to ${id}`]));
  // the same capture with the producer's `pane` key renamed: the runner knows no pane by it (today the tick throws
  // while adopting; either way nothing is adopted and nothing is typed)
  const renamed = await drive(text.replaceAll('"pane":', '"id":'), () => {});
  assert.deepEqual([renamed.rows, renamed.keys], [[], 0]);
});

test("nothing is typed, Escaped, closed or restarted in a pane that is not in this project's snapshot", async (t) => {
  const a = (kind, extra = {}) => ({ subject: "%77", cond: kind, kind, target: "%77", text: `${kind} it`, ...extra });
  const w = world(t, { rules: [always(7, [a("type"), a("escape"), a("mcp"), a("close"), a("restart"), a("tell_lead", { subject: "%3" })])] });
  await tick(w);
  // mutation: check only for a dialog -> keys go to %77, which may be another project's pane or a bare shell
  assert.deepEqual(w.keys, []);
  assert.deepEqual(w.kills, []);
  assert.deepEqual(w.launches, []);
  assert.deepEqual(fired(w).map((e) => [e.action, e.ok, /%77 is not in this project's snapshot/.test(e.skipped || "")]),
    ["type", "escape", "mcp", "tell_lead", "close", "restart"].map((k) => [k, false, true]));
  assert.equal(events(w, "pane_close").length, 0);
});

test("a second close in one tick runs on a fresh snapshot: a dialog that opened during the first close is not typed into", async (t) => {
  const other = worker({ pane: "%4", pid: 44, window: "w2", name: "w2", session_id: "sid-w2" });
  const close = (pane) => ({ subject: pane, cond: "c", kind: "close", target: pane, text: `close ${pane}` });
  const w = world(t, { panes: [lead(), worker(), other], rules: [always(5, [close("%3"), close("%4")])] });
  const tmux = w.ctx.tmux;
  // while %3 is being closed, %4 opens a permission prompt
  w.ctx.tmux = (argv) => { if (argv[2] === "%3" && argv.includes("/exit")) other.state = "permission"; return tmux(argv); };
  await tick(w);
  // mutation: both closes on the tick's first snapshot -> `/exit` and Enter go into %4's prompt (Enter accepts it)
  assert.deepEqual(w.keys.filter((k) => k[2] === "%4"), []);
  assert.deepEqual(w.kills, [[44, "SIGTERM"]]);
  assert.deepEqual(events(w, "pane_close").map((e) => [e.pane, e.outcome]), [["%3", "exited"], ["%4", "killed"]]);
  assert.equal(w.spawns, 2, "one snapshot for the tick, one more before the second close");
});

test("a second close whose pane is gone from the fresh snapshot is not run", async (t) => {
  const close = (pane) => ({ subject: pane, cond: "c", kind: "close", target: pane, text: `close ${pane}` });
  const w = world(t, { panes: [lead(), worker(), worker({ pane: "%4", pid: 44, window: "w2", name: "w2" })], rules: [always(5, [close("%3"), close("%4")])] });
  const tmux = w.ctx.tmux;
  w.ctx.tmux = (argv) => { if (argv[2] === "%3" && argv.includes("/exit")) w.panes = w.panes.filter((x) => x.pane !== "%4"); return tmux(argv); };
  await tick(w);
  assert.deepEqual(w.keys.filter((k) => k[2] === "%4"), []);
  assert.deepEqual(w.kills, []);
  assert.deepEqual(fired(w).map((e) => [e.pane, e.action, e.ok]), [["%3", "close", true], ["%4", "close", false]]);
});

// ---- the context swap rides the tick ---------------------------------------------------------------------------

const SWAP_LINE = "[Engine] context swap: run agent-board:handoff (engine swap, no confirm)";

test("the tick runs the context swap, last, and not on a snapshot a close of this tick made old", async (t) => {
  const w = world(t, { panes: [lead({ context_tokens: 260000 }), worker()] });
  await tick(w);
  assert.deepEqual(typed(w, "%1"), [SWAP_LINE], "a lead over the soft threshold at its prompt is asked for its handoff doc");
  // a tick whose rule closes a pane: the close is awaited, so the swap waits for the next tick's snapshot
  const w2 = world(t, { panes: [lead({ context_tokens: 260000 }), worker()], rules: [always(5, [{ subject: "%3", cond: "c", kind: "close", target: "%3", text: "close w1" }])] });
  await tick(w2);
  // mutation: run the swap after a close -> the swap line is typed in the same tick
  assert.deepEqual(typed(w2, "%1"), []);
  assert.equal(events(w2, "pane_close").length, 1);
  w2.rules = [];
  await tick(w2);
  assert.deepEqual(typed(w2, "%1"), [SWAP_LINE]);
});

test("the swap's dialog ask goes through the watchdog's ask: one wait, one card, one watch_ask and one rule 1 firing", async (t) => {
  const w = world(t, { panes: [lead({ context_tokens: 400000, state: "permission", since: 0 })] });
  await tick(w); await tick(w); await tick(w);
  assert.deepEqual(waitRows(w).map((r) => [r.rule, r.subject, r.cond, r.options]), [[1, "%1", "swap-dialog", "nudge|close|leave"]]);
  // mutation: leave ctx.ask unset -> swap.js writes the wait itself, with no card
  assert.equal(w.cards.length, 1);
  assert.equal(events(w, "watch_ask").length, 1);
  assert.deepEqual(fired(w).map((e) => [e.rule, e.action, e.pane]), [[1, "ask", "%1"]]);
  assert.deepEqual(w.keys, [], "and nothing is typed into the dialog");
});

test("a close or a restart of a pane with a dialog open types nothing into it: the pane is closed by PID", async (t) => {
  const w = world(t, { panes: [lead(), worker({ state: "permission" })], rules: [always(5, [{ subject: "%3", cond: "c", kind: "close", target: "%3", text: "close w1" }])] });
  await tick(w);
  // mutation: the plain verified close -> `/exit` and Enter are typed into the permission prompt (Enter accepts it)
  assert.deepEqual(w.keys, []);
  assert.deepEqual(w.kills, [[33, "SIGTERM"]]);
  assert.deepEqual(events(w, "pane_close").map((e) => [e.pane, e.outcome, e.verified]), [["%3", "killed", true]]);
  const w2 = world(t, { panes: [lead(), worker({ state: "question" })], rules: [always(6, [{ subject: "%3", cond: "c", kind: "restart", target: "%3", text: "restart w1" }])] });
  pt.upsertPane(w2.db, { pane: "%3", project: P, session: "s", window: "w1", role: "worker", name: "w1", worktree: "/repo/wt", started_at: 1 });
  await tick(w2);
  assert.deepEqual(w2.keys.filter((k) => k[0] === "send-keys"), []);
  assert.deepEqual(w2.kills, [[33, "SIGTERM"]]);
  assert.deepEqual(events(w2, "pane_restart").map((e) => [e.old, e.outcome]), [["%3", "killed"]]);
});

// ---- ask the user once -----------------------------------------------------------------------------------------

const ASK = { subject: "%3", cond: "idle", kind: "ask", target: "%3", text: "w1 (%3) idle 30 min with work pending: 2 open tasks", options: ["nudge", "close", "leave"] };

test("ask once: the same (rule, subject, cond) on 3 ticks gives one wait, one card and one watch_ask; cleared then fired again gives a second", async (t) => {
  let on = true;
  const rule = { n: 1, check: (snap, mem) => { if (on) return [{ ...ASK }]; mem.clear("%3", "idle"); return []; } };
  const w = world(t, { rules: [rule] });
  await tick(w); await tick(w); await tick(w);
  // mutation: no dedupe in the runner -> 3 waits and 3 cards
  assert.equal(waitRows(w).length, 1);
  assert.equal(w.cards.length, 1);
  const asks = events(w, "watch_ask");
  assert.equal(asks.length, 1);
  assert.deepEqual([asks[0].rule, asks[0].pane, asks[0].cond, asks[0].wait, asks[0].options], [1, "%3", "idle", waitRows(w)[0].id, ["nudge", "close", "leave"]]);
  assert.equal(asks[0].text, "w1 (%3) idle 30 min with work pending: 2 open tasks — answer with: tmux-ctl engine signal pane:%3 nudge|close|leave");
  assert.deepEqual(fired(w).map((e) => [e.rule, e.action]), [[1, "ask"]], "one firing, not one per tick");
  assert.deepEqual([w.cards[0].id, w.cards[0].question, w.cards[0].options], [waitRows(w)[0].id, ASK.text, "nudge|close|leave"]);
  on = false;
  await tick(w); // the rule reports the condition cleared
  assert.ok(waitRows(w)[0].cleared_at, "the wait is cleared");
  on = true;
  await tick(w); await tick(w);
  // mutation: mem.clear does not clear the wait -> still one wait
  assert.equal(waitRows(w).length, 2);
  assert.equal(w.cards.length, 2);
});

test("an answered wait still covers its condition: no second ask until the rule reports it cleared", async (t) => {
  let on = true;
  const rule = { n: 1, check: (snap, mem) => { if (on) return [{ ...ASK }]; mem.clear("%3", "idle"); return []; } };
  const w = world(t, { rules: [rule] });
  await tick(w);
  assert.equal((await signal(["pane:%3", "leave"])).rc, 0);
  await tick(w); await tick(w);
  // mutation: dedupe on open waits only -> `leave` is followed by a second ask on the next tick
  assert.equal(waitRows(w).length, 1);
  assert.equal(w.cards.length, 1);
  assert.deepEqual(w.keys, [], "leave does nothing to the pane");
  on = false; await tick(w);
  on = true; await tick(w);
  assert.equal(waitRows(w).length, 2, "after the condition cleared and came back it is asked again");
});

test("pt.clearWaits clears an answered wait too: the swap's dialog ask (swap.js clears through it) is asked again for a new dialog", async (t) => {
  const w = world(t);
  const a = { rule: 1, subject: "%1", cond: "swap-dialog", kind: "ask", target: "%1", text: "a dialog is open", options: ["nudge", "close", "leave"] };
  assert.equal(waits.ask(w.ctx, a, w.t).created, true);
  assert.equal((await signal(["pane:%1", "leave"])).rc, 0);
  assert.equal(waits.ask(w.ctx, a, w.t + 1).created, false, "answered and not cleared: still covered");
  pt.clearWaits(w.db, 1, "%1", "swap-dialog", w.t + 2); // what swap.js does when the dialog goes
  // mutation: clearWaits leaves an answered wait alone -> the next dialog is never asked about
  assert.equal(waits.ask(w.ctx, a, w.t + 3).created, true);
});

test("a subject whose spec has an open park gets no ask: a job's pane, a parked spec's own item, a lead with a parked lead-run spec", async (t) => {
  const w = world(t, { panes: [lead(), worker({ pane: "%5", role: "job", name: "j1", window: "j1" })] });
  const spec = (id, runner) => edb.put(w.db, "specs", { id, position: 0, runner, state: "awaiting_you", integration: "keep", push: 0, created_at: 1, updated_at: 1 });
  const park = (id) => edb.put(w.db, "waits", { id: `${id}@1`, spec: id, step: "x", question: "q?", asked_at: 1, kind: "cannot_tell", recommendation: JSON.stringify({ option: "approve", confidence: "low", why: "w" }) });
  spec("docs/a.md", "engine"); park("docs/a.md");
  edb.put(w.db, "jobs", { id: "a:implement1:1", spec: "docs/a.md", kind: "implement", task: 1, state: "running", attempt: 1, pane: "%5" });
  w.rules = [always(5, [
    { subject: "%5", cond: "c", kind: "ask", target: "%5", text: "about the job's pane", options: ["close", "leave"] },
    { subject: "spec:docs/a.md", cond: "c", kind: "ask", text: "about the parked spec", options: ["status", "drop", "leave"] },
    { subject: "%1", cond: "c", kind: "ask", target: "%1", text: "about the lead", options: ["nudge", "close", "leave"] },
  ])];
  await tick(w);
  // mutation: drop the park check -> three waits
  assert.deepEqual(waitRows(w).map((r) => r.subject), ["%1"], "only the lead, which has no parked spec");
  assert.equal(w.cards.length, 1);
  assert.deepEqual(fired(w).map((e) => e.pane), ["%1"], "a suppressed ask is no firing");
  spec("docs/b.md", "lead"); park("docs/b.md");
  w.rules = [always(5, [{ subject: "%1", cond: "c2", kind: "ask", target: "%1", text: "about the lead again", options: ["nudge", "close", "leave"] }])];
  await tick(w);
  assert.deepEqual(waitRows(w).map((r) => r.cond), ["c"], "the lead's lead-run spec is parked: the park already asks the user");
});

// ---- engine signal pane:<id> <option> --------------------------------------------------------------------------

test("engine signal pane:<id> close answers the wait and the next tick runs a verified close; a bad option or an unknown id exits 2", async (t) => {
  let on = true;
  const w = world(t, { rules: [{ n: 1, check: () => (on ? [{ ...ASK }] : []) }] });
  await tick(w);
  const id = waitRows(w)[0].id;

  const bad = await signal(["pane:%3", "explode"]);
  assert.equal(bad.rc, 2);
  assert.match(bad.err, /explode is not an option for pane:%3 \(nudge\|close\|leave\)/);
  const unknown = await signal(["pane:%77", "close"]);
  assert.equal(unknown.rc, 2);
  assert.match(unknown.err, /no open watchdog question for pane:%77/);
  assert.equal(waitRows(w)[0].answered_at, null, "a refused signal answers nothing");

  const ok = await signal(["pane:%3", "close"]);
  assert.equal(ok.rc, 0, ok.err);
  assert.match(ok.out, /signalled pane:%3: close/);
  const row = waitRows(w)[0];
  assert.deepEqual([row.answer, row.answered_at !== null], ["close", true]);
  assert.deepEqual(events(w, "watch_answer").map((e) => [e.rule, e.pane, e.wait, e.answer]), [[1, "%3", id, "close"]]);
  assert.equal(events(w, "pane_close").length, 0, "the answer itself closes nothing: the engine's next tick does");
  assert.equal((await signal(["pane:%3", "close"])).rc, 2, "an answered wait is not open");

  await tick(w);
  // mutation: never execute pending answers -> no pane_close
  assert.deepEqual(events(w, "pane_close").map((e) => [e.pane, e.outcome, e.verified]), [["%3", "exited", true]]);
  assert.ok(typed(w, "%3").includes("/exit"));
  assert.deepEqual(fired(w).filter((e) => e.action === "close").map((e) => [e.rule, e.pane, e.wait, e.option, e.outcome]), [[1, "%3", id, "close", "exited"]]);
  await tick(w); await tick(w);
  assert.equal(events(w, "pane_close").length, 1, "an answer is executed once");
});

test("an answer is acted on only while the pane still holds the agent that was asked about", async (t) => {
  for (const [option, change] of [
    ["close", (w) => { w.panes = [lead(), worker({ pid: 999, session_id: "sid-fresh", state: "spinner" })]; }],   // the pane id, respawned with a fresh agent
    ["nudge", (w) => { w.panes = [lead(), worker({ pid: 999, session_id: "sid-fresh" })]; }],
    ["restart", (w) => { w.panes = [lead(), worker({ pid: 999, session_id: "sid-fresh" })]; }],
    ["close", (w) => { w.panes = [lead()]; }],                                                                  // the pane left the project
    ["nudge", (w) => { w.panes = [lead()]; }],
  ]) {
    const w = world(t, { rules: [always(1, [{ ...ASK, options: ["nudge", "close", "restart", "leave"] }])] });
    await tick(w);
    assert.equal((await signal(["pane:%3", option])).rc, 0);
    change(w);
    w.rules = [];
    await tick(w);
    // mutation: act on the pane id alone -> a late `close` types /exit into, then TERMs, the fresh agent (pid 999)
    assert.deepEqual(w.keys, [], option);
    assert.deepEqual(w.kills, [], option);
    assert.deepEqual(w.launches, [], option);
    const f = fired(w).filter((e) => e.option);
    assert.deepEqual(f.map((e) => [e.option, e.ok]), [[option, false]]);
    assert.match(f[0].skipped, /not in this project's snapshot|no longer the agent that was asked about/);
    await tick(w);
    assert.equal(fired(w).filter((e) => e.option).length, 1, "and it is not tried again");
    w.db.close(); w.env.restore();
  }
});

test("the ask records who was asked: the pane's pid and session id are in its watch_ask event", async (t) => {
  const w = world(t, { rules: [always(1, [ASK])] });
  await tick(w);
  assert.deepEqual(events(w, "watch_ask").map((e) => [e.pane, e.pid, e.session_id, e.state]), [["%3", 33, "sid-w", "prompt"]]);
});

test("an answer whose condition cleared before the engine acted on it does nothing", async (t) => {
  const w = world(t, { rules: [always(1, [ASK])] });
  await tick(w);
  assert.equal((await signal(["pane:%3", "close"])).rc, 0);
  waits.clear(w.db, 1, "%3", "idle", w.t);   // the agent went back to work before the next tick
  w.rules = [];
  await tick(w);
  // mutation: act on a cleared wait's answer -> a working agent is closed
  assert.deepEqual(w.keys, []);
  assert.equal(events(w, "pane_close").length, 0);
  assert.deepEqual(fired(w).filter((e) => e.option).map((e) => [e.option, e.ok, e.skipped]), [["close", false, "the condition cleared before the answer was acted on"]]);
});

test("an answer about a condition the rule itself clears on the same tick does nothing", async (t) => {
  let pending = true;   // the rule's own condition (work pending); the pane stays at its prompt throughout
  const rule = { n: 1, check: (snap, mem) => (pending ? [{ ...ASK }] : (mem.clear("%3", "idle"), [])) };
  const w = world(t, { rules: [rule] });
  await tick(w);
  assert.equal((await signal(["pane:%3", "close"])).rc, 0);
  pending = false;
  await tick(w);
  // mutation: read waits.pending before the rules run -> /exit typed into %3 and a pane_close
  assert.deepEqual(w.keys, []);
  assert.equal(events(w, "pane_close").length, 0);
  assert.deepEqual(fired(w).filter((e) => e.option).map((e) => [e.option, e.ok, e.skipped]), [["close", false, "the condition cleared before the answer was acted on"]]);
});

test("an answer about a pane whose state changed since the ask does nothing", async (t) => {
  const w = world(t, { rules: [always(1, [ASK])] });
  await tick(w);
  assert.equal((await signal(["pane:%3", "close"])).rc, 0);
  w.rules = [];
  w.panes = [lead(), worker({ state: "spinner" })];   // the agent went back to work while no engine ran
  w.t += 7200;
  await tick(w);
  // mutation: drop the state check in act.refusal -> a pane_close
  assert.deepEqual(w.keys, []);
  assert.equal(events(w, "pane_close").length, 0);
  assert.deepEqual(fired(w).filter((e) => e.option).map((e) => [e.option, e.ok, e.skipped]), [["close", false, "%3 was prompt when asked, now spinner"]]);
});

test("one answer for a pane with two questions open is acted on once", async (t) => {
  const w = world(t, { rules: [always(1, [ASK]), always(3, [{ ...ASK, cond: "flat", options: ["escape", "close", "leave"] }])] });
  await tick(w);
  assert.equal(waitRows(w).length, 2);
  assert.equal((await signal(["pane:%3", "close"])).rc, 0);
  assert.deepEqual(waitRows(w).map((r) => r.answer), ["close", "close"], "both questions are answered");
  w.rules = [];
  await tick(w);
  // mutation: one close per answered wait -> two verified closes of the same pane
  assert.equal(events(w, "pane_close").length, 1);
  assert.equal(fired(w).filter((e) => e.option).length, 1);
  await tick(w);
  assert.equal(events(w, "pane_close").length, 1);
});

test("a card that was not posted is posted on a later tick, once", async (t) => {
  const w = world(t, { rules: [always(1, [ASK])] });
  let down = true;
  w.ctx.card = (wait) => { if (down) throw new Error("desk down"); w.cards.push(wait); };
  w.ctx.carded = (wait) => w.cards.some((c) => c.id === wait.id);
  await tick(w);
  assert.equal(w.cards.length, 0);
  assert.match(w.warns.join("\n"), /card for ww-.*desk down/);
  down = false;
  await tick(w);
  // mutation: post the card only when the wait is created -> with the desk on the user never sees the question
  assert.equal(w.cards.length, 1);
  await tick(w);
  assert.equal(w.cards.length, 1);
  assert.equal(waitRows(w).length, 1);
});

test("engine signal pane:<wait id> answers that wait; with no database it exits 2", async (t) => {
  const w = world(t, { rules: [always(6, [{ subject: "%3", cond: "no-transcript", kind: "ask", target: "%3", text: "w1 has no transcript", options: ["restart", "close", "leave"] }])] });
  await tick(w);
  const id = waitRows(w)[0].id;
  assert.equal((await signal([`pane:${id}`, "leave"])).rc, 0);
  assert.equal(waitRows(w)[0].answer, "leave");
  const o = io();
  assert.equal(await cli.main(["signal", "pane:%3", "close", "--project", "no-such-project"], o), 2);
  assert.match(o.errs.join(""), /no open watchdog question for pane:%3/);
});

test("the options act: nudge types a line, escape sends Escape, restart restarts, leave does nothing; each once", async (t) => {
  const ask = (rule, cond, options) => ({ subject: "%3", cond, kind: "ask", target: "%3", text: `q ${cond}`, options });
  const w = world(t, { panes: [lead(), worker({ state: "spinner" })], rules: [
    always(1, [ask(1, "idle", ["nudge", "close", "leave"])]), always(3, [ask(3, "flat", ["escape", "close", "leave"])]),
    always(6, [ask(6, "no-transcript", ["restart", "close", "leave"])])] });
  pt.upsertPane(w.db, { pane: "%3", project: P, session: "s", window: "w1", role: "worker", name: "w1", worktree: "/repo/wt", started_at: 1 });
  await tick(w);
  assert.equal(waitRows(w).length, 3);
  assert.equal((await signal(["pane:%3", "nudge"])).rc, 0);
  assert.equal((await signal(["pane:%3", "escape"])).rc, 0);
  await tick(w);
  assert.deepEqual(typed(w, "%3"), ["[Engine] nudge from the user: q idle"]);
  assert.equal(w.keys.filter((k) => k.join(" ") === "send-keys -t %3 Escape").length, 1);
  await tick(w);
  assert.equal(typed(w, "%3").length, 1, "once");
  assert.equal((await signal(["pane:%3", "restart"])).rc, 0);
  await tick(w);
  assert.deepEqual(events(w, "pane_restart").map((e) => e.old), ["%3"]);
});

test("rule 8's options: status posts the spec's engine status lines, drop queues the spec's drop", async (t) => {
  const w = world(t, { rules: [always(8, [{ subject: "spec:docs/a.md", cond: "no-progress", kind: "ask", text: "docs/a.md: no progress for 61 min", options: ["status", "drop", "leave"] }])] });
  edb.put(w.db, "specs", { id: "docs/a.md", position: 0, runner: "engine", state: "queued", integration: "keep", push: 0, created_at: 1, updated_at: 1 });
  w.ctx.status = (spec) => `status of ${spec}`;
  await tick(w);
  assert.equal((await signal(["pane:spec:docs/a.md", "status"])).rc, 0);
  await tick(w);
  assert.deepEqual(w.posts, ["status of docs/a.md"]);
  // a second ask after the condition cleared and came back
  waits.clear(w.db, 8, "spec:docs/a.md", "no-progress", w.t);
  await tick(w);
  assert.equal((await signal(["pane:spec:docs/a.md", "drop"])).rc, 0);
  await tick(w);
  const row = w.db.prepare("SELECT * FROM inbox WHERE kind='drop'").get();
  assert.equal(row.spec, "docs/a.md");
  assert.match(JSON.parse(row.payload).outcome, /^dropped/);
  assert.deepEqual(fired(w).filter((e) => e.option).map((e) => [e.action, e.option, e.ok]), [["post", "status", true], ["drop", "drop", true]]);
});

test("the status option with no status seam posts what `engine status <spec>` prints", async (t) => {
  const w = world(t, { rules: [always(8, [{ subject: "spec:docs/a.md", cond: "no-progress", kind: "ask", text: "docs/a.md: no progress for 61 min", options: ["status", "leave"] }])] });
  edb.put(w.db, "specs", { id: "docs/a.md", position: 0, runner: "engine", state: "queued", integration: "keep", push: 0, created_at: 1, updated_at: 1 });
  await tick(w);
  assert.equal((await signal(["pane:spec:docs/a.md", "status"])).rc, 0);
  // what the CLI says of the spec now (afterwards the post itself is one of the spec's last events)
  const said = await (async () => { const out = []; await cli.main(["status", "docs/a.md", "--project", P], { out: (x) => out.push(x), err: (x) => out.push(String(x).trimEnd()), cwd: process.cwd() }); return out.join("\n"); })();
  assert.match(said, /^docs\/a\.md {2}queued/);
  await tick(w);
  assert.deepEqual(w.posts, [said]);
  assert.deepEqual(fired(w).filter((e) => e.option).map((e) => [e.action, e.option, e.ok, e.text]), [["post", "status", true, said]]);
});

// ---- the usage-limit hold --------------------------------------------------------------------------------------

test("test_limit_hold_holds_rules_1_to_3: under limit_hold, rules 1-3 and an escape from rule 4 execute nothing; rule 5's close still runs", async (t) => {
  const act = (kind, text) => ({ subject: "%3", cond: "c", kind, target: "%3", text });
  let checked = 0;
  const count = (rule) => ({ ...rule, check: (...a) => { checked++; return rule.check(...a); } });
  const w = world(t, { limit_hold: true, panes: [lead(), worker({ state: "spinner" })], rules: [
    count(always(1, [act("type", "[Engine] nudge")])), count(always(2, [act("tell_lead", "[Engine] to the lead")])),
    count(always(3, [act("escape", "esc"), { ...act("ask", "flat 60 min"), options: ["escape", "close", "leave"] }])),
    always(4, [act("escape", "esc from rule 4"), act("feed", "rule 4 still speaks")]),
    always(5, [act("close", "close w1")])] });
  await tick(w);
  // mutation: ignore limit_hold -> the nudge, the lead line, two Escapes and an ask are there
  assert.deepEqual(w.keys.filter((k) => !k.includes("/exit") && k[3] !== "Enter"), [], "no nudge, no line to the lead, no Escape");
  assert.equal(waitRows(w).length, 0, "no stall ask");
  assert.deepEqual(fired(w).map((e) => [e.rule, e.action]), [[4, "feed"], [5, "close"]], "dropped actions are no firing");
  assert.deepEqual(events(w, "pane_close").map((e) => e.pane), ["%3"]);
  assert.equal(checked, 0, "rules 1-3 are not run under the hold: their timers stay as they are");
  // not deferred: when the hold clears, the dropped Escape of rule 4 does not arrive late
  w.limit_hold = false;
  w.rules = [];
  await tick(w);
  assert.equal(w.keys.filter((k) => k.includes("Escape")).length, 0);
});

test("time under a usage-limit hold counts toward nothing: the timers of rules 1-3 start again when it lifts", async (t) => {
  // rule 3's shape: flat since `since`; one Escape once it has been flat for 30 s
  const rule3 = { n: 3, check: (snap, mem, now) => {
    const m = mem.get("%3", "flat");
    if (!m) { mem.set("%3", "flat", { since: now, stage: 0 }); return []; }
    if (m.stage === 0 && now - m.since >= 30) { mem.set("%3", "flat", { ...m, stage: 1 }); return [{ subject: "%3", cond: "flat", kind: "escape", target: "%3", text: "esc" }]; }
    return [];
  } };
  const escapes = (w) => w.keys.filter((k) => k[3] === "Escape").length;
  const w = world(t, { panes: [lead(), worker({ state: "spinner" })], rules: [rule3] });
  await tick(w);                                        // flat since now
  w.limit_hold = true;
  for (let i = 0; i < 10; i++) await tick(w);           // 150 s under the hold
  assert.equal(escapes(w), 0);
  w.limit_hold = false;
  await tick(w);
  // mutation: only skip rules 1-3 under the hold -> the timer still says "flat for 165 s" and the Escape lands on
  // an agent the moment its limit lifts
  assert.equal(escapes(w), 0, "the first tick after the hold starts the timer again");
  await tick(w);
  assert.equal(escapes(w), 0);
  await tick(w);
  assert.equal(escapes(w), 1, "30 s flat after the hold");
  // a rule the hold does not hold keeps its timer through it
  const w2 = world(t, { rules: [{ n: 5, check: (snap, mem, now) => { if (!mem.get("%3", "c")) mem.set("%3", "c", { since: now, stage: 0 }); return []; } }] });
  await tick(w2);
  const since = pt.timer(w2.db, 5, "%3", "c").since;
  w2.limit_hold = true;
  await tick(w2);
  assert.equal(pt.timer(w2.db, 5, "%3", "c").since, since);
});

test("under limit_hold an answered nudge or escape is dropped, not sent later; an answered close still runs", async (t) => {
  const ask = (rule, cond, options) => ({ subject: "%3", cond, kind: "ask", target: "%3", text: `q ${cond}`, options });
  const w = world(t, { panes: [lead(), worker({ state: "spinner" })], rules: [always(1, [ask(1, "idle", ["nudge", "close", "leave"])]), always(3, [ask(3, "flat", ["escape", "close", "leave"])])] });
  await tick(w);
  w.limit_hold = true;
  assert.equal((await signal(["pane:%3", "nudge"])).rc, 0);
  assert.equal((await signal(["pane:%3", "escape"])).rc, 0);
  await tick(w);
  w.limit_hold = false;
  await tick(w); await tick(w);
  assert.deepEqual(w.keys, [], "neither is sent under the hold, nor after it");
  assert.deepEqual(fired(w).filter((e) => e.option).map((e) => [e.action, e.ok, e.skipped]), [["type", false, "usage limit hold"], ["escape", false, "usage limit hold"]]);
  // a close the user asked for is not a nudge
  waits.clear(w.db, 1, "%3", "idle", w.t);
  await tick(w);
  w.limit_hold = true;
  assert.equal((await signal(["pane:%3", "close"])).rc, 0);
  await tick(w);
  assert.deepEqual(events(w, "pane_close").map((e) => e.pane), ["%3"]);
});

// ---- an engine restart -----------------------------------------------------------------------------------------

test("test_restart_keeps_waits_and_timers: a fresh engine object on the same db re-sends no ask and continues each timer's stage", async (t) => {
  // a three-stage rule on its own timer: seen -> (30 s) one nudge -> (30 s more) the ask, then nothing
  const rule = { n: 1, check: (snap, mem, now) => {
    const m = mem.get("%3", "idle");
    if (!m) { mem.set("%3", "idle", { since: now, stage: 0 }); return []; }
    if (m.stage === 0 && now - m.since >= 30) { mem.set("%3", "idle", { since: now, stage: 1 }); return [{ subject: "%3", cond: "idle", kind: "type", target: "%3", text: "[Engine] idle" }]; }
    if (m.stage >= 1 && now - m.since >= 30) return [{ ...ASK }];
    return [];
  } };
  const w = world(t, { rules: [rule] });
  await tick(w); await tick(w); await tick(w); // seen at 1015, nudged at 1045
  assert.deepEqual(typed(w, "%3"), ["[Engine] idle"]);
  let ctx = engine(w); // the engine restarts
  await tick(w, ctx); await tick(w, ctx); // 1060, 1075: stage 1 goes on to the ask
  // mutation: timers in memory only -> the fresh engine starts at "seen" again: a second nudge and no ask yet
  assert.deepEqual(typed(w, "%3"), ["[Engine] idle"], "the nudge is not sent a second time");
  assert.equal(waitRows(w).length, 1);
  assert.equal(w.cards.length, 1);
  ctx = engine(w); // and again, with the ask open
  await tick(w, ctx); await tick(w, ctx);
  // mutation: waits in memory only -> a second card
  assert.equal(waitRows(w).length, 1);
  assert.equal(w.cards.length, 1, "the ask is not re-sent");
  assert.equal(events(w, "watch_ask").length, 1);
  // an answer given while no engine ran is executed by the next one
  assert.equal((await signal(["pane:%3", "nudge"])).rc, 0);
  ctx = engine(w);
  await tick(w, ctx);
  assert.deepEqual(typed(w, "%3"), ["[Engine] idle", `[Engine] nudge from the user: ${ASK.text}`]);
});

// ---- the feed --------------------------------------------------------------------------------------------------

test("feed.line redacts its text before the 300-char cut", (t) => {
  const env = tmpEnv(); t.after(() => env.restore());
  const ev = (text, kind = "job_done") => ({ ts: 1, spec: "docs/superpowers/specs/2026-01-01-a-design.md", job: "a:implement1:1", kind, detail: JSON.stringify({ text }) });
  assert.equal(feed.line(P, ev("ran GITHUB_TOKEN=x make deploy")).text, "job_done: ran GITHUB_TOKEN=*** make deploy");
  // a 310-char text whose secret straddles the cut: redacted after the cut, the token's first half is no token shape and stays
  const token = `ghp_${"a1B2".repeat(9)}`;
  const text = `${"x".repeat(270)} ${token} tail`;
  assert.equal(text.length, 316);
  const line = feed.line(P, ev(text)).text;
  // mutation: cut, then redact -> the line ends with the raw `ghp_a1B2…` prefix
  assert.ok(!line.includes("ghp_"), line.slice(-60));
  assert.ok(line.includes(`${"x".repeat(20)} *** tail`), line.slice(-60));
  // the lines posted whole are redacted too
  assert.match(feed.line(P, ev("Bash: curl -H 'Authorization: Bearer abc.def' https://x — answer with: tmux-ctl engine signal s approve|deny|fail", "awaiting_you")).text, /Bearer \*\*\*/);
});

test("feed.line: the watchdog's lines and tiers", (t) => {
  const env = tmpEnv(); t.after(() => env.restore());
  const old = process.env.TC_DESK; process.env.TC_DESK = "0";
  t.after(() => { if (old === undefined) delete process.env.TC_DESK; else process.env.TC_DESK = old; });
  const ev = (kind, d) => ({ ts: 5, spec: null, job: null, kind, detail: JSON.stringify(d) });
  const nudge = feed.line(P, ev("watchdog", { rule: 1, pane: "%3", action: "type", text: "[Engine] idle 15 min with work pending: 2 open tasks", ok: true }));
  assert.deepEqual([nudge.kind, nudge.tier, nudge.text], ["watchdog", "progress", "watchdog rule 1 type %3: [Engine] idle 15 min with work pending: 2 open tasks"]);
  assert.equal(nudge.refs.rule, 1);
  // a post is the line itself, as written (rule 7's exact text), in its spec's thread
  const post = feed.line(P, { ...ev("watchdog", { rule: 7, item: "pr:12", action: "post", text: "CI red on https://x/pr/12: unit, lint", ok: true }), spec: "docs/superpowers/specs/2026-01-01-a-design.md" });
  assert.deepEqual([post.tier, post.text, post.spec], ["progress", "CI red on https://x/pr/12: unit, lint", "2026-01-01-a-design"]);
  // an ask's own firing is routine: its watch_ask line is the one that reaches the user
  assert.equal(feed.line(P, ev("watchdog", { rule: 1, pane: "%3", action: "ask", text: "q", ok: true })).tier, "routine");
  const long = `w1 (%3) idle ${"y".repeat(400)} — answer with: tmux-ctl engine signal pane:%3 nudge|close|leave`;
  const ask = feed.line(P, ev("watch_ask", { rule: 1, pane: "%3", question: "q", text: long }));
  assert.deepEqual([ask.tier, ask.text], ["decision", `watch_ask: ${long}`], "an ask is a decision line, posted whole: its answer command is at its end");
  assert.equal(feed.line(P, ev("watch_answer", { rule: 1, pane: "%3", answer: "close", text: "close" })).tier, "routine");
  const beat = feed.beat(P, 99, 7, 3);
  assert.deepEqual(beat, { ts: 99, src: "engine", project: P, spec: "", kind: "watchdog_beat", tier: "routine", text: "tick 7 panes 3", refs: {} });
});

test("feed.line: with the desk on an ask's line is routine (its card replaces it)", (t) => {
  const env = tmpEnv(); t.after(() => env.restore());
  const old = process.env.TC_DESK; delete process.env.TC_DESK;
  t.after(() => { if (old !== undefined) process.env.TC_DESK = old; });
  homeChannel(P);
  assert.equal(feed.line(P, { ts: 5, spec: null, job: null, kind: "watch_ask", detail: JSON.stringify({ rule: 1, pane: "%3", text: "q" }) }).tier, "routine");
});

test("lastFiring: a rule reads how its last action for a subject ended", async (t) => {
  const w = world(t, { rules: [always(6, [{ subject: "%3", cond: "no-transcript", kind: "restart", target: "%3", text: "no transcript" }])] });
  w.ctx.launch = () => ({ status: 1, stdout: "", stderr: "tmux-ctl: window 'w1' already exists\n" });
  assert.equal(watchdog.lastFiring(w.db, 6, "%3"), null);
  await tick(w);
  const last = watchdog.lastFiring(w.db, 6, "%3");
  assert.deepEqual([last.action, last.ok], ["restart", false]);
  assert.match(last.error, /already exists/);
});

// ---- inside the core -------------------------------------------------------------------------------------------

const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");

function mkCore(t, o = {}) {
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "wdcore-"));
  const w = { t: 1000, env, panes: o.panes || [lead(), worker()], limit_hold: false, snapProject: P, rules: o.rules || [], keys: [], kills: [], launches: [], posts: [], cards: [], warns: [], spawns: 0 };
  if (o.desk) homeChannel(P);
  const seams = { db: null, ...engine(w) };
  delete seams.db; delete seams.project; delete seams.caps; delete seams.card;
  Object.defineProperty(seams, "rules", { get: () => w.rules, enumerable: true });
  const eng = core.start({ project: P, repo: wt, backend: fake.createBackend({ script: {}, now: () => w.t }), now: () => w.t, tmuxCtl: "/nonexistent/tmux-ctl",
    tell: () => {}, notify: (s) => w.warns.push(s), sleep: async () => {}, desk: !!o.desk, watchdog: o.watchdog === undefined ? seams : o.watchdog });
  w.db = eng.db; w.eng = eng;
  w.step = async (dt = CAPS.tick_s) => { w.t += dt; await eng.tick(); };
  t.after(() => { eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return w;
}

test("core.tick runs the watchdog: a rule's firing is an event and a feed line, and the beat is in the feed; a rule's error never stops the engine", async (t) => {
  const old = process.env.TC_DESK; process.env.TC_DESK = "0";
  t.after(() => { if (old === undefined) delete process.env.TC_DESK; else process.env.TC_DESK = old; });
  const w = mkCore(t, { rules: [always(1, [{ subject: "%3", cond: "idle", kind: "type", target: "%3", text: "[Engine] idle 15 min with work pending: 2 open tasks" }, { ...ASK }]),
    { n: 9, check: () => { throw new Error("rule nine broke"); } }] });
  await w.step();
  assert.equal(w.eng.halted, null);
  assert.deepEqual(typed(w, "%3"), ["[Engine] idle 15 min with work pending: 2 open tasks"]);
  const lines = feedLines();
  assert.deepEqual(lines.filter((l) => l.kind === "watchdog").map((l) => [l.tier, l.text]),
    [["progress", "watchdog rule 1 type %3: [Engine] idle 15 min with work pending: 2 open tasks"], ["routine", `watchdog rule 1 ask %3: ${ASK.text}`]]);
  assert.deepEqual(lines.filter((l) => l.kind === "watch_ask").map((l) => [l.tier, l.text]),
    [["decision", `watch_ask: ${ASK.text} — answer with: tmux-ctl engine signal pane:%3 nudge|close|leave`]]);
  assert.deepEqual(lines.filter((l) => l.kind === "watchdog_beat").map((l) => l.text), ["tick 1 panes 2"]);
  assert.equal(w.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='engine_error'").get().n, 0);
});

test("core.start without the watchdog option runs none: no snapshot is read", async (t) => {
  const w = mkCore(t, { watchdog: false, rules: [always(5, [{ subject: "%1", cond: "c", kind: "feed", text: "x" }])] });
  await w.step(); await w.step();
  assert.equal(w.spawns, 0);
  assert.equal(fired(w).length, 0);
  assert.deepEqual(feedLines().filter((l) => l.kind === "watchdog_beat"), []);
});

test("with the desk on, a new ask is one question card in the park card's shape, and a tap on its button answers the wait", async (t) => {
  const old = process.env.TC_DESK; delete process.env.TC_DESK;
  t.after(() => { if (old !== undefined) process.env.TC_DESK = old; });
  const w = mkCore(t, { desk: true, rules: [always(1, [{ ...ASK }])] });
  await w.step(); await w.step(); await w.step();
  const cardsOf = () => feedLines().filter((l) => l.kind === "card" && l.card.type === "question");
  assert.equal(cardsOf().length, 1, "one card for three ticks of the same ask");
  const card = cardsOf()[0].card;
  assert.equal(card.text, `pane:%3: ${ASK.text}`);
  assert.deepEqual(card.buttons.map((b) => [b.label, b.custom_id]), [["nudge", `ab:desk:${card.id}:opt:0`], ["close", `ab:desk:${card.id}:opt:1`], ["leave", `ab:desk:${card.id}:opt:2`]]);
  assert.equal(feedLines().filter((l) => l.kind === "watch_ask")[0].tier, "routine", "the card replaces the line");
  const row = w.db.prepare("SELECT * FROM desk_cards WHERE id=?").get(card.id);
  assert.deepEqual([row.type, row.wait, row.options], ["question", waitRows(w)[0].id, "nudge|close|leave"]);

  inbox.insert(w.db, { source: "button", source_id: "900001", kind: "tap", payload: { custom_id: `ab:desk:${card.id}:opt:1`, message_id: "m", author_id: "1" } }, w.t);
  await w.step();
  // mutation: leave the tap to the desk's own handler -> "state changed; ask again" and no answer
  assert.equal(waitRows(w)[0].answer, "close");
  assert.deepEqual(events(w, "watch_answer").map((e) => [e.pane, e.answer, e.by]), [["%3", "close", "desk"]]);
  const replies = feedLines().filter((l) => l.kind === "card" && l.card.type === "reply").map((l) => l.card.text);
  assert.deepEqual(replies, ["answered pane:%3: close"]);
  await w.step();
  assert.deepEqual(events(w, "pane_close").map((e) => [e.pane, e.verified]), [["%3", true]]);
  // a second tap on the used card changes nothing
  inbox.insert(w.db, { source: "button", source_id: "900002", kind: "tap", payload: { custom_id: `ab:desk:${card.id}:opt:0`, message_id: "m", author_id: "1" } }, w.t);
  await w.step();
  assert.equal(waitRows(w)[0].answer, "close");
  assert.equal(feedLines().filter((l) => l.kind === "card" && l.card.type === "reply").pop().card.text, "state changed; ask again");
});

test("with the desk on, the option word in a reply to the card answers it too", async (t) => {
  const old = process.env.TC_DESK; delete process.env.TC_DESK;
  t.after(() => { if (old !== undefined) process.env.TC_DESK = old; });
  const w = mkCore(t, { desk: true, rules: [always(1, [{ ...ASK }])] });
  await w.step();
  const card = feedLines().filter((l) => l.kind === "card" && l.card.type === "question")[0].card;
  inbox.insert(w.db, { source: "user", source_id: "m1", kind: "message", payload: { text: "Leave", reply_card: card.id, message_id: "m1" } }, w.t);
  await w.step();
  assert.equal(waitRows(w)[0].answer, "leave");
});

test("with the desk on, an open question with no card gets its card on the next tick", async (t) => {
  const old = process.env.TC_DESK; delete process.env.TC_DESK;
  t.after(() => { if (old !== undefined) process.env.TC_DESK = old; });
  const w = mkCore(t, { desk: true });
  // a wait whose card was never posted (the engine died between the two, or the desk was off when it was asked)
  const made = pt.openWait(w.db, { rule: 1, subject: "%3", cond: "idle", question: ASK.text, options: "nudge|close|leave" }, w.t);
  await w.step(); await w.step();
  const cards = feedLines().filter((l) => l.kind === "card" && l.card.type === "question");
  // mutation: post a card only when the wait is created -> none
  assert.deepEqual(cards.map((l) => l.card.text), [`pane:%3: ${ASK.text}`]);
  assert.equal(w.db.prepare("SELECT COUNT(*) AS n FROM desk_cards WHERE wait=?").get(made.id).n, 1);
});

// The engine as the CLI starts it: the watchdog is on for a backend with panes and reads its snapshot with the
// engine's own tmux-ctl (`panes --json`, the session in TC_SESSION); a fake backend's engine has no watchdog.
test("the CLI's engine: the watchdog is on for claude-tmux and reads `tmux-ctl panes --json`; off for the fake backend", async (t) => {
  const env = tmpEnv(); t.after(() => env.restore());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wdcli-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const log = path.join(dir, "ctl.log");
  const stub = path.join(dir, "tmux-ctl");
  fs.writeFileSync(stub, `#!/bin/sh\necho "$TC_SESSION|$*" >> "${log}"\nif [ "$1" = panes ]; then echo '{"ts": 1015, "project": "p", "limit_hold": false, "panes": [], "runs": []}'; fi\n`, { mode: 0o755 });
  const keep = {}; for (const k of ["TC_TMUX_CTL", "TC_SESSION", "TC_DESK"]) keep[k] = process.env[k];
  t.after(() => { for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
  process.env.TC_TMUX_CTL = stub; process.env.TC_SESSION = "sess-1"; process.env.TC_DESK = "0";
  const calls = () => { try { return fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean); } catch (_) { return []; } };
  let now = 1000;
  const start = (kind) => cli.startCore({ project: P, repo: dir, out: () => {} }, {}, kind,
    { backend: fake.createBackend({ script: {}, now: () => now }), now: () => now, sleep: async () => {}, tell: () => {} });
  const fakeEng = start("fake");
  now += 15; await fakeEng.tick();
  fakeEng.stop();
  assert.deepEqual(calls().filter((c) => c.includes("panes")), [], "a fake backend's engine reads no snapshot");
  assert.deepEqual(feedLines().filter((l) => l.kind === "watchdog_beat"), []);
  const eng = start("claude-tmux");
  t.after(() => eng.stop());
  now += 15; await eng.tick();
  // mutation: startCore passes no watchdog option, or core spawns another argv -> no `panes --json` call, no beat
  assert.deepEqual(calls().filter((c) => c.includes("panes")), ["sess-1|panes --json"]);
  assert.deepEqual(feedLines().filter((l) => l.kind === "watchdog_beat").map((l) => l.text), ["tick 1 panes 0"]);
  assert.equal(eng.halted, null);
});
