"use strict";
// The engine-wide locks (queue-fixes spec D10): `suite` (one project test suite at a time) and `main` (one merge into
// the main checkout at a time, from the merge to the end of its post-merge run). One row per held lock in the engine
// database; the holder is a spec id.
// Runtime state only: no event carries a lock row, so `engine rebuild` neither replays nor compares the table. A crash
// leaves no stale lock, because `core.start` clears the table and each tick expires a lock older than its longest run.
// A merge also waits for something that is no row: while another spec's red merge is undecided (`redMerge`), which the
// events say, so it holds across a restart.
const { tx } = require("./db");

const SUITE = "suite";
const MAIN = "main";
const RED = "red_merge"; // the `lock` of a wait for an undecided red merge
const LABEL = { suite: "test", main: "main" };

const holderOf = (db, name) => db.prepare("SELECT holder, taken_at FROM locks WHERE name=?").get(name) || null;

// One BEGIN IMMEDIATE transaction: true when the lock was free and is now `holder`'s, or was `holder`'s already.
function take(db, name, holder, now) {
  return tx(db, () => {
    const have = holderOf(db, name);
    if (have) return have.holder === holder;
    db.prepare("INSERT INTO locks (name, holder, taken_at) VALUES (?,?,?)").run(name, holder, now);
    return true;
  });
}

const release = (db, name, holder) => { db.prepare("DELETE FROM locks WHERE name=? AND holder=?").run(name, holder); };

// The holder says it is still at work (a main lock whose post-merge run starts late): its age counts from `now`.
const touch = (db, name, holder, now) => { db.prepare("UPDATE locks SET taken_at=? WHERE name=? AND holder=?").run(now, name, holder); };

const clearAll = (db) => { db.exec("DELETE FROM locks"); };

// Removes the locks taken more than `maxAgeS` before `now` and returns their rows.
function expire(db, maxAgeS, now) {
  return tx(db, () => {
    const old = db.prepare("SELECT name, holder, taken_at FROM locks WHERE taken_at < ? ORDER BY name").all(now - maxAgeS);
    for (const r of old) db.prepare("DELETE FROM locks WHERE name=? AND holder=? AND taken_at=?").run(r.name, r.holder, r.taken_at);
    return old;
  });
}

const waitText = (name, holder) => (name === RED ? `waiting for the red merge (${holder}) to be decided`
  : `waiting for the ${LABEL[name] || name} lock (${holder})`);

// A spec other than `but` whose merge is on the target, red and undecided, or null: it is not done, and the newest of
// its `post_merge` (written by the run while it holds the main lock) and `integrated` events is red.
function redMerge(db, but) {
  const newest = db.prepare("SELECT e.spec, e.kind, e.detail FROM events e " +
    "WHERE e.seq IN (SELECT MAX(seq) FROM events WHERE kind IN ('post_merge','integrated') GROUP BY spec) AND e.spec != ? " +
    "AND NOT EXISTS (SELECT 1 FROM specs s WHERE s.id=e.spec AND s.state='done') ORDER BY e.seq").all(but);
  const red = newest.find((e) => {
    let d = {};
    try { d = JSON.parse(e.detail) || {}; } catch (_) { d = {}; }
    return e.kind === "post_merge" ? d.ok === false : d.outcome === "tests_red";
  });
  return red ? red.spec : null;
}

// What `engine status` shows for a spec whose run waits, or null: its newest lock event is a `lock_wait` (a
// `lock_taken` ends the wait) and another holder has that lock now, or a red merge is still undecided.
function waitingText(db, specId) {
  const e = db.prepare("SELECT kind, detail FROM events WHERE spec=? AND kind IN ('lock_wait','lock_taken') ORDER BY seq DESC LIMIT 1").get(specId);
  if (!e || e.kind !== "lock_wait") return null;
  let name = null;
  try { name = (JSON.parse(e.detail) || {}).lock; } catch (_) { name = null; }
  if (name === RED) {
    const red = redMerge(db, specId);
    return red ? waitText(RED, red) : null;
  }
  const have = name ? holderOf(db, name) : null;
  return have && have.holder !== specId ? waitText(name, have.holder) : null;
}

module.exports = { SUITE, MAIN, RED, take, release, touch, clearAll, expire, holderOf, redMerge, waitText, waitingText };
