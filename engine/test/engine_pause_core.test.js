"use strict";
// engine-desk-controls Task 5: the core honours pauses (manual, timed, pause file, lead and feed lines). In-process on the
// fake backend with an injected clock; no home channel, so the desk is off.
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
  const backend = fake.createBackend({ script: SCRIPT, now: () => clock.t });
  const notes = [];
  let n = 0;
  const startEngine = () => core.start({
    project: "demo", repo: wt, backend, now: () => clock.t, tmuxCtl: ctl,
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
    file: () => pause.readFile("demo"),
  };
  t.after(() => { h.eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return h;
}

// mutation: drop the pause check in dispatch -> a second dispatch happens and this fails
test("a pause row stops new jobs with the desk off; the running job finishes", async (t) => {
  const h = mk(t);
  h.add();
  await h.until(() => h.of("dispatched").length === 1);
  h.row("pause");
  await h.until(() => h.of("job_done").length === 1);
  await h.ticks(20);
  assert.equal(h.of("dispatched").length, 1);
  assert.equal(h.of("job_failed").length, 0);
  assert.deepEqual(h.of("engine_paused").map((e) => e.detail.text), ["[Engine] paused: by you"]);
});

test("a timed pause ends by itself: [Engine] resumed: timer", async (t) => {
  const h = mk(t);
  h.add();
  h.row("pause", { until: h.clock.t + 600 });
  await h.ticks(20);
  assert.equal(h.of("dispatched").length, 0);
  assert.equal(h.of("engine_resumed").length, 0);
  await h.until(() => h.of("dispatched").length === 1);
  const resumed = h.of("engine_resumed");
  assert.deepEqual(resumed.map((e) => [e.detail.reason, e.detail.text]), [["timer", "[Engine] resumed: timer"]]);
  assert.ok(h.clock.t >= 1600);
});

test("a resume row ends the pause: [Engine] resumed: by you", async (t) => {
  const h = mk(t);
  h.add();
  h.row("pause");
  await h.ticks(5);
  assert.equal(h.of("dispatched").length, 0);
  h.row("resume");
  await h.until(() => h.of("dispatched").length === 1);
  assert.deepEqual(h.of("engine_resumed").map((e) => e.detail.text), ["[Engine] resumed: by you"]);
});

test("the pause file follows the pause and the stop", async (t) => {
  const h = mk(t);
  assert.deepEqual([h.file().paused, h.file().stopped_by_user], [false, false]);
  h.row("pause");
  await h.ticks(1);
  assert.equal(h.file().paused, true);
  h.row("resume");
  await h.ticks(1);
  assert.equal(h.file().paused, false);
  h.eng.recordStop();
  assert.equal(h.file().stopped_by_user, true);
  h.eng.stop();
  h.eng = h.startEngine();
  assert.equal(h.file().stopped_by_user, false);
});

test("a pause row written before the engine starts holds at its start", async (t) => {
  const h = mk(t, { before: (db, clock) => inbox.insert(db, { source: "user", source_id: "pause:early", kind: "pause", payload: {} }, clock.t) });
  h.add();
  await h.ticks(20);
  assert.equal(h.of("spec_started").length, 0);
  assert.equal(h.of("dispatched").length, 0);
  assert.equal(h.of("engine_paused").length, 1);
});

test("pause events are lead lines and progress feed lines, as written", async (t) => {
  const h = mk(t);
  lead.begin("demo", h.db);
  h.row("pause");
  await h.ticks(1);
  h.row("resume");
  await h.ticks(1);
  h.db.prepare("INSERT INTO timers (id, spec, job, kind, due_at, payload, fired_at) VALUES ('usage:1', NULL, NULL, 'usage_reset', ?, NULL, NULL)").run(h.clock.t + 1);
  await h.until(() => h.of("usage_resumed").length === 1);
  const events = ["engine_paused", "engine_resumed", "usage_resumed"].map((k) => h.db.prepare("SELECT * FROM events WHERE kind=?").get(k));
  const want = ["[Engine] paused: by you", "[Engine] resumed: by you", "[Engine] resumed: limit reset"];
  assert.deepEqual(events.map((e) => feed.line("demo", e)).map((l) => [l.text, l.tier]), want.map((x) => [x, "progress"]));
  lead.publish("demo", h.db);
  const lines = fs.readFileSync(lead.leadPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l).text);
  assert.deepEqual(lines, want);
});

// mutation: post the bare "resumed" line -> these fail
// mutation: keep the manual pause under a timed one -> no dispatch, and the line says still paused
test("a timed pause replaces a manual one: the engine resumes at its end", async (t) => {
  const h = mk(t);
  h.add();
  h.row("pause");
  h.row("pause", { until: h.clock.t + 60 });
  await h.ticks(30);
  assert.deepEqual(h.of("engine_resumed").map((e) => e.detail.text), ["[Engine] resumed: timer"]);
  assert.notEqual(h.of("dispatched").length, 0);
});

test("a timed pause that ends under a later manual pause says the engine is still paused", async (t) => {
  const h = mk(t);
  h.add();
  h.row("pause", { until: h.clock.t + 60 });
  h.row("pause");
  await h.ticks(30);
  assert.deepEqual(h.of("engine_resumed").map((e) => e.detail.text), ["[Engine] resumed: timer; still paused: by you"]);
  assert.equal(h.of("dispatched").length, 0);
});

test("a usage reset under a manual pause says the engine is still paused, in the lead line too", async (t) => {
  const h = mk(t);
  lead.begin("demo", h.db);
  h.row("pause");
  await h.ticks(1);
  h.db.prepare("INSERT INTO timers (id, spec, job, kind, due_at, payload, fired_at) VALUES ('usage:1', NULL, NULL, 'usage_reset', ?, NULL, NULL)").run(h.clock.t + 1);
  await h.until(() => h.of("usage_resumed").length === 1);
  const want = "[Engine] resumed: limit reset; still paused: by you";
  assert.equal(h.of("usage_resumed")[0].detail.text, want);
  lead.publish("demo", h.db);
  const lines = fs.readFileSync(lead.leadPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l).text);
  assert.deepEqual(lines, ["[Engine] paused: by you", want]);
});
