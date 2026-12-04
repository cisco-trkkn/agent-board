"use strict";
// Own files: the paths a spec's own commits changed, without work merged or rebased in from main.
// Every case runs real git in a temp repo; `base` is the ORIGINAL fork point, where the plain
// `git diff base..head` also lists the target's files. The same cases as board/tests/test_metrics_own_files.py.
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { scratchRepo, cleanup } = require("./helpers.js");

const LIB = "../lib/registry/";
const SPEC = "docs/superpowers/specs/x-design.md";
const FENCE = "```";
const REPO = path.join(__dirname, "../..");

// A repo whose root commit holds a plan with an empty manifest, so computeFacts' `missed` is its touched set.
function repo(t) {
  const r = scratchRepo();
  t.after(() => cleanup(r.dir));
  const m = { spec: SPEC, base: "x", depends_on: [], writes: [], reads: [] };
  r.write("docs/superpowers/plans/p.md", `# Plan\n\n**Spec:** ${SPEC}\n\n${FENCE}json:manifest\n${JSON.stringify(m)}\n${FENCE}\n`);
  r.one = (rel) => { r.write(rel, "x\n"); return r.commit(rel); };
  r.merge = (branch) => r.git("merge", "-q", "--no-ff", "--no-edit", branch);
  r.fork = r.commit("root");
  return r;
}

// The own set, asserted equal through computeFacts (the caller) and ownFiles.
function both(r, base, head) {
  const { ownFiles } = require(LIB + "git.js");
  const { computeFacts } = require(LIB + "facts.js");
  const facts = computeFacts(r.dir, SPEC, base, head);
  const own = ownFiles(r.dir, base, head).sort();
  assert.deepStrictEqual(facts.missed, own);
  assert.strictEqual(facts.touched, own.length);
  return own;
}

test("ownFiles: merged mid-way excludes the target's files", (t) => {
  const r = repo(t);
  r.git("checkout", "-q", "-b", "b");
  r.one("a.txt");
  r.git("checkout", "-q", "main");
  r.one("m1.txt");
  r.git("checkout", "-q", "b");
  r.merge("main");
  const head = r.one("b.txt");
  r.git("checkout", "-q", "main");
  r.one("m2.txt");
  r.merge("b");
  assert.deepStrictEqual(both(r, r.fork, head), ["a.txt", "b.txt"]);
});

test("ownFiles: rebased branch with the pre-rebase base", (t) => {
  const r = repo(t);
  r.git("checkout", "-q", "-b", "b");
  r.one("a.txt");
  r.git("checkout", "-q", "main");
  r.one("m1.txt");
  r.git("checkout", "-q", "b");
  r.git("rebase", "-q", "main");
  const head = r.one("b.txt");
  assert.deepStrictEqual(both(r, r.fork, head), ["a.txt", "b.txt"]);
});

test("ownFiles: branch on an unmerged branch, merged after it", (t) => {
  const r = repo(t);
  r.git("checkout", "-q", "-b", "q");
  r.one("q.txt");
  r.git("checkout", "-q", "-b", "b");
  const head = r.one("b.txt");
  r.git("checkout", "-q", "main");
  r.merge("q");
  r.one("later.txt");
  r.merge("b");
  r.one("after.txt");
  assert.deepStrictEqual(both(r, r.fork, head), ["b.txt"]);
});

test("ownFiles: a fast-forwarded run keeps its files", (t) => {
  // mutation: exclude ^main for every head -> the set empties (head sits on main's own line)
  const r = repo(t);
  r.git("checkout", "-q", "-b", "b");
  r.one("a.txt");
  const head = r.one("b.txt");
  r.git("checkout", "-q", "main");
  r.git("merge", "-q", "--ff-only", "b");
  r.one("after.txt");
  assert.deepStrictEqual(both(r, r.fork, head), ["a.txt", "b.txt"]);
});

test("ownFiles: docs/superpowers paths are never own", (t) => {
  const r = repo(t);
  r.git("checkout", "-q", "-b", "b");
  r.one("docs/superpowers/notes/n.md");
  const head = r.one("a.txt");
  assert.deepStrictEqual(both(r, r.fork, head), ["a.txt"]);
});

test("ownFiles: an unknown commit gives null", (t) => {
  const { ownFiles } = require(LIB + "git.js");
  const r = repo(t);
  assert.strictEqual(ownFiles(r.dir, r.fork, "0".repeat(40)), null);
});

// stall-watch in this repo: branched from an unmerged branch, merged later by c1a28bb, `merge: null` recorded.
const has = (sha) => spawnSync("git", ["-C", REPO, "cat-file", "-e", `${sha}^{commit}`]).status === 0;
test("ownFiles: real state, stall-watch has its 17 files", { skip: !["6cdfc626", "e6fd5e42", "c1a28bb"].every(has) && "stall-watch commits are not in this clone" }, () => {
  const { ownFiles, git } = require(LIB + "git.js");
  const own = ownFiles(REPO, "6cdfc626", "e6fd5e42").sort();
  const probe = git(REPO, ["log", "--no-merges", "--name-only", "--format=", "6cdfc626..e6fd5e42", "^c1a28bb^1"]).out
    .split("\n").filter((p) => p && !p.startsWith("docs/superpowers/"));
  assert.deepStrictEqual(own, [...new Set(probe)].sort());
  assert.strictEqual(own.length, 17);
});
