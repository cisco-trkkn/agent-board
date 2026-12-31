"use strict";
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const text = require("../lib/questions/text");
const outbox = require("../lib/questions/outbox");

const R = (o = {}) => ({ id: 1, source: "permission", subject: "demo · w1", spec: null, wait: null, key: "k", question: "Do you want to proceed?",
  options: "allow|deny", evidence: null, ref: null, card: null, asked_at: 1000, answered_at: null, answer: null, answered_by: null,
  applied_at: null, applied: null, withdrawn_at: null, withdrawn_reason: null, pinged_at: null, closed_at: null, ...o });

test("card: the question, its evidence and one q button per option", () => {
  const c = text.card("c7", R({ id: 3, evidence: "rm -rf build" }));
  assert.deepEqual(c, { id: "c7", type: "question", text: "demo · w1: Do you want to proceed?\nrm -rf build", buttons: [
    { label: "allow", style: 2, custom_id: "ab:desk:q3:opt:0" }, { label: "deny", style: 2, custom_id: "ab:desk:q3:opt:1" }] });
  assert.equal(text.card("c8", R({ evidence: "x".repeat(5000) })).text.length, 1900);
});

const M = R({ id: 4, source: "memory", subject: "memory k3v7ab", question: "Which entry is right?", options: "a|b|both", evidence: "A: x\nB: y" });
test("a memory row shows labels, and stores its options", () => {
  assert.deepEqual(text.card("c1", M).buttons, [
    { label: "A is right", style: 2, custom_id: "ab:desk:q4:opt:0" }, { label: "B is right", style: 2, custom_id: "ab:desk:q4:opt:1" },
    { label: "Both are true", style: 2, custom_id: "ab:desk:q4:opt:2" }]);
  assert.equal(text.closedLine({ ...M, answered_at: 1000, answer: "a", answered_by: "<@77>" }), "answered A is right at 00:16Z by <@77>");
  assert.equal(text.labelOf("permission", "a"), "a");
});

test("closedLine and closed: answered, withdrawn (wins), open", () => {
  const ans = R({ answered_at: 1000, answer: "allow", answered_by: "<@77>" }); // 1000 s after the epoch is 00:16 UTC
  assert.equal(text.closedLine(ans), "answered allow at 00:16Z by <@77>");
  assert.equal(text.closedLine({ ...ans, withdrawn_at: 1100, withdrawn_reason: "the prompt changed" }), "withdrawn: the prompt changed");
  assert.equal(text.closedLine(R()), null);
  assert.deepEqual(text.closed("c7", ans), { id: "c7", type: "question", edit: true,
    text: "demo · w1: Do you want to proceed?\nanswered allow at 00:16Z by <@77>", buttons: [] });
});

test("needsYou: the empty state, the header, links and at most four button rows", () => {
  assert.deepEqual(text.needsYou([]), { op: "needs_you", text: "Nothing needs you", rows: [] });
  const items = Array.from({ length: 6 }, (_, i) => ({ row: R({ id: i + 1, card: `c${i + 1}`, asked_at: 1000 + i }),
    buttons: [{ label: "allow", style: 2, custom_id: `ab:desk:q${i + 1}:opt:0` }] }));
  const op = text.needsYou(items);
  const lines = op.text.split("\n");
  assert.equal(lines[0], "Needs you (6)");
  assert.equal(lines[1], "1. demo · w1: Do you want to proceed? · <t:1000:R> {{c1}}");
  assert.equal(op.rows.length, 4);
  assert.deepEqual(op.rows[0], [{ label: "1. allow", style: 2, custom_id: "ab:desk:q1:opt:0" }]);
  assert.equal(text.needsYou([{ row: R(), buttons: null }]).text, "Needs you (1)\n1. demo · w1: Do you want to proceed? · <t:1000:R>");
});

test("needsYou: a long list stops inside the budget and links the first row it leaves out", () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ row: R({ id: i + 1, card: `c${i + 1}`, question: "x".repeat(200), asked_at: 1000 + i }), buttons: null }));
  const op = text.needsYou(items);
  const lines = op.text.split("\n");
  const shown = lines.length - 2; // the header and the +N line
  assert.ok(shown > 0 && shown < 12, String(shown));
  assert.equal(lines.at(-1), `+${12 - shown} more {{c${shown + 1}}}`);
  const cost = op.text.replace(/\{\{c[0-9]+\}\}/g, "x".repeat(100)).length;
  assert.ok(cost <= 1800, String(cost));
});

test("ping: one row names it, several are counted", () => {
  assert.deepEqual(text.ping([R()]), { op: "post", text: "new question: demo · w1: Do you want to proceed? (see Needs you, pinned)", tier: "decision", mention_user: true });
  assert.equal(text.ping([R(), R({ id: 2 }), R({ id: 3 })]).text, "3 new questions (see Needs you, pinned)");
});

test("outbox.write puts one op file in the project's outbox, atomically", () => {
  const e = tmpEnv();
  try {
    const file = outbox.write("p", { op: "needs_you", text: "Nothing needs you", rows: [] });
    const dir = path.join(e.state, "discord", "p", "outbox");
    assert.equal(path.dirname(file), dir);
    const names = fs.readdirSync(dir);
    assert.equal(names.length, 1);
    assert.match(names[0], /^[0-9]{13}-[0-9a-f]{8}\.json$/);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { op: "needs_you", text: "Nothing needs you", rows: [] });
  } finally { e.restore(); }
});
