"use strict";
// The fixture script (bin/replay_fixture.js) and the recorded replay: a cleaned fixture against the old strategy.
// The fixture goes into a public repo, so a failure here names positions and seq numbers, never a string of it.
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const { syntheticDb, git, FIXTURE, decisions } = require("./replay_helpers");
const { sameStored } = require("./strategy_compare");
const { check } = require("../lib/replay/clean");
const old = require("../lib/engine/strategy/spec_driven");
const policy = require("../lib/engine/policy");

const SCRIPT = path.join(__dirname, "..", "bin", "replay_fixture.js");
const SUMMARY = /^replay_fixture: (\d+) decisions, (\d+) specs, (\d+) plans from origin\/main, (\d+) elsewhere; retry rows recorded for (\d+) specs, defaults for (\d+); wrote (.+) \((\d+) bytes\)$/;

// A scratch dir with the synthetic repo and database. The script writes only where --out says.
function bare(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "replay-fixture-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, ...syntheticDb(dir), out: path.join(dir, "fixture.json") };
}

// spec-first records two retry rows only, so the old code throws on its job_failed. The script refuses a throw: here
// its spec_started gets the rows of the other kinds.
function scratch(t) {
  const s = bare(t);
  const db = new DatabaseSync(s.db);
  const row = db.prepare("SELECT seq, detail FROM events WHERE spec='spec-first' AND kind='spec_started'").get();
  const detail = JSON.parse(row.detail);
  const recorded = new Set(detail.rows.map((r) => r.row.kind));
  for (const [kind, r] of Object.entries(policy.DEFAULT_RETRY)) {
    if (!recorded.has(kind)) detail.rows.push({ table: "retry_policies", row: { ...r, kind, backoff_s: JSON.stringify(r.backoff_s), no_retry_on: JSON.stringify(r.no_retry_on) } });
  }
  db.prepare("UPDATE events SET detail=? WHERE seq=?").run(JSON.stringify(detail), row.seq);
  db.close();
  return s;
}

function script(s, { args = [], env = {}, db = s.db, out = s.out } = {}) {
  const r = cp.spawnSync(process.execPath, [SCRIPT, db, "--repo", s.repo, "--out", out, ...args], { encoding: "utf8",
    env: { ...process.env, TC_ENGINE_DIR: path.join(s.dir, "no-engine"), REPLAY_FIXTURE_TEST_BREAK: "", ...env } });
  return { rc: r.status, stdout: r.stdout, stderr: r.stderr.replace(/^.*ExperimentalWarning.*\n(.*--trace-warnings.*\n)?/gm, "") };
}

function made(s, opts) {
  const r = script(s, opts);
  assert.strictEqual(r.rc, 0, r.stderr);
  return { ...r, fixture: JSON.parse(fs.readFileSync(s.out, "utf8")) };
}

function addEvent(file, spec, kind, detail) {
  const db = new DatabaseSync(file);
  // a plain insert: a detail may hold a `kind` of its own
  db.prepare("INSERT INTO events(ts, spec, kind, detail) VALUES (1000, ?, ?, ?)").run(spec, kind, JSON.stringify(detail));
  db.close();
}

function count(value, seen = { strings: 0, keys: 0 }) {
  if (typeof value === "string") seen.strings += 1;
  else if (value && typeof value === "object") {
    if (!Array.isArray(value)) seen.keys += Object.keys(value).length;
    Object.values(value).forEach((v) => count(v, seen));
  }
  return seen;
}

// The string check of a fixture's inputs. `ref` is checked apart: the script writes origin/main there as it is.
function stringCheck(t, fixture) {
  const inputs = fixture.specs.map(({ commands, ref, ...input }) => input);
  const badRefs = fixture.specs.map((s, i) => (s.ref === "origin/main" || /^text#\d+$/.test(s.ref) ? null : `specs[${i}].ref`)).filter(Boolean);
  const seen = count(inputs);
  assert.ok(seen.strings > 0 && seen.keys > 0, "the string check looked at nothing");
  assert.deepStrictEqual([...badRefs, ...check(inputs, { kept: fixture.kept }).map((o) => o.at)], []);
  t.diagnostic(`string check: ${seen.strings} strings, ${seen.keys} keys, 0 outside the shapes`);
}

function storedCheck(fixture) {
  let n = 0;
  for (const d of decisions(fixture.specs)) {
    try {
      sameStored(old.decide, d.state, d.event, d.stored);
    } catch (_) {
      assert.fail(`the old code does not return the stored commands: specs[${d.spec}] seq ${d.seq}`);
    }
    n += 1;
  }
  assert.ok(n > 0, "no decision was compared");
  assert.strictEqual(n, fixture.made.decisions);
}

test("the script writes a fixture from a synthetic database", (t) => {
  const s = scratch(t);
  const r = made(s);
  const lines = r.stdout.trimEnd().split("\n");
  assert.strictEqual(lines.length, 1);
  const m = SUMMARY.exec(lines[0]);
  assert.ok(m, lines[0]);
  assert.deepStrictEqual(m.slice(1), ["10", "2", "1", "1", "1", "1", s.out, String(fs.statSync(s.out).size)]);
  const f = r.fixture;
  assert.deepStrictEqual(Object.keys(f), ["version", "made", "kept", "specs"]);
  assert.strictEqual(f.version, 1);
  assert.deepStrictEqual(f.made, { decisions: 10, specs: 2, max_seq: 14, refs: { "origin/main": 1, other: 1 }, retry: { recorded: 1, default: 1 } });
  for (const x of f.specs) {
    assert.deepStrictEqual(Object.keys(x), ["spec", "ref", "tasks", "jobs", "retry", "events", "commands"]);
    assert.strictEqual(x.commands.length, x.events.length);
  }
  assert.strictEqual(f.made.decisions, f.specs.reduce((n, x) => n + x.events.length, 0));
  assert.strictEqual(f.specs[0].ref, "origin/main");
  assert.match(f.specs[1].ref, /^text#\d+$/);
  // one line per task, job, event and command list
  const text = fs.readFileSync(s.out, "utf8").split("\n").map((l) => l.replace(/,$/, "").replace(/\]+\}?$/, ""));
  for (const x of f.specs) {
    for (const item of [...x.tasks, ...x.jobs, ...x.events, ...x.commands]) {
      const json = JSON.stringify(item).replace(/\]+\}?$/, "");
      assert.ok(text.includes(json), "an item is not on a line of its own");
    }
  }
});

test("the fixture passes the string check", (t) => {
  stringCheck(t, made(scratch(t)).fixture);
});

test("the old code returns the stored commands", (t) => {
  storedCheck(made(scratch(t)).fixture);
});

test("two runs give the same bytes", (t) => {
  const s = scratch(t);
  made(s);
  const first = fs.readFileSync(s.out);
  made(s);
  assert.ok(first.equals(fs.readFileSync(s.out)));
  assert.ok(!first.includes(os.hostname()));
});

test("a path is kept only when origin/main lists exactly it", (t) => {
  const s = scratch(t);
  addEvent(s.db, "spec-first", "check_result", { task: 1, ok: true,
    changed: ["src/teapot.js", "src", ":(glob)**", "docs/superpowers/plans/second.md"] });
  const f = made(s).fixture;
  const { changed } = f.specs[0].events.at(-1).detail;
  assert.strictEqual(changed[0], "src/teapot.js");
  for (const p of changed.slice(1)) assert.match(p, /^(docs\/)?p\d+(\.md)?$/);
  // the second plan is on a local branch only
  assert.deepStrictEqual(f.kept.filter((k) => /second/.test(k)), []);
  assert.ok(f.kept.includes("docs/superpowers/plans/first.md"));
});

test("a repo without origin/main stops the script", (t) => {
  const s = scratch(t);
  git(s.repo, "update-ref", "-d", "refs/remotes/origin/main");
  const r = script(s);
  assert.strictEqual(r.rc, 1);
  assert.match(r.stderr, /^replay_fixture: no origin\/main in /);
  assert.ok(!fs.existsSync(s.out));
});

test("a cleaning that changes a decision stops the script", (t) => {
  const s = scratch(t);
  addEvent(s.db, "spec-second", "job_done", { kind: "final_review", status: { findings: [{ severity: "critical", text: "the lid is off", task: 1 }] } });
  made(s); // without the switch the same database passes
  fs.rmSync(s.out);
  const r = script(s, { env: { REPLAY_FIXTURE_TEST_BREAK: "severity" } });
  assert.strictEqual(r.rc, 1);
  assert.strictEqual(r.stderr, "replay_fixture: cleaning changes a decision: specs[1] seq 15; nothing written\n");
  assert.ok(!fs.existsSync(s.out));
});

test("a string the comparison cannot see through stops the script", (t) => {
  const s = scratch(t);
  // the finding's task goes into the answer: raw and cleaned skeleton would both say "?"
  addEvent(s.db, "spec-second", "job_done", { kind: "final_review", status: { findings: [{ severity: "low", text: "a chip", task: "spout" }] } });
  const r = script(s);
  assert.strictEqual(r.rc, 1);
  assert.strictEqual(r.stderr, "replay_fixture: a decision holds an unknown string, so it cannot be compared: specs[1] seq 15; nothing written\n");
  assert.ok(!fs.existsSync(s.out));
});

test("a decision the old code throws on stops the script, which keeps the message to itself", (t) => {
  const s = bare(t);
  const db = new DatabaseSync(s.db, { readOnly: true });
  const { seq } = db.prepare("SELECT seq FROM events WHERE spec='spec-first' AND kind='job_failed'").get();
  db.close();
  const r = script(s);
  assert.strictEqual(r.rc, 1);
  assert.strictEqual(r.stderr, `replay_fixture: the old code throws on the recorded input: specs[0] seq ${seq}; nothing written\n`);
  assert.ok(!fs.existsSync(s.out));
});

test("a throw on the cleaned input alone stops the script", (t) => {
  const s = scratch(t);
  const r = script(s, { env: { REPLAY_FIXTURE_TEST_BREAK: "throw" } });
  assert.strictEqual(r.rc, 1);
  assert.match(r.stderr, /^replay_fixture: cleaning changes a decision: specs\[0\] seq \d+; nothing written\n$/);
  assert.ok(!fs.existsSync(s.out));
});

test("a string outside the shapes stops the script, which names the place and not the text", (t) => {
  const s = scratch(t);
  const r = script(s, { env: { REPLAY_FIXTURE_TEST_BREAK: "leak" } });
  assert.strictEqual(r.rc, 1);
  assert.strictEqual(r.stderr, "replay_fixture: outside the shapes: specs[0].spec.branch\nreplay_fixture: outside the shapes: specs[1].spec.branch\nnothing written\n");
  assert.ok(!(r.stdout + r.stderr).includes("zqsecret"));
  assert.ok(!fs.existsSync(s.out));
});

const WHEN = 1766400000; // an epoch second, as the engine records its times

test("recorded times are 0 in the fixture and null stays null", (t) => {
  const s = scratch(t);
  const db = new DatabaseSync(s.db);
  db.exec(`UPDATE events SET ts=${WHEN}.5`);
  db.exec(`UPDATE specs SET created_at=${WHEN}+position, updated_at=NULL`);
  db.exec(`UPDATE jobs SET started_at=${WHEN}, needs_you_since=${WHEN}, needs_you_total=42`);
  // the rows a spec_started event carries hold the same columns, nested in its detail
  db.exec(`UPDATE events SET detail=json_set(detail, '$.rows[0].row.created_at', ${WHEN}, '$.rows[0].row.updated_at', ${WHEN}) WHERE kind='spec_started'`);
  db.close();
  const { fixture } = made(s);
  const seen = {};
  const walk = (v) => {
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      if (/^(ts|needs_you_since)$|_at$/.test(k)) (seen[k] || (seen[k] = new Set())).add(x);
      walk(x);
    }
  };
  walk(fixture.specs);
  assert.deepStrictEqual(Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, [...v]])),
    { created_at: [0], updated_at: [null, 0], started_at: [0], ended_at: [null], needs_you_since: [0], ts: [0] });
  assert.strictEqual(fixture.specs[0].jobs[0].needs_you_total, 42);
  assert.strictEqual(fixture.specs[0].events[0].detail.rows[0].row.created_at, 0);
  storedCheck(fixture);
});

test("a number that may be a time, under any other name, stops the script", (t) => {
  const s = scratch(t);
  addEvent(s.db, "spec-second", "check_result", { task: 1, ok: true, lines: 999999999 });
  made(s); // one below the limit passes
  fs.rmSync(s.out);
  addEvent(s.db, "spec-second", "check_result", { task: 1, ok: true, when_seen: WHEN, lines: -1000000000 });
  const r = script(s);
  assert.strictEqual(r.rc, 1);
  assert.match(r.stderr, /^replay_fixture: a number that may be a recorded time: specs\[1\]\.events\[5\]\.detail\.key#\d+\nreplay_fixture: a number that may be a recorded time: specs\[1\]\.events\[5\]\.detail\.lines\nnothing written\n$/);
  assert.ok(!(r.stdout + r.stderr).includes(String(WHEN)));
  assert.ok(!fs.existsSync(s.out));
});

// Names the cleaner does not know: in the fixture they are key#<n>, so only their recorded names say they are times.
const OTHER_TIMES = ["due_at", "fired_at", "asked_at", "answered_at", "alerted_at"];

function timesEvent(s, value) {
  const fields = Object.fromEntries(OTHER_TIMES.map((k) => [k, value]));
  addEvent(s.db, "spec-second", "check_result", { task: 1, ok: true, ...fields, rows: [{ table: "specs", row: { ...fields } }] });
}

test("times under names the cleaner does not know are 0, and their nulls stay null", (t) => {
  const s = scratch(t);
  timesEvent(s, WHEN);
  timesEvent(s, null);
  const { fixture } = made(s);
  const renamed = (o) => Object.entries(o).filter(([k]) => /^key#\d+$/.test(k)).map(([, v]) => v);
  const [numbers, nulls] = fixture.specs[1].events.slice(-2).map(({ detail }) => [renamed(detail), renamed(detail.rows[0].row)]);
  assert.deepStrictEqual(numbers, [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]]);
  assert.deepStrictEqual(nulls, [Array(5).fill(null), Array(5).fill(null)]);
  storedCheck(fixture);
});

// The raw answers are compared with the cleaned ones to show that no decision reads a time, so the raw input must keep
// its times. The child hands the script the real inputs() and looks at what it returned once the script is done.
test("zeroing leaves the raw input as it was read", (t) => {
  const s = scratch(t);
  timesEvent(s, WHEN);
  const child = `
    const mod = require(process.argv[1] + "/../../lib/replay/inputs");
    const read = mod.inputs;
    let raw;
    mod.inputs = (...a) => (raw = read(...a));
    const { main } = require(process.argv[1]);
    const before = () => JSON.stringify(read(process.argv[2], { repo: process.argv[3] }).specs);
    const rc = main([process.argv[2], "--repo", process.argv[3], "--out", process.argv[4]]);
    process.stderr.write("\\nVERDICT " + rc + " " + (JSON.stringify(raw.specs) === before()) + "\\n");`;
  const r = cp.spawnSync(process.execPath, ["-e", child, SCRIPT, s.db, s.repo, s.out], { encoding: "utf8",
    env: { ...process.env, TC_ENGINE_DIR: path.join(s.dir, "no-engine"), REPLAY_FIXTURE_TEST_BREAK: "" } });
  assert.strictEqual((/^VERDICT .*$/m.exec(r.stderr) || [])[0], "VERDICT 0 true");
});

test("a database in the engine dir is refused", (t) => {
  const s = scratch(t);
  const link = path.join(os.tmpdir(), `replay-link-${process.pid}.sqlite`);
  fs.symlinkSync(s.db, link);
  t.after(() => fs.rmSync(link, { force: true }));
  // the second is no file at all: refused before anything is opened
  for (const db of [s.db, path.join(s.dir, "absent.sqlite"), link]) {
    const r = script(s, { db, env: { TC_ENGINE_DIR: s.dir } });
    assert.strictEqual(r.rc, 2);
    assert.strictEqual(r.stderr, "replay_fixture: give a copy, not the live database\n");
    assert.ok(!fs.existsSync(s.out));
  }
});

test("a spec with no plan stops the script", (t) => {
  const s = scratch(t);
  git(s.repo, "branch", "-q", "-D", "work/second");
  const r = script(s);
  assert.strictEqual(r.rc, 1);
  // by its row, created_at order: the id and the plan are recorded text
  assert.strictEqual(r.stderr, "replay_fixture: replay: no plan for spec in row 1 (engine-run specs by created_at, from 0); nothing written\n");
  assert.ok(!fs.existsSync(s.out));
});

test("an error from the database is named by its code only", (t) => {
  const s = scratch(t);
  fs.writeFileSync(path.join(s.dir, "not.sqlite"), "zqsecret, not a database, and long enough to be read as a header");
  const r = script(s, { db: path.join(s.dir, "not.sqlite") });
  assert.strictEqual(r.rc, 1);
  assert.match(r.stderr, /^replay_fixture: failed \([A-Z_]+\); nothing written\n$/);
});

test("--kept lists the kept strings", (t) => {
  const s = scratch(t);
  const r = made(s, { args: ["--kept"] });
  const [summary, ...kept] = r.stdout.trimEnd().split("\n");
  assert.match(summary, SUMMARY);
  assert.ok(kept.length > 0);
  assert.deepStrictEqual(kept, r.fixture.kept);
});

test("the committed fixture: string check and stored commands", (t) => {
  if (!fs.existsSync(FIXTURE)) return t.skip("no fixture yet: Task 6 commits it");
  let fixture;
  try {
    fixture = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));
  } catch (_) {
    assert.fail("the fixture is not JSON"); // the parser's message quotes the text
  }
  stringCheck(t, fixture);
  storedCheck(fixture);
});
