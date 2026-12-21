"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { gitRepo } = require("./engine_helpers");
const { run } = require("../lib/engine/self_apply");
const { patchOf } = require("../lib/plan_patch");

const SUBJECT = "feat(engine): add things";

// A repo with a.txt (committed, with an empty context line) and b.txt, and a patch built by real git:
// a.txt edited, c.txt created. The worktree is restored afterwards.
function fixture() {
  const r = gitRepo();
  const w = (f, s) => fs.writeFileSync(path.join(r.dir, f), s);
  w("a.txt", "one\n\ntwo\nthree\n");
  w("b.txt", "bee\n");
  r.git("add", "a.txt", "b.txt");
  r.git("commit", "-q", "-m", "files");
  w("a.txt", "one\n\ntwo\nTHREE\n");
  w("c.txt", "new\n");
  r.git("add", "-N", "c.txt");
  const patch = r.git("diff");
  r.git("reset", "-q");
  r.git("checkout", "--", "a.txt");
  fs.rmSync(path.join(r.dir, "c.txt"));
  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "sa-scratch-"));
  const scratch = path.join(scratchDir, "t.patch");
  const base = r.git("rev-parse", "HEAD").trim();
  const status = () => r.git("status", "--porcelain");
  const read = (f) => fs.readFileSync(path.join(r.dir, f), "utf8");
  const go = (o = {}) => run({ wt: r.dir, patch, verifyCommand: "true", subject: SUBJECT, scratch, env: process.env, timeoutMs: 20000, ...o });
  const cleanup = () => { r.cleanup(); fs.rmSync(scratchDir, { recursive: true, force: true }); };
  return { ...r, patch, scratch, base, status, read, go, w, cleanup };
}
const head = (f) => f.git("rev-parse", "HEAD").trim();
function withFix(fn) { return async () => { const f = fixture(); try { await fn(f); } finally { f.cleanup(); } }; }
function stubAgentCi(exitCode) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "sa-stub-"));
  const marker = path.join(d, "ran");
  fs.writeFileSync(path.join(d, "agent-ci"), `#!/bin/sh\ntouch ${marker}\nexit ${exitCode}\n`, { mode: 0o755 });
  return { env: { ...process.env, PATH: `${d}:${process.env.PATH}` }, ran: () => fs.existsSync(marker), cleanup: () => fs.rmSync(d, { recursive: true, force: true }) };
}

test("a clean patch with a green Verify ends in one commit", withFix((f) => {
  const r = f.go();
  assert.equal(r.applied, true);
  assert.equal(r.base, f.base);
  assert.equal(f.git("rev-parse", "HEAD^").trim(), r.base);
  assert.equal(r.sha, head(f));
  assert.equal(f.git("log", "-1", "--format=%s").trim(), SUBJECT);
  assert.deepEqual([...r.changed].sort(), ["a.txt", "c.txt"]);
  assert.equal(f.status(), "");
  assert.ok(fs.existsSync(f.scratch));
  assert.equal(f.read("a.txt"), "one\n\ntwo\nTHREE\n");
}));

test("the patch of a plan survives the round trip", withFix((f) => {
  assert.match(f.patch, /\n \n|\n\n/, "fixture has an empty context line");
  const plan = `# P\n\n### Task 1\n\n**Patch:**\n\n\`\`\`diff\n${f.patch}\`\`\`\n\n### Task 2\nx\n`;
  const back = patchOf(plan, 1);
  const r = f.go({ patch: back });
  assert.equal(r.applied, true, JSON.stringify(r));
  assert.equal(f.status(), "");
}));

test("a conflicting patch is red at stage apply and leaves no conflict marker", withFix((f) => {
  f.w("a.txt", "one\n\ntwo\nOTHER\n");
  f.git("commit", "-q", "-am", "diverge");
  const b = head(f);
  const r = f.go();
  assert.equal(r.applied, false);
  assert.equal(r.stage, "apply");
  assert.equal(head(f), b);
  assert.equal(f.status(), "");
  assert.equal(f.read("a.txt"), "one\n\ntwo\nOTHER\n");
  assert.ok(!fs.existsSync(path.join(f.dir, "c.txt")));
}));

test("a failed patch that created a file leaves no untracked file", withFix((f) => {
  const r = f.go({ verifyCommand: "false" });
  assert.equal(r.applied, false);
  assert.equal(r.stage, "verify");
  assert.match(r.reason, /^rc 1/);
  assert.equal(f.read("a.txt"), "one\n\ntwo\nthree\n");
  assert.ok(!fs.existsSync(path.join(f.dir, "c.txt")));
  assert.equal(f.status(), "");
  assert.equal(head(f), f.base);
}));

test("text that is not a diff is red at stage apply and touches nothing", withFix((f) => {
  const r = f.go({ patch: "hello, not a diff\n" });
  assert.equal(r.applied, false);
  assert.equal(r.stage, "apply");
  assert.equal(f.status(), "");
  assert.equal(head(f), f.base);
}));

test("an already-applied patch changes nothing and makes no commit", withFix((f) => {
  assert.equal(f.go().applied, true);
  const b = head(f);
  const r = f.go();
  assert.equal(r.applied, false);
  assert.equal(r.stage, "apply");
  assert.equal(r.reason, "the patch changes nothing");
  assert.equal(head(f), b);
  assert.equal(f.status(), "");
}));

test("a dirty patch path is a red precheck and the edit survives", withFix((f) => {
  f.w("a.txt", "my own edit\n");
  const r = f.go();
  assert.equal(r.applied, false);
  assert.equal(r.stage, "precheck");
  assert.equal(f.read("a.txt"), "my own edit\n");
  assert.equal(head(f), f.base);
}));

test("a staged change elsewhere is a red precheck and stays staged", withFix((f) => {
  f.w("b.txt", "staged\n");
  f.git("add", "b.txt");
  const r = f.go();
  assert.equal(r.applied, false);
  assert.equal(r.stage, "precheck");
  assert.equal(f.status(), "M  b.txt\n");
  assert.equal(f.read("b.txt"), "staged\n");
}));

test("an untracked file outside the patch is never touched", withFix((f) => {
  f.w("keep.txt", "mine\n");
  const check = () => { assert.equal(f.read("keep.txt"), "mine\n"); assert.match(f.status(), /\?\? keep\.txt/); };
  assert.equal(f.go({ verifyCommand: "false" }).applied, false); check();
  assert.equal(f.go({ patch: "nope\n" }).applied, false); check();
  assert.equal(f.go({ verifyCommand: "" }).applied, false); check();
  assert.equal(f.go({ verifyCommand: "sleep 5", timeoutMs: 300 }).applied, false); check();
  assert.equal(f.go().applied, true); check();
  assert.equal(f.go().applied, false); check();
}));

test("an empty verifyCommand never applies", withFix((f) => {
  const r = f.go({ verifyCommand: "  " });
  assert.equal(r.applied, false);
  assert.equal(r.stage, "precheck");
  assert.equal(r.reason, "no verifyCommand");
  assert.equal(f.status(), "");
  assert.equal(head(f), f.base);
}));

test("a Verify that is not a command is red", withFix((f) => {
  const r = f.go({ verifyCommand: "no-such-command-xyz" });
  assert.equal(r.applied, false);
  assert.equal(r.stage, "verify");
  assert.match(r.reason, /^rc 127/);
  assert.equal(f.status(), "");
}));

test("a Verify that outlives timeoutMs is red and cleaned up", withFix((f) => {
  const t0 = Date.now();
  const r = f.go({ verifyCommand: "sleep 5", timeoutMs: 300 });
  assert.ok(Date.now() - t0 < 4000);
  assert.equal(r.applied, false);
  assert.equal(r.stage, "verify");
  assert.match(r.reason, /^timed out/);
  assert.equal(f.status(), "");
  assert.equal(head(f), f.base);
}));

test("agent-ci check runs after a green Verify when the worktree has .agent-ci.yml", withFix((f) => {
  const stub = stubAgentCi(1);
  try {
    let r = f.go({ env: stub.env });
    assert.equal(r.applied, true);
    assert.equal(stub.ran(), false, "no .agent-ci.yml: the stub is never run");
    f.git("reset", "-q", "--hard", f.base);
    f.w(".agent-ci.yml", "x: 1\n");
    f.git("add", ".agent-ci.yml");
    f.git("commit", "-q", "-m", "ci");
    const b = head(f);
    r = f.go({ env: stub.env });
    assert.equal(stub.ran(), true);
    assert.equal(r.applied, false);
    assert.equal(r.stage, "verify");
    assert.equal(f.status(), "");
    assert.equal(head(f), b);
  } finally { stub.cleanup(); }
}));

test("the reason is one line of at most 200 characters", withFix((f) => {
  const r = f.go({ verifyCommand: "for i in 1 2 3 4 5 6 7 8 9 10; do printf '%0500d\\n' 0; done; exit 1" });
  assert.equal(r.applied, false);
  assert.ok(r.reason.length <= 200);
  assert.ok(!/\n/.test(r.reason));
  assert.ok(fs.readFileSync(r.log, "utf8").split("0").length > 4900);
  assert.equal(r.log, f.scratch.replace(/\.patch$/, ".log"));
}));

test("the module's source names no forbidden git command", () => {
  const src = fs.readFileSync(path.join(__dirname, "../lib/engine/self_apply.js"), "utf8");
  for (const bad of ["reset --hard", "clean", "stash", "checkout -b"]) assert.ok(!src.includes(bad), bad);
});
