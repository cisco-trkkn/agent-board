"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const caps = require("../lib/engine/watch_caps");

function tmp(obj) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "wc-"));
  const f = path.join(d, "run-caps.json");
  if (obj !== undefined) fs.writeFileSync(f, typeof obj === "string" ? obj : JSON.stringify(obj));
  return f;
}

test("missing file gives the spec defaults", () => {
  const c = caps.load(tmp());
  assert.deepStrictEqual(c, { ...caps.DEFAULTS });
  assert.strictEqual(c.r1_idle_s, 900); assert.strictEqual(c.r2_teammate_s, 1800); assert.strictEqual(c.r5_close_s, 30);
  assert.strictEqual(c.r6_transcript_s, 60); assert.strictEqual(c.r8_progress_s, 3600);
  assert.strictEqual(c.swap_soft_tokens, 250000); assert.strictEqual(c.swap_hard_tokens, 350000);
});

test("a valid override wins, a bad one keeps the default", () => {
  // mutation: drop the `v > 0` check -> r2_teammate_s becomes -5 and this fails
  const c = caps.load(tmp({ watchdog: { r1_idle_s: 60, r2_teammate_s: -5, r3_warn_s: "x" } }));
  assert.strictEqual(c.r1_idle_s, 60);
  assert.strictEqual(c.r2_teammate_s, 1800);
  assert.strictEqual(c.r3_warn_s, 900);
});

test("tick_s is capped at 30", () => {
  // mutation: drop the Math.min -> 120
  assert.strictEqual(caps.load(tmp({ watchdog: { tick_s: 120 } })).tick_s, 30);
});

test("unparseable file gives the defaults", () => {
  assert.deepStrictEqual(caps.load(tmp("{nope")), { ...caps.DEFAULTS });
});

test("the repo's run-caps.json loads to the defaults", () => {
  const repo = path.join(__dirname, "..", "..");
  assert.deepStrictEqual(caps.load(caps.capsFile(repo)), { ...caps.DEFAULTS });
});
