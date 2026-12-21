"use strict";
// tier: fast
// plan_patch.js (S2 D1, D2, C3, C7): the plan's patch block, its commit subject, and the review-skip file rules.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const pp = require("../lib/plan_patch");

const DIFF = [
  "diff --git a/src/a.js b/src/a.js",
  "index 1111111..2222222 100644",
  "--- a/src/a.js",
  "+++ b/src/a.js",
  "@@ -1,3 +1,3 @@",
  " one",
  "-two",
  "+### Task 9: not a heading, a patch line",
  " three",
].join("\n");
const PLAN = [
  "# Demo plan", "",
  "### Task 1: no patch", "", "- [ ] Step 3: commit", "", "```bash", "git add src/x.js", 'git commit -m "feat(demo): add x" -- src/x.js', "```", "",
  "### Task 2: with a patch", "", "**Patch:**", "", "```diff", DIFF, "```", "", "- [ ] **Step 2: Commit** (`fix(demo): swap two`)", "",
  "### Task 3: an open fence", "", "**Patch:**", "```diff", DIFF, "",
  "### Task 4: a patch line with prose after it", "", "**Patch:** see below", "", "```diff", DIFF, "```", "",
  "### Task 5: four backticks", "", "**Patch:**", "````diff", DIFF, "```", "+still inside", "````", "",
  "### Task 12: last", "", "Nothing here.", "",
].join("\n");

test("patchOf returns the fenced diff of the task's own section, with a final newline", () => {
  assert.equal(pp.patchOf(PLAN, 2), DIFF + "\n");
});
test("a task without a Patch line has no patch, and another task's patch is not taken for it", () => {
  assert.equal(pp.patchOf(PLAN, 1), null);
  assert.equal(pp.patchOf(PLAN, 12), null);
});
test("a task number that is a prefix of another is not confused with it", () => {
  assert.deepEqual(pp.section(PLAN, 1)[0], "### Task 1: no patch");
  assert.deepEqual(pp.section(PLAN, 12)[0], "### Task 12: last");
  assert.deepEqual(pp.section(PLAN, 7), []);
});
test("an unterminated fence is no patch", () => {
  assert.equal(pp.patchOf(PLAN, 3), null);
});
test("a Patch line with other text on it is no patch", () => {
  assert.equal(pp.patchOf(PLAN, 4), null);
});
test("a longer fence closes only on its own length", () => {
  assert.equal(pp.patchOf(PLAN, 5), DIFF + "\n```\n+still inside\n");
});
test("a patch line that looks like a task heading does not end the section", () => {
  assert.match(pp.patchOf(PLAN, 2), /\+### Task 9: not a heading/);
});
test("commitSubject: the git commit -m of the section, else a backticked subject, else chore: task N", () => {
  assert.equal(pp.commitSubject(PLAN, 1), "feat(demo): add x");
  assert.equal(pp.commitSubject(PLAN, 2), "fix(demo): swap two");
  assert.equal(pp.commitSubject(PLAN, 12), "chore: task 12");
  assert.equal(pp.commitSubject(PLAN, 7), "chore: task 7");
});
test("patchPaths lists the files git parses from the patch", () => {
  assert.deepEqual(pp.patchPaths(DIFF + "\n"), { paths: ["src/a.js"] });
});
// `git apply --numstat` names only the new path of a rename or a copy: the old one is a path of the patch too
test("patchPaths lists both sides of a rename and of a copy", () => {
  const moved = [
    "diff --git a/keep.txt b/copy.txt", "similarity index 100%", "copy from keep.txt", "copy to copy.txt",
    "diff --git a/old.txt b/new.txt", "similarity index 73%", "rename from old.txt", "rename to new.txt", "index f384549..c6a1cb7 100644",
    "--- a/old.txt", "+++ b/new.txt", "@@ -1,4 +1,4 @@", " one", " two", " three", "-four", "+FOUR", "",
  ].join("\n");
  const r = pp.patchPaths(moved);
  assert.deepEqual([...r.paths].sort(), ["copy.txt", "keep.txt", "new.txt", "old.txt"]);
  assert.equal(new Set(r.paths).size, r.paths.length, "each path once");
});
test("patchPaths reports text that is not a diff", () => {
  const r = pp.patchPaths("just words\nno diff here\n");
  assert.equal(r.paths, undefined);
  assert.match(r.error, /No valid patches|patch/i);
});
test("isDoc: docs/** and *.md outside claude/", () => {
  assert.equal(pp.isDoc("docs/superpowers/notes/x.txt"), true);
  assert.equal(pp.isDoc("README.md"), true);
  assert.equal(pp.isDoc("engine/README.md"), true);
  assert.equal(pp.isDoc("claude/worker.md"), false);
  assert.equal(pp.isDoc("claude/jobs/implement.md"), false);
  assert.equal(pp.isDoc("engine/lib/x.js"), false);
});
test("TEST_FILE matches the four C7 shapes and nothing else here", () => {
  for (const p of ["engine/test/a.js", "board/tests/x.py", "src/a.test.js", "pkg/a_test.go", "tools/test_x.zsh", "test_y.py"]) assert.equal(pp.TEST_FILE.test(p), true, p);
  for (const p of ["engine/lib/a.js", "src/latest.js", "src/contest/a.js", "attest_x.py"]) assert.equal(pp.TEST_FILE.test(p), false, p);
});
test("skipAllowed: only with the flag, a known diff, and every changed path a declared test or a doc", () => {
  const task = { review: "skip", files: ["engine/test/a.test.js", "docs/x.md"] };
  assert.equal(pp.skipAllowed(task, ["engine/test/a.test.js", "docs/x.md", "README.md"]), true);
  assert.equal(pp.skipAllowed(task, []), true);
  assert.equal(pp.skipAllowed(task, ["engine/lib/engine/core.js"]), false);
  assert.equal(pp.skipAllowed(task, ["engine/test/other.test.js"]), false); // a test file the task did not declare
  assert.equal(pp.skipAllowed(task, ["claude/jobs/review.md"]), false);
  assert.equal(pp.skipAllowed(task, undefined), false); // an unknown diff is reviewed
  assert.equal(pp.skipAllowed(task, null), false);
  assert.equal(pp.skipAllowed({ files: task.files }, ["docs/x.md"]), false); // no flag
  assert.equal(pp.skipAllowed({ review: "yes", files: task.files }, ["docs/x.md"]), false);
});
test("forcing names the paths that force the review", () => {
  assert.deepEqual(pp.forcing(["engine/test/a.test.js"], ["engine/test/a.test.js", "engine/lib/x.js", "bin/tmux-ctl"]), ["engine/lib/x.js", "bin/tmux-ctl"]);
});
test("unskippable: the files that make review: skip a planning mistake", () => {
  assert.deepEqual(pp.unskippable(["engine/test/a.test.js", "docs/x.md", "engine/lib/x.js", "claude/worker.md"]), ["engine/lib/x.js", "claude/worker.md"]);
  assert.deepEqual(pp.unskippable(["engine/test/a.test.js", "README.md"]), []);
  assert.deepEqual(pp.unskippable(undefined), []);
});
