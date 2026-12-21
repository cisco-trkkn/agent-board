"use strict";
// `engine status` shows a held answer as answered (engine-keeps-going Task 14): the list, the spec view and --waiting.
// In-process core + queue.step with an injected clock, the fake backend, a scratch git repo and a scratch
// TC_ENGINE_DIR/TC_STATE; the CLI is called in process. Nothing here opens ~/.local/state/agent-board or a tmux server.
process.env.TC_DESK = "0";
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "AGENT_BOARD_LEAD", "TC_SESSION", "TC_PROJECT"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv, gitRepo } = require("./engine_helpers");
const core = require("../lib/engine/core");
const cli = require("../lib/engine/cli");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const queue = require("../lib/engine/queue");

const PROJECT = "status-answered-test";
const SPEND = "  attempts 0/60 · tokens 0/5000000";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const A = "docs/superpowers/specs/2026-01-01-demo-design.md";
const B = "docs/superpowers/specs/2026-01-02-other-design.md";
const L = "docs/superpowers/specs/2026-01-03-lead-design.md";
// a user gate: an engine spec of this plan parks before its first job
const GATED = [{ subject: "T1", description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"], userGate: true })}\n\`\`\`` }];

// an ungated plan and the jobs that take it to its integrate
const OPEN_PLAN = "docs/superpowers/plans/2026-01-04-open.md";
const UNGATED = [{ subject: "T1", description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\`` }];
const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }];
const PASS = report({ verdict: "pass", findings: [] });
const GREEN = { implement1: worker(report({ status: "done", commits: ["abc1234"], concerns: [] })), review1: worker(PASS), final_review: worker(PASS) };

// The specs in `parked` wait on the user and the lead-run spec L holds the turn.
async function arrange(t, parked = [A], o = {}) {
  const env = tmpEnv();
  const repo = gitRepo();
  const wt = repo.dir;
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true });
    fs.writeFileSync(path.join(wt, rel), text);
  };
  w(PLAN, `# Demo plan\n\n**Spec:** ${A}\n`);
  w(`${PLAN}.tasks.json`, JSON.stringify({ tasks: GATED }));
  w(A, "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  w(OPEN_PLAN, `# Open plan\n\n**Spec:** ${A}\n`);
  w(`${OPEN_PLAN}.tasks.json`, JSON.stringify({ tasks: UNGATED }));
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: Date.UTC(2026, 0, 1, 20, 0, 0) / 1000 };
  const eng = core.start({
    project: PROJECT, repo: wt, backend: fake.createBackend({ script: GREEN, now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
    integrate: o.integrate || (async () => ({ outcome: "kept spec-demo" })), revert: async () => {}, finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
  });
  t.after(() => { eng.stop(); env.restore(); repo.cleanup(); });
  for (const s of parked) {
    queue.enqueue(eng.db, s, { runner: "engine", integration: "keep", push: 0, batch: "b1", worktree: wt, branch: "spec-demo", plan: (o.plans || {})[s] || PLAN }, clock.t);
  }
  queue.enqueue(eng.db, L, { runner: "lead", integration: "keep", push: 0, batch: "b1", worktree: null, branch: null, plan: null }, clock.t);
  const spec = (id) => eng.db.prepare("SELECT * FROM specs WHERE id=?").get(id);
  const h = {
    eng, clock, spec,
    answeredText: (id) => JSON.parse(eng.db.prepare("SELECT detail FROM events WHERE spec=? AND kind='answer_held'").get(id).detail).text,
    async step() { clock.t += 5; await queue.step(eng, PROJECT); assert.equal(eng.halted, null); },
    signal: (id, answer, note) => assert.deepEqual(inbox.signal(eng.db, id, answer, note, clock.t), { rc: 0 }),
    async status(...args) {
      const out = [];
      const err = [];
      const rc = await cli.main(["status", ...args, "--project", PROJECT], { out: (s) => out.push(s), err: (s) => err.push(s), cwd: wt });
      assert.equal(rc, 0, err.join(""));
      return out;
    },
    // the list's line of one spec
    async line(id) { return (await h.status()).find((l) => l.startsWith(`${id}  `)); },
  };
  for (let i = 0; i < 400 && !(spec(L) && spec(L).state === "running"); i++) await h.step();
  assert.equal(spec(L).state, "running", "the lead-run spec at work");
  for (const s of parked) assert.equal(spec(s).state, "awaiting_you");
  return h;
}

test("the list shows a held answer as answered with the holder", async (t) => {
  const h = await arrange(t);
  h.signal(A, "approve");
  await h.step();
  assert.equal(await h.line(A), `${A}  answered (approve), waits for ${L}  -  keep${SPEND}`);
});

test("the spec view shows it too", async (t) => {
  const h = await arrange(t);
  h.signal(A, "approve");
  await h.step();
  assert.equal((await h.status(A))[0], `${A}  answered (approve), waits for ${L}  -`);
});

test("--waiting lists it as answered", async (t) => {
  const h = await arrange(t);
  h.signal(A, "approve");
  await h.step();
  assert.deepEqual(await h.status("--waiting"), [A, `  answered: approve, waits for ${L}`]);
  h.signal(A, "approve", "go on");
  await h.step();
  assert.deepEqual(await h.status("--waiting"), [A, `  answered: approve (go on), waits for ${L}`]);
});

test("an open wait still shows awaiting_you", async (t) => {
  const h = await arrange(t, [A, B]);
  h.signal(A, "approve");
  await h.step();
  assert.equal(await h.line(B), `${B}  awaiting_you  -  keep${SPEND}`);
  assert.equal((await h.status(B))[0], `${B}  awaiting_you  -`);
  const waiting = await h.status("--waiting");
  assert.deepEqual(waiting.slice(0, 3), [A, `  answered: approve, waits for ${L}`, B]);
  assert.equal(waiting.filter((l) => l.startsWith("  answered:")).length, 1);
  assert.ok(waiting.includes("  options:  approve|deny|fail"), waiting.join("\n"));
  assert.deepEqual(await h.status("--unfinished"), [A, B, L]);
});

// A parked at its integrate is integrate-only: its answer is applied at once and it integrates without holding the
// turn, ahead of L in queue order. Mutation: "the holder is the first spec at work" -> status names A.
test("an integrate-only spec that integrates is not the one waited for", async (t) => {
  let runs = 0;
  const integrate = () => (++runs === 1 ? Promise.resolve({ outcome: "parked", question: "live checkout is mid-change" }) : new Promise(() => {}));
  const h = await arrange(t, [A, B], { integrate, plans: { [A]: OPEN_PLAN } });
  h.signal(A, "approve");
  for (let i = 0; i < 400 && !(h.spec(A).state === "integrating" && runs === 2); i++) await h.step();
  assert.deepEqual([h.spec(A).state, runs, h.spec(L).state], ["integrating", 2, "running"]);
  h.signal(B, "approve");
  await h.step();
  assert.equal(h.answeredText(B), `[Engine] answered: ${B}: approve; resumes after ${L}`);
  assert.equal(await h.line(B), `${B}  answered (approve), waits for ${L}  -  keep${SPEND}`);
  assert.equal((await h.status(B))[0], `${B}  answered (approve), waits for ${L}  -`);
  assert.deepEqual(await h.status("--waiting"), [B, `  answered: approve, waits for ${L}`]);
});

// The turn is free and the tick that applies the answer has not run: no spec is named.
test("with no holder the held answer names none", async (t) => {
  const h = await arrange(t);
  h.signal(A, "approve", "go");
  await h.step();
  h.eng.db.prepare("UPDATE specs SET state='done', outcome='merged abc1234' WHERE id=?").run(L);
  assert.equal(await h.line(A), `${A}  answered (approve)  -  keep${SPEND}`);
  assert.equal((await h.status(A))[0], `${A}  answered (approve)  -`);
  assert.deepEqual(await h.status("--waiting"), [A, "  answered: approve (go)"]);
});

// As a held `fail` leaves it until the revert is done: parked, the answer applied, nothing held any more.
test("an applied answer is no longer shown as answered", async (t) => {
  const h = await arrange(t);
  h.signal(A, "approve");
  await h.step();
  assert.equal(queue.done(h.eng.db, L, "merged abc1234", h.clock.t).rc, 0);
  for (let i = 0; i < 400 && h.spec(A).state === "awaiting_you"; i++) await h.step();
  h.eng.db.prepare("UPDATE specs SET state='awaiting_you' WHERE id=?").run(A);
  assert.equal(await h.line(A), `${A}  awaiting_you  -  keep  attempts 1/60 · tokens 0/5000000`);
  assert.deepEqual(await h.status("--waiting"), ["nothing is waiting"]);
});

// ---- leak check ----------------------------------------------------------------------------------------------------

test("leak check: the real engine directory was not touched", () => {
  const real = path.join(os.homedir(), ".local/state/agent-board/engine");
  assert.equal(fs.existsSync(real) && fs.readdirSync(real).some((f) => f.startsWith(`${PROJECT}.`)), false);
});
