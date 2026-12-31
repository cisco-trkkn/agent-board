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
const inbox = require("../lib/engine/inbox");
const pause = require("../lib/engine/pause");
const board = require("../lib/desk/board");
const outbox = require("../lib/questions/outbox");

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
    assert.deepEqual(Object.keys(b).sort(), ["doing", "done", "needs", "next", "spares", "threads"]);
    assert.deepEqual(b.needs, store.openRows(h.db));
    assert.equal(b.needs.length, 1);
    assert.deepEqual(b.done, { items: [], total: 0, counts: {} });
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
      tasks: [task(1, "old", "completed"), task(2, `Plan & run: ${spec("alpha")}`, "in_progress"), task(3, "one", "completed"),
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
    assert.deepEqual(h.gather(1000, { seenAt: 150 }).done, { items: [{ text: "gamma: failed", ts: 300 }, { text: "beta: MR", ts: 200 }], total: 2, counts: { failed: 1, MR: 1 } });
    assert.deepEqual(h.gather(1000, { seenAt: 300 }).done, { items: [], total: 0, counts: {} });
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

// mutation: word the line with graceText's minutes left -> the two gathers differ
test("a spec that holds the queue has a Doing line with the time it moves on, gone after the grace", () => {
  const h = mk();
  try {
    h.add("alpha", "running");
    h.add("beta", "awaiting_you", { runner: "engine" });
    h.add("eps", "awaiting_you", { runner: "engine" }); // waits on the user and holds nothing: Needs you only
    h.add("zeta", "integrating");
    const wait = inbox.openWait(h.db, { spec: spec("beta"), step: "core:step:k", question: "rerun?", kind: "cannot_tell", recommendation: { option: "approve", why: "w", confidence: "low" } }, NOON);
    const until = NOON + 1800;
    h.set(`turn_hold:${spec("beta")}`, JSON.stringify({ wait: wait.id, until }));
    const line = `beta: holding the queue, moves on at ${pause.fmt(until, until)}`;
    const doing = ["alpha: running", line, "zeta: integrating", "lead side unknown"];
    assert.deepEqual(h.gather(NOON + 60).doing, doing);
    assert.deepEqual(h.gather(NOON + 180).doing, doing);
    h.set(`turn_hold:${spec("beta")}`, null); // the core's tick ends the grace
    assert.deepEqual(h.gather(until + 5).doing, ["alpha: running", "zeta: integrating", "lead side unknown"]);
  } finally { h.done(); }
});

test("doing shows the on-demand lead after the job lines, cut to 80 characters", () => {
  const h = mk();
  try {
    h.job("j1", "running", "w1");
    const ask = "look at the failing run ".repeat(5);
    dbm.put(h.db, "lead_asks", { id: "a1", ask, state: "running", created_at: 1 });
    dbm.put(h.db, "lead_asks", { id: "a0", ask: "older but ended", state: "done", created_at: 0 });
    const line = `on-demand lead: running: ${ask.slice(0, 80)}`;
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
    assert.deepEqual(h.gather(1000, { seenAt: 0 }).done, { items: [], total: 0, counts: {} });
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

test("done counts per word cover every entry, not only the 6 shown", () => {
  const h = mk();
  try {
    for (let i = 1; i <= 7; i++) h.ended(`m${i}`, 100 + i, "merged x");
    h.ended("f1", 50, "failed: red", "fail_spec");
    h.ended("f2", 51, "failed: red", "fail_spec");
    const l = lead(1000, { completed: [{ id: "1", subject: "K2", ts: 60 }] });
    const done = h.gather(1000, { lead: l, seenAt: 0 }).done;
    assert.deepEqual([done.total, done.counts], [10, { merged: 7, failed: 2, done: 1 }]);
    const long = Array.from({ length: 30 }, (_, i) => `queued ${i} ${"q".repeat(80)}`);
    const out = board.render({ needs: [], doing: [], next: long, done }, { updated: NOON });
    assert.ok(out.text.includes("\nDone: 10, 7 merged, 2 failed\n"), out.text);
  } finally { h.done(); }
});

// render takes gather's plain data
const HINT = "send `status` for the full board";
const size = (t) => t.replace(/\{\{c[0-9]+\}\}/g, "x".repeat(100)).length;
const lines = (word, n, len = 100) => Array.from({ length: n }, (_, i) => `${word} ${i + 1} `.padEnd(len, "."));
const doneOf = (n, len = 100) => ({ items: lines("done", Math.min(n, 6), len).map((t, i) => ({ text: t, ts: 100 - i })), total: n, counts: n ? { merged: n - 1, failed: 1 } : {} });
const data = (o = {}) => ({ needs: [], doing: [], next: [], done: doneOf(0), ...o });
const row = (id, o = {}) => ({ id, source: "permission", subject: `p · w${id}`, question: "Do you want to proceed?", card: `c${id}`, asked_at: 1000 + id, ...o });
const draw = (d, o = {}) => {
  const out = board.render(d, { updated: NOON, ...o });
  assert.ok(size(out.text) <= 1900, `${size(out.text)} characters`);
  return out;
};
const sections = (t) => t.split("\n\n");

test("the board has the four sections in order", () => {
  const button = { label: "allow", style: 2, custom_id: "ab:desk:q1:opt:0" };
  const d = data({ needs: [row(1)], doing: ["alpha: running", "job j1"], next: ["1. beta"], done: doneOf(8, 10) });
  const out = draw(d, { header: "engine stopped since 11:00", items: [{ row: d.needs[0], buttons: [button] }] });
  assert.equal(out.op, "needs_you");
  assert.equal(out.text, ["engine stopped since 11:00",
    "Needs you (1)\n1. p · w1: Do you want to proceed? · <t:1001:R> {{c1}}",
    "Doing\nalpha: running\njob j1",
    "Next\n1. beta",
    ["Done since you last wrote", ...d.done.items.map((i) => i.text), "+2 earlier"].join("\n"),
    "updated 12:00"].join("\n\n"));
  assert.equal(out.full, out.text);
  assert.deepEqual(out.rows, [[{ label: "1. allow", style: 2, custom_id: "ab:desk:q1:opt:0" }]]);
  const bare = draw(d);
  assert.ok(bare.text.startsWith("Needs you (1)\n"), bare.text);
  assert.deepEqual(bare.rows, []);
});

test("a board over 1,900 characters collapses Done to counts first", () => {
  const d = data({ doing: lines("doing", 5), next: lines("next", 8), done: doneOf(9) });
  const out = draw(d);
  assert.ok(out.text.endsWith(`\n\nDone: 9, 8 merged, 1 failed\n\n${HINT}\nupdated 12:00`), out.text);
  for (const l of [...d.doing, ...d.next]) assert.ok(out.text.includes(l), l);
  assert.ok(!out.text.includes("done 1 "), out.text);
  for (const l of [...d.doing, ...d.next, ...d.done.items.map((i) => i.text), "+3 earlier"]) assert.ok(out.full.includes(l), l);
  assert.ok(!out.full.includes(HINT) && size(out.full) > 1900);
});

test("then Next to counts, then Doing to one line per item", () => {
  const next = [...lines("next", 15), "+2 other pending tasks"];
  const two = draw(data({ doing: lines("doing", 5), next, done: doneOf(9) }));
  assert.ok(two.text.includes("\n\nNext: 15 queued, +2 other pending tasks\n\nDone: 9, "), two.text);
  for (const l of lines("doing", 5)) assert.ok(two.text.includes(l), l);
  const three = draw(data({ doing: lines("doing", 20), next: lines("next", 15), done: doneOf(9) }));
  const doing = sections(three.text)[1].split("\n");
  assert.equal(doing.length, 21);
  assert.ok(doing.slice(1).every((l) => l.length === 60 && l.endsWith("…")), doing[1]);
  assert.ok(three.text.includes("\n\nNext: 15 queued\n\n"), three.text);
});

test("Doing lines that still do not fit are cut from the end with +N more", () => {
  const out = draw(data({ doing: lines("doing", 50) }));
  const doing = sections(out.text)[1].split("\n");
  const shown = doing.length - 2; // the title and the +N line
  assert.ok(shown > 20 && shown < 50, String(shown));
  assert.equal(doing.at(-1), `+${50 - shown} more`);
  assert.ok(doing[1].startsWith("doing 1 ") && doing[shown].startsWith(`doing ${shown} `));
  assert.ok(size(out.text) > 1900 - 62, "no more lines cut than needed");
});

test("Needs you is never collapsed", () => {
  const needs = Array.from({ length: 8 }, (_, i) => row(i + 1, { question: "x".repeat(200) }));
  const out = draw(data({ needs, doing: lines("doing", 9), next: lines("next", 9), done: doneOf(9) }));
  const section = sections(out.full)[0];
  assert.equal(section.split("\n").length, 9);
  assert.equal(sections(out.text)[0], section);
  assert.ok(out.text.includes(HINT));
});

test("Needs you that leaves no room for the other sections is shown whole and alone", () => {
  const needs = Array.from({ length: 8 }, (_, i) => row(i + 1, { question: "x".repeat(200) }));
  const header = "h".repeat(1900 - size(sections(draw(data({ needs })).full)[0]) - 70);
  const out = draw(data({ needs, doing: lines("doing", 3), next: lines("next", 3), done: doneOf(3) }), { header });
  assert.equal(out.text, [header, sections(out.full)[1], `${HINT}\nupdated 12:00`].join("\n\n"));
});

test('Needs you alone over the cap shows its first lines and "+N more"', () => {
  const needs = Array.from({ length: 30 }, (_, i) => row(i + 1));
  const items = needs.map((r) => ({ row: r, buttons: [{ label: "allow", style: 2, custom_id: `ab:desk:q${r.id}:opt:0` }] }));
  const out = draw(data({ needs, doing: ["alpha: running"], next: ["1. beta"], done: doneOf(2) }), { items });
  const [section, footer, ...rest] = sections(out.text);
  assert.deepEqual([footer, rest], [`${HINT}\nupdated 12:00`, []]);
  const l = section.split("\n");
  const shown = l.length - 2; // the title and the +N line
  assert.ok(shown > 5 && shown < 30, String(shown));
  assert.equal(l[0], "Needs you (30)");
  assert.equal(l.at(-1), `+${30 - shown} more, open the board {{c${shown + 1}}}`);
  assert.equal(out.rows.length, 4);
  for (let n = 1; n <= 30; n++) assert.ok(out.full.includes(`\n${n}. p · w${n}: `), `row ${n}`);
  for (const t of ["Doing\nalpha: running", "Next\n1. beta", "Done since you last wrote"]) assert.ok(out.full.includes(t), t);
});

test("an empty question shows its source as the reason", () => {
  const out = draw(data({ needs: [row(1, { question: "  \n " }), row(2, { question: null, source: "hold", card: null })] }));
  assert.equal(sections(out.text)[0], "Needs you (2)\n1. p · w1: waits on you: permission · <t:1001:R> {{c1}}\n2. p · w2: waits on you: hold · <t:1002:R>");
});

test("Nothing needs you keeps the other sections", () => {
  assert.equal(draw(data({ doing: ["alpha: running"] })).text,
    "Nothing needs you\n\nDoing\nalpha: running\n\nNext: nothing\n\nDone since you last wrote: nothing\n\nupdated 12:00");
  assert.ok(draw(data()).text.startsWith("Nothing needs you\n\nDoing: nothing\n\n"));
});

// Two renders racing (the board's question tick and a starting engine) each write a whole board: the later file wins and
// a repeated op is an edit of the same message.
test("the same needs_you op written twice leaves one message", async () => {
  const e = tmpEnv();
  try {
    const { createBridge } = require("../../tools/discord-bridge/bridge");
    const { FakeClient } = require("../../tools/discord-bridge/test/fake-client");
    const dir = path.join(e.state, "discord", "p");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "bridge.json"), JSON.stringify({ channel: "C1", user: "U1" }));
    fs.writeFileSync(path.join(dir, ".env"), "DISCORD_BOT_TOKEN=T.x.y\n");
    const client = new FakeClient({ guildId: "G1" });
    const bridge = createBridge({ dir, client, log: () => {}, sleep: async () => {}, heartbeat: path.join(dir, "heartbeat") });
    const op = board.render(data({ doing: ["job j1"] }), { updated: NOON });
    outbox.write("p", op);
    await bridge.tick();
    outbox.write("p", op); // a second tick: two queued at once are one draw
    await bridge.tick();
    assert.deepEqual([client.callsOf("send").length, client.callsOf("edit").length], [1, 1]);
    assert.equal(client.callsOf("edit")[0].payload.content, op.text);
    assert.deepEqual(fs.readdirSync(outbox.dirOf("p")).filter((n) => n.endsWith(".json")), []);
  } finally { e.restore(); }
});

test("doing shows a plan the lead runs outside the table, with its task counts, where a spec line stands", () => {
  const h = mk();
  try {
    h.add("alpha", "running", { runner: "engine" });
    h.job("j1", "running", "w1");
    const tasks = [task(1, "Plan & run: checkout redesign", "in_progress"), task(2, "one", "completed"), task(3, "two", "pending")];
    const b = h.gather(NOON, { lead: lead(NOON, { tasks, spec_floor: 1 }) });
    assert.deepEqual(b.doing, ["alpha: running", "checkout redesign: tasks 1/2", "job j1 (w1)"]);
    assert.deepEqual(b.next, ["+1 other pending task"]);
    assert.deepEqual(h.gather(NOON, { lead: lead(NOON, { tasks }) }).doing, ["alpha: running", "checkout redesign: running", "job j1 (w1)"]);
  } finally { h.done(); }
});

test("a lead plan named by path shows its slug, and one the table has is not listed twice", () => {
  const h = mk();
  try {
    h.add("alpha", "running");
    const tasks = [task(1, `Plan & run: ${spec("alpha")}`, "in_progress"),
      task(2, "Plan & run: docs/superpowers/specs/2026-01-02-cart-design.md#part-2", "in_progress")];
    assert.deepEqual(h.gather(NOON, { lead: lead(NOON, { tasks }) }).doing, ["alpha: running", "cart-p2: running"]);
  } finally { h.done(); }
});

const parked = (h, name, o = {}) => {
  h.add(name, "awaiting_you", { runner: "engine" });
  dbm.put(h.db, "waits", { id: `w-${name}`, spec: spec(name), step: "core:park:1", kind: "needs_you", question: "go?",
    options: "approve|deny|fail", recommendation: JSON.stringify({ option: "approve", why: "w", confidence: "low" }), asked_at: 1, answered_at: null, answer: null, ...o });
};

test("a spec whose stored answer waits for its turn stands in Next before the queued specs, unnumbered", () => {
  const h = mk();
  try {
    h.add("alpha", "running", { runner: "engine" });
    parked(h, "beta", { answered_at: 5, answer: "approve" });
    parked(h, "gamma", { answered_at: 4, answer: "worker_busy" }); // closed without the user
    parked(h, "delta"); // still open
    h.add("eps", "queued");
    const b = h.gather(NOON);
    assert.deepEqual(b.next, ["gamma: resumes when its turn comes", "beta: answered approve, resumes when its turn comes", "1. eps"]);
    assert.deepEqual(b.doing.slice(0, 1), ["alpha: running"]);
    const op = board.render({ ...b, doing: Array.from({ length: 80 }, (_, i) => `doing ${i} ${"x".repeat(60)}`) }, { updated: NOON, items: [] });
    assert.match(op.text, /^Next: 3 queued$/m);
  } finally { h.done(); }
});

const HOLD = (question) => ({ id: 1, source: "hold", subject: "k2", question, asked_at: 1000, card: null });
const needsLine = (question, o = {}) => board.render({ needs: [HOLD(question)], doing: [], next: [], done: { items: [], total: 0, counts: {} } },
  { updated: NOON, items: [{ row: HOLD(question), buttons: null, ...o }] }).text.split("\n")[1];
const K2_PATH = "/Users/francisco.ruiz/agent-board/.claude/worktrees/k2-effectiveness-measure/docs/superpowers/metrics/gates/K2.md";

test("a hold's line says what it asks, with the worktree or repo prefix off its path", () => {
  assert.equal(needsLine(`Write: ${K2_PATH}`, { rule: "improve_protected:0" }),
    "1. k2: approve write to docs/superpowers/metrics/gates/K2.md (protected file) · <t:1000:R>");
  assert.equal(needsLine("Edit: /r/agent-board/claude/worker.md", { rule: "write_outside", repo: "/r/agent-board" }),
    "1. k2: approve edit of claude/worker.md (outside the worktree) · <t:1000:R>");
  assert.equal(needsLine("Bash: git push origin main", { rule: "git_push" }), "1. k2: approve git push origin main (git push) · <t:1000:R>");
  assert.equal(needsLine("Bash: cat /x/.claude/worktrees/w1/a/b.txt", { rule: "config:2" }), "1. k2: approve cat /x/.claude/worktrees/w1/a/b.txt (config hold) · <t:1000:R>");
  assert.equal(needsLine(`Write: ${K2_PATH}`), "1. k2: approve write to docs/superpowers/metrics/gates/K2.md · <t:1000:R>");
});

test("a held command is shown as written, so a delete never loses its target", () => {
  assert.equal(needsLine("Bash: rm -rf /r/agent-board/", { rule: "config:1", repo: "/r/agent-board" }),
    "1. k2: approve rm -rf /r/agent-board/ (config hold) · <t:1000:R>");
  assert.equal(needsLine("Bash: rm -rf /x/.claude/worktrees/w1/", { rule: "config:1" }),
    "1. k2: approve rm -rf /x/.claude/worktrees/w1/ (config hold) · <t:1000:R>");
});

test("the repo prefix comes off only at the start of a path", () => {
  assert.equal(needsLine("Write: /backup/r/agent-board/x.md", { rule: "write_outside", repo: "/r/agent-board" }),
    "1. k2: approve write to /backup/r/agent-board/x.md (outside the worktree) · <t:1000:R>");
});

test("a path still too long for the line loses its start, not its file name", () => {
  const deep = `Write: /Users/someone/${"a-long-directory-name/".repeat(5)}gates/K2.md`;
  assert.equal(needsLine(deep, { rule: "write_outside" }),
    "1. k2: approve write to …/a-long-directory-name/gates/K2.md (outside the worktree) · <t:1000:R>");
});

// ---- idea threads (S3 b threads, Task 15) -----------------------------------------------------------------------

const thr = (db, key, state) => dbm.put(db, "threads", { key, title: key, idea: key, state, state_since: 1, last_activity: 1, created_at: 1 });
const bare = (h) => h.gather(NOON);

test("gather counts the threads in state active only, with the cap of the watchdog's defaults", () => {
  const h = mk();
  try {
    assert.equal(bare(h).threads, null, "no thread: nothing to show");
    thr(h.db, "idea:a", "parked");
    thr(h.db, "idea:b", "opening");
    thr(h.db, "idea:c", "parking");
    assert.equal(bare(h).threads, null, "only opening, parking and parked ones: none is active");
    thr(h.db, "idea:d", "active");
    thr(h.db, "idea:e", "active");
    assert.deepEqual(bare(h).threads, { active: 2, max: require("../lib/engine/watch_caps").DEFAULTS.t_max });
  } finally { h.done(); }
});

test("the board shows `Threads: <n> of 3 active` when a thread is active, and is unchanged when none is", () => {
  const h = mk();
  try {
    const before = board.render(bare(h), { updated: NOON }).text;
    assert.doesNotMatch(before, /Threads/);
    thr(h.db, "idea:a", "parked");
    assert.equal(board.render(bare(h), { updated: NOON }).text, before);
    thr(h.db, "idea:b", "active");
    const text = board.render(bare(h), { updated: NOON }).text;
    assert.match(text, /^Threads: 1 of 3 active$/m);
    assert.equal(text.replace("Threads: 1 of 3 active\n\n", ""), before);
    assert.equal(board.render({ ...bare(h), threads: null }, { updated: NOON }).text, before);
  } finally { h.done(); }
});

test("a board that is cut to fit still shows the Threads line", () => {
  const h = mk();
  try {
    thr(h.db, "idea:b", "active");
    const data = { ...bare(h), doing: Array.from({ length: 80 }, (_, i) => `doing ${i} ${"x".repeat(60)}`) };
    const op = board.render(data, { updated: NOON });
    assert.ok(op.text.length <= 1900);
    assert.match(op.text, /^Threads: 1 of 3 active$/m);
  } finally { h.done(); }
});

// ---- spare bots (S4 d3, Task 17) -----------------------------------------------------------------------------

const SPARE_LINE = (n) => `Spare bots: ${n} left, top up at the Mac`;
// <state>/discord/_spare/<name>/spare.json as board/discord_spares.py writes it; `body` null: no spare.json yet
const spare = (e, name, body) => {
  const dir = path.join(e.state, "discord", "_spare", name);
  fs.mkdirSync(dir, { recursive: true });
  if (body !== null) fs.writeFileSync(path.join(dir, "spare.json"), typeof body === "string" ? body : JSON.stringify(body));
};
const okSpare = { app_id: "1", bot_id: "2", added: 1, state: "ok", project: "", error: "" };

test("spares: one left shows a line", () => {
  const e = tmpEnv();
  try {
    assert.equal(board.readSpares("agent-board"), 0, "no folder");
    spare(e, "spare-1", okSpare);
    spare(e, "spare-2", { ...okSpare, state: "claimed", project: "alpha" });
    spare(e, "spare-3", { ...okSpare, state: "bad" });
    spare(e, "spare-4", "{not json");
    spare(e, "spare-5", "null");
    spare(e, "spare-6", null);
    fs.writeFileSync(path.join(e.state, "discord", "_spare", ".lock"), "");
    assert.equal(board.readSpares("agent-board"), 1);
    spare(e, "spare-7", okSpare);
    assert.equal(board.readSpares("agent-board"), 2);
  } finally { e.restore(); }
  for (const n of [0, 1]) {
    const out = draw(data({ spares: n }));
    assert.ok(sections(out.text).includes(SPARE_LINE(n)), out.text);
    assert.equal(out.full, out.text);
  }
  const plain = draw(data()).text;
  for (const spares of [2, 3, null]) assert.equal(draw(data({ spares })).text, plain, String(spares));
  const h = mk();
  try {
    assert.equal(h.gather(NOON).spares, null, "not given: no line");
    assert.equal(board.gather(h.db, NOON, { config: OFF, lead: null, seenAt: null, spares: 1 }).spares, 1);
  } finally { h.done(); }
});

test("spares: another project never shows it", () => {
  const e = tmpEnv();
  try {
    spare(e, "spare-1", okSpare);
    for (const project of ["p", "alpha", "agent-board2"]) assert.equal(board.readSpares(project), null, project);
  } finally { e.restore(); }
});

test("spares: a board cut to CARD_MAX keeps the line", () => {
  const long = { needs: [], doing: lines("doing", 50), next: lines("next", 15), done: doneOf(9) };
  const needs = Array.from({ length: 30 }, (_, i) => row(i + 1, { question: "x".repeat(200) }));
  for (const d of [data({ doing: lines("doing", 5), next: lines("next", 8), done: doneOf(9) }), data(long), data({ needs })]) {
    const out = draw({ ...d, spares: 1 });
    assert.ok(out.text.includes(HINT), "this board was cut");
    assert.ok(sections(out.text).includes(SPARE_LINE(1)), out.text);
    assert.ok(sections(out.full).includes(SPARE_LINE(1)), out.full);
  }
});
