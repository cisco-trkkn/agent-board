"use strict";
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const cli = require("../lib/engine/cli");
const dbm = require("../lib/engine/db");
const store = require("../lib/questions/store");

async function run(argv) {
  const out = []; const err = [];
  const rc = await cli.main(argv, { out: (s) => out.push(s), err: (s) => err.push(s), cwd: process.cwd(), stdin: () => "" });
  return { rc, out, err: err.join("") };
}
const OPEN = ["question", "open", "Do you want to proceed?", "--source", "permission", "--subject", "demo · w1", "--key", "p12-abc",
  "--option", "allow", "--option", "deny", "--evidence", "rm -rf build", "--ref", '{"pane":"%12"}', "--project", "p"];
const at = (argv, flag, v) => { const a = [...argv]; a[a.indexOf(flag) + 1] = v; return a; };
const row = (id) => { const d = dbm.open("p"); try { return { ...store.get(d, id) }; } finally { d.close(); } };
const dbFile = (e) => path.join(e.engineDir, "p.sqlite");

test("question open writes one row per live key and prints its id", async () => {
  const e = tmpEnv();
  try {
    assert.deepEqual(await run(OPEN), { rc: 0, out: ["q1"], err: "" });
    assert.deepEqual(await run(OPEN), { rc: 0, out: ["q1 existing"], err: "" });
    assert.deepEqual([row(1).source, row(1).options, row(1).ref, row(1).evidence], ["permission", "allow|deny", '{"pane":"%12"}', "rm -rf build"]);
  } finally { e.restore(); }
});

test("question open takes a memory row with its three options, and answered lists it", async () => {
  const e = tmpEnv();
  try {
    const argv = ["question", "open", "Which entry is right?", "--source", "memory", "--subject", "memory k3v7ab", "--key", "memory:p:k3v7ab",
      "--option", "a", "--option", "b", "--option", "both", "--project", "p"];
    assert.deepEqual(await run(argv), { rc: 0, out: ["q1"], err: "" });
    const d = dbm.open("p");
    try { store.save(d, "answered", store.answered(store.get(d, 1), "both", "<@77>", 200), 200); } finally { d.close(); }
    const a = await run(["question", "answered", "--project", "p"]);
    assert.deepEqual(a.out.map((l) => JSON.parse(l)).map((r) => [r.id, r.source, r.key, r.answer]), [["q1", "memory", "memory:p:k3v7ab", "both"]]);
  } finally { e.restore(); }
});

// mutation: accept --source hold in open -> the first case exits 0 and p.sqlite exists
test("question open refuses the engine's own sources and bad options, and writes nothing", async () => {
  const e = tmpEnv();
  try {
    const one = OPEN.filter((a, i) => !(a === "--option" && OPEN[i + 1] === "deny") && a !== "deny");
    for (const [argv, why] of [
      [at(OPEN, "--source", "hold"), /--source must be permission, merge, scout, prompt or memory/],
      [at(OPEN, "--source", "lead"), /--source must be permission, merge, scout, prompt or memory/],
      [at(OPEN, "--option", "one spec"), /options are 1-40 characters of A-Za-z0-9._-/],
      [one, /give 2 to 10 options/],
      [at(OPEN, "--option", "deny"), /options must differ/],
      [at(OPEN, "--ref", "[1]"), /--ref must be a JSON object/],
      [at(OPEN, "--ref", "{"), /--ref must be a JSON object/],
    ]) {
      const r = await run(argv);
      assert.equal(r.rc, 2, JSON.stringify(argv));
      assert.match(r.err, why, JSON.stringify(argv));
    }
    assert.equal(fs.existsSync(dbFile(e)), false);
  } finally { e.restore(); }
});

test("answered, applied, withdraw and list: the board's loop over its rows", async () => {
  const e = tmpEnv();
  try {
    await run(OPEN);
    const d = dbm.open("p");
    try { store.save(d, "answered", store.answered(store.get(d, 1), "allow", "<@77>", 200), 200); } finally { d.close(); }
    const a = await run(["question", "answered", "--project", "p"]);
    assert.equal(a.rc, 0);
    const got = a.out.map((l) => JSON.parse(l));
    for (const g of got) delete g.asked_at;
    assert.deepEqual(got, [{ id: "q1", source: "permission", subject: "demo · w1", spec: null, wait: null, key: "p12-abc",
      question: "Do you want to proceed?", options: ["allow", "deny"], answer: "allow", answered_by: "<@77>", ref: { pane: "%12" } }]);
    assert.deepEqual(await run(["question", "applied", "q1", "--result", "pressed Yes", "--project", "p"]), { rc: 0, out: ["applied q1"], err: "" });
    assert.deepEqual((await run(["question", "answered", "--project", "p"])).out, []);
    assert.deepEqual(await run(["question", "applied", "q1", "--result", "again", "--project", "p"]), { rc: 0, out: ["already applied q1"], err: "" });
    assert.deepEqual(await run(["question", "withdraw", "q1", "--reason", "late", "--project", "p"]), { rc: 0, out: ["nothing to withdraw"], err: "" });
    assert.deepEqual(await run(at(OPEN, "--key", "p13-def")), { rc: 0, out: ["q2"], err: "" });
    assert.equal((await run(["question", "list", "--project", "p"])).out.map((l) => JSON.parse(l).id).join(","), "q2");
    assert.deepEqual(await run(["question", "withdraw", "--key", "p13-def", "--reason", "answered at the terminal", "--project", "p"]),
      { rc: 0, out: ["withdrawn q2"], err: "" });
    assert.equal(row(2).withdrawn_reason, "answered at the terminal");
    assert.deepEqual((await run(["question", "list", "--project", "p"])).out, []);
    assert.deepEqual(await run(["question", "applied", "q2", "--result", "x", "--project", "p"]), { rc: 1, out: [], err: "engine: question: q2 is not answered\n" });
  } finally { e.restore(); }
});

// mutation: drop the engine-own check in withdraw -> exit 0 and the hold row is withdrawn
test("withdraw refuses a hold row; reads on a project with no database print nothing and make none", async () => {
  const e = tmpEnv();
  try {
    assert.deepEqual(await run(["question", "list", "--project", "p"]), { rc: 0, out: [], err: "" });
    assert.deepEqual(await run(["question", "answered", "--project", "p"]), { rc: 0, out: [], err: "" });
    assert.deepEqual(await run(["question", "withdraw", "q1", "--reason", "x", "--project", "p"]), { rc: 0, out: ["nothing to withdraw"], err: "" });
    assert.equal(fs.existsSync(dbFile(e)), false);
    const d = dbm.open("p");
    try {
      const w = store.build(d, { source: "hold", subject: "alpha", wait: "a@1", key: "wait:a@1", question: "push?", options: ["approve", "deny"] }, 1);
      dbm.tx(d, () => { dbm.put(d, "questions", w); dbm.event(d, { kind: "question", rows: [{ table: "questions", row: w }] }); });
    } finally { d.close(); }
    assert.deepEqual(await run(["question", "withdraw", "q1", "--reason", "x", "--project", "p"]),
      { rc: 1, out: [], err: "engine: question: q1 is the engine's own (hold)\n" });
    assert.equal(row(1).withdrawn_at, null);
    const bad = await run(["question", "withdraw", "q1", "--key", "k", "--reason", "x", "--project", "p"]);
    assert.equal(bad.rc, 2);
    assert.equal((await run(["question", "bogus", "--project", "p"])).rc, 2);
  } finally { e.restore(); }
});

test("ask without --lead writes a lead row of the question table when the desk is on", async () => {
  const e = tmpEnv();
  try {
    homeChannel("p");
    const r = await run(["ask", "ship S4 b now?", "--option", "yes", "--option", "later", "--recommend", "yes", "--why", "tests are green", "--project", "p"]);
    assert.deepEqual(r, { rc: 0, out: ["asked q1: the answer comes to this window as [Desk] answer: q1: <option>"], err: "" });
    assert.deepEqual([row(1).source, row(1).subject, row(1).options, row(1).evidence, row(1).key],
      ["lead", "lead", "yes|later", "I recommend yes: tests are green", null]);
    const again = await run(["ask", "and S4 c?", "--option", "yes", "--option", "no", "--project", "p"]);
    assert.deepEqual([again.rc, again.out[0].slice(0, 9)], [0, "asked q2:"]); // many open at once
    assert.equal(row(2).evidence, null);
  } finally { e.restore(); }
});

// mutation: drop the deskOn check in residentAsk -> exit 0 and p.sqlite exists
test("ask without --lead refuses when the desk is off, and writes no database", async () => {
  const e = tmpEnv();
  try {
    const r = await run(["ask", "q", "--option", "a", "--option", "b", "--project", "p"]);
    assert.deepEqual(r, { rc: 1, out: [], err: "engine: ask: the desk is off for p (no home channel, or TC_DESK=0): ask in the terminal\n" });
    assert.equal(fs.existsSync(dbFile(e)), false);
  } finally { e.restore(); }
});

// Regression: withdraw and applied read the row, check it and write it under one write lock. A write from another
// connection (the desk's card, pinged_at or a tap answer) cannot land between the read and the write and be overwritten.
test("applied cannot lose a write from another connection; the CLI holds the write lock across its read and write", async () => {
  const e = tmpEnv();
  try {
    await run(OPEN);
    const d = dbm.open("p");
    try { store.save(d, "answered", store.answered(store.get(d, 1), "allow", "<@77>", 200), 200); } finally { d.close(); }
    const realSaveIn = store.saveIn;
    let competing = null;
    store.saveIn = (db, what, r, now) => {
      const other = dbm.open("p");
      try {
        other.exec("PRAGMA busy_timeout=0");
        try { other.exec("UPDATE questions SET card='c1' WHERE id=1"); competing = "wrote"; } catch (err) { competing = String(err.message); }
      } finally { other.close(); }
      return realSaveIn(db, what, r, now);
    };
    try {
      assert.deepEqual(await run(["question", "applied", "q1", "--result", "pressed Yes", "--project", "p"]), { rc: 0, out: ["applied q1"], err: "" });
    } finally { store.saveIn = realSaveIn; }
    assert.match(competing, /locked|busy/i, "the other connection must wait on the CLI's write lock");
    assert.equal(row(1).answer, "allow");
    assert.notEqual(row(1).applied_at, null);
    assert.equal(row(1).applied, "pressed Yes");
  } finally { e.restore(); }
});
