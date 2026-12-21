"use strict";
// The context swap (engine/lib/engine/swap.js). Every outside effect is a ctx seam (keys, launches, kills, the clock);
// the handoff docs and the fresh agent's brief are real files in a scratch directory; one test asks the real git for a
// worktree's project root.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const { tmpEnv } = require("./engine_helpers");
const edb = require("../lib/engine/db");
const pt = require("../lib/engine/panetable");
const caps = require("../lib/engine/watch_caps");
const swap = require("../lib/engine/swap");

const CAPS = { ...caps.DEFAULTS };
const SWAP_LINE = "[Engine] context swap: run agent-board:handoff (engine swap, no confirm)";
const ROOT = "/repo";

const lead = (o = {}) => ({ pane: "%1", pid: 11, window: "claude", role: "lead", name: "claude", session: "s", session_id: "sid-l", state: "prompt", since: 0,
  asked: false, context_tokens: 100000, teammates: [], cwd: ROOT, ...o });
const worker = (o = {}) => ({ pane: "%3", pid: 33, window: "w1", role: "worker", name: "w1", session: "s", session_id: "sid-w", state: "prompt", since: 0,
  asked: false, context_tokens: 100000, teammates: [], cwd: "/repo/.claude/worktrees/w1", ...o });
const mate = (o = {}) => ({ pane: "%2", pid: 22, window: "✦ mate", role: "teammate", name: "mate", session: "s", session_id: "sid-m", state: "prompt", since: 0,
  asked: false, context_tokens: 100000, teammates: [], cwd: ROOT, ...o });

// A world: one database, a scratch directory (handoffs/, briefs/), a mutable snapshot and recording seams.
// `engine(w)` is a new engine object on the same database and directory: what an engine restart is.
function world({ snap = [], limit_hold = false, newPane = "%9", launchStatus = () => 0 } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec(edb.SCHEMA);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "swap-"));
  fs.mkdirSync(path.join(dir, "handoffs"));
  const w = { t: 1000, db, dir, snap, limit_hold, newPane, launchStatus, log: [], keys: [], kills: [], launches: [], posts: [] };
  w.cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  w.ctx = engine(w);
  return w;
}
function engine(w) {
  return {
    db: w.db, project: "p", caps: CAPS,
    run: () => ({ status: 0, stdout: JSON.stringify({ ts: w.t, project: "p", limit_hold: w.limit_hold, panes: w.snap }) }),
    clock: { now: () => w.t, sleep: async (s) => { w.t += s; } },
    tmux: (argv) => { w.keys.push(argv); w.log.push(`keys ${argv.join(" ")}`); return { status: 0 }; },
    hasPane: () => false,
    // a pane's root process lives until /exit is typed into that pane
    pidCommand: (pid) => {
      const p = w.snap.find((x) => x.pid === pid);
      return p && !w.keys.some((k) => k[2] === p.pane && k.includes("/exit")) ? "claude" : null;
    },
    kill: (pid, sig) => { w.kills.push([pid, sig]); },
    launch: (argv, env) => {
      const dry = env.TC_AGENT_DRYRUN === "1";
      const at = argv.indexOf("--brief");
      w.launches.push({ argv, env, dry, brief: at >= 0 && !dry ? fs.readFileSync(argv[at + 1], "utf8") : null });
      w.log.push(`${dry ? "dry" : "launch"} ${argv.join(" ")}`);
      const status = w.launchStatus(argv, env);
      if (status !== 0) return { status, stdout: "", stderr: "tmux-ctl: window 'w1' already exists\n" };
      const role = argv[argv.indexOf("--role") + 1];
      return { status: 0, stdout: dry ? "DRYRUN line: x\n" : `launched ${role === "lead" ? "%1" : w.newPane}\t/wt\n`, stderr: "" };
    },
    handoffs: path.join(w.dir, "handoffs"), briefDir: path.join(w.dir, "briefs"),
    rootOf: () => ROOT,
    post: (text) => { w.posts.push(text); w.log.push(`post ${text}`); },
  };
}
// One engine tick, 15 s after the last.
async function tick(w, ctx = w.ctx) { w.t += 15; return swap.tick(ctx, w.t); }
// A handoff doc written `at` (default: now) for `root`.
function writeDoc(w, name = "2026-12-07-x.md", { root = ROOT, at = w.t } = {}) {
  const f = path.join(w.dir, "handoffs", name);
  fs.writeFileSync(f, `Project: ${root}\n\n## Focus\nthe work\n`);
  fs.utimesSync(f, at, at);
  return f;
}
// the lines typed into a pane (the close's own /exit left out)
const typed = (w, pane) => w.keys.filter((k) => k[0] === "send-keys" && k[2] === pane && k[3] === "-l" && k[4] !== "/exit").map((k) => k[4]);
const real = (w) => w.launches.filter((l) => !l.dry);
const events = (w) => w.db.prepare("SELECT kind, detail FROM events ORDER BY seq").all().map((e) => { const d = JSON.parse(e.detail); delete d.rows; return { event: e.kind, ...d }; });
const swaps = (w) => events(w).filter((e) => e.event === "pane_swap");
const outcomes = (w) => swaps(w).map((e) => e.outcome);
const closes = (w) => events(w).filter((e) => e.event === "pane_close");
const waits = (w) => w.db.prepare("SELECT * FROM watch_waits ORDER BY created_at").all();
const step = (w, pane) => { const s = swap.state(w.db, pane); return s ? s.step : null; };
const promptFor = (doc) => `Read ${doc} and continue from where the previous session left off.`;

// ---- when a swap starts ----------------------------------------------------------------------------------------

// every fire / no-fire edge: [name, the pane, the other panes, the swap line is typed, the kind]
const TABLE = [
  ["soft: at its prompt, not asked, no dialog, no busy teammate", lead({ context_tokens: 260000 }), [], true, "soft"],
  ["soft: a worker too", worker({ context_tokens: 260000 }), [lead()], true, "soft"],
  ["soft: teammates all at their prompts do not hold it", lead({ context_tokens: 260000, teammates: ["mate"] }), [mate()], true, "soft"],
  ["soft: not when it asked the user a question", lead({ context_tokens: 260000, asked: true }), [], false],
  ["soft: not with a teammate mid-turn", lead({ context_tokens: 260000, teammates: ["mate"] }), [mate({ state: "spinner" })], false],
  ["soft: not while it is working", lead({ context_tokens: 260000, state: "spinner" }), [], false],
  ["soft: not with a permission dialog", lead({ context_tokens: 260000, state: "permission" }), [], false],
  ["soft: not with a question dialog", lead({ context_tokens: 260000, state: "question" }), [], false],
  ["soft: exactly 250K is not over it", lead({ context_tokens: 250000 }), [], false],
  ["below 250K nothing", lead({ context_tokens: 249999 }), [], false],
  ["an unknown context size is never over a threshold", lead({ context_tokens: null }), [], false],
  ["hard: fires though it asked a question", lead({ context_tokens: 360000, asked: true }), [], true, "hard"],
  ["hard: exactly 350K with a question asked is still the soft rule", lead({ context_tokens: 350000, asked: true }), [], false],
  ["hard: not with a teammate mid-turn", lead({ context_tokens: 360000, teammates: ["mate"] }), [mate({ state: "spinner" })], false],
  ["hard: not while it is working", lead({ context_tokens: 360000, state: "spinner" }), [], false],
  ["a job's pane is its engine job's", worker({ role: "job", context_tokens: 400000 }), [], false],
  ["a gone pane", lead({ context_tokens: 400000, state: "gone" }), [], false],
];
for (const [name, pane, others, fires, kind] of TABLE) {
  test(`table: ${name}`, async () => {
    const w = world({ snap: [pane, ...others] });
    try {
      await tick(w);
      await tick(w);
      assert.deepEqual(typed(w, pane.pane), fires ? [SWAP_LINE] : [], "the swap line, once, or nothing");
      assert.deepEqual(w.keys.filter((k) => k[2] !== pane.pane), [], "nothing typed anywhere else");
      assert.equal(step(w, pane.pane), fires ? "doc" : null);
      assert.deepEqual(swaps(w), fires ? [{ event: "pane_swap", pane: pane.pane, kind, doc: null, outcome: "asked" }] : []);
      assert.equal(real(w).length, 0);
      assert.deepEqual(closes(w), []);
    } finally { w.cleanup(); }
  });
}

test("the swap line is the exact line, followed by Enter", async () => {
  const w = world({ snap: [lead({ context_tokens: 260000 })] });
  try {
    await tick(w);
    assert.deepEqual(w.keys, [["send-keys", "-t", "%1", "-l", SWAP_LINE], ["send-keys", "-t", "%1", "Enter"]]);
  } finally { w.cleanup(); }
});

test("test_dialog_open_never_swapped: a permission or question dialog at 400K is never typed into, closed or replaced", async () => {
  for (const state of ["permission", "question"]) {
    const w = world({ snap: [lead({ context_tokens: 400000, state, since: 1000 })] });
    try {
      for (let n = 0; n < 80; n++) await tick(w);   // 20 min: past swap_dialog_s
      assert.deepEqual(w.keys, [], `${state}: no key reaches the pane`);
      assert.deepEqual(w.launches, []);
      assert.deepEqual(w.kills, []);
      assert.deepEqual(closes(w), []);
      assert.deepEqual(swaps(w), []);
      assert.equal(step(w, "%1"), null);
    } finally { w.cleanup(); }
  }
});

test("a dialog open swap_dialog_s past the hard threshold gets one rule 1 ask, and a new one only for a new dialog", async () => {
  const w = world({ snap: [lead({ context_tokens: 400000, state: "permission", since: 1000 })] });
  try {
    while (w.t + 15 < 1000 + CAPS.swap_dialog_s) await tick(w);
    assert.deepEqual(waits(w), [], "none before swap_dialog_s");
    await tick(w);
    for (let n = 0; n < 5; n++) await tick(w);
    const ws = waits(w);
    assert.equal(ws.length, 1, "one ask, however many ticks");
    assert.equal(ws[0].rule, 1);
    assert.equal(ws[0].subject, "%1");
    assert.equal(ws[0].cond, "swap-dialog");
    assert.equal(ws[0].options, "nudge|close|leave");
    assert.match(ws[0].question, /claude.*400K.*permission/);
    assert.equal(events(w).filter((e) => e.event === "watch_ask").length, 1);
    // answered: the same dialog does not ask again
    pt.answerWait(w.db, ws[0].id, "leave", w.t);
    for (let n = 0; n < 3; n++) await tick(w);
    assert.equal(waits(w).length, 1, "an answered ask is not sent again for the same dialog");
    // the dialog goes, the agent works, and a new dialog stays open as long: a second ask
    w.snap = [lead({ context_tokens: 400000, state: "spinner", since: w.t })];
    await tick(w);
    w.snap = [lead({ context_tokens: 400000, state: "question", since: w.t })];
    const opened = w.t;
    while (w.t + 15 < opened + CAPS.swap_dialog_s) await tick(w);
    assert.equal(waits(w).length, 1);
    await tick(w);
    assert.equal(waits(w).length, 2);
    assert.deepEqual(w.keys, [], "and still no key");
  } finally { w.cleanup(); }
});

test("a dialog ask left unanswered is cleared when the dialog goes", async () => {
  const w = world({ snap: [lead({ context_tokens: 400000, state: "permission", since: 0 })] });
  try {
    await tick(w);
    assert.equal(pt.openWaits(w.db).length, 1);
    w.snap = [lead({ context_tokens: 400000, state: "spinner", since: w.t })];
    await tick(w);
    assert.equal(pt.openWaits(w.db).length, 0);
  } finally { w.cleanup(); }
});

test("a dialog under the hard threshold gets no ask", async () => {
  const w = world({ snap: [lead({ context_tokens: 340000, state: "permission", since: 0 })] });
  try {
    await tick(w);
    assert.deepEqual(waits(w), []);
  } finally { w.cleanup(); }
});

// a swap under way does not hide the dialog: [the step, how the lead's swap gets there]
const AWAITING = [
  ["want", (w) => { w.snap = [lead({ context_tokens: 365000, state: "spinner" })]; swap.request(w.ctx, "%1", w.t); }],
  ["doc", async (w) => { w.snap = [lead({ context_tokens: 365000 })]; await tick(w); }],
  ["ready", (w) => { w.snap = [lead({ context_tokens: 365000, state: "spinner" })]; swap.request(w.ctx, "%1", w.t, { doc: writeDoc(w, "given.md") }); }],
];
for (const [at, enter] of AWAITING) {
  test(`a swap in step ${at}: a dialog open swap_dialog_s past the hard threshold still gets rule 1's ask, once`, async () => {
    const w = world();
    try {
      await enter(w);
      assert.equal(step(w, "%1"), at);
      const keys = w.keys.length;
      const opened = w.t;
      w.snap = [lead({ context_tokens: 365000, state: "permission", since: opened })];
      while (w.t + 15 < opened + CAPS.swap_dialog_s) await tick(w);
      assert.deepEqual(waits(w), [], "none before swap_dialog_s");
      while (w.t < opened + 3000) await tick(w);   // 50 min at the dialog
      const ws = waits(w);
      assert.equal(ws.length, 1, "one ask, however many ticks");
      assert.deepEqual([ws[0].rule, ws[0].subject, ws[0].cond, ws[0].options], [1, "%1", "swap-dialog", "nudge|close|leave"]);
      assert.match(ws[0].question, /claude.*365K.*permission/);
      assert.equal(step(w, "%1"), at, "the swap stays at its step");
      assert.equal(w.keys.length, keys, "no key reaches the pane");
      assert.deepEqual(closes(w), []);
      // the dialog goes: the ask left unanswered is cleared
      w.snap = [lead({ context_tokens: 365000, state: "spinner", since: w.t })];
      await tick(w);
      assert.equal(pt.openWaits(w.db).length, 0);
    } finally { w.cleanup(); }
  });
}

test("a swap-dialog ask left unanswered is cleared when the dialog goes and the swap closes the pane in that same tick", async () => {
  const w = world({ snap: [worker({ context_tokens: 365000 }), lead()] });
  try {
    await tick(w);                                               // the swap line is typed
    const opened = w.t;
    w.snap = [worker({ context_tokens: 365000, state: "permission", since: opened }), lead()];
    while (w.t < opened + CAPS.swap_dialog_s + 15) await tick(w);
    assert.equal(pt.openWaits(w.db).length, 1, "the ask is open");
    writeDoc(w);
    w.snap = [worker({ context_tokens: 365000 }), lead()];       // the dialog is answered, and the doc is there
    await tick(w);
    assert.deepEqual(closes(w).map((e) => e.pane), ["%3"], "closed in that tick");
    assert.deepEqual(pt.openWaits(w.db), [], "no ask stays open for a pane that is gone");
    w.snap = [worker({ pane: "%9", pid: 99, session_id: "sid-new", context_tokens: 30000 }), lead()];
    for (let n = 0; n < 3; n++) await tick(w);
    assert.equal(step(w, "%3"), null, "the swap is over");
    assert.deepEqual(pt.openWaits(w.db), []);
    assert.equal(waits(w).length, 1, "and it was the one ask");
  } finally { w.cleanup(); }
});

test("a swap-dialog ask left unanswered is cleared when the pane leaves with its swap under way", async () => {
  const w = world({ snap: [worker({ context_tokens: 365000 }), lead()] });
  try {
    await tick(w);
    const opened = w.t;
    w.snap = [worker({ context_tokens: 365000, state: "permission", since: opened }), lead()];
    while (w.t < opened + CAPS.swap_dialog_s + 15) await tick(w);
    assert.equal(pt.openWaits(w.db).length, 1, "the ask is open");
    w.snap = [lead()];                                           // the worker is closed by hand: no row for it any more
    for (let n = 0; n < 4; n++) await tick(w);
    assert.equal(step(w, "%3"), null, "its swap ended");
    assert.deepEqual(pt.openWaits(w.db), []);
  } finally { w.cleanup(); }
});

test("a pane whose swap failed gets no swap-dialog ask: the ask says a swap waits for the dialog, and none does", async () => {
  const w = world({ snap: [worker({ context_tokens: 365000 }), lead()] });
  try {
    w.ctx.pidCommand = () => "claude";   // it never leaves: the close is not verified
    await tick(w);
    writeDoc(w);
    await tick(w);
    assert.equal(step(w, "%3"), "failed");
    const opened = w.t;
    w.snap = [worker({ context_tokens: 365000, state: "permission", since: opened }), lead()];
    while (w.t < opened + CAPS.swap_dialog_s + 60) await tick(w);
    assert.deepEqual(waits(w), []);
  } finally { w.cleanup(); }
});

test("under a usage-limit hold no swap starts and nothing is asked", async () => {
  const w = world({ snap: [lead({ context_tokens: 400000 }), lead({ pane: "%5", context_tokens: 400000, state: "permission", since: 0 }),
    mate({ context_tokens: 400000 })], limit_hold: true });
  try {
    await tick(w);
    assert.deepEqual(w.keys, []);
    assert.deepEqual(waits(w), []);
    w.limit_hold = false;
    await tick(w);
    assert.deepEqual(typed(w, "%1").filter((l) => l === SWAP_LINE), [SWAP_LINE], "the hold is over: the swap starts");
  } finally { w.cleanup(); }
});

// ---- the steps -------------------------------------------------------------------------------------------------

test("doc wait: nothing is closed before the doc exists, however long; then close, start from the doc, and the refreshed line", async () => {
  const w = world({ snap: [worker({ context_tokens: 260000 }), lead()] });
  try {
    pt.upsertPane(w.db, { pane: "%3", project: "p", session: "s", window: "w1", role: "worker", name: "w1", worktree: "/wt", brief: "/b/first.md", session_id: "sid-w", started_at: 1 });
    writeDoc(w, "old.md", { at: w.t - 100 });                    // an older doc of this project: written before the line
    await tick(w);
    writeDoc(w, "other.md", { root: "/elsewhere" });             // another project's doc, written after the line
    fs.mkdirSync(path.join(w.dir, "handoffs", "drafts"));
    fs.writeFileSync(path.join(w.dir, "handoffs", "drafts", "d.md"), `Project: ${ROOT}\n`);
    w.snap = [worker({ context_tokens: 262000, state: "spinner" }), lead()];   // it writes its doc
    for (let n = 0; n < 400; n++) await tick(w);                 // 100 min: the wait has no deadline of its own
    assert.equal(step(w, "%3"), "doc");
    assert.deepEqual(closes(w), [], "no pane_close with no doc");
    assert.equal(w.keys.some((k) => k.includes("/exit")), false);
    assert.deepEqual(w.launches, []);
    assert.deepEqual(outcomes(w), ["asked"]);

    const doc = writeDoc(w);
    await tick(w);                                               // the doc is there, the agent still in its turn
    assert.deepEqual(outcomes(w), ["asked"], "the doc is looked for once its turn has ended");
    assert.equal(w.keys.some((k) => k.includes("/exit")), false, "not closed inside its turn");
    w.snap = [worker({ context_tokens: 262000 }), lead()];
    await tick(w);
    assert.deepEqual(outcomes(w), ["asked", "doc", "closed", "started"]);
    assert.deepEqual(typed(w, "%1"), [], "the refreshed line is the next tick's, from a new snapshot");
    await tick(w);

    assert.deepEqual(outcomes(w), ["asked", "doc", "closed", "started", "refreshed"]);
    assert.ok(swaps(w).slice(1).every((e) => e.doc === doc && e.kind === "soft" && e.pane === "%3"), "every later event names the doc");
    assert.deepEqual(closes(w).map((e) => [e.pane, e.verified]), [["%3", true]]);
    const [launch] = real(w);
    assert.deepEqual(launch.argv.slice(0, 8), ["tmux-ctl", "_launch", "--role", "worker", "--window", "w1", "--dir", "/wt"], "same window and worktree");
    assert.equal(launch.argv.includes("--resume"), false, "a fresh agent, not the old session");
    assert.equal(launch.env.TC_SESSION, "s");
    assert.equal(launch.brief.trim(), promptFor(doc), "the fresh agent's first message names the doc");
    assert.deepEqual(typed(w, "%1"), [`[Engine] refreshed w1: fresh agent from ${doc}`], "the lead's window gets the refreshed line");
    assert.deepEqual(w.posts, []);
    const exitAt = w.log.findIndex((l) => l.includes("/exit"));
    const launchAt = w.log.findIndex((l) => l.startsWith("launch "));
    const toldAt = w.log.findIndex((l) => l.includes("[Engine] refreshed"));
    assert.ok(exitAt >= 0 && exitAt < launchAt && launchAt < toldAt, `close, start, tell: ${w.log.join(" | ")}`);
    assert.equal(step(w, "%3"), null, "the swap is over");
    assert.ok(pt.getPane(w.db, "%3").closed_at);
    assert.equal(pt.getPane(w.db, "%9").closed_at, null);
    // the fresh agent is small again: nothing more happens
    w.snap = [worker({ pane: "%9", pid: 99, context_tokens: 30000 }), lead()];
    const before = w.keys.length;
    await tick(w);
    assert.equal(w.keys.length, before);
  } finally { w.cleanup(); }
});

test("a lead's own swap: closed and respawned in its window, and the refreshed line is posted to the project's thread", async () => {
  const w = world({ snap: [lead({ context_tokens: 360000, asked: true })] });
  try {
    await tick(w);
    const doc = writeDoc(w);
    await tick(w);
    await tick(w);
    assert.deepEqual(outcomes(w), ["asked", "doc", "closed", "started", "refreshed"]);
    assert.ok(swaps(w).every((e) => e.kind === "hard"));
    const [launch] = real(w);
    assert.deepEqual(launch.argv.slice(0, 6), ["tmux-ctl", "_launch", "--role", "lead", "--window", "claude"]);
    assert.equal(launch.argv.includes("--resume"), false);
    assert.equal(launch.argv.includes("--dir"), false, "from the session root, as every lead start");
    assert.equal(launch.brief.trim(), promptFor(doc));
    assert.deepEqual(w.posts, [`[Engine] refreshed claude: fresh agent from ${doc}`]);
    assert.deepEqual(typed(w, "%1"), [SWAP_LINE], "nothing is typed into the fresh lead");
    // held through its close, let go of after the start (restart's rule: a kill must not take the window)
    const sets = w.keys.filter((k) => k[0] === "set-option");
    assert.deepEqual(sets, [["set-option", "-p", "-t", "%1", "remain-on-exit", "on"], ["set-option", "-p", "-u", "-t", "%1", "remain-on-exit"]]);
    assert.equal(step(w, "%1"), null);
  } finally { w.cleanup(); }
});

test("a lead respawned in place is not swapped again while the snapshot still shows the old session's size for its pane", async () => {
  const w = world({ snap: [lead({ context_tokens: 360000 })] });
  try {
    await tick(w);
    writeDoc(w);
    await tick(w);
    // the same pane id, and for some ticks the old session's id and size
    for (let n = 0; n < 4; n++) await tick(w);
    assert.deepEqual(outcomes(w), ["asked", "doc", "closed", "started", "refreshed"]);
    assert.deepEqual(typed(w, "%1"), [SWAP_LINE], "the fresh lead is not asked for a handoff");
    assert.equal(real(w).length, 1);
    w.snap = [lead({ context_tokens: 20000, session_id: "sid-new" })];
    await tick(w);
    w.snap = [lead({ context_tokens: 260000, session_id: "sid-new" })];   // much later: the new session has grown
    await tick(w);
    assert.deepEqual(typed(w, "%1"), [SWAP_LINE, SWAP_LINE], "its own crossing is a new swap");
  } finally { w.cleanup(); }
});

test("a doc that is gone again when the pane is ready closes nothing", async () => {
  const w = world({ snap: [lead({ state: "spinner" })] });
  try {
    const doc = writeDoc(w, "given.md");
    swap.request(w.ctx, "%1", w.t, { doc });
    assert.equal(step(w, "%1"), "ready");
    fs.rmSync(doc);
    w.snap = [lead()];
    await tick(w);
    await tick(w);
    assert.deepEqual(closes(w), []);
    assert.equal(w.keys.some((k) => k.includes("/exit")), false);
    assert.equal(step(w, "%1"), "doc", "it waits for a doc again");
    assert.deepEqual(outcomes(w), ["doc", "doc_missing"]);
    assert.deepEqual(typed(w, "%1"), [], "and no line is typed");
  } finally { w.cleanup(); }
});

test("a pane with a dialog open when its doc is ready is not closed until the dialog is gone", async () => {
  const w = world({ snap: [lead({ context_tokens: 260000 })] });
  try {
    await tick(w);
    writeDoc(w);
    w.snap = [lead({ context_tokens: 260000, state: "permission", since: w.t })];
    for (let n = 0; n < 5; n++) await tick(w);
    assert.deepEqual(closes(w), []);
    assert.equal(w.keys.some((k) => k.includes("/exit")), false);
    w.snap = [lead({ context_tokens: 260000 })];
    await tick(w);
    assert.equal(closes(w).length, 1);
  } finally { w.cleanup(); }
});

// The close of the pane with root `pid` takes a minute (it leaves only when killed), and `during()` runs a second into it.
function slowClose(w, pid, during) {
  const alive = w.ctx.pidCommand;
  w.ctx.pidCommand = (p) => (p === pid ? (w.kills.some((k) => k[0] === pid) ? null : "claude") : alive(p));
  let ran = false;
  w.ctx.clock = { now: () => w.t, sleep: async (s) => { w.t += s; if (!ran) { ran = true; during(); } } };
}

test("after a close that took a minute, no swap line is typed by the snapshot read before it", async () => {
  const w = world({ snap: [worker({ context_tokens: 260000 }), lead()] });
  try {
    await tick(w);                                               // the worker gets the swap line
    const doc = writeDoc(w);
    w.snap = [worker({ context_tokens: 260000 }), lead({ context_tokens: 360000 })];   // the lead is over the hard threshold, at its prompt
    slowClose(w, 33, () => { w.snap = [worker({ context_tokens: 260000 }), lead({ context_tokens: 360000, state: "permission", since: w.t })]; });
    const began = w.t;
    await tick(w);
    assert.deepEqual(swaps(w).filter((e) => e.pane === "%3").map((e) => e.outcome), ["asked", "doc", "closed", "started"]);
    assert.ok(w.t - began >= 60, `the close took ${w.t - began} s`);
    assert.deepEqual(w.keys.filter((k) => k[2] === "%1"), [], "no key reaches the lead: it opened a permission dialog during the close");
    assert.equal(step(w, "%1"), null);
    w.snap = [worker({ pane: "%9", pid: 99, session_id: "sid-new", context_tokens: 30000 }), lead({ context_tokens: 360000, state: "permission", since: began + 16 })];
    for (let n = 0; n < 3; n++) await tick(w);
    assert.deepEqual(w.keys.filter((k) => k[2] === "%1"), [], "nor on the ticks after, while the dialog is open");
    // the dialog is answered: what the engine owes the lead is typed from a snapshot that shows its prompt
    w.snap = [worker({ pane: "%9", pid: 99, session_id: "sid-new", context_tokens: 30000 }), lead({ context_tokens: 360000 })];
    await tick(w);
    assert.deepEqual(typed(w, "%1"), [`[Engine] refreshed w1: fresh agent from ${doc}`, SWAP_LINE]);
  } finally { w.cleanup(); }
});

test("after a close that took a minute, no other pane is closed by the snapshot read before it", async () => {
  const w2 = (o = {}) => worker({ pane: "%4", pid: 44, window: "w2", name: "w2", session_id: "sid-w2", context_tokens: 260000, ...o });
  const w = world({ snap: [worker({ context_tokens: 260000 }), w2(), lead()] });
  try {
    await tick(w);                                               // both get the swap line
    writeDoc(w, "a.md");
    writeDoc(w, "b.md");
    slowClose(w, 33, () => { w.snap = [worker({ context_tokens: 260000 }), w2({ state: "permission", since: w.t }), lead()]; });
    await tick(w);
    assert.deepEqual(closes(w).map((e) => e.pane), ["%3"]);
    assert.deepEqual(w.keys.filter((k) => k[2] === "%4" && k[0] === "send-keys").map((k) => k[k.length - 1]), [SWAP_LINE, "Enter"],
      "no key reaches the second worker: it opened a permission dialog during the first one's close");
    assert.equal(step(w, "%4"), "doc", "its step is the next tick's, from a new snapshot");
    const one = { pane: "%9", pid: 99, session_id: "sid-new", context_tokens: 30000 };
    w.snap = [worker(one), w2({ state: "permission", since: w.t }), lead()];
    for (let n = 0; n < 3; n++) await tick(w);
    assert.deepEqual(closes(w).map((e) => e.pane), ["%3"], "not closed while its dialog is open");
    assert.equal(w.keys.some((k) => k[2] === "%4" && k.includes("/exit")), false);
    w.newPane = "%10";
    w.snap = [worker(one), w2(), lead()];
    await tick(w);
    assert.deepEqual(closes(w).map((e) => e.pane), ["%3", "%4"], "the dialog is answered: its swap goes on");
  } finally { w.cleanup(); }
});

test("a close that is not verified starts nothing, and the swap is not tried again on the same agent", async () => {
  const w = world({ snap: [worker({ context_tokens: 260000 }), lead()] });
  try {
    w.ctx.pidCommand = () => "claude";   // it never leaves
    await tick(w);
    const doc = writeDoc(w);
    await tick(w);
    assert.deepEqual(outcomes(w), ["asked", "doc", "close_failed"]);
    assert.equal(swaps(w)[2].doc, doc);
    assert.equal(real(w).length, 0);
    assert.equal(step(w, "%3"), "failed");
    assert.equal(swap.holds(w.db, "%3"), false, "the other rules see the pane again (rule 5: a close that did not take effect)");
    const n = w.keys.length;
    for (let k = 0; k < 3; k++) await tick(w);
    assert.equal(w.keys.length, n, "no second swap line, no second close");
    // the pane leaves in the end: the mark goes with it
    w.snap = [worker({ context_tokens: 260000, state: "gone" }), lead()];
    await tick(w);
    assert.equal(step(w, "%3"), null);
  } finally { w.cleanup(); }
});

test("a start the launcher would refuse is found before the close, and nothing is closed", async () => {
  const w = world({ snap: [worker({ context_tokens: 260000 }), lead()], launchStatus: () => 2 });
  try {
    await tick(w);
    writeDoc(w);
    await tick(w);
    assert.deepEqual(outcomes(w), ["asked", "doc", "failed"]);
    assert.match(swaps(w)[2].error, /already exists/);
    assert.deepEqual(closes(w), []);
    assert.equal(w.keys.some((k) => k.includes("/exit")), false);
    assert.equal(step(w, "%3"), "failed");
  } finally { w.cleanup(); }
});

test("a start that fails after the close is recorded once", async () => {
  const w = world({ snap: [worker({ context_tokens: 260000 }), lead()], launchStatus: (argv, env) => (env.TC_AGENT_DRYRUN === "1" ? 0 : 2) });
  try {
    await tick(w);
    writeDoc(w);
    await tick(w);
    await tick(w);
    assert.deepEqual(outcomes(w), ["asked", "doc", "closed", "start_failed"]);
    assert.equal(step(w, "%3"), "failed");
    assert.equal(real(w).length, 1, "not launched again on the next tick");
  } finally { w.cleanup(); }
});

test("the refreshed line waits while the lead has a dialog open", async () => {
  const w = world({ snap: [worker({ context_tokens: 260000 }), lead({ state: "question" })] });
  try {
    await tick(w);
    const doc = writeDoc(w);
    await tick(w);
    assert.deepEqual(outcomes(w), ["asked", "doc", "closed", "started"]);
    assert.equal(step(w, "%3"), "tell");
    assert.deepEqual(typed(w, "%1"), [], "never into a dialog");
    w.snap = [worker({ pane: "%9", pid: 99, context_tokens: 20000 }), lead()];
    await tick(w);
    assert.deepEqual(typed(w, "%1"), [`[Engine] refreshed w1: fresh agent from ${doc}`]);
    assert.equal(step(w, "%3"), null);
    assert.equal(real(w).length, 1);
  } finally { w.cleanup(); }
});

test("a pane that leaves before it wrote a doc ends its swap", async () => {
  const w = world({ snap: [lead({ context_tokens: 260000 })] });
  try {
    await tick(w);
    w.snap = [lead({ context_tokens: 260000, state: "gone" })];
    await tick(w);
    assert.equal(step(w, "%1"), null);
    assert.deepEqual(outcomes(w), ["asked", "gone"]);
    assert.deepEqual(w.launches, []);
  } finally { w.cleanup(); }
});

test("holds: the other rules skip a pane from its doc to the refreshed line, and not while the doc is awaited", async () => {
  const w = world({ snap: [worker({ context_tokens: 260000 }), lead({ state: "question" })] });
  try {
    assert.equal(swap.holds(w.db, "%3"), false);
    await tick(w);
    assert.equal(step(w, "%3"), "doc");
    assert.equal(swap.holds(w.db, "%3"), false, "a doc that never appears is rule 1's or rule 8's to catch");
    writeDoc(w);
    await tick(w);
    assert.equal(step(w, "%3"), "tell");
    assert.equal(swap.holds(w.db, "%3"), true);
    // a swap queued from a doc: held while the pane's turn ends
    const doc = writeDoc(w, "given.md");
    w.snap = [lead({ state: "spinner" })];
    swap.request(w.ctx, "%1", w.t, { doc });
    assert.equal(step(w, "%1"), "ready");
    assert.equal(swap.holds(w.db, "%1"), true);
  } finally { w.cleanup(); }
});

test("under a usage-limit hold a recorded swap takes no step", async () => {
  const w = world({ snap: [worker({ context_tokens: 260000 }), lead({ state: "spinner" })] });
  try {
    await tick(w);                       // %3: the line is typed
    swap.request(w.ctx, "%1", w.t);      // %1: queued, it is busy
    const doc = writeDoc(w);
    w.snap = [worker({ context_tokens: 260000 }), lead()];
    w.limit_hold = true;
    const n = w.keys.length;
    for (let k = 0; k < 3; k++) await tick(w);
    assert.equal(w.keys.length, n, "no line typed, nothing closed");
    assert.deepEqual(w.launches, []);
    assert.deepEqual([step(w, "%3"), step(w, "%1")], ["doc", "want"]);
    w.limit_hold = false;
    await tick(w);
    assert.equal(step(w, "%3"), "tell");
    assert.equal(swaps(w).find((e) => e.outcome === "doc").doc, doc);
    assert.deepEqual(typed(w, "%1"), [SWAP_LINE]);
  } finally { w.cleanup(); }
});

test("one doc starts one fresh agent: a second pane waiting for its own does not take it", async () => {
  const w2 = (o = {}) => worker({ pane: "%4", pid: 44, window: "w2", name: "w2", context_tokens: 260000, ...o });
  const w = world({ snap: [worker({ context_tokens: 260000 }), w2(), lead()] });
  try {
    await tick(w);                       // both get the line
    const doc = writeDoc(w);
    w.snap = [worker({ context_tokens: 260000 }), w2({ state: "spinner" }), lead()];
    await tick(w);                       // %3's turn has ended: the doc is its own
    assert.equal(swaps(w).find((e) => e.outcome === "doc").pane, "%3");
    w.snap = [w2(), lead()];
    for (let k = 0; k < 3; k++) await tick(w);
    assert.equal(step(w, "%4"), "doc", "it still waits for its own");
    assert.deepEqual(closes(w).map((e) => e.pane), ["%3"]);
    const own = writeDoc(w, "own.md");
    await tick(w);
    assert.deepEqual(swaps(w).filter((e) => e.outcome === "doc").map((e) => [e.pane, e.doc]), [["%3", doc], ["%4", own]]);
  } finally { w.cleanup(); }
});

test("a hold tmux refuses ends that swap with nothing closed, and the other panes still get their tick", async () => {
  const w = world({ snap: [lead({ context_tokens: 360000 }), worker({ context_tokens: 260000 })] });
  try {
    const rec = w.ctx.tmux;
    w.ctx.tmux = (argv) => { rec(argv); return argv[0] === "set-option" ? { status: 1 } : { status: 0 }; };
    await tick(w);
    writeDoc(w);
    writeDoc(w, "b.md");
    await tick(w);
    const failed = swaps(w).find((e) => e.outcome === "failed");
    assert.equal(failed.pane, "%1");
    assert.match(failed.error, /could not hold pane %1/);
    assert.equal(w.keys.some((k) => k[2] === "%1" && k.includes("/exit")), false, "the lead was not asked to exit");
    assert.equal(step(w, "%1"), "failed");
    assert.equal(step(w, "%3"), "tell", "the worker's swap went on in the same tick");
    await tick(w);
    await tick(w);
    assert.equal(w.keys.filter((k) => k[0] === "set-option").length, 1, "the failed swap is not tried again");
  } finally { w.cleanup(); }
});

test("an error in one pane's step is one warning, not the end of the tick", async () => {
  const w = world({ snap: [lead({ context_tokens: 360000 }), worker({ context_tokens: 260000 })] });
  try {
    const warned = [];
    w.ctx.warn = (m) => warned.push(m);
    const rec = w.ctx.tmux;
    w.ctx.tmux = (argv) => { if (argv[2] === "%1") throw new Error("tmux is gone"); return rec(argv); };
    await tick(w);
    assert.deepEqual(warned, ["%1: tmux is gone"]);
    assert.deepEqual(typed(w, "%3"), [SWAP_LINE]);
    assert.equal(step(w, "%1"), null, "nothing is recorded for the pane that was not typed into");
  } finally { w.cleanup(); }
});

test("an error in a recorded swap's step does not stop the swaps after it", async () => {
  const w = world({ snap: [lead({ state: "spinner" }), worker({ context_tokens: 260000 })] });
  try {
    const warned = [];
    w.ctx.warn = (m) => warned.push(m);
    await tick(w);                       // %3: the line is typed
    swap.request(w.ctx, "%1", w.t);      // %1: queued, it is busy
    writeDoc(w);
    w.snap = [lead(), worker({ context_tokens: 260000 })];
    const rec = w.ctx.tmux;
    w.ctx.tmux = (argv) => { if (argv[2] === "%1") throw new Error("tmux is gone"); return rec(argv); };
    await tick(w);
    assert.deepEqual(warned, ["%1: tmux is gone"]);
    assert.equal(step(w, "%1"), "want", "its step stays: the next tick tries again");
    assert.equal(step(w, "%3"), "tell", "the swap after it went on");
  } finally { w.cleanup(); }
});

test("a pane that left after writing its doc is still replaced from it", async () => {
  const w = world({ snap: [worker({ context_tokens: 260000 }), lead()] });
  try {
    await tick(w);
    const doc = writeDoc(w);
    w.snap = [worker({ context_tokens: 260000, state: "gone", pid: 0 }), lead()];
    await tick(w);
    assert.deepEqual(outcomes(w), ["asked", "doc", "closed", "started"]);
    assert.equal(w.keys.some((k) => k.includes("/exit")), false, "nothing to ask: it is gone");
    assert.equal(real(w)[0].brief.trim(), promptFor(doc));
  } finally { w.cleanup(); }
});

// ---- teammates -------------------------------------------------------------------------------------------------

test("a teammate over a threshold: only the swap line to its lead, once per crossing", async () => {
  const w = world({ snap: [lead({ teammates: ["mate"] }), mate({ context_tokens: 260400 })] });
  try {
    for (let n = 0; n < 5; n++) await tick(w);
    assert.deepEqual(w.keys, [["send-keys", "-t", "%1", "-l", "[Engine] swap teammate mate (context 260K)"], ["send-keys", "-t", "%1", "Enter"]]);
    assert.deepEqual(w.launches, []);
    assert.deepEqual(w.kills, []);
    assert.deepEqual(closes(w), []);
    assert.equal(step(w, "%2"), null, "a teammate has no swap of its own");
    assert.deepEqual(swaps(w), [{ event: "pane_swap", pane: "%2", kind: "soft", doc: null, outcome: "asked_lead", lead: "%1" }]);
    // the hard threshold is a second crossing
    w.snap = [lead({ teammates: ["mate"] }), mate({ context_tokens: 351000 })];
    for (let n = 0; n < 5; n++) await tick(w);
    assert.deepEqual(typed(w, "%1"), ["[Engine] swap teammate mate (context 260K)", "[Engine] swap teammate mate (context 351K)"]);
    // replaced by its lead: under the threshold, then over it again later
    w.snap = [lead({ teammates: ["mate"] }), mate({ context_tokens: 40000 })];
    await tick(w);
    w.snap = [lead({ teammates: ["mate"] }), mate({ context_tokens: 255000 })];
    for (let n = 0; n < 3; n++) await tick(w);
    assert.equal(typed(w, "%1").length, 3);
    assert.equal(typed(w, "%1")[2], "[Engine] swap teammate mate (context 255K)");
    assert.deepEqual(typed(w, "%2"), [], "the teammate itself is never typed into");
  } finally { w.cleanup(); }
});

test("a teammate whose lead has a dialog open: the line waits for the dialog to go", async () => {
  const w = world({ snap: [lead({ teammates: ["mate"], state: "permission" }), mate({ context_tokens: 260000 })] });
  try {
    for (let n = 0; n < 3; n++) await tick(w);
    assert.deepEqual(w.keys, []);
    w.snap = [lead({ teammates: ["mate"] }), mate({ context_tokens: 260000 })];
    for (let n = 0; n < 3; n++) await tick(w);
    assert.deepEqual(typed(w, "%1"), ["[Engine] swap teammate mate (context 260K)"]);
  } finally { w.cleanup(); }
});

test("a teammate with no lead is skipped, and the tick goes on to the next pane", async () => {
  const w = world({ snap: [mate({ context_tokens: 260000 }), worker({ context_tokens: 260000 })] });
  try {
    await tick(w);
    assert.deepEqual(typed(w, "%3"), [SWAP_LINE]);
    assert.deepEqual(typed(w, "%2"), []);
  } finally { w.cleanup(); }
});

// ---- an engine restart mid-swap --------------------------------------------------------------------------------

test("restart while the doc is awaited: the new engine does not type the line again and goes on from the doc", async () => {
  const w = world({ snap: [worker({ context_tokens: 260000 }), lead()] });
  try {
    await tick(w);
    const e2 = engine(w);
    await tick(w, e2);
    await tick(w, e2);
    assert.deepEqual(typed(w, "%3"), [SWAP_LINE], "once, by the first engine");
    const doc = writeDoc(w);
    await tick(w, e2);
    await tick(w, e2);
    assert.deepEqual(outcomes(w), ["asked", "doc", "closed", "started", "refreshed"]);
    assert.equal(real(w)[0].brief.trim(), promptFor(doc));
  } finally { w.cleanup(); }
});

test("restart between the close and the start: the new engine starts the fresh agent without a second close", async () => {
  const w = world({ snap: [worker({ context_tokens: 260000 }), lead()] });
  try {
    pt.upsertPane(w.db, { pane: "%3", project: "p", session: "s", window: "w1", role: "worker", name: "w1", worktree: "/wt", started_at: 1 });
    await tick(w);
    const doc = writeDoc(w);
    // the first engine dies in the start: the database as it was at that instant (the close recorded, the start not)
    const copy = path.join(w.dir, "killed.sqlite");
    w.ctx.launch = (argv, env) => {
      if (env.TC_AGENT_DRYRUN === "1") return { status: 0, stdout: "DRYRUN line: x\n", stderr: "" };
      w.db.exec(`VACUUM INTO '${copy}'`);
      return { status: 2, stdout: "", stderr: "what the dying engine did next is not in the copy\n" };
    };
    await tick(w);
    const exits = w.keys.filter((k) => k.includes("/exit")).length;
    assert.ok(exits >= 1);
    w.db = new DatabaseSync(copy);
    assert.equal(step(w, "%3"), "start");
    assert.deepEqual(outcomes(w), ["asked", "doc", "closed"]);

    w.snap = [lead()];   // the old pane went with its close
    const e2 = engine(w);
    await tick(w, e2);
    assert.equal(w.keys.filter((k) => k.includes("/exit")).length, exits, "no second close");
    assert.equal(closes(w).length, 1);
    assert.deepEqual(outcomes(w), ["asked", "doc", "closed", "started"]);
    await tick(w, e2);
    assert.deepEqual(outcomes(w), ["asked", "doc", "closed", "started", "refreshed"]);
    assert.equal(w.launches.length, 1, "one start, by the new engine");
    const [launch] = w.launches;
    assert.deepEqual(launch.argv.slice(0, 8), ["tmux-ctl", "_launch", "--role", "worker", "--window", "w1", "--dir", "/wt"], "the window and worktree recorded before the close");
    assert.equal(launch.brief.trim(), promptFor(doc));
    assert.deepEqual(typed(w, "%1"), [`[Engine] refreshed w1: fresh agent from ${doc}`]);
  } finally { w.cleanup(); }
});

test("restart with only the refreshed line owed: the new engine types it and starts nothing", async () => {
  const w = world({ snap: [worker({ context_tokens: 260000 }), lead({ state: "question" })] });
  try {
    await tick(w);
    const doc = writeDoc(w);
    await tick(w);
    assert.equal(step(w, "%3"), "tell");
    w.snap = [worker({ pane: "%9", pid: 99, context_tokens: 20000 }), lead()];
    const e2 = engine(w);
    await tick(w, e2);
    assert.equal(real(w).length, 1, "the one start, by the first engine");
    assert.deepEqual(typed(w, "%1"), [`[Engine] refreshed w1: fresh agent from ${doc}`]);
    assert.equal(step(w, "%3"), null);
  } finally { w.cleanup(); }
});

// ---- on demand -------------------------------------------------------------------------------------------------

test("request: on demand a pane under the thresholds gets the swap line at once, and the ticks do the rest", async () => {
  const w = world({ snap: [worker({ context_tokens: 50000, asked: true }), lead()] });
  try {
    const r = swap.request(w.ctx, "%3", w.t);
    assert.deepEqual(r, { pane: "%3", step: "doc", typed: true });
    assert.deepEqual(typed(w, "%3"), [SWAP_LINE]);
    assert.deepEqual(swaps(w), [{ event: "pane_swap", pane: "%3", kind: "manual", doc: null, outcome: "asked" }]);
    writeDoc(w);
    await tick(w);
    await tick(w);
    assert.deepEqual(outcomes(w), ["asked", "doc", "closed", "started", "refreshed"]);
  } finally { w.cleanup(); }
});

test("request: a busy pane is not typed into; the line is typed at its next prompt, never into a dialog", async () => {
  const w = world({ snap: [worker({ state: "spinner" }), lead()] });
  try {
    assert.deepEqual(swap.request(w.ctx, "%3", w.t), { pane: "%3", step: "want", typed: false });
    w.snap = [worker({ state: "permission" }), lead()];
    await tick(w);
    assert.deepEqual(w.keys, []);
    w.snap = [worker(), lead()];
    await tick(w);
    assert.deepEqual(typed(w, "%3"), [SWAP_LINE]);
    assert.equal(step(w, "%3"), "doc");
    assert.deepEqual(swap.request(w.ctx, "%3", w.t), { pane: "%3", step: "doc", typed: false, already: true }, "a second request changes nothing");
    assert.deepEqual(typed(w, "%3"), [SWAP_LINE]);
  } finally { w.cleanup(); }
});

test("request --doc: no swap line and no wait; the pane is swapped once its turn has ended", async () => {
  const w = world({ snap: [lead({ state: "spinner", context_tokens: 120000 })] });
  try {
    const doc = writeDoc(w, "given.md", { at: 5 });   // written long before: the doc is the caller's, not looked up
    const r = swap.request(w.ctx, "%1", w.t, { doc });
    assert.deepEqual(r, { pane: "%1", step: "ready", typed: false, doc });
    for (let n = 0; n < 3; n++) await tick(w);
    assert.deepEqual(w.keys, [], "the caller's turn is still running: nothing typed, nothing closed");
    assert.deepEqual(closes(w), []);
    w.snap = [lead({ context_tokens: 120000 })];
    await tick(w);
    await tick(w);
    assert.deepEqual(typed(w, "%1"), [], "the swap line is never typed");
    assert.deepEqual(outcomes(w), ["doc", "closed", "started", "refreshed"]);
    assert.ok(swaps(w).every((e) => e.kind === "manual" && e.doc === doc));
    assert.equal(real(w)[0].brief.trim(), promptFor(doc));
    assert.deepEqual(w.posts, [`[Engine] refreshed claude: fresh agent from ${doc}`]);
  } finally { w.cleanup(); }
});

test("request --doc on a pane whose doc is awaited gives it the doc", async () => {
  const w = world({ snap: [lead({ context_tokens: 260000 })] });
  try {
    await tick(w);
    const doc = writeDoc(w, "given.md", { at: 5 });
    assert.deepEqual(swap.request(w.ctx, "%1", w.t, { doc }), { pane: "%1", step: "ready", typed: false, doc });
    await tick(w);
    await tick(w);
    assert.deepEqual(outcomes(w), ["asked", "doc", "closed", "started", "refreshed"]);
    assert.equal(swaps(w)[1].kind, "soft", "the swap keeps its kind");
  } finally { w.cleanup(); }
});

test("request: a missing doc, an unknown pane, a job's pane and a gone pane are refused; a teammate's lead is asked", async () => {
  const w = world({ snap: [lead({ teammates: ["mate"] }), mate({ context_tokens: 123456 }), worker({ role: "job" }), worker({ pane: "%4", state: "gone" })] });
  try {
    assert.throws(() => swap.request(w.ctx, "%1", w.t, { doc: path.join(w.dir, "handoffs", "nope.md") }), (e) => e.code === "no_doc");
    assert.throws(() => swap.request(w.ctx, "%77", w.t), (e) => e.code === "unknown_pane");
    assert.throws(() => swap.request(w.ctx, "%3", w.t), (e) => e.code === "job_pane");
    assert.throws(() => swap.request(w.ctx, "%4", w.t), (e) => e.code === "gone_pane");
    assert.deepEqual(w.keys, []);
    assert.deepEqual(swap.request(w.ctx, "%2", w.t), { asked: "mate", lead: "%1" });
    assert.deepEqual(typed(w, "%1"), ["[Engine] swap teammate mate (context 123K)"]);
    assert.deepEqual(swaps(w), [{ event: "pane_swap", pane: "%2", kind: "manual", doc: null, outcome: "asked_lead", lead: "%1" }]);
  } finally { w.cleanup(); }
});

// ---- the doc lookup (A5) and the project root ------------------------------------------------------------------

test("findDoc: the newest .md of the project written at or after the line; never a draft, another project's or an older one", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "swapdoc-"));
  try {
    const put = (name, first, at) => { const f = path.join(dir, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `${first}\nbody\n`); fs.utimesSync(f, at, at); return f; };
    put("old.md", "Project: /repo", 900);
    put("other.md", "Project: /elsewhere", 1100);
    put("drafts/d.md", "Project: /repo", 1100);
    put("notes.txt", "Project: /repo", 1100);
    put("prefix.md", "Project: /repo/sub", 1100);
    assert.equal(swap.findDoc(dir, "/repo", 1000), null);
    const a = put("a.md", "Project: /repo", 1000);
    assert.equal(swap.findDoc(dir, "/repo", 1000), a, "written in the same second as the line counts");
    const b = put("b.md", "Project: /repo\r", 1200);
    assert.equal(swap.findDoc(dir, "/repo", 1000), b, "the newest");
    assert.equal(swap.findDoc(dir, "/repo", 1000, [b]), a, "not one another swap took");
    assert.equal(swap.findDoc(path.join(dir, "missing"), "/repo", 1000), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// the one real run: git itself says which repo a worker's worktree belongs to, and that is the doc's Project: line
test("real git: a worker in a worktree is matched by its main checkout's handoff doc", async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "swapgit-")));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  const git = (...a) => cp.execFileSync("git", a, { env, encoding: "utf8" });
  const w = world();
  try {
    const repo = path.join(dir, "repo");
    const wt = path.join(dir, "wt");
    fs.mkdirSync(repo);
    git("-C", repo, "init", "-q", "-b", "main");
    git("-C", repo, "-c", "user.email=t@example.com", "-c", "user.name=T", "commit", "-q", "--allow-empty", "-m", "init");
    git("-C", repo, "worktree", "add", "-q", "-b", "w1", wt);
    assert.equal(swap.projectRoot({}, wt), repo, "the worktree's project is its main checkout");
    assert.equal(swap.projectRoot({}, repo), repo);
    delete w.ctx.rootOf;   // the default: git
    w.snap = [worker({ context_tokens: 260000, cwd: wt }), lead()];
    await tick(w);
    writeDoc(w, "wt.md", { root: wt });
    await tick(w);
    assert.equal(step(w, "%3"), "doc", "a doc naming the worktree is not this project's");
    const doc = writeDoc(w, "main.md", { root: repo });
    await tick(w);
    await tick(w);
    assert.deepEqual(outcomes(w), ["asked", "doc", "closed", "started", "refreshed"]);
    assert.equal(swaps(w)[1].doc, doc);
    assert.equal(real(w)[0].argv[real(w)[0].argv.indexOf("--dir") + 1], wt, "started in the same worktree");
  } finally { w.cleanup(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("the default post writes one progress line to the project's feed", async () => {
  const env = tmpEnv();
  const w = world({ snap: [lead({ context_tokens: 360000 })] });
  try {
    delete w.ctx.post;
    await tick(w);
    const doc = writeDoc(w);
    await tick(w);
    await tick(w);
    const lines = fs.readFileSync(require("../lib/engine/paths").feedPath("p"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(lines.length, 1);
    assert.equal(lines[0].text, `[Engine] refreshed claude: fresh agent from ${doc}`);
    assert.equal(lines[0].tier, "progress");
    assert.equal(lines[0].kind, "pane_swap");
    assert.equal(lines[0].project, "p");
  } finally { w.cleanup(); env.restore(); }
});

// ---- the command line ------------------------------------------------------------------------------------------

async function cli(argv, paneCtx, cwd) {
  const { main } = require("../lib/engine/cli");
  const out = []; const err = [];
  const rc = await main(argv, { out: (s) => out.push(s), err: (s) => err.push(s), cwd, paneCtx });
  return { rc, out: out.join("\n"), err: err.join("") };
}
const seams = (w) => { const s = { ...w.ctx }; delete s.db; delete s.project; delete s.caps; return s; };

test("cli: pane swap <pane> types the swap line and records the swap for the engine to continue", async () => {
  const env = tmpEnv();
  const w = world({ snap: [worker(), lead()] });
  try {
    const r = await cli(["pane", "swap", "%3", "--project", "px"], seams(w), env.root);
    assert.equal(r.rc, 0, r.err);
    assert.equal(r.out, "swap of %3 started: asked for its handoff doc");
    assert.deepEqual(typed(w, "%3"), [SWAP_LINE]);
    const d = edb.open("px");
    try {
      assert.equal(swap.state(d, "%3").step, "doc");
      // the engine's next ticks, on the same database
      const doc = writeDoc(w);
      const eng = { ...w.ctx, db: d, project: "px" };
      for (let n = 0; n < 2; n++) { w.t += 15; await swap.tick(eng, w.t); }
      assert.equal(swap.state(d, "%3"), null);
      assert.equal(real(w)[0].brief.trim(), promptFor(doc));
    } finally { d.close(); }
    const again = await cli(["pane", "swap", "%77", "--project", "px"], seams(w), env.root);
    assert.equal(again.rc, 2);
    assert.match(again.err, /unknown pane %77/);
  } finally { w.cleanup(); env.restore(); }
});

test("cli: pane swap <pane> --doc queues the swap from that doc and returns at once", async () => {
  const env = tmpEnv();
  const w = world({ snap: [lead({ state: "spinner" })] });
  try {
    fs.writeFileSync(path.join(env.root, "h.md"), `Project: ${ROOT}\n`);
    const doc = path.join(env.root, "h.md");
    const r = await cli(["pane", "swap", "%1", "--doc", "h.md", "--project", "px"], seams(w), env.root);
    assert.equal(r.rc, 0, r.err);
    assert.equal(r.out, `swap of %1 queued from ${doc}: it is swapped when its turn ends`);
    assert.deepEqual(w.keys, []);
    assert.deepEqual(w.launches, []);
    const d = edb.open("px");
    try { assert.deepEqual([swap.state(d, "%1").step, swap.state(d, "%1").doc], ["ready", doc]); } finally { d.close(); }
    const missing = await cli(["pane", "swap", "%1", "--doc", "nope.md", "--project", "px"], seams(w), env.root);
    assert.equal(missing.rc, 2);
    assert.match(missing.err, /engine: pane: swap: no handoff doc .*nope\.md/);
  } finally { w.cleanup(); env.restore(); }
});

test("cli: pane swap of a busy pane, a teammate and a job's pane; usage errors", async () => {
  const env = tmpEnv();
  const w = world({ snap: [lead({ teammates: ["mate"] }), mate({ context_tokens: 280000 }), worker({ state: "spinner" }), worker({ pane: "%6", role: "job" })] });
  try {
    let r = await cli(["pane", "swap", "%3", "--project", "px"], seams(w), env.root);
    assert.equal(r.rc, 0, r.err);
    assert.equal(r.out, "swap of %3 queued: the swap line is typed at its next prompt");
    r = await cli(["pane", "swap", "%3", "--project", "px"], seams(w), env.root);
    assert.equal(r.rc, 0, r.err);
    assert.equal(r.out, "swap of %3 already in progress (step want)");
    r = await cli(["pane", "swap", "%2", "--project", "px"], seams(w), env.root);
    assert.equal(r.rc, 0, r.err);
    assert.equal(r.out, "asked lead to replace mate");
    assert.deepEqual(typed(w, "%1"), ["[Engine] swap teammate mate (context 280K)"]);
    r = await cli(["pane", "swap", "%6", "--project", "px"], seams(w), env.root);
    assert.equal(r.rc, 2);
    assert.match(r.err, /engine: pane: swap: %6 is a job's pane/);
    for (const argv of [["pane", "swap"], ["pane", "swap", "%3", "extra"], ["pane", "swap", "%3", "--reason", "rule 5"], ["pane", "swap", "%3", "--window", "x"],
      ["pane", "close", "%3", "--doc", "h.md"], ["pane", "restart", "%3", "--doc", "h.md"], ["pane", "swap", "%3", "--doc", ""]]) {
      r = await cli([...argv, "--project", "px"], seams(w), env.root);
      assert.equal(r.rc, 2, argv.join(" "));
      assert.match(r.err, /usage: engine pane/, argv.join(" "));
    }
    assert.match(r.err, /pane swap <pane> \[--doc <doc>\]/);
  } finally { w.cleanup(); env.restore(); }
});
