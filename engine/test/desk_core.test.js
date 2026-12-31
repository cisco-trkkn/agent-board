"use strict";
const test = require("node:test");
const cp = require("node:child_process");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const core = require("../lib/engine/core");
const dbm = require("../lib/engine/db");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const queue = require("../lib/engine/queue");
const rebuild = require("../lib/engine/rebuild");
const desk = require("../lib/desk");
const outbox = require("../lib/questions/outbox");
const lead = require("../lib/engine/lead");

const A = "docs/superpowers/specs/2026-01-01-alpha-design.md";
const B = "docs/superpowers/specs/2026-01-02-beta-design.md";
const REC = { option: "approve", why: "w", confidence: "low" };
const PLAN = "docs/superpowers/plans/2026-01-01-alpha.md";
const TASKS = { tasks: [{ subject: "T1", description: "Do T1.\n\n```json:metadata\n" + JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] }) + "\n```" }] };

// A multi-line reply is shaped: line 1 (icon, outcome) in the card, the following lines as bullets, the overflow in its detail
// file. This puts them back together.
const whole = (c) => { const [head, ...rest] = c.text.split("\n"); return [head.replace(/^ℹ️ /, ""), ...[...rest.filter((l) => l !== "details attached ↓ (detail.md)"),
  ...(c.files ? c.files[0].text.replace(/\n$/, "").split("\n") : [])].map((l) => l.replace(/^• /, ""))].join("\n"); };
// The board ops in the outbox that `seen` has not had yet (file names within one millisecond have no order)
function boards(seen) {
  let names = [];
  try { names = fs.readdirSync(outbox.dirOf("demo")).filter((n) => n.endsWith(".json")).sort(); } catch (_) { /* none yet */ }
  return names.filter((n) => !seen.has(n) && seen.add(n)).map((n) => JSON.parse(fs.readFileSync(path.join(outbox.dirOf("demo"), n), "utf8")))
    .filter((o) => o.op === "needs_you");
}
// a board's text without its `updated HH:MM` line, which the fake clock sets
const body = (t) => t.replace(/\nupdated [^\n]*$/, "");
const mark = (h, key) => Number((h.db.prepare("SELECT value FROM desk_state WHERE key=?").get(key) || {}).value);
const count = (h, table) => h.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const steps = (h) => h.db.prepare("SELECT detail FROM events WHERE kind='desk' ORDER BY seq").all().map((e) => JSON.parse(e.detail).step);

// A core on the fake backend; no plan is needed: the specs below are lead-run or parked, and the desk is paused at
// first so that no queued spec takes its turn unless a test resumes it.
function mk(o = {}) {
  const env = tmpEnv();
  homeChannel("demo");
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "edesk-"));
  fs.mkdirSync(path.join(repo, "docs/superpowers/plans"), { recursive: true });
  fs.writeFileSync(path.join(repo, `${PLAN}.tasks.json`), JSON.stringify(TASKS)); // an engine-run spec's plan (one task)
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, `#!/bin/sh\necho "$@" >> "${env.root}/ctl.log"\n`, { mode: 0o755 });
  const clock = { t: 1000 };
  const eng = core.start({ project: "demo", repo, backend: fake.createBackend({ now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
    tickMs: 0, sleep: async () => {}, notify: () => {}, desk: o.desk === undefined ? true : o.desk,
    report: o.report, integrate: o.real ? undefined : o.integrate || (async () => ({ outcome: "kept" })), finalize: async () => {}, revert: o.revert || (async () => {}) });
  const db = eng.db;
  // seeded rows go in with an event of their own, as every engine write does, so `rebuild --check` can replay them
  const seed = (table, row) => dbm.tx(db, () => { dbm.put(db, table, row); dbm.event(db, { kind: "test_seed", rows: [{ table, row }] }); });
  if (o.paused !== false) seed("desk_state", { key: "paused", value: "1", updated_at: 0 });
  let n = 0;
  const say = (text, extra = {}) => inbox.insert(db, { source: "user", source_id: String(100000 + ++n), kind: "message",
    payload: { text, message_id: String(500 + n), author_id: "1", reply_card: null, ...extra } }, clock.t);
  const tap = (custom_id) => inbox.insert(db, { source: "button", source_id: String(900000 + ++n), kind: "tap", payload: { custom_id, message_id: "m", author_id: "1" } }, clock.t);
  const lines = () => { try { return fs.readFileSync(paths.feedPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch (_) { return []; } };
  const cardsOut = () => lines().filter((l) => l.kind === "card").map((l) => l.card);
  const last = () => cardsOut().at(-1);
  const spec = (id, s = {}) => seed("specs", { id, position: s.position || 0, runner: s.runner || "lead", state: s.state || "queued", integration: "keep", push: 0,
    plan: PLAN, worktree: repo, created_at: 1, updated_at: 1, outcome: null, ...s });
  // an engine-run spec in its integrate: the row the tick runs, as `request_integrate` writes it
  const integrating = (id) => {
    spec(id, { runner: "engine", state: "integrating" });
    seed("steps", { key: `integrate:${id}:1`, spec: id, kind: "integrate", state: "intent", result: "{}", created_at: 1, updated_at: 1 });
  };
  return { env, eng, db, clock, say, tap, cardsOut, last, spec, ctl, repo, seed, integrating,
    done() { eng.stop(); env.restore(); fs.rmSync(repo, { recursive: true, force: true }); } };
}

test("status is answered at once from the database", async () => {
  const h = mk();
  try {
    h.spec(A, { position: 0 }); h.spec(B, { position: 1, state: "done", outcome: "merged abc" });
    h.say("status");
    await h.eng.tick();
    const [op, ...more] = boards(new Set());
    assert.deepEqual(more, []);
    assert.equal(body(op.full), "Nothing needs you\n\nDoing\npaused: by you\nlead side unknown\n\nNext\n1. alpha\n\nDone since you last wrote: nothing\n");
    const ev = h.db.prepare("SELECT detail FROM events WHERE kind='desk' ORDER BY seq").all().map((e) => JSON.parse(e.detail));
    assert.deepEqual(ev.map((e) => e.step), ["message", "action"]);
    assert.equal(ev[1].action, "status");
    assert.equal(h.db.prepare("SELECT state FROM inbox").get().state, "done");
  } finally { h.done(); }
});

// mutation: keep the reply card -> this test fails
test("status writes a repost op and no reply card", async () => {
  const h = mk();
  try {
    h.say("status");
    await h.eng.tick();
    const [op, ...more] = boards(new Set());
    assert.deepEqual(more, [], "the same tick's board step has nothing left to write");
    assert.deepEqual({ op: op.op, repost: op.repost }, { op: "needs_you", repost: true });
    assert.equal(op.full, op.text);
    assert.deepEqual(op.rows, []);
    assert.deepEqual(h.cardsOut(), []);
    assert.equal(count(h, "desk_cards"), 0);
    assert.deepEqual(["board_repost_at", "needs_you_at", "board_engine_at"].map((k) => mark(h, k)), [1000, 1000, 1000]);
  } finally { h.done(); }
});

// mutation: drop the 30 s check -> the second op carries repost and this fails
test("a second status inside 30 s edits in place", async () => {
  const h = mk();
  try {
    const seen = new Set();
    h.say("status");
    await h.eng.tick();
    boards(seen);
    h.clock.t = 1029;
    h.spec(A);
    h.say("status");
    await h.eng.tick();
    const [op, ...more] = boards(seen);
    assert.deepEqual(more, []);
    assert.equal(op.repost, undefined);
    assert.ok(op.full.includes("Next\n1. alpha"), "rendered fresh: the throttle of the tick does not hold it back");
    assert.deepEqual([mark(h, "board_repost_at"), mark(h, "needs_you_at")], [1000, 1029]);
  } finally { h.done(); }
});

// mutation: move board_repost_at on every status -> the status at 1031 edits in place and this fails
test("a status 31 s later reposts again", async () => {
  const h = mk();
  try {
    const seen = new Set();
    for (const t of [1000, 1020]) {
      h.clock.t = t;
      h.say("status");
      await h.eng.tick();
    }
    boards(seen);
    h.clock.t = 1031;
    h.say("status");
    await h.eng.tick();
    const [op, ...more] = boards(seen);
    assert.deepEqual(more, []);
    assert.equal(op.repost, true);
    assert.equal(mark(h, "board_repost_at"), 1031);
  } finally { h.done(); }
});

// mutation: drop the catch in respond -> the drain fails and no card is posted
test("a board that cannot be drawn is answered with one line, and the message is not retried", async (t) => {
  const h = mk();
  try {
    fs.mkdirSync(path.dirname(outbox.dirOf("demo")), { recursive: true });
    fs.writeFileSync(outbox.dirOf("demo"), "a file where the folder goes");
    const spy = t.mock.method(process.stderr, "write", () => true);
    try { h.say("status"); await h.eng.tick(); await h.eng.tick(); } finally { spy.mock.restore(); }
    assert.deepEqual(h.cardsOut().map((c) => [c.type, c.buttons.length]), [["reply", 0]]);
    assert.match(h.last().text, /^ℹ️ the board could not be drawn: [^\n]*$/);
    assert.equal(h.db.prepare("SELECT state FROM inbox").get().state, "done");
    assert.ok(Number.isNaN(mark(h, "board_repost_at")));
  } finally { h.done(); }
});

// mutation: reply with the op's collapsed text -> the last spec is missing
test("status without a project replies with the board's full text", () => {
  const h = mk();
  try {
    for (let i = 0; i < 80; i++) h.spec(`docs/superpowers/specs/2026-03-01-n${i}-${"x".repeat(30)}-design.md`, { position: i });
    const atomic = (fn) => fn();
    const emit = (kind, { rows = [], ...extra } = {}) => dbm.tx(h.db, () => {
      for (const [table, row] of rows) dbm.put(h.db, table, row);
      dbm.event(h.db, { ...extra, kind, rows: rows.map(([table, row]) => ({ table, row })) });
    });
    const dctx = desk.context({ db: h.db, now: () => 1000, emit, atomic, config: {} });
    desk.respond(dctx, { action: "status", args: {} }, null);
    const card = JSON.parse(h.db.prepare("SELECT detail FROM events WHERE kind='desk' ORDER BY seq DESC LIMIT 1").get().detail).card;
    assert.equal(card.type, "reply");
    assert.ok(whole(card).startsWith("Nothing needs you"), card.text);
    assert.ok(whole(card).includes(`80. n79-${"x".repeat(30)}`), "the whole board, not the collapsed one");
    assert.deepEqual(boards(new Set()), []);
    assert.ok(Number.isNaN(mark(h, "board_repost_at")));
  } finally { h.done(); }
});

test("skip needs a Confirm tap; the tap ends the spec, and a second tap is refused", async () => {
  const h = mk();
  try {
    h.spec(A);
    h.say("skip alpha");
    await h.eng.tick();
    const c = h.last();
    assert.equal(c.type, "confirm");
    assert.equal(c.text, "⏸ Confirm: skip alpha: it ends failed — skipped by the user; its branch is kept\n**Confirm or Cancel below**");
    assert.equal(h.db.prepare("SELECT state FROM specs WHERE id=?").get(A).state, "queued"); // nothing ran before the tap
    const yes = c.buttons[0].custom_id;
    h.tap(yes);
    await h.eng.tick();
    assert.deepEqual({ ...h.db.prepare("SELECT state, outcome FROM specs WHERE id=?").get(A) }, { state: "done", outcome: "failed — skipped by the user" });
    assert.equal(h.last().text, "ℹ️ skipping alpha");
    h.tap(yes);
    await h.eng.tick();
    assert.equal(h.last().text, "ℹ️ expired; ask again");
  } finally { h.done(); }
});

// Every tap that uses a Confirm card edits it: no buttons, and what happened under its first line.
// mutation: drop `card: shut(…)` from one of the three emits (cancel, state changed, confirm) -> its part fails
test("a used Confirm card loses its buttons and says what was chosen", async () => {
  const h = mk();
  const edits = () => h.cardsOut().filter((c) => c.edit);
  const ask = async (text) => { h.say(text); await h.eng.tick(); return h.last(); };
  const shut = (c, icon, line) => ({ id: c.id, type: "confirm", edit: true, text: `${c.text.split("\n")[0].replace(/^⏸/, icon)}\n• ${line}`, buttons: [] });
  try {
    h.spec(A, { position: 0 }); h.spec(B, { position: 1 });
    const cancelled = await ask("skip alpha");
    h.tap(cancelled.buttons[1].custom_id);
    await h.eng.tick();
    assert.deepEqual(edits(), [shut(cancelled, "ℹ️", "cancelled")]);
    assert.equal(h.last().text, "ℹ️ cancelled", "the reply still comes, after the edit");
    const stale = await ask("reorder beta 1");
    dbm.put(h.db, "specs", { ...h.db.prepare("SELECT * FROM specs WHERE id=?").get(B), position: 7 });
    h.tap(stale.buttons[0].custom_id);
    await h.eng.tick();
    assert.deepEqual(edits().slice(1), [shut(stale, "ℹ️", "not done: the state changed")]);
    const done = await ask("skip alpha");
    h.tap(done.buttons[0].custom_id);
    await h.eng.tick();
    assert.deepEqual(edits().slice(2), [shut(done, "✅", "confirmed")]);
    h.tap(done.buttons[0].custom_id); // a second tap edits nothing
    await h.eng.tick();
    assert.equal(edits().length, 3);
  } finally { h.done(); }
});

// mutation: drop final_review from the reaction's states -> "no spec is running" and this fails
test("a skip reaction works on a spec in its final review", async () => {
  const h = mk();
  try {
    h.spec(A, { runner: "engine", state: "final_review" });
    h.say("skip", { reaction: true });
    await h.eng.tick();
    const c = h.last();
    assert.equal(c.type, "confirm", c.text);
    assert.match(c.text, /^⏸ Confirm: skip alpha: /);
    h.tap(c.buttons[0].custom_id);
    await h.eng.tick();
    assert.deepEqual({ ...h.db.prepare("SELECT state, outcome FROM specs WHERE id=?").get(A) }, { state: "done", outcome: "failed — skipped by the user" });
  } finally { h.done(); }
});

// mutation: drop the stateKey comparison in onTap -> this test fails (the stale skip runs)
test("a confirm whose state changed since it was posted replies state changed", async () => {
  const h = mk();
  try {
    h.spec(A, { position: 0 }); h.spec(B, { position: 1 });
    h.say("reorder beta 1");
    await h.eng.tick();
    const yes = h.last().buttons[0].custom_id;
    dbm.put(h.db, "specs", { ...h.db.prepare("SELECT * FROM specs WHERE id=?").get(B), position: 7 }); // B moved meanwhile (a hand edit)
    h.tap(yes);
    await h.eng.tick();
    assert.equal(h.last().text, "ℹ️ state changed; ask again");
    assert.equal(h.db.prepare("SELECT position FROM specs WHERE id=?").get(B).position, 7);
  } finally { h.done(); }
});

test("a confirm tapped after 10 minutes is expired", async () => {
  const h = mk();
  try {
    h.say("resume");
    await h.eng.tick();
    const yes = h.last().buttons[0].custom_id;
    h.clock.t += 601;
    h.tap(yes);
    await h.eng.tick();
    assert.equal(h.last().text, "ℹ️ expired; ask again");
    assert.equal(h.db.prepare("SELECT value FROM desk_state WHERE key='paused'").get().value, "1");
  } finally { h.done(); }
});

// mutation: drop the paused check in startQueued -> the queued lead-run spec takes its turn while paused and this fails
test("pause keeps a queued spec from starting; resume lets it start", async () => {
  const h = mk();
  try {
    h.spec(A, { runner: "lead" });
    await h.eng.tick();
    assert.equal(h.db.prepare("SELECT state FROM specs WHERE id=?").get(A).state, "queued");
    h.say("resume");
    await h.eng.tick();
    h.tap(h.last().buttons[0].custom_id);
    await h.eng.tick();
    await h.eng.tick();
    assert.equal(h.db.prepare("SELECT state FROM specs WHERE id=?").get(A).state, "running"); // its lead turn
  } finally { h.done(); }
});

test("a parked spec gets a question card; a tap on an option answers it through engine signal", async () => {
  const h = mk({ paused: false });
  try {
    h.spec(A, { runner: "engine", state: "awaiting_you" });
    inbox.openWait(h.db, { spec: A, step: "core:step:k1", question: "tests red before the merge: all.zsh FAIL 1/3: zsh/x", kind: "cannot_tell", recommendation: REC }, h.clock.t);
    await h.eng.tick();
    const q = h.cardsOut().find((c) => c.type === "question");
    assert.match(q.text, /^alpha|docs/);
    assert.match(q.text, /tests red before the merge: all\.zsh FAIL 1\/3: zsh\/x\n\*\*I recommend approve \(low\)\*\*\n• w$/);
    assert.deepEqual(q.buttons.map((b) => b.label), ["approve", "deny", "fail"]);
    await h.eng.tick();
    assert.equal(h.cardsOut().filter((c) => c.type === "question").length, 1); // one card per wait
    h.tap(q.buttons[2].custom_id); // fail
    await h.eng.tick();
    const sig = h.db.prepare("SELECT * FROM inbox WHERE kind='signal'").get();
    assert.deepEqual(JSON.parse(sig.payload), { answer: "fail", note: "from Discord", wait: h.db.prepare("SELECT id FROM waits WHERE spec=?").get(A).id });
    assert.notEqual(h.db.prepare("SELECT answered_at FROM waits WHERE spec=?").get(A).answered_at, null);
    h.tap(q.buttons[0].custom_id); // a second tap on the same card
    await h.eng.tick();
    assert.equal(h.last().text, "ℹ️ answered fail at 00:16Z by you on Discord");
  } finally { h.done(); }
});

// mutation: route desk rows to desk.handle whatever deskOn is -> this test fails
test("with the desk off (TC_DESK=0) a message is dropped and posts nothing", async () => {
  const old = process.env.TC_DESK;
  process.env.TC_DESK = "0";
  const h = mk({ desk: false, paused: false });
  try {
    h.say("status");
    await h.eng.tick();
    assert.deepEqual({ ...h.db.prepare("SELECT state, reason FROM inbox").get() }, { state: "dropped", reason: "desk off (TC_DESK=0)" });
    assert.equal(h.cardsOut().length, 0);
  } finally { h.done(); if (old === undefined) delete process.env.TC_DESK; else process.env.TC_DESK = old; }
});

test("every desk table matches its replay (engine rebuild --check)", async () => {
  const h = mk();
  try {
    h.spec(A); h.spec(B, { position: 1 });
    for (const t of ["status", "skip beta", "pause"]) h.say(t);
    await h.eng.tick();
    assert.equal(mark(h, "board_repost_at"), 1000); // a repost is among what the replay has to match
    for (const c of h.cardsOut().filter((x) => x.type === "confirm")) h.tap(c.buttons[0].custom_id);
    await h.eng.tick();
    h.eng.stop();
    const r = rebuild.check("demo");
    assert.deepEqual(r.diffs, []);
    assert.equal(r.rc, 0);
  } finally { h.env.restore(); }
});

// an integrate that runs until its signal ends it, as the engine's own does
const pending = (seen) => (spec, signal) => new Promise((_, rej) => signal.addEventListener("abort", () => { seen.aborted = true; rej(new Error("engine stopped")); }));
const skipAlpha = async (h) => {
  h.say("skip alpha");
  await h.eng.tick();
  h.tap(h.last().buttons[0].custom_id);
  await h.eng.tick();
};

// mutation: drop run.ctl.abort() in core skipSpec -> the run goes on and this test fails
test("a skip of a spec whose integrate runs ends that run first, then the spec", async () => {
  const seen = { aborted: false };
  const h = mk({ paused: false, integrate: pending(seen) });
  try {
    h.integrating(A);
    await h.eng.tick(); // the run starts
    await skipAlpha(h);
    assert.equal(seen.aborted, true);
    assert.deepEqual({ ...h.db.prepare("SELECT state, outcome FROM specs WHERE id=?").get(A) }, { state: "done", outcome: "failed — skipped by the user" });
    assert.equal(h.db.prepare("SELECT state FROM steps WHERE kind='integrate'").get().state, "failed");
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='integrated'").get().n, 0);
    assert.equal(h.eng.halted, null);
  } finally { h.done(); }
});

// mutation: pass the integrate no skip signal in core (ictx(spec) alone) -> the suite runs to its end and this test fails
test("a skip kills the project suite the real integrate is running: nothing of it survives, no lock is left", async () => {
  const h = mk({ paused: false, real: true });
  try {
    fs.writeFileSync(path.join(h.repo, "docs/superpowers/engine.json"), JSON.stringify({ test: "echo $$ > suite.pid; sleep 8; touch survived" }));
    h.integrating(A);
    const file = path.join(h.repo, "suite.pid");
    for (let i = 0; i < 200 && !(fs.existsSync(file) && fs.readFileSync(file, "utf8").trim()); i++) { await h.eng.tick(); await new Promise((r) => setTimeout(r, 50)); }
    const pid = Number(fs.readFileSync(file, "utf8"));
    await skipAlpha(h);
    assert.equal(h.db.prepare("SELECT outcome FROM specs WHERE id=?").get(A).outcome, "failed — skipped by the user");
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM locks").get().n, 0);
    await new Promise((r) => setTimeout(r, 500));
    assert.throws(() => process.kill(pid, 0), "the suite shell is gone");
    assert.equal(fs.existsSync(path.join(h.repo, "survived")), false);
  } finally { h.done(); }
});

// mutation: drop the mergedAlready line in actions.run -> a `skipping alpha` reply appears and this test fails
test("a skip after the merge is on the target is refused: the run finishes", async () => {
  const seen = { aborted: false };
  const h = mk({ paused: false, integrate: pending(seen) });
  try {
    h.integrating(A);
    h.seed("steps", { key: "merge:alpha", spec: A, kind: "merge", state: "done", result: "{}", created_at: 1, updated_at: 1 });
    await h.eng.tick();
    await skipAlpha(h);
    assert.equal(h.last().text, "ℹ️ alpha has merged already; it finishes on its own");
    assert.ok(!h.cardsOut().some((c) => c.text === "skipping alpha"));
    assert.equal(seen.aborted, false);
    assert.equal(h.db.prepare("SELECT state FROM specs WHERE id=?").get(A).state, "integrating");
  } finally { h.done(); }
});

// mutation: drop the mergedAlready check in index.js skips() -> the spec is skipped and this test fails
test("a merge that lands between the Confirm tap and the skip itself refuses it too", async () => {
  const h = mk({ paused: false, integrate: pending({}) });
  try {
    h.integrating(A);
    h.seed("steps", { key: "merge:alpha", spec: A, kind: "merge", state: "done", result: "{}", created_at: 1, updated_at: 1 });
    h.seed("desk_state", { key: `skip:${A}`, value: "failed — skipped by the user", updated_at: 1 });
    await h.eng.tick();
    assert.equal(h.last().text, "ℹ️ alpha has merged already; it finishes on its own");
    assert.equal(h.db.prepare("SELECT state FROM specs WHERE id=?").get(A).state, "integrating");
    assert.equal(h.db.prepare("SELECT value FROM desk_state WHERE key=?").get(`skip:${A}`).value, null);
  } finally { h.done(); }
});

// mutation: drop the `=== false` continue in index.js skips() -> the mark is cleared and this test fails
test("a skip that cannot end yet (its revert waits for the main lock) keeps its mark for the next tick", async () => {
  const env = tmpEnv();
  try {
    const db = dbm.open("demo");
    dbm.put(db, "specs", { id: A, position: 0, runner: "engine", state: "integrating", integration: "merge", push: 0, created_at: 1, updated_at: 1 });
    dbm.put(db, "desk_state", { key: `skip:${A}`, value: "failed — skipped by the user", updated_at: 1 });
    const dctx = { db, now: () => 2, atomic: (fn) => fn(), emit: (kind, { rows = [] }) => { for (const [t, r] of rows) dbm.put(db, t, r); } };
    const mark = () => db.prepare("SELECT value FROM desk_state WHERE key=?").get(`skip:${A}`).value;
    await desk.afterDrain(dctx, { skip: async () => false });
    assert.equal(mark(), "failed — skipped by the user");
    await desk.afterDrain(dctx, { skip: async () => undefined });
    assert.equal(mark(), null);
    db.close();
  } finally { env.restore(); }
});

// A parked spec keeps the engine up by itself now (engine_idle.test.js); the desk's own term still decides for a forced
// end (`engine stop`, finish({ force: true })), which fails the spec and would otherwise let the engine go at once.
// mutation: drop the uncarded-wait term from desk.busy -> finish({ force: true }) is true before any card and this test fails
test("a forced end does not let the engine stop before a new wait has its question card", async () => {
  const h = mk({ paused: false });
  try {
    h.spec(A, { runner: "engine", state: "awaiting_you" });
    inbox.openWait(h.db, { spec: A, step: "integrate", question: "tests red before the merge", kind: "stop_class", recommendation: REC }, h.clock.t);
    assert.equal(await h.eng.finish(), false); // not forced: it idles, and nothing is failed
    assert.equal(outcomeOf(h, A).outcome, null);
    assert.equal(await h.eng.finish({ force: true }), false);
    assert.equal(outcomeOf(h, A).outcome, "failed — awaiting you: tests red before the merge");
    await h.eng.tick();
    assert.equal(h.cardsOut().filter((c) => c.type === "question").length, 1);
    h.clock.t += desk.LINGER_S() + 1; // the card's own desk event lingers; then nothing of the desk's is left
    assert.equal(await h.eng.finish({ force: true }), true);
  } finally { h.done(); }
});

// The row shapes later tasks and the pass check read (Task 1 carry-in).
test("a Confirm card row binds JSON args and a pass in seconds", async () => {
  const h = mk();
  try {
    h.spec(A);
    h.say("skip alpha");
    await h.eng.tick();
    const c = h.db.prepare("SELECT * FROM desk_cards WHERE type='confirm'").get();
    assert.equal(typeof c.args, "string");
    assert.deepEqual(JSON.parse(c.args), { spec: A });
    assert.equal(c.expires_at, 1000 + 600);
    assert.equal(c.used_at, null);
  } finally { h.done(); }
});

// A real git repo: the check reads what is committed on main, never the working file.
// mutation: drop the enqueueCheck refusal in actions.run -> the unapproved spec is queued and this fails
test("enqueue takes only a spec committed on main with Status: approved, and queues it lead-run", async () => {
  const h = mk();
  const C = "docs/superpowers/specs/2026-01-03-gamma-design.md";
  const git = (...a) => cp.execFileSync("git", ["-C", h.repo, "-c", "user.email=t@example.com", "-c", "user.name=T", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" });
  const write = (status) => fs.writeFileSync(path.join(h.repo, C), `# Gamma\n\nDate: 2026-01-03 · Status: ${status}\n`);
  const commit = () => { git("add", C); git("commit", "-q", "-m", "spec"); };
  const enqueue = async () => {
    h.say(`enqueue ${C}`);
    await h.eng.tick();
    h.tap(h.last().buttons[0].custom_id);
    await h.eng.tick();
    return h.last().text;
  };
  try {
    git("init", "-q", "-b", "main");
    fs.mkdirSync(path.join(h.repo, "docs/superpowers/specs"), { recursive: true });
    write("approved"); // in the working tree only
    assert.equal(await enqueue(), `ℹ️ ${C} is not committed on main`);
    write("draft"); commit();
    write("approved"); // approved in the working tree, draft on main
    assert.equal(await enqueue(), `ℹ️ ${C} is not approved (its header has no Status: approved)`);
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE kind='enqueue'").get().n, 0);
    commit();
    assert.match(await enqueue(), /^ℹ️ queued gamma for the on-demand lead \(batch desk-1970-01-01\)$/);
    await h.eng.tick();
    assert.deepEqual({ ...h.db.prepare("SELECT runner, integration, push, worktree FROM specs WHERE id=?").get(C) }, { runner: "lead", integration: "keep", push: 0, worktree: null });
  } finally { h.done(); }
});

// mutation: drop the integrations check in actions.run -> the spec is queued with `keep` and this fails
test("enqueue from the desk obeys engine.json integrations: a disallowed one queues nothing; mr queues with push", async () => {
  const h = mk();
  const C = "docs/superpowers/specs/2026-01-03-gamma-design.md";
  const git = (...a) => cp.execFileSync("git", ["-C", h.repo, "-c", "user.email=t@example.com", "-c", "user.name=T", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" });
  const enqueues = () => h.db.prepare("SELECT payload FROM inbox WHERE kind='enqueue' ORDER BY id").all().map((r) => JSON.parse(r.payload));
  try {
    git("init", "-q", "-b", "main");
    fs.mkdirSync(path.join(h.repo, "docs/superpowers/specs"), { recursive: true });
    fs.writeFileSync(path.join(h.repo, C), "# Gamma\n\nStatus: approved\n");
    git("add", C); git("commit", "-q", "-m", "spec");
    fs.writeFileSync(path.join(h.repo, "docs/superpowers/engine.json"), JSON.stringify({ integrations: ["mr"] }));
    await confirmSaid(h, `enqueue ${C}`); // no earlier batch: the desk's integration is `keep`
    assert.equal(h.last().text, "ℹ️ integration keep is not allowed in this project (engine.json integrations: mr)");
    assert.deepEqual(enqueues(), []);
    queue.enqueue(h.db, A, { runner: "lead", integration: "mr", push: 0, batch: "b0" }, h.clock.t); // the batch's defaults
    await confirmSaid(h, `enqueue ${C}`);
    assert.deepEqual(enqueues().map((p) => [p.integration, p.push]), [["mr", 0], ["mr", 1]]);
  } finally { h.done(); }
});

const confirmSaid = async (h, text) => {
  h.say(text);
  await h.eng.tick();
  h.tap(h.last().buttons[0].custom_id);
  await h.eng.tick();
};
const ctlLog = (h) => { try { return fs.readFileSync(path.join(h.env.root, "ctl.log"), "utf8"); } catch (_) { return ""; } };

test("idea files the text through tmux-ctl and reacts on the user's message", async () => {
  const h = mk();
  try {
    h.say("idea show the queue age on the board");
    await h.eng.tick();
    assert.equal(ctlLog(h), "idea show the queue age on the board\n");
    const c = h.last();
    assert.deepEqual({ text: c.text, react: c.react, react_to: c.react_to }, { text: "ℹ️ idea filed", react: "💡", react_to: "501" });
    assert.equal(h.cardsOut().filter((x) => x.type === "confirm").length, 0);
  } finally { h.done(); }
});

// tmux-ctl idea reads a text that is exactly --done as its flag and files nothing.
test("an idea that is exactly --done is refused: never reported as filed", async () => {
  const h = mk();
  try {
    h.say("idea --done");
    await h.eng.tick();
    assert.equal(h.last().text, "ℹ️ not filed: tmux-ctl reads --done as its own flag; write the idea in words");
    assert.equal(h.last().react, undefined);
    assert.equal(ctlLog(h), "");
  } finally { h.done(); }
});

// mutation: drop the paused check in core dispatch() -> the pending job starts while paused and this fails
test("pause keeps a pending job from starting; once unpaused it starts", async () => {
  const h = mk();
  try {
    h.spec(A, { runner: "engine", state: "running" });
    h.seed("jobs", { id: "alpha:implement1:1", spec: A, kind: "implement", task: 1, tier: "standard", model: "sonnet", effort: "medium",
      state: "pending", attempt: 1, needs_you_total: 0, detail: "{}" });
    const state = () => h.db.prepare("SELECT state FROM jobs").get().state;
    await h.eng.tick();
    assert.equal(state(), "pending");
    await confirmSaid(h, "resume");
    await h.eng.tick();
    assert.equal(h.eng.halted, null);
    assert.equal(state(), "running");
  } finally { h.done(); }
});

// An earlier integrate's result (red before the merge, approved, run again) says nothing about this run's merge.
// mutation: count any earlier `integrated` event as this run's result in mergedAlready -> this test fails
test("a skip after the merge of a second integrate run is refused too: only a red result after the merge lets it through", async () => {
  let runs = 0;
  const seen = { aborted: false };
  const second = pending(seen);
  const h = mk({ paused: false, integrate: (spec, signal) => (++runs === 1 ? Promise.resolve({ outcome: "tests_red_before" }) : second(spec, signal)) });
  const ticks = async (done) => { for (let i = 0; i < 10 && !done(); i++) await h.eng.tick(); assert.ok(done(), `not reached; halted: ${h.eng.halted}`); };
  try {
    h.integrating(A);
    await ticks(() => h.cardsOut().some((c) => c.type === "question")); // red before the merge: the spec parks
    h.tap(h.cardsOut().find((c) => c.type === "question").buttons[0].custom_id); // approve: integrate again
    await ticks(() => runs === 2);
    h.seed("steps", { key: "merge:alpha", spec: A, kind: "merge", state: "done", result: "{}", created_at: 1, updated_at: 1 });
    await skipAlpha(h);
    assert.equal(h.last().text, "ℹ️ alpha has merged already; it finishes on its own");
    assert.equal(seen.aborted, false);
    assert.equal(h.db.prepare("SELECT state FROM specs WHERE id=?").get(A).state, "integrating");
  } finally { h.done(); }
});

// A red result after the merge can be skipped: the core reverts that merge before the spec ends.
test("a skip after a red result of the merge is accepted", () => {
  const env = tmpEnv();
  try {
    const db = dbm.open("demo");
    dbm.put(db, "specs", { id: A, position: 0, runner: "engine", state: "integrating", integration: "merge", push: 0, created_at: 1, updated_at: 1 });
    dbm.put(db, "steps", { key: "merge:alpha", spec: A, kind: "merge", state: "done", result: "{}", created_at: 1, updated_at: 1 });
    const s = db.prepare("SELECT * FROM specs WHERE id=?").get(A);
    const actions = require("../lib/desk/actions");
    dbm.event(db, { spec: A, kind: "integrated", outcome: "tests_red_before" });
    assert.equal(actions.mergedAlready(db, s), true);
    dbm.event(db, { spec: A, kind: "integrated", outcome: "tests_red" });
    assert.equal(actions.mergedAlready(db, s), false);
    db.close();
  } finally { env.restore(); }
});

// A skip whose revert of a red merge waits for the main lock: the strategy's own `done` is pending too.
const outcomeOf = (h, id) => ({ ...h.db.prepare("SELECT state, outcome FROM specs WHERE id=?").get(id) });
const failEvents = (h) => h.db.prepare("SELECT detail FROM events WHERE kind IN ('fail_spec','spec_done') ORDER BY seq").all().map((e) => JSON.parse(e.detail).outcome);
const redThenFail = (h) => dbm.tx(h.db, () => {
  dbm.event(h.db, { spec: A, kind: "integrated", outcome: "tests_red" });
  dbm.event(h.db, { spec: A, kind: "signal", step: "architect:tests_red_after_merge::", answer: "deny", question: "q", wait: "w" });
});
const SKIP = "failed — skipped by the user";

// mutation: drop the skip-mark check in core pump -> the pending `done` takes the freed lock and the outcome is its own
test("a skip that waits for the revert lock keeps its outcome: the pending done does not run", async () => {
  let locked = true;
  const h = mk({ paused: false, revert: async () => (locked ? { outcome: "waiting" } : { outcome: "reverted" }) });
  try {
    h.spec(A, { runner: "engine", state: "integrating" });
    redThenFail(h);
    await h.eng.tick(); // the strategy's done waits for the lock
    assert.equal(outcomeOf(h, A).state, "integrating");
    await skipAlpha(h);
    assert.equal(h.last().text, "ℹ️ skipping alpha");
    locked = false;
    await h.eng.tick();
    await h.eng.tick();
    assert.equal(h.eng.halted, null);
    assert.deepEqual(outcomeOf(h, A), { state: "done", outcome: SKIP });
    assert.deepEqual(failEvents(h), [SKIP]);
  } finally { h.done(); }
});

// The lock frees between the tick's pump and the desk's turn.
test("a skip that wins the revert lock ends the spec once: the pending done never overwrites its outcome", async () => {
  let calls = 0;
  const h = mk({ paused: false, revert: async () => (++calls === 1 ? { outcome: "waiting" } : { outcome: "reverted" }) });
  try {
    h.spec(A, { runner: "engine", state: "integrating" });
    redThenFail(h);
    h.seed("desk_state", { key: `skip:${A}`, value: SKIP, updated_at: 1 });
    for (let i = 0; i < 3; i++) await h.eng.tick();
    assert.equal(h.eng.halted, null);
    assert.deepEqual(outcomeOf(h, A), { state: "done", outcome: SKIP });
    assert.deepEqual(failEvents(h), [SKIP]);
  } finally { h.done(); }
});

// mutation: drop the skip-mark check in core advance() (the integrate runs) or in dispatch() (the job starts)
test("while a skip waits for the revert lock, no step of the spec runs and no job of it starts", async () => {
  let runs = 0;
  const h = mk({ paused: false, revert: async () => ({ outcome: "waiting" }), integrate: async () => { runs++; return { outcome: "kept" }; } });
  try {
    h.integrating(A);
    h.seed("jobs", { id: "alpha:fix1:1", spec: A, kind: "fix", task: 1, tier: "standard", model: "sonnet", effort: "medium",
      state: "pending", attempt: 1, needs_you_total: 0, detail: "{}" });
    dbm.tx(h.db, () => dbm.event(h.db, { spec: A, kind: "integrated", outcome: "tests_red" }));
    h.seed("desk_state", { key: `skip:${A}`, value: SKIP, updated_at: 1 });
    for (let i = 0; i < 4; i++) await h.eng.tick();
    assert.equal(h.eng.halted, null);
    assert.equal(runs, 0);
    assert.equal(h.db.prepare("SELECT state FROM jobs").get().state, "pending");
  } finally { h.done(); }
});

// With the desk off nothing would ever clear a mark left by an earlier engine: it holds nothing back.
// mutation: drop `deskOn &&` from core skipPending -> the spec is held for ever and this fails
test("with the desk off a left-over skip mark holds nothing back", async () => {
  let runs = 0;
  const h = mk({ paused: false, desk: false, integrate: async () => { runs++; return { outcome: "kept" }; } });
  try {
    h.integrating(A);
    h.seed("desk_state", { key: `skip:${A}`, value: SKIP, updated_at: 1 });
    for (let i = 0; i < 4; i++) await h.eng.tick();
    assert.equal(h.eng.halted, null);
    assert.equal(runs, 1);
  } finally { h.done(); }
});

// mutation: drop the stale-card check in onMessage -> the old card's reply gets a Confirm card for the newer question
test("an option word replying to an old question card replies state changed and changes nothing", async () => {
  const h = mk({ paused: false });
  const ask = (q) => inbox.openWait(h.db, { spec: A, step: "core:step:k1", question: q, kind: "cannot_tell", recommendation: REC }, h.clock.t);
  const signals = () => h.db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE kind='signal'").get().n;
  const refused = async (card) => {
    const before = h.cardsOut().length;
    const had = signals();
    h.say("Approve", { reply_card: card.id });
    await h.eng.tick();
    const out = h.cardsOut().slice(before);
    assert.deepEqual(out.map((c) => [c.type, c.text]), [["reply", "ℹ️ state changed; ask again"]]);
    assert.equal(signals(), had);
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM desk_reads").get().n, 0);
  };
  try {
    h.spec(A, { runner: "engine", state: "awaiting_you" });
    ask("OLD: rerun the lint step?");
    await h.eng.tick();
    const old = h.cardsOut().find((c) => c.type === "question");
    inbox.signal(h.db, A, "approve", "terminal", h.clock.t); // answered in the terminal: the card stays unused
    await h.eng.tick();
    assert.equal(inbox.openWaitFor(h.db, A), null);
    await refused(old); // no open wait at all
    h.clock.t += 1;
    h.spec(A, { runner: "engine", state: "awaiting_you" });
    ask("NEW: delete the release branch?");
    await h.eng.tick();
    const fresh = h.cardsOut().filter((c) => c.type === "question").at(-1);
    assert.notEqual(fresh.id, old.id);
    await refused(old); // a newer question is open
    assert.equal(inbox.openWaitFor(h.db, A).question, "NEW: delete the release branch?");
    h.say("approve", { reply_card: fresh.id }); // the current card still answers
    await h.eng.tick();
    assert.equal(h.last().text, "⏸ Confirm: answer alpha: approve\n**Confirm or Cancel below**");
  } finally { h.done(); }
});

// mutation: drop the lead line in actions.run -> no line; drop its `runner === "lead"` or `running` condition -> extra lines
test("skipping a running lead-run spec tells its lead once; a queued or engine-run spec gets no line", async () => {
  const C = "docs/superpowers/specs/2026-01-03-gamma-design.md";
  const D = "docs/superpowers/specs/2026-01-04-delta-design.md";
  const h = mk();
  try {
    h.spec(A, { position: 0, runner: "lead", state: "running" });
    h.spec(B, { position: 1, runner: "lead", state: "queued" });
    h.spec(C, { position: 2, runner: "engine", state: "running" });
    h.spec(D, { position: 3, runner: "engine", state: "queued" });
    for (const name of ["alpha", "beta", "gamma", "delta"]) await confirmSaid(h, `skip ${name}`);
    await h.eng.tick();
    for (const id of [A, B, C, D]) assert.deepEqual(outcomeOf(h, id), { state: "done", outcome: SKIP }, id);
    const told = h.db.prepare("SELECT kind, spec, json_extract(detail, '$.lead_line') AS line FROM events WHERE json_extract(detail, '$.lead_line') IS NOT NULL").all().map((r) => ({ ...r }));
    const line = `[Desk] skip: ${A} was skipped from Discord; it ended ${SKIP}. Stop its work, keep its branch, do not merge or push.`;
    assert.deepEqual(told, [{ kind: "desk", spec: A, line }]);
    lead.publish("demo", h.db); // what the resident or on-demand lead is typed
    const published = fs.readFileSync(lead.leadPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l).text);
    assert.deepEqual(published.filter((t) => t.startsWith("[Desk]")), [line]);
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); }
});

// mutation: no stopLineDue check in actions.run -> a line while another spec's on-demand lead holds window claude
for (const [what, askSpec, lines] of [["another spec's on-demand lead is active", B, 0], ["its own on-demand lead is active", A, 1], ["no on-demand lead is active", null, 1]]) {
  test(`the skip stop line when ${what}: ${lines}`, async () => {
    const h = mk();
    try {
      h.spec(A, { runner: "lead", state: "running" });
      if (askSpec) h.seed("lead_asks", { id: "L1", ask: "run it", spec: askSpec, state: "running", created_at: 1 });
      await confirmSaid(h, "skip alpha");
      await h.eng.tick();
      assert.deepEqual(outcomeOf(h, A), { state: "done", outcome: SKIP });
      const told = h.db.prepare("SELECT spec FROM events WHERE json_extract(detail, '$.lead_line') LIKE '[Desk] skip:%'").all().map((r) => r.spec);
      assert.deepEqual(told, Array(lines).fill(A));
    } finally { h.done(); }
  });
}

// mutation: list Done before Doing, or every ended spec -> this fails
test("status keeps running, next and the lead line on the board whatever has piled up", async () => {
  const h = mk();
  const id = (name) => `docs/superpowers/specs/2026-02-01-${name}-design.md`;
  try {
    const long = `failed — ${"x".repeat(400)}`;
    for (let i = 0; i < 40; i++) {
      const n = String(i).padStart(2, "0");
      h.spec(id(`d${n}`), { position: i, state: "done", outcome: long, updated_at: 100 + i });
      dbm.event(h.db, { kind: "spec_done", spec: id(`d${n}`), ts: 100 + i, outcome: long });
    }
    h.spec(A, { position: 40, runner: "engine", state: "running" });
    h.spec(B, { position: 41, state: "queued" });
    h.seed("jobs", { id: "alpha:implement1:1", spec: A, kind: "implement", task: 1, tier: "standard", model: "sonnet", effort: "medium",
      state: "running", window: "alpha·implement1", attempt: 1, needs_you_total: 0, detail: "{}" });
    h.seed("lead_asks", { id: "L1", ask: "write the policies spec", state: "running", created_at: 1 });
    h.say("status");
    await h.eng.tick();
    const op = boards(new Set()).find((o) => o.repost);
    const done = ["Done since you last wrote", ...[39, 38, 37, 36, 35, 34].map((i) => `d${i}: failed`), "+34 earlier"].join("\n");
    assert.equal(body(op.full), ["Nothing needs you",
      "Doing\npaused: by you\nalpha: running\njob alpha:implement1:1 (alpha·implement1)\non-demand lead: running: write the policies spec\nlead side unknown",
      "Next\n1. beta", done, ""].join("\n\n").replace(/\n\n$/, "\n"));
    assert.equal(op.text, op.full); // it fits: nothing collapsed
  } finally { h.done(); }
});

// An outcome can be long free text: the board names its word only.
test("status names an ended spec by its outcome word", async () => {
  const h = mk();
  try {
    h.spec(A, { state: "done", outcome: `kept ${"m".repeat(120)}` });
    dbm.event(h.db, { kind: "spec_done", spec: A, ts: 500, outcome: `kept ${"m".repeat(120)}` });
    h.say("status");
    await h.eng.tick();
    const op = boards(new Set()).find((o) => o.repost);
    assert.ok(op.full.includes("\nNext: nothing\n\nDone since you last wrote\nalpha: kept\n\nupdated "), op.full);
  } finally { h.done(); }
});

// mutation: drop 'mr_automerge' from mergedAlready -> the spec is skipped while GitLab still merges it
test("a skip after GitLab auto-merge is set is refused: the run finishes", async () => {
  const seen = { aborted: false };
  const h = mk({ paused: false, integrate: pending(seen) });
  try {
    h.integrating(A);
    h.seed("steps", { key: `mr_automerge:${A}`, spec: A, kind: "mr_automerge", state: "done", result: "{}", created_at: 1, updated_at: 1 });
    await h.eng.tick();
    await skipAlpha(h);
    assert.equal(h.last().text, "ℹ️ alpha has merged already; it finishes on its own");
    assert.equal(seen.aborted, false);
    assert.equal(outcomeOf(h, A).state, "integrating");
  } finally { h.done(); }
});

// final review I3: the phone's 🛑 / ▶️ / ⏭️ reactions arrive as rows marked `reaction`
test("a reaction row is pause, resume or skip of the running spec, each behind its Confirm card", async () => {
  const h = mk({ paused: false });
  try {
    h.spec(A, { state: "running" });
    h.spec(B, { position: 1 });
    for (const word of ["pause", "resume", "skip"]) {
      h.say(word, { reaction: true });
      await h.eng.tick();
      assert.equal(h.last().type, "confirm", word);
    }
    assert.deepEqual(h.cardsOut().map((c) => c.text),
      ["⏸ Confirm: pause: no new job starts; a running job finishes\n**Confirm or Cancel below**", "⏸ Confirm: resume dispatch\n**Confirm or Cancel below**", "⏸ Confirm: skip alpha: it ends failed — skipped by the user; its branch is kept\n**Confirm or Cancel below**"]);
    assert.equal(h.db.prepare("SELECT value FROM desk_state WHERE key='paused'").get(), undefined); // nothing changes before the tap
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM desk_reads").get().n, 0); // never the model
  } finally { h.done(); }
});

test("a ⏭️ reaction with no spec running is answered, not guessed", async () => {
  const h = mk();
  try {
    h.spec(A); // queued only
    h.say("skip", { reaction: true });
    await h.eng.tick();
    assert.deepEqual({ type: h.last().type, text: h.last().text }, { type: "reply", text: "ℹ️ no spec is running" });
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM desk_reads").get().n, 0);
  } finally { h.done(); }
});

// ---- the desk acts on its own words only; other text is the resident lead's ---------------------------------------

// mutation: emit a second desk event for free text -> this test fails
test("free text makes no reading, no lead ask and no reply", async () => {
  const h = mk();
  try {
    h.say("what is running right now?");
    h.say("lead fix the thing");
    await h.eng.tick();
    await h.eng.tick();
    assert.deepEqual(steps(h), ["message", "message"]);
    for (const t of ["desk_reads", "lead_asks", "desk_cards"]) assert.equal(count(h, t), 0, t);
    assert.deepEqual(h.cardsOut(), []);
    assert.deepEqual(h.db.prepare("SELECT state FROM inbox").all().map((r) => r.state), ["done", "done"]);
  } finally { h.done(); }
});

// mutation: answer a lead's question with free text -> the wait is answered and this test fails
test("a free-text reply to a left-over lead question is not answered", async () => {
  const h = mk();
  try {
    inbox.openWait(h.db, { spec: "lead:L1", step: "desk:lead", question: "one spec or two?", kind: "needs_you", recommendation: REC }, h.clock.t);
    await h.eng.tick();
    const q = h.last();
    assert.equal(q.type, "question");
    h.say("neither, wait", { reply_card: q.id });
    await h.eng.tick();
    assert.equal(h.cardsOut().length, 1);
    assert.notEqual(inbox.openWaitFor(h.db, "lead:L1"), null);
    assert.equal(count(h, "desk_reads"), 0);
  } finally { h.done(); }
});

// An option word replying to a used card whose wait is still open: it is the desk's word, and answers nothing.
test("an option word replying to a used card queues no reading", async () => {
  const h = mk();
  try {
    h.spec(A, { runner: "engine", state: "awaiting_you" });
    inbox.openWait(h.db, { spec: A, step: "core:step:k1", question: "rerun the lint step?", kind: "cannot_tell", recommendation: REC }, h.clock.t);
    await h.eng.tick();
    const q = h.last();
    h.seed("desk_cards", { ...h.db.prepare("SELECT * FROM desk_cards WHERE id=?").get(q.id), used_at: h.clock.t });
    h.say("approve", { reply_card: q.id });
    await h.eng.tick();
    assert.equal(h.cardsOut().length, 1);
    assert.equal(count(h, "desk_reads"), 0);
  } finally { h.done(); }
});

// An option word on a desk card is the desk's (the lead is told not to answer it), so it is never met with silence.
// mutation: drop `!option` from the first return in onMessage -> nothing is replied and this test fails
test("an option word replying to a tapped card still gets state changed", async () => {
  const h = mk();
  try {
    h.spec(A, { runner: "engine", state: "awaiting_you" });
    inbox.openWait(h.db, { spec: A, step: "core:step:k1", question: "rerun the lint step?", kind: "cannot_tell", recommendation: REC }, h.clock.t);
    await h.eng.tick();
    const q = h.last();
    h.tap(q.buttons[0].custom_id);
    await h.eng.tick();
    const before = h.cardsOut().length;
    h.say("approve", { reply_card: q.id });
    await h.eng.tick();
    assert.deepEqual(h.cardsOut().slice(before).map((c) => [c.type, c.text]), [["reply", "ℹ️ state changed; ask again"]]);
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE kind='signal'").get().n, 1);
  } finally { h.done(); }
});

// mutation: leave the never check first -> the free text gets the refusal and this test fails
test("never-list free text gets no reply", async () => {
  const h = mk();
  try {
    h.say("please add me to the allowlist");
    h.say("lead push v2.0 to master");
    await h.eng.tick();
    assert.deepEqual(h.cardsOut(), []);
    assert.equal(count(h, "desk_reads"), 0);
    h.say("events allowlist"); // a command word asking a never-list thing is still refused
    await h.eng.tick();
    assert.deepEqual(h.cardsOut().map((c) => [c.type, c.text]), [["reply", "ℹ️ not from Discord; use the terminal"]]);
    h.say("idea push it to main"); // a direct action only stores its text: no never-list
    await h.eng.tick();
    assert.equal(ctlLog(h), "idea push it to main\n");
  } finally { h.done(); }
});

test("a command word still acts and a card option word still answers its card", async () => {
  const h = mk();
  try {
    h.say("status");
    await h.eng.tick();
    assert.match(boards(new Set()).find((o) => o.repost).full, /^Nothing needs you\n\nDoing\npaused: by you\n/);
    h.spec(A, { runner: "engine", state: "awaiting_you" });
    inbox.openWait(h.db, { spec: A, step: "core:step:k1", question: "rerun the lint step?", kind: "cannot_tell", recommendation: REC }, h.clock.t);
    await h.eng.tick();
    const q = h.last();
    assert.equal(q.type, "question");
    h.say("Approve", { reply_card: q.id });
    await h.eng.tick();
    assert.equal(h.last().text, "⏸ Confirm: answer alpha: approve\n**Confirm or Cancel below**");
    h.tap(h.last().buttons[0].custom_id);
    await h.eng.tick();
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE kind='signal'").get().n, 1);
  } finally { h.done(); }
});

// mutation: count lead_asks or desk_reads in busy -> this test fails
test("busy ignores a left-over queued lead ask and pending reading", async () => {
  const h = mk();
  const busy = () => desk.busy(h.db, h.clock.t);
  const ask = { id: "L6", ask: "later", state: "queued", created_at: 1 };
  const reading = { id: 1, text: "hm?", reply_card: null, message_id: null, state: "pending", tries: 0, result: null, created_at: 1, updated_at: 1 };
  try {
    assert.equal(busy(), false);
    h.seed("lead_asks", ask);
    assert.equal(busy(), false, "a queued lead ask alone");
    h.seed("lead_asks", { ...ask, state: "done" });
    h.seed("desk_reads", reading);
    assert.equal(busy(), false, "a pending reading alone");
    h.seed("lead_asks", ask);
    await h.eng.tick();
    assert.equal(await h.eng.finish(), true);
    assert.equal(h.db.prepare("SELECT state FROM desk_reads").get().state, "pending");
    assert.equal(h.db.prepare("SELECT state FROM lead_asks").get().state, "queued");
  } finally { h.done(); }
});

// mutation: queue a lead ask at the turn, or skip lead_turn lines with the desk on -> this test fails
test("a lead-run spec's turn starts no desk lead", async () => {
  const old = process.env.TC_DESK;
  process.env.TC_DESK = "1"; // lead.publish reads paths.deskOn
  const h = mk({ paused: false });
  try {
    h.spec(A, { runner: "lead" });
    await h.eng.tick();
    await h.eng.tick();
    assert.equal(outcomeOf(h, A).state, "running");
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='lead_turn'").get().n, 1);
    assert.equal(count(h, "lead_asks"), 0);
    assert.equal(paths.deskOn("demo"), true);
    lead.publish("demo", h.db);
    const published = fs.readFileSync(lead.leadPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l).text);
    assert.deepEqual(published, [`[Engine] your turn: ${A}`]);
  } finally { h.done(); if (old === undefined) delete process.env.TC_DESK; else process.env.TC_DESK = old; }
});

// ---- S4 a: cards in the one message shape ----
const shapeLib = require("../lib/discord/shape");
const cardsLib = require("../lib/desk/cards");

test("cards in shape: question/confirm/reply/lead text passes shape.check with caps post and is <= 900", () => {
  const waitRow = (q, rec) => ({ spec: A, question: q, options: "approve|deny", recommendation: rec, step: "integrate" });
  const all = [
    cardsLib.question("c1", waitRow("tests red before the merge", REC)),
    cardsLib.question("c2", waitRow("tests red before the merge", null)),
    cardsLib.confirm("c3", "skip alpha", "abc"),
    cardsLib.reply("c4", "skipping alpha"),
    cardsLib.lead("c5", "failed", "write the spec", "start failed"),
    cardsLib.lead("c6", "done", "write the spec"),
  ];
  for (const c of all) {
    assert.ok(Array.from(c.text).length <= 900, c.id);
    assert.deepEqual(shapeLib.check(c.text, { caps: "post" }), { ok: true, problems: [] }, `${c.id}: ${c.text}`);
    assert.equal("files" in c, false, c.id);
  }
  assert.ok(all[0].text.startsWith("⏸ ") && all[0].text.includes("**I recommend approve (low)**") && all[1].text.includes("**Pick an option below**"));
  assert.ok(all[4].text.startsWith("❌ ") && all[5].text.startsWith("✅ "));
});

test("a question with a 3000-char evidence block has files[0].name 'detail.md' holding the whole evidence", () => {
  const evidence = Array.from({ length: 100 }, (_, i) => `evidence line ${i} ${"z".repeat(20)}`).join("\n");
  assert.ok(evidence.length > 2900);
  const c = cardsLib.question("c1", { spec: A, question: `tests red\n${evidence}\nI recommend approve (low): w`, options: "approve|deny", recommendation: REC, step: "integrate" });
  assert.equal(c.files[0].name, "detail.md");
  assert.ok(c.files[0].text.includes(evidence));
  assert.ok(Array.from(c.text).length <= 900);
  assert.deepEqual(c.buttons.map((b) => b.label), ["approve", "deny"]);
});

test("edited swaps ⏸ for ✅ and keeps the answered line whole", () => {
  const c = cardsLib.edited("c1", `⏸ ${"q".repeat(500)}`, "approve", Date.UTC(2026, 0, 1, 9, 5, 0) / 1000, "beta");
  const [head, tail] = c.text.split("\n");
  assert.ok(head.startsWith("✅ q") && head.endsWith("…") && !head.includes("⏸"));
  assert.equal(tail, "• answered approve at 09:05Z; resumes when beta is done");
  assert.equal(c.edit, true);
});

// Each action can be refused after its Confirm card was posted, with the card's state key unchanged.
// mutation: drop `refused` from one of these returns in actions.run -> that row's card says "✅ … confirmed"
test("a Confirm card of a refused action loses its buttons and says it was refused", async () => {
  const h = mk({ paused: false, integrate: pending({}) });
  const refused = async (text, reply, before = () => {}) => {
    h.say(text); await h.eng.tick();
    const c = h.last();
    assert.equal(c.type, "confirm", text);
    before();
    const n = h.cardsOut().length;
    h.tap(c.buttons[0].custom_id); await h.eng.tick();
    const out = h.cardsOut().slice(n);
    assert.deepEqual(out.filter((x) => x.id === c.id), [{ id: c.id, type: "confirm", edit: true,
      text: `${c.text.split("\n")[0].replace(/^⏸/, "ℹ️")}\n• not done: refused`, buttons: [] }], text);
    assert.equal(out.at(-1).text, `ℹ️ ${reply}`);
    assert.notEqual(h.db.prepare("SELECT used_at FROM desk_cards WHERE id=?").get(c.id).used_at, null);
  };
  try {
    h.integrating(A);
    await h.eng.tick();
    await refused("resume", "nothing is paused");
    await refused("reorder alpha 1", "only a pending spec moves");
    await refused("enqueue docs/superpowers/specs/2026-01-09-none-design.md",
      "docs/superpowers/specs/2026-01-09-none-design.md is not committed on main");
    await refused("skip alpha", "alpha has merged already; it finishes on its own",
      () => h.seed("steps", { key: "merge:alpha", spec: A, kind: "merge", state: "done", result: "{}", created_at: 1, updated_at: 1 }));
  } finally { h.done(); }
});
