"use strict";
// The card of a held answer (engine-keeps-going Task 15): an answer given while another spec holds the turn edits the
// wait's question card: its first line, the answered line, no buttons. The bridge applies `edit: true` (Task 16).
// In-process core + queue.step with the desk on, an injected clock, the fake backend, a scratch git repo and a scratch
// TC_ENGINE_DIR/TC_STATE. Nothing here opens ~/.local/state/agent-board, a tmux server or Discord.
delete process.env.TC_DESK;
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "AGENT_BOARD_LEAD", "TC_SESSION", "TC_PROJECT"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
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
const cards = require("../lib/desk/cards");
const desk = require("../lib/desk");

const PROJECT = "desk-answered-test";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const A = "docs/superpowers/specs/2026-01-01-demo-design.md";
const L = "docs/superpowers/specs/2026-01-03-lead-design.md";
const E = "docs/superpowers/specs/2025-12-31-early-design.md";
const STALE = "ℹ️ state changed; ask again";
// a user gate: an engine spec of this plan parks before its first job
const GATED = [{ subject: "T1", description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"], userGate: true })}\n\`\`\`` }];

// an ungated plan and the jobs that take it to its integrate
const OPEN_PLAN = "docs/superpowers/plans/2026-01-04-open.md";
const UNGATED = [{ subject: "T1", description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\`` }];
const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }];
const PASS = report({ verdict: "pass", findings: [] });
const GREEN = { implement1: worker(report({ status: "done", commits: ["abc1234"], concerns: [] })), review1: worker(PASS), final_review: worker(PASS) };

// Spec A parked with its question card posted; with `holder`, the lead-run spec L holds the turn. With `early`, spec E is
// queued ahead of both and parked at its first integrate; its next one never ends.
async function arrange(t, { holder = true, early = false } = {}) {
  const env = tmpEnv();
  homeChannel(PROJECT);
  const repo = gitRepo();
  const wt = repo.dir;
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true });
    fs.writeFileSync(path.join(wt, rel), text);
  };
  w(PLAN, `# Demo plan\n\n**Spec:** ${A}\n`);
  w(`${PLAN}.tasks.json`, JSON.stringify({ tasks: GATED }));
  w(A, "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  w(OPEN_PLAN, `# Open plan\n\n**Spec:** ${E}\n`);
  w(`${OPEN_PLAN}.tasks.json`, JSON.stringify({ tasks: UNGATED }));
  w(E, "# Early\n\n## Decisions\n\n- D1: keep it small.\n");
  let runs = 0;
  const integrate = () => (!early ? Promise.resolve({ outcome: "kept spec-demo" })
    : ++runs === 1 ? Promise.resolve({ outcome: "parked", question: "live checkout is mid-change" }) : new Promise(() => {}));
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
  const clock = { t: Date.UTC(2026, 0, 1, 15, 50, 0) / 1000 };
  const start = () => core.start({
    project: PROJECT, repo: wt, backend: fake.createBackend({ script: early ? GREEN : {}, now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
    integrate, revert: async () => {}, finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; }, desk: true,
  });
  let n = 0;
  const h = {
    clock, eng: start(), integrateRuns: () => runs,
    restart() { h.eng.stop(); h.eng = start(); },
    async step(k = 1) { for (let i = 0; i < k; i++) { clock.t += 5; await queue.step(h.eng, PROJECT); } assert.equal(h.eng.halted, null); },
    q: (sql, ...a) => h.eng.db.prepare(sql).all(...a),
    spec: (id) => h.q("SELECT * FROM specs WHERE id=?", id)[0],
    signal: (answer, note) => assert.deepEqual(inbox.signal(h.eng.db, A, answer, note, clock.t), { rc: 0 }),
    tap(custom_id) { inbox.insert(h.eng.db, { source: "button", source_id: String(900000 + ++n), kind: "tap",
      payload: { custom_id, message_id: "m", author_id: "1" } }, clock.t); },
    cards: () => fs.readFileSync(paths.feedPath(PROJECT), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.kind === "card").map((l) => l.card),
    edits: () => h.cards().filter((c) => c.edit),
    row: (id) => h.q("SELECT * FROM desk_cards WHERE id=?", id)[0],
    answeredEvents: () => h.q("SELECT * FROM events WHERE kind='desk' AND json_extract(detail, '$.step')='answered' ORDER BY seq"),
  };
  t.after(() => { h.eng.stop(); env.restore(); repo.cleanup(); });
  if (early) queue.enqueue(h.eng.db, E, { runner: "engine", integration: "keep", push: 0, batch: "b1", worktree: wt, branch: "spec-demo", plan: OPEN_PLAN }, clock.t);
  queue.enqueue(h.eng.db, A, { runner: "engine", integration: "keep", push: 0, batch: "b1", worktree: wt, branch: "spec-demo", plan: PLAN }, clock.t);
  if (holder) queue.enqueue(h.eng.db, L, { runner: "lead", integration: "keep", push: 0, batch: "b1", worktree: null, branch: null, plan: null }, clock.t);
  const ownCard = () => h.q("SELECT id FROM desk_cards WHERE type='question' AND spec=?", A);
  const ready = () => h.spec(A) && h.spec(A).state === "awaiting_you" && ownCard().length === 1
    && (!early || h.spec(E).state === "awaiting_you") && (!holder || (h.spec(L) && h.spec(L).state === "running"));
  for (let i = 0; i < 400 && !ready(); i++) await h.step();
  assert.ok(ready(), "parked with its card");
  h.card = h.cards().find((c) => c.id === ownCard()[0].id);
  assert.ok(h.card.buttons.length > 1);
  return h;
}

const hhmm = (s) => new Date(s * 1000).toISOString().slice(11, 16);
const answeredAt = (h) => h.q("SELECT answered_at FROM waits WHERE spec=? ORDER BY rowid DESC", A)[0].answered_at;
const editedText = (h, answer, at) => `${h.card.text.split("\n")[0].replace(/^⏸/, "✅")}\n• answered ${answer} at ${hhmm(at)}Z; resumes when ${L} is done`;

test("a held answer edits its card: no buttons, the answered line", async (t) => {
  const h = await arrange(t);
  assert.equal(h.row(h.card.id).used_at, null);
  h.signal("approve");
  await h.step();
  const at = answeredAt(h);
  assert.deepEqual(h.edits(), [{ id: h.card.id, type: "question", edit: true, text: editedText(h, "approve", at), buttons: [] }]);
  assert.equal(h.answeredEvents().length, 1);
  assert.notEqual(h.row(h.card.id).used_at, null);
  await h.step(5);
  assert.equal(h.edits().length, 1, "once");
  assert.deepEqual(rebuild.check(PROJECT).rc, 0);
});

// The tap uses the card and shuts it; the held answer then says what it waits for.
test("an answer tapped on the card edits it too", async (t) => {
  const h = await arrange(t);
  h.tap(h.card.buttons[0].custom_id);
  await h.step(3);
  const { label } = h.card.buttons[0];
  assert.deepEqual(h.edits().map((c) => [c.text, c.buttons]),
    [[`${h.card.text.split("\n")[0].replace(/^⏸/, "✅")}\n• answered ${label}`, []], [editedText(h, label, answeredAt(h)), []]]);
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

test("a tap on the edited card changes nothing", async (t) => {
  const h = await arrange(t);
  h.signal("approve");
  await h.step();
  const before = h.q("SELECT * FROM waits");
  const signals = h.q("SELECT * FROM inbox WHERE kind='signal'").length;
  h.tap(h.card.buttons[1].custom_id);
  await h.step();
  assert.equal(h.cards().at(-1).text, "ℹ️ answered approve at 15:50Z by the terminal");
  assert.equal(h.q("SELECT * FROM inbox WHERE kind='signal'").length, signals);
  assert.deepEqual(h.q("SELECT * FROM waits"), before);
  assert.equal(h.edits().length, 1);
});

test("a replaced answer edits the card again", async (t) => {
  const h = await arrange(t);
  h.signal("approve");
  await h.step();
  const first = answeredAt(h);
  h.clock.t += 120;
  h.signal("deny");
  await h.step();
  const second = answeredAt(h);
  assert.notEqual(hhmm(first), hhmm(second));
  assert.deepEqual(h.edits().map((c) => [c.id, c.text]),
    [[h.card.id, editedText(h, "approve", first)], [h.card.id, editedText(h, "deny", second)]]);
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

// Two events handled in one pass: each edit carries its own answer and time, not the wait row's latest.
test("two answers drained in one tick edit the card twice, in order", async (t) => {
  const h = await arrange(t);
  h.signal("approve");
  h.signal("deny");
  await h.step();
  assert.deepEqual(h.edits().map((c) => c.text.split("\n")[1].replace("• ", "").split(" at ")[0]), ["answered approve", "answered deny"]);
});

// E is integrate-only: answered, it integrates without holding the turn, ahead of L in queue order.
// Mutation: "the holder is the first spec at work" -> the card names E.
test("an integrate-only spec that integrates is not the one the card names", async (t) => {
  const h = await arrange(t, { early: true });
  assert.deepEqual(inbox.signal(h.eng.db, E, "approve", undefined, h.clock.t), { rc: 0 });
  for (let i = 0; i < 400 && !(h.spec(E).state === "integrating" && h.integrateRuns() === 2); i++) await h.step();
  assert.deepEqual([h.spec(E).state, h.integrateRuns(), h.spec(L).state], ["integrating", 2, "running"]);
  assert.deepEqual(h.edits(), [], "E's answer was applied at once");
  h.signal("approve");
  await h.step();
  assert.deepEqual(h.edits().map((c) => c.text), [editedText(h, "approve", answeredAt(h))]);
});

test("an answer applied at once edits nothing", async (t) => {
  const h = await arrange(t, { holder: false });
  h.signal("approve");
  await h.step(3);
  assert.equal(h.q("SELECT * FROM events WHERE kind='signal'").length, 1, "applied");
  assert.equal(h.q("SELECT * FROM events WHERE kind='answer_held'").length, 0);
  assert.deepEqual([h.edits(), h.answeredEvents()], [[], []]);
});

test("a held answer for a wait without a card edits nothing", async (t) => {
  const h = await arrange(t);
  h.eng.db.prepare("DELETE FROM desk_cards WHERE id=?").run(h.card.id);
  h.signal("approve");
  await h.step(3);
  assert.equal(h.q("SELECT * FROM events WHERE kind='answer_held'").length, 1);
  assert.deepEqual([h.edits(), h.answeredEvents()], [[], []]);
});

// Mutation: "do not advance the cursor" -> the card is edited again on every tick and after the restart.
test("a restart repeats no edit", async (t) => {
  const h = await arrange(t);
  h.signal("approve");
  await h.step();
  assert.equal(h.edits().length, 1);
  const seq = h.q("SELECT seq FROM events WHERE kind='answer_held'")[0].seq;
  assert.deepEqual(h.q("SELECT value FROM desk_state WHERE key='answered_seq'").map((r) => r.value), [String(seq)]);
  h.restart();
  await h.step(3);
  assert.equal(h.edits().length, 1);
  assert.equal(h.answeredEvents().length, 1);
  assert.equal(rebuild.check(PROJECT).rc, 0);
});

// ---- the first start after the upgrade (final review C1) -------------------------------------------------------------

// An `answer_held` event as the engine before this branch wrote it (copied from the live db, seq 4435): the whole wait row,
// no `[Engine] …; resumes after <spec>` line. With `applied`, a `signal` event for the wait follows: the answer is over.
function oldHeld(h, { applied = false } = {}) {
  const db = h.eng.db;
  const w = h.q("SELECT * FROM waits WHERE spec=?", A)[0];
  const row = { ...w, answered_at: h.clock.t, answer: "approve", note: null };
  db.prepare("UPDATE waits SET answered_at=?, answer=? WHERE id=?").run(row.answered_at, row.answer, w.id);
  const add = db.prepare("INSERT INTO events (ts, spec, job, kind, detail) VALUES (?,?,NULL,?,?)");
  add.run(h.clock.t, A, "answer_held", JSON.stringify({ rows: [{ table: "waits", row }], answer: "approve", note: null, wait: w.id,
    text: `approve (held): ${w.question}` }));
  if (applied) add.run(h.clock.t, A, "signal", JSON.stringify({ rows: [], wait: w.id }));
}
const cursor = (h) => h.q("SELECT value FROM desk_state WHERE key='answered_seq'").map((r) => Number(r.value));
const lastSeq = (h, kind) => h.q("SELECT MAX(seq) AS s FROM events WHERE kind=?", kind)[0].s;

// Mutation: "no seed: an absent cursor is 0" -> with a holder the old card is edited.
for (const holder of [true, false]) {
  test(`the first start edits no card for an old held answer, ${holder ? "with" : "without"} a holder`, async (t) => {
    const h = await arrange(t, { holder });
    oldHeld(h);
    assert.deepEqual(cursor(h), [], "the old database has no cursor");
    h.restart();
    await h.step(3);
    assert.deepEqual([h.edits(), h.answeredEvents()], [[], []]);
    assert.ok(cursor(h)[0] >= lastSeq(h, "answer_held"), "the cursor starts past the old events");
    assert.equal(h.q("SELECT used_at FROM desk_cards WHERE id=?", h.card.id)[0].used_at, null);
  });
}

// Mutation: "seed on the first desk tick, after its drain" -> the signal that waited for the engine edits nothing.
test("an answer given before the first start still edits its card", async (t) => {
  const h = await arrange(t);
  h.signal("approve");
  h.eng.db.prepare("DELETE FROM desk_state WHERE key='answered_seq'").run(); // the old database has none
  h.restart();
  await h.step();
  assert.deepEqual(h.edits().map((c) => [c.id, c.text]), [[h.card.id, editedText(h, "approve", answeredAt(h))]]);
});

// Mutation: "drop the answerable check" -> the card of an answer long applied is edited.
test("a held answer that was applied already edits nothing", async (t) => {
  const h = await arrange(t);
  h.restart();
  oldHeld(h, { applied: true });
  await h.step(3);
  assert.deepEqual([h.edits(), h.answeredEvents()], [[], []]);
});

// One desk pass on its own, outside a tick (a tick applies a held answer before the desk when the turn is free): what
// it would write, and nothing is written.
async function deskPass(h) {
  const emitted = [];
  await desk.afterDrain({ db: h.eng.db, now: () => h.clock.t, atomic: (fn) => fn(), emit: (k, d) => emitted.push(d) }, {});
  return emitted.filter((d) => d.step === "answered");
}

// Mutation: "the fallback reads the match without checking it" -> the pass throws, which halts the engine.
test("an old-format held answer with no holder to name edits nothing and does not throw", async (t) => {
  const h = await arrange(t, { holder: false });
  oldHeld(h);
  assert.deepEqual(await deskPass(h), []);
});

// Mutation: "ask for the turn's holder without leaving out the card's own spec" -> the card says it resumes after itself.
test("a card never names its own spec as the one it waits for", async (t) => {
  const h = await arrange(t);
  oldHeld(h);
  h.eng.db.prepare("UPDATE specs SET state='running', position=-1 WHERE id=?").run(A);
  assert.deepEqual((await deskPass(h)).map((d) => d.card.text.split("; ")[1]), [`resumes when ${L} is done`]);
});

// A question near the message limit is cut, never the answered line.
test("a long first line keeps the answered line whole", () => {
  const card = cards.edited("c1", "q".repeat(3000), "approve", Date.UTC(2026, 0, 1, 9, 5, 0) / 1000, "beta");
  assert.ok(Array.from(card.text).length <= 900, String(card.text.length));
  assert.ok(card.text.endsWith("…\n• answered approve at 09:05Z; resumes when beta is done"), card.text.slice(-80));
});

// ---- leak check ----------------------------------------------------------------------------------------------------

test("leak check: the real engine directory was not touched", () => {
  const real = path.join(os.homedir(), ".local/state/agent-board/engine");
  assert.equal(fs.existsSync(real) && fs.readdirSync(real).some((f) => f.startsWith(`${PROJECT}.`)), false);
});
