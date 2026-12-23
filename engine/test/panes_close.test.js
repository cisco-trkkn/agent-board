"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { tmpEnv } = require("./engine_helpers");
const edb = require("../lib/engine/db");
const pt = require("../lib/engine/panetable");
const caps = require("../lib/engine/watch_caps");
const panes = require("../lib/engine/panes");

const CAPS = { ...caps.DEFAULTS };

// A world with an injected clock (sleep advances it) and seams for tmux keys, kills and process lookup.
// `dies(world)` decides, on every lookup, whether the pid has left.
// `state`: the pane's state in the snapshot; `stateAfterAsk`: its state once the first /exit has been typed.
function world({ pid = 4242, cmd = "claude", hasPane = true, inSnap = true, dies = () => false, afterTerm, state, stateAfterAsk, tick } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec(edb.SCHEMA);
  pt.upsertPane(db, { pane: "%3", project: "p", started_at: 1 });
  const w = { t: 1000, keys: [], kills: [], cmd, pid, termed: false, reused: false, hasPane, db, reads: 0 };
  const stateNow = () => (stateAfterAsk && asks(w) >= 1 ? stateAfterAsk : state);
  w.ctx = {
    db, project: "p", caps: CAPS, ...(tick ? { tick } : {}),
    run: () => { w.reads += 1; return { status: 0, stdout: JSON.stringify({ ts: w.t, project: "p", panes: inSnap ? [{ pane: "%3", pid, window: "w", role: "worker", name: "a", session: "s", ...(stateNow() ? { state: stateNow() } : {}) }] : [] }) }; },
    clock: { now: () => w.t, sleep: async (s) => { w.t += s; } },
    tmux: (argv) => { w.keys.push(argv); },
    hasPane: () => w.hasPane,
    pidCommand: (p) => (p === w.pid && !dies(w) ? (w.reused ? "other" : w.cmd) : null),
    kill: (p, sig) => { w.kills.push([p, sig]); if (sig === "SIGTERM" && afterTerm) afterTerm(w); },
  };
  return w;
}
const asks = (w) => w.keys.filter((k) => k.join(" ").includes("/exit")).length;
const events = (w) => w.db.prepare("SELECT kind, detail FROM events").all();

test("exits on first ask", async () => {
  const w = world({ dies: (x) => asks(x) >= 1 });
  const r = await panes.close(w.ctx, "%3", w.t);
  assert.deepEqual(r, { outcome: "exited", verified: true });
  assert.equal(asks(w), 1);
  assert.deepEqual(w.kills, []);
  const row = pt.getPane(w.db, "%3");
  assert.equal(row.close_outcome, "exited");
  assert.ok(row.closed_at);
  const ev = events(w).filter((e) => e.kind === "pane_close");
  assert.equal(ev.length, 1);
});

test("retried once", async () => {
  const w = world({ dies: (x) => asks(x) >= 2 });
  const r = await panes.close(w.ctx, "%3", w.t);
  assert.equal(r.outcome, "retried");
  assert.equal(asks(w), 2);
  assert.deepEqual(w.kills, []);
  assert.ok(w.t - 1000 >= CAPS.r5_close_s, "the retry came after the first deadline");
});

test("killed by pid after retry", async () => {
  const w = world({ afterTerm: (x) => { x.pid = -1; } });
  const r = await panes.close(w.ctx, "%3", w.t);
  assert.equal(r.outcome, "killed");
  assert.equal(asks(w), 2, "two asks before any kill");
  assert.ok(w.t - 1000 >= 2 * CAPS.r5_close_s, "no kill before both deadlines");
  assert.deepEqual(w.kills, [[4242, "SIGTERM"]]);
});

test("TERM then KILL by pid, grace apart, then failed when it stays", async () => {
  const w = world();
  const r = await panes.close(w.ctx, "%3", w.t);
  assert.deepEqual(r, { outcome: "failed", verified: false });
  assert.deepEqual(w.kills, [[4242, "SIGTERM"], [4242, "SIGKILL"]]);
  assert.equal(pt.getPane(w.db, "%3").close_outcome, "failed");
});

test("kill only same command", async () => {
  const w = world({ afterTerm: (x) => { x.reused = true; } });
  const r = await panes.close(w.ctx, "%3", w.t);
  assert.equal(r.outcome, "killed");
  assert.deepEqual(w.kills, [[4242, "SIGTERM"]], "the reused pid gets no KILL");
});

test("already gone", async () => {
  const w = world({ inSnap: false, hasPane: false });
  const r = await panes.close(w.ctx, "%3", w.t);
  assert.deepEqual(r, { outcome: "exited", verified: true });
  assert.deepEqual(w.keys, []);
  assert.deepEqual(w.kills, []);
  assert.equal(pt.getPane(w.db, "%3").close_outcome, "exited");
});

// ---- a pane that shows a dialog: Enter there answers the dialog, so no key goes in ---------------------------------

for (const state of ["permission", "question"]) {
  test(`a pane in ${state} gets no /exit and no Enter: it is killed by pid at once`, async () => {
    const w = world({ state, afterTerm: (x) => { x.pid = -1; } });
    const r = await panes.close(w.ctx, "%3", w.t);
    assert.deepEqual(r, { outcome: "killed", verified: true });
    assert.deepEqual(w.keys, [], "a key went into the dialog");
    assert.deepEqual(w.kills, [[4242, "SIGTERM"]]);
    assert.ok(w.t - 1000 < CAPS.r5_close_s, "it waited for an /exit it never typed");
    assert.equal(pt.getPane(w.db, "%3").close_outcome, "killed");
  });
}

test("a pane in a dialog whose pid stays: TERM, then KILL, then failed, and still no key", async () => {
  const w = world({ state: "permission" });
  const r = await panes.close(w.ctx, "%3", w.t);
  assert.deepEqual(r, { outcome: "failed", verified: false });
  assert.deepEqual(w.keys, []);
  assert.deepEqual(w.kills, [[4242, "SIGTERM"], [4242, "SIGKILL"]]);
});

test("a pane in a dialog whose pid went to another command after TERM gets no KILL", async () => {
  const w = world({ state: "question", afterTerm: (x) => { x.reused = true; } });
  const r = await panes.close(w.ctx, "%3", w.t);
  assert.equal(r.outcome, "killed");
  assert.deepEqual(w.keys, []);
  assert.deepEqual(w.kills, [[4242, "SIGTERM"]], "the reused pid gets no KILL");
});

test("a pane in a dialog with no root pid cannot be killed by pid: failed, and no key", async () => {
  const w = world({ state: "permission", pid: 0 });
  const r = await panes.close(w.ctx, "%3", w.t);
  assert.deepEqual(r, { outcome: "failed", verified: false });
  assert.deepEqual([w.keys, w.kills], [[], []]);
});

for (const state of ["prompt", "spinner"]) {
  test(`a pane in ${state} still gets /exit`, async () => {
    const w = world({ state, dies: (x) => asks(x) >= 1 });
    const r = await panes.close(w.ctx, "%3", w.t);
    assert.deepEqual(r, { outcome: "exited", verified: true });
    assert.deepEqual(w.keys, [["send-keys", "-t", "%3", "-l", "/exit"], ["send-keys", "-t", "%3", "Enter"]]);
    assert.deepEqual(w.kills, []);
  });
}

for (const [name, tick] of [["without a tick key", undefined], ["under a caller's tick key", "wd-1@1000"]]) {
  for (const dialog of ["permission", "question"]) {
    test(`a ${dialog} dialog that opens after the first /exit gets no second one (${name}): the pane is read again, then killed by pid`, async () => {
      const w = world({ state: "spinner", stateAfterAsk: dialog, tick, afterTerm: (x) => { x.pid = -1; } });
      const r = await panes.close(w.ctx, "%3", w.t);
      assert.deepEqual(r, { outcome: "killed", verified: true });
      assert.deepEqual(w.keys, [["send-keys", "-t", "%3", "-l", "/exit"], ["send-keys", "-t", "%3", "Enter"]], "the second /exit went into the dialog");
      assert.deepEqual(w.kills, [[4242, "SIGTERM"]]);
      assert.ok(w.t - 1000 < 2 * CAPS.r5_close_s, "it waited for a second /exit it never typed");
    });
  }
}

test("a pane still at work after the first /exit gets the second one, after one more read of the panes", async () => {
  const w = world({ state: "spinner", tick: "wd-1@1000", dies: (x) => asks(x) >= 2 });
  const r = await panes.close(w.ctx, "%3", w.t);
  assert.equal(r.outcome, "retried");
  assert.equal(asks(w), 2);
  assert.equal(w.reads, 2, "one read when the close begins, one before the second /exit");
});

test("health json", () => {
  const w = world();
  const h = panes.health(w.ctx, "%3");
  assert.equal(h.snapshot.pane, "%3");
  assert.equal(h.table.pane, "%3");
});

test("health unknown pane is null on both sides", () => {
  const w = world();
  const h = panes.health(w.ctx, "%99");
  assert.deepEqual(h, { snapshot: null, table: null });
});

test("health unknown pane exit 2", async () => {
  const env = tmpEnv();
  try {
    const { main } = require("../lib/engine/cli");
    const out = []; const err = [];
    const rc = await main(["pane", "health", "%99", "--project", "px"], { out: (s) => out.push(s), err: (s) => err.push(s), cwd: env.root,
      paneCtx: { run: () => ({ status: 0, stdout: JSON.stringify({ ts: 1, project: "px", panes: [] }) }) } });
    assert.equal(rc, 2);
    assert.equal(require("node:fs").existsSync(require("../lib/engine/paths").dbPath("px")), false, "no database made");
    assert.match(err.join(""), /unknown pane %99/);
  } finally { env.restore(); }
});
