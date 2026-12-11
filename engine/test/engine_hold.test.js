"use strict";
// Today's path (TC_DESK=0): the brief test runs the engine without the desk.
process.env.TC_DESK = "0";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { tmpEnv, gitRepo } = require("./engine_helpers");
const db = require("../lib/engine/db");
const policy = require("../lib/engine/policy");
const rebuild = require("../lib/engine/rebuild");
const hold = require("../lib/engine/hold");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");

const HOLD_BIN = path.join(__dirname, "..", "bin", "hold.js");
const RULES = hold.rulesFor({});

// The plan author's 36 cases: [rule id, expected held, command].
const CASES = [
  ...["git push", "git push origin main", "git  push", "git -C /x push", "git -c a=b push", "/usr/bin/git push",
    "env A=1 git push", "cd x && git push", "bash -c 'git push'", "echo git push", "git --no-pager push"].map((c) => ["git_push", true, c]),
  ...["git pushd", "git status; echo push", "gitpush", "git log --grep push", "\"git\" push", "g\\it push"].map((c) => ["git_push", false, c]),
  ...["git reset --hard", "git reset --hard HEAD~1", "git -C w reset --hard"].map((c) => ["git_reset_hard", true, c]),
  ...["git reset --soft HEAD~1", "git reset HEAD f; echo --hard"].map((c) => ["git_reset_hard", false, c]),
  ...["git branch -D x", "git branch --delete --force x", "git branch -d --force x", "git branch -df x", "git branch -vD x"]
    .map((c) => ["git_branch_force_delete", true, c]),
  ...["git branch -d x", "git branch -a"].map((c) => ["git_branch_force_delete", false, c]),
  ...["git clean -fdx", "git clean -n"].map((c) => ["git_clean", true, c]),
  ["git_clean", false, "git cleanup"],
  ...["gh pr merge 3", "glab mr merge 4", "echo x | gh pr merge --squash"].map((c) => ["pr_merge", true, c]),
  ["pr_merge", false, "gh pr view 3"],
];

test("the case table has the plan author's 36 cases", () => assert.equal(CASES.length, 36));

for (const [id, held, command] of CASES) {
  test(`${id} ${held ? "holds" : "passes"}: ${command}`, () => {
    const rule = RULES.find((r) => r.id === id);
    assert.ok(rule, id);
    const m = hold.match([rule], { tool_name: "Bash", tool_input: { command }, cwd: "/nowhere" }, "/nowhere/wt");
    assert.equal(!!m, held);
  });
}

test("DEFAULT_HOLDS carry the seven ids in order", () => {
  assert.deepEqual(hold.DEFAULT_HOLDS.map((r) => r.id), ["git_push", "git_reset_hard", "git_branch_force_delete", "git_clean",
    "rm_recursive_outside", "write_outside", "pr_merge"]);
  assert.deepEqual(hold.rulesFor({ holds: [{ tool: "Bash", pattern: "x", outside_worktree: false }] }).map((r) => r.id).slice(7), ["config:0"]);
});

test("a config rule whose regex does not compile throws with its index", () => {
  assert.throws(() => hold.rulesFor({ holds: [{ tool: "Bash", pattern: "ok", outside_worktree: false },
    { tool: "Bash", pattern: "(", outside_worktree: false }] }), /^Error: bad hold rule 1: /);
});

// ---- path cases
function world() {
  const e = tmpEnv();
  const wt = path.join(e.root, "wt");
  fs.mkdirSync(wt, { recursive: true });
  fs.mkdirSync(path.join(e.root, "elsewhere"), { recursive: true });
  return { e, wt, root: e.root };
}
const bash = (command, wt) => ({ tool_name: "Bash", tool_input: { command }, cwd: wt });
const heldBy = (input, wt, rules = RULES) => hold.match(rules, input, wt);

test("rm and write paths against the worktree", () => {
  const { e, wt, root } = world();
  try {
    assert.equal(heldBy(bash("rm -rf build", wt), wt), null);        // mutation "drop the outside_worktree check": this becomes held
    assert.equal(heldBy(bash("rm -rf ../other", wt), wt).id, "rm_recursive_outside");
    assert.equal(heldBy(bash("rm -rf /tmp/x", wt), wt).id, "rm_recursive_outside");
    assert.equal(heldBy(bash("rm -r ~/x", wt), wt).id, "rm_recursive_outside");
    assert.equal(heldBy(bash("rm -f a.txt", wt), wt), null);          // not recursive
    // known limit: the cd is not followed, so wt2 resolves against cwd to <wt>/wt2
    assert.equal(heldBy(bash("cd .. && rm -rf wt2", wt), wt), null);
    const w = (tool, input) => heldBy({ tool_name: tool, tool_input: input, cwd: wt }, wt);
    assert.equal(w("Write", { file_path: path.join(wt, "a.js"), content: "" }), null);
    assert.equal(w("Write", { file_path: path.join(root, "elsewhere", "a.js"), content: "" }).id, "write_outside");
    assert.equal(w("Edit", { file_path: path.join(wt, "..", "x.js") }).id, "write_outside");
    assert.equal(w("NotebookEdit", { notebook_path: path.join(root, "elsewhere", "n.ipynb") }).id, "write_outside");
    assert.equal(w("NotebookEdit", { notebook_path: path.join(wt, "n.ipynb") }), null);
    assert.equal(w("Read", { file_path: path.join(root, "elsewhere", "a.js") }), null);
  } finally { e.restore(); }
});

test("I3: rm -r forms with $HOME, quotes and split flags are held; the in-worktree look-alikes are not", () => {
  const { e, wt } = world();
  try {
    for (const c of ['rm -rf $HOME/foo', 'rm -rf "$HOME/foo"', 'rm -r "/tmp/a b"', 'rm -f -r /tmp/x', 'rm -rf ${TMPDIR}x', 'rm -rf `pwd`/x',
      'rm -rf "unbalanced', "rm -fr ~/x", 'rm --recursive /tmp/x', 'rm -v -f -R "/tmp/a b"']) {
      assert.equal((heldBy(bash(c, wt), wt) || {}).id, "rm_recursive_outside", c);
    }
    for (const c of ["rm -f -r build", 'rm -rf "a b"', "rm -rf 'sub dir/x'", "rm -f a.txt", "rm -f -v a.txt"]) {
      assert.equal(heldBy(bash(c, wt), wt), null, c);
    }
    // a quoted ; does not end the words: the outside path after it is still read
    assert.equal(heldBy(bash('rm -rf "a;b" /tmp/x', wt), wt).id, "rm_recursive_outside");
  } finally { e.restore(); }
});

test("a worktree path through a symlinked parent is not outside", () => {
  const { e, wt } = world();
  try {
    const link = path.join(e.root, "link");
    fs.symlinkSync(e.root, link);
    const viaLink = path.join(link, "wt");
    assert.equal(heldBy({ tool_name: "Write", tool_input: { file_path: path.join(viaLink, "a.js") }, cwd: wt }, wt), null);
    assert.equal(heldBy({ tool_name: "Write", tool_input: { file_path: path.join(wt, "a.js") }, cwd: wt }, viaLink), null);
    assert.equal(heldBy(bash(`rm -rf ${viaLink}/build`, wt), wt), null);
  } finally { e.restore(); }
});

test("a config Write|Edit rule matches the relative path", () => {
  const { e, wt } = world();
  try {
    const rules = hold.rulesFor({ holds: [{ tool: "Write|Edit", pattern: "claude/orchestrator\\.md$", outside_worktree: false }] });
    const cfg = rules.filter((r) => r.id === "config:0");
    const ed = (p) => ({ tool_name: "Edit", tool_input: { file_path: p }, cwd: wt });
    assert.equal(heldBy(ed(path.join(wt, "claude/orchestrator.md")), wt, cfg).id, "config:0");
    assert.equal(heldBy(ed(path.join(wt, "claude/skills/x/SKILL.md")), wt, cfg), null);
    assert.equal(heldBy({ tool_name: "Read", tool_input: { file_path: path.join(wt, "claude/orchestrator.md") }, cwd: wt }, wt, cfg), null);
  } finally { e.restore(); }
});

// ---- hash and question
test("callHash drops description and sorts keys", () => {
  const a = hold.callHash("Bash", { command: "ls", description: "one" });
  assert.equal(a, hold.callHash("Bash", { command: "ls", description: "two" })); // mutation "hash with description" breaks this
  assert.equal(hold.callHash("Write", { file_path: "a", content: "b" }), hold.callHash("Write", { content: "b", file_path: "a" }));
  assert.equal(hold.callHash("Write", { x: { b: 1, a: 2 } }), hold.callHash("Write", { x: { a: 2, b: 1 } }));
  assert.notEqual(a, hold.callHash("Bash", { command: "ls -l", description: "one" }));
  assert.match(a, /^[0-9a-f]{64}$/);
});

test("question forms", () => {
  assert.equal(hold.question("Bash", { command: "git push" }), "Bash: git push");
  assert.equal(hold.question("Write", { file_path: "/a/b", content: "x" }), "Write: /a/b");
  assert.equal(hold.question("NotebookEdit", { notebook_path: "/n" }), "NotebookEdit: /n");
  assert.equal(hold.question("Other", { b: 1, a: 2 }), 'Other: {"a":2,"b":1}');
  assert.equal(hold.question("Bash", { command: "x".repeat(400) }).length, 300);
});

// ---- decide
const TABLES = ["specs", "jobs", "events", "steps", "timers", "waits", "holds", "inbox"];
const counts = (d) => Object.fromEntries(TABLES.map((t) => [t, d.prepare(`SELECT count(*) n FROM ${t}`).get().n]));
// rows enter with an event, as the core writes them, so that rebuild.check can replay them
function seed(d, table, row, spec = null) {
  db.tx(d, () => { db.put(d, table, row); db.event(d, { spec, kind: `seed_${table}`, rows: [{ table, row }] }); });
}
function decideWorld() {
  const w = world();
  const d = db.open("p");
  seed(d, "specs", { id: "S", state: "running", worktree: w.wt }, "S");
  seed(d, "jobs", { id: "J", spec: "S", kind: "implement", state: "running" }, "S");
  seed(d, "specs", { id: "T", state: "running" }, "T");
  const env = { ENGINE_JOB: "J", ENGINE_PROJECT: "p", ENGINE_DIR: w.e.engineDir, ENGINE_WORKTREE: w.wt };
  const input = (command, description) => ({ tool_name: "Bash", tool_input: { command, description }, cwd: w.wt, session_id: "sess1" });
  const done = () => { d.close(); w.e.restore(); };
  const check = () => assert.equal(rebuild.check("p").rc, 0, JSON.stringify(rebuild.check("p").diffs));
  return { ...w, d, env, input, done, check };
}
const pass = (w, over) => ({ hold_id: "pass1", spec: "S", job: "J", call_hash: hold.callHash("Bash", { command: "git push" }),
  tool: "Bash", input: "{}", created_at: 1000, expires_at: 5000, used_at: null, ...over });

test("decide: ENGINE_JOB unset is none, and nothing is created or loaded", () => {
  const e = tmpEnv();
  try {
    const r = hold.decide(null, { tool_name: "Bash", tool_input: { command: "git push" }, cwd: "/" }, { ENGINE_DIR: e.engineDir }, 1000);
    assert.deepEqual(r, { decision: "none" });
    assert.equal(fs.existsSync(e.engineDir), false);
    const code = `const h=require(${JSON.stringify(path.join(__dirname, "../lib/engine/hold.js"))});
      h.decide(null,{tool_name:"Bash",tool_input:{command:"git push"},cwd:"/"},{},1);
      const bad=Object.keys(require.cache).filter(k=>/engine\\/db\\.js$/.test(k));
      console.log(JSON.stringify({bad, sqlite: process.moduleLoadList.some(m=>/sqlite/.test(m))}));`;
    const out = JSON.parse(cp.execFileSync(process.execPath, ["-e", code], { encoding: "utf8" }));
    assert.deepEqual(out, { bad: [], sqlite: false });
  } finally { e.restore(); }
});

test("decide: a non-matching call writes nothing", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    assert.deepEqual(hold.decide(null, w.input("git status"), w.env, 1000), { decision: "none" });
    assert.deepEqual(counts(w.d), before);
    w.check();
  } finally { w.done(); }
});

test("decide: a matching call without a pass is denied with one inbox row", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    const r = hold.decide(null, w.input("git push", "d"), w.env, 1000);
    assert.equal(r.decision, "deny");
    assert.match(r.hold_id, /^[0-9a-f-]{36}$/);
    assert.equal(r.reason, `held for approval ${r.hold_id}: report status blocked with the concern "awaiting approval ${r.hold_id}", then stop`);
    assert.deepEqual(counts(w.d), { ...before, inbox: before.inbox + 1 });
    const row = w.d.prepare("SELECT * FROM inbox").get();
    assert.deepEqual([row.source, row.source_id, row.spec, row.job, row.kind, row.state], ["approval", r.hold_id, "S", "J", "hold", "new"]);
    assert.deepEqual(JSON.parse(row.payload), { hold_id: r.hold_id, tool: "Bash", input: { command: "git push", description: "d" },
      call_hash: hold.callHash("Bash", { command: "git push" }), rule: "git_push", session_id: "sess1", cwd: w.wt });
    w.check();
  } finally { w.done(); }
});

test("decide: a pass allows once, then the same call is held again", () => {
  const w = decideWorld();
  try {
    seed(w.d, "holds", pass(w), "S");
    const r = hold.decide(null, w.input("git push", "other words"), w.env, 1000);
    assert.deepEqual(r, { decision: "allow", hold_id: "pass1" });
    assert.equal(w.d.prepare("SELECT used_at FROM holds").get().used_at, 1000);
    const evs = w.d.prepare("SELECT * FROM events WHERE kind='hold_pass_used'").all();
    assert.equal(evs.length, 1);
    const rows = JSON.parse(evs[0].detail).rows;
    assert.equal(rows[0].table, "holds");
    assert.equal(rows[0].row.hold_id, "pass1");
    assert.equal(rows[0].row.used_at, 1000);
    w.check();
    const again = hold.decide(null, w.input("git push"), w.env, 1001);
    assert.equal(again.decision, "deny");
    assert.notEqual(again.hold_id, "pass1");
    assert.equal(w.d.prepare("SELECT count(*) n FROM events WHERE kind='hold_pass_used'").get().n, 1);
    w.check();
  } finally { w.done(); }
});

test("decide: an expired pass is refused", () => { // mutation "ignore expires_at" makes this allow
  const w = decideWorld();
  try {
    seed(w.d, "holds", pass(w, { expires_at: 999 }), "S");
    assert.equal(hold.decide(null, w.input("git push"), w.env, 1000).decision, "deny");
    assert.equal(w.d.prepare("SELECT used_at FROM holds").get().used_at, null);
    w.check();
  } finally { w.done(); }
});

test("decide: a pass of another spec is refused", () => { // mutation "match on hash only" makes this allow
  const w = decideWorld();
  try {
    seed(w.d, "holds", pass(w, { spec: "T" }), "T");
    assert.equal(hold.decide(null, w.input("git push"), w.env, 1000).decision, "deny");
    assert.equal(w.d.prepare("SELECT used_at FROM holds").get().used_at, null);
    w.check();
  } finally { w.done(); }
});

test("decide: a different call does not use the pass", () => {
  const w = decideWorld();
  try {
    seed(w.d, "holds", pass(w), "S");
    assert.equal(hold.decide(null, w.input("git push origin x"), w.env, 1000).decision, "deny");
    assert.equal(w.d.prepare("SELECT used_at FROM holds").get().used_at, null);
  } finally { w.done(); }
});

test("decide: a job that is not in the database is denied with a new hold", () => {
  const w = decideWorld();
  try {
    const r = hold.decide(null, w.input("git push"), { ...w.env, ENGINE_JOB: "ghost" }, 1000);
    assert.equal(r.decision, "deny");
    assert.equal(w.d.prepare("SELECT job, spec FROM inbox").get().job, "ghost");
  } finally { w.done(); }
});

test("decide: config holds come from the main checkout of the worktree (real git)", () => {
  const e = tmpEnv();
  const repo = gitRepo();
  try {
    fs.mkdirSync(path.join(repo.dir, "docs/superpowers"), { recursive: true });
    fs.writeFileSync(path.join(repo.dir, "docs/superpowers/engine.json"),
      JSON.stringify({ holds: [{ tool: "Bash", pattern: "deploy-prod", outside_worktree: false }] }));
    const wt = path.join(e.root, "wt-git");
    repo.git("worktree", "add", "-q", "-b", "side", wt);
    const env = { ENGINE_JOB: "J", ENGINE_PROJECT: "p", ENGINE_DIR: e.engineDir, ENGINE_WORKTREE: wt };
    const d = db.open("p");
    seed(d, "jobs", { id: "J", spec: "S", state: "running" }, "S");
    const r = hold.decide(null, { tool_name: "Bash", tool_input: { command: "deploy-prod now" }, cwd: wt, session_id: "s" }, env, 1);
    assert.equal(r.decision, "deny");
    assert.equal(JSON.parse(d.prepare("SELECT payload FROM inbox").get().payload).rule, "config:0");
    d.close();
  } finally { repo.cleanup(); e.restore(); }
});

test("decide: a bad config rule falls back to the default holds (stderr line, deny, none)", () => {
  const e = tmpEnv();
  const repo = gitRepo();
  try {
    fs.mkdirSync(path.join(repo.dir, "docs/superpowers"), { recursive: true });
    fs.writeFileSync(path.join(repo.dir, "docs/superpowers/engine.json"),
      JSON.stringify({ holds: [{ tool: "Bash", pattern: "(", outside_worktree: false }] }));
    const wt = path.join(e.root, "wt-bad");
    repo.git("worktree", "add", "-q", "-b", "bad", wt);
    const d = db.open("p");
    seed(d, "jobs", { id: "J", spec: "S", state: "running" }, "S");
    const env = { PATH: process.env.PATH, ENGINE_JOB: "J", ENGINE_PROJECT: "p", ENGINE_DIR: e.engineDir, ENGINE_WORKTREE: wt };
    const input = (command) => JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: wt, session_id: "s" });
    const push = runBin(env, input("git push"));
    assert.equal(push.status, 0);
    const o = JSON.parse(push.stdout).hookSpecificOutput;
    assert.equal(o.permissionDecision, "deny");
    assert.match(o.permissionDecisionReason, /^held for approval [0-9a-f-]{36}:/);
    assert.match(push.stderr, /^engine hold: bad hold rule 0: .+; using the default holds\n/);
    const status = runBin(env, input("git status"));
    assert.equal(status.stdout, "");
    d.close();
  } finally { repo.cleanup(); e.restore(); }
});

test("decide: no ENGINE_JOB is none; ENGINE_JOB without ENGINE_DIR denies a matched call and leaves others alone (fail closed)", () => {
  const push = { tool_name: "Bash", tool_input: { command: "git push" }, cwd: "/" };
  assert.deepEqual(hold.decide(null, push, {}, 1), { decision: "none" });
  assert.deepEqual(hold.decide(null, push, { ENGINE_DIR: "/x" }, 1), { decision: "none" });
  const r = hold.decide(null, push, { ENGINE_JOB: "J" }, 1);
  assert.equal(r.decision, "deny");
  assert.equal(r.reason, "engine hold: ENGINE_DIR not set for job J");
  assert.equal(hold.decide(null, push, { ENGINE_JOB: "J", ENGINE_DIR: "" }, 1).decision, "deny");
  assert.deepEqual(hold.decide(null, { tool_name: "Bash", tool_input: { command: "git status" }, cwd: "/" }, { ENGINE_JOB: "J" }, 1), { decision: "none" });
});

// ---- the process
function runBin(env, stdin) {
  const clean = { PATH: process.env.PATH, HOME: process.env.HOME };
  return cp.spawnSync(process.execPath, [HOLD_BIN], { env: { ...clean, ...env }, input: stdin, encoding: "utf8" });
}

test("bin: prints deny JSON, then allow JSON, and nothing for none", () => {
  const w = decideWorld();
  try {
    const stdin = (c) => JSON.stringify(w.input(c));
    const none = runBin(w.env, stdin("git status"));
    assert.deepEqual([none.status, none.stdout], [0, ""]);
    const deny = runBin(w.env, stdin("git push"));
    assert.equal(deny.status, 0);
    const dj = JSON.parse(deny.stdout).hookSpecificOutput;
    assert.equal(dj.hookEventName, "PreToolUse");
    assert.equal(dj.permissionDecision, "deny");
    assert.match(dj.permissionDecisionReason, /^held for approval [0-9a-f-]{36}: report status blocked/);
    seed(w.d, "holds", pass(w, { expires_at: Date.now() / 1000 + 600 }), "S");
    const allow = runBin(w.env, stdin("git push"));
    assert.equal(allow.status, 0);
    assert.equal(JSON.parse(allow.stdout).hookSpecificOutput.permissionDecision, "allow");
    w.check();
  } finally { w.done(); }
});

test("bin: unparsable stdin and unset ENGINE_JOB print nothing and exit 0", () => {
  const w = decideWorld();
  try {
    assert.deepEqual([runBin(w.env, "not json").status, runBin(w.env, "not json").stdout], [0, ""]);
    const r = runBin({}, JSON.stringify(w.input("git push")));
    assert.deepEqual([r.status, r.stdout], [0, ""]);
  } finally { w.done(); }
});

test("bin: an unwritable database after a match fails closed; before a match it stays quiet", () => {
  const w = decideWorld();
  try {
    const blocker = path.join(w.root, "file");
    fs.writeFileSync(blocker, "x");
    const env = { ...w.env, ENGINE_DIR: path.join(blocker, "sub") };
    const r = runBin(env, JSON.stringify(w.input("git push")));
    assert.equal(r.status, 0);
    const o = JSON.parse(r.stdout).hookSpecificOutput;
    assert.equal(o.permissionDecision, "deny");
    assert.match(o.permissionDecisionReason, /^engine hold check failed: .+; report status blocked$/);
    const q = runBin(env, JSON.stringify(w.input("git status")));
    assert.deepEqual([q.status, q.stdout], [0, ""]);
  } finally { w.done(); }
});

// ---- no agents in an engine job (engine-keeps-going Task 19)
//
// Mutations run against these tests (each made the named case fail; see the task report):
//   the Agent branch moved after the pass lookup    fails "... a pre-existing unexpired pass for the exact call"
//   subagent_type matched instead of tool_name      fails "... an empty tool_input"
const AGENT_REASON = "engine jobs start no agents: the engine reviews your work after this job; do the work yourself and write your report";
const NO_AGENTS_LINE = "You start no agents (no subagents, teammates or reviewers): the engine reviews this job's work in its own review job.";
const agentCall = (tool_input, cwd) => ({ tool_name: "Agent", tool_input, cwd, session_id: "sess1" });
const BYPASS = [
  ["a read-only subagent_type", { subagent_type: "Explore", prompt: "look", description: "d" }, null, "Explore"],
  ["a named teammate", { name: "reviewer-fix10", prompt: "review", isolation: "worktree", model: "haiku" }, "reviewer-fix10", null],
  ["a fork", { subagent_type: "fork", prompt: "go" }, null, "fork"],
  ["an empty tool_input", {}, null, null],
  ["a pre-existing unexpired pass for the exact call", { subagent_type: "general-purpose", prompt: "go" }, null, "general-purpose", true],
];

for (const [what, tool_input, name, subagent_type, passed] of BYPASS) {
  test(`an Agent call in an engine job is denied with the fixed reason and one agent_denied event: ${what}`, () => {
    const w = decideWorld();
    try {
      if (passed) seed(w.d, "holds", pass(w, { tool: "Agent", call_hash: hold.callHash("Agent", tool_input) }), "S");
      const before = counts(w.d);
      assert.deepEqual(hold.decide(null, agentCall(tool_input, w.wt), w.env, 1000), { decision: "deny", reason: AGENT_REASON });
      assert.deepEqual(counts(w.d), { ...before, events: before.events + 1 }, "one event: no inbox row, no wait, no hold");
      const e = w.d.prepare("SELECT * FROM events ORDER BY seq DESC LIMIT 1").get();
      assert.deepEqual([e.kind, e.job, e.spec, e.ts], ["agent_denied", "J", "S", 1000]);
      assert.deepEqual(JSON.parse(e.detail), { rows: [], via: "Agent", name, subagent_type });
      if (passed) assert.equal(w.d.prepare("SELECT used_at FROM holds").get().used_at, null);
      w.check();
    } finally { w.done(); }
  });
}

test("an Agent call is denied without an engine directory", () => {
  const w = decideWorld();
  try {
    const deny = { decision: "deny", reason: AGENT_REASON };
    const call = agentCall({ prompt: "go" }, w.wt);
    assert.equal(hold.AGENT_DENY, AGENT_REASON);
    const blocker = path.join(w.root, "file");
    fs.writeFileSync(blocker, "x");
    const missing = path.join(w.root, "no-engine-here");
    const corrupt = path.join(w.root, "corrupt");
    fs.mkdirSync(corrupt);
    fs.writeFileSync(path.join(corrupt, "p.sqlite"), "not a database ".repeat(100));
    for (const env of [{ ENGINE_JOB: "J" }, { ...w.env, ENGINE_DIR: "" }, { ...w.env, ENGINE_DIR: missing },
      { ...w.env, ENGINE_DIR: path.join(blocker, "sub") }, { ...w.env, ENGINE_DIR: corrupt }]) {
      assert.deepEqual(hold.decide(null, call, env, 1000), deny, JSON.stringify(env));
      const r = runBin(env, JSON.stringify(call));
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(JSON.parse(r.stdout).hookSpecificOutput,
        { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: AGENT_REASON }, JSON.stringify(env));
    }
    assert.equal(fs.existsSync(missing), false, "no engine directory is made for the event");
  } finally { w.done(); }
});

test("outside an engine job an Agent call is none and writes nothing", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    const { ENGINE_JOB, ...env } = w.env;
    assert.deepEqual(hold.decide(null, agentCall({ prompt: "go" }, w.wt), env, 1000), { decision: "none" });
    assert.deepEqual(counts(w.d), before);
  } finally { w.done(); }
});

// ---- no Workflow in an engine job (2026-12-11-engine-jobs-no-agents-gaps)
// Mutation: drop `|| toolName === "Workflow"` from decide's agent branch -> the first two Workflow tests fail.
const workflowCall = (tool_input, cwd) => ({ tool_name: "Workflow", tool_input, cwd, session_id: "sess1" });

test("a Workflow call in an engine job is denied with the agent reason and one agent_denied event via Workflow", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    assert.deepEqual(hold.decide(null, workflowCall({ script: "agent('x')" }, w.wt), w.env, 1000), { decision: "deny", reason: AGENT_REASON });
    assert.deepEqual(counts(w.d), { ...before, events: before.events + 1 }, "one event: no inbox row, no wait, no hold");
    const e = w.d.prepare("SELECT * FROM events ORDER BY seq DESC LIMIT 1").get();
    assert.deepEqual([e.kind, e.job, e.spec, e.ts], ["agent_denied", "J", "S", 1000]);
    assert.deepEqual(JSON.parse(e.detail), { rows: [], via: "Workflow" });
    w.check();
  } finally { w.done(); }
});

test("bin: a Workflow call in an engine job prints the agent deny, also without an engine directory", () => {
  const w = decideWorld();
  try {
    for (const env of [w.env, { ENGINE_JOB: "J" }]) {
      const r = runBin(env, JSON.stringify(workflowCall({}, w.wt)));
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(JSON.parse(r.stdout).hookSpecificOutput,
        { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: AGENT_REASON }, JSON.stringify(env));
    }
  } finally { w.done(); }
});

test("outside an engine job a Workflow call is none and writes nothing", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    const { ENGINE_JOB, ...env } = w.env;
    assert.deepEqual(hold.decide(null, workflowCall({}, w.wt), env, 1000), { decision: "none" });
    assert.deepEqual(counts(w.d), before);
  } finally { w.done(); }
});

// ---- no `claude` in an engine job's Bash (2026-12-11-engine-jobs-no-agents-gaps)
// Mutations (each makes the named cases fail):
//   drop the `(?:${ASSIGN_WORD}\s+)*` group of CLAUDE_START              -> "FOO=1 claude -p x", "A=1 B=2 claude", the via-bash decide test
//   drop the `if (inQuote(command, end)) continue;` line                 -> 'echo "a; claude -p"' and the passing-forms decide test
//   drop `&& CLAUDE_PASS.has(words[0].text)` from the pass check         -> "claude --resume", "echo hi | claude -p", "/usr/bin/env -u X claude -p"
//   call bashWords without `{ flags: true }`                             -> "claude --version", "claude -v", "claude --help", "claude --help | head -3"
const CLAUDE_DENIED = ["claude", "claude -p hi", "FOO=1 claude -p x", "A=1 B=2 claude", "env -i A=1 claude", "/usr/bin/env -u X claude -p",
  "~/.local/bin/claude -p x", "./claude", "npx -y @anthropic-ai/claude-code -p x", "npx @anthropic-ai/claude-code@latest",
  "cd x && claude -p y", "echo hi | claude -p", "x; claude", "$(claude -p x)", "git status\nclaude", "claude --version && claude -p x",
  "claude --version --print", "claude --resume",
  // a substitution inside double quotes runs; a quoted assignment value may hold spaces
  'out="$(claude -p x)"', 'echo "$(claude -p x)"', 'echo "`claude -p x`"', 'FOO="a b" claude -p x', "FOO='a b' claude -p x",
  'env FOO="a b" claude', 'A="$(claude -p x)" claude --version'];
const CLAUDE_PASSED = ["claude --version", "claude -v", "claude --help", "claude --help | head -3", "cat claude-notes.md",
  "git add claude-notes.md", "grep claude f", "rg -n claude", "which claude", 'echo "a; claude -p"', "claude-code", "./claude.sh -p",
  'git commit -m "run claude"', "'$(claude)'", "echo '`claude -p x`'", 'echo "\\$(claude -p x)"', 'echo "\\`claude -p x\\`"',
  'FOO="a b claude" ls'];

for (const c of CLAUDE_DENIED) test(`startsClaude denies: ${JSON.stringify(c)}`, () => assert.equal(hold.startsClaude(c), true));
for (const c of CLAUDE_PASSED) test(`startsClaude passes: ${JSON.stringify(c)}`, () => assert.equal(hold.startsClaude(c), false));
test("startsClaude: a missing or non-string command passes", () => {
  for (const c of [undefined, null, 3, ""]) assert.equal(hold.startsClaude(c), false, String(c));
});

test("a long run of env flags before claude is judged without exponential backtracking", () => {
  const w = decideWorld();
  try {
    const started = Date.now();
    const flags = `env${" --aa".repeat(30)}`;
    assert.deepEqual(hold.decide(null, w.input(`${flags} claude`), w.env, 1000), { decision: "deny", reason: AGENT_REASON });
    // the backtracking shows only when the run does not end in claude
    assert.equal(hold.startsClaude(`${flags} ls`), false);
    assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`);
  } finally { w.done(); }
});

test("a Bash claude start in an engine job is denied with the agent reason and one agent_denied event via bash", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    const command = "FOO=1 claude -p 'review this'";
    assert.deepEqual(hold.decide(null, w.input(command, "d"), w.env, 1000), { decision: "deny", reason: AGENT_REASON });
    assert.deepEqual(counts(w.d), { ...before, events: before.events + 1 }, "one event: no inbox row, no wait, no hold");
    const e = w.d.prepare("SELECT * FROM events ORDER BY seq DESC LIMIT 1").get();
    assert.deepEqual([e.kind, e.job, e.spec, e.ts], ["agent_denied", "J", "S", 1000]);
    assert.deepEqual(JSON.parse(e.detail), { rows: [], via: "bash", command });
    w.check();
  } finally { w.done(); }
});

test("a Bash claude start that is also a held call is the flat agent deny, with no inbox row", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    assert.deepEqual(hold.decide(null, w.input("claude -p x; git push"), w.env, 1000), { decision: "deny", reason: AGENT_REASON });
    assert.deepEqual(counts(w.d), { ...before, events: before.events + 1 });
  } finally { w.done(); }
});

test("bin: a Bash claude start prints the agent deny, also without an engine directory", () => {
  const w = decideWorld();
  try {
    for (const env of [w.env, { ENGINE_JOB: "J" }]) {
      const r = runBin(env, JSON.stringify(w.input("claude -p hi")));
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(JSON.parse(r.stdout).hookSpecificOutput,
        { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: AGENT_REASON }, JSON.stringify(env));
    }
  } finally { w.done(); }
});

test("the passing claude forms in an engine job are none and write nothing", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    for (const c of CLAUDE_PASSED) assert.deepEqual(hold.decide(null, w.input(c), w.env, 1000), { decision: "none" }, c);
    assert.deepEqual(counts(w.d), before);
  } finally { w.done(); }
});

test("outside an engine job every denied claude form is none and writes nothing", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    const { ENGINE_JOB, ...env } = w.env;
    for (const c of CLAUDE_DENIED) assert.deepEqual(hold.decide(null, w.input(c), env, 1000), { decision: "none" }, c);
    assert.deepEqual(counts(w.d), before);
  } finally { w.done(); }
});

test("other tools in an engine job are unchanged", () => {
  const w = decideWorld();
  try {
    const before = counts(w.d);
    for (const input of [{ tool_name: "Read", tool_input: { file_path: path.join(w.wt, "a.js") }, cwd: w.wt }, w.input("git status"),
      { tool_name: "Task", tool_input: { subagent_type: "Explore" }, cwd: w.wt },
      { tool_name: "SendMessage", tool_input: { to: "team-lead", message: "m" }, cwd: w.wt }]) {
      assert.deepEqual(hold.decide(null, input, w.env, 1000), { decision: "none" }, input.tool_name);
    }
    assert.deepEqual(counts(w.d), before);
  } finally { w.done(); }
});

// ---- the briefs: a real engine over the fake backend, through every kind of job it writes a brief for
const BRIEF_SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const BRIEF_PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const BLOCKED = report({ status: "blocked", commits: [], concerns: ["stuck"] });
const PASS = report({ verdict: "pass", findings: [] });
const FINDINGS = report({ verdict: "findings", findings: [{ severity: "important", task: 1, text: "wrong in 1" }] });
const DECIDE = report({ decision: "fail_spec", ruling: "no", cost_if_wrong: "a day" });
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 2 }, { status: "ready", at: 3 }];

// Runs one spec to its end and returns its job rows with each brief's text.
async function briefsOf(script, integrate) {
  const e = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "ebrief-"));
  let eng;
  try {
    for (const rel of [BRIEF_SPEC, BRIEF_PLAN]) fs.mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true });
    fs.writeFileSync(path.join(wt, `${BRIEF_PLAN}.tasks.json`), JSON.stringify({ tasks: [{ subject: "T1",
      description: `Do T1.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\`` }] }));
    fs.writeFileSync(path.join(wt, BRIEF_SPEC), "# Demo\n");
    const ctl = path.join(e.root, "tmux-ctl");
    fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\nexit 0\n", { mode: 0o755 });
    const clock = { t: 1000 };
    eng = core.start({ project: "p", repo: wt, backend: fake.createBackend({ script, now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
      integrate, revert: async () => {}, finalize: async () => {}, tell: () => {}, notify: () => {},
      transcriptRoot: path.join(e.root, "transcripts"), sleep: async () => { clock.t += 5; } });
    eng.addSpec({ id: BRIEF_SPEC, plan: BRIEF_PLAN, worktree: wt, branch: "spec-demo", integration: "keep", push: 0, batch: "b1" });
    for (let i = 0; eng.db.prepare("SELECT state FROM specs").get().state !== "done"; i++) {
      assert.ok(i < 600, "the spec did not end");
      clock.t += 5;
      await eng.tick();
    }
    return eng.db.prepare("SELECT * FROM jobs ORDER BY rowid").all().map((j) => ({ ...j, text: fs.readFileSync(j.brief, "utf8") }));
  } finally {
    if (eng) eng.stop();
    e.restore();
    fs.rmSync(wt, { recursive: true, force: true });
  }
}

test("every brief carries the no-agents line once", async () => {
  let reviews = 0;
  let merges = 0;
  const script = { implement1: worker(DONE), get review1() { return worker(reviews++ ? PASS : FINDINGS); }, fix1: worker(DONE),
    final_review: worker(FINDINGS), fix_wave: worker(DONE), re_review: worker(PASS), ci_fix: worker(DONE) };
  const red = { outcome: "ci_red", mode: "fix", url: "https://github.com/o/r/pull/7", logs: "/e/logs/ci-red-0.log", round: 0, checks: ["test"] };
  const jobs = await briefsOf(script, async () => (merges++ ? { outcome: "merged" } : red));
  const stuck = await briefsOf({ implement1: worker(BLOCKED), architect: worker(DECIDE) }, async () => ({ outcome: "merged" }));
  const all = jobs.concat(stuck);
  assert.deepEqual([...new Set(all.map((j) => j.kind))].sort(),
    ["architect", "ci_fix", "final_review", "fix", "fix_wave", "implement", "re_review", "review"]);
  for (const j of all) {
    assert.equal(j.text.split(NO_AGENTS_LINE).length - 1, 1, `${j.kind} ${j.id}:\n${j.text}`);
    // directly after the report contract, which ends with its json:status block (the architect's has no `## Report` heading)
    assert.ok(j.text.includes(`\n\`\`\`\n${j.kind === "architect" ? "\n`recommend` is required for `park`: it is the answer you would give the user, shown with the question.\n" : ""}\n${NO_AGENTS_LINE}\n`),
      `${j.kind}: the line follows the report section:\n${j.text}`);
  }
});

test("leak check: the real engine directory was not touched", () => {
  const real = path.join(os.homedir(), ".local/state/agent-board/engine");
  assert.equal(fs.existsSync(real) && fs.readdirSync(real).some((f) => f.startsWith("p.sqlite")), false);
});
