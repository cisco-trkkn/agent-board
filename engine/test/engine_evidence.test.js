"use strict";
// engine queue fixes D2, D11, D13: the pure evidence helpers (engine/lib/engine/evidence.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const ev = require("../lib/engine/evidence");

const ALL = ["tests: 900", "FAIL zsh/test_a.zsh (12s) /s/test-logs/r/zsh/test_a.zsh.log", "noise", "FAIL engine (130s) /s/test-logs/r/engine.log",
  "slowest:", "run dir kept: /tmp/tc-all.x", "FAIL 2/178: zsh/test_a.zsh, engine"].join("\n");

test("summaryJobs: the names of the final FAIL n/total line; null without one", () => {
  assert.deepEqual(ev.summaryJobs(ALL), ["zsh/test_a.zsh", "engine"]);
  assert.equal(ev.summaryJobs("ok\nnot ok 3 - x\n"), null);
  assert.equal(ev.summaryJobs(""), null);
});

test("failing: the FAIL <name> (<s>s) lines, else the last 10 lines", () => {
  assert.deepEqual(ev.failing(ALL), { jobs: ["zsh/test_a.zsh", "engine"] });
  const plain = Array.from({ length: 15 }, (_, i) => `line ${i + 1}`).join("\n");
  assert.deepEqual(ev.failing(plain), { tail: Array.from({ length: 10 }, (_, i) => `line ${i + 6}`) });
});

test("rerunArgv: {jobs} becomes one quoted --job per name", () => {
  assert.equal(ev.rerunArgv("zsh tools/tests/all.zsh {jobs}", ["engine", "zsh/it's.zsh"]), "zsh tools/tests/all.zsh --job 'engine' --job 'zsh/it'\\''s.zsh'");
});

test("question: names the jobs, the rerun, the logs and the recommendation", () => {
  const rec = { option: "approve", why: "approve runs the project tests again", confidence: "low" };
  const q = ev.question("project tests are red before the merge", { command: "zsh tools/tests/all.zsh", rc: 1, log: "/e/logs/a-tests-before-1.log",
    failed: { jobs: ["engine"] }, rerun: { state: "still_red", log: "/e/logs/a-tests-rerun-2.log" } }, rec);
  assert.equal(q, "project tests are red before the merge — command: zsh tools/tests/all.zsh (rc 1) — failing: engine — rerun: still red alone (/e/logs/a-tests-rerun-2.log)"
    + " — logs: /e/logs/a-tests-before-1.log, /e/logs/a-tests-rerun-2.log — I recommend approve (low): approve runs the project tests again");
  const none = ev.question("b", { command: "c", rc: 2, log: "/l", failed: { tail: ["x", "y"] }, rerun: { state: "none", why: "no FAIL line in the output" } }, rec);
  assert.ok(none.includes("last lines: x | y") && none.includes("rerun: no rerun: no FAIL line in the output"), none);
});

test("question: stays under 1500 characters with 300 failing jobs, and says how many it left out", () => {
  const jobs = Array.from({ length: 300 }, (_, i) => `zsh/test_some_long_name_${i}.zsh`);
  const q = ev.question("project tests are red before the merge", { command: "zsh tools/tests/all.zsh", rc: 1, log: "/l/a.log", failed: { jobs },
    rerun: { state: "still_red", log: "/l/b.log" } }, { option: "approve", why: "w", confidence: "low" });
  // mutation: drop the room check (list every job) -> over 1500
  assert.ok(q.length <= ev.QUESTION_MAX, String(q.length));
  assert.match(q, /… and \d+ more — rerun: still red alone \(\/l\/b\.log\) — logs: \/l\/a\.log, \/l\/b\.log — I recommend approve/);
});
