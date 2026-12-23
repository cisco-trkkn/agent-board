// tier: fast
"use strict";
// `engine thread list` and `engine thread refresh` (S3 b threads, Task 15): the thinker's way to ask for a fresh session
// and anyone's way to see the threads. A scratch engine directory; no engine runs, no tmux.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { tmpEnv } = require("./engine_helpers");
const cli = require("../lib/engine/cli");
const dbm = require("../lib/engine/db");
const paths = require("../lib/engine/paths");

async function run(argv, env = {}) {
  const out = []; const err = [];
  const saved = process.env.TC_THREAD;
  delete process.env.TC_THREAD;
  Object.assign(process.env, env);
  try {
    const rc = await cli.main(argv, { out: (s) => out.push(s), err: (s) => err.push(s), cwd: process.cwd() });
    return { rc, out: out.join("\n"), err: err.join("") };
  } finally { if (saved === undefined) delete process.env.TC_THREAD; else process.env.TC_THREAD = saved; }
}
const thread = (verb, ...a) => run(["thread", verb, "--project", "p", ...a]);
const withEnv = (fn) => async () => { const e = tmpEnv(); try { await fn(e); } finally { e.restore(); } };
function seed(rows, messages = []) {
  const d = dbm.open("p");
  try {
    for (const r of rows) dbm.put(d, "threads", { title: r.key, idea: r.key, state_since: 100, last_activity: 100, created_at: 1, ...r });
    for (const m of messages) dbm.put(d, "thread_messages", { author: "1", text: "x", files: "[]", ts: 1, ...m });
  } finally { d.close(); }
}
const refreshRows = () => {
  const d = dbm.open("p");
  try { return d.prepare("SELECT source, kind, payload, state FROM inbox WHERE kind='thread_refresh' ORDER BY id").all().map((r) => ({ ...r, payload: JSON.parse(r.payload) })); } finally { d.close(); }
};

test("refresh of an active thread writes one thread_refresh row and says no engine runs", withEnv(async () => {
  seed([{ key: "idea:alpha", state: "active" }]);
  const r = await thread("refresh", "--thread", "idea:alpha");
  assert.equal(r.rc, 0, r.err);
  assert.match(r.out, /no engine is running: .*next start/);
  assert.deepEqual(refreshRows().map((x) => [x.source, x.payload, x.state]), [["user", { thread_key: "idea:alpha" }, "new"]]);
}));

test("refresh takes the thread from TC_THREAD when --thread is not given", withEnv(async () => {
  seed([{ key: "idea:alpha", state: "active" }]);
  const ok = await run(["thread", "refresh", "--project", "p"], { TC_THREAD: "idea:alpha" });
  assert.equal(ok.rc, 0, ok.err);
  assert.equal(refreshRows().length, 1);
}));

test("refresh with no thread named exits 2 with the usage line and writes nothing", withEnv(async () => {
  seed([{ key: "idea:alpha", state: "active" }]);
  const r = await thread("refresh");
  assert.equal(r.rc, 2);
  assert.match(r.err, /usage: engine thread list \[--json\] \| engine thread refresh \[--thread <key>\]/);
  assert.equal(refreshRows().length, 0);
}));

test("refresh of a thread that is not active exits 1 with its state and writes no row", withEnv(async () => {
  seed([{ key: "idea:p1", state: "parked" }, { key: "idea:p2", state: "parking" }, { key: "idea:p3", state: "opening" }]);
  for (const [key, state] of [["idea:p1", "parked"], ["idea:p2", "parking"], ["idea:p3", "opening"]]) {
    const r = await thread("refresh", "--thread", key);
    assert.equal(r.rc, 1, key);
    assert.match(r.err, new RegExp(`${key} is ${state}`));
  }
  assert.equal(refreshRows().length, 0);
}));

test("refresh of an unknown key exits 1 with no thread <key>, and creates no database", withEnv(async () => {
  const r = await thread("refresh", "--thread", "idea:nope");
  assert.equal(r.rc, 1);
  assert.match(r.err, /no thread idea:nope/);
  assert.equal(fs.existsSync(paths.dbPath("p")), false);
  seed([{ key: "idea:alpha", state: "active" }]);
  const r2 = await thread("refresh", "--thread", "idea:nope");
  assert.equal(r2.rc, 1);
  assert.match(r2.err, /no thread idea:nope/);
}));

test("refresh asked twice before the engine reads writes two rows (the engine takes them as one refresh)", withEnv(async () => {
  seed([{ key: "idea:alpha", state: "active" }]);
  assert.equal((await thread("refresh", "--thread", "idea:alpha")).rc, 0);
  assert.equal((await thread("refresh", "--thread", "idea:alpha")).rc, 0);
  assert.equal(refreshRows().length, 2);
}));

test("list with no database prints no threads and creates none; --json prints []", withEnv(async () => {
  const r = await thread("list");
  assert.equal(r.rc, 0, r.err);
  assert.equal(r.out, "no threads");
  const j = await thread("list", "--json");
  assert.equal(j.rc, 0);
  assert.deepEqual(JSON.parse(j.out), []);
  assert.equal(fs.existsSync(paths.dbPath("p")), false);
}));

test("list with a database and no thread prints no threads", withEnv(async () => {
  dbm.open("p").close();
  const r = await thread("list");
  assert.equal(r.rc, 0);
  assert.equal(r.out, "no threads");
}));

test("list shows key, state, since, pane, spec and the messages that wait; --json carries the same", withEnv(async () => {
  seed([{ key: "idea:alpha", state: "active", pane: "%7", spec: "docs/superpowers/specs/2026-01-01-a-design.md", state_since: 1700000000 },
    { key: "idea:beta", state: "parked", state_since: 1700000100 }],
  [{ id: "m1", key: "idea:alpha", state: "new" }, { id: "m2", key: "idea:alpha", state: "delivered" }, { id: "m3", key: "idea:alpha", state: "failed" }]);
  const r = await thread("list");
  assert.equal(r.rc, 0, r.err);
  const lines = r.out.split("\n");
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^idea:alpha\tactive\t.*\t%7\t.*2026-01-01-a-design\.md\t2$/);
  assert.match(lines[1], /^idea:beta\tparked\t.*\t-\t-\t0$/);
  const j = JSON.parse((await thread("list", "--json")).out);
  assert.deepEqual(j.map((t) => [t.key, t.state, t.since, t.pane, t.spec, t.waiting]),
    [["idea:alpha", "active", 1700000000, "%7", "docs/superpowers/specs/2026-01-01-a-design.md", 2], ["idea:beta", "parked", 1700000100, null, null, 0]]);
}));

test("list reads an old database without a threads table, and does not migrate it", withEnv(async () => {
  const { DatabaseSync } = require("node:sqlite");
  fs.mkdirSync(paths.engineDir(), { recursive: true });
  const d = new DatabaseSync(paths.dbPath("p"));
  d.exec("CREATE TABLE specs(id TEXT)");
  d.close();
  const r = await thread("list");
  assert.equal(r.rc, 0, r.err);
  assert.equal(r.out, "no threads");
  const c = new DatabaseSync(paths.dbPath("p"));
  assert.deepEqual(c.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((x) => x.name), ["specs"]);
  c.close();
}));

test("an unknown thread subcommand exits 2 with the usage line", withEnv(async () => {
  const r = await thread("frobnicate");
  assert.equal(r.rc, 2);
  assert.match(r.err, /usage: engine thread/);
}));
