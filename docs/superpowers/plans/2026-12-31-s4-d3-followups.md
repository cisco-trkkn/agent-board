# S4 d3 Follow-up Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the eleven defects left from S4 d3's live runs and final review.

**Architecture:** Eleven small, separate fixes in the engine (JS), the board (Python), the Discord bridge (JS) and `tmux-ctl` (zsh), plus one contract test suite. No new component. Tasks that share a file are chained by `blockedBy`; the rest are independent.

**Tech Stack:** Node (`node --test`), Python 3.9+ (`unittest`), zsh with a scratch tmux server.

**Spec:** docs/superpowers/specs/2026-12-31-s4-d3-followups-design.md

## Global Constraints

- No test makes a real Discord call, reads a real token, or reads or writes live state: scratch `TC_STATE` and `HOME`, fake clients, local servers only.
- Nothing ever answers the "Trust this folder?" dialog for the user.
- Typed Discord text never approves a hold.
- User-facing texts say what happened and what to do next, and quote no tool output.
- Python runs on 3.9 (CI). Check with `/usr/bin/python3` when a change uses newer syntax or library calls.
- Line numbers in the diagnoses are of commit 3effac23; the code files are the same at this plan's base.
- The repo is public: no other project's or client's name in code, tests or commits.
- Do not restart, stop or signal the live engine, board, bridge or any session.
- Run test files that do not depend on each other at the same time, in one call.

**User decisions (already made):**
- 2026-12-31: the single slash-command list is its own spec, not part of this plan.
- 2026-12-31, approved: `engine start --project X` starts in X's session; `/status` and `/approvals` say the session is closed and open questions stay listed; a new channel goes to `Bots`, else the agent-board channel's category, else the top level.

## Review Focus

- A lead answers the trust dialog just as rule 6 ticks: it is not killed in the seconds before its session exists (Task 1).
- The user taps the button and types the answer to the same card: one answer, one event (Task 2).
- `engine start --project X` while the caller's own engine runs: X starts, the caller's is untouched (Task 3).
- The bot may not manage the `Bots` category: the channel is still created, still private (Task 4).
- A spare is released while its project is in fact using the bot: refused (Task 6).

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-31-s4-d3-followups-design.md",
 "base": "2e576616f47ff48aaff733ffb4281f5b819f8f2e",
 "depends_on": [],
 "writes": [
  {
   "path": "bin/tmux-ctl",
   "mode": "modify"
  },
  {
   "path": "board/discord_commands.py",
   "mode": "modify"
  },
  {
   "path": "board/discord_feed.py",
   "mode": "modify"
  },
  {
   "path": "board/discord_ideas.py",
   "mode": "modify"
  },
  {
   "path": "board/discord_spares.py",
   "mode": "modify"
  },
  {
   "path": "board/discord_views.py",
   "mode": "modify"
  },
  {
   "path": "board/newproject.py",
   "mode": "modify"
  },
  {
   "path": "board/server.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_commands.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_feed.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_ideas_shared.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_spares.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_views.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_newproject.py",
   "mode": "modify"
  },
  {
   "path": "claude/plugin/skills/new-bot/SKILL.md",
   "mode": "modify"
  },
  {
   "path": "engine/lib/desk/index.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/watchdog/rule6.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/desk_qtap.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/watchdog_rule6.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/README.md",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/bridge.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/lib/commands.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/lib/state.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/board.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/bridge.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/commands.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/newproject.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/outbox.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/lib/discord.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_ctl_discord_spare.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_engine_start.zsh",
   "mode": "modify"
  }
 ],
 "reads": [
  "board/scout_fetch.py"
 ],
 "produces": [
  "tmux-ctl discord spare release"
 ],
 "consumes": [],
 "tests": [
  "board/tests/test_discord_commands.py",
  "board/tests/test_discord_feed.py",
  "board/tests/test_discord_ideas_shared.py",
  "board/tests/test_discord_spares.py",
  "board/tests/test_discord_views.py",
  "board/tests/test_newproject.py",
  "engine/test/desk_qtap.test.js",
  "engine/test/watchdog_rule6.test.js",
  "tools/discord-bridge/test/board.test.js",
  "tools/discord-bridge/test/bridge.test.js",
  "tools/discord-bridge/test/commands.test.js",
  "tools/discord-bridge/test/newproject.test.js",
  "tools/discord-bridge/test/outbox.test.js",
  "tools/tests/test_ctl_discord_spare.zsh",
  "tools/tests/test_engine_start.zsh"
 ]
}
```

---

### Task 1: Rule 6 spares a lead at the trust dialog

**Goal:** The watchdog never restarts a new lead that is waiting for the user at a dialog.

**Diagnosis:** /Users/francisco.ruiz/agent-board/.claude/reports/2026-12-31-followups-diagnosis.diag-engine.md lines 6-44 (read it first: root cause, evidence, fix)

**Files:**
- Modify: `engine/lib/engine/watchdog/rule6.js`
- Test: `engine/test/watchdog_rule6.test.js`

**Acceptance Criteria:**
- [ ] A lead with `state: "question"` or `"permission"`, no `session_id` and no `context_tokens`, started `S+1` ago and ticked for several `S`: nothing fires, no kill, no key
- [ ] The same lead turned `{state: "prompt", session_id: null}` is not restarted by the next tick, and gets a full `r6_transcript_s` from the answer
- [ ] A lead that has a `session_id` and shows a dialog is timed as before (the existing `{state: "question"}` test stays unchanged and green)
- [ ] Nothing in the change sends a key to a pane

**Verify:** `env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test engine/test/watchdog_rule6.test.js` → exit 0, no failures

**Steps:**

- [ ] **Step 1:** Write the two cases of the first two criteria; run them; the first fails with a `restart` fired.
- [ ] **Step 2:** In `rule6.check`, before the existing prompt exemption: for a lead whose state is `question` or `permission` with neither `session_id` nor `context_tokens`, set the pane's IDLE mark to its start and `continue`. Update the header comment.
- [ ] **Step 3:** Mutation: drop the `!row.session_id` condition; the existing question test must fail. Restore it.
- [ ] **Step 4:** Run the Verify command, then commit only this task's files as `fix(engine): rule 6 leaves a lead at a startup dialog alone`, ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule6.js", "engine/test/watchdog_rule6.test.js"], "verifyCommand": "env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test engine/test/watchdog_rule6.test.js", "acceptanceCriteria": ["A lead with `state: \"question\"` or `\"permission\"`, no `session_id` and no `context_tokens`, started `S+1` ago and ticked for several `S`: nothing fires, no kill, no key", "The same lead turned `{state: \"prompt\", session_id: null}` is not restarted by the next tick, and gets a full `r6_transcript_s` from the answer", "A lead that has a `session_id` and shows a dialog is timed as before (the existing `{state: \"question\"}` test stays unchanged and green)", "Nothing in the change sends a key to a pane"], "modelTier": "standard"}
```

### Task 2: A typed option answers a board question card

**Goal:** Typing an option as a reply to a board or lead question card does what its button does.

**Diagnosis:** /Users/francisco.ruiz/agent-board/.claude/reports/2026-12-31-followups-diagnosis.diag-engine.md lines 46-73 (read it first: root cause, evidence, fix)

**Files:**
- Modify: `engine/lib/desk/index.js`
- Test: `engine/test/desk_qtap.test.js`

**Acceptance Criteria:**
- [ ] Typed `Allow` replying to a question-table card answers the row with `allow` and replies `answered q1 (demo · w1): allow`
- [ ] A lead row's typed reply writes the `question_answered` event with the same `lead_line` a tap writes
- [ ] A typed reply to a closed row replies its closed line; a second typed reply does not overwrite the answer
- [ ] A repeated or concurrent delivery (typed reply and tap for one card) stores one answer and one event
- [ ] Cards backed by a wait (hold, park) take their old path: typed text does not approve a hold; the existing tests stay green
- [ ] A reply to a card with no question row still answers `state changed; ask again`

**Verify:** `env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test engine/test/desk_qtap.test.js` → exit 0, no failures

**Steps:**

- [ ] **Step 1:** Write the cases above in the file's `mk()` harness (typed rows need `source: "user"`, `kind: "message"`); the first fails with `state changed; ask again`.
- [ ] **Step 2:** Move the body of `onQuestionTap` after its row lookup into `answerQuestion(dctx, q, option, authorId, rowId)`, which also sets `dctx.about` from the row's spec and thread. In `onMessage`, when an option is typed and `replyCard.wait === null`, look up `SELECT * FROM questions WHERE card=?` and call it, before the wait check.
- [ ] **Step 3:** Run every desk test file: `env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test engine/test/desk_*.test.js`.
- [ ] **Step 4:** Run the Verify command, then commit only this task's files as `fix(engine): a typed reply answers a board question card`, ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/desk/index.js", "engine/test/desk_qtap.test.js"], "verifyCommand": "env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test engine/test/desk_qtap.test.js", "acceptanceCriteria": ["Typed `Allow` replying to a question-table card answers the row with `allow` and replies `answered q1 (demo · w1): allow`", "A lead row's typed reply writes the `question_answered` event with the same `lead_line` a tap writes", "A typed reply to a closed row replies its closed line; a second typed reply does not overwrite the answer", "A repeated or concurrent delivery (typed reply and tap for one card) stores one answer and one event", "Cards backed by a wait (hold, park) take their old path: typed text does not approve a hold; the existing tests stay green", "A reply to a card with no question row still answers `state changed; ask again`"], "modelTier": "standard"}
```

### Task 3: engine start honours the named project

**Goal:** `tmux-ctl engine start --project X` (or `--session X`) starts X's engine in X's session and checkout.

**Diagnosis:** /Users/francisco.ruiz/agent-board/.claude/reports/2026-12-31-followups-diagnosis.diag-engine.md lines 75-112 (read it first: root cause, evidence, fix)

**Files:**
- Modify: `bin/tmux-ctl`
- Test: `tools/tests/test_engine_start.zsh`

**Acceptance Criteria:**
- [ ] From session `tt`, `engine start --project pj` opens the window in `pj-bg`; node gets `TC_PROJECT=pj TC_SESSION=pj`; the window's cwd is pj's checkout; `tt-bg` gets no engine window
- [ ] `engine start --session pj` inside tmux does the same
- [ ] `--project nosuch` exits non-zero and names the session; nothing starts
- [ ] `--session a --project b` is refused with a usage line
- [ ] `--project tt` from `tt`, `--here`, and the outside-tmux call with `--session` behave as before
- [ ] An engine window in the caller's session does not make the call exit 4 for another project

**Verify:** `zsh tools/tests/test_engine_start.zsh` → exit 0, no failures

**Steps:**

- [ ] **Step 1:** Write the cases above next to the existing ones; the first fails because the window opens in `tt-bg`.
- [ ] **Step 2:** In the `engine start` branch read `--project` too (it stays in `eargs`). Target: `--session`, else `--project`. When the target differs from the caller's project, or `$TMUX` is empty, resolve it as the outside-tmux branch does (session exists, first window's pane in a git checkout), set `SESSION`, `MAIN`, `FEEDKEY` and `BG` from it, and `cd` to that checkout before the preflight and the window. Keep the cwd check for outside-tmux calls.
- [ ] **Step 3:** Update the command's usage comment at the top of `bin/tmux-ctl` when it no longer matches.
- [ ] **Step 4:** Run the Verify command, then commit only this task's files as `fix(tmux-ctl): engine start --project starts in that project's session`, ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["bin/tmux-ctl", "tools/tests/test_engine_start.zsh"], "verifyCommand": "zsh tools/tests/test_engine_start.zsh", "acceptanceCriteria": ["From session `tt`, `engine start --project pj` opens the window in `pj-bg`; node gets `TC_PROJECT=pj TC_SESSION=pj`; the window's cwd is pj's checkout; `tt-bg` gets no engine window", "`engine start --session pj` inside tmux does the same", "`--project nosuch` exits non-zero and names the session; nothing starts", "`--session a --project b` is refused with a usage line", "`--project tt` from `tt`, `--here`, and the outside-tmux call with `--session` behave as before", "An engine window in the caller's session does not make the call exit 4 for another project"], "modelTier": "standard"}
```

### Task 4: A new project's channel goes into the Bots category

**Goal:** `create_channel` puts the new private channel in the right category.

**Diagnosis:** /Users/francisco.ruiz/agent-board/.claude/reports/2026-12-31-followups-diagnosis.diag-discord.md section "Item 3" (read it first: root cause, evidence, fix)

**Files:**
- Modify: `tools/discord-bridge/bridge.js`
- Test: `tools/discord-bridge/test/newproject.test.js`

**Acceptance Criteria:**
- [ ] With a type-4 channel named `Bots` (any case) in the guild list, the create body has its id as `parent_id`
- [ ] Without one, `parent_id` is the parent of the agent-board home channel; without that either, the body has no `parent_id`
- [ ] When Discord refuses for missing permissions and a `parent_id` was sent, one retry goes out without it; any other error is not retried
- [ ] The permission overwrites are the same in all cases, so the channel stays private
- [ ] The path that adapts an existing channel is unchanged
- [ ] A repeated `create_channel` op does not create a second channel (the existing guard's test stays green)

**Verify:** `node --test tools/discord-bridge/test/newproject.test.js` → exit 0, no failures

**Steps:**

- [ ] **Step 1:** Write the cases on the fake client; the first fails because the body has no `parent_id`.
- [ ] **Step 2:** In `opCreateChannel`, pick the category from the channel list it already fetched and add `parent_id`; add the single retry.
- [ ] **Step 3:** Mutation: remove the retry's `parent_id` condition; the "not retried" case must fail. Restore it.
- [ ] **Step 4:** Run the Verify command, then commit only this task's files as `fix(discord): a new project's channel goes into the Bots category`, ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["tools/discord-bridge/bridge.js", "tools/discord-bridge/test/newproject.test.js"], "verifyCommand": "node --test tools/discord-bridge/test/newproject.test.js", "acceptanceCriteria": ["With a type-4 channel named `Bots` (any case) in the guild list, the create body has its id as `parent_id`", "Without one, `parent_id` is the parent of the agent-board home channel; without that either, the body has no `parent_id`", "When Discord refuses for missing permissions and a `parent_id` was sent, one retry goes out without it; any other error is not retried", "The permission overwrites are the same in all cases, so the channel stays private", "The path that adapts an existing channel is unchanged", "A repeated `create_channel` op does not create a second channel (the existing guard's test stays green)"], "modelTier": "standard"}
```

### Task 5: The views say when the agent-board session is closed

**Goal:** With the `agent-board` session closed, `/status` and `/approvals` say so.

**Diagnosis:** /Users/francisco.ruiz/agent-board/.claude/reports/2026-12-31-followups-diagnosis.diag-engine.md lines 165-193 and /Users/francisco.ruiz/agent-board/.claude/reports/2026-12-31-followups-diagnosis.diag-discord.md section "Item 10" (read it first: root cause, evidence, fix)

**Files:**
- Modify: `board/discord_views.py`
- Modify: `board/server.py`
- Modify: `tools/discord-bridge/lib/commands.js`
- Test: `board/tests/test_discord_views.py`
- Test: `tools/discord-bridge/test/commands.test.js`

**Acceptance Criteria:**
- [ ] `discord_views.write(..., closed=("agent-board",))` writes `status` `**agent-board** · session closed` and an `approvals` entry with `closed: true` and the open question rows
- [ ] `server.shared_tick` passes the project `sessionless_host(records)` returns, and nothing when it returns None
- [ ] `/approvals` with a closed entry starts `The agent-board session is closed.`, lists the open rows, and never says `No open decisions.` alone
- [ ] With the session open the texts are byte-identical to today's
- [ ] `test_discord_views.py` has a case for a thread dialog whose message id is only in the bridge's `posts`, and it finds the link (the `of_key` fallback stays; the case that puts a gate key in `posts`, which the bridge never does, is replaced)

**Verify:** `python3 -m unittest discover -s board/tests -p test_discord_views.py && node --test tools/discord-bridge/test/commands.test.js` → exit 0, no failures

**Steps:**

- [ ] **Step 1:** Write the closed-host cases in both files; they fail with `No status for agent-board.` and `Board data not available yet.`.
- [ ] **Step 2:** Add the keyword `closed=()` to `write` and `_build`; pass it from `shared_tick`; read `entry.closed` in `approvalsText`.
- [ ] **Step 3:** Replace the gate-key `posts` case with the thread-dialog case. Mutation: delete the `posts` fallback in `of_key`; the case must fail. Restore it.
- [ ] **Step 4:** Run the server tests that cover `shared_tick`: find them with `grep -ln shared_tick board/tests/*.py`.
- [ ] **Step 5:** Run the Verify command, then commit only this task's files as `fix(board): /status and /approvals say when the session is closed`, ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/discord_views.py", "board/server.py", "tools/discord-bridge/lib/commands.js", "board/tests/test_discord_views.py", "tools/discord-bridge/test/commands.test.js"], "verifyCommand": "python3 -m unittest discover -s board/tests -p test_discord_views.py && node --test tools/discord-bridge/test/commands.test.js", "acceptanceCriteria": ["`discord_views.write(..., closed=(\"agent-board\",))` writes `status` `**agent-board** · session closed` and an `approvals` entry with `closed: true` and the open question rows", "`server.shared_tick` passes the project `sessionless_host(records)` returns, and nothing when it returns None", "`/approvals` with a closed entry starts `The agent-board session is closed.`, lists the open rows, and never says `No open decisions.` alone", "With the session open the texts are byte-identical to today's", "`test_discord_views.py` has a case for a thread dialog whose message id is only in the bridge's `posts`, and it finds the link (the `of_key` fallback stays; the case that puts a gate key in `posts`, which the bridge never does, is replaced)"], "modelTier": "standard", "oneDeliverable": "one behaviour, written by the board and shown by the bridge"}
```

### Task 6: A claimed spare bot can be released

**Blocked by:** Task 3

**Goal:** `tmux-ctl discord spare release <name>` frees a spare left claimed by an abandoned setup.

**Diagnosis:** /Users/francisco.ruiz/agent-board/.claude/reports/2026-12-31-followups-diagnosis.diag-discord.md section "Item 8" (read it first: root cause, evidence, fix)

**Files:**
- Modify: `board/discord_spares.py`
- Modify: `tools/lib/discord.zsh`
- Modify: `bin/tmux-ctl`
- Modify: `claude/plugin/skills/new-bot/SKILL.md`
- Test: `board/tests/test_discord_spares.py`
- Test: `tools/tests/test_ctl_discord_spare.zsh`

**Acceptance Criteria:**
- [ ] `unclaim(name)` turns a `claimed` spare into `state: ok, project: ""` under the store's lock; it can then be claimed again
- [ ] Refused, with nothing changed, when the project's saved token equals the spare's: the text says the bot is in use by that project
- [ ] Refused while that project's setup has its `bot` step `running`
- [ ] Refused for a spare that is `ok` or `bad`, and for an unknown name
- [ ] The verb accepts exactly one spare name, and no output holds a token
- [ ] Usage texts and the `new-bot` skill name the verb

**Verify:** `python3 -m unittest discover -s board/tests -p test_discord_spares.py && zsh tools/tests/test_ctl_discord_spare.zsh` → exit 0, no failures

**Steps:**

- [ ] **Step 1:** Write claim, release, claim again and the refusals in Python, then the verb in the zsh test; RED: `unclaim` does not exist.
- [ ] **Step 2:** Implement `unclaim(name)`. The Python `release` already means delete and keeps its name and callers; only the command's verb is `release`. Wire `_command`, `_dc_spare`, `_dc_usage` and the header line of `bin/tmux-ctl`.
- [ ] **Step 3:** Mutation: remove the saved-token refusal; its test must fail. Restore it.
- [ ] **Step 4:** Run the Verify command, then commit only this task's files as `feat(discord): release a claimed spare bot`, ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/discord_spares.py", "tools/lib/discord.zsh", "bin/tmux-ctl", "claude/plugin/skills/new-bot/SKILL.md", "board/tests/test_discord_spares.py", "tools/tests/test_ctl_discord_spare.zsh"], "verifyCommand": "python3 -m unittest discover -s board/tests -p test_discord_spares.py && zsh tools/tests/test_ctl_discord_spare.zsh", "acceptanceCriteria": ["`unclaim(name)` turns a `claimed` spare into `state: ok, project: \"\"` under the store's lock; it can then be claimed again", "Refused, with nothing changed, when the project's saved token equals the spare's: the text says the bot is in use by that project", "Refused while that project's setup has its `bot` step `running`", "Refused for a spare that is `ok` or `bad`, and for an unknown name", "The verb accepts exactly one spare name, and no output holds a token", "Usage texts and the `new-bot` skill name the verb"], "modelTier": "standard", "oneDeliverable": "one command, from the store to its usage text"}
```

### Task 7: spare add asks Discord before it takes the lock

**Blocked by:** Task 6

**Goal:** `spare add` never holds the store's lock during a Discord call.

**Diagnosis:** /Users/francisco.ruiz/agent-board/.claude/reports/2026-12-31-followups-diagnosis.diag-discord.md section "Item 11" (read it first: root cause, evidence, fix)

**Files:**
- Modify: `board/discord_spares.py`
- Test: `board/tests/test_discord_spares.py`

**Acceptance Criteria:**
- [ ] With a saved project token that does not decode locally, the fake `_http` finds the store's lock free during its call
- [ ] The check that the bot is unused still runs under the lock (`test_the_project_check_runs_under_the_stores_lock` unchanged and green)
- [ ] A token saved between the two steps that does not decode refuses the add with a text that says to try again
- [ ] Two adds of one bot at the same time leave one spare

**Verify:** `python3 -m unittest discover -s board/tests -p test_discord_spares.py` → exit 0, no failures

**Steps:**

- [ ] **Step 1:** Write the lock probe for a `zzzz.x.y` token; it fails with the lock held.
- [ ] **Step 2:** Resolve every saved token to its bot id before the lock (`{token: bot_id}`); `_project_of(bot_id, cache)` re-reads the tokens under the lock, uses the cache and decodes new ones locally only.
- [ ] **Step 3:** Run the Verify command, then commit only this task's files as `fix(discord): spare add makes no Discord call under the lock`, ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/discord_spares.py", "board/tests/test_discord_spares.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p test_discord_spares.py", "acceptanceCriteria": ["With a saved project token that does not decode locally, the fake `_http` finds the store's lock free during its call", "The check that the bot is unused still runs under the lock (`test_the_project_check_runs_under_the_stores_lock` unchanged and green)", "A token saved between the two steps that does not decode refuses the add with a text that says to try again", "Two adds of one bot at the same time leave one spare"], "modelTier": "standard"}
```

### Task 8: /ideas with no lead is audited and closed

**Goal:** `/ideas` without a running lead writes one audit row and sends one message.

**Diagnosis:** /Users/francisco.ruiz/agent-board/.claude/reports/2026-12-31-followups-diagnosis.diag-engine.md lines 195-230 (read it first: root cause, evidence, fix)

**Files:**
- Modify: `board/discord_ideas.py`
- Modify: `board/discord_commands.py`
- Test: `board/tests/test_discord_commands.py`
- Test: `board/tests/test_discord_ideas_shared.py`

**Acceptance Criteria:**
- [ ] `/ideas` with an `add_line` that raises `NoLead` returns `no lead running` and writes exactly one audit row
- [ ] Its request is `closed`, and `discord_ideas.expire(now + 200)` posts nothing
- [ ] Any other failure of `add_line` also closes the request and still raises
- [ ] With a lead running the flow is unchanged

**Verify:** `python3 -m unittest discover -s board/tests -p test_discord_commands.py && python3 -m unittest discover -s board/tests -p test_discord_ideas_shared.py` → exit 0, no failures

**Steps:**

- [ ] **Step 1:** Write the `NoLead` case; it fails with no audit row and an `open` request.
- [ ] **Step 2:** In `request`, close the request under the lock when `add_line` fails. `discord_controls` imports `discord_ideas`: catch `RuntimeError` or pass a wrapper in, no import cycle.
- [ ] **Step 3:** Run the Verify command, then commit only this task's files as `fix(discord): /ideas without a lead is audited and closed`, ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/discord_ideas.py", "board/discord_commands.py", "board/tests/test_discord_commands.py", "board/tests/test_discord_ideas_shared.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p test_discord_commands.py && python3 -m unittest discover -s board/tests -p test_discord_ideas_shared.py", "acceptanceCriteria": ["`/ideas` with an `add_line` that raises `NoLead` returns `no lead running` and writes exactly one audit row", "Its request is `closed`, and `discord_ideas.expire(now + 200)` posts nothing", "Any other failure of `add_line` also closes the request and still raises", "With a lead running the flow is unchanged"], "modelTier": "standard"}
```

### Task 9: /lead restart names a closed session

**Blocked by:** Task 8

**Goal:** `/lead restart` with a closed session says so instead of showing a tool error.

**Diagnosis:** /Users/francisco.ruiz/agent-board/.claude/reports/2026-12-31-followups-diagnosis.diag-engine.md lines 206-228 (read it first: root cause, evidence, fix)

**Files:**
- Modify: `board/discord_commands.py`
- Test: `board/tests/test_discord_commands.py`

**Acceptance Criteria:**
- [ ] With no tmux session for the project, the reply is ``the <project> session is closed; open it with `agent-board dev` and retry``, the result is `no session`, and `run` is never called
- [ ] With the session open and no lead pane, the restart runs as today
- [ ] One audit row is written in both cases

**Verify:** `python3 -m unittest discover -s board/tests -p test_discord_commands.py` → exit 0, no failures

**Steps:**

- [ ] **Step 1:** Write the closed-session case; it fails because `run` is called. Give the existing `no claude window` case a fake tmux that reports the session as present.
- [ ] **Step 2:** In `_lead_event`, for `restart` with no lead found, check `has-session -t =<project>` first.
- [ ] **Step 3:** Run the Verify command, then commit only this task's files as `fix(discord): /lead restart says when the session is closed`, ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/discord_commands.py", "board/tests/test_discord_commands.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p test_discord_commands.py", "acceptanceCriteria": ["With no tmux session for the project, the reply is ``the <project> session is closed; open it with `agent-board dev` and retry``, the result is `no session`, and `run` is never called", "With the session open and no lead pane, the restart runs as today", "One audit row is written in both cases"], "modelTier": "standard"}
```

### Task 10: _http follows no redirect

**Goal:** The bot token is never sent to a host a redirect names.

**Diagnosis:** /Users/francisco.ruiz/agent-board/.claude/reports/2026-12-31-followups-diagnosis.diag-discord.md section "Item 14" (read it first: root cause, evidence, fix)

**Files:**
- Modify: `board/newproject.py`
- Test: `board/tests/test_newproject.py`

**Acceptance Criteria:**
- [ ] Two local servers: the API answers 302 to the second; the second receives no request, and `_http` returns `(302, None)`
- [ ] The same holds for 301, 303, 307 and 308, for GET and PATCH
- [ ] Certificate checking is the same as before (the same SSL context)
- [ ] A 200, a 4xx and a network failure return what they returned before

**Verify:** `python3 -m unittest discover -s board/tests -p test_newproject.py && python3 -m unittest discover -s board/tests -p test_discord_spares.py` → exit 0, no failures

**Steps:**

- [ ] **Step 1:** Write the redirect cases with a fake token; they fail with the token received by the second server. Run them once with `/usr/bin/python3` too (3.9, as CI).
- [ ] **Step 2:** Build an opener with a redirect handler whose `redirect_request` returns `None` (the pattern in `board/scout_fetch.py:49-53`; difference: here a 3xx is returned as a status, never followed by hand). Check for tests that patch `urllib.request.urlopen`.
- [ ] **Step 3:** Run the Verify command, then commit only this task's files as `fix(discord): the bot token does not follow redirects`, ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/newproject.py", "board/tests/test_newproject.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p test_newproject.py && python3 -m unittest discover -s board/tests -p test_discord_spares.py", "acceptanceCriteria": ["Two local servers: the API answers 302 to the second; the second receives no request, and `_http` returns `(302, None)`", "The same holds for 301, 303, 307 and 308, for GET and PATCH", "Certificate checking is the same as before (the same SSL context)", "A 200, a 4xx and a network failure return what they returned before"], "modelTier": "standard"}
```

### Task 11: Remove the unused card and approval ops

**Blocked by:** Task 4

**Goal:** The outbox no longer accepts two operations nothing produces.

**Diagnosis:** /Users/francisco.ruiz/agent-board/.claude/reports/2026-12-31-followups-diagnosis.diag-discord.md section "Item 13" (read it first: root cause, evidence, fix)

**Files:**
- Modify: `board/discord_feed.py`
- Modify: `tools/discord-bridge/bridge.js`
- Modify: `tools/discord-bridge/lib/state.js`
- Modify: `tools/discord-bridge/README.md`
- Test: `board/tests/test_discord_feed.py`
- Test: `tools/discord-bridge/test/bridge.test.js`
- Test: `tools/discord-bridge/test/board.test.js`
- Test: `tools/discord-bridge/test/outbox.test.js`

**Acceptance Criteria:**
- [ ] The feed's validator refuses `card` and `approval`
- [ ] A leftover file with such an op moves to `failed/` as `invalid op`, and the bridge goes on with the next file
- [ ] `dropOldCard` and the `decision` post's key and merge key stay
- [ ] `grep -rnE "op[\"']?\s*:\s*[\"'](card|approval)" board bin engine tools claude` hits only tests that assert the refusal

**Verify:** `python3 -m unittest discover -s board/tests -p test_discord_feed.py && node --test tools/discord-bridge/test/bridge.test.js tools/discord-bridge/test/board.test.js tools/discord-bridge/test/outbox.test.js` → exit 0, no failures

**Steps:**

- [ ] **Step 1:** Move both ops into `test_validation`'s bad list; it fails because they are accepted.
- [ ] **Step 2:** Remove the shapes, `APPROVAL_KINDS`, the approval check and their part of `_enforce_cap`; `dropOld` and its two handler entries; the `approvals: {}` default; the README sentence.
- [ ] **Step 3:** Delete or adapt only the tests the diagnosis names; tests that used `card` as a sample op use another valid op and keep their assertions.
- [ ] **Step 4:** Run the Verify command, then commit only this task's files as `refactor(discord): drop the card and approval outbox ops`, ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/discord_feed.py", "tools/discord-bridge/bridge.js", "tools/discord-bridge/lib/state.js", "tools/discord-bridge/README.md", "board/tests/test_discord_feed.py", "tools/discord-bridge/test/bridge.test.js", "tools/discord-bridge/test/board.test.js", "tools/discord-bridge/test/outbox.test.js"], "verifyCommand": "python3 -m unittest discover -s board/tests -p test_discord_feed.py && node --test tools/discord-bridge/test/bridge.test.js tools/discord-bridge/test/board.test.js tools/discord-bridge/test/outbox.test.js", "acceptanceCriteria": ["The feed's validator refuses `card` and `approval`", "A leftover file with such an op moves to `failed/` as `invalid op`, and the bridge goes on with the next file", "`dropOldCard` and the `decision` post's key and merge key stay", "`grep -rnE \"op[\\\"']?\\s*:\\s*[\\\"'](card|approval)\" board bin engine tools claude` hits only tests that assert the refusal"], "modelTier": "standard"}
```

### Task 12: Round-trip tests join the Python and JS sides

**Blocked by:** Task 4, Task 5, Task 11

**Goal:** A renamed key in `views.json`, `create_channel` or `np_result` fails a test.

**Diagnosis:** /Users/francisco.ruiz/agent-board/.claude/reports/2026-12-31-followups-diagnosis.diag-discord.md section "Item 6" (read it first: root cause, evidence, fix)

**Files:**
- Test: `tools/discord-bridge/test/commands.test.js`
- Test: `tools/discord-bridge/test/newproject.test.js`

**Acceptance Criteria:**
- [ ] The real `discord_views.write` (a `python3 -I` child with scratch `TC_STATE` and `HOME`) feeds the real `commands.handle` for `/status`, `/queue`, `/tasks`, `/approvals` and `/lead status`, with an open and a closed project
- [ ] The real step machine's `create_channel` op, left in a scratch outbox, is run by the real bridge on the fake client, and its real event file makes `newproject.on_result` mark the channel step `done`; the same for `channel_overwrite`
- [ ] Each contract is shown to fail once by renaming one key in the writer; the report quotes the three failures, and the renames are reverted
- [ ] The tests read no live state and need no `node_modules`

**Verify:** `node --test tools/discord-bridge/test/commands.test.js tools/discord-bridge/test/newproject.test.js` → exit 0, no failures

**Steps:**

- [ ] **Step 1:** Write the views round trip, then the new-project round trip (fake `_http`, `_run` and `_spawn` in the Python driver). They pass at once, so prove each by the rename.
- [ ] **Step 2:** Keep each test under 5 seconds.
- [ ] **Step 3:** Run the Verify command, then commit only this task's files as `test(discord): join the Python writers and the bridge's readers`, ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["tools/discord-bridge/test/commands.test.js", "tools/discord-bridge/test/newproject.test.js"], "verifyCommand": "node --test tools/discord-bridge/test/commands.test.js tools/discord-bridge/test/newproject.test.js", "acceptanceCriteria": ["The real `discord_views.write` (a `python3 -I` child with scratch `TC_STATE` and `HOME`) feeds the real `commands.handle` for `/status`, `/queue`, `/tasks`, `/approvals` and `/lead status`, with an open and a closed project", "The real step machine's `create_channel` op, left in a scratch outbox, is run by the real bridge on the fake client, and its real event file makes `newproject.on_result` mark the channel step `done`; the same for `channel_overwrite`", "Each contract is shown to fail once by renaming one key in the writer; the report quotes the three failures, and the renames are reverted", "The tests read no live state and need no `node_modules`"], "modelTier": "standard", "oneDeliverable": "one contract suite, tests only"}
```

## After the last task

The final whole-plan review, then the changed files' tests by name and `zsh tools/tests/all.zsh --tier fast`, then the PR. The
live check of Tasks 1 and 4 happens with the user on the next real `/new-project` and does not hold the PR.
