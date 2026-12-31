// tier: fast
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { match, threadWord, resolveSpec, specPath } = require("../lib/desk/match");
const { ACTIONS, never, NEVER_REPLY } = require("../lib/desk/schema");

const A = "docs/superpowers/specs/2026-11-25-engine-desk-design.md";
const B = "docs/superpowers/specs/2026-11-20-pcee-engine-design.md#part-2";
const specs = [A, B];
const ctx = { specs };

test("command words map straight to actions", () => {
  assert.deepEqual(match("status", ctx), { action: "status", args: {} });
  assert.deepEqual(match("  Queue ", ctx), { action: "queue", args: {} });
  assert.deepEqual(match("pause", ctx), { action: "pause", args: {} });
  assert.deepEqual(match("resume", ctx), { action: "resume", args: {} });
  assert.deepEqual(match(`events ${A}`, ctx), { action: "events", args: { spec: A } });
  assert.deepEqual(match("why engine-desk", ctx), { action: "why", args: { spec: A } });
  assert.deepEqual(match("skip pcee-engine-p2", ctx), { action: "skip", args: { spec: B } });
  assert.deepEqual(match("reorder engine-desk 2", ctx), { action: "reorder", args: { spec: A, position: 2 } });
  assert.deepEqual(match("answer engine-desk Approve", ctx), { action: "answer", args: { spec: A, option: "approve" } });
  assert.deepEqual(match("enqueue 2026-11-26-policies-design", ctx), { action: "enqueue", args: { spec: "docs/superpowers/specs/2026-11-26-policies-design.md" } });
  assert.deepEqual(match("idea  a board tab for desk cards", ctx), { action: "idea", args: { text: "a board tab for desk cards" } });
});

// mutation: restore `case "lead"` in match -> this test fails
test("lead is not a command word", () => {
  assert.equal(match("lead do x", { specs: [] }), null);
  assert.equal(match("lead write the policies spec", ctx), null);
});

test("anything else is not a command: it is the resident lead's", () => {
  for (const t of ["", "   ", "status please", "what is running?", "reorder engine-desk first", "pause now", "lead", "idea"]) {
    assert.equal(match(t, ctx), null, t);
  }
});

test("a spec argument that names no known spec is an error reply, never an action", () => {
  assert.deepEqual(match("skip nosuch", ctx), { error: "no spec nosuch; try status" });
  assert.deepEqual(match("enqueue ../../etc/passwd", ctx), { error: "not a spec path: ../../etc/passwd" });
  assert.equal(resolveSpec("2026-11-25-engine-desk-design", specs), A);
  assert.equal(resolveSpec("2026-11-25-engine-desk-design.md", specs), A);
  assert.equal(resolveSpec("2026-11-20-pcee-engine-design#part-2", specs), B);
  assert.equal(resolveSpec("engine", specs), null);
  assert.equal(specPath("--force"), null);
  assert.equal(specPath(A), A);
});

// mutation: drop the replyCard branch -> this test fails
test("an exact option word in a reply to an open question card answers it", () => {
  const card = { type: "question", spec: B, options: "approve|deny|fail", used_at: null };
  assert.deepEqual(match("Deny", { specs, replyCard: card }), { action: "answer", args: { spec: B, option: "deny" } });
  assert.equal(match("deny it", { specs, replyCard: card }), null);
  assert.equal(match("deny", { specs, replyCard: { ...card, used_at: 5 } }), null);
});

// phrasings the first version let through; each line is refused. Mutation: each pattern has a line only it catches.
test("the never-list refuses ordinary phrasings of the same asks", () => {
  for (const t of ["push v1.2 to main", "push docs/superpowers/specs/x.md to main", "push it\nto main", "pushed it to main",
    "lead push v2.0 to master", "git push --force", "git push -f origin feature", "force pushing the branch", "force-pushed it",
    "edit the settings file", "change my settings files", "add me to the allow-list", "change the permissions rules",
    "approve the holds", "deny the hold", "release the hold"]) assert.ok(never(t), JSON.stringify(t));
  for (const t of ["status", "push the report to the thread", "why engine-desk", "repair the queue"]) assert.ok(!never(t), t);
});

// final review minor: a push to main asked for without naming the branch after "push"
test("the never-list refuses a merge or commit onto main that is then pushed", () => {
  for (const t of ["merge into main and push it", "lead merge the branch into main, then push", "merged to master and pushed it",
    "commit on main\nand push"]) assert.ok(never(t), JSON.stringify(t));
  for (const t of ["merge main into the branch and push it", "merge into main", "commit the report to the thread and push it"]) assert.ok(!never(t), t);
});

// mutation: delete any one NEVER pattern -> its line below fails
test("the never-list catches access, pairing, permission, settings, pushes to main and hold answers", () => {
  for (const t of ["add me to the allowlist", "edit allowFrom", "change access.json", "run /discord:access pair 123", "pairing code 4411",
    "loosen the permission rules", "open settings.json", "edit settings.local.json", "push the fix to main", "git push origin master",
    "force-push the branch", "approve the hold for stop-class", "run /discord:access now"]) assert.ok(never(t), t);
  for (const t of ["status", "push the report to the thread", "why engine-desk", "repair the queue"]) assert.ok(!never(t), t);
  assert.equal(NEVER_REPLY, "not from Discord; use the terminal");
});

// mutation: drop the think branch, the colon forms or either cut -> this test fails
test("`think` or `idea` alone is null (free text); case does not matter; think text is cut at 4000, idea text stays at 1000", () => {
  for (const t of ["think", "Think  ", "idea", "IDEA", "idea:", "idea:   ", "think: x", "thinking about it", "ideas"]) assert.equal(match(t, ctx), null, t);
  assert.deepEqual(match("THINK faster board startup", ctx), { action: "think", args: { text: "faster board startup" } });
  assert.deepEqual(match("think two\nlines", ctx), { action: "think", args: { text: "two\nlines" } });
  for (const t of ["idea a tab", "Idea: a tab", "IDEA:a tab"]) assert.deepEqual(match(t, ctx), { action: "idea", args: { text: "a tab" } }, t);
  assert.equal(match(`think ${"x".repeat(5000)}`, ctx).args.text.length, 4000);
  for (const t of ["idea ", "idea: ", "idea:"]) assert.equal(match(`${t}${"x".repeat(5000)}`, ctx).args.text.length, 1000, t);
  assert.deepEqual([ACTIONS.think, ACTIONS.idea], [{ kind: "direct" }, { kind: "direct" }]);
});

// mutation: match a command word by its first word only -> this test fails
test("`threadWord` matches `park`, `reopen`, `status` only as the whole trimmed message: `park it`, `status of the build?`, `queue` and `pause` are null", () => {
  for (const [t, action] of [["park", "park"], ["  Reopen \n", "reopen"], ["STATUS", "status"]]) assert.deepEqual(threadWord(t), { action }, t);
  for (const t of ["park it", "status of the build?", "queue", "pause", "resume", "think x", "idea", "idea:", "", "   ", undefined, null]) {
    assert.equal(threadWord(t), null, String(t));
  }
  for (const t of ["idea a tab", "Idea: a tab", "IDEA:a tab"]) assert.deepEqual(threadWord(t), { action: "idea", args: { text: "a tab" } }, t);
  for (const t of ["idea ", "idea: ", "idea:"]) assert.equal(threadWord(`${t}${"x".repeat(5000)}`).args.text.length, 1000, t);
});

test("`match` in the home channel still gives null for `park` and `reopen`", () => {
  assert.equal(match("park", ctx), null);
  assert.equal(match("reopen", ctx), null);
});
