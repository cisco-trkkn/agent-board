"use strict";
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const store = require("../lib/questions/store");
const actions = require("../lib/desk/actions");
const board = require("../lib/desk/board");

const spec = (n) => `docs/superpowers/specs/2026-01-01-${n}-design.md`;
const NOON = new Date(2026, 11, 22, 12, 0, 0).getTime() / 1000; // local 12:00, epoch seconds
const OFF = { usage_thresholds: {} };

function mk() {
  const e = tmpEnv();
  const db = dbm.open("p");
  let pos = 0;
  const add = (name, state, o = {}) => dbm.put(db, "specs", { id: spec(name), position: ++pos, runner: "lead", state, outcome: null, created_at: pos, updated_at: pos, ...o });
  const ended = (name, ts, outcome, kind = "spec_done") => {
    add(name, "done", { outcome });
    dbm.event(db, { kind, spec: spec(name), ts, outcome });
  };
  const job = (id, state, window) => dbm.put(db, "jobs", { id, spec: spec("x"), state, window });
  const set = (key, value) => dbm.put(db, "desk_state", { key, value, updated_at: 0 });
  const gather = (now, { lead = null, seenAt = null, config = OFF } = {}) => board.gather(db, now, { config, lead, seenAt });
  const discord = path.join(e.state, "discord", "p");
  const file = (name, text) => { fs.mkdirSync(discord, { recursive: true }); fs.writeFileSync(path.join(discord, name), text); };
  return { db, add, ended, job, set, gather, file, done() { db.close(); e.restore(); } };
}

const lead = (ts, o = {}) => ({ ts, list_id: "l", tasks: [], agents: [], spec_floor: null, snapshot: {}, completed: [], ...o });
const task = (id, subject, status, owner = "") => ({ id: String(id), subject, status, owner });
const texts = (done) => done.items.map((i) => i.text);
const threeEnds = (h) => {
  h.ended("alpha", 100, "merged abc123 (PR #1)");
  h.ended("beta", 200, "mr https://x (auto-merge set)");
  h.ended("gamma", 300, "failed: tests red", "fail_spec");
};

test("gather gives needs, doing, next and done, with needs the open rows of the question table", () => {
  const h = mk();
  try {
    const PERM = { source: "permission", subject: "p · w1", question: "Do you want to proceed?", options: ["allow", "deny"] };
    store.create(h.db, { ...PERM, key: "k1" }, 1000);
    const { row } = store.create(h.db, { ...PERM, key: "k2" }, 1001);
    store.save(h.db, "answered", store.answered(row, "allow", "u", 1002), 1002);
    const b = h.gather(2000);
    assert.deepEqual(Object.keys(b).sort(), ["doing", "done", "needs", "next"]);
    assert.deepEqual(b.needs, store.openRows(h.db));
    assert.equal(b.needs.length, 1);
    assert.deepEqual(b.done, { items: [], total: 0 });
    assert.deepEqual(b.next, []);
  } finally { h.done(); }
});

test("doing is the pause state, running specs, running jobs, lead tasks in progress, then teammates", () => {
  const h = mk();
  try {
    h.set("paused", "1");
    h.set("threshold:weekly", "65"); // a setting, not a pause state
    h.add("alpha", "running");
    h.add("beta", "queued");
    h.job("j1", "running", "w-j1");
    h.job("j2", "done", "w-j2");
    const l = lead(NOON - 5, {
      spec_floor: 2,
      tasks: [task(1, "old", "completed"), task(2, "Plan & run: docs/x.md", "in_progress"), task(3, "one", "completed"),
        task(4, "two", "in_progress"), task(5, "three", "pending")],
      agents: [{ window: "rev", state: "working" }, { window: "impl", state: "waiting" }],
    });
    assert.deepEqual(h.gather(NOON, { lead: l }).doing, ["paused: by you", "alpha: tasks 1/3", "job j1 (w-j1)", "two", "teammates: rev busy, impl idle"]);
  } finally { h.done(); }
});

test("doing names a running spec without counts when no floor is known, and an engine spec never takes the lead's counts", () => {
  const h = mk();
  try {
    h.add("alpha", "running");
    h.add("beta", "running", { runner: "engine" });
    const l = lead(NOON, { tasks: [task(3, "one", "completed")] });
    assert.deepEqual(h.gather(NOON, { lead: l }).doing, ["alpha: running", "beta: running"]);
    assert.deepEqual(h.gather(NOON, { lead: { ...l, spec_floor: 0 } }).doing, ["alpha: tasks 1/1", "beta: running"]);
  } finally { h.done(); }
});

test("next is the queued specs in queueText order, then Plan & run tasks not in the table, then the other pending count", () => {
  const h = mk();
  try {
    h.add("beta", "queued", { position: 2 });
    h.add("alpha", "queued", { position: 1 });
    h.add("gamma", "done");
    h.add("delta#part-1", "queued", { id: `${spec("delta")}#part-1`, position: 3 });
    const l = lead(NOON, { tasks: [
      task(10, `Plan & run: ${spec("zeta")}`, "pending"),
      task(2, "Plan & run: K2 effectiveness measure", "pending"),
      task(3, `Plan & run: ${spec("alpha")}`, "pending"),
      task(4, `Plan & run: ${spec("gamma")}`, "pending"), // a done row is in the table
      task(5, `Plan & run: ${spec("delta")}#part-1`, "pending"),
      task(6, `Plan & run: ${spec("delta")}#part-2`, "pending"),
      task(7, "chore", "pending"), task(8, "another", "pending"), task(9, "running one", "in_progress"),
    ] });
    const next = h.gather(NOON, { lead: l }).next;
    assert.deepEqual(next.slice(0, 3), actions.queueText(h.db).split("\n"));
    assert.deepEqual(next, ["1. alpha", "2. beta", "3. delta-p1", "Plan & run: K2 effectiveness measure",
      `Plan & run: ${spec("delta")}#part-2`, `Plan & run: ${spec("zeta")}`, "+2 other pending tasks"]);
  } finally { h.done(); }
});

test("done is exactly the specs ended after the mark, newest first", () => {
  const h = mk();
  try {
    threeEnds(h);
    assert.deepEqual(h.gather(1000, { seenAt: 150 }).done, { items: [{ text: "gamma: failed", ts: 300 }, { text: "beta: MR", ts: 200 }], total: 2 });
    assert.deepEqual(h.gather(1000, { seenAt: 300 }).done, { items: [], total: 0 });
  } finally { h.done(); }
});

test("a spec that ended exactly at the mark is not listed", () => {
  const h = mk();
  try {
    threeEnds(h);
    assert.deepEqual(texts(h.gather(1000, { seenAt: 200 }).done), ["gamma: failed"]);
    assert.deepEqual(texts(h.gather(1000, { seenAt: 199.5 }).done), ["gamma: failed", "beta: MR"]);
    const l = lead(1000, { completed: [{ id: "1", subject: "at the mark", ts: 300 }, { id: "2", subject: "after it", ts: 300.5 }] });
    assert.deepEqual(texts(h.gather(1000, { lead: l, seenAt: 300 }).done), ["after it: done"]);
  } finally { h.done(); }
});

test("done words, one line per spec at its latest event, and lead completions", () => {
  const h = mk();
  try {
    h.ended("alpha", 100, "merged abc123");
    h.ended("beta", 101, "kept the branch");
    h.ended("gamma", 102, "denied by you", "fail_spec");
    h.ended("delta", 103, "dropped by the user", "spec_dropped");
    h.ended("eps", 104, "failed — gate x", "fail_spec");
    dbm.event(h.db, { kind: "spec_done", spec: spec("eps"), ts: 106, outcome: "merged def456" });
    h.add("zeta", "done"); // done, but with no ending event: 'integrated' is not one
    dbm.event(h.db, { kind: "integrated", spec: spec("zeta"), ts: 107, outcome: "merged x" });
    const l = lead(1000, { completed: [{ id: "1", subject: "early", ts: 50 }, { id: "2", subject: "at the mark", ts: 60 }, { id: "3", subject: "K2", ts: 105 }] });
    assert.deepEqual(texts(h.gather(1000, { lead: l, seenAt: 60 }).done),
      ["eps: merged", "K2: done", "delta: dropped", "gamma: failed", "beta: kept", "alpha: merged"]);
  } finally { h.done(); }
});

test("done holds the newest 6 and counts all", () => {
  const h = mk();
  try {
    for (let i = 1; i <= 8; i++) h.ended(`s${i}`, i * 10, "merged x");
    const d = h.gather(1000, { seenAt: 0 }).done;
    assert.equal(d.total, 8);
    assert.deepEqual(texts(d), [8, 7, 6, 5, 4, 3].map((i) => `s${i}: merged`));
  } finally { h.done(); }
});

test("with no mark done is the last 24 hours", () => {
  const h = mk();
  try {
    h.ended("alpha", NOON - 86401, "merged a");
    h.ended("beta", NOON - 86399, "merged b");
    const l = lead(NOON, { completed: [{ id: "1", subject: "old", ts: NOON - 86401 }, { id: "2", subject: "new", ts: NOON - 10 }] });
    assert.deepEqual(texts(h.gather(NOON, { lead: l }).done), ["new: done", "beta: merged"]);
  } finally { h.done(); }
});

const staleDay = (h) => {
  h.add("run", "running");
  h.add("next", "queued");
  h.job("j1", "running", "w1");
  h.ended("alpha", NOON - 100, "merged a");
};
const leadSide = { spec_floor: 0, tasks: [task(1, "lead doing", "in_progress"), task(2, "Plan & run: docs/z.md", "pending"), task(3, "chore", "pending")],
  agents: [{ window: "rev", state: "working" }], completed: [{ id: "4", subject: "lead done", ts: NOON - 50 }] };
const engineOnly = (b) => {
  assert.deepEqual(b.next, ["1. next"]);
  assert.deepEqual(texts(b.done), ["alpha: merged"]);
  assert.equal(b.done.total, 1);
};

test("a lead file older than 30 s gives 'lead side unknown since' and the engine sections", () => {
  const h = mk();
  try {
    staleDay(h);
    const b = h.gather(NOON + 31, { lead: lead(NOON, leadSide) });
    assert.deepEqual(b.doing, ["run: running", "job j1 (w1)", "lead side unknown since 12:00"]);
    engineOnly(b);
    const fresh = h.gather(NOON + 30, { lead: lead(NOON, leadSide) });
    assert.ok(fresh.doing.includes("lead doing"));
    assert.ok(!fresh.doing.some((l) => l.startsWith("lead side unknown")));
  } finally { h.done(); }
});

test("garbage or missing lead-board.json gives 'lead side unknown' and the engine sections", () => {
  const h = mk();
  try {
    staleDay(h);
    assert.equal(board.readLead("p"), null);
    for (const text of ["{not json", "[1]", "null"]) {
      h.file("lead-board.json", text);
      assert.equal(board.readLead("p"), null, text);
    }
    const b = h.gather(NOON, { lead: board.readLead("p") });
    assert.deepEqual(b.doing, ["run: running", "job j1 (w1)", "lead side unknown"]);
    engineOnly(b);
  } finally { h.done(); }
});

test("readLead and readSeen read the project's Discord dir, null on any read error", () => {
  const h = mk();
  try {
    assert.equal(board.readSeen("p"), null);
    h.file("lead-board.json", JSON.stringify(lead(NOON)));
    h.file("bridge-state.json", JSON.stringify({ user_seen_at: 1234.567 }));
    assert.deepEqual(board.readLead("p"), lead(NOON));
    assert.equal(board.readSeen("p"), 1234.567);
    for (const text of ["{not json", "null", "{}", JSON.stringify({ user_seen_at: "12" })]) {
      h.file("bridge-state.json", text);
      assert.equal(board.readSeen("p"), null, text);
    }
  } finally { h.done(); }
});

test("doing lists every spec that is not queued, done or awaiting_you, a state other than running by name", () => {
  const h = mk();
  try {
    h.add("alpha", "integrating");
    h.add("beta", "awaiting_you");
    h.add("gamma", "queued");
    h.add("delta", "done");
    h.add("eps", "final_review", { runner: "engine" });
    h.add("zeta", "running");
    assert.deepEqual(h.gather(NOON, { lead: lead(NOON, { spec_floor: 0, tasks: [task(1, "one", "completed")] }) }).doing,
      ["alpha: integrating", "eps: final_review", "zeta: tasks 1/1"]);
  } finally { h.done(); }
});

test("doing shows the on-demand lead after the job lines, as statusText words it", () => {
  const h = mk();
  try {
    h.job("j1", "running", "w1");
    const ask = "look at the failing run ".repeat(5);
    dbm.put(h.db, "lead_asks", { id: "a1", ask, state: "running", created_at: 1 });
    dbm.put(h.db, "lead_asks", { id: "a0", ask: "older but ended", state: "done", created_at: 0 });
    const line = `on-demand lead: running: ${ask.slice(0, 80)}`;
    assert.ok(actions.statusText(h.db, NOON, OFF).split("\n").includes(line));
    const l = lead(NOON, { tasks: [task(1, "lead doing", "in_progress")] });
    assert.deepEqual(h.gather(NOON, { lead: l }).doing, ["job j1 (w1)", line, "lead doing"]);
    assert.deepEqual(h.gather(NOON).doing, ["job j1 (w1)", line, "lead side unknown"]);
  } finally { h.done(); }
});

const S4 = "docs/superpowers/specs/2026-12-20-s4-d2-pinned-board-design.md";
const K2 = "docs/superpowers/specs/2026-12-20-k2-effectiveness-measure-design.md";

test("a Plan & run task named by title is the spec of that slug, in Next and in Done", () => {
  const h = mk();
  try {
    h.add("s4", "done", { id: S4 });
    h.add("k2", "running", { id: K2 });
    const l = lead(NOON, {
      tasks: [task(1, "Plan & run: S4 d2 pinned board", "pending"), task(2, "Plan & run: K2 effectiveness measure", "pending"),
        task(3, "Plan & run: K2 effectiveness", "pending")],
      completed: [{ id: "1", subject: "Plan & run: S4 d2 pinned board", ts: NOON - 30 },
        { id: "2", subject: "Plan & run: K2 effectiveness measure", ts: NOON - 20 },
        { id: "4", subject: "Plan & run: something else", ts: NOON - 10 }],
    });
    const b = h.gather(NOON, { lead: l });
    assert.deepEqual(b.next, ["Plan & run: K2 effectiveness"]);
    assert.deepEqual(texts(b.done), ["Plan & run: something else: done"]);
  } finally { h.done(); }
});

test("a completed Plan & run task named by path leaves Done when the spec has a row", () => {
  const h = mk();
  try {
    h.ended("alpha", NOON - 60, "merged a");
    const l = lead(NOON, { completed: [{ id: "1", subject: `Plan & run: ${spec("alpha")}`, ts: NOON - 30 },
      { id: "2", subject: `Plan & run: ${spec("nowhere")}`, ts: NOON - 20 }] });
    assert.deepEqual(texts(h.gather(NOON, { lead: l }).done), [`Plan & run: ${spec("nowhere")}: done`, "alpha: merged"]);
  } finally { h.done(); }
});

test("a failed spec that was resumed leaves Done", () => {
  const h = mk();
  try {
    h.ended("alpha", 100, "failed: tests red", "fail_spec");
    assert.deepEqual(texts(h.gather(1000, { seenAt: 0 }).done), ["alpha: failed"]);
    h.add("alpha", "running");
    assert.deepEqual(h.gather(1000, { seenAt: 0 }).done, { items: [], total: 0 });
  } finally { h.done(); }
});

test("a Plan & run task named by a ~/ path is the spec with that path", () => {
  const h = mk();
  try {
    const id = "/Users/someone/second-brain/docs/superpowers/plans/2026-11-24-stage-1.md";
    h.add("sb", "done", { id });
    dbm.event(h.db, { kind: "spec_done", spec: id, ts: NOON - 60, outcome: "merged a" });
    const subject = "Plan & run: ~/second-brain/docs/superpowers/plans/2026-11-24-stage-1.md";
    const l = lead(NOON, { tasks: [task(1, subject, "pending")], completed: [{ id: "1", subject, ts: NOON - 30 }] });
    const b = h.gather(NOON, { lead: l });
    assert.deepEqual(b.next, []);
    assert.equal(b.done.total, 1); // the spec's own line only
  } finally { h.done(); }
});

test("a lead file a day or more old shows the date in 'lead side unknown since'", () => {
  const h = mk();
  try {
    const last = (now) => h.gather(now, { lead: lead(NOON) }).doing.at(-1);
    assert.equal(last(NOON + 86399), "lead side unknown since 12:00");
    assert.equal(last(NOON + 86400), "lead side unknown since 2026-12-22 12:00");
  } finally { h.done(); }
});

test("every doing, next and done entry is one line", () => {
  const h = mk();
  try {
    dbm.put(h.db, "lead_asks", { id: "a1", ask: "look\nat\n\nthis", state: "running", created_at: 1 });
    const l = lead(NOON, {
      tasks: [task(1, "doing\nthis", "in_progress"), task(2, "Plan & run: a\nb", "pending")],
      agents: [{ window: "re\nv", state: "working" }],
      completed: [{ id: "3", subject: "done\nthat", ts: NOON - 1 }],
    });
    const b = h.gather(NOON, { lead: l });
    assert.deepEqual(b.doing, ["on-demand lead: running: look at this", "doing this", "teammates: re v busy"]);
    assert.deepEqual(b.next, ["Plan & run: a b"]);
    assert.deepEqual(texts(b.done), ["done that: done"]);
  } finally { h.done(); }
});

test("one other pending task is singular", () => {
  const h = mk();
  try {
    assert.deepEqual(h.gather(NOON, { lead: lead(NOON, { tasks: [task(1, "chore", "pending")] }) }).next, ["+1 other pending task"]);
  } finally { h.done(); }
});
