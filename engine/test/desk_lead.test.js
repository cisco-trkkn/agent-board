"use strict";
// The desk's default path, set explicitly (tools/tests/lib.zsh exports TC_DESK=0): lead.publish reads it.
process.env.TC_DESK = "1";
// On-demand leads are off unless TC_DESK_LEADS=1: this file is their suite.
process.env.TC_DESK_LEADS = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const cp = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const core = require("../lib/engine/core");
const dbm = require("../lib/engine/db");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const lead = require("../lib/engine/lead");
const rebuild = require("../lib/engine/rebuild");

// The window seam: what the lifecycle asked for, and the pane's status the test sets. Window claude is held by `holder`
// (a pane the desk did not start) or by a started pane that is not back at its shell; `busy` is held by nobody named.
// `records[pane]` is that pane's own status record (written now, unless it names its updatedAt); `rec` is the lead's.
function fakeLead() {
  const f = { calls: [], busy: false, holder: null, how: "created", slow: false, panes: new Set(), shells: new Set(), rec: null, records: {}, now: () => 0, failStart: null };
  f.occupied = () => { const pane = f.holder || [...f.panes].find((p) => !f.shells.has(p)); return pane ? { busy: true, pane } : { busy: f.busy }; };
  f.start = ({ id, brief }) => { if (f.failStart) throw new Error(f.failStart); f.calls.push(["start", id, brief]); f.panes.add("%9"); f.shells.delete("%9"); return { window: "claude", pane: "%9", how: f.how }; };
  f.alive = (p) => f.panes.has(p) || p === f.holder;
  f.atShell = (p) => f.shells.has(p);
  f.status = (p) => (f.records[p] ? { since: 0, updatedAt: f.now(), ...f.records[p] } : p === f.holder && !f.panes.has(p) ? null : f.rec);
  f.screen = (p) => (f.alive(p) ? `SCREEN of ${p}\n` : null);
  f.close = (h) => { f.calls.push(["close", h.pane, h.how]); if (f.slow) return; if (h.how === "created") f.panes.delete(h.pane); else f.shells.add(h.pane); };
  return f;
}

function mk(other) {
  const env = tmpEnv();
  homeChannel("demo"); // the desk is on for a project with a home channel only
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "edlead-"));
  const clock = { t: 1000 };
  const seam = other || fakeLead();
  if (!other) seam.now = () => clock.t;
  let reading = null; // the model's reply to the next reading; none: the call fails
  const eng = core.start({ project: "demo", repo, backend: fake.createBackend({ now: () => clock.t }), now: () => clock.t, tmuxCtl: "/bin/true",
    tickMs: 0, sleep: async () => {}, notify: () => {}, desk: true, deskModel: { call: () => (reading ? { text: reading } : { error: "none" }) }, deskLead: seam });
  const db = eng.db;
  lead.begin("demo", db);
  let n = 0;
  const row = (source, kind, payload) => inbox.insert(db, { source, source_id: String(700000 + ++n), kind, payload }, clock.t);
  const ask = () => db.prepare("SELECT * FROM lead_asks ORDER BY created_at DESC LIMIT 1").get();
  const cards = () => { try { return fs.readFileSync(paths.feedPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.kind === "card").map((l) => l.card); } catch (_) { return []; } };
  const leadLines = () => { lead.publish("demo", db); try { return fs.readFileSync(lead.leadPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l).text); } catch (_) { return []; } };
  const request = async (text) => { // a message the model reads as a lead ask (`lead <ask>` here), and its Confirm tap
    reading = JSON.stringify({ action: "lead", args: { ask: text.replace(/^lead /, "") }, reply: "" });
    row("user", "message", { text, message_id: "1", author_id: "1" });
    await eng.tick();
    reading = null;
    row("button", "tap", { custom_id: cards().at(-1).buttons[0].custom_id, message_id: "m", author_id: "1" });
    await eng.tick();
  };
  return { env, eng, db, clock, seam, row, ask, cards, leadLines, request, done() { eng.stop(); env.restore(); fs.rmSync(repo, { recursive: true, force: true }); } };
}

// the lead's `engine done --lead`: without it a free-form lead is never wrapped up
const declare = async (h) => { h.row("lead", "lead_done", {}); await h.eng.tick(); };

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
    await declare(h);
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
    await declare(h);
    h.clock.t += 600;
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
    assert.deepEqual(closes(h), [["close", "%9", "created"]]); // closed at once, its screen kept in a file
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
    await declare(h);
    h.clock.t += 600;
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
// a session the desk did not start, in window claude, with a status record of its own
const resident = (h, pane = "%1", rec = { state: "ready" }) => { h.seam.holder = pane; h.seam.records[pane] = rec; };
const ticks = async (h, n = 3) => { for (let i = 0; i < n; i++) await h.eng.tick(); };
async function tap(h, card, i) {
  h.row("button", "tap", { custom_id: card.buttons[i].custom_id, message_id: "m", author_id: "1" });
  await h.eng.tick();
}
async function running(h, text, { declares = true } = {}) {
  await h.request(text);
  h.seam.rec = { state: "busy", since: h.clock.t };
  await h.eng.tick();
  assert.equal(h.ask().state, "running");
  if (declares) await declare(h);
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
    resident(h);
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
    resident(h);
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
    h.clock.t += 15; // its heartbeat
    resident(h, "%9");
    leadSpec(h);
    await ticks(h);
    assert.deepEqual(turns(h), [`[Engine] your turn: ${A}`]);
    assert.equal(starts(h).length, 1);
    assert.deepEqual(closes(h), [["close", "%9", "typed"]]);
  } finally { h.done(); }
});

// ---- review round 2 (N1, N2): a failed ask's pane goes at the failing tick; a noted typed lead is closed when ready ----

const screenFile = (h) => path.join(paths.engineDir(), "desk", "demo", "L1.screen.txt");

// mutation: leave the failed ask its pane -> no close at the failing tick, and a later tap has something to close
for (const [button, i] of [["retry", 0], ["drop", 1]]) {
  test(`a created lead that never comes up: its screen is saved and it is closed at once; ${button} closes nothing`, async () => {
    const h = mk();
    try {
      await h.request("lead flaky");
      h.clock.t += 121;
      await h.eng.tick();
      assert.equal(read(screenFile(h)), "SCREEN of %9\n");
      assert.deepEqual(closes(h), [["close", "%9", "created"]]);
      assert.equal(h.ask().pane, null);
      assert.ok(questions(h).at(-1).text.includes(screenFile(h)), questions(h).at(-1).text);
      assert.doesNotMatch(questions(h).at(-1).text, /left as it is/);
      h.seam.holder = "%9"; // whatever runs there by the time of the tap
      await tap(h, questions(h).at(-1), i);
      await ticks(h);
      assert.equal(closes(h).length, 1);
      assert.equal(starts(h).length, 1);
      assert.equal(h.ask().state, button === "retry" ? "queued" : "dropped");
      assert.equal(rebuild.check("demo").rc, 0);
    } finally { h.done(); }
  });
}

// ---- review round 3, B1: a typed pane whose lead was never seen is the user's to close ----

// mutation: close the pane on every failure -> the user's shell or command is respawned
for (const [button, i] of [["retry", 0], ["drop", 1]]) {
  test(`a typed lead that never comes up is left as it is, its pane still recorded; ${button} closes nothing, and the claim ends at the shell`, async () => {
    const h = mk();
    try {
      h.seam.how = "typed";
      await h.request("lead flaky");
      h.clock.t += 121;
      await h.eng.tick();
      assert.equal(h.ask().state, "failed");
      assert.equal(read(screenFile(h)), "SCREEN of %9\n");
      assert.deepEqual(closes(h), []);
      assert.equal(h.ask().pane, "%9");
      assert.match(questions(h).at(-1).text, /window claude was left as it is; its screen: /);
      await tap(h, questions(h).at(-1), i);
      await ticks(h);
      assert.deepEqual(closes(h), []);
      assert.equal(h.ask().pane, "%9"); // still the stuck one
      assert.equal(h.ask().state, button === "retry" ? "queued" : "dropped");
      assert.equal(starts(h).length, 1);
      assert.equal(waiting(h).length, button === "retry" ? 1 : 0);
      h.seam.shells.add("%9"); // closed by hand
      await ticks(h);
      assert.equal(starts(h).length, button === "retry" ? 2 : 1);
      if (button === "drop") assert.equal(h.ask().pane, null);
      assert.equal(rebuild.check("demo").rc, 0);
    } finally { h.done(); }
  });
}

test("a typed lead never seen, its pane back at the shell at the 2 minute limit: nothing is closed and no claim is kept", async () => {
  const h = mk();
  try {
    h.seam.how = "typed";
    await h.request("lead x");
    h.seam.shells.add("%9");
    h.clock.t += 121;
    await h.eng.tick();
    assert.equal(h.ask().state, "failed");
    assert.equal(h.ask().pane, null);
    assert.deepEqual(closes(h), []);
    assert.equal(read(screenFile(h)), "SCREEN of %9\n");
    assert.match(questions(h).at(-1).text, /window claude was left as it is/);
  } finally { h.done(); }
});

// ---- review round 3, C2: a spec's turn goes only to a pane with a fresh status record ----

// mutation: hand over to any pane the desk did not record -> the line is typed into a dialog or a user's command
for (const [what, rec] of [["no record", null], ["a needs-you record", { state: "needs-you" }], ["a record 45 s old", { state: "ready", updatedAt: 955 }]]) {
  test(`a spec's turn behind window claude held with ${what}: one waiting card, still queued; handed over once a fresh record appears`, async () => {
    const h = mk();
    try {
      resident(h, "%1", rec);
      leadSpec(h);
      await ticks(h);
      h.clock.t += 600;
      if (rec && rec.updatedAt) h.seam.records["%1"] = { state: "ready", updatedAt: h.clock.t - 45 };
      await ticks(h);
      assert.deepEqual(turns(h), []);
      assert.equal(askRow(h, "L1").state, "queued");
      assert.equal(waiting(h).length, 1);
      assert.match(waiting(h)[0].text, /window claude/);
      assert.equal(starts(h).length, 0);
      assert.deepEqual(closes(h), []);
      h.seam.records["%1"] = { state: "busy", updatedAt: h.clock.t - 44 };
      await ticks(h);
      assert.deepEqual(turns(h), [`[Engine] your turn: ${A}`]);
      assert.equal(askRow(h, "L1").state, "done");
      assert.equal(askRow(h, "L1").reason, "handed to the resident lead");
      assert.equal(waiting(h).length, 1); // said once
      assert.equal(rebuild.check("demo").rc, 0);
    } finally { h.done(); }
  });
}

test("a pane the desk left open gets no spec turn, whatever record it has: the ask waits behind one card", async () => {
  const h = mk();
  try {
    h.seam.how = "typed";
    await h.request("lead stuck");
    h.clock.t += 121;
    await h.eng.tick();
    assert.equal(h.ask().state, "failed");
    h.seam.records["%9"] = { state: "ready" }; // it comes up late after all
    leadSpec(h);
    await ticks(h);
    h.clock.t += 600;
    await ticks(h);
    assert.deepEqual(turns(h), []);
    assert.equal(askRow(h, "L2").state, "queued");
    assert.equal(waiting(h).length, 1);
    assert.equal(starts(h).length, 1);
  } finally { h.done(); }
});

// mutation: take any fresh record -> the dead lead's last one hands the turn to a shell that is still starting
test("the record a closed lead left on its pane hands no turn to what runs there next; a newer one does", async () => {
  const h = mk();
  try {
    await noted(h);
    h.clock.t += 61; // never ready: respawned
    h.seam.records["%9"] = { state: "busy", updatedAt: Math.floor(h.clock.t) };
    await h.eng.tick();
    assert.deepEqual(closes(h), [["close", "%9", "typed"]]);
    await h.eng.tick(); // the shell: the claim ends
    assert.equal(askRow(h, "L1").pane, null);
    h.seam.shells.delete("%9"); // its startup files run a command
    h.seam.holder = "%9";
    leadSpec(h);
    await ticks(h);
    assert.deepEqual(turns(h), []);
    assert.equal(askRow(h, "L2").state, "queued");
    assert.equal(waiting(h).length, 1);
    h.clock.t += 15;
    h.seam.records["%9"] = { state: "ready" };
    await ticks(h);
    assert.deepEqual(turns(h), [`[Engine] your turn: ${A}`]);
  } finally { h.done(); }
});

test("a created window whose launcher hangs (a shell in front) is closed at the failing tick too", async () => {
  const h = mk();
  try {
    await h.request("lead hung");
    h.seam.shells.add("%9");
    h.clock.t += 121;
    await h.eng.tick();
    assert.deepEqual(closes(h), [["close", "%9", "created"]]);
  } finally { h.done(); }
});

test("a window that is gone, or a start that throws, saves no screen, closes nothing and names no file", async () => {
  for (const fail of ["gone", "throws"]) {
    const h = mk();
    try {
      if (fail === "throws") h.seam.failStart = "new-window: no server";
      await h.request("lead x");
      if (fail === "gone") h.seam.panes.clear();
      await h.eng.tick();
      assert.equal(h.ask().state, "failed", fail);
      assert.equal(h.ask().pane, null);
      assert.equal(fs.existsSync(screenFile(h)), false);
      assert.deepEqual(closes(h), []);
      assert.doesNotMatch(questions(h).at(-1).text, /screen/);
    } finally { h.done(); }
  }
});

test("an ask whose screen cannot be read still fails and is closed", async () => {
  const h = mk();
  try {
    h.seam.screen = () => { throw new Error("capture-pane"); };
    await h.request("lead x");
    h.clock.t += 121;
    await h.eng.tick();
    assert.equal(h.ask().state, "failed");
    assert.deepEqual(closes(h), [["close", "%9", "created"]]);
    assert.doesNotMatch(questions(h).at(-1).text, /screen/);
  } finally { h.done(); }
});

test("a spec's turn after a failed lead starts a fresh one: the failed ask holds no pane", async () => {
  const h = mk();
  try {
    await h.request("lead flaky");
    h.clock.t += 121;
    await h.eng.tick();
    leadSpec(h);
    await ticks(h);
    assert.equal(askRow(h, "L2").state, "starting");
    assert.deepEqual(turns(h), []);
    assert.equal(waiting(h).length, 0);
  } finally { h.done(); }
});

// mutation: drop the claim when the close is sent -> the closing lead reads as a resident one
test("while a done lead's /exit takes effect the next ask waits with no waiting card, and starts at the shell", async () => {
  const h = mk();
  try {
    h.seam.how = "typed";
    await running(h, "lead first");
    await h.request("lead second");
    h.seam.slow = true;
    h.seam.rec = { state: "ready", since: h.clock.t };
    h.clock.t += 601;
    await h.eng.tick();
    h.row("lead", "note", { text: "n" });
    await ticks(h);
    assert.deepEqual(closes(h), [["close", "%9", "typed"]]);
    assert.equal(askRow(h, "L1").state, "done");
    assert.equal(askRow(h, "L2").state, "queued");
    assert.equal(waiting(h).length, 0);
    h.clock.t += 59;
    await ticks(h);
    assert.equal(waiting(h).length, 0);
    h.clock.t += 2; // the close never took: say so
    await ticks(h);
    assert.equal(waiting(h).length, 1);
    h.seam.shells.add("%9");
    await h.eng.tick();
    assert.equal(askRow(h, "L2").state, "starting");
    assert.equal(askRow(h, "L1").pane, null);
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); }
});

// a typed lead that is wrapping up and has just run `engine note`, still in that turn
async function noted(h, how = "typed") {
  h.seam.how = how;
  await running(h, "lead x");
  h.seam.rec = { state: "ready", since: h.clock.t };
  h.clock.t += 601;
  await h.eng.tick();
  h.seam.rec = { state: "busy", since: h.clock.t };
  h.row("lead", "note", { text: "n" });
  await h.eng.tick();
}
const doneCards = (h) => h.cards().filter((c) => c.text.startsWith("on-demand lead done:"));

// mutation: close a typed lead as soon as its note is in -> it is respawned mid-turn
test("a typed lead is closed as soon as it is ready after its note, not while it is still busy", async () => {
  const h = mk();
  try {
    await noted(h);
    h.clock.t += 30;
    await ticks(h);
    assert.deepEqual(closes(h), []);
    assert.equal(h.ask().state, "wrapping");
    h.seam.rec = { state: "ready", since: h.clock.t };
    await h.eng.tick();
    assert.deepEqual(closes(h), [["close", "%9", "typed"]]);
    assert.equal(h.ask().state, "done");
    assert.deepEqual(doneCards(h).map((c) => c.text), ["on-demand lead done: x"]);
  } finally { h.done(); }
});

// mutation: count the 60 s from the wrap-up line, or restart it with each note -> wrong tick
test("a typed lead still not ready 60 s after its first note is closed then", async () => {
  const h = mk();
  try {
    await noted(h);
    h.clock.t += 30;
    h.row("lead", "note", { text: "n again" });
    await h.eng.tick();
    h.clock.t += 29;
    await h.eng.tick();
    assert.deepEqual(closes(h), []);
    h.clock.t += 2;
    await h.eng.tick();
    assert.deepEqual(closes(h), [["close", "%9", "typed"]]);
    assert.equal(h.ask().state, "done");
  } finally { h.done(); }
});

test("a note that arrives near the 10 minute limit still gets its 60 s", async () => {
  const h = mk();
  try {
    h.seam.how = "typed";
    await running(h, "lead x");
    h.seam.rec = { state: "ready", since: h.clock.t };
    h.clock.t += 601;
    await h.eng.tick();
    h.seam.rec = { state: "busy", since: h.clock.t };
    h.clock.t += 590;
    h.row("lead", "note", { text: "n" });
    await h.eng.tick();
    h.clock.t += 20; // past the note limit, 20 s after the note
    await h.eng.tick();
    assert.deepEqual(closes(h), []);
    h.clock.t += 41;
    await h.eng.tick();
    assert.equal(closes(h).length, 1);
  } finally { h.done(); }
});

test("a created window is closed in the tick of its note, busy or not", async () => {
  const h = mk();
  try {
    await noted(h, "created");
    assert.deepEqual(closes(h), [["close", "%9", "created"]]);
    assert.equal(h.ask().state, "done");
  } finally { h.done(); }
});

// mutation: count any note of the ask -> the lead is closed before it can write the handoff note
for (const how of ["typed", "created"]) {
  for (const when of ["while it ran", "in the tick of the wrap-up line"]) {
    test(`a ${how} lead's note from ${when} starts no close: only a note during the wrap-up does`, async () => {
      const h = mk();
      try {
        h.seam.how = how;
        await running(h, "lead x");
        h.seam.rec = { state: "ready", since: h.clock.t };
        if (when === "while it ran") { h.row("lead", "note", { text: "early" }); await h.eng.tick(); }
        h.clock.t += 601;
        if (when !== "while it ran") h.row("lead", "note", { text: "early" });
        await h.eng.tick();
        assert.equal(h.ask().state, "wrapping");
        await ticks(h); // ready at its prompt, the line not typed yet
        assert.deepEqual(closes(h), []);
        h.seam.rec = { state: "busy", since: h.clock.t };
        h.clock.t += 300; // far past 60 s
        await h.eng.tick();
        assert.deepEqual(closes(h), []);
        h.row("lead", "note", { text: "the handoff" });
        await h.eng.tick();
        if (how === "typed") { // its 60 s start here
          h.clock.t += 59;
          await h.eng.tick();
          assert.deepEqual(closes(h), []);
          h.clock.t += 2;
          await h.eng.tick();
        }
        assert.deepEqual(closes(h), [["close", "%9", how]]);
        assert.equal(h.ask().state, "done");
        assert.equal(h.ask().note, "the handoff");
        assert.equal(rebuild.check("demo").rc, 0);
      } finally { h.done(); }
    });
  }
}

test("a retried lead's earlier note does not close it in its new wrap-up; with no new note it has the 10 minutes", async () => {
  const h = mk();
  try {
    await running(h, "lead x");
    h.row("lead", "note", { text: "first attempt" });
    await h.eng.tick();
    h.seam.panes.clear();
    await h.eng.tick();
    assert.equal(h.ask().state, "failed");
    await tap(h, questions(h).at(-1), 0);
    h.seam.rec = { state: "busy", since: h.clock.t };
    await h.eng.tick();
    await declare(h);
    h.seam.rec = { state: "ready", since: h.clock.t };
    h.clock.t += 601;
    await h.eng.tick();
    assert.equal(h.ask().state, "wrapping");
    h.clock.t += 599;
    await ticks(h);
    assert.deepEqual(closes(h), []);
    h.clock.t += 2;
    await h.eng.tick();
    assert.equal(closes(h).length, 1);
    assert.equal(h.ask().state, "done");
  } finally { h.done(); }
});

test("a typed lead that exits by itself after its note still gets its done card", async () => {
  const h = mk();
  try {
    await noted(h);
    h.seam.shells.add("%9");
    await h.eng.tick();
    assert.equal(h.ask().state, "done");
    assert.deepEqual(closes(h), []);
    assert.deepEqual(doneCards(h).map((c) => c.text), ["on-demand lead done: x"]);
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
      assert.equal(read(screenFile(h)), "SCREEN of %9\n"); // what it left on screen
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
  homeChannel("p");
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

// mutation: skip lead_turn lines whenever the desk is on -> this test fails
test("with leads off the your-turn line is published with the desk on", () => {
  const old = process.env.TC_DESK_LEADS;
  delete process.env.TC_DESK_LEADS;
  try {
    for (const v of ["1", undefined]) { // unset is on
      const l = lines();
      try {
        l.turn("a.md"); l.desk("[Desk] answer: a");
        assert.equal(l.publish(v), 2);
        assert.deepEqual(l.texts(), ["[Engine] your turn: a.md", "[Desk] answer: a"]);
      } finally { l.done(); }
    }
  } finally { process.env.TC_DESK_LEADS = old; }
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
const q = (v) => `'${String(v).replace(/'/g, "'\\''")}'`;
const bare = (pane) => pane.split("@")[0]; // a seam pane value is <pane id>@<server pid>; tmux and TMUX_PANE know the id

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const panePid = (s, pane) => s.tmux("display-message", "-p", "-t", pane, "#{pane_pid}").stdout.trim();
const alivePid = (pid) => { try { process.kill(pid, 0); return true; } catch (_) { return false; } };

// flaky: the seam's tmux (not the test's own) fails the command fail(name) names, as a broken tmux would
function scratch({ flaky = false } = {}) {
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
  const serve = () => {
    const first = tmux("new-session", "-d", "-s", "demo", "-n", "main", "sleep 600");
    assert.equal(first.status, 0, first.stderr);
    assert.equal(tmux("set-option", "-g", "default-shell", "/bin/sh").status, 0); // what a respawned pane runs: no user rc files
  };
  serve();
  // a server restart: pane ids start again, so an id stored before names another pane
  const restart = () => { const old = serverPid(); tmux("kill-server"); serve(); assert.notEqual(serverPid(), old); };
  const repo = path.join(dir, "my 'repo"); // a project path with a space and a quote
  fs.mkdirSync(repo);
  const failing = path.join(dir, "failing");
  const oldBin = process.env.TC_TMUX_BIN;
  if (flaky) {
    const wrap = path.join(dir, "flaky-tmux");
    fs.writeFileSync(wrap, `#!/bin/sh\nif [ -f '${failing}' ]; then case " $* " in *" $(cat '${failing}') "*) echo 'lost server' >&2; exit 1;; esac; fi\nexec ${q(bin)} "$@"\n`, { mode: 0o755 });
    process.env.TC_TMUX_BIN = wrap;
  }
  const seam = leadTmux.create({ session: "demo", tmuxArgs, repo, project: "demo" });
  if (oldBin === undefined) delete process.env.TC_TMUX_BIN; else process.env.TC_TMUX_BIN = oldBin; // the seam holds its own
  const fail = (command) => { if (command) fs.writeFileSync(failing, command); else fs.rmSync(failing, { force: true }); };
  const windows = () => tmux("list-windows", "-t", "=demo:", "-F", "#{window_name}").stdout.trim().split("\n");
  const record = (state, updatedAt, pane) => { // as the status mod writes it, in the state dir in force now
    const d = path.join(process.env.TC_STATE, "agent-status");
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, "lead.json"), JSON.stringify({ pane: bare(pane), server: serverPid(), state, since: updatedAt, updatedAt }));
  };
  const serverPid = () => tmux("display-message", "-p", "#{pid}").stdout.trim();
  // window claude at a shell prompt, in a folder that is not the project's repo
  const shellWindow = async () => {
    assert.equal(tmux("new-window", "-d", "-t", "=demo:", "-n", "claude", "-c", dir, "env ZDOTDIR=/var/empty zsh -f").status, 0);
    // zsh itself: /bin/sh is in front first, a shell too, and `env` between the two is not one
    await waitFor(() => seam.occupied().what === "zsh", "the shell prompt");
  };
  return { dir, repo, e, tmux, seam, fail, out, windows, record, shellWindow, restart, serverPid, done() {
    tmux("kill-server");
    if (old === undefined) delete process.env.TC_DESK_LEAD_CMD; else process.env.TC_DESK_LEAD_CMD = old;
    e.restore();
    fs.rmSync(dir, { recursive: true, force: true });
  } };
}

test("real tmux: a missing window claude is created with the lead's env and closed by kill-pane", async () => {
  const s = scratch();
  try {
    assert.deepEqual(s.seam.occupied(), { busy: false, what: null });
    const h = s.seam.start({ id: "L1", brief: "/tmp/b r'ief.md" });
    assert.equal(h.how, "created");
    assert.equal(h.pane, `${bare(h.pane)}@${s.serverPid()}`);
    assert.match(bare(h.pane), /^%\d+$/);
    await waitFor(() => read(s.out).endsWith("\n"), "the stand-in's line");
    assert.equal(read(s.out), `0|L1|demo|${s.e.engineDir}|${s.e.state}|${bare(h.pane)}|Read /tmp/b r'ief.md and follow it.\n`);
    assert.equal(s.seam.alive(h.pane), true);
    assert.equal(s.seam.occupied().busy, true);
    assert.equal(s.seam.status(h.pane), null);
    fs.mkdirSync(path.join(s.e.state, "agent-status"), { recursive: true });
    const rec = (n, state, updatedAt) => fs.writeFileSync(path.join(s.e.state, "agent-status", `${n}.json`), JSON.stringify({ pane: bare(h.pane), server: s.serverPid(), state, since: 1, updatedAt }));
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
    assert.equal(read(s.out), `0|L2|demo|${s.e.engineDir}|${s.e.state}|${bare(h.pane)}|Read /tmp/b r'ief.md and follow it.\n`);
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
      const pid = () => s.tmux("display-message", "-p", "-t", bare(h.pane), "#{pane_pid}").stdout.trim();
      const before = pid();
      s.seam.close({ ...h, since: 10.5 });
      await waitFor(() => !s.seam.occupied().busy, "a fresh shell in the pane");
      assert.notEqual(pid(), before);
      assert.equal(read(`${s.out}.in`), ""); // not one line reached it
      assert.deepEqual(s.windows(), ["main", "claude"]);
      assert.equal(s.seam.alive(h.pane), true);
      assert.equal(s.tmux("display-message", "-p", "-t", bare(h.pane), "#{pane_current_path}").stdout.trim(), fs.realpathSync(s.repo));
    } finally { s.done(); }
  });
}

test("real tmux: only window claude counts: claude-next is not it, and a pane elsewhere is not alive", async () => {
  const s = scratch();
  try {
    const other = s.tmux("new-window", "-d", "-P", "-F", "#{pane_id}", "-t", "=demo:", "-n", "claude-next", "sleep 600").stdout.trim();
    assert.deepEqual(s.seam.occupied(), { busy: false, what: null });
    assert.equal(s.seam.alive(`${other}@${s.serverPid()}`), false); // a pane of another window is not the lead's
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
    fs.writeFileSync(stub, `#!/bin/sh\ncase "$*" in *new-window*) printf '%s\\n' "$@" > '${dir}/argv'; echo %7;; *) echo "can't find window: claude" >&2; exit 1;; esac\n`, { mode: 0o755 });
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
function recording(fn, answer = "") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edlrec-"));
  const e = tmpEnv();
  const old = process.env.TC_TMUX_BIN;
  const log = path.join(dir, "log");
  try {
    const stub = path.join(dir, "tmux");
    fs.writeFileSync(stub, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\ncase "$*" in list-panes*) printf '${answer}';; esac\n`, { mode: 0o755 });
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
    fs.writeFileSync(path.join(e.state, "agent-status", "s.json"), JSON.stringify({ pane: "%7", server: "1", state: "ready", since: 1, updatedAt: 20 }));
    for (let i = 0; i < 3; i++) seam.close({ pane: "%7@1", how: "created" }); // a new script's first runs are slow on macOS
    const t = process.hrtime.bigint();
    seam.close({ pane: "%7@1", how: "typed", since: 10 });
    assert.ok(Number(process.hrtime.bigint() - t) / 1e6 >= 200, "no pause before Enter");
    assert.deepEqual(calls().filter((c) => c.startsWith("send-keys")), ["send-keys -t %7 -l /exit", "send-keys -t %7 Enter"]);
  }, "%%7@1\\tnode\\n");
});

test("with no project session the seam makes no tmux call", () => {
  recording(({ calls }) => {
    const seam = require("../lib/desk/lead_tmux").create({ session: "", repo: "/r", project: "demo" });
    assert.deepEqual(seam.occupied(), { busy: false, what: null });
    assert.equal(seam.alive("%1"), false);
    assert.equal(seam.atShell("%1"), false);
    assert.equal(seam.screen("%1"), null);
    seam.close({ pane: "%1", how: "typed", since: 0 });
    seam.close({ pane: "%1", how: "created", since: 0 });
    assert.throws(() => seam.start({ id: "L1", brief: "/b.md" }), /no project session/);
    assert.deepEqual(calls(), []);
  });
});

// ---- pane identity: the real core, desk and seam on a scratch server (N1) ----

// A session the desk did not start, typed into window claude: it records every line it gets.
async function residentIn(s, pane, state, t) {
  const bin = path.join(s.dir, "resident");
  const log = path.join(s.dir, "resident.log");
  fs.writeFileSync(bin, `#!${process.execPath}
const fs = require("fs"); fs.writeFileSync(${JSON.stringify(log)}, "up\\n");
require("readline").createInterface({ input: process.stdin }).on("line", (l) => { fs.appendFileSync(${JSON.stringify(log)}, "got " + JSON.stringify(l) + "\\n"); });
`, { mode: 0o755 });
  assert.equal(s.tmux("send-keys", "-t", pane, "-l", bin).status, 0);
  s.tmux("send-keys", "-t", pane, "Enter");
  await waitFor(() => read(log) === "up\n", "the resident session");
  await waitFor(() => s.seam.occupied().busy, "the resident in the foreground");
  if (state) s.record(state, t, pane);
  const pid = () => s.tmux("display-message", "-p", "-t", pane, "#{pane_pid} #{pane_current_command}").stdout.trim();
  const before = pid();
  return { untouched() { assert.equal(read(log), "up\n"); assert.equal(pid(), before); } };
}
const claude = (s) => s.tmux("display-message", "-p", "-t", "=demo:=claude", "#{pane_id}").stdout.trim();

// an on-demand lead started by the real seam, with the engine on the fake clock
async function realLead(s, h, how) {
  if (how === "typed") await s.shellWindow();
  await h.request("lead flaky");
  assert.equal(h.ask().how, how, JSON.stringify({ ask: h.ask(), window: s.seam.occupied(), cards: h.cards().map((c) => c.text) }));
  await waitFor(() => read(`${s.out}.cwd`), "the stand-in");
  await waitFor(() => s.seam.occupied().busy, "the lead in the foreground");
  await declare(h);
}

// the reviewer's four probes: a failed ask's card is tapped when another session sits where its lead was
for (const [name, how, restart, state, button] of [
  ["A1: typed, server restart, a ready session, drop", "typed", true, "ready", 1],
  ["A2: typed, server restart, a busy session, retry", "typed", true, "busy", 0],
  ["A3: created, server restart, drop", "created", true, "busy", 1],
  ["B: typed, no restart, the user started another session there, drop", "typed", false, "ready", 1],
]) {
  test(`real tmux ${name}: the session gets the spec's turn before the tap and is not touched after it`, async () => {
    const s = scratch();
    const h = mk(s.seam);
    try {
      await realLead(s, h, how);
      const pane = bare(h.ask().pane);
      h.clock.t += 121;
      await h.eng.tick();
      assert.equal(h.ask().state, "failed");
      const q = h.cards().filter((c) => c.type === "question").at(-1);
      if (restart) {
        s.restart();
        await s.shellWindow();
      } else {
        if (s.seam.occupied().busy) { s.tmux("send-keys", "-t", pane, "-l", "/exit"); s.tmux("send-keys", "-t", pane, "Enter"); } // the user ends the stuck one
        await waitFor(() => !s.seam.occupied().busy, "the pane back at a shell");
        await h.eng.tick(); // the desk sees the shell: the pane is not its own any more
      }
      assert.equal(claude(s), pane); // the same pane id as the failed lead's
      const r = await residentIn(s, pane, state, h.clock.t);
      leadSpec(h);
      await ticks(h);
      assert.deepEqual(turns(h), [`[Engine] your turn: ${A}`]);
      await tap(h, q, button);
      await ticks(h);
      r.untouched();
      assert.deepEqual(s.windows(), ["main", "claude"]);
      assert.equal(rebuild.check("demo").rc, 0);
    } finally { h.done(); s.done(); }
  });
}

// mutation: compare pane ids without the server pid -> the new session is wrapped up and closed as the desk's lead
for (const how of ["typed", "created"]) {
  for (const stage of ["running", "wrapping"]) {
    test(`real tmux: a ${how} lead ${stage} when the server restarts is gone; the session on its pane id is not touched`, async () => {
      const s = scratch();
      const h = mk(s.seam);
      try {
        await realLead(s, h, how);
        const value = h.ask().pane;
        const pane = bare(value);
        s.record("ready", h.clock.t, pane);
        await h.eng.tick();
        assert.equal(h.ask().state, "running");
        if (stage === "wrapping") {
          h.clock.t += 601;
          await h.eng.tick();
          assert.equal(h.ask().state, "wrapping");
          h.row("lead", "note", { text: "n" });
        }
        s.restart();
        await s.shellWindow();
        assert.equal(claude(s), pane);
        const r = await residentIn(s, pane, "ready", h.clock.t);
        assert.equal(s.seam.alive(value), false);
        assert.equal(s.seam.status(value), null);
        assert.equal(s.seam.screen(value), null);
        s.seam.close({ pane: value, how, since: 0 });
        r.untouched();
        h.clock.t += 700;
        await ticks(h);
        assert.equal(h.ask().state, stage === "running" ? "failed" : "done");
        assert.equal(h.ask().pane, null);
        r.untouched();
        assert.deepEqual(s.windows(), ["main", "claude"]);
      } finally { h.done(); s.done(); }
    });
  }
}

for (const how of ["typed", "created"]) {
  test(`real tmux: a ${how} lead that never comes up leaves its screen in a file; ${how === "typed" ? "it is left running, no key pressed" : "its window is closed at once"}`, async () => {
    const s = scratch();
    const h = mk(s.seam);
    try {
      await realLead(s, h, how);
      const pane = bare(h.ask().pane);
      assert.equal(s.tmux("send-keys", "-t", pane, "-l", "ON-SCREEN-MARK").status, 0); // echoed by the terminal; no Enter
      await waitFor(() => s.tmux("capture-pane", "-p", "-t", pane).stdout.includes("ON-SCREEN-MARK"), "the mark on screen");
      const before = panePid(s, pane);
      h.clock.t += 121;
      await h.eng.tick();
      assert.equal(h.ask().state, "failed");
      assert.match(read(path.join(paths.engineDir(), "desk", "demo", "L1.screen.txt")), /ON-SCREEN-MARK/);
      if (how === "typed") {
        await sleep(500);
        assert.equal(panePid(s, pane), before);
        assert.equal(s.seam.occupied().busy, true);
        assert.doesNotMatch(read(s.out), /exited/);
        assert.match(questions(h).at(-1).text, /window claude was left as it is/);
      } else await waitFor(() => !s.seam.occupied().busy, "nothing of the lead left");
      assert.equal(read(`${s.out}.in`), ""); // no key was pressed
      assert.deepEqual(s.windows(), how === "typed" ? ["main", "claude"] : ["main"]);
    } finally { h.done(); s.done(); }
  });
}

// the reviewer's probes P1 and P2: the typed lead is gone before it wrote a record, and the pane is the user's again
for (const [what, command, shellInFront] of [["at the user's shell with a background job", "sleep 300 & echo $! > job", true], ["running the user's own command", "sh -c 'echo $$ > job; exec sleep 300'", false]]) {
  test(`real tmux: a typed lead that ended unseen, its pane ${what}: at the 2 minute limit nothing there is touched`, async () => {
    const s = scratch();
    const h = mk(s.seam);
    try {
      await realLead(s, h, "typed");
      const pane = bare(h.ask().pane);
      s.tmux("send-keys", "-t", pane, "-l", "/exit"); s.tmux("send-keys", "-t", pane, "Enter");
      await waitFor(() => s.seam.atShell(`${pane}@${s.serverPid()}`), "the lead gone");
      s.tmux("send-keys", "-t", pane, "-l", command); s.tmux("send-keys", "-t", pane, "Enter");
      const job = path.join(s.repo, "job"); // the launch line left the shell in the project's repo
      await waitFor(() => read(job).endsWith("\n"), "the user's job");
      await waitFor(() => s.seam.atShell(`${pane}@${s.serverPid()}`) === shellInFront, "what is in front");
      const before = panePid(s, pane);
      h.clock.t += 121;
      await h.eng.tick();
      await sleep(500);
      assert.equal(h.ask().state, "failed");
      assert.equal(panePid(s, pane), before);
      assert.equal(alivePid(Number(read(job))), true, "the user's job was killed");
      assert.equal(h.ask().pane === null, shellInFront);
      assert.match(questions(h).at(-1).text, /window claude was left as it is/);
      leadSpec(h);
      await ticks(h);
      assert.deepEqual(turns(h), []); // no line goes to a shell or a command
      process.kill(Number(read(job)));
    } finally { h.done(); s.done(); }
  });
}

// C2 on the real seam: what window claude runs has no record yet
test("real tmux: a spec's turn waits behind a command with no status record, and goes to it once it has one", async () => {
  const s = scratch();
  const h = mk(s.seam);
  try {
    await s.shellWindow();
    const pane = claude(s);
    const r = await residentIn(s, pane, null, 0);
    leadSpec(h);
    await ticks(h);
    assert.deepEqual(turns(h), []);
    assert.equal(askRow(h, "L1").state, "queued");
    assert.equal(waiting(h).length, 1);
    s.record("ready", h.clock.t, pane);
    await ticks(h);
    assert.deepEqual(turns(h), [`[Engine] your turn: ${A}`]);
    assert.equal(waiting(h).length, 1);
    r.untouched();
  } finally { h.done(); s.done(); }
});

// ---- review round 3, m2: a tmux that errors or times out answers nothing ----

// mutation: read a failed tmux call as "no pane" -> the live lead is failed or its ask ended
for (const how of ["typed", "created"]) {
  for (const stage of ["starting", "running", "wrapping"]) {
    test(`real tmux: while tmux fails, a ${how} lead ${stage} keeps its row and nothing is closed`, async () => {
      const s = scratch({ flaky: true });
      const h = mk(s.seam);
      try {
        await realLead(s, h, how);
        const pane = bare(h.ask().pane);
        if (stage !== "starting") {
          s.record("ready", h.clock.t, pane);
          await h.eng.tick();
        }
        if (stage === "wrapping") { h.clock.t += 601; await h.eng.tick(); }
        assert.equal(h.ask().state, stage);
        const row = h.ask();
        const before = panePid(s, pane);
        s.fail("list-panes");
        h.clock.t += 700; // past every limit
        await ticks(h);
        assert.deepEqual(h.ask(), row);
        assert.equal(questions(h).length, 0);
        s.fail(null);
        assert.equal(panePid(s, pane), before);
        assert.doesNotMatch(read(s.out), /exited/);
        await h.eng.tick(); // tmux answers again: the limit that passed takes effect now
        assert.equal(h.ask().state, { starting: "failed", running: "wrapping", wrapping: "done" }[stage]);
        assert.equal(rebuild.check("demo").rc, 0);
      } finally { h.done(); s.done(); }
    });
  }
}

for (const [how, command] of [["created", "kill-pane"], ["typed", "respawn-pane"], ["typed", "send-keys"], ["created", "capture-pane"]]) {
  test(`real tmux: a ${command} that fails leaves the ${how} lead's ask for the next tick`, async () => {
    const s = scratch({ flaky: true });
    const h = mk(s.seam);
    try {
      await realLead(s, h, how);
      const pane = bare(h.ask().pane);
      const fails = command === "capture-pane"; // the read at a failing start; the others are a due close
      if (!fails) {
        s.record("ready", h.clock.t, pane);
        await h.eng.tick();
        h.clock.t += 601;
        await h.eng.tick();
        assert.equal(h.ask().state, "wrapping");
        if (command === "respawn-pane") s.record("busy", h.clock.t, pane);
      }
      const state = h.ask().state;
      s.fail(command);
      h.clock.t += 700;
      if (command === "send-keys") s.record("ready", h.clock.t, pane);
      await ticks(h);
      assert.equal(h.ask().state, state);
      assert.equal(s.seam.occupied().busy, true);
      assert.equal(read(`${s.out}.in`), "");
      s.fail(null);
      await h.eng.tick();
      assert.equal(h.ask().state, fails ? "failed" : "done");
      await waitFor(() => !s.seam.occupied().busy, "the lead closed");
    } finally { h.done(); s.done(); }
  });
}

test("real tmux: while tmux fails, a queued ask starts nothing and a closed pane's claim stays", async () => {
  const s = scratch({ flaky: true });
  const h = mk(s.seam);
  try {
    s.fail("list-panes");
    await h.request("lead x");
    await ticks(h);
    assert.equal(h.ask().state, "queued");
    assert.deepEqual(s.windows(), ["main"]);
    s.fail(null);
    await h.eng.tick();
    assert.equal(h.ask().state, "starting");
    // a done ask still holding its pane
    const held = h.ask().pane;
    s.record("ready", h.clock.t, bare(held));
    await h.eng.tick();
    await declare(h);
    h.clock.t += 601;
    await h.eng.tick();
    h.row("lead", "note", { text: "n" });
    s.fail("kill-pane");
    await h.eng.tick();
    assert.equal(h.ask().state, "wrapping");
    s.fail(null);
    await h.eng.tick();
    assert.equal(h.ask().state, "done");
    s.fail("list-panes");
    await ticks(h);
    assert.equal(h.ask().pane, held);
    s.fail(null);
    await h.eng.tick();
    assert.equal(h.ask().pane, null);
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); s.done(); }
});

// mutation: fail the ask on any start error -> a tmux that stops answering between the two looks fails it
test("a start whose own look tmux does not answer leaves the ask queued for the next tick", async () => {
  const h = mk();
  try {
    const { start } = h.seam;
    h.seam.start = () => { throw Object.assign(new Error("tmux list-panes: ETIMEDOUT"), { unknown: true }); };
    await h.request("lead x");
    await ticks(h);
    assert.equal(h.ask().state, "queued");
    assert.equal(questions(h).length, 0);
    h.seam.start = start;
    await h.eng.tick();
    assert.equal(h.ask().state, "starting");
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); }
});

test("real tmux: a window, session or server that tmux says is not there is gone, not unknown", async () => {
  const s = scratch();
  try {
    assert.deepEqual(s.seam.occupied(), { busy: false, what: null }); // no window
    const h = s.seam.start({ id: "L1", brief: "/tmp/b.md" });
    s.tmux("rename-session", "-t", "=demo", "other");
    assert.equal(s.seam.alive(h.pane), false); // no session
    s.tmux("kill-server");
    assert.equal(s.seam.alive(h.pane), false); // no server, its socket file left
    fs.rmSync(path.join(s.dir, "s"), { force: true });
    assert.equal(s.seam.alive(h.pane), false); // no socket file
    s.seam.close(h); // nothing to close, nothing thrown
  } finally { s.done(); }
});

// a tmux that dies by a signal (as a timed-out one does) or answers any other error
for (const [what, body] of [["fails with another error", "echo 'lost server' >&2; exit 1"], ["is killed", "kill -9 $$"]]) {
  test(`a tmux that ${what} is unknown to every read of the seam`, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edlunk-"));
    const old = process.env.TC_TMUX_BIN;
    try {
      const stub = path.join(dir, "tmux");
      fs.writeFileSync(stub, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
      process.env.TC_TMUX_BIN = stub;
      const seam = require("../lib/desk/lead_tmux").create({ session: "demo", repo: dir, project: "demo" });
      for (const [name, call] of [["occupied", () => seam.occupied()], ["alive", () => seam.alive("%1@1")], ["atShell", () => seam.atShell("%1@1")], ["status", () => seam.status("%1@1")],
        ["screen", () => seam.screen("%1@1")], ["close", () => seam.close({ pane: "%1@1", how: "typed", since: 0 })], ["start", () => seam.start({ id: "L1", brief: "/b.md" })]]) {
        assert.throws(call, (e) => e.unknown === true, name);
      }
    } finally {
      if (old === undefined) delete process.env.TC_TMUX_BIN; else process.env.TC_TMUX_BIN = old;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

// ---- final review C1: the desk types only into the pane's own interactive shell, at its prompt ----

const typeIn = (s, pane, text, enter = true) => { assert.equal(s.tmux("send-keys", "-t", pane, "-l", text).status, 0); if (enter) s.tmux("send-keys", "-t", pane, "Enter"); };
const shows = (s, pane, text) => waitFor(() => s.tmux("capture-pane", "-p", "-J", "-t", pane).stdout.includes(text), `"${text}" on screen`);
const screenOf = (s, pane) => s.tmux("capture-pane", "-p", "-J", "-t", pane, "-S", "-200").stdout;
const unknown = (e) => e.unknown === true;

// what holds window claude: the seam calls it occupied, and a start types nothing
async function occupiedAndUntouched(s, pane) {
  assert.equal(s.seam.occupied().busy, true);
  const before = panePid(s, pane);
  assert.throws(() => s.seam.start({ id: "L1", brief: "/tmp/b.md" }), unknown);
  await sleep(300);
  assert.equal(panePid(s, pane), before);
  assert.doesNotMatch(screenOf(s, pane), /TC_DESK_LEAD/);
  assert.equal(read(s.out), ""); // no lead
}

// mutation: drop the C-c before the launch line -> the user's half line runs, with the launch line as its arguments
test("real tmux: a half-typed command is discarded before the launch line, never run or extended", async () => {
  const s = scratch();
  try {
    await s.shellWindow();
    const pane = claude(s);
    const ran = path.join(s.dir, "ran");
    typeIn(s, pane, `echo x > ${q(ran)}; `, false);
    await shows(s, pane, "echo x");
    s.seam.start({ id: "L1", brief: "/tmp/b.md" });
    await waitFor(() => read(`${s.out}.cwd`), "the stand-in");
    assert.equal(fs.existsSync(ran), false, "the half-typed line ran");
    assert.equal(read(`${s.out}.cwd`), fs.realpathSync(s.repo));
  } finally { s.done(); }
});

test("real tmux: a running script waiting at a prompt holds window claude, and gets no answer", async () => {
  const s = scratch();
  try {
    await s.shellWindow();
    const pane = claude(s);
    const script = path.join(s.dir, "clean.zsh");
    const answer = path.join(s.dir, "answer");
    fs.writeFileSync(script, `read 'a?delete old builds? [y/N] '\nprint -r -- "$a" > ${q(answer)}\n`);
    typeIn(s, pane, `zsh ${q(script)}`);
    await shows(s, pane, "[y/N] ");
    await occupiedAndUntouched(s, pane);
    assert.equal(fs.existsSync(answer), false, "the script was answered");
  } finally { s.done(); }
});

test("real tmux: a shell with a background job holds window claude", async () => {
  const s = scratch();
  try {
    await s.shellWindow();
    const pane = claude(s);
    const job = path.join(s.dir, "job");
    typeIn(s, pane, `sleep 300 & echo $! > ${q(job)}`);
    await waitFor(() => read(job).endsWith("\n"), "the job");
    try {
      await occupiedAndUntouched(s, pane);
      assert.equal(alivePid(Number(read(job))), true);
    } finally { process.kill(Number(read(job))); }
  } finally { s.done(); }
});

test("real tmux: a shell that runs a script as the pane's own process holds window claude", async () => {
  const s = scratch();
  try {
    const script = path.join(s.dir, "own.zsh");
    fs.writeFileSync(script, "read 'a?go on? '\nsleep 600\n");
    assert.equal(s.tmux("new-window", "-d", "-t", "=demo:", "-n", "claude", `exec zsh -f ${q(script)}`).status, 0);
    const pane = claude(s);
    await shows(s, pane, "go on?");
    await occupiedAndUntouched(s, pane);
  } finally { s.done(); }
});

for (const [what, set] of [["in copy mode", (s, pane) => s.tmux("copy-mode", "-t", pane)], ["with synchronized panes", (s, pane) => s.tmux("set-option", "-p", "-t", pane, "synchronize-panes", "on")]]) {
  test(`real tmux: a window claude ${what} is occupied`, async () => {
    const s = scratch();
    try {
      await s.shellWindow();
      const pane = claude(s);
      assert.equal(set(s, pane).status, 0);
      await occupiedAndUntouched(s, pane);
    } finally { s.done(); }
  });
}

test("real tmux: when the process list cannot be read, window claude is unknown, never free", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edlps-"));
  const old = process.env.TC_PS_BIN;
  const stub = path.join(dir, "ps");
  fs.writeFileSync(stub, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  process.env.TC_PS_BIN = stub;
  const s = scratch();
  if (old === undefined) delete process.env.TC_PS_BIN; else process.env.TC_PS_BIN = old;
  try {
    assert.equal(s.tmux("new-window", "-d", "-t", "=demo:", "-n", "claude", "env ZDOTDIR=/var/empty zsh -f").status, 0);
    const pane = claude(s);
    await waitFor(() => s.tmux("display-message", "-p", "-t", pane, "#{pane_current_command}").stdout.trim() === "zsh", "the shell");
    assert.throws(() => s.seam.occupied(), unknown);
    assert.throws(() => s.seam.start({ id: "L1", brief: "/tmp/b.md" }), unknown);
    assert.doesNotMatch(screenOf(s, pane), /TC_DESK_LEAD/);
  } finally { s.done(); fs.rmSync(dir, { recursive: true, force: true }); }
});

// final review I1. mutation: kill the window -> the pane someone else split into it goes too
test("real tmux: closing a created lead leaves the panes someone else split into its window", async () => {
  const s = scratch();
  try {
    const h = s.seam.start({ id: "L1", brief: "/tmp/b.md" });
    await waitFor(() => read(`${s.out}.cwd`), "the stand-in");
    const other = s.tmux("split-window", "-d", "-P", "-F", "#{pane_id}", "-t", bare(h.pane), "sleep 600").stdout.trim();
    assert.match(other, /^%\d+$/);
    s.seam.close(h);
    assert.equal(s.seam.alive(h.pane), false);
    assert.deepEqual(s.tmux("list-panes", "-t", "=demo:=claude", "-F", "#{pane_id}").stdout.trim().split("\n"), [other]);
  } finally { s.done(); }
});

// final review I2: pane ids repeat across tmux servers, and every session on the machine writes to one status dir
// mutation: match a record by its pane id alone -> another server's ready record lets /exit and Enter into a dialog
test("real tmux: a status record of another server, or naming no server, is not this pane's", async () => {
  const s = scratch();
  try {
    await s.shellWindow();
    const h = s.seam.start({ id: "L1", brief: "/tmp/b.md" });
    await waitFor(() => read(`${s.out}.cwd`), "the stand-in");
    await waitFor(() => s.seam.occupied().busy, "the lead in the foreground");
    const d = path.join(process.env.TC_STATE, "agent-status");
    fs.mkdirSync(d, { recursive: true });
    const write = (name, state, updatedAt, server) => fs.writeFileSync(path.join(d, `${name}.json`), JSON.stringify({ pane: bare(h.pane), server, state, since: 1, updatedAt }));
    write("elsewhere", "ready", 90, "1");
    write("older-mod", "ready", 95, undefined);
    assert.equal(s.seam.status(h.pane), null);
    write("own", "needs-you", 50, s.serverPid());
    assert.equal(s.seam.status(h.pane).state, "needs-you");
    const before = panePid(s, bare(h.pane));
    s.seam.close({ ...h, since: 10 });
    await waitFor(() => panePid(s, bare(h.pane)) !== before, "a respawned pane");
    assert.equal(read(`${s.out}.in`), ""); // nothing was typed into the dialog
  } finally { s.done(); }
});

// ---- final review I5: a free-form lead is wrapped up only after it declared its ask finished ----

// mutation: wrap up on idle alone -> a lead waiting for its own background work is wrapped up and closed
test("a lead that has not declared done is never wrapped up, however long it sits at its prompt", async () => {
  const h = mk();
  try {
    await running(h, "lead run the long suite", { declares: false });
    assert.match(fs.readFileSync(starts(h)[0][2], "utf8"), /run tmux-ctl engine done --lead/);
    h.seam.rec = { state: "ready", since: h.clock.t }; // it ended its turn, its suite still running
    h.clock.t += 7200;
    await ticks(h);
    assert.equal(h.ask().state, "running");
    h.row("lead", "lead_done", {});
    await h.eng.tick();
    assert.equal(h.ask().state, "running"); // the idle wait starts at the declaration
    h.clock.t += 599;
    await h.eng.tick();
    assert.equal(h.ask().state, "running");
    h.clock.t += 2;
    await h.eng.tick();
    assert.equal(h.ask().state, "wrapping");
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); }
});

test("a retried lead declares done again: the failed attempt's declaration does not count", async () => {
  const h = mk();
  try {
    await running(h, "lead x"); // declares done
    h.seam.panes.clear(); // its window goes before the wrap-up
    await h.eng.tick();
    await tap(h, questions(h).at(-1), 0); // retry
    await ticks(h);
    h.seam.rec = { state: "ready", since: h.clock.t };
    await h.eng.tick();
    h.clock.t += 700;
    await ticks(h);
    assert.equal(h.ask().state, "running");
  } finally { h.done(); }
});

test("a lead-run spec's lead needs no done --lead, and its brief does not ask for one", async () => {
  const h = mk();
  try {
    leadSpec(h);
    await h.eng.tick();
    assert.doesNotMatch(fs.readFileSync(starts(h)[0][2], "utf8"), /engine done --lead/);
  } finally { h.done(); }
});
