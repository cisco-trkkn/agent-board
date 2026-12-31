// tier: fast
"use strict";
// `engine inbox-add` for idea threads (S3 b threads §2): the only way the bridge hands a thread's messages and events in.
const test = require("node:test");
const assert = require("node:assert/strict");
const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const cli = require("../lib/engine/cli");
const dbm = require("../lib/engine/db");
const paths = require("../lib/engine/paths");
const { dirOf } = require("../lib/threads/store");

const KEY = "idea:cheap-tests";
const MSG = "1200000000000000001";
const TID = "1300000000000000001";
const ADDED = ["added", "engine not running"];

async function run(argv, stdin = "") {
  const out = []; const err = [];
  const rc = await cli.main(argv, { out: (s) => out.push(s), err: (s) => err.push(s), cwd: process.cwd(), stdin: () => stdin });
  return { rc, out, err: err.join("") };
}
const rows = () => {
  if (!fs.existsSync(paths.dbPath("p"))) return [];
  const d = dbm.open("p");
  try { return d.prepare("SELECT source, source_id, kind, payload, state FROM inbox ORDER BY id").all().map((r) => ({ ...r, payload: JSON.parse(r.payload) })); } finally { d.close(); }
};
const argv = (source, kind, sid) => ["inbox-add", "--project", "p", "--source", source, ...(kind ? ["--kind", kind] : []), "--source-id", sid];
const message = (over = {}) => ({ thread_key: KEY, message_id: MSG, author_id: "77", text: "hello", ts: 1780000000.5, files: [], ...over });
const send = (over = {}, sid = over.message_id || MSG) => run(argv("user", "thread_message", sid), JSON.stringify(message(over)));
const opened = (over = {}, sid = `opened:${TID}`, kind = "thread_opened", source = "bridge") =>
  run(argv(source, kind, sid), JSON.stringify({ thread_key: KEY, thread_id: TID, ...over }));
const filesDir = (key = KEY) => { const d = path.join(dirOf("p", key), "files"); fs.mkdirSync(d, { recursive: true }); return d; };
const file = (p) => { fs.writeFileSync(p, "x"); return { path: p, name: path.basename(p), size: 1 }; };
const withEnv = (fn) => async () => { const e = tmpEnv(); try { await fn(e); } finally { e.restore(); } };
const refused = (r, label) => { assert.equal(r.rc, 2, `${label}: ${r.out}`); assert.match(r.err, /^engine: inbox-add: /, label); };

test("a thread message and the bridge's two events are stored with their kinds", withEnv(async () => {
  const f = file(path.join(filesDir(), "1-a.png"));
  for (const r of [await send({ files: [f], reply_card: "c3" }), await opened(), await opened({}, `deleted:${TID}`, "thread_deleted")]) {
    assert.equal(r.rc, 0, r.err);
    assert.deepEqual(r.out, ADDED);
  }
  assert.deepEqual(rows().map((r) => [r.source, r.source_id, r.kind, r.state]), [
    ["user", MSG, "thread_message", "new"],
    ["bridge", `opened:${TID}`, "thread_opened", "new"],
    ["bridge", `deleted:${TID}`, "thread_deleted", "new"],
  ]);
  assert.deepEqual(rows()[0].payload, message({ files: [f], reply_card: "c3" }));
  assert.deepEqual(rows()[1].payload, { thread_key: KEY, thread_id: TID });
}));

test("an empty text is valid with a file and refused without one; no files needs no thread folder", withEnv(async () => {
  refused(await send({ text: "" }), "empty, no file");
  assert.equal(rows().length, 0);
  assert.equal((await send()).rc, 0);
  assert.equal(fs.existsSync(dirOf("p", KEY)), false);
  const id = "1200000000000000002";
  assert.equal((await send({ message_id: id, text: "", files: [file(path.join(filesDir(), "2-a.png"))] })).rc, 0);
  assert.equal(rows().length, 2);
}));

test("a key outside KEY_RE is refused with no row", withEnv(async () => {
  for (const thread_key of ["cheap-tests", "idea:", "idea:-a", "idea:A", "idea:../x", `idea:${"a".repeat(31)}`, 7, undefined]) {
    refused(await send({ thread_key }), `message ${thread_key}`);
    refused(await opened({ thread_key }), `opened ${thread_key}`);
  }
  assert.equal(rows().length, 0);
}));

test("a file outside the thread's files/ folder is refused with no row, also through a symlink", withEnv(async (e) => {
  const dir = filesDir();
  const outside = file(path.join(e.root, "secret.txt"));
  const link = path.join(dir, "link.txt");
  fs.symlinkSync(outside.path, link);
  const inside = file(path.join(dir, "ok.txt"));
  fs.mkdirSync(path.join(dir, "sub"));
  // `hop/..` reads as files/ in the text, but the system follows `hop` first and opens a file outside
  fs.mkdirSync(path.join(e.root, "other", "deep"), { recursive: true });
  file(path.join(e.root, "other", "ok.txt"));
  fs.symlinkSync(path.join(e.root, "other", "deep"), path.join(dir, "hop"));
  for (const [label, bad] of [
    ["symlink that points outside", { ...outside, path: link }],
    ["outside", outside],
    ["a link followed by dot-dot", { ...inside, path: `${dir}/hop/../ok.txt` }],
    ["dot-dot", { ...outside, path: `${dir}/../../../../../secret.txt` }],
    ["another thread's folder", file(path.join(filesDir("idea:other"), "a.txt"))],
    ["the log beside files/", file(path.join(dirOf("p", KEY), "log.md"))],
    ["a file that does not exist", { ...inside, path: path.join(dir, "gone.txt") }],
    ["the folder itself", { ...inside, path: dir }],
    ["a folder inside", { ...inside, path: path.join(dir, "sub") }],
    ["a relative path", { ...inside, path: path.relative(process.cwd(), inside.path) }],
  ]) refused(await send({ files: [inside, bad] }), label);
  assert.equal(rows().length, 0);
}));

test("more than 10 files, a text over 4000 and a malformed field are refused with no row", withEnv(async () => {
  const dir = filesDir();
  const many = Array.from({ length: 11 }, (_, i) => file(path.join(dir, `${i}.txt`)));
  const f = many[0];
  for (const [label, over] of [
    ["11 files", { files: many }],
    ["4001 characters", { text: "x".repeat(4001) }],
    ["no text", { text: undefined }],
    ["no files", { files: undefined }],
    ["files is not a list", { files: f }],
    ["a file is not an object", { files: [null] }],
    ["a file with no name", { files: [{ path: f.path, size: 1 }] }],
    ["a file with no size", { files: [{ path: f.path, name: f.name }] }],
    ["no message id", { message_id: undefined }],
    ["another message id", { message_id: "1200000000000000009" }],
    ["no author", { author_id: undefined }],
    ["no time", { ts: undefined }],
    ["time as text", { ts: "now" }],
    ["a bad reply card", { reply_card: "x1" }],
  ]) refused(await run(argv("user", "thread_message", MSG), JSON.stringify(message(over))), label);
  assert.equal(rows().length, 0);
  assert.equal((await send({ text: "x".repeat(4000), files: many.slice(0, 10) })).rc, 0);
}));

test("a source takes only its own kinds, and a bridge event's ids must agree", withEnv(async () => {
  const msg = JSON.stringify(message({ custom_id: "ab:desk:c1:opt:0" }));
  for (const [source, kind] of [["bridge", null], ["bridge", "thread_message"], ["bridge", "thread_refresh"], ["bridge", "plan_ready"],
    ["user", "thread_opened"], ["user", "thread_deleted"], ["user", "thread_refresh"], ["user", "plan_ready"], ["user", "message"],
    ["button", "thread_message"], ["user", "toString"], ["toString", "thread_message"]]) refused(await run(argv(source, kind, MSG), msg), `${source} ${kind}`);
  refused(await run([...argv("user", null, MSG), "--kind"], msg), "--kind with no value");
  for (const [label, over, sid, kind] of [
    ["the other kind's prefix", {}, `deleted:${TID}`, "thread_opened"],
    ["no prefix", {}, TID, "thread_opened"],
    ["another thread id", {}, "opened:1300000000000000002", "thread_opened"],
    ["a thread id that is no id", { thread_id: "--force" }, "opened:--force", "thread_opened"],
    ["no thread id", { thread_id: undefined }, `opened:${TID}`, "thread_opened"],
  ]) refused(await opened(over, sid, kind), label);
  assert.equal(rows().length, 0);
}));

test("a repeat prints duplicate and adds no row; rows keep the order they arrived in", withEnv(async () => {
  const later = "1200000000000000000";
  assert.deepEqual((await send()).out, ADDED);
  assert.deepEqual((await send({ message_id: later })).out, ADDED);
  assert.deepEqual((await send({ text: "again" })).out, ["duplicate", "engine not running"]);
  assert.deepEqual((await opened()).out, ADDED);
  assert.deepEqual((await opened()).out, ["duplicate", "engine not running"]);
  assert.deepEqual(rows().map((r) => r.source_id), [MSG, later, `opened:${TID}`]);
  assert.equal(rows()[0].payload.text, "hello");
}));

test("two calls at once each get their row", withEnv(async () => {
  dbm.open("p").close();
  const ids = ["1200000000000000001", "1200000000000000002"];
  const call = (id) => new Promise((resolve) => {
    const ch = cp.execFile(process.execPath, [path.join(__dirname, "../bin/engine.js"), ...argv("user", "thread_message", id)],
      (err, out) => resolve({ rc: err ? err.code : 0, out }));
    ch.stdin.end(JSON.stringify(message({ message_id: id })));
  });
  for (const r of await Promise.all(ids.map(call))) { assert.equal(r.rc, 0); assert.match(r.out, /^added\n/); }
  assert.deepEqual(rows().map((r) => r.source_id).sort(), ids);
}));
