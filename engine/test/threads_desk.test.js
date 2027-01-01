"use strict";
// The desk and the idea threads (S3 b threads, Task 5): `think`, thread messages, thread commands and the "which to
// park" question change the thread record. No session is started here. A real engine on a scratch database; what goes
// out is read from the outbox folder and the card feed.
const { test } = require("node:test");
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
const rebuild = require("../lib/engine/rebuild");
const outbox = require("../lib/questions/outbox");
const desk = require("../lib/desk");
const store = require("../lib/threads/store");
const questions = require("../lib/questions/store");

const SPEC = "docs/superpowers/specs/2026-01-01-alpha-design.md";
const AHEAD = "docs/superpowers/specs/2026-01-02-beta-design.md";
const DELETED = "deleted in Discord";

function mk(o = {}) {
  const env = tmpEnv();
  homeChannel("demo");
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "ethr-"));
  if (o.caps) {
    fs.mkdirSync(path.join(repo, "docs/superpowers"), { recursive: true });
    fs.writeFileSync(path.join(repo, "docs/superpowers/run-caps.json"), JSON.stringify({ watchdog: o.caps }));
  }
  const ctl = path.join(env.root, "tmux-ctl");
  // one line per argument, so that an idea text that went through a shell or was split shows
  fs.writeFileSync(ctl, `#!/bin/sh\nfor a in "$@"; do printf '[%s]\\n' "$a" >> "${env.root}/ctl.log"; done\n`, { mode: 0o755 });
  const clock = { t: 1000 };
  const eng = core.start({ project: "demo", repo, backend: fake.createBackend({ now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
    tickMs: 0, sleep: async () => {}, notify: () => {}, desk: true, integrate: async () => ({ outcome: "kept" }), finalize: async () => {}, revert: async () => {} });
  const db = eng.db;
  const seed = (table, row) => dbm.tx(db, () => { dbm.put(db, table, row); dbm.event(db, { kind: "test_seed", rows: [{ table, row }] }); });
  seed("desk_state", { key: "paused", value: "1", updated_at: 0 });
  let n = 0;
  const row = (source, source_id, kind, payload) => inbox.insert(db, { source, source_id, kind, payload }, clock.t);
  const say = (text, extra = {}) => row("user", String(100000 + ++n), "message", { text, message_id: String(500 + n), author_id: "1", reply_card: null, ...extra });
  const msg = (key, text, extra = {}) => {
    const id = String(700000 + ++n);
    row("user", id, "thread_message", { thread_key: key, message_id: id, author_id: "1", text, ts: clock.t, reply_card: null, files: [], ...extra });
    return id;
  };
  const opened = (key, id, sid = `opened:${id}`) => row("bridge", sid, "thread_opened", { thread_key: key, thread_id: id });
  // sid: another source id, for a row the handler sees twice (the inbox itself drops a repeated one)
  const deleted = (key, id, sid = `deleted:${id}`) => row("bridge", sid, "thread_deleted", { thread_key: key, thread_id: id });
  const tap = (custom_id) => row("button", String(900000 + ++n), "tap", { custom_id, message_id: "m", author_id: "1" });
  const seen = new Set();
  // the outbox ops not read yet, without the pinned board's
  const ops = () => {
    let names = [];
    try { names = fs.readdirSync(outbox.dirOf("demo")).filter((f) => f.endsWith(".json")).sort(); } catch (_) { /* none yet */ }
    return names.filter((f) => !seen.has(f)).map((f) => { seen.add(f); return JSON.parse(fs.readFileSync(path.join(outbox.dirOf("demo"), f), "utf8")); })
      .filter((op) => op.op !== "needs_you" && op.op !== "ping");
  };
  const posts = () => ops().filter((op) => op.op === "post");
  const cardsOut = () => {
    try { return fs.readFileSync(paths.feedPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.kind === "card").map((l) => l.card); } catch (_) { return []; }
  };
  const last = () => cardsOut().at(-1);
  const tick = () => eng.tick();
  const thread = (key) => store.get(db, key);
  const byIdea = (idea) => db.prepare("SELECT * FROM threads WHERE idea=?").get(idea) || null;
  const inboxLast = () => ({ ...db.prepare("SELECT state, reason FROM inbox ORDER BY id DESC LIMIT 1").get() });
  const messages = (key) => db.prepare("SELECT * FROM thread_messages WHERE key=? ORDER BY rowid").all(key);
  const move = (key, to, fields) => {
    const emit = (kind, { rows = [], ...extra } = {}) => dbm.tx(db, () => {
      for (const [t, r] of rows) dbm.put(db, t, r);
      dbm.event(db, { ...extra, kind, rows: rows.map(([table, r]) => ({ table, row: db.prepare(`SELECT * FROM ${table} WHERE ${core.PK[table]}=?`).get(r[core.PK[table]]) })) });
    });
    return store.move({ db, now: () => clock.t, emit, atomic: (fn) => fn() }, key, to, fields);
  };
  // `think` each idea and return the thread keys
  const think = async (...ideas) => {
    for (const i of ideas) { say(`think ${i}`); await tick(); }
    return ideas.map((i) => byIdea(i).key);
  };
  const activate = async (...ideas) => {
    const keys = await think(...ideas);
    for (const k of keys) move(k, "active");
    ops();
    return keys;
  };
  const done = () => {
    try { assert.deepEqual(rebuild.check("demo"), { rc: 0, diffs: [] }); } finally {
      eng.stop(); env.restore(); fs.rmSync(repo, { recursive: true, force: true });
    }
  };
  return { env, repo, eng, db, clock, seed, say, msg, opened, deleted, tap, ops, posts, cardsOut, last, tick, thread, byIdea, inboxLast, messages, move, think, activate, done,
    ctlLog: () => { try { return fs.readFileSync(path.join(env.root, "ctl.log"), "utf8"); } catch (_) { return ""; } } };
}
const run = (name, fn, o) => test(name, async () => {
  const h = mk(o);
  try { await fn(h); } finally { h.done(); }
});

run("think with a free slot: opening, one idea_thread op, no card", async (h) => {
  h.say("think faster board startup");
  await h.tick();
  const t = h.byIdea("faster board startup");
  assert.deepEqual([t.key, t.state, t.wants_slot, t.title], ["idea:faster-board-startup", "opening", null, "faster board startup"]);
  assert.deepEqual(h.ops(), [{ op: "idea_thread", key: t.key, title: "faster board startup", home_text: 'Opened the thread "faster board startup" (1 of 3 active)' }]);
  assert.deepEqual(h.cardsOut(), []);
  h.say("think second");
  await h.tick();
  assert.equal(h.ops()[0].home_text, 'Opened the thread "second" (2 of 3 active)');
});

run("think skips the never-list; a blank think or idea text creates nothing", async (h) => {
  h.say("think how to allowlist a pairing");
  h.say("think    ");
  h.say("idea:   ");
  await h.tick();
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM threads").get().n, 1);
  assert.deepEqual(h.cardsOut(), []);
  assert.equal(h.ctlLog(), "");
});

run("think with 3 active: parked with wants_slot and one slot card naming the titles", async (h) => {
  const [a, b, c] = await h.think("aa", "bb", "cc");
  h.ops();
  h.say("think dd");
  await h.tick();
  const d = h.byIdea("dd");
  assert.deepEqual([d.state, d.wants_slot], ["parked", 1000]);
  assert.deepEqual(h.ops(), []);
  const card = h.last();
  assert.equal(card.type, "slot");
  assert.equal(card.thread_key, undefined);
  for (const title of ["aa", "bb", "cc", "dd"]) assert.ok(card.text.includes(`"${title}"`), card.text);
  assert.deepEqual(card.buttons.map((x) => [x.label, x.custom_id]), [["aa", `ab:desk:${card.id}:opt:0`], ["bb", `ab:desk:${card.id}:opt:1`], ["cc", `ab:desk:${card.id}:opt:2`]]);
  for (const x of card.buttons) assert.match(x.custom_id, desk.TAP);
  const r = h.db.prepare("SELECT type, args, used_at FROM desk_cards WHERE id=?").get(card.id);
  assert.deepEqual([r.type, JSON.parse(r.args), r.used_at], ["slot", { for: d.key, keys: [a, b, c] }, null]);
});

run("the tap parks that thread, and the waiting one opens once it is parked", async (h) => {
  const [a] = await h.activate("aa", "bb", "cc");
  h.say("think dd");
  await h.tick();
  const d = h.byIdea("dd").key;
  const card = h.last();
  h.tap(card.buttons[0].custom_id);
  await h.tick();
  assert.deepEqual([h.thread(a).state, h.thread(a).park_reason], ["parking", "slot"]);
  assert.equal(h.thread(d).state, "parked");
  assert.equal(h.db.prepare("SELECT used_at FROM desk_cards WHERE id=?").get(card.id).used_at, 1000);
  assert.deepEqual(h.ops(), []);
  h.tap(card.buttons[1].custom_id); // a tap on a used card parks nothing
  await h.tick();
  assert.equal(h.last().text, "ℹ️ state changed; ask again");
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM threads WHERE state='parking'").get().n, 1);
  h.move(a, "parked");
  await h.tick();
  assert.deepEqual([h.thread(d).state, h.thread(d).wants_slot], ["opening", null]);
  assert.deepEqual(h.ops(), [{ op: "idea_thread", key: d, title: "dd", home_text: 'Opened the thread "dd" (3 of 3 active)' }]);
});

// mutation: drop the `card:` of onSlotTap's emit -> no edit; drop its thread_key -> the second part fails
run("a used slot card loses its buttons and names the thread that parks, in the thread it was asked in", async (h) => {
  const [a, b] = await h.activate("aa", "bb", "cc");
  const edits = () => h.cardsOut().filter((c) => c.edit);
  const shut = (card, title) => ({ id: card.id, type: "slot", edit: true, text: `${card.text.split("\n")[0].replace(/^⏸/, "✅")}\n• parking "${title}"`, buttons: [] });
  h.say("think dd");
  await h.tick();
  const home = h.last();
  h.tap(home.buttons[0].custom_id);
  await h.tick();
  assert.deepEqual(edits(), [shut(home, "aa")]);
  h.move(a, "parked");
  await h.tick(); // dd takes the slot; aa asks for one in its own thread
  h.msg(a, "reopen");
  await h.tick();
  const own = h.last();
  assert.equal(own.thread_key, a);
  h.tap(own.buttons[0].custom_id);
  await h.tick();
  assert.equal(h.thread(b).state, "parking");
  assert.deepEqual(edits().slice(1), [{ ...shut(own, "bb"), thread_key: a }]);
});

run("a tap on a thread that is no longer active: state changed while no slot is free", async (h) => {
  const [a, b] = await h.activate("aa", "bb", "cc");
  h.say("think dd");
  await h.tick();
  const card = h.last();
  h.move(a, "parking");
  h.tap(card.buttons[0].custom_id);
  await h.tick();
  assert.equal(h.last().text, "ℹ️ state changed; ask again");
  assert.equal(h.thread(b).state, "active");
});

run("a tap on a thread no longer active opens the waiting one when a slot is free", async (h) => {
  const [a, b] = await h.activate("aa", "bb", "cc");
  h.say("think dd");
  await h.tick();
  const card = h.last();
  h.move(a, "parked"); // before the engine's next tick has given the slot away
  h.tap(card.buttons[0].custom_id);
  await h.tick();
  assert.equal(h.byIdea("dd").state, "opening");
  assert.equal(h.thread(b).state, "active");
});

run("an old slot card parks nothing once its thread has opened", async (h) => {
  const [a, b] = await h.activate("aa", "bb", "cc");
  h.say("think dd");
  await h.tick();
  const card = h.last();
  h.move(a, "parked");
  await h.tick();
  h.tap(card.buttons[1].custom_id);
  await h.tick();
  assert.equal(h.last().text, "ℹ️ state changed; ask again");
  assert.equal(h.thread(b).state, "active");
});

run("a tap on a thread that is still opening parks it, and the slot goes on", async (h) => {
  const [a] = await h.think("aa", "bb", "cc");
  h.say("think dd");
  await h.tick();
  h.tap(h.last().buttons[0].custom_id);
  await h.tick();
  assert.equal(h.thread(a).state, "parked");
  assert.equal(h.byIdea("dd").state, "opening");
});

run("freed slots go to the oldest wants_slot, also before a new think", async (h) => {
  const [a] = await h.activate("aa", "bb", "cc");
  h.say("think dd");
  await h.tick();
  h.clock.t = 1001;
  h.say("think ee");
  await h.tick();
  h.move(a, "parked");
  h.say("think ff");
  await h.tick();
  assert.deepEqual(["dd", "ee", "ff"].map((i) => h.byIdea(i).state), ["opening", "parked", "parked"]);
});

run("t_max comes from the caps file", async (h) => {
  await h.think("aa");
  h.ops();
  h.say("think bb");
  await h.tick();
  assert.deepEqual([h.byIdea("bb").state, h.ops()], ["parked", []]);
}, { caps: { t_max: 1 } });

run("messages for opening, active and parking threads are stored as new; during parking they set reopen", async (h) => {
  const [a] = await h.think("aa");
  const first = h.msg(a, "one", { ts: 41 });
  await h.tick();
  h.move(a, "active");
  h.clock.t = 1200;
  const files = [{ path: "/x/files/1.png", name: "1.png", size: 3 }];
  h.msg(a, "", { files });
  await h.tick();
  assert.equal(h.thread(a).reopen, 0);
  assert.equal(h.thread(a).last_activity, 1200);
  h.move(a, "parking");
  h.msg(a, "three");
  await h.tick();
  assert.deepEqual([h.thread(a).state, h.thread(a).reopen], ["parking", 1]);
  const stored = h.messages(a);
  assert.deepEqual(stored.map((m) => [m.text, m.state, m.author]), [["one", "new", "1"], ["", "new", "1"], ["three", "new", "1"]]);
  assert.deepEqual([stored[0].id, stored[0].ts, JSON.parse(stored[1].files)], [first, 41, files]);
});

run("park: an active thread starts parking, a parked one says so", async (h) => {
  const [a] = await h.activate("aa");
  h.msg(a, " Park ");
  await h.tick();
  assert.deepEqual([h.thread(a).state, h.thread(a).park_reason], ["parking", "command"]);
  assert.deepEqual(h.messages(a), []);
  h.move(a, "parked");
  h.ops();
  h.msg(a, "park");
  await h.tick();
  assert.deepEqual(h.posts(), [{ op: "post", thread_key: a, text: "this thread is already parked", tier: "progress", mention_user: false }]);
  assert.equal(h.thread(a).state, "parked");
});

run("park during parking cancels the reopen", async (h) => {
  const [a] = await h.activate("aa");
  h.move(a, "parking");
  h.msg(a, "wait");
  h.msg(a, "park");
  await h.tick();
  assert.equal(h.thread(a).reopen, 0);
  assert.match(h.posts()[0].text, /already parking/);
});

run("park in an opening thread parks it at once", async (h) => {
  const [a] = await h.think("aa");
  h.ops();
  h.msg(a, "park");
  await h.tick();
  assert.equal(h.thread(a).state, "parked");
  assert.equal(h.posts()[0].text, "parked; reply to reopen");
});

run("in a parked thread, reopen stores nothing and any other text is stored; both open it", async (h) => {
  const [a, b] = await h.activate("aa", "bb");
  h.opened(a, "111");
  h.opened(b, "222");
  await h.tick();
  h.move(a, "parked");
  h.move(b, "parked");
  h.msg(a, "reopen");
  h.msg(b, "and another thing");
  await h.tick();
  assert.deepEqual([h.thread(a).state, h.thread(b).state], ["opening", "opening"]);
  assert.deepEqual([h.messages(a).length, h.messages(b).map((m) => m.text)], [0, ["and another thing"]]);
  assert.deepEqual(h.ops().filter((o) => o.op === "idea_thread"), []); // the Discord thread is there already
});

run("reopen with 3 active: the slot card goes into that thread, once", async (h) => {
  const [a] = await h.activate("aa");
  h.move(a, "parked");
  await h.activate("bb", "cc", "dd");
  h.msg(a, "hello?");
  h.msg(a, "anyone?");
  await h.tick();
  const slots = h.cardsOut().filter((c) => c.type === "slot");
  assert.deepEqual(slots.map((c) => [c.thread_key, c.buttons.length]), [[a, 3]]);
  assert.deepEqual([h.thread(a).state, h.thread(a).wants_slot, h.messages(a).length], ["parked", 1000, 2]);
  h.tap(slots[0].buttons[0].custom_id);
  await h.tick();
  h.tap(slots[0].buttons[1].custom_id);
  await h.tick();
  assert.equal(h.last().thread_key, a, "the answer to a tap stays in the card's thread");
});

run("status answers with state and since when, and opens nothing", async (h) => {
  const [a] = await h.activate("aa");
  h.clock.t = 2000;
  h.msg(a, "status");
  await h.tick();
  assert.deepEqual(h.posts().map((p) => [p.thread_key, p.text]), [[a, "active, idle since <t:1000:R>"]]);
  h.move(a, "parked");
  h.clock.t = 3000;
  h.msg(a, "Status");
  await h.tick();
  assert.equal(h.posts()[0].text, "parked since <t:2000:R>");
  assert.deepEqual([h.thread(a).state, h.thread(a).wants_slot, h.messages(a)], ["parked", null, []]);
});

run("status names the linked spec's state and position", async (h) => {
  const [a] = await h.activate("aa");
  const spec = (id, position, thread) => h.seed("specs", { id, position, runner: "engine", state: "queued", integration: "keep", push: 0, created_at: 1, updated_at: 1, thread });
  spec(AHEAD, 0, null);
  spec(SPEC, 1, a);
  h.msg(a, "status");
  await h.tick();
  assert.equal(h.posts()[0].text, "active, idle since <t:1000:R>\nspec alpha: queued, 2nd in line");
});

run("idea in a thread files through tmux-ctl as one argument and reacts 💡", async (h) => {
  const [a] = await h.activate("aa");
  h.move(a, "parked");
  const id = h.msg(a, "idea: a $(tab) with spaces");
  await h.tick();
  assert.equal(h.ctlLog(), "[idea]\n[a $(tab) with spaces]\n");
  const c = h.last();
  assert.deepEqual([c.react, c.react_to, c.thread_key], ["💡", id, a]);
  assert.deepEqual([h.thread(a).state, h.messages(a)], ["parked", []]);
});

run("a refused idea in a thread is said there", async (h) => {
  const [a] = await h.activate("aa");
  h.msg(a, "idea --done");
  await h.tick();
  assert.deepEqual(h.posts().map((p) => [p.thread_key, p.text]), [[a, "not filed: tmux-ctl reads --done as its own flag; write the idea in words"]]);
  assert.equal(h.ctlLog(), "");
});

run("a command with a file is a message for the thinker", async (h) => {
  const [a] = await h.activate("aa");
  h.msg(a, "park", { files: [{ path: "/x/1.png", name: "1.png", size: 1 }] });
  await h.tick();
  assert.deepEqual([h.thread(a).state, h.messages(a).length], ["active", 1]);
});

// a question card of the thread's spec, as questionCards posts it for an open wait
async function withCard(h, a, { id = SPEC, step = "integrate", options = "approve|deny" } = {}) {
  h.seed("specs", { id, position: 0, runner: "engine", state: "awaiting_you", integration: "keep", push: 0, created_at: 1, updated_at: 1, thread: a });
  inbox.openWait(h.db, { spec: id, step, question: "go on?", options, kind: "stop_class", recommendation: { option: "approve", why: "w", confidence: "low" } }, h.clock.t);
  await h.tick();
  return h.db.prepare("SELECT * FROM desk_cards WHERE type='question' AND spec=?").get(id);
}
const confirms = (h) => h.cardsOut().filter((c) => c.type === "confirm");

run("a skip that comes after the spec's merge is refused in the spec's thread", async (h) => {
  const [a] = await h.activate("aa");
  h.seed("specs", { id: SPEC, position: 0, runner: "engine", state: "integrating", integration: "merge", push: 0, created_at: 1, updated_at: 1, thread: a });
  h.seed("steps", { key: "merge:alpha", spec: SPEC, kind: "merge", state: "done", result: "{}", created_at: 1, updated_at: 1 });
  h.seed("desk_state", { key: `skip:${SPEC}`, value: "failed — skipped by the user", updated_at: 1 });
  await h.tick();
  const c = h.cardsOut().find((x) => x.text.includes("has merged already"));
  assert.equal(c && c.thread_key, a);
});

run("an option word with one open card in the thread answers it, and opens nothing", async (h) => {
  const [a] = await h.activate("aa");
  h.move(a, "parked");
  await withCard(h, a);
  h.msg(a, "Approve");
  await h.tick();
  const [c] = confirms(h);
  assert.equal(c.thread_key, a);
  assert.deepEqual([h.thread(a).state, h.thread(a).wants_slot, h.messages(a)], ["parked", null, []]);
  h.tap(c.buttons[0].custom_id);
  await h.tick();
  assert.equal(h.db.prepare("SELECT answer FROM waits WHERE spec=?").get(SPEC).answer, "approve");
});

run("an option word with two open cards needs a reply to one; without it, it is the thinker's", async (h) => {
  const [a] = await h.activate("aa");
  const one = await withCard(h, a);
  await withCard(h, a, { id: AHEAD });
  h.msg(a, "approve");
  await h.tick();
  assert.deepEqual([confirms(h).length, h.messages(a).length], [0, 1]);
  h.msg(a, "approve", { reply_card: one.id });
  await h.tick();
  assert.deepEqual([confirms(h).length, h.messages(a).length], [1, 1]);
  assert.match(confirms(h)[0].text, /alpha/);
});

run("an option word without a card of this thread is the thinker's", async (h) => {
  const [a, b] = await h.activate("aa", "bb");
  const card = await withCard(h, b);
  h.msg(a, "approve");
  h.msg(a, "approve", { reply_card: card.id });
  await h.tick();
  assert.deepEqual([confirms(h).length, h.messages(a).length], [0, 2]);
});

run("an approval hold is not answered from a thread", async (h) => {
  const [a] = await h.activate("aa");
  await withCard(h, a, { step: "core:hold:abc" });
  h.msg(a, "approve");
  await h.tick();
  assert.deepEqual(h.posts().map((p) => [p.thread_key, p.text]), [[a, "not from Discord; use the terminal"]]);
  assert.deepEqual([confirms(h).length, h.messages(a)], [0, []]);
  assert.equal(h.db.prepare("SELECT answered_at FROM waits WHERE spec=?").get(SPEC).answered_at, null);
});

// A question-table row's full card, posted in an idea thread: a typed reply to it reaches the engine as a thread_message
const PERM = { source: "permission", subject: "demo · w1", key: "p12-abc", question: "Do you want to proceed?", options: ["allow", "deny"] };
async function withRow(h, fields) {
  const { row } = questions.create(h.db, { ...PERM, ...fields }, h.clock.t);
  await h.tick();
  return h.db.prepare("SELECT * FROM desk_cards WHERE id=?").get(questions.get(h.db, row.id).card);
}
const answerOf = (h, id = 1) => questions.get(h.db, id).answer;
// [thread, text] of every reply card; the tick also posts the row card's closing edit, which is not a reply
const replies = (h) => h.cardsOut().filter((c) => c.type === "reply").map((c) => [c.thread_key, c.text]);

run("a typed option replying to a question card in its thread answers the row, once", async (h) => {
  const [a] = await h.activate("aa");
  h.move(a, "parked");
  const card = await withRow(h, { thread: a });
  h.msg(a, "Allow", { reply_card: card.id });
  await h.tick();
  assert.equal(answerOf(h), "allow");
  assert.deepEqual(replies(h), [[a, "ℹ️ answered q1 (demo · w1): allow"]]);
  assert.deepEqual([h.thread(a).state, h.thread(a).wants_slot, h.messages(a)], ["parked", null, []]);
  h.msg(a, "deny", { reply_card: card.id });
  await h.tick();
  assert.equal(answerOf(h), "allow");
  assert.deepEqual(replies(h).slice(1), [[a, "ℹ️ answered allow at 00:16Z by <@1>"]]);
  assert.deepEqual(h.messages(a), []);
});

run("a row that has its thread through its spec is answered there too", async (h) => {
  const [a] = await h.activate("aa");
  h.seed("specs", { id: SPEC, position: 0, runner: "engine", state: "running", integration: "keep", push: 0, created_at: 1, updated_at: 1, thread: a });
  const card = await withRow(h, { spec: SPEC });
  h.msg(a, "allow", { reply_card: card.id });
  await h.tick();
  assert.deepEqual([answerOf(h), replies(h).map((r) => r[0]), h.messages(a)], ["allow", [a], []]);
});

run("a typed option never answers another thread's row; an unmatched word is the thinker's", async (h) => {
  const [a, b] = await h.activate("aa", "bb");
  const card = await withRow(h, { thread: b });
  h.msg(a, "allow", { reply_card: card.id });
  h.msg(b, "maybe", { reply_card: card.id });
  await h.tick();
  assert.equal(answerOf(h), null);
  assert.deepEqual([h.messages(a).map((m) => m.text), h.messages(b).map((m) => m.text)], [["allow"], ["maybe"]]);
});

run("a typed button label answers a memory card in its thread", async (h) => {
  const [a] = await h.activate("aa");
  const card = await withRow(h, { source: "memory", thread: a, options: ["a", "b", "both"] });
  h.msg(a, "both are TRUE", { reply_card: card.id });
  await h.tick();
  assert.equal(answerOf(h), "both");
  assert.deepEqual(h.messages(a), []);
});

run("a typed reply to a hold card in its thread approves nothing", async (h) => {
  const [a] = await h.activate("aa");
  const card = await withCard(h, a, { step: "core:hold:abc" });
  h.msg(a, "approve", { reply_card: card.id });
  await h.tick();
  assert.deepEqual(h.posts().map((p) => [p.thread_key, p.text]), [[a, "not from Discord; use the terminal"]]);
  assert.equal(h.db.prepare("SELECT answered_at FROM waits WHERE spec=?").get(SPEC).answered_at, null);
});

run("an option on the never-list is not answered by typing it in a thread", async (h) => {
  const [a] = await h.activate("aa");
  const card = await withRow(h, { thread: a, options: ["force-push", "wait"] });
  h.msg(a, "force-push", { reply_card: card.id });
  await h.tick();
  assert.equal(answerOf(h), null);
  assert.deepEqual(h.posts().map((p) => [p.thread_key, p.text]).filter((p) => p[1].startsWith("not from")), [[a, "not from Discord; use the terminal"]]);
  assert.deepEqual(h.messages(a), []);
});

run("thread_opened stores the id, once", async (h) => {
  const [a] = await h.think("aa");
  h.opened(a, "111");
  await h.tick();
  assert.equal(h.thread(a).thread_id, "111");
  const events = () => h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='thread_updated'").get().n;
  const before = events();
  h.opened(a, "111", "again");
  await h.tick();
  assert.equal(events(), before);
});

run("thread_deleted parks the thread with its note and posts one home line, once", async (h) => {
  const [a] = await h.activate("aa");
  const [o] = await h.think("oo");
  const [p] = await h.activate("pp");
  h.move(p, "parked");
  h.ops();
  for (const [i, k] of [a, o, p].entries()) { h.opened(k, `${i + 1}00`); }
  await h.tick();
  for (const [i, k] of [a, o, p].entries()) h.deleted(k, `${i + 1}00`);
  await h.tick();
  assert.deepEqual([a, o, p].map((k) => [h.thread(k).state, h.thread(k).note]),
    [["parking", DELETED], ["parked", DELETED], ["parked", DELETED]]);
  assert.equal(h.thread(a).park_reason, "deleted");
  const lines = h.posts().sort((x, y) => x.text.localeCompare(y.text)); // the outbox has no order within a millisecond
  assert.deepEqual(lines.map((l) => [l.thread_key, l.text]), ["aa", "oo", "pp"].map((t) => [undefined, `The thread "${t}" was deleted in Discord; it is parked.`]));
  for (const [i, k] of [a, o, p].entries()) h.deleted(k, `${i + 1}00`, `again-${i}`);
  await h.tick();
  assert.deepEqual(h.posts(), []);
  assert.equal(h.thread(a).state, "parking");
});

run("a deleted thread stops waiting for a slot, and a deletion of an older id is dropped", async (h) => {
  const [a] = await h.activate("aa");
  h.opened(a, "111");
  await h.tick();
  h.move(a, "parked");
  await h.activate("bb", "cc", "dd");
  h.msg(a, "back");
  await h.tick();
  h.deleted(a, "999");
  await h.tick();
  assert.equal(h.inboxLast().state, "dropped");
  assert.equal(h.thread(a).wants_slot, 1000);
  h.deleted(a, "111");
  await h.tick();
  assert.deepEqual([h.thread(a).wants_slot, h.thread(a).reopen, h.thread(a).note], [null, 0, DELETED]);
});

run("a row for an unknown key is dropped with a reason", async (h) => {
  for (const send of [() => h.msg("idea:nope", "hi"), () => h.opened("idea:nope", "111"), () => h.deleted("idea:nope", "112")]) {
    send();
    await h.tick();
    assert.deepEqual(h.inboxLast(), { state: "dropped", reason: "no thread idea:nope" });
  }
});

// ---- carried from Task 5's review: the cases it ran by hand -------------------------------------------------------

run("two thinks in one tick for the last slot: one opens, the other waits with one slot card", async (h) => {
  await h.activate("aa", "bb");
  h.say("think cc");
  h.say("think dd");
  await h.tick();
  assert.deepEqual(["cc", "dd"].map((i) => h.byIdea(i).state), ["opening", "parked"]);
  assert.equal(h.byIdea("dd").wants_slot, 1000);
  assert.deepEqual(h.ops().filter((o) => o.op === "idea_thread").map((o) => o.key), [h.byIdea("cc").key]);
  assert.equal(h.cardsOut().filter((c) => c.type === "slot").length, 1);
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM threads WHERE state IN ('opening','active','parking')").get().n, 3);
});

run("a double tap in one tick, on two buttons of one slot card, parks only the first thread", async (h) => {
  const [a, b] = await h.activate("aa", "bb", "cc");
  h.say("think dd");
  await h.tick();
  const card = h.last();
  h.tap(card.buttons[0].custom_id);
  h.tap(card.buttons[1].custom_id);
  await h.tick();
  assert.deepEqual([h.thread(a).state, h.thread(b).state], ["parking", "active"]);
  assert.equal(h.last().text, "ℹ️ state changed; ask again");
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM threads WHERE state='parking'").get().n, 1);
});

run("thread_deleted while parking: the park goes on, the reopen is cancelled and one home line is posted", async (h) => {
  const [a] = await h.activate("aa");
  h.opened(a, "111");
  h.msg(a, "park");
  await h.tick();
  h.msg(a, "one more thing"); // a message during parking asks for a reopen
  await h.tick();
  assert.deepEqual([h.thread(a).state, h.thread(a).reopen], ["parking", 1]);
  h.ops();
  h.deleted(a, "111");
  await h.tick();
  const t = h.thread(a);
  assert.deepEqual([t.state, t.park_reason, t.reopen, t.note], ["parking", "command", 0, DELETED]);   // the park the user asked for stays the reason
  assert.deepEqual(h.posts().map((p) => [p.thread_key, p.text]), [[undefined, 'The thread "aa" was deleted in Discord; it is parked.']]);
});

run("thread rows count as the desk's work at an engine start", async (h) => {
  const before = desk.pendingRows(h.db);
  h.msg("idea:x", "hi");
  h.opened("idea:x", "111");
  assert.equal(desk.pendingRows(h.db), before + 2);
});
