"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const edb = require("../lib/engine/db");
const pt = require("../lib/engine/panetable");
const snapshot = require("../lib/engine/snapshot");

function mem() { const d = new DatabaseSync(":memory:"); d.exec(edb.SCHEMA); return d; }
const pane = (o) => ({ pane: "%1", session: "s", window: "claude", role: "lead", name: "lead", session_id: null, state: "prompt", teammates: [], ...o });
const snap = (ts, panes) => JSON.stringify({ ts, project: "p", limit_hold: false, panes, runs: [] });
// ctx whose run() hands out the given stdout strings in order, counting spawns.
function ctxOf(...outs) {
  const ctx = { calls: [], tick: 1, run(argv) { ctx.calls.push(argv); return { status: 0, stdout: outs[Math.min(ctx.calls.length - 1, outs.length - 1)] }; } };
  return ctx;
}

test("cached within a tick", () => {
  const ctx = ctxOf(snap(10, [pane({})]));
  const a = snapshot.read(ctx, 100);
  const b = snapshot.read(ctx, 101);
  assert.equal(ctx.calls.length, 1);
  assert.deepEqual(ctx.calls[0], ["tmux-ctl", "panes", "--json"]);
  assert.equal(a, b);
  ctx.tick = 2;
  snapshot.read(ctx, 115);
  assert.equal(ctx.calls.length, 2, "a new tick spawns again");
});

test("null on bad json, a failed spawn, and one stderr line", () => {
  const errs = [];
  const orig = process.stderr.write;
  process.stderr.write = (s) => { errs.push(String(s)); return true; };
  try {
    assert.equal(snapshot.read(ctxOf("not json"), 1), null);
    const bad = { tick: 1, run: () => ({ status: 1, stdout: "" }) };
    assert.equal(snapshot.read(bad, 1), null);
    assert.equal(snapshot.read({ tick: 1, run: () => ({ status: 0, stdout: "[]" }) }, 1), null, "not a snapshot object");
  } finally { process.stderr.write = orig; }
  assert.equal(errs.length, 3);
  assert.ok(errs.every((e) => e.endsWith("\n") && e.split("\n").length === 2 && !e.includes("engine_error")), errs.join());
});

test("older ts ignored", () => {
  const ctx = ctxOf(snap(20, [pane({ name: "new" })]), snap(10, [pane({ name: "old" })]));
  assert.equal(snapshot.read(ctx, 1).panes[0].name, "new");
  ctx.tick = 2;
  const s = snapshot.read(ctx, 2);
  assert.equal(ctx.calls.length, 2);
  assert.equal(s.panes[0].name, "new", "the older snapshot does not replace the newer one");
});

test("teammate adopted with owner", () => {
  const d = mem();
  const s = JSON.parse(snap(10, [
    pane({ pane: "%1", teammates: ["mate"] }),
    pane({ pane: "%2", window: "✦ mate", role: "teammate", name: "mate", session_id: "sid2" }),
    pane({ pane: "%3", window: "w", role: "worker", name: "wk" }),
  ]));
  snapshot.adopt(d, s, 50);
  assert.equal(pt.getPane(d, "%2").owner, "%1");
  assert.equal(pt.getPane(d, "%2").session_id, "sid2");
  assert.equal(pt.getPane(d, "%2").project, "p");
  assert.equal(pt.getPane(d, "%1").owner, null);
  assert.equal(pt.getPane(d, "%3").role, "worker");
  assert.equal(pt.getPane(d, "%3").started_at, 50);
  snapshot.adopt(d, s, 60);
  assert.equal(pt.getPane(d, "%3").started_at, 50, "a second adopt keeps the first start");
});

test("adopt takes a teammate's owner from the row, else from the lead's list", () => {
  const d = mem();
  const s = JSON.parse(snap(10, [
    pane({ pane: "%1", teammates: ["old", "mine"] }),
    pane({ pane: "%2", window: "idea-a", role: "thinker", name: "idea-a", thread: "idea:a", teammates: [] }),
    pane({ pane: "%3", window: "✦ mine", role: "teammate", name: "mine", owner: "%2" }),
    pane({ pane: "%4", window: "✦ old", role: "teammate", name: "old", owner: null }),
    pane({ pane: "%5", window: "✦ none", role: "teammate", name: "none" }),
  ]));
  snapshot.adopt(d, s, 50);
  assert.equal(pt.getPane(d, "%3").owner, "%2", "the starter named by the row");
  assert.equal(pt.getPane(d, "%4").owner, "%1", "owner null: the lead whose list names it, as before");
  assert.equal(pt.getPane(d, "%5").owner, null);
  assert.equal(pt.getPane(d, "%2").role, "thinker");
});

test("a pane absent from two snapshots is gone in the view, open in the table", () => {
  const d = mem();
  const both = snap(10, [pane({ pane: "%1" }), pane({ pane: "%2", role: "worker", name: "w" })]);
  const one = (ts) => snap(ts, [pane({ pane: "%1" })]);
  const ctx = ctxOf(both, one(20), one(30));
  const s1 = snapshot.read(ctx, 1); snapshot.adopt(d, s1, 1);
  assert.deepEqual(s1.gone, []);
  ctx.tick = 2; const s2 = snapshot.read(ctx, 2); snapshot.adopt(d, s2, 2);
  assert.deepEqual(s2.gone, [], "one miss is not gone");
  ctx.tick = 3; const s3 = snapshot.read(ctx, 3); snapshot.adopt(d, s3, 3);
  assert.deepEqual(s3.gone, ["%2"]);
  assert.equal(pt.getPane(d, "%2").closed_at, null);
});

test("real tmux-ctl panes on a scratch server", (t) => {
  const tmux = cp.spawnSync("tmux", ["-V"], { encoding: "utf8" });
  if (tmux.error || tmux.status !== 0) return t.skip("tmux is missing");
  const root = path.resolve(__dirname, "../..");
  const dir = fs.mkdtempSync(path.join("/tmp", "sn8-"));
  const sock = `sn8${process.pid}`;
  const env = { ...process.env, TMUX_TMPDIR: dir, TC_STATE: path.join(dir, "st") };
  for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS"]) delete env[k];
  const out = path.join(dir, "out.json");
  const tm = (...a) => cp.spawnSync("tmux", ["-L", sock, "-f", "/dev/null", ...a], { env, encoding: "utf8" });
  try {
    // run inside the scratch server: tmux-ctl refuses to run outside tmux
    const r = tm("new-session", "-d", "-s", "scr8", `${path.join(root, "bin/tmux-ctl")} panes --json > ${out} 2> ${out}.err; touch ${out}.done`);
    assert.equal(r.status, 0, r.stderr);
    const end = Date.now() + 20000;
    while (!fs.existsSync(`${out}.done`) && Date.now() < end) cp.spawnSync("sleep", ["0.2"]);
    assert.ok(fs.existsSync(`${out}.done`), "tmux-ctl panes finished");
    const s = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.equal(typeof s.ts, "number");
    assert.ok(Array.isArray(s.panes) && Array.isArray(s.runs));
    const ctx = { tick: 1, run: () => ({ status: 0, stdout: JSON.stringify(s) }) };
    assert.equal(snapshot.read(ctx, 1).project, s.project);
  } finally {
    tm("kill-server");
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
