"use strict";
// engine pane start / restart. The unit tests run on canned seams (ctx.launch records the `tmux-ctl _launch` argv and
// environment, ctx.tmux the keys); the last four tests are real runs, each on its own scratch tmux server.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const { tmpEnv } = require("./engine_helpers");
const edb = require("../lib/engine/db");
const pt = require("../lib/engine/panetable");
const caps = require("../lib/engine/watch_caps");
const panes = require("../lib/engine/panes");

const CAPS = { ...caps.DEFAULTS };
const LEAKS = ["CLAUDECODE", "CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_MESSAGING_TOKEN", "CLAUDE_PID", "CLAUDE_EFFORT", "AI_AGENT", "AGENT_BOARD_LEAD"];

// A world with an injected clock, canned snapshot rows and recording seams. `log` keeps the order of keys and launches.
// The launch answers what `tmux-ctl _launch` prints; `launchStatus(argv, env)` may refuse one. A pane's process lives
// until `dies(world)` says otherwise: by default until the first /exit is typed.
const afterExit = (w) => w.keys.some((k) => k.includes("/exit"));
function world({ snap = [], newPane = "%9", root = "/wt", dies = afterExit, launchStatus = () => 0 } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec(edb.SCHEMA);
  const w = { t: 1000, log: [], keys: [], kills: [], launches: [], db };
  w.ctx = {
    db, project: "p", caps: CAPS,
    run: () => ({ status: 0, stdout: JSON.stringify({ ts: 1, project: "p", panes: snap }) }),
    clock: { now: () => w.t, sleep: async (s) => { w.t += s; } },
    tmux: (argv) => { w.keys.push(argv); w.log.push(`keys ${argv.join(" ")}`); },
    hasPane: () => false,
    pidCommand: (p) => (dies(w, p) ? null : "claude"),
    kill: (p, sig) => { w.kills.push([p, sig]); },
    launch: (argv, env) => {
      const dry = env.TC_AGENT_DRYRUN === "1";
      w.launches.push({ argv, env, dry });
      w.log.push(`${dry ? "dry" : "launch"} ${argv.join(" ")}`);
      const status = launchStatus(argv, env);
      if (status !== 0) return { status, stdout: "", stderr: "tmux-ctl: --dir '/gone' is not a directory\n" };
      return { status: 0, stdout: dry ? "DRYRUN line: x\n" : `launched ${newPane}\t${root}\n`, stderr: "" };
    },
  };
  return w;
}
const real = (w) => w.launches.filter((l) => !l.dry);
const events = (w) => w.db.prepare("SELECT kind, detail FROM events ORDER BY seq").all().map((e) => ({ kind: e.kind, ...JSON.parse(e.detail) }));
const kinds = (w) => events(w).map((e) => e.kind);
// Runs fn with the leak names set in this process, as an engine started from a Claude session would have them.
function withLeaks(fn) {
  const old = LEAKS.map((k) => [k, process.env[k]]);
  for (const k of LEAKS) process.env[k] = "leak";
  try { return fn(); } finally { for (const [k, v] of old) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}

test("start: a worker's row, its _launch argv and a pane_start event", () => {
  const w = world();
  const r = panes.start(w.ctx, { role: "worker", window: "w1", session: "s", dir: "/wt", brief: "/b/brief.md", model: "sonnet", effort: "low", env: ["A=1", "B=two words"] }, 1000);
  assert.equal(r.pane, "%9");
  assert.equal(r.window, "w1");
  assert.deepEqual(real(w).map((l) => l.argv), [["tmux-ctl", "_launch", "--role", "worker", "--window", "w1", "--dir", "/wt", "--model", "sonnet", "--effort", "low",
    "--env", "A=1", "--env", "B=two words", "--brief", "/b/brief.md"]]);
  assert.equal(real(w)[0].env.TC_SESSION, "s");
  const row = pt.getPane(w.db, "%9");
  assert.deepEqual({ ...row }, { pane: "%9", project: "p", session: "s", window: "w1", role: "worker", name: "w1", worktree: "/wt", brief: "/b/brief.md",
    session_id: null, owner: null, started_at: 1000, closed_at: null, close_outcome: null, closed_pid: null, closed_sid: null });
  const ev = events(w);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].kind, "pane_start");
  assert.equal(ev[0].pane, "%9");
  assert.equal(ev[0].role, "worker");
  assert.equal(ev[0].window, "w1");
});

test("start: a lead's row; the window defaults to claude and the worktree is the root _launch reports", () => {
  const w = world({ newPane: "%1", root: "/repo" });
  const r = panes.start(w.ctx, { role: "lead", session: "s" }, 1000);
  assert.equal(r.pane, "%1");
  assert.deepEqual(real(w)[0].argv, ["tmux-ctl", "_launch", "--role", "lead", "--window", "claude"]);
  const row = pt.getPane(w.db, "%1");
  assert.equal(row.role, "lead");
  assert.equal(row.window, "claude");
  assert.equal(row.worktree, "/repo");
  assert.equal(row.brief, null);
});

test("start: a job's row; --name, --resume and --trust reach _launch", () => {
  const w = world();
  panes.start(w.ctx, { role: "job", window: "spec·implement1", session: "s", dir: "/wt", brief: "/b.md", name: "impl", resume: "sid-7", trust: true }, 1000);
  assert.deepEqual(real(w)[0].argv, ["tmux-ctl", "_launch", "--role", "job", "--window", "spec·implement1", "--dir", "/wt", "--resume", "sid-7", "--name", "impl",
    "--trust", "--brief", "/b.md"]);
  const row = pt.getPane(w.db, "%9");
  assert.equal(row.role, "job");
  assert.equal(row.name, "impl");
  assert.equal(row.session_id, "sid-7");
});

test("start: the environment _launch gets has no leak name; a lead's has AGENT_BOARD_LEAD=1 and nothing else from the list", () => {
  const w = world();
  withLeaks(() => {
    panes.start(w.ctx, { role: "worker", window: "w1", session: "s", dir: "/wt", brief: "/b.md", launchEnv: { ENGINE_JOB: "j1", CLAUDE_CODE_FROM_CALLER: "x" } }, 1000);
    panes.start(w.ctx, { role: "lead", session: "s" }, 1000);
  });
  const [worker, lead] = real(w).map((l) => l.env);
  // one key at a time: a failure must never print an environment
  for (const k of [...LEAKS, "CLAUDE_CODE_FROM_CALLER"]) assert.equal(worker[k], undefined, `worker env has ${k}`);
  assert.equal(worker.ENGINE_JOB, "j1", "the caller's own variables for _launch pass");
  for (const k of LEAKS.filter((x) => x !== "AGENT_BOARD_LEAD")) assert.equal(lead[k], undefined, `lead env has ${k}`);
  assert.equal(lead.AGENT_BOARD_LEAD, "1");
  assert.equal(typeof worker.PATH, "string", "the rest of the environment is kept");
});

test("start: a thinker's row, its _launch argv with --thread, and no lead marker", () => {
  const w = world({ newPane: "%7", root: "/repo" });
  withLeaks(() => panes.start(w.ctx, { role: "thinker", window: "idea-one", thread: "idea:one", brief: "/b.md", session: "s" }, 1000));
  assert.deepEqual(real(w)[0].argv, ["tmux-ctl", "_launch", "--role", "thinker", "--window", "idea-one", "--thread", "idea:one", "--brief", "/b.md"]);
  assert.equal(real(w)[0].env.AGENT_BOARD_LEAD, undefined);
  const row = pt.getPane(w.db, "%7");
  assert.equal(row.role, "thinker");
  assert.equal(row.worktree, "/repo");
});

test("start: a thinker without a key in KEY_RE is refused before any launch; other roles pass no --thread", () => {
  const w = world();
  for (const thread of [undefined, "one", "idea:", "idea:One", `idea:${"a".repeat(31)}`]) {
    assert.throws(() => panes.start(w.ctx, { role: "thinker", window: "idea-one", thread, brief: "/b.md", session: "s" }, 1000), (e) => e.usage === true && /idea:/.test(e.message), String(thread));
  }
  assert.equal(w.launches.length, 0);
  panes.start(w.ctx, { role: "worker", window: "w1", session: "s", dir: "/wt", brief: "/b.md", thread: "idea:one" }, 1000);
  assert.equal(real(w)[0].argv.includes("--thread"), false);
});

test("start: a teammate or an unknown role is refused before any launch", () => {
  const w = world();
  assert.throws(() => panes.start(w.ctx, { role: "teammate", window: "✦ mate", session: "s" }, 1000), /cannot start a teammate/);
  assert.throws(() => panes.start(w.ctx, { role: "boss", window: "x", session: "s" }, 1000), /role/);
  assert.throws(() => panes.start(w.ctx, { role: "worker", session: "s" }, 1000), /window/);
  assert.equal(w.launches.length, 0);
});

test("start: a refused launch throws its message and leaves no row and no event", () => {
  const w = world({ launchStatus: () => 2 });
  assert.throws(() => panes.start(w.ctx, { role: "worker", window: "w1", session: "s", dir: "/gone", brief: "/b.md" }, 1000), /is not a directory/);
  assert.equal(pt.livePanes(w.db, "p").length, 0);
  assert.deepEqual(kinds(w), []);
});

test("start: a pane id that comes back (a lead respawned in place) reopens its closed row with the new start", () => {
  const w = world({ newPane: "%1", root: "/repo" });
  pt.upsertPane(w.db, { pane: "%1", project: "p", session: "s", window: "claude", role: "lead", session_id: "old-sid", started_at: 5 });
  pt.markClosed(w.db, "%1", "exited", 900);
  panes.start(w.ctx, { role: "lead", session: "s" }, 1000);
  const row = pt.getPane(w.db, "%1");
  assert.equal(row.closed_at, null);
  assert.equal(row.close_outcome, null);
  assert.equal(row.started_at, 1000);
  assert.equal(row.session_id, null, "the old session id is not the new pane's");
});

// a worker the engine started: its row has window, worktree, brief and (after the snapshot adopted it) a session id
function recorded(w, extra = {}) {
  pt.upsertPane(w.db, { pane: "%3", project: "p", session: "s", window: "w1", role: "worker", name: "w1", worktree: "/wt", brief: "/b/brief.md", started_at: 1, ...extra });
}
const snapWorker = { pane: "%3", pid: 4242, window: "w1", role: "worker", name: "w1", session: "s", session_id: null, state: "prompt", cwd: "/wt", teammates: [] };

test("restart: a verified close, then a start with the same window, worktree and brief, resumed from the recorded session", async () => {
  const w = world({ snap: [snapWorker] });
  recorded(w, { session_id: "sid-1" });
  const r = await panes.restart(w.ctx, "%3", w.t);
  assert.deepEqual(r, { old: "%3", pane: "%9", window: "w1", outcome: "exited", verified: true, resume: "sid-1" });
  assert.deepEqual(real(w).map((l) => l.argv), [["tmux-ctl", "_launch", "--role", "worker", "--window", "w1", "--dir", "/wt", "--resume", "sid-1", "--brief", "/b/brief.md"]]);
  assert.equal(real(w)[0].env.TC_SESSION, "s");
  const exitAt = w.log.findIndex((l) => l.includes("/exit"));
  const launchAt = w.log.findIndex((l) => l.startsWith("launch "));
  assert.ok(exitAt >= 0 && exitAt < launchAt, `the close comes before the start: ${w.log.join(" | ")}`);
  assert.deepEqual(kinds(w), ["pane_close", "pane_start", "pane_restart"]);
  const ev = events(w)[2];
  assert.equal(ev.old, "%3");
  assert.equal(ev.pane, "%9");
  assert.equal(ev.outcome, "exited");
  assert.equal(ev.resume, "sid-1");
  assert.equal(pt.getPane(w.db, "%3").close_outcome, "exited");
  assert.equal(pt.getPane(w.db, "%9").closed_at, null);
  assert.equal(pt.getPane(w.db, "%9").brief, "/b/brief.md");
});

test("restart: no --resume when no session id is recorded", async () => {
  const w = world({ snap: [snapWorker] });
  recorded(w);
  const r = await panes.restart(w.ctx, "%3", w.t);
  assert.equal(r.resume, null);
  assert.deepEqual(real(w)[0].argv, ["tmux-ctl", "_launch", "--role", "worker", "--window", "w1", "--dir", "/wt", "--brief", "/b/brief.md"]);
  assert.equal(events(w)[2].resume, null);
});

test("restart: a pane only the snapshot knows (adopted, never started here) restarts from the snapshot's window, cwd and session id", async () => {
  const w = world({ snap: [{ ...snapWorker, session_id: "sid-s" }] });
  await panes.restart(w.ctx, "%3", w.t);
  assert.deepEqual(real(w)[0].argv, ["tmux-ctl", "_launch", "--role", "worker", "--window", "w1", "--dir", "/wt", "--resume", "sid-s"]);
});

test("restart: a lead restarts in its window from the session root, not from its cwd", async () => {
  const w = world({ snap: [{ ...snapWorker, pane: "%1", window: "claude", role: "lead", name: "claude", session_id: "sid-l", cwd: "/repo/.claude/worktrees/x" }], newPane: "%1", root: "/repo" });
  const r = await panes.restart(w.ctx, "%1", w.t);
  assert.deepEqual(real(w)[0].argv, ["tmux-ctl", "_launch", "--role", "lead", "--window", "claude", "--resume", "sid-l"]);
  assert.equal(real(w)[0].env.AGENT_BOARD_LEAD, "1");
  assert.equal(r.pane, "%1");
  assert.equal(pt.getPane(w.db, "%1").closed_at, null, "the respawned pane's row is open again");
});

// a lead a launcher started with a first message (project start's greeting, restore's reboot prompt): the row keeps the file
const snapLead = { ...snapWorker, pane: "%1", window: "claude", role: "lead", name: "claude", session_id: null, cwd: "/repo" };
function recordedLead(w, extra = {}) {
  pt.upsertPane(w.db, { pane: "%1", project: "p", session: "s", window: "claude", role: "lead", name: "claude", worktree: "/repo", brief: "/st/first.md", started_at: 1, ...extra });
}

test("restart: a lead resumed from its recorded session gets no brief: its first message is not sent again", async () => {
  const w = world({ snap: [snapLead], newPane: "%1", root: "/repo" });
  recordedLead(w, { session_id: "sid-l" });   // restore's lead: started with --resume and the reboot prompt
  const r = await panes.restart(w.ctx, "%1", w.t);
  assert.equal(r.resume, "sid-l");
  // the dry run before the close and the start itself: neither names the brief
  assert.deepEqual(w.launches.map((l) => l.argv), [0, 1].map(() => ["tmux-ctl", "_launch", "--role", "lead", "--window", "claude", "--dir", "/repo", "--resume", "sid-l"]));
  const row = pt.getPane(w.db, "%1");
  assert.equal(row.brief, null, "the new row has no brief: a later restart has none to send either");
  assert.equal(row.session_id, "sid-l");
});

test("restart: a lead whose session id only the snapshot knows is resumed without its brief too", async () => {
  const w = world({ snap: [{ ...snapLead, session_id: "sid-s" }], newPane: "%1", root: "/repo" });
  recordedLead(w);   // project start's lead: started new with the greeting, its session id adopted later
  await panes.restart(w.ctx, "%1", w.t);
  assert.deepEqual(real(w)[0].argv, ["tmux-ctl", "_launch", "--role", "lead", "--window", "claude", "--dir", "/repo", "--resume", "sid-s"]);
});

test("restart: a lead with no session id to resume starts new, with its brief", async () => {
  const w = world({ snap: [snapLead], newPane: "%1", root: "/repo" });
  recordedLead(w);
  const r = await panes.restart(w.ctx, "%1", w.t);
  assert.equal(r.resume, null);
  assert.deepEqual(real(w)[0].argv, ["tmux-ctl", "_launch", "--role", "lead", "--window", "claude", "--dir", "/repo", "--brief", "/st/first.md"]);
  assert.equal(pt.getPane(w.db, "%1").brief, "/st/first.md");
});

test("restart: a launch that would be refused is found before the close, and nothing is closed", async () => {
  const w = world({ snap: [snapWorker], launchStatus: () => 2 });
  recorded(w, { worktree: "/gone" });
  await assert.rejects(panes.restart(w.ctx, "%3", w.t), /is not a directory/);
  assert.equal(w.launches.length, 1);
  assert.equal(w.launches[0].dry, true, "the check is _launch's own dry run");
  assert.deepEqual(w.keys, []);
  assert.deepEqual(kinds(w), []);
  assert.equal(pt.getPane(w.db, "%3").closed_at, null);
});

test("restart: a close that is not verified starts nothing", async () => {
  const w = world({ snap: [snapWorker], dies: () => false });
  recorded(w);
  const r = await panes.restart(w.ctx, "%3", w.t);
  assert.deepEqual(r, { old: "%3", pane: null, window: "w1", outcome: "failed", verified: false, resume: null });
  assert.equal(real(w).length, 0);
  assert.deepEqual(kinds(w), ["pane_close"]);
});

test("restart: an unknown pane throws unknown_pane", async () => {
  const w = world();
  await assert.rejects(panes.restart(w.ctx, "%77", w.t), (e) => e.code === "unknown_pane");
});

const snapTeam = [
  { pane: "%1", pid: 11, window: "claude", role: "lead", name: "claude", session: "s", state: "prompt", teammates: ["mate"] },
  { pane: "%2", pid: 22, window: "✦ mate", role: "teammate", name: "mate", session: "s", state: "prompt", teammates: [] },
];

test("restart: a teammate is not restarted; one swap line is typed into its lead, and nothing else happens", async () => {
  const w = world({ snap: snapTeam });
  const r = await panes.restart(w.ctx, "%2", w.t);
  assert.deepEqual(r, { asked: "mate", lead: "%1" });
  assert.deepEqual(w.keys, [["send-keys", "-t", "%1", "-l", "[Engine] swap teammate mate (rule 6)"], ["send-keys", "-t", "%1", "Enter"]]);
  assert.equal(w.launches.length, 0);
  assert.deepEqual(w.kills, []);
  assert.deepEqual(kinds(w), []);
});

test("restart: a teammate's reason is the caller's; its lead is the table's owner when the snapshot names none", async () => {
  const w = world({ snap: [{ ...snapTeam[0], teammates: [] }, snapTeam[1]] });
  pt.upsertPane(w.db, { pane: "%2", project: "p", session: "s", window: "✦ mate", role: "teammate", name: "mate", owner: "%1", started_at: 1 });
  await panes.restart(w.ctx, "%2", w.t, { reason: "context 260K" });
  assert.deepEqual(w.keys[0], ["send-keys", "-t", "%1", "-l", "[Engine] swap teammate mate (context 260K)"]);
  await assert.rejects(panes.restart(w.ctx, "%2", w.t, { reason: "because" }), /reason/);
  assert.equal(w.keys.length, 2, "a reason outside the three is typed nowhere");
});

test("restart: a teammate whose lead has a dialog open is not typed into", async () => {
  for (const state of ["permission", "question"]) {
    const w = world({ snap: [{ ...snapTeam[0], state }, snapTeam[1]] });
    const r = await panes.restart(w.ctx, "%2", w.t);
    assert.deepEqual(r, { asked: null, lead: "%1", held: `the lead has a ${state} dialog open` });
    assert.deepEqual(w.keys, []);
  }
});

test("restart: a teammate with no lead in the snapshot or the table throws", async () => {
  const w = world({ snap: [snapTeam[1]] });
  await assert.rejects(panes.restart(w.ctx, "%2", w.t), /no lead/);
  assert.deepEqual(w.keys, []);
});

test("restart: a job's pane is refused before anything happens: its engine job owns it", async () => {
  const w = world({ snap: [{ ...snapWorker, role: "job", window: "spec·implement1", name: "spec·implement1", session_id: "sid-j" }] });
  recorded(w, { role: "job", window: "spec·implement1", session_id: "sid-j" });
  await assert.rejects(panes.restart(w.ctx, "%3", w.t), (e) => e.code === "job_pane" && /engine job/.test(e.message));
  assert.equal(w.launches.length, 0, "not even the dry run");
  assert.deepEqual(w.keys, []);
  assert.deepEqual(kinds(w), []);
  assert.equal(pt.getPane(w.db, "%3").closed_at, null);
});

const HOLD =["set-option", "-p", "-t", "%1", "remain-on-exit", "on"];
const UNHOLD = ["set-option", "-p", "-u", "-t", "%1", "remain-on-exit"];

test("restart: a lead's pane is held through its close and let go of after the start, so a kill of its root process cannot take the window or the session", async () => {
  const w = world({ snap: [snapLead], newPane: "%1", root: "/repo" });
  await panes.restart(w.ctx, "%1", w.t);
  assert.deepEqual(w.keys.filter((k) => k[0] === "set-option"), [HOLD, UNHOLD], "restart holds and lets go; nothing else does");
  const at = (text) => w.log.findIndex((l) => l.includes(text));
  const order = [w.log.findIndex((l) => l.startsWith("dry ")), at("remain-on-exit on"), at("/exit"), w.log.findIndex((l) => l.startsWith("launch ")), at("-u -t %1 remain-on-exit")];
  assert.ok(order.every((x, k) => x >= 0 && (k === 0 || order[k - 1] < x)), `dry run, hold, close, start, let go: ${w.log.join(" | ")}`);
});

test("restart: a lead with no root pid in the snapshot is not held: its close never kills, and a held pane that leaves on /exit would read as still there", async () => {
  const w = world({ snap: [], newPane: "%1", root: "/repo" });
  pt.upsertPane(w.db, { pane: "%1", project: "p", session: "s", window: "claude", role: "lead", name: "claude", started_at: 1 });
  const r = await panes.restart(w.ctx, "%1", w.t);
  assert.equal(r.outcome, "exited");
  assert.deepEqual(w.keys, [], "no hold and no key: the pane was already gone");
  assert.equal(real(w).length, 1);
});

test("restart: when tmux refuses the hold, the lead is not closed", async () => {
  const w = world({ snap: [snapLead] });
  const rec = w.ctx.tmux;
  w.ctx.tmux = (argv) => { rec(argv); return argv[0] === "set-option" ? { status: 1 } : { status: 0 }; };
  await assert.rejects(panes.restart(w.ctx, "%1", w.t), /could not hold pane %1/);
  assert.equal(w.keys.some((k) => k.includes("/exit")), false, "nothing was asked to exit");
  assert.equal(real(w).length, 0);
  assert.deepEqual(kinds(w), []);
});

test("restart: a lead in the window claude-next restarts in claude-next", async () => {
  const w = world({ snap: [{ ...snapLead, window: "claude-next", name: "claude-next" }], newPane: "%1", root: "/repo" });
  const r = await panes.restart(w.ctx, "%1", w.t);
  assert.deepEqual(real(w)[0].argv, ["tmux-ctl", "_launch", "--role", "lead", "--window", "claude-next"]);
  assert.equal(r.window, "claude-next");
});

test("restart: a lead whose close is not verified is let go of again, and nothing starts", async () => {
  const w = world({ snap: [snapLead], dies: () => false });
  const r = await panes.restart(w.ctx, "%1", w.t);
  assert.equal(r.verified, false);
  assert.deepEqual(w.keys[0], HOLD);
  assert.deepEqual(w.keys[w.keys.length - 1], UNHOLD);
  assert.equal(real(w).length, 0);
});

test("restart: a lead whose start fails after its close is let go of too", async () => {
  const w = world({ snap: [snapLead], launchStatus: (argv, env) => (env.TC_AGENT_DRYRUN === "1" ? 0 : 2) });
  await assert.rejects(panes.restart(w.ctx, "%1", w.t), /is not a directory/);
  assert.deepEqual(w.keys[0], HOLD);
  assert.deepEqual(w.keys[w.keys.length - 1], UNHOLD);
  assert.deepEqual(kinds(w), ["pane_close"]);
});

test("restart: a worker's window is not held (its close takes the window, its start opens a new one)", async () => {
  const w = world({ snap: [snapWorker] });
  recorded(w);
  await panes.restart(w.ctx, "%3", w.t);
  assert.deepEqual(w.keys.filter((k) => k[0] === "set-option"), []);
});

// ---- the command line -------------------------------------------------------------------------------------------

async function cli(argv, paneCtx, cwd) {
  const { main } = require("../lib/engine/cli");
  const out = []; const err = [];
  const rc = await main(argv, { out: (s) => out.push(s), err: (s) => err.push(s), cwd, paneCtx });
  return { rc, out: out.join("\n"), err: err.join("") };
}

test("cli: pane start prints started <pane> in <window>, records the row and resolves the brief", async () => {
  const env = tmpEnv();
  try {
    const w = world();
    const r = await cli(["pane", "start", "--role", "worker", "--window", "w1", "--session", "s", "--dir", "/wt", "--brief", "b.md", "--model", "opus", "--effort", "high",
      "--env", "A=1", "--env", "B=2", "--name", "n1", "--resume", "sid-9", "--project", "px"], { launch: w.ctx.launch }, env.root);
    assert.equal(r.rc, 0, r.err);
    assert.equal(r.out, "started %9 in w1");
    assert.deepEqual(real(w)[0].argv, ["tmux-ctl", "_launch", "--role", "worker", "--window", "w1", "--dir", "/wt", "--resume", "sid-9", "--name", "n1", "--model", "opus",
      "--effort", "high", "--env", "A=1", "--env", "B=2", "--brief", path.join(env.root, "b.md")]);
    const d = edb.open("px");
    try {
      const row = pt.getPane(d, "%9");
      assert.equal(row.role, "worker");
      assert.equal(row.project, "px");
      assert.equal(row.brief, path.join(env.root, "b.md"));
    } finally { d.close(); }
  } finally { env.restore(); }
});

test("cli: pane start usage errors exit 2 and launch nothing", async () => {
  const env = tmpEnv();
  try {
    const w = world();
    for (const argv of [["pane", "start", "--window", "w1"], ["pane", "start", "--role", "teammate", "--window", "w1"], ["pane", "start", "--role", "worker"],
      ["pane", "start", "--role", "worker", "--window", "w1", "extra"], ["pane", "start", "--role", "worker", "--window", "w1", "--env", "nokv"], ["pane", "restart"]]) {
      const r = await cli([...argv, "--project", "px"], { launch: w.ctx.launch }, env.root);
      assert.equal(r.rc, 2, argv.join(" "));
      assert.match(r.err, /usage: engine pane/, argv.join(" "));
    }
    assert.equal(w.launches.length, 0);
  } finally { env.restore(); }
});

test("cli: pane start with a refused launch exits 1 with _launch's message", async () => {
  const env = tmpEnv();
  try {
    const w = world({ launchStatus: () => 2 });
    const r = await cli(["pane", "start", "--role", "worker", "--window", "w1", "--dir", "/gone", "--brief", "b.md", "--project", "px"], { launch: w.ctx.launch }, env.root);
    assert.equal(r.rc, 1);
    assert.match(r.err, /engine: pane: .*is not a directory/);
  } finally { env.restore(); }
});

test("cli: pane restart prints restarted <old> -> <new> (<close outcome>, resume <sid|none>)", async () => {
  const env = tmpEnv();
  try {
    const w = world({ snap: [{ ...snapWorker, session_id: "sid-1" }] });
    const seams = { ...w.ctx }; delete seams.db; delete seams.project; delete seams.caps;
    let r = await cli(["pane", "restart", "%3", "--project", "px"], seams, env.root);
    assert.equal(r.rc, 0, r.err);
    assert.equal(r.out, "restarted %3 -> %9 (exited, resume sid-1)");
    const w2 = world({ snap: [snapWorker] });
    const seams2 = { ...w2.ctx }; delete seams2.db; delete seams2.project; delete seams2.caps;
    const d = edb.open("py"); // the second project's pane has a brief in the table and no session id
    try { pt.upsertPane(d, { pane: "%3", project: "py", session: "s", window: "w1", role: "worker", worktree: "/wt", brief: "/b.md", started_at: 1 }); } finally { d.close(); }
    r = await cli(["pane", "restart", "%3", "--project", "py"], seams2, env.root);
    assert.equal(r.out, "restarted %3 -> %9 (exited, resume none)");
  } finally { env.restore(); }
});

test("cli: pane restart of a teammate exits 0 with asked lead to replace <name>; an unknown pane exits 2", async () => {
  const env = tmpEnv();
  try {
    const w = world({ snap: snapTeam });
    const seams = { ...w.ctx }; delete seams.db; delete seams.project; delete seams.caps;
    let r = await cli(["pane", "restart", "%2", "--reason", "rule 5", "--project", "px"], seams, env.root);
    assert.equal(r.rc, 0, r.err);
    assert.equal(r.out, "asked lead to replace mate");
    assert.deepEqual(w.keys[0], ["send-keys", "-t", "%1", "-l", "[Engine] swap teammate mate (rule 5)"]);
    r = await cli(["pane", "restart", "%77", "--project", "px"], seams, env.root);
    assert.equal(r.rc, 2);
    assert.match(r.err, /unknown pane %77/);
  } finally { env.restore(); }
});

test("cli: pane restart whose close is not verified exits 1 and says so", async () => {
  const env = tmpEnv();
  try {
    const w = world({ snap: [{ ...snapWorker, session_id: "sid-1" }], dies: () => false });
    const seams = { ...w.ctx }; delete seams.db; delete seams.project; delete seams.caps;
    const r = await cli(["pane", "restart", "%3", "--project", "px"], seams, env.root);
    assert.equal(r.rc, 1);
    assert.match(r.err, /restart: the close of %3 was not verified \(failed\): nothing started/);
  } finally { env.restore(); }
});

test("cli: pane restart of a job's pane exits 2 and says its engine job owns it", async () => {
  const env = tmpEnv();
  try {
    const w = world({ snap: [{ ...snapWorker, role: "job" }] });
    const seams = { ...w.ctx }; delete seams.db; delete seams.project; delete seams.caps;
    const r = await cli(["pane", "restart", "%3", "--project", "px"], seams, env.root);
    assert.equal(r.rc, 2);
    assert.match(r.err, /engine: pane: restart: %3 is a job's pane: its engine job owns it/);
    assert.equal(w.launches.length, 0);
    assert.deepEqual(w.keys, []);
  } finally { env.restore(); }
});

// ---- the real runs ----------------------------------------------------------------------------------------------

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(secs, fn) {
  const end = Date.now() + secs * 1000;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() >= end) return v;
    await sleepMs(200);
  }
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (_) { return false; } };
const DIRTY = { CLAUDECODE: "1", CLAUDE_CODE_SESSION_ID: "dummy", CLAUDE_PID: "1", CLAUDE_EFFORT: "high", AI_AGENT: "dummy", AGENT_BOARD_LEAD: "1" };

// A scratch server (-f /dev/null, its own socket) whose environment carries the leak names, as a server a Claude session
// started would, with a session `scr` (windows claude and keep) in a scratch repo whose run-caps.json scales the close's
// timers to 1 s. The engine CLI and tmux-ctl run for real against it. -> null when tmux or zsh is missing.
//   fakes: `ignores` is tools/tests/fixtures/fake_claude_tui.zsh (it ignores /exit); `exits` leaves on /exit, as claude does.
//   dump(tag, script): a command that writes its environment's names (never values) to names.<tag>.<its own pid>, then
//   becomes the fake claude.
//   cleanup(): kills the server, then by pid any fake this run started, and asserts none is left.
function scratch() {
  const local = path.join(process.env.HOME || "", ".local/bin/tmux");
  const bin = process.env.TC_TMUX || (fs.existsSync(local) ? local : "tmux");   // tmux-ctl's own order (bin/_tc_bins.zsh)
  const zsh = cp.spawnSync("/bin/sh", ["-c", "command -v zsh"], { encoding: "utf8" }).stdout.trim();
  if (cp.spawnSync(bin, ["-V"]).status !== 0 || !zsh) return null;
  const root = path.resolve(__dirname, "../..");
  const dir = fs.realpathSync(fs.mkdtempSync("/tmp/ps10-"));
  const repo = path.join(dir, "repo");
  const sock = `ps10${process.pid}${Math.random().toString(36).slice(2, 6)}`;
  const mark = `ps10fake-${process.pid}`;
  const engineDir = path.join(dir, "eng");
  // this process may itself run inside a Claude session and an engine job: none of its variables reach the scratch run
  const env = { ...process.env, TMUX_TMPDIR: dir, TC_STATE: path.join(dir, "st"), TC_ENGINE_DIR: engineDir, TC_TMUX: bin, SHELL: zsh,
    ZDOTDIR: path.join(dir, "zdot"), CLAUDE_CONFIG_DIR: path.join(dir, "cc"), TC_DESK: "0", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  if (bin.includes("/")) env.PATH = `${path.dirname(bin)}:${env.PATH}`;   // panes.js runs `tmux` from PATH: the same binary
  for (const k of Object.keys(env)) {
    if (LEAKS.includes(k) || k.startsWith("CLAUDE_CODE_") || k.startsWith("ENGINE_") || ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "TC_SESSION", "TC_PROJECT",
      "TC_ROLE", "TC_AGENT_CMD", "TC_LEAD_CMD", "TC_AGENT_DRYRUN", "AGENT_BOARD"].includes(k)) delete env[k];
  }
  const tm = (...a) => cp.spawnSync(bin, ["-L", sock, "-f", "/dev/null", ...a], { env, encoding: "utf8" });
  const s = { dir, repo, mark, tm, ignores: path.join(root, "tools/tests/fixtures/fake_claude_tui.zsh"), exits: path.join(dir, "exits.zsh") };
  s.fakePids = (tag) => fs.readdirSync(dir).map((f) => /^names\.([a-z]+)\.(\d+)$/.exec(f)).filter((m) => m && (!tag || m[1] === tag)).map((m) => Number(m[2]));
  s.cleanup = async () => {
    const pids = s.fakePids();
    tm("kill-server");
    await until(10, () => pids.every((p) => !alive(p)));
    for (const p of pids) if (alive(p)) { try { process.kill(p, "SIGKILL"); } catch (_) { /* gone */ } }   // only the fakes this run started, by pid
    const left = pids.filter(alive);
    const server = tm("list-sessions").status;
    fs.rmSync(dir, { recursive: true, force: true });
    assert.deepEqual(left, [], "no fake left running");
    assert.notEqual(server, 0, "the scratch server is gone");
  };
  try {
    fs.mkdirSync(path.join(dir, "zdot"));
    fs.writeFileSync(path.join(dir, "zdot/.zshenv"), "unsetopt GLOBAL_RCS\n");
    fs.writeFileSync(path.join(dir, "zdot/.zshrc"), "");
    fs.mkdirSync(path.join(repo, "docs/superpowers"), { recursive: true });
    cp.execFileSync("git", ["-C", repo, "init", "-q", "-b", "main"], { env });
    cp.execFileSync("git", ["-C", repo, "-c", "user.email=t@example.com", "-c", "user.name=T", "commit", "-q", "--allow-empty", "-m", "init"], { env });
    fs.writeFileSync(path.join(repo, "docs/superpowers/run-caps.json"), JSON.stringify({ watchdog: { r5_close_s: 1, r4_kill_grace_s: 1 } }));
    fs.writeFileSync(path.join(dir, "brief.md"), "Goal: the scratch run of engine pane start.\n");
    fs.symlinkSync(zsh, path.join(dir, "claude"));   // ps calls the fakes claude
    fs.writeFileSync(s.exits, "buf=\nwhile read -rsk1 c; do\n  if [[ \"$c\" == $'\\r' || \"$c\" == $'\\n' ]]; then [[ \"$buf\" == /exit ]] && exit 0; buf=\n  else buf+=\"$c\"; fi\ndone\n");
    const r = tm("new-session", "-d", "-s", "scr", "-n", "claude", "-x", "200", "-y", "50", "-c", repo);
    assert.equal(r.status, 0, r.stderr);
    tm("new-window", "-d", "-t", "=scr:", "-n", "keep", "-c", repo);
    for (const [k, v] of Object.entries(DIRTY)) tm("set-environment", "-g", k, v);
    const sockPath = tm("display", "-p", "#{socket_path}").stdout.trim();
    s.dump = (tag, script) => `/bin/sh -c 'env | cut -d= -f1 | sort > ${dir}/n.${tag}.$$ && mv ${dir}/n.${tag}.$$ ${dir}/names.${tag}.$$; ` +
      `printf %s "$AGENT_BOARD_LEAD" > ${dir}/leadval.${tag}; exec ${dir}/claude -f ${script} ${mark}'`;
    // the caller's environment is dirty too. `lead`: the script a started lead runs
    s.ctl = (session, lead = s.ignores) => ({ ...env, ...DIRTY, TMUX: `${sockPath},0,0`, TC_SESSION: session, TC_AGENT_CMD: s.dump("w", s.ignores), TC_LEAD_CMD: s.dump("lead", lead) });
    s.engine = (ctlEnv, ...a) => cp.spawnSync(process.execPath, [path.join(root, "engine/bin/engine.js"), "pane", ...a, "--project", ctlEnv.TC_SESSION], { env: ctlEnv, cwd: repo, encoding: "utf8", timeout: 120000 });
    s.names = (tag) => fs.readdirSync(dir).filter((f) => f.startsWith(`names.${tag}.`)).sort();
    s.windows = (session) => tm("list-panes", "-s", "-t", `=${session}`, "-F", "#{window_name}\t#{pane_id}").stdout.trim().split("\n").map((l) => l.split("\t"));
    s.rows = (project) => {
      const d = new DatabaseSync(path.join(engineDir, `${project}.sqlite`));
      try { return { panes: d.prepare("SELECT * FROM panes").all(), kinds: d.prepare("SELECT kind FROM events ORDER BY seq").all().map((e) => e.kind) }; } finally { d.close(); }
    };
    // the snapshot lists the pane with this role and a root pid: what a restart needs to see
    s.snapSees = (ctlEnv, pane, role) => until(30, () => {
      const o = cp.spawnSync(path.join(root, "bin/tmux-ctl"), ["panes", "--json"], { env: ctlEnv, cwd: repo, encoding: "utf8" });
      try { return JSON.parse(o.stdout).panes.some((x) => x.pane === pane && x.role === role && x.pid > 0); } catch (_) { return false; }
    });
    return s;
  } catch (e) {
    tm("kill-server");
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

// `engine pane start --role worker` runs the fake TUI (TC_AGENT_CMD) through the real tmux-ctl _launch; `engine pane
// restart` closes it for real (it ignores /exit, so the close ends in a kill by PID) and starts it again;
// `engine pane start --role lead` respawns the claude window's pane in place (TC_LEAD_CMD).
test("real run: start a worker, restart it and start a lead on a scratch tmux server", { timeout: 180000 }, async (t) => {
  const s = scratch();
  if (!s) return t.skip("tmux or zsh is missing");
  const { dir, repo, tm } = s;
  try {
    assert.match(tm("show-environment", "-g", "CLAUDECODE").stdout, /^CLAUDECODE=1/, "control: the server's environment has the leak name");
    const ctl = s.ctl("scr");

    // 1. start a worker
    let r = s.engine(ctl, "start", "--role", "worker", "--window", "w1", "--session", "scr", "--dir", repo, "--brief", path.join(dir, "brief.md"));
    assert.equal(r.status, 0, r.stderr);
    const m1 = /^started (%\d+) in w1$/m.exec(r.stdout);
    assert.ok(m1, `started line: ${r.stdout}`);
    const p1 = m1[1];
    assert.ok(await until(20, () => s.names("w").length === 1), "the fake worker started and dumped its environment's names");
    const seen = fs.readFileSync(path.join(dir, s.names("w")[0]), "utf8").split("\n");
    assert.ok(seen.includes("TC_ROLE"), "control: the dump is the worker's environment");
    for (const k of Object.keys(DIRTY)) assert.equal(seen.includes(k), false, `the worker's environment has ${k}`);
    assert.equal(seen.some((k) => k.startsWith("CLAUDE_CODE_")), false, "the worker's environment has a CLAUDE_CODE_ name");
    assert.equal(fs.readFileSync(path.join(dir, "leadval.w"), "utf8"), "", "a worker is no lead");
    assert.deepEqual(s.windows("scr").filter((x) => x[0] === "w1"), [["w1", p1]]);
    let row = s.rows("scr").panes.find((x) => x.pane === p1);
    assert.equal(row.role, "worker");
    assert.equal(row.window, "w1");
    assert.equal(row.session, "scr");
    assert.equal(row.worktree, repo);
    assert.equal(row.brief, path.join(dir, "brief.md"));

    // 2. restart it, once the snapshot sees it
    assert.ok(await s.snapSees(ctl, p1, "worker"), "tmux-ctl panes --json lists the worker");
    r = s.engine(ctl, "restart", p1);
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    const m2 = /^restarted (%\d+) -> (%\d+) \((exited|retried|killed), resume none\)$/m.exec(r.stdout);
    assert.ok(m2, `restarted line: ${r.stdout}`);
    t.diagnostic(`restart of a shell-rooted worker pane: ${m2[0]}`);
    const p2 = m2[2];
    assert.equal(m2[1], p1);
    assert.notEqual(p2, p1, "a new pane");
    assert.deepEqual(s.windows("scr").filter((x) => x[0] === "w1"), [["w1", p2]], "one window under the same name, holding the new pane");
    assert.ok(await until(20, () => s.names("w").length === 2), "the restarted worker runs");
    const k2 = s.rows("scr").kinds;
    for (const k of ["pane_start", "pane_close", "pane_restart"]) assert.ok(k2.includes(k), `event ${k} in ${k2.join(",")}`);
    assert.ok(s.rows("scr").panes.find((x) => x.pane === p1).closed_at, "the old pane's row is closed");
    assert.equal(s.rows("scr").panes.find((x) => x.pane === p2).closed_at, null);

    // 3. a lead: the claude window's pane is respawned in place, from the session root, with the lead marker
    const lead0 = s.windows("scr").find((x) => x[0] === "claude")[1];
    r = s.engine(ctl, "start", "--role", "lead", "--session", "scr");
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), `started ${lead0} in claude`);
    assert.ok(await until(20, () => s.names("lead").length === 1), "the fake lead started");
    assert.equal(fs.readFileSync(path.join(dir, "leadval.lead"), "utf8"), "1", "the lead has AGENT_BOARD_LEAD=1");
    const lseen = fs.readFileSync(path.join(dir, s.names("lead")[0]), "utf8").split("\n");
    for (const k of Object.keys(DIRTY).filter((x) => x !== "AGENT_BOARD_LEAD")) assert.equal(lseen.includes(k), false, `the lead's environment has ${k}`);
    row = s.rows("scr").panes.find((x) => x.pane === lead0);
    assert.equal(row.role, "lead");
    assert.equal(row.worktree, repo, "the session root");
    assert.equal(tm("display", "-p", "-t", lead0, "#{pane_current_path}").stdout.trim(), repo);
  } finally { await s.cleanup(); }
});

const paneOpt = (s, pane, fmt) => s.tm("display", "-p", "-t", pane, fmt).stdout.trim();

// A lead started through _launch is the pane's own command, ending in a login shell: when it leaves on /exit the pane's
// root process stops being the launcher, the verified close sees that (`exited`, no kill), and the window is still
// there for the start to respawn.
test("real run: a lead started through _launch closes on /exit and restarts in place", { timeout: 180000 }, async (t) => {
  const s = scratch();
  if (!s) return t.skip("tmux or zsh is missing");
  try {
    const ctl = s.ctl("scr", s.exits);
    const lead = s.windows("scr").find((x) => x[0] === "claude")[1];
    let r = s.engine(ctl, "start", "--role", "lead", "--session", "scr");
    assert.equal(r.status, 0, r.stderr);
    assert.ok(await until(20, () => s.names("lead").length === 1), "the fake lead started");
    const [first] = s.fakePids("lead");
    assert.ok(await s.snapSees(ctl, lead, "lead"), "tmux-ctl panes --json lists the lead");
    r = s.engine(ctl, "restart", lead);
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.equal(r.stdout.trim(), `restarted ${lead} -> ${lead} (exited, resume none)`, "closed by its own /exit, same pane");
    assert.deepEqual(s.windows("scr").filter((x) => x[0] === "claude"), [["claude", lead]], "the claude window is the same window");
    assert.ok(await until(20, () => s.names("lead").length === 2), "the restarted lead runs");
    assert.equal(alive(first), false, "the first lead is gone");
    assert.equal(paneOpt(s, lead, "#{pane_dead}"), "0");
    assert.equal(s.tm("show-options", "-p", "-t", lead, "remain-on-exit").stdout.trim(), "", "the pane is not left held");
    const { panes: rows, kinds: k } = s.rows("scr");
    assert.deepEqual(k, ["pane_start", "pane_close", "pane_start", "pane_restart"]);
    assert.equal(rows.find((x) => x.pane === lead).closed_at, null, "the row is the running lead's");
  } finally { await s.cleanup(); }
});

// What restore does: a lead started with --resume and a first message. Its restart resumes the same session and names
// no brief, so the new pane's row has none (the fake stands in for the orchestrator command, so the row is what shows it).
test("real run: a lead started with --resume and a brief restarts resumed, without the brief", { timeout: 180000 }, async (t) => {
  const s = scratch();
  if (!s) return t.skip("tmux or zsh is missing");
  try {
    const ctl = s.ctl("scr", s.exits);
    const lead = s.windows("scr").find((x) => x[0] === "claude")[1];
    const brief = path.join(s.dir, "brief.md");
    let r = s.engine(ctl, "start", "--role", "lead", "--session", "scr", "--resume", "sid-r", "--brief", brief);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(await until(20, () => s.names("lead").length === 1), "the fake lead started");
    let row = s.rows("scr").panes.find((x) => x.pane === lead);
    assert.equal(row.brief, brief, "control: the first start records the brief");
    assert.equal(row.session_id, "sid-r");
    assert.ok(await s.snapSees(ctl, lead, "lead"), "tmux-ctl panes --json lists the lead");
    r = s.engine(ctl, "restart", lead);
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.equal(r.stdout.trim(), `restarted ${lead} -> ${lead} (exited, resume sid-r)`);
    assert.ok(await until(20, () => s.names("lead").length === 2), "the restarted lead runs");
    row = s.rows("scr").panes.find((x) => x.pane === lead);
    assert.equal(row.brief, null, "the restart named no brief");
    assert.equal(row.session_id, "sid-r", "and resumed the same session");
    assert.equal(row.closed_at, null);
  } finally { await s.cleanup(); }
});

// The dev layout's lead: typed into the claude window's shell, in a session with no other window. It ignores /exit, so
// its close ends in a kill of the pane's root shell. The pane is held through that, so the window and the session stay,
// and the new lead is respawned in the same pane.
test("real run: a dev-layout lead in a one-window session survives the kill its restart ends in", { timeout: 180000 }, async (t) => {
  const s = scratch();
  if (!s) return t.skip("tmux or zsh is missing");
  try {
    const ctl = s.ctl("solo");
    let r = s.tm("new-session", "-d", "-s", "solo", "-n", "claude", "-x", "200", "-y", "50", "-c", s.repo);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(s.windows("solo").length, 1, "control: one window");
    const lead = s.windows("solo")[0][1];
    s.tm("send-keys", "-t", lead, "-l", s.dump("dev", s.ignores));
    s.tm("send-keys", "-t", lead, "Enter");
    assert.ok(await until(20, () => s.names("dev").length === 1), "the typed lead started");
    const [dev] = s.fakePids("dev");
    assert.ok(await s.snapSees(ctl, lead, "lead"), "tmux-ctl panes --json lists the lead");
    r = s.engine(ctl, "restart", lead);
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.equal(r.stdout.trim(), `restarted ${lead} -> ${lead} (killed, resume none)`);
    assert.equal(s.tm("has-session", "-t", "=solo").status, 0, "the session is still there");
    assert.deepEqual(s.windows("solo"), [["claude", lead]], "its one window too, with the same pane");
    assert.ok(await until(20, () => s.names("lead").length === 1), "the new lead runs");
    assert.equal(paneOpt(s, lead, "#{pane_dead}"), "0");
    assert.equal(s.tm("show-options", "-p", "-t", lead, "remain-on-exit").stdout.trim(), "", "the pane is not left held");
    assert.ok(await until(10, () => !alive(dev)), "the old lead's process is gone");
    assert.equal(paneOpt(s, lead, "#{pane_current_path}"), s.repo);
  } finally { await s.cleanup(); }
});
