# Engine desk (PCEE stage 7 A+B+C) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** You can work with a project from Discord with no lead session running: the always-on bridge reads the home channel, the engine's desk answers commands and one short model reading, confirms every change with a tap, shows each parked question as a card with one button per option, and starts, talks to and closes one on-demand lead for anything that needs judgment.

**Architecture:** The bridge writes one engine inbox row per allowlisted home-channel message (`source user`) and per `ab:desk:` tap (`source button`) through `tmux-ctl engine inbox-add`. The core drains them into `engine/lib/desk/` (match in code, else a `claude -p` reading; reads answer at once, changes post a Confirm card bound to a one-time pass). Every desk step is one `desk` event with its rows, so `engine rebuild --check` covers it. Cards go out as `card` lines in the project's feed file, which the bridge posts; answers to the on-demand lead go out as engine lead lines, which the board types into its window. `TC_DESK=0` keeps today's path whole.

**Tech Stack:** node ≥ 22.13 (`node:sqlite`, `node:test`) in `engine/` and `tools/discord-bridge/`; zsh and the `tools/tests/lib.zsh` scratch tmux 3.8 server (`-f /dev/null`); `claude -p` on the mechanical tier's model.

**Spec:** docs/superpowers/specs/2026-11-25-engine-desk-design.md

**Base:** branch `stall-watch` at 755cc7f, which contains queue-fixes; neither is merged into main yet. The plan was written against main at a4778f8 and refreshed onto this base: every block below was applied in order to a `git archive` copy of the branch, the diffs were regenerated with `git diff`, and there the engine suite (848 tests, of them 49 in `desk_*.test.js`), the bridge suite (284, with the 7 new ones), `test_claude_orchestrator_dc.zsh` and `test_desk_e2e.zsh` pass and each new mutation named below makes its test fail.

**Merge order.** Queue-fixes and stall-watch merge before this plan. What the desk relies on, and where it had to follow them:
- **D13** (a park's question carries its evidence and ends with the recommendation): the question card shows that text as is and does not add a second `I recommend` line (Task 3).
- **D10** (an answer to an integrate-only spec is applied at once): the desk's answers go through `inbox.signal` → `onSignal`, so they inherit it. Integrate now also runs across ticks, so a `skip` can arrive while it runs, and a park can be raised after the desk's turn in a tick (Task 4).
- **D14** (`stale_wait` re-posts a stale question, and the board posts it): the desk adds no second alarm; a follow-up may re-post the card on `stale_wait`.
- **Stall watch:** an on-demand lead runs in window `claude`, so the watch treats it as the project's lead (idle nudges, the 30-minute Escape in queue mode, the usage-limit hold). Nothing in the desk changes for it.

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-11-25-engine-desk-design.md",
 "base": "755cc7fda946de743b028e3e5eee243b7ba4cd57",
 "depends_on": [
  {
   "spec": "docs/superpowers/specs/2026-11-25-engine-queue-fixes-design.md",
   "kind": "hard",
   "interface": "merges first (in the base branch, not yet on main). D13: the park question carries its evidence and ends with the recommendation, and the question card shows it as is. D10: onSignal applies an integrate-only answer at once (a desk answer inherits it), and integrate runs across ticks: a desk skip aborts the run in flight, is refused once the merge is on the target, and the queue waits for a new wait's card. D14: stale_wait re-posts; the desk adds no second alarm"
  },
  {
   "spec": "docs/superpowers/specs/2026-11-26-stall-watch-design.md",
   "kind": "hard",
   "interface": "merges first (the base branch). The watch treats the on-demand lead in window claude as the lead; no desk code reads the watch"
  }
 ],
 "writes": [
  {
   "path": "engine/lib/desk/pass.js",
   "mode": "create"
  },
  {
   "path": "engine/test/desk_pass.test.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/engine/db.js",
   "mode": "modify"
  },
  {
   "path": "tools/tests/lib.zsh",
   "mode": "modify"
  },
  {
   "path": "engine/lib/desk/match.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/desk/schema.js",
   "mode": "create"
  },
  {
   "path": "engine/test/desk_match.test.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/desk/cards.js",
   "mode": "create"
  },
  {
   "path": "engine/test/desk_cards.test.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/engine/feed.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/lead.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_core.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_holds_core.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/improve_holds.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_steps.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/desk/actions.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/desk/lead.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/desk/index.js",
   "mode": "create"
  },
  {
   "path": "engine/test/desk_core.test.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/engine/core.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_queue.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_queue_parking.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_resume.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/desk/read.js",
   "mode": "create"
  },
  {
   "path": "engine/test/desk_read.test.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/desk/lifecycle.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/desk/lead_tmux.js",
   "mode": "create"
  },
  {
   "path": "engine/test/desk_lead.test.js",
   "mode": "create"
  },
  {
   "path": "engine/test/desk_cli.test.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/engine/cli.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_cli.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/lib/desk.js",
   "mode": "create"
  },
  {
   "path": "tools/discord-bridge/test/desk.test.js",
   "mode": "create"
  },
  {
   "path": "tools/discord-bridge/bridge.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/README.md",
   "mode": "modify"
  },
  {
   "path": "bin/claude-orchestrator",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_claude_orchestrator_dc.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_desk_e2e.zsh",
   "mode": "create"
  }
 ],
 "reads": [
  "docs/superpowers/specs/2026-11-25-engine-desk-design.md",
  "docs/superpowers/specs/2026-11-25-engine-queue-fixes-design.md",
  "docs/superpowers/specs/2026-11-26-stall-watch-design.md",
  "engine/lib/engine/inbox.js",
  "engine/lib/engine/queue.js",
  "engine/lib/engine/paths.js",
  "engine/lib/engine/rebuild.js",
  "engine/lib/engine/evidence.js",
  "engine/lib/engine/integrate.js",
  "engine/lib/engine/locks.js",
  "engine/lib/engine/backend/claude_tmux.js",
  "engine/lib/engine/backend/fake.js",
  "engine/test/engine_helpers.js",
  "board/improve_pick.py",
  "board/dream.py",
  "board/tc_env.py",
  "board/discord_feed.py",
  "board/engine_lines.py",
  "bin/tmux-ctl",
  "tools/discord-bridge/test/fake-client.js",
  "tools/discord-bridge/lib/state.js",
  "claude/orchestrator.md",
  "docs/superpowers/model-routing.json"
 ],
 "produces": [
  "desk tables (desk_cards, desk_reads, desk_state, lead_asks)",
  "feed card lines (src desk, kind card)",
  "engine inbox-add|ask|say|note",
  "TC_DESK kill switch"
 ],
 "consumes": [
  "engine inbox and waits",
  "feed file contract (paths.feedPath)",
  "lead lines (<project>.lead.jsonl)",
  "agent-status records"
 ],
 "tests": [
  "engine/test/desk_pass.test.js",
  "tools/tests/lib.zsh",
  "engine/test/desk_match.test.js",
  "engine/test/desk_cards.test.js",
  "engine/test/engine_core.test.js",
  "engine/test/engine_holds_core.test.js",
  "engine/test/improve_holds.test.js",
  "engine/test/engine_steps.test.js",
  "engine/test/desk_core.test.js",
  "engine/test/engine_queue.test.js",
  "engine/test/engine_queue_parking.test.js",
  "engine/test/engine_resume.test.js",
  "engine/test/desk_read.test.js",
  "engine/test/desk_lead.test.js",
  "engine/test/desk_cli.test.js",
  "engine/test/engine_cli.test.js",
  "tools/discord-bridge/test/desk.test.js",
  "tools/tests/test_claude_orchestrator_dc.zsh",
  "tools/tests/test_desk_e2e.zsh"
 ],
 "refreshed_from": {
  "base": "a4778f875be6d338fe0f9115653e1a42a52bd0a0",
  "stale_paths": [
   "engine/lib/engine/cli.js",
   "engine/lib/engine/core.js",
   "engine/lib/engine/db.js",
   "engine/lib/engine/feed.js",
   "engine/lib/engine/lead.js",
   "engine/test/engine_core.test.js",
   "engine/test/improve_holds.test.js"
  ]
 }
}
```

## Global Constraints

- **Kill switch.** `TC_DESK=0` (in the environment of the engine, the bridge and the lead launcher) keeps today's path whole: the engine drops desk rows (`desk off (TC_DESK=0)`) and writes no card, `awaiting_you` feed lines stay `decision`, the bridge does not read the home channel, and `claude-orchestrator` adds the Discord plugin as today. Unset means on. `tools/tests/lib.zsh` exports `TC_DESK=0`, so existing zsh suites keep today's path; engine tests that pin today's feed tiers set it at their top.
- **Event discipline.** Every desk write is `emit(kind, {rows: [[table, row]], …})` (rows plus one event): message, reading, action, confirm, answer, cards and lead steps are `desk` events (`detail.step`), skips of queued or lead-run specs are `fail_spec`. Desk code inside the drain never calls `tx()`, `inbox.openWait` or `inbox.answerWait`.
- **Safety (spec §5).** The model only names an action from `schema.ACTIONS`; code runs it. Message text never reaches a command line as a flag: spec arguments resolve to known spec ids (or a `docs/superpowers/specs/<name>.md` path for `enqueue`), positions are integers. Every change needs a Confirm tap: a pass bound to sha256 of the canonical `{action, args}`, its first 12 hex in the button id, good 600 s, used once (`expired; ask again`); a tap whose state key changed replies `state changed; ask again`. The never-list (allowlist/access/pairing, permission rules, settings files, a push to main or master, force-push, hold answers) and every approval hold reply `not from Discord; use the terminal`. The bridge drops non-allowlisted users before any row.
- **Exact strings** (tests pin them): `expired; ask again`, `state changed; ask again`, `not from Discord; use the terminal`, `<spec> has merged already; it finishes on its own`, `couldn't read that; try a command or \`lead <ask>\``, `failed — skipped by the user`, `queued behind: <ask>`, `engine not running; starting it`, `[Desk] answer: <option>`, `[Desk] reply: <text>`, `[Desk] wrap up: …`.
- **Limits.** Reading prompt ≤ 16000 characters (~4K tokens), output ≤ 1000 tokens, one retry; card text ≤ 1900 characters; on-demand lead: one per project, start within 120 s, idle 600 s before the wrap-up, note ≤ 12000 characters (~3K tokens), close after the note or 600 s; the engine lingers 120 s after its last desk event and while a Confirm card can be tapped (`TC_DESK_LINGER_S`, `TC_DESK_IDLE_S`, `TC_DESK_NOTE_S` shorten them for tests).
- **Repo rules.** Conventional commits with scope; stage only your own paths (`git add <paths>`, `git commit -- <paths>`); commits end with the attribution trailer your harness specifies. Long suites through `tmux-ctl run -t 900 tests "<cmd>; echo rc=\$?"`, each verdict from its own summary line.

**User decisions (already made):** spec Decisions 1-7 (2026-11-25); desk question cards and buttons are in desk scope (user, Discord 22:17Z); queue-fixes runs and merges first; the base is stall-watch 755cc7f (the lead, 2026-11-28).

**Rulings (the lead, 2026-11-25, on this plan's spec gaps):**
- Ruling: inbox-add starts the engine when none runs; atEnd waits for an open on-demand lead or a queued lead_ask. Concretely: `start --preflight` counts new desk rows and desk work; `inbox-add` prints `engine not running`, and the bridge then posts the spec's `engine not running` with `; starting it` appended and runs `tmux-ctl engine start --session <project>` (once a minute at most). The start is idempotent through engine start's existing single-instance guard (the `engine` window check, then the core's lock file: a second start exits 4, which the bridge treats as success); no second guard is added. `atEnd` also waits while a reading or a skip is pending, a Confirm card can still be tapped, or a desk event is under 120 s old (the e2e showed the engine otherwise exits before the user's tap). *Cost if wrong:* an engine that never exits (a desk-busy condition that stays true, e.g. an ask queued behind a resident lead that never ends), or one started on every Discord message (the guard or the once-a-minute limit failing). Tests: `desk_lead.test.js` checks `finish()` is true once the lead is closed and nothing is queued; `test_desk_e2e.zsh` checks the engine window goes.
- Ruling: the desk's lines to the on-demand lead are engine lead lines, not `tmux-ctl tell`. `tell` refuses a non-agent window (`is_agent`), so `[Desk] answer: …`, `[Desk] reply: …` and `[Desk] wrap up: …` are `desk` events with `lead_line`, appended to `<project>.lead.jsonl` and typed into window `claude` by the board's `engine_lines` queue, the path `[Engine] your turn` takes. *Cost if wrong:* with the board down, the lead never hears its answers and waits until it is wrapped up or closed.
- Ruling: with the desk on, `claude-orchestrator` gives no lead the Discord plugin (spec Decision 5 and the kill switch). A resident lead keeps working in its window but hears Discord only through the desk. *Cost if wrong:* a resident lead started with the desk on is deaf to Discord until restarted with `TC_DESK=0`; with the plugin left on, the lead and the desk would both answer every home-channel message.
- Ruling: `skip` of a spec whose integrate is in flight aborts the run before the merge, so nothing merges. Once the merge is on main (or the PR is merged) and the run goes on, `skip` is refused with `<spec> has merged already; it finishes on its own`; nothing is reverted (the lead, 2026-11-28, refresh; the spec is silent on the second case). A red result afterwards parks or goes to the architect as usual, and a skip then reverts the merge. *Cost if wrong:* a user who wanted the merged work undone has to wait for the run to end and revert it by hand (or the spec has to change to revert-and-skip); a green post-merge run keeps a merge the user asked to skip. Tests: the skip tests in `desk_core.test.js` (Task 4).

**Other readings this plan makes (no ruling needed; reversible inside the desk):**
1. `enqueue` from Discord queues the spec as lead-run, so the engine never runs workers out of the main checkout; the on-demand lead picks the worktree.
2. An on-demand lead's question is a wait whose spec is `lead:<ask id>` (no `specs` row), kind `needs_you`; a lead that fails to start parks a `lead:<id>` wait with options `retry|drop`.
3. (Refresh) `skip` of a spec whose integrate is in flight aborts that run first (its suite is killed, nothing merges after the skip): spec §3 ends a running spec skipped with its branch kept.
4. (Refresh) The queue does not end while an open wait has no question card: an integrate park is raised after the desk's turn in the tick.

**Default path in the suites.** `tools/tests/lib.zsh` and seven engine test files run today's path (`TC_DESK=0`); every suite that covers the new default sets `TC_DESK=1` explicitly (`test_desk_e2e.zsh`, `desk_cli.test.js`, `desk_cards.test.js`, the orchestrator's `desk on` checks) or passes `desk: true` to the core (`desk_core`, `desk_read`, `desk_lead`).

**Deploy:** with the desk on, an `awaiting_you` feed line is routine (the question card replaces the board's post), so the bridge must run the new code. The restart is a runbook step for the lead after the merge (Task 12, Step 1), not an implementer's step.

---

### Task 1: Desk tables, confirm passes, suites on today's path

**Goal:** The engine database gains the desk's four tables, `engine/lib/desk/pass.js` gives the one-time Confirm pass (hash of {action, args}, 10 minutes, used once), and the zsh suites keep today's path with `TC_DESK=0`.

**Files:**
- Create: `engine/lib/desk/pass.js`
- Modify: `engine/lib/engine/db.js`
- Test: `engine/test/desk_pass.test.js` (create)
- Test: `tools/tests/lib.zsh` (modify)

**Acceptance Criteria:**
- [ ] `dbm.open` creates `desk_cards`, `desk_reads`, `desk_state` and `lead_asks` in a fresh database and keeps their rows on a second open
- [ ] `pass.check` returns null for a fresh pass with the right tag and `expired; ask again` for an expired, used, wrong-tag or swapped-args pass
- [ ] removing the `used_at`, the `expires_at` or the hash comparison in `pass.check` makes `desk_pass.test.js` fail (mutation, run in the RED step)
- [ ] `tools/tests/lib.zsh` `tt_setup` exports `TC_DESK=0`

**Verify:** `cd engine && node --test test/desk_pass.test.js`

**Steps:**

- [ ] **Step 1: Write the failing test** `engine/test/desk_pass.test.js`:

```js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { tmpEnv } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const pass = require("../lib/desk/pass");

const card = (o = {}) => {
  const args = o.args || { spec: "s1" };
  const hash = pass.hashOf(o.action || "skip", args);
  return { id: "c1", type: "confirm", action: o.action || "skip", args: JSON.stringify(args), hash, expires_at: 1000 + pass.PASS_S, used_at: null, ...o.row };
};

test("canon sorts keys, so the hash does not depend on key order", () => {
  assert.equal(pass.hashOf("reorder", { spec: "a", position: 2 }), pass.hashOf("reorder", { position: 2, spec: "a" }));
  assert.notEqual(pass.hashOf("reorder", { spec: "a", position: 2 }), pass.hashOf("reorder", { spec: "a", position: 3 }));
});

test("a fresh pass with the right tag is good", () => {
  const c = card();
  assert.equal(pass.check(c, pass.tag(c.hash), 1000), null);
  assert.equal(pass.check(c, pass.tag(c.hash), 1000 + pass.PASS_S), null); // the last second is still good
});

// mutation: drop the expires_at comparison -> this test fails
test("an expired pass is refused", () => {
  const c = card();
  assert.equal(pass.check(c, pass.tag(c.hash), 1000 + pass.PASS_S + 1), "expired; ask again");
});

// mutation: drop the used_at check -> this test fails
test("a used pass is refused", () => {
  const c = card({ row: { used_at: 1001 } });
  assert.equal(pass.check(c, pass.tag(c.hash), 1002), "expired; ask again");
});

// mutation: drop the hash comparisons -> this test fails
test("a tag or stored args that do not match the hash are refused", () => {
  const c = card();
  assert.equal(pass.check(c, "000000000000", 1000), "expired; ask again");
  const swapped = { ...c, args: JSON.stringify({ spec: "other" }) };
  assert.equal(pass.check(swapped, pass.tag(c.hash), 1000), "expired; ask again");
  assert.equal(pass.check({ ...c, type: "question" }, pass.tag(c.hash), 1000), "expired; ask again");
  assert.equal(pass.check(null, "x", 1000), "expired; ask again");
});

test("the desk tables exist in a fresh database and in one opened again", () => {
  const e = tmpEnv();
  try {
    const db = dbm.open("t");
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
    for (const t of ["desk_cards", "desk_reads", "desk_state", "lead_asks"]) assert.ok(names.includes(t), t);
    dbm.put(db, "desk_state", { key: "paused", value: "1", updated_at: 1 });
    db.close();
    const again = dbm.open("t");
    assert.equal(again.prepare("SELECT value FROM desk_state WHERE key='paused'").get().value, "1");
    again.close();
  } finally { e.restore(); }
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `cd engine && node --test test/desk_pass.test.js`
Expected: FAIL, `Cannot find module '../lib/desk/pass'`.

- [ ] **Step 3: Add the tables to `engine/lib/engine/db.js`** (`CREATE TABLE IF NOT EXISTS`, so an existing database gets them on its next open):

```diff
diff --git a/engine/lib/engine/db.js b/engine/lib/engine/db.js
index 80e26b6..352bd01 100644
--- a/engine/lib/engine/db.js
+++ b/engine/lib/engine/db.js
@@ -22,6 +22,13 @@ CREATE TABLE IF NOT EXISTS retry_policies(kind TEXT PRIMARY KEY, max_attempts IN
 CREATE TABLE IF NOT EXISTS inbox(id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT, source_id TEXT, spec TEXT, job TEXT, kind TEXT,
   payload TEXT, received_at REAL, state TEXT DEFAULT 'new', handled_at REAL, reason TEXT, UNIQUE(source, source_id));
 CREATE TABLE IF NOT EXISTS holds(hold_id TEXT PRIMARY KEY, spec TEXT, job TEXT, call_hash TEXT, tool TEXT, input TEXT, created_at REAL, expires_at REAL, used_at REAL);
+CREATE TABLE IF NOT EXISTS desk_cards(id TEXT PRIMARY KEY, type TEXT, src_row INT, action TEXT, args TEXT, hash TEXT, options TEXT,
+  spec TEXT, wait TEXT, state_key TEXT, text TEXT, created_at REAL, expires_at REAL, used_at REAL);
+CREATE TABLE IF NOT EXISTS desk_reads(id INTEGER PRIMARY KEY, text TEXT, reply_card TEXT, message_id TEXT, state TEXT, tries INT DEFAULT 0,
+  result TEXT, created_at REAL, updated_at REAL);
+CREATE TABLE IF NOT EXISTS desk_state(key TEXT PRIMARY KEY, value TEXT, updated_at REAL);
+CREATE TABLE IF NOT EXISTS lead_asks(id TEXT PRIMARY KEY, ask TEXT, spec TEXT, reading TEXT, state TEXT, window TEXT, pane TEXT, how TEXT,
+  brief TEXT, note TEXT, reason TEXT, created_at REAL, started_at REAL, note_asked_at REAL, ended_at REAL);
 CREATE TABLE IF NOT EXISTS proposals(id TEXT PRIMARY KEY, source TEXT, kind TEXT, target TEXT, patch TEXT, evidence TEXT, class TEXT, state TEXT, outcome TEXT, created_at REAL, updated_at REAL, trial_started_at REAL, trial_len INTEGER DEFAULT 5, commit_sha TEXT, dedupe_key TEXT UNIQUE, title TEXT, shrinks_reads INTEGER DEFAULT 0, reason TEXT);
 CREATE TABLE IF NOT EXISTS locks(name TEXT PRIMARY KEY, holder TEXT, taken_at REAL);
 `;
```

- [ ] **Step 4: Create `engine/lib/desk/pass.js`:**

```js
"use strict";
// Confirm passes (desk spec §5): the Confirm card of a state-changing action carries a one-time pass bound to the hash
// of {action, args}, good for PASS_S seconds from the card and used once.
const crypto = require("node:crypto");

const PASS_S = 600;
const EXPIRED = "expired; ask again";

// Stable JSON: object keys sorted, so the same action and args always hash the same.
function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  return JSON.stringify(v === undefined ? null : v);
}
const hashOf = (action, args) => crypto.createHash("sha256").update(canon({ action, args: args || {} })).digest("hex");
// The 12 hex digits a Confirm or Cancel button carries in its custom id.
const tag = (hash) => String(hash).slice(0, 12);

// card: a desk_cards row; tapTag: the 12 hex of the tapped button; now: seconds. Null when the pass is good, else the reply.
function check(card, tapTag, now) {
  if (!card || card.type !== "confirm") return EXPIRED;
  if (card.used_at !== null && card.used_at !== undefined) return EXPIRED;
  if (!(now <= card.expires_at)) return EXPIRED;
  let args;
  try { args = JSON.parse(card.args); } catch (_) { return EXPIRED; }
  const h = hashOf(card.action, args);
  if (h !== card.hash || tag(h) !== tapTag) return EXPIRED;
  return null;
}

module.exports = { PASS_S, EXPIRED, canon, hashOf, tag, check };
```

- [ ] **Step 5: Run the test to verify it passes; run each mutation once**

Run: `cd engine && node --test test/desk_pass.test.js` → `# pass 6`, `# fail 0`.
Mutations (each makes one test fail, then restore): delete the `used_at` line → `a used pass is refused` fails; delete the `expires_at` line → `an expired pass is refused` fails; delete the hash line → `a tag or stored args …` fails.

- [ ] **Step 6: Keep the zsh suites on today's path.** In `tools/tests/lib.zsh`:

```diff
diff --git a/tools/tests/lib.zsh b/tools/tests/lib.zsh
index 20c7cf1..a8cbd00 100644
--- a/tools/tests/lib.zsh
+++ b/tools/tests/lib.zsh
@@ -19,6 +19,7 @@ tt_setup() {   # tt_setup [windows...]  (default: claude shell tests)
   export CLAUDE_CONFIG_DIR="$TT_DIR/claude-config"   # claude-orchestrator heals the discord plugin's .mcp.json under the config dir: never the real one
   export TC_OVERSEER=0   # the dev layout would start a real overseer Claude on the scratch server; test_overseer.zsh turns it on with a seam command
   export TC_TASKS_WINDOW=0   # the dev layout would open the tasks window (a python watch loop) in every scratch session; test_tasks_window.zsh turns it on
+  export TC_DESK=0   # today's path (a lead with the Discord plugin, no desk cards): test_desk_e2e.zsh and test_claude_orchestrator_dc.zsh turn it on
   export TC_LINEAGE="$TC_STATE/lineage"   # handoff lineage lives outside the state dir in production; tests keep it in the temp dir
   # pane shells are interactive zsh: without a .zshrc in $ZDOTDIR/$HOME they open the zsh-newuser-install menu and eat the typed line (fresh CI runners)
   [[ -n "$ZDOTDIR" ]] || tt_zdot "$TT_DIR/zdot"
```

- [ ] **Step 7: Commit**

```bash
git add engine/lib/engine/db.js engine/lib/desk/pass.js engine/test/desk_pass.test.js tools/tests/lib.zsh
git commit -m "feat(engine): desk tables and one-time confirm passes" -- engine/lib/engine/db.js engine/lib/desk/pass.js engine/test/desk_pass.test.js tools/tests/lib.zsh
```
End the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/desk/pass.js", "engine/test/desk_pass.test.js", "engine/lib/engine/db.js", "tools/tests/lib.zsh"], "verifyCommand": "cd engine && node --test test/desk_pass.test.js", "acceptanceCriteria": ["`dbm.open` creates `desk_cards`, `desk_reads`, `desk_state` and `lead_asks` in a fresh database and keeps their rows on a second open", "`pass.check` returns null for a fresh pass with the right tag and `expired; ask again` for an expired, used, wrong-tag or swapped-args pass", "removing the `used_at`, the `expires_at` or the hash comparison in `pass.check` makes `desk_pass.test.js` fail (mutation, run in the RED step)", "`tools/tests/lib.zsh` `tt_setup` exports `TC_DESK=0`"], "modelTier": "mechanical"}
```

### Task 2: Command matcher, action schema, never-list

**Goal:** `match.js` maps a leading command word (or an exact option word in a reply to a question card) to an action; `schema.js` validates a model reply against the action schema and holds the never-list.

**Files:**
- Create: `engine/lib/desk/match.js`
- Create: `engine/lib/desk/schema.js`
- Test: `engine/test/desk_match.test.js` (create)

**Acceptance Criteria:**
- [ ] every command of spec §2 step 1 maps to its action; a spec argument resolves only to a known spec id (id, slug or file name), else the reply `no spec <x>; try status`
- [ ] `enqueue` takes only a `docs/superpowers/specs/<name>.md` path (a bare name is expanded); `--force` and `../../etc/passwd` are refused
- [ ] `validate` refuses every reply outside the schema (17 cases in the test) and normalises spec names
- [ ] the never-list catches allowlist, access.json, /discord:access, pairing, permission rules, settings files, a push to main or master, force-push and hold answers, and lets `status`, `repair the queue` and `push the report to the thread` through
- [ ] removing the replyCard branch, or one never-list pattern, makes `desk_match.test.js` fail (mutation)

**Verify:** `cd engine && node --test test/desk_match.test.js`

**Steps:**

- [ ] **Step 1: Write the failing test** `engine/test/desk_match.test.js`:

```js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { match, resolveSpec, specPath } = require("../lib/desk/match");
const { validate, never, NEVER_REPLY } = require("../lib/desk/schema");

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
  assert.deepEqual(match("lead write the policies spec", ctx), { action: "lead", args: { ask: "write the policies spec" } });
});

test("anything else is not a command: the model reads it", () => {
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

test("validate accepts a schema reply and normalises spec names", () => {
  const opts = (s) => (s === B ? ["approve", "deny", "fail"] : null);
  assert.deepEqual(validate({ action: "status", args: {}, reply: "" }, { specs }), { action: "status", args: {}, reply: "", kind: "read" });
  assert.deepEqual(validate({ action: "skip", args: { spec: "engine-desk" }, reply: "skipping" }, { specs }),
    { action: "skip", args: { spec: A }, reply: "skipping", kind: "change" });
  assert.deepEqual(validate({ action: "answer", args: { spec: B, option: "deny" }, reply: "" }, { specs, options: opts }).args, { spec: B, option: "deny" });
  assert.deepEqual(validate({ action: "say", args: { specs: [A] }, reply: "desk is queued" }, { specs }).kind, "read");
});

test("validate refuses anything outside the schema", () => {
  const bad = [
    null, [], "status", { action: "rm", args: {}, reply: "" }, { action: "status", args: { x: 1 }, reply: "" },
    { action: "skip", args: {}, reply: "" }, { action: "skip", args: { spec: "nosuch" }, reply: "" },
    { action: "status", args: {} }, { action: "status", args: {}, reply: "x".repeat(1501) },
    { action: "answer", args: { spec: B, option: "merge" }, reply: "" },
    { action: "reorder", args: { spec: A, position: "2" }, reply: "" }, { action: "reorder", args: { spec: A, position: 0 }, reply: "" },
    { action: "say", args: { specs: ["other"] }, reply: "x" }, { action: "say", args: { specs: [] }, reply: " " },
    { action: "idea", args: { text: "" }, reply: "" }, { action: "lead", args: { ask: "x".repeat(2001) }, reply: "" },
    { action: "enqueue", args: { spec: "/etc/passwd" }, reply: "" },
  ];
  for (const b of bad) assert.ok(validate(b, { specs, options: () => ["approve", "deny", "fail"] }).error, JSON.stringify(b));
});

// mutation: delete any one NEVER pattern -> its line below fails
test("the never-list catches access, pairing, permission, settings, pushes to main and hold answers", () => {
  for (const t of ["add me to the allowlist", "edit allowFrom", "change access.json", "run /discord:access pair 123", "pairing code 4411",
    "loosen the permission rules", "open settings.json", "edit settings.local.json", "push the fix to main", "git push origin master",
    "force-push the branch", "approve the hold for stop-class"]) assert.ok(never(t), t);
  for (const t of ["status", "push the report to the thread", "why engine-desk", "repair the queue"]) assert.ok(!never(t), t);
  assert.equal(NEVER_REPLY, "not from Discord; use the terminal");
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `cd engine && node --test test/desk_match.test.js` → FAIL, `Cannot find module '../lib/desk/match'`.

- [ ] **Step 3: Create `engine/lib/desk/match.js`:**

```js
"use strict";
// The desk's first step (desk spec §2 step 1): a leading command word, or an exact option word in a reply to a
// question card, maps straight to an action. Pure: no database, no clock.
const path = require("node:path");
const paths = require("../engine/paths");

const SPEC_PATH = /^docs\/superpowers\/specs\/[A-Za-z0-9][A-Za-z0-9._-]*\.md(#part-[0-9]+)?$/;
const SPEC_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*(#part-[0-9]+)?$/;

// A user's spec argument -> the one known spec id it names (the id itself, its slug, or its file name with or without
// .md), else null. Message text never reaches an action unless it resolves to a known id.
function resolveSpec(arg, ids) {
  if (typeof arg !== "string" || !arg) return null;
  if (ids.includes(arg)) return arg;
  const hits = ids.filter((id) => {
    const file = path.basename(String(id).split("#")[0]);
    const frag = String(id).includes("#") ? `#${String(id).split("#")[1]}` : "";
    return paths.specSlug(id) === arg || `${file}${frag}` === arg || `${file.replace(/\.md$/, "")}${frag}` === arg;
  });
  return hits.length === 1 ? hits[0] : null;
}

// `enqueue`'s argument: a spec path, or a bare file name that becomes one. Else null.
function specPath(arg) {
  if (typeof arg !== "string") return null;
  if (SPEC_PATH.test(arg)) return arg;
  if (!SPEC_NAME.test(arg)) return null;
  const [file, frag] = arg.split("#");
  const p = `docs/superpowers/specs/${file.endsWith(".md") ? file : `${file}.md`}${frag ? `#${frag}` : ""}`;
  return SPEC_PATH.test(p) ? p : null;
}

// text: the message; ctx: {specs: [known spec ids], replyCard: the desk_cards row the message replies to, or null}.
// -> {action, args} | {error: "<reply text>"} | null (not a command: the model reads it).
function match(text, ctx = {}) {
  const t = String(text === undefined || text === null ? "" : text).trim();
  if (!t) return null;
  const card = ctx.replyCard;
  if (card && card.type === "question" && card.used_at === null) {
    const hit = String(card.options || "").split("|").filter(Boolean).find((o) => o.toLowerCase() === t.toLowerCase());
    if (hit) return { action: "answer", args: { spec: card.spec, option: hit } };
  }
  const m = /^(\S+)(?:\s+([\s\S]*))?$/.exec(t);
  const word = m[1].toLowerCase();
  const rest = (m[2] || "").trim();
  const parts = rest ? rest.split(/\s+/) : [];
  const ids = ctx.specs || [];
  const one = (action, extra = {}) => {
    const id = resolveSpec(parts[0], ids);
    return id ? { action, args: { spec: id, ...extra } } : { error: `no spec ${parts[0]}; try status` };
  };
  switch (word) {
    case "status": case "queue": case "pause": case "resume":
      return parts.length ? null : { action: word, args: {} };
    case "events": case "why": case "skip":
      return parts.length === 1 ? one(word) : null;
    case "reorder":
      return parts.length === 2 && /^[1-9][0-9]{0,3}$/.test(parts[1]) ? one("reorder", { position: Number(parts[1]) }) : null;
    case "answer":
      return parts.length === 2 ? one("answer", { option: parts[1].toLowerCase() }) : null;
    case "enqueue": {
      if (parts.length !== 1) return null;
      const p = specPath(parts[0]);
      return p ? { action: "enqueue", args: { spec: p } } : { error: `not a spec path: ${parts[0]}` };
    }
    case "idea": return rest ? { action: "idea", args: { text: rest.slice(0, 1000) } } : null;
    case "lead": return rest ? { action: "lead", args: { ask: rest.slice(0, 2000) } } : null;
    default: return null;
  }
}

module.exports = { match, resolveSpec, specPath, SPEC_PATH };
```

- [ ] **Step 4: Create `engine/lib/desk/schema.js`:**

```js
"use strict";
// The desk's action schema (desk spec §2 step 2, §3) and the never-list (§3). The model only names an action and its
// arguments; `validate` is the one gate its reply passes before code runs anything. Pure.
const { resolveSpec, specPath } = require("./match");

const ACTIONS = {
  status: { kind: "read", args: [] },
  queue: { kind: "read", args: [] },
  events: { kind: "read", args: ["spec"] },
  why: { kind: "read", args: ["spec"] },
  say: { kind: "read", args: ["specs"] }, // a free-form question about state, answered from the summary only
  answer: { kind: "change", args: ["spec", "option"] },
  pause: { kind: "change", args: [] },
  resume: { kind: "change", args: [] },
  skip: { kind: "change", args: ["spec"] },
  reorder: { kind: "change", args: ["spec", "position"] },
  enqueue: { kind: "change", args: ["spec"] },
  idea: { kind: "change", args: ["text"] },
  lead: { kind: "change", args: ["ask"] },
};
const REPLY_MAX = 1500;

// Asks that never run from Discord, whatever the action: access and allowlist changes, pairing, permission rules,
// settings files, a push to main or master, and an approval hold's answer.
const NEVER = [
  /\ballow ?(list|from)\b/i, /\baccess\.json\b/i, /\/discord:access\b/i, /\bpair(ing)?\b/i,
  /\bpermission (rule|setting)s?\b/i, /\bsettings(\.local)?\.json\b/i,
  /\bpush\b[^.\n]*\b(main|master)\b/i, /\bforce[- ]push\b/i, /\b(approve|allow|answer)\b[^.\n]*\bhold\b/i,
];
const NEVER_REPLY = "not from Discord; use the terminal";
const never = (text) => NEVER.some((re) => re.test(String(text || "")));

const str = (v, max) => typeof v === "string" && v.trim().length > 0 && v.length <= max;

// obj: the parsed model reply; ctx: {specs: [ids], options(spec) -> [option] | null}.
// -> {action, args, reply, kind} with args normalised, or {error}.
function validate(obj, ctx = {}) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { error: "not an object" };
  const def = ACTIONS[obj.action];
  if (!def) return { error: `unknown action ${String(obj.action).slice(0, 40)}` };
  const args = obj.args === undefined ? {} : obj.args;
  if (!args || typeof args !== "object" || Array.isArray(args)) return { error: "args is not an object" };
  const keys = Object.keys(args).sort();
  if (keys.join(",") !== [...def.args].sort().join(",")) return { error: `args for ${obj.action} must be {${def.args.join(", ")}}` };
  if (typeof obj.reply !== "string" || obj.reply.length > REPLY_MAX) return { error: "reply must be a string of at most 1500 characters" };
  const ids = ctx.specs || [];
  const out = {};
  for (const k of def.args) {
    const v = args[k];
    if (k === "spec") {
      const id = obj.action === "enqueue" ? specPath(v) : resolveSpec(v, ids);
      if (!id) return { error: `unknown spec ${String(v).slice(0, 80)}` };
      out.spec = id;
    } else if (k === "option") {
      const opts = typeof ctx.options === "function" ? ctx.options(out.spec) : null;
      if (!str(v, 40) || !opts || !opts.includes(v)) return { error: `not an option of ${out.spec}` };
      out.option = v;
    } else if (k === "position") {
      if (!Number.isInteger(v) || v < 1 || v > 9999) return { error: "position must be an integer from 1" };
      out.position = v;
    } else if (k === "specs") {
      if (!Array.isArray(v) || v.length > 20 || !v.every((s) => ids.includes(s))) return { error: "specs must list known spec ids" };
      out.specs = v;
    } else if (k === "text") {
      if (!str(v, 1000)) return { error: "text must be 1..1000 characters" };
      out.text = v;
    } else if (k === "ask") {
      if (!str(v, 2000)) return { error: "ask must be 1..2000 characters" };
      out.ask = v;
    }
  }
  if (obj.action === "say" && !obj.reply.trim()) return { error: "say needs a reply" };
  return { action: obj.action, args: out, reply: obj.reply, kind: def.kind };
}

module.exports = { ACTIONS, NEVER, NEVER_REPLY, never, validate };
```

- [ ] **Step 5: Run the test; run the mutations once**

Run: `cd engine && node --test test/desk_match.test.js` → `# pass 7`, `# fail 0`.
Mutations: replace `if (card && card.type === "question" && card.used_at === null)` with `if (false)` → the reply-card test fails; delete `/\bpair(ing)?\b/i,` from `NEVER` → the never-list test fails. Restore both.

- [ ] **Step 6: Commit**

```bash
git add engine/lib/desk/match.js engine/lib/desk/schema.js engine/test/desk_match.test.js
git commit -m "feat(engine): desk command matcher, action schema and never-list" -- engine/lib/desk/match.js engine/lib/desk/schema.js engine/test/desk_match.test.js
```
End the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/desk/match.js", "engine/lib/desk/schema.js", "engine/test/desk_match.test.js"], "verifyCommand": "cd engine && node --test test/desk_match.test.js", "acceptanceCriteria": ["every command of spec \u00a72 step 1 maps to its action; a spec argument resolves only to a known spec id (id, slug or file name), else the reply `no spec <x>; try status`", "`enqueue` takes only a `docs/superpowers/specs/<name>.md` path (a bare name is expanded); `--force` and `../../etc/passwd` are refused", "`validate` refuses every reply outside the schema (17 cases in the test) and normalises spec names", "the never-list catches allowlist, access.json, /discord:access, pairing, permission rules, settings files, a push to main or master, force-push and hold answers, and lets `status`, `repair the queue` and `push the report to the thread` through", "removing the replyCard branch, or one never-list pattern, makes `desk_match.test.js` fail (mutation)"], "modelTier": "mechanical"}
```

### Task 3: Desk cards, card lines and desk lead lines

**Goal:** Cards (reply, confirm, question, lead) as the bridge renders them; a `desk` event with a card is a `card` line in the feed file (src `desk`, tier routine); a `desk` event with `lead_line` is a lead line; with the desk on, an engine `awaiting_you` feed line is routine (its question card replaces the board's post).

**Files:**
- Create: `engine/lib/desk/cards.js`
- Modify: `engine/lib/engine/feed.js`
- Modify: `engine/lib/engine/lead.js`
- Test: `engine/test/desk_cards.test.js` (create)
- Test: `engine/test/engine_core.test.js` (modify)
- Test: `engine/test/engine_holds_core.test.js` (modify)
- Test: `engine/test/improve_holds.test.js` (modify)
- Test: `engine/test/engine_steps.test.js` (modify)

**Acceptance Criteria:**
- [ ] a question card has one button per option (`ab:desk:<card>:opt:<n>`), the recommended one style 3, and the text `<spec>: <question>\nI recommend: <option> (<confidence>): <why>`
- [ ] an approval hold's question card (step `core:hold:…`) has no buttons and says `approval hold: not from Discord`
- [ ] `feed.line` of a `desk` event with a card returns `{src: "desk", kind: "card", tier: "routine", card}`; `awaiting_you` is `routine` with TC_DESK unset and `decision` with TC_DESK=0
- [ ] `lead.publish` appends a `desk` event only when it carries `lead_line` (removing the `json_extract` filter makes the test fail)
- [ ] the four engine test files that pin today's feed tiers set `process.env.TC_DESK = "0"` at their top and still pass
- [ ] a question that already ends with its recommendation (queue-fixes D13 evidence) is shown as it is, with no second `I recommend` line (mutation: drop the includes check → the test fails)

**Verify:** `cd engine && node --test test/desk_cards.test.js test/engine_steps.test.js test/engine_holds_core.test.js`

**Steps:**

Why the four existing test files change: `engine_core`, `engine_holds_core`, `improve_holds` and `engine_steps` assert `tier: "decision"` on `awaiting_you` feed lines (13 failures without this step, run by the plan author). They test today's path, so they run with `TC_DESK=0`; the desk's own tests are `desk_*.test.js`.

- [ ] **Step 1: Write the failing test** `engine/test/desk_cards.test.js`:

```js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { tmpEnv } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const cards = require("../lib/desk/cards");
const feed = require("../lib/engine/feed");
const lead = require("../lib/engine/lead");
const paths = require("../lib/engine/paths");
const evidence = require("../lib/engine/evidence");

const REC = JSON.stringify({ option: "approve", why: "approve runs the tests again", confidence: "low" });

test("a question card has one button per option, the recommended one green, and the recommendation in its text", () => {
  const c = cards.question("c7", { spec: "docs/s.md", question: "tests red before the merge", options: "approve|deny|fail", recommendation: REC, step: "integrate" });
  assert.equal(c.type, "question");
  assert.match(c.text, /^docs\/s\.md: tests red before the merge\nI recommend: approve \(low\): approve runs the tests again$/);
  assert.deepEqual(c.buttons.map((b) => [b.label, b.style, b.custom_id]),
    [["approve", 3, "ab:desk:c7:opt:0"], ["deny", 2, "ab:desk:c7:opt:1"], ["fail", 2, "ab:desk:c7:opt:2"]]);
});

// mutation: drop the includes check in question -> this test fails (the recommendation is there twice)
test("a question that already ends with its recommendation (the D13 evidence) is shown as it is", () => {
  const q = evidence.question("project tests are red before the merge", { failed: { jobs: ["zsh/test_x.zsh"] } }, JSON.parse(REC));
  const c = cards.question("c5", { spec: "docs/s.md", question: q, options: "approve|deny|fail", recommendation: REC, step: "integrate" });
  assert.equal(c.text, `docs/s.md: ${q}`);
  assert.equal(c.buttons[0].style, 3);
});

// mutation: drop the hold check -> this test fails
test("an approval hold's question card has no buttons", () => {
  const c = cards.question("c8", { spec: "docs/s.md", question: "run git push?", options: "approve|deny|fail", recommendation: REC, step: "core:hold:h1" });
  assert.deepEqual(c.buttons, []);
  assert.match(c.text, /approval hold: not from Discord/);
});

test("confirm, reply and lead cards", () => {
  const c = cards.confirm("c9", "skip docs/s.md", "0123456789ab");
  assert.equal(c.text, "Confirm: skip docs/s.md");
  assert.deepEqual(c.buttons.map((b) => b.custom_id), ["ab:desk:c9:confirm:0123456789ab", "ab:desk:c9:cancel:0123456789ab"]);
  assert.ok(c.buttons.every((b) => b.custom_id.length <= 100));
  assert.deepEqual(cards.reply("c1", "hi"), { id: "c1", type: "reply", text: "hi", buttons: [] });
  assert.equal(cards.reply("c2", "x".repeat(5000)).text.length, cards.TEXT_MAX);
  assert.equal(cards.lead("c3", "started", "write the spec").text, "on-demand lead started: write the spec");
  assert.equal(cards.question("c4", { spec: "lead:L1", question: "a or b?", options: "a|b", recommendation: JSON.stringify({ option: "a", why: "w", confidence: "low" }) }).text.split("\n")[0],
    "on-demand lead: a or b?");
});

test("a desk event with a card is a routine card line; with the desk on an awaiting_you line is routine", () => {
  const card = cards.reply("c1", "queue: 2 specs");
  const l = feed.line("p", { ts: 5, kind: "desk", spec: null, job: null, detail: JSON.stringify({ step: "action", card }) });
  assert.deepEqual(l, { ts: 5, src: "desk", project: "p", spec: "", kind: "card", tier: "routine", text: "queue: 2 specs", refs: {}, card });
  const old = process.env.TC_DESK;
  try {
    process.env.TC_DESK = "1";
    assert.equal(feed.line("p", { ts: 1, kind: "awaiting_you", spec: "s", detail: "{}" }).tier, "routine");
    delete process.env.TC_DESK; // unset is on
    assert.equal(feed.line("p", { ts: 1, kind: "awaiting_you", spec: "s", detail: "{}" }).tier, "routine");
    process.env.TC_DESK = "0";
    assert.equal(feed.line("p", { ts: 1, kind: "awaiting_you", spec: "s", detail: "{}" }).tier, "decision");
  } finally { if (old === undefined) delete process.env.TC_DESK; else process.env.TC_DESK = old; }
});

// mutation: drop the json_extract filter in lead.publish -> this test fails (two lines instead of one)
test("a desk event is a lead line only when it carries lead_line", () => {
  const e = tmpEnv();
  try {
    const db = dbm.open("p");
    lead.begin("p", db);
    dbm.event(db, { kind: "desk", step: "action", card: cards.reply("c1", "x") });
    dbm.event(db, { kind: "desk", step: "answer", lead_line: "[Desk] answer: a" });
    assert.equal(lead.publish("p", db), 1);
    const lines = fs.readFileSync(lead.leadPath("p"), "utf8").trim().split("\n").map((s) => JSON.parse(s));
    assert.deepEqual(lines.map((x) => x.text), ["[Desk] answer: a"]);
    db.close();
  } finally { e.restore(); }
});
```

- [ ] **Step 2: Run it** → FAIL, `Cannot find module '../lib/desk/cards'`.

- [ ] **Step 3: Create `engine/lib/desk/cards.js`:**

```js
"use strict";
// Desk cards (desk spec §2 Path out): the objects the engine appends to the feed file as `card` lines and the bridge posts.
// Types: reply (text), confirm (action summary, Confirm and Cancel), question (a parked wait, one button per option, the
// recommendation and its confidence), lead (on-demand lead started, waiting, done). Pure.
const TEXT_MAX = 1900; // one Discord message (2000) with room for the bridge's own cut marker
const STYLE = { primary: 1, secondary: 2, success: 3, danger: 4 };
const cut = (s) => { const t = String(s === undefined || s === null ? "" : s); return t.length > TEXT_MAX ? `${t.slice(0, TEXT_MAX - 1)}…` : t; };
const parse = (s) => { if (s && typeof s === "object") return s; try { return JSON.parse(s); } catch (_) { return null; } };

// extra: {react: "💡", react_to: "<message id>"} turns the reply into a reaction on that message.
function reply(id, text, extra = {}) {
  return { id, type: "reply", text: cut(text), buttons: [], ...extra };
}

function confirm(id, summary, hashTag) {
  return { id, type: "confirm", text: cut(`Confirm: ${summary}`), buttons: [
    { label: "Confirm", style: STYLE.success, custom_id: `ab:desk:${id}:confirm:${hashTag}` },
    { label: "Cancel", style: STYLE.secondary, custom_id: `ab:desk:${id}:cancel:${hashTag}` },
  ] };
}

// wait: a waits row. An approval hold (step core:hold:…) gets no buttons: it is never answered from Discord.
function question(id, wait) {
  const rec = parse(wait.recommendation) || {};
  const options = String(wait.options || "approve|deny|fail").split("|").filter(Boolean);
  const hold = String(wait.step || "").startsWith("core:hold:");
  const who = String(wait.spec).startsWith("lead:") ? "on-demand lead" : wait.spec;
  const lines = [`${who}: ${wait.question}`];
  // a question that carries its evidence (queue-fixes D13) already ends with the recommendation: it is shown as it is
  if (rec.option && !String(wait.question).includes(`I recommend ${rec.option} (${rec.confidence}): `)) lines.push(`I recommend: ${rec.option} (${rec.confidence}): ${rec.why}`);
  if (hold) lines.push("approval hold: not from Discord; answer it in the terminal with tmux-ctl engine signal");
  const buttons = hold ? [] : options.slice(0, 25).map((o, i) => ({ label: o.slice(0, 80), style: o === rec.option ? STYLE.success : STYLE.secondary,
    custom_id: `ab:desk:${id}:opt:${i}` }));
  return { id, type: "question", text: cut(lines.join("\n")), buttons };
}

// phase: started | queued | waiting | done | failed
function lead(id, phase, ask, more) {
  return { id, type: "lead", text: cut(`on-demand lead ${phase}: ${ask}${more ? ` (${more})` : ""}`), buttons: [] };
}

module.exports = { reply, confirm, question, lead, TEXT_MAX, STYLE };
```

- [ ] **Step 4: `engine/lib/engine/feed.js`:**

```diff
diff --git a/engine/lib/engine/feed.js b/engine/lib/engine/feed.js
index 3291ee1..ac65966 100644
--- a/engine/lib/engine/feed.js
+++ b/engine/lib/engine/feed.js
@@ -27,10 +27,16 @@ function summary(detail) {
   return "";
 }
 
+// A desk event carrying a card becomes a `card` line (src desk, tier routine: the board's feed relay posts nothing for it;
+// the bridge reads card lines itself). With the desk on, an engine awaiting_you line is routine too: its question card replaces it.
 function line(project, event) {
   let detail = event.detail;
   if (typeof detail === "string") { try { detail = JSON.parse(detail); } catch (_) { detail = {}; } }
   detail = detail && typeof detail === "object" ? detail : {};
+  if (event.kind === "desk" && detail.card && typeof detail.card === "object") {
+    return { ts: event.ts, src: "desk", project, spec: "", kind: "card", tier: "routine",
+      text: String(detail.card.text || "").replace(/\s+/g, " ").trim().slice(0, 300), refs: {}, card: detail.card };
+  }
   const s = summary(detail);
   // Two lines are posted whole (the bridge cuts a post at Discord's limit): a stale_wait, as written (queue-fixes D14),
   // and an awaiting_you, whose evidence and answer command are the ask (D13).
@@ -38,7 +44,8 @@ function line(project, event) {
   const flat = (asWritten ? s : `${event.kind}${s ? ": " + s : ""}`).replace(/\s+/g, " ").trim();
   const text = asWritten || event.kind === "awaiting_you" ? flat : flat.slice(0, 300);
   return {
-    ts: event.ts, src: "engine", project, spec: specName(event.spec), kind: event.kind, tier: tier(event), text,
+    ts: event.ts, src: "engine", project, spec: specName(event.spec), kind: event.kind,
+    tier: event.kind === "awaiting_you" && process.env.TC_DESK !== "0" ? "routine" : tier(event), text,
     refs: event.job ? { run: event.job } : {},
   };
 }
```

- [ ] **Step 5: `engine/lib/engine/lead.js`:**

```diff
diff --git a/engine/lib/engine/lead.js b/engine/lib/engine/lead.js
index bc976b2..4e889bf 100644
--- a/engine/lib/engine/lead.js
+++ b/engine/lib/engine/lead.js
@@ -15,6 +15,7 @@ const TEXT = {
   usage_limit: (e, d) => `[Engine] paused: usage limit until ${iso(d.until)}`,
   engine_error: (e, d) => `[Engine] stopped: ${d.error}`,
   queue_finished: (e, d) => `[Engine] queue finished: ${typeof d.report === "string" && d.report ? d.report : "(no report)"}`, // R15
+  desk: (e, d) => d.lead_line, // the desk's lines to the on-demand lead ([Desk] answer: …, [Desk] reply: …, [Desk] wrap up: …)
 };
 const KINDS = Object.keys(TEXT);
 
@@ -78,7 +79,8 @@ function publish(project, db) {
   }
   cursor = Math.max(cursor, floorOf(project, max) || 0);
   const marks = KINDS.map(() => "?").join(",");
-  const rows = db.prepare(`SELECT * FROM events WHERE seq>? AND kind IN (${marks}) ORDER BY seq`).all(cursor, ...KINDS);
+  // a desk event is a lead line only when it carries one
+  const rows = db.prepare(`SELECT * FROM events WHERE seq>? AND kind IN (${marks}) AND (kind!='desk' OR json_extract(detail, '$.lead_line') IS NOT NULL) ORDER BY seq`).all(cursor, ...KINDS);
   if (!rows.length) return 0;
   fs.mkdirSync(path.dirname(file), { recursive: true });
   fs.appendFileSync(file, (torn ? "\n" : "") + rows.map((e) => JSON.stringify(line(e)) + "\n").join(""));
```

- [ ] **Step 6: Pin the four files to today's path** (the same two lines after `"use strict";` in each):

```diff
diff --git a/engine/test/engine_steps.test.js b/engine/test/engine_steps.test.js
index 80c9914..0f6810a 100644
--- a/engine/test/engine_steps.test.js
+++ b/engine/test/engine_steps.test.js
@@ -1,4 +1,6 @@
 "use strict";
+// Today's path (TC_DESK=0): these tests pin the engine's own feed tiers; the desk's own tests are desk_*.test.js.
+process.env.TC_DESK = "0";
 const test = require("node:test");
 const assert = require("node:assert/strict");
 const fs = require("node:fs");
```

Apply the same hunk to `engine/test/engine_core.test.js`, `engine/test/engine_holds_core.test.js` and `engine/test/improve_holds.test.js`.

- [ ] **Step 7: Run** `cd engine && node --test test/desk_cards.test.js test/engine_steps.test.js test/engine_holds_core.test.js` → all pass. Mutation: delete `AND (kind!='desk' OR json_extract(detail, '$.lead_line') IS NOT NULL)` → `a desk event is a lead line only when it carries lead_line` fails; restore.

- [ ] **Step 8: Commit** the six paths above plus the two new files (`git add <paths>` then `git commit -m "feat(engine): desk cards as feed card lines and desk lead lines" -- <paths>`), with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/desk/cards.js", "engine/test/desk_cards.test.js", "engine/lib/engine/feed.js", "engine/lib/engine/lead.js", "engine/test/engine_core.test.js", "engine/test/engine_holds_core.test.js", "engine/test/improve_holds.test.js", "engine/test/engine_steps.test.js"], "verifyCommand": "cd engine && node --test test/desk_cards.test.js test/engine_steps.test.js test/engine_holds_core.test.js", "acceptanceCriteria": ["a question card has one button per option (`ab:desk:<card>:opt:<n>`), the recommended one style 3, and the text `<spec>: <question>\\nI recommend: <option> (<confidence>): <why>`", "an approval hold's question card (step `core:hold:\u2026`) has no buttons and says `approval hold: not from Discord`", "`feed.line` of a `desk` event with a card returns `{src: \"desk\", kind: \"card\", tier: \"routine\", card}`; `awaiting_you` is `routine` with TC_DESK unset and `decision` with TC_DESK=0", "`lead.publish` appends a `desk` event only when it carries `lead_line` (removing the `json_extract` filter makes the test fail)", "the four engine test files that pin today's feed tiers set `process.env.TC_DESK = \"0\"` at their top and still pass", "a question that already ends with its recommendation (queue-fixes D13 evidence) is shown as it is, with no second `I recommend` line (mutation: drop the includes check \u2192 the test fails)"], "modelTier": "standard"}
```

### Task 4: The desk loop in the engine

**Goal:** The core drains `user`/`message`, `button`/`tap` and `lead` rows into the desk: commands answer at once or post a Confirm card; a tap runs the confirmed action; every open wait gets a question card whose tap answers it through `engine signal`; pause, skip, reorder, enqueue, idea and lead work as spec §3 says; the queue loop does not end while the desk has work.

**Files:**
- Create: `engine/lib/desk/actions.js`
- Create: `engine/lib/desk/lead.js`
- Create: `engine/lib/desk/index.js`
- Modify: `engine/lib/engine/core.js`
- Test: `engine/test/desk_core.test.js` (create)
- Test: `engine/test/engine_queue.test.js` (modify)
- Test: `engine/test/engine_queue_parking.test.js` (modify)
- Test: `engine/test/engine_resume.test.js` (modify)

**Acceptance Criteria:**
- [ ] `status` posts a reply card with the specs, the running job and the next spec; the event steps are `message`, `action`
- [ ] `skip <spec>` posts `Confirm: skip <slug>: it ends failed — skipped by the user; its branch is kept`; nothing changes before the tap; the tap ends the spec with that outcome; a second tap replies `expired; ask again`
- [ ] a confirm whose spec moved since it was posted replies `state changed; ask again` and runs nothing (mutation: drop the stateKey comparison → the test fails)
- [ ] a confirm tapped after 600 s replies `expired; ask again`
- [ ] with `paused` set no queued spec starts (mutation: drop the startQueued check → the test fails); `resume` after its tap lets a lead-run spec take its turn, and that turn queues an on-demand lead ask
- [ ] an open wait gets exactly one question card; a tap on an option inserts a `signal` row with note `from Discord`; a second tap on the card replies `state changed; ask again`
- [ ] an approval hold's card has no buttons; `answer <spec> approve` on it replies `not from Discord; use the terminal` and writes no signal; an allowlist message gets the same reply
- [ ] `lead <ask>` after its tap queues a `lead_asks` row, replies `starting an on-demand lead: <ask>`, a second one `queued behind: <first ask>`, and `finish()` returns false
- [ ] with the desk off (`desk: false`, i.e. TC_DESK=0) a message row is dropped with reason `desk off (TC_DESK=0)` and no card is written (mutation: route to desk.handle regardless → the test fails)
- [ ] `rebuild.check` reports no differences after a desk session
- [ ] `engine_queue.test.js`, `engine_queue_parking.test.js` and `engine_resume.test.js` set `process.env.TC_DESK = "0"` at their top and pass (60 tests): with the desk on, their lead turns would queue on-demand lead asks and keep the queue loop alive, and the linger after a question card makes a resume test time out
- [ ] a skip of a spec whose integrate runs aborts the run first: the real project suite is killed, no lock stays, no `integrated` event follows, the `integrate` row ends `failed` (mutations: drop `run.ctl.abort()`, or pass the run no skip signal → a test fails)
- [ ] once the merge is on the target a skip replies `<spec> has merged already; it finishes on its own`, at the tap and again in `skips()` (mutations: drop either check → its test fails)
- [ ] a skip whose revert waits for the main lock keeps its mark until a later tick ends the spec (mutation: drop the `=== false` continue → the test fails)
- [ ] `finish()` is false while an open wait has no question card (mutation: drop that term from `desk.busy` → the test fails)

**Verify:** `cd engine && node --test test/desk_core.test.js test/desk_cards.test.js test/desk_match.test.js test/desk_pass.test.js test/engine_queue.test.js test/engine_queue_parking.test.js test/engine_resume.test.js`

**Steps:**

Rules for every file here: desk code runs inside the caller's transaction (the drain's, or `dctx.atomic` after it). It writes through `dctx.emit` (rows plus their event, so `engine rebuild --check` replays them) and `inbox.insert`/`inbox.signal`/`queue.enqueue` only; it never calls `tx()`, `inbox.openWait` or `inbox.answerWait` (each opens its own transaction and would fail inside the drain's).

Integrate across ticks (queue-fixes D10): core keeps one `AbortController` per run in its `integrating` map, and `skipSpec` aborts it, wakes the tick waiters and awaits the run before the spec ends through `apply`. `apply` returns false while a red merge's revert waits for the main lock; the skip mark then stays. `mergedAlready` (actions.js) refuses a skip once a `merge` or `pr_merge` step is done and no `integrated` event exists yet.

Decisions this task fixes (from the spec's gaps, see the plan header): `enqueue` queues the spec as **lead-run** (`runner: lead`, reason `enqueued from Discord: the on-demand lead runs it`), so the engine never runs a spec out of the main checkout; the desk answers the on-demand lead with lead lines (`desk` events with `lead_line`), because `tmux-ctl tell` refuses a non-agent window; an on-demand lead's question is a wait whose spec is `lead:<ask id>` (no `specs` row), kind `needs_you`.

- [ ] **Step 1: Write the failing test** `engine/test/desk_core.test.js`:

```js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const core = require("../lib/engine/core");
const dbm = require("../lib/engine/db");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const rebuild = require("../lib/engine/rebuild");
const desk = require("../lib/desk");

const A = "docs/superpowers/specs/2026-01-01-alpha-design.md";
const B = "docs/superpowers/specs/2026-01-02-beta-design.md";
const REC = { option: "approve", why: "w", confidence: "low" };
const PLAN = "docs/superpowers/plans/2026-01-01-alpha.md";
const TASKS = { tasks: [{ subject: "T1", description: "Do T1.\n\n```json:metadata\n" + JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] }) + "\n```" }] };

// A core on the fake backend; no plan is needed: the specs below are lead-run or parked, and the desk is paused at
// first so that no queued spec takes its turn unless a test resumes it.
function mk(o = {}) {
  const env = tmpEnv();
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "edesk-"));
  fs.mkdirSync(path.join(repo, "docs/superpowers/plans"), { recursive: true });
  fs.writeFileSync(path.join(repo, `${PLAN}.tasks.json`), JSON.stringify(TASKS)); // an engine-run spec's plan (one task)
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, `#!/bin/sh\necho "$@" >> "${env.root}/ctl.log"\n`, { mode: 0o755 });
  const clock = { t: 1000 };
  const eng = core.start({ project: "demo", repo, backend: fake.createBackend({ now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
    tickMs: 0, sleep: async () => {}, notify: () => {}, desk: o.desk === undefined ? true : o.desk,
    deskModel: { call: () => ({ error: "no model in this test" }) }, // never the real claude
    deskLead: { occupied: () => ({ busy: true }) }, // window claude taken: an on-demand lead ask stays queued, no tmux
    integrate: o.real ? undefined : o.integrate || (async () => ({ outcome: "kept" })), finalize: async () => {}, revert: async () => {} });
  const db = eng.db;
  // seeded rows go in with an event of their own, as every engine write does, so `rebuild --check` can replay them
  const seed = (table, row) => dbm.tx(db, () => { dbm.put(db, table, row); dbm.event(db, { kind: "test_seed", rows: [{ table, row }] }); });
  if (o.paused !== false) seed("desk_state", { key: "paused", value: "1", updated_at: 0 });
  let n = 0;
  const say = (text, extra = {}) => inbox.insert(db, { source: "user", source_id: String(100000 + ++n), kind: "message",
    payload: { text, message_id: String(500 + n), author_id: "1", reply_card: null, ...extra } }, clock.t);
  const tap = (custom_id) => inbox.insert(db, { source: "button", source_id: String(900000 + ++n), kind: "tap", payload: { custom_id, message_id: "m", author_id: "1" } }, clock.t);
  const lines = () => { try { return fs.readFileSync(paths.feedPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch (_) { return []; } };
  const cardsOut = () => lines().filter((l) => l.kind === "card").map((l) => l.card);
  const last = () => cardsOut().at(-1);
  const spec = (id, s = {}) => seed("specs", { id, position: s.position || 0, runner: s.runner || "lead", state: s.state || "queued", integration: "keep", push: 0,
    plan: PLAN, worktree: repo, created_at: 1, updated_at: 1, outcome: null, ...s });
  // an engine-run spec in its integrate: the row the tick runs, as `request_integrate` writes it
  const integrating = (id) => {
    spec(id, { runner: "engine", state: "integrating" });
    seed("steps", { key: `integrate:${id}:1`, spec: id, kind: "integrate", state: "intent", result: "{}", created_at: 1, updated_at: 1 });
  };
  return { env, eng, db, clock, say, tap, cardsOut, last, spec, ctl, repo, seed, integrating,
    done() { eng.stop(); env.restore(); fs.rmSync(repo, { recursive: true, force: true }); } };
}

test("status is answered at once from the database", async () => {
  const h = mk();
  try {
    h.spec(A, { position: 0 }); h.spec(B, { position: 1, state: "done", outcome: "merged abc" });
    h.say("status");
    await h.eng.tick();
    const c = h.last();
    assert.equal(c.type, "reply");
    assert.match(c.text, /^paused · 2 specs\nalpha  queued  -\nbeta  done  merged abc\nnext: alpha$/);
    const ev = h.db.prepare("SELECT detail FROM events WHERE kind='desk' ORDER BY seq").all().map((e) => JSON.parse(e.detail).step);
    assert.deepEqual(ev, ["message", "action"]);
  } finally { h.done(); }
});

test("skip needs a Confirm tap; the tap ends the spec, and a second tap is refused", async () => {
  const h = mk();
  try {
    h.spec(A);
    h.say("skip alpha");
    await h.eng.tick();
    const c = h.last();
    assert.equal(c.type, "confirm");
    assert.equal(c.text, "Confirm: skip alpha: it ends failed — skipped by the user; its branch is kept");
    assert.equal(h.db.prepare("SELECT state FROM specs WHERE id=?").get(A).state, "queued"); // nothing ran before the tap
    const yes = c.buttons[0].custom_id;
    h.tap(yes);
    await h.eng.tick();
    assert.deepEqual({ ...h.db.prepare("SELECT state, outcome FROM specs WHERE id=?").get(A) }, { state: "done", outcome: "failed — skipped by the user" });
    assert.equal(h.last().text, "skipping alpha");
    h.tap(yes);
    await h.eng.tick();
    assert.equal(h.last().text, "expired; ask again");
  } finally { h.done(); }
});

// mutation: drop the stateKey comparison in onTap -> this test fails (the stale skip runs)
test("a confirm whose state changed since it was posted replies state changed", async () => {
  const h = mk();
  try {
    h.spec(A, { position: 0 }); h.spec(B, { position: 1 });
    h.say("reorder beta 1");
    await h.eng.tick();
    const yes = h.last().buttons[0].custom_id;
    dbm.put(h.db, "specs", { ...h.db.prepare("SELECT * FROM specs WHERE id=?").get(B), position: 7 }); // B moved meanwhile (a hand edit)
    h.tap(yes);
    await h.eng.tick();
    assert.equal(h.last().text, "state changed; ask again");
    assert.equal(h.db.prepare("SELECT position FROM specs WHERE id=?").get(B).position, 7);
  } finally { h.done(); }
});

test("a confirm tapped after 10 minutes is expired", async () => {
  const h = mk();
  try {
    h.say("resume");
    await h.eng.tick();
    const yes = h.last().buttons[0].custom_id;
    h.clock.t += 601;
    h.tap(yes);
    await h.eng.tick();
    assert.equal(h.last().text, "expired; ask again");
    assert.equal(h.db.prepare("SELECT value FROM desk_state WHERE key='paused'").get().value, "1");
  } finally { h.done(); }
});

// mutation: drop the paused check in startQueued -> the queued lead-run spec takes its turn while paused and this fails
test("pause keeps a queued spec from starting; resume lets it start", async () => {
  const h = mk();
  try {
    h.spec(A, { runner: "lead" });
    await h.eng.tick();
    assert.equal(h.db.prepare("SELECT state FROM specs WHERE id=?").get(A).state, "queued");
    h.say("resume");
    await h.eng.tick();
    h.tap(h.last().buttons[0].custom_id);
    await h.eng.tick();
    await h.eng.tick();
    assert.equal(h.db.prepare("SELECT state FROM specs WHERE id=?").get(A).state, "running"); // its lead turn
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM lead_asks WHERE spec=?").get(A).n, 1); // an on-demand lead is asked for it
  } finally { h.done(); }
});

test("a parked spec gets a question card; a tap on an option answers it through engine signal", async () => {
  const h = mk({ paused: false });
  try {
    h.spec(A, { runner: "engine", state: "awaiting_you" });
    inbox.openWait(h.db, { spec: A, step: "core:step:k1", question: "tests red before the merge: all.zsh FAIL 1/3: zsh/x", kind: "cannot_tell", recommendation: REC }, h.clock.t);
    await h.eng.tick();
    const q = h.cardsOut().find((c) => c.type === "question");
    assert.match(q.text, /^alpha|docs/);
    assert.match(q.text, /tests red before the merge: all\.zsh FAIL 1\/3: zsh\/x\nI recommend: approve \(low\): w$/);
    assert.deepEqual(q.buttons.map((b) => b.label), ["approve", "deny", "fail"]);
    await h.eng.tick();
    assert.equal(h.cardsOut().filter((c) => c.type === "question").length, 1); // one card per wait
    h.tap(q.buttons[2].custom_id); // fail
    await h.eng.tick();
    const sig = h.db.prepare("SELECT * FROM inbox WHERE kind='signal'").get();
    assert.deepEqual(JSON.parse(sig.payload), { answer: "fail", note: "from Discord" });
    assert.notEqual(h.db.prepare("SELECT answered_at FROM waits WHERE spec=?").get(A).answered_at, null);
    h.tap(q.buttons[0].custom_id); // a second tap on the same card
    await h.eng.tick();
    assert.equal(h.last().text, "state changed; ask again");
  } finally { h.done(); }
});

test("an approval hold is never answered from Discord", async () => {
  const h = mk();
  try {
    h.spec(A, { runner: "engine", state: "awaiting_you" });
    inbox.openWait(h.db, { spec: A, step: "core:hold:h1", question: "git push origin main?", kind: "stop_class", recommendation: { option: "deny", why: "w", confidence: "medium" } }, h.clock.t);
    await h.eng.tick();
    assert.deepEqual(h.cardsOut().find((c) => c.type === "question").buttons, []);
    h.say("answer alpha approve");
    await h.eng.tick();
    h.tap(h.last().buttons[0].custom_id);
    await h.eng.tick();
    assert.equal(h.last().text, "not from Discord; use the terminal");
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE kind='signal'").get().n, 0);
    h.say("please add me to the allowlist");
    await h.eng.tick();
    assert.equal(h.last().text, "not from Discord; use the terminal");
  } finally { h.done(); }
});

test("lead <ask> after its confirm queues an on-demand lead and keeps the queue loop from ending", async () => {
  const h = mk();
  try {
    h.say("lead write the policies spec");
    await h.eng.tick();
    h.tap(h.last().buttons[0].custom_id);
    await h.eng.tick();
    assert.equal(h.last().text, "starting an on-demand lead: write the policies spec");
    assert.equal(h.db.prepare("SELECT state FROM lead_asks").get().state, "queued");
    assert.equal(await h.eng.finish(), false);
    h.say("lead and another");
    await h.eng.tick();
    h.tap(h.last().buttons[0].custom_id);
    await h.eng.tick();
    assert.equal(h.last().text, "queued behind: write the policies spec");
  } finally { h.done(); }
});

test("unmatched text becomes a reading for the model, never a command", async () => {
  const h = mk();
  try {
    h.say("what is running right now?");
    await h.eng.tick();
    assert.equal(h.db.prepare("SELECT text FROM desk_reads").get().text, "what is running right now?");
    assert.equal(h.cardsOut().filter((c) => c.type === "confirm").length, 0);
  } finally { h.done(); }
});

// mutation: route desk rows to desk.handle whatever deskOn is -> this test fails
test("with the desk off (TC_DESK=0) a message is dropped and posts nothing", async () => {
  const h = mk({ desk: false, paused: false });
  try {
    h.say("status");
    await h.eng.tick();
    assert.deepEqual({ ...h.db.prepare("SELECT state, reason FROM inbox").get() }, { state: "dropped", reason: "desk off (TC_DESK=0)" });
    assert.equal(h.cardsOut().length, 0);
  } finally { h.done(); }
});

test("every desk table matches its replay (engine rebuild --check)", async () => {
  const h = mk();
  try {
    h.spec(A); h.spec(B, { position: 1 });
    for (const t of ["status", "skip beta", "pause"]) h.say(t);
    await h.eng.tick();
    for (const c of h.cardsOut().filter((x) => x.type === "confirm")) h.tap(c.buttons[0].custom_id);
    await h.eng.tick();
    h.eng.stop();
    const r = rebuild.check("demo");
    assert.deepEqual(r.diffs, []);
    assert.equal(r.rc, 0);
  } finally { h.env.restore(); }
});

// an integrate that runs until its signal ends it, as the engine's own does
const pending = (seen) => (spec, signal) => new Promise((_, rej) => signal.addEventListener("abort", () => { seen.aborted = true; rej(new Error("engine stopped")); }));
const skipAlpha = async (h) => {
  h.say("skip alpha");
  await h.eng.tick();
  h.tap(h.last().buttons[0].custom_id);
  await h.eng.tick();
};

// mutation: drop run.ctl.abort() in core skipSpec -> the run goes on and this test fails
test("a skip of a spec whose integrate runs ends that run first, then the spec", async () => {
  const seen = { aborted: false };
  const h = mk({ paused: false, integrate: pending(seen) });
  try {
    h.integrating(A);
    await h.eng.tick(); // the run starts
    await skipAlpha(h);
    assert.equal(seen.aborted, true);
    assert.deepEqual({ ...h.db.prepare("SELECT state, outcome FROM specs WHERE id=?").get(A) }, { state: "done", outcome: "failed — skipped by the user" });
    assert.equal(h.db.prepare("SELECT state FROM steps WHERE kind='integrate'").get().state, "failed");
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='integrated'").get().n, 0);
    assert.equal(h.eng.halted, null);
  } finally { h.done(); }
});

// mutation: pass the integrate no skip signal in core (ictx(spec) alone) -> the suite runs to its end and this test fails
test("a skip kills the project suite the real integrate is running: nothing of it survives, no lock is left", async () => {
  const h = mk({ paused: false, real: true });
  try {
    fs.writeFileSync(path.join(h.repo, "docs/superpowers/engine.json"), JSON.stringify({ test: "echo $$ > suite.pid; sleep 8; touch survived" }));
    h.integrating(A);
    const file = path.join(h.repo, "suite.pid");
    for (let i = 0; i < 200 && !(fs.existsSync(file) && fs.readFileSync(file, "utf8").trim()); i++) { await h.eng.tick(); await new Promise((r) => setTimeout(r, 50)); }
    const pid = Number(fs.readFileSync(file, "utf8"));
    await skipAlpha(h);
    assert.equal(h.db.prepare("SELECT outcome FROM specs WHERE id=?").get(A).outcome, "failed — skipped by the user");
    assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM locks").get().n, 0);
    await new Promise((r) => setTimeout(r, 500));
    assert.throws(() => process.kill(pid, 0), "the suite shell is gone");
    assert.equal(fs.existsSync(path.join(h.repo, "survived")), false);
  } finally { h.done(); }
});

// mutation: drop the mergedAlready line in actions.run -> a `skipping alpha` reply appears and this test fails
test("a skip after the merge is on the target is refused: the run finishes", async () => {
  const seen = { aborted: false };
  const h = mk({ paused: false, integrate: pending(seen) });
  try {
    h.integrating(A);
    h.seed("steps", { key: "merge:alpha", spec: A, kind: "merge", state: "done", result: "{}", created_at: 1, updated_at: 1 });
    await h.eng.tick();
    await skipAlpha(h);
    assert.equal(h.last().text, "alpha has merged already; it finishes on its own");
    assert.ok(!h.cardsOut().some((c) => c.text === "skipping alpha"));
    assert.equal(seen.aborted, false);
    assert.equal(h.db.prepare("SELECT state FROM specs WHERE id=?").get(A).state, "integrating");
  } finally { h.done(); }
});

// mutation: drop the mergedAlready check in index.js skips() -> the spec is skipped and this test fails
test("a merge that lands between the Confirm tap and the skip itself refuses it too", async () => {
  const h = mk({ paused: false, integrate: pending({}) });
  try {
    h.integrating(A);
    h.seed("steps", { key: "merge:alpha", spec: A, kind: "merge", state: "done", result: "{}", created_at: 1, updated_at: 1 });
    h.seed("desk_state", { key: `skip:${A}`, value: "failed — skipped by the user", updated_at: 1 });
    await h.eng.tick();
    assert.equal(h.last().text, "alpha has merged already; it finishes on its own");
    assert.equal(h.db.prepare("SELECT state FROM specs WHERE id=?").get(A).state, "integrating");
    assert.equal(h.db.prepare("SELECT value FROM desk_state WHERE key=?").get(`skip:${A}`).value, null);
  } finally { h.done(); }
});

// mutation: drop the `=== false` continue in index.js skips() -> the mark is cleared and this test fails
test("a skip that cannot end yet (its revert waits for the main lock) keeps its mark for the next tick", async () => {
  const env = tmpEnv();
  try {
    const db = dbm.open("demo");
    dbm.put(db, "specs", { id: A, position: 0, runner: "engine", state: "integrating", integration: "merge", push: 0, created_at: 1, updated_at: 1 });
    dbm.put(db, "desk_state", { key: `skip:${A}`, value: "failed — skipped by the user", updated_at: 1 });
    const dctx = { db, now: () => 2, atomic: (fn) => fn(), emit: (kind, { rows = [] }) => { for (const [t, r] of rows) dbm.put(db, t, r); } };
    const mark = () => db.prepare("SELECT value FROM desk_state WHERE key=?").get(`skip:${A}`).value;
    await desk.afterDrain(dctx, { skip: async () => false });
    assert.equal(mark(), "failed — skipped by the user");
    await desk.afterDrain(dctx, { skip: async () => undefined });
    assert.equal(mark(), null);
    db.close();
  } finally { env.restore(); }
});

// mutation: drop the uncarded-wait term from desk.busy -> finish() is true before any card and this test fails
test("the queue does not end before a new wait has its question card", async () => {
  const h = mk({ paused: false });
  try {
    h.spec(A, { runner: "engine", state: "awaiting_you" });
    inbox.openWait(h.db, { spec: A, step: "integrate", question: "tests red before the merge", kind: "stop_class", recommendation: REC }, h.clock.t);
    assert.equal(await h.eng.finish(), false);
    await h.eng.tick();
    assert.equal(h.cardsOut().filter((c) => c.type === "question").length, 1);
  } finally { h.done(); }
});
```

- [ ] **Step 2: Run it** → FAIL (`Cannot find module '../desk'` from core, or the desk rows dropped as `no handler for source user`).

- [ ] **Step 3: Create `engine/lib/desk/actions.js`:**

```js
"use strict";
// The desk's actions (desk spec §3): read-only texts, the state key a Confirm card is checked against, the confirm
// summary, and `run`, which applies a confirmed action. Everything here runs inside the caller's transaction (the
// drain's, or dctx.atomic): it writes through dctx.emit and inbox inserts only, never tx() or inbox.openWait/answerWait.
const cp = require("node:child_process");
const path = require("node:path");
const paths = require("../engine/paths");
const inbox = require("../engine/inbox");
const queue = require("../engine/queue");
const { NEVER_REPLY } = require("./schema");

const SKIPPED = "failed — skipped by the user";
const slug = (id) => (String(id).startsWith("lead:") ? "on-demand lead" : paths.specSlug(id));
const min = (s) => Math.max(0, Math.round(s / 60));
const parse = (s) => { if (s && typeof s === "object") return s; try { return JSON.parse(s); } catch (_) { return null; } };

const paused = (db) => { const r = db.prepare("SELECT value FROM desk_state WHERE key='paused'").get(); return !!r && r.value === "1"; };
const activeAsk = (db) => db.prepare("SELECT * FROM lead_asks WHERE state IN ('starting','running','wrapping') ORDER BY created_at LIMIT 1").get() || null;

// Whether a skip comes too late: the spec's merge is on the target (or its PR is merged) and its integrate run goes on to
// the post-merge tests or the pull (queue-fixes D10). Skipped then, an untested merge would be called skipped, so the run
// finishes; a red result afterwards (`integrated`) can be skipped, and that reverts the merge.
const mergedAlready = (db, s) => s.state === "integrating"
  && !!db.prepare("SELECT 1 FROM steps WHERE spec=? AND kind IN ('merge','pr_merge') AND state='done' LIMIT 1").get(s.id)
  && !db.prepare("SELECT 1 FROM events WHERE spec=? AND kind='integrated' LIMIT 1").get(s.id);
const tooLate = (id) => `${slug(id)} has merged already; it finishes on its own`;

function statusText(db) {
  const specs = db.prepare("SELECT * FROM specs ORDER BY position, created_at").all();
  const out = [`${paused(db) ? "paused · " : ""}${specs.length} spec${specs.length === 1 ? "" : "s"}`];
  for (const s of specs) out.push(`${slug(s.id)}  ${s.state}  ${s.outcome || "-"}`);
  const job = db.prepare("SELECT * FROM jobs WHERE state='running' ORDER BY rowid LIMIT 1").get();
  if (job) out.push(`running: ${job.id}${job.window ? ` (${job.window})` : ""}`);
  const next = db.prepare("SELECT id FROM specs WHERE state='queued' ORDER BY position, created_at LIMIT 1").get();
  out.push(`next: ${next ? slug(next.id) : "-"}`);
  const ask = activeAsk(db);
  if (ask) out.push(`on-demand lead: ${ask.state}: ${ask.ask.slice(0, 80)}`);
  return out.join("\n");
}

function queueText(db) {
  const q = db.prepare("SELECT id FROM specs WHERE state='queued' ORDER BY position, created_at").all();
  return q.length ? q.map((s, i) => `${i + 1}. ${slug(s.id)}`).join("\n") : "nothing queued";
}

function eventsText(db, spec) {
  const { eventLine } = require("../engine/cli");
  const rows = db.prepare("SELECT * FROM events WHERE spec=? ORDER BY seq DESC LIMIT 10").all(spec).reverse();
  return rows.length ? `${slug(spec)}:\n${rows.map(eventLine).join("\n")}` : `no events for ${slug(spec)}`;
}

function whyText(db, spec, now) {
  const w = inbox.openWaitFor(db, spec);
  if (!w) return `nothing is waiting for ${slug(spec)}`;
  return `${slug(spec)} waits ${min(now - w.asked_at)} min: ${w.question}\noptions: ${w.options}`;
}

function readText(db, action, args, now) {
  if (action === "status") return statusText(db);
  if (action === "queue") return queueText(db);
  if (action === "events") return eventsText(db, args.spec);
  if (action === "why") return whyText(db, args.spec, now);
  throw new Error(`not a read action: ${action}`);
}

// What a Confirm card is checked against at the tap: a spec that moved or a wait already answered changes it.
function stateKey(db, action, args) {
  if (action === "pause" || action === "resume") return paused(db) ? "1" : "0";
  if (action === "lead" || action === "idea") return "";
  if (action === "enqueue") return db.prepare("SELECT 1 FROM specs WHERE id=?").get(args.spec) ? "have" : "new";
  const s = db.prepare("SELECT state, position FROM specs WHERE id=?").get(args.spec);
  const w = inbox.openWaitFor(db, args.spec);
  return `${s ? `${s.state}|${s.position}` : "-"}|${w ? w.id : "-"}`;
}

function summary(action, args) {
  switch (action) {
    case "answer": return `answer ${slug(args.spec)}: ${args.option}`;
    case "pause": return "pause: no new job starts; a running job finishes";
    case "resume": return "resume dispatch";
    case "skip": return `skip ${slug(args.spec)}: it ends ${SKIPPED}; its branch is kept`;
    case "reorder": return `move ${slug(args.spec)} to position ${args.position}`;
    case "enqueue": return `add ${args.spec} to the queue`;
    case "idea": return `file the idea: ${args.text}`;
    case "lead": return `start an on-demand lead: ${args.ask}`;
    default: return action;
  }
}

function enqueueCheck(repo, spec) {
  const file = spec.split("#")[0];
  const g = (args) => cp.spawnSync("git", ["-C", repo, ...args], { encoding: "utf8", timeout: 30000 });
  if (g(["cat-file", "-e", `main:${file}`]).status !== 0) return `${file} is not committed on main`;
  const head = (g(["show", `main:${file}`]).stdout || "").split("\n").slice(0, 15).join("\n");
  if (!/\bStatus:\s*approved\b/i.test(head)) return `${file} is not approved (its header has no Status: approved)`;
  return null;
}

// Applies a confirmed (or tapped) action. dctx: {db, now, emit, repo, tmuxCtl, env, effects, lead}; src: the source inbox
// row's payload ({message_id}) or null. -> {text, react?, react_to?}
function run(dctx, action, args, src) {
  const { db, now, emit } = dctx;
  const t = now();
  if (action === "answer") {
    const w = inbox.openWaitFor(db, args.spec);
    if (!w) return { text: "state changed; ask again" };
    if (String(w.step || "").startsWith("core:hold:")) return { text: NEVER_REPLY };
    if (String(args.spec).startsWith("lead:")) return { text: require("./lead").answer(dctx, w, args.option, null) };
    const r = inbox.signal(db, args.spec, args.option, "from Discord", t);
    return { text: r.rc === 0 ? `answered ${slug(args.spec)}: ${args.option}` : r.msg };
  }
  if (action === "pause" || action === "resume") {
    emit("desk", { step: "action", action, rows: [["desk_state", { key: "paused", value: action === "pause" ? "1" : "0", updated_at: t }]] });
    return { text: action === "pause" ? "paused: no new job starts; a running job finishes" : "resumed" };
  }
  if (action === "skip") {
    const s = db.prepare("SELECT * FROM specs WHERE id=?").get(args.spec);
    if (!s || s.state === "done") return { text: `${slug(args.spec)} is already done` };
    if (mergedAlready(db, s)) return { text: tooLate(s.id) };
    if (s.state === "queued" || s.runner === "lead") { // nothing of the engine's runs for it: it ends here
      const rows = [["specs", { ...s, state: "done", outcome: SKIPPED, updated_at: t }]];
      const w = inbox.openWaitFor(db, s.id);
      if (w) rows.push(["waits", { ...w, answered_at: t, answer: "closed", note: "skipped by the user" }]);
      emit("fail_spec", { spec: s.id, rows, outcome: SKIPPED, by: "desk", text: SKIPPED });
    } else { // the tick ends it through the core's own path (finalize, its job's window closed), after this transaction
      emit("desk", { step: "action", action, spec: s.id, rows: [["desk_state", { key: `skip:${s.id}`, value: SKIPPED, updated_at: t }]] });
    }
    return { text: `skipping ${slug(args.spec)}` };
  }
  if (action === "reorder") {
    const q = db.prepare("SELECT * FROM specs WHERE state='queued' ORDER BY position, created_at").all();
    const i = q.findIndex((s) => s.id === args.spec);
    if (i < 0) return { text: "only a pending spec moves" };
    const slots = q.map((s) => s.position).sort((a, b) => a - b);
    const order = q.filter((s) => s.id !== args.spec);
    order.splice(Math.min(args.position, q.length) - 1, 0, q[i]);
    const rows = order.map((s, k) => ["specs", { ...s, position: slots[k], updated_at: t }]).filter(([, r], k) => r.position !== order[k].position || r.id === args.spec);
    emit("desk", { step: "action", action, spec: args.spec, rows, position: args.position });
    return { text: `moved ${slug(args.spec)} to ${Math.min(args.position, q.length)}` };
  }
  if (action === "enqueue") {
    if (db.prepare("SELECT 1 FROM specs WHERE id=?").get(args.spec)) return { text: `${slug(args.spec)} is already in the queue` };
    const why = enqueueCheck(dctx.repo, args.spec);
    if (why) return { text: why };
    // the current batch's stored defaults: the newest enqueue row names it; else a desk batch with integration keep
    const newest = db.prepare("SELECT payload FROM inbox WHERE kind='enqueue' ORDER BY id DESC LIMIT 1").get();
    const p = (newest && parse(newest.payload)) || {};
    const batch = p.batch || `desk-${new Date(t * 1000).toISOString().slice(0, 10)}`;
    // runner lead: the on-demand lead picks the worktree; the engine never runs a spec from the main checkout
    queue.enqueue(db, args.spec, { runner: "lead", integration: p.integration || "keep", push: p.push ? 1 : 0, batch, gate: null,
      worktree: null, branch: null, plan: null, reason: "enqueued from Discord: the on-demand lead runs it" }, t);
    return { text: `queued ${slug(args.spec)} for the on-demand lead (batch ${batch})` };
  }
  if (action === "idea") {
    dctx.effects.push(async () => { cp.spawnSync(dctx.tmuxCtl, ["idea", args.text], { env: dctx.env, encoding: "utf8", timeout: 30000 }); });
    return { text: "idea filed", react: "💡", react_to: src && src.message_id ? String(src.message_id) : null };
  }
  if (action === "lead") return { text: require("./lead").request(dctx, args.ask, null, "typed") };
  throw new Error(`not a change action: ${action}`);
}

module.exports = { SKIPPED, mergedAlready, tooLate, paused, activeAsk, readText, statusText, stateKey, summary, run, enqueueCheck };
```

- [ ] **Step 4: Create `engine/lib/desk/lead.js`** (the asks queue and the lead's own rows; the window lifecycle is Task 6):

```js
"use strict";
// The on-demand lead's rows (desk spec §4): the `lead_asks` queue, the lead's own inbox rows (`engine ask --lead`,
// `engine say`, `engine note`) and the answers the desk sends it as lead lines. The window's lifecycle is lifecycle.js.
// Runs inside the caller's transaction, as actions.js does.
const NOTE_MAX = 12000; // about 3K tokens

const active = (db) => db.prepare("SELECT * FROM lead_asks WHERE state IN ('starting','running','wrapping') ORDER BY created_at LIMIT 1").get() || null;
const waitSpec = (ask) => `lead:${ask.id}`;

// A new ask, queued; the lifecycle starts it when no lead runs. -> the reply text.
function request(dctx, ask, spec, reading) {
  const { db, now, emit } = dctx;
  const cur = active(db) || db.prepare("SELECT * FROM lead_asks WHERE state='queued' ORDER BY created_at LIMIT 1").get();
  if (spec && db.prepare("SELECT 1 FROM lead_asks WHERE spec=? AND state NOT IN ('done','dropped')").get(spec)) return `a lead is already asked for ${spec}`;
  const id = `L${db.prepare("SELECT COUNT(*) AS n FROM lead_asks").get().n + 1}`;
  const row = { id, ask: String(ask).slice(0, 2000), spec: spec || null, reading: reading === undefined ? null : JSON.stringify(reading), state: "queued",
    window: null, pane: null, how: null, brief: null, note: null, reason: null, created_at: now(), started_at: null, note_asked_at: null, ended_at: null };
  emit("desk", { step: "lead_queued", spec: spec || null, rows: [["lead_asks", row]], ask: row.ask });
  return cur ? `queued behind: ${cur.ask.slice(0, 80)}` : `starting an on-demand lead: ${row.ask.slice(0, 200)}`;
}

// The answer to a `lead:<ask>` wait: the wait closes, and the lead hears it as a lead line. A failed ask's wait
// (retry|drop) is the lifecycle's: retry queues the ask again, drop ends it. -> the reply text.
function answer(dctx, wait, option, text) {
  const { db, now, emit } = dctx;
  const t = now();
  const id = String(wait.spec).slice("lead:".length);
  const ask = db.prepare("SELECT * FROM lead_asks WHERE id=?").get(id);
  const rows = [["waits", { ...wait, answered_at: t, answer: option, note: text === null || text === undefined ? null : String(text).slice(0, 1000) }]];
  if (ask && ask.state === "failed") {
    rows.push(["lead_asks", { ...ask, state: option === "retry" ? "queued" : "dropped", reason: option === "retry" ? null : ask.reason, ended_at: option === "retry" ? null : t }]);
    emit("desk", { step: "answer", spec: null, rows, option, ask: id });
    return option === "retry" ? "the on-demand lead starts again" : "dropped the ask";
  }
  const line = option === "reply" ? `[Desk] reply: ${String(text).replace(/\s+/g, " ").slice(0, 1000)}` : `[Desk] answer: ${option}`;
  emit("desk", { step: "answer", rows, option, ask: id, lead_line: line });
  return option === "reply" ? "sent to the on-demand lead" : `answered the on-demand lead: ${option}`;
}

// A row from the lead's own CLI calls. ask: {question, options, recommend?, why?}; say: {line}; note: {text, file}.
function onRow(dctx, row, p) {
  const { db, now, emit } = dctx;
  const ask = active(db);
  if (!ask) return { drop: "no on-demand lead is running" };
  const t = now();
  if (row.kind === "ask") {
    const options = Array.isArray(p.options) ? p.options.map(String).filter((o) => /^[A-Za-z0-9._-]{1,40}$/.test(o)).slice(0, 10) : [];
    if (!p.question || options.length < 2) return { drop: "ask needs a question and two options" };
    const spec = waitSpec(ask);
    if (db.prepare("SELECT 1 FROM waits WHERE spec=? AND answered_at IS NULL").get(spec)) return { drop: "a question of this lead is already open" };
    const option = options.includes(p.recommend) ? p.recommend : options[0];
    const rec = { option, why: typeof p.why === "string" && p.why.trim() ? p.why.slice(0, 300) : "the lead's first option", confidence: "low" };
    const n = db.prepare("SELECT COUNT(*) AS n FROM waits WHERE spec=?").get(spec).n;
    const wait = { id: `${spec}@${t}#${n + 1}`, spec, step: "desk:lead", question: String(p.question).slice(0, 1400), options: options.join("|"),
      asked_at: t, answered_at: null, answer: null, note: null, kind: "needs_you", recommendation: JSON.stringify(rec) };
    emit("desk", { step: "lead_ask", rows: [["waits", wait]], ask: ask.id, question: wait.question });
    return undefined;
  }
  if (row.kind === "say") {
    require("./index").reply(dctx, "lead_say", `on-demand lead: ${String(p.line || "").slice(0, 1500)}`, { ask: ask.id });
    return undefined;
  }
  if (row.kind === "note") {
    const text = String(p.text || "").slice(0, NOTE_MAX);
    if (!text.trim()) return { drop: "empty note" };
    emit("desk", { step: "lead_note", rows: [["lead_asks", { ...ask, note: text }]], ask: ask.id, file: p.file || null });
    return undefined;
  }
  return { drop: `unknown lead row ${row.kind}` };
}

module.exports = { request, answer, onRow, active, waitSpec, NOTE_MAX };
```

- [ ] **Step 5: Create `engine/lib/desk/index.js`:**

```js
"use strict";
// The desk (desk spec §2): drains the user's messages and button taps, one inbox row per transaction with its event.
// Step 1 matches commands in code (match.js); anything else is left as a pending reading for the model (read.js, after
// the drain); step 3 answers a read action at once and puts a Confirm card in front of a change. Every message, reading,
// action, confirm and answer is one `desk` event. The core calls handle() inside its drain and afterDrain() after it.
const inbox = require("../engine/inbox");
const cards = require("./cards");
const pass = require("./pass");
const { match } = require("./match");
const { ACTIONS, never, NEVER_REPLY } = require("./schema");
const actions = require("./actions");

const parse = (s) => { if (s && typeof s === "object") return s; try { return JSON.parse(s); } catch (_) { return null; } };
const TAP = /^ab:desk:(c[0-9]{1,9}):(?:(confirm|cancel):([0-9a-f]{12})|opt:([0-9]{1,2}))$/;

const specIds = (db) => db.prepare("SELECT id FROM specs ORDER BY position, created_at").all().map((r) => r.id);
const cardRow = (db, id) => (id ? db.prepare("SELECT * FROM desk_cards WHERE id=?").get(String(id)) || null : null);

// One card: its desk_cards row and its `desk` event (the feed line the bridge posts). `row` fills the row's own columns.
function post(dctx, step, build, row = {}, extra = {}) {
  const { db, now, emit } = dctx;
  const id = `c${db.prepare("SELECT COUNT(*) AS n FROM desk_cards").get().n + 1}`;
  const card = build(id);
  const r = { id, type: card.type, src_row: null, action: null, args: null, hash: null, options: null, spec: null, wait: null,
    state_key: null, text: card.text, created_at: now(), expires_at: null, used_at: null, ...row };
  emit("desk", { step, rows: [["desk_cards", r]], card, ...extra });
  return r;
}
const reply = (dctx, step, text, extra = {}, react = {}) => post(dctx, step, (id) => cards.reply(id, text, react), {}, extra);

// A read answers now; a change gets a Confirm card bound to {action, args} (pass.js). `say` carries the model's reply.
function respond(dctx, a, srcRow, modelReply) {
  const def = ACTIONS[a.action];
  if (def.kind === "read") {
    const text = a.action === "say" ? modelReply : actions.readText(dctx.db, a.action, a.args, dctx.now());
    return reply(dctx, "action", text, { row: srcRow, action: a.action, args: a.args });
  }
  const hash = pass.hashOf(a.action, a.args);
  return post(dctx, "confirm", (id) => cards.confirm(id, actions.summary(a.action, a.args), pass.tag(hash)),
    { src_row: srcRow, action: a.action, args: JSON.stringify(a.args), hash, state_key: actions.stateKey(dctx.db, a.action, a.args),
      expires_at: dctx.now() + pass.PASS_S }, { row: srcRow, action: a.action, args: a.args });
}

function onMessage(dctx, row, p) {
  const { db, now, emit } = dctx;
  const text = String(p.text || "").trim();
  emit("desk", { step: "message", row: row.id, text: text.slice(0, 200) });
  if (!text) return { drop: "empty message" };
  if (never(text)) { reply(dctx, "action", NEVER_REPLY, { row: row.id, action: "never" }); return undefined; }
  const replyCard = cardRow(db, p.reply_card);
  const m = match(text, { specs: specIds(db), replyCard });
  if (m && m.error) { reply(dctx, "action", m.error, { row: row.id }); return undefined; }
  if (m) { respond(dctx, m, row.id); return undefined; }
  // a reply to an open on-demand lead question that is not one of its options goes to the lead as text
  if (replyCard && replyCard.type === "question" && String(replyCard.spec).startsWith("lead:")) {
    const w = inbox.openWaitFor(db, replyCard.spec);
    if (w && w.id === replyCard.wait) {
      reply(dctx, "answer", require("./lead").answer(dctx, w, "reply", text), { row: row.id });
      return undefined;
    }
  }
  const t = now();
  emit("desk", { step: "reading_queued", row: row.id, rows: [["desk_reads", { id: row.id, text: text.slice(0, 4000), reply_card: replyCard ? replyCard.id : null,
    message_id: p.message_id ? String(p.message_id) : null, state: "pending", tries: 0, result: null, created_at: t, updated_at: t }]] });
  return undefined;
}

function onTap(dctx, row, p) {
  const { db, now, emit } = dctx;
  const m = TAP.exec(String(p.custom_id || ""));
  if (!m) return { drop: "not a desk button" };
  const card = cardRow(db, m[1]);
  const t = now();
  const use = (c) => ["desk_cards", { ...c, used_at: t }];
  if (m[4] !== undefined) { // a question card's option: the tap is the confirm
    const w = card && card.type === "question" ? inbox.openWaitFor(db, card.spec) : null;
    const option = card ? String(card.options || "").split("|")[Number(m[4])] : undefined;
    if (!card || card.used_at !== null || !w || w.id !== card.wait || option === undefined) {
      reply(dctx, "answer", "state changed; ask again", { row: row.id });
      return undefined;
    }
    emit("desk", { step: "answer", row: row.id, spec: card.spec, rows: [use(card)], option });
    reply(dctx, "answer", actions.run(dctx, "answer", { spec: card.spec, option }, p).text, { row: row.id });
    return undefined;
  }
  const bad = pass.check(card, m[3], t);
  if (bad) { reply(dctx, "confirm", bad, { row: row.id }); return undefined; }
  const args = JSON.parse(card.args);
  if (m[2] === "cancel") {
    emit("desk", { step: "cancel", row: row.id, rows: [use(card)], action: card.action });
    reply(dctx, "confirm", "cancelled", { row: row.id });
    return undefined;
  }
  if (actions.stateKey(db, card.action, args) !== card.state_key) {
    emit("desk", { step: "confirm", row: row.id, rows: [use(card)], action: card.action, args, stale: true });
    reply(dctx, "confirm", "state changed; ask again", { row: row.id });
    return undefined;
  }
  emit("desk", { step: "confirm", row: row.id, rows: [use(card)], action: card.action, args });
  const src = card.src_row ? parse((db.prepare("SELECT payload FROM inbox WHERE id=?").get(card.src_row) || {}).payload) : null;
  const res = actions.run(dctx, card.action, args, src);
  reply(dctx, "action", res.text, { row: row.id, action: card.action, args }, res.react && res.react_to ? { react: res.react, react_to: res.react_to } : {});
  return undefined;
}

function handle(dctx, row) {
  const p = parse(row.payload) || {};
  if (row.source === "user" && row.kind === "message") return onMessage(dctx, row, p);
  if (row.source === "button" && row.kind === "tap") return onTap(dctx, row, p);
  if (row.source === "lead") return require("./lead").onRow(dctx, row, p);
  return { drop: `not a desk row: ${row.source}/${row.kind}` };
}

// A question card for every open wait that has none: an engine park (D13's question text) or an on-demand lead's ask.
function questionCards(dctx) {
  const { db } = dctx;
  const open = db.prepare("SELECT w.* FROM waits w WHERE w.answered_at IS NULL AND NOT EXISTS (SELECT 1 FROM desk_cards c WHERE c.type='question' AND c.wait=w.id) ORDER BY w.asked_at").all();
  for (const w of open) {
    dctx.atomic(() => post(dctx, "question", (id) => cards.question(id, w), { spec: w.spec, wait: w.id, options: w.options || "approve|deny|fail" },
      { spec: w.spec.startsWith("lead:") ? null : w.spec, wait: w.id }));
  }
}

// A skip of a spec the engine is running: ended through the core's own path (hooks.skip), then the mark is cleared.
async function skips(dctx, hooks) {
  const { db, now, emit } = dctx;
  for (const m of db.prepare("SELECT * FROM desk_state WHERE key LIKE 'skip:%' AND value IS NOT NULL ORDER BY updated_at").all()) {
    const id = m.key.slice("skip:".length);
    const s = db.prepare("SELECT * FROM specs WHERE id=?").get(id);
    if (s && s.state !== "done") {
      // the merge can land between the tap and here: the same refusal as at the tap
      if (actions.mergedAlready(db, s)) dctx.atomic(() => reply(dctx, "action", actions.tooLate(id), { action: "skip" }));
      // false: the revert of its red merge waits for the main lock (queue-fixes D10): the mark stays for the next tick
      else if ((await hooks.skip(s, m.value)) === false) continue;
    }
    emit("desk", { step: "skipped", spec: id, rows: [["desk_state", { key: m.key, value: null, updated_at: now() }]] });
  }
}

async function afterDrain(dctx, hooks) {
  await skips(dctx, hooks);
  if (dctx.readPending) await dctx.readPending(dctx, respond); // read.js (the model's reading), wired in context()
  if (dctx.leadStep) await dctx.leadStep(dctx); // lifecycle.js (the on-demand lead's window), wired in context()
  questionCards(dctx); // last: a wait opened above gets its card in the same tick
}

const paused = (db) => actions.paused(db);
// Work the desk still has: the engine's queue loop does not end while this is true (core atEnd). Besides open work, the
// engine lingers LINGER_S after the last desk event and while a Confirm card can still be tapped, so the user's next
// message or tap does not need a new engine start. A wait with no question card yet is work too: an integrate run parks
// its spec after the desk's turn in the tick (queue-fixes D10), and the queue must not end before the card is posted.
const LINGER_S = () => { const v = process.env.TC_DESK_LINGER_S; return v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : 120; };
const busy = (db, t) => !!(db.prepare("SELECT 1 FROM lead_asks WHERE state IN ('queued','starting','running','wrapping') LIMIT 1").get()
  || db.prepare("SELECT 1 FROM desk_reads WHERE state='pending' LIMIT 1").get()
  || db.prepare("SELECT 1 FROM desk_state WHERE key LIKE 'skip:%' AND value IS NOT NULL LIMIT 1").get()
  || db.prepare("SELECT 1 FROM desk_cards WHERE type='confirm' AND used_at IS NULL AND expires_at >= ? LIMIT 1").get(t)
  || db.prepare("SELECT 1 FROM waits w WHERE w.answered_at IS NULL AND NOT EXISTS (SELECT 1 FROM desk_cards c WHERE c.type='question' AND c.wait=w.id) LIMIT 1").get()
  || db.prepare("SELECT 1 FROM events WHERE kind='desk' AND ts >= ? LIMIT 1").get(t - LINGER_S()));
// New desk inbox rows (start --preflight counts them as work).
const pendingRows = (db) => db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE state='new' AND (source IN ('button','lead') OR (source='user' AND kind='message'))").get().n;

function leadForSpec(dctx, spec) { return require("./lead").request(dctx, `[Engine] your turn: ${spec.id}`, spec.id, "lead_turn"); }

// The core's handles: {db, now, emit, atomic, get, all, project, repo, tmuxCtl, env, effects, session, tmuxArgs, routing}
// plus the seams a test passes (model, lead). Task 6 adds readPending (read.js), Task 7 leadStep (lifecycle.js).
function context(o) {
  const dctx = { ...o };
  return dctx;
}

module.exports = { LINGER_S, handle, afterDrain, paused, busy, pendingRows, leadForSpec, context, respond, post, reply, TAP };
```

- [ ] **Step 6: Wire the core** (`engine/lib/engine/core.js`):

```diff
diff --git a/engine/lib/engine/core.js b/engine/lib/engine/core.js
index f33cd34..84c5ffa 100644
--- a/engine/lib/engine/core.js
+++ b/engine/lib/engine/core.js
@@ -38,6 +38,7 @@ const hold = require("./hold");
 const schedule = require("./schedule");
 const specDriven = require("./strategy/spec_driven");
 const improve = require("../improve");
+const desk = require("../desk");
 
 const TICK_S = 5;
 const HEARTBEAT_S = 120; // no status for this long fails the attempt
@@ -53,7 +54,8 @@ const INTEGRATE_GRACE_MS = 50; // how long a later tick waits for an integrate r
 const LOCK_MAX_AGE_S = realIntegrate.TEST_TIMEOUT / 1000 + 600; // a lock older than the test timeout plus 10 minutes is cleared
 
 const INPUTS = ["spec_started", "stale_result", "job_done", "job_failed", "check_result", "architect_decision", "integrated", "signal"];
-const PK = { specs: "id", jobs: "id", steps: "key", timers: "id", waits: "id", retry_policies: "kind", inbox: "id", holds: "hold_id" };
+const PK = { specs: "id", jobs: "id", steps: "key", timers: "id", waits: "id", retry_policies: "kind", inbox: "id", holds: "hold_id",
+  desk_cards: "id", desk_reads: "id", desk_state: "key", lead_asks: "id" };
 const PASS_S = 3600; // an approval's pass is good for one hour from the answer (spec 13)
 const MY_STEPS = ["check", "stale_check", "integrate"];
 const NEVER_PARK = ["metrics_start", "metrics_record", "metrics_ask", "artifact", "awake_off", "registry_report", "commit_report", "metrics_record_parked", "queue_report", "schedule_run", "plist_remove"]; // measurement and notices
@@ -193,8 +195,9 @@ function start(opts) {
   let tickWaiters = [];
   const nextTick = () => new Promise((r) => { if (stopped) r(); else tickWaiters.push(r); });
   const wakeWaiters = () => { for (const r of tickWaiters.splice(0)) r(); };
-  const ictx = (spec) => ({ db, repo, worktree: wtOf(spec), tmuxCtl, tasks: plan(spec).tasks, env: opts.env, now, sleep: nextTick, signal: stopping.signal });
-  const integrateFn = opts.integrate || ((spec) => realIntegrate.run(ictx(spec), spec));
+  const ictx = (spec, signal = stopping.signal) => ({ db, repo, worktree: wtOf(spec), tmuxCtl, tasks: plan(spec).tasks, env: opts.env, now, sleep: nextTick, signal });
+  // `skip` is one run's own signal (a desk skip); the engine's stop ends every run
+  const integrateFn = opts.integrate || ((spec, skip) => realIntegrate.run(ictx(spec, AbortSignal.any([stopping.signal, skip])), spec));
   const revertFn = opts.revert || ((spec) => realIntegrate.revert(ictx(spec), spec));
   const finalizeFn = opts.finalize || ((spec, outcome) => realIntegrate.finalize(ictx(spec), spec, outcome));
 
@@ -203,7 +206,7 @@ function start(opts) {
   const pumped = new Map(); // spec id -> seq of the last input whose commands are all applied
   const plans = new Map();
   const closed = new Set();
-  const integrating = new Map(); // `integrate` step key -> its run in flight {tick, promise, settled, res, err} (memory only)
+  const integrating = new Map(); // `integrate` step key -> its run in flight {spec, ctl, tick, promise, settled, res, err} (memory only)
   const reverting = new Set(); // specs whose revert waits for the main lock (memory only: the next pump says it again)
   let ticks = 0;
   const graceMs = opts.integrateGraceMs === undefined ? INTEGRATE_GRACE_MS : opts.integrateGraceMs;
@@ -214,6 +217,8 @@ function start(opts) {
   let stopped = false;
   let publishedSeq = (db.prepare("SELECT MAX(seq) AS s FROM events").get().s) || 0;
   let staleWritten = null; // the stale.json text this engine wrote last; null: the first tick writes whatever is there
+  // The desk (desk spec): on unless TC_DESK=0 (opts.desk overrides, for tests). Off, its rows are dropped and nothing changes.
+  const deskOn = opts.desk !== undefined ? !!opts.desk : process.env.TC_DESK !== "0";
 
   // ---- rows and events ----
 
@@ -241,6 +246,11 @@ function start(opts) {
     return e ? { ...e, detail: parse(e.detail) || {} } : null;
   };
 
+  // Several emits outside the drain in one transaction (the desk's readings and lead steps); inside the drain, its own.
+  const atomic = (fn) => (inTx ? fn() : tx(db, () => { inTx = true; try { return fn(); } finally { inTx = false; } }));
+  const dctx = deskOn ? desk.context({ db, now, emit, atomic, get, all, project, repo, tmuxCtl, env, effects, session: opts.session,
+    tmuxArgs: opts.tmuxArgs, routing: engineRouting, model: opts.deskModel, lead: opts.deskLead }) : null;
+
   function flush() {
     for (const e of all("SELECT * FROM events WHERE seq>? ORDER BY seq", publishedSeq)) {
       publishedSeq = e.seq;
@@ -773,6 +783,9 @@ function start(opts) {
     if (row.source === "schedule") return schedule.handleRow(db, row, { project, tmuxArgs: opts.tmuxArgs, now: now() });
     if (row.source === "worker") return onWorker(row);
     if (row.source === "timer") return onTimer(row);
+    if (row.source === "button" || row.source === "lead" || (row.source === "user" && row.kind === "message")) {
+      return deskOn ? desk.handle(dctx, row) : { drop: "desk off (TC_DESK=0)" };
+    }
     if (row.source === "user") {
       if (row.kind === "signal") return onSignal(row);
       if (row.kind === "enqueue") return onEnqueue(row);
@@ -1115,8 +1128,8 @@ function start(opts) {
     } else if (st.kind === "integrate") {
       let run = integrating.get(st.key);
       if (!run) {
-        run = { settled: false, tick: ticks };
-        run.promise = (async () => integrateFn(spec))().then((res) => { run.res = res || {}; }, (err) => { run.err = err; }).then(() => { run.settled = true; });
+        run = { spec: spec.id, ctl: new AbortController(), settled: false, tick: ticks };
+        run.promise = (async () => integrateFn(spec, run.ctl.signal))().then((res) => { run.res = res || {}; }, (err) => { run.err = err; }).then(() => { run.settled = true; });
         integrating.set(st.key, run);
       }
       // The result is emitted by a later tick than the one that started the run, however fast the run was: the tick that
@@ -1142,6 +1155,21 @@ function start(opts) {
     return true;
   }
 
+  // A desk `skip` of a spec the engine runs (desk spec §3). An integrate in flight (queue-fixes D10) is ended first: its
+  // signal aborts, so its suite is killed and nothing merges after the skip, and its row ends as failed. Then the spec
+  // ends through apply's own path, which says false while a revert waits for the main lock: the desk asks again.
+  async function skipSpec(spec, outcome) {
+    for (const [key, run] of [...integrating]) {
+      if (run.spec !== spec.id) continue;
+      integrating.delete(key);
+      run.ctl.abort();
+      wakeWaiters(); // a run waiting for a lock re-checks now, and ends
+      await run.promise;
+      emit("integrate_aborted", { spec: spec.id, rows: [["steps", { ...get("steps", key), state: "failed", updated_at: now() }]], text: outcome });
+    }
+    return apply(get("specs", spec.id), done(outcome), { by: "desk" });
+  }
+
   async function advance() {
     for (let moved = true; moved;) {
       moved = await pumpAll();
@@ -1273,6 +1301,7 @@ function start(opts) {
   async function dispatch() {
     // concurrency 1 for the spec that holds the turn; a parked spec's worker still at its prompt does not block the next spec (A3)
     if (db.prepare("SELECT 1 FROM jobs j JOIN specs s ON s.id=j.spec WHERE j.state='running' AND s.state!='awaiting_you' LIMIT 1").get()) return;
+    if (deskOn && desk.paused(db)) return; // desk `pause`: a running job finishes, no new one starts
     const job = db.prepare(`SELECT j.* FROM jobs j JOIN specs s ON s.id=j.spec WHERE j.state='pending' AND s.state NOT IN ('queued','done','awaiting_you') AND ${NOT_LEAD.replace("runner", "s.runner")} ORDER BY j.rowid LIMIT 1`).get();
     if (!job) return;
     if (!usagePaused()) { // the status-line tap reads 100%: pause before spending a start
@@ -1436,12 +1465,14 @@ function start(opts) {
       }
     }
     emit("lead_turn", { spec: spec.id, rows: [["specs", { ...spec, state: "running", updated_at: now() }]], text: spec.id });
+    if (deskOn) desk.leadForSpec(dctx, get("specs", spec.id)); // the desk starts an on-demand lead for it (desk spec §4)
   }
 
   // The turn: at most one spec is past `queued` and not parked or done. When none is, an answered parked spec gets it
   // first (oldest answer first), then the next queued spec by position.
   function startQueued() {
     if (holder()) return;
+    if (deskOn && desk.paused(db)) return; // desk `pause`: no spec starts and no held answer is applied
     const held = heldSpecs()[0];
     if (held) {
       if (ENDED_AT_PROMPT.includes(held.wait.answer)) {
@@ -1476,7 +1507,7 @@ function start(opts) {
   // Nothing is runnable: no spec is at work (an open lead turn is; so is a spec that integrates without the turn), none
   // is queued, no parked spec has an answer waiting, no revert waits for its lock and the inbox is empty.
   const atEnd = () => !reverting.size && !active().length && !db.prepare("SELECT 1 FROM specs WHERE state='queued' LIMIT 1").get() && !heldSpecs().length
-    && !db.prepare("SELECT 1 FROM inbox WHERE state='new' LIMIT 1").get();
+    && !db.prepare("SELECT 1 FROM inbox WHERE state='new' LIMIT 1").get() && !(deskOn && desk.busy(db, now()));
   const queueOpen = () => {
     const fin = db.prepare("SELECT MAX(seq) AS s FROM events WHERE kind='queue_finished'").get().s || 0;
     return !!db.prepare("SELECT 1 FROM events WHERE kind='spec_added' AND seq>? AND json_extract(detail, '$.queued')=1 LIMIT 1").get(fin);
@@ -1601,6 +1632,10 @@ function start(opts) {
         pollBackend();
         await pumpAll(); // the commands of an input decided last tick come before the next row
         await drainAll();
+        if (deskOn) {
+          await desk.afterDrain(dctx, { skip: skipSpec });
+          for (const f of effects.splice(0)) await f();
+        }
         staleWaits();
         endHeldWithReport();
         await advance();
```

- [ ] **Step 7: Pin the three queue test files to today's path.** Their lead-run specs are the resident lead's (the plan author's full run without this step: 5 failures in them, e.g. `a gate stub that exits 0 leads to lead_turn …`, and the kill-point run in `engine_queue_parking` hung):

```diff
diff --git a/engine/test/engine_queue.test.js b/engine/test/engine_queue.test.js
index 0735b21..1a0566d 100644
--- a/engine/test/engine_queue.test.js
+++ b/engine/test/engine_queue.test.js
@@ -1,4 +1,6 @@
 "use strict";
+// Today's path (TC_DESK=0): a lead turn here is the resident lead's; the desk's on-demand lead is desk_lead.test.js.
+process.env.TC_DESK = "0";
 // The queue runner (spec section 6): engine enqueue, start and done, gates, and the lead-lines file.
 // Child-process scenarios run the real CLI on the fake backend, a scratch git repo and a temp TC_ENGINE_DIR; the
 // in-process ones drive core + queue.step with an injected clock. Nothing here opens ~/.local/state/agent-board.
```

Apply the same hunk to `engine/test/engine_queue_parking.test.js`, and add its two added lines after `"use strict";` in `engine/test/engine_resume.test.js` (with the desk on, `a signal written before the kill and one written after the resume are each applied once` fails after 120 s of linger).

- [ ] **Step 8: Run** the Verify command → all pass. Run the mutations named in the acceptance criteria once each and restore.

- [ ] **Step 9: Commit** the eight paths (`feat(engine): the desk drains messages and taps, confirms changes, posts question cards`), with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/desk/actions.js", "engine/lib/desk/lead.js", "engine/lib/desk/index.js", "engine/test/desk_core.test.js", "engine/lib/engine/core.js", "engine/test/engine_queue.test.js", "engine/test/engine_queue_parking.test.js", "engine/test/engine_resume.test.js"], "verifyCommand": "cd engine && node --test test/desk_core.test.js test/desk_cards.test.js test/desk_match.test.js test/desk_pass.test.js test/engine_queue.test.js test/engine_queue_parking.test.js test/engine_resume.test.js", "acceptanceCriteria": ["`status` posts a reply card with the specs, the running job and the next spec; the event steps are `message`, `action`", "`skip <spec>` posts `Confirm: skip <slug>: it ends failed \u2014 skipped by the user; its branch is kept`; nothing changes before the tap; the tap ends the spec with that outcome; a second tap replies `expired; ask again`", "a confirm whose spec moved since it was posted replies `state changed; ask again` and runs nothing (mutation: drop the stateKey comparison \u2192 the test fails)", "a confirm tapped after 600 s replies `expired; ask again`", "with `paused` set no queued spec starts (mutation: drop the startQueued check \u2192 the test fails); `resume` after its tap lets a lead-run spec take its turn, and that turn queues an on-demand lead ask", "an open wait gets exactly one question card; a tap on an option inserts a `signal` row with note `from Discord`; a second tap on the card replies `state changed; ask again`", "an approval hold's card has no buttons; `answer <spec> approve` on it replies `not from Discord; use the terminal` and writes no signal; an allowlist message gets the same reply", "`lead <ask>` after its tap queues a `lead_asks` row, replies `starting an on-demand lead: <ask>`, a second one `queued behind: <first ask>`, and `finish()` returns false", "with the desk off (`desk: false`, i.e. TC_DESK=0) a message row is dropped with reason `desk off (TC_DESK=0)` and no card is written (mutation: route to desk.handle regardless \u2192 the test fails)", "`rebuild.check` reports no differences after a desk session", "`engine_queue.test.js`, `engine_queue_parking.test.js` and `engine_resume.test.js` set `process.env.TC_DESK = \"0\"` at their top and pass (60 tests): with the desk on, their lead turns would queue on-demand lead asks and keep the queue loop alive, and the linger after a question card makes a resume test time out", "a skip of a spec whose integrate runs aborts the run first: the real project suite is killed, no lock stays, no `integrated` event follows, the `integrate` row ends `failed` (mutations: drop `run.ctl.abort()`, or pass the run no skip signal \u2192 a test fails)", "once the merge is on the target a skip replies `<spec> has merged already; it finishes on its own`, at the tap and again in `skips()` (mutations: drop either check \u2192 its test fails)", "a skip whose revert waits for the main lock keeps its mark until a later tick ends the spec (mutation: drop the `=== false` continue \u2192 the test fails)", "`finish()` is false while an open wait has no question card (mutation: drop that term from `desk.busy` \u2192 the test fails)"], "modelTier": "standard"}
```

### Task 5: The model's reading

**Goal:** A message no command matched is read by one `claude -p` call on the mechanical tier's model (fresh context, prompt at most 16000 characters, at most 1000 output tokens); a valid reply is answered or confirmed, an invalid one is retried once and then becomes a `lead <the message>` confirm, a failed call replies `couldn't read that; try a command or \`lead <ask>\``.

**Files:**
- Create: `engine/lib/desk/read.js`
- Modify: `engine/lib/desk/index.js`
- Test: `engine/test/desk_read.test.js` (create)

**Acceptance Criteria:**
- [ ] a `say` reply is posted as the model wrote it, after one call; the prompt ends `Message:\n<text>` and holds the spec ids; the `reading` event records `tokens: [{input, output}]`
- [ ] a change the model names (`skip`) gets a Confirm card, and the spec is unchanged
- [ ] two invalid replies (not JSON, then an unknown action) make two calls and a `Confirm: start an on-demand lead: <message>` card (mutation: one call only → the test fails)
- [ ] a failed call (`output tokens over limit`) makes one call and posts the couldn't-read reply
- [ ] `realModel` runs `<bin> -p --model haiku --effort low --restricted --tools  --permission-mode dontAsk --strict-mcp-config --disable-slash-commands --no-session-persistence --output-format json` with the prompt on stdin and refuses `output_tokens` over 1000
- [ ] no test calls the real `claude`: every core in `desk_*.test.js` passes `deskModel`

**Verify:** `cd engine && node --test test/desk_read.test.js test/desk_core.test.js`

**Steps:**

The argv is the one `board/improve_pick.py:59-61` runs in production for its ranking call (no tools, no MCP, no skills, no session left behind); the env scrub is `board/dream.py` `SCRUB`. `TC_DESK_CLAUDE` names another binary (tests use a stub script). The model call runs outside any transaction; its result, event and card are one `dctx.atomic` transaction, so a crash mid-call leaves the reading `pending` and the next tick reads it again.

- [ ] **Step 1: Write the failing test** `engine/test/desk_read.test.js`:

```js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const core = require("../lib/engine/core");
const dbm = require("../lib/engine/db");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const read = require("../lib/desk/read");

const A = "docs/superpowers/specs/2026-01-01-alpha-design.md";

// replies: the texts the fake model returns, in order ({error} for a failed call). calls: the prompts it got.
function mk(replies) {
  const env = tmpEnv();
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "edread-"));
  const clock = { t: 1000 };
  const calls = [];
  const model = { call(input) { calls.push(input); const r = replies.shift(); return typeof r === "string" ? { text: r, tokens: { input: 900, output: 40 } } : r; } };
  const eng = core.start({ project: "demo", repo, backend: fake.createBackend({ now: () => clock.t }), now: () => clock.t, tmuxCtl: "/bin/true",
    tickMs: 0, sleep: async () => {}, notify: () => {}, desk: true, deskModel: model, deskLead: { occupied: () => ({ busy: true }) } });
  const db = eng.db;
  dbm.tx(db, () => { const row = { key: "paused", value: "1", updated_at: 0 }; dbm.put(db, "desk_state", row); dbm.event(db, { kind: "test_seed", rows: [{ table: "desk_state", row }] }); });
  const spec = { id: A, position: 0, runner: "lead", state: "queued", integration: "keep", push: 0, created_at: 1, updated_at: 1 };
  dbm.tx(db, () => { dbm.put(db, "specs", spec); dbm.event(db, { kind: "test_seed", rows: [{ table: "specs", row: spec }] }); });
  const say = (text) => inbox.insert(db, { source: "user", source_id: "123456", kind: "message", payload: { text, message_id: "777", author_id: "1" } }, clock.t);
  const cards = () => fs.readFileSync(paths.feedPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.kind === "card").map((l) => l.card);
  const reading = () => JSON.parse(db.prepare("SELECT detail FROM events WHERE kind='desk' AND json_extract(detail,'$.step')='reading'").get().detail);
  return { eng, db, say, cards, calls, reading, done() { eng.stop(); env.restore(); fs.rmSync(repo, { recursive: true, force: true }); } };
}

test("a free-form question is read once and answered with the model's reply; the event records the tokens", async () => {
  const h = mk([JSON.stringify({ action: "say", args: { specs: [A] }, reply: "alpha is queued; nothing runs" })]);
  try {
    h.say("anything running?");
    await h.eng.tick();
    assert.equal(h.calls.length, 1);
    assert.ok(h.calls[0].length <= read.PROMPT_MAX);
    assert.match(h.calls[0], /Message:\nanything running\?$/);
    assert.match(h.calls[0], /"id":"docs\/superpowers\/specs\/2026-01-01-alpha-design\.md"/);
    assert.equal(h.cards().at(-1).text, "alpha is queued; nothing runs");
    assert.deepEqual(h.reading().tokens, [{ input: 900, output: 40 }]);
    assert.equal(h.db.prepare("SELECT state FROM desk_reads").get().state, "done");
  } finally { h.done(); }
});

test("a change the model names gets a Confirm card, not a run", async () => {
  const h = mk(["```json\n" + JSON.stringify({ action: "skip", args: { spec: "alpha" }, reply: "" }) + "\n```"]);
  try {
    h.say("drop the alpha one please");
    await h.eng.tick();
    assert.equal(h.cards().at(-1).type, "confirm");
    assert.equal(h.db.prepare("SELECT state FROM specs WHERE id=?").get(A).state, "queued");
  } finally { h.done(); }
});

// mutation: make the loop call the model once -> the second reply is never asked for and this test fails
test("an invalid reply is retried once; two invalid replies become lead <the message>", async () => {
  const h = mk(["not json", JSON.stringify({ action: "rm", args: {}, reply: "" })]);
  try {
    h.say("design me a policy engine");
    await h.eng.tick();
    assert.equal(h.calls.length, 2);
    const c = h.cards().at(-1);
    assert.equal(c.type, "confirm");
    assert.equal(c.text, "Confirm: start an on-demand lead: design me a policy engine");
  } finally { h.done(); }
});

test("a failed model call replies couldn't read that and is not retried", async () => {
  const h = mk([{ error: "output tokens over limit" }]);
  try {
    h.say("hmm?");
    await h.eng.tick();
    assert.equal(h.calls.length, 1);
    assert.equal(h.cards().at(-1).text, read.COULD_NOT);
    assert.equal(h.reading().error, "output tokens over limit");
  } finally { h.done(); }
});

test("the real call runs claude -p with no tools and reads its JSON result; too many output tokens is an error", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edcl-"));
  try {
    const bin = path.join(dir, "claude");
    fs.writeFileSync(bin, `#!/bin/sh\necho "$@" > "${dir}/argv"\ncat > "${dir}/in"\ncat "${dir}/reply"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(dir, "reply"), JSON.stringify({ is_error: false, result: '{"action":"status","args":{},"reply":""}', usage: { input_tokens: 10, output_tokens: 7 } }));
    const m = read.realModel({ model: "haiku", bin });
    assert.deepEqual(m.call("PROMPT"), { text: '{"action":"status","args":{},"reply":""}', tokens: { input: 10, output: 7 } });
    assert.equal(fs.readFileSync(path.join(dir, "in"), "utf8"), "PROMPT");
    assert.match(fs.readFileSync(path.join(dir, "argv"), "utf8"), /^-p --model haiku --effort low --restricted --tools {2}--permission-mode dontAsk --strict-mcp-config --disable-slash-commands --no-session-persistence --output-format json$/m);
    fs.writeFileSync(path.join(dir, "reply"), JSON.stringify({ is_error: false, result: "x", usage: { output_tokens: 1001 } }));
    assert.deepEqual(m.call("P"), { error: "output tokens over limit" });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
```

- [ ] **Step 2: Run it** → FAIL, `Cannot find module '../lib/desk/read'`.

- [ ] **Step 3: Create `engine/lib/desk/read.js`:**

```js
"use strict";
// The desk's second step (desk spec §2 step 2): one short model call with a fresh context reads a message no command
// matched. The mechanical tier's model (docs/superpowers/model-routing.json), a prompt of at most 4K tokens (the message,
// the action schema and a compact state summary), at most 1K output tokens. The reply must be JSON {action, args, reply}
// and pass schema.validate; an invalid reply is retried once and a second failure becomes `lead <the message>`.
const cp = require("node:child_process");
const { ACTIONS, validate } = require("./schema");

const PROMPT_MAX = 16000; // characters, about 4K tokens
const OUTPUT_MAX = 1000; // tokens
const TIMEOUT_MS = 90000;
const COULD_NOT = "couldn't read that; try a command or `lead <ask>`";
// the same scrub as board/dream.py SCRUB: the call must not attach to the engine's own Claude session or tmux pane
const SCRUB = ["CLAUDECODE", "CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_SSE_PORT", "CLAUDE_CODE_MESSAGING_SOCKET", "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_CODE_CHILD_SESSION", "TMUX", "TMUX_PANE"];

const ARGS_DOC = {
  status: "{}", queue: "{}", events: '{"spec": "<id>"}', why: '{"spec": "<id>"}', say: '{"specs": ["<ids your reply used>"]}',
  answer: '{"spec": "<id>", "option": "<one of its options>"}', pause: "{}", resume: "{}", skip: '{"spec": "<id>"}',
  reorder: '{"spec": "<id>", "position": <1-based integer>}', enqueue: '{"spec": "docs/superpowers/specs/<file>.md"}',
  idea: '{"text": "<the idea>"}', lead: '{"ask": "<the request, in the user\'s words>"}',
};

// The compact state the model may answer from: specs, open questions, pause, the on-demand lead. At most ~10K characters.
function summary(db) {
  const cut = (s, n) => String(s === null || s === undefined ? "" : s).slice(0, n);
  const s = {
    paused: (db.prepare("SELECT value FROM desk_state WHERE key='paused'").get() || {}).value === "1",
    specs: db.prepare("SELECT id, state, outcome, runner FROM specs ORDER BY position, created_at LIMIT 40").all().map((r) => ({ id: r.id, state: r.state, outcome: cut(r.outcome, 120), runner: r.runner })),
    waiting: db.prepare("SELECT spec, question, options FROM waits WHERE answered_at IS NULL ORDER BY asked_at LIMIT 10").all().map((w) => ({ spec: w.spec, question: cut(w.question, 300), options: w.options })),
    lead: (db.prepare("SELECT ask, state FROM lead_asks WHERE state IN ('queued','starting','running','wrapping') ORDER BY created_at LIMIT 1").get()) || null,
  };
  const text = JSON.stringify(s);
  return text.length > 10000 ? text.slice(0, 10000) : text;
}

function prompt(message, state) {
  const acts = Object.keys(ACTIONS).map((a) => `- ${a} ${ARGS_DOC[a]}`).join("\n");
  const p = [
    "You read one Discord message for a build engine's front desk. Answer with ONE JSON object and nothing else:",
    '{"action": "<name>", "args": {...}, "reply": "<a short answer for the user, at most 600 characters>"}',
    "Actions and their args:", acts,
    "Use say for a question about the state below, answered from that state only; list in specs the spec ids you used.",
    "Use lead for anything that needs judgment: design, planning, writing or changing a spec, debugging, a decision.",
    "Copy spec ids exactly from the state. Never name an action that is not listed.",
    "State:", state, "Message:", String(message).slice(0, 2000),
  ].join("\n");
  return p.slice(0, PROMPT_MAX);
}

// The model's text -> an object, or null. A ```json fence around it is allowed.
function parseReply(text) {
  const t = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { const o = JSON.parse(t); return o && typeof o === "object" ? o : null; } catch (_) { return null; }
}

// The real call: claude -p as board/improve_pick.py runs it (no tools, no MCP, no session left behind, JSON output).
// -> {text, tokens: {input, output}} | {error}
function realModel({ model, spawn = cp.spawnSync, bin = process.env.TC_DESK_CLAUDE || "claude" }) {
  return {
    call(input) {
      const argv = ["-p", "--model", model, "--effort", "low", "--restricted", "--tools", "", "--permission-mode", "dontAsk",
        "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence", "--output-format", "json"];
      const env = { ...process.env };
      for (const k of SCRUB) delete env[k];
      const r = spawn(bin, argv, { input, env, encoding: "utf8", timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 });
      if (r.error) return { error: `model error: ${String(r.error.code || r.error.message).slice(0, 80)}` };
      if (r.status !== 0) return { error: `model exit ${r.status}` };
      let res = null;
      for (const cand of [r.stdout, ...String(r.stdout || "").trim().split("\n").reverse()]) {
        try { res = JSON.parse(cand); break; } catch (_) { /* next */ }
      }
      if (!res || res.is_error !== false || typeof res.result !== "string") return { error: "model error" };
      const u = res.usage && typeof res.usage === "object" ? res.usage : {};
      const out = Number.isInteger(u.output_tokens) ? u.output_tokens : null;
      if (out === null || out > OUTPUT_MAX) return { error: "output tokens over limit" };
      return { text: res.result, tokens: { input: Number(u.input_tokens) || 0, output: out } };
    },
  };
}

// After the drain: each pending reading, oldest first. The model call runs outside any transaction; its result, its
// `desk` event (with the tokens) and the card it leads to are one transaction. respond is index.js's.
async function pending(dctx, respond) {
  const { db, now, emit } = dctx;
  const ids = db.prepare("SELECT id FROM specs").all().map((r) => r.id);
  const options = (spec) => { const w = db.prepare("SELECT options FROM waits WHERE spec=? AND answered_at IS NULL ORDER BY asked_at DESC LIMIT 1").get(spec); return w ? String(w.options).split("|") : null; };
  for (const r of db.prepare("SELECT * FROM desk_reads WHERE state='pending' ORDER BY id").all()) {
    const input = prompt(r.text, summary(db));
    const tokens = [];
    let ok = null;
    let err = null;
    for (let n = 0; n < 2 && !ok; n++) {
      const c = dctx.model.call(input);
      if (c.error) { err = c.error; break; }
      tokens.push(c.tokens);
      const v = validate(parseReply(c.text), { specs: ids, options });
      if (v.error) err = `schema: ${v.error}`; else ok = v;
    }
    dctx.atomic(() => {
      const cur = db.prepare("SELECT * FROM desk_reads WHERE id=?").get(r.id);
      if (!cur || cur.state !== "pending") return;
      const result = ok ? { action: ok.action, args: ok.args } : { error: err };
      emit("desk", { step: "reading", row: r.id, action: ok ? ok.action : null, args: ok ? ok.args : null, error: ok ? null : err, tokens,
        rows: [["desk_reads", { ...cur, state: "done", tries: tokens.length, result: JSON.stringify(result), updated_at: now() }]] });
      if (ok) respond(dctx, ok, r.id, ok.reply);
      else if (String(err).startsWith("schema:")) respond(dctx, { action: "lead", args: { ask: r.text.slice(0, 2000) } }, r.id); // two bad replies: judgment
      else require("./index").reply(dctx, "reading", COULD_NOT, { row: r.id });
    });
  }
}

// Called by index.context: the default model is the real one, on the mechanical tier's model.
function wire(dctx) {
  if (!dctx.model) dctx.model = realModel({ model: (dctx.routing && dctx.routing.mechanical) || "haiku" });
  dctx.readPending = pending;
}

module.exports = { summary, prompt, parseReply, realModel, pending, wire, COULD_NOT, PROMPT_MAX, OUTPUT_MAX, SCRUB };
```

- [ ] **Step 4: Wire it in `engine/lib/desk/index.js` `context()`:**

```js
function context(o) {
  const dctx = { ...o };
  require("./read").wire(dctx);
  return dctx;
}
```

- [ ] **Step 5: Run** the Verify command → all pass; the mutation (`n < 2` → `n < 1`) makes the retry test fail; restore.

- [ ] **Step 6: Commit** `engine/lib/desk/read.js engine/lib/desk/index.js engine/test/desk_read.test.js` (`feat(engine): the desk reads free text with one mechanical-tier model call`), with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/desk/read.js", "engine/test/desk_read.test.js", "engine/lib/desk/index.js"], "verifyCommand": "cd engine && node --test test/desk_read.test.js test/desk_core.test.js", "acceptanceCriteria": ["a `say` reply is posted as the model wrote it, after one call; the prompt ends `Message:\\n<text>` and holds the spec ids; the `reading` event records `tokens: [{input, output}]`", "a change the model names (`skip`) gets a Confirm card, and the spec is unchanged", "two invalid replies (not JSON, then an unknown action) make two calls and a `Confirm: start an on-demand lead: <message>` card (mutation: one call only \u2192 the test fails)", "a failed call (`output tokens over limit`) makes one call and posts the couldn't-read reply", "`realModel` runs `<bin> -p --model haiku --effort low --restricted --tools  --permission-mode dontAsk --strict-mcp-config --disable-slash-commands --no-session-persistence --output-format json` with the prompt on stdin and refuses `output_tokens` over 1000", "no test calls the real `claude`: every core in `desk_*.test.js` passes `deskModel`"], "modelTier": "standard"}
```

### Task 6: The on-demand lead's window

**Goal:** One on-demand lead per project in window `claude` of the project session: started with a brief, watched through its agent-status record, asked for a handoff note after its ask is done and it idled 10 minutes at its prompt, then closed; one that does not come up within 2 minutes or whose window goes parks its ask as awaiting you (`retry|drop`).

**Files:**
- Create: `engine/lib/desk/lifecycle.js`
- Create: `engine/lib/desk/lead_tmux.js`
- Modify: `engine/lib/desk/index.js`
- Test: `engine/test/desk_lead.test.js` (create)

**Acceptance Criteria:**
- [ ] `lead <ask>` starts one lead whose brief holds the ask, `Never call AskUserQuestion` and the engine's spec list; a `lead started` card is posted
- [ ] the lead's `ask` row becomes a question card `on-demand lead: <question>` with its recommendation; the tap reaches the lead as the lead line `[Desk] answer: <option>`
- [ ] ready for 599 s it keeps running; at 601 s it is `wrapping` and gets `[Desk] wrap up: … tmux-ctl engine note --file <…>/note-L1.md …`; its note is stored; the window is closed (`created` → kill-window, `typed` → `/exit`) and a `done` card posted
- [ ] a second ask waits (`queued behind: …`) and starts after the first ends, with the first one's note in its brief
- [ ] once the lead is closed and nothing is queued, `finish()` is true after the 120 s linger (the engine exits); before the linger ends it is false
- [ ] a lead with no status record 121 s after start parks with `failed: no session within 2 min`, buttons `retry`, `drop`; retry starts it again (mutation: drop the START_S check → the test fails)
- [ ] a window `claude` running anything but a shell keeps the ask queued and nothing is started
- [ ] the real seam passes `TC_DISCORD=0 TC_DESK_LEAD=<id> TC_PROJECT=<project>` and the engine's own `TC_ENGINE_DIR`/`TC_STATE` to the lead (Task 10's e2e checks the leak)

**Verify:** `cd engine && node --test test/desk_lead.test.js test/desk_core.test.js test/desk_read.test.js`

**Steps:**

Probe (tmux 3.8, run by the plan author on a `-f /dev/null` scratch server): `new-window -d -t '=p:' -n claude -e TC_DISCORD=0 -e TC_DESK_LEAD=L1 '<cmd>'` gives the command both variables (`0 L1`), and `list-panes -F '#{pane_current_command}'` shows the foreground command (`sleep`); a claude pane shows its version string, a shell `zsh`. `TC_DESK_LEAD_CMD` replaces `bin/claude-orchestrator` (the e2e's stand-in). `TC_DESK_IDLE_S` and `TC_DESK_NOTE_S` (defaults 600) shorten the waits for the e2e. With no `tmuxArgs` the seam keeps `$TMUX`: inside the engine's window that is the project's server.

- [ ] **Step 1: Write the failing test** `engine/test/desk_lead.test.js`:

```js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const core = require("../lib/engine/core");
const dbm = require("../lib/engine/db");
const fake = require("../lib/engine/backend/fake");
const inbox = require("../lib/engine/inbox");
const paths = require("../lib/engine/paths");
const lead = require("../lib/engine/lead");
const rebuild = require("../lib/engine/rebuild");

// The window seam: what the lifecycle asked for, and the pane's status the test sets.
function fakeLead() {
  const f = { calls: [], busy: false, panes: new Set(), rec: null, failStart: null };
  f.occupied = () => ({ busy: f.busy });
  f.start = ({ id, brief }) => { if (f.failStart) throw new Error(f.failStart); f.calls.push(["start", id, brief]); f.panes.add("%9"); return { window: "claude", pane: "%9", how: "created" }; };
  f.alive = (p) => f.panes.has(p);
  f.status = () => f.rec;
  f.close = (h) => { f.calls.push(["close", h.pane, h.how]); f.panes.delete(h.pane); };
  return f;
}

function mk() {
  const env = tmpEnv();
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "edlead-"));
  const clock = { t: 1000 };
  const seam = fakeLead();
  const eng = core.start({ project: "demo", repo, backend: fake.createBackend({ now: () => clock.t }), now: () => clock.t, tmuxCtl: "/bin/true",
    tickMs: 0, sleep: async () => {}, notify: () => {}, desk: true, deskModel: { call: () => ({ error: "none" }) }, deskLead: seam });
  const db = eng.db;
  lead.begin("demo", db);
  let n = 0;
  const row = (source, kind, payload) => inbox.insert(db, { source, source_id: String(700000 + ++n), kind, payload }, clock.t);
  const ask = () => db.prepare("SELECT * FROM lead_asks ORDER BY created_at DESC LIMIT 1").get();
  const cards = () => { try { return fs.readFileSync(paths.feedPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.kind === "card").map((l) => l.card); } catch (_) { return []; } };
  const leadLines = () => { lead.publish("demo", db); try { return fs.readFileSync(lead.leadPath("demo"), "utf8").trim().split("\n").map((l) => JSON.parse(l).text); } catch (_) { return []; } };
  const request = async (text) => { // a typed `lead <ask>` and its Confirm tap
    row("user", "message", { text, message_id: "1", author_id: "1" });
    await eng.tick();
    row("button", "tap", { custom_id: cards().at(-1).buttons[0].custom_id, message_id: "m", author_id: "1" });
    await eng.tick();
  };
  return { env, eng, db, clock, seam, row, ask, cards, leadLines, request, done() { eng.stop(); env.restore(); fs.rmSync(repo, { recursive: true, force: true }); } };
}

test("lead <ask>: one lead starts with a brief; its question is a card; the tap reaches it as [Desk] answer; idle, it is asked for a note and closed", async () => {
  const h = mk();
  try {
    await h.request("lead write the policies spec");
    assert.equal(h.seam.calls[0][0], "start");
    const brief = fs.readFileSync(h.seam.calls[0][2], "utf8");
    assert.match(brief, /## The ask\n\nwrite the policies spec/);
    assert.match(brief, /Never call AskUserQuestion/);
    assert.equal(h.ask().state, "starting");
    assert.equal(h.cards().at(-1).text, "on-demand lead started: write the policies spec");
    h.seam.rec = { state: "busy", since: h.clock.t };
    await h.eng.tick();
    assert.equal(h.ask().state, "running");
    h.row("lead", "ask", { question: "one spec or two?", options: ["one", "two"], recommend: "two", why: "D is separate" });
    await h.eng.tick();
    const q = h.cards().find((c) => c.type === "question");
    assert.match(q.text, /^on-demand lead: one spec or two\?\nI recommend: two \(low\): D is separate$/);
    h.row("button", "tap", { custom_id: q.buttons[1].custom_id, message_id: "m", author_id: "1" });
    await h.eng.tick();
    assert.ok(h.leadLines().includes("[Desk] answer: two"));
    h.seam.rec = { state: "ready", since: h.clock.t };
    h.clock.t += 599;
    await h.eng.tick();
    assert.equal(h.ask().state, "running"); // idle 599 s: not yet
    h.clock.t += 2;
    await h.eng.tick();
    assert.equal(h.ask().state, "wrapping");
    assert.match(h.leadLines().at(-1), /^\[Desk\] wrap up: .*tmux-ctl engine note --file \S+note-L1\.md/);
    h.row("lead", "note", { text: "the policies spec is drafted", file: "/x" });
    await h.eng.tick();
    await h.eng.tick();
    assert.deepEqual(h.seam.calls.at(-1), ["close", "%9", "created"]);
    assert.equal(h.ask().state, "done");
    assert.equal(h.ask().note, "the policies spec is drafted");
    assert.equal(h.cards().at(-1).text, "on-demand lead done: write the policies spec");
    assert.equal(await h.eng.finish(), false); // the engine lingers after desk activity
    h.clock.t += 121;
    assert.equal(await h.eng.finish(), true); // nothing left: the queue loop may end
  } finally { h.done(); }
});

test("a second ask waits behind the first; the next brief carries the last handoff note", async () => {
  const h = mk();
  try {
    await h.request("lead first");
    await h.request("lead second");
    assert.equal(h.cards().filter((c) => c.type === "reply").at(-1).text, "queued behind: first");
    assert.equal(h.seam.calls.filter((c) => c[0] === "start").length, 1);
    h.seam.rec = { state: "ready", since: 0 };
    await h.eng.tick(); // running
    await h.eng.tick(); // idle: wrapping
    h.row("lead", "note", { text: "NOTE-OF-FIRST" });
    await h.eng.tick(); await h.eng.tick(); await h.eng.tick();
    const starts = h.seam.calls.filter((c) => c[0] === "start");
    assert.equal(starts.length, 2);
    assert.match(fs.readFileSync(starts[1][2], "utf8"), /NOTE-OF-FIRST/);
  } finally { h.done(); }
});

// mutation: drop the START_S check -> the ask stays starting and this test fails
test("a lead that never comes up parks its ask as awaiting you; retry starts it again", async () => {
  const h = mk();
  try {
    await h.request("lead flaky");
    h.clock.t += 121;
    await h.eng.tick();
    assert.equal(h.ask().state, "failed");
    const q = h.cards().find((c) => c.type === "question");
    assert.match(q.text, /failed: no session within 2 min/);
    assert.deepEqual(q.buttons.map((b) => b.label), ["retry", "drop"]);
    h.seam.panes.clear();
    h.row("button", "tap", { custom_id: q.buttons[0].custom_id, message_id: "m", author_id: "1" });
    await h.eng.tick();
    assert.equal(h.seam.calls.filter((c) => c[0] === "start").length, 2);
  } finally { h.done(); }
});

test("an occupied window claude keeps the ask queued; a lead-run spec's turn asks for a lead", async () => {
  const h = mk();
  try {
    h.seam.busy = true;
    await h.request("lead later");
    await h.eng.tick();
    assert.equal(h.ask().state, "queued");
    assert.equal(h.seam.calls.length, 0);
    assert.equal(rebuild.check("demo").rc, 0);
  } finally { h.done(); }
});
```

- [ ] **Step 2: Run it** → FAIL: the ask stays `queued` (no `leadStep` is wired).

- [ ] **Step 3: Create `engine/lib/desk/lifecycle.js`:**

```js
"use strict";
// The on-demand lead's window (desk spec §4): start one lead per project in the session's window `claude`, watch it,
// ask it for a handoff note when its ask is done and it has idled IDLE_S at its prompt, then close the window. A lead
// that does not come up within START_S, or whose window goes, parks its ask as awaiting you (retry|drop).
// The window itself is the seam dctx.lead (lead_tmux.js; a fake in tests): occupied(), start({id, brief}) -> {window,
// pane, how}, status(pane) -> {state, since} | null, alive(pane), close({pane, how}).
const fs = require("node:fs");
const path = require("node:path");
const paths = require("../engine/paths");
const cards = require("./cards");

const START_S = 120;
const IDLE_S = () => Number(process.env.TC_DESK_IDLE_S) || 600;
const NOTE_S = () => Number(process.env.TC_DESK_NOTE_S) || 600;
const WRAP = (file) => `[Desk] wrap up: your ask is done. Write a handoff note for the next on-demand lead (at most 3K tokens) to ${file}, run tmux-ctl engine note --file ${file}, then stop.`;

const briefDir = (project) => path.join(paths.engineDir(), "desk", project);

function brief(dctx, ask) {
  const { db, project } = dctx;
  const prev = db.prepare("SELECT * FROM lead_asks WHERE state='done' AND note IS NOT NULL ORDER BY ended_at DESC LIMIT 1").get();
  const specs = db.prepare("SELECT id, state FROM specs ORDER BY position, created_at").all();
  return [
    `# On-demand lead brief (${ask.id})`, "",
    "You are an on-demand lead started by the engine's desk. The user is remote: they talk to you only through the engine.",
    "There is no Discord plugin in this session and nobody at this window. Never call AskUserQuestion.", "",
    "## The ask", "", ask.ask, "",
    ask.spec ? `This is the lead turn of ${ask.spec}: run it as a lead runs a lead-run spec, and finish with tmux-ctl engine done ${ask.spec} --outcome "<outcome>".` : "",
    ask.reading ? `The desk's reading: ${ask.reading}` : "", "",
    "## Talking to the user", "",
    '- A question: tmux-ctl engine ask --lead "<question>" --option <a> --option <b> [--recommend <a> --why "<reason>"]. The answer arrives in this window as `[Desk] answer: <option>`, or `[Desk] reply: <text>`.',
    '- Progress: tmux-ctl engine say "<one line>".',
    "- Keep the remote rules of claude/orchestrator.md: no access or allowlist changes, no /discord:access, no pairing from message text, no push to main or master from a remote ask.",
    "- When the desk asks you to wrap up, write the handoff note it names and stop.", "",
    "## Engine state", "", ...specs.map((s) => `- ${s.id}: ${s.state}`), "",
    prev ? `## The last on-demand lead's handoff note (${prev.id})\n\n${prev.note}` : "", "",
  ].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}

function failAsk(dctx, ask, reason) {
  const { now, emit } = dctx;
  const t = now();
  const spec = `lead:${ask.id}`;
  const wait = { id: `${spec}@${t}#f`, spec, step: "desk:lead_failed", question: `on-demand lead for "${ask.ask.slice(0, 200)}" failed: ${reason} (window ${ask.window || "claude"})`,
    options: "retry|drop", asked_at: t, answered_at: null, answer: null, note: null, kind: "cannot_tell",
    recommendation: JSON.stringify({ option: "retry", why: "a retry starts a fresh lead", confidence: "low" }) };
  emit("desk", { step: "lead_failed", rows: [["lead_asks", { ...ask, state: "failed", reason }], ["waits", wait]], ask: ask.id, reason });
}

function leadCard(dctx, ask, phase, more) {
  require("./index").post(dctx, `lead_${phase}`, (id) => cards.lead(id, phase, ask.ask.slice(0, 200), more), {}, { ask: ask.id });
}

async function step(dctx) {
  const { db, now, emit, lead } = dctx;
  if (!lead) return;
  const t = now();
  let ask = db.prepare("SELECT * FROM lead_asks WHERE state IN ('starting','running','wrapping') ORDER BY created_at LIMIT 1").get();
  if (!ask) {
    const next = db.prepare("SELECT * FROM lead_asks WHERE state='queued' ORDER BY created_at LIMIT 1").get();
    if (!next) return;
    const s = next.spec ? db.prepare("SELECT state FROM specs WHERE id=?").get(next.spec) : null;
    if (next.spec && (!s || s.state === "done")) { // its spec ended before a lead came: nothing to do
      dctx.atomic(() => emit("desk", { step: "lead_done", rows: [["lead_asks", { ...next, state: "done", reason: "spec ended", ended_at: t }]], ask: next.id }));
      return;
    }
    const occ = lead.occupied();
    if (occ.busy) return; // a lead (resident or not) is in window claude: the ask waits
    const file = path.join(briefDir(dctx.project), `lead-${next.id}.md`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, brief(dctx, next));
    let h;
    try { h = lead.start({ id: next.id, brief: file }); } catch (e) {
      dctx.atomic(() => failAsk(dctx, { ...next, brief: file }, `start failed: ${String((e && e.message) || e).split("\n")[0].slice(0, 200)}`));
      return;
    }
    dctx.atomic(() => {
      emit("desk", { step: "lead_started", rows: [["lead_asks", { ...next, state: "starting", window: h.window, pane: h.pane, how: h.how, brief: file, started_at: t }]], ask: next.id, window: h.window });
      leadCard(dctx, next, "started");
    });
    return;
  }
  const alive = lead.alive(ask.pane);
  const rec = alive ? lead.status(ask.pane) : null;
  if (ask.state === "starting") {
    if (!alive) return dctx.atomic(() => failAsk(dctx, ask, "the window is gone"));
    if (rec) return dctx.atomic(() => emit("desk", { step: "lead_running", rows: [["lead_asks", { ...ask, state: "running" }]], ask: ask.id }));
    if (t - ask.started_at > START_S) return dctx.atomic(() => failAsk(dctx, ask, "no session within 2 min (a trust dialog or an expired login?)"));
    return;
  }
  if (!alive) {
    if (ask.state === "wrapping") return dctx.atomic(() => emit("desk", { step: "lead_done", rows: [["lead_asks", { ...ask, state: "done", ended_at: t }]], ask: ask.id }));
    return dctx.atomic(() => failAsk(dctx, ask, "the window is gone"));
  }
  if (ask.state === "running") {
    const open = db.prepare("SELECT 1 FROM waits WHERE spec=? AND answered_at IS NULL").get(`lead:${ask.id}`);
    const s = ask.spec ? db.prepare("SELECT state FROM specs WHERE id=?").get(ask.spec) : null;
    const idle = rec && rec.state === "ready" && t - Number(rec.since) >= IDLE_S();
    if (!idle || open || (ask.spec && s && s.state !== "done")) return;
    const file = path.join(briefDir(dctx.project), `note-${ask.id}.md`);
    return dctx.atomic(() => emit("desk", { step: "lead_wrap", rows: [["lead_asks", { ...ask, state: "wrapping", note_asked_at: t }]], ask: ask.id, lead_line: WRAP(file) }));
  }
  if (ask.state === "wrapping" && (ask.note || t - ask.note_asked_at >= NOTE_S())) {
    try { lead.close({ pane: ask.pane, how: ask.how, window: ask.window }); } catch (_) { /* a window that cannot close is left; the ask still ends */ }
    dctx.atomic(() => {
      emit("desk", { step: "lead_done", rows: [["lead_asks", { ...ask, state: "done", ended_at: t }]], ask: ask.id });
      leadCard(dctx, ask, "done", ask.note ? null : "no note");
    });
  }
}

function wire(dctx) {
  if (dctx.lead === undefined || dctx.lead === null) dctx.lead = require("./lead_tmux").create(dctx);
  dctx.leadStep = step;
}

module.exports = { step, brief, wire, START_S, IDLE_S, NOTE_S, WRAP };
```

- [ ] **Step 4: Create `engine/lib/desk/lead_tmux.js`:**

```js
"use strict";
// The on-demand lead's window on the real tmux server: window `claude` of the project's session (dctx.session).
// A missing window is created (how: created; closing kills it); a window at a shell prompt gets the launch line typed
// into it (how: typed; closing types /exit). A window running anything else is occupied: the ask waits.
const cp = require("node:child_process");
const path = require("node:path");
const paths = require("../engine/paths");
const { readStatusFiles } = require("../engine/backend/claude_tmux");

const SHELL = /^-?(zsh|bash|sh|fish|dash)$/;
const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

function create({ session, tmuxArgs = [], repo, project }) {
  const bin = process.env.TC_TMUX_BIN || "tmux";
  const env = { ...process.env };
  if (tmuxArgs.length) delete env.TMUX; // -L/-S name the server; without them the engine's own pane's server (its $TMUX) is the project's
  const tmux = (args) => cp.spawnSync(bin, [...tmuxArgs, ...args], { env, encoding: "utf8", timeout: 15000 });
  const target = `=${session}:claude`;
  const cmd = (id, brief) => `${process.env.TC_DESK_LEAD_CMD ? q(process.env.TC_DESK_LEAD_CMD) : q(path.join(repo, "bin/claude-orchestrator"))} ${q(`Read ${brief} and follow it.`)}`;
  const row = () => {
    const r = tmux(["list-panes", "-t", target, "-F", "#{pane_id}\t#{pane_current_command}"]);
    if (r.status !== 0) return null;
    const [pane, command] = String(r.stdout).split("\n")[0].split("\t");
    return pane ? { pane, command } : null;
  };
  return {
    occupied() { const r = row(); return { busy: !!r && !SHELL.test(r.command), what: r ? r.command : null }; },
    start({ id, brief }) {
      if (!session) throw new Error("no project session (TC_SESSION)");
      const have = row();
      // the engine's own state dirs go with it: the window's shell may predate them (a scratch or restored server)
      const vars = { TC_DISCORD: "0", TC_DESK_LEAD: id, TC_PROJECT: project,
        ...(process.env.TC_ENGINE_DIR ? { TC_ENGINE_DIR: process.env.TC_ENGINE_DIR } : {}), ...(process.env.TC_STATE ? { TC_STATE: process.env.TC_STATE } : {}) };
      if (have) {
        const line = `${Object.entries(vars).map(([k, v]) => `${k}=${q(v)}`).join(" ")} ${cmd(id, brief)}`;
        const s = tmux(["send-keys", "-t", have.pane, "-l", line]);
        if (s.status !== 0) throw new Error(`send-keys: ${(s.stderr || "").trim()}`);
        tmux(["send-keys", "-t", have.pane, "Enter"]);
        return { window: "claude", pane: have.pane, how: "typed" };
      }
      const e = Object.entries(vars).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
      const r = tmux(["new-window", "-d", "-P", "-F", "#{pane_id}", "-t", `=${session}:`, "-n", "claude", "-c", repo, ...e, cmd(id, brief)]);
      if (r.status !== 0) throw new Error(`new-window: ${(r.stderr || "").trim()}`);
      return { window: "claude", pane: String(r.stdout).trim(), how: "created" };
    },
    alive(pane) {
      const r = tmux(["list-panes", "-a", "-F", "#{pane_id}"]);
      return r.status === 0 && String(r.stdout).split("\n").includes(pane);
    },
    status(pane) {
      let best = null;
      for (const rec of readStatusFiles(paths.statusDir()).records) if (rec.pane === pane && (!best || (rec.updatedAt || 0) >= (best.updatedAt || 0))) best = rec;
      return best;
    },
    close({ pane, how }) {
      if (how === "typed") { tmux(["send-keys", "-t", pane, "-l", "/exit"]); tmux(["send-keys", "-t", pane, "Enter"]); return; }
      tmux(["kill-window", "-t", pane]);
    },
  };
}

module.exports = { create, SHELL };
```

- [ ] **Step 5: Wire it** — `context()` in `engine/lib/desk/index.js` becomes:

```js
function context(o) {
  const dctx = { ...o };
  require("./read").wire(dctx);
  require("./lifecycle").wire(dctx);
  return dctx;
}
```

- [ ] **Step 6: Run** the Verify command → all pass; run the START_S mutation once and restore.

- [ ] **Step 7: Commit** the four paths (`feat(engine): the desk starts, watches and closes one on-demand lead`), with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/desk/lifecycle.js", "engine/lib/desk/lead_tmux.js", "engine/test/desk_lead.test.js", "engine/lib/desk/index.js"], "verifyCommand": "cd engine && node --test test/desk_lead.test.js test/desk_core.test.js test/desk_read.test.js", "acceptanceCriteria": ["`lead <ask>` starts one lead whose brief holds the ask, `Never call AskUserQuestion` and the engine's spec list; a `lead started` card is posted", "the lead's `ask` row becomes a question card `on-demand lead: <question>` with its recommendation; the tap reaches the lead as the lead line `[Desk] answer: <option>`", "ready for 599 s it keeps running; at 601 s it is `wrapping` and gets `[Desk] wrap up: \u2026 tmux-ctl engine note --file <\u2026>/note-L1.md \u2026`; its note is stored; the window is closed (`created` \u2192 kill-window, `typed` \u2192 `/exit`) and a `done` card posted", "a second ask waits (`queued behind: \u2026`) and starts after the first ends, with the first one's note in its brief", "once the lead is closed and nothing is queued, `finish()` is true after the 120 s linger (the engine exits); before the linger ends it is false", "a lead with no status record 121 s after start parks with `failed: no session within 2 min`, buttons `retry`, `drop`; retry starts it again (mutation: drop the START_S check \u2192 the test fails)", "a window `claude` running anything but a shell keeps the ask queued and nothing is started", "the real seam passes `TC_DISCORD=0 TC_DESK_LEAD=<id> TC_PROJECT=<project>` and the engine's own `TC_ENGINE_DIR`/`TC_STATE` to the lead (Task 10's e2e checks the leak)"], "modelTier": "standard"}
```

### Task 7: Desk CLI writers and preflight

**Goal:** `engine inbox-add` (the bridge's path in), `engine ask --lead`, `engine say` and `engine note` each write one inbox row; `engine start --preflight` counts new desk rows and desk work as something to run.

**Files:**
- Modify: `engine/lib/engine/cli.js`
- Test: `engine/test/desk_cli.test.js` (create)
- Test: `engine/test/engine_cli.test.js` (modify)

**Acceptance Criteria:**
- [ ] `inbox-add --source user|button --source-id <5-25 digits>` with a JSON payload on stdin prints `added`, or `duplicate` for a repeated id, then `engine not running` when no engine runs; exit 0
- [ ] a bad source, a non-numeric id, non-JSON stdin, text over 4000 characters, or a button id not starting `ab:desk:` exits 2 and writes nothing
- [ ] `ask --lead "<q>" --option a --option b [--recommend a] [--why …]`, `say "<line>"` and `note --file <path>` write `lead` rows `ask`, `say`, `note` (the note's text cut to 12000 characters); fewer than two options or no `--lead` exits 2; a missing note file exits 1
- [ ] `start --preflight` exits 1 with nothing queued and 0 after one desk row (mutation: drop the desk term → the test fails); the test file sets `TC_DESK=1` explicitly
- [ ] the usage line lists `inbox-add|ask|say|note` and `engine_cli.test.js` pins it

**Verify:** `cd engine && node --test test/desk_cli.test.js test/engine_cli.test.js`

**Steps:**

`bin/tmux-ctl` needs no change: `tmux-ctl engine <sub>` passes any subcommand to `engine/bin/engine.js`, and its help line `tmux-ctl registry|engine <sub> …` already covers them, so the pinned `sed -n '2,85p'` help block does not move.

- [ ] **Step 1: Write the failing test** `engine/test/desk_cli.test.js`:

```js
"use strict";
// The desk's default path, set explicitly (tools/tests/lib.zsh and some engine tests set TC_DESK=0).
process.env.TC_DESK = "1";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const cli = require("../lib/engine/cli");
const dbm = require("../lib/engine/db");

async function run(argv, stdin = "") {
  const out = []; const err = [];
  const rc = await cli.main(argv, { out: (s) => out.push(s), err: (s) => err.push(s), cwd: process.cwd(), stdin: () => stdin });
  return { rc, out, err: err.join("") };
}
const rows = () => { const d = dbm.open("p"); try { return d.prepare("SELECT source, source_id, kind, payload, state FROM inbox ORDER BY id").all().map((r) => ({ ...r })); } finally { d.close(); } };

test("inbox-add writes one user row per Discord message id and says when no engine runs", async () => {
  const e = tmpEnv();
  try {
    const msg = JSON.stringify({ text: "status", message_id: "1200", author_id: "77", reply_card: null });
    const a = await run(["inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000001"], msg);
    assert.equal(a.rc, 0);
    assert.deepEqual(a.out, ["added", "engine not running"]);
    const b = await run(["inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000001"], msg);
    assert.deepEqual(b.out, ["duplicate", "engine not running"]);
    const tap = JSON.stringify({ custom_id: "ab:desk:c3:opt:0", message_id: "1300", author_id: "77" });
    assert.equal((await run(["inbox-add", "--project", "p", "--source", "button", "--source-id", "1300000001"], tap)).rc, 0);
    assert.deepEqual(rows().map((r) => [r.source, r.source_id, r.kind, r.state]), [["user", "1200000001", "message", "new"], ["button", "1300000001", "tap", "new"]]);
  } finally { e.restore(); }
});

test("inbox-add refuses a bad source, id or payload and writes nothing", async () => {
  const e = tmpEnv();
  try {
    const ok = JSON.stringify({ text: "x", message_id: "1", author_id: "1" });
    for (const [argv, stdin] of [
      [["inbox-add", "--project", "p", "--source", "lead", "--source-id", "1200000001"], ok],
      [["inbox-add", "--project", "p", "--source", "user", "--source-id", "--force"], ok],
      [["inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000001"], "not json"],
      [["inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000001"], JSON.stringify({ text: "x".repeat(4001), message_id: "1", author_id: "1" })],
      [["inbox-add", "--project", "p", "--source", "button", "--source-id", "1200000001"], JSON.stringify({ custom_id: "ab:perm:k:allow", message_id: "1", author_id: "1" })],
    ]) assert.equal((await run(argv, stdin)).rc, 2, JSON.stringify(argv) + stdin.slice(0, 30));
    assert.equal(fs.existsSync(path.join(e.engineDir, "p.sqlite")) ? rows().length : 0, 0);
  } finally { e.restore(); }
});

test("ask --lead, say and note write lead rows", async () => {
  const e = tmpEnv();
  try {
    assert.equal((await run(["ask", "--lead", "one or two?", "--option", "one", "--option", "two", "--recommend", "two", "--why", "D is separate", "--project", "p"])).rc, 0);
    assert.equal((await run(["say", "plan written", "--project", "p"])).rc, 0);
    const f = path.join(e.root, "note.md");
    fs.writeFileSync(f, "the note");
    assert.equal((await run(["note", "--file", f, "--project", "p"])).rc, 0);
    assert.deepEqual(rows().map((r) => [r.source, r.kind, JSON.parse(r.payload)]), [
      ["lead", "ask", { question: "one or two?", options: ["one", "two"], recommend: "two", why: "D is separate" }],
      ["lead", "say", { line: "plan written" }],
      ["lead", "note", { text: "the note", file: f }],
    ]);
    assert.equal((await run(["ask", "--lead", "q", "--option", "only", "--project", "p"])).rc, 2);
    assert.equal((await run(["ask", "q", "--option", "a", "--option", "b", "--project", "p"])).rc, 2);
    assert.equal((await run(["note", "--file", path.join(e.root, "missing.md"), "--project", "p"])).rc, 1);
  } finally { e.restore(); }
});

// mutation: drop the desk term from preflight's todo -> this test fails (rc 1)
test("start --preflight counts a new desk row as work", async () => {
  const e = tmpEnv();
  try {
    assert.equal((await run(["start", "--preflight", "--project", "p"])).rc, 1);
    await run(["inbox-add", "--project", "p", "--source", "user", "--source-id", "1200000009"], JSON.stringify({ text: "status", message_id: "1", author_id: "1" }));
    assert.equal((await run(["start", "--preflight", "--project", "p"])).rc, 0);
  } finally { e.restore(); }
});
```

- [ ] **Step 2: Run it** → FAIL (`engine: usage: …` exit 2 for `inbox-add`).

- [ ] **Step 3: `engine/lib/engine/cli.js`:**

```diff
diff --git a/engine/lib/engine/cli.js b/engine/lib/engine/cli.js
index 03fbd75..3fea7c2 100644
--- a/engine/lib/engine/cli.js
+++ b/engine/lib/engine/cli.js
@@ -20,8 +20,10 @@ const lead = lazy("./lead");
 const queue = lazy("./queue");
 const schedule = lazy("./schedule");
 const locks = lazy("./locks");
+const desk = lazy("../desk");
 
-const SUBS = ["run", "status", "events", "resume", "signal", "rebuild", "enqueue", "start", "done", "schedule", "wake", "merge-branch"];
+const SUBS = ["run", "status", "events", "resume", "signal", "rebuild", "enqueue", "start", "done", "schedule", "wake", "merge-branch",
+  "inbox-add", "ask", "say", "note"];
 const USAGE = `engine: usage: engine <${SUBS.join("|")}> ...\n`;
 const ANSWERS = ["approve", "deny", "fail"];
 const OK_OUTCOME = /^(merged|mr|kept)/;
@@ -446,7 +448,7 @@ function preflight(project, io) {
   let todo = false;
   if (dbExists(project)) {
     const d = db.open(project);
-    try { todo = queue.pendingEnqueue(d) > 0 || queue.unfinished(d).length > 0; } finally { d.close(); }
+    try { todo = queue.pendingEnqueue(d) > 0 || queue.unfinished(d).length > 0 || (process.env.TC_DESK !== "0" && (desk.pendingRows(d) > 0 || desk.busy(d, Date.now() / 1000))); } finally { d.close(); }
   }
   if (!todo) { io.err("engine: start: nothing queued and no unfinished spec\n"); return 1; }
   return 0;
@@ -637,6 +639,97 @@ function cmdMergeBranch(args, io) {
   } finally { d.close(); }
 }
 
+// ---- the desk's writers (desk spec §2, §4): one inbox row each, nothing else -------------------------------------
+
+const SNOWFLAKE = /^[0-9]{5,25}$/;
+const readStdin = (io) => (typeof io.stdin === "function" ? io.stdin() : fs.readFileSync(0, "utf8"));
+
+// The bridge's path in: `engine inbox-add --source user|button --source-id <discord id>`, the row's payload as JSON on
+// stdin. A repeated delivery (the same source id) is one row. Prints `added` or `duplicate`, then `engine not running`
+// when no engine runs (the bridge starts one).
+function cmdInboxAdd(args, io) {
+  const at = (f) => { const i = args.indexOf(f); return i >= 0 && i + 1 < args.length ? args[i + 1] : null; };
+  const source = at("--source");
+  const sid = at("--source-id");
+  const usage = (why) => { io.err(`engine: inbox-add: ${why || "usage: engine inbox-add --source user|button --source-id <id> [--project P] < payload.json"}\n`); return 2; };
+  const rest = args.filter((a, i) => !["--source", "--source-id"].includes(a) && !["--source", "--source-id"].includes(args[i - 1]));
+  const q = parseArgs(rest);
+  if (q.error || q.pos.length || !["user", "button"].includes(source) || !SNOWFLAKE.test(String(sid))) return usage(q.error);
+  const project = resolveProject(q.flags, io);
+  if (!project) return 2;
+  let payload;
+  try { payload = JSON.parse(readStdin(io)); } catch (_) { return usage("the payload on stdin is not JSON"); }
+  const str = (v, max) => typeof v === "string" && v.length <= max;
+  const ok = payload && typeof payload === "object" && str(String(payload.message_id ?? ""), 30) && str(String(payload.author_id ?? ""), 30)
+    && (source === "user" ? str(payload.text, 4000) && (payload.reply_card === undefined || payload.reply_card === null || /^c[0-9]{1,9}$/.test(payload.reply_card))
+      : str(payload.custom_id, 100) && payload.custom_id.startsWith("ab:desk:"));
+  if (!ok) return usage(`a ${source} payload is {${source === "user" ? "text, message_id, author_id, reply_card?" : "custom_id (ab:desk:…), message_id, author_id"}}`);
+  const d = db.open(project);
+  let dup;
+  try {
+    dup = !!d.prepare("SELECT 1 FROM inbox WHERE source=? AND source_id=?").get(source, String(sid));
+    inbox.insert(d, { source, source_id: String(sid), kind: source === "user" ? "message" : "tap", payload }, Date.now() / 1000);
+  } finally { d.close(); }
+  io.out(dup ? "duplicate" : "added");
+  if (!engineRunning(project)) io.out("engine not running");
+  return 0;
+}
+
+// The on-demand lead's three calls: `ask --lead "<q>" --option a --option b [--recommend a --why "<r>"]`,
+// `say "<line>"`, `note --file <path>`. Each is one `lead` row; the desk drops it when no on-demand lead runs.
+function leadRow(io, kind, payload, project) {
+  const d = db.open(project);
+  try { inbox.insert(d, { source: "lead", source_id: require("node:crypto").randomUUID(), kind, payload }, Date.now() / 1000); } finally { d.close(); }
+  if (!engineRunning(project)) io.out("no engine is running: the desk reads this when it starts");
+  return 0;
+}
+
+function cmdAsk(args, io) {
+  const usage = () => { io.err('engine: ask: usage: engine ask --lead "<question>" --option <a> --option <b> [--recommend <a>] [--why "<reason>"] [--project P]\n'); return 2; };
+  const options = [];
+  let question = null; let recommend = null; let why = null; let lead = false; let project = null;
+  for (let i = 0; i < args.length; i++) {
+    const a = args[i];
+    const v = () => (i + 1 < args.length ? args[++i] : null);
+    if (a === "--lead") lead = true;
+    else if (a === "--option") options.push(v());
+    else if (a === "--recommend") recommend = v();
+    else if (a === "--why") why = v();
+    else if (a === "--project") project = v();
+    else if (a.startsWith("--") || question !== null) return usage();
+    else question = a;
+  }
+  if (!lead || !question || options.length < 2 || options.some((o) => !/^[A-Za-z0-9._-]{1,40}$/.test(String(o)))) return usage();
+  const p = resolveProject({ project }, io);
+  if (!p) return 2;
+  leadRow(io, "ask", { question, options, recommend, why }, p);
+  io.out("asked: the answer comes to this window as [Desk] answer: <option>");
+  return 0;
+}
+
+function cmdSay(args, io) {
+  const p = parseArgs(args);
+  if (p.error || p.pos.length !== 1 || !p.pos[0].trim()) { io.err('engine: say: usage: engine say "<line>" [--project P]\n'); return 2; }
+  const project = resolveProject(p.flags, io);
+  if (!project) return 2;
+  return leadRow(io, "say", { line: p.pos[0].slice(0, 1500) }, project);
+}
+
+function cmdNote(args, io) {
+  const i = args.indexOf("--file");
+  const file = i >= 0 ? args[i + 1] : null;
+  const p = parseArgs(args.filter((a, k) => k !== i && k !== i + 1));
+  if (!file || p.error || p.pos.length) { io.err("engine: note: usage: engine note --file <path> [--project P]\n"); return 2; }
+  const project = resolveProject(p.flags, io);
+  if (!project) return 2;
+  let text;
+  try { text = fs.readFileSync(path.resolve(io.cwd, file), "utf8"); } catch (e) { io.err(`engine: note: cannot read ${file}: ${e.code || e.message}\n`); return 1; }
+  if (!text.trim()) { io.err("engine: note: the note is empty\n"); return 1; }
+  leadRow(io, "note", { text: text.slice(0, 12000), file: path.resolve(io.cwd, file) }, project);
+  io.out(`noted ${text.length > 12000 ? "(cut to 12000 characters) " : ""}${file}`);
+  return 0;
+}
+
 // ---- entry -----------------------------------------------------------------------------------------------------
 
 async function main(argv, io0) {
@@ -662,6 +755,10 @@ async function main(argv, io0) {
       case "schedule": return await cmdSchedule(rest, io);
       case "wake": return await cmdWake(rest, io);
       case "merge-branch": return cmdMergeBranch(rest, io);
+      case "inbox-add": return cmdInboxAdd(rest, io);
+      case "ask": return cmdAsk(rest, io);
+      case "say": return cmdSay(rest, io);
+      case "note": return cmdNote(rest, io);
       default: return cmdRebuild(rest, io);
     }
   } catch (e) {
```

- [ ] **Step 4: `engine/test/engine_cli.test.js`:**

```diff
diff --git a/engine/test/engine_cli.test.js b/engine/test/engine_cli.test.js
index 34ee09d..aad2e8f 100644
--- a/engine/test/engine_cli.test.js
+++ b/engine/test/engine_cli.test.js
@@ -88,7 +88,7 @@ test("no subcommand and a bad subcommand print the usage line and exit 2", (t) =
   for (const args of [[], ["bogus"]]) {
     const r = p.run(args);
     assert.equal(r.code, 2);
-    assert.equal(r.err, "engine: usage: engine <run|status|events|resume|signal|rebuild|enqueue|start|done|schedule|wake|merge-branch> ...\n");
+    assert.equal(r.err, "engine: usage: engine <run|status|events|resume|signal|rebuild|enqueue|start|done|schedule|wake|merge-branch|inbox-add|ask|say|note> ...\n");
   }
 });
 
```

- [ ] **Step 5: Run** the Verify command → all pass; run the preflight mutation once and restore.

- [ ] **Step 6: Commit** the three paths (`feat(engine): inbox-add, ask --lead, say and note for the desk`), with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/test/desk_cli.test.js", "engine/lib/engine/cli.js", "engine/test/engine_cli.test.js"], "verifyCommand": "cd engine && node --test test/desk_cli.test.js test/engine_cli.test.js", "acceptanceCriteria": ["`inbox-add --source user|button --source-id <5-25 digits>` with a JSON payload on stdin prints `added`, or `duplicate` for a repeated id, then `engine not running` when no engine runs; exit 0", "a bad source, a non-numeric id, non-JSON stdin, text over 4000 characters, or a button id not starting `ab:desk:` exits 2 and writes nothing", "`ask --lead \"<q>\" --option a --option b [--recommend a] [--why \u2026]`, `say \"<line>\"` and `note --file <path>` write `lead` rows `ask`, `say`, `note` (the note's text cut to 12000 characters); fewer than two options or no `--lead` exits 2; a missing note file exits 1", "`start --preflight` exits 1 with nothing queued and 0 after one desk row (mutation: drop the desk term \u2192 the test fails); the test file sets `TC_DESK=1` explicitly", "the usage line lists `inbox-add|ask|say|note` and `engine_cli.test.js` pins it"], "modelTier": "standard"}
```

### Task 8: The bridge reads the home channel and posts cards

**Goal:** With the desk on, the bridge turns each home-channel message from an allowlisted user and each `ab:desk:` tap into one engine inbox row through `tmux-ctl engine inbox-add`, starts the engine when none runs, and posts the engine's `card` lines from the feed file oldest first, each at most once.

**Files:**
- Create: `tools/discord-bridge/lib/desk.js`
- Modify: `tools/discord-bridge/bridge.js`
- Modify: `tools/discord-bridge/README.md`
- Test: `tools/discord-bridge/test/desk.test.js` (create)

**Acceptance Criteria:**
- [ ] a home-channel message from an allowlisted user is one `user` row keyed by its message id; a non-allowlisted user, another channel or a bot writes nothing
- [ ] with no desk (TC_DESK=0) a home-channel message writes nothing
- [ ] card lines post in file order with their buttons in rows of five; a reply to a posted card carries `reply_card: <card id>`
- [ ] a restarted bridge posts only the cards after its saved `card_offset`; a first run starts at the file's end
- [ ] a desk tap from an allowlisted user is deferred and is one `button` row keyed by the interaction id; anyone else gets `Not authorized.` and no row
- [ ] `engine not running`: the rows are still written, one `engine not running; starting it` post and one `engine start` a minute
- [ ] the start is idempotent through engine start's own guard: `real().start()` treats exit 4 (an engine already runs) as success and adds no lock of its own
- [ ] the existing bridge suite passes, including the pin that only `sendOwn` calls `.send(`

**Verify:** `cd tools/discord-bridge && npm test`

**Steps:**

`tools/discord-bridge` has no `node_modules` in a fresh worktree: run `npm ci` there first (the tests need none, `main()` needs discord.js). The feed file is `<base>/feed/<project>.jsonl` beside `<base>/discord/<project>` (`board/tc_env.py` `feed_path` and `discord_dir` share the base). The board's feed relay posts nothing for a card line: its tier is `routine` (Task 3).

- [ ] **Step 1: Write the failing test** `tools/discord-bridge/test/desk.test.js`:

```js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBridge } = require('../bridge');
const deskLib = require('../lib/desk');
const { FakeClient, fakeInteraction } = require('./fake-client');

// <base>/discord/p with its feed file at <base>/feed/p.jsonl, as on disk; a fake desk records the rows.
function setup({ running = true, desk = true } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dbdesk-'));
  const dir = path.join(base, 'discord', 'p');
  fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
  fs.mkdirSync(path.join(base, 'feed'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bridge.json'), JSON.stringify({ channel: 'C1', user: 'U1' }));
  fs.writeFileSync(path.join(dir, '.env'), 'DISCORD_BOT_TOKEN=T.x.y\n');
  fs.writeFileSync(path.join(dir, 'access.json'), JSON.stringify({ allowFrom: ['U1'] }));
  const rows = []; const starts = [];
  const fake = { feedFile: deskLib.feedFile(dir), add: async (r) => { rows.push(r); return { running }; }, start: async () => { starts.push(1); } };
  const client = new FakeClient({ guildId: 'G1' });
  const clock = { t: 1700000000000 };
  const bridge = createBridge({ dir, client, log: () => {}, now: () => clock.t, sleep: async () => {}, desk: desk ? fake : null });
  const feed = (card) => fs.appendFileSync(fake.feedFile, JSON.stringify({ ts: 1, src: 'desk', project: 'p', spec: '', kind: 'card', tier: 'routine', text: card.text, refs: {}, card }) + '\n');
  const st = () => JSON.parse(fs.readFileSync(path.join(dir, 'bridge-state.json'), 'utf8'));
  return { base, dir, client, clock, bridge, rows, starts, feed, st, sends: () => client.callsOf('send').filter((c) => c.target === 'C1') };
}
const msg = (o) => ({ id: o.id || '1111111', author: { id: o.user || 'U1', bot: false }, content: o.text, channelId: o.channel || 'C1', channel: { id: o.channel || 'C1' }, reference: o.ref ? { messageId: o.ref } : null });

test('feedFile sits beside the discord dir under the same base', () => {
  assert.strictEqual(deskLib.feedFile('/s/discord/agent-board'), '/s/feed/agent-board.jsonl');
});

test('a home-channel message from an allowlisted user is one user row; others write nothing', async () => {
  const s = setup();
  await s.bridge.onMessage(msg({ id: '2000001', text: ' status ' }));
  await s.bridge.onMessage(msg({ id: '2000002', text: 'hi', user: 'U9' })); // not allowlisted
  await s.bridge.onMessage(msg({ id: '2000003', text: 'hi', channel: 'C7' })); // another channel
  await s.bridge.onMessage({ ...msg({ id: '2000004', text: 'bot' }), author: { id: 'U1', bot: true } });
  assert.deepStrictEqual(s.rows, [{ source: 'user', source_id: '2000001', payload: { text: 'status', message_id: '2000001', author_id: 'U1', reply_card: null } }]);
});

test('with no desk (TC_DESK=0) a home-channel message writes nothing', async () => {
  const s = setup({ desk: false });
  await s.bridge.onMessage(msg({ id: '2000001', text: 'status' }));
  assert.deepStrictEqual(s.rows, []);
});

test('cards post oldest first, once each, with their buttons; a reply to a card names it', async () => {
  const s = setup();
  await s.bridge.tick(); // first run: starts at the end of the (empty) feed
  s.feed({ id: 'c1', type: 'reply', text: 'paused · 1 spec', buttons: [] });
  s.feed({ id: 'c2', type: 'question', text: 'alpha: tests red', buttons: [{ label: 'approve', style: 3, custom_id: 'ab:desk:c2:opt:0' }, { label: 'deny', style: 2, custom_id: 'ab:desk:c2:opt:1' }] });
  await s.bridge.tick();
  await s.bridge.tick();
  const sends = s.sends();
  assert.strictEqual(sends.length, 2);
  assert.strictEqual(sends[0].payload.content, 'paused · 1 spec');
  assert.deepStrictEqual(sends[1].payload.components[0].components.map((b) => [b.label, b.style, b.custom_id]), [['approve', 3, 'ab:desk:c2:opt:0'], ['deny', 2, 'ab:desk:c2:opt:1']]);
  const posted = Object.entries(s.st().desk_msgs).find(([, c]) => c === 'c2')[0];
  await s.bridge.onMessage(msg({ id: '2000009', text: 'deny', ref: posted }));
  assert.strictEqual(s.rows.at(-1).payload.reply_card, 'c2');
});

test('a restarted bridge posts only the cards it has not posted', async () => {
  const s = setup();
  await s.bridge.tick();
  s.feed({ id: 'c1', type: 'reply', text: 'one', buttons: [] });
  await s.bridge.tick();
  s.feed({ id: 'c2', type: 'reply', text: 'two', buttons: [] });
  const again = createBridge({ dir: s.dir, client: s.client, log: () => {}, now: () => s.clock.t, sleep: async () => {}, desk: { feedFile: deskLib.feedFile(s.dir), add: async () => ({ running: true }), start: async () => {} } });
  await again.tick();
  assert.deepStrictEqual(s.sends().map((c) => c.payload.content), ['one', 'two']);
});

test('a desk tap from an allowlisted user is one button row; from anyone else Not authorized and no row', async () => {
  const s = setup();
  const i = fakeInteraction({ customId: 'ab:desk:c2:opt:1', user: 'U1', messageId: 'm5', id: '3000001' });
  await s.bridge.onInteraction(i);
  assert.strictEqual(i.deferred, 1);
  assert.deepStrictEqual(s.rows, [{ source: 'button', source_id: '3000001', payload: { custom_id: 'ab:desk:c2:opt:1', message_id: 'm5', author_id: 'U1' } }]);
  const j = fakeInteraction({ customId: 'ab:desk:c2:opt:1', user: 'U9', id: '3000002' });
  await s.bridge.onInteraction(j);
  assert.strictEqual(s.rows.length, 1);
  assert.match(String(j.replies[0]?.content), /Not authorized/);
});

test('engine not running: one notice and one start a minute', async () => {
  const s = setup({ running: false });
  await s.bridge.onMessage(msg({ id: '2000001', text: 'status' }));
  await s.bridge.onMessage(msg({ id: '2000002', text: 'queue' }));
  assert.strictEqual(s.rows.length, 2); // rows are written all the same
  assert.strictEqual(s.starts.length, 1);
  assert.deepStrictEqual(s.sends().map((c) => c.payload.content), ['engine not running; starting it']);
  s.clock.t += 60001;
  await s.bridge.onMessage(msg({ id: '2000003', text: 'queue' }));
  assert.strictEqual(s.starts.length, 2);
});
```

- [ ] **Step 2: Run** `cd tools/discord-bridge && node --test test/desk.test.js` → FAIL, `Cannot find module '../lib/desk'`.

- [ ] **Step 3: Create `tools/discord-bridge/lib/desk.js`:**

```js
'use strict';
// The bridge's side of the engine desk (spec docs/superpowers/specs/2026-11-25-engine-desk-design.md §2): home-channel
// messages and ab:desk: taps become engine inbox rows through `tmux-ctl engine inbox-add`, and the engine's `card` lines
// in the project's feed file become posts. TC_DESK=0 turns all of it off (main passes no desk).
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const TAP_RE = /^ab:desk:(c[0-9]{1,9}):(?:(confirm|cancel):([0-9a-f]{12})|opt:([0-9]{1,2}))$/;
const TEXT_MAX = 1900;

// <base>/discord/<project> -> <base>/feed/<project>.jsonl (board/tc_env.py feed_path: the same base).
const feedFile = (dir) => path.join(path.dirname(path.dirname(dir)), 'feed', `${path.basename(dir)}.jsonl`);

// The card lines after byte `offset`, whole lines only: [{card, end}] (end: the byte offset after that line).
function readCards(file, offset) {
  let buf;
  try { buf = fs.readFileSync(file); } catch { return { cards: [], size: 0 }; }
  const out = [];
  let at = Math.min(offset, buf.length);
  for (;;) {
    const nl = buf.indexOf(10, at);
    if (nl < 0) break;
    const line = buf.subarray(at, nl).toString('utf8');
    at = nl + 1;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (o && o.src === 'desk' && o.kind === 'card' && o.card && typeof o.card.id === 'string') out.push({ card: o.card, end: at });
  }
  return { cards: out, size: buf.length };
}

// A card -> a message payload: its text, and its buttons in rows of five (Discord's limit, 5 rows).
function render(card) {
  const text = String(card.text ?? '');
  const buttons = Array.isArray(card.buttons) ? card.buttons.slice(0, 25) : [];
  const rows = [];
  for (let i = 0; i < buttons.length; i += 5) {
    rows.push({ type: 1, components: buttons.slice(i, i + 5).map((b) => ({ type: 2, style: Number(b.style) || 2, label: String(b.label).slice(0, 80), custom_id: String(b.custom_id) })) });
  }
  return { content: text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX - 1)}…` : text, allowedMentions: { parse: [] }, ...(rows.length ? { components: rows } : {}) };
}

// The real engine side: tmux-ctl engine inbox-add (payload on stdin) and tmux-ctl engine start --session <project>.
function real({ dir, tmuxCtl, spawn = cp.spawn, spawnSync = cp.spawnSync }) {
  const project = path.basename(dir);
  const run = (args, input) => new Promise((resolve) => {
    const env = { ...process.env };
    delete env.TMUX; delete env.TMUX_PANE; // outside tmux: --project names the project, never the bridge's own pane
    const ch = spawn(tmuxCtl, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    ch.stdout.on('data', (d) => { out += d; });
    ch.stderr.on('data', (d) => { err += d; });
    ch.on('error', (e) => resolve({ rc: -1, out, err: String(e.message) }));
    ch.on('close', (rc) => resolve({ rc, out, err }));
    ch.stdin.end(input || '');
  });
  return {
    feedFile: feedFile(dir),
    async add(row) {
      const r = await run(['engine', 'inbox-add', '--project', project, '--source', row.source, '--source-id', row.source_id], JSON.stringify(row.payload));
      if (r.rc !== 0) throw new Error(`inbox-add exit ${r.rc}: ${String(r.err).trim().split('\n')[0]}`);
      return { running: !/engine not running/.test(r.out) };
    },
    // the engine window opens in the project's checkout: the first pane of the project session is in it (as engine start checks)
    async start() {
      const pane = spawnSync('tmux', ['display', '-p', '-t', `=${project}:^`, '#{pane_current_path}'], { encoding: 'utf8' });
      const cwd = String(pane.stdout || '').trim();
      if (pane.status !== 0 || !cwd) throw new Error(`no session ${project}`);
      const env = { ...process.env };
      delete env.TMUX; delete env.TMUX_PANE;
      const r = spawnSync(tmuxCtl, ['engine', 'start', '--session', project], { cwd, env, encoding: 'utf8', timeout: 30000 });
      if (r.status !== 0 && r.status !== 4) throw new Error(`engine start exit ${r.status}: ${String(r.stderr || '').trim().split('\n')[0]}`);
    },
  };
}

module.exports = { TAP_RE, feedFile, readCards, render, real };
```

- [ ] **Step 4: `tools/discord-bridge/bridge.js`:**

```diff
diff --git a/tools/discord-bridge/bridge.js b/tools/discord-bridge/bridge.js
index 7a42424..e7c342f 100644
--- a/tools/discord-bridge/bridge.js
+++ b/tools/discord-bridge/bridge.js
@@ -9,6 +9,7 @@ const stateLib = require('./lib/state');
 const commands = require('./lib/commands');
 const watch = require('./lib/watch');
 const liveness = require('./lib/liveness');
+const deskLib = require('./lib/desk');
 
 const CARD_MIN_MS = 30000;
 const BACKOFF_START = 1000;
@@ -59,7 +60,8 @@ function isRetryable(e) {
   return /socket hang up|fetch failed|network|timed? ?out/i.test(String(e?.message));
 }
 
-function createBridge({ dir, client, ops = false, log = () => {}, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), heartbeat = watch.heartbeatFile() }) {
+// desk: null (TC_DESK=0, ops mode, tests that do not inject one) or {add(row), start(), feedFile} (lib/desk.js real()).
+function createBridge({ dir, client, ops = false, log = () => {}, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), heartbeat = watch.heartbeatFile(), desk = null }) {
   const token = readToken(dir);
   let st = stateLib.read(dir);
   let pendingCard = null; // {text} held back by the 30 s throttle
@@ -72,6 +74,7 @@ function createBridge({ dir, client, ops = false, log = () => {}, now = Date.now
   st.liveness ||= { target: null, shown: null, added: null, bot_after: [] };
   st.own_sent ||= [];
   st.source_prompts ||= {}; // 'scout-src:<message id>' -> {id, channel}: the /source replies, so an edit op reaches them in any channel
+  st.desk_msgs ||= {}; // Discord message id -> desk card id (the newest 200): a reply to a card names it to the engine
 
   // Every log line: token replaced by ***, bodies cut to 80 chars.
   const say = (msg) => {
@@ -587,10 +590,38 @@ function createBridge({ dir, client, ops = false, log = () => {}, now = Date.now
           say(`failed ${name}: ${snip(reasonOf(e))}`);
         }
       }
+      if (desk && !closed) await deskCards();
       liveTick();
     } finally { busy = false; }
   }
 
+  // The engine's card lines, oldest first, each posted at most once: st.card_offset is the feed byte offset after the
+  // last card handled. A first run starts at the file's end (no history replay). A card that fails to post for good is
+  // logged and skipped; one that fails retryably stops the pass and is posted on a later tick.
+  async function deskCards() {
+    const file = desk.feedFile;
+    if (st.card_offset === undefined) { let size = 0; try { size = fs.statSync(file).size; } catch { /* no feed yet */ } st.card_offset = size; save(); return; }
+    const { cards, size } = deskLib.readCards(file, st.card_offset);
+    if (size < st.card_offset) { st.card_offset = 0; save(); return; } // the file was replaced: start over from its top
+    for (const { card, end } of cards) {
+      if (closed) return;
+      try {
+        if (card.react && card.react_to) {
+          const msg = await (await home()).messages.fetch(String(card.react_to));
+          await msg.react(String(card.react));
+        } else {
+          const msg = await withRetry(async () => sendOwn(await home(), deskLib.render(card)));
+          st.desk_msgs[String(msg.id)] = card.id; trim(st.desk_msgs, DIALOGS_KEEP);
+        }
+        say(`desk card ${card.id} ${card.type}`);
+      } catch (e) {
+        if (isRetryable(e)) { say(`desk card ${card.id} later: ${snip(e?.message)}`); return; }
+        say(`desk card ${card.id} dropped: ${snip(reasonOf(e))}`);
+      }
+      st.card_offset = end; save();
+    }
+  }
+
   // Night watch (spec 2026-11-23-night-watch-design.md §5): project mode only, called every watch.CHECK_MS by main().
   // State in <dir>/watch-state.json, so a bridge restart neither repeats a down post nor forgets one.
   let watching = false;
@@ -809,12 +840,37 @@ function createBridge({ dir, client, ops = false, log = () => {}, now = Date.now
     say(`source request ${snip(msg.id)}`);
   }
 
+  // The desk (TC_DESK on): a home-channel message from an allowlisted user is one engine inbox row (source user), its
+  // Discord message id the row's source id, so a repeated delivery is one row. Anyone else's message writes nothing.
+  let downAt = -Infinity;
+  async function engineDown() {
+    if (now() - downAt < 60000) return; // one notice and one start attempt a minute
+    downAt = now();
+    try { await sendOwn(await home(), { content: 'engine not running; starting it', allowedMentions: { parse: [] } }); } catch (e) { say(`desk notice failed: ${snip(e?.message)}`); }
+    try { await desk.start(); say('desk: engine start asked'); } catch (e) { say(`desk: engine start failed: ${snip(e?.message)}`); }
+  }
+  async function deskAdd(row) {
+    let r;
+    try { r = await desk.add(row); } catch (e) { say(`desk: inbox-add failed: ${snip(e?.message)}`); return; }
+    if (!r.running) await engineDown();
+  }
+  async function onDeskMessage(msg) {
+    const uid = String(msg.author?.id);
+    if (!allowFrom().has(uid)) return;
+    const text = String(msg.content ?? '').trim().slice(0, 4000);
+    if (!text) return;
+    const ref = msg.reference?.messageId;
+    await deskAdd({ source: 'user', source_id: String(msg.id), payload: { text, message_id: String(msg.id), author_id: uid, reply_card: ref && st.desk_msgs[ref] ? st.desk_msgs[ref] : null } });
+    say(`desk message ${snip(msg.id)}`);
+  }
+  const isHome = (msg) => !ops && String(msg.channel?.id ?? msg.channelId ?? '') === String(cfg().channel ?? '');
+
   // A reply to an armed dialog message by an allowlisted user becomes one reply event; the message is disarmed.
   async function onMessage(msg) {
     track(msg);
     if (!msg || msg.author?.bot) return;
     const ref = msg.reference?.messageId;
-    if (!ref || !Object.hasOwn(st.reply_armed, ref)) return onSourceMessage(msg);
+    if (!ref || !Object.hasOwn(st.reply_armed, ref)) return desk && isHome(msg) ? onDeskMessage(msg) : onSourceMessage(msg);
     const uid = String(msg.author?.id);
     if (!allowFrom().has(uid)) return;
     const text = String(msg.content ?? '').trim().slice(0, REPLY_TEXT_MAX);
@@ -835,6 +891,12 @@ function createBridge({ dir, client, ops = false, log = () => {}, now = Date.now
       if (ops && id.startsWith('ab:ops:')) writeEvent({ type: 'rejected', what: id, user: String(i.user?.id), ts: now() });
       return;
     }
+    if (desk && !ops && deskLib.TAP_RE.test(id)) { // a desk card's button: one engine inbox row (source button), keyed by the interaction id
+      try { await i.deferUpdate(); } catch (e) { say(`ack failed: ${snip(e?.message)}`); }
+      await deskAdd({ source: 'button', source_id: String(i.id), payload: { custom_id: id, message_id: String(i.message?.id ?? ''), author_id: String(i.user?.id) } });
+      say(`desk tap ${snip(id)}`);
+      return;
+    }
     const dm = DLG_RE.exec(id);
     if (dm) return onDialogInteraction(i, id, dm);
     if (ops && id.startsWith('ab:ops:')) return onOpsInteraction(i, id);
@@ -957,7 +1019,9 @@ function main() {
     intents: [I.Guilds, I.GuildMessages, I.GuildMessageReactions, I.DirectMessages, I.DirectMessageReactions, I.MessageContent],
     partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.User],
   });
-  bridge = createBridge({ dir, client, ops: process.argv.includes('--ops'), log });
+  const isOps = process.argv.includes('--ops');
+  const desk = !isOps && process.env.TC_DESK !== '0' ? deskLib.real({ dir, tmuxCtl: process.env.TC_TMUX_CTL || path.resolve(__dirname, '../../bin/tmux-ctl') }) : null;
+  bridge = createBridge({ dir, client, ops: isOps, log, desk });
   bridge.attach();
   timer = setInterval(() => { bridge.tick().catch((e) => log(`tick error: ${scrub(e?.message)}`)); }, TICK_MS);
   setInterval(() => { bridge.watchTick().catch((e) => log(`watch error: ${scrub(e?.message)}`)); }, watch.CHECK_MS);
```

- [ ] **Step 5: README.** Add to the `What it does` list of `tools/discord-bridge/README.md`:

```markdown
- The engine desk (on unless `TC_DESK=0` in the bridge's environment; project mode only): a home-channel message from an
  allowlisted user becomes one engine inbox row (`tmux-ctl engine inbox-add --source user`, keyed by the message id) and
  an `ab:desk:` button tap one `--source button` row (keyed by the interaction id). With no engine running it posts
  `engine not running; starting it` and runs `tmux-ctl engine start --session <project>` from the session's checkout (once a
  minute at most). The engine's `card` lines in `<base>/feed/<project>.jsonl` are posted oldest first, each once
  (`bridge-state.json` `card_offset`, `desk_msgs` maps a posted message to its card for replies).
```

- [ ] **Step 6: Run** `cd tools/discord-bridge && npm ci && npm test` → every test passes.

- [ ] **Step 7: Commit** the four paths (`feat(discord-bridge): the desk's path in and its cards out`), with the attribution trailer your harness specifies.

```json:metadata
{"files": ["tools/discord-bridge/lib/desk.js", "tools/discord-bridge/test/desk.test.js", "tools/discord-bridge/bridge.js", "tools/discord-bridge/README.md"], "verifyCommand": "cd tools/discord-bridge && npm test", "acceptanceCriteria": ["a home-channel message from an allowlisted user is one `user` row keyed by its message id; a non-allowlisted user, another channel or a bot writes nothing", "with no desk (TC_DESK=0) a home-channel message writes nothing", "card lines post in file order with their buttons in rows of five; a reply to a posted card carries `reply_card: <card id>`", "a restarted bridge posts only the cards after its saved `card_offset`; a first run starts at the file's end", "a desk tap from an allowlisted user is deferred and is one `button` row keyed by the interaction id; anyone else gets `Not authorized.` and no row", "`engine not running`: the rows are still written, one `engine not running; starting it` post and one `engine start` a minute", "the start is idempotent through engine start's own guard: `real().start()` treats exit 4 (an engine already runs) as success and adds no lock of its own", "the existing bridge suite passes, including the pin that only `sendOwn` calls `.send(`"], "modelTier": "standard"}
```

### Task 9: No lead takes the Discord plugin with the desk on

**Goal:** `bin/claude-orchestrator` adds the Discord channel plugin only when `TC_DESK=0`: with the desk on the bridge owns the home channel (spec Decision 5, §4 kill switch).

**Files:**
- Modify: `bin/claude-orchestrator`
- Test: `tools/tests/test_claude_orchestrator_dc.zsh` (modify)

**Acceptance Criteria:**
- [ ] a lead started with a saved token and `TC_DESK=1` gets no Discord plugin: no `--channels`, no `DISCORD_STATE_DIR`, the caller's arguments kept; unset behaves the same
- [ ] with `TC_DESK=0` (the suites' default from Task 1) every existing check of `test_claude_orchestrator_dc.zsh` passes unchanged
- [ ] without the launcher change the four new `desk on` checks fail

**Verify:** `zsh tools/tests/test_claude_orchestrator_dc.zsh`

**Steps:**

- [ ] **Step 1: Add the failing checks** to `tools/tests/test_claude_orchestrator_dc.zsh`:

```diff
diff --git a/tools/tests/test_claude_orchestrator_dc.zsh b/tools/tests/test_claude_orchestrator_dc.zsh
index b1cf4c7..9d35c2e 100644
--- a/tools/tests/test_claude_orchestrator_dc.zsh
+++ b/tools/tests/test_claude_orchestrator_dc.zsh
@@ -41,6 +41,14 @@ check "token: no stderr"               test ! -s $S/err
 run TELEGRAM_STATE_DIR=/bogus "$L"
 check "inherited TELEGRAM_STATE_DIR cleared" test "$(<$S/tsd)" = UNSET
 
+# --- the engine desk (TC_DESK on, the default outside the suites): the bridge owns the home channel, no lead takes the plugin
+run TC_DESK=1 "$L" --continue
+check "desk on: token, still no --channels"   test "$(nch)" = 0
+check "desk on: DISCORD_STATE_DIR unset"      test "$(<$S/dsd)" = UNSET
+check "desk on: caller args kept"             grep -qx -- '--continue' $S/argv
+run env -u TC_DESK "$L"
+check "TC_DESK unset is on: no --channels"    test "$(nch)" = 0
+
 # --- idea 132: one --channels list before AB_ARGS; the trailing prompt stays last
 run "$L" --channels plugin:x "do it"
 check "caller list + prompt: one --channels" test "$(nch)" = 1
```

- [ ] **Step 2: Run** `zsh tools/tests/test_claude_orchestrator_dc.zsh` → `4 FAILED` (the `desk on` checks see one `--channels`).

- [ ] **Step 3: `bin/claude-orchestrator`:**

```diff
diff --git a/bin/claude-orchestrator b/bin/claude-orchestrator
index 096f4e2..8b4711d 100755
--- a/bin/claude-orchestrator
+++ b/bin/claude-orchestrator
@@ -32,7 +32,8 @@ set -- "${REST[@]}"
 # env: teammates must not inherit it.
 DC_ADDED=0
 unset DISCORD_STATE_DIR TELEGRAM_STATE_DIR
-if [[ "${TC_DISCORD-1}" != 0 ]]; then
+# The engine desk (TC_DESK, on unless 0) owns the home channel through the always-on bridge: no lead takes the plugin then.
+if [[ "${TC_DISCORD-1}" != 0 && "${TC_DESK-1}" == 0 ]]; then
   if [[ -z "$TMUX" || -z "$TMUX_PANE" ]]; then
     print -u2 "agent-board lead: not in tmux, so no Discord channel"
   else
```

- [ ] **Step 4: Run** it again → `ALL PASS`.

- [ ] **Step 5: Commit** both paths (`feat(lead): no Discord plugin for a lead while the engine desk owns the channel`), with the attribution trailer your harness specifies.

```json:metadata
{"files": ["bin/claude-orchestrator", "tools/tests/test_claude_orchestrator_dc.zsh"], "verifyCommand": "zsh tools/tests/test_claude_orchestrator_dc.zsh", "acceptanceCriteria": ["a lead started with a saved token and `TC_DESK=1` gets no Discord plugin: no `--channels`, no `DISCORD_STATE_DIR`, the caller's arguments kept; unset behaves the same", "with `TC_DESK=0` (the suites' default from Task 1) every existing check of `test_claude_orchestrator_dc.zsh` passes unchanged", "without the launcher change the four new `desk on` checks fail"], "modelTier": "mechanical"}
```

### Task 10: Desk end to end on a scratch tmux server

**Goal:** One zsh suite drives the real engine and CLI on a `-f /dev/null` scratch server: a `lead <ask>` row with no engine running, `engine start`, the Confirm tap, a stand-in lead typed into window claude, its question answered by a tap, its note, its close after idle, the engine's exit, the replay check, a leak check, and a read-only check against the real engine database.

**Files:**
- Test: `tools/tests/test_desk_e2e.zsh` (create)

**Acceptance Criteria:**
- [ ] every check of `test_desk_e2e.zsh` passes (16 checks; `ALL PASS`)
- [ ] real state, read-only: a `VACUUM INTO` copy of `~/.local/state/agent-board/engine/agent-board.sqlite` (when present) gets a desk status text that lists each of its specs (the plan author's run: 10 specs)
- [ ] leak check: no `tt.sqlite` appears in the real engine dir (the plan author's first draft leaked one because the lead's shell lacked `TC_ENGINE_DIR`; Task 6's seam passes it)
- [ ] the suite leaves no scratch server or engine window behind (`tt_setup`/`tt_done` of `lib.zsh`)

**Verify:** `zsh tools/tests/test_desk_e2e.zsh`

**Steps:**

The stand-in lead reads its answer line from `<engine dir>/tt.lead.jsonl` itself: the board (which types lead lines into a lead's window in production) does not run here. `wait_for` re-runs its command, so every polled value is read inside a function (`ask_done`, `at_shell`), never a `$(…)` argument evaluated once. The plan author ran this file in a scratch copy of main with Tasks 1-9 applied: `ALL PASS` in about 40 s.

- [ ] **Step 1: Create `tools/tests/test_desk_e2e.zsh`:**

```zsh
source "${0:A:h}/lib.zsh"
# The engine desk end to end on a scratch tmux server (-f /dev/null): a `lead <ask>` message written through
# `engine inbox-add` with no engine running, `engine start`, the Confirm tap, an on-demand lead (a stand-in for
# claude-orchestrator) typed into window claude, its question answered by a tap, its note, its close after idle, and the
# engine's own exit. Then one read-only check against the real engine database. Spec 2026-11-25-engine-desk-design.md §7.
tt_setup claude
zmodload zsh/datetime
CTL="$TT_REPO/bin/tmux-ctl"
export TC_DESK=1 TC_ENGINE_DIR="$TT_DIR/engine" TC_DESK_IDLE_S=2 TC_DESK_NOTE_S=60 TC_DESK_LINGER_S=5 TC_DESK_LEAD_CMD="$TT_DIR/fake-lead"
for v in TC_DESK TC_ENGINE_DIR TC_DESK_IDLE_S TC_DESK_NOTE_S TC_DESK_LINGER_S TC_DESK_LEAD_CMD; do tt set-environment -g $v "${(P)v}"; done   # the server is already up: new windows read these
FEED="$TC_STATE/feed/tt.jsonl"; LEADF="$TC_ENGINE_DIR/tt.lead.jsonl"

cat > "$TT_DIR/fake-lead" <<FAKE
#!/bin/zsh
# a stand-in on-demand lead: a status record, one question, its answer line, a note, then idle at "the prompt" until /exit
zmodload zsh/datetime
sd="\$TC_STATE/agent-status"; mkdir -p "\$sd"
rec() { print -r -- "{\"session_id\":\"fake-\$TC_DESK_LEAD\",\"pane\":\"\$TMUX_PANE\",\"state\":\"\$1\",\"since\":\$2,\"updatedAt\":\$EPOCHSECONDS}" > "\$sd/fake-\$TC_DESK_LEAD.json" }
rec busy \$EPOCHSECONDS
print -r -- "\$1" > "$TT_DIR/fake-lead.argv"
"$CTL" engine ask --lead "one spec or two?" --option one --option two --recommend two --project tt
for i in {1..120}; do grep -q 'Desk. answer: two' "$LEADF" 2>/dev/null && break; sleep 0.5; done
print -r -- "fake note for \$TC_DESK_LEAD" > "$TT_DIR/fake-note.md"
"$CTL" engine note --file "$TT_DIR/fake-note.md" --project tt
rec ready \$(( EPOCHSECONDS - 5 ))
while read -r line; do [[ "\$line" == /exit ]] && exit 0; done
FAKE
chmod +x "$TT_DIR/fake-lead"

wait_for() { local n=$1; shift; for (( i = 0; i < n * 2; i++ )); do "$@" && return 0; sleep 0.5; done; return 1 }
card() { python3 -c 'import json,sys
cs=[json.loads(l)["card"] for l in open(sys.argv[1]) if "\"kind\": \"card\"" in l or "\"kind\":\"card\"" in l]
cs=[c for c in cs if c["type"]==sys.argv[2]]
print(cs[-1]["buttons"][int(sys.argv[3])]["custom_id"] if cs else "")' "$FEED" "$1" "$2" 2>/dev/null }
has_card() { [[ -n "$(card $1 0)" ]] }
sql() { node -e 'const {DatabaseSync}=require("node:sqlite"); const d=new DatabaseSync(process.argv[1],{readOnly:true}); const r=d.prepare(process.argv[2]).get(); console.log(r?Object.values(r).join("|"):"")' "$TC_ENGINE_DIR/tt.sqlite" "$1" 2>/dev/null }
ask_done() { [[ "$(sql "SELECT state FROM lead_asks WHERE id='L1'")" == done ]] }   # re-read on every try (wait_for runs it again)
at_shell() { [[ "$(tt display -p -t '=tt:claude' '#{pane_current_command}')" == zsh ]] }
tap() { print -r -- "{\"custom_id\":\"$1\",\"message_id\":\"9\",\"author_id\":\"1\"}" | "$CTL" engine inbox-add --project tt --source button --source-id "$2" }

out="$(print -r -- '{"text":"lead plan the policies spec","message_id":"100001","author_id":"1","reply_card":null}' | "$CTL" engine inbox-add --project tt --source user --source-id 1000000001)"
check "inbox-add with no engine: added, engine not running" test "$out" = $'added\nengine not running'
check "engine start: a desk row is work"   "$CTL" engine start
check "the lead ask gets a Confirm card"   wait_for 30 has_card confirm
tap "$(card confirm 0)" 2000000001 >/dev/null
check "the on-demand lead starts in window claude, typed into its shell" wait_for 30 test -s "$TT_DIR/fake-lead.argv"
check "its argument names its brief"       grep -q '^Read .*/desk/tt/lead-L1.md and follow it\.$' "$TT_DIR/fake-lead.argv"
check "its question is a card with its options" wait_for 30 has_card question
check "the recommended option is green"    test "$(python3 -c 'import json,sys
c=[json.loads(l)["card"] for l in open(sys.argv[1]) if "desk" in l and "\"question\"" in l][-1]; print([b["style"] for b in c["buttons"]])' "$FEED")" = "[2, 3]"
tap "$(card question 1)" 2000000002 >/dev/null
check "the tap reaches the lead as [Desk] answer: two" wait_for 30 grep -q 'Desk. answer: two' "$LEADF"
check "idle with its note, the ask ends"   wait_for 60 ask_done
check "the note is stored"                 test "$(sql "SELECT note FROM lead_asks WHERE id='L1'")" = "fake note for L1"
check "window claude is back at its shell" wait_for 20 at_shell
check "a done card was posted"             grep -q 'on-demand lead done: plan the policies spec' "$FEED"
check "with nothing left the engine exits" wait_for 60 eval '! tt list-windows -t "=tt-bg:" -F "#{window_name}" 2>/dev/null | grep -qx engine'
check "leak check: no tt database in the real engine dir" test ! -e "$HOME/.local/state/agent-board/engine/tt.sqlite"
check "replay matches the live tables"     env TC_PROJECT=tt "$CTL" engine rebuild --check --project tt

# real state, read-only: a VACUUM INTO copy of the live engine database; the desk's status text lists every spec in it
REAL="$HOME/.local/state/agent-board/engine/agent-board.sqlite"
if [[ -f "$REAL" ]]; then
  res="$(node -e '
const {DatabaseSync}=require("node:sqlite"); const [src, dst, lib] = process.argv.slice(1);
new DatabaseSync(src, {readOnly: true}).exec(`VACUUM INTO '"'"'${dst}'"'"'`);
const db = new DatabaseSync(dst); const n = db.prepare("SELECT COUNT(*) AS n FROM specs").get().n;
for (const t of ["desk_cards","desk_reads","desk_state","lead_asks"]) db.exec(`CREATE TABLE IF NOT EXISTS ${t}(id TEXT, key TEXT, value TEXT, state TEXT, ask TEXT, created_at REAL)`);
const text = require(lib).statusText(db); console.log(`${n} ${text.split("\n").length - 2} ${/^(paused · )?\d+ specs?$/.test(text.split("\n")[0])}`);
' "$REAL" "$TT_DIR/real-copy.sqlite" "$TT_REPO/engine/lib/desk/actions.js" 2>/dev/null)"
  n=${res%% *}; rest=${res#* }
  check "real engine db ($n specs): status lists each one" test "${rest% *}" = "$n" -a "${res##* }" = true
else
  print "SKIP real engine db: $REAL not found"
fi
tt_done
```

- [ ] **Step 2: Run** `zsh tools/tests/test_desk_e2e.zsh; echo rc=$?` → `ALL PASS`, `rc=0`. Then `ls ~/.local/state/agent-board/engine/ | grep -c '^tt'` → `0`.

- [ ] **Step 3: Commit** `tools/tests/test_desk_e2e.zsh` (`test(engine): desk end to end on a scratch tmux server`), with the attribution trailer your harness specifies.

```json:metadata
{"files": ["tools/tests/test_desk_e2e.zsh"], "verifyCommand": "zsh tools/tests/test_desk_e2e.zsh", "acceptanceCriteria": ["every check of `test_desk_e2e.zsh` passes (16 checks; `ALL PASS`)", "real state, read-only: a `VACUUM INTO` copy of `~/.local/state/agent-board/engine/agent-board.sqlite` (when present) gets a desk status text that lists each of its specs (the plan author's run: 10 specs)", "leak check: no `tt.sqlite` appears in the real engine dir (the plan author's first draft leaked one because the lead's shell lacked `TC_ENGINE_DIR`; Task 6's seam passes it)", "the suite leaves no scratch server or engine window behind (`tt_setup`/`tt_done` of `lib.zsh`)"], "modelTier": "standard"}
```

### Task 11: Full suites green

**Goal:** The suites the spec's Testing section and the brief name are green on the branch, each verdict read from its own summary line.

**Files:**
- none (runs the suites)

**Acceptance Criteria:**
- [ ] `zsh tools/tests/all.zsh` ends with its verdict line and exits 0 or 4 (4: all pass, over the 300 s budget)
- [ ] `npm test` in `engine/` reports `# fail 0`
- [ ] `npm test` in `tools/discord-bridge/` reports `# fail 0`
- [ ] `python3 -m unittest discover -s board/tests` reports `OK`
- [ ] a red job is re-run alone before it is called red (`engine_resume.test.js` and `PaneStatusTest` are known load and live-state flakes)

**Verify:** see verifyCommand

**Steps:**

- [ ] **Step 1:** `tmux-ctl run -t 900 tests "zsh tools/tests/all.zsh; echo rc=\$?"` → its verdict line, `rc=0` or `rc=4`.
- [ ] **Step 2:** `tmux-ctl run -t 900 tests "cd engine && npm test 2>&1 | grep -E '^# (pass|fail)'; echo rc=\$?"` → `# fail 0`.
- [ ] **Step 3:** `tmux-ctl run -t 600 tests "cd tools/discord-bridge && npm ci && npm test 2>&1 | grep -E '^# (pass|fail)'"` → `# fail 0`.
- [ ] **Step 4:** `tmux-ctl run -t 900 tests "python3 -m unittest discover -s board/tests 2>&1 | tail -3; echo rc=\$?"` → `OK`, `rc=0`.
- [ ] **Step 5:** A failure: re-run that job alone (`zsh tools/tests/all.zsh --job <name>`, names as `--list` prints them) and fix only a real red. Commit any fix path-scoped with the attribution trailer your harness specifies.

```json:metadata
{"files": [], "verifyCommand": "zsh tools/tests/all.zsh; echo rc=$?", "acceptanceCriteria": ["`zsh tools/tests/all.zsh` ends with its verdict line and exits 0 or 4 (4: all pass, over the 300 s budget)", "`npm test` in `engine/` reports `# fail 0`", "`npm test` in `tools/discord-bridge/` reports `# fail 0`", "`python3 -m unittest discover -s board/tests` reports `OK`", "a red job is re-run alone before it is called red (`engine_resume.test.js` and `PaneStatusTest` are known load and live-state flakes)"], "modelTier": "mechanical"}
```

### Task 12: Real-state gate: the desk from your phone

**Goal:** With no resident lead running, from the phone, the user answers one parked spec with a button, asks `status`, and starts one `lead` ask that writes a short note and ends by itself.

> **USER-ORDERED GATE — NON-SKIPPABLE.** This task was requested by the user in the current conversation. It MUST NOT be closed by walking around it, by declaring it "verified inline", or by substituting a cheaper check. Close only after every item in `acceptanceCriteria` has been re-validated independently, with output captured.

**Files:**
- none (runs the suites)

**Acceptance Criteria:**
- [ ] before: the branch is merged to main, the lead has restarted the bridge (runbook Step 1: `tmux-ctl discord bridge stop` then `start`) so it runs the desk code, and no lead runs in the project's window `claude` (the lead checks `tmux-ctl engine status` and the window)
- [ ] a parked spec's question card shows on the phone with one button per option; the tap leaves `wait_answered` for it in `tmux-ctl engine events <spec>` and the user's chosen option in the signal
- [ ] `status` typed on the phone gets a reply card listing the specs
- [ ] `lead write a one-line note saying the desk works` gets a Confirm card; after the tap a `lead started` card, then within about 15 minutes a `lead done` card; `lead_asks` holds the note (`node -e` query on the engine database, read-only) and window `claude` is closed
- [ ] `lead ask me whether the note should say blue or green, then write a one-line note naming my answer` gets a Confirm card and, after the tap, a question card from the on-demand lead with the buttons blue and green; the tapped answer reaches the lead in window `claude` as `[Desk] answer: <option>` (`tmux capture-pane`) and the stored `lead_asks` note names it
- [ ] the close of that lead is checked against the real Claude TUI: before it, the lead ran `tmux-ctl engine done --lead` and after 10 idle minutes received `[Desk] wrap up:` in its input; after the note, the TUI is gone (a lead typed into the user's shell: `/exit` ended it and window `claude` is at a shell, `tmux capture-pane` saved; a window the desk made: its pane is closed) and no `claude` process of that lead is left (`ps`)
- [ ] the user confirms on Discord that each step worked as seen on the phone

**Verify:** `tmux-ctl engine events "$SPEC" | grep -E 'wait_answered|signal' && node -e 'const {DatabaseSync}=require("node:sqlite"); const d=new DatabaseSync(process.env.HOME+"/.local/state/agent-board/engine/agent-board.sqlite",{readOnly:true}); console.log(d.prepare("SELECT id,state,length(note) n FROM lead_asks ORDER BY created_at DESC LIMIT 1").get())'`

**Steps:**

The spec's Testing section names this check as the user's ("Real-state gate (user)"). It runs after the merge, on the live install, with the user on the phone; the lead relays the three steps on Discord, sets SPEC to the spec the user answered, and records the evidence (the events lines, the `lead_asks` row, the user's confirmation).

- [ ] **Step 1 (runbook, the lead after the merge; not the implementer):** restart the bridge so it runs the desk code: `tmux-ctl discord bridge stop` then `tmux-ctl discord bridge start` (typed by a person, `start` clears the `bridge.stopped` marker; it prints `bridge: running (pid N)`). Then check that no lead runs in window `claude`.
- [ ] **Step 2:** Ask the user to tap an option on a parked spec's card; capture `tmux-ctl engine events <spec> | tail -5`.
- [ ] **Step 3:** Ask the user to type `status`; capture the reply card line from the feed file (`grep '"kind": "card"' ~/.local/state/agent-board/feed/agent-board.jsonl | tail -1`).
- [ ] **Step 4:** Ask the user to send the `lead …` ask and tap Confirm; capture the `lead_asks` row and `tmux list-windows -t '=agent-board:'` after the done card.
- [ ] **Step 5:** After that ask's done card, ask the user to send `lead ask me whether the note should say blue or green, then write a one-line note naming my answer`, tap Confirm and tap an answer on the lead's question card. Capture `tmux capture-pane -p -J -t '=agent-board:=claude' -S -200` while the lead runs (the `[Desk] answer:` and `[Desk] wrap up:` lines in the real TUI) and again after the done card, the `lead_asks` row (`state`, `how`, `note`), and `ps -axo pid=,args= | grep '[d]esk/agent-board/lead-'`. A line that does not arrive, or an `/exit` the TUI does not take, fails the gate.
- [ ] **Step 6:** The user's confirmation on Discord.

```json:metadata
{"files": [], "verifyCommand": "tmux-ctl engine events \"$SPEC\" | grep -E 'wait_answered|signal' && node -e 'const {DatabaseSync}=require(\"node:sqlite\"); const d=new DatabaseSync(process.env.HOME+\"/.local/state/agent-board/engine/agent-board.sqlite\",{readOnly:true}); console.log(d.prepare(\"SELECT id,state,length(note) n FROM lead_asks ORDER BY created_at DESC LIMIT 1\").get())'", "acceptanceCriteria": ["before: the branch is merged to main, the lead has restarted the bridge (runbook Step 1: `tmux-ctl discord bridge stop` then `start`) so it runs the desk code, and no lead runs in the project's window `claude` (the lead checks `tmux-ctl engine status` and the window)", "a parked spec's question card shows on the phone with one button per option; the tap leaves `wait_answered` for it in `tmux-ctl engine events <spec>` and the user's chosen option in the signal", "`status` typed on the phone gets a reply card listing the specs", "`lead write a one-line note saying the desk works` gets a Confirm card; after the tap a `lead started` card, then within about 15 minutes a `lead done` card; `lead_asks` holds the note (`node -e` query on the engine database, read-only) and window `claude` is closed", "`lead ask me whether the note should say blue or green, then write a one-line note naming my answer` gets a Confirm card and, after the tap, a question card from the on-demand lead with the buttons blue and green; the tapped answer reaches the lead in window `claude` as `[Desk] answer: <option>` (`tmux capture-pane`) and the stored `lead_asks` note names it", "the close of that lead is checked against the real Claude TUI: before it, the lead ran `tmux-ctl engine done --lead` and after 10 idle minutes received `[Desk] wrap up:` in its input; after the note, the TUI is gone (a lead typed into the user's shell: `/exit` ended it and window `claude` is at a shell, `tmux capture-pane` saved; a window the desk made: its pane is closed) and no `claude` process of that lead is left (`ps`)", "the user confirms on Discord that each step worked as seen on the phone"], "modelTier": "standard", "userGate": true, "tags": ["user-gate"]}
```
