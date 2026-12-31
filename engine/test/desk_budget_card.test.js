"use strict";
// Task 14: the card of a reached budget cap offers +50% (answers approve) and Stop (answers fail); every other question
// card keeps its option words. Pure card tests, then a tap through the desk on a scratch engine (fake backend, scratch repo).
delete process.env.TC_DESK;
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "AGENT_BOARD_LEAD", "TC_SESSION", "TC_PROJECT"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv, gitRepo, homeChannel } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const queue = require("../lib/engine/queue");
const paths = require("../lib/engine/paths");
const cards = require("../lib/desk/cards");

const wait = (o) => ({ spec: "docs/superpowers/specs/2026-01-01-demo-design.md", question: "budget reached: attempts 1/1, tokens 0/100",
  recommendation: JSON.stringify({ option: "approve", why: "w", confidence: "low" }), ...o });
const labels = (c) => c.buttons.map((b) => b.label);

test("the cap card's buttons are +50% and Stop", () => {
  const c = cards.question("c1", wait({ kind: "budget", step: "core:budget:cap", options: "approve|fail" }));
  assert.deepEqual(labels(c), ["+50%", "Stop"]);
  assert.deepEqual(c.buttons.map((b) => b.custom_id), ["ab:desk:c1:opt:0", "ab:desk:c1:opt:1"]);
  assert.deepEqual(c.buttons.map((b) => b.style), [cards.STYLE.success, cards.STYLE.secondary]);
});

test("labels follow the option word, not its position", () => {
  const c = cards.question("c1", wait({ kind: "budget", step: "core:budget:cap", options: "fail|approve" }));
  assert.deepEqual(labels(c), ["Stop", "+50%"]);
});

test("the cost-unknown question keeps its option words", () => {
  const c = cards.question("c1", wait({ kind: "budget", step: "core:budget:unknown:job1", options: "approve|deny|fail" }));
  assert.deepEqual(labels(c), ["approve", "deny", "fail"]);
});

test("any other kind keeps its option words", () => {
  const c = cards.question("c1", wait({ kind: "stop_class", step: "core:stop_class", options: "approve|fail" }));
  assert.deepEqual(labels(c), ["approve", "fail"]);
});

const PROJECT = "desk-budget-test";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const A = "docs/superpowers/specs/2026-01-01-demo-design.md";
const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }];
const GREEN = { implement1: worker(report({ status: "done", commits: ["abc1234"], concerns: [] })),
  review1: worker(report({ verdict: "pass", findings: [] })), final_review: worker(report({ verdict: "pass", findings: [] })) };
const TASKS = [{ subject: "T1", description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\`` }];

// A spec with a one-attempt budget: its second job finds the cap reached and parks with the cap card.
async function capped(t) {
  const env = tmpEnv();
  homeChannel(PROJECT);
  const repo = gitRepo();
  const wt = repo.dir;
  const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true }); fs.writeFileSync(path.join(wt, rel), text); };
  w(PLAN, `# Demo plan\n\n**Spec:** ${A}\n`);
  w(`${PLAN}.tasks.json`, JSON.stringify({ tasks: TASKS }));
  w(A, "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  w("docs/superpowers/engine.json", JSON.stringify({ budget: { attempts: 1, tokens: 1000000 } }));
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: Date.UTC(2026, 0, 1, 15, 50, 0) / 1000 };
  const eng = core.start({ project: PROJECT, repo: wt, backend: fake.createBackend({ script: GREEN, now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
    integrate: () => Promise.resolve({ outcome: "kept spec-demo" }), revert: async () => {}, finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; }, desk: true });
  t.after(() => { eng.stop(); env.restore(); repo.cleanup(); });
  const q = (sql, ...a) => eng.db.prepare(sql).all(...a);
  const spec = () => q("SELECT * FROM specs WHERE id=?", A)[0];
  const step = async () => { clock.t += 5; await queue.step(eng, PROJECT); assert.equal(eng.halted, null); };
  const feed = () => fs.readFileSync(paths.feedPath(PROJECT), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.kind === "card").map((l) => l.card);
  queue.enqueue(eng.db, A, { runner: "engine", integration: "keep", push: 0, batch: "b1", worktree: wt, branch: "spec-demo", plan: PLAN }, clock.t);
  const card = () => feed().find((c) => c.type === "question" && !c.edit);
  for (let i = 0; i < 400 && !(spec() && spec().state === "awaiting_you" && card()); i++) await step();
  assert.ok(card(), "parked with the cap card");
  assert.equal(q("SELECT step FROM waits WHERE spec=?", A).at(-1).step, "core:budget:cap");
  return { eng, q, spec, step, card: card(), edits: () => feed().filter((c) => c.edit), tap(cid, sid = "900001") { inbox.insert(eng.db, { source: "button", source_id: sid, kind: "tap",
    payload: { custom_id: cid, message_id: "m", author_id: "1" } }, clock.t); } };
}

test("a tap on +50% extends the budget and a tap on Stop fails the spec", async (t) => {
  const h = await capped(t);
  assert.deepEqual(labels(h.card), ["+50%", "Stop"]);
  h.tap(h.card.buttons[0].custom_id);
  for (let i = 0; i < 10 && !h.q("SELECT 1 FROM events WHERE kind='budget_extended'").length; i++) await h.step();
  assert.equal(h.q("SELECT 1 FROM events WHERE kind='budget_extended'").length, 1);
  assert.notEqual(h.spec().state, "awaiting_you");
  assert.ok(!String(h.spec().outcome || "").startsWith("failed"));
  const shut = (x, text) => ({ id: x.card.id, type: "question", edit: true, text: `${x.card.text.split("\n")[0].replace(/^⏸/, "✅")}\n• ${text}`, buttons: [] });
  assert.deepEqual(h.edits(), [shut(h, "answered +50%")]); // mutation: name the answer word instead of the button's -> "answered approve"

  const g = await capped(t);
  g.tap(g.card.buttons[1].custom_id);
  for (let i = 0; i < 20 && !String(g.spec().outcome || "").startsWith("failed"); i++) await g.step();
  assert.ok(String(g.spec().outcome || "").startsWith("failed"), `outcome ${g.spec().outcome}`);
  assert.deepEqual(g.edits(), [shut(g, "answered Stop")]);
});

// mutation: drop the question-card `shut` in the Confirm branch -> only the Confirm card is edited and this fails
test("a typed answer closes the card of its question, and a repeated Confirm runs it once", async (t) => {
  const h = await capped(t);
  inbox.insert(h.eng.db, { source: "user", source_id: "100001", kind: "message",
    payload: { text: "approve", message_id: "501", author_id: "1", reply_card: h.card.id } }, 0);
  await h.step();
  const ask = h.q("SELECT id FROM desk_cards WHERE type='confirm'");
  assert.equal(ask.length, 1);
  const yes = `ab:desk:${ask[0].id}:confirm:${h.q("SELECT hash FROM desk_cards WHERE id=?", ask[0].id)[0].hash.slice(0, 12)}`;
  h.tap(yes, "900001");
  h.tap(yes, "900002");
  for (let i = 0; i < 10 && !h.q("SELECT 1 FROM events WHERE kind='budget_extended'").length; i++) await h.step();
  await h.step();
  assert.equal(h.q("SELECT * FROM inbox WHERE kind='signal'").length, 1);
  assert.equal(h.q("SELECT 1 FROM events WHERE kind='budget_extended'").length, 1);
  assert.deepEqual(h.edits().map((c) => [c.id, c.text.split("\n")[1], c.buttons]),
    [[ask[0].id, "• confirmed", []], [h.card.id, "• answered +50%", []]]);
  assert.ok(h.edits().every((c) => c.text.startsWith("✅")));
  assert.notEqual(h.q("SELECT used_at FROM desk_cards WHERE id=?", h.card.id)[0].used_at, null);
});
