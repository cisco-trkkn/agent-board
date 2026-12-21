"use strict";
// Change answer on a held hold answer (engine-desk-controls Task 3). A real park: the `approval` row the hook writes,
// drained by the core on the fake backend with the desk on, while the lead-run spec L holds the turn after the park.
// Taps are `button` inbox rows, as the bridge writes them. Scratch git repo, TC_ENGINE_DIR and TC_STATE only.
process.env.TC_DESK_LEADS = "";
delete process.env.TC_DESK;
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "AGENT_BOARD_LEAD", "TC_SESSION", "TC_PROJECT"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv, gitRepo, homeChannel } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const queue = require("../lib/engine/queue");
const paths = require("../lib/engine/paths");
const rebuild = require("../lib/engine/rebuild");
const desk = require("../lib/desk");

const PROJECT = "desk-change-test";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const A = "docs/superpowers/specs/2026-01-01-demo-design.md";
const L = "docs/superpowers/specs/2026-01-03-lead-design.md";
const RESUMED = "ℹ️ already resumed; nothing to change";
const WRITE = { tool: "Write", input: { file_path: "/elsewhere/x.txt", content: "x" }, rule: "write_outside", path: "/elsewhere/x.txt" };
const PUSH = { tool: "Bash", input: { command: "git push origin x" }, rule: "git_push" };
const TASKS = [{ subject: "T1", description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\`` }];

// Spec A parked on an approval hold with its card posted, then the lead-run spec L holding the turn.
async function arrange(t, call = WRITE) {
  const env = tmpEnv();
  homeChannel(PROJECT);
  const repo = gitRepo();
  const wt = repo.dir;
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true });
    fs.writeFileSync(path.join(wt, rel), text);
  };
  w(PLAN, `# Demo plan\n\n**Spec:** ${A}\n`);
  w(`${PLAN}.tasks.json`, JSON.stringify({ tasks: TASKS }));
  w(A, "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: Date.UTC(2026, 0, 1, 15, 50, 0) / 1000 };
  const eng = core.start({
    project: PROJECT, repo: wt, backend: fake.createBackend({ script: { implement1: [{ status: "busy", at: 1 }] }, now: () => clock.t }),
    now: () => clock.t, tmuxCtl: ctl, integrate: async () => ({ outcome: "kept spec-demo" }), revert: async () => {}, finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; }, desk: true,
  });
  let n = 0;
  const h = {
    eng, clock,
    async step(k = 1) { for (let i = 0; i < k; i++) { clock.t += 5; await queue.step(eng, PROJECT); } assert.equal(eng.halted, null); },
    async until(pred, what) {
      for (let i = 0; i < 400; i++) { if (pred()) return; await h.step(); }
      assert.fail(`not reached: ${what}`);
    },
    q: (sql, ...a) => eng.db.prepare(sql).all(...a),
    spec: (id) => h.q("SELECT * FROM specs WHERE id=?", id)[0],
    async tap(custom_id) {
      inbox.insert(eng.db, { source: "button", source_id: String(900000 + ++n), kind: "tap",
        payload: { custom_id, message_id: "m", author_id: "1" } }, clock.t);
      await h.step();
    },
    cards: () => { try { return fs.readFileSync(paths.feedPath(PROJECT), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.kind === "card").map((l) => l.card); } catch (_) { return []; } },
    posted: () => h.cards().filter((c) => c.type === "question" && !c.edit),
    edits: (id) => h.cards().filter((c) => c.edit && c.id === id),
    last: () => h.cards().at(-1),
    held: () => h.q("SELECT detail FROM events WHERE kind='answer_held' ORDER BY seq").map((r) => JSON.parse(r.detail).text),
    answer: () => h.q("SELECT answer FROM waits WHERE spec=?", A)[0].answer,
    signals: () => h.q("SELECT * FROM inbox WHERE kind='signal'").length,
    used: (id) => h.q("SELECT used_at FROM desk_cards WHERE id=?", id)[0].used_at,
  };
  t.after(() => { eng.stop(); env.restore(); repo.cleanup(); });
  queue.enqueue(eng.db, A, { runner: "engine", integration: "keep", push: 0, batch: "b1", worktree: wt, branch: "spec-demo", plan: PLAN }, clock.t);
  queue.enqueue(eng.db, L, { runner: "lead", integration: "keep", push: 0, batch: "b1", worktree: null, branch: null, plan: null }, clock.t);
  const job = () => h.q("SELECT id FROM jobs WHERE spec=? AND state='running'", A)[0];
  await h.until(job, "A's job at work");
  const id = crypto.randomUUID();
  inbox.insert(eng.db, { source: "approval", source_id: id, spec: A, job: job().id, kind: "hold",
    payload: { hold_id: id, tool: call.tool, input: call.input, call_hash: crypto.createHash("sha256").update(JSON.stringify(call)).digest("hex"),
      rule: call.rule, ...(call.path ? { path: call.path } : {}) } }, clock.t);
  await h.until(() => h.posted().length === 1 && h.spec(L) && h.spec(L).state === "running", "parked with its card, L at work");
  h.card = h.posted()[0];
  h.tag = h.card.buttons[0].custom_id.split(":").pop();
  h.change = `ab:desk:${h.card.id}:change:${h.tag}`;
  return h;
}

// The buttons of a fresh hold card for the same wait.
function assertHoldButtons(h, card) {
  assert.deepEqual(card.buttons.map((b) => b.custom_id), [`ab:desk:${card.id}:hold:approve:${h.tag}`, `ab:desk:${card.id}:hold:deny:${h.tag}`]);
  assert.equal(h.q("SELECT wait FROM desk_cards WHERE id=?", card.id)[0].wait, h.q("SELECT wait FROM desk_cards WHERE id=?", h.card.id)[0].wait);
}

test("a held hold answer's card keeps one Change answer button", async (t) => {
  const h = await arrange(t);
  await h.tap(h.card.buttons[0].custom_id);
  await h.step(2);
  const at = h.q("SELECT answered_at FROM waits WHERE spec=?", A)[0].answered_at;
  assert.deepEqual(h.edits(h.card.id).at(-1), { id: h.card.id, type: "question", edit: true,
    text: `${h.card.text.split("\n")[0].replace(/^⏸/, "✅")}\n• answered approve at ${new Date(at * 1000).toISOString().slice(11, 16)}Z; resumes when ${L} is done`,
    buttons: [{ label: "Change answer", style: 2, custom_id: h.change }] });
});

test("Change answer posts a fresh hold card whose tap replaces the held answer", async (t) => {
  const h = await arrange(t);
  await h.tap(h.card.buttons[0].custom_id);
  await h.tap(h.change);
  const second = h.posted()[1];
  assertHoldButtons(h, second);
  await h.tap(second.buttons[1].custom_id);
  await h.step(2);
  assert.ok(h.held().at(-1).endsWith("(replaces approve)"), h.held().at(-1));
  assert.equal(h.answer(), "deny");
  assert.equal(h.edits(second.id).at(-1).buttons[0].label, "Change answer");
  await h.tap(h.edits(second.id).at(-1).buttons[0].custom_id);
  await h.tap(h.posted()[2].buttons[0].custom_id);
  assert.ok(h.held().at(-1).endsWith("(replaces deny)"), h.held().at(-1));
  assert.equal(h.answer(), "approve");
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

test("a tap on the used first card is still stale", async (t) => {
  const h = await arrange(t);
  await h.tap(h.card.buttons[0].custom_id);
  const signals = h.signals();
  await h.tap(h.card.buttons[1].custom_id);
  assert.equal(h.last().text, "ℹ️ answered approve at 16:00Z by you on Discord");
  assert.equal(h.signals(), signals);
});

test("a second Change answer press uses the earlier fresh card", async (t) => {
  const h = await arrange(t);
  await h.tap(h.card.buttons[0].custom_id);
  await h.tap(h.change);
  const first = h.posted()[1];
  await h.tap(h.change);
  assert.deepEqual(h.edits(first.id).at(-1).buttons, []);
  assert.notEqual(h.used(first.id), null);
  assert.equal(h.used(h.posted()[2].id), null);
  const signals = h.signals();
  await h.tap(first.buttons[0].custom_id);
  assert.equal(h.last().text, "ℹ️ answered approve at 16:00Z by you on Discord");
  assert.equal(h.signals(), signals);
});

test("a git_push hold asks for Confirm on the fresh card too", async (t) => {
  const h = await arrange(t, PUSH);
  await h.tap(h.card.buttons[1].custom_id);
  await h.tap(h.change);
  const signals = h.signals();
  await h.tap(h.posted()[1].buttons[0].custom_id);
  const confirm = h.last();
  assert.equal(confirm.type, "confirm");
  assert.equal(h.signals(), signals);
  await h.tap(confirm.buttons[0].custom_id);
  assert.ok(h.held().at(-1).endsWith("(replaces deny)"), h.held().at(-1));
  assert.equal(h.answer(), "approve");
});

// Mutation: "drop the resumed check in onTap" -> the reply is "state changed; ask again".
test("a press after the spec resumed changes nothing", async (t) => {
  const h = await arrange(t);
  await h.tap(h.card.buttons[0].custom_id);
  await h.tap(h.change);
  const fresh = h.posted()[1];
  assert.equal(queue.done(h.eng.db, L, "merged abc1234", h.clock.t).rc, 0);
  await h.until(() => h.q("SELECT 1 FROM events WHERE kind='signal'").length === 1, "the held answer applied");
  await h.step(3);
  for (const c of [h.card, fresh]) {
    assert.deepEqual(h.edits(c.id).at(-1), { id: c.id, type: "question", edit: true,
      text: `${c.text.split("\n")[0].replace(/^⏸/, "✅")}\n• answered approve; resumed`, buttons: [] });
    assert.notEqual(h.used(c.id), null);
  }
  const count = h.cards().length;
  await h.step(3);
  assert.equal(h.cards().length, count, "edited once");
  const signals = h.signals();
  for (const press of [h.change, fresh.buttons[1].custom_id]) {
    await h.tap(press);
    assert.equal(h.last().text, RESUMED);
  }
  assert.equal(h.signals(), signals);
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

// Mutation: "drop the Confirm closing in onTap's change branch" -> the old Confirm flips the held deny to approve.
test("a Confirm card left pending from before a Change answer cannot replace the later answer", async (t) => {
  const h = await arrange(t, PUSH);
  await h.tap(h.card.buttons[1].custom_id);
  await h.tap(h.change);
  const fresh = h.posted()[1];
  await h.tap(fresh.buttons[0].custom_id);
  const confirm = h.last();
  assert.equal(confirm.type, "confirm");
  await h.tap(fresh.buttons[1].custom_id);
  await h.tap(h.change);
  assert.deepEqual(h.edits(confirm.id).at(-1).buttons, []);
  const signals = h.signals();
  await h.tap(confirm.buttons[0].custom_id);
  assert.equal(h.last().text, "ℹ️ answered deny at 16:00Z by you on Discord");
  assert.equal(h.signals(), signals);
  assert.equal(h.answer(), "deny");
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

// A spec that ends without its held answer applied. Only a skip can: `engine drop` is refused while the hold's job runs.
test("after a skip of a spec with a held answer its cards lose their buttons", async (t) => {
  const h = await arrange(t);
  await h.tap(h.card.buttons[0].custom_id);
  await h.tap(h.change);
  const fresh = h.posted()[1];
  inbox.insert(h.eng.db, { source: "user", source_id: "skip-1", kind: "message", payload: { text: `skip ${A}`, message_id: "s", author_id: "1" } }, h.clock.t);
  await h.step();
  await h.tap(h.last().buttons[0].custom_id);
  await h.until(() => h.spec(A).state === "done", "skip ended A");
  await h.step(3);
  for (const c of [h.card, fresh]) {
    assert.deepEqual(h.edits(c.id).at(-1), { id: c.id, type: "question", edit: true,
      text: `${c.text.split("\n")[0].replace(/^⏸/, "ℹ️")}\n• answered approve; the spec ended`, buttons: [] });
    assert.notEqual(h.used(c.id), null);
  }
  const signals = h.signals();
  for (const press of [h.change, fresh.buttons[1].custom_id]) {
    await h.tap(press);
    assert.equal(h.last().text, "ℹ️ spec ended; nothing to change");
  }
  assert.equal(h.posted().length, 2);
  assert.equal(h.signals(), signals);
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

test("the bridge accepts the change tap", () => {
  const bridge = require("../../tools/discord-bridge/lib/desk");
  assert.equal(bridge.TAP_RE.source, desk.TAP.source);
  assert.match("ab:desk:c1:change:0123456789ab", bridge.TAP_RE);
});

test("leak check: the real engine directory was not touched", () => {
  const real = path.join(os.homedir(), ".local/state/agent-board/engine");
  assert.equal(fs.existsSync(real) && fs.readdirSync(real).some((f) => f.startsWith(`${PROJECT}.`)), false);
});
