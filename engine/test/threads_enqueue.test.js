"use strict";
// A thread's spec enters the queue (S3 b threads, Task 16): `engine enqueue --thread <key>` (default TC_THREAD) stores the
// thread's key, keeps the spec engine-run without a plan ("needs a plan"), and the core parks the thread. The CLI half runs
// over a scratch engine directory and a scratch git repo; the core half is a real engine over a scratch database
// (threads_loop_helpers.js), with no tmux, no Discord and no Claude session.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv, gitRepo } = require("./engine_helpers");
const cli = require("../lib/engine/cli");
const dbm = require("../lib/engine/db");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const { run: runWith } = require("./threads_loop_helpers");

const SPEC = "docs/superpowers/specs/2026-01-01-alpha-design.md";
const KEY = "idea:alpha";

// ---- the command ---------------------------------------------------------------------------------------------------

async function enqueue(args, { cwd, env = {} } = {}) {
  const out = []; const err = [];
  const saved = process.env.TC_THREAD;
  delete process.env.TC_THREAD;
  Object.assign(process.env, env);
  try {
    const rc = await cli.main(["enqueue", ...args], { out: (s) => out.push(s), err: (s) => err.push(s), cwd });
    return { rc, out: out.join("\n"), err: err.join("") };
  } finally { if (saved === undefined) delete process.env.TC_THREAD; else process.env.TC_THREAD = saved; }
}
const base = (spec = SPEC) => [spec, "--runner", "engine", "--integration", "keep", "--batch", "b1", "--project", "p"];
const rows = () => {
  if (!fs.existsSync(paths.dbPath("p"))) return null;
  const d = dbm.open("p");
  try { return d.prepare("SELECT spec, kind, payload FROM inbox WHERE kind='enqueue' ORDER BY id").all().map((r) => ({ ...r, payload: JSON.parse(r.payload) })); } finally { d.close(); }
};
const seedThread = (key = KEY) => {
  const d = dbm.open("p");
  try { dbm.put(d, "threads", { key, title: key, idea: key, state: "active", state_since: 1, last_activity: 1, created_at: 1 }); } finally { d.close(); }
};
function scratch(fn, { commit = true, thread = true } = {}) {
  return async () => {
    const env = tmpEnv();
    const repo = gitRepo();
    try {
      fs.mkdirSync(path.join(repo.dir, path.dirname(SPEC)), { recursive: true });
      fs.writeFileSync(path.join(repo.dir, SPEC), "# Alpha\n");
      if (commit) { repo.git("add", SPEC); repo.git("commit", "-q", "-m", "spec"); }
      if (thread) seedThread();
      await fn(repo);
    } finally { repo.cleanup(); env.restore(); }
  };
}

test("a thread's spec with no plan: engine-run, plan null, `needs a plan`, the key stored", scratch(async (repo) => {
  const r = await enqueue([...base(), "--thread", KEY], { cwd: repo.dir });
  assert.equal(r.rc, 0, r.err);
  assert.equal(r.out, `queued ${SPEC} (engine, needs a plan)`);
  assert.equal(r.err, "");
  const [row, ...rest] = rows();
  assert.equal(rest.length, 0);
  assert.deepEqual([row.spec, row.payload.runner, row.payload.plan, row.payload.thread], [SPEC, "engine", null, KEY]);
}));

test("the key comes from TC_THREAD when --thread is not given", scratch(async (repo) => {
  const r = await enqueue(base(), { cwd: repo.dir, env: { TC_THREAD: KEY } });
  assert.equal(r.rc, 0, r.err);
  assert.equal(r.out, `queued ${SPEC} (engine, needs a plan)`);
  assert.equal(rows()[0].payload.thread, KEY);
}));

test("a plan that does not compile is the same: engine-run, plan null, needs a plan", scratch(async (repo) => {
  const plan = "docs/superpowers/plans/2026-01-01-alpha.md";
  fs.mkdirSync(path.join(repo.dir, path.dirname(plan)), { recursive: true });
  fs.writeFileSync(path.join(repo.dir, plan), `# Plan\n\n**Spec:** ${SPEC}\n`);
  fs.writeFileSync(path.join(repo.dir, `${plan}.tasks.json`), "{not json");
  repo.git("add", "-A");
  repo.git("commit", "-q", "-m", "plan");
  const r = await enqueue([...base(), "--thread", KEY], { cwd: repo.dir });
  assert.equal(r.rc, 0, r.err);
  assert.equal(r.out, `queued ${SPEC} (engine, needs a plan)`);
  assert.deepEqual([rows()[0].payload.runner, rows()[0].payload.plan], ["engine", null]);
}));

test("a gated spec of a thread runs under the lead, and its row names the thread and the reason", scratch(async (repo) => {
  const r = await enqueue([...base(), "--thread", KEY, "--gate", "g1"], { cwd: repo.dir });
  assert.equal(r.rc, 0, r.err);
  assert.equal(r.out, `queued ${SPEC} (lead)`);
  const { payload } = rows()[0];
  assert.deepEqual([payload.runner, payload.thread, payload.gate, payload.reason], ["lead", KEY, "g1", "a gated spec runs under the lead"]);
}));

for (const [name, opts, mutate, extra] of [
  ["an unknown key", {}, null, ["--thread", "idea:nope"]],
  ["a missing spec file", {}, (repo) => fs.rmSync(path.join(repo.dir, SPEC)), ["--thread", KEY]],
  ["an uncommitted spec (never added)", { commit: false }, null, ["--thread", KEY]],
  ["an uncommitted spec (changed since its commit)", {}, (repo) => fs.appendFileSync(path.join(repo.dir, SPEC), "more\n"), ["--thread", KEY]],
]) {
  test(`${name} is refused with exit 2 and no row`, scratch(async (repo) => {
    if (mutate) mutate(repo);
    const r = await enqueue([...base(), ...extra], { cwd: repo.dir });
    assert.equal(r.rc, 2, `${r.out} ${r.err}`);
    assert.match(r.err, /^engine: enqueue: /);
    assert.deepEqual(rows(), []);
  }, opts));
}

test("an unknown key with no database at all is refused and makes no database", scratch(async (repo) => {
  const r = await enqueue([...base(), "--thread", KEY], { cwd: repo.dir });
  assert.equal(r.rc, 2);
  assert.equal(rows(), null);
}, { thread: false }));

test("a folder outside git is refused with exit 2 and no row", scratch(async () => {
  const fs2 = require("node:fs"); const os = require("node:os");
  const dir = fs2.mkdtempSync(path.join(os.tmpdir(), "enogit-"));
  try {
    fs2.writeFileSync(path.join(dir, "spec.md"), "x");
    const r = await enqueue([...base("spec.md"), "--thread", KEY], { cwd: dir });
    assert.equal(r.rc, 2, `${r.out} ${r.err}`);
    assert.deepEqual(rows(), []);
  } finally { fs2.rmSync(dir, { recursive: true, force: true }); }
}));

test("without a thread an uncommitted spec is still queued for the lead, as before", scratch(async (repo) => {
  const r = await enqueue(base(), { cwd: repo.dir });
  assert.equal(r.rc, 0, r.err);
  assert.equal(r.out, `queued ${SPEC} (lead)`);
  assert.equal(rows()[0].payload.thread, undefined);
}, { commit: false, thread: false }));

// ---- the core ------------------------------------------------------------------------------------------------------

const run = runWith(test);
let seq = 0;
const row = (h, spec, over = {}, { batch = "b1" } = {}) => {
  const payload = { runner: "engine", integration: "keep", push: false, batch, gate: null, worktree: h.repo, branch: null, plan: null, ...over };
  inbox.insert(h.db, { source: "user", source_id: `enqueue:${spec}@${batch}:${++seq}`, spec, kind: "enqueue", payload }, h.clock.t);
};
// a change of the record that the replay sees too: the row and its event
const seed = (h, table, r) => dbm.tx(h.db, () => { dbm.put(h.db, table, r); dbm.event(h.db, { kind: "test_seed", rows: [{ table, row: r }] }); });
const spec = (h, id) => h.db.prepare("SELECT * FROM specs WHERE id=?").get(id);
const A = "docs/superpowers/specs/a.md";
const B = "docs/superpowers/specs/b.md";
const C = "docs/superpowers/specs/c.md";
const SUM = { t_summary_s: 60 };

run("an active thread's row: the spec is queued with the key and the thread is linked and asked to park with reason `queued`", async (h) => {
  const { key } = await h.open("alpha");
  row(h, A, { thread: key });
  await h.tick();
  const s = spec(h, A);
  assert.deepEqual([s.state, s.runner, s.plan, s.thread], ["queued", "engine", null, key]);
  const t = h.thread(key);
  assert.deepEqual([t.spec, t.state, t.park_reason], [A, "parking", "queued"]);
  assert.deepEqual(h.posts(), []);
}, { caps: SUM });

run("the park ends with `Spec queued, 1st in line. Thread parked, reply to reopen.`", async (h) => {
  const { key } = await h.open("alpha");
  row(h, A, { thread: key });
  await h.tick();
  h.summary(key);
  await h.tick(2);
  assert.equal(h.thread(key).state, "parked");
  assert.deepEqual(h.posts(), [[key, "Spec queued, 1st in line. Thread parked, reply to reopen."]]);
  await h.tick(3);
  assert.deepEqual(h.posts(), []);
}, { caps: SUM });

run("the ordinal counts the specs that have not ended, the running one included", async (h) => {
  const { key } = await h.open("alpha");
  row(h, B, { runner: "lead" }, { batch: "b0" });
  row(h, C, { runner: "lead" }, { batch: "b0" });
  await h.tick();
  seed(h, "specs", { ...spec(h, B), state: "running" });
  row(h, A, { thread: key }, { batch: "b9" });
  await h.tick();
  h.summary(key);
  await h.tick(2);
  assert.deepEqual(h.posts(), [[key, "Spec queued, 3rd in line. Thread parked, reply to reopen."]]);
}, { caps: SUM });

run("two rows with different batches in one tick are both queued when they carry threads", async (h) => {
  const a = await h.open("alpha");
  const b = await h.open("beta");
  row(h, A, { thread: a.key }, { batch: "ba" });
  row(h, B, { thread: b.key }, { batch: "bb" });
  await h.tick();
  assert.deepEqual([spec(h, A).state, spec(h, B).state], ["queued", "queued"]);
  assert.deepEqual([h.thread(a.key).spec, h.thread(b.key).spec], [A, B]);
}, { caps: SUM });

run("a lead's row is judged only against rows without a thread: a thread's newer batch does not make it stale", async (h) => {
  const { key } = await h.open("alpha");
  row(h, C, { runner: "lead" }, { batch: "b0" });
  row(h, B, { runner: "lead" }, { batch: "b1" });
  row(h, A, { thread: key }, { batch: "b2" });
  await h.tick();
  assert.deepEqual([spec(h, B) && spec(h, B).state, spec(h, A) && spec(h, A).state], ["queued", "queued"]);
  assert.equal(spec(h, C), undefined, "a lead's row of an older batch than the newest lead's row is still stale");
  assert.equal(h.db.prepare("SELECT reason FROM inbox WHERE spec=?").get(C).reason, "stale batch");
}, { caps: SUM });

run("a thread that is parked meanwhile: the spec is queued and linked, no park is asked, the line is said once", async (h) => {
  const { key } = await h.open("alpha");
  h.msg(key, "park");
  await h.tick(2);
  h.summary(key);
  await h.tick(2);
  assert.equal(h.thread(key).state, "parked");
  h.posts();
  row(h, A, { thread: key });
  await h.tick();
  assert.deepEqual([spec(h, A).state, spec(h, A).thread, h.thread(key).spec, h.thread(key).state], ["queued", key, A, "parked"]);
  assert.deepEqual(h.posts(), [[key, "Spec queued, 1st in line. Thread parked, reply to reopen."]]);
  await h.tick(3);
  assert.deepEqual(h.posts(), []);
}, { caps: SUM });

run("a row the core drops says why in the thread and does not park it", async (h) => {
  const { key } = await h.open("alpha");
  row(h, A, { thread: key });
  await h.tick();
  h.summary(key);
  await h.tick(2);
  h.posts();
  const other = await h.open("beta");
  row(h, A, { thread: other.key }, { batch: "b2" });
  await h.tick();
  assert.equal(h.thread(other.key).state, "active");
  assert.equal(h.thread(other.key).spec, null);
  assert.deepEqual(h.posts(), [[other.key, "The spec was not queued: spec already added."]]);
}, { caps: SUM });

run("a gated spec of a thread is lead-run, and the thread says that it runs under the lead", async (h) => {
  const { key } = await h.open("alpha");
  row(h, A, { runner: "lead", gate: "g1", thread: key, reason: "a gated spec runs under the lead" });
  await h.tick();
  assert.deepEqual([spec(h, A).runner, spec(h, A).thread], ["lead", key]);
  assert.equal(h.thread(key).state, "parking");
  assert.deepEqual(h.posts(), [[key, "The spec runs under the lead: a gated spec runs under the lead."]]);
}, { caps: SUM });

// Task 17: at its turn the spec is `planning` (threads_plan.test.js has the rest)
run("a spec that needs a plan waits for its plan at its turn: the queue does not hand it to the lead", async (h) => {
  const { key } = await h.open("alpha");
  seed(h, "desk_state", { key: "paused", value: "0", updated_at: 0 });
  row(h, A, { thread: key });
  await h.tick(2);
  const s = spec(h, A);
  assert.deepEqual([s.state, s.runner, s.plan], ["planning", "engine", null]);
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='handed_to_lead' AND spec=?").get(A).n, 0);
}, { caps: SUM });

