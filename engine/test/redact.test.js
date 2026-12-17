"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { redact } = require("../lib/engine/redact");

const TABLE = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "board", "tests", "fixtures", "redact_table.json"), "utf8"));

test("every secret shape of the shared table is redacted", () => {
  // mutation: drop the shapes pattern -> the ghp_/AKIA/sk-ant/xox/Discord rows keep their values
  for (const [raw, want] of TABLE.cases) assert.strictEqual(redact(raw), want, raw);
});

test("the strings that are not secrets stay", () => {
  // mutation: remove (?!-) -> "app --token --verbose" changes
  for (const raw of TABLE.keep) assert.strictEqual(redact(raw), raw, raw);
});

test("nullish input is the empty string", () => {
  assert.strictEqual(redact(undefined), "");
  assert.strictEqual(redact(null), "");
});
