"use strict";
// A hold's card has Approve and Deny buttons (engine-keeps-going Task 9). A real park: the `approval` row the hook writes,
// drained by the core on the fake backend, with the desk on. Taps are `button` inbox rows, as the bridge writes them.
//
// Mutations run against these tests (each made the named test fail; see the task report):
//   skip the tag comparison in onTap     fails "a tap on an old hold card after the call changed approves nothing"
//   skip the used_at check in onTap      fails "two taps on one card answer once"
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv, homeChannel } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const actions = require("../lib/desk/actions");
const schema = require("../lib/desk/schema");

const SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const HELD = "demo:implement1:1";
const RESUMED = "demo:implement1:2";
const STALE = "ℹ️ state changed; ask again";
// the closing line of the first wait's row (the clock starts at the real time, so the time is read from the wait)
const closedLine = (h, answer, by) => {
  const at = h.db.prepare("SELECT answered_at FROM waits ORDER BY rowid LIMIT 1").get().answered_at;
  return `ℹ️ answered ${answer} at ${new Date(at * 1000).toISOString().slice(11, 16)}Z by ${by}`;
};
const BUSY = [{ status: "busy", at: 1 }];
const tagOf = (waitId, callHash) => crypto.createHash("sha256").update(`${waitId}\n${callHash}`).digest("hex");

function mk(t) {
  const env = tmpEnv();
  homeChannel("demo");
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "edeskhold-"));
  fs.mkdirSync(path.join(wt, "docs/superpowers/plans"), { recursive: true });
  fs.writeFileSync(path.join(wt, `${PLAN}.tasks.json`), JSON.stringify({ tasks: [{ subject: "T1",
    description: "Do T1.\n\n```json:metadata\n" + JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] }) + "\n```" }] }));
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, `#!/bin/sh\necho "$@" >> "${env.root}/ctl.log"\necho fresh\nexit 0\n`, { mode: 0o755 });
  const clock = { t: Math.floor(Date.now() / 1000) };
  const eng = core.start({ project: "demo", repo: wt, backend: fake.createBackend({ script: { implement1: BUSY }, now: () => clock.t }), tmuxCtl: ctl,
    now: () => clock.t, integrate: async () => ({ outcome: "merged" }), revert: async () => {}, finalize: async () => {}, tell: () => {}, notify: () => {},
    transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; }, desk: true });
  const db = eng.db;
  let n = 0;
  const h = { env, wt, clock, eng, db,
    async step(k = 1) { for (let i = 0; i < k; i++) { clock.t += 5; await eng.tick(); } },
    async until(pred, max = 200) { for (let i = 0; i < max; i++) { if (pred()) return; await h.step(); } assert.fail("not reached"); },
    q: (sql, ...a) => db.prepare(sql).all(...a),
    running: (id) => { const j = db.prepare("SELECT state FROM jobs WHERE id=?").get(id); return !!j && j.state === "running"; },
    // the row the hook writes for a stop-class call of the running job
    hold(job, call) {
      const id = crypto.randomUUID();
      inbox.insert(db, { source: "approval", source_id: id, spec: SPEC, job, kind: "hold",
        payload: { hold_id: id, tool: call.tool, input: call.input, call_hash: crypto.createHash("sha256").update(JSON.stringify(call)).digest("hex"),
          rule: call.rule, ...(call.path ? { path: call.path } : {}) } }, clock.t);
      return id;
    },
    tap(custom_id, source_id) { inbox.insert(db, { source: "button", source_id: source_id || String(900000 + ++n), kind: "tap",
      payload: { custom_id, message_id: "m", author_id: "1" } }, clock.t); },
    say(text) { inbox.insert(db, { source: "user", source_id: String(100000 + ++n), kind: "message",
      payload: { text, message_id: String(500 + n), author_id: "1", reply_card: null } }, clock.t); },
    cards: () => { try { return fs.readFileSync(paths.feedPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.kind === "card").map((l) => l.card); } catch (_) { return []; } },
    questions: () => h.cards().filter((c) => c.type === "question"),
    last: () => h.cards().at(-1),
    signals: () => h.q("SELECT * FROM inbox WHERE kind='signal'"),
  };
  eng.addSpec({ id: SPEC, plan: PLAN, worktree: wt, branch: "spec-demo", integration: "keep", push: 0, batch: "b1" });
  t.after(() => { eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return h;
}
const WRITE = { tool: "Write", input: { file_path: "/elsewhere/x.txt", content: "x" }, rule: "write_outside", path: "/elsewhere/x.txt" };
const BASH = { tool: "Bash", input: { command: "rm -rf /elsewhere" }, rule: "rm_recursive_outside" };
const OTHER = { tool: "Write", input: { file_path: "/elsewhere/y.txt", content: "y" }, rule: "write_outside", path: "/elsewhere/y.txt" };

async function parked(t, call = WRITE) {
  const h = mk(t);
  await h.until(() => h.running(HELD));
  const id = h.hold(HELD, call);
  await h.until(() => h.questions().length === 1);
  return { h, id, card: h.questions()[0] };
}
const wait = (h) => inbox.openWaitFor(h.db, SPEC);
const callHash = (h) => JSON.parse(h.q("SELECT detail FROM events WHERE kind='awaiting_you' ORDER BY seq DESC")[0].detail).stored.call_hash;

test("a hold card carries Approve and Deny bound to the wait and the call hash", async (t) => {
  const { h, card } = await parked(t);
  const w = wait(h);
  const full = tagOf(w.id, callHash(h));
  assert.deepEqual(card.buttons.map((b) => [b.label, b.style, b.custom_id]), [
    ["Approve", 3, `ab:desk:${card.id}:hold:approve:${full.slice(0, 12)}`],
    ["Deny", 2, `ab:desk:${card.id}:hold:deny:${full.slice(0, 12)}`]]);
  assert.ok(!card.text.includes("not from Discord"), card.text);
  assert.match(card.text, /Write: \/elsewhere\/x\.txt/);
  const row = h.db.prepare("SELECT * FROM desk_cards WHERE id=?").get(card.id);
  assert.deepEqual({ hash: row.hash, wait: row.wait, options: row.options, type: row.type }, { hash: full, wait: w.id, options: "approve|deny", type: "question" });
});

test("Approve on a write hold answers at once", async (t) => {
  const { h, card } = await parked(t);
  h.tap(card.buttons[0].custom_id);
  await h.step();
  assert.equal(h.last().text, "ℹ️ answered demo: approve");
  const sigs = h.signals();
  assert.equal(sigs.length, 1);
  assert.deepEqual(JSON.parse(sigs[0].payload), { answer: "approve", note: "from Discord", wait: h.q("SELECT id FROM waits ORDER BY rowid LIMIT 1")[0].id });
  assert.notEqual(h.db.prepare("SELECT used_at FROM desk_cards WHERE id=?").get(card.id).used_at, null);
  await h.step(3);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM holds")[0].n, 1); // the pass, as for `engine signal`
});

// mutation: leave `card: shut(…)` out of the hold branch's emit -> no edit and this fails
test("an Approve tap takes the buttons off its card", async (t) => {
  const { h, card } = await parked(t);
  h.tap(card.buttons[0].custom_id);
  await h.step();
  assert.deepEqual(h.cards().filter((c) => c.edit), [{ id: card.id, type: "question", edit: true, buttons: [],
    text: `${card.text.split("\n")[0].replace(/^⏸/, "✅")}\n• answered approve` }]);
});

test("Deny answers at once with no pass", async (t) => {
  const { h, card } = await parked(t, BASH);
  h.tap(card.buttons[1].custom_id);
  await h.step();
  assert.equal(h.last().text, "ℹ️ answered demo: deny");
  assert.deepEqual(JSON.parse(h.signals()[0].payload), { answer: "deny", note: "from Discord", wait: h.q("SELECT id FROM waits ORDER BY rowid LIMIT 1")[0].id });
  await h.step(3);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM holds")[0].n, 0);
});

test("two taps on one card answer once", async (t) => {
  const { h, card } = await parked(t);
  h.tap(card.buttons[0].custom_id);
  h.tap(card.buttons[1].custom_id);
  await h.step();
  assert.equal(h.signals().length, 1);
  assert.deepEqual(JSON.parse(h.signals()[0].payload).answer, "approve");
  assert.equal(h.last().text, STALE);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM events WHERE kind='signal'")[0].n, 1);
});

test("a tap on an old hold card after the call changed approves nothing", async (t) => {
  const { h, card: first } = await parked(t);
  h.signal = () => inbox.signal(h.db, SPEC, "deny", "terminal", h.clock.t);
  assert.equal(h.signal().rc, 0);
  await h.until(() => h.running(RESUMED)); // the denied worker goes on and makes a different held call
  h.hold(RESUMED, OTHER);
  await h.until(() => h.questions().length === 2);
  const second = h.questions()[1];
  const before = h.signals().length;
  h.tap(first.buttons[0].custom_id);
  await h.step();
  assert.equal(h.last().text, closedLine(h, "deny", "the terminal"));
  // another card's tag on the first card's id
  const tag2 = second.buttons[0].custom_id.split(":").pop();
  h.tap(`ab:desk:${first.id}:hold:approve:${tag2}`);
  await h.step();
  assert.equal(h.last().text, closedLine(h, "deny", "the terminal"));
  // the second card's own tag on the second card's id, but the first card's tag on it
  const tag1 = first.buttons[0].custom_id.split(":").pop();
  h.tap(`ab:desk:${second.id}:hold:approve:${tag1}`);
  await h.step();
  assert.equal(h.last().text, STALE);
  assert.equal(h.signals().length, before);
  assert.equal(h.db.prepare("SELECT used_at FROM desk_cards WHERE id=?").get(second.id).used_at, null);
});

test("a redelivered interaction is one row", async (t) => {
  const { h, card } = await parked(t);
  h.tap(card.buttons[0].custom_id, "777");
  h.tap(card.buttons[0].custom_id, "777");
  assert.equal(h.q("SELECT COUNT(*) AS n FROM inbox WHERE source='button'")[0].n, 1);
  await h.step();
  assert.equal(h.signals().length, 1);
  h.tap(card.buttons[0].custom_id, "778");
  await h.step();
  assert.equal(h.last().text, closedLine(h, "approve", "you on Discord"));
  assert.equal(h.signals().length, 1);
});

test("typed text never answers a hold", async (t) => {
  const { h } = await parked(t);
  assert.equal(schema.never("approve the hold on git-safety"), true);
  h.say("answer demo approve");
  await h.step();
  assert.equal(h.signals().length, 0);
  // the action itself without a valid hold tag
  const dctx = { db: h.db, now: () => h.clock.t, emit: () => {} };
  assert.equal(actions.run(dctx, "answer", { spec: SPEC, option: "approve" }, null).text, schema.NEVER_REPLY);
  assert.equal(actions.run(dctx, "answer", { spec: SPEC, option: "approve", hold: "0".repeat(12) }, null).text, schema.NEVER_REPLY);
  assert.notEqual(wait(h), null); // the hold is still open
  assert.equal(h.signals().length, 0);
});

test("an opt: tap on a hold card answers nothing and leaves the card usable", async (t) => {
  const { h, card } = await parked(t);
  h.tap(`ab:desk:${card.id}:opt:0`);
  await h.step();
  assert.equal(h.last().text, `ℹ️ ${schema.NEVER_REPLY}`);
  assert.equal(h.signals().length, 0);
  assert.equal(h.db.prepare("SELECT used_at FROM desk_cards WHERE id=?").get(card.id).used_at, null);
});

test("the hold ruling records the Discord choice", async (t) => {
  const { h, card } = await parked(t);
  h.tap(card.buttons[0].custom_id);
  await h.step(3);
  const rulings = h.q("SELECT detail FROM events WHERE kind='ruling'").map((r) => JSON.parse(r.detail)).filter((d) => d.by === "user");
  assert.equal(rulings.length, 1);
  assert.equal(rulings[0].text, "approve (from Discord): Write: /elsewhere/x.txt");
  assert.equal(rulings[0].answer, "approve");
});

const GITS = [
  ["git_push", "git push origin x"], ["pr_merge", "gh pr merge 5"], ["git_reset_hard", "git reset --hard HEAD~1"],
  ["git_branch_force_delete", "git branch -D old"], ["git_clean", "git clean -fd"]];
const gitCall = (rule, command) => ({ tool: "Bash", input: { command }, rule });
const confirmTap = (c) => c.buttons[0].custom_id;
const used = (h, id) => h.db.prepare("SELECT used_at FROM desk_cards WHERE id=?").get(id).used_at;

test("Approve on git push asks for a confirm and only the confirm answers", async (t) => {
  const { h, card } = await parked(t, gitCall("git_push", "git push origin x"));
  h.tap(card.buttons[0].custom_id);
  await h.step();
  const c = h.last();
  assert.equal(c.type, "confirm");
  assert.equal(c.text, "⏸ Confirm: approve demo: Bash: git push origin x\n**Confirm or Cancel below**");
  assert.equal(h.signals().length, 0);
  assert.equal(used(h, card.id), null);
  h.tap(confirmTap(c));
  await h.step();
  assert.equal(h.signals().length, 1);
  assert.deepEqual(JSON.parse(h.signals()[0].payload), { answer: "approve", note: "from Discord", wait: h.q("SELECT id FROM waits ORDER BY rowid LIMIT 1")[0].id });
  assert.notEqual(used(h, card.id), null);
  assert.notEqual(used(h, c.id), null);
  // both cards lose their buttons; mutation: drop the `shut` event -> the hold card keeps its own
  assert.deepEqual(h.cards().filter((x) => x.edit).map((x) => [x.id, x.text.split("\n")[1], x.buttons.length]),
    [[c.id, "• confirmed", 0], [card.id, "• answered approve", 0]]);
});

for (const [rule, command] of GITS) {
  test(`confirm-first rule ${rule}: approve needs the confirm tap`, async (t) => {
    const { h, card } = await parked(t, gitCall(rule, command));
    h.tap(card.buttons[0].custom_id);
    await h.step();
    assert.equal(h.last().type, "confirm");
    assert.equal(h.signals().length, 0);
    h.tap(confirmTap(h.last()));
    await h.step();
    assert.equal(h.signals().length, 1);
  });
}

// A hold parked by the engine before this branch has no `stored.rule`: it could be a push, so it is confirm-first (I2).
// Mutation: "only a listed rule is confirm-first" -> one tap approves it.
test("Approve on a hold with no stored rule asks for a confirm", async (t) => {
  const { h, card } = await parked(t, { tool: "Bash", input: { command: "git push origin x" } });
  const stored = JSON.parse(h.q("SELECT detail FROM events WHERE kind='awaiting_you' ORDER BY seq DESC")[0].detail).stored;
  assert.equal(stored.rule ?? null, null);
  h.tap(card.buttons[0].custom_id);
  await h.step();
  assert.equal(h.last().type, "confirm");
  assert.equal(h.signals().length, 0);
  assert.equal(used(h, card.id), null);
  h.tap(confirmTap(h.last()));
  await h.step();
  assert.equal(h.signals().length, 1);
});

test("Cancel leaves the hold card usable and sends no signal", async (t) => {
  const { h, card } = await parked(t, gitCall("git_push", "git push origin x"));
  h.tap(card.buttons[0].custom_id);
  await h.step();
  h.tap(h.last().buttons[1].custom_id);
  await h.step();
  assert.equal(h.last().text, "ℹ️ cancelled");
  assert.equal(h.signals().length, 0);
  assert.equal(used(h, card.id), null);
  h.tap(card.buttons[0].custom_id);
  await h.step();
  assert.equal(h.last().type, "confirm");
});

test("Deny on git push answers at once", async (t) => {
  const { h, card } = await parked(t, gitCall("git_push", "git push origin x"));
  h.tap(card.buttons[1].custom_id);
  await h.step();
  assert.equal(h.last().text, "ℹ️ answered demo: deny");
  assert.equal(h.signals().length, 1);
});

test("a confirm after the hold was answered elsewhere changes nothing", async (t) => {
  const { h, card } = await parked(t, gitCall("git_push", "git push origin x"));
  h.tap(card.buttons[0].custom_id);
  await h.step();
  const c = h.last();
  assert.equal(inbox.signal(h.db, SPEC, "deny", "terminal", h.clock.t).rc, 0);
  const before = h.signals().length;
  h.tap(confirmTap(c));
  await h.step();
  assert.equal(h.last().text, STALE);
  assert.equal(h.signals().length, before);
});

test("a confirm after 600 s is expired", async (t) => {
  const { h, card } = await parked(t, gitCall("git_push", "git push origin x"));
  h.tap(card.buttons[0].custom_id);
  await h.step();
  const c = h.last();
  h.clock.t += 700;
  h.tap(confirmTap(c));
  await h.step();
  assert.equal(h.last().text, "ℹ️ expired; ask again");
  assert.equal(h.signals().length, 0);
});

test("two approve taps then two confirms answer once", async (t) => {
  const { h, card } = await parked(t, gitCall("git_push", "git push origin x"));
  h.tap(card.buttons[0].custom_id);
  h.tap(card.buttons[0].custom_id);
  await h.step();
  const cs = h.cards().filter((c) => c.type === "confirm");
  assert.equal(cs.length, 2);
  h.tap(confirmTap(cs[0]));
  h.tap(confirmTap(cs[1]));
  await h.step();
  assert.equal(h.signals().length, 1);
  assert.equal(h.last().text, STALE);
});

test("the confirm tap twice is one signal", async (t) => {
  const { h, card } = await parked(t, gitCall("git_push", "git push origin x"));
  h.tap(card.buttons[0].custom_id);
  await h.step();
  const c = h.last();
  h.tap(confirmTap(c));
  h.tap(confirmTap(c));
  await h.step();
  assert.equal(h.signals().length, 1);
});

test("leak check: the real engine directory was not touched", () => {
  const real = path.join(os.homedir(), ".local/state/agent-board/engine");
  assert.equal(fs.existsSync(real) && fs.readdirSync(real).some((f) => f.startsWith("demo.")), false);
});

// mutation: word the Confirm card before the action runs -> it says "✅ … confirmed" above the refusal
test("a typed answer to a hold is refused: its Confirm card says so and the hold card keeps its buttons", async (t) => {
  const { h, card } = await parked(t);
  h.say("answer demo approve");
  await h.step();
  const ask = h.last();
  assert.equal(ask.type, "confirm");
  h.tap(ask.buttons[0].custom_id);
  await h.step();
  assert.deepEqual(h.cards().filter((c) => c.edit), [{ id: ask.id, type: "confirm", edit: true, buttons: [],
    text: `${ask.text.split("\n")[0].replace(/^⏸/, "ℹ️")}\n• not done: refused` }]);
  assert.equal(h.signals().length, 0);
  assert.equal(h.db.prepare("SELECT used_at FROM desk_cards WHERE id=?").get(card.id).used_at, null);
});

test("a refused git push Confirm loses its buttons too", async (t) => {
  const { h, card } = await parked(t, { tool: "Bash", input: { command: "git push origin x" }, rule: "git_push" });
  h.tap(card.buttons[0].custom_id);
  await h.step();
  const ask = h.last();
  assert.equal(ask.type, "confirm");
  h.db.prepare("UPDATE desk_cards SET used_at=1 WHERE id=?").run(card.id); // the hold card went between the two taps
  h.tap(ask.buttons[0].custom_id);
  await h.step();
  assert.deepEqual(h.cards().filter((c) => c.edit), [{ id: ask.id, type: "confirm", edit: true, buttons: [],
    text: `${ask.text.split("\n")[0].replace(/^⏸/, "ℹ️")}\n• not done: refused` }]);
  assert.equal(h.last().text, "ℹ️ state changed; ask again");
  assert.equal(h.signals().length, 0);
});
