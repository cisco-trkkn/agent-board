"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { tmpEnv } = require("./engine_helpers");
const feed = require("../lib/engine/feed");

// Mutation: spec_dropped removed from PROGRESS -> tier "routine".
test("spec_dropped is a progress line in the feed, its text the outcome", () => {
  const e = tmpEnv();
  try {
    const l = feed.line("p", { ts: 1, kind: "spec_dropped", spec: "docs/superpowers/specs/x.md", detail: JSON.stringify({ outcome: "dropped: moot", text: "dropped: moot" }) });
    assert.equal(l.tier, "progress");
    assert.equal(l.text, "spec_dropped: dropped: moot");
    assert.equal(l.spec, "x");
  } finally { e.restore(); }
});
