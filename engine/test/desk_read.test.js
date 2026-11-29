"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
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
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "edread-"));
  const clock = { t: 1000 };
  const calls = [];
  const model = { call(input) { calls.push(input); const r = replies.shift(); return typeof r === "string" ? { text: r, tokens: { input: 900, output: 40 } } : r; } };
  const eng = core.start({ project: "demo", repo, backend: fake.createBackend({ now: () => clock.t }), now: () => clock.t, tmuxCtl: "/bin/true",
    tickMs: 0, sleep: async () => {}, notify: () => {}, desk: true, deskModel: model, deskLead: { occupied: () => ({ busy: true }) } });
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

test("the real call runs claude -p with no tools and reads its JSON result; too many output tokens is an error", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edcl-"));
  try {
    const bin = path.join(dir, "claude");
    fs.writeFileSync(bin, `#!/bin/sh\necho "$@" > "${dir}/argv"\ncat > "${dir}/in"\ncat "${dir}/reply"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(dir, "reply"), JSON.stringify({ is_error: false, result: '{"action":"status","args":{},"reply":""}', usage: { input_tokens: 10, output_tokens: 7 } }));
    const m = read.realModel({ model: "haiku", bin });
    assert.deepEqual(m.call("PROMPT"), { text: '{"action":"status","args":{},"reply":""}', tokens: { input: 10, output: 7 } });
    assert.equal(fs.readFileSync(path.join(dir, "in"), "utf8"), "PROMPT");
    assert.match(fs.readFileSync(path.join(dir, "argv"), "utf8"), /^-p --model haiku --effort low --restricted --tools {2}--permission-mode dontAsk --strict-mcp-config --disable-slash-commands --no-session-persistence --output-format json$/m);
    fs.writeFileSync(path.join(dir, "reply"), JSON.stringify({ is_error: false, result: "x", usage: { output_tokens: 1001 } }));
    assert.deepEqual(m.call("P"), { error: "output tokens over limit" });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
