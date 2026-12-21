"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { tmpEnv } = require("./engine_helpers");
const paths = require("../lib/engine/paths");
const edb = require("../lib/engine/db");
const pt = require("../lib/engine/panetable");

function mem() { const d = new DatabaseSync(":memory:"); d.exec(edb.SCHEMA); return d; }

test("test_upsert_and_get", () => {
  const d = mem();
  pt.upsertPane(d, { pane: "%1", project: "p", session: "s", window: "w1", role: "worker", name: "a", started_at: 1 });
  assert.equal(pt.getPane(d, "%1").name, "a");
  pt.upsertPane(d, { pane: "%1", project: "p", name: "b" });
  const r = pt.getPane(d, "%1");
  assert.equal(r.name, "b");
  assert.equal(r.window, "w1", "an upsert keeps columns it does not name");
  assert.equal(pt.getPane(d, "%nope"), undefined);
});

test("test_live_excludes_closed", () => {
  const d = mem();
  pt.upsertPane(d, { pane: "%1", project: "p" });
  pt.upsertPane(d, { pane: "%2", project: "p" });
  pt.upsertPane(d, { pane: "%3", project: "q" });
  pt.markClosed(d, "%2", "done", 5);
  assert.deepEqual(pt.livePanes(d, "p").map((r) => r.pane), ["%1"]);
  const c = pt.getPane(d, "%2");
  assert.equal(c.close_outcome, "done");
  assert.equal(c.closed_at, 5);
});

const key = { rule: 1, subject: "%1", cond: "idle", question: "q?", options: "a|b" };

test("test_open_wait_dedupes_by_key", () => {
  const d = mem();
  const a = pt.openWait(d, key, 10);
  assert.equal(a.created, true);
  assert.match(a.id, /^ww-1-[0-9a-f]+-10$/);
  const b = pt.openWait(d, key, 11);
  assert.deepEqual(b, { id: a.id, created: false });
  assert.equal(pt.openWaits(d).length, 1);
  assert.equal(pt.openWait(d, { ...key, cond: "other" }, 12).created, true);
});

test("test_cleared_wait_allows_a_new_one", () => {
  const d = mem();
  const a = pt.openWait(d, key, 10);
  pt.clearWaits(d, 1, "%1", "idle", 11);
  assert.equal(pt.openWaits(d).length, 0);
  const b = pt.openWait(d, key, 12);
  assert.equal(b.created, true);
  assert.notEqual(b.id, a.id);
  pt.answerWait(d, b.id, "a", 13);
  assert.equal(pt.openWaits(d).length, 0, "an answered wait is not open");
  assert.equal(pt.openWait(d, key, 14).created, true);
});

test("test_timer_roundtrip", () => {
  const d = mem();
  assert.equal(pt.timer(d, 1, "%1", "idle"), undefined);
  pt.setTimer(d, 1, "%1", "idle", { since: 5, stage: 0, data: "x" });
  pt.setTimer(d, 1, "%1", "idle", { since: 5, stage: 2, data: "y" });
  const t = pt.timer(d, 1, "%1", "idle");
  assert.equal(t.stage, 2);
  assert.equal(t.data, "y");
  pt.dropTimer(d, 1, "%1", "idle");
  assert.equal(pt.timer(d, 1, "%1", "idle"), undefined);
});

test("test_old_db_gains_tables", () => {
  const e = tmpEnv();
  try {
    fs.mkdirSync(path.dirname(paths.dbPath("old")), { recursive: true });
    const old = new DatabaseSync(paths.dbPath("old"));
    old.exec("CREATE TABLE locks(name TEXT PRIMARY KEY, holder TEXT, taken_at REAL)");
    old.prepare("INSERT INTO locks VALUES('l','h',1)").run();
    old.close();
    const d = edb.open("old");
    for (const t of ["panes", "watch_waits", "watch_timers"]) d.prepare(`SELECT * FROM ${t}`).all();
    assert.equal(d.prepare("SELECT holder FROM locks WHERE name='l'").get().holder, "h");
    d.close();
  } finally { e.cleanup && e.cleanup(); }
});
