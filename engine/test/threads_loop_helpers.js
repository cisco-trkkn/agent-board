"use strict";
// Shared by threads_loop.test.js and threads_deliver.test.js: a real engine (core.start) with the desk and the watchdog
// on, over a scratch database. Every outside effect is a seam: keys, launches, closes and the clock are recorded, and
// nothing reaches tmux, Discord or a Claude session.
//
// The pane snapshot is board/panes.py's own, run over a canned tmux and `ps`, agent-status records and team files, so
// every row is one the producer emits. A transcript row is a record captured by the typing probe
// (docs/superpowers/notes/2026-12-22-s3b-typing-probe.md, "Taken signal"), with its text replaced.
const assert = require("node:assert/strict");
const cp = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const core = require("../lib/engine/core");
const dbm = require("../lib/engine/db");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const rebuild = require("../lib/engine/rebuild");
const outbox = require("../lib/questions/outbox");
const store = require("../lib/threads/store");

const P = "demo";
const TICK_S = 15;
const BOARD = path.resolve(__dirname, "../../board");
const SNAP_PY = `
import json, sys
from pathlib import Path
d = json.load(sys.stdin)
sys.path.insert(0, d["board"])
import panes
NOW, state, home = d["now"], Path(d["state"]), Path(d["home"])
(state / "agent-status").mkdir(parents=True, exist_ok=True)
for p in d["panes"]:
    (state / "agent-status" / (p["sid"] + ".json")).write_text(json.dumps({"session_id": p["sid"], "pane": p["pane"], "server": "4242",
        "state": p["mod"], "since": NOW - 100, "updatedAt": NOW - 1}))
for i, t in enumerate(d["teams"]):
    (home / ".claude/teams" / f"t{i}").mkdir(parents=True, exist_ok=True)
    (home / ".claude/teams" / f"t{i}" / "config.json").write_text(json.dumps({"leadSessionId": t["lead"], "members": [{"name": t["name"], "tmuxPaneId": t["pane"]}]}))
ps = "".join(f"{p['pid']} 1 02:00:00 00:01.00 claude\\n" for p in d["panes"])
def tmux(*args, check=False):
    if args[0] == "list-panes" and "-a" in args:
        return "".join(p["pane"] + "\\n" for p in d["panes"])
    if args[0] == "list-panes":
        rows = [p for p in d["panes"] if p["session"] == args[args.index("-t") + 1].lstrip("=")]
        if args[-1] == panes.LIST_FMT:
            return "".join(panes.SEP.join([p["pane"], p["session"], p["window"], "0", str(p["pid"]), "claude", "/w", p.get("agent", ""), "0", "0", p.get("thread") or ""]) + "\\n" for p in rows)
        return "".join(f"{p['window']}\\t{p['pane']}\\t{p['pid']}\\n" for p in rows)
    if args[0] == "capture-pane":
        return "\\n".join(next((p.get("screen") or [] for p in d["panes"] if p["pane"] == args[args.index("-t") + 1]), []))
    return "4242\\n" if args[0] == "display" else ""
print(json.dumps(panes.snapshot(d["project"], tmux=tmux, ps_text=ps, now=NOW, state_dir=state, home=home, discord_dir=state, caps={"default_s": 60, "caps": []})))
`;

// Captured rows (the probe's `cap/*.rows.jsonl`), the text replaced: a line typed at the prompt, a line queued mid-turn,
// a queued line absorbed when a tool returned, and the result of a Read of the pointer file.
const ROWS = {
  user: (text, sid) => ({ parentUuid: "b606fd4d-e0b3-4156-b497-1b6889457d59", isSidechain: false, promptId: "4631b6c8-a768-488d-9745-b6e35f0092ad", type: "user",
    message: { role: "user", content: text }, uuid: "9ecef1e8-0e5c-43bf-bd24-3b3977ac8d5e", timestamp: "2026-12-23T00:06:38.721Z", permissionMode: "auto",
    origin: { kind: "human" }, promptSource: "typed", turnOrigin: "human", userType: "external", entrypoint: "cli", sessionId: sid, version: "2.1.356" }),
  enqueue: (text, sid) => ({ type: "queue-operation", operation: "enqueue", timestamp: "2026-12-23T00:13:50.266Z", sessionId: sid, content: text }),
  absorbed: (text, sid) => ({ parentUuid: "b65f618b-5047-4008-b7d3-ffee77b07409", isSidechain: false,
    attachment: { type: "queued_command", prompt: text, source_uuid: "7f036cbd-3b1b-4393-8a34-6a2777060bac", commandMode: "prompt", origin: { kind: "human" }, humanTurn: true },
    type: "attachment", uuid: "2ae17e32-204c-4442-bb30-a09265e36605", timestamp: "2026-12-23T00:13:50.153Z", sessionId: sid }),
  readResult: (file, sid) => ({ parentUuid: "9418be67-7858-42f7-8cb6-6102c6e21c2b", isSidechain: false, type: "user",
    message: { role: "user", content: [{ tool_use_id: "toolu_01PJMngEFqXcz7dLMpi64vks", type: "tool_result", content: `1\tthe file ${file}\n2\t` }] },
    uuid: "4b4414f8-0dbc-4fb6-9b01-eb3ee7eb39e3", timestamp: "2026-12-23T00:06:40.749Z", toolUseResult: { type: "text", file: { filePath: file, content: "x\n" } }, sessionId: sid }),
  // an assistant row of a real session of this project (2026-12-23, version 2.1.356), its content replaced and its
  // request fields dropped
  assistant: (text, sid) => ({ parentUuid: "b9c2c1b1-43a0-4e99-93ce-821376d761da", isSidechain: false,
    message: { model: "claude-opus-5-5", id: "msg_011CiHjBvrW28KnqN72CWjXJ", type: "message", role: "assistant", content: [{ type: "text", text }], stop_reason: "tool_use", stop_sequence: null },
    type: "assistant", uuid: "0d93dd66-f6e8-4d6c-a1f1-e6e1c22b1847", timestamp: "2026-12-23T00:41:39.875Z", userType: "external", entrypoint: "cli", sessionId: sid, version: "2.1.356" }),
};

// A thinker's screen at its usage limit: the limit line over an empty input box. No `reset` gives a line no parser reads.
const RULE = "─".repeat(40);
const clockText = (ts) => new Date(ts * 1000).toLocaleTimeString("en-US", { timeZone: "Europe/Madrid", hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s/g, "").toLowerCase();
const limitScreen = (reset) => [`  ⎿  You've hit your session limit · resets ${reset ? `${clockText(reset)} (Europe/Madrid)` : "later"}`, "", RULE, "❯ ", RULE];

function mk(o = {}) {
  const env = tmpEnv();
  homeChannel(P);
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "ethl-"));
  fs.mkdirSync(path.join(repo, "docs/superpowers"), { recursive: true });
  fs.writeFileSync(path.join(repo, "docs/superpowers/run-caps.json"), JSON.stringify({ watchdog: { tick_s: TICK_S, r5_close_s: 2, r4_kill_grace_s: 1, ...(o.caps || {}) } }));
  const home = path.join(env.root, "home");
  const pstate = path.join(env.root, "pstate");
  fs.mkdirSync(path.join(home, ".claude/projects/p"), { recursive: true });
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, `#!/bin/sh\nfor a in "$@"; do printf '[%s]\\n' "$a" >> "${env.root}/ctl.log"; done\n`, { mode: 0o755 });
  // a clock near the real one: file times (summary.md, log.md) are compared with it
  const clock = { t: Math.floor(Date.now() / 1000) };
  // rules: the watchdog's rules of a test (none by default). onSleep: what happens in the world while the engine waits.
  // immortal: pids no signal ends (a close of them fails).
  const w = { panes: [], teams: [], keys: [], sleeps: [], launches: [], kills: [], warns: [], seq: 20, limit: false, snaps: 0, failEnter: 0, refuse: null, stuck: new Set(),
    rules: [], onSleep: null, immortal: new Set() };
  // the limit screen of every thinker while w.limit is on; its reset is 4 hours after the limit is first seen
  let LIMIT = null;
  const snap = () => {
    w.snaps += 1;
    LIMIT = w.limit ? LIMIT || limitScreen(clock.t + 4 * 3600) : null;
    const panesNow = w.panes.map((p) => ({ ...p, screen: w.limit && p.role === "thinker" ? LIMIT : p.screen }));
    const r = cp.spawnSync("python3", ["-c", SNAP_PY], { input: JSON.stringify({ board: BOARD, project: P, now: clock.t, state: pstate, home, panes: panesNow, teams: w.teams }),
      encoding: "utf8", timeout: 30000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    assert.equal(r.status, 0, r.stderr);
    return { status: 0, stdout: r.stdout };
  };
  const drop = (pane) => { w.panes = w.panes.filter((p) => p.pane !== pane); };
  const seams = {
    run: snap,
    clock: { now: () => clock.t, sleep: async (s) => { w.sleeps.push(s); clock.t += s; if (w.onSleep) w.onSleep(s); } },
    tmux: (argv) => {
      if (argv[0] === "send-keys" && argv.at(-1) === "Enter" && w.failEnter > 0) { w.failEnter -= 1; w.keys.push(argv); throw new Error("the engine died here"); }
      w.keys.push(argv);
      // /exit and its Enter end the session, and its window goes with it (unless the test holds it)
      const last = w.keys.at(-2);
      if (argv[0] === "send-keys" && argv.at(-1) === "Enter" && last && last[2] === argv[2] && last[4] === "/exit" && !w.stuck.has(argv[2])) drop(argv[2]);
      return { status: 0 };
    },
    hasPane: (pane) => w.panes.some((p) => p.pane === pane),
    pidCommand: (pid) => (w.panes.some((p) => p.pid === pid) ? "claude" : null),
    kill: (pid, sig) => { w.kills.push([pid, sig]); if (!w.immortal.has(pid)) w.panes = w.panes.filter((p) => p.pid !== pid); },
    launch: (argv, lenv) => {
      if (lenv.TC_AGENT_DRYRUN === "1") return { status: 0, stdout: "DRYRUN\n", stderr: "" };
      if (w.refuse) return { status: 1, stdout: "", stderr: `tmux-ctl: ${w.refuse}\n` };
      const arg = (f) => argv[argv.indexOf(f) + 1];
      const n = ++w.seq;
      const pane = { pane: `%${n}`, pid: n * 100, session: P, window: arg("--window"), thread: arg("--thread"), sid: `sid-${n}`, mod: "ready", role: "thinker" };
      w.launches.push({ argv, pane: pane.pane, window: pane.window, thread: pane.thread, brief: arg("--brief"), text: fs.readFileSync(arg("--brief"), "utf8"), session: lenv.TC_SESSION });
      w.panes.push(pane);
      return { status: 0, stdout: `launched ${pane.pane}\t${repo}\n`, stderr: "" };
    },
    ctl: () => ({ status: 0, stdout: "", stderr: "" }),
    warn: (m) => { w.warns.push(m); },
    rules: w.rules, swap: false,
  };
  const start = () => core.start({ project: P, repo, backend: fake.createBackend({ now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl, session: P,
    tickMs: 0, sleep: async () => {}, notify: () => {}, desk: true, watchdog: seams, integrate: async () => ({ outcome: "kept" }), finalize: async () => {}, revert: async () => {} });
  let eng = start();
  const db = () => eng.db;
  dbm.tx(db(), () => { const row = { key: "paused", value: "1", updated_at: 0 }; dbm.put(db(), "desk_state", row); dbm.event(db(), { kind: "test_seed", rows: [{ table: "desk_state", row }] }); });

  let n = 0;
  const row = (source, source_id, kind, payload) => inbox.insert(db(), { source, source_id, kind, payload }, clock.t);
  const say = (text) => row("user", String(100000 + ++n), "message", { text, message_id: String(500 + n), author_id: "1", reply_card: null });
  const msg = (key, text, extra = {}) => {
    const id = String(700000 + ++n);
    row("user", id, "thread_message", { thread_key: key, message_id: id, author_id: "1", text, ts: clock.t, reply_card: null, files: [], ...extra });
    return id;
  };
  const opened = (key, id) => row("bridge", `opened:${id}:${++n}`, "thread_opened", { thread_key: key, thread_id: id });
  const deleted = (key, id) => row("bridge", `deleted:${id}`, "thread_deleted", { thread_key: key, thread_id: id });
  const refresh = (key) => row("user", `refresh:${++n}`, "thread_refresh", { thread_key: key });
  const tap = (custom_id) => row("button", String(900000 + ++n), "tap", { custom_id, message_id: "m", author_id: "1" });
  const seen = new Set();
  const ops = () => {
    let names = [];
    try { names = fs.readdirSync(outbox.dirOf(P)).filter((f) => f.endsWith(".json")).sort(); } catch (_) { /* none yet */ }
    return names.filter((f) => !seen.has(f)).map((f) => { seen.add(f); return JSON.parse(fs.readFileSync(path.join(outbox.dirOf(P), f), "utf8")); })
      .filter((op) => op.op !== "needs_you" && op.op !== "ping");
  };
  // [thread key or null, text] of the posts not read yet
  const posts = () => ops().filter((op) => op.op === "post").map((op) => [op.thread_key || null, op.text]);
  const tick = async (times = 1) => { for (let i = 0; i < times; i++) { clock.t += TICK_S; await eng.tick(); } };
  const thread = (key) => store.get(db(), key);
  const messages = (key) => db().prepare("SELECT * FROM thread_messages WHERE key=? ORDER BY ts, rowid").all(key).map((m) => ({ ...m }));
  const dir = (key) => store.dirOf(P, key);
  const thinker = (key) => w.panes.find((p) => p.thread === key && p.role === "thinker") || null;
  const transcript = (pane) => path.join(home, ".claude/projects/p", `${w.panes.find((p) => p.pane === pane).sid}.jsonl`);
  const put = (pane, kind, text) => fs.appendFileSync(transcript(pane), `${JSON.stringify(ROWS[kind](text, w.panes.find((p) => p.pane === pane).sid))}\n`);
  // the session shows its brief: the first message of its transcript
  const boot = (key) => { const p = thinker(key); put(p.pane, "user", w.launches.filter((l) => l.pane === p.pane).at(-1).text); };
  const typed = (pane) => w.keys.filter((k) => k[0] === "send-keys" && k[2] === pane && k[3] === "-l").map((k) => k[4]);
  const enters = (pane) => w.keys.filter((k) => k[0] === "send-keys" && k[2] === pane && k.at(-1) === "Enter" && k.length === 4).length;
  // `think`, the bridge's thread id, the session and its brief: an active thread. -> { key, pane }
  const open = async (idea, id = String(9000 + ++n)) => {
    say(`think ${idea}`);
    await tick();
    const key = db().prepare("SELECT key FROM threads WHERE idea=?").get(idea).key;
    opened(key, id);
    await tick();
    boot(key);
    await tick();
    assert.equal(thread(key).state, "active", `thread ${key} did not become active`);
    ops();
    return { key, pane: thinker(key).pane };
  };
  const helper = (name, ownerPane, o = {}) => {
    const k = ++w.seq;
    const p = { pane: `%${k}`, pid: k * 100, session: P, window: `✦ ${name}`, sid: `sid-${k}`, mod: "ready", role: "teammate", ...o };
    w.panes.push(p);
    const owner = w.panes.find((x) => x.pane === ownerPane);
    if (owner) w.teams.push({ lead: owner.sid, name, pane: p.pane });
    return p;
  };
  const summary = (key, text = `Thread: ${key}\nFocus: x\n`, at = clock.t + 1) => {
    fs.mkdirSync(dir(key), { recursive: true });
    fs.writeFileSync(path.join(dir(key), "summary.md"), text);
    fs.utimesSync(path.join(dir(key), "summary.md"), at, at);
  };
  const restart = () => { eng.stop(); eng = start(); };
  const done = () => {
    try { assert.deepEqual(rebuild.check(P), { rc: 0, diffs: [] }); } finally {
      eng.stop(); env.restore(); fs.rmSync(repo, { recursive: true, force: true });
    }
  };
  return { env, repo, home, w, clock, get eng() { return eng; }, get db() { return db(); }, say, msg, opened, deleted, refresh, tap, ops, posts, tick, thread, messages, dir, thinker,
    transcript, put, boot, typed, enters, open, helper, summary, restart, done, drop };
}

const run = (test) => (name, fn, o) => test(name, async () => {
  const h = mk(o);
  try { await fn(h); } finally { h.done(); }
});

module.exports = { P, TICK_S, ROWS, limitScreen, mk, run };
