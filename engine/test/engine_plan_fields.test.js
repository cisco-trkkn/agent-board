"use strict";
// Task 5 (S2): each plan task carries review, patch and commit for the strategy.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");

const SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const meta = (o) => `Do it.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "mechanical", files: ["a.js"], ...o })}\n\`\`\``;
const PLAN_MD = "# Plan\n\n### Task 1: one\n\n**Patch:**\n\n```diff\n--- a/a.js\n+++ b/a.js\n@@ -1 +1 @@\n-x\n+y\n```\n\n- [ ] commit `feat(x): first`\n\n### Task 2: two\n\nnothing\n";

function mk(t, { md }) {
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "epf-"));
  fs.mkdirSync(path.join(wt, "docs/superpowers/plans"), { recursive: true });
  fs.mkdirSync(path.join(wt, "docs/superpowers/specs"), { recursive: true });
  fs.writeFileSync(path.join(wt, `${PLAN}.tasks.json`), JSON.stringify({ tasks: [{ subject: "T1", description: meta({ review: "skip" }) }, { subject: "T2", description: meta({}) }] }));
  if (md !== null) fs.writeFileSync(path.join(wt, PLAN), md);
  fs.writeFileSync(path.join(wt, SPEC), "# Demo\n\n## Design\n\nbody\n");
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: 1000 };
  const seen = [];
  const eng = core.start({
    project: "demo", repo: wt, backend: fake.createBackend({ script: {}, now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
    strategy: { decide: (state) => { seen.push(state); return []; } },
    integrate: async () => ({ outcome: "kept" }), finalize: async () => {}, revert: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
  });
  eng.addSpec({ id: SPEC, plan: PLAN, worktree: wt, branch: "spec-demo", integration: "keep", push: 0, batch: "b1" });
  t.after(() => { eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return { wt, seen, async tick(n = 6) { for (let i = 0; i < n; i++) { clock.t += 5; await eng.tick(); } } };
}

test("the strategy's state.tasks carry review, patch and commit", async (t) => {
  const h = mk(t, { md: PLAN_MD });
  await h.tick();
  assert.ok(h.seen.length > 0);
  const [a, b] = h.seen[0].tasks;
  assert.equal(a.review, "skip");
  assert.match(a.patch, /^--- a\/a\.js\n\+\+\+ b\/a\.js\n/);
  assert.equal(a.commit, "feat(x): first");
  assert.equal("review" in b, false);
  assert.equal(b.patch, null);
  assert.equal(b.commit, "chore: task 2");
});

test("a missing plan .md gives patch null and chore: task N", async (t) => {
  const h = mk(t, { md: null });
  await h.tick();
  assert.deepEqual(h.seen[0].tasks.map((x) => [x.patch, x.commit]), [[null, "chore: task 1"], [null, "chore: task 2"]]);
});

test("the plan .md is read once: an edit after the first tick changes nothing", async (t) => {
  const h = mk(t, { md: PLAN_MD });
  await h.tick(2);
  fs.writeFileSync(path.join(h.wt, PLAN), "# Plan\n\n### Task 1: one\n\nnothing\n");
  await h.tick(3);
  const last = h.seen[h.seen.length - 1];
  assert.equal(last.tasks[0].commit, "feat(x): first");
  assert.ok(last.tasks[0].patch);
});
