"use strict";
// `engine question tick` (S4 b spec, "No engine, no loss"): the desk's question loop once, for a project whose desk is on
// and whose engine is not running (a running engine runs the same loop in afterDrain). It drains only question taps
// (ab:desk:q…), runs desk/questions.js, mirrors the events it wrote to the feed (the bridge posts their cards) and
// publishes lead lines (a lead row's answer). The board calls it every feed tick (board/questions.py).
const fs = require("node:fs");
const dbm = require("../engine/db");
const paths = require("../engine/paths");
const inbox = require("../engine/inbox");
const feed = require("../engine/feed");
const lead = require("../engine/lead");

// The core's emit and atomic for one database outside the core. within(fn): fn runs inside a transaction someone else
// opened (the drain's), so emit must not open its own.
function context(db, project, now) {
  let inTx = false;
  const pk = (table) => db.prepare(`PRAGMA table_info(${table})`).all().find((c) => c.pk === 1).name;
  const atomic = (fn) => (inTx ? fn() : dbm.tx(db, () => { inTx = true; try { return fn(); } finally { inTx = false; } }));
  function emit(kind, { spec = null, job = null, rows = [], kind: detailKind, ...extra } = {}) {
    atomic(() => {
      const full = rows.map(([table, row]) => {
        dbm.put(db, table, row);
        const k = pk(table);
        return { table, row: db.prepare(`SELECT * FROM ${table} WHERE ${k}=?`).get(row[k]) };
      });
      dbm.event(db, { spec, job, kind, rows: full, ts: now(), ...extra, detailKind });
    });
  }
  const within = (fn) => { inTx = true; try { return fn(); } finally { inTx = false; } };
  return { dctx: { db, now, emit, atomic, project, effects: [], config: {}, engineRunning: false }, within };
}

// -> "desk off" | "engine running" | "no questions" | "ticked"
async function run(project, { now = () => Date.now() / 1000, running }) {
  if (!paths.deskOn(project)) return "desk off";
  if (running(project)) return "engine running";
  if (!fs.existsSync(paths.dbPath(project))) return "no questions";
  const db = dbm.open(project);
  try {
    lead.begin(project, db); // a first lead file starts after today's history, as `engine start` does
    const from = db.prepare("SELECT COALESCE(MAX(seq), 0) AS s FROM events").get().s;
    const { dctx, within } = context(db, project, now);
    const desk = require("../desk");
    inbox.drain(db, (r) => within(() => desk.handle(dctx, r)), now(), { source: "button", tap: "ab:desk:q%" });
    require("../desk/questions").tick(dctx);
    for (const e of db.prepare("SELECT * FROM events WHERE seq>? ORDER BY seq").all(from)) feed.publish(project, e, feed.about(db, e));
    lead.publish(project, db);
    return "ticked";
  } finally { db.close(); }
}

async function cli(project, io, engineRunning) {
  io.out(await run(project, { running: engineRunning }));
  return 0;
}

module.exports = { run, cli, context };
