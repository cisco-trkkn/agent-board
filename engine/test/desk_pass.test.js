// tier: fast
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { tmpEnv } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const pass = require("../lib/desk/pass");

const card = (o = {}) => {
  const args = o.args || { spec: "s1" };
  const hash = pass.hashOf(o.action || "skip", args);
  return { id: "c1", type: "confirm", action: o.action || "skip", args: JSON.stringify(args), hash, expires_at: 1000 + pass.PASS_S, used_at: null, ...o.row };
};

test("canon sorts keys, so the hash does not depend on key order", () => {
  assert.equal(pass.hashOf("reorder", { spec: "a", position: 2 }), pass.hashOf("reorder", { position: 2, spec: "a" }));
  assert.notEqual(pass.hashOf("reorder", { spec: "a", position: 2 }), pass.hashOf("reorder", { spec: "a", position: 3 }));
});

test("a fresh pass with the right tag is good", () => {
  const c = card();
  assert.equal(pass.check(c, pass.tag(c.hash), 1000), null);
  assert.equal(pass.check(c, pass.tag(c.hash), 1000 + pass.PASS_S), null); // the last second is still good
});

// mutation: drop the expires_at comparison -> this test fails
test("an expired pass is refused", () => {
  const c = card();
  assert.equal(pass.check(c, pass.tag(c.hash), 1000 + pass.PASS_S + 1), "expired; ask again");
});

// mutation: drop the used_at check -> this test fails
test("a used pass is refused", () => {
  const c = card({ row: { used_at: 1001 } });
  assert.equal(pass.check(c, pass.tag(c.hash), 1002), "expired; ask again");
});

// mutation: drop the hash comparisons -> this test fails
test("a tag or stored args that do not match the hash are refused", () => {
  const c = card();
  assert.equal(pass.check(c, "000000000000", 1000), "expired; ask again");
  const swapped = { ...c, args: JSON.stringify({ spec: "other" }) };
  assert.equal(pass.check(swapped, pass.tag(c.hash), 1000), "expired; ask again");
  assert.equal(pass.check({ ...c, type: "question" }, pass.tag(c.hash), 1000), "expired; ask again");
  assert.equal(pass.check(null, "x", 1000), "expired; ask again");
  // the stored hash is tampered past its first 12 hex: the tap tag still matches, only the full comparison refuses it
  const tampered = { ...c, hash: pass.tag(c.hash) + "0".repeat(52) };
  assert.equal(pass.check(tampered, pass.tag(c.hash), 1000), "expired; ask again");
});

test("the desk tables exist in a fresh database and in one opened again", () => {
  const e = tmpEnv();
  try {
    const db = dbm.open("t");
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
    for (const t of ["desk_cards", "desk_reads", "desk_state", "lead_asks"]) assert.ok(names.includes(t), t);
    dbm.put(db, "desk_state", { key: "paused", value: "1", updated_at: 1 });
    db.close();
    const again = dbm.open("t");
    assert.equal(again.prepare("SELECT value FROM desk_state WHERE key='paused'").get().value, "1");
    again.close();
  } finally { e.restore(); }
});
