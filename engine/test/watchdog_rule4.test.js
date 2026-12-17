"use strict";
// Watchdog rule 4, an overdue flat run is killed and its caller told (watchdog/rule4.js): real ticks on a scratch engine
// db with recording seams. The runs are the snapshot's `runs` rows (board/panes.py).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const paths = require("../lib/engine/paths");
const qr = require("../lib/engine/queue_report");
const { CAPS, P, lead, worker, teammate, world, engine, tick, fired, typed } = require("./watchdog_helpers");

const rule4 = () => require("../lib/engine/watchdog/rule4");

const CAP = 360;
const run = (o = {}) => ({ id: "%4:500", window: "✦ m1", bg_window: null, pane: "%4", pid: 500, pids: [500, 501], cpu_s: 3.5, cmd: "node --test x.js",
  chain: [], elapsed_s: 600, cap_s: CAP, candidate: true, tell: { to: "agent", name: "m1", pane: "%4" }, ...o });
const TOLD = "[Engine] killed node --test x.js after 12 min (cap 6 min) in ✦ m1: report to the lead";

// a world whose snapshot carries w.runs
function mk(t, { panes = [lead(), teammate()], runs = [run()], limit_hold = false } = {}) {
  const w = world(t, { panes, rules: [rule4()], limit_hold });
  w.runs = runs;
  w.ctx = fresh(w);
  return w;
}
// a new engine object on the same database
const fresh = (w) => engine(w, { run: () => ({ status: 0, stdout: JSON.stringify({ ts: w.t, project: P, limit_hold: w.limit_hold, panes: w.panes, runs: w.runs }) }) });
const pass = async (w, s, ctx) => { for (let i = 0; i < Math.ceil(s / CAPS.tick_s); i++) await tick(w, ctx); };
// ticks up to and including the one that sends the TERM: the first sample, then r4_flat_s more
const toTerm = async (w, ctx) => { await tick(w, ctx); await pass(w, CAPS.r4_flat_s, ctx); };
const terms = (pids) => pids.map((p) => [p, "SIGTERM"]);
const kills = (pids) => pids.map((p) => [p, "SIGKILL"]);
const logFile = () => path.join(paths.stateDir(), "watch", "kills.jsonl");
const logged = () => (fs.existsSync(logFile()) ? fs.readFileSync(logFile(), "utf8").split("\n").filter(Boolean) : []);

test("a candidate past its cap, flat for 2 min with the same PIDs, gets one SIGTERM", async (t) => {
  const w = mk(t);
  await tick(w);
  await pass(w, CAPS.r4_flat_s - CAPS.tick_s);
  assert.deepEqual(w.kills, [], "not flat for the whole 2 min yet");
  await tick(w);
  assert.deepEqual(w.kills, terms([500, 501]));
  assert.deepEqual(fired(w).map((e) => [e.rule, e.action, e.item]), [[4, "kill", "%4:500"], [4, "type", "%4:500"]]);
});

test("two snapshots 2 min apart are enough", async (t) => {
  const w = mk(t);
  await tick(w);
  w.t += CAPS.r4_flat_s - CAPS.tick_s;
  await tick(w);
  assert.deepEqual(w.kills, terms([500, 501]));
});

test("one snapshot kills nothing, however old the run", async (t) => {
  const w = mk(t, { runs: [run({ elapsed_s: 99999 })] });
  await tick(w);
  assert.deepEqual(w.kills, []);
  assert.deepEqual(fired(w), []);
});

test("a run whose CPU rose starts a new stretch", async (t) => {
  const w = mk(t);
  for (let i = 0; i < 20; i++) { w.runs = [run({ cpu_s: 3.5 + i })]; await tick(w); }
  assert.deepEqual(w.kills, []);
  // flat from the last value on: killed 2 min later
  await pass(w, CAPS.r4_flat_s);
  assert.deepEqual(w.kills, terms([500, 501]));
});

test("a changed PID set is a new stretch", async (t) => {
  const w = mk(t);
  await tick(w);
  await pass(w, CAPS.r4_flat_s - CAPS.tick_s);
  w.runs = [run({ pids: [500, 502] })];
  await pass(w, CAPS.r4_flat_s);
  assert.deepEqual(w.kills, []);
  await tick(w);
  assert.deepEqual(w.kills, terms([500, 502]));
});

test("the same PIDs in another order are the same set", async (t) => {
  const w = mk(t);
  await tick(w);
  w.runs = [run({ pids: [501, 500] })];
  await pass(w, CAPS.r4_flat_s);
  assert.deepEqual(w.kills.map((k) => k[0]).sort(), [500, 501]);
});

test("a run under its cap is left alone, and its flat time before the cap does not count", async (t) => {
  const w = mk(t, { runs: [run({ elapsed_s: CAP })] });
  await pass(w, 4 * CAPS.r4_flat_s);
  assert.deepEqual(w.kills, []);
  w.runs = [run({ elapsed_s: CAP + 1 })];
  await tick(w);
  assert.deepEqual(w.kills, []);
  await pass(w, CAPS.r4_flat_s);
  assert.deepEqual(w.kills, terms([500, 501]));
});

test("a run that is no candidate is never killed, at any age", async (t) => {
  const w = mk(t, { runs: [run({ candidate: false, elapsed_s: 10 ** 7 })] });
  // mutation: drop the candidate check -> fires
  await pass(w, 10 * CAPS.r4_flat_s);
  assert.deepEqual(w.kills, []);
  assert.deepEqual(fired(w), []);
});

test("a pane's root process is never in a kill", async (t) => {
  const w = mk(t, { runs: [run({ pids: [500, 44, 11] })] });
  await toTerm(w);
  assert.deepEqual(w.kills, terms([500]));
  await pass(w, CAPS.r4_kill_grace_s);
  assert.deepEqual(w.kills, [...terms([500]), ...kills([500])]);
  assert.equal(logged().length, 1);
});

test("SIGKILL goes after the grace to what is still there, once", async (t) => {
  const w = mk(t);
  await toTerm(w);
  w.runs = [run({ pids: [500], elapsed_s: 700 })];
  w.t += CAPS.r4_kill_grace_s - CAPS.tick_s - 1;
  await tick(w);
  assert.deepEqual(w.kills, terms([500, 501]), "one second short of the grace");
  await tick(w);
  assert.deepEqual(w.kills, [...terms([500, 501]), ...kills([500])]);
  await pass(w, 4 * CAPS.r4_flat_s);
  assert.equal(w.kills.length, 3);
});

test("a PID that joined the run after the TERM gets no SIGKILL", async (t) => {
  const w = mk(t);
  await toTerm(w);
  w.runs = [run({ pids: [500, 999] })];
  await tick(w);
  assert.deepEqual(w.kills, [...terms([500, 501]), ...kills([500])]);
});

test("nothing is sent when the run is gone, or its command changed", async (t) => {
  for (const after of [[], [run({ cmd: "make other" })], [run({ pids: [] })]]) {
    const w = mk(t);
    await toTerm(w);
    w.runs = after;
    await pass(w, 4 * CAPS.r4_kill_grace_s);
    assert.deepEqual(w.kills, terms([500, 501]), JSON.stringify(after));
  }
});

test("a reused run id with a new command is a new run", async (t) => {
  const w = mk(t);
  await toTerm(w);
  w.runs = [run({ cmd: "make other" })];
  await tick(w);
  await pass(w, CAPS.r4_flat_s);
  assert.deepEqual(w.kills.slice(2), terms([500, 501]));
});

test("a restart between TERM and KILL sends no second TERM and sends the KILL at the grace", async (t) => {
  const w = mk(t);
  await toTerm(w);
  await tick(w, fresh(w));
  assert.deepEqual(w.kills, [...terms([500, 501]), ...kills([500, 501])]);
});

test("the run's agent is told in its pane, with the exact line", async (t) => {
  const w = mk(t, { runs: [run({ elapsed_s: 750 })] });
  await toTerm(w);
  assert.deepEqual(typed(w, "%4"), [TOLD]);
  assert.deepEqual(typed(w, "%1"), []);
});

test("a run the lead owns is told to the lead", async (t) => {
  const w = mk(t, { runs: [run({ elapsed_s: 750, window: "p-bg:tests", bg_window: "tests", tell: { to: "lead", pane: null, name: null } })] });
  await toTerm(w);
  assert.deepEqual(typed(w, "%1"), ["[Engine] killed node --test x.js after 12 min (cap 6 min) in p-bg:tests, no progress: check its log."]);
  assert.deepEqual(typed(w, "%4"), []);
});

test("an agent with no known pane: the lead is told", async (t) => {
  const w = mk(t, { runs: [run({ elapsed_s: 750, tell: { to: "agent", name: "m1", pane: null } })] });
  await toTerm(w);
  assert.deepEqual(typed(w, "%1"), ["[Engine] killed node --test x.js after 12 min (cap 6 min) in ✦ m1, no progress: check its log."]);
});

test("the command in the tell is redacted before it is cut to 80", async (t) => {
  const secret = "s3cretvalue".repeat(4);
  const cmd = `deploy ${"x".repeat(50)} --token ${secret} --and-more ${"y".repeat(60)}`;
  const w = mk(t, { runs: [run({ cmd })] });
  await toTerm(w);
  const [line] = typed(w, "%4");
  const shown = /^\[Engine\] killed (.*) after \d+ min/.exec(line)[1];
  assert.equal(shown, `deploy ${"x".repeat(50)} --token *** --and-more ${"y".repeat(60)}`.slice(0, 80));
  assert.ok(!line.includes("s3cret"));
});

test("each PID sent SIGTERM is one kills.jsonl line, in the queue report's shape, redacted", async (t) => {
  const secret = "ghp_" + "a".repeat(36);
  const w = mk(t, { runs: [run({ cmd: `push ${secret}`, elapsed_s: 750, pids: [500, 501, 44] })] });
  await toTerm(w);
  const at = new Date(w.t * 1000).toISOString();
  const rows = logged().map((l) => JSON.parse(l));
  const base = { at, project: P, window: "✦ m1", bg_window: null };
  assert.deepEqual(rows, [500, 501].map((pid) => ({ ...base, pid, cmd: "push ***", cap_s: CAP, elapsed_s: 750 })));
  assert.deepEqual(qr.seenLines([logged()[0]], P, 0), [`${at} ${P} ✦ m1: killed push *** after 12 min (cap 6 min)`]);
  // the SIGKILL adds no line
  await pass(w, CAPS.r4_kill_grace_s);
  assert.equal(w.kills.length, 4);
  assert.equal(logged().length, 2);
});

test("a kill log that cannot be written does not stop the kill or its event", async (t) => {
  const w = mk(t);
  fs.writeFileSync(path.join(paths.stateDir(), "watch"), "a file where the folder goes");
  await toTerm(w);
  assert.deepEqual(w.kills, terms([500, 501]));
  assert.equal(fired(w)[0].ok, true);
  assert.ok(w.warns.some((m) => m.includes("kills.jsonl")), w.warns.join("; "));
});

test("a job's run is killed too, and a usage-limit hold does not hold the rule", async (t) => {
  const job = worker({ pane: "%7", pid: 77, window: "job1", role: "job", name: "job1" });
  const w = mk(t, { panes: [lead(), job], limit_hold: true, runs: [run({ id: "%7:500", pane: "%7", window: "job1", tell: { to: "agent", name: "job1", pane: "%7" } })] });
  await toTerm(w);
  assert.deepEqual(w.kills, terms([500, 501]));
  assert.equal(typed(w, "%7").length, 1);
  await tick(w);
  assert.equal(w.kills.length, 4);
});

test("two runs are timed apart, and a gone run's timer is dropped", async (t) => {
  const w = mk(t, { runs: [run(), run({ id: "%4:600", pid: 600, pids: [600], cpu_s: 1 })] });
  await tick(w);
  w.runs = [run()];
  await pass(w, CAPS.r4_flat_s);
  assert.deepEqual(w.kills, terms([500, 501]));
  assert.deepEqual(w.db.prepare("SELECT subject FROM watch_timers WHERE rule=4").all().map((r) => r.subject), ["%4:500"]);
});

test("the rule table lists rule 4", () => {
  assert.ok(require("../lib/engine/watchdog/rules").includes(rule4()));
});
