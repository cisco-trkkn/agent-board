"use strict";
// The desk's default path, set explicitly (tools/tests/lib.zsh and some engine tests set TC_DESK=0).
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const cli = require("../lib/engine/cli");
const dbm = require("../lib/engine/db");

async function run(argv, stdin = "") {
  const out = []; const err = [];
  const rc = await cli.main(argv, { out: (s) => out.push(s), err: (s) => err.push(s), cwd: process.cwd(), stdin: () => stdin });
  return { rc, out, err: err.join("") };
}
const rows = () => { const d = dbm.open("p"); try { return d.prepare("SELECT source, source_id, kind, payload, state FROM inbox ORDER BY id").all().map((r) => ({ ...r })); } finally { d.close(); } };
// One lead_asks row in the given state, as the desk's lifecycle would leave it.
const seedAsk = (id, state) => { const d = dbm.open("p"); try { dbm.put(d, "lead_asks", { id, ask: "write the spec", state, created_at: 1 }); } finally { d.close(); } };

test("inbox-add writes one user row per Discord message id and says when no engine runs", async () => {
  const e = tmpEnv();
  try {
    const msg = JSON.stringify({ text: "status", message_id: "1200", author_id: "77", reply_card: null });
    const a = await run(["inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000001"], msg);
    assert.equal(a.rc, 0);
    assert.deepEqual(a.out, ["added", "engine not running"]);
    const b = await run(["inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000001"], msg);
    assert.deepEqual(b.out, ["duplicate", "engine not running"]);
    const tap = JSON.stringify({ custom_id: "ab:desk:c3:opt:0", message_id: "1300", author_id: "77" });
    assert.equal((await run(["inbox-add", "--project", "p", "--source", "button", "--source-id", "1300000001"], tap)).rc, 0);
    assert.deepEqual(rows().map((r) => [r.source, r.source_id, r.kind, r.state]), [["user", "1200000001", "message", "new"], ["button", "1300000001", "tap", "new"]]);
  } finally { e.restore(); }
});

test("inbox-add refuses a bad source, id or payload and writes nothing", async () => {
  const e = tmpEnv();
  try {
    const ok = JSON.stringify({ text: "x", message_id: "1", author_id: "1" });
    for (const [argv, stdin] of [
      [["inbox-add", "--project", "p", "--source", "lead", "--source-id", "1200000001"], ok],
      // a payload a button would pass: only the source check keeps it from being written as a lead row
      [["inbox-add", "--project", "p", "--source", "lead", "--source-id", "1200000001"], JSON.stringify({ custom_id: "ab:desk:c1:opt:0", message_id: "1", author_id: "1" })],
      [["inbox-add", "--project", "p", "--source", "user", "--source-id", "--force"], ok],
      [["inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000001"], "not json"],
      [["inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000001"], JSON.stringify({ text: "x".repeat(4001), message_id: "1", author_id: "1" })],
      [["inbox-add", "--project", "p", "--source", "button", "--source-id", "1200000001"], JSON.stringify({ custom_id: "ab:perm:k:allow", message_id: "1", author_id: "1" })],
    ]) assert.equal((await run(argv, stdin)).rc, 2, JSON.stringify(argv) + stdin.slice(0, 30));
    assert.equal(fs.existsSync(path.join(e.engineDir, "p.sqlite")) ? rows().length : 0, 0);
  } finally { e.restore(); }
});

test("ask --lead, say and note write lead rows", async () => {
  const e = tmpEnv();
  try {
    seedAsk("L1", "running");
    assert.equal((await run(["ask", "--lead", "one or two?", "--option", "one", "--option", "two", "--recommend", "two", "--why", "D is separate", "--project", "p"])).rc, 0);
    assert.equal((await run(["say", "plan written", "--project", "p"])).rc, 0);
    const f = path.join(e.root, "note.md");
    fs.writeFileSync(f, "the note");
    assert.equal((await run(["note", "--file", f, "--project", "p"])).rc, 0);
    assert.deepEqual(rows().map((r) => [r.source, r.kind, JSON.parse(r.payload)]), [
      ["lead", "ask", { question: "one or two?", options: ["one", "two"], recommend: "two", why: "D is separate" }],
      ["lead", "say", { line: "plan written" }],
      ["lead", "note", { text: "the note", file: f }],
    ]);
    assert.equal((await run(["ask", "--lead", "q", "--option", "only", "--project", "p"])).rc, 2);
    assert.equal((await run(["ask", "q", "--option", "a", "--option", "b", "--project", "p"])).rc, 2);
    assert.equal((await run(["note", "--file", path.join(e.root, "missing.md"), "--project", "p"])).rc, 1);
  } finally { e.restore(); }
});

test("ask --lead with no on-demand lead at work exits 1, says so and writes no row", async () => {
  const e = tmpEnv();
  try {
    const argv = ["ask", "--lead", "one or two?", "--option", "one", "--option", "two", "--project", "p"];
    const refused = async (why) => {
      const r = await run(argv);
      assert.deepEqual([r.rc, r.out, r.err], [1, [], "engine: ask: no on-demand lead is running\n"], why);
    };
    await refused("no database yet");
    assert.equal(fs.existsSync(path.join(e.engineDir, "p.sqlite")), false);
    for (const [i, state] of ["queued", "done", "failed", "dropped"].entries()) {
      seedAsk(`L${i + 1}`, state);
      await refused(state);
    }
    assert.deepEqual(rows(), []);
  } finally { e.restore(); }
});

test("ask --lead is taken while the lead is starting, running or wrapping", async () => {
  for (const state of ["starting", "running", "wrapping"]) {
    const e = tmpEnv();
    try {
      seedAsk("L1", state);
      const r = await run(["ask", "--lead", "q?", "--option", "a", "--option", "b", "--project", "p"]);
      assert.equal(r.rc, 0, state);
      assert.equal(r.out.at(-1), "asked: the answer comes to this window as [Desk] answer: <option>");
      assert.equal(rows().length, 1, state);
    } finally { e.restore(); }
  }
});

test("note cuts a long note to 12000 characters and says so; an empty one is refused", async () => {
  const e = tmpEnv();
  try {
    const f = path.join(e.root, "long.md");
    fs.writeFileSync(f, "n".repeat(12001));
    const r = await run(["note", "--file", f, "--project", "p"]);
    assert.equal(r.rc, 0);
    assert.equal(r.out.at(-1), `noted (cut to 12000 characters) ${f}`);
    assert.equal(JSON.parse(rows()[0].payload).text.length, 12000);
    fs.writeFileSync(f, " \n");
    assert.equal((await run(["note", "--file", f, "--project", "p"])).rc, 1);
    assert.equal(rows().length, 1);
  } finally { e.restore(); }
});

// The real process reads its payload from a pipe (no stdin seam): the writer is late, as a slow bridge would be.
test("inbox-add reads the payload from a real stdin pipe", async () => {
  const e = tmpEnv();
  try {
    const child = cp.spawn(process.execPath, [path.join(__dirname, "../bin/engine.js"), "inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000005"],
      { env: process.env, stdio: ["pipe", "pipe", "pipe"], timeout: 30000 });
    let out = ""; let err = "";
    child.stdout.on("data", (s) => { out += s; });
    child.stderr.on("data", (s) => { err += s; });
    const text = "h\u00e9 ".repeat(1000);
    setTimeout(() => child.stdin.end(JSON.stringify({ text, message_id: "1", author_id: "1" })), 500);
    const rc = await new Promise((done) => child.on("close", done));
    assert.deepEqual([rc, out], [0, "added\nengine not running\n"], err);
    assert.equal(JSON.parse(rows()[0].payload).text, text);
  } finally { e.restore(); }
});

// mutation: drop the desk term from preflight's todo -> this test fails (rc 1)
test("start --preflight counts a new desk row as work", async () => {
  const e = tmpEnv();
  try {
    assert.equal((await run(["start", "--preflight", "--project", "p"])).rc, 1);
    await run(["inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000009"], JSON.stringify({ text: "status", message_id: "1", author_id: "1" }));
    assert.equal((await run(["start", "--preflight", "--project", "p"])).rc, 0);
  } finally { e.restore(); }
});

test("start --preflight counts desk work as work, and with TC_DESK=0 neither rows nor work", async () => {
  const e = tmpEnv();
  try {
    seedAsk("L1", "queued");
    assert.equal((await run(["start", "--preflight", "--project", "p"])).rc, 0);
    await run(["inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000010"], JSON.stringify({ text: "status", message_id: "1", author_id: "1" }));
    process.env.TC_DESK = "0";
    assert.equal((await run(["start", "--preflight", "--project", "p"])).rc, 1);
  } finally { process.env.TC_DESK = "1"; e.restore(); }
});
