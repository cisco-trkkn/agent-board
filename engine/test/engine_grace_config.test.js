"use strict";
// engine.json `hold_grace_min` (engine-hold-grace-wait). A scratch directory; nothing else is read or written.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const policy = require("../lib/engine/policy");

test("hold_grace_min: 30 without the key, 0 turns it off, anything but a whole number of 0 or more is refused", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "egc-"));
  const file = path.join(dir, "docs/superpowers/engine.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  assert.equal(policy.loadConfig(dir).hold_grace_min, 30, "no engine.json");
  for (const [text, want] of [["{}", 30], ['{"hold_grace_min": 0}', 0], ['{"hold_grace_min": 5}', 5]]) {
    fs.writeFileSync(file, text);
    assert.equal(policy.loadConfig(dir).hold_grace_min, want, text);
  }
  for (const bad of ["-1", "1.5", '"30"', "null"]) {
    fs.writeFileSync(file, `{"hold_grace_min": ${bad}}`);
    assert.throws(() => policy.loadConfig(dir), /hold_grace_min/, bad);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});
