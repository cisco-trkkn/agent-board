"use strict";
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const cli = require("../lib/engine/cli");
const dbm = require("../lib/engine/db");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const rebuild = require("../lib/engine/rebuild");
const store = require("../lib/questions/store");
const outbox = require("../lib/questions/outbox");

const clock = { t: 1000 };
const tick = (running = () => false) => require("../lib/questions/tick").run("p", { now: () => clock.t, running });
const withDb = (fn) => { const d = dbm.open("p"); try { return fn(d); } finally { d.close(); } };
const ask = (q) => withDb((d) => store.create(d, q, clock.t));
const PERM = { source: "permission", subject: "demo · w1", key: "p12-abc", question: "Do you want to proceed?", options: ["allow", "deny"] };
const LEAD = { source: "lead", subject: "lead", question: "Ship it?", options: ["yes", "no"] };
let n = 0;
const tap = (custom_id) => withDb((d) => {
  const source_id = String(900000 + ++n);
  inbox.insert(d, { source: "button", source_id, kind: "tap", payload: { custom_id, message_id: "m", author_id: "77" } }, clock.t);
  return source_id;
});
const stateOf = (sourceId) => withDb((d) => d.prepare("SELECT state FROM inbox WHERE source='button' AND source_id=?").get(sourceId).state);
const jsonl = (file) => { try { return fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch (_) { return []; } };
const outboxOps = () => {
  let names = [];
  try { names = fs.readdirSync(outbox.dirOf("p")); } catch (_) { return []; }
  return names.sort().map((f) => JSON.parse(fs.readFileSync(path.join(outbox.dirOf("p"), f), "utf8")));
};

test("desk off, engine running and no database each say so and write nothing", async () => {
  const e = tmpEnv();
  try {
    assert.equal(await tick(), "desk off");
    assert.equal(fs.existsSync(e.engineDir), false);
    homeChannel("p");
    assert.equal(await tick(), "no questions");
    assert.equal(fs.existsSync(paths.dbPath("p")), false);
    ask(PERM);
    const events = () => withDb((d) => d.prepare("SELECT COUNT(*) AS n FROM events").get().n);
    const before = events();
    assert.equal(await tick(() => true), "engine running");
    assert.equal(events(), before);
    assert.equal(fs.existsSync(outbox.dirOf("p")), false);
    assert.equal(fs.existsSync(paths.feedPath("p")), false);
  } finally { e.restore(); }
});

test("the CLI reads the project's lock file: a live pid is a running engine", async () => {
  const e = tmpEnv();
  try {
    homeChannel("p");
    ask(PERM);
    fs.writeFileSync(paths.lockPath("p"), `${process.pid}\n`);
    const run = async () => {
      const out = []; const err = [];
      const rc = await cli.main(["question", "tick", "--project", "p"],
        { out: (s) => out.push(s), err: (s) => err.push(s), cwd: process.cwd(), stdin: () => "" });
      return { rc, out, err: err.join("") };
    };
    assert.deepEqual(await run(), { rc: 0, out: ["engine running"], err: "" });
    fs.rmSync(paths.lockPath("p"));
    assert.deepEqual(await run(), { rc: 0, out: ["ticked"], err: "" });
  } finally { e.restore(); }
});

// mutation: drop the `tap` filter in inbox.drain -> the c1 row is `dropped` or `done`, not `new`
test("a tick draws the card, the Needs you op and drains only q taps", async () => {
  const e = tmpEnv();
  try {
    homeChannel("p");
    ask(PERM);
    const other = tap("ab:desk:c1:opt:0");
    assert.equal(await tick(), "ticked");
    const card = jsonl(paths.feedPath("p")).find((l) => l.kind === "card").card;
    assert.equal(card.buttons[0].custom_id, "ab:desk:q1:opt:0");
    assert.ok(outboxOps().some((o) => o.op === "needs_you" && o.text.startsWith("Needs you (1)")), JSON.stringify(outboxOps()));
    const mine = tap("ab:desk:q1:opt:0");
    assert.equal(await tick(), "ticked");
    const row = withDb((d) => ({ ...store.get(d, 1) }));
    assert.deepEqual([row.answer, row.answered_by], ["allow", "<@77>"]);
    assert.equal(stateOf(mine), "done");
    assert.equal(stateOf(other), "new");
    assert.deepEqual(rebuild.check("p").diffs, []);
  } finally { e.restore(); }
});

test("a lead row's answer reaches the lead file, and old history is not replayed", async () => {
  const e = tmpEnv();
  try {
    homeChannel("p");
    withDb((d) => dbm.event(d, { spec: "docs/old.md", kind: "awaiting_you", ts: 1, question: "an old question" }));
    ask(LEAD);
    assert.equal(await tick(), "ticked");
    tap("ab:desk:q1:opt:1");
    assert.equal(await tick(), "ticked");
    assert.deepEqual(jsonl(path.join(e.engineDir, "p.lead.jsonl")).map((l) => l.text), ["[Desk] answer: q1: no"]);
    assert.deepEqual(rebuild.check("p").diffs, []);
  } finally { e.restore(); }
});
