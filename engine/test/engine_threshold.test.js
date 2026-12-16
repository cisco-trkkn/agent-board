"use strict";
// engine-desk-controls Task 9: the usage-threshold soft pause. In-process on the fake backend with an injected clock and a
// scratch status-line tap; no home channel, so the desk is off.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const dbm = require("../lib/engine/db");
const pause = require("../lib/engine/pause");
const policy = require("../lib/engine/policy");
const feed = require("../lib/engine/feed");
const lead = require("../lib/engine/lead");

const SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";

const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const PASS = report({ verdict: "pass", findings: [] });
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }];
const task = { subject: "T1", description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\`` };
const SCRIPT = { implement1: worker(DONE), review1: worker(PASS), final_review: worker(PASS) };

function mk(t, o = {}) {
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "epause-"));
  fs.mkdirSync(path.join(wt, "docs/superpowers/plans"), { recursive: true });
  fs.mkdirSync(path.join(wt, "docs/superpowers/specs"), { recursive: true });
  fs.writeFileSync(path.join(wt, `${PLAN}.tasks.json`), JSON.stringify({ tasks: [task] }));
  fs.writeFileSync(path.join(wt, SPEC), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n\n## Design\n\nbody\n");
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: 1000 };
  const backend = fake.createBackend({ script: o.script || SCRIPT, now: () => clock.t });
  const notes = [];
  let n = 0;
  const startEngine = () => core.start({
    project: "demo", repo: wt, backend, now: () => clock.t, tmuxCtl: ctl,
    config: o.config ? { ...policy.loadConfig(wt), usage_thresholds: o.config } : undefined,
    integrate: async () => ({ outcome: "kept spec-demo" }), finalize: async () => {}, revert: async () => {},
    tell: () => {}, notify: (x) => notes.push(x), transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
  });
  if (o.before) { const db = dbm.open("demo"); o.before(db, clock); db.close(); }
  const h = {
    clock, backend, notes, startEngine,
    eng: startEngine(),
    get db() { return h.eng.db; },
    add: () => h.eng.addSpec({ id: SPEC, plan: PLAN, worktree: wt, branch: "spec-demo", integration: "keep", push: 0, batch: "b1" }),
    row: (kind, payload = {}) => inbox.insert(h.db, { source: "user", source_id: `${kind}:${++n}`, kind, payload }, clock.t),
    async ticks(k) { for (let i = 0; i < k; i++) { clock.t += 5; await h.eng.tick(); } },
    async until(pred, max = 400) {
      for (let i = 0; i < max; i++) { if (pred()) return; await h.ticks(1); }
      assert.fail(`not reached after ${max} ticks; events: ${h.events().map((e) => e.kind).join(" ")}`);
    },
    events: () => h.db.prepare("SELECT * FROM events ORDER BY seq").all().map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    of: (kind) => h.events().filter((e) => e.kind === kind),
    // the status-line tap, received now: {weekly: [used, resets_at], "5h": [used, resets_at]}
    tap(limits) {
      const dir = path.join(env.state, "statusline");
      fs.mkdirSync(dir, { recursive: true });
      const rate_limits = {};
      for (const [lim, [used_percentage, resets_at]] of Object.entries(limits)) rate_limits[pause.LIMITS[lim]] = { used_percentage, resets_at };
      fs.writeFileSync(path.join(dir, "s1.json"), JSON.stringify({ received_at: clock.t, rate_limits }));
    },
    said: (kind) => h.of(kind).map((e) => e.detail.text),
  };
  t.after(() => { h.eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return h;
}


const W65 = { config: { weekly: 65 } };
const paused65 = (used, at) => `[Engine] paused: weekly usage ${used}% (threshold 65%) until ${pause.fmt(at, 1005)}`;
const RESUMED = "[Engine] resumed: limit reset";

test("engine.json usage_thresholds loads and is checked", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ethr-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const load = (usage_thresholds) => {
    fs.mkdirSync(path.join(dir, "docs/superpowers"), { recursive: true });
    fs.writeFileSync(path.join(dir, "docs/superpowers/engine.json"), JSON.stringify({ usage_thresholds }));
    return policy.loadConfig(dir).usage_thresholds;
  };
  assert.deepEqual(policy.loadConfig(dir).usage_thresholds, {}, "no file");
  assert.deepEqual(load(undefined), {}, "no key");
  assert.deepEqual(load({ weekly: 65 }), { weekly: 65 });
  assert.deepEqual(load({ weekly: 1, "5h": 100 }), { weekly: 1, "5h": 100 });
  for (const bad of [{ weekly: 0 }, { weekly: 101 }, { "5h": 64.9 }, { weekly: "65" }, { daily: 50 }, [65], null, 65]) {
    assert.throws(() => load(bad), { message: "engine.json usage_thresholds must map weekly or 5h to a whole number 1..100" }, JSON.stringify(bad));
  }
});

test("64.9 does not trip 65; 65 pauses before a dispatch", async (t) => {
  const low = mk(t, W65);
  low.tap({ weekly: [64.9, 5000] });
  low.add();
  await low.until(() => low.of("dispatched").length === 1);
  assert.equal(low.of("usage_threshold").length, 0);
  low.eng.stop();

  const h = mk(t, W65);
  h.tap({ weekly: [65, 5000] });
  h.add();
  await h.ticks(20);
  assert.equal(h.of("dispatched").length, 0);
  assert.equal(h.of("spec_started").length, 0);
  assert.deepEqual(h.said("usage_threshold"), [paused65(65, 5000)]);
});

// mutation: make the threshold pause fail or close the running job -> the job_done / job_failed assertions fail
test("crossing mid-job posts at once and the job still finishes", async (t) => {
  const h = mk(t, { ...W65, script: { ...SCRIPT, implement1: [{ status: "busy", at: 1 }, { report: DONE, at: 60 }, { status: "ready", at: 61 }] } });
  h.tap({ weekly: [10, 5000] });
  h.add();
  await h.until(() => h.of("dispatched").length === 1);
  h.tap({ weekly: [66, 5000] });
  await h.ticks(1);
  assert.deepEqual(h.said("usage_threshold"), ["[Engine] pausing after the running job: weekly usage 66% (threshold 65%)"]);
  assert.equal(h.backend.calls.filter((c) => c.method === "close").length, 0);
  await h.until(() => h.of("job_done").length === 1);
  await h.ticks(20);
  assert.equal(h.of("job_failed").length, 0);
  assert.equal(h.of("dispatched").length, 1);
  assert.equal(h.of("usage_threshold").length, 1);
});

async function pausedAt5000(t) {
  const h = mk(t, W65);
  h.tap({ weekly: [70, 5000] });
  h.add();
  await h.ticks(3);
  assert.equal(h.of("usage_threshold").length, 1);
  return h;
}

test("after the reset: a tap below the threshold resumes", async (t) => {
  const h = await pausedAt5000(t);
  h.clock.t = 5001;
  h.tap({ weekly: [3, 90000] });
  await h.until(() => h.of("dispatched").length === 1, 5);
  assert.deepEqual(h.said("engine_resumed"), [RESUMED]);
});

test("after the reset: with no tap the engine resumes after 900 s", async (t) => {
  const h = await pausedAt5000(t);
  h.clock.t = 5880;
  await h.ticks(4); // 5900: still waiting for a tap
  assert.equal(h.of("engine_resumed").length, 0);
  assert.equal(h.of("dispatched").length, 0);
  await h.until(() => h.of("dispatched").length === 1, 5);
  assert.deepEqual(h.said("engine_resumed"), [RESUMED]);
});

// board/engine_pause.quiet reads a past `until` as run out and lets the lead-idle nag fire during the pause
test("a threshold pause held past its reset writes no past until in the pause file", async (t) => {
  const h = await pausedAt5000(t);
  assert.equal(pause.readFile("demo").until, 5000);
  const held = () => { const f = pause.readFile("demo"); assert.deepEqual([f.paused, f.until], [true, null]); };
  h.clock.t = 5001; // no tap since the reset
  await h.ticks(1);
  held();
  h.clock.t = 6000;
  h.tap({ weekly: [70, 5000] }); // a tap still over, still naming the old reset
  await h.ticks(1);
  held();
  assert.equal(h.of("dispatched").length, 0);
});

test("after the reset: a tap still over holds until the next reset", async (t) => {
  const h = await pausedAt5000(t);
  h.clock.t = 5001;
  h.tap({ weekly: [70, 20000] });
  await h.ticks(3);
  h.clock.t = 8000;
  await h.ticks(3);
  assert.equal(h.of("dispatched").length, 0);
  assert.equal(h.of("engine_resumed").length, 0);
  assert.equal(h.of("usage_threshold").length, 2);
  h.clock.t = 20001;
  h.tap({ weekly: [3, 90000] });
  await h.until(() => h.of("dispatched").length === 1, 5);
});

// mutation: emit on every `start` of pause.check -> one line per tick and this fails
test("a tap whose reset is already past posts one pause line, not one per tick", async (t) => {
  const h = mk(t, W65);
  h.tap({ weekly: [70, 900] });
  h.add();
  await h.ticks(10);
  assert.equal(h.of("usage_threshold").length, 1);
  assert.equal(h.of("dispatched").length, 0);
});

test("resume overrides a threshold pause until the reset", async (t) => {
  const h = mk(t, W65);
  h.tap({ weekly: [90, 5000] });
  h.add();
  await h.ticks(3);
  h.row("resume");
  await h.until(() => h.of("dispatched").length === 2);
  assert.equal(h.of("usage_threshold").length, 1);
  h.clock.t = 5001;
  h.tap({ weekly: [90, 20000] });
  await h.ticks(1);
  assert.equal(h.of("usage_threshold").length, 2);
});

// mutation: drop the w.resets_at <= over check in pause.check -> the old tap pauses again and nothing is dispatched
test("resume during the post-reset wait holds against the tap from before the reset", async (t) => {
  const h = mk(t, W65);
  h.tap({ weekly: [10, 5000] });
  h.add();
  h.clock.t = 4500;
  h.tap({ weekly: [70, 5000] }); // still fresh (900 s) after the reset
  await h.ticks(3);
  assert.equal(h.of("usage_threshold").length, 1);
  h.clock.t = 5001;
  h.row("resume");
  await h.until(() => h.of("dispatched").length === 1, 5);
  assert.deepEqual(h.said("engine_resumed"), ["[Engine] resumed: by you"]);
  assert.equal(h.of("usage_threshold").length, 1);
  h.tap({ weekly: [70, 20000] }); // the next window is watched again
  await h.ticks(1);
  assert.equal(h.of("usage_threshold").length, 2);
});

test("both limits over wait for the later reset",async (t) => {
  const h = mk(t, { config: { weekly: 65, "5h": 50 } });
  h.tap({ weekly: [70, 8000], "5h": [60, 4000] });
  h.add();
  await h.ticks(3);
  assert.equal(h.of("usage_threshold").length, 2);
  h.clock.t = 4001;
  h.tap({ weekly: [70, 8000], "5h": [1, 22000] });
  await h.ticks(5);
  assert.equal(h.of("dispatched").length, 0);
  assert.equal(h.of("engine_resumed").length, 1);
  assert.match(h.said("engine_resumed")[0], /^\[Engine\] resumed: limit reset; still paused: weekly usage 70% \(threshold 65%\) until /);
  h.clock.t = 8001;
  h.tap({ weekly: [2, 90000], "5h": [2, 22000] });
  await h.until(() => h.of("dispatched").length === 1, 5);
  assert.equal(h.said("engine_resumed")[1], RESUMED);
});

test("no fresh tap: one usage_unknown per engine start and no pause", async (t) => {
  const h = mk(t, W65);
  h.add();
  await h.until(() => h.of("dispatched").length === 1);
  await h.ticks(2);
  assert.equal(h.of("usage_unknown").length, 1);
  assert.equal(h.of("usage_threshold").length, 0);
  h.eng.stop();
  h.eng = h.startEngine();
  await h.ticks(2);
  assert.equal(h.of("usage_unknown").length, 2);
});

test("a threshold row sets the runtime value, survives a restart, and off clears the pause", async (t) => {
  const h = mk(t);
  h.tap({ "5h": [60, 5000] });
  h.row("threshold", { at: 50, window: "5h" });
  await h.ticks(1);
  h.add();
  await h.ticks(5);
  assert.equal(h.of("dispatched").length, 0);
  h.eng.stop();
  h.eng = h.startEngine();
  await h.ticks(5);
  assert.equal(h.db.prepare("SELECT value FROM desk_state WHERE key='threshold:5h'").get().value, "50");
  assert.equal(h.of("dispatched").length, 0);
  h.row("threshold", { at: "off", window: "5h" });
  await h.ticks(1); // the row is applied
  await h.ticks(1); // and the next tick clears the pause
  assert.deepEqual(h.said("engine_resumed"), ["[Engine] resumed: by you"]);
  await h.until(() => h.of("dispatched").length === 1, 5);
});

// mutation: check thresholds only at the top of the tick -> the job is dispatched in the row's own tick
test("a threshold row applied in a tick holds that tick's dispatch", async (t) => {
  const h = mk(t);
  h.tap({ weekly: [60, 5000] });
  h.add();
  await h.until(() => h.of("spec_started").length === 1);
  const before = h.of("dispatched").length;
  h.row("pause");
  await h.until(() => h.of("job_done").length === before);
  h.row("resume");
  h.row("threshold", { at: 50, window: "weekly" });
  await h.ticks(3);
  assert.equal(h.of("dispatched").length, before);
});

test("a bad threshold row is dropped", async (t) => {
  const h = mk(t);
  for (const p of [{ at: 0, window: "weekly" }, { at: 101, window: "weekly" }, { at: 50, window: "1h" }, {}]) h.row("threshold", p);
  await h.ticks(1);
  assert.equal(h.of("threshold_set").length, 0);
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM desk_state WHERE key LIKE 'threshold:%'").get().n, 0);
});

test("a threshold pause line is a lead line and a progress feed line, as written", async (t) => {
  const h = mk(t, W65);
  lead.begin("demo", h.db);
  h.tap({ weekly: [65, 5000] });
  await h.ticks(1);
  const e = h.db.prepare("SELECT * FROM events WHERE kind='usage_threshold'").get();
  const l = feed.line("demo", e);
  assert.deepEqual([l.text, l.tier], [paused65(65, 5000), "progress"]);
  lead.publish("demo", h.db);
  const lines = fs.readFileSync(lead.leadPath("demo"), "utf8").trim().split("\n").map((x) => JSON.parse(x).text);
  assert.deepEqual(lines, [paused65(65, 5000)]);
});
