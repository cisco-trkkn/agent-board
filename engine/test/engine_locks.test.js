"use strict";
// The suite and main locks (queue-fixes spec D10): rows of the engine database, runtime state only. Every database here
// is in a temp TC_ENGINE_DIR.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const cp = require("node:child_process");
const { tmpEnv } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const locks = require("../lib/engine/locks");
const rebuild = require("../lib/engine/rebuild");

const ENGINE = path.resolve(__dirname, "../bin/engine.js");

function mk(t) {
  const env = tmpEnv();
  const db = dbm.open("p");
  t.after(() => { try { db.close(); } catch (_) { /* closed */ } env.restore(); });
  return { env, db };
}

test("take: the first holder gets the lock, another holder does not, the same holder again does", (t) => {
  const { db } = mk(t);
  assert.equal(locks.holderOf(db, "suite"), null);
  assert.equal(locks.take(db, "suite", "spec-a", 100), true);
  assert.deepEqual({ ...locks.holderOf(db, "suite") }, { holder: "spec-a", taken_at: 100 });
  assert.equal(locks.take(db, "suite", "spec-b", 105), false);
  assert.equal(locks.take(db, "suite", "spec-a", 110), true);
  assert.deepEqual({ ...locks.holderOf(db, "suite") }, { holder: "spec-a", taken_at: 100 }, "taking it again keeps the first time");
  // the two names are two locks
  assert.equal(locks.take(db, "main", "spec-b", 105), true);
  assert.equal(locks.holderOf(db, "main").holder, "spec-b");
});

test("take is one transaction: a second connection to the same database sees the lock taken", (t) => {
  const { db } = mk(t);
  const other = dbm.open("p");
  t.after(() => other.close());
  assert.equal(locks.take(db, "suite", "spec-a", 1), true);
  assert.equal(locks.take(other, "suite", "spec-b", 2), false);
  assert.equal(locks.holderOf(other, "suite").holder, "spec-a");
  locks.release(db, "suite", "spec-a");
  assert.equal(locks.take(other, "suite", "spec-b", 3), true);
});

test("release: only the holder releases; touch moves the holder's time", (t) => {
  const { db } = mk(t);
  locks.take(db, "suite", "spec-a", 1);
  locks.release(db, "suite", "spec-b");
  assert.equal(locks.holderOf(db, "suite").holder, "spec-a");
  locks.touch(db, "suite", "spec-b", 50);
  assert.equal(locks.holderOf(db, "suite").taken_at, 1, "another holder's touch changes nothing");
  locks.touch(db, "suite", "spec-a", 50);
  assert.equal(locks.holderOf(db, "suite").taken_at, 50);
  locks.release(db, "suite", "spec-a");
  assert.equal(locks.holderOf(db, "suite"), null);
});

test("clearAll removes every lock; expire removes only locks older than the age and returns them", (t) => {
  const { db } = mk(t);
  locks.take(db, "suite", "spec-a", 100);
  locks.take(db, "main", "spec-b", 500);
  assert.deepEqual(locks.expire(db, 600, 700), [], "100 + 600 is not before 700");
  assert.deepEqual(locks.expire(db, 600, 701).map((r) => ({ ...r })), [{ name: "suite", holder: "spec-a", taken_at: 100 }]);
  assert.equal(locks.holderOf(db, "suite"), null);
  assert.equal(locks.holderOf(db, "main").holder, "spec-b");
  locks.take(db, "suite", "spec-a", 800);
  locks.clearAll(db);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM locks").get().n, 0);
});

test("a held lock is not a replay difference: locks are runtime state, never replayed", (t) => {
  const { db } = mk(t);
  locks.take(db, "suite", "spec-a", 1);
  assert.deepEqual(rebuild.check("p"), { rc: 0, diffs: [] });
});

// ---- the status line -------------------------------------------------------------------------------------------------

const wait = (db, spec, name, holder, ts) => dbm.tx(db, () => dbm.event(db, { spec, kind: "lock_wait", ts, lock: name, holder, text: locks.waitText(name, holder) }));

test("waitText names the test lock and the main lock with their holder", () => {
  assert.equal(locks.waitText("suite", "spec-a"), "waiting for the test lock (spec-a)");
  assert.equal(locks.waitText("main", "spec-a"), "waiting for the main lock (spec-a)");
});

test("waitingText: the spec's lock_wait text while another holder has that lock, null once it took the lock or the lock is gone", (t) => {
  const { db } = mk(t);
  assert.equal(locks.waitingText(db, "spec-b"), null);
  locks.take(db, "suite", "spec-a", 1);
  wait(db, "spec-b", "suite", "spec-a", 2);
  assert.equal(locks.waitingText(db, "spec-b"), "waiting for the test lock (spec-a)");
  assert.equal(locks.waitingText(db, "spec-a"), null);
  locks.release(db, "suite", "spec-a");
  assert.equal(locks.waitingText(db, "spec-b"), null, "the lock is free: the wait ends on the next re-check");
  locks.take(db, "suite", "spec-b", 3);
  dbm.tx(db, () => dbm.event(db, { spec: "spec-b", kind: "lock_taken", ts: 3, lock: "suite" }));
  assert.equal(locks.waitingText(db, "spec-b"), null, "it holds the lock now");
  // its run is over and a third spec runs its suite: the old wait is not shown again
  locks.release(db, "suite", "spec-b");
  locks.take(db, "suite", "spec-c", 4);
  assert.equal(locks.waitingText(db, "spec-b"), null);
  // a new wait names the holder of now
  wait(db, "spec-b", "suite", "spec-c", 5);
  assert.equal(locks.waitingText(db, "spec-b"), "waiting for the test lock (spec-c)");
});

test("engine status prints `waiting for the test lock (<spec>)` on the line of a spec whose run waits", (t) => {
  const { env, db } = mk(t);
  const spec = (id, position) => dbm.put(db, "specs", { id, state: "integrating", integration: "merge", push: 0, position, runner: "engine", created_at: 1, updated_at: 1 });
  dbm.tx(db, () => { spec("spec-a", 0); spec("spec-b", 1); });
  locks.take(db, "suite", "spec-a", 1);
  wait(db, "spec-b", "suite", "spec-a", 2);
  const run = (...args) => cp.spawnSync(process.execPath, [ENGINE, "status", ...args, "--project", "p"],
    { encoding: "utf8", env: { ...process.env, TC_ENGINE_DIR: env.engineDir, TC_STATE: env.state } });
  const list = run();
  assert.equal(list.status, 0, list.stderr);
  assert.deepEqual(list.stdout.trim().split("\n"), [
    "spec-a  integrating  -  merge  attempts 0/60 · tokens 0/5000000",
    "spec-b  integrating  -  merge  attempts 0/60 · tokens 0/5000000  waiting for the test lock (spec-a)",
  ]);
  const one = run("spec-b");
  assert.equal(one.status, 0, one.stderr);
  assert.equal(one.stdout.split("\n")[0], "spec-b  integrating  -  waiting for the test lock (spec-a)");
  locks.release(db, "suite", "spec-a");
  assert.deepEqual(run().stdout.trim().split("\n"),
    ["spec-a  integrating  -  merge  attempts 0/60 · tokens 0/5000000", "spec-b  integrating  -  merge  attempts 0/60 · tokens 0/5000000"]);
});
