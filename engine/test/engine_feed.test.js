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

// Mutation: drop_refused removed from PROGRESS -> tier "routine".
test("drop_refused is a progress line in the feed", () => {
  const e = tmpEnv();
  try {
    const text = "drop of docs/superpowers/specs/x.md refused: it is integrating";
    const l = feed.line("p", { ts: 1, kind: "drop_refused", spec: "docs/superpowers/specs/x.md", detail: JSON.stringify({ why: "it is integrating", text }) });
    assert.equal(l.tier, "progress");
    assert.equal(l.text, `drop_refused: ${text}`);
  } finally { e.restore(); }
});

test("a long event text is kept whole (the board's relay moves overflow to a detail file)", () => {
  const l = feed.line("p", { ts: 1, kind: "job_done", spec: "s.md", job: "j1", detail: { text: "x".repeat(1000) } });
  assert.equal(l.text, `job_done: ${"x".repeat(1000)}`);
  const c = feed.line("p", { ts: 1, kind: "desk", detail: { card: { id: "c1", type: "reply", text: "y ".repeat(400), buttons: [] } } });
  assert.equal(c.text, "y ".repeat(400).trim());
});
