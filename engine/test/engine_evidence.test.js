// tier: fast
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

// The end of the output is where the error is (D13). Mutation: cut the joined lines from the end → this test fails.
test("question: long last lines lose their front, never the final line", () => {
  const log = "/Users/someone/.local/state/agent-board/engine/logs/engine-queue-fixes-tests-before-1764100000000.log";
  const tail = [...Array.from({ length: 9 }, (_, i) => `ctx${i} ${"x".repeat(175)}`), "FINAL: AssertionError boom in test_x"];
  const d = { command: "make test", rc: 1, log, failed: { tail }, rerun: { state: "none", why: "no FAIL line in the output" } };
  const rec = { option: "approve", why: "approve runs the project tests again", confidence: "low" };
  const q = ev.question("project tests are red before the merge", d, rec);
  assert.ok(q.length <= ev.QUESTION_MAX, String(q.length));
  assert.ok(q.includes(" | FINAL: AssertionError boom in test_x — rerun: no rerun"), q);
  assert.ok(q.includes(`last lines: ctx`) && q.includes("ctx8 ") && !q.includes("ctx0 "), "whole lines go from the front");
  // one line longer than the room: `…` and the end of it
  const one = ev.question("b", { ...d, failed: { tail: ["first", `${"y".repeat(3000)} END boom`] } }, rec);
  assert.ok(one.length <= ev.QUESTION_MAX, String(one.length));
  assert.match(one, / — last lines: …y+ END boom — rerun: no rerun/);
  assert.ok(one.includes(`logs: ${log}`) && one.endsWith("I recommend approve (low): approve runs the project tests again"), one);
});

// Mutation: leave the reason, the command or the recommendation's why uncut → this test fails.
test("question: a long reason, command and why are cut, so the failing jobs, the rerun and the logs stay", () => {
  const log = "/Users/someone/.local/state/agent-board/engine/logs/engine-queue-fixes-tests-after-1764100000000.log";
  const rerun = log.replace("-after-", "-rerun-");
  const d = { command: `make ${"c".repeat(3000)}`, rc: 1, log, failed: { jobs: ["zsh/test_x.zsh"] }, rerun: { state: "still_red", log: rerun } };
  const q = ev.question(`ruling ${"r".repeat(3000)}`, d, { option: "fail", why: `why ${"w".repeat(3000)}`, confidence: "high" });
  assert.ok(q.length <= ev.QUESTION_MAX, String(q.length));
  assert.match(q, /^ruling r+… — command: make c+… \(rc 1\) — /);
  for (const part of ["failing: zsh/test_x.zsh", `rerun: still red alone (${rerun})`, `logs: ${log}, ${rerun}`, "I recommend fail (high): why www"]) assert.ok(q.includes(part), `${part} in ${q}`);
  assert.ok(q.endsWith("w…"), q.slice(-40));
});
