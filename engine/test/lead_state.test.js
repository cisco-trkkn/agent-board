"use strict";
// lead-state.json from the engine (engine/lib/engine/lead_state.js): the same keys, value forms and liveness reaction as
// board/lead_state.py, built from the watchdog's pane snapshot.
const test = require("node:test");
const assert = require("node:assert/strict");
const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const leadState = require("../lib/engine/lead_state");
const liveness = require("../../tools/discord-bridge/lib/liveness");
const { P, lead, worker, world, tick } = require("./watchdog_helpers");

const BOARD = path.resolve(__dirname, "../../board");
const NOW = Date.parse("2026-12-12T12:00:00Z") / 1000;
const KEYS = ["at", "state", "since", "tool", "queued", "last_read_text", "last_read_message_id", "holder", "reason", "window"];
const NONE = { text: null, mid: null, queued: 0 };

const L = (o = {}) => lead({ mcp_discord: "connected", ...o });
const W = (o = {}) => worker({ mcp_discord: "none", ...o });
const snapOf = (...panes) => ({ ts: NOW, project: P, panes });

// A scratch state dir with the project's Discord bridge.
function bridged(t) {
  const env = tmpEnv();
  t.after(() => env.restore());
  homeChannel(P);
  const dir = path.join(env.state, "discord", P);
  return { env, dir, file: path.join(dir, "lead-state.json"), ctx: { project: P } };
}
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));

// ---- classify ------------------------------------------------------------------------------------------------------

test("classify table", () => {
  const down = { state: "down", reason: "no claude in the lead window" };
  const cases = [
    ["no pane at all", [], down],
    ["only a worker", [W()], down],
    ["a lead in another window", [L({ window: "claude-next" })], down],
    ["the lead pane is gone", [L({ state: "gone" })], down],
    ["the bot is not held", [L({ mcp_discord: "disconnected" })], { state: "down", reason: "bot not held" }],
    ["a lead without the channel", [L({ mcp_discord: "none", state: "spinner" })], { state: "down", reason: "bot not held" }],
    ["a permission prompt", [L({ state: "permission" }), W({ state: "spinner" })], { state: "needs_you", reason: null }],
    ["a question", [L({ state: "question" })], { state: "needs_you", reason: null }],
    ["the lead works", [L({ state: "spinner" })], { state: "busy", reason: null }],
    ["a teammate works under a prompt lead", [L(), W({ pane: "%4", role: "teammate", state: "spinner" })], { state: "busy", reason: null }],
    ["at its prompt, the others too", [L(), W()], { state: "ready", reason: null }],
    ["a worker on a dialog does not make it busy", [L(), W({ state: "permission" })], { state: "ready", reason: null }],
  ];
  for (const [name, panes, want] of cases) assert.deepEqual(leadState.classify(snapOf(...panes)), want, name);
});

// ---- the Python file is the reference ------------------------------------------------------------------------------

const PY = `
import json, sys
sys.path.insert(0, sys.argv[1])
import lead_state
a = json.loads(sys.argv[2])
print(json.dumps(lead_state.compute(a["rec"], a["holder"], tuple(a["info"]), None, a["now"])))
`;
function python(rec, holder, info) {
  const arg = JSON.stringify({ rec, holder, info: [info.text, info.mid, info.queued], now: NOW });
  const r = cp.spawnSync("python3", ["-I", "-c", PY, BOARD, arg], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test("keys and forms match python", () => {
  const target = { id: "900", text: "are you there?", answered: false };
  const read = { text: "are you there?", mid: "900", queued: 0 };
  const cases = [
    ["working", snapOf(L({ state: "spinner" })), { lead: { status: "working" } }, true, NONE, liveness.E.busy],
    ["idle", snapOf(L()), { lead: { status: "ready" } }, true, NONE, liveness.E.posted],
    ["idle, the message read", snapOf(L()), { lead: { status: "ready" } }, true, read, liveness.E.read],
    ["down", snapOf(W()), { lead: { status: "missing" } }, false, NONE, liveness.E.down],
  ];
  for (const [name, snap, rec, holder, info, mark] of cases) {
    const node = leadState.compute(snap, info, null, NOW);
    const py = python(rec, holder, info);
    assert.deepEqual(Object.keys(node), KEYS, name);
    assert.deepEqual(Object.keys(py), KEYS, name);
    assert.deepEqual(node, py, name);
    const ms = (NOW + 5) * 1000;
    assert.equal(liveness.pick(node, target, ms), mark, name);
    assert.equal(liveness.pick(py, target, ms), mark, name);
    assert.equal(liveness.replyLine(node, ms), liveness.replyLine(py, ms), name);
  }
});

// ---- since ---------------------------------------------------------------------------------------------------------

test("since carried while the state holds", () => {
  const first = leadState.compute(snapOf(L()), NONE, null, NOW);
  assert.equal(first.since, "2026-12-12T12:00:00Z");
  const held = leadState.compute(snapOf(L()), NONE, first, NOW + 90.7);
  assert.equal(held.since, "2026-12-12T12:00:00Z");
  assert.equal(held.at, "2026-12-12T12:01:30Z");
  const changed = leadState.compute(snapOf(L({ state: "spinner" })), NONE, held, NOW + 120);
  assert.equal(changed.since, "2026-12-12T12:02:00Z");
});

test("since across midnight", () => {
  const prev = { state: "ready", since: "2026-12-11T23:59:50Z", at: "2026-12-11T23:59:50Z" };
  const out = leadState.compute(snapOf(L()), NONE, prev, Date.parse("2026-12-12T00:00:20Z") / 1000);
  assert.equal(out.since, "2026-12-11T23:59:50Z");
  assert.equal(out.at, "2026-12-12T00:00:20Z");
});

// ---- the transcript ------------------------------------------------------------------------------------------------

const tag = (mid, text) => `<channel source="plugin:discord:discord" chat_id="1" message_id="${mid}">\n${text}\n</channel>`;
const origin = { kind: "channel", server: "plugin:discord:discord" };
const userRow = (content, o = {}) => ({ type: "user", origin, message: { content }, ...o });
const queuedRow = (content) => ({ type: "attachment", attachment: { type: "queued_command", origin, prompt: [{ type: "text", text: content }] } });
const op = (operation, content) => ({ type: "queue-operation", operation, ...(content === undefined ? {} : { content }) });
const writeRows = (file, rows) => fs.writeFileSync(file, rows.map((r) => (typeof r === "string" ? r : JSON.stringify(r))).join("\n") + "\n");

function transcript(t) {
  const env = tmpEnv();
  t.after(() => env.restore());
  return path.join(env.root, "sid.jsonl");
}

test("transcript read", (t) => {
  const file = transcript(t);
  writeRows(file, [
    userRow(tag("1", "first")),
    userRow(tag("2", "second")),
    "not json",
    queuedRow(tag("3", "arrived mid-turn")),
    userRow(tag("4", "a sidechain row is not the lead's"), { isSidechain: true }),
    op("enqueue", tag("5", "one")),
    op("enqueue", tag("6", "two")),
    op("enqueue", "a queued prompt that is not from the channel"),
    op("dequeue"),
  ]);
  assert.deepEqual(leadState.transcriptInfo(file, new Map()), { text: "arrived mid-turn", mid: "3", queued: 1 });
});

test("transcript: queue removes, the newest tag of a row, and the 200 cut", (t) => {
  const file = transcript(t);
  const long = "é😀".repeat(150);
  writeRows(file, [
    userRow(`${tag("7", "old")}\n${tag("8", long)}`),
    op("enqueue", tag("9", "a")),
    op("enqueue", tag("10", "b")),
    op("remove", tag("9", "a")),
  ]);
  const info = leadState.transcriptInfo(file, new Map());
  assert.equal(info.mid, "8");
  assert.equal(info.text, [...long].slice(0, 200).join(""));
  assert.equal(info.queued, 1);
  fs.appendFileSync(file, JSON.stringify(op("popAll")) + "\n");
  assert.equal(leadState.transcriptInfo(file, new Map()).queued, 0);
});

test("transcript: cached by size and mtime, the last read carried when the tail has none", (t) => {
  const file = transcript(t);
  const cache = new Map();
  writeRows(file, [userRow(tag("1", "hello"))]);
  const first = leadState.transcriptInfo(file, cache);
  assert.equal(leadState.transcriptInfo(file, cache), first, "an unchanged file is not read again");
  // over 1 MiB later the channel row is out of the tail: a fresh reader has none, this one carries it
  fs.appendFileSync(file, JSON.stringify({ type: "assistant", pad: "x".repeat(1024 * 1024 + 10) }) + "\n");
  assert.deepEqual(leadState.transcriptInfo(file, new Map()), NONE);
  assert.deepEqual(leadState.transcriptInfo(file, cache), { text: "hello", mid: "1", queued: 0 });
  assert.deepEqual(leadState.transcriptInfo(path.join(path.dirname(file), "absent.jsonl"), cache), NONE);
  assert.deepEqual(leadState.transcriptInfo(null, cache), NONE);
});

// ---- the file ------------------------------------------------------------------------------------------------------

test("the lead's transcript reaches the file, and the previous file's read is carried", (t) => {
  const b = bridged(t);
  const tr = path.join(b.env.root, "sid.jsonl");
  writeRows(tr, [userRow(tag("77", "ping"))]);
  leadState.tick(b.ctx, snapOf(L({ transcript: tr })), NOW);
  assert.equal(readJson(b.file).last_read_message_id, "77");
  leadState.tick({ project: P }, snapOf(L({ transcript: null })), NOW + 15);   // a new engine, no transcript
  const out = readJson(b.file);
  assert.deepEqual([out.last_read_text, out.last_read_message_id], ["ping", "77"]);
});

test("rewritten every tick", (t) => {
  const b = bridged(t);
  const snap = snapOf(L());
  leadState.tick(b.ctx, snap, NOW);
  const one = readJson(b.file);
  leadState.tick(b.ctx, snap, NOW + 15);
  const two = readJson(b.file);
  assert.equal(one.at, "2026-12-12T12:00:00Z");
  assert.equal(two.at, "2026-12-12T12:00:15Z");
  assert.equal(two.since, one.since);
});

test("no bridge.json, no file", (t) => {
  const env = tmpEnv();
  t.after(() => env.restore());
  const dir = path.join(env.state, "discord", P);
  leadState.tick({ project: P }, snapOf(L()), NOW);
  assert.equal(fs.existsSync(dir), false, "no directory is made either");
  fs.mkdirSync(dir, { recursive: true });
  leadState.tick({ project: P }, snapOf(L()), NOW);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("atomic", (t) => {
  const b = bridged(t);
  leadState.tick(b.ctx, snapOf(L()), NOW);
  const before = fs.readFileSync(b.file, "utf8");
  const real = fs.renameSync;
  fs.renameSync = () => { throw new Error("crash before the rename"); };
  try {
    assert.throws(() => leadState.tick(b.ctx, snapOf(L({ state: "spinner" })), NOW + 15), /crash before the rename/);
  } finally { fs.renameSync = real; }
  assert.equal(fs.readFileSync(b.file, "utf8"), before);
  assert.deepEqual(fs.readdirSync(b.dir).sort(), ["bridge.json", "lead-state.json"], "no temp file is left");
});

// ---- the watchdog tick ---------------------------------------------------------------------------------------------

test("a watchdog tick writes the file from its snapshot", async (t) => {
  const w = world(t, { panes: [L({ state: "spinner" })] });
  homeChannel(P);
  await tick(w);
  const out = readJson(path.join(w.env.state, "discord", P, "lead-state.json"));
  assert.deepEqual([out.state, out.holder, out.tool, out.window], ["busy", true, null, "claude"]);
  assert.equal(out.at, leadState.iso(w.t));
  assert.deepEqual(w.warns, []);
});

test("a failed write is one warning and the tick goes on", async (t) => {
  const w = world(t, { panes: [L()] });
  homeChannel(P);
  fs.mkdirSync(path.join(w.env.state, "discord", P, "lead-state.json"));   // the rename onto a directory fails
  const out = await tick(w);
  assert.deepEqual(out, { tick: 1, panes: 1, actions: 0 });
  assert.equal(w.warns.length, 1, w.warns.join(" | "));
  assert.match(w.warns[0], /^lead_state: /);
});
