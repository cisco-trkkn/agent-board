# S4 d2 Pinned Board Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One pinned message per project with four sections (Needs you, Doing, Next, Done since you last wrote), always current, reposted by `status`, never over 1,900 characters.

**Architecture:** S4 b already pins a "Needs you" message through the `needs_you` outbox op (the desk writes it, the bridge's `drawNeedsYou` edits it, key `st.needs_you_msg`). d2 keeps that path and that key and makes the op's text the whole board: the desk renders four sections from the engine database, a `lead-board.json` the board server writes each tick, and a `user_seen_at` mark the bridge records. `status` becomes a repost flag on the same op.

**Tech Stack:** Node (engine desk, `node:test`, `node:sqlite`), Node (discord bridge, fake client tests), Python 3 `unittest` (board feed).

**Spec:** `docs/superpowers/specs/2026-12-20-s4-d2-pinned-board-design.md`

## Global Constraints

- Runner: the lead (`runner: lead`, the metrics draw), integration `mr`, push true. Each task's description in the tasks file is its brief.
- Run every command from the worktree root. Suites that take more than 2 minutes go through `tmux-ctl run -t 600 tests "(cd <worktree> && <cmd>); echo rc=$?"` (macOS has no `timeout`; `tmux-ctl run` returns its own exit code, so read the `rc=` line).
- Tests use temp dirs and `TC_STATE`; never write under `~/.local/state/agent-board`. The one real-state check (Task 10) is read-only and asserts it.
- Commit only the task's files, path-scoped (`git add <paths>`, then `git commit -m … -- <paths>`); end the message with the attribution trailer your harness specifies.
- The board's text is at most 1,900 characters after each `{{c<n>}}` jump-link token is counted as 100 (`LINK_LEN`, S4 b). Editing a message never notifies: every board send or edit carries `allowedMentions: { parse: [] }`. The board adds no ping.
- The key `needs_you_msg`, the op name `needs_you`, the hash key `needs_you_hash` and the `ab:desk:q<id>:opt:<n>` buttons of S4 b stay as built.
- No path in `docs/superpowers/improve/protected.txt` is edited by any task. `claude/orchestrator.md` is not touched.
- Metric definitions: none (no measurement task).

**User decisions (already made):**
- The user (Discord, 2026-12-20): "I always have to ask for updates because its unclear whats been worked on, what needs to be worked on and what needs me to unblock".
- Approach 1 (one pinned message on S4 b's card) was picked and the design approved by the user on 2026-12-20 (spec header). Pull, not push: the board adds no pings (spec Goal 3).

## Assumptions: where S4 b as built differs from the spec

1. The spec says the board edit is "a desk step, not an outbox op". S4 b built the pinned card as an outbox op (`engine/lib/questions/outbox.js`, drawn by `drawNeedsYou`). The plan keeps that op: the desk renders and writes it, the bridge applies it; the 30 s throttle and 10-minute heartbeat are the desk's (Task 5), and `_check` / `opCard` coalescing do not apply to it.
2. The spec says "engine stopped" is written by whoever renders, but a frozen engine renders nothing. S4 b's `engine question tick` (`board/questions.py` calls it each board tick) runs the same render with no engine, so the header is written there (Task 5).
3. Wait times are Discord `<t:…:R>` stamps (S4 b), so "rounded to 5 minutes, never edit alone" holds by construction.
4. The bridge's `createCard`/`doCard`/`opCard` stay for ops mode (spec: an ops bridge keeps its card until S4 d removes the ops side); only project mode drops `card` ops (Task 6), and only the board tick stops producing them (Task 9).
5. The heartbeat is the spec's 10 minutes and the `engine stopped` limit is also 10 minutes; they never race because the stopped header is written only by the no-engine path.
6. `desk_core.test.js` and `desk.test.js` line numbers in the spec are from before S4 b; Task 7 finds the status tests by content.

## Review Focus

- A board over the cap with many open questions: Needs you is shown first, never dropped, "+N more" with a link (Task 4, `Needs you alone over the cap shows its first lines and "+N more"`).
- `lead-board.json` missing, stale or garbled: the board still renders and says the lead side is unknown (Task 3).
- `status` typed twice in a row: one board, edited in place, and the Done list unchanged (Tasks 2 and 7).
- A pin that fails during a repost: the old board stays, no board is lost (Task 8, `a failed pin deletes the new message and keeps the old board`).
- A project with its own channel and database next to agent-board: boards never mix (Task 10).

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-20-s4-d2-pinned-board-design.md",
 "base": "60065d2ebf931a492c4b5e7824028d432188c9fb",
 "depends_on": [
  {
   "spec": "docs/superpowers/specs/2026-12-15-s4-b-one-question-table-design.md",
   "kind": "hard"
  }
 ],
 "writes": [
  {
   "path": "board/discord_feed.py",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/board.test.js",
   "mode": "create"
  },
  {
   "path": "tools/discord-bridge/bridge.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/desk/board.js",
   "mode": "create"
  },
  {
   "path": "engine/test/desk_board.test.js",
   "mode": "create"
  },
  {
   "path": "engine/lib/desk/actions.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/questions/text.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/desk/questions.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/questions/tick.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/desk/index.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/bridge.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/fake-client.js",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_feed.py",
   "mode": "modify"
  },
  {
   "path": "engine/test/desk_board_e2e.test.js",
   "mode": "create"
  },
  {
   "path": "engine/test/desk_questions.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/desk_core.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/desk_cli.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/desk_pause_words.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/desk.test.js",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_wiring.py",
   "mode": "modify"
  }
 ],
 "reads": [
  "docs/superpowers/specs/2026-12-20-s4-d2-pinned-board-design.md",
  "engine/lib/questions/store.js",
  "engine/lib/questions/outbox.js",
  "engine/lib/engine/pause.js",
  "engine/lib/engine/queue.js",
  "engine/lib/engine/integrate.js",
  "engine/lib/engine/paths.js",
  "tools/discord-bridge/lib/desk.js",
  "tools/discord-bridge/lib/state.js",
  "board/questions.py",
  "board/tc_env.py"
 ],
 "produces": [
  "pinned-board",
  "lead-board.json",
  "user_seen_at"
 ],
 "consumes": [
  "questions-table",
  "needs_you-op"
 ],
 "tests": [
  "board/tests/test_discord_feed.py",
  "engine/test/desk_board.test.js",
  "engine/test/desk_questions.test.js",
  "tools/discord-bridge/test/board.test.js",
  "engine/test/desk_core.test.js",
  "engine/test/desk_cli.test.js",
  "engine/test/desk_pause_words.test.js",
  "tools/discord-bridge/test/desk.test.js",
  "board/tests/test_discord_wiring.py",
  "engine/test/desk_board_e2e.test.js"
 ]
}
```

## Tasks

### Task 1: lead-board.json written each feed tick

**Goal:** The board server's feed tick writes `lead-board.json` in the project's Discord dir: the lead's tasks, teammates, spec floor and the lead-task completions it saw between ticks.

**Files:**
- Modify: `board/discord_feed.py`
- Test: `board/tests/test_discord_feed.py`

**Acceptance Criteria:**
- [ ] `lead_board_update(prev, record, lead_tasks, floor, now)` returns `{ts, tasks:[{id,subject,status,owner}], agents:[{window,state}], spec_floor, snapshot:{id:status}, completed:[{id,subject,ts}]}`
- [ ] a task whose status is `completed` now and was in `prev['snapshot']` with another status is appended to `completed` once, with `ts` = now; the first tick (empty `prev`) records none
- [ ] `completed` keeps at most 50 entries and drops those older than 7 days
- [ ] `tick()` writes the file with tmp-and-rename (no `.tmp` left behind) after the ops loop; a write error is printed and never stops the tick

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_discord_feed.py'` → OK

**Steps:**

- [ ] **Step 1: Write the failing tests** in `board/tests/test_discord_feed.py` (a new class at the end; `import discord_feed`, the file's existing imports stay):

```python
class LeadBoardTest(unittest.TestCase):
    TASKS = [{"id": "1", "subject": "Plan & run: a.md", "status": "in_progress", "owner": ""},
             {"id": "2", "subject": "do x", "status": "pending", "owner": "bob"}]

    def test_lead_board_lists_tasks_and_agents(self):
        doc = discord_feed.lead_board_update({}, {"agents": [{"window": "w1", "state": "working"}]}, self.TASKS, 1, 1000.0)
        self.assertEqual(doc["ts"], 1000.0)
        self.assertEqual(doc["tasks"][1], {"id": "2", "subject": "do x", "status": "pending", "owner": "bob"})
        self.assertEqual(doc["agents"], [{"window": "w1", "state": "working"}])
        self.assertEqual(doc["spec_floor"], 1)

    def test_first_tick_records_no_completion(self):
        done = [dict(self.TASKS[1], status="completed")]
        self.assertEqual(discord_feed.lead_board_update({}, {}, done, None, 1000.0)["completed"], [])

    def test_completion_between_ticks_is_recorded_once(self):
        first = discord_feed.lead_board_update({}, {}, self.TASKS, None, 1000.0)
        done = [self.TASKS[0], dict(self.TASKS[1], status="completed")]
        second = discord_feed.lead_board_update(first, {}, done, None, 1010.0)
        self.assertEqual(second["completed"], [{"id": "2", "subject": "do x", "ts": 1010.0}])
        third = discord_feed.lead_board_update(second, {}, done, None, 1020.0)
        self.assertEqual(len(third["completed"]), 1)

    def test_completed_list_is_capped_and_aged(self):
        old = {"snapshot": {}, "completed": [{"id": str(i), "subject": "s", "ts": 1000.0} for i in range(60)]}
        doc = discord_feed.lead_board_update(old, {}, [], None, 1000.0 + 8 * 86400)
        self.assertEqual(doc["completed"], [])
        fresh = {"snapshot": {}, "completed": [{"id": str(i), "subject": "s", "ts": 1000.0} for i in range(60)]}
        self.assertEqual(len(discord_feed.lead_board_update(fresh, {}, [], None, 2000.0)["completed"]), 50)

    def test_lead_board_file_is_written_by_rename(self):
        with tempfile.TemporaryDirectory() as d:
            discord_feed.write_lead_board(Path(d), {"ts": 1.0})
            self.assertEqual(sorted(os.listdir(d)), ["lead-board.json"])
            self.assertEqual(json.loads((Path(d) / "lead-board.json").read_text())["ts"], 1.0)
```

Add `import tempfile`, `import os`, `import json` and `from pathlib import Path` to the test file's imports if missing.

- [ ] **Step 2: Run them, expect FAIL** (`AttributeError: ... lead_board_update`): `python3 -B -m unittest discover -s board/tests -p 'test_discord_feed.py'`. Mutations the implementer runs once each, reports, then reverts: delete the `if t["id"] in snap` guard → `test_first_tick_records_no_completion` fails; delete the `snap[t["id"]] != "completed"` test → `test_completion_between_ticks_is_recorded_once` fails; change `[-50:]` to `[-60:]` → `test_completed_list_is_capped_and_aged` fails.

- [ ] **Step 3: Add to `board/discord_feed.py`**, after `spec_floor` (before `_queue`):

```python
LEAD_BOARD_KEEP = 50
LEAD_BOARD_DAYS = 7


def lead_board_update(prev, record, lead_tasks, floor, now):
    """The next lead-board.json document. `prev` is the file as the last tick wrote it ({} when none)."""
    tasks = [{"id": str(t.get("id", "")), "subject": str(t.get("subject", "")), "status": str(t.get("status", "")),
              "owner": str(t.get("owner") or "")} for t in (lead_tasks or []) if isinstance(t, dict)]
    snap = prev.get("snapshot") if isinstance(prev.get("snapshot"), dict) else {}
    kept = [c for c in prev.get("completed", []) if isinstance(c, dict) and now - c.get("ts", 0) <= LEAD_BOARD_DAYS * 86400]
    for t in tasks:
        if t["id"] in snap and t["status"] == "completed" and snap[t["id"]] != "completed":
            kept.append({"id": t["id"], "subject": t["subject"], "ts": now})
    agents = [{"window": str(a.get("window", "?")), "state": str(a.get("state", ""))}
              for a in (record.get("agents") or []) if isinstance(a, dict)]
    return {"ts": now, "tasks": tasks, "agents": agents, "spec_floor": floor,
            "snapshot": {t["id"]: t["status"] for t in tasks}, "completed": kept[-LEAD_BOARD_KEEP:]}


def write_lead_board(d, doc):
    """tmp-and-rename, like feed-state.json."""
    p = Path(d) / "lead-board.json"
    tmp = p.with_name(p.name + ".tmp")
    tmp.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, p)
```

In `tick()`, after the `for op in ops:` loop and before `tmp = sp.with_name(...)`:

```python
        try:
            write_lead_board(d, lead_board_update(_load(d / "lead-board.json"), record, lead_tasks or [],
                                                  st.get("spec_floor", {}).get(st.get("running_thread_key")), now))
        except (OSError, ValueError) as e:
            print(f"discord_feed: lead-board.json not written ({project}): {e}", file=sys.stderr, flush=True)
```

(`_load` already returns `{}` for a missing or bad file; `Path`, `json`, `os` and `sys` are already imported in the module.)

- [ ] **Step 4: Run the Verify command, expect PASS**, then commit: `git add board/discord_feed.py board/tests/test_discord_feed.py` and `git commit -m "feat(board): lead-board.json for the pinned board" -- board/discord_feed.py board/tests/test_discord_feed.py` (end with the attribution trailer your harness specifies).

### Task 2: bridge records user_seen_at

**Goal:** The bridge writes `user_seen_at` (epoch seconds, from the message's own timestamp) into `bridge-state.json` whenever an allowlisted user writes in the home channel or a spec thread, or taps a desk button, and not for a read-only desk command.

**Files:**
- Create: `tools/discord-bridge/test/board.test.js`
- Modify: `tools/discord-bridge/bridge.js`

**Acceptance Criteria:**
- [ ] a plain, non-empty message by an allowlisted user in the home channel, or in a thread of the project, sets `st.user_seen_at` to `msg.createdTimestamp / 1000` (`now() / 1000` when the message has none); the value never moves backwards
- [ ] `status`, `queue`, `why` and `events` (and any text `deskMatch.match` resolves to one of those four actions) leave it unchanged, so does a message by a non-allowlisted user or a bot, and one in another channel
- [ ] an allowlisted user's desk tap (`TAP_RE` or `QTAP_RE`) sets it with the tap's time; an unauthorised tap does not
- [ ] with the desk off (no `desk` handle) nothing is written; `bridge-state.json` keeps every other key (`stateLib.write` spreads `st`)

**Verify:** `(cd tools/discord-bridge && npm test)` → exit 0, `# fail 0`

**Steps:**

- [ ] **Step 1: Tests** in the new `tools/discord-bridge/test/board.test.js`; copy `setup`, `msg` and the fake desk from `test/desk.test.js` lines 13-36 (the same `createBridge` wiring with a fake `desk`), then add. Names and assertions:
  - `a plain message by an allowlisted user in the home channel sets user_seen_at`: `msg({text:'hello'})` with `createdTimestamp: 1700000100000` → `s.st().user_seen_at === 1700000100`.
  - `status, queue, why and events do not move user_seen_at`: after a first message at 1700000100000, send each of `status`, `queue`, `why alpha`, `events alpha` with later timestamps → value still `1700000100`. Mutation: drop the read-only check → this test fails.
  - `a message in a spec thread counts; one in another channel, from a stranger or from a bot does not`.
  - `a desk tap by an allowlisted user sets it; an unauthorised tap does not` (use the tap helpers of `desk.test.js` lines 83-94).
  - `an older timestamp never moves it backwards`.
  - `with no desk nothing is written`.
- [ ] **Step 2: Run** `(cd tools/discord-bridge && node --test test/board.test.js)`, expect FAIL on the missing key.
- [ ] **Step 3: Implement in `bridge.js`**: `const READ_ONLY = new Set(['status', 'queue', 'why', 'events'])` and `function markSeen(ts)` that sets `st.user_seen_at = Math.max(st.user_seen_at ?? 0, ts)` then `save()`. Call it from `onMessage` (line ~1119) for an allowlisted, non-bot, `isPlain`, non-empty message whose channel is the home channel or a thread of it (`msg.channel?.parentId === cfg().channel`; if a thread message does not reach `onMessage` today, find the handler that does, `onSourceMessage` is the one that sees thread text) unless `deskMatch.match(text, {specs: [], replyCard: null})` returns an action in `READ_ONLY` (its result's `.action`); and from `onInteraction` after the authorisation check, in the `deskTap` branch. Only when `desk` is set.
- [ ] **Step 4: Run Verify, expect PASS; commit** `feat(bridge): record user_seen_at for the pinned board` with `git add tools/discord-bridge/bridge.js tools/discord-bridge/test/board.test.js` and a path-scoped commit.

### Task 3: board sections: needs, doing, next, done

**Goal:** A pure module `engine/lib/desk/board.js` gathers the four sections of the board from the engine database, the lead's file and the bridge's mark.

**Files:**
- Create: `engine/lib/desk/board.js`
- Create: `engine/test/desk_board.test.js`
- Modify: `engine/lib/desk/actions.js`

**Acceptance Criteria:**
- [ ] `gather(db, now, {config, lead, seenAt}) -> {needs, doing, next, done}` where `needs` is `store.openRows(db)` (S4 b's table, the only source), `doing` and `next` are arrays of plain lines and `done` is `{items:[{text, ts}], total}`
- [ ] Doing: first line is the pause state from `pause.describe(db, now, config)` when there is one; then `<spec slug>: tasks <done>/<total>` for each running spec (lead tasks come from `lead`, a spec's `spec_floor` through `lead.spec_floor`), `job <id> (<window>)` for each `jobs` row in state `running`, each lead task `in_progress` that is not `Plan & run:`, and `teammates: <window> busy|idle, …` (`working` is busy)
- [ ] Next: queued specs in `queueText` order (`1. <slug>`), then `Plan & run:` lead tasks that are pending and whose spec is not in the `specs` table, then `+N other pending tasks` for the rest
- [ ] Done: specs with a `spec_done`, `fail_spec` or `spec_dropped` event whose `ts` is strictly after `seenAt` (the last 24 h when `seenAt` is null), each `<slug>: <word>` with word `failed` for an outcome `isFailure` accepts, `merged` for `/^merged/`, `MR` for `/^mr /`, `kept` for `/^kept/`, else the outcome's first word; then lead completions from `lead.completed` after the mark as `<subject>: done`; newest first
- [ ] a missing, unparsable or older-than-30-s `lead` file gives the line `lead side unknown since HH:MM` (or `lead side unknown` when there is none) at the end of Doing, and the engine sections still render; `readLead(project, now)` and `readSeen(project)` read `lead-board.json` and `bridge-state.json`'s `user_seen_at` from the project's Discord dir (the parent of `outbox.dirOf(project)`) and return null on any read error
- [ ] `actions.js` only exports `queueText`, `slug` and `activeAsk` (Task 7 deletes `statusText`); nothing else in it changes

**Verify:** `(cd engine && node --test --test-timeout=540000 test/desk_board.test.js)`

**Steps:**

- [ ] **Step 1: Tests** in `engine/test/desk_board.test.js` (build the database with the helpers of `engine/test/desk_questions.test.js` lines 1-52 and a `lead` object literal). One test per Acceptance Criteria line, named after it; the fixture is a day: three specs ended at t=100, 200, 300 (merged, `mr https://x (auto-merge set)`, `failed: tests red`), seenAt 150 → Done lists exactly the last two, newest first; seenAt 300 → none; `status` is not an input, so a test with `seenAt` unchanged after the read-only commands is Task 2's. Further tests: a spec that ended exactly at `seenAt` is not listed (mutation: `>` → `>=` fails it); a stale lead file prints `lead side unknown since 12:00` and the Doing/Next/Done lines are still present; garbage JSON in `lead-board.json` does the same.
- [ ] **Step 2: Run, expect FAIL** (cannot find `../lib/desk/board`).
- [ ] **Step 3: Implement** `gather`, `readLead`, `readSeen` in `board.js` with the signatures above. Reuse `pause.describe`, `queue`, `store.openRows`, `isFailure` from `engine/integrate.js`; export `queueText`, `slug`, `activeAsk` from `actions.js` (Task 7 deletes `statusText`). Pure except the two readers. No outbox write, no emit.
- [ ] **Step 4: Run Verify, expect PASS; commit** `feat(desk): board sections` (`git add engine/lib/desk/board.js engine/test/desk_board.test.js engine/lib/desk/actions.js`, path-scoped commit).

### Task 4: board render: 1,900-character cap and collapse

**Goal:** `board.render(data, {updated, header})` turns the gathered sections into the `needs_you` op: four sections, at most 1,900 characters, collapsing in the spec's order.

**Files:**
- Modify: `engine/lib/desk/board.js`
- Modify: `engine/lib/questions/text.js`
- Test: `engine/test/desk_board.test.js`
- Test: `engine/test/desk_questions.test.js`

**Acceptance Criteria:**
- [ ] `render(data, {updated, header, items}) -> {op:'needs_you', text, rows, full}`; `text` holds the sections in the order Needs you, Doing, Next, Done since you last wrote, prefixed by `header` when given (`engine stopped since HH:MM`) and ended by `updated HH:MM`; `rows` are S4 b's buttons (at most 4 rows, `text.needsYou` rules); `full` is the uncollapsed text
- [ ] `text.length` after replacing each `{{c<n>}}` token with `LINK_LEN` (100) characters never exceeds `CARD_MAX` = 1900
- [ ] collapse order: Done becomes `Done: <N>, <k> merged, <j> failed`; then Next becomes `Next: <N queued>`; then Doing becomes one line per item; Needs you is never collapsed; a collapsed board ends with ``send `status` for the full board``
- [ ] when Needs you alone passes the cap, the board shows its first lines, `+N more, open the board` with the link token of the first hidden row, and no other section
- [ ] `text.needsYou(items)` keeps its output for every existing `desk_questions` test; it now delegates to a new exported `text.needsLines(items, budget)` returning `{lines, rows, shown}` that `render` also uses; a question line is `<n>. <subject>: <question> · <t:R>[ link]`, and a row with an empty question shows `waits on you: <source>` instead (never blank)
- [ ] an `Nothing needs you` board still shows the other three sections

**Verify:** `(cd engine && node --test --test-timeout=540000 test/desk_board.test.js test/desk_questions.test.js)`

**Steps:**

- [ ] **Step 1: Tests** (append to `desk_board.test.js`; names): `the board has the four sections in order`; `a board over 1,900 characters collapses Done to counts first`; `then Next to counts, then Doing to one line per item`; `Needs you is never collapsed`; `Needs you alone over the cap shows its first lines and "+N more"` (30 open rows; mutation: count links as their token length instead of `LINK_LEN` → the final-length assertion fails); `an empty question shows its source as the reason`; `Nothing needs you keeps the other sections`. Every length assertion expands each `{{c<n>}}` to 100 characters first.
- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement** `render` in `board.js`, `needsLines` in `text.js`. The size loop: render all, then apply collapse steps one at a time until it fits. **Step 4: Run Verify (the whole `desk_questions` file must stay green); commit** `feat(desk): board render with collapse` (`git add` the four files, path-scoped commit).

### Task 5: desk edits the board: throttle, heartbeat, engine stopped

**Goal:** The desk's `needsYou` step renders the board from the database, the lead file and the mark, and writes the op at most once per 30 s, with a 10-minute heartbeat; with no engine running it writes the board with an `engine stopped` header after 10 minutes.

**Files:**
- Modify: `engine/lib/desk/questions.js`
- Modify: `engine/lib/questions/tick.js`
- Modify: `engine/lib/desk/index.js`
- Test: `engine/test/desk_questions.test.js`
- Test: `engine/test/desk_board.test.js`

**Acceptance Criteria:**
- [ ] `needsYou(dctx)` builds the op with `board.gather` + `board.render` (inputs `readLead(dctx.project, now)`, `readSeen(dctx.project)`, `dctx.config`) and still keeps the hash in `desk_state` key `needs_you_hash`, now over the text without its `updated HH:MM` line; an unchanged hash writes nothing
- [ ] a changed hash is written at most once per 30 s: the time of the last write is `desk_state` key `needs_you_at`; a change inside the window is written by the first later tick (the hash is stored only when the op is written); the first ever write is immediate
- [ ] while `dctx.engineRunning` is true and 10 minutes passed since `needs_you_at` with no change, the op is written again (heartbeat) with the new `updated HH:MM`
- [ ] `index.context` sets `engineRunning: true` unless given; `questions/tick.js` `context()` sets `engineRunning: false`; when it is false and `needs_you_at` is more than 10 minutes old the op's `header` is `engine stopped since HH:MM` (the time of `needs_you_at`) and it is written once (the header changes the hash); the next engine tick drops the header
- [ ] wait times are Discord `<t:…:R>` stamps (S4 b), so they refresh on the client and never cause an edit: a test ages a row by 3 minutes and asserts no op
- [ ] delivery: two renders racing (the board server's `engine question tick` and a starting engine) write whole boards, the later file wins, a repeated op is an idempotent edit; one test writes the same op twice and asserts one message
- [ ] the S4 b tests that expect an op on every change are updated to advance the clock past 30 s between changes

**Verify:** `(cd engine && node --test --test-timeout=540000 test/desk_questions.test.js test/desk_board.test.js test/desk_core.test.js)`

**Steps:**

- [ ] **Step 1: Tests** (in `desk_questions.test.js`, using its clock helper): `a change inside 30 s waits for the first tick after it`; `no change, no op`; `a heartbeat every 10 minutes while the engine runs` (mutation: drop the heartbeat branch → fails); `with no engine the header says engine stopped after 10 minutes, once` (mutation: compare `>=` 5 minutes → the 'not before 10 minutes' assertion fails); `a minute of aging writes nothing`.
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement** in `questions.js` (`needsYou`), `tick.js` and `index.js` as the criteria say; the desk write stays `outbox.write(dctx.project, op)` and the state write stays one `emit("question", {step: "q_needs_you", rows: [["desk_state", …]]})` (a new `needs_you_at` row beside the hash row). Keep the try/catch around ping and needsYou in `tick`. **Step 4: Run Verify; commit** `feat(desk): the Needs you op becomes the board`.

### Task 6: bridge: the board replaces the old status card

**Goal:** In project mode the bridge deletes the old status card message the first time it draws a `needs_you` op, ignores `card` ops, and keeps `needs_you_msg` as the one board message.

**Files:**
- Modify: `tools/discord-bridge/bridge.js`
- Modify: `tools/discord-bridge/test/bridge.test.js`
- Modify: `tools/discord-bridge/test/fake-client.js`
- Test: `tools/discord-bridge/test/board.test.js`

**Acceptance Criteria:**
- [ ] `drawNeedsYou` (project mode, `ops` false): after the board message is edited or sent and pinned, when `st.card_message_id` is set, that message is deleted (a 10008 `Unknown Message` is fine), `card_message_id` and `card_pinned` are cleared, once; `needs_you_msg` is untouched (kept key, S4 b)
- [ ] a `card` op in project mode is consumed (its file removed) and sends nothing; in ops mode `opCard`, `createCard` and `doCard` behave as today
- [ ] an op whose text is over 2000 characters is cut by `needsYouText` as today; edits carry `allowedMentions: { parse: [] }`
- [ ] the tests that drive `card` ops through a project-mode bridge (`bridge.test.js` lines ~137-200, ~593, ~1087) now use `setup({ ops: true })`; one new test in `board.test.js` pins the migration: a state with `card_message_id: 'm9'` and a `needs_you` op → one edit or send of the board, one delete of `m9`, state has no `card_message_id`
- [ ] the fake client records `delete` calls on messages (add to `fake-client.js` if absent)

**Verify:** `(cd tools/discord-bridge && npm test)` → exit 0, `# fail 0`

**Steps:**

- [ ] **Step 1: Tests** in `board.test.js`: `the first board draw deletes the old status card and forgets its id`; `the second draw deletes nothing`; `a card op in project mode sends nothing`; `a card op in ops mode still creates and edits` (mutation: delete the `ops` check in the new drop → the ops test fails). **Step 2: Run, expect FAIL. Step 3: Implement** in `bridge.js` (`drawNeedsYou`, the `handlers.card` entry). **Step 4: Run Verify; commit** `feat(bridge): the board replaces the status card`.

### Task 7: status reposts the board (desk side)

**Goal:** `status` no longer replies with text: the desk writes a `needs_you` op with `repost: true` and the full board text; a second `status` within 30 s edits in place.

**Files:**
- Modify: `engine/lib/desk/index.js`
- Modify: `engine/lib/desk/questions.js`
- Modify: `engine/lib/desk/actions.js`
- Test: `engine/test/desk_core.test.js`
- Test: `engine/test/desk_cli.test.js`
- Test: `engine/test/desk_pause_words.test.js`
- Test: `engine/test/desk_board.test.js`
- Test: `tools/discord-bridge/test/desk.test.js`

**Acceptance Criteria:**
- [ ] in `respond`, action `status` writes the board with `questions.repost(dctx)` and posts no reply card; the `desk` event keeps the steps `message` then `action` (with `action: 'status'`)
- [ ] `repost(dctx)` writes `{...op, repost: true, full}` to the outbox regardless of the hash and throttle, and records `desk_state` key `board_repost_at`; when it is less than 30 s after the last repost it writes the same op without `repost` (edit in place) and without touching the mark
- [ ] `status` does not change `user_seen_at` (the bridge, Task 2) and is not given a Confirm card
- [ ] with no `dctx.project` (a bare desk pass) `status` still replies with a card holding the board's full text, so the engine tests that run without a project stay meaningful
- [ ] `statusText` and `readText`'s status case are deleted; `statusText`'s pause and spec lines now live in Doing and Next (Task 3); `queue`, `events` and `why` replies are unchanged
- [ ] the existing status tests are updated, not deleted: `desk_core.test.js` lines 68, 178, 189, 613, 639, 780 assert the board op or the fallback card instead of the old text; `desk.test.js` lines 43, 129, 137, 180, 365 are rechecked and changed only where they assert the status text; `desk_cli.test.js` (sends `status` as input from line 41) and `desk_pause_words.test.js` (line 98, which names the `statusText` mutation) are rechecked and green

**Verify:** `(cd engine && node --test --test-timeout=540000 test/desk_core.test.js test/desk_cli.test.js test/desk_pause_words.test.js test/desk_board.test.js test/desk_questions.test.js) && (cd tools/discord-bridge && npm test)`

**Steps:**

- [ ] **Step 1: Tests**: `status writes a repost op and no reply card`; `a second status inside 30 s edits in place`; `a status 31 s later reposts again` (mutation: drop the 30 s check → the middle test fails); `status without a project replies with the board's full text`; the updated tests above.
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement** `repost` in `questions.js` (shares the render path of Task 5), the `status` branch in `respond`, delete `statusText`; grep `statusText` first: `engine/lib/engine/watchdog/act.js` has its own unrelated function of that name and stays. **Step 4: Run Verify; commit** `feat(desk): status reposts the board`.

### Task 8: bridge: repost mechanics

**Goal:** On a `needs_you` op with `repost: true` the bridge sends the new board, pins it, records it, unpins and deletes the old one, and deletes the pin notices; a failed pin deletes the new message and keeps the old board.

**Files:**
- Modify: `tools/discord-bridge/bridge.js`
- Modify: `tools/discord-bridge/test/fake-client.js`
- Test: `tools/discord-bridge/test/board.test.js`

**Acceptance Criteria:**
- [ ] order: 1 send (no mention: `allowedMentions: { parse: [] }`) and pin; 2 `st.needs_you_msg` = the new id, saved; 3 unpin and delete the old message; 4 delete the system notice the pin posted (a bot message of type 6, `MessageType.ChannelPinnedMessage`, found with `ch.messages.fetch({ after: <new id>, limit: 5 })`, checked with `msg.type === 6` and `msg.reference?.messageId === <new id>`)
- [ ] when the op's `full` is longer than its `text` the new message carries `full` as a `board.md` attachment (the `spillOut` file mechanism, removed after the send)
- [ ] pin failure (the pin call rejects): the new message is deleted, `needs_you_msg` stays the old id, one line `couldn't pin the board; the old one stays` is sent to the home channel, `pinFailed` logs once
- [ ] a failure after step 1 leaves two boards at worst: the next op edits the id recorded in step 2; a repost op processed twice (crash before its file was removed) ends with one board, because step 3 deletes whatever `needs_you_msg` held
- [ ] an old message already deleted by hand (10008) does not fail the repost
- [ ] with no old message (`needs_you_msg` unset) it sends and pins only
- [ ] a stranger's or the lead's own messages in the five fetched are never deleted: only type 6 referencing the new id

**Verify:** `(cd tools/discord-bridge && npm test)` → exit 0, `# fail 0`

**Steps:**

- [ ] **Step 1: Tests** in `board.test.js`, `fake-client.js` extended so a pin on a message posts a type-6 history entry (`ch.history`, with `type: 6`, `reference.messageId`, `delete()` recording a `delete` call), and `pin` can be made to fail (`_maybeFail('pin')`): `a repost sends, pins, records, then unpins and deletes the old board`; `the pin notice is deleted and a stranger's message in the same window is not`; `a failed pin deletes the new message and keeps the old board`; `a repost processed twice leaves one board`; `a missing old message does not fail it`; `full text is attached as board.md`. Mutation: skip the `reference.messageId` check → the stranger test fails. Probe run for the type number: `node -e "console.log(require('discord.js').MessageType.ChannelPinnedMessage)"` in the main checkout's `tools/discord-bridge` printed `6` (discord.js 14.28.1; the worktree has no `node_modules`, the bridge tests do not need it).
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement** in `drawNeedsYou` (a `repost` branch) with `spillOut` for `full`. **Step 4: Run Verify; commit** `feat(bridge): repost the board on status`. The bot needs Manage Messages for steps 3-4 (spec Constraints): a delete that fails with a permission error is logged once like `pinFailed` and does not undo the repost.

### Task 9: remove the project status card from the board tick

**Goal:** The board server no longer renders or sends the project status card; the presence line stays.

**Files:**
- Modify: `board/discord_feed.py`
- Modify: `board/tests/test_discord_feed.py`
- Test: `board/tests/test_discord_wiring.py`

**Acceptance Criteria:**
- [ ] `render_card`, `card_op_due`, `CARD_EVERY` and the `card` ops of `tick()` are deleted from `discord_feed.py`; the `card_text` and `card_ts` state keys are no longer written; `_check` still accepts the `card` shape (the ops bridge's `discord_ops.py` writes it)
- [ ] `presence_op_due` and the presence op are unchanged; `spec_progress`, `spec_floor` and `_queue` stay if any other module imports them (grep first; remove only what nothing uses)
- [ ] the tests of the deleted functions are deleted; a new test asserts that a feed tick for a project with a channel writes no `card` op and still writes the presence op and `lead-board.json`
- [ ] every other board test suite stays green: `python3 -m unittest discover -s board/tests`

**Verify:** `python3 -m unittest discover -s board/tests`

**Steps:**

- [ ] **Step 1: Test** `test_tick_writes_no_card_op` (a tempdir project with a `bridge.json`; mutation: put `card_op_due` back → fails). **Step 2: Run, expect FAIL. Step 3: Delete the three names and their call, grep for leftover users. Step 4: Run Verify (takes several minutes: use `tmux-ctl run -t 600`); commit** `refactor(board): the status card is replaced by the pinned board`.

### Task 10: e2e: fixture day, second project, real state

**Goal:** End-to-end tests prove the board on two projects and an aged fixture, and one read-only render against the user's real engine database.

**Files:**
- Create: `engine/test/desk_board_e2e.test.js`
- Test: `engine/test/desk_board_e2e.test.js`

**Acceptance Criteria:**
- [ ] fixture day: a database with specs ending before and after midnight, one open S4 b question of each source (hold, park, lead, permission), two teammates and three lead tasks (one completing between two `lead-board.json` writes); `user_seen_at` between the specs: the board's Done holds exactly the specs after it, `status` leaves `bridge-state.json` untouched, the missed-between-ticks lead completion is absent, and the answered question's line is gone
- [ ] second project: two project dirs (own `bridge.json`, own engine database under a temp `TC_STATE`) each render their own board to their own outbox; neither shows the other's questions
- [ ] no engine: `engine question tick` (`tick.run` with `running: () => false`) on the fixture after 11 minutes writes the `engine stopped since HH:MM` header; with `running: () => true` that path writes nothing
- [ ] size: a fixture with 25 open questions, 8 queued specs and 12 done specs renders at most 1,900 characters after link expansion, and with 40 questions it ends with `+N more`
- [ ] real state, read-only: when `~/.local/state/agent-board/engine/agent-board.sqlite` exists, open it with `new DatabaseSync(path, { readOnly: true })`, run `board.gather` and `board.render` on it, assert the text is at most 1,900 characters and every open question row of that database appears or is counted in `+N more`, and print the line count; the test is skipped (and says so) when the file is absent; it writes nothing, so a before-and-after `stat` of the file and its `-wal` in the test asserts unchanged mtimes
- [ ] leak check: no file is created under the real `~/.local/state/agent-board` by the other tests (they use `TC_STATE` and `TMUX=` unset as `desk_questions.test.js` does)

**Verify:** `(cd engine && node --test --test-timeout=540000 test/desk_board_e2e.test.js)`

**Steps:**

- [ ] **Step 1: Write the tests** from the Acceptance Criteria (helpers copied from `desk_questions.test.js`, which seeds a database, the clock and `TC_STATE`). **Step 2: Run, expect them to pass or show a real defect** in Tasks 3-7: fix the defect in its module, not in the test. **Step 3: Run the whole acceptance command of the spec**: `cd engine && node --test --test-timeout=540000 test/desk_*.test.js`, `(cd tools/discord-bridge && npm test)`, `python3 -m unittest discover -s board/tests` (run the last two through `tmux-ctl run -t 600`). **Step 4: Commit** `test(desk): board end to end`.

## Self-review

- Spec coverage: Goals 1-4 (Tasks 3-5, 7, 8), Needs-you reasons (Task 4), Done mark and exactness (Tasks 1-3), refresh and throttle (Task 5), size (Task 4), `status` (Tasks 7-8), old card and migration (Tasks 6, 9), other projects (Task 10), acceptance and the status-test updates (Tasks 7, 10). Non-goals untouched.
- Interfaces named in later tasks match: `board.gather`, `board.render`, `readLead`, `readSeen`, `text.needsLines`, `questions.repost`, `dctx.engineRunning`, desk_state keys `needs_you_hash`, `needs_you_at`, `board_repost_at`, bridge key `user_seen_at`.
- Consumers (rule 7): the bridge consumes outbox files in filename order; the board op is a whole-state edit, so a repeated or out-of-order file ends on the newest write (Task 5 test), and a repeated repost leaves one board (Task 8 test).
