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

// Merged mid-way: b commits a.txt, merges main (m1.txt), commits b.txt, and is merged into main. Returns b's head.
function midway(r) {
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
  return head;
}

// The PR-checkout shape: a detached HEAD and no local branch; `origin` keeps main as refs/remotes/origin/main.
function dropLocalBranches(r, origin) {
  if (origin) r.git("update-ref", "refs/remotes/origin/main", "refs/heads/main");
  r.git("checkout", "-q", "--detach");
  for (const b of r.git("for-each-ref", "--format=%(refname:short)", "refs/heads").split(/\s+/).filter(Boolean)) r.git("branch", "-q", "-D", b);
}

test("ownFiles: merged mid-way excludes the target's files", (t) => {
  const r = repo(t);
  const head = midway(r);
  assert.deepStrictEqual(both(r, r.fork, head), ["a.txt", "b.txt"]);
});

test("ownFiles: origin/main stands in for a missing local main (merged)", (t) => {
  // mutation: resolve only the local `main` -> nothing is excluded and m1.txt joins the set
  const r = repo(t);
  const head = midway(r);
  const withMain = both(r, r.fork, head);
  dropLocalBranches(r, true);
  assert.deepStrictEqual(both(r, r.fork, head), withMain);
  assert.deepStrictEqual(withMain, ["a.txt", "b.txt"]);
});

test("ownFiles: origin/main stands in for a missing local main (unmerged)", (t) => {
  // mutation: case (c) excludes a bare `^main` -> git log fails (null), or with no exclusion m1.txt joins
  const r = repo(t);
  r.git("checkout", "-q", "-b", "b");
  r.one("a.txt");
  r.git("checkout", "-q", "main");
  r.one("m1.txt");
  r.git("checkout", "-q", "b");
  r.git("rebase", "-q", "main");
  const head = r.one("b.txt");
  const withMain = both(r, r.fork, head);
  dropLocalBranches(r, true);
  assert.deepStrictEqual(both(r, r.fork, head), withMain);
  assert.deepStrictEqual(withMain, ["a.txt", "b.txt"]);
});

test("ownFiles: neither main nor origin/main excludes nothing", (t) => {
  // the lead's ruling, pinned: no target ref -> no exclusion (not null, not an error)
  const r = repo(t);
  const head = midway(r);
  dropLocalBranches(r, false);
  assert.deepStrictEqual(both(r, r.fork, head), ["a.txt", "b.txt", "m1.txt"]);
});

test("ownFiles: a tag named main does not replace the branch", (t) => {
  // mutation: a bare `main` -> git resolves the tag (the fork point), so m1.txt joins the set
  const r = repo(t);
  const head = midway(r);
  r.git("tag", "main", r.fork);
  assert.deepStrictEqual(both(r, r.fork, head), ["a.txt", "b.txt"]);
});

test("ownFiles: a file named main does not hide the branch", (t) => {
  // mutation: a bare `main` -> "ambiguous argument: both revision and filename", so nothing is excluded
  const r = repo(t);
  const head = midway(r);
  r.write("main", "x\n");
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
