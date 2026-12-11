"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { run, scratchRepo, cleanup } = require("./helpers.js");

const FENCE = "```";
const planText = (m) =>
  `# Plan\n\n**Spec:** docs/superpowers/specs/x-design.md\n\n${FENCE}json:manifest\n${JSON.stringify(m)}\n${FENCE}\n`;
const tj = (tasks) => JSON.stringify({ tasks: tasks.map((t) => ({ subject: t.subject, description:
  `x\n\n${FENCE}json:metadata\n${JSON.stringify({ files: [], modelTier: t.tier || "standard", ...(t.one ? { oneDeliverable: t.one } : {}) })}\n${FENCE}\n` })) });

const W = "Task 2: Layout opens the window; teammates land after it";
const WARN = "warn: standard task joins deliverables: Task 2 (Layout opens the window | teammates land after it)";

test("clauses: split on top-level ; and ' + ' only", () => {
  const { clauses } = require("../lib/registry/split.js");
  assert.deepStrictEqual(clauses("a; b + c"), ["a", "b", "c"]);
  assert.deepStrictEqual(clauses("`a; b` parser"), ["`a; b` parser"]);
  assert.deepStrictEqual(clauses("Engine classify (library + CLI)"), ["Engine classify (library + CLI)"]);
  assert.deepStrictEqual(clauses("a+b"), ["a+b"]);
});
test("splitLines: warn, no-warn cases, note", () => {
  const { splitLines } = require("../lib/registry/split.js");
  assert.deepStrictEqual(splitLines(tj([{ subject: W }])), [WARN]);
  // mutation: drop the modelTier check → the mechanical case warns
  assert.deepStrictEqual(splitLines(tj([{ subject: W, tier: "mechanical" }, { subject: "Task 3: `a; b` parser" },
    { subject: "Task 4: Engine classify (library + CLI)" }, { subject: "Task 6: parser; its tests" }])), []);
  assert.deepStrictEqual(splitLines(tj([{ subject: W, one: "one command, two flags" }])),
    ["note: Task 2 one deliverable: one command, two flags"]);
});

// ---- validate ----
function fixture(t, { writes, tasks }) {
  const r = scratchRepo();
  t.after(() => cleanup(r.dir));
  r.write("old.txt", "x\n");
  const base = r.commit("base");
  const m = { spec: "docs/superpowers/specs/x-design.md", base, depends_on: [],
    writes: writes || [{ path: "old.txt", mode: "modify" }, { path: "new.txt", mode: "create" }],
    reads: [], produces: [], consumes: [], tests: [] };
  const plan = "docs/superpowers/plans/p.md";
  r.write(plan, planText(m));
  r.write(plan + ".tasks.json", tj(tasks));
  return { r, plan };
}
const validate = (r, plan) => run(["validate", plan], { cwd: r.dir });

test("validate: a warning alone prints and exits 0", (t) => {
  const { r, plan } = fixture(t, { tasks: [{ subject: W }] });
  const res = validate(r, plan);
  assert.deepStrictEqual([res.code, res.stdout, res.stderr], [0, WARN + "\n", ""]);
});
test("validate: a defect plus a warning exits 1, defects first", (t) => {
  const { r, plan } = fixture(t, { writes: [{ path: "old.txt", mode: "create" }], tasks: [{ subject: W }] });
  const res = validate(r, plan);
  assert.deepStrictEqual([res.code, res.stdout, res.stderr], [1, `create path exists at base: old.txt\n${WARN}\n`, ""]);
});

// ---- real state ----
test("real plans: warnings stay at or under a fifth of the standard tasks", () => {
  const { splitLines } = require("../lib/registry/split.js");
  const dir = path.join(__dirname, "../../docs/superpowers/plans");
  let std = 0, warn = 0;
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".tasks.json"))) {
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    let tasks;
    try { tasks = JSON.parse(text).tasks || []; } catch (_) { continue; }
    for (const task of tasks) {
      const m = /```json:metadata[ \t]*\n(.*?)\n```/s.exec(task.description || "");
      try { if (m && JSON.parse(m[1]).modelTier === "standard") std++; } catch (_) {}
    }
    warn += splitLines(text).filter((l) => l.startsWith("warn:")).length;
  }
  console.log(`${warn} warnings over ${std} standard tasks`);
  assert.ok(std > 0, "no standard task found: wrong directory or nothing parsed");
  assert.ok(warn * 5 <= std, `${warn} warnings over ${std} standard tasks`);
});
