# Small Fixes (2026-12-31) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nine small fixes in one PR, one commit each: false alerts, dead buttons, commands that do nothing, and tests that fail for reasons outside the change.

**Architecture:** No new part. Each fix changes the function that has the fault. Every change was made and tested in a scratch clone while planning, and its task carries it as a generated patch. Two lanes run in parallel in one worktree and share one test file, which sets the one dependency between them.

**Tech Stack:** Node >= 22.13 (`node:test`), Python 3 stdlib (`unittest`), zsh, tmux. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-31-small-fixes-design.md`

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-31-small-fixes-design.md",
 "base": "202398b84c90530f4531c0385e1aaca774006abb",
 "depends_on": [],
 "writes": [
  {
   "path": "engine/lib/desk/index.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/queue.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/desk_core.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_stop.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/desk/cards.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/threads/index.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/desk_budget_card.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/desk_hold.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/desk_hold_answered.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_idle.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/threads_desk.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_desk_e2e.zsh",
   "mode": "modify"
  },
  {
   "path": "engine/lib/threads/deliver.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/threads/loop.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/threads_deliver.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/threads_loop.test.js",
   "mode": "modify"
  },
  {
   "path": "board/overview.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_overview.py",
   "mode": "modify"
  },
  {
   "path": "board/paneclass.py",
   "mode": "modify"
  },
  {
   "path": "board/server.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_input_busy.py",
   "mode": "modify"
  },
  {
   "path": "tools/lib/discord.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_ctl_discord.zsh",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_improve_store.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_restart_orchestrator.py",
   "mode": "modify"
  },
  {
   "path": "tools/tests/bg_common.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/dialog_common.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_ctl_dialog_press.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_remote_ask_guard.zsh",
   "mode": "modify"
  },
  {
   "path": "CLAUDE.md",
   "mode": "modify"
  }
 ],
 "reads": [],
 "produces": [],
 "consumes": [],
 "tests": [
  "engine/test/desk_core.test.js",
  "engine/test/engine_stop.test.js",
  "engine/test/desk_budget_card.test.js",
  "engine/test/desk_hold.test.js",
  "engine/test/desk_hold_answered.test.js",
  "engine/test/engine_idle.test.js",
  "engine/test/threads_desk.test.js",
  "tools/tests/test_desk_e2e.zsh",
  "engine/test/threads_deliver.test.js",
  "engine/test/threads_loop.test.js",
  "board/tests/test_overview.py",
  "board/tests/test_input_busy.py",
  "tools/tests/test_ctl_discord.zsh",
  "board/tests/test_improve_store.py",
  "board/tests/test_restart_orchestrator.py",
  "tools/tests/bg_common.zsh",
  "tools/tests/dialog_common.zsh",
  "tools/tests/test_ctl_dialog_press.zsh",
  "tools/tests/test_remote_ask_guard.zsh"
 ]
}
```

## Global Constraints

- Work in the worktree `.claude/worktrees/small-fixes` on branch `small-fixes`. Start every command with `cd <that worktree>`; the Verify commands are written from its root.
- The repository is public: no client's or other project's name in code, tests, commits or the PR.
- Both lanes share one git index: stage only your own paths and commit with `-- <paths>`. No whole-tree git operation (`git add -A`, `git stash`, `git reset`, `git checkout .`, `git clean`).
- Do not commit `docs/superpowers/metrics/*.jsonl` or any other uncommitted file of the main checkout. The metrics rows stay uncommitted until Task 7 is on `main`.
- Never touch the live engine, board, bridges, tmux sessions or `~/.local/state/agent-board`.
- Engine and tmux tests run with `TMUX`, `TMUX_PANE` and `TMUX_DASH_TMUX_ARGS` unset, as the Verify commands do. macOS has no `timeout` command.
- No local full-suite run: GitHub runs everything on the PR.
- If a patch does not apply or its Verify is not green, stop and tell the lead; do not retype the patch.

**User decisions (already made):**
- One PR, one commit per fix, so each fix can be reverted alone.
- No stuck alert during `Yield` until 70 minutes; then it fires as today.
- Confirm/Cancel cards lose their buttons too.
- `engine stop` refuses during `final_review`; it does not end a paused engine in the middle of a spec.
- `main` changes only through a PR with green checks.

## Lanes

| Lane | Tasks, in order | Files |
|---|---|---|
| A | 1, 2, 3 | `engine/`, `tools/tests/test_desk_e2e.zsh` (Task 2) |
| B | 4, 5, 6, 7, 8, 9 | `board/`, `tools/` (`test_desk_e2e.zsh` in Task 7), `CLAUDE.md` |

`tools/tests/test_desk_e2e.zsh` is in both lanes: Task 2's card edit changes the number of cards it counts, and Task 7 removes its last block. So Task 7 waits for Task 2 as well as Task 6. No other file is shared. The patches were generated in the order 1 to 9; no patch of one lane needs the other lane, Task 7 excepted.

## Taking a patch out

For Task N, from the worktree's root:

```bash
n=1; awk -v h="### Task $n:" 'index($0,h)==1{t=1} t&&d&&/^```$/{exit} t&&d{print} t&&/^\*\*Patch:\*\*$/{p=1} p&&/^```diff$/{d=1}' docs/superpowers/plans/2026-12-31-small-fixes.md > "$TMPDIR/sf-$n.diff"
```

## Review Focus

- A second tap on a card that was already used: nothing is edited or run again. Task 2, `a used Confirm card loses its buttons and says what was chosen`.
- A new idea whose first start never came up: the second start must still brief it as new. Task 3, `opening: a new idea with a message waiting is briefed as new, also at its second start`.
- A message handed over twice (crash, session gone): once in the log. Task 3, ``a crash between typing and the write of `sent`…`` and `a session that crashes with a queued message…`.
- A `Yield` record without its start time: the wait still ends in an alert. Task 4, `test_a_wait_in_yield_is_stuck_only_from_70_minutes`.
- A menu on screen, whose lower rows look like text: it is not a draft. Task 5, `test_text_below_a_menu_is_not_a_draft`.

---

### Task 1: Stop and skip see a final review

Lane A, first in its lane. Spec item 8.

**Goal:** `engine stop` refuses with the reason while a spec is in `final_review`, and the ⏭️ reaction skips such a spec.

**Files:**
- Modify: `engine/lib/desk/index.js`
- Modify: `engine/lib/engine/queue.js`
- Test: `engine/test/desk_core.test.js`
- Test: `engine/test/engine_stop.test.js`

**Acceptance Criteria:**
- [ ] With a spec in `final_review`, `engine stop` exits 1 with `<spec> is final_review: stop ends an idle engine; skip or drop it first` and writes no inbox row
- [ ] A ⏭️ reaction on a spec in `final_review` posts the Confirm card, and its tap ends the spec as `failed — skipped by the user`
- [ ] Parked (`awaiting_you`) and finished specs still never refuse a stop

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_stop.test.js test/desk_core.test.js` → rc 0, 63 tests, 0 fail

**Seen while planning:** Seen red without the change: `a skip reaction works on a spec in its final review`, `stop with a running spec is refused` (61 pass, 2 fail). Green with it: 63 of 63.

**Steps:**

- [ ] Extract the patch below to `$TMPDIR/sf-1.diff` ("Taking a patch out" above).
- [ ] Tests first: `git apply --include='engine/test/*' "$TMPDIR/sf-1.diff"`, then run Verify. Expected: the tests named above as seen red fail, and no others.
- [ ] The change: `git apply --exclude='engine/test/*' "$TMPDIR/sf-1.diff"`, then run Verify. Expected: rc 0, 63 tests, 0 fail.
- [ ] Commit, with the attribution trailer your harness specifies:

```bash
git add -- engine/lib/desk/index.js engine/lib/engine/queue.js engine/test/desk_core.test.js engine/test/engine_stop.test.js
git commit -m "fix(engine): stop and the skip reaction see a final review" -- engine/lib/desk/index.js engine/lib/engine/queue.js engine/test/desk_core.test.js engine/test/engine_stop.test.js
```

**Patch:**

```diff
diff --git a/engine/lib/desk/index.js b/engine/lib/desk/index.js
index 2711e63c45bf2570dfc045642f3eeff1e6b24706..8b3202b0877862920e4dd6a5c9e57e52f378fbb8 100644
--- a/engine/lib/desk/index.js
+++ b/engine/lib/desk/index.js
@@ -134,7 +134,7 @@ function onMessage(dctx, row, p) {
   // a ⏭️ reaction skips the spec that is running; 🛑 and ▶️ are plain commands
   let running = null;
   if (skip) {
-    running = db.prepare("SELECT id FROM specs WHERE state IN ('running','integrating','planning') ORDER BY position, created_at LIMIT 1").get();
+    running = db.prepare("SELECT id FROM specs WHERE state IN ('running','final_review','integrating','planning') ORDER BY position, created_at LIMIT 1").get();
     if (!running) { reply(dctx, "action", "no spec is running", { row: row.id }); return undefined; }
   }
   const m = running ? { action: "skip", args: { spec: running.id } } : typed;
diff --git a/engine/lib/engine/queue.js b/engine/lib/engine/queue.js
index c021f01b5260f91317ba24b7ab6091ffe98ffea4..1eb8dea1e357e3177b7d8ad081c42a132cb0b8d0 100644
--- a/engine/lib/engine/queue.js
+++ b/engine/lib/engine/queue.js
@@ -184,10 +184,10 @@ const holder = (db, but) => {
   return s && !(first && yields(db, s, first.wait.answered_at)) ? s : null;
 };
 
-// Why `engine stop` may not end the engine now, or null when it may: a spec at work, integrating, planning or queued. The command
+// Why `engine stop` may not end the engine now, or null when it may: any spec but a finished or a parked one. The command
 // and the core's drain ask the same question; parked and finished specs never refuse it.
 function stopRefusal(db) {
-  const s = db.prepare("SELECT id, state FROM specs WHERE state IN ('running', 'integrating', 'planning', 'queued') ORDER BY position, created_at LIMIT 1").get();
+  const s = db.prepare("SELECT id, state FROM specs WHERE state NOT IN ('done', 'awaiting_you') ORDER BY position, created_at LIMIT 1").get();
   return s ? `${s.id} is ${s.state}: stop ends an idle engine; skip or drop it first` : null;
 }
 
diff --git a/engine/test/desk_core.test.js b/engine/test/desk_core.test.js
index 3431de3d4c7995e5e748dfe2cff2ca9e58399b0d..45ddb775d8d6c9c63e566b67cc680dc9fb3c9193 100644
--- a/engine/test/desk_core.test.js
+++ b/engine/test/desk_core.test.js
@@ -207,6 +207,22 @@ test("skip needs a Confirm tap; the tap ends the spec, and a second tap is refus
   } finally { h.done(); }
 });
 
+// mutation: drop final_review from the reaction's states -> "no spec is running" and this fails
+test("a skip reaction works on a spec in its final review", async () => {
+  const h = mk();
+  try {
+    h.spec(A, { runner: "engine", state: "final_review" });
+    h.say("skip", { reaction: true });
+    await h.eng.tick();
+    const c = h.last();
+    assert.equal(c.type, "confirm", c.text);
+    assert.match(c.text, /^⏸ Confirm: skip alpha: /);
+    h.tap(c.buttons[0].custom_id);
+    await h.eng.tick();
+    assert.deepEqual({ ...h.db.prepare("SELECT state, outcome FROM specs WHERE id=?").get(A) }, { state: "done", outcome: "failed — skipped by the user" });
+  } finally { h.done(); }
+});
+
 // mutation: drop the stateKey comparison in onTap -> this test fails (the stale skip runs)
 test("a confirm whose state changed since it was posted replies state changed", async () => {
   const h = mk();
diff --git a/engine/test/engine_stop.test.js b/engine/test/engine_stop.test.js
index 92b3012e9ccfc356febbd4a9d582cdaf34bd2710..4a2a5f2539660f75d429cf7f3a9142a63fc56d04 100644
--- a/engine/test/engine_stop.test.js
+++ b/engine/test/engine_stop.test.js
@@ -130,6 +130,10 @@ test("stop with a running spec is refused", async (t) => {
   assert.match((await h.stop()).err, new RegExp(`${S2} is queued: stop ends`));
   h.eng.db.prepare("UPDATE specs SET state='integrating' WHERE id=?").run(S2);
   assert.match((await h.stop()).err, new RegExp(`${S2} is integrating: stop ends`));
+  // mutation: name the active states without final_review -> the stop is asked and nothing happens
+  h.eng.db.prepare("UPDATE specs SET state='final_review' WHERE id=?").run(S2);
+  const f = await h.stop();
+  assert.deepEqual([f.rc, f.err], [1, `engine: stop: ${S2} is final_review: stop ends an idle engine; skip or drop it first\n`]);
   assert.equal(h.rows().length, 0);
 });
 
```

### Task 2: Answered cards lose their buttons

Lane A, after Task 1. Spec item 6.

**Goal:** A tap that uses a slot, option, hold or Confirm/Cancel card also edits that card: no buttons, its first line and what was chosen.

**Files:**
- Modify: `engine/lib/desk/cards.js`
- Modify: `engine/lib/desk/index.js`
- Modify: `engine/lib/threads/index.js`
- Test: `engine/test/desk_budget_card.test.js`
- Test: `engine/test/desk_core.test.js`
- Test: `engine/test/desk_hold.test.js`
- Test: `engine/test/desk_hold_answered.test.js`
- Test: `engine/test/engine_idle.test.js`
- Test: `engine/test/threads_desk.test.js`
- Test: `tools/tests/test_desk_e2e.zsh`

**Acceptance Criteria:**
- [ ] The edit carries the same card id, `edit: true`, `buttons: []`, the card's first line and one line with the choice: `answered +50%`, `answered Stop`, `answered approve`, `parking "<title>"`, `confirmed`, `cancelled` or `not done: the state changed`
- [ ] A budget card names the button's label (`+50%`), not the stored answer (`approve`)
- [ ] When a hold is answered through a Confirm card, both cards are edited
- [ ] A slot card asked in a thread is edited in that thread (`thread_key`)
- [ ] Repeated tap: a second tap on a used card edits nothing. A tap that came after the state changed edits the card to `not done: the state changed` and runs nothing. Taps are read one at a time from the engine's inbox, so two never run concurrently
- [ ] `test_desk_e2e.zsh` expects the cards `confirm confirm reply`: the Confirm card, its edit, the reply

**Verify:** `(cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/desk_core.test.js test/desk_budget_card.test.js test/desk_hold.test.js test/desk_hold_answered.test.js test/threads_desk.test.js test/engine_idle.test.js) && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS zsh tools/tests/test_desk_e2e.zsh` → rc 0; 148 tests, 0 fail, then `ALL PASS`

**Seen while planning:** Seen red without the change: `a tap on +50% extends the budget and a tap on Stop fails the spec`, `a used Confirm card loses its buttons and says what was chosen`, `an Approve tap takes the buttons off its card`, `Approve on git push asks for a confirm and only the confirm answers`, `an answer tapped on the card edits it too`, `a used slot card loses its buttons and names the thread that parks, in the thread it was asked in` (129 pass, 6 fail, without `engine_idle`). `a desk tap answers an idling engine` counted one question card and failed with the change; it now expects the card and then its edit, so it is red without the change too. Green with it: 148 of 148. `test_desk_e2e.zsh` counted two cards and failed with the change until its count was corrected here; green now. Its corrected line was not run against the old code (unverified).

**Note:** Scope: the edit follows a tap. A budget question answered from the command line or by the lead keeps its card as today (the recon's larger alternative, not picked).

**Steps:**

- [ ] Extract the patch below to `$TMPDIR/sf-2.diff` ("Taking a patch out" above).
- [ ] Tests first: `git apply --include='engine/test/*' --include='tools/tests/*' "$TMPDIR/sf-2.diff"`, then run Verify. Expected: the tests named above as seen red fail, and no others.
- [ ] The change: `git apply --exclude='engine/test/*' --exclude='tools/tests/*' "$TMPDIR/sf-2.diff"`, then run Verify. Expected: rc 0; 148 tests, 0 fail, then `ALL PASS`.
- [ ] Commit, with the attribution trailer your harness specifies:

```bash
git add -- engine/lib/desk/cards.js engine/lib/desk/index.js engine/lib/threads/index.js engine/test/desk_budget_card.test.js engine/test/desk_core.test.js engine/test/desk_hold.test.js engine/test/desk_hold_answered.test.js engine/test/engine_idle.test.js engine/test/threads_desk.test.js tools/tests/test_desk_e2e.zsh
git commit -m "fix(desk): an answered card loses its buttons and shows the choice" -- engine/lib/desk/cards.js engine/lib/desk/index.js engine/lib/threads/index.js engine/test/desk_budget_card.test.js engine/test/desk_core.test.js engine/test/desk_hold.test.js engine/test/desk_hold_answered.test.js engine/test/engine_idle.test.js engine/test/threads_desk.test.js tools/tests/test_desk_e2e.zsh
```

**Patch:**

```diff
diff --git a/engine/lib/desk/cards.js b/engine/lib/desk/cards.js
index 907b16cd5c2777eff8941cbaa4f8d87788725f97..3cec6fb85872748bad617bcb8a9e8a914a7a8716 100644
--- a/engine/lib/desk/cards.js
+++ b/engine/lib/desk/cards.js
@@ -30,6 +30,10 @@ function slot(id, waiting, titles, threadKey) {
   return { id, type: "slot", ...shaped(r), buttons, ...(threadKey ? { thread_key: threadKey } : {}) };
 }
 
+// The reached-cap question words its two options for the user; the answers stay approve and fail
+const CAP_WORDS = { approve: "+50%", fail: "Stop" };
+const optionLabel = (wait, option) => (wait.kind === "budget" && wait.step === "core:budget:cap" && CAP_WORDS[option]) || option;
+
 // wait: a waits row. An approval hold (step core:hold:…) gets Approve and Deny, bound to the wait and the call by holdTag
 // (actions.holdTag); typed text and option buttons never answer it. Without a tag it has no buttons. `grace` is the line
 // of a spec that holds the queue for this wait (engine-hold-grace-wait), or nothing.
@@ -37,9 +41,6 @@ function question(id, wait, holdTag, grace) {
   const rec = parse(wait.recommendation) || {};
   const options = String(wait.options || "approve|deny|fail").split("|").filter(Boolean);
   const hold = String(wait.step || "").startsWith("core:hold:");
-  // the reached-cap question words its two options for the user; the answers stay approve and fail
-  const cap = wait.kind === "budget" && wait.step === "core:budget:cap";
-  const words = { approve: "+50%", fail: "Stop" };
   const who = String(wait.spec).startsWith("lead:") ? "on-demand lead" : wait.spec;
   const q = String(wait.question === undefined || wait.question === null ? "" : wait.question);
   const nl = q.indexOf("\n");
@@ -52,7 +53,7 @@ function question(id, wait, holdTag, grace) {
   const buttons = hold ? (holdTag ? [
     { label: "Approve", style: STYLE.success, custom_id: `ab:desk:${id}:hold:approve:${holdTag}` },
     { label: "Deny", style: STYLE.secondary, custom_id: `ab:desk:${id}:hold:deny:${holdTag}` },
-  ] : []) : options.slice(0, 25).map((o, i) => ({ label: (cap && words[o] || o).slice(0, 80), style: o === rec.option ? STYLE.success : STYLE.secondary,
+  ] : []) : options.slice(0, 25).map((o, i) => ({ label: optionLabel(wait, o).slice(0, 80), style: o === rec.option ? STYLE.success : STYLE.secondary,
     custom_id: `ab:desk:${id}:opt:${i}` }));
   return { id, type: "question", ...shaped(r), buttons };
 }
@@ -80,10 +81,16 @@ function closed(id, firstLine, answer, how) {
   return { id, type: "question", edit: true, text: resolved(firstLine, icon, `answered ${answer}; ${how}`), buttons: [] };
 }
 
+// A tapped card (`row`: its desk_cards row): its first line and `line`, no buttons. done: the tap did what the card asked.
+function shut(row, line, done = true) {
+  const { icons } = shape.RULES;
+  return { id: row.id, type: row.type, edit: true, text: resolved(String(row.text).split("\n")[0], done ? icons.done : icons.info, line), buttons: [] };
+}
+
 // phase: started | queued | waiting | done | failed
 function lead(id, phase, ask, more) {
   const r = shape.fit(`on-demand lead ${phase}: ${ask}${more ? ` (${more})` : ""}`, phase === "failed" ? "failed" : phase === "done" ? "done" : "info");
   return { id, type: "lead", ...shaped(r), buttons: [] };
 }
 
-module.exports = { reply, confirm, slot, question, edited, closed, lead, STYLE };
+module.exports = { reply, confirm, slot, question, edited, closed, shut, optionLabel, lead, STYLE };
diff --git a/engine/lib/desk/index.js b/engine/lib/desk/index.js
index 8b3202b0877862920e4dd6a5c9e57e52f378fbb8..cf8f8c7ca3e1d67bfe71e0427905c92aa743e4f9 100644
--- a/engine/lib/desk/index.js
+++ b/engine/lib/desk/index.js
@@ -172,6 +172,8 @@ function onTap(dctx, row, p) {
   if (card) dctx = { ...dctx, about: { spec: card.spec || (parse(card.args) || {}).spec } };
   const t = now();
   const use = (c) => ["desk_cards", { ...c, used_at: t }];
+  // the edit of a used card, sent with the event that uses it
+  const shut = (c, line, done) => inThread(db, cards.shut(c, line, done), c.spec || (parse(c.args) || {}).spec);
   if (card && card.type === "slot") {
     if (m[4] === undefined) return { drop: "not a desk button" };
     threads.onSlotTap(dctx, card, Number(m[4]), row.id);
@@ -209,7 +211,8 @@ function onTap(dctx, row, p) {
       return undefined;
     }
     const res = actions.run(dctx, "answer", args, p);
-    if (res.ok) emit("desk", { step: "answer", row: row.id, spec: card.spec, rows: [use(card)], option: m[5], hold: w.step.slice("core:hold:".length) });
+    if (res.ok) emit("desk", { step: "answer", row: row.id, spec: card.spec, rows: [use(card)], card: shut(card, `answered ${m[5]}`),
+      option: m[5], hold: w.step.slice("core:hold:".length) });
     reply(dctx, "answer", res.text, { row: row.id });
     return undefined;
   }
@@ -222,7 +225,7 @@ function onTap(dctx, row, p) {
     }
     // a hold card answers only through its hold buttons; the card is used only once the answer went through
     const res = actions.run(dctx, "answer", { spec: card.spec, option }, p);
-    if (res.ok) emit("desk", { step: "answer", row: row.id, spec: card.spec, rows: [use(card)], option });
+    if (res.ok) emit("desk", { step: "answer", row: row.id, spec: card.spec, rows: [use(card)], card: shut(card, `answered ${cards.optionLabel(w, option)}`), option });
     reply(dctx, "answer", res.text, { row: row.id });
     return undefined;
   }
@@ -230,12 +233,12 @@ function onTap(dctx, row, p) {
   if (bad) { reply(dctx, "confirm", closedOfConfirm(db, card) || bad, { row: row.id }); return undefined; }
   const args = JSON.parse(card.args);
   if (m[2] === "cancel") {
-    emit("desk", { step: "cancel", row: row.id, rows: [use(card)], action: card.action });
+    emit("desk", { step: "cancel", row: row.id, rows: [use(card)], card: shut(card, "cancelled", false), action: card.action });
     reply(dctx, "confirm", "cancelled", { row: row.id });
     return undefined;
   }
   if (actions.stateKey(db, card.action, args) !== card.state_key) {
-    emit("desk", { step: "confirm", row: row.id, rows: [use(card)], action: card.action, args, stale: true });
+    emit("desk", { step: "confirm", row: row.id, rows: [use(card)], card: shut(card, "not done: the state changed", false), action: card.action, args, stale: true });
     reply(dctx, "confirm", closedOfConfirm(db, card) || "state changed; ask again", { row: row.id });
     return undefined;
   }
@@ -243,11 +246,14 @@ function onTap(dctx, row, p) {
     const w = inbox.answerableWait(db, args.spec);
     const hc = w ? db.prepare("SELECT * FROM desk_cards WHERE type='question' AND wait=? AND used_at IS NULL").get(w.id) : null;
     const res = hc && String(hc.hash || "").startsWith(args.hold) ? actions.run(dctx, "answer", args, p) : { text: "state changed; ask again" };
-    if (res.ok) emit("desk", { step: "confirm", row: row.id, rows: [use(card), use(hc)], action: card.action, args });
+    if (res.ok) {
+      emit("desk", { step: "confirm", row: row.id, rows: [use(card), use(hc)], card: shut(card, "confirmed"), action: card.action, args });
+      emit("desk", { step: "shut", spec: args.spec, wait: w.id, card: shut(hc, `answered ${args.option}`) }); // an event carries one card
+    }
     reply(dctx, "confirm", res.text, { row: row.id });
     return undefined;
   }
-  emit("desk", { step: "confirm", row: row.id, rows: [use(card)], action: card.action, args });
+  emit("desk", { step: "confirm", row: row.id, rows: [use(card)], card: shut(card, "confirmed"), action: card.action, args });
   const res = actions.run(dctx, card.action, args, sourceOf(db, card.src_row));
   reply(dctx, "action", res.text, { row: row.id, action: card.action, args }, res.react && res.react_to ? { react: res.react, react_to: res.react_to } : {});
   return undefined;
diff --git a/engine/lib/threads/index.js b/engine/lib/threads/index.js
index ddff44a0b35018dd59e36c1eb37849ad6b5741e1..2bc9034eea4f758e2d687b05590aac14a6f33b90 100644
--- a/engine/lib/threads/index.js
+++ b/engine/lib/threads/index.js
@@ -107,7 +107,8 @@ function onSlotTap(dctx, card, i, srcRow = null) {
   if (!wanting || wanting.state !== "parked" || wanting.wants_slot === null) return answer(CHANGED);
   const chosen = keys[i] === undefined ? null : store.get(dctx.db, keys[i]);
   if (card.used_at === null && chosen && park(dctx, chosen, "slot")) {
-    dctx.emit("desk", { step: "slot", row: srcRow, rows: [["desk_cards", { ...card, used_at: dctx.now() }]] });
+    dctx.emit("desk", { step: "slot", row: srcRow, rows: [["desk_cards", { ...card, used_at: dctx.now() }]],
+      card: { ...cards.shut(card, `parking "${chosen.title}"`), ...(thread ? { thread_key: thread } : {}) } });
     answer(`parking "${chosen.title}"; "${wanting.title}" opens when a slot is free`);
     return grantSlots(dctx);
   }
diff --git a/engine/test/desk_budget_card.test.js b/engine/test/desk_budget_card.test.js
index fc77f9adbf042ed7c85f4ba23b9bdc9fb3127f1a..d6b40ab6a2d580a383cbefff3a4981b1d46a7a8c 100644
--- a/engine/test/desk_budget_card.test.js
+++ b/engine/test/desk_budget_card.test.js
@@ -77,7 +77,7 @@ async function capped(t) {
   for (let i = 0; i < 400 && !(spec() && spec().state === "awaiting_you" && card()); i++) await step();
   assert.ok(card(), "parked with the cap card");
   assert.equal(q("SELECT step FROM waits WHERE spec=?", A).at(-1).step, "core:budget:cap");
-  return { eng, q, spec, step, card: card(), tap(cid) { inbox.insert(eng.db, { source: "button", source_id: "900001", kind: "tap",
+  return { eng, q, spec, step, card: card(), edits: () => feed().filter((c) => c.edit), tap(cid) { inbox.insert(eng.db, { source: "button", source_id: "900001", kind: "tap",
     payload: { custom_id: cid, message_id: "m", author_id: "1" } }, clock.t); } };
 }
 
@@ -89,9 +89,12 @@ test("a tap on +50% extends the budget and a tap on Stop fails the spec", async
   assert.equal(h.q("SELECT 1 FROM events WHERE kind='budget_extended'").length, 1);
   assert.notEqual(h.spec().state, "awaiting_you");
   assert.ok(!String(h.spec().outcome || "").startsWith("failed"));
+  const shut = (x, text) => ({ id: x.card.id, type: "question", edit: true, text: `${x.card.text.split("\n")[0].replace(/^⏸/, "✅")}\n• ${text}`, buttons: [] });
+  assert.deepEqual(h.edits(), [shut(h, "answered +50%")]); // mutation: name the answer word instead of the button's -> "answered approve"
 
   const g = await capped(t);
   g.tap(g.card.buttons[1].custom_id);
   for (let i = 0; i < 20 && !String(g.spec().outcome || "").startsWith("failed"); i++) await g.step();
   assert.ok(String(g.spec().outcome || "").startsWith("failed"), `outcome ${g.spec().outcome}`);
+  assert.deepEqual(g.edits(), [shut(g, "answered Stop")]);
 });
diff --git a/engine/test/desk_core.test.js b/engine/test/desk_core.test.js
index 45ddb775d8d6c9c63e566b67cc680dc9fb3c9193..d288912931f95261334be285c1b2246033111a79 100644
--- a/engine/test/desk_core.test.js
+++ b/engine/test/desk_core.test.js
@@ -207,6 +207,35 @@ test("skip needs a Confirm tap; the tap ends the spec, and a second tap is refus
   } finally { h.done(); }
 });
 
+// Every tap that uses a Confirm card edits it: no buttons, and what happened under its first line.
+// mutation: drop `card: shut(…)` from one of the three emits (cancel, state changed, confirm) -> its part fails
+test("a used Confirm card loses its buttons and says what was chosen", async () => {
+  const h = mk();
+  const edits = () => h.cardsOut().filter((c) => c.edit);
+  const ask = async (text) => { h.say(text); await h.eng.tick(); return h.last(); };
+  const shut = (c, icon, line) => ({ id: c.id, type: "confirm", edit: true, text: `${c.text.split("\n")[0].replace(/^⏸/, icon)}\n• ${line}`, buttons: [] });
+  try {
+    h.spec(A, { position: 0 }); h.spec(B, { position: 1 });
+    const cancelled = await ask("skip alpha");
+    h.tap(cancelled.buttons[1].custom_id);
+    await h.eng.tick();
+    assert.deepEqual(edits(), [shut(cancelled, "ℹ️", "cancelled")]);
+    assert.equal(h.last().text, "ℹ️ cancelled", "the reply still comes, after the edit");
+    const stale = await ask("reorder beta 1");
+    dbm.put(h.db, "specs", { ...h.db.prepare("SELECT * FROM specs WHERE id=?").get(B), position: 7 });
+    h.tap(stale.buttons[0].custom_id);
+    await h.eng.tick();
+    assert.deepEqual(edits().slice(1), [shut(stale, "ℹ️", "not done: the state changed")]);
+    const done = await ask("skip alpha");
+    h.tap(done.buttons[0].custom_id);
+    await h.eng.tick();
+    assert.deepEqual(edits().slice(2), [shut(done, "✅", "confirmed")]);
+    h.tap(done.buttons[0].custom_id); // a second tap edits nothing
+    await h.eng.tick();
+    assert.equal(edits().length, 3);
+  } finally { h.done(); }
+});
+
 // mutation: drop final_review from the reaction's states -> "no spec is running" and this fails
 test("a skip reaction works on a spec in its final review", async () => {
   const h = mk();
diff --git a/engine/test/desk_hold.test.js b/engine/test/desk_hold.test.js
index c2a10f57c1a53a96e5411e4d6c16f3a44fa62bd2..6370f51ea9570cad52e581eacf1fc2ba7e0d50bb 100644
--- a/engine/test/desk_hold.test.js
+++ b/engine/test/desk_hold.test.js
@@ -113,6 +113,15 @@ test("Approve on a write hold answers at once", async (t) => {
   assert.equal(h.q("SELECT COUNT(*) AS n FROM holds")[0].n, 1); // the pass, as for `engine signal`
 });
 
+// mutation: leave `card: shut(…)` out of the hold branch's emit -> no edit and this fails
+test("an Approve tap takes the buttons off its card", async (t) => {
+  const { h, card } = await parked(t);
+  h.tap(card.buttons[0].custom_id);
+  await h.step();
+  assert.deepEqual(h.cards().filter((c) => c.edit), [{ id: card.id, type: "question", edit: true, buttons: [],
+    text: `${card.text.split("\n")[0].replace(/^⏸/, "✅")}\n• answered approve` }]);
+});
+
 test("Deny answers at once with no pass", async (t) => {
   const { h, card } = await parked(t, BASH);
   h.tap(card.buttons[1].custom_id);
@@ -228,6 +237,9 @@ test("Approve on git push asks for a confirm and only the confirm answers", asyn
   assert.deepEqual(JSON.parse(h.signals()[0].payload), { answer: "approve", note: "from Discord", wait: h.q("SELECT id FROM waits ORDER BY rowid LIMIT 1")[0].id });
   assert.notEqual(used(h, card.id), null);
   assert.notEqual(used(h, c.id), null);
+  // both cards lose their buttons; mutation: drop the `shut` event -> the hold card keeps its own
+  assert.deepEqual(h.cards().filter((x) => x.edit).map((x) => [x.id, x.text.split("\n")[1], x.buttons.length]),
+    [[c.id, "• confirmed", 0], [card.id, "• answered approve", 0]]);
 });
 
 for (const [rule, command] of GITS) {
diff --git a/engine/test/desk_hold_answered.test.js b/engine/test/desk_hold_answered.test.js
index b83ecb56de9c93c7392908a4afdc8e053d66d270..cebff596449b6f764a5ee6b45129c693cf2fa134 100644
--- a/engine/test/desk_hold_answered.test.js
+++ b/engine/test/desk_hold_answered.test.js
@@ -112,12 +112,14 @@ test("a held answer edits its card: no buttons, the answered line", async (t) =>
   assert.deepEqual(rebuild.check(PROJECT).rc, 0);
 });
 
-// The tap itself uses the card; the message still shows its buttons until the edit.
+// The tap uses the card and shuts it; the held answer then says what it waits for.
 test("an answer tapped on the card edits it too", async (t) => {
   const h = await arrange(t);
   h.tap(h.card.buttons[0].custom_id);
   await h.step(3);
-  assert.deepEqual(h.edits().map((c) => c.text), [editedText(h, h.card.buttons[0].label, answeredAt(h))]);
+  const { label } = h.card.buttons[0];
+  assert.deepEqual(h.edits().map((c) => [c.text, c.buttons]),
+    [[`${h.card.text.split("\n")[0].replace(/^⏸/, "✅")}\n• answered ${label}`, []], [editedText(h, label, answeredAt(h)), []]]);
   assert.equal(rebuild.check(PROJECT).rc, 0);
 });
 
diff --git a/engine/test/engine_idle.test.js b/engine/test/engine_idle.test.js
index 93f7d3a0f9607d585fa1ecba19723fb4474a2421..8010f11f5d7c173e678ef461d81212469743f008 100644
--- a/engine/test/engine_idle.test.js
+++ b/engine/test/engine_idle.test.js
@@ -181,7 +181,7 @@ test("a desk tap answers an idling engine", async (t) => {
   assert.equal(l.rc, 0);
   assert.deepEqual([h.spec(S1).state, h.spec(S1).outcome], ["done", "kept spec-one"]);
   assert.equal(h.of("queue_finished").length, 1);
-  assert.equal(h.cards("question").length, 1);
+  assert.deepEqual(h.cards("question").map((c) => Boolean(c.edit)), [false, true]);   // asked once; the tap edits that card
 });
 
 // Mutation: "staleWaits runs only while a spec is at work" -> no stale_wait during the idle.
diff --git a/engine/test/threads_desk.test.js b/engine/test/threads_desk.test.js
index 0b1c9bc62950c37e955990566fc28fac7cd46c97..b8e152b3e80f488bd6f7b702dfd97dab3036003a 100644
--- a/engine/test/threads_desk.test.js
+++ b/engine/test/threads_desk.test.js
@@ -162,6 +162,29 @@ run("the tap parks that thread, and the waiting one opens once it is parked", as
   assert.deepEqual(h.ops(), [{ op: "idea_thread", key: d, title: "dd", home_text: 'Opened the thread "dd" (3 of 3 active)' }]);
 });
 
+// mutation: drop the `card:` of onSlotTap's emit -> no edit; drop its thread_key -> the second part fails
+run("a used slot card loses its buttons and names the thread that parks, in the thread it was asked in", async (h) => {
+  const [a, b] = await h.activate("aa", "bb", "cc");
+  const edits = () => h.cardsOut().filter((c) => c.edit);
+  const shut = (card, title) => ({ id: card.id, type: "slot", edit: true, text: `${card.text.split("\n")[0].replace(/^⏸/, "✅")}\n• parking "${title}"`, buttons: [] });
+  h.say("think dd");
+  await h.tick();
+  const home = h.last();
+  h.tap(home.buttons[0].custom_id);
+  await h.tick();
+  assert.deepEqual(edits(), [shut(home, "aa")]);
+  h.move(a, "parked");
+  await h.tick(); // dd takes the slot; aa asks for one in its own thread
+  h.msg(a, "reopen");
+  await h.tick();
+  const own = h.last();
+  assert.equal(own.thread_key, a);
+  h.tap(own.buttons[0].custom_id);
+  await h.tick();
+  assert.equal(h.thread(b).state, "parking");
+  assert.deepEqual(edits().slice(1), [{ ...shut(own, "bb"), thread_key: a }]);
+});
+
 run("a tap on a thread that is no longer active: state changed while no slot is free", async (h) => {
   const [a, b] = await h.activate("aa", "bb", "cc");
   h.say("think dd");
diff --git a/tools/tests/test_desk_e2e.zsh b/tools/tests/test_desk_e2e.zsh
index 309f49ff03b78a66d58e26d6c848acac35d15675..1cce87d0d73f30ffb881a05c0dfcde0207107902 100644
--- a/tools/tests/test_desk_e2e.zsh
+++ b/tools/tests/test_desk_e2e.zsh
@@ -56,7 +56,7 @@ check "status reposted the board"          test "$(reposts)" = 1
 check "status posted no card: the pause Confirm is the first" test "${$(cards | head -1)%%|*}" = confirm
 check "free text: only its message event"  test "$(steps 1000000001)" = message
 check "free text: its row was handled"     test "$(sql "SELECT state FROM inbox WHERE source_id='1000000001'")" = done
-check "free text: no card beside the pause word's two" test "$(cards | wc -l | tr -d ' ')" = 2
+check "free text: no card beside the pause word's three" test "$(cards | cut -d'|' -f1 | paste -sd ' ' -)" = "confirm confirm reply"   # the card, its edit on the tap, the reply
 check "free text: no lead ask, no reading" test "$(sql "SELECT (SELECT COUNT(*) FROM lead_asks), (SELECT COUNT(*) FROM desk_reads)")" = "0|0"
 check "window claude is at its shell"      at_shell
 check "leak check: no tt database in the real engine dir" test ! -e "$HOME/.local/state/agent-board/engine/tt.sqlite"
```

### Task 3: log.md in conversation order

Lane A, after Task 2. Spec item 7.

**Goal:** The user's message enters a thread's `log.md` when it is first handed over, so before any reply, and a new idea is still briefed as new.

**Files:**
- Modify: `engine/lib/threads/deliver.js`
- Modify: `engine/lib/threads/loop.js`
- Test: `engine/test/threads_deliver.test.js`
- Test: `engine/test/threads_loop.test.js`

**Acceptance Criteria:**
- [ ] A message is in `log.md` before the reply it gets, and the next message comes after that reply
- [ ] A new idea with a waiting message is briefed with `New idea`, also at its second start; a thread whose session read a message is briefed as resumed, with the log's path
- [ ] Repeated hand-over (a crash between typing and the write of `sent`, or a session that ended before it read the line): the message is in the log once
- [ ] Order: messages enter the log in the order of their hand-over. One engine process hands over, so two hand-overs never run concurrently

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/threads_deliver.test.js test/threads_loop.test.js` → rc 0, 86 tests, 0 fail

**Seen while planning:** Seen red without the change: `log.md is in conversation order: a message is in it before the reply it gets`, `a session that crashes with a queued message hands it to the next brief as undelivered`, ``a crash between typing and the write of `sent`: a second line for the same file, not a second file``, `opening: a new idea with a message waiting is briefed as new, also at its second start` (82 pass, 4 fail). Green with it: 86 of 86. On this state all 24 `threads_*`, `desk_*` and `engine_stop` test files are green too (496 tests).

**Note:** This goes one step past the spec. Reading the log's time before `forBrief` is right for the first start only: at a second start the log already holds the message, though no session worked. So the brief asks `worked()`: a summary exists, a message was delivered, or the log has a `thinker` entry. Known limit: a message handed over by the old code and not yet proven read when the engine restarts on the new code does not enter the log.

**Steps:**

- [ ] Extract the patch below to `$TMPDIR/sf-3.diff` ("Taking a patch out" above).
- [ ] Tests first: `git apply --include='engine/test/*' "$TMPDIR/sf-3.diff"`, then run Verify. Expected: the tests named above as seen red fail, and no others.
- [ ] The change: `git apply --exclude='engine/test/*' "$TMPDIR/sf-3.diff"`, then run Verify. Expected: rc 0, 86 tests, 0 fail.
- [ ] Commit, with the attribution trailer your harness specifies:

```bash
git add -- engine/lib/threads/deliver.js engine/lib/threads/loop.js engine/test/threads_deliver.test.js engine/test/threads_loop.test.js
git commit -m "fix(threads): log.md reads in conversation order" -- engine/lib/threads/deliver.js engine/lib/threads/loop.js engine/test/threads_deliver.test.js engine/test/threads_loop.test.js
```

**Patch:**

```diff
diff --git a/engine/lib/threads/deliver.js b/engine/lib/threads/deliver.js
index 23e8bc13d17dfd567e27b489a639d2a8ad842c89..fa74ea6f8da14a29d5be2285c03957e14a57b645 100644
--- a/engine/lib/threads/deliver.js
+++ b/engine/lib/threads/deliver.js
@@ -6,9 +6,12 @@
 // input box, and typed again it would merge with itself); and no new line while the last one has no proof.
 //
 // A message row: `new` (stored), `sent` (typed, or named in a start brief: then `tries` is 0), `queued` (the session
-// took the line mid-turn and has not read it yet: never typed again, not delivered), `delivered` (the session read it;
-// appended to log.md) or `failed` (given up for this session; the next session's brief names it). A session that ends
-// with `queued` rows never read them: they go to the next brief like any other undelivered message.
+// took the line mid-turn and has not read it yet: never typed again, not delivered), `delivered` (the session read it)
+// or `failed` (given up for this session; the next session's brief names it). A session that ends with `queued` rows
+// never read them: they go to the next brief like any other undelivered message.
+//
+// A message enters log.md once, when it first gets its file: before any session can answer it, so the log reads in
+// conversation order. A message no session took is in the log too, and in the next brief's file.
 //
 // Before any key goes into a pane, that pane is read again (`sure`): the tick's snapshot can be a minute old by then
 // (the watchdog awaits its closes after reading it), and Enter in a dialog that opened meanwhile answers the dialog.
@@ -157,12 +160,15 @@ function logAppend(project, key, m) {
 const set = (l, key, step, rows, fields) => {
   if (rows.length) l.t.emit("thread_delivery", { key, step, rows: rows.map((m) => ["thread_messages", { ...m, ...fields }]) });
 };
+// The rows that have no file yet get this one, and go into the log.
+function giveFile(l, key, step, rows, file, fields = {}) {
+  const first = rows.filter((m) => !m.file);
+  set(l, key, step, rows, { ...fields, file });
+  for (const m of first) logAppend(l.t.project, key, m);
+}
 const waiting = (db, key) => store.undelivered(db, key).filter((m) => m.state !== "failed");
 
-function delivered(l, key, rows) {
-  set(l, key, "delivered", rows, { state: "delivered" });
-  for (const m of rows) logAppend(l.t.project, key, m);
-}
+const delivered = (l, key, rows) => set(l, key, "delivered", rows, { state: "delivered" });
 
 // One pass for the thread `th` and its live thinker `p`. `typing: false` only looks for proof (a parking session gets
 // no new message; the next one's brief names them). -> { waiting: a typed line was not taken yet, pending: messages
@@ -204,7 +210,7 @@ async function tick(l, th, p, snap, now, { typing = true } = {}) {
   const begun = fresh.filter((m) => m.file);
   const batch = begun.length ? begun.filter((m) => m.file === begun[0].file) : fresh;
   const file = begun.length ? begun[0].file : nextFile(l, key);
-  if (!begun.length) set(l, key, "file", batch, { file });
+  if (!begun.length) giveFile(l, key, "file", batch, file);
   writeBatch(key, file, batch);
   const rows = waiting(db, key).filter((m) => m.file === file);
   const got = proof(p.transcript, line(file));
@@ -222,7 +228,7 @@ function forBrief(l, key, now) {
   if (!rows.length) return null;
   const file = nextFile(l, key);
   writeBatch(key, file, rows);
-  set(l, key, "briefed", rows, { state: "sent", file, tries: 0, sent_at: now });
+  giveFile(l, key, "briefed", rows, file, { state: "sent", tries: 0, sent_at: now });
   return file;
 }
 
@@ -231,8 +237,7 @@ function forBrief(l, key, now) {
 // by a brief in an active thread, which no pass looks at again.
 function briefShown(l, key, also = () => {}) {
   const rows = store.undelivered(l.t.db, key).filter((m) => m.state === "sent" && m.tries === 0);
-  l.t.atomic(() => { also(); set(l, key, "delivered", rows, { state: "delivered" }); });
-  for (const m of rows) logAppend(l.t.project, key, m);
+  l.t.atomic(() => { also(); delivered(l, key, rows); });
 }
 
 // A thread that parks keeps what was not handed over for its next session, and the engine stops waiting on it.
diff --git a/engine/lib/threads/loop.js b/engine/lib/threads/loop.js
index f29701f1d5be6658586f0f3b560a6c192c4ecf3f..b6a3a05b391e01a40407ebd66721247684aab4cf 100644
--- a/engine/lib/threads/loop.js
+++ b/engine/lib/threads/loop.js
@@ -70,6 +70,13 @@ function memOf(l) {
     rehold: 0, told: new Map(), probe: new Map() });
 }
 
+// Has a session worked on this thread? Its summary, a message it read or one it posted says so. The log's being there
+// does not: a message is in it from its hand-over on, before any session read it.
+function worked(l, key, log, sumAt) {
+  if (sumAt !== null || l.t.db.prepare("SELECT 1 FROM thread_messages WHERE key=? AND state='delivered' LIMIT 1").get(key)) return true;
+  try { return /^## \S+ thinker$/m.test(fs.readFileSync(log, "utf8")); } catch (_) { return false; }
+}
+
 // The first message of a thinker: what the thread is, and for a thread that had a session the paths to go on from.
 function writeBrief(l, th, now) {
   const { project } = l.t;
@@ -77,14 +84,15 @@ function writeBrief(l, th, now) {
   const sum = park.summaryFile(project, th.key);
   const log = path.join(dir, "log.md");
   const sumAt = mtime(sum);
+  const logAt = mtime(log);   // before forBrief, which writes the waiting messages into it
   const messages = deliver.forBrief(l, th.key, now);
   const last = lastStart(project, th.key);
   const lines = ["[Desk] thread brief", `Thread: ${th.key}`, `Title: ${th.title}`, `Folder: ${dir}`, briefMark(project, th.key, (last ? last.n : 0) + 1), "", "The idea:", String(th.idea || ""), ""];
-  if (sumAt === null && mtime(log) === null) lines.push("New idea: no session has worked on this thread yet. Start from the idea.");
+  if (!worked(l, th.key, log, sumAt)) lines.push("New idea: no session has worked on this thread yet. Start from the idea.");
   else {
     lines.push("This thread had a session before. Go on from these files alone: read no ledger, plan or source to rebuild context.");
     lines.push(sumAt === null ? "- Summary: none was written" : `- Summary: ${sum}`);
-    if (mtime(log) !== null) lines.push(sumAt === null ? `- Log: ${log}, all of it` : `- Log: ${log}, the entries from ${iso(sumAt)} on`);
+    if (logAt !== null) lines.push(sumAt === null ? `- Log: ${log}, all of it` : `- Log: ${log}, the entries from ${iso(sumAt)} on`);
   }
   if (messages) lines.push(`- Messages not handled yet: ${messages}`);
   fs.mkdirSync(dir, { recursive: true });
diff --git a/engine/test/threads_deliver.test.js b/engine/test/threads_deliver.test.js
index 4423dfedfd3981b4e4200c103ce7d23d06384b77..a88012121a34bddd185404c5fdba87f1a0c63881 100644
--- a/engine/test/threads_deliver.test.js
+++ b/engine/test/threads_deliver.test.js
@@ -14,6 +14,7 @@ const CAPS = { t_deliver_s: 30, t_deliver_tries: 3 };
 const line = (h, key, n) => `[Desk] message: read ${path.join(h.dir(key), "messages", `${n}.md`)}`;
 const files = (h, key) => { try { return fs.readdirSync(path.join(h.dir(key), "messages")).sort(); } catch (_) { return []; } };
 const states = (h, key) => h.messages(key).map((m) => m.state);
+const logged = (h, key) => [...fs.readFileSync(path.join(h.dir(key), "log.md"), "utf8").matchAll(/^## \S+ (user|thinker)\n(.*)$/gm)].map((m) => `${m[1]}: ${m[2]}`);
 const PERMISSION = ["Do you want to proceed?", "❯ 1. Yes", "  2. No"];
 const QUESTION = ["Enter to select · ↑/↓ to navigate"];
 
@@ -65,6 +66,22 @@ run("at the prompt: one file, one line, a pause before Enter, and the user's tex
   assert.deepEqual(h.posts(), []);
 });
 
+// mutation: append in delivered() instead of at the hand-over -> the reply comes first
+run("log.md is in conversation order: a message is in it before the reply it gets", async (h) => {
+  const { key, pane } = await h.open("alpha");
+  h.msg(key, "first");
+  await h.tick();
+  assert.deepEqual(logged(h, key), ["user: first"]);
+  // the session answers before the engine has read its transcript (board/discord_send.py appends this)
+  fs.appendFileSync(path.join(h.dir(key), "log.md"), "## 2026-12-22T10:00:00Z thinker\nthe answer\n\n");
+  h.put(pane, "user", line(h, key, 1));
+  await h.tick();
+  assert.deepEqual(states(h, key), ["delivered"]);
+  h.msg(key, "second");
+  await h.tick(3);
+  assert.deepEqual(logged(h, key), ["user: first", "thinker: the answer", "user: second"]);
+});
+
 test("proof: an enqueue row is `queued`, with or without assistant work after it; only a `user` row or an absorbed line is `read`", (t) => {
   const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "prf-"));
   t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
@@ -94,7 +111,6 @@ run("mid-turn: the enqueue row means taken, not read: no second line, and `deliv
   await h.tick(6);   // well past t_deliver_s
   assert.deepEqual([h.typed(pane).length, h.enters(pane)], [1, 1], "a queued line was typed or entered again");
   assert.deepEqual(states(h, key), ["queued"]);
-  assert.ok(!fs.existsSync(path.join(h.dir(key), "log.md")), "a message the session has not read is in the log");
   assert.deepEqual(h.posts(), []);
   h.put(pane, "user", line(h, key, 1));
   await h.tick();
@@ -115,7 +131,6 @@ run("mid-turn: assistant work after the enqueue row delivers nothing; a second m
   h.put(pane, "assistant", "on it");   // the reply it was writing when the line came: it has not read the line
   await h.tick();
   assert.deepEqual(states(h, key), ["queued", "sent"], "assistant work counted as a read");
-  assert.ok(!fs.existsSync(path.join(h.dir(key), "log.md")), "a message the session has not read is in the log");
   h.put(pane, "absorbed", line(h, key, 1));   // a tool returns, and the queued line goes to the model with its result
   await h.tick();
   assert.deepEqual(states(h, key), ["delivered", "sent"]);
@@ -149,7 +164,7 @@ run("a session that crashes with a queued message hands it to the next brief as
   await h.tick(2);
   assert.equal(h.thread(key).state, "parked");
   assert.deepEqual(states(h, key), ["failed"], "a queued message of a dead session counts as handed over");
-  assert.ok(!fs.existsSync(path.join(h.dir(key), "log.md")));
+  assert.deepEqual(logged(h, key), ["user: one more thing"]);
   h.msg(key, "still there?");
   await h.tick(2);
   const named = /^- Messages not handled yet: (.+)$/m.exec(h.w.launches.at(-1).text);
@@ -159,7 +174,7 @@ run("a session that crashes with a queued message hands it to the next brief as
   h.boot(key);
   await h.tick();
   assert.deepEqual(states(h, key), ["delivered", "delivered"]);
-  assert.equal(fs.readFileSync(path.join(h.dir(key), "log.md"), "utf8").match(/ user\none more thing\n/g).length, 1);
+  assert.deepEqual(logged(h, key), ["user: one more thing", "user: still there?"], "a message handed over twice is logged once");
 });
 
 run("enqueue, assistant work, then the session ends: the message is in the next brief", async (h) => {
@@ -174,7 +189,6 @@ run("enqueue, assistant work, then the session ends: the message is in the next
   h.drop(pane);   // it ends before the tool returns
   await h.tick(2);
   assert.equal(h.thread(key).state, "parked");
-  assert.ok(!fs.existsSync(path.join(h.dir(key), "log.md")), "a message the session never read is in the log");
   h.msg(key, "still there?");
   await h.tick(2);
   const named = /^- Messages not handled yet: (.+)$/m.exec(h.w.launches.at(-1).text);
@@ -387,6 +401,7 @@ run("a crash between typing and the write of `sent`: a second line for the same
   assert.deepEqual(h.typed(pane), [line(h, key, 1), line(h, key, 1)]);
   assert.deepEqual(files(h, key), ["1.md"]);
   assert.ok(fs.readFileSync(path.join(h.dir(key), "messages", "1.md"), "utf8").includes(`message ${id}`), "the id lets the thinker see the repeat");
+  assert.deepEqual(logged(h, key), ["user: hi"]);   // mutation: append for every row of the batch, with a file or not -> twice
   assert.deepEqual(states(h, key), ["sent"]);
 });
 
diff --git a/engine/test/threads_loop.test.js b/engine/test/threads_loop.test.js
index 91eba82483b6aef2e7871462970e4f4cee67afeb..c76066683f0557da801cff2705837cbe310dabd1 100644
--- a/engine/test/threads_loop.test.js
+++ b/engine/test/threads_loop.test.js
@@ -45,6 +45,34 @@ run("opening: no start before Discord has made the thread; then one start, and a
   assert.deepEqual(h.posts(), []);
 });
 
+// The message is in the log before any session has read it, so a log alone does not mean that one worked here.
+// mutation: read the log's time after forBrief -> the first brief fails; take any log for a session's -> the second fails
+run("opening: a new idea with a message waiting is briefed as new, also at its second start", async (h) => {
+  h.say("think alpha");
+  await h.tick();
+  h.msg("idea:alpha", "and also this");
+  h.opened("idea:alpha", "9001");
+  await h.tick(6);   // 60 s without its brief: closed and started once more
+  const briefs = starts(h, "idea:alpha").map((l) => l.text);
+  assert.equal(briefs.length, 2);
+  for (const text of briefs) {
+    assert.ok(text.includes("New idea"), text);
+    assert.ok(!text.includes("had a session before"), text);
+    assert.match(text, /^- Messages not handled yet: /m);
+  }
+  assert.equal(fs.readFileSync(path.join(h.dir("idea:alpha"), "log.md"), "utf8").match(/ user\nand also this\n/g).length, 1);
+  // a session read it, then crashed with no summary: the next brief goes on from the log
+  h.boot("idea:alpha");
+  await h.tick();
+  h.drop(h.thinker("idea:alpha").pane);
+  await h.tick(2);
+  h.msg("idea:alpha", "still there?");
+  await h.tick(2);
+  const next = starts(h, "idea:alpha").at(-1).text;
+  assert.ok(next.includes("had a session before") && next.includes("- Summary: none was written"), next);
+  assert.ok(next.includes(`- Log: ${path.join(h.dir("idea:alpha"), "log.md")}, all of it`), next);
+}, { caps: { t_start_s: 60 } });
+
 run("opening: no thread id within t_start_s: the op once more, then parked with a line in the home channel", async (h) => {
   h.say("think alpha");
   await h.tick();
```

### Task 4: No stuck alert during a Yield wait

Lane B, first in its lane. Spec item 4.

**Goal:** An agent whose running tool is `Yield` raises no stuck alert until the wait reaches 70 minutes.

**Files:**
- Modify: `board/overview.py`
- Test: `board/tests/test_overview.py`

**Acceptance Criteria:**
- [ ] A `Yield` of 4199 s gives no alert; one of 4200 s gives the `stuck` alert as today
- [ ] A record without the tool's start time counts from the last finished tool
- [ ] Any other running tool alerts as before

**Verify:** `env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS python3 -m unittest discover -s board/tests -p test_overview.py` → `Ran 69 tests`, `OK`

**Seen while planning:** Seen red without the change: `test_a_wait_in_yield_is_stuck_only_from_70_minutes`. Green with it: 69 of 69.

**Steps:**

- [ ] Extract the patch below to `$TMPDIR/sf-4.diff` ("Taking a patch out" above).
- [ ] Tests first: `git apply --include='board/tests/*' "$TMPDIR/sf-4.diff"`, then run Verify. Expected: the tests named above as seen red fail, and no others.
- [ ] The change: `git apply --exclude='board/tests/*' "$TMPDIR/sf-4.diff"`, then run Verify. Expected: `Ran 69 tests`, `OK`.
- [ ] Commit, with the attribution trailer your harness specifies:

```bash
git add -- board/overview.py board/tests/test_overview.py
git commit -m "fix(board): no stuck alert while an agent waits in Yield, until 70 minutes" -- board/overview.py board/tests/test_overview.py
```

**Patch:**

```diff
diff --git a/board/overview.py b/board/overview.py
index 37094404a333acfea5e74177e5054da9beae3118..bad5bce869fbd21adeca0904efee93f96dbe8092 100755
--- a/board/overview.py
+++ b/board/overview.py
@@ -31,6 +31,7 @@ RECORD_KEYS = ("project", "path", "attached", "plan", "needs_you", "last_run", "
                "engine_busy")
 PLAN_RUN = "Plan & run:"
 WEEK_S = 7 * 86400
+YIELD_WAIT_S = 70 * 60   # a pending `Yield` is an agent waiting for its helpers: no stuck alert before this
 NOT_TEAMMATES = ("team-lead",)   # an owner the lead gives itself has no ✦ window
 ERRORS = (OSError, ValueError, RuntimeError, KeyError, TypeError, AttributeError)
 
@@ -175,8 +176,18 @@ def project_alerts(s, live, spend, th):
     return out
 
 
+def _waits_in_yield(rec, since, now):
+    """True while the running tool is `Yield` and began less than YIELD_WAIT_S ago (`since` when the record has no start)."""
+    t = rec.get("tool")
+    if not isinstance(t, dict) or t.get("name") != "Yield":
+        return False
+    began = t.get("startedAt")
+    return now - (began if isinstance(began, (int, float)) else since) < YIELD_WAIT_S
+
+
 def agent_alerts(s, mods, now, th):
-    """failing (a streak of failed tool calls) and stuck (a long turn in which no tool call has finished for a while) per agent with a fresh file."""
+    """failing (a streak of failed tool calls) and stuck (a long turn in which no tool call has finished for a while, a wait in
+    `Yield` under YIELD_WAIT_S excepted) per agent with a fresh file."""
     out = []
     for w in s.get("windows") or []:
         for p in w.get("panes") or []:
@@ -192,7 +203,7 @@ def agent_alerts(s, mods, now, th):
                 continue
             last, began = rec.get("lastToolAt"), rec["turnStartedAt"]
             since = last if isinstance(last, (int, float)) and last >= began else began
-            if now - since >= th["stuck_quiet_s"]:
+            if now - since >= th["stuck_quiet_s"] and not _waits_in_yield(rec, since, now):
                 quiet, tool = int(now - since), _tool_text(rec)   # a tool may be running: it has not finished, so it is not a "tool call" yet
                 out.append({"kind": "stuck", "label": f"stuck {turn // 60}m", "session": w["name"], "turn_s": turn, "quiet_s": quiet, "tool": tool,
                             "context_pct": None,
diff --git a/board/tests/test_overview.py b/board/tests/test_overview.py
index 4d7bfa21364f3e24bfc514e2d34b6e478c11b93a..b8c6e205e4cd3a43810d740ad7a75a8be75d3bba 100644
--- a/board/tests/test_overview.py
+++ b/board/tests/test_overview.py
@@ -331,6 +331,18 @@ class AgentsTest(Base):
         a = self.alerts(self.mods(lead=rec("busy-tool.json", turnStartedAt=NOW - 1300, lastToolAt=None)))
         self.assertEqual([x["kind"] for x in a], ["stuck"])
 
+    def test_a_wait_in_yield_is_stuck_only_from_70_minutes(self):
+        def wait(s, **over):   # the turn and the last finished tool are older than the wait itself
+            return self.alerts(self.mods(mate=rec("busy-tool.json", **{"turnStartedAt": NOW - 9000, "lastToolAt": NOW - s - 60,
+                                                                         "tool": {"name": "Yield", "arg": "", "startedAt": NOW - s}, **over})))
+        self.assertEqual(wait(4199), [])   # mutation: drop the Yield check -> alerts here
+        self.assertEqual([(a["kind"], a["session"], a["tool"]) for a in wait(4200)], [("stuck", "✦ parse", "Yield")])   # mutation: never alert for Yield -> none here
+        # a record without the start of its tool: the time since the last finished tool counts
+        self.assertEqual(wait(4000, tool={"name": "Yield", "arg": ""}), [])
+        self.assertEqual([a["kind"] for a in wait(4200, tool={"name": "Yield", "arg": ""})], ["stuck"])
+        # any other tool alerts as before
+        self.assertEqual([a["kind"] for a in wait(900, tool={"name": "Bash", "arg": "sleep 900", "startedAt": NOW - 900})], ["stuck"])
+
     def test_stuck_needs_a_busy_state_and_a_turn(self):
         long_turn = dict(turnStartedAt=NOW - 5000, lastToolAt=None)
         self.assertEqual(self.alerts(self.mods(lead=rec("busy-tool.json", state="ready", **long_turn))), [])
```

### Task 5: A board comment waits for any draft row

Lane B, after Task 4. Spec item 9.

**Goal:** A board comment is held while any row of the input box holds a draft, not only the `❯` row.

**Files:**
- Modify: `board/paneclass.py`
- Modify: `board/server.py`
- Test: `board/tests/test_input_busy.py`

**Acceptance Criteria:**
- [ ] Text on a lower row of an open input box is busy, also under a dimmed suggestion
- [ ] Dimmed and blank lower rows are not busy, and the rows of a menu are not a draft
- [ ] The older `│ >` box keeps its check

**Verify:** `env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS python3 -m unittest discover -s board/tests -p test_input_busy.py` → `Ran 7 tests`, `OK`

**Seen while planning:** Seen red without the change: `test_a_draft_on_a_lower_row_is_busy`. The other three new tests pass on the old code too: they guard against a wrong fix, and each names its mutation (those mutations were not run while planning). Green with the change: 7 of 7.

**Steps:**

- [ ] Extract the patch below to `$TMPDIR/sf-5.diff` ("Taking a patch out" above).
- [ ] Tests first: `git apply --include='board/tests/*' "$TMPDIR/sf-5.diff"`, then run Verify. Expected: the tests named above as seen red fail, and no others.
- [ ] The change: `git apply --exclude='board/tests/*' "$TMPDIR/sf-5.diff"`, then run Verify. Expected: `Ran 7 tests`, `OK`.
- [ ] Commit, with the attribution trailer your harness specifies:

```bash
git add -- board/paneclass.py board/server.py board/tests/test_input_busy.py
git commit -m "fix(board): a comment waits while any row of the input box holds a draft" -- board/paneclass.py board/server.py board/tests/test_input_busy.py
```

**Patch:**

```diff
diff --git a/board/paneclass.py b/board/paneclass.py
index c4d03c4ca37f9256ace506a4726fe295be9e7696..983ef9f81584d0476290c620dc0add7ce2c092f9 100644
--- a/board/paneclass.py
+++ b/board/paneclass.py
@@ -343,6 +343,12 @@ def box_has_text(raw_rows):
     return False
 
 
+def holds_draft(raw_rows):
+    """True when the input box holds a draft on any row: input_has_text (the `❯` row, and the older `│ >` box), or
+    box_has_text for the rows below it. raw_rows: `capture-pane -e` rows."""
+    return input_has_text(raw_rows) or (input_box_open([_plain_and_dim(r)[0].rstrip() for r in raw_rows]) and box_has_text(raw_rows))
+
+
 def tell_refusal(raw_rows, bell, mod=None):
     """Why no line may be typed into this Claude pane, or None. raw_rows: `capture-pane -e` rows. An open input box means
     no dialog is up (a dialog replaces it), so the bell a finished turn leaves says nothing; without one the bell and the
diff --git a/board/server.py b/board/server.py
index 05a8ad544efa7b0eeee6ded9c2f5d943c2d6d62c..b4182d08b004706c97117d450a8c1933f396f74a 100644
--- a/board/server.py
+++ b/board/server.py
@@ -30,7 +30,7 @@ TMUX_CTL = str(BIN / "tmux-ctl")
 DEV = str(BIN / "dev")
 sys.path.insert(0, str(HERE))
 import tc_env  # noqa: E402
-from paneclass import SHELLS, VERSION_RE, WAITING_RE, WORKING_RE, classify, input_has_text, is_claude_cmd, mod_records, mod_states, spinner_sample, tmux_cmd, usage_limit  # noqa: E402,F401
+from paneclass import SHELLS, VERSION_RE, WAITING_RE, WORKING_RE, classify, holds_draft, is_claude_cmd, mod_records, mod_states, spinner_sample, tmux_cmd, usage_limit  # noqa: E402,F401
 TMUX = tmux_cmd()   # which tmux server the board shows: bin/_tc_bins.zsh decides (tmux-dash passes TMUX_DASH_TMUX_ARGS)
 import activity, artifacts, dirs, discord_controls, discord_dialogs, discord_digest, discord_feed, engine_lines, discord_ideas, discord_merge, discord_ops, gitlab_sync, ideas, newproject, notify, overview, planview, questions, restore, sessions, usage, worktree_safety  # noqa: E402
 from worktree_safety import claude_lock_owner  # noqa: E402,F401
@@ -265,7 +265,7 @@ def branch_heads(repo):
 
 def _input_busy(pane):
     try:   # -e keeps the escape sequences: a dimmed suggested prompt is not typed input
-        return input_has_text(_rows(tmux("capture-pane", "-p", "-e", "-J", "-t", pane, "-S", "-40")))
+        return holds_draft(_rows(tmux("capture-pane", "-p", "-e", "-J", "-t", pane, "-S", "-40")))
     except Exception:
         return True   # cannot tell: hold the comment
 
diff --git a/board/tests/test_input_busy.py b/board/tests/test_input_busy.py
index 26ecbea78dae44ad24bc227e294c5d513fdb5742..8005242c8ba82467ac11a06f17967fc1ae038909 100644
--- a/board/tests/test_input_busy.py
+++ b/board/tests/test_input_busy.py
@@ -25,6 +25,20 @@ class InputBusyTest(unittest.TestCase):
     def test_typed_text_is_busy(self):
         self.assertTrue(self.busy("\x1b[39m❯ half typed\x1b[0m")[0])
 
+    def test_a_draft_on_a_lower_row_is_busy(self):   # mutation: read the `❯` row alone -> False
+        self.assertTrue(self.busy("\x1b[39m❯ \x1b[0m\n  second row of a draft")[0])
+        self.assertTrue(self.busy('❯ \x1b[2mTry "fix the bug"\x1b[0m\n\n  third row')[0])
+
+    def test_dim_and_blank_lower_rows_are_not_busy(self):   # mutation: count dim text -> True
+        self.assertFalse(self.busy("\x1b[39m❯ \x1b[0m\n  \x1b[2ma suggestion that wraps\x1b[0m\n")[0])
+
+    def test_text_below_a_menu_is_not_a_draft(self):   # mutation: drop input_box_open -> True
+        self.assertFalse(self.busy("❯ 1. Yes\n  2. No")[0])
+
+    def test_the_older_box_keeps_its_check(self):   # mutation: use box_has_text alone -> the first is False
+        self.assertTrue(self.busy("│ > half typed          │")[0])
+        self.assertFalse(self.busy("│ >                     │")[0])
+
     def test_tmux_failure_holds(self):
         with mock.patch.object(server, "tmux", side_effect=RuntimeError):
             self.assertTrue(server._input_busy("%3"))
```

### Task 6: discord token names its folder

Lane B, after Task 5. Spec item 10.

**Goal:** `tmux-ctl discord token` always prints the folder it saved the token to.

**Files:**
- Modify: `tools/lib/discord.zsh`
- Test: `tools/tests/test_ctl_discord.zsh`

**Acceptance Criteria:**
- [ ] The message reads `discord: token saved for <project> in <folder> (restart its lead: …)`
- [ ] The token itself is never printed (existing checks stay green)

**Verify:** `env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS zsh tools/tests/test_ctl_discord.zsh` → rc 0, 85 ok lines, no `FAIL`

**Seen while planning:** Seen red without the change: `token: message names the folder`. Green with it: 85 ok, 0 FAIL.

**Steps:**

- [ ] Extract the patch below to `$TMPDIR/sf-6.diff` ("Taking a patch out" above).
- [ ] Tests first: `git apply --include='tools/tests/*' "$TMPDIR/sf-6.diff"`, then run Verify. Expected: the tests named above as seen red fail, and no others.
- [ ] The change: `git apply --exclude='tools/tests/*' "$TMPDIR/sf-6.diff"`, then run Verify. Expected: rc 0, 85 ok lines, no `FAIL`.
- [ ] Commit, with the attribution trailer your harness specifies:

```bash
git add -- tools/lib/discord.zsh tools/tests/test_ctl_discord.zsh
git commit -m "fix(tmux-ctl): discord token names the folder it saved to" -- tools/lib/discord.zsh tools/tests/test_ctl_discord.zsh
```

**Patch:**

```diff
diff --git a/tools/lib/discord.zsh b/tools/lib/discord.zsh
index d26677afee8a5f60e657cbb3c70373d18ddb32e8..7a5b822a62391d2f0c92ddeafdd915ba1e0077e7 100644
--- a/tools/lib/discord.zsh
+++ b/tools/lib/discord.zsh
@@ -96,7 +96,7 @@ _dc_token() {
     || { rm -f "$dir/.env.next"; print -u2 "discord: could not write the token"; return 1 }
   chmod 700 "$dir"; chmod 600 "$dir/.env"
   _dc_write "$dir" 'if (.ackReaction // null) == null then .ackReaction = "👀" else . end' || return 1
-  print -r -- "discord: token saved for $project (restart its lead: agent-board lead --continue, or Restart orchestrator on the board)"
+  print -r -- "discord: token saved for $project in $dir (restart its lead: agent-board lead --continue, or Restart orchestrator on the board)"
 }
 
 _dc_pair() {   # _dc_pair <dir> <code>
diff --git a/tools/tests/test_ctl_discord.zsh b/tools/tests/test_ctl_discord.zsh
index 2622ad135fe50fd901a1415cd3ffd1869afca2df..a3d447b5e128e46e8158fdc79edc8d4f894f57bd 100644
--- a/tools/tests/test_ctl_discord.zsh
+++ b/tools/tests/test_ctl_discord.zsh
@@ -25,7 +25,7 @@ now_ms() { python3 -c 'import time;print(int(time.time()*1000))' }
 
 # --- token
 run "$TOK" $C discord token
-check "token: message"                    test "$out" = "discord: token saved for tt (restart its lead: agent-board lead --continue, or Restart orchestrator on the board)"
+check "token: message names the folder"  test "$out" = "discord: token saved for tt in $D/tt (restart its lead: agent-board lead --continue, or Restart orchestrator on the board)"
 check "token: exit 0"                     test $rc -eq 0
 check "token: .env content"               test "$(<$D/tt/.env)" = "DISCORD_BOT_TOKEN=$TOK"
 check "token: .env mode 600"              test "$(mode $D/tt/.env)" = 600
```

### Task 7: Three tests stop reading live data

Lane B, after Task 2 and Task 6. Spec item 2.

**Goal:** `test_improve_store`, `test_restart_orchestrator` and `test_desk_e2e` no longer depend on the user's live data.

**Files:**
- Test: `board/tests/test_improve_store.py`
- Test: `board/tests/test_restart_orchestrator.py`
- Test: `tools/tests/test_desk_e2e.zsh`

**Acceptance Criteria:**
- [ ] `test_outcome_status` checks that an `O1 <verdict>` line prints and the exit codes, for any verdict; run from the worktree it reads the main checkout's real, uncommitted metrics rows and passes
- [ ] `test_restart_orchestrator` has its own `TC_STATE` in `setUp`
- [ ] The "real engine db" block is gone from `test_desk_e2e.zsh`, and its header no longer names it

**Verify:** `env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS python3 -m unittest discover -s board/tests -p test_improve_store.py && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS python3 -m unittest discover -s board/tests -p test_restart_orchestrator.py && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS zsh tools/tests/test_desk_e2e.zsh` → `OK` twice (24 and 16 tests), then rc 0 with 16 ok lines and no `FAIL`

**Seen while planning:** Seen red without the change, green with it: `test_outcome_status` on a copy of the main checkout's `runs.jsonl` (`'too early' not found in 'O1 worse …`); three tests of `test_restart_orchestrator` with a `TC_STATE` that holds a busy status file for pane `%7`. `test_desk_e2e`: green with the change; its old block on the real engine database was not seen failing (unverified), it is removed because its result depends on the live engine database.

**Steps:**

- [ ] Extract the patch below to `$TMPDIR/sf-7.diff` ("Taking a patch out" above).
- [ ] `git apply "$TMPDIR/sf-7.diff"`, then run Verify. Expected: `OK` twice (24 and 16 tests), then rc 0 with 16 ok lines and no `FAIL`. The red runs need the injected states above; do not repeat them.
- [ ] Commit, with the attribution trailer your harness specifies:

```bash
git add -- board/tests/test_improve_store.py board/tests/test_restart_orchestrator.py tools/tests/test_desk_e2e.zsh
git commit -m "test: three tests stop reading live state" -- board/tests/test_improve_store.py board/tests/test_restart_orchestrator.py tools/tests/test_desk_e2e.zsh
```

**Patch:**

```diff
diff --git a/board/tests/test_improve_store.py b/board/tests/test_improve_store.py
index c1386e092477977e1bcf239bea12f079479ca0ca..ddc25b3ffb11e3c68b4d616babe4272d13b90d65 100644
--- a/board/tests/test_improve_store.py
+++ b/board/tests/test_improve_store.py
@@ -213,8 +213,8 @@ class CliTest(Base):
 
     def test_outcome_status(self):
         r = self.cli("outcome", "status")
-        self.assertIn("O1", r.stdout)
-        self.assertIn("too early", r.stdout)
+        # the verdict comes from the project's real metrics rows, so any verdict is right here (test_improve_eval.py tests them)
+        self.assertRegex(r.stdout, r"(?m)^O1 \S")
         self.assertEqual(self.cli("outcome", "status", "O1").returncode, 0)
         self.assertEqual(self.cli("outcome", "status", "O9", ok=False).returncode, 1)
 
diff --git a/board/tests/test_restart_orchestrator.py b/board/tests/test_restart_orchestrator.py
index d75183806ea4a20de75641bf7907e9936a979785..cb49ac3629af50557cc08d7da5926bdb272cdffd 100644
--- a/board/tests/test_restart_orchestrator.py
+++ b/board/tests/test_restart_orchestrator.py
@@ -54,6 +54,9 @@ class RestartOrchestratorTest(unittest.TestCase):
     def setUp(self):
         tmp = tempfile.TemporaryDirectory()
         self.addCleanup(tmp.cleanup)
+        env = mock.patch.dict(os.environ, {"TC_STATE": tmp.name + "/state"})   # _act reads the agent-status files: never the live ones
+        env.start()
+        self.addCleanup(env.stop)
         self.root = str(Path(tmp.name).resolve() / "root")
         os.makedirs(self.root + "/sub")
         subprocess.run(["git", "-C", self.root, "init", "-q"], check=True, capture_output=True)
diff --git a/tools/tests/test_desk_e2e.zsh b/tools/tests/test_desk_e2e.zsh
index 1cce87d0d73f30ffb881a05c0dfcde0207107902..deb91ff3cd3870588245101c7e8b209f00f054ed 100644
--- a/tools/tests/test_desk_e2e.zsh
+++ b/tools/tests/test_desk_e2e.zsh
@@ -2,7 +2,7 @@ source "${0:A:h}/lib.zsh"
 # The engine desk end to end on a scratch tmux server (-f /dev/null), as production runs it: free
 # text and two command words written through `engine inbox-add` with no engine running, `engine start`, a board repost for `status`,
 # a Confirm tap, and `engine stop`. The free text is the resident lead's: no desk reply, no card, no reading, no
-# lead ask, nothing typed into window claude. Then one read-only check against the real engine database.
+# lead ask, nothing typed into window claude.
 # Spec 2026-12-01-ab-s0-quick-fixes-design.md.
 unset -m 'ANTHROPIC_*'   # before the server starts: its panes inherit nothing that points a stray Claude at an account
 tt_setup claude
@@ -61,32 +61,4 @@ check "free text: no lead ask, no reading" test "$(sql "SELECT (SELECT COUNT(*)
 check "window claude is at its shell"      at_shell
 check "leak check: no tt database in the real engine dir" test ! -e "$HOME/.local/state/agent-board/engine/tt.sqlite"
 check "replay matches the live tables"     env TC_PROJECT=tt "$CTL" engine rebuild --check --project tt
-
-# real state, read-only: a VACUUM INTO copy of the live engine database. The board `status` reposts accounts for each
-# spec in it: a queued spec is a line in Next, a spec at work (or holding the queue) has its line in Doing, and Done counts
-# the ended specs that have an end event, showing at most 6.
-REAL="$HOME/.local/state/agent-board/engine/agent-board.sqlite"
-if [[ -f "$REAL" ]]; then
-  res="$(node -e '
-const {DatabaseSync}=require("node:sqlite"); const [src, lib] = process.argv.slice(1);
-const dbm = require(`${lib}/engine/db`); const paths = require(`${lib}/engine/paths`); const queue = require(`${lib}/engine/queue`);
-const board = require(`${lib}/desk/board`); const {textLength} = require(`${lib}/questions/text`);
-new DatabaseSync(src, {readOnly: true}).exec(`VACUUM INTO '"'"'${paths.dbPath("real-copy")}'"'"'`);
-const db = dbm.open("real-copy"); const specs = db.prepare("SELECT * FROM specs ORDER BY position, created_at").all();
-const now = Date.now() / 1000; const data = board.gather(db, now, {config: {}, lead: null, seenAt: 0});
-const left = [...data.doing];
-const take = (s) => { const i = left.findIndex((l) => l.startsWith(`${paths.specSlug(s.id)}: `)); if (i >= 0) left.splice(i, 1); return i >= 0; };
-const open = specs.filter((s) => s.state !== "queued" && s.state !== "done" && (s.state !== "awaiting_you" || queue.graceOf(db, s)));
-const o = open.filter(take).length;
-const queued = specs.filter((s) => s.state === "queued").map((s, i) => `${i + 1}. ${paths.specSlug(s.id)}`);
-const q = queued.filter((l) => data.next.includes(l)).length;
-const ended = db.prepare("SELECT COUNT(DISTINCT spec) AS n FROM events WHERE kind IN (\x27spec_done\x27,\x27fail_spec\x27,\x27spec_dropped\x27) AND spec IN (SELECT id FROM specs WHERE state=\x27done\x27) AND ts > 0").get().n;
-const fits = textLength(board.render(data, {updated: now}).text) <= 1900;
-const ok = o === open.length && q === queued.length && data.done.total === ended && data.done.items.length === Math.min(6, ended) && fits;
-console.log(`${specs.length} specs: ${ok ? "ok" : `open ${o}/${open.length}, queued ${q}/${queued.length}, done ${data.done.items.length} of ${data.done.total}/${ended}, fits ${fits}`}`);
-' "$REAL" "$TT_REPO/engine/lib" 2>/dev/null)"
-  check "real engine db: the board accounts for each spec ($res)" test "${res#*: }" = ok
-else
-  print "SKIP real engine db: $REAL not found"
-fi
 tt_done
```

### Task 8: Three tests stop depending on load

Lane B, after Task 7. Spec item 3, 11 and `test_bg`.

**Goal:** `test_ctl_dialog_press`, `test_bg` and `test_remote_ask_guard` pass on a slow machine and still catch the fault they test.

**Files:**
- Test: `tools/tests/bg_common.zsh`
- Test: `tools/tests/dialog_common.zsh`
- Test: `tools/tests/test_ctl_dialog_press.zsh`
- Test: `tools/tests/test_remote_ask_guard.zsh`

**Acceptance Criteria:**
- [ ] Both "changed between reads" checks poll for `GOT:` for up to 5 s through `gotk`
- [ ] `no_stuck` waits up to 10 s for open run records to close
- [ ] The remote-ask guard runs until one run takes under 0.2 s, for at most 30 s; a hook that always takes longer fails

**Verify:** `env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS zsh tools/tests/test_ctl_dialog_press.zsh && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS zsh tools/tests/test_bg.zsh && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS zsh tools/tests/test_remote_ask_guard.zsh` → rc 0; 71, 17 and 96 ok lines, no `FAIL`

**Seen while planning:** Seen red without the change and green with it, each under an injected delay: the recorder prints `GOT:` 1.5 s late (both `nothing sent` checks), `_send_done` sleeps 3 s (`no stuck records`), one of the guard's five runs sleeps 1.2 s (`five checks take under 1 s`). With `sleep 0.2` in every guard run the new check still fails. The guard's count is not fixed at five because the fastest of five can miss 0.2 s through load alone: with 80 busy loops on 12 cores 3 of 20 samples of five did, and none of 20 did with the 30 s limit (9 runs at most). The other users of the two changed helper files, `test_ctl_dialog_show` and `test_bg_parallel`, are green.

**Note:** The Verify command takes 2 to 4 minutes: run it with `tmux-ctl run -t 900` or a Bash timeout of 600000.

**Steps:**

- [ ] Extract the patch below to `$TMPDIR/sf-8.diff` ("Taking a patch out" above).
- [ ] `git apply "$TMPDIR/sf-8.diff"`, then run Verify. Expected: rc 0; 71, 17 and 96 ok lines, no `FAIL`. The red runs need the injected states above; do not repeat them.
- [ ] Commit, with the attribution trailer your harness specifies:

```bash
git add -- tools/tests/bg_common.zsh tools/tests/dialog_common.zsh tools/tests/test_ctl_dialog_press.zsh tools/tests/test_remote_ask_guard.zsh
git commit -m "test: three checks no longer depend on the machine's load" -- tools/tests/bg_common.zsh tools/tests/dialog_common.zsh tools/tests/test_ctl_dialog_press.zsh tools/tests/test_remote_ask_guard.zsh
```

**Patch:**

```diff
diff --git a/tools/tests/bg_common.zsh b/tools/tests/bg_common.zsh
index 93b424a2b13d4bbd616a2371099582a18930ff2d..699dd2dde1bf07c44990bf0eb638bdd3fe816234 100644
--- a/tools/tests/bg_common.zsh
+++ b/tools/tests/bg_common.zsh
@@ -4,5 +4,7 @@ zmodload zsh/datetime
 C="${TC_CTL:-$TT_REPO/bin/tmux-ctl}"
 tt_setup claude shell
 r="$TC_STATE/runs-tt.jsonl"   # tmux-ctl's run records for this file's scratch server
-# no_stuck: every run record in $r ends with an exit code. A failure line only (no ok line), so the ok count per file is unchanged.
-no_stuck() { [ "$(jq -sr '[group_by(.id)[]|select(last.exit==null)]|length' "$r")" = 0 ] || fail "no stuck records"; }
+# no_stuck: every run record in $r ends with an exit code, within 10 s: `send` closes its record in the background. A failure line only
+# (no ok line), so the ok count per file is unchanged.
+bg_all_closed() { [ "$(jq -sr '[group_by(.id)[]|select(last.exit==null)]|length' "$r")" = 0 ]; }
+no_stuck() { tt_wait 10 bg_all_closed || fail "no stuck records"; }
diff --git a/tools/tests/dialog_common.zsh b/tools/tests/dialog_common.zsh
index f6c3eaac633de99a169b7253915d06c1dfb7a8be..1cfc96541b340837c521fc6e164b7f83f318bce7 100644
--- a/tools/tests/dialog_common.zsh
+++ b/tools/tests/dialog_common.zsh
@@ -71,7 +71,8 @@ mkpanek() {
 }
 # replayk <win> <file>: a window showing the fixture and recording every byte sent to it; returns once it is recording
 replayk() { mkpanek $1 $2; tt new-window -d -t '=tt:' -n "$1" -c "$TT_DIR" "zsh $S/pane-$1.zsh"; fwait $S/ready-$1; sleep 0.2 }
-# gotk <win>: GOT:<hex of every byte received> or GOT:NONE
-gotk() { touch $S/stop-$1; local n=50 g; while (( n-- > 0 )); do g="$(tt capture-pane -p -J -t "=tt:$1" | grep -a -o 'GOT:[0-9a-fNOE]*' | tail -1)"; [[ -n "$g" ]] && { print -r -- "$g"; return }; sleep 0.1; done; print -r -- TIMEOUT }
+# gotk <win> [<recorder>]: GOT:<hex of every byte received> or GOT:NONE; polls up to 5 s, then TIMEOUT. recorder: the mkpanek name of
+# the pane now in the window, when the test respawned another one there (its stop file carries that name)
+gotk() { touch $S/stop-${2:-$1}; local n=50 g; while (( n-- > 0 )); do g="$(tt capture-pane -p -J -t "=tt:$1" | grep -a -o 'GOT:[0-9a-fNOE]*' | tail -1)"; [[ -n "$g" ]] && { print -r -- "$g"; return }; sleep 0.1; done; print -r -- TIMEOUT }
 # pshow <win> <fixture>: replayk, then E = the `lines` of `show` on it joined by newlines
 pshow() { replayk $1 $2; dl $1 show; E="$(jget '"\n".join(d["lines"])')" }
diff --git a/tools/tests/test_ctl_dialog_press.zsh b/tools/tests/test_ctl_dialog_press.zsh
index ac1166f4dcdc8194a3c39736b5a002319b9c1c55..0e1b00252475e1e756565e7a7a2c27cd746794b4 100644
--- a/tools/tests/test_ctl_dialog_press.zsh
+++ b/tools/tests/test_ctl_dialog_press.zsh
@@ -63,8 +63,7 @@ export TC_DIALOG_BEFORE_SEND="$TT_BIN respawn-pane -k -t '=tt:p-swap' 'zsh $S/pa
 pr p-swap --option 1; unset TC_DIALOG_BEFORE_SEND
 # mutation M1: remove the second read → a key reaches the new prompt
 check "changed between reads: rc 1 + message"         test $rc -eq 1 -a "$err" = "dialog: the dialog in p-swap changed"
-touch $S/stop-p-swap2; sleep 0.5
-check "changed between reads: nothing sent"           test "$(tt capture-pane -p -J -t '=tt:p-swap' | grep -a -o 'GOT:[0-9a-fNOE]*' | tail -1)" = GOT:NONE
+check "changed between reads: nothing sent"           test "$(gotk p-swap p-swap2)" = GOT:NONE
 
 # one byte off: a trailing space on one line
 pshow p-off $FXA/bash-git.txt; nl=$'\n'; dl p-off press --expect "${E/$nl/ $nl}" --option 1   # one trailing space on the first line
@@ -207,8 +206,7 @@ mkpanek p-tysw2 $S/rowdiff.txt; mv $S/pane-p-tysw2.zsh $S/pane3.zsh
 export TC_DIALOG_BEFORE_SEND="$TT_BIN respawn-pane -k -t '=tt:p-tysw' 'zsh $S/pane3.zsh'; sleep 0.5"
 dl p-tysw type --expect "$R5" --text "x"; unset TC_DIALOG_BEFORE_SEND
 check "type, rows change between reads: rc 1 + message"  test $rc -eq 1 -a "$err" = "dialog: the screen in p-tysw changed"
-touch $S/stop-p-tysw2; sleep 0.5
-check "type, rows change between reads: nothing sent"    test "$(tt capture-pane -p -J -t '=tt:p-tysw' | grep -a -o 'GOT:[0-9a-fNOE]*' | tail -1)" = GOT:NONE
+check "type, rows change between reads: nothing sent"    test "$(gotk p-tysw p-tysw2)" = GOT:NONE
 
 # --- a teammate's request in the lead's window (fixtures/dialogs/team-request.txt): No is option 3, a digit alone, like the lead's own prompt.
 # --expect is the `lines` of show, header row ` Bash command · from the prober agent` included.
diff --git a/tools/tests/test_remote_ask_guard.zsh b/tools/tests/test_remote_ask_guard.zsh
index f6816b027ccfe579e0d1cf7bb7f998fac054bbf9..7e8f74b4e57919981307ba4de4eb242b2d36c18a 100644
--- a/tools/tests/test_remote_ask_guard.zsh
+++ b/tools/tests/test_remote_ask_guard.zsh
@@ -248,8 +248,11 @@ setmark; export AGENT_BOARD_LEAD=1; run '{}'
 check "AskUserQuestion still denied for a remote lead after the reply branch"  denies "$LEAD"
 unset AGENT_BOARD_LEAD; clr
 PG="$(rpay "$RT" "$GOOD")"   # built once: the timing covers the hook runs only
-t0=$(perl -MTime::HiRes=time -e 'printf "%.3f", time'); for i in 1 2 3 4 5; do print -r -- "$PG" | "$H" --scoped >/dev/null 2>&1; done; t1=$(perl -MTime::HiRes=time -e 'printf "%.3f", time')
-check "reply: five checks take under 1 s (200 ms each)"               perl -e "exit(($t1 - $t0) < 1.0 ? 0 : 1)"
+zmodload zsh/datetime
+# run it until one takes under 200 ms, for 30 s at most: load slows many runs, but not all of them for 30 s; a slow hook slows every run
+best=99 end=$(( EPOCHREALTIME + 30 ))
+while (( best >= 0.2 && EPOCHREALTIME < end )); do t0=$EPOCHREALTIME; print -r -- "$PG" | "$H" --scoped >/dev/null 2>&1; dt=$(( EPOCHREALTIME - t0 )); (( dt < best )) && best=$dt; done
+check "reply: a check takes under 200 ms (${best[1,5]} s)"  eval '(( best < 0.2 ))'   # mutation: `sleep 0.2` at the hook's top -> fails
 # ---- S4 a: the sent-text log of replies (<TC_STATE>/discord/sent.jsonl) ----
 unset AB_SENT_LOG
 SL="$TC_STATE/discord/sent.jsonl"; rm -f "$SL" "$TC_STATE/discord/sent-state.json"
```

### Task 9: Final checks rule in CLAUDE.md

Lane B, after Task 8. Spec item 12.

**Goal:** This repo's `CLAUDE.md` says what to run before a PR and that `main` changes only through one.

**Files:**
- Modify: `CLAUDE.md`

**Acceptance Criteria:**
- [ ] The section "Final checks" holds the spec's three rules, the override of `finishing-a-development-branch` included
- [ ] "Commands" lists `zsh tools/tests/all.zsh --tier fast`

**Verify:** ``grep -c -e '^## Final checks$' -e '^- Before a PR, run the test files' -e '^- `main` changes only through a PR' -e '^- GitHub runs nothing for a pushed branch' CLAUDE.md`` → `4`

**Seen while planning:** No test covers this text. The Verify line counts 0 without the change and 4 with it.

**Steps:**

- [ ] Extract the patch below to `$TMPDIR/sf-9.diff` ("Taking a patch out" above).
- [ ] `git apply "$TMPDIR/sf-9.diff"`, then run Verify. Expected: `4`.
- [ ] Commit, with the attribution trailer your harness specifies:

```bash
git add -- CLAUDE.md
git commit -m "docs(rules): final checks before a PR; main changes only through a PR" -- CLAUDE.md
```

**Patch:**

```diff
diff --git a/CLAUDE.md b/CLAUDE.md
index 5d347a6cd4b71e90c13b60c21ed4e2896f5fdf42..8130a6d4b68da466938c6f29f553185540dcc372 100644
--- a/CLAUDE.md
+++ b/CLAUDE.md
@@ -4,6 +4,7 @@ The tmux `dev` toolkit (`bin/`), the Agent Board (`board/`), its tests (`tools/t
 
 ## Commands
 
+    zsh tools/tests/all.zsh --tier fast             # the fast tests: with the changed files' own tests, the local check before a PR
     zsh tools/tests/all.zsh                         # every suite, parallel; one verdict line
     python3 -m unittest discover -s board/tests     # board (server, artifacts, ideas, relay…)
     python3 -m unittest discover -s tools/tests -p 'test_*.py'   # install_lib (the install.sh --migrate helpers)
@@ -19,3 +20,9 @@ The tmux `dev` toolkit (`bin/`), the Agent Board (`board/`), its tests (`tools/t
 - The live install (`~/.local/bin/agent-board`) links into this checkout: whatever branch is checked out here runs for every tmux session. Keep `main` working; switch back to `main` when a branch is done.
 - Specs and plans go in `docs/superpowers/`; ideas for this project go in `~/.local/state/agent-board/ideas/agent-board.md` (the old `~/.claude/ideas/` file is still read).
 - Conventional commits with scope: `feat(board): …`, `fix(tmux-ctl): …`, `docs(plan): …`.
+
+## Final checks
+
+- Before a PR, run the test files that cover the changed files, by name, plus `zsh tools/tests/all.zsh --tier fast`. Then push and open the PR: GitHub runs everything. This replaces the "full test suite" step of `finishing-a-development-branch` in this repo.
+- `main` changes only through a PR with green checks. No local merges to `main`.
+- GitHub runs nothing for a pushed branch without a PR, so open the PR as soon as the branch is pushed.
```

## Final checks (the lead, after both lanes and their reviews)

1. Every task's Verify command passes on the branch's head.
2. `env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS zsh tools/tests/all.zsh --tier fast` ends with `ALL PASS`. With all nine patches together it did while planning: 21 jobs, rc 0.
3. `git diff --name-only main...small-fixes` lists only this plan's files and the documents committed before Task 1.
4. Push and open the PR at once; GitHub runs everything. The user merges.
