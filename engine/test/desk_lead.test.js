"use strict";
// The desk's default path, set explicitly (tools/tests/lib.zsh exports TC_DESK=0): lead.publish reads it.
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const cp = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const core = require("../lib/engine/core");
const dbm = require("../lib/engine/db");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const lead = require("../lib/engine/lead");
const rebuild = require("../lib/engine/rebuild");

// The window seam: what the lifecycle asked for, and the pane's status the test sets. Window claude is held by `holder`
// (a pane the desk did not start) or by a started pane that is not back at its shell; `busy` is held by nobody named.
function fakeLead() {
  const f = { calls: [], busy: false, holder: null, how: "created", slow: false, panes: new Set(), shells: new Set(), rec: null, failStart: null };
  f.occupied = () => { const pane = f.holder || [...f.panes].find((p) => !f.shells.has(p)); return pane ? { busy: true, pane } : { busy: f.busy }; };
  f.start = ({ id, brief }) => { if (f.failStart) throw new Error(f.failStart); f.calls.push(["start", id, brief]); f.panes.add("%9"); f.shells.delete("%9"); return { window: "claude", pane: "%9", how: f.how }; };
  f.alive = (p) => f.panes.has(p) || p === f.holder;
  f.atShell = (p) => f.shells.has(p);
  f.status = () => f.rec;
  f.close = (h) => { f.calls.push(["close", h.pane, h.how]); if (f.slow) return; if (h.how === "created") f.panes.delete(h.pane); else f.shells.add(h.pane); };
  return f;
}

function mk() {
  const env = tmpEnv();
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "edlead-"));
  const clock = { t: 1000 };
  const seam = fakeLead();
  const eng = core.start({ project: "demo", repo, backend: fake.createBackend({ now: () => clock.t }), now: () => clock.t, tmuxCtl: "/bin/true",
    tickMs: 0, sleep: async () => {}, notify: () => {}, desk: true, deskModel: { call: () => ({ error: "none" }) }, deskLead: seam });
  const db = eng.db;
  lead.begin("demo", db);
  let n = 0;
  const row = (source, kind, payload) => inbox.insert(db, { source, source_id: String(700000 + ++n), kind, payload }, clock.t);
  const ask = () => db.prepare("SELECT * FROM lead_asks ORDER BY created_at DESC LIMIT 1").get();
  const cards = () => { try { return fs.readFileSync(paths.feedPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.kind === "card").map((l) => l.card); } catch (_) { return []; } };
  const leadLines = () => { lead.publish("demo", db); try { return fs.readFileSync(lead.leadPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l).text); } catch (_) { return []; } };
  const request = async (text) => { // a typed `lead <ask>` and its Confirm tap
    row("user", "message", { text, message_id: "1", author_id: "1" });
    await eng.tick();
    row("button", "tap", { custom_id: cards().at(-1).buttons[0].custom_id, message_id: "m", author_id: "1" });
    await eng.tick();
  };
  return { env, eng, db, clock, seam, row, ask, cards, leadLines, request, done() { eng.stop(); env.restore(); fs.rmSync(repo, { recursive: true, force: true }); } };
}

test("lead <ask>: one lead starts with a brief; its question is a card; the tap reaches it as [Desk] answer; idle, it is asked for a note and closed", async () => {
  const h = mk();
  try {
    await h.request("lead write the policies spec");
    assert.equal(h.seam.calls[0][0], "start");
    const brief = fs.readFileSync(h.seam.calls[0][2], "utf8");
    assert.match(brief, /## The ask\n\nwrite the policies spec/);
    assert.match(brief, /Never call AskUserQuestion/);
    assert.equal(h.ask().state, "starting");
    assert.equal(h.cards().at(-1).text, "on-demand lead started: write the policies spec");
    h.seam.rec = { state: "busy", since: h.clock.t };
    await h.eng.tick();
    assert.equal(h.ask().state, "running");
    h.seam.rec = { state: "ready", since: h.clock.t }; // it asks and ends its turn
    h.row("lead", "ask", { question: "one spec or two?", options: ["one", "two"], recommend: "two", why: "D is separate" });
    await h.eng.tick();
    const q = h.cards().find((c) => c.type === "question");
    assert.match(q.text, /^on-demand lead: one spec or two\?\nI recommend: two \(low\): D is separate$/);
    h.row("button", "tap", { custom_id: q.buttons[1].custom_id, message_id: "m", author_id: "1" });
    await h.eng.tick();
    assert.ok(h.leadLines().includes("[Desk] answer: two"));
    h.clock.t += 599;
    await h.eng.tick();
    assert.equal(h.ask().state, "running"); // idle 599 s: not yet
    h.clock.t += 2;
    await h.eng.tick();
    assert.equal(h.ask().state, "wrapping");
    assert.match(h.leadLines().at(-1), /^\[Desk\] wrap up: .*tmux-ctl engine note --file \S+note-L1\.md/);
    h.row("lead", "note", { text: "the policies spec is drafted", file: "/x" });
    await h.eng.tick();
    await h.eng.tick();
    assert.deepEqual(h.seam.calls.at(-1), ["close", "%9", "created"]);
    assert.equal(h.ask().state, "done");
    assert.equal(h.ask().note, "the policies spec is drafted");
    assert.equal(h.cards().at(-1).text, "on-demand lead done: write the policies spec");
    assert.equal(await h.eng.finish(), false); // the engine lingers after desk activity
    h.clock.t += 121;
    assert.equal(await h.eng.finish(), true); // nothing left: the queue loop may end
  } finally { h.done(); }
});

test("a second ask waits behind the first; the next brief carries the last handoff note", async () => {
  const h = mk();
  try {
    await h.request("lead first");
    await h.request("lead second");
    assert.equal(h.cards().filter((c) => c.type === "reply").at(-1).text, "queued behind: first");
    assert.equal(h.seam.calls.filter((c) => c[0] === "start").length, 1);
    h.seam.rec = { state: "ready", since: 0 };
    await h.eng.tick(); // running
    await h.eng.tick(); // idle: wrapping
    h.row("lead", "note", { text: "NOTE-OF-FIRST" });
    await h.eng.tick(); await h.eng.tick(); await h.eng.tick();
    const starts = h.seam.calls.filter((c) => c[0] === "start");
    assert.equal(starts.length, 2);
    assert.match(fs.readFileSync(starts[1][2], "utf8"), /NOTE-OF-FIRST/);
  } finally { h.done(); }
});

// mutation: drop the START_S check -> the ask stays starting and this test fails
test("a lead that never comes up parks its ask as awaiting you; retry starts it again", async () => {
  const h = mk();
  try {
    await h.request("lead flaky");
    h.clock.t += 121;
    await h.eng.tick();
    assert.equal(h.ask().state, "failed");
    const q = h.cards().find((c) => c.type === "question");
    assert.match(q.text, /failed: no session within 2 min/);
    assert.deepEqual(q.buttons.map((b) => b.label), ["retry", "drop"]);
    assert.deepEqual(closes(h), []); // the window is kept for a look until the tap
    h.row("button", "tap", { custom_id: q.buttons[0].custom_id, message_id: "m", author_id: "1" });
    await h.eng.tick();
    assert.deepEqual(closes(h), [["close", "%9", "created"]]);
    assert.equal(starts(h).length, 2);
    assert.equal(h.ask().state, "starting");
  } finally { h.done(); }
});

test("an occupied window claude keeps a typed ask queued and starts nothing", async () => {
  const h = mk();
  try {
    h.seam.busy = true;
    await h.request("lead later");
    await h.eng.tick();
    assert.equal(h.ask().state, "queued");
    assert.equal(h.seam.calls.length, 0);
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); }
});

// ---- skipping a lead-run spec (desk spec §3: the skip's lead line is a `desk` event) ----

const A = "docs/superpowers/specs/2026-01-01-alpha-design.md";
const SKIP_LINE = `[Desk] skip: ${A} was skipped from Discord; it ended failed — skipped by the user. Stop its work, keep its branch, do not merge or push.`;
// a queued lead-run spec, seeded with an event of its own so `rebuild --check` can replay it
function leadSpec(h) {
  const row = { id: A, position: 0, runner: "lead", state: "queued", integration: "keep", push: 0, worktree: null, created_at: 1, updated_at: 1, outcome: null };
  dbm.tx(h.db, () => { dbm.put(h.db, "specs", row); dbm.event(h.db, { kind: "test_seed", rows: [{ table: "specs", row }] }); });
}
async function skip(h) {
  h.row("user", "message", { text: "skip alpha", message_id: "2", author_id: "1" });
  await h.eng.tick();
  h.row("button", "tap", { custom_id: h.cards().at(-1).buttons[0].custom_id, message_id: "m", author_id: "1" });
  await h.eng.tick();
}
const spec = (h) => h.db.prepare("SELECT * FROM specs WHERE id=?").get(A);
const starts = (h) => h.seam.calls.filter((c) => c[0] === "start");

test("skipping a running lead-run spec: the skip line reaches its running lead, which is wrapped up only after it idled, and no other lead starts", async () => {
  const h = mk();
  try {
    leadSpec(h);
    await h.eng.tick();
    assert.equal(starts(h).length, 1);
    const brief = fs.readFileSync(starts(h)[0][2], "utf8");
    assert.ok(brief.includes(`This is the lead turn of ${A}`));
    assert.ok(brief.includes(`## Engine state\n\n- ${A}: running`));
    h.seam.rec = { state: "busy", since: h.clock.t };
    await h.eng.tick();
    await skip(h);
    assert.equal(spec(h).state, "done");
    assert.equal(h.leadLines().filter((l) => l === SKIP_LINE).length, 1);
    assert.equal(h.ask().state, "running"); // the window stays: the lead hears the line there
    assert.equal(h.seam.calls.filter((c) => c[0] === "close").length, 0);
    h.seam.rec = { state: "ready", since: h.clock.t };
    h.clock.t += 601;
    await h.eng.tick();
    assert.equal(h.ask().state, "wrapping");
    const lines = h.leadLines();
    assert.ok(lines.indexOf(SKIP_LINE) < lines.findIndex((l) => l.startsWith("[Desk] wrap up:")));
    h.row("lead", "note", { text: "stopped" });
    await h.eng.tick(); await h.eng.tick();
    assert.equal(h.ask().state, "done");
    assert.equal(starts(h).length, 1);
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); }
});

test("a queued ask whose spec was skipped is closed, not started", async () => {
  const h = mk();
  try {
    await h.request("lead first");
    const of = (id) => h.db.prepare("SELECT * FROM lead_asks WHERE id=?").get(id);
    leadSpec(h);
    await h.eng.tick(); // the spec's turn: its ask queues behind the first
    assert.equal(of("L2").spec, A);
    assert.equal(of("L2").state, "queued");
    await skip(h);
    h.seam.rec = { state: "ready", since: 0 };
    await h.eng.tick(); // running
    await h.eng.tick(); // idle: wrapping
    h.row("lead", "note", { text: "n" });
    await h.eng.tick(); await h.eng.tick(); await h.eng.tick();
    assert.equal(of("L1").state, "done");
    assert.equal(of("L2").state, "done");
    assert.equal(of("L2").reason, "spec ended");
    assert.equal(of("L2").started_at, null);
    assert.equal(starts(h).length, 1);
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); }
});

// mutation: drop the skipped-spec close in step() -> the open question keeps the lead running for good
test("a skip while the spec's lead has a question open closes the question, so the lead can still be wrapped up", async () => {
  const h = mk();
  try {
    leadSpec(h);
    await h.eng.tick();
    h.seam.rec = { state: "busy", since: h.clock.t };
    await h.eng.tick();
    h.row("lead", "ask", { question: "which way?", options: ["a", "b"] });
    await h.eng.tick();
    const q = h.cards().find((c) => c.type === "question");
    await skip(h);
    const w = h.db.prepare("SELECT * FROM waits WHERE spec='lead:L1'").get();
    assert.equal(w.answer, "closed");
    assert.notEqual(w.answered_at, null);
    h.row("button", "tap", { custom_id: q.buttons[0].custom_id, message_id: "m", author_id: "1" });
    await h.eng.tick();
    assert.equal(h.cards().at(-1).text, "state changed; ask again");
    assert.ok(!h.leadLines().some((l) => l.startsWith("[Desk] answer:")));
    h.seam.rec = { state: "ready", since: h.clock.t };
    h.clock.t += 601;
    await h.eng.tick();
    assert.equal(h.ask().state, "wrapping");
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); }
});

test("a question of a lead whose spec ended on its own stays open", async () => {
  const h = mk();
  try {
    leadSpec(h);
    await h.eng.tick();
    h.seam.rec = { state: "busy", since: h.clock.t };
    await h.eng.tick();
    inbox.insert(h.db, { source: "user", source_id: "done-1", spec: A, kind: "done", payload: { outcome: "merged abc" } }, h.clock.t);
    h.row("lead", "ask", { question: "anything else?", options: ["yes", "no"] });
    await h.eng.tick(); await h.eng.tick();
    assert.equal(spec(h).state, "done");
    assert.equal(h.db.prepare("SELECT answered_at FROM waits WHERE spec='lead:L1'").get().answered_at, null);
    assert.equal(h.ask().state, "running");
  } finally { h.done(); }
});

// a pane typed into twice, or a session that died without its session.end, leaves a record behind
test("a status record older than the ask's start is not this lead's", async () => {
  const h = mk();
  try {
    await h.request("lead fresh");
    const t = h.ask().started_at;
    h.seam.rec = { state: "ready", since: 1, updatedAt: t - 1 };
    h.clock.t += 5;
    await h.eng.tick();
    assert.equal(h.ask().state, "starting");
    h.seam.rec = { state: "busy", since: t, updatedAt: Math.floor(t) };
    await h.eng.tick();
    assert.equal(h.ask().state, "running");
    h.seam.rec = { state: "ready", since: 1, updatedAt: t - 1 }; // the new record gone, the old one left: no wrap-up from it
    h.clock.t += 700;
    await h.eng.tick();
    assert.equal(h.ask().state, "running");
  } finally { h.done(); }
});

// the on-demand lead has no Discord plugin: no text the engine gives it may send it to the reply tool
test("neither the brief nor a lead line names the reply tool", async () => {
  const h = mk();
  try {
    leadSpec(h);
    await h.eng.tick();
    h.seam.rec = { state: "ready", since: h.clock.t };
    await h.eng.tick();
    await skip(h);
    h.clock.t += 601;
    await h.eng.tick();
    const texts = [fs.readFileSync(starts(h)[0][2], "utf8"), ...h.leadLines()];
    assert.ok(texts.some((t) => t.startsWith("[Desk] wrap up:")));
    for (const t of texts) assert.doesNotMatch(t, /reply tool|discord__reply|reply\(/i);
    assert.match(texts[0], /There is no Discord plugin in this session/);
  } finally { h.done(); }
});

// ---- review round 1 (C1, C2, I1 to I3): late answers, a window held by another lead, failed and dead leads ----

const askRow = (h, id) => h.db.prepare("SELECT * FROM lead_asks WHERE id=?").get(id);
const waitsOf = (h, id = "L1") => h.db.prepare("SELECT * FROM waits WHERE spec=? ORDER BY rowid").all(`lead:${id}`);
const closes = (h) => h.seam.calls.filter((c) => c[0] === "close");
const waiting = (h) => h.cards().filter((c) => c.type === "lead" && c.text.startsWith("on-demand lead waiting:"));
const questions = (h) => h.cards().filter((c) => c.type === "question");
const turns = (h) => h.leadLines().filter((l) => l.startsWith("[Engine] your turn"));
const ticks = async (h, n = 3) => { for (let i = 0; i < n; i++) await h.eng.tick(); };
async function tap(h, card, i) {
  h.row("button", "tap", { custom_id: card.buttons[i].custom_id, message_id: "m", author_id: "1" });
  await h.eng.tick();
}
async function running(h, text) {
  await h.request(text);
  h.seam.rec = { state: "busy", since: h.clock.t };
  await h.eng.tick();
  assert.equal(h.ask().state, "running");
}

// mutation: count idle from rec.since alone -> the answer's own tick wraps the lead up
for (const [how, line] of [["tap", "[Desk] answer: two"], ["reply", "[Desk] reply: neither, wait"]]) {
  test(`an answer (${how}) given after more than 10 minutes does not wrap the lead up: idle counts from the answer`, async () => {
    const h = mk();
    try {
      await running(h, "lead x");
      h.seam.rec = { state: "ready", since: h.clock.t }; // it asks and ends its turn
      h.row("lead", "ask", { question: "which?", options: ["one", "two"] });
      await h.eng.tick();
      const q = questions(h).at(-1);
      h.clock.t += 1200;
      await h.eng.tick();
      assert.equal(h.ask().state, "running");
      if (how === "tap") await tap(h, q, 1);
      else { h.row("user", "message", { text: "neither, wait", message_id: "9", author_id: "1", reply_card: q.id }); await h.eng.tick(); }
      assert.ok(h.leadLines().includes(line));
      assert.equal(h.ask().state, "running");
      h.clock.t += 599;
      await h.eng.tick();
      assert.equal(h.ask().state, "running");
      h.clock.t += 2;
      await h.eng.tick();
      assert.equal(h.ask().state, "wrapping");
    } finally { h.done(); }
  });
}

test("a spec's turn with a resident lead in window claude is handed to it once, with one waiting card; the engine still waits for its done", async () => {
  const h = mk();
  try {
    h.seam.holder = "%1";
    leadSpec(h);
    await ticks(h);
    h.clock.t += 3600;
    await ticks(h);
    assert.deepEqual(turns(h), [`[Engine] your turn: ${A}`]);
    assert.deepEqual({ state: askRow(h, "L1").state, reason: askRow(h, "L1").reason }, { state: "done", reason: "handed to the resident lead" });
    assert.equal(waiting(h).length, 1);
    assert.match(waiting(h)[0].text, /window claude/);
    assert.equal(starts(h).length, 0);
    assert.equal(closes(h).length, 0);
    assert.equal(spec(h).state, "running");
    assert.equal(await h.eng.finish(), false);
    inbox.insert(h.db, { source: "user", source_id: "done-1", spec: A, kind: "done", payload: { outcome: "merged abc" } }, h.clock.t);
    await ticks(h, 2);
    assert.equal(spec(h).state, "done");
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); }
});

test("a typed ask behind a resident lead gets one waiting card, stays queued, and starts once the window is free", async () => {
  const h = mk();
  try {
    h.seam.holder = "%1";
    await h.request("lead later");
    await ticks(h);
    h.clock.t += 3600;
    await ticks(h);
    assert.equal(askRow(h, "L1").state, "queued");
    assert.equal(waiting(h).length, 1);
    assert.match(waiting(h)[0].text, /^on-demand lead waiting: later \(.*window claude/);
    assert.deepEqual(turns(h), []);
    assert.equal(starts(h).length, 0);
    h.seam.holder = null;
    await h.eng.tick();
    assert.equal(askRow(h, "L1").state, "starting");
    assert.equal(askRow(h, "L1").reason, null);
    assert.equal(waiting(h).length, 1);
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); }
});

// mutation: hand over only the oldest queued ask -> the spec behind the typed ask stalls with no line
test("a spec's turn queued behind a typed ask that waits for the resident lead is still handed to it", async () => {
  const h = mk();
  try {
    h.seam.holder = "%1";
    await h.request("lead later");
    leadSpec(h);
    await ticks(h);
    assert.deepEqual(turns(h), [`[Engine] your turn: ${A}`]);
    assert.equal(askRow(h, "L2").state, "done");
    assert.equal(askRow(h, "L1").state, "queued");
    assert.equal(waiting(h).length, 2); // one for each ask
  } finally { h.done(); }
});

test("while an on-demand lead of the desk runs, a spec's turn queues behind it: no hand-off, no waiting card", async () => {
  const h = mk();
  try {
    await running(h, "lead first");
    leadSpec(h);
    await ticks(h);
    assert.equal(askRow(h, "L2").state, "queued");
    assert.deepEqual(turns(h), []);
    assert.equal(waiting(h).length, 0);
  } finally { h.done(); }
});

test("the window of a failed ask is the desk's: a spec's turn queues behind it and is not handed over", async () => {
  const h = mk();
  try {
    await h.request("lead flaky");
    h.clock.t += 121;
    await h.eng.tick();
    leadSpec(h);
    await ticks(h);
    assert.equal(askRow(h, "L2").state, "queued");
    assert.deepEqual(turns(h), []);
    assert.equal(waiting(h).length, 0);
  } finally { h.done(); }
});

// mutation: keep the pane on an ended ask for good -> the resident lead there reads as the desk's and the spec stalls
test("a pane a typed lead has left is not the desk's any more: a resident lead started there gets the turn", async () => {
  const h = mk();
  try {
    h.seam.how = "typed";
    await running(h, "lead first");
    h.seam.rec = { state: "ready", since: h.clock.t };
    h.clock.t += 601;
    await h.eng.tick();
    h.row("lead", "note", { text: "n" });
    await ticks(h); // closed: the pane is back at its shell
    assert.equal(askRow(h, "L1").state, "done");
    h.seam.shells.delete("%9"); // the user starts a resident lead in that pane
    leadSpec(h);
    await ticks(h);
    assert.deepEqual(turns(h), [`[Engine] your turn: ${A}`]);
    assert.equal(starts(h).length, 1);
    assert.deepEqual(closes(h), [["close", "%9", "typed"]]);
  } finally { h.done(); }
});

test("drop closes the failed ask's own window", async () => {
  const h = mk();
  try {
    await h.request("lead flaky");
    h.clock.t += 121;
    await h.eng.tick();
    await tap(h, questions(h).at(-1), 1);
    assert.equal(h.ask().state, "dropped");
    assert.deepEqual(closes(h), [["close", "%9", "created"]]);
    await ticks(h);
    assert.equal(closes(h).length, 1);
    assert.equal(starts(h).length, 1);
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); }
});

test("a close that takes a while is sent once; the retried ask starts when the pane is back at its shell, with no waiting card", async () => {
  const h = mk();
  try {
    h.seam.how = "typed";
    await h.request("lead flaky");
    h.clock.t += 121;
    await h.eng.tick();
    h.seam.slow = true;
    await tap(h, questions(h).at(-1), 0);
    await ticks(h);
    assert.deepEqual(closes(h), [["close", "%9", "typed"]]);
    assert.equal(h.ask().state, "queued");
    assert.equal(waiting(h).length, 0);
    h.seam.shells.add("%9");
    await h.eng.tick();
    assert.equal(h.ask().state, "starting");
    assert.equal(starts(h).length, 2);
    assert.equal(closes(h).length, 1);
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); }
});

// mutation: keep the earlier claim when a lead is started on its pane -> drop closes the second ask's lead
for (const [when, exit] of [["was seen at its shell", (h) => h.seam.shells.add("%9")],
  ["ended between the two looks", (h) => { h.seam.occupied = () => ({ busy: false }); }]]) {
  test(`drop never closes a pane a later ask's lead was started in (the stuck session ${when})`, async () => {
    const h = mk();
    try {
      h.seam.how = "typed";
      await h.request("lead flaky");
      h.clock.t += 121;
      await h.eng.tick();
      const q = questions(h).at(-1);
      await h.request("lead second");
      assert.equal(askRow(h, "L2").state, "queued");
      exit(h); // the second ask is typed into the same pane
      await h.eng.tick();
      assert.equal(askRow(h, "L2").state, "starting");
      await tap(h, q, 1);
      await ticks(h, 2);
      assert.equal(askRow(h, "L1").state, "dropped");
      assert.deepEqual(closes(h), []);
      assert.equal(rebuild.check("demo").rc, 0);
    } finally { h.done(); }
  });
}

// mutation: end a created pane's claim when a shell is in front -> retry types into the hung launcher's window
test("a created window whose launcher hangs (a shell in front) is still the failed ask's: retry closes it", async () => {
  const h = mk();
  try {
    await h.request("lead hung");
    h.seam.shells.add("%9");
    h.clock.t += 121;
    await h.eng.tick();
    await h.eng.tick();
    await tap(h, questions(h).at(-1), 0);
    assert.deepEqual(closes(h), [["close", "%9", "created"]]);
    assert.equal(starts(h).length, 2);
  } finally { h.done(); }
});

// mutation: fail the ask without closing its waits -> the retried lead's question is dropped for good
test("a window that goes while a question is open closes the question; the retried lead can ask again", async () => {
  const h = mk();
  try {
    await running(h, "lead x");
    h.row("lead", "ask", { question: "which?", options: ["a", "b"] });
    await h.eng.tick();
    const old = questions(h).at(-1);
    h.seam.panes.clear();
    await h.eng.tick();
    assert.equal(h.ask().state, "failed");
    assert.match(questions(h).at(-1).text, /failed: the window is gone/);
    assert.deepEqual(waitsOf(h).map((w) => [w.step, w.answer]), [["desk:lead", "closed"], ["desk:lead_failed", null]]);
    const failed = h.db.prepare("SELECT detail FROM events WHERE kind='desk' AND json_extract(detail, '$.step')='lead_failed'").all();
    assert.equal(failed.length, 1);
    await tap(h, old, 0); // the old card's buttons answer nobody
    assert.equal(h.cards().at(-1).text, "state changed; ask again");
    assert.ok(!h.leadLines().some((l) => l.startsWith("[Desk] answer:")));
    await tap(h, questions(h).at(-1), 0);
    assert.equal(starts(h).length, 2);
    h.seam.rec = { state: "busy", since: h.clock.t };
    await h.eng.tick();
    h.row("lead", "ask", { question: "again?", options: ["c", "d"] });
    await h.eng.tick();
    assert.match(questions(h).at(-1).text, /^on-demand lead: again\?/);
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); }
});

test("a lead that gives no note within 10 minutes is closed with a `no note` card; a question it asked meanwhile is closed", async () => {
  const h = mk();
  try {
    await running(h, "lead x");
    h.seam.rec = { state: "ready", since: h.clock.t };
    h.clock.t += 601;
    await h.eng.tick();
    assert.equal(h.ask().state, "wrapping");
    h.row("lead", "ask", { question: "now?", options: ["a", "b"] });
    await h.eng.tick();
    h.clock.t += 599;
    await h.eng.tick();
    assert.equal(h.ask().state, "wrapping");
    h.clock.t += 2;
    await h.eng.tick();
    assert.equal(h.ask().state, "done");
    assert.deepEqual(closes(h), [["close", "%9", "created"]]);
    assert.ok(h.cards().some((c) => c.text === "on-demand lead done: x (no note)"));
    assert.deepEqual(waitsOf(h).map((w) => w.answer), ["closed"]);
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); }
});

test("a window that goes while its lead wraps up ends the ask and closes its question", async () => {
  const h = mk();
  try {
    await running(h, "lead x");
    h.seam.rec = { state: "ready", since: h.clock.t };
    h.clock.t += 601;
    await h.eng.tick();
    h.row("lead", "ask", { question: "now?", options: ["a", "b"] });
    await h.eng.tick();
    h.seam.panes.clear();
    await h.eng.tick();
    assert.equal(h.ask().state, "done");
    assert.deepEqual(waitsOf(h).map((w) => w.answer), ["closed"]);
  } finally { h.done(); }
});

// mutation: drop the typed-at-shell check -> a dead lead stays running (or is wrapped up on its frozen record)
for (const [what, rec] of [["no record", () => null], ["a frozen busy record", (t) => ({ state: "busy", since: t })], ["a frozen ready record", (t) => ({ state: "ready", since: t - 3600 })]]) {
  test(`a typed lead whose pane is back at its shell (${what}) is gone: the ask parks with retry|drop`, async () => {
    const h = mk();
    try {
      h.seam.how = "typed";
      await running(h, "lead x");
      h.seam.shells.add("%9");
      h.seam.rec = rec(h.clock.t);
      await h.eng.tick();
      assert.equal(h.ask().state, "failed");
      assert.deepEqual(questions(h).at(-1).buttons.map((b) => b.label), ["retry", "drop"]);
      await tap(h, questions(h).at(-1), 0);
      assert.equal(starts(h).length, 2);
      assert.deepEqual(closes(h), []); // nothing runs in the shell: nothing to close
    } finally { h.done(); }
  });
}

test("a typed lead that exits while wrapping up ends its ask", async () => {
  const h = mk();
  try {
    h.seam.how = "typed";
    await running(h, "lead x");
    h.seam.rec = { state: "ready", since: h.clock.t };
    h.clock.t += 601;
    await h.eng.tick();
    h.seam.shells.add("%9");
    await h.eng.tick();
    assert.equal(h.ask().state, "done");
    assert.deepEqual(closes(h), []);
  } finally { h.done(); }
});

// the launcher is a zsh script until it execs claude, and a created window ends with its command
test("a shell in front is no death while a typed lead starts, nor for a created window", async () => {
  for (const how of ["typed", "created"]) {
    const h = mk();
    try {
      h.seam.how = how;
      await h.request("lead x");
      h.seam.shells.add("%9");
      await h.eng.tick();
      assert.equal(h.ask().state, "starting", how);
      if (how === "typed") continue;
      h.seam.rec = { state: "busy", since: h.clock.t };
      await ticks(h, 2);
      assert.equal(h.ask().state, "running", how);
    } finally { h.done(); }
  }
});

// ---- `[Engine] your turn` with the desk on (desk spec §4: the on-demand lead's start replaces the typed line) ----

const withDesk = (v, fn) => { const old = process.env.TC_DESK; if (v === undefined) delete process.env.TC_DESK; else process.env.TC_DESK = v; try { return fn(); } finally { process.env.TC_DESK = old; } };
// events as the core writes them, published as the queue loop does; texts() is what the board would type
function lines() {
  const e = tmpEnv();
  const db = dbm.open("p");
  lead.begin("p", db);
  const turn = (id) => dbm.event(db, { spec: id, kind: "lead_turn" });
  const desk = (text) => dbm.event(db, { kind: "desk", step: "answer", lead_line: text });
  const texts = () => { try { return fs.readFileSync(lead.leadPath("p"), "utf8").trim().split("\n").map((l) => JSON.parse(l).text); } catch (_) { return []; } };
  const publish = (v) => withDesk(v, () => lead.publish("p", db));
  return { db, turn, desk, texts, publish, done() { db.close(); e.restore(); } };
}

// mutation: drop the desk filter in lead.publish -> the your-turn lines are published
test("with the desk on no your-turn line is published; every other lead line is", () => {
  for (const v of ["1", undefined]) { // unset is on
    const l = lines();
    try {
      l.turn("a.md"); l.desk("[Desk] answer: a"); l.turn("b.md");
      assert.equal(l.publish(v), 1);
      assert.deepEqual(l.texts(), ["[Desk] answer: a"]);
    } finally { l.done(); }
  }
});

// mutation: do not move the floor past a skipped line -> TC_DESK=0 replays b.md's turn
test("a your-turn line skipped with the desk on is not replayed when TC_DESK is 0 later; a new one is published", () => {
  const l = lines();
  try {
    l.turn("a.md"); // alone: no lead file is written
    assert.equal(l.publish("1"), 0);
    assert.equal(fs.existsSync(lead.leadPath("p")), false);
    assert.equal(l.publish("0"), 0);
    l.desk("[Desk] answer: a"); l.turn("b.md"); // the skipped line comes after the last published one
    assert.equal(l.publish("1"), 1);
    lead.begin("p", l.db); // an engine start in between
    assert.equal(l.publish("0"), 0);
    assert.deepEqual(l.texts(), ["[Desk] answer: a"]);
    l.turn("c.md");
    assert.equal(l.publish("0"), 1);
    assert.deepEqual(l.texts(), ["[Desk] answer: a", "[Engine] your turn: c.md"]);
  } finally { l.done(); }
});

test("with TC_DESK=0 the your-turn line is published as before", () => {
  const l = lines();
  try {
    l.turn("a.md");
    assert.equal(l.publish("0"), 1);
    assert.deepEqual(l.texts(), ["[Engine] your turn: a.md"]);
  } finally { l.done(); }
});

test("the desk's on-demand lead for a lead-run spec gets no your-turn line beside its brief", async () => {
  const h = mk();
  try {
    leadSpec(h);
    await h.eng.tick();
    assert.equal(starts(h).length, 1);
    assert.ok(!h.leadLines().some((t) => t.startsWith("[Engine] your turn")));
  } finally { h.done(); }
});

// ---- the real seam (lead_tmux.js) on a scratch tmux server: never the live one (-S in a temp dir, -f /dev/null) ----

const waitFor = async (fn, what) => { for (let i = 0; i < 100; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } throw new Error(`timed out: ${what}`); };
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch (_) { return ""; } };

function scratch() {
  const leadTmux = require("../lib/desk/lead_tmux"); // first: nothing is started when the module does not load
  const dir = fs.mkdtempSync("/tmp/edl-");
  const tmuxArgs = ["-S", path.join(dir, "s"), "-f", "/dev/null"];
  const env = { ...process.env, HOME: dir };
  delete env.TMUX;
  const bin = process.env.TC_TMUX_BIN || "tmux";
  const tmux = (...a) => cp.spawnSync(bin, [...tmuxArgs, ...a], { env, encoding: "utf8" });
  const e = tmpEnv();
  // the stand-in lead: what it was started with, then it waits for /exit as the claude prompt would. Node, not a shell
  // script: a pane's foreground command must be no shell while it runs, as claude's is not
  const standIn = path.join(dir, "fake-lead");
  const out = path.join(dir, "out");
  fs.writeFileSync(standIn, `#!${process.execPath}
const fs = require("fs"); const e = process.env;
fs.writeFileSync(${JSON.stringify(out)}, [e.TC_DISCORD, e.TC_DESK_LEAD, e.TC_PROJECT, e.TC_ENGINE_DIR, e.TC_STATE, e.TMUX_PANE, process.argv[2]].join("|") + "\\n");
fs.writeFileSync(${JSON.stringify(out + ".cwd")}, process.cwd());
require("readline").createInterface({ input: process.stdin }).on("line", (l) => { fs.appendFileSync(${JSON.stringify(out + ".in")}, JSON.stringify(l) + "\\n"); if (l === "/exit") { fs.appendFileSync(${JSON.stringify(out)}, "exited\\n"); process.exit(0); } });
`, { mode: 0o755 });
  const old = process.env.TC_DESK_LEAD_CMD;
  process.env.TC_DESK_LEAD_CMD = standIn;
  const first = tmux("new-session", "-d", "-s", "demo", "-n", "main", "sleep 600");
  assert.equal(first.status, 0, first.stderr);
  assert.equal(tmux("set-option", "-g", "default-shell", "/bin/sh").status, 0); // what a respawned pane runs: no user rc files
  const repo = path.join(dir, "my 'repo"); // a project path with a space and a quote
  fs.mkdirSync(repo);
  const seam = leadTmux.create({ session: "demo", tmuxArgs, repo, project: "demo" });
  const windows = () => tmux("list-windows", "-t", "=demo:", "-F", "#{window_name}").stdout.trim().split("\n");
  const record = (state, updatedAt, pane) => {
    fs.mkdirSync(path.join(e.state, "agent-status"), { recursive: true });
    fs.writeFileSync(path.join(e.state, "agent-status", "lead.json"), JSON.stringify({ pane, state, since: updatedAt, updatedAt }));
  };
  // window claude at a shell prompt, in a folder that is not the project's repo
  const shellWindow = async () => {
    assert.equal(tmux("new-window", "-d", "-t", "=demo:", "-n", "claude", "-c", dir, "env ZDOTDIR=/var/empty zsh -f").status, 0);
    await waitFor(() => !seam.occupied().busy, "the shell prompt");
  };
  return { dir, repo, e, tmux, seam, out, windows, record, shellWindow, done() {
    tmux("kill-server");
    if (old === undefined) delete process.env.TC_DESK_LEAD_CMD; else process.env.TC_DESK_LEAD_CMD = old;
    e.restore();
    fs.rmSync(dir, { recursive: true, force: true });
  } };
}

test("real tmux: a missing window claude is created with the lead's env and closed by kill-window", async () => {
  const s = scratch();
  try {
    assert.deepEqual(s.seam.occupied(), { busy: false, what: null });
    const h = s.seam.start({ id: "L1", brief: "/tmp/b r'ief.md" });
    assert.equal(h.how, "created");
    assert.match(h.pane, /^%\d+$/);
    await waitFor(() => read(s.out).endsWith("\n"), "the stand-in's line");
    assert.equal(read(s.out), `0|L1|demo|${s.e.engineDir}|${s.e.state}|${h.pane}|Read /tmp/b r'ief.md and follow it.\n`);
    assert.equal(s.seam.alive(h.pane), true);
    assert.equal(s.seam.occupied().busy, true);
    assert.equal(s.seam.status(h.pane), null);
    fs.mkdirSync(path.join(s.e.state, "agent-status"), { recursive: true });
    const rec = (n, state, updatedAt) => fs.writeFileSync(path.join(s.e.state, "agent-status", `${n}.json`), JSON.stringify({ pane: h.pane, state, since: 1, updatedAt }));
    rec("old", "ready", 5); rec("new", "busy", 9);
    assert.equal(s.seam.status(h.pane).state, "busy");
    s.seam.close(h);
    assert.deepEqual(s.windows(), ["main"]);
    assert.equal(s.seam.alive(h.pane), false);
  } finally { s.done(); }
});

test("real tmux: a window claude at its shell gets the launch line typed in, in the project's repo, and /exit closes a ready lead", async () => {
  const s = scratch();
  try {
    await s.shellWindow();
    const h = s.seam.start({ id: "L2", brief: "/tmp/b r'ief.md" });
    assert.equal(h.how, "typed");
    await waitFor(() => read(s.out).endsWith("\n"), "the stand-in's line");
    assert.equal(read(s.out), `0|L2|demo|${s.e.engineDir}|${s.e.state}|${h.pane}|Read /tmp/b r'ief.md and follow it.\n`);
    await waitFor(() => read(`${s.out}.cwd`), "the stand-in's folder");
    assert.equal(read(`${s.out}.cwd`), fs.realpathSync(s.repo));
    await waitFor(() => s.seam.occupied().busy, "the lead in the foreground");
    assert.equal(s.seam.atShell(h.pane), false);
    s.record("ready", 20, h.pane);
    s.seam.close({ ...h, since: 10.5 });
    await waitFor(() => read(s.out).endsWith("exited\n"), "/exit");
    await waitFor(() => !s.seam.occupied().busy, "back at the shell");
    assert.equal(s.seam.atShell(h.pane), true);
    assert.deepEqual(s.windows(), ["main", "claude"]);
  } finally { s.done(); }
});

// mutation: type /exit whatever the record says -> Enter answers the dialog on screen
for (const [what, rec] of [["needs-you", ["needs-you", 20]], ["busy", ["busy", 20]], ["no record", null], ["an earlier session's ready record", ["ready", 5]]]) {
  test(`real tmux: a typed lead with ${what} is closed by respawning its pane: no key is pressed`, async () => {
    const s = scratch();
    try {
      await s.shellWindow();
      const h = s.seam.start({ id: "L4", brief: "/tmp/b.md" });
      await waitFor(() => read(`${s.out}.cwd`), "the stand-in");
      await waitFor(() => s.seam.occupied().busy, "the lead in the foreground");
      if (rec) s.record(rec[0], rec[1], h.pane);
      const pid = () => s.tmux("display-message", "-p", "-t", h.pane, "#{pane_pid}").stdout.trim();
      const before = pid();
      s.seam.close({ ...h, since: 10.5 });
      await waitFor(() => !s.seam.occupied().busy, "a fresh shell in the pane");
      assert.notEqual(pid(), before);
      assert.equal(read(`${s.out}.in`), ""); // not one line reached it
      assert.deepEqual(s.windows(), ["main", "claude"]);
      assert.equal(s.seam.alive(h.pane), true);
      assert.equal(s.tmux("display-message", "-p", "-t", h.pane, "#{pane_current_path}").stdout.trim(), fs.realpathSync(s.repo));
    } finally { s.done(); }
  });
}

test("real tmux: only window claude counts: claude-next is not it, and a pane elsewhere is not alive", async () => {
  const s = scratch();
  try {
    const other = s.tmux("new-window", "-d", "-P", "-F", "#{pane_id}", "-t", "=demo:", "-n", "claude-next", "sleep 600").stdout.trim();
    assert.deepEqual(s.seam.occupied(), { busy: false, what: null });
    assert.equal(s.seam.alive(other), false); // pane ids repeat after a server restart: a stored one may name any window
    const h = s.seam.start({ id: "L3", brief: "/tmp/b.md" });
    assert.equal(h.how, "created");
    assert.deepEqual(s.windows(), ["main", "claude-next", "claude"]);
  } finally { s.done(); }
});

// the project's repo is any repo; claude-orchestrator is the engine checkout's (tmux is a recording stub: nothing is started)
test("the launched command is the engine checkout's claude-orchestrator, run in the project's repo", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edlstub-"));
  const old = { bin: process.env.TC_TMUX_BIN, cmd: process.env.TC_DESK_LEAD_CMD };
  try {
    const stub = path.join(dir, "tmux");
    fs.writeFileSync(stub, `#!/bin/sh\ncase "$*" in *new-window*) printf '%s\\n' "$@" > '${dir}/argv'; echo %7;; *) exit 1;; esac\n`, { mode: 0o755 });
    process.env.TC_TMUX_BIN = stub;
    delete process.env.TC_DESK_LEAD_CMD;
    const seam = require("../lib/desk/lead_tmux").create({ session: "demo", repo: "/some/other/project", project: "demo" });
    assert.equal(seam.start({ id: "L1", brief: "/b.md" }).pane, "%7");
    const argv = fs.readFileSync(`${dir}/argv`, "utf8").trim().split("\n");
    const launcher = path.resolve(__dirname, "../../bin/claude-orchestrator");
    assert.ok(fs.existsSync(launcher));
    assert.equal(argv.at(-1), `'${launcher}' 'Read /b.md and follow it.'`);
    assert.equal(argv[argv.indexOf("-c") + 1], "/some/other/project");
  } finally {
    for (const [k, v] of [["TC_TMUX_BIN", old.bin], ["TC_DESK_LEAD_CMD", old.cmd]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// a tmux that only records its calls: nothing is started
function recording(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edlrec-"));
  const e = tmpEnv();
  const old = process.env.TC_TMUX_BIN;
  const log = path.join(dir, "log");
  try {
    const stub = path.join(dir, "tmux");
    fs.writeFileSync(stub, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\n`, { mode: 0o755 });
    process.env.TC_TMUX_BIN = stub;
    fn({ e, calls: () => read(log).split("\n").filter(Boolean) });
  } finally {
    if (old === undefined) delete process.env.TC_TMUX_BIN; else process.env.TC_TMUX_BIN = old;
    e.restore();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("a typed close of a ready lead types /exit, waits 0.2 s and presses Enter", () => {
  recording(({ e, calls }) => {
    const seam = require("../lib/desk/lead_tmux").create({ session: "demo", repo: "/r", project: "demo" });
    fs.mkdirSync(path.join(e.state, "agent-status"), { recursive: true });
    fs.writeFileSync(path.join(e.state, "agent-status", "s.json"), JSON.stringify({ pane: "%7", state: "ready", since: 1, updatedAt: 20 }));
    for (let i = 0; i < 3; i++) seam.close({ pane: "%1", how: "created" }); // a new script's first runs are slow on macOS
    const t = process.hrtime.bigint();
    seam.close({ pane: "%7", how: "typed", since: 10 });
    assert.ok(Number(process.hrtime.bigint() - t) / 1e6 >= 200, "no pause before Enter");
    assert.deepEqual(calls().slice(3), ["send-keys -t %7 -l /exit", "send-keys -t %7 Enter"]);
  });
});

test("with no project session the seam makes no tmux call", () => {
  recording(({ calls }) => {
    const seam = require("../lib/desk/lead_tmux").create({ session: "", repo: "/r", project: "demo" });
    assert.deepEqual(seam.occupied(), { busy: false, what: null });
    assert.equal(seam.alive("%1"), false);
    assert.equal(seam.atShell("%1"), false);
    seam.close({ pane: "%1", how: "typed", since: 0 });
    seam.close({ pane: "%1", how: "created", since: 0 });
    assert.throws(() => seam.start({ id: "L1", brief: "/b.md" }), /no project session/);
    assert.deepEqual(calls(), []);
  });
});
