// tier: fast
"use strict";
const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const { tmpEnv } = require("./engine_helpers");
const db = require("../lib/engine/db");
const core = require("../lib/engine/core");
const paths = require("../lib/engine/paths");
const rebuild = require("../lib/engine/rebuild");
const watchCaps = require("../lib/engine/watch_caps");
const store = require("../lib/threads/store");

let env, open;
beforeEach(() => { env = tmpEnv(); open = []; });
afterEach(() => { for (const d of open) d.close(); env.restore(); });

// The core's tctx over its own connection: emit and atomic do what core.start's do, on the core's real PK map.
function mk(o = {}) {
  const d = db.open("p");
  open.push(d);
  let inTx = false;
  const clock = { t: 1000 };
  const emit = (kind, { rows = [], ...extra } = {}) => {
    const run = () => {
      const full = rows.map(([table, row]) => {
        db.put(d, table, row);
        return { table, row: d.prepare(`SELECT * FROM ${table} WHERE ${core.PK[table]}=?`).get(row[core.PK[table]]) };
      });
      db.event(d, { kind, rows: full, ts: clock.t, ...extra });
    };
    return inTx ? run() : db.tx(d, run);
  };
  const atomic = (fn) => (inTx ? fn() : db.tx(d, () => { inTx = true; try { return fn(); } finally { inTx = false; } }));
  return { db: d, now: () => clock.t, clock, emit, atomic, effects: [], caps: { ...watchCaps.DEFAULTS, ...o.caps }, project: "p" };
}

const STATES = ["opening", "active", "parking", "parked"];
const ALLOWED = { opening: ["active", "parked"], active: ["parking", "parked"], parking: ["parked", "opening"], parked: ["opening"] };
// the moves that bring a new (parked) thread into a state
const ROUTE = { parked: [], opening: ["opening"], active: ["opening", "active"], parking: ["opening", "active", "parking"] };

function threadIn(c, state, idea) {
  const { key } = store.create(c, idea);
  for (const to of ROUTE[state]) store.move(c, key, to);
  return key;
}

test("every allowed move, and every other one throws", () => {
  const c = mk();
  for (const from of STATES) {
    for (const to of STATES) {
      const key = threadIn(c, from, `${from} to ${to}`);
      if (ALLOWED[from].includes(to)) {
        c.clock.t = 2000;
        const row = store.move(c, key, to, { note: "n" });
        assert.deepEqual([row.state, row.state_since, row.note], [to, 2000, "n"], `${from} -> ${to}`);
        assert.deepEqual(store.get(c.db, key), row);
        c.clock.t = 1000;
      } else {
        assert.throws(() => store.move(c, key, to, { note: "n" }), { message: `thread ${key}: ${from} -> ${to}` });
        assert.deepEqual([store.get(c.db, key).state, store.get(c.db, key).note], [from, null]);
      }
    }
  }
});

test("move: the key given as argument wins over fields.key, and no second row appears", () => {
  const c = mk();
  const key = threadIn(c, "opening", "a");
  const row = store.move(c, key, "active", { key: "idea:zzz" });
  assert.deepEqual([row.key, row.state], [key, "active"]);
  assert.deepEqual(store.list(c.db).map((r) => r.key), [key]);
});

test("create: a parked row with its title; get, byThreadId, list and active read it back", () => {
  const c = mk();
  assert.equal(store.get(c.db, "idea:nope"), null);
  const row = store.create(c, "Faster board startup!\n\nIt takes   long.");
  assert.equal(row.key, "idea:faster-board-startup-it-takes");
  assert.match(row.key, store.KEY_RE);
  assert.deepEqual([row.state, row.title, row.idea, row.created_at, row.state_since, row.last_activity, row.park_tries, row.reopen, row.wants_slot],
    ["parked", "Faster board startup! It takes long.", "Faster board startup!\n\nIt takes   long.", 1000, 1000, 1000, 0, 0, null]);
  c.clock.t = 1001;
  const other = threadIn(c, "active", "second");
  store.move(c, other, "parking", { thread_id: "900" });
  assert.equal(store.byThreadId(c.db, "900").key, other);
  assert.equal(store.byThreadId(c.db, "901"), null);
  assert.deepEqual(store.list(c.db).map((r) => r.key), [row.key, other]);
  assert.deepEqual(store.active(c.db).map((r) => r.key), [other]);
});

test("titleFor is one line of at most 90 characters", () => {
  assert.equal(store.titleFor("  a\n b\t c "), "a b c");
  assert.equal(store.titleFor("x".repeat(200)), "x".repeat(90));
  assert.equal([...store.titleFor("🚀".repeat(200))].length, 90);
});

test('slugs: "Faster board startup!" -> faster-board-startup; "速い起動" -> idea; a duplicate -> faster-board-startup-2; 80 letters -> 30', () => {
  assert.equal(store.slugFor("Faster board startup!", []), "faster-board-startup");
  assert.equal(store.slugFor("速い起動", []), "idea");
  assert.equal(store.slugFor("?!", ["idea"]), "idea-2");
  assert.equal(store.slugFor("Faster board startup", ["faster-board-startup"]), "faster-board-startup-2");
  assert.equal(store.slugFor("Faster board startup", new Set(["faster-board-startup", "faster-board-startup-2"])), "faster-board-startup-3");
  assert.equal(store.slugFor("a".repeat(80), []), "a".repeat(30));
  assert.equal(store.slugFor("a".repeat(80), ["a".repeat(30)]), `${"a".repeat(28)}-2`);
  // cut at a word, also when the suffix takes the room
  assert.equal(store.slugFor("alpha bravo charlie delta echo foxtrot", []), "alpha-bravo-charlie-delta-echo");
  assert.equal(store.slugFor("alpha bravo charlie delta echo", ["alpha-bravo-charlie-delta-echo"]), "alpha-bravo-charlie-delta-2");
  const c = mk();
  assert.equal(store.create(c, "Same").key, "idea:same");
  assert.equal(store.create(c, "Same").key, "idea:same-2");
});

test("dirOf is <state>/threads/<project>/<slug>, under HOME without TC_STATE", () => {
  assert.equal(store.dirOf("p", "idea:x-y"), path.join(env.state, "threads", "p", "x-y"));
  delete process.env.TC_STATE;
  const home = process.env.HOME;
  process.env.HOME = env.root;
  try { assert.equal(store.dirOf("p", "idea:x"), path.join(env.root, ".local/state/agent-board/threads/p/x")); } finally { process.env.HOME = home; }
});

test("a fourth takeSlot returns false and marks wants_slot", () => {
  const c = mk();
  const keys = ["a", "b", "c", "d"].map((n) => store.create(c, n).key);
  // opening, active and parking all hold a slot
  assert.equal(store.takeSlot(c, keys[0]), true);
  assert.equal(store.takeSlot(c, keys[1]), true);
  store.move(c, keys[1], "active");
  assert.equal(store.takeSlot(c, keys[2]), true);
  store.move(c, keys[2], "active");
  store.move(c, keys[2], "parking");
  c.clock.t = 1100;
  assert.equal(store.takeSlot(c, keys[3]), false);
  assert.deepEqual([store.get(c.db, keys[3]).state, store.get(c.db, keys[3]).wants_slot], ["parked", 1100]);
  c.clock.t = 1200;
  assert.equal(store.takeSlot(c, keys[3]), false);
  assert.equal(store.get(c.db, keys[3]).wants_slot, 1100);
  store.move(c, keys[0], "parked");
  assert.equal(store.takeSlot(c, keys[3]), true);
  assert.deepEqual([store.get(c.db, keys[3]).state, store.get(c.db, keys[3]).wants_slot, store.get(c.db, keys[3]).state_since], ["opening", null, 1200]);
});

test("takeSlot follows caps.t_max, and on a thread that is not parked throws like move", () => {
  const c = mk({ caps: { t_max: 1 } });
  const a = store.create(c, "a").key, b = store.create(c, "b").key;
  assert.equal(store.takeSlot(c, a), true);
  assert.equal(store.takeSlot(c, b), false);
  assert.throws(() => store.takeSlot(c, a), { message: `thread ${a}: opening -> opening` });
  assert.equal(store.get(c.db, a).wants_slot, null);
});

test("two takeSlot calls for the last slot: one wins", () => {
  const one = mk({ caps: { t_max: 1 } }), two = mk({ caps: { t_max: 1 } });
  const a = store.create(one, "a").key, b = store.create(one, "b").key;
  two.db.exec("PRAGMA busy_timeout=0");
  // The second engine calls between the first one's count and its write (`t_max` is read right after the count): the
  // count must already hold the write lock.
  let second;
  one.caps = { get t_max() {
    try { second = store.takeSlot(two, b); } catch (e) { second = e.message; }
    return 1;
  } };
  assert.equal(store.takeSlot(one, a), true);
  assert.match(String(second), /locked/);
  assert.equal(store.takeSlot(two, b), false);
  assert.deepEqual(store.active(one.db).map((r) => r.key), [a]);
});

test("a repeated message id is stored once", () => {
  const c = mk();
  const { key } = store.create(c, "a");
  const files = [{ path: "/f/1-0-x.png", name: "x.png", size: 3 }];
  assert.equal(store.addMessage(c, key, { id: "11", author: "u", text: "second", files, ts: 20 }), true);
  assert.equal(store.addMessage(c, key, { id: "10", author: "u", text: "first", ts: 10 }), true);
  assert.equal(store.addMessage(c, key, { id: "11", author: "u", text: "again", ts: 30 }), false);
  const rows = store.undelivered(c.db, key);
  assert.deepEqual(rows.map((r) => [r.id, r.text, r.state, r.tries, r.file, r.sent_at]),
    [["10", "first", "new", 0, null, null], ["11", "second", "new", 0, null, null]]);
  assert.deepEqual([JSON.parse(rows[0].files), JSON.parse(rows[1].files)], [[], files]);
  // only a delivered message leaves the list: a sent one has no proof yet, a failed one waits for the next session
  c.emit("test_delivery", { rows: [["thread_messages", { ...rows[0], state: "delivered" }], ["thread_messages", { ...rows[1], state: "failed" }]] });
  assert.deepEqual(store.undelivered(c.db, key).map((r) => r.id), ["11"]);
  assert.deepEqual(store.undelivered(c.db, "idea:other"), []);
});

test("rebuild --check is clean after a full history", () => {
  const c = mk({ caps: { t_max: 1 } });
  const a = store.create(c, "a").key, b = store.create(c, "b").key;
  store.takeSlot(c, a);
  store.takeSlot(c, b); // wants_slot
  store.addMessage(c, a, { id: "1", author: "u", text: "hi", ts: 5 });
  for (const to of ["active", "parking", "opening", "parked", "opening", "active", "parked", "opening", "active", "parking", "parked"]) {
    c.clock.t++;
    store.move(c, a, to, { note: to });
  }
  c.emit("test_seed", { rows: [["specs", { id: "s1", position: 1, state: "queued", thread: a }], ["questions", { id: 1, spec: "s1", thread: a }]] });
  assert.deepEqual(rebuild.check("p"), { rc: 0, diffs: [] });
  c.db.exec("UPDATE threads SET note='x'"); // the check does compare these tables
  assert.equal(rebuild.check("p").rc, 1);
});

test("an old database gains specs.thread and questions.thread", () => {
  fs.mkdirSync(path.dirname(paths.dbPath("old")), { recursive: true });
  const old = new DatabaseSync(paths.dbPath("old"));
  const without = db.SCHEMA.replace(/CREATE TABLE IF NOT EXISTS thread(s|_messages)\([\s\S]*?\);\n/g, "");
  old.exec(without);
  old.exec("INSERT INTO specs(id, state) VALUES ('s1','queued'); INSERT INTO questions(id, spec) VALUES (1,'s1')");
  old.close();
  const d = db.open("old");
  open.push(d);
  assert.deepEqual({ ...d.prepare("SELECT id, thread FROM specs").get() }, { id: "s1", thread: null });
  assert.deepEqual({ ...d.prepare("SELECT id, thread FROM questions").get() }, { id: 1, thread: null });
  assert.equal(d.prepare("SELECT COUNT(*) AS n FROM threads").get().n, 0);
  assert.equal(d.prepare("SELECT COUNT(*) AS n FROM thread_messages").get().n, 0);
});

test("watch_caps carries the thread limits", () => {
  const want = { t_max: 3, t_idle_s: 3600, t_summary_s: 300, t_deliver_s: 30, t_deliver_tries: 3, t_start_s: 300, t_lead_gone_s: 300, t_plan_s: 7200 };
  for (const [k, v] of Object.entries(want)) assert.equal(watchCaps.DEFAULTS[k], v, k);
});
