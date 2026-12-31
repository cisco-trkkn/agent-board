"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { tmpEnv } = require("./engine_helpers");
const feed = require("../lib/engine/feed");

// Mutation: spec_dropped removed from PROGRESS -> tier "routine".
test("spec_dropped is a progress line in the feed, its text the outcome", () => {
  const e = tmpEnv();
  try {
    const l = feed.line("p", { ts: 1, kind: "spec_dropped", spec: "docs/superpowers/specs/x.md", detail: JSON.stringify({ outcome: "dropped: moot", text: "dropped: moot" }) });
    assert.equal(l.tier, "progress");
    assert.equal(l.text, "spec_dropped: dropped: moot");
    assert.equal(l.spec, "x");
  } finally { e.restore(); }
});

// Mutation: drop_refused removed from PROGRESS -> tier "routine".
test("drop_refused is a progress line in the feed", () => {
  const e = tmpEnv();
  try {
    const text = "drop of docs/superpowers/specs/x.md refused: it is integrating";
    const l = feed.line("p", { ts: 1, kind: "drop_refused", spec: "docs/superpowers/specs/x.md", detail: JSON.stringify({ why: "it is integrating", text }) });
    assert.equal(l.tier, "progress");
    assert.equal(l.text, `drop_refused: ${text}`);
  } finally { e.restore(); }
});

test("a long event text is kept whole (the board's relay moves overflow to a detail file)", () => {
  const l = feed.line("p", { ts: 1, kind: "job_done", spec: "s.md", job: "j1", detail: { text: "x".repeat(1000) } });
  assert.equal(l.text, `job_done: ${"x".repeat(1000)}`);
  const c = feed.line("p", { ts: 1, kind: "desk", detail: { card: { id: "c1", type: "reply", text: "y ".repeat(400), buttons: [] } } });
  assert.equal(c.text, "y ".repeat(400).trim());
});

// ---- a spec of a thread (S3 b threads, Task 18) ---------------------------------------------------------------------

const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const cli = require("../lib/engine/cli");
const dbm = require("../lib/engine/db");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const { P, run: runWith } = require("./threads_loop_helpers");
const run = runWith(test);

const KEY = "idea:alpha";
const ev = (kind, detail = {}, over = {}) => ({ ts: 1, kind, spec: "docs/superpowers/specs/x.md", job: null, detail, ...over });

test("publish with a thread puts its key in refs.thread_key; without one the line is as before", () => {
  const e = tmpEnv();
  try {
    feed.publish("p", ev("job_done", { text: "ok" }), { thread: KEY });
    feed.publish("p", ev("job_done", { text: "ok" }));
    const [a, b] = fs.readFileSync(paths.feedPath("p"), "utf8").trim().split("\n");
    assert.deepEqual(JSON.parse(a).refs, { thread_key: KEY });
    assert.equal(b, JSON.stringify({ ts: 1, src: "engine", project: "p", spec: "x", kind: "job_done", tier: "progress", text: "job_done: ok", refs: {} }));
  } finally { e.restore(); }
});

// The four progress lines exist only for a spec with a key; for any other spec the same events stay as they were.
test("the four progress lines of a spec with a key, kept as written", () => {
  const cases = [
    [ev("plan_asked", { text: "x" }), {}, "The lead is writing the plan"],
    [ev("spec_started", { text: "x" }), { tasks: 13 }, "Started, 13 tasks"],
    [ev("lead_turn", { text: "x" }), {}, "The lead is running this spec"],
    [ev("spec_done", { outcome: "merged", by: "lead", text: "merged" }), { leadRun: true }, "Finished: merged"],
    [ev("fail_spec", { outcome: "failed — red", text: "failed — red" }), { leadRun: true }, "Finished: failed — red"],
  ];
  for (const [event, about, text] of cases) {
    const l = feed.line("p", event, { thread: KEY, ...about });
    assert.equal(l.text, text);
    assert.equal(l.tier, event.kind === "fail_spec" ? "critical" : "progress", event.kind);
    assert.equal(l.refs.thread_key, KEY);
    const plain = feed.line("p", event);
    assert.deepEqual(plain.refs, {});
    assert.equal(plain.text, `${event.kind}: ${event.detail.text}`);
    assert.equal(plain.tier, { plan_asked: "routine", spec_started: "routine", lead_turn: "routine", spec_done: "progress", fail_spec: "critical" }[event.kind]);
  }
  // an engine-run spec's end is today's line
  assert.equal(feed.line("p", ev("spec_done", { text: "merged" }), { thread: KEY }).text, "spec_done: merged");
});

test("an end the thread said itself is routine in the feed: it is not said twice", () => {
  const l = feed.line("p", ev("spec_dropped", { text: "dropped — no plan" }), { thread: KEY, said: true });
  assert.equal(l.tier, "routine");
});

test("about(): the spec's thread; `said` only for an engine-run spec that never started and had no plan or was asked for one", () => {
  const e = tmpEnv();
  const db = dbm.open("p");
  try {
    const spec = (id, over) => dbm.put(db, "specs", { id, state: "done", runner: "engine", thread: KEY, plan: null, position: 0, created_at: 1, updated_at: 1, ...over });
    const note = (spec_, kind) => dbm.event(db, { spec: spec_, job: null, kind, rows: [], ts: 1 });
    const of = (id, kind = "spec_dropped") => feed.about(db, ev(kind, {}, { spec: id }));
    spec("plain", { thread: null });
    assert.deepEqual(of("plain"), {});
    assert.deepEqual(feed.about(db, ev("engine_paused", {}, { spec: null })), {});
    spec("unplanned", {});
    assert.deepEqual(of("unplanned"), { thread: KEY, leadRun: false, said: true });
    assert.equal(of("unplanned", "fail_spec").said, true);
    assert.equal(of("unplanned", "spec_done").said, false);
    // the thread was deleted in Discord: it heard nothing, so the end is not "said" (it goes home)
    spec("gone", { thread: "idea:gone" });
    dbm.put(db, "threads", { key: "idea:gone", note: "deleted in Discord" });
    assert.equal(of("gone").said, false);
    spec("planned", { plan: "p.md" }); // queued with its plan and dropped before it started: the thread said nothing
    assert.equal(of("planned").said, false);
    spec("asked", { plan: "p.md" }); // its plan arrived, then it was stopped before it started
    note("asked", "plan_asked");
    assert.equal(of("asked").said, true);
    note("asked", "spec_started");
    assert.equal(of("asked").said, false);
    spec("lead", { runner: "lead" });
    assert.deepEqual(of("lead"), { thread: KEY, leadRun: true, said: false });
  } finally { db.close(); e.restore(); }
});

// ---- both callers, on a real engine (threads_loop_helpers.js: no tmux, no Discord, no Claude session) ---------------

const A = "docs/superpowers/specs/2026-01-01-alpha-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-alpha.md";
const LEAD = { pane: "%1", pid: 100, session: P, window: "claude", sid: "sid-lead", mod: "ready" };

function repoWithSpec(h) {
  const git = (...a) => cp.execFileSync("git", ["-C", h.repo, ...a], { encoding: "utf8" }).trim();
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(h.repo, rel)), { recursive: true }); fs.writeFileSync(path.join(h.repo, rel), text); };
  git("init", "-q", "-b", "main");
  for (const [k, v] of [["user.email", "t@example.com"], ["user.name", "T"], ["commit.gpgsign", "false"]]) git("config", k, v);
  write(A, "# Alpha\n");
  git("add", "-A");
  git("commit", "-q", "-m", "spec");
  return { git, write };
}
let seq = 0;
async function enqueue(h, over) {
  h.w.panes.push({ ...LEAD });
  const { key } = await h.open("alpha");
  inbox.insert(h.db, { source: "user", source_id: `enqueue:${A}:${++seq}`, spec: A, kind: "enqueue",
    payload: { runner: "engine", integration: "keep", push: false, batch: "b1", gate: null, worktree: h.repo, branch: null, plan: null, thread: key, ...over } }, h.clock.t);
  await h.tick();
  h.summary(key);
  await h.tick(3);
  const off = { key: "paused", value: "0", updated_at: h.clock.t };
  dbm.tx(h.db, () => { dbm.put(h.db, "desk_state", off); dbm.event(h.db, { kind: "test_seed", rows: [{ table: "desk_state", row: off }] }); });
  await h.tick();
  return key;
}
const lines = () => fs.readFileSync(paths.feedPath(P), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.src === "engine" && l.kind !== "watchdog_beat");
const said = (key) => lines().filter((l) => l.refs.thread_key === key && l.tier !== "routine").map((l) => [l.kind, l.text]);

run("an engine-run spec of a thread: the lead writes the plan, then `Started, <n> tasks`", async (h) => {
  const { git, write } = repoWithSpec(h);
  const key = await enqueue(h, {});
  assert.deepEqual(said(key).filter(([k]) => k === "plan_asked"), [["plan_asked", "The lead is writing the plan"]]);
  const task = (i) => ({ subject: `T${i}`, description: `Do T${i}.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\`` });
  write(PLAN, `# Alpha plan\n\n**Spec:** ${A}\n\n\`\`\`json:manifest\n${JSON.stringify({ spec: A, base: git("rev-parse", "HEAD"), depends_on: [], writes: [{ path: "a.js", mode: "create" }] })}\n\`\`\`\n`);
  write(`${PLAN}.tasks.json`, JSON.stringify({ tasks: [task(1), task(2), task(3)] }));
  git("add", "-A");
  git("commit", "-q", "-m", "plan");
  assert.equal(await cli.main(["plan-ready", A, "--project", P], { out: () => {}, err: () => {}, cwd: h.repo }), 0);
  await h.tick(2);
  assert.deepEqual(said(key).filter(([k]) => k === "spec_started"), [["spec_started", "Started, 3 tasks"]]);
}, { caps: { t_summary_s: 60, t_plan_s: 300, t_lead_gone_s: 60 } });

run("a lead-run spec of a thread: its turn and its end are lines of the thread", async (h) => {
  repoWithSpec(h);
  const key = await enqueue(h, { runner: "lead" });
  assert.deepEqual(said(key), [["lead_turn", "The lead is running this spec"]]);
  assert.equal(await cli.main(["done", A, "--outcome", "merged", "--project", P], { out: () => {}, err: () => {}, cwd: h.repo }), 0);
  await h.tick(2);
  assert.deepEqual(said(key).slice(1), [["spec_done", "Finished: merged"]]);
});

run("the thread said the drop of a spec that had no plan: the feed line stays, routine", async (h) => {
  repoWithSpec(h);
  const key = await enqueue(h, {});
  await h.tick(30);
  assert.equal(h.db.prepare("SELECT state FROM specs WHERE id=?").get(A).state, "awaiting_you");
  h.posts();
  assert.deepEqual(inbox.signal(h.db, A, "drop", null, h.clock.t), { rc: 0 });
  await h.tick(2);
  assert.equal(h.posts().filter(([k, t]) => k === key && t.includes("stopped before it had a plan")).length, 1);
  assert.deepEqual(lines().filter((l) => l.kind === "spec_dropped").map((l) => [l.tier, l.refs.thread_key]), [["routine", key]]);
}, { caps: { t_summary_s: 60, t_plan_s: 300, t_lead_gone_s: 60 } });

// The desk's question loop with the engine off (questions/tick.js) is the other caller: its one step is replaced to
// write an event about the spec.
test("the question tick looks the thread up too", async (t) => {
  const e = tmpEnv();
  const desk = process.env.TC_DESK;
  process.env.TC_DESK = "1";
  try {
    require("./engine_helpers").homeChannel("p");
    const db = dbm.open("p");
    dbm.put(db, "specs", { id: A, state: "done", runner: "engine", thread: KEY, plan: "p.md", position: 0, created_at: 1, updated_at: 1 });
    db.close();
    t.mock.method(require("../lib/desk/questions"), "tick", (dctx) => dctx.emit("job_done", { spec: A, text: "ok" }));
    assert.equal(await require("../lib/questions/tick").run("p", { running: () => false }), "ticked");
    const rows = fs.readFileSync(paths.feedPath("p"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(rows.map((l) => l.refs.thread_key), [KEY]);
  } finally { if (desk === undefined) delete process.env.TC_DESK; else process.env.TC_DESK = desk; e.restore(); }
});
