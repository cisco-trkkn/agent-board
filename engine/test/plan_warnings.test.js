"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { run, scratchRepo, cleanup } = require("./helpers.js");
const { planWarnings } = require("../lib/registry/plan_warnings.js");

const F = "```";
const tasks = (list) => JSON.stringify({ tasks: list.map((meta, i) => ({ id: String(i), description: `x\n\n${F}json:metadata\n${JSON.stringify(meta)}\n${F}\n` })) });
const sec = (n, body) => `### Task ${n}: t\n\n${body}\n`;
const patchBlock = (p) => `**Patch:**\n\n${F}diff\n${p}${F}\n`;

// a real diff made by git
function goodPatch(file) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "pw-"));
  const g = (...a) => cp.execFileSync("git", ["-C", d, ...a], { encoding: "utf8" });
  g("init", "-q");
  fs.writeFileSync(path.join(d, file), "hi\n");
  g("add", "-N", file);
  const out = g("diff", "--no-color");
  fs.rmSync(d, { recursive: true, force: true });
  return out;
}

test("a patch git cannot parse draws a warning with git's reason", () => {
  const w = planWarnings(sec(1, "x") + sec(2, patchBlock("this is not a diff\n")), tasks([{ files: ["a"] }, { files: ["a"] }]));
  assert.strictEqual(w.length, 1);
  assert.match(w[0], /^warn: Task 2: Patch block does not parse as a diff: \S/);
});
test("a Patch line with no closed diff fence draws the same warning", () => {
  const w = planWarnings(sec(1, `**Patch:**\n\n${F}diff\n+x\n`), tasks([{ files: ["a"] }]));
  assert.deepStrictEqual(w, ["warn: Task 1: Patch block does not parse as a diff: no closed diff fence after **Patch:**"]);
  assert.deepStrictEqual(planWarnings(sec(1, "**Patch:** see below"), tasks([{}])), []);
  assert.deepStrictEqual(planWarnings(sec(1, "Use the **Patch:** line."), tasks([{}])), []);
});
test("a patch path outside the task's files draws one warning per path", () => {
  const p = goodPatch("a.txt") + goodPatch("b.txt");
  const w = planWarnings(sec(1, patchBlock(p)), tasks([{ files: ["c.txt"] }]));
  assert.deepStrictEqual(w, ["warn: Task 1: Patch names a file outside the task's files: a.txt", "warn: Task 1: Patch names a file outside the task's files: b.txt"]);
});
// a real rename patch made by git: old.txt moved to new.txt
function renamePatch() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "pw-"));
  const g = (...a) => cp.execFileSync("git", ["-C", d, "-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" });
  g("init", "-q");
  fs.writeFileSync(path.join(d, "old.txt"), "one\ntwo\nthree\n");
  g("add", "old.txt");
  g("commit", "-q", "-m", "base");
  g("mv", "old.txt", "new.txt");
  const out = g("diff", "--cached", "-M", "--no-color");
  fs.rmSync(d, { recursive: true, force: true });
  return out;
}
test("the old path of a rename is a file the patch names", () => {
  const p = renamePatch();
  assert.match(p, /^rename from old\.txt$/m);
  assert.deepStrictEqual(planWarnings(sec(1, patchBlock(p)), tasks([{ files: ["new.txt"] }])), ["warn: Task 1: Patch names a file outside the task's files: old.txt"]);
  assert.deepStrictEqual(planWarnings(sec(1, patchBlock(p)), tasks([{ files: ["new.txt", "old.txt"] }])), []);
});
test("review: skip beside a non-test, non-doc file draws one warning naming every such file", () => {
  const w = planWarnings("", tasks([{ review: "skip", files: ["lib/a.js", "lib/b.js", "test/a.test.js", "docs/x.md"] }]));
  assert.strictEqual(w.length, 1);
  assert.match(w[0], /Task 1: review: skip on a task with non-test, non-doc files: lib\/a\.js, lib\/b\.js$/);
  assert.deepStrictEqual(planWarnings("", tasks([{ review: "skip", files: ["test/a.test.js", "docs/x.md"] }])), []);
});
test("a plan with neither draws nothing", () => {
  assert.deepStrictEqual(planWarnings(sec(1, patchBlock(goodPatch("a.txt"))), tasks([{ files: ["a.txt"] }])), []);
  assert.deepStrictEqual(planWarnings("# p\n", tasks([{ files: ["a"] }])), []);
  assert.deepStrictEqual(planWarnings("x", "not json"), []);
});

// ---- validate ----
const planWith = (base, body) => `# Plan\n\n${F}json:manifest\n${JSON.stringify({ spec: "s", base, depends_on: [], writes: [{ path: "new.txt", mode: "create" }], reads: [] })}\n${F}\n\n${body}`;
function fixture(t, { body, taskFiles }) {
  const r = scratchRepo();
  t.after(() => cleanup(r.dir));
  r.write("old.txt", "x\n");
  const base = r.commit("base");
  const plan = "docs/superpowers/plans/p.md";
  r.write(plan, planWith(base, body));
  r.write(plan + ".tasks.json", tasks([{ files: taskFiles }]));
  return { r, plan };
}
test("validate prints the warnings after its defects and keeps its exit code", (t) => {
  const bad = sec(1, patchBlock("junk\n"));
  const a = fixture(t, { body: bad, taskFiles: ["new.txt"] });
  const ra = run(["validate", a.plan], { cwd: a.r.dir });
  assert.strictEqual(ra.code, 0);
  assert.match(ra.stdout, /^warn: Task 1: Patch block does not parse as a diff: /);
  const b = fixture(t, { body: bad, taskFiles: ["new.txt", "uncovered.txt"] });
  const rb = run(["validate", b.plan], { cwd: b.r.dir });
  assert.strictEqual(rb.code, 1);
  const ls = rb.stdout.split("\n").filter(Boolean);
  assert.strictEqual(ls[0], "task file not covered: uncovered.txt");
  assert.match(ls[1], /^warn: Task 1:/);
  const c = fixture(t, { body: sec(1, "nothing"), taskFiles: ["new.txt"] });
  const rc = run(["validate", c.plan], { cwd: c.r.dir });
  assert.deepStrictEqual([rc.code, rc.stdout], [0, ""]);
});
