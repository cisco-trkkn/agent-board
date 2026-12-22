"use strict";
// The pinned board end to end (S4 d2 spec, "Acceptance"): a fixture day, a second project, no engine, the size cap, and
// one read-only render of this machine's real engine database. The fixtures run in scratch state with HOME in it too.
process.env.TC_DESK = "1";
delete process.env.TMUX;
delete process.env.TMUX_PANE;
delete process.env.TMUX_DASH_TMUX_ARGS;
const test = require("node:test");
const assert = require("node:assert/strict");
const cp = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const pause = require("../lib/engine/pause");
const store = require("../lib/questions/store");
const board = require("../lib/desk/board");
const questions = require("../lib/desk/questions");
const desk = require("../lib/desk");
const tick = require("../lib/questions/tick");

const BOARD_DIR = path.resolve(__dirname, "../../board");
// this machine's real state, taken before any test moves HOME
const REAL_STATE = path.join(os.userInfo().homedir, ".local/state/agent-board");
const TAG = `e2e${process.pid}${Math.random().toString(36).slice(2, 7)}`; // every fixture project's name starts with it
const CARD_MAX = 1900;

const MIDNIGHT = new Date(2026, 11, 22, 0, 0, 0).getTime() / 1000; // local, epoch seconds
const SEEN = MIDNIGHT - 1800 + 0.25; // the bridge writes fractional seconds
const NOW = MIDNIGHT + 8 * 3600;
const spec = (name) => `docs/superpowers/specs/2026-01-01-${name}-design.md`;
const expanded = (t) => t.replace(/\{\{c[0-9]+\}\}/g, "x".repeat(100)); // a jump-link token as posted (LINK_LEN)

const scratch = (fn) => async () => {
  const e = tmpEnv();
  const home = process.env.HOME;
  process.env.HOME = e.root;
  const dbs = [];
  try { await fn(e, dbs); } finally {
    for (const db of dbs) db.close();
    if (home === undefined) delete process.env.HOME; else process.env.HOME = home;
    e.restore();
  }
};

// One project: its bridge.json, its database and helpers. `clock.t` is the engine's time.
function mk(e, dbs, name) {
  const project = `${TAG}-${name}`;
  homeChannel(project, e.state);
  const db = dbm.open(project);
  dbs.push(db);
  const clock = { t: NOW };
  const ctx = tick.context(db, project, () => clock.t);
  ctx.dctx.engineRunning = true;
  const { emit } = ctx.dctx;
  const seed = (table, row) => emit("test_seed", { rows: [[table, row]] });
  let pos = 0;
  const add = (n, state, o = {}) => seed("specs", { id: spec(n), position: ++pos, runner: "lead", state, outcome: null, created_at: pos, updated_at: pos, ...o });
  const ended = (n, ts, outcome) => {
    add(n, "done", { outcome });
    dbm.event(db, { kind: "spec_done", spec: spec(n), ts, outcome });
  };
  const wait = (w) => seed("waits", { step: "core:park:1", kind: "needs_you", options: "approve|deny|fail",
    recommendation: JSON.stringify({ option: "approve", why: "w", confidence: "low" }), asked_at: NOW - 600, answered_at: null, answer: null, note: null, ...w });
  const perm = (key, subject, question, at) => store.create(db, { source: "permission", subject, key, question, options: ["allow", "deny"] }, at).row;
  const dir = path.join(e.state, "discord", project);
  const seenFiles = new Set();
  // the board ops written since the last call (file names within one millisecond have no order)
  const newBoards = () => {
    const out = path.join(dir, "outbox");
    let names = [];
    try { names = fs.readdirSync(out); } catch (_) { /* none yet */ }
    const fresh = names.filter((n) => n.endsWith(".json") && !seenFiles.has(n)).sort();
    for (const n of fresh) seenFiles.add(n);
    return fresh.map((n) => JSON.parse(fs.readFileSync(path.join(out, n), "utf8"))).filter((o) => o.op === "needs_you");
  };
  const oneBoard = () => {
    const [op, ...more] = newBoards();
    assert.ok(op, "a board was written");
    assert.deepEqual(more, [], "one board was written");
    return op;
  };
  // everything this project sends to Discord: its outbox files and its feed
  const sent = () => {
    const out = path.join(dir, "outbox");
    const files = fs.readdirSync(out).map((n) => fs.readFileSync(path.join(out, n), "utf8"));
    try { files.push(fs.readFileSync(paths.feedPath(project), "utf8")); } catch (_) { /* no feed yet */ }
    return files.join("\n");
  };
  // a typed `status`, through the desk as the engine's drain hands it over
  const status = (id) => {
    inbox.insert(db, { source: "user", source_id: id, kind: "message", payload: { text: "status", message_id: id, author_id: "1", reply_card: null } }, clock.t);
    inbox.drain(db, (r) => ctx.within(() => desk.handle(ctx.dctx, r)), clock.t);
  };
  return { project, db, dir, clock, dctx: ctx.dctx, seed, add, ended, wait, perm, newBoards, oneBoard, sent, status };
}

// lead-board.json written by the board's own code (board/discord_feed.py), as its tick calls it
const PY = `
import json, sys
sys.path.insert(0, sys.argv[1])
import discord_feed as f
d, a = sys.argv[2], json.loads(sys.argv[3])
try:
    prev = json.load(open(d + "/lead-board.json", encoding="utf-8"))
except FileNotFoundError:
    prev = {}
f.write_lead_board(d, f.lead_board_update(prev, {"agents": a["agents"]}, a["tasks"], None, a["now"], "list-1"))
`;
const writeLead = (h, now, tasks, agents) => cp.execFileSync("python3", ["-B", "-c", PY, BOARD_DIR, h.dir, JSON.stringify({ now, tasks, agents })],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const task = (id, subject, status) => ({ id: String(id), subject, status, owner: "" });
const AGENTS = [{ window: "impl", state: "working" }, { window: "rev", state: "waiting" }];

const Q = { hold: "push the branch?", park: "merge the parked work?", lead: "which option for the lead?", permission: "Do you want to proceed?" };

// Specs ended before and after midnight with the user's mark between, one open question of each source, two teammates,
// three lead tasks over two lead-board.json writes: one completes between them, one is created and completed between them.
function fixtureDay(e, dbs, name = "day") {
  const h = mk(e, dbs, name);
  h.ended("early-evening", MIDNIGHT - 3600, "merged aaa111 (PR #1)");
  h.ended("late-evening", MIDNIGHT - 600, "mr https://example.invalid/2 (auto-merge set)");
  h.ended("after-midnight", MIDNIGHT + 600, "merged bbb222 (PR #3)");
  h.add("holding", "running");
  h.add("parked", "awaiting_you");
  h.wait({ id: "w-hold", spec: spec("holding"), step: "core:hold:h1", question: Q.hold });
  h.wait({ id: "w-park", spec: spec("parked"), question: Q.park });
  h.wait({ id: "w-lead", spec: "lead:L1", step: "desk:lead", question: Q.lead, options: "yes|no",
    recommendation: JSON.stringify({ option: "yes", why: "w", confidence: "low" }) });
  const permission = h.perm("p1", "demo · w1", Q.permission, NOW - 300);
  writeLead(h, NOW - 12, [task(1, "write the notes", "in_progress"), task(2, "wire the thing", "in_progress")], AGENTS);
  writeLead(h, NOW, [task(1, "write the notes", "completed"), task(2, "wire the thing", "in_progress"), task(3, "blink and miss it", "completed")], AGENTS);
  fs.writeFileSync(path.join(h.dir, "bridge-state.json"), JSON.stringify({ user_seen_at: SEEN, home_last_id: "1" }));
  return { ...h, permission };
}

// a board's section by its first line's start
const section = (t, title) => (t.split("\n\n").find((s) => s.startsWith(title)) || "").split("\n");

test("fixture day: Done since the mark, one line per open question, status leaves the mark alone", scratch((e, dbs) => {
  const h = fixtureDay(e, dbs);
  const stateFile = path.join(h.dir, "bridge-state.json");
  const before = [fs.readFileSync(stateFile, "utf8"), fs.statSync(stateFile).mtimeMs];

  questions.tick(h.dctx);
  const first = h.oneBoard().full;
  const done = ["Done since you last wrote", "write the notes: done", "after-midnight: merged", "late-evening: MR"];
  assert.deepEqual(section(first, "Done"), done);
  assert.ok(!first.includes("blink and miss it"), "a completion no write saw is not claimed");
  const needs = section(first, "Needs you");
  assert.equal(needs[0], "Needs you (4)");
  for (const [source, q] of Object.entries(Q)) assert.equal(needs.filter((l) => l.includes(q)).length, 1, `one line for the ${source} question`);
  assert.ok(section(first, "Doing").includes("teammates: impl busy, rev idle"));
  assert.ok(section(first, "Doing").includes("wire the thing"));

  store.save(h.db, "answered", store.answered(h.permission, "allow", "you", NOW + 5), NOW + 5);
  h.clock.t = NOW + 30;
  questions.tick(h.dctx);
  const second = h.oneBoard().full;
  assert.equal(section(second, "Needs you")[0], "Needs you (3)");
  assert.ok(!second.includes(Q.permission), "the answered question's line is gone");

  h.status("900001");
  const reposted = h.oneBoard();
  assert.equal(reposted.repost, true);
  assert.deepEqual(section(reposted.full, "Done"), done);
  assert.deepEqual([fs.readFileSync(stateFile, "utf8"), fs.statSync(stateFile).mtimeMs], before);
}));

test("second project: each draws its own board into its own outbox, with none of the other's questions", scratch(async (e, dbs) => {
  const a = mk(e, dbs, "one");
  const b = mk(e, dbs, "two");
  for (const [h, word] of [[a, "aardvark"], [b, "buffalo"]]) {
    h.add(`${word}-spec`, "running");
    h.wait({ id: "w1", spec: spec(`${word}-spec`), question: `park the ${word}?` });
    h.perm("p1", `${word} · w1`, `feed the ${word}?`, NOW - 300);
    writeLead(h, NOW, [task(1, `groom the ${word}`, "in_progress")], []);
    assert.equal(await tick.run(h.project, { now: () => NOW, running: () => false }), "ticked");
  }
  for (const [h, own, other] of [[a, "aardvark", "buffalo"], [b, "buffalo", "aardvark"]]) {
    const op = h.oneBoard();
    assert.equal(section(op.full, "Needs you")[0], "Needs you (2)");
    for (const line of [`park the ${own}?`, `feed the ${own}?`, `groom the ${own}`]) assert.ok(op.full.includes(line), `${own}: ${line}`);
    assert.ok(!h.sent().includes(other), `${own}'s outbox and feed never name ${other}`);
  }
}));

test("no engine: the tick says since when it stopped; with an engine running it writes nothing", scratch(async (e, dbs) => {
  const h = fixtureDay(e, dbs, "stopped");
  questions.tick(h.dctx); // the engine's last write
  h.oneBoard();
  const later = NOW + 11 * 60;
  const seq = () => h.db.prepare("SELECT MAX(seq) AS s FROM events").get().s;
  const before = seq();

  assert.equal(await tick.run(h.project, { now: () => later, running: () => true }), "engine running");
  assert.deepEqual(h.newBoards(), []);
  assert.equal(seq(), before);

  assert.equal(await tick.run(h.project, { now: () => later, running: () => false }), "ticked");
  const op = h.oneBoard();
  assert.equal(op.text.split("\n")[0], `engine stopped since ${pause.fmt(NOW, NOW)}`);
}));

test("size: 25 and 40 open questions stay within 1,900 characters and count what they leave out", scratch(async (e, dbs) => {
  for (const count of [25, 40]) {
    const h = mk(e, dbs, `size${count}`);
    for (let i = 1; i <= 8; i++) h.add(`queued-work-number-${i}`, "queued");
    for (let i = 1; i <= 12; i++) h.ended(`finished-work-number-${i}`, NOW - 60 * i, `merged abc${i} (PR #${i})`);
    for (let i = 1; i <= count; i++) h.perm(`p${i}`, `demo · worker ${i}`, `Do you want to proceed with step ${i} of the long running migration of the reports?`, NOW - 1000 + i);
    assert.equal(await tick.run(h.project, { now: () => NOW, running: () => false }), "ticked");
    const op = h.oneBoard();
    assert.match(op.text, /\{\{c[0-9]+\}\}/, "the rows have jump links, so the cap is tested with their expansion");
    assert.ok(expanded(op.text).length <= CARD_MAX, `${count}: ${expanded(op.text).length} characters`);
    const needs = section(op.text, "Needs you");
    assert.equal(needs[0], `Needs you (${count})`);
    const shown = needs.filter((l) => /^[0-9]+\. /.test(l)).length;
    const more = /^\+([0-9]+) more, open the board( \{\{c[0-9]+\}\})?$/.exec(needs.at(-1));
    assert.ok(shown > 0 && more, `${count}: the list ends with +N more`);
    assert.equal(shown + Number(more[1]), count);
  }
}));

test("real state, read-only: this machine's open questions are on the board or counted", (t) => {
  const file = path.join(REAL_STATE, "engine", "agent-board.sqlite");
  const files = [file, `${file}-wal`, `${file}-shm`];
  if (!fs.existsSync(file)) return t.skip(`no real engine database: ${file}`);
  // a read-only connection to a WAL database makes the -wal and -shm files that are missing: not on the user's state
  if (!files.every((f) => fs.existsSync(f))) return t.skip("the real database has no -wal and -shm: opening it could create them");
  const family = () => fs.readdirSync(path.dirname(file)).filter((n) => n.startsWith(path.basename(file))).sort();
  const names = family();
  const db = new DatabaseSync(file, { readOnly: true }); // SQLite refuses every write on this connection
  try {
    db.exec("PRAGMA busy_timeout=5000");
    db.exec("BEGIN"); // one snapshot: a running engine writes this database
    const now = Date.now() / 1000;
    const data = board.gather(db, now, { config: {}, lead: null, seenAt: null });
    const op = board.render(data, { updated: now });
    const open = db.prepare("SELECT COUNT(*) AS n FROM questions WHERE answered_at IS NULL AND withdrawn_at IS NULL").get().n;
    db.exec("COMMIT");

    // messages hold numbers only: a failure must not print the real questions
    const length = expanded(op.text).length;
    assert.ok(length <= CARD_MAX, `${length} characters`);
    assert.equal(data.needs.length, open);
    const needs = section(op.text, open ? "Needs you" : "Nothing needs you");
    const shown = needs.filter((l) => /^[0-9]+\. .* · <t:[0-9]+:R>/.test(l));
    const more = Number((/^\+([0-9]+) more, open the board/.exec(needs.at(-1)) || [0, 0])[1]);
    assert.equal(shown.length + more, open, `${shown.length} shown and ${more} counted of ${open}`);
    shown.forEach((l, i) => assert.ok(l.startsWith(`${i + 1}. `) && l.includes(`<t:${Math.floor(data.needs[i].asked_at)}:R>`), `line ${i + 1} is question ${i + 1}`));
    assert.equal(db.prepare("SELECT total_changes() AS n").get().n, 0, "this connection changed no row");
    console.log(`real state: ${op.text.split("\n").length} lines, ${length} characters, ${open} open questions, ${shown.length} shown, ${more} counted`);
  } finally { db.close(); }
  // no mtime check: the running engine writes these files itself
  assert.deepEqual(family(), names, "no file appeared beside the database");
});

test("no leak: the fixtures made nothing under the real state directory", () => {
  const found = [];
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const d of entries) {
      if (d.name.includes(TAG)) found.push(path.join(dir, d.name));
      else if (d.isDirectory()) walk(path.join(dir, d.name));
    }
  };
  walk(REAL_STATE);
  assert.deepEqual(found, []);
});
