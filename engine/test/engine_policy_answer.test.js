"use strict";
// Today's path (TC_DESK=0): these tests pin the engine's own feed tiers; the desk's own tests are desk_*.test.js.
process.env.TC_DESK = "0";
// A policy approval stamps the spec with the answer (engine-keeps-going Task 4): "engine rules changed (a→b): continue
// under the new rules?" is asked once per change; the approve stamps the policy the question named, in the signal's own event.
//
// Mutations run against these tests (see the task report):
//   writeSignal stamps the engine's current policy instead of `stored`   fails "a newer change asks again, naming the newer change"
//   restamp stamps the current policy again                              fails "a newer change asks again, naming the newer change"
//   no stamp in writeSignal and restamp left alone                       fails "approve is asked once"
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const policy = require("../lib/engine/policy");

const PROJECT = "polans";
const SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const SPEC_B = "docs/superpowers/specs/2026-01-02-other-design.md";
const PLAN_B = "docs/superpowers/plans/2026-01-02-other.md";
const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const PASS = report({ verdict: "pass", findings: [] });
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }];
const BUSY = [{ status: "busy", at: 1 }];
const task = (subject) => ({ subject, description: `Do ${subject}.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\`` });
const tagOf = (raw) => `${policy.POLICY_VERSION}:${policy.policyHash({ raw }).slice(0, 8)}`;

// An engine whose config hash is set by `raw`; `restart(raw)` starts a new engine on the same state with another config.
function mk(t, o = {}) {
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "epa-"));
  for (const [sp, pl] of [[SPEC, PLAN], [SPEC_B, PLAN_B]]) {
    fs.mkdirSync(path.dirname(path.join(wt, pl)), { recursive: true });
    fs.mkdirSync(path.dirname(path.join(wt, sp)), { recursive: true });
    fs.writeFileSync(path.join(wt, `${pl}.tasks.json`), JSON.stringify({ tasks: [task("T1")] }));
    fs.writeFileSync(path.join(wt, sp), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  }
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: 1000 };
  const backend = fake.createBackend({ script: o.script || { implement1: BUSY }, now: () => clock.t });
  const h = { env, wt, clock, backend, eng: null, db: null };
  h.restart = (raw) => {
    if (h.eng) h.eng.stop();
    h.eng = core.start({ project: PROJECT, repo: wt, backend, tmuxCtl: ctl, now: () => clock.t, config: { ...policy.loadConfig(wt), raw },
      integrate: async () => ({ outcome: "merged" }), revert: async () => {}, finalize: async () => {}, tell: () => {}, notify: () => {},
      transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; } });
    h.db = h.eng.db;
  };
  Object.assign(h, {
    add: (id = SPEC, plan = PLAN) => h.eng.addSpec({ id, plan, worktree: wt, branch: "spec-" + id.length, integration: "keep", push: 0, batch: "b1" }),
    async step(n = 1) { for (let i = 0; i < n; i++) { clock.t += 5; await h.eng.tick(); assert.equal(h.eng.halted, null); } },
    async until(pred, max = 200) {
      for (let i = 0; i < max; i++) { if (pred()) return; await h.step(); }
      assert.fail(`not reached after ${max} ticks; events: ${h.events().map((e) => e.kind).join(" ")}`);
    },
    events: () => h.db.prepare("SELECT * FROM events ORDER BY seq").all().map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    of: (kind, spec = SPEC) => h.events().filter((e) => e.kind === kind && e.spec === spec),
    asks: (spec = SPEC) => h.of("awaiting_you", spec).filter((e) => e.detail.step === "core:policy"),
    spec: (id = SPEC) => h.db.prepare("SELECT * FROM specs WHERE id=?").get(id),
    signal: (answer) => assert.equal(inbox.signal(h.db, SPEC, answer, undefined, clock.t).rc, 0),
  });
  h.restart("raw-A");
  t.after(() => { h.eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return h;
}

const stampOf = (s) => `${s.policy_version}:${String(s.policy_hash).slice(0, 8)}`;

test("approve is asked once", async (t) => {
  const h = mk(t);
  h.add();
  await h.step();
  assert.equal(stampOf(h.spec()), tagOf("raw-A"));
  h.restart("raw-B"); // the config changed under the running spec
  await h.step();
  assert.equal(h.spec().state, "awaiting_you");
  assert.equal(h.asks().length, 1);
  assert.match(h.asks()[0].detail.text || h.asks()[0].detail.question, new RegExp(`\\(${tagOf("raw-A")}→${tagOf("raw-B")}\\)`));
  h.signal("approve");
  await h.step(4);
  assert.equal(h.asks().length, 1, "asked once");
  assert.equal(h.spec().state, "running");
  assert.equal(stampOf(h.spec()), tagOf("raw-B"));
});

test("a held policy approval is applied stamped", async (t) => {
  const h = mk(t);
  h.add();
  await h.step();
  h.restart("raw-B");
  await h.step();
  assert.equal(h.spec().state, "awaiting_you");
  h.add(SPEC_B, PLAN_B); // starts once the first spec is parked, and holds the turn
  await h.until(() => h.spec(SPEC_B).state === "running");
  h.signal("approve");
  await h.step();
  assert.equal(h.of("answer_held").length, 1, "the approve is held behind the running spec");
  assert.equal(h.spec().state, "awaiting_you");
  // the holder ends: the turn frees and the held answer is applied
  h.db.prepare("UPDATE specs SET state='done', outcome='merged' WHERE id=?").run(SPEC_B);
  await h.step(4);
  assert.equal(h.of("signal").length, 1);
  assert.notEqual(h.spec().state, "awaiting_you");
  assert.equal(stampOf(h.spec()), tagOf("raw-B"));
  assert.equal(h.asks().length, 1, "no second question");
});

test("a newer change asks again, naming the newer change", async (t) => {
  const h = mk(t);
  h.add();
  await h.step();
  h.restart("raw-B");
  await h.step();
  assert.equal(h.asks().length, 1);
  h.restart("raw-C"); // changed again between the question and the answer
  h.signal("approve");
  await h.step();
  assert.equal(stampOf(h.spec()), tagOf("raw-B"), "stamped with the question's policy, not the newest");
  await h.step(3);
  assert.equal(h.spec().state, "awaiting_you");
  assert.equal(h.asks().length, 2);
  assert.match(h.asks()[1].detail.question || h.asks()[1].detail.text, new RegExp(`\\(${tagOf("raw-B")}→${tagOf("raw-C")}\\)`));
  await h.step(3);
  assert.equal(h.asks().length, 2, "once for the newer change");
});

test("deny still fails the spec with failed — policy changed", async (t) => {
  const h = mk(t);
  h.add();
  await h.step();
  h.restart("raw-B");
  await h.step();
  h.signal("deny");
  await h.step();
  assert.equal(h.spec().state, "done");
  assert.equal(h.spec().outcome, "failed — policy changed");
});

test("leak check: the real engine directory was not touched", () => {
  const real = path.join(os.homedir(), ".local/state/agent-board/engine");
  assert.equal(fs.existsSync(real) && fs.readdirSync(real).some((f) => f.startsWith(`${PROJECT}.`)), false);
});
