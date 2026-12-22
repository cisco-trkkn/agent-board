"use strict";
// What counts as a difference between two strategies on one input (spec section 9). The strategy is passed in: this
// file requires none.
const assert = require("node:assert");

const clone = (v) => JSON.parse(JSON.stringify(v));
function deepFreeze(v) {
  if (v && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    Object.values(v).forEach(deepFreeze);
  }
  return v;
}

// -> {cmds} or {threw: message}, on frozen copies of the input, so a write to it throws.
function run(decide, state, event) {
  const s = deepFreeze(clone(state));
  const e = deepFreeze(clone(event));
  try {
    return { cmds: decide(s, e) };
  } catch (err) {
    return { threw: err.message };
  }
}

// Old against new in memory: a key holding undefined differs from a missing key. Returns the old side's result.
function same(oldDecide, newDecide, state, event) {
  const was = run(oldDecide, state, event);
  assert.deepStrictEqual(run(newDecide, state, event), was);
  return was;
}

// Against stored commands (an array, or {threw}), after a JSON round trip of both sides.
function sameStored(decide, state, event, stored) {
  const got = clone(run(decide, state, event));
  assert.deepStrictEqual(got, clone(Array.isArray(stored) ? { cmds: stored } : stored));
  return got;
}

module.exports = { deepFreeze, clone, run, same, sameStored };
