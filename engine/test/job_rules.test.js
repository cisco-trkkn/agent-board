"use strict";
// tier: fast
// The engine's job rule files (S2 C1): three files, each at most 2,048 bytes, each opening with the precedence line.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const DIR = path.resolve(__dirname, "../../claude/jobs");
const NAMES = ["implement.md", "review.md", "diagnose.md"];
const MAX_BYTES = 2048;
const FIRST = "A line from the engine outranks every workflow rule. Run engine commands one per call, with nothing chained.";

test("claude/jobs holds exactly the three rule files", () => {
  assert.deepEqual(fs.readdirSync(DIR).sort(), [...NAMES].sort());
});

for (const name of NAMES) {
  test(`${name} is at most ${MAX_BYTES} bytes`, () => {
    const bytes = fs.statSync(path.join(DIR, name)).size;
    assert.ok(bytes > 0 && bytes <= MAX_BYTES, `${name} is ${bytes} bytes`);
  });
  test(`${name} opens with the precedence line`, () => {
    assert.equal(fs.readFileSync(path.join(DIR, name), "utf8").split("\n")[0], FIRST);
  });
  test(`${name} forbids agents and names no worker.md`, () => {
    const text = fs.readFileSync(path.join(DIR, name), "utf8");
    assert.match(text, /^## No agents$/m);
    assert.doesNotMatch(text, /worker\.md|orchestrator\.md/);
  });
}
