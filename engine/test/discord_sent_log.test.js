"use strict";
// The JS writer of the sent-text log; board/tests/test_discord_shape.py pins the same row for the Python writer.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { logSent, sentLogPath } = require("../lib/discord/sent_log");

const ROW = { ts: "1970-01-01T00:00:00Z", path: "bridge", writer: "agent-board", length: 16, hash: "e0f036f41c24", headline: "✅ S2: merged", passed: true, refusals: 0, forced: false };
const ARGS = { via: "bridge", writer: "agent-board", text: "✅ S2: merged\n- a", passed: true, now: 0 };

function withLog(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sentlog-"));
  const old = process.env.AB_SENT_LOG;
  process.env.AB_SENT_LOG = path.join(dir, "d", "sent.jsonl");
  try { fn(process.env.AB_SENT_LOG, dir); } finally {
    if (old === undefined) delete process.env.AB_SENT_LOG; else process.env.AB_SENT_LOG = old;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("same fields as the Python writer", () => withLog((f) => {
  logSent(ARGS);
  assert.equal(fs.readFileSync(f, "utf8"), `${JSON.stringify(ROW)}\n`);
}));

test("the row never holds the text", () => withLog((f) => {
  logSent({ ...ARGS, text: "head\nSECRETBODY" });
  assert.ok(!fs.readFileSync(f, "utf8").includes("SECRETBODY"));
}));

test("rotates at 1 MB", () => withLog((f) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, "x".repeat(1000000));
  logSent(ARGS);
  assert.equal(fs.statSync(`${f}.1`).size, 1000000);
  assert.equal(fs.readFileSync(f, "utf8").trim().split("\n").length, 1);
}));

test("never throws on a bad path", () => withLog((f) => {
  fs.mkdirSync(f, { recursive: true });
  assert.doesNotThrow(() => logSent(ARGS));
}));

test("the default path is under TC_STATE", () => {
  const old = { a: process.env.AB_SENT_LOG, t: process.env.TC_STATE };
  delete process.env.AB_SENT_LOG; process.env.TC_STATE = "/x/state";
  try { assert.equal(sentLogPath(), path.join("/x/state", "discord", "sent.jsonl")); } finally {
    if (old.a !== undefined) process.env.AB_SENT_LOG = old.a;
    if (old.t === undefined) delete process.env.TC_STATE; else process.env.TC_STATE = old.t;
  }
});
