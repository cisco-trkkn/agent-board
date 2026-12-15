"use strict";
// The JS side of the shared contract: every case of config/discord-shape/examples.json (board/tests/test_discord_shape.py runs the same file).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const shape = require("../lib/discord/shape");

const EX = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "config", "discord-shape", "examples.json"), "utf8"));
// "{{N*TEXT}}" in an example stands for TEXT repeated N times
const X = (v) => (typeof v === "string" ? v.replace(/\{\{(\d+)\*([\s\S]*?)\}\}/g, (m, n, t) => t.repeat(Number(n)))
  : Array.isArray(v) ? v.map(X) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, X(x)])) : v);

for (const e of EX.check) {
  test(`check: ${e.name}`, () => {
    const r = shape.check(X(e.text), { caps: e.caps, files: e.files });
    assert.equal(r.ok, e.ok);
    assert.deepEqual(r.problems.map((p) => p.code), e.codes);
    for (const p of r.problems) assert.ok(p.message.length > 20, p.message);
  });
}
for (const e of EX.format) {
  test(`format: ${e.name}`, () => {
    assert.deepEqual(shape.format(X(e.fields)), { body: e.body, thread_parts: e.thread_parts, files: e.files });
  });
}
for (const e of EX.fit) {
  test(`fit: ${e.name}`, () => {
    assert.deepEqual(shape.fit(X(e.text), e.kind), { body: e.body, thread_parts: e.thread_parts, files: e.files });
  });
}
for (const e of EX.split) {
  test(`split: ${e.name}`, () => {
    const parts = shape.split(X(e.text), e.n);
    assert.deepEqual(parts, e.parts);
    for (const p of parts) assert.ok(shape.len(p) <= e.n, `${shape.len(p)} > ${e.n}`);
  });
}
for (const e of EX.spill) {
  test(`spill: ${e.name}`, () => {
    const r = shape.spill(X(e.text), e.limit);
    assert.equal(r.body, e.body);
    assert.equal(r.overflow, e.overflow_is_text ? X(e.text) : null);
    assert.ok(shape.len(r.body) <= e.limit);
  });
}

test("every format and fit body is in shape and within the post cap", () => {
  for (const e of [...EX.format, ...EX.fit]) {
    assert.ok(shape.len(e.body) <= shape.RULES.post.max_chars, e.name);
    assert.ok(shape.check(e.body, { caps: "post" }).ok, `${e.name}: ${JSON.stringify(shape.check(e.body, { caps: "post" }).problems)}`);
  }
});

test("lengths count code points: an emoji outside the BMP counts 1", () => {
  assert.equal(shape.len("🔑"), 1);
  assert.equal(shape.check(`✅ ok\n${"🔑".repeat(1200)}`, {}).problems.some((p) => p.code === "length"), true);
  assert.equal(shape.check(`✅ ok\n${"🔑".repeat(1100)}`, {}).problems.some((p) => p.code === "length"), false);
});
