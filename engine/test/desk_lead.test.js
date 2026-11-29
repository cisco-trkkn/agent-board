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

// The window seam: what the lifecycle asked for, and the pane's status the test sets.
function fakeLead() {
  const f = { calls: [], busy: false, panes: new Set(), rec: null, failStart: null };
  f.occupied = () => ({ busy: f.busy });
  f.start = ({ id, brief }) => { if (f.failStart) throw new Error(f.failStart); f.calls.push(["start", id, brief]); f.panes.add("%9"); return { window: "claude", pane: "%9", how: "created" }; };
  f.alive = (p) => f.panes.has(p);
  f.status = () => f.rec;
  f.close = (h) => { f.calls.push(["close", h.pane, h.how]); f.panes.delete(h.pane); };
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
    h.row("lead", "ask", { question: "one spec or two?", options: ["one", "two"], recommend: "two", why: "D is separate" });
    await h.eng.tick();
    const q = h.cards().find((c) => c.type === "question");
    assert.match(q.text, /^on-demand lead: one spec or two\?\nI recommend: two \(low\): D is separate$/);
    h.row("button", "tap", { custom_id: q.buttons[1].custom_id, message_id: "m", author_id: "1" });
    await h.eng.tick();
    assert.ok(h.leadLines().includes("[Desk] answer: two"));
    h.seam.rec = { state: "ready", since: h.clock.t };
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
    h.seam.panes.clear();
    h.row("button", "tap", { custom_id: q.buttons[0].custom_id, message_id: "m", author_id: "1" });
    await h.eng.tick();
    assert.equal(h.seam.calls.filter((c) => c[0] === "start").length, 2);
  } finally { h.done(); }
});

test("an occupied window claude keeps the ask queued; a lead-run spec's turn asks for a lead", async () => {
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
  const env = { ...process.env };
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
require("readline").createInterface({ input: process.stdin }).on("line", (l) => { if (l === "/exit") { fs.appendFileSync(${JSON.stringify(out)}, "exited\\n"); process.exit(0); } });
`, { mode: 0o755 });
  const old = process.env.TC_DESK_LEAD_CMD;
  process.env.TC_DESK_LEAD_CMD = standIn;
  const first = tmux("new-session", "-d", "-s", "demo", "-n", "main", "sleep 600");
  assert.equal(first.status, 0, first.stderr);
  const seam = leadTmux.create({ session: "demo", tmuxArgs, repo: dir, project: "demo" });
  const windows = () => tmux("list-windows", "-t", "=demo:", "-F", "#{window_name}").stdout.trim().split("\n");
  return { dir, e, tmux, seam, out, windows, done() {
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

test("real tmux: a window claude at its shell gets the launch line typed in, and /exit closes the lead, not the window", async () => {
  const s = scratch();
  try {
    assert.equal(s.tmux("new-window", "-d", "-t", "=demo:", "-n", "claude", "env ZDOTDIR=/var/empty zsh -f").status, 0);
    await waitFor(() => !s.seam.occupied().busy, "the shell prompt");
    const h = s.seam.start({ id: "L2", brief: "/tmp/b r'ief.md" });
    assert.equal(h.how, "typed");
    await waitFor(() => read(s.out).endsWith("\n"), "the stand-in's line");
    assert.equal(read(s.out), `0|L2|demo|${s.e.engineDir}|${s.e.state}|${h.pane}|Read /tmp/b r'ief.md and follow it.\n`);
    await waitFor(() => s.seam.occupied().busy, "the lead in the foreground");
    s.seam.close(h);
    await waitFor(() => read(s.out).endsWith("exited\n"), "/exit");
    await waitFor(() => !s.seam.occupied().busy, "back at the shell");
    assert.deepEqual(s.windows(), ["main", "claude"]);
  } finally { s.done(); }
});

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
