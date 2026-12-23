// tier: fast
"use strict";
// The watchdog, the swap and the keep-awake hold with idea threads (spec S3 b): no lead rule acts on a thinker, a line
// about a thinker's helper goes to that thinker, and an active thread keeps the Mac awake. Every `ctl` call and every
// key is a recording seam, so no tick here can take or release a real hold.
const test = require("node:test");
const cp = require("node:child_process");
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
function hold(t, { live = false, fails = 0 } = {}) {
  const w = world(t, { panes: [], rules: [rule10] });
  w.live = live;
  w.calls = [];
  w.start = () => engine(w, {
    run: () => ({ status: 0, stdout: JSON.stringify({ ts: w.t, project: P, limit_hold: false, awake_live: w.live, panes: [], runs: [] }) }),
    ctl: (argv) => { w.calls.push(argv); return { status: w.calls.length <= fails ? 1 : 0, stdout: "awake: off\n", stderr: "" }; },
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

for (const [name, fails, offs] of [["one failed release is retried once", 1, 2], ["a release that keeps failing is tried twice only", 9, 2], ["a release that works is not repeated", 0, 1]]) {
  test(`rule 10: ${name}`, async (t) => {
    const w = hold(t, { live: true, fails });
    thread(w.db, "a", "active");
    await tick(w);
    setThread(w, "a", "parked");
    await tick(w);
    await tick(w, w.start());   // the retry survives an engine restart
    await ticks(w, 3);
    assert.deepEqual(w.calls, Array(offs).fill(OFF));
  });
}

test("rule 10: a queue that started after a failed release keeps the hold", async (t) => {
  const w = hold(t, { live: true, fails: 9 });
  thread(w.db, "a", "active");
  await tick(w);
  setThread(w, "a", "parked");
  await tick(w);
  spec(w, "running");
  await ticks(w, 3);
  assert.deepEqual(w.calls, [OFF]);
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

test("a swap held by an open dialog names whose dialog it is", (t) => {
  const w = world(t, { panes: three({ lead: { state: "permission" }, a: { state: "question" } }) });
  const ask = (pane) => panes.askLead(w.ctx, { panes: w.panes }, w.panes.find((p) => p.pane === pane), null, "rule 6").held;
  assert.equal(ask("%8"), "the thinker has a question dialog open");
  assert.equal(ask("%7"), "the lead has a permission dialog open");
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

// The snapshot here is board/panes.py's own, over a canned tmux and `ps`, team file and `tmux-ctl run` record (the fields
// of bin/tmux-ctl run_record): every run row is one the producer emits. Panes: the lead %1 and its helper %7, the
// thinker %5 and its helper %8. One command per case, `sleep 999`, in `win` of the bg session, or (win null) in the
// helper's own pane.
const SNAP_PY = `
import json, shutil, sys, tempfile
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import panes
win, caller, agent, NOW = sys.argv[2] or None, sys.argv[3], sys.argv[4], 1800000000.0
d = Path(tempfile.mkdtemp())
(d / "state/agent-status").mkdir(parents=True)
for pane, sid in (("%1", "sid-l"), ("%5", "sid-a"), ("%7", "sid-ml"), ("%8", "sid-ma")):
    (d / f"state/agent-status/{sid}.json").write_text(json.dumps({"session_id": sid, "pane": pane, "server": "4242", "state": "ready", "since": NOW - 100, "updatedAt": NOW - 1}))
(d / "home/.claude/teams/t1").mkdir(parents=True)
(d / "home/.claude/teams/t2").mkdir(parents=True)
for team, lead, name, pane in (("t1", "sid-l", "ml", "%7"), ("t2", "sid-a", "ma", "%8")):
    (d / f"home/.claude/teams/{team}/config.json").write_text(json.dumps({"leadSessionId": lead, "members": [{"name": name, "tmuxPaneId": pane}]}))
wins = [("p", "claude", "%1", 100, "claude", ""), ("p", "idea-a", "%5", 500, "claude", "idea:a"), ("p", "✦ ml", "%7", 700, "claude", ""),
        ("p", "✦ ma", "%8", 800, "claude", "")]
ps = "".join(f"{pid} 1 02:00:00 00:01.00 claude\\n" for pid in (100, 500, 700, 800))
if win:
    wins.append(("p-bg", win, "%20", 900, "zsh", ""))
    ps += "900 1 03:00:00 00:01.00 -zsh\\n910 900 01:23:20 00:01.00 sleep 999\\n"
    (d / "state/runs-p.jsonl").write_text(json.dumps({"id": "r1", "ts": NOW - 5000, "agent": agent, "win": win, "session": "p-bg", "pane": caller,
        "kind": "run", "cmd": "sleep 999", "cwd": "/w", "exit": None, "duration": 0, "log": "/w/r1.log", "summary": ""}) + "\\n")
else:
    pid = {"%7": 700, "%8": 800}[caller]
    ps += f"905 {pid} 01:23:20 00:01.00 /bin/zsh -c source /h/.claude/shell-snapshots/snapshot-zsh-1.sh && eval 'sleep 999' < /dev/null\\n"
    ps += "910 905 01:23:20 00:01.00 sleep 999\\n"
def tmux(*args, check=False):
    if args[0] == "list-panes" and "-a" in args:
        return "".join(w[2] + "\\n" for w in wins)
    if args[0] == "list-panes":
        rows = [w for w in wins if w[0] == args[args.index("-t") + 1].lstrip("=")]
        if args[-1] == panes.LIST_FMT:
            return "".join(panes.SEP.join([p, s, w, "0", str(pid), cmd, "/w", "", "0", "0", th]) + "\\n" for s, w, p, pid, cmd, th in rows)
        return "".join(f"{w}\\t{p}\\t{pid}\\n" for s, w, p, pid, cmd, th in rows)
    return "4242\\n" if args[0] == "display" else ""
print(json.dumps(panes.snapshot("p", tmux=tmux, ps_text=ps, now=NOW, state_dir=d / "state", home=d / "home", discord_dir=d / "state",
                                caps={"default_s": 60, "caps": []})))
shutil.rmtree(d)
`;
const BOARD = path.resolve(__dirname, "../../board");
const produced = (win, caller, agent) => {
  const r = cp.spawnSync("python3", ["-c", SNAP_PY, BOARD, win || "", caller, agent], { encoding: "utf8", timeout: 30000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
const killed = "[Engine] killed sleep 999 after 83 min (cap 1 min) in ";
const LOG = ", no progress: check its log.";
for (const [name, win, caller, agent, pane, text] of [
  ["the shared tests window, run by a thinker", "tests", "%5", "idea-a", "%5", `${killed}p-bg:tests${LOG}`],
  ["the shared tests window, run by a thinker's helper", "tests", "%8", "ma", "%5", `${killed}✦ ma${LOG}`],
  ["the shared tests window, run by the lead", "tests", "%1", "claude", "%1", `${killed}p-bg:tests${LOG}`],
  ["the shared tests window, run by the lead's helper", "tests", "%7", "ml", "%1", `${killed}✦ ml${LOG}`],
  ["a thinker's lane", "tests·idea-a", "%5", "idea-a", "%5", `${killed}p-bg:tests·idea-a${LOG}`],
  ["a lane of a thinker's helper", "tests·ma", "%8", "ma", "%8", `${killed}✦ ma: report to your thinker`],
  ["the pane of a thinker's helper", null, "%8", "ma", "%8", `${killed}✦ ma: report to your thinker`],
  ["a lane of the lead's helper", "tests·ml", "%7", "ml", "%7", `${killed}✦ ml: report to the lead`],
  ["the pane of the lead's helper", null, "%7", "ml", "%7", `${killed}✦ ml: report to the lead`],
]) {
  test(`rule 4: a hung run in ${name} is told to ${pane}`, async (t) => {
    const snap = produced(win, caller, agent);
    assert.equal(snap.runs.length, 1);
    const w = world(t, { panes: snap.panes, rules: [require("../lib/engine/watchdog/rule4")] });
    w.ctx = engine(w, { run: () => ({ status: 0, stdout: JSON.stringify({ ...snap, ts: w.t }) }) });
    for (let i = 0; i < 20 && !w.kills.length; i++) { w.t += CAPS.r4_flat_s; await tick(w); }
    assert.deepEqual(w.kills, [[910, "SIGTERM"]]);
    assert.deepEqual(w.keys.filter((k) => k[3] === "-l").map((k) => [k[2], k[4]]), [[pane, text]]);
  });
}

test("rule 5: a thinker's pane still there after its close is closed", async (t) => {
  const w = world(t, { panes: [thinker("a")], rules: [require("../lib/engine/watchdog/rule5")] });
  pt.upsertPane(w.db, { pane: "%5", project: P, role: "thinker", window: "idea-a", started_at: 1 });
  pt.markClosed(w.db, "%5", "failed", 1, { pid: 55, session_id: "sid-a" });
  await tick(w);
  assert.ok(typed(w, "%5").includes("/exit"));
});
