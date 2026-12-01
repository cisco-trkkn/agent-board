"use strict";
// The model's reading runs only with on-demand leads on (TC_DESK_LEADS=1).
process.env.TC_DESK_LEADS = "1";
const test = require("node:test");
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
const read = require("../lib/desk/read");

const A = "docs/superpowers/specs/2026-01-01-alpha-design.md";

// replies: the texts the fake model returns, in order ({error} for a failed call). calls: the prompts it got.
function mk(replies) {
  const env = tmpEnv();
  homeChannel("demo");
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "edread-"));
  const clock = { t: 1000 };
  const calls = [];
  const model = { call(input) { calls.push(input); const r = replies.shift(); return typeof r === "string" ? { text: r, tokens: { input: 900, output: 40 } } : r; } };
  const eng = core.start({ project: "demo", repo, backend: fake.createBackend({ now: () => clock.t }), now: () => clock.t, tmuxCtl: "/bin/true",
    tickMs: 0, sleep: async () => {}, notify: () => {}, desk: true, deskModel: model,
    deskLead: { occupied: () => ({ busy: true }), alive: () => true, status: () => null } }); // a seeded running ask has a silent, live window
  const db = eng.db;
  dbm.tx(db, () => { const row = { key: "paused", value: "1", updated_at: 0 }; dbm.put(db, "desk_state", row); dbm.event(db, { kind: "test_seed", rows: [{ table: "desk_state", row }] }); });
  const spec = { id: A, position: 0, runner: "lead", state: "queued", integration: "keep", push: 0, created_at: 1, updated_at: 1 };
  dbm.tx(db, () => { dbm.put(db, "specs", spec); dbm.event(db, { kind: "test_seed", rows: [{ table: "specs", row: spec }] }); });
  const say = (text) => inbox.insert(db, { source: "user", source_id: "123456", kind: "message", payload: { text, message_id: "777", author_id: "1" } }, clock.t);
  const cards = () => fs.readFileSync(paths.feedPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.kind === "card").map((l) => l.card);
  const reading = () => JSON.parse(db.prepare("SELECT detail FROM events WHERE kind='desk' AND json_extract(detail,'$.step')='reading'").get().detail);
  return { eng, db, clock, say, cards, calls, reading, done() { eng.stop(); env.restore(); fs.rmSync(repo, { recursive: true, force: true }); } };
}

test("a free-form question is read once and answered with the model's reply; the event records the tokens", async () => {
  const h = mk([JSON.stringify({ action: "say", args: { specs: [A] }, reply: "alpha is queued; nothing runs" })]);
  try {
    h.say("anything running?");
    await h.eng.tick();
    assert.equal(h.calls.length, 1);
    assert.ok(h.calls[0].length <= read.PROMPT_MAX);
    assert.match(h.calls[0], /Message:\nanything running\?$/);
    assert.doesNotMatch(h.calls[0], /replies to the question card/);
    assert.match(h.calls[0], /"id":"docs\/superpowers\/specs\/2026-01-01-alpha-design\.md"/);
    assert.equal(h.cards().at(-1).text, "alpha is queued; nothing runs");
    assert.deepEqual(h.reading().tokens, [{ input: 900, output: 40 }]);
    assert.equal(h.db.prepare("SELECT state FROM desk_reads").get().state, "done");
  } finally { h.done(); }
});

test("a change the model names gets a Confirm card, not a run", async () => {
  const h = mk(["```json\n" + JSON.stringify({ action: "skip", args: { spec: "alpha" }, reply: "" }) + "\n```"]);
  try {
    h.say("drop the alpha one please");
    await h.eng.tick();
    assert.equal(h.cards().at(-1).type, "confirm");
    assert.equal(h.db.prepare("SELECT state FROM specs WHERE id=?").get(A).state, "queued");
  } finally { h.done(); }
});

// mutation: make the loop call the model once -> the second reply is never asked for and this test fails
test("an invalid reply is retried once; two invalid replies become lead <the message>", async () => {
  const h = mk(["not json", JSON.stringify({ action: "rm", args: {}, reply: "" })]);
  try {
    h.say("design me a policy engine");
    await h.eng.tick();
    assert.equal(h.calls.length, 2);
    const c = h.cards().at(-1);
    assert.equal(c.type, "confirm");
    assert.equal(c.text, "Confirm: start an on-demand lead: design me a policy engine");
  } finally { h.done(); }
});

test("a failed model call replies couldn't read that and is not retried", async () => {
  const h = mk([{ error: "output tokens over limit" }]);
  try {
    h.say("hmm?");
    await h.eng.tick();
    assert.equal(h.calls.length, 1);
    assert.equal(h.cards().at(-1).text, read.COULD_NOT);
    assert.equal(h.reading().error, "output tokens over limit");
    assert.deepEqual(h.reading().tokens, []);
    assert.equal(h.db.prepare("SELECT tries FROM desk_reads").get().tries, 1);
  } finally { h.done(); }
});

test("an over-limit call records its tokens and counts as a try", async () => {
  const h = mk(["not json", { error: "output tokens over limit", tokens: { input: 3000, output: 4500 } }]);
  try {
    h.say("hmm?");
    await h.eng.tick();
    assert.deepEqual(h.reading().tokens, [{ input: 900, output: 40 }, { input: 3000, output: 4500 }]);
    assert.equal(h.db.prepare("SELECT tries FROM desk_reads").get().tries, 2);
    assert.equal(h.cards().at(-1).text, read.COULD_NOT);
  } finally { h.done(); }
});

// A parked alpha with its question card posted; `ask` opens a new wait. -> {first: the card the user replies to}
async function parked(h) {
  const ask = () => inbox.openWait(h.db, { spec: A, step: "core:step:k1", question: "tests red before the merge", kind: "cannot_tell",
    recommendation: { option: "approve", why: "w", confidence: "low" } }, h.clock.t);
  const spec = { ...h.db.prepare("SELECT * FROM specs WHERE id=?").get(A), state: "awaiting_you" };
  dbm.tx(h.db, () => { dbm.put(h.db, "specs", spec); dbm.event(h.db, { kind: "test_seed", rows: [{ table: "specs", row: spec }] }); });
  const wait = ask();
  await h.eng.tick();
  const first = h.cards().find((c) => c.type === "question");
  const reply = (text) => inbox.insert(h.db, { source: "user", source_id: `r${h.clock.t}`, kind: "message",
    payload: { text, message_id: "778", author_id: "1", reply_card: first.id } }, h.clock.t);
  return { ask, wait, first, reply };
}
const yes = JSON.stringify({ action: "answer", args: { spec: "alpha", option: "approve" }, reply: "" });

// mutation: drop the stale-card check in pending -> a Confirm card for the newer wait is posted and this test fails
test("a non-exact reply to a question card whose wait is gone says state changed and changes nothing", async () => {
  for (const newer of [true, false]) { // a newer wait of the same spec is open, or none is
    const h = mk([yes, yes]);
    try {
      const p = await parked(h);
      h.clock.t += 5;
      inbox.answerWait(h.db, A, "deny", "from the terminal", h.clock.t);
      const next = newer ? p.ask() : null;
      p.reply("yes, approve");
      const before = h.cards().length;
      await h.eng.tick();
      const out = h.cards().slice(before);
      assert.deepEqual(out.filter((c) => c.type !== "question").map((c) => [c.type, c.text]), [["reply", "state changed; ask again"]], `newer=${newer}`);
      assert.equal(h.calls.length, 1);
      assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE kind='signal'").get().n, 0);
      assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM waits WHERE answered_at IS NULL").get().n, newer ? 1 : 0);
      if (next) assert.equal(inbox.openWaitFor(h.db, A).id, next.id);
      assert.equal(h.db.prepare("SELECT state FROM desk_reads").get().state, "done");
      assert.equal(h.reading().error, "state changed");
    } finally { h.done(); }
  }
});

test("a non-exact reply to the current question card gets a Confirm card for its answer", async () => {
  const h = mk([yes]);
  try {
    const p = await parked(h);
    p.reply("approve.");
    await h.eng.tick();
    const c = h.cards().at(-1);
    assert.deepEqual([c.type, c.text], ["confirm", "Confirm: answer alpha: approve"]);
    assert.equal(inbox.openWaitFor(h.db, A).id, p.wait.id);
  } finally { h.done(); }
});

test("the prompt names the spec and question of the card the message replies to", async () => {
  const h = mk([yes]);
  try {
    const p = await parked(h);
    p.reply("approve.");
    await h.eng.tick();
    assert.ok(h.calls[0].includes(`\nThe message replies to the question card of spec ${A}, which asked: tests red before the merge\nMessage:\napprove.`), h.calls[0]);
    assert.ok(h.calls[0].endsWith("Message:\napprove."));
  } finally { h.done(); }
});

const B = "docs/superpowers/specs/2026-01-02-beta-design.md";
// mutation: compare the named spec with the card's -> a Confirm card for beta is posted and this test fails
test("a reply to a stale card read as another spec's answer says state changed too", async () => {
  const h = mk([JSON.stringify({ action: "answer", args: { spec: "beta", option: "approve" }, reply: "" })]);
  try {
    const p = await parked(h);
    h.clock.t += 5;
    inbox.answerWait(h.db, A, "deny", "from the terminal", h.clock.t);
    const beta = { ...h.db.prepare("SELECT * FROM specs WHERE id=?").get(A), id: B, position: 1 };
    dbm.tx(h.db, () => { dbm.put(h.db, "specs", beta); dbm.event(h.db, { kind: "test_seed", rows: [{ table: "specs", row: beta }] }); });
    const other = inbox.openWait(h.db, { spec: B, step: "core:step:k2", question: "force the migration now?", kind: "cannot_tell",
      recommendation: { option: "deny", why: "w", confidence: "low" } }, h.clock.t);
    p.reply("yes, approve");
    const before = h.cards().length;
    await h.eng.tick();
    assert.deepEqual(h.cards().slice(before).filter((c) => c.type !== "question").map((c) => [c.type, c.text]), [["reply", "state changed; ask again"]]);
    assert.equal(inbox.openWaitFor(h.db, B).id, other.id);
    assert.equal(h.calls.length, 1);
  } finally { h.done(); }
});

// A running on-demand lead with its open question (wait spec lead:L1), asked through its own inbox row
async function leadAsks(h) {
  const row = { id: "L1", ask: "pick a format", spec: null, reading: null, state: "running", window: null, pane: null, how: null, brief: null,
    note: null, reason: null, created_at: 1, started_at: 1, note_asked_at: null, ended_at: null };
  dbm.tx(h.db, () => { dbm.put(h.db, "lead_asks", row); dbm.event(h.db, { kind: "test_seed", rows: [{ table: "lead_asks", row }] }); });
  inbox.insert(h.db, { source: "lead", source_id: "l1", kind: "ask", payload: { question: "parquet or csv?", options: ["parquet", "csv"] } }, h.clock.t);
  await h.eng.tick();
  const w = inbox.openWaitFor(h.db, "lead:L1");
  assert.ok(w, "the lead's wait is open");
  return w;
}

test("free text answers the on-demand lead's open question through a Confirm card", async () => {
  const h = mk([JSON.stringify({ action: "answer", args: { spec: "lead:L1", option: "parquet" }, reply: "" })]);
  try {
    const w = await leadAsks(h);
    h.say("go with parquet please");
    await h.eng.tick();
    assert.equal(h.calls.length, 1);
    const c = h.cards().at(-1);
    assert.equal(c.text, "Confirm: answer on-demand lead: parquet");
    inbox.insert(h.db, { source: "button", source_id: "b1", kind: "tap", payload: { custom_id: c.buttons[0].custom_id, message_id: "m", author_id: "1" } }, h.clock.t);
    await h.eng.tick();
    assert.equal(h.db.prepare("SELECT answer FROM waits WHERE id=?").get(w.id).answer, "parquet");
  } finally { h.done(); }
});

test("a question about the on-demand lead's open question is answered, citing its wait", async () => {
  const h = mk([JSON.stringify({ action: "say", args: { specs: ["lead:L1"] }, reply: "the lead asks: parquet or csv?" })]);
  try {
    await leadAsks(h);
    h.say("what is the lead asking me?");
    await h.eng.tick();
    assert.equal(h.calls.length, 1);
    assert.equal(h.cards().at(-1).text, "the lead asks: parquet or csv?");
  } finally { h.done(); }
});

// a control: only answer and say take a lead: id
test("skip does not take a lead wait for a spec", async () => {
  const bad = JSON.stringify({ action: "skip", args: { spec: "lead:L1" }, reply: "" });
  const h = mk([bad, bad]);
  try {
    await leadAsks(h);
    h.say("drop the lead thing");
    await h.eng.tick();
    assert.equal(h.calls.length, 2);
    assert.equal(h.cards().at(-1).text, "Confirm: start an on-demand lead: drop the lead thing");
  } finally { h.done(); }
});

const put = (h, table, row) => dbm.tx(h.db, () => { dbm.put(h.db, table, row); dbm.event(h.db, { kind: "test_seed", rows: [{ table, row }] }); });
const specRow = (id, position, state, extra = {}) => ({ id, position, runner: "lead", state, integration: "keep", push: 0, outcome: null, created_at: position, updated_at: position, ...extra });
const nn = (n) => String(n).padStart(2, "0");

test("the summary keeps every spec not done, then the newest done ones, with the waits and the lead first", () => {
  const h = mk([]);
  try {
    for (let n = 1; n <= 45; n++) put(h, "specs", specRow(`docs/superpowers/specs/done-${nn(n)}.md`, n, "done", { outcome: "merged" }));
    put(h, "specs", specRow("docs/superpowers/specs/now.md", 99, "running"));
    put(h, "specs", specRow("docs/superpowers/specs/later.md", 100, "queued"));
    const s = JSON.parse(read.summary(h.db));
    assert.deepEqual(Object.keys(s), ["paused", "waiting", "lead", "specs"]);
    assert.equal(s.specs.length, 40);
    assert.deepEqual(s.specs.slice(0, 4).map((x) => path.basename(x.id)), [path.basename(A), "now.md", "later.md", "done-45.md"]);
    assert.equal(path.basename(s.specs.at(-1).id), "done-09.md"); // 3 not done + the 37 newest done
  } finally { h.done(); }
});

test("a summary over the limit drops whole entries and stays JSON", () => {
  const h = mk([]);
  try {
    const long = (n) => `docs/superpowers/specs/2026-01-01-a-rather-long-spec-name-number-${nn(n)}-design.md`;
    for (let n = 1; n <= 45; n++) put(h, "specs", specRow(long(n), n, n > 40 ? "queued" : "done", { outcome: "o".repeat(200) }));
    for (let n = 41; n <= 43; n++) put(h, "waits", { id: `w${n}`, spec: long(n), step: "core:step:k", question: "q".repeat(400), options: "approve|deny|fail", asked_at: n, kind: "cannot_tell", recommendation: '{"option":"approve","why":"w","confidence":"low"}' });
    put(h, "lead_asks", { id: "L1", ask: "a".repeat(2000), spec: null, state: "running", created_at: 1 });
    const text = read.summary(h.db);
    assert.ok(text.length <= 10000, String(text.length));
    const s = JSON.parse(text);
    assert.equal(s.waiting.length, 3);
    assert.equal(s.lead.state, "running");
    assert.ok(s.specs.length > 10 && s.specs.length < 40, String(s.specs.length));
    assert.deepEqual(s.specs.slice(0, 6).map((x) => x.state), ["queued", "queued", "queued", "queued", "queued", "queued"]); // A and the five queued
    // questions that grow when escaped: still JSON, still under the limit
    for (let n = 1; n <= 10; n++) put(h, "waits", { id: `x${n}`, spec: long(n), step: "core:step:k", question: "\u0001".repeat(400), options: "approve|deny|fail", asked_at: 100 + n, kind: "cannot_tell", recommendation: '{"option":"approve","why":"w","confidence":"low"}' });
    const worst = read.summary(h.db);
    assert.ok(worst.length <= 10000, String(worst.length));
    assert.equal(JSON.parse(worst).lead.state, "running");
  } finally { h.done(); }
});

test("the real call runs claude -p with no tools and reads its JSON result; too many output tokens is an error", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edcl-"));
  try {
    const bin = path.join(dir, "claude");
    fs.writeFileSync(bin, `#!/bin/sh\necho "$@" > "${dir}/argv"\npwd -P > "${dir}/cwd"\ncat > "${dir}/in"\ncat "${dir}/reply"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(dir, "reply"), JSON.stringify({ is_error: false, result: '{"action":"status","args":{},"reply":""}',
      usage: { input_tokens: 10, cache_creation_input_tokens: 2000, cache_read_input_tokens: 600, output_tokens: 7 } }));
    const m = read.realModel({ model: "haiku", bin });
    assert.deepEqual(m.call("PROMPT"), { text: '{"action":"status","args":{},"reply":""}', tokens: { input: 2610, output: 7 } });
    assert.equal(fs.readFileSync(path.join(dir, "cwd"), "utf8").trim(), fs.realpathSync(os.tmpdir())); // no repo's git context
    assert.equal(fs.readFileSync(path.join(dir, "in"), "utf8"), "PROMPT");
    assert.match(fs.readFileSync(path.join(dir, "argv"), "utf8"), /^-p --model haiku --effort low --restricted --tools {2}--permission-mode dontAsk --strict-mcp-config --disable-slash-commands --no-session-persistence --output-format json$/m);
    fs.writeFileSync(path.join(dir, "reply"), JSON.stringify({ is_error: false, result: "x", usage: { output_tokens: 1001 } }));
    assert.deepEqual(m.call("P"), { error: "output tokens over limit", tokens: { input: 0, output: 1001 } });
    // the limit counts the output without its thinking; all output has a ceiling of 4000
    for (const [output, thinking, ok] of [[1000, undefined, true], [1001, 0, false], [1600, 700, true], [1700, 700, true], [1701, 700, false],
      [4000, 3100, true], [4001, 3900, false]]) {
      const usage = { input_tokens: 5, output_tokens: output, ...(thinking === undefined ? {} : { output_tokens_details: { thinking_tokens: thinking } }) };
      fs.writeFileSync(path.join(dir, "reply"), JSON.stringify({ is_error: false, result: "x", usage }));
      const want = { tokens: { input: 5, output } };
      assert.deepEqual(m.call("P"), ok ? { text: "x", ...want } : { error: "output tokens over limit", ...want }, `${output}/${thinking}`);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// mutation: give wire a fixed model name -> this test fails
test("with no deskModel, wire calls the routing file's mechanical model, haiku when it names none", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edwr-"));
  const old = process.env.TC_DESK_CLAUDE;
  try {
    const bin = path.join(dir, "claude");
    fs.writeFileSync(bin, `#!/bin/sh\necho "$@" > "${dir}/argv"\ncat > /dev/null\n`, { mode: 0o755 });
    process.env.TC_DESK_CLAUDE = bin;
    for (const [routing, name] of [[{ mechanical: "model-x" }, "model-x"], [{}, "haiku"], [undefined, "haiku"]]) {
      const dctx = { routing };
      read.wire(dctx);
      dctx.model.call("P");
      assert.match(fs.readFileSync(path.join(dir, "argv"), "utf8"), new RegExp(`^-p --model ${name} `));
      assert.equal(dctx.readPending, read.pending);
    }
    const own = { call() {} };
    const dctx = { model: own, routing: { mechanical: "model-x" } };
    read.wire(dctx);
    assert.equal(dctx.model, own);
  } finally {
    if (old === undefined) delete process.env.TC_DESK_CLAUDE; else process.env.TC_DESK_CLAUDE = old;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
