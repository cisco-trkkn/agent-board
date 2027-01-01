"use strict";
// The lead writes the plan, the engine runs it (S3 b threads, Task 17): a thread's spec without a plan takes its turn as
// `planning`, the lead is asked once, `engine plan-ready` hands the plan back, and without a lead or a plan the spec is
// set aside with a question. A real engine over a scratch database and a scratch git repo (threads_loop_helpers.js): no
// tmux, no Discord, no Claude session. `plan-ready` runs the real git and the real `registry validate` on that repo.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const cli = require("../lib/engine/cli");
const dbm = require("../lib/engine/db");
const inbox = require("../lib/engine/inbox");
const lead = require("../lib/engine/lead");
const paths = require("../lib/engine/paths");
const policy = require("../lib/engine/policy");
const queue = require("../lib/engine/queue");
const board = require("../lib/desk/board");
const pass = require("../lib/desk/pass");
const questions = require("../lib/questions/store");
const { P, TICK_S, limitScreen, run: runWith } = require("./threads_loop_helpers");
const wd = require("./watchdog_helpers");

const run = runWith(test);
const A = "docs/superpowers/specs/2026-01-01-alpha-design.md";
const B = "docs/superpowers/specs/2026-01-02-beta-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-alpha.md";
const PLAN_S = 300;
const GONE_S = 60;
const CAPS = { t_summary_s: 60, t_plan_s: PLAN_S, t_lead_gone_s: GONE_S };
const LEAD = { pane: "%1", pid: 100, session: P, window: "claude", sid: "sid-lead", mod: "ready" };
// a limit screen whose reset is 4 hours ahead of the engine's clock: a fixed time of day has passed for half of every day
const limitOf = (h) => limitScreen(h.clock.t + 4 * 3600);
const WANTED = `[Engine] plan wanted: ${A}`;
const Q_PLAN = `no plan from the lead after ${PLAN_S / 60} min: try again, or drop it?`;
const Q_GONE = `no lead running for ${GONE_S / 60} min to write the plan: try again, or drop it?`;

// ---- the scratch repo, the queue rows and the readers ------------------------------------------------------------

const git = (h, ...a) => cp.execFileSync("git", ["-C", h.repo, ...a], { encoding: "utf8" }).trim();
const write = (h, rel, text) => { fs.mkdirSync(path.dirname(path.join(h.repo, rel)), { recursive: true }); fs.writeFileSync(path.join(h.repo, rel), text); };
function gitInit(h) {
  git(h, "init", "-q", "-b", "main");
  for (const [k, v] of [["user.email", "t@example.com"], ["user.name", "T"], ["commit.gpgsign", "false"]]) git(h, "config", k, v);
  write(h, A, "# Alpha\n");
  write(h, B, "# Beta\n");
  git(h, "add", "-A");
  git(h, "commit", "-q", "-m", "specs");
}
const task = (i) => ({ subject: `T${i}`,
  description: `Do T${i}.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\`` });
// The lead's plan for A: `n` tasks, a manifest `registry validate` accepts, committed unless told otherwise.
function writePlan(h, { n = 13, commit = true, tasks, writes = [{ path: "a.js", mode: "create" }] } = {}) {
  const manifest = { spec: A, base: git(h, "rev-parse", "HEAD"), depends_on: [], writes };
  write(h, PLAN, `# Alpha plan\n\n**Spec:** ${A}\n\n\`\`\`json:manifest\n${JSON.stringify(manifest)}\n\`\`\`\n`);
  write(h, `${PLAN}.tasks.json`, tasks === undefined ? JSON.stringify({ tasks: Array.from({ length: n }, (_, i) => task(i + 1)) }) : tasks);
  if (commit) { git(h, "add", "-A"); git(h, "commit", "-q", "-m", "plan"); }
}

let seq = 0;
const row = (h, spec, over = {}, batch = "b1") => inbox.insert(h.db, { source: "user", source_id: `enqueue:${spec}@${batch}:${++seq}`, spec, kind: "enqueue",
  payload: { runner: "engine", integration: "keep", push: false, batch, gate: null, worktree: h.repo, branch: null, plan: null, ...over } }, h.clock.t);
// a change of the record that the replay sees too: the row and its event
const seed = (h, table, r) => dbm.tx(h.db, () => { dbm.put(h.db, table, r); dbm.event(h.db, { kind: "test_seed", rows: [{ table, row: r }] }); });
const pause = (h, on) => seed(h, "desk_state", { key: "paused", value: on ? "1" : "0", updated_at: h.clock.t });
const spec = (h, id = A) => h.db.prepare("SELECT * FROM specs WHERE id=?").get(id);
const events = (h, kind, id = A) => h.db.prepare("SELECT * FROM events WHERE kind=? AND spec=? ORDER BY seq").all(kind, id).map((e) => ({ ...e, detail: JSON.parse(e.detail) }));
const wait = (h, id = A) => h.db.prepare("SELECT * FROM waits WHERE spec=? ORDER BY asked_at DESC, rowid DESC LIMIT 1").get(id);
const leadLines = (h) => {
  lead.publish(P, h.db);
  const file = path.join(paths.engineDir(), `${P}.lead.jsonl`);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).text) : [];
};
const posts = (h, key) => h.posts().filter(([k]) => k === key).map(([, text]) => text);
async function engineCmd(h, args) {
  const out = []; const err = [];
  const rc = await cli.main([...args, "--project", P], { out: (s) => out.push(s), err: (s) => err.push(s), cwd: h.repo });
  return { rc, out: out.join("\n"), err: err.join("") };
}
const planReady = (h, id = A) => engineCmd(h, ["plan-ready", id]);
const planRows = (h) => h.db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE kind='plan_ready'").get().n;
const signal = (h, answer, id = A) => assert.deepEqual(inbox.signal(h.db, id, answer, null, h.clock.t), { rc: 0 });

// A's row is drained with the engine still paused: A (a thread's spec, no plan) is queued, with B behind it when asked.
async function queued(h, { withLead = true, second = false } = {}) {
  gitInit(h);
  if (withLead) h.w.panes.push({ ...LEAD });
  const { key } = await h.open("alpha");
  row(h, A, { thread: key });
  if (second) row(h, B, { runner: "lead" }, "b0");
  await h.tick();
  h.summary(key);
  await h.tick(2);
  assert.equal(h.thread(key).state, "parked");
  h.posts();
  return key;
}
// The engine is unpaused and A has its turn.
async function planning(h, o) {
  const key = await queued(h, o);
  pause(h, false);
  await h.tick();
  assert.equal(spec(h).state, "planning");
  return key;
}
const deadline = (h) => JSON.parse(h.db.prepare("SELECT value FROM desk_state WHERE key=?").get(`plan_wait:${A}`).value).deadline;
// ticks until the engine's clock is at `t`
const until = async (h, t) => { while (h.clock.t + TICK_S <= t) await h.tick(); };

// ---- the turn ------------------------------------------------------------------------------------------------------

run("at its turn the spec is `planning`: one lead line, a plan_asked event, and the spec behind it waits", async (h) => {
  await planning(h, { second: true });
  const s = spec(h);
  assert.deepEqual([s.state, s.runner, s.plan, s.policy_version], ["planning", "engine", null, null]);
  assert.equal(events(h, "plan_asked").length, 1);
  assert.deepEqual(leadLines(h).filter((l) => l.includes("plan wanted")), [WANTED]);
  await h.tick(3);
  assert.equal(spec(h, B).state, "queued", "the queue behind a planning spec waits");
  assert.equal(events(h, "plan_asked").length, 1);
  assert.deepEqual(leadLines(h).filter((l) => l.includes("plan wanted")), [WANTED]);
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM jobs").get().n, 0, "a planning spec runs no job");
  assert.equal(events(h, "handed_to_lead").length, 0);
}, { caps: CAPS });

run("an engine restart does not ask again, and the deadline is the same", async (h) => {
  await planning(h);
  const due = deadline(h);
  assert.equal(due, events(h, "plan_asked")[0].ts + PLAN_S);
  leadLines(h);
  h.restart();
  await h.tick(3);
  assert.equal(spec(h).state, "planning");
  assert.equal(events(h, "plan_asked").length, 1);
  assert.deepEqual(leadLines(h).filter((l) => l.includes("plan wanted")), [WANTED]);
  assert.equal(deadline(h), due);
  await until(h, due - 1);
  assert.equal(spec(h).state, "planning", "not earlier than the deadline it had before the restart");
  await h.tick();
  assert.equal(spec(h).state, "awaiting_you", "and not later");
}, { caps: CAPS });

// ---- plan-ready ----------------------------------------------------------------------------------------------------

run("a good plan-ready: one plan_ready row, and the spec starts by the next tick as any engine-run spec", async (h) => {
  await planning(h, { second: true });
  writePlan(h, { n: 13 });
  const r = await planReady(h);
  assert.equal(r.rc, 0, r.err);
  assert.match(r.out, new RegExp(`^plan of ${A} sent: ${PLAN}`));
  assert.equal(planRows(h), 1);
  await h.tick();
  await h.tick();
  const s = spec(h);
  assert.equal(events(h, "spec_started").length, 1);
  assert.notEqual(s.state, "planning");
  assert.deepEqual([s.plan, s.policy_version, s.budget_attempts, s.budget_tokens],
    [PLAN, policy.POLICY_VERSION, policy.scaledBudget(13).attempts, policy.scaledBudget(13).tokens]);
  assert.equal(policy.scaledBudget(13).attempts, 65, "13 tasks: a budget above the default, so the plan's task count was read");
  assert.equal(typeof s.policy_hash, "string");
  assert.equal(fs.realpathSync(s.worktree), fs.realpathSync(h.repo));
  assert.equal(s.branch, "main");
  assert.equal(spec(h, B).state, "queued");
  assert.equal(events(h, "handed_to_lead").length, 0);
}, { caps: CAPS });

run("plan-ready for a spec that is not planning is refused with exit 1 and no row", async (h) => {
  await queued(h);
  writePlan(h);
  const r = await planReady(h);
  assert.equal(r.rc, 1);
  assert.equal(r.err, `engine: plan-ready: ${A} is queued: no plan is wanted for it\n`);
  const none = await planReady(h, "docs/superpowers/specs/nope.md");
  assert.equal(none.rc, 1);
  assert.equal(none.err, "engine: plan-ready: docs/superpowers/specs/nope.md is not in the queue\n");
  assert.equal(planRows(h), 0);
}, { caps: CAPS });

for (const [name, make, why] of [
  ["no plan names the spec", () => {}, /^engine: plan-ready: no plan names /],
  ["a plan that is not committed", (h) => writePlan(h, { commit: false }), new RegExp(`^engine: plan-ready: ${PLAN} is not committed: commit it first\n$`)],
  ["a plan changed since its commit", (h) => { writePlan(h); fs.appendFileSync(path.join(h.repo, `${PLAN}.tasks.json`), "\n"); },
    new RegExp(`^engine: plan-ready: ${PLAN}.tasks.json has uncommitted changes: commit it first\n$`)],
  ["tasks the engine cannot compile", (h) => writePlan(h, { tasks: "{not json" }), new RegExp(`^engine: plan-ready: ${PLAN}: `)],
  ["a plan `registry validate` finds a defect in", (h) => writePlan(h, { writes: [{ path: "README.md", mode: "modify" }] }),
    /^engine: plan-ready: registry validate: (modify path missing at base: README\.md|task file not covered: a\.js)\n$/],
]) {
  run(`plan-ready with ${name} is refused with the reason, exit 1 and no row`, async (h) => {
    await planning(h);
    make(h);
    const r = await planReady(h);
    assert.equal(r.rc, 1, `${r.out} ${r.err}`);
    assert.match(r.err, why);
    assert.equal(planRows(h), 0);
    await h.tick(2);
    assert.equal(spec(h).state, "planning");
  }, { caps: CAPS });
}

run("the core checks the plan again when it drains the row: one that broke since is refused and the spec stays planning", async (h) => {
  await planning(h);
  writePlan(h);
  assert.equal((await planReady(h)).rc, 0);
  fs.writeFileSync(path.join(h.repo, `${PLAN}.tasks.json`), "{not json");
  await h.tick(2);
  const s = spec(h);
  assert.deepEqual([s.state, s.plan], ["planning", null]);
  assert.equal(events(h, "plan_refused").length, 1);
  assert.equal(events(h, "spec_started").length, 0);
}, { caps: CAPS });

// ---- set aside -----------------------------------------------------------------------------------------------------

run("after t_plan_s with a lead running: the question, the thread's line, and the next spec starts", async (h) => {
  const key = await planning(h, { second: true });
  const due = deadline(h);
  await until(h, due - 1);
  assert.equal(spec(h).state, "planning");
  assert.equal(spec(h, B).state, "queued");
  await h.tick();
  assert.equal(spec(h).state, "awaiting_you");
  const w = wait(h);
  assert.deepEqual([w.step, w.options, w.question, JSON.parse(w.recommendation).option, w.answered_at], ["core:plan", "retry|drop", Q_PLAN, "retry", null]);
  assert.deepEqual(posts(h, key), [`The spec is set aside: no plan from the lead after ${PLAN_S / 60} min. Answer its question to try again or to drop it.`]);
  await h.tick();
  assert.equal(spec(h, B).state, "running", "the queue goes on with the next spec");
  assert.equal(events(h, "lead_turn", B).length, 1);
}, { caps: CAPS });

run("with no live lead for t_lead_gone_s: the question, long before t_plan_s", async (h) => {
  await planning(h, { withLead: false });
  const asked = events(h, "plan_asked")[0].ts;
  await until(h, asked + GONE_S - 1);
  assert.equal(spec(h).state, "planning");
  await h.tick(2);
  assert.equal(spec(h).state, "awaiting_you");
  assert.equal(wait(h).question, Q_GONE);
  assert.ok(h.clock.t < deadline(h));
}, { caps: CAPS });

run("a lead that is back within t_lead_gone_s stops the clock, and it starts from zero when the lead goes again", async (h) => {
  await planning(h, { withLead: false });
  await h.tick(2); // 2 ticks with no lead
  h.w.panes.push({ ...LEAD });
  await h.tick(); // back
  h.drop(LEAD.pane);
  await h.tick(3); // gone again: 5 ticks without a lead in all, 3 in a row
  assert.equal(spec(h).state, "planning", "the earlier time without a lead does not count");
  await h.tick(3);
  assert.equal(spec(h).state, "awaiting_you");
  assert.equal(wait(h).question, Q_GONE);
}, { caps: CAPS });

run("a plan that arrives after the spec was set aside is refused: answer its question first", async (h) => {
  await planning(h, { withLead: false });
  await h.tick(6);
  assert.equal(spec(h).state, "awaiting_you");
  writePlan(h);
  const r = await planReady(h);
  assert.equal(r.rc, 1);
  assert.equal(r.err, `engine: plan-ready: ${A} is awaiting_you: answer its question first\n`);
  assert.equal(planRows(h), 0);
}, { caps: CAPS });

run("`retry` puts the spec back at its turn and asks again; then a plan runs it", async (h) => {
  await planning(h, { withLead: false, second: true });
  await h.tick(6);
  assert.equal(spec(h).state, "awaiting_you");
  await h.tick(2);
  assert.equal(spec(h, B).state, "running");
  h.w.panes.push({ ...LEAD });
  signal(h, "retry");
  await h.tick();
  assert.deepEqual([spec(h).state, spec(h).outcome, wait(h).answer], ["queued", null, "retry"]);
  assert.deepEqual(queue.done(h.db, B, "kept", h.clock.t), { rc: 0 });
  await h.tick(2);
  assert.equal(spec(h).state, "planning", "asked again at its turn");
  assert.equal(events(h, "plan_asked").length, 2);
  assert.deepEqual(leadLines(h).filter((l) => l.includes("plan wanted")), [WANTED, WANTED]);
  assert.equal(deadline(h), events(h, "plan_asked")[1].ts + PLAN_S, "a new ask has a new deadline");
  writePlan(h, { n: 1 });
  assert.equal((await planReady(h)).rc, 0);
  await h.tick(2);
  assert.equal(events(h, "spec_started").length, 1);
}, { caps: CAPS });

run("`drop` ends the spec as dropped, and the queue finishes and reports", async (h) => {
  const key = await planning(h, { withLead: false, second: true });
  await h.tick(6);
  h.posts();
  signal(h, "drop");
  await h.tick();
  assert.deepEqual([spec(h).state, spec(h).outcome, wait(h).answer], ["done", "dropped — no plan", "drop"]);
  assert.equal(events(h, "spec_dropped").length, 1);
  assert.deepEqual(posts(h, key), ["The spec was stopped before it had a plan: dropped — no plan."]);
  await h.tick();
  assert.deepEqual(queue.done(h.db, B, "kept", h.clock.t), { rc: 0 });
  await h.tick();
  await h.eng.finish();
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='queue_finished'").get().n, 1, "the queue ends once the spec has left the queue");
  assert.deepEqual(queue.unfinished(h.db), []);
}, { caps: CAPS });

// ---- pause, limit hold ---------------------------------------------------------------------------------------------

run("paused: no spec enters planning; unpaused, it does", async (h) => {
  await queued(h);
  await h.tick(3);
  assert.equal(spec(h).state, "queued");
  assert.equal(events(h, "plan_asked").length, 0);
  assert.deepEqual(leadLines(h).filter((l) => l.includes("plan wanted")), []);
  pause(h, false);
  await h.tick();
  assert.equal(spec(h).state, "planning");
}, { caps: CAPS });

run("a pause while planning moves the deadline by its length, and no question is raised for that time", async (h) => {
  await planning(h, { withLead: false });
  const due = deadline(h);
  await h.tick(); // 1 tick with no lead
  pause(h, true);
  await h.tick(30); // longer than t_plan_s and t_lead_gone_s
  assert.equal(spec(h).state, "planning");
  pause(h, false);
  await h.tick();
  assert.equal(spec(h).state, "planning", "the time before and during the pause is not counted against the lead");
  assert.equal(deadline(h), due + 30 * TICK_S);
  await h.tick(2);
  assert.equal(spec(h).state, "planning");
  await h.tick(3);
  assert.equal(spec(h).state, "awaiting_you", "t_lead_gone_s from the end of the pause");
}, { caps: CAPS });

run("under a usage-limit hold nothing is asked, and the hold's time moves the deadline", async (h) => {
  await queued(h);
  h.w.panes.find((p) => p.pane === LEAD.pane).screen = limitOf(h);
  pause(h, false);
  await h.tick(3);
  assert.equal(spec(h).state, "queued", "no ask under the hold");
  h.w.panes.find((p) => p.pane === LEAD.pane).screen = [];
  await h.tick(2);
  assert.equal(spec(h).state, "planning");
  const due = deadline(h);
  h.w.panes.find((p) => p.pane === LEAD.pane).screen = limitOf(h);
  await h.tick(25);
  assert.equal(spec(h).state, "planning");
  h.w.panes.find((p) => p.pane === LEAD.pane).screen = [];
  await h.tick(2);
  assert.equal(spec(h).state, "planning");
  assert.ok(deadline(h) >= due + 24 * TICK_S, `${deadline(h)} moved from ${due}`);
}, { caps: CAPS });

// ---- skip, drop, stop ----------------------------------------------------------------------------------------------

run("`engine drop` of a planning spec ends it, tells the lead to stop and says so in the thread", async (h) => {
  const key = await planning(h, { second: true });
  const r = await engineCmd(h, ["drop", A, "--outcome", "dropped by the user"]);
  assert.equal(r.rc, 0, r.err);
  await h.tick();
  assert.deepEqual([spec(h).state, spec(h).outcome], ["done", "dropped by the user"]);
  assert.equal(events(h, "drop_refused").length, 0);
  assert.deepEqual(leadLines(h).filter((l) => l.includes("drop:")),
    [`[Engine] drop: ${A} was dropped by the user (dropped by the user). Stop its work, keep its branch, do not merge or push.`]);
  assert.deepEqual(posts(h, key), ["The spec was stopped before it had a plan: dropped by the user."]);
  await h.tick();
  assert.equal(spec(h, B).state, "running");
}, { caps: CAPS });

run("`engine drop` of a spec set aside for its plan ends it at once, with nothing to finalize", async (h) => {
  await planning(h, { withLead: false });
  await h.tick(6);
  assert.equal(spec(h).state, "awaiting_you");
  assert.equal((await engineCmd(h, ["drop", A, "--outcome", "dropped by the user"])).rc, 0);
  await h.tick(2);
  assert.deepEqual([spec(h).state, spec(h).outcome, wait(h).answer], ["done", "dropped by the user", "dropped"]);
  assert.equal(h.eng.halted, null);
}, { caps: CAPS });

run("a desk skip of a planning spec ends it, tells the lead to stop and says so in the thread", async (h) => {
  const key = await planning(h);
  h.say("skip alpha");
  await h.tick();
  const card = h.db.prepare("SELECT * FROM desk_cards WHERE type='confirm' ORDER BY rowid DESC LIMIT 1").get();
  h.tap(`ab:desk:${card.id}:confirm:${pass.tag(card.hash)}`);
  await h.tick(2);
  assert.deepEqual([spec(h).state, spec(h).outcome], ["done", "failed — skipped by the user"]);
  assert.equal(h.eng.halted, null);
  assert.deepEqual(leadLines(h).filter((l) => l.includes("skip:")),
    [`[Desk] skip: ${A} was skipped from Discord; it ended failed — skipped by the user. Stop its work, keep its branch, do not merge or push.`]);
  assert.deepEqual(posts(h, key), ["The spec was stopped before it had a plan: failed — skipped by the user."]);
}, { caps: CAPS });

run("`engine stop` is refused while a spec is planning, and it is work: the engine does not end as idle", async (h) => {
  await planning(h);
  assert.equal(queue.stopRefusal(h.db), `${A} is planning: stop ends an idle engine; skip or drop it first`);
  assert.equal(await h.eng.finish(), false);
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='queue_finished'").get().n, 0);
  assert.deepEqual(queue.unfinished(h.db), [A]);
  const st = await engineCmd(h, ["status"]);
  assert.match(st.out, new RegExp(`^${A}  planning  `, "m"));
  const doing = board.gather(h.db, h.clock.t, { config: {}, lead: null, seenAt: null }).doing;
  assert.ok(doing.includes("alpha: waiting for the lead's plan"), JSON.stringify(doing));
}, { caps: CAPS });

// ---- a deleted thread ----------------------------------------------------------------------------------------------

run("a spec whose thread was deleted still runs", async (h) => {
  const key = await planning(h);
  h.deleted(key, h.thread(key).thread_id);
  await h.tick();
  assert.equal(h.thread(key).note, "deleted in Discord");
  writePlan(h, { n: 1 });
  assert.equal((await planReady(h)).rc, 0);
  await h.tick(2);
  assert.equal(events(h, "spec_started").length, 1);
}, { caps: CAPS });

run("the question of a spec whose thread was deleted is on the pinned board", async (h) => {
  const key = await planning(h, { withLead: false });
  h.deleted(key, h.thread(key).thread_id);
  await h.tick(7);
  assert.equal(spec(h).state, "awaiting_you");
  const needs = board.gather(h.db, h.clock.t, { config: {}, lead: null, seenAt: null }).needs;
  assert.deepEqual(needs.map((q) => [q.spec, q.wait, q.question]), [[A, wait(h).id, Q_GONE]]);
  assert.deepEqual(questions.openRows(h.db).map((q) => q.options), ["retry|drop"]);
}, { caps: CAPS });

// ---- fix round 1: races with plan_ready, a failed post, the repo check ------------------------------------------------

const outbox = require("../lib/questions/outbox");
const repoStore = require("../lib/engine/repo");
const started = (h) => events(h, "spec_started").length;
const DROP_LINE = `[Engine] drop: ${A} was dropped by the user (dropped by the user). Stop its work, keep its branch, do not merge or push.`;

run("a plan handed over after the tick's drain is not overtaken by the deadline", async (h) => {
  await planning(h);
  writePlan(h, { n: 1 });
  const due = deadline(h);
  await until(h, due - 1);
  // the watchdog's tick runs between the drain and the plan clocks: the row is written there, as a plan-ready typed then
  h.w.rules.push({ n: 99, check: () => {
    if (h.clock.t >= due && !planRows(h)) inbox.insert(h.db, { source: "user", source_id: `plan_ready:${A}`, spec: A, kind: "plan_ready", payload: { plan: PLAN, worktree: h.repo, branch: "main" } }, h.clock.t);
    return [];
  } });
  await h.tick();
  assert.equal(planRows(h), 1);
  assert.equal(spec(h).state, "planning", "the deadline tick leaves a spec whose plan is on its way");
  await h.tick(2);
  assert.equal(started(h), 1);
  assert.equal(wait(h), undefined);
}, { caps: CAPS });

run("a thread post that fails when the spec is set aside is one stderr line and never stops the engine", async (h) => {
  await planning(h, { withLead: false });
  const write = outbox.write;
  const err = process.stderr.write;
  const lines = [];
  outbox.write = (project, op) => { if (String(op.text || "").startsWith("The spec is set aside")) throw new Error("disk full"); return write(project, op); };
  process.stderr.write = (text) => { lines.push(String(text)); return true; };
  try { await h.tick(6); } finally { outbox.write = write; process.stderr.write = err; }
  assert.equal(h.eng.halted, null);
  assert.equal(spec(h).state, "awaiting_you");
  assert.deepEqual(lines.filter((l) => l.includes("disk full")), ["plan: disk full\n"]);
}, { caps: CAPS });

run("plan-ready from a checkout of another repo is refused", async (h) => {
  await planning(h);
  repoStore.check(h.db, h.repo, "test");
  const other = { repo: fs.mkdtempSync(path.join(require("node:os").tmpdir(), "ethl-other-")) };
  try {
    gitInit(other);
    writePlan(other);
    const out = []; const err = [];
    const rc = await cli.main(["plan-ready", A, "--project", P], { out: (x) => out.push(x), err: (x) => err.push(x), cwd: other.repo });
    assert.equal(rc, 1, out.join("\n"));
    assert.match(err.join(""), new RegExp(`^engine: plan-ready: ${A} is not in ${P}'s repo `));
    assert.equal(planRows(h), 0);
  } finally { fs.rmSync(other.repo, { recursive: true, force: true }); }
}, { caps: CAPS });

run("a second plan-ready before the engine took the first is refused: one row", async (h) => {
  await planning(h);
  writePlan(h, { n: 1 });
  assert.equal((await planReady(h)).rc, 0);
  const again = await planReady(h);
  assert.equal(again.rc, 1);
  assert.equal(again.err, `engine: plan-ready: ${A} already has its plan\n`);
  assert.equal(planRows(h), 1);
  await h.tick();
  const taken = await planReady(h);
  assert.equal(taken.err, `engine: plan-ready: ${A} already has its plan\n`);
  assert.equal(planRows(h), 1);
}, { caps: CAPS });

run("a plan that breaks between the core's check and the start is refused: the lead gets one line, the deadline stays", async (h) => {
  await planning(h);
  const due = deadline(h);
  writePlan(h, { n: 1 });
  assert.equal((await planReady(h)).rc, 0);
  await h.tick();
  assert.equal(spec(h).plan, PLAN);
  fs.writeFileSync(path.join(h.repo, `${PLAN}.tasks.json`), "{not json");
  await h.tick(2);
  assert.equal(h.eng.halted, null);
  assert.deepEqual([spec(h).state, spec(h).plan, started(h)], ["planning", null, 0]);
  const refused = events(h, "plan_refused");
  assert.equal(refused.length, 1);
  assert.deepEqual(leadLines(h).filter((l) => l.includes("plan refused")), [`[Engine] plan refused: ${A}: ${refused[0].detail.reason}`]);
  assert.ok(!refused[0].detail.reason.startsWith(A), refused[0].detail.reason);
  assert.equal(deadline(h), due);
}, { caps: CAPS });

run("the core's refusal at the drain gives the lead one line too", async (h) => {
  await planning(h);
  writePlan(h);
  assert.equal((await planReady(h)).rc, 0);
  fs.writeFileSync(path.join(h.repo, `${PLAN}.tasks.json`), "{not json");
  await h.tick(3);
  const [refused] = events(h, "plan_refused");
  assert.deepEqual(leadLines(h).filter((l) => l.includes("plan refused")), [`[Engine] plan refused: ${A}: ${refused.detail.reason}`]);
}, { caps: CAPS });

for (const first of ["plan", "drop"]) {
  run(`a plan-ready and an engine drop in one tick, the ${first} first: the spec ends and never starts`, async (h) => {
    await planning(h, { second: true });
    writePlan(h, { n: 1 });
    const drop = () => engineCmd(h, ["drop", A, "--outcome", "dropped by the user"]);
    if (first === "plan") { assert.equal((await planReady(h)).rc, 0); assert.equal((await drop()).rc, 0); }
    else { assert.equal((await drop()).rc, 0); assert.equal((await planReady(h)).rc, 0); }
    await h.tick(3);
    assert.equal(h.eng.halted, null);
    assert.deepEqual([spec(h).state, spec(h).outcome, started(h)], ["done", "dropped by the user", 0]);
    assert.equal(events(h, "plan_taken").length, first === "plan" ? 1 : 0);
    assert.deepEqual(leadLines(h).filter((l) => l.includes("drop:")), [DROP_LINE]);
    assert.equal(spec(h, B).state, "running");
  }, { caps: CAPS });

  run(`a plan-ready and a desk skip in one tick, the ${first === "drop" ? "skip" : "plan"} first: the spec ends and never starts`, async (h) => {
    await planning(h);
    writePlan(h, { n: 1 });
    h.say("skip alpha");
    await h.tick();
    const card = h.db.prepare("SELECT * FROM desk_cards WHERE type='confirm' ORDER BY rowid DESC LIMIT 1").get();
    const skip = () => h.tap(`ab:desk:${card.id}:confirm:${pass.tag(card.hash)}`);
    if (first === "plan") { assert.equal((await planReady(h)).rc, 0); skip(); } else { skip(); assert.equal((await planReady(h)).rc, 0); }
    await h.tick(3);
    assert.equal(h.eng.halted, null);
    assert.deepEqual([spec(h).state, spec(h).outcome, started(h)], ["done", "failed — skipped by the user", 0]);
    assert.equal(leadLines(h).filter((l) => l.includes("skip:")).length, 1);
  }, { caps: CAPS });
}

run("an engine restart inside a pause: the deadline moves by the whole pause", async (h) => {
  await planning(h);
  const due = deadline(h);
  pause(h, true);
  await h.tick(5);
  h.restart();
  await h.tick(5);
  assert.equal(spec(h).state, "planning");
  pause(h, false);
  await h.tick();
  assert.equal(deadline(h), due + 10 * TICK_S);
  assert.equal(events(h, "plan_asked").length, 1);
}, { caps: CAPS });

run("a ⏭️ reaction finds the spec that waits for its plan", async (h) => {
  await planning(h);
  inbox.insert(h.db, { source: "user", source_id: "1999999", kind: "message", payload: { text: "skip", message_id: "999", author_id: "1", reply_card: null, reaction: true } }, h.clock.t);
  await h.tick();
  const card = h.db.prepare("SELECT * FROM desk_cards WHERE type='confirm' ORDER BY rowid DESC LIMIT 1").get();
  assert.ok(card, "a Confirm card for the skip");
  h.tap(`ab:desk:${card.id}:confirm:${pass.tag(card.hash)}`);
  await h.tick(2);
  assert.deepEqual([spec(h).state, spec(h).outcome], ["done", "failed — skipped by the user"]);
}, { caps: CAPS });

// ---- one ordinal (Task 16's carry) ---------------------------------------------------------------------------------

run("the thread's `status` and its queued line give the spec the same place", async (h) => {
  gitInit(h);
  const { key } = await h.open("alpha");
  row(h, B, { runner: "lead" }, "b0");
  await h.tick();
  seed(h, "specs", { ...spec(h, B), state: "running" });
  row(h, A, { thread: key });
  await h.tick();
  h.summary(key);
  await h.tick(2);
  assert.deepEqual(posts(h, key), ["Spec queued, 2nd in line. Thread parked, reply to reopen."]);
  h.msg(key, "status");
  await h.tick();
  const [status] = posts(h, key);
  assert.match(status, /\nspec alpha: queued, 2nd in line$/);
}, { caps: CAPS });

// ---- rule 1, the usage text ----------------------------------------------------------------------------------------

test("rule 1 nudges an idle lead that has a plan to write: `unwritten plan for <spec>`", async (t) => {
  const w = wd.world(t, { panes: [wd.lead({ since: 1000 + wd.CAPS.tick_s - wd.CAPS.r1_idle_s, open_tasks: 3 })], rules: [require("../lib/engine/watchdog/rule1")] });
  dbm.put(w.db, "specs", { id: A, position: 0, runner: "engine", state: "planning", integration: "keep", push: 0, plan: null, thread: "idea:alpha", created_at: 1, updated_at: 1 });
  await wd.tick(w);
  assert.deepEqual(wd.typed(w, "%1"), [`[Engine] idle 15 min with work pending: unwritten plan for ${A}`]);
});

test("rule 1 names no plan once the spec has its plan, or is no longer planning", async (t) => {
  const w = wd.world(t, { panes: [wd.lead({ since: 1000 + wd.CAPS.tick_s - wd.CAPS.r1_idle_s, open_tasks: 3, in_progress_tasks: 1 })], rules: [require("../lib/engine/watchdog/rule1")] });
  dbm.put(w.db, "specs", { id: A, position: 0, runner: "engine", state: "planning", integration: "keep", push: 0, plan: PLAN, thread: "idea:alpha", created_at: 1, updated_at: 1 });
  dbm.put(w.db, "specs", { id: B, position: 1, runner: "engine", state: "awaiting_you", integration: "keep", push: 0, plan: null, thread: "idea:beta", created_at: 1, updated_at: 1 });
  await wd.tick(w);
  assert.deepEqual(wd.typed(w, "%1"), ["[Engine] idle 15 min with work pending: 1 of 3 open tasks in progress"]);
});

test("the usage lines name --thread and plan-ready", async () => {
  const err = [];
  assert.equal(await cli.main(["enqueue"], { out: () => {}, err: (s) => err.push(s), cwd: process.cwd() }), 2);
  assert.match(err.join(""), /--batch <id> \[--thread <key>\] \[--gate <id>\]/);
  err.length = 0;
  assert.equal(await cli.main(["plan-ready"], { out: () => {}, err: (s) => err.push(s), cwd: process.cwd() }), 2);
  assert.equal(err.join(""), "engine: plan-ready: usage: engine plan-ready <spec> [--project P]\n");
});
