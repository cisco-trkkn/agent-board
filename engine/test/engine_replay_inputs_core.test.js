"use strict";
// inputs() against a database the real engine core wrote: what `decide` was given during a run (fake backend, a real
// scratch repository) is what inputs() rebuilds afterwards. All text is invented. HOME, the engine dir and the state
// dir are temp dirs, set before the engine modules load.
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv, gitRepo } = require("./engine_helpers");

for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "TC_SESSION"]) delete process.env[k];
const env = tmpEnv(); // TC_ENGINE_DIR, TC_STATE, TC_CLAUDE_JSON
const oldHome = process.env.HOME;
const home = fs.mkdtempSync(path.join(os.tmpdir(), "replay-home-"));
process.env.HOME = home;
after(() => {
  process.env.HOME = oldHome;
  fs.rmSync(home, { recursive: true, force: true });
  env.restore();
});

const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const paths = require("../lib/engine/paths");
const strategy = require("../lib/engine/strategy/spec_driven");
const { inputs } = require("../lib/replay/inputs");

const PROJECT = "replaydemo";
const SPEC = "docs/superpowers/specs/2026-01-01-lantern-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-lantern.md";
const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }, { tokens: 100 }];
const DONE = worker(report({ status: "done", commits: ["abc1234"], concerns: [] }));
const PASS = worker(report({ verdict: "pass", findings: [] }));

const PLAN_MD = `# Lantern plan

**Spec:** ${SPEC}

### Task 1: trim the wick

**Patch:**

\`\`\`diff
--- a/wick.txt
+++ b/wick.txt
@@ -1 +1 @@
-long
+short
\`\`\`

\`\`\`bash
git commit -m "fix(lantern): trim the wick"
\`\`\`

### Task 2: light it
`;

const task = (subject, file) => ({ subject,
  description: `Invented work: ${subject}.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: [file] })}\n\`\`\`` });

test("inputs() rebuilds what the real core gave decide", async (t) => {
  const repo = gitRepo();
  t.after(() => repo.cleanup());
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(repo.dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(repo.dir, rel), text);
  };
  write(".gitignore", ".superpowers/\n");
  write(SPEC, "# Lantern\n\n## Decisions\n\n- D1: keep it small.\n\n## Design\n\nbody\n");
  write(PLAN, PLAN_MD);
  write(`${PLAN}.tasks.json`, JSON.stringify({ tasks: [task("trim the wick", "wick.txt"), task("light it", "flame.txt")] }));
  write("docs/superpowers/engine.json", JSON.stringify({ retry: { bounce: { max_attempts: 4 } } })); // not the default
  repo.git("add", "-A");
  repo.git("commit", "-q", "-m", "spec and plan");
  repo.git("checkout", "-q", "-b", "spec-lantern");

  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: 1000 };
  const backend = fake.createBackend({ now: () => clock.t,
    script: { implement1: DONE, implement2: DONE, review1: PASS, review2: PASS, review: PASS, final_review: PASS } });

  const seen = []; // what decide was given, one entry per decision
  const decide = strategy.decide;
  strategy.decide = (state, event) => {
    seen.push(structuredClone({ spec: state.spec.id, seq: event.seq, events: state.events, tasks: state.tasks,
      retry: state.retry, jobs: state.jobs }));
    return decide(state, event);
  };
  t.after(() => { strategy.decide = decide; });

  const eng = core.start({ project: PROJECT, repo: repo.dir, backend, now: () => clock.t, tmuxCtl: ctl,
    integrate: async () => ({ outcome: "kept spec-lantern" }), finalize: async () => {}, revert: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; } });
  t.after(() => eng.stop());
  eng.addSpec({ id: SPEC, plan: PLAN, worktree: repo.dir, branch: "spec-lantern", integration: "keep", push: 0 });
  const state = () => eng.db.prepare("SELECT state FROM specs").get().state;
  for (let i = 0; i < 400 && state() !== "done"; i++) { clock.t += 5; await eng.tick(); }
  assert.equal(state(), "done");

  const result = inputs(paths.dbPath(PROJECT), { repo: repo.dir });
  assert.equal(result.specs.length, 1);
  const [spec] = result.specs;
  assert.equal(spec.ref, "spec-lantern");
  assert.equal(spec.retrySource, "recorded");
  assert.ok(seen.length >= 4, `only ${seen.length} decisions`);
  assert.deepStrictEqual(spec.events.map((e) => e.seq), seen.map((d) => d.seq));
  assert.equal(result.maxSeq, seen.at(-1).seq);
  const jobKey = (j) => ({ id: j.id, kind: j.kind, task: j.task, tier: j.tier }); // what decide reads of a job row
  const rebuilt = new Map(spec.jobs.map((j) => [j.id, jobKey(j)]));
  for (const [i, d] of seen.entries()) {
    assert.equal(d.spec, spec.spec.id);
    assert.deepStrictEqual(structuredClone(spec.events.slice(0, i + 1)), d.events);
    assert.deepStrictEqual(structuredClone(spec.tasks), d.tasks);
    assert.deepStrictEqual(structuredClone(spec.retry), d.retry);
    for (const j of d.jobs) assert.deepStrictEqual(rebuilt.get(j.id), jobKey(j));
  }
  // nothing under the default engine dir: every write went to TC_ENGINE_DIR
  assert.equal(fs.existsSync(path.join(home, ".local/state/agent-board/engine")), false);
  assert.ok(paths.dbPath(PROJECT).startsWith(env.root));
});
