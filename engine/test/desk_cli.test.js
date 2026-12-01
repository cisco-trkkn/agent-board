"use strict";
// The desk's default path, set explicitly (tools/tests/lib.zsh and some engine tests set TC_DESK=0).
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const cli = require("../lib/engine/cli");
const dbm = require("../lib/engine/db");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const desk = require("../lib/desk");
const deskLead = require("../lib/desk/lead");

async function run(argv, stdin = "") {
  const out = []; const err = [];
  const rc = await cli.main(argv, { out: (s) => out.push(s), err: (s) => err.push(s), cwd: process.cwd(), stdin: () => stdin });
  return { rc, out, err: err.join("") };
}
const rows = () => { const d = dbm.open("p"); try { return d.prepare("SELECT source, source_id, kind, payload, state FROM inbox ORDER BY id").all().map((r) => ({ ...r })); } finally { d.close(); } };
// Runs `fn` with the part of the core's desk context that lead rows and answers use.
const withDesk = (fn) => {
  const d = dbm.open("p");
  const emit = (kind, { rows: put = [], ...extra }) => {
    for (const [table, row] of put) dbm.put(d, table, row);
    dbm.event(d, { ...extra, kind, rows: put.map(([table, row]) => ({ table, row })) });
  };
  try { return fn({ db: d, now: () => Date.now() / 1000, emit, atomic: (f) => f() }, d); } finally { d.close(); }
};
const ASKED = "asked: the answer comes to this window as [Desk] answer: <option>";
const OPEN = "engine: ask: a question is already open; wait for its answer\n";
const askArgv = (question) => ["ask", "--lead", question, "--option", "yes", "--option", "no", "--project", "p"];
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
    assert.equal(rows().length, 3);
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

test("ask --lead is refused while an earlier question still waits for the desk to read it", async () => {
  const e = tmpEnv();
  try {
    seedAsk("L1", "running");
    assert.equal((await run(["say", "on it", "--project", "p"])).rc, 0); // another kind of row holds nothing back
    assert.equal((await run(askArgv("merge A?"))).rc, 0);
    const r = await run(askArgv("delete branch B?"));
    assert.deepEqual([r.rc, r.out, r.err], [1, [], OPEN]);
    assert.deepEqual(rows().map((x) => x.kind), ["say", "ask"]);
  } finally { e.restore(); }
});

test("ask --lead is refused while the lead's question is open, and taken once it is answered", async () => {
  const e = tmpEnv();
  try {
    seedAsk("L1", "running");
    // the open retry|drop question of an earlier, failed ask is not this lead's
    withDesk((dctx, d) => dbm.put(d, "waits", { id: "lead:L0@1#f", spec: "lead:L0", step: "desk:lead_failed", question: "failed", options: "retry|drop",
      asked_at: 1, answered_at: null, answer: null, note: null, kind: "cannot_tell", recommendation: JSON.stringify({ option: "retry", why: "w", confidence: "low" }) }));
    assert.equal((await run(askArgv("merge A?"))).rc, 0);
    withDesk((dctx, d) => inbox.drain(d, (row) => desk.handle(dctx, row)));
    assert.deepEqual(rows().map((x) => x.state), ["done"]);
    const r = await run(askArgv("delete branch B?"));
    assert.deepEqual([r.rc, r.out, r.err], [1, [], OPEN]);
    assert.equal(rows().length, 1);
    withDesk((dctx, d) => deskLead.answer(dctx, inbox.openWaitFor(d, "lead:L1"), "yes", null));
    const after = await run(askArgv("delete branch B?"));
    assert.deepEqual([after.rc, after.out.at(-1)], [0, ASKED]);
    assert.equal(rows().length, 2);
  } finally { e.restore(); }
});

test("ask --lead refuses a missing or bad value, says why and writes no row", async () => {
  const e = tmpEnv();
  try {
    seedAsk("L1", "running"); // an ask that passed the checks would write its row
    const two = ["--option", "a", "--option", "b"];
    const eleven = Array.from({ length: 11 }, (_, i) => ["--option", `o${i + 1}`]).flat();
    const chars = /options are 1-40 characters of A-Za-z0-9\._-/;
    for (const [args, why] of [
      [["q", "--option", "only", "--option"], /--option needs a value/],
      [["q", "--option", "a", "--option", "--recommend"], /--option needs a value/],
      [["q", "--option", "a", "--option", "--force"], /--option needs a value/],
      [["q", ...two, "--recommend"], /--recommend needs a value/],
      [["q", ...two, "--recommend", "--why"], /--recommend needs a value/],
      [["q", ...two, "--why"], /--why needs a value/],
      [["q", ...two, "--recommend", "a", "--why", " "], /--why needs a value/],
      [["q", ...two, "--recommend", "a", "--why", "--lead"], /--why needs a value/],
      [["q", ...two, "--project"], /--project needs a value/],
      [["q", ...two, "--recommend", "c", "--why", "newest"], /--recommend must be one of the options/],
      [["q", ...eleven], /at most 10 options/],
      [["q", "--option", "a"], /at least two options/],
      [["q", ...two, "--why", "newest"], /--why needs --recommend/],
      [["q", "--option", "one spec", "--option", "b"], chars],
      [["q", "--option", "x".repeat(41), "--option", "b"], chars],
      [["  ", ...two], /the question is empty/],
    ]) {
      const r = await run(["ask", "--lead", "--project", "p", ...args]);
      assert.deepEqual([r.rc, r.out], [2, []], JSON.stringify(args));
      assert.match(r.err, why, JSON.stringify(args));
      assert.match(r.err, /^engine: ask: .*usage: engine ask --lead .*\n$/, JSON.stringify(args));
      assert.deepEqual(rows(), [], JSON.stringify(args));
    }
    const ten = Array.from({ length: 10 }, (_, i) => ["--option", `o${i + 1}`]).flat();
    assert.equal((await run(["ask", "--lead", "q", ...ten, "--recommend", "o10", "--project", "p"])).rc, 0);
    assert.equal(JSON.parse(rows()[0].payload).options.length, 10);
  } finally { e.restore(); }
});

test("inbox-add with an engine running prints only added", async () => {
  const e = tmpEnv();
  try {
    fs.mkdirSync(e.engineDir, { recursive: true });
    fs.writeFileSync(paths.lockPath("p"), `${process.pid}\n`);
    const r = await run(["inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000020"], JSON.stringify({ text: "status", message_id: "1", author_id: "1" }));
    assert.deepEqual([r.rc, r.out], [0, ["added"]]);
  } finally { e.restore(); }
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
  homeChannel("p");
  try {
    assert.equal((await run(["start", "--preflight", "--project", "p"])).rc, 1);
    await run(["inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000009"], JSON.stringify({ text: "status", message_id: "1", author_id: "1" }));
    assert.equal((await run(["start", "--preflight", "--project", "p"])).rc, 0);
  } finally { e.restore(); }
});

test("start --preflight counts desk work as work, and with TC_DESK=0 neither rows nor work", async () => {
  const e = tmpEnv();
  homeChannel("p");
  const leads = process.env.TC_DESK_LEADS;
  process.env.TC_DESK_LEADS = "1"; // a queued lead ask is work only with on-demand leads on
  try {
    seedAsk("L1", "queued");
    assert.equal((await run(["start", "--preflight", "--project", "p"])).rc, 0);
    await run(["inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000010"], JSON.stringify({ text: "status", message_id: "1", author_id: "1" }));
    process.env.TC_DESK = "0";
    assert.equal((await run(["start", "--preflight", "--project", "p"])).rc, 1);
  } finally {
    process.env.TC_DESK = "1";
    if (leads === undefined) delete process.env.TC_DESK_LEADS; else process.env.TC_DESK_LEADS = leads;
    e.restore();
  }
});

// final review I6: TC_DESK not 0 is not enough; the project's bridge.json must name a home channel
test("without a home channel the desk is off: preflight counts no desk work, awaiting_you stays a decision", async () => {
  const e = tmpEnv();
  try {
    await run(["inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000011"], JSON.stringify({ text: "status", message_id: "1", author_id: "1" }));
    const tier = () => require("../lib/engine/feed").line("p", { ts: 1, kind: "awaiting_you", spec: "s", detail: "{}" }).tier;
    assert.equal((await run(["start", "--preflight", "--project", "p"])).rc, 1);
    assert.equal(tier(), "decision");
    fs.mkdirSync(path.join(e.state, "discord", "p"), { recursive: true });
    fs.writeFileSync(path.join(e.state, "discord", "p", "bridge.json"), JSON.stringify({ user: "1" })); // a DM-only setup
    assert.equal((await run(["start", "--preflight", "--project", "p"])).rc, 1);
    homeChannel("p");
    assert.equal((await run(["start", "--preflight", "--project", "p"])).rc, 0);
    assert.equal(tier(), "routine");
  } finally { e.restore(); }
});

// final review I5
test("done --lead writes the on-demand lead's declaration; with no such lead it is refused", async () => {
  const e = tmpEnv();
  try {
    const none = await run(["done", "--lead", "--project", "p"]);
    assert.deepEqual([none.rc, none.err], [1, "engine: done: no on-demand lead is running\n"]);
    seedAsk("L1", "running");
    for (const argv of [["done", "--lead", "x"], ["done", "--lead", "--outcome", "merged"]]) assert.equal((await run([...argv, "--project", "p"])).rc, 2, argv.join(" "));
    const ok = await run(["done", "--lead", "--project", "p"]);
    assert.equal(ok.rc, 0, ok.err);
    assert.match(ok.out.at(-1), /^noted: the desk wraps you up once you have been idle/);
    assert.deepEqual(rows().map((r) => [r.source, r.kind]), [["lead", "lead_done"]]);
  } finally { e.restore(); }
});
