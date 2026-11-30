"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const cards = require("../lib/desk/cards");
const feed = require("../lib/engine/feed");
const lead = require("../lib/engine/lead");
const paths = require("../lib/engine/paths");
const evidence = require("../lib/engine/evidence");

const REC = JSON.stringify({ option: "approve", why: "approve runs the tests again", confidence: "low" });

test("a question card has one button per option, the recommended one green, and the recommendation in its text", () => {
  const c = cards.question("c7", { spec: "docs/s.md", question: "tests red before the merge", options: "approve|deny|fail", recommendation: REC, step: "integrate" });
  assert.equal(c.type, "question");
  assert.match(c.text, /^docs\/s\.md: tests red before the merge\nI recommend: approve \(low\): approve runs the tests again$/);
  assert.deepEqual(c.buttons.map((b) => [b.label, b.style, b.custom_id]),
    [["approve", 3, "ab:desk:c7:opt:0"], ["deny", 2, "ab:desk:c7:opt:1"], ["fail", 2, "ab:desk:c7:opt:2"]]);
});

// mutation: drop the includes check in question -> this test fails (the recommendation is there twice)
test("a question that already ends with its recommendation (the D13 evidence) is shown as it is", () => {
  const q = evidence.question("project tests are red before the merge", { failed: { jobs: ["zsh/test_x.zsh"] } }, JSON.parse(REC));
  const c = cards.question("c5", { spec: "docs/s.md", question: q, options: "approve|deny|fail", recommendation: REC, step: "integrate" });
  assert.equal(c.text, `docs/s.md: ${q}`);
  assert.equal(c.buttons[0].style, 3);
});

// mutation: drop the hold check -> this test fails
test("an approval hold's question card has no buttons", () => {
  const c = cards.question("c8", { spec: "docs/s.md", question: "run git push?", options: "approve|deny|fail", recommendation: REC, step: "core:hold:h1" });
  assert.deepEqual(c.buttons, []);
  assert.match(c.text, /approval hold: not from Discord/);
});

test("confirm, reply and lead cards", () => {
  const c = cards.confirm("c9", "skip docs/s.md", "0123456789ab");
  assert.equal(c.text, "Confirm: skip docs/s.md");
  assert.deepEqual(c.buttons.map((b) => b.custom_id), ["ab:desk:c9:confirm:0123456789ab", "ab:desk:c9:cancel:0123456789ab"]);
  assert.ok(c.buttons.every((b) => b.custom_id.length <= 100));
  assert.deepEqual(cards.reply("c1", "hi"), { id: "c1", type: "reply", text: "hi", buttons: [] });
  assert.equal(cards.reply("c2", "x".repeat(5000)).text.length, cards.TEXT_MAX);
  assert.equal(cards.lead("c3", "started", "write the spec").text, "on-demand lead started: write the spec");
  assert.equal(cards.question("c4", { spec: "lead:L1", question: "a or b?", options: "a|b", recommendation: JSON.stringify({ option: "a", why: "w", confidence: "low" }) }).text.split("\n")[0],
    "on-demand lead: a or b?");
});

test("a desk event with a card is a routine card line; with the desk on an awaiting_you line is routine", () => {
  const card = cards.reply("c1", "queue: 2 specs");
  const l = feed.line("p", { ts: 5, kind: "desk", spec: null, job: null, detail: JSON.stringify({ step: "action", card }) });
  assert.deepEqual(l, { ts: 5, src: "desk", project: "p", spec: "", kind: "card", tier: "routine", text: "queue: 2 specs", refs: {}, card });
  const old = process.env.TC_DESK;
  const e = tmpEnv();
  try {
    process.env.TC_DESK = "1";
    assert.equal(feed.line("p", { ts: 1, kind: "awaiting_you", spec: "s", detail: "{}" }).tier, "decision"); // no home channel
    homeChannel("p");
    assert.equal(feed.line("p", { ts: 1, kind: "awaiting_you", spec: "s", detail: "{}" }).tier, "routine");
    delete process.env.TC_DESK; // unset is on
    assert.equal(feed.line("p", { ts: 1, kind: "awaiting_you", spec: "s", detail: "{}" }).tier, "routine");
    process.env.TC_DESK = "0";
    assert.equal(feed.line("p", { ts: 1, kind: "awaiting_you", spec: "s", detail: "{}" }).tier, "decision");
  } finally { e.restore(); if (old === undefined) delete process.env.TC_DESK; else process.env.TC_DESK = old; }
});

// mutation: drop the json_extract filter in lead.publish -> this test fails (two lines instead of one)
test("a desk event is a lead line only when it carries lead_line", () => {
  const e = tmpEnv();
  try {
    const db = dbm.open("p");
    lead.begin("p", db);
    dbm.event(db, { kind: "desk", step: "action", card: cards.reply("c1", "x") });
    dbm.event(db, { kind: "desk", step: "answer", lead_line: "[Desk] answer: a" });
    assert.equal(lead.publish("p", db), 1);
    const lines = fs.readFileSync(lead.leadPath("p"), "utf8").trim().split("\n").map((s) => JSON.parse(s));
    assert.deepEqual(lines.map((x) => x.text), ["[Desk] answer: a"]);
    db.close();
  } finally { e.restore(); }
});
