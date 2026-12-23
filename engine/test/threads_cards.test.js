"use strict";
// S3 b threads, Task 19: cards, their edits and the burst ping carry the idea thread of their spec or question.
// A scratch database and outbox (TC_STATE); nothing is sent.
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv, homeChannel, scratchTmux, gitRepo } = require("./engine_helpers");
const claude = require("../lib/engine/backend/claude_tmux");
const dbm = require("../lib/engine/db");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const store = require("../lib/questions/store");
const questions = require("../lib/desk/questions");
const desk = require("../lib/desk");
const cli = require("../lib/questions/cli");

const KEY = "idea:faster-board";
const A = "docs/superpowers/specs/2026-01-01-alpha-design.md"; // the thread's spec
const B = "docs/superpowers/specs/2026-01-02-beta-design.md"; // no thread
const PERM = { source: "permission", subject: "demo · w1", key: "p12-abc", question: "Do you want to proceed?", options: ["allow", "deny"] };

// known: the keys the bridge's idea-threads.json holds
function mk({ known = [KEY] } = {}) {
  const e = tmpEnv();
  homeChannel("p");
  fs.writeFileSync(path.join(e.state, "discord", "p", "idea-threads.json"), JSON.stringify(Object.fromEntries(known.map((k, i) => [`t${i + 1}`, k]))));
  const db = dbm.open("p");
  const clock = { t: 1000 };
  let inTx = false;
  const atomic = (fn) => (inTx ? fn() : dbm.tx(db, () => { inTx = true; try { return fn(); } finally { inTx = false; } }));
  const emit = (kind, { rows = [], ...extra } = {}) => atomic(() => {
    for (const [table, row] of rows) dbm.put(db, table, row);
    dbm.event(db, { ...extra, kind, rows: rows.map(([table, row]) => ({ table, row })), ts: clock.t });
  });
  const dctx = desk.context({ db, now: () => clock.t, emit, atomic, project: "p", effects: [], engineRunning: true, config: {} });
  const spec = (id, thread) => emit("test_seed", { rows: [["specs", { id, state: "running", thread, position: 1, created_at: 1 }]] });
  spec(A, KEY); spec(B, null);
  const wait = (id, s, o = {}) => emit("test_seed", { rows: [["waits", { id, spec: s, step: "core:park:1", kind: "needs_you", question: "tests red",
    options: "approve|deny|fail", recommendation: JSON.stringify({ option: "approve", why: "w", confidence: "low" }), asked_at: clock.t, answered_at: null, answer: null, note: null, ...o }]] });
  const cards = () => db.prepare("SELECT detail FROM events WHERE kind='desk' ORDER BY seq").all().map((x) => JSON.parse(x.detail).card).filter(Boolean);
  const posts = () => { const dir = path.join(e.state, "discord", "p", "outbox"); let n = []; try { n = fs.readdirSync(dir); } catch (_) { /* none */ }
    return n.filter((x) => x.endsWith(".json")).map((x) => JSON.parse(fs.readFileSync(path.join(dir, x), "utf8"))).filter((o) => o.op === "post"); };
  let n = 0;
  const tap = (custom_id) => desk.handle(dctx, { id: ++n, source: "button", kind: "tap", payload: JSON.stringify({ custom_id, author_id: "1", message_id: "m" }) });
  const say = (text, reply_card = null) => desk.handle(dctx, { id: ++n, source: "user", kind: "message", payload: JSON.stringify({ text, reply_card, message_id: "9", author_id: "1" }) });
  return { e, db, clock, dctx, emit, spec, wait, cards, posts, tap, say, done() { db.close(); e.restore(); } };
}

test("a wait card of a thread's spec carries its key; another spec's card carries none", async () => {
  const h = mk();
  try {
    h.wait("w1", A); h.wait("w2", B);
    await desk.afterDrain(h.dctx, {});
    const [a, b] = h.cards();
    assert.equal(a.thread_key, KEY);
    assert.equal("thread_key" in b, false);
  } finally { h.done(); }
});

test("a table question's card and its closing edit carry the question's thread, or its spec's", () => {
  const h = mk();
  try {
    store.create(h.db, { ...PERM, thread: KEY }, 1000);
    store.create(h.db, { ...PERM, key: "p13", spec: A }, 1000);
    store.create(h.db, { ...PERM, key: "p14" }, 1000);
    questions.tick(h.dctx);
    assert.deepEqual(h.cards().map((c) => c.thread_key), [KEY, KEY, undefined]);
    h.tap("ab:desk:q1:opt:0");
    questions.tick(h.dctx);
    const [reply, closed] = h.cards().slice(3);
    assert.match(reply.text, /answered q1/);
    assert.equal(reply.thread_key, KEY);
    assert.equal(closed.edit, true);
    assert.equal(closed.thread_key, KEY);
  } finally { h.done(); }
});

test("the reply to a tap on the pinned board follows the card's spec into its thread", async () => {
  const h = mk();
  try {
    h.wait("w1", A);
    await desk.afterDrain(h.dctx, {});
    const [card] = h.cards();
    h.tap(`ab:desk:${card.id}:opt:0`);
    const reply = h.cards().at(-1);
    assert.equal(reply.thread_key, KEY);
    h.tap(`ab:desk:${card.id}:opt:0`); // stale
    assert.equal(h.cards().at(-1).thread_key, KEY);
  } finally { h.done(); }
});

test("an option word typed at home as a reply to a thread spec's card answers into the thread", async () => {
  const h = mk();
  try {
    h.wait("w1", A);
    await desk.afterDrain(h.dctx, {});
    h.say("approve", h.cards()[0].id);
    assert.equal(h.cards().at(-1).thread_key, KEY);
    h.say("approve", h.cards()[0].id);
    assert.equal(h.cards().at(-1).thread_key, KEY);
  } finally { h.done(); }
});

test("the burst ping is one post per thread and one for the home rows; a thread's does not name the pinned board", () => {
  const h = mk({ known: [KEY, "idea:other"] });
  try {
    store.create(h.db, { ...PERM, key: "1", thread: KEY }, 1000);
    store.create(h.db, { ...PERM, key: "2", spec: A }, 1000);
    store.create(h.db, { ...PERM, key: "3", thread: "idea:other" }, 1000);
    store.create(h.db, { ...PERM, key: "4" }, 1000);
    store.create(h.db, { ...PERM, key: "5", thread: "idea:gone" }, 1000); // not in idea-threads.json: home
    h.clock.t = 2000;
    questions.ping(h.dctx);
    const by = Object.fromEntries(h.posts().map((p) => [p.thread_key || "home", p]));
    assert.equal(h.posts().length, 3);
    assert.match(by[KEY].text, /^2 new questions$/);
    assert.match(by["idea:other"].text, /^new question: /);
    assert.doesNotMatch(by["idea:other"].text, /Needs you/);
    assert.equal(by.home.text, "2 new questions (see Needs you, pinned)");
    for (const p of h.posts()) { assert.equal(p.mention_user, true); assert.equal(p.tier, "decision"); }
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM questions WHERE pinged_at IS NULL").get().n, 0);
  } finally { h.done(); }
});

test("`engine question open --thread` stores questions.thread and refuses a bad key", async () => {
  const h = mk();
  const out = []; const err = [];
  const io = { out: (l) => out.push(l), err: (l) => err.push(l) };
  const hooks = { resolveProject: () => "p", now: () => 1000 };
  const args = (key, thread) => ["open", "ok?", "--source", "permission", "--subject", "s", "--key", key, "--option", "allow", "--option", "deny", "--thread", thread];
  try {
    assert.equal(await cli.main(args("k1", KEY), io, hooks), 0);
    assert.equal(h.db.prepare("SELECT thread FROM questions WHERE key='k1'").get().thread, KEY);
    assert.equal(await cli.main(args("k2", "nope"), io, hooks), 2);
    assert.match(err.join(""), /idea:<slug>/);
  } finally { h.done(); }
});

// The real `tmux-ctl agent --thread` on a scratch tmux server, through the real backend: the job's window is named for
// its thread, so board/discord_dialogs.py finds it. TC_ENGINE=0 skips the pane row; TC_AGENT_CMD stands in for claude.
test("a keyed job's window gets @tc_thread, another job's none", { timeout: 60000 }, async (t) => {
  const env = tmpEnv(); t.after(() => env.restore());
  const tm = scratchTmux(); t.after(() => tm.kill());
  const repo = gitRepo(); t.after(() => repo.cleanup());
  const home = path.join(env.root, "home"); fs.mkdirSync(home);
  const made = tm.run(["new-session", "-d", "-s", "s", "-c", repo.dir]);
  assert.equal(made.status, 0, made.stderr);
  const sock = tm.run(["display", "-p", "#{socket_path}"]).stdout.trim();
  const backend = claude.createBackend({ session: "s", tmuxCtl: path.resolve(__dirname, "../../bin/tmux-ctl"), statusDir: path.join(env.root, "status"),
    tmuxArgs: ["-S", sock, "-f", "/dev/null"], project: "s", env: { HOME: home, TC_ENGINE: "0", TC_AGENT_CMD: "sleep 30", TMUX: "" } });
  const brief = path.join(env.root, "brief.md"); fs.writeFileSync(brief, "do the task\n");
  const job = (n, o) => ({ id: `alpha:implement${n}:1`, window: `alpha·implement${n}`, kind: "implement", task: n, model: "sonnet", effort: "low",
    brief, report: path.join(env.root, `r${n}.md`), worktree: repo.dir, ...o });
  const threadAt = (h) => tm.run(["display", "-p", "-t", h.pane, "#{@tc_thread}"]).stdout.trim();
  assert.equal(threadAt(await backend.start(job(1, { thread: KEY }))), KEY);
  assert.equal(threadAt(await backend.start(job(2))), "");
});

// The line in core.js that hands the spec's thread to the backend: the real core dispatches to the fake backend.
test("the engine's job of a thread's spec carries the key, another spec's job no thread field", async (t) => {
  for (const [thread, want] of [[KEY, KEY], [null, undefined]]) {
    const e = tmpEnv();
    const repo = gitRepo();
    t.after(() => repo.cleanup());
    const PLAN = "docs/superpowers/plans/2026-01-01-alpha.md";
    const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(repo.dir, rel)), { recursive: true }); fs.writeFileSync(path.join(repo.dir, rel), text); };
    put(".gitignore", ".superpowers/\n");
    put(A, "# Alpha\n");
    put(`${PLAN}.tasks.json`, JSON.stringify({ tasks: [{ subject: "T1",
      description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\`` }] }));
    repo.git("add", "-A");
    repo.git("commit", "-q", "-m", "fixture");
    const wt = path.join(e.root, "wt");
    repo.git("worktree", "add", "-q", "-b", "spec-a", wt);
    const ctl = path.join(e.root, "tmux-ctl");
    fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\n", { mode: 0o755 });
    const clock = { t: 1000 };
    const backend = fake.createBackend({ now: () => clock.t });
    const eng = core.start({ project: "p", repo: repo.dir, backend, now: () => clock.t, tmuxCtl: ctl, desk: false,
      integrate: async () => ({ outcome: "kept" }), revert: async () => {}, finalize: async () => {}, tell: () => {}, notify: () => {},
      transcriptRoot: path.join(e.root, "transcripts"), sleep: async () => { clock.t += 5; } });
    t.after(() => eng.stop && eng.stop());
    eng.addSpec({ id: A, plan: PLAN, worktree: wt, branch: "spec-a", integration: "keep", push: 0, batch: "b1", thread });
    const started = () => backend.calls.find((c) => c.method === "start");
    for (let i = 0; i < 40 && !started(); i++) { clock.t += 5; await eng.tick(); }
    assert.ok(started(), "no job was dispatched");
    assert.equal(started().job.thread, want);
    assert.equal("thread" in started().job, want !== undefined);
  }
});
