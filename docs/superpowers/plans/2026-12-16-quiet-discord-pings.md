# Quiet Discord Pings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Discord ping (an @-mention) means "you must tap something": only needs-you, engine holds and approvals, a failed spec and a latched weekly pace alert ping; everything else is silent, and silent lines stay out of the home channel while a spec runs.

**Architecture:** All in the board. The notifier's tier table (`board/discord_feed.py` `NOTIFY_TIERS`) drops every kind but `needs_you` and `weekly_pace` from the ping tiers; the feed's `ops_for_events` skips a silent line that has no thread while the engine has the queue; the notifier (`board/notify.py`) latches the weekly pace per 15 points of usage; and the overview gains an `engine_busy` field so the lead-idle condition stops firing while the engine runs the queue.

**Tech Stack:** Python 3 standard library, `unittest`.

**Spec:** `docs/superpowers/specs/2026-12-16-quiet-discord-pings-design.md`

**Runs after S4 b.** S4 b (branch `s4-b-one-question-table`, plan `docs/superpowers/plans/2026-12-16-s4-b-one-question-table.md`) is queued ahead of this plan and also edits `board/discord_feed.py` (the op whitelist `_check` and the outbox cap) and the bridge. This plan is written against `main` at c33094f4 and uses none of S4 b's new symbols. Task 1 starts by re-reading `board/discord_feed.py` on the branch the engine gives it: where S4 b moved a block this plan quotes, apply the same change at the same symbol.

**S1 may merge before or after this plan runs.** S1 (branch `s1-engine-owns-panes`, checked at 05599575, not merged when this plan was written) deletes `board/watch.py` and, from `board/notify.py`, the `lead_idle` condition and every night-watch kind (`weekly_pace`, `teammate_gone`, `teammate_silent`, `awake_dropped`, with `PACE_MARGIN`). The engine watchdog's rules 1 and 8 replace lead-idle and standstill. S1 has no weekly pace rule anywhere, the watchdog included. Tasks 1, 2 and 4 start with the same check: `grep -c '"lead_idle"' board/notify.py`. A count of 1 or more means S1 has not merged, so follow **variant A** (main as of c33094f4). A count of 0 means S1 has merged, so follow **variant B**:
- Task 1 sets the same tiers on S1's smaller `NOTIFY_TIERS`. S1 has already deleted the watch tests that variant A edits.
- Task 2 applies "never while the engine has the queue" to watchdog rule 1's lead row (`engine/lib/engine/watchdog/rule1.js`) instead of `notify.py`'s `lead_idle`.
- Task 4 re-adds the `weekly_pace` condition (queue mode, `PACE_MARGIN = 15`) to `board/notify.py` together with the latch. The user asked for the rule explicitly, so it must exist after both specs land, whichever merges first (lead decision, 2026-12-16).
- Task 5's replay expects the same single 71% ping either way.

The plan author ran variant B's code for Tasks 1, 3, 4 and 5 on a scratch checkout of S1 at 05599575. Every test passed, including S1's own `board/tests/test_notify.py` after Task 4's edit to it.

**If this plan merges first, S1's merge must keep this plan's rules.** That means the weekly pace condition and its latch in `board/notify.py` (S1's deletion of `_watch_conditions` must leave `weekly_pace`, `PACE_MARGIN`, `PACE_STEP` and the latch in place), the ping-only `NOTIFY_TIERS`, the `engine_busy` skip in `ops_for_events`, and `engine_pause.busy`. S1 should also apply Task 2's variant-B change to rule 1 at its own merge. The lead briefs S1's merge on this.

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-16-quiet-discord-pings-design.md",
 "base": "c33094f400f9b6648c13d808ea570b99bdc9ead1",
 "depends_on": [{"spec": "docs/superpowers/specs/2026-12-15-s4-b-one-question-table-design.md", "kind": "soft", "interface": "none: S4 b runs first and edits board/discord_feed.py; this plan re-reads it and uses no S4 b symbol"}],
 "writes": [
  {"path": "board/discord_feed.py", "mode": "modify"},
  {"path": "board/notify.py", "mode": "modify"},
  {"path": "board/engine_pause.py", "mode": "modify"},
  {"path": "board/overview.py", "mode": "modify"},
  {"path": "board/tests/test_quiet_pings.py", "mode": "create"},
  {"path": "board/tests/test_notify_pace.py", "mode": "create"},
  {"path": "board/tests/fixtures/quiet_pings/feed-2026-12-16.jsonl", "mode": "create"},
  {"path": "board/tests/test_discord_wiring.py", "mode": "modify"},
  {"path": "board/tests/test_notify_watch.py", "mode": "modify"},
  {"path": "board/tests/test_watch_limit.py", "mode": "modify"},
  {"path": "board/tests/test_watch_runs.py", "mode": "modify"},
  {"path": "board/tests/test_watch_stall.py", "mode": "modify"},
  {"path": "board/tests/test_engine_pause.py", "mode": "modify"},
  {"path": "board/tests/test_overview.py", "mode": "modify"},
  {"path": "board/tests/test_overview_watch.py", "mode": "modify"},
  {"path": "board/tests/test_notify.py", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule1.js", "mode": "create"},
  {"path": "engine/test/watchdog_rule1.test.js", "mode": "create"}
 ],
 "reads": ["board/watch.py", "board/tc_env.py", "board/engine_lines.py", "engine/lib/engine/cli.js", "engine/lib/engine/core.js", "engine/lib/engine/queue.js", "engine/lib/engine/feed.js"],
 "produces": ["engine_pause.busy", "overview record engine_busy", "notify.PACE_STEP"],
 "consumes": [],
 "tests": ["board/tests/test_quiet_pings.py", "board/tests/test_notify_pace.py", "board/tests/test_engine_pause.py", "board/tests/test_overview.py", "board/tests/test_overview_watch.py", "board/tests/test_discord_wiring.py", "board/tests/test_notify_watch.py", "board/tests/test_watch_limit.py", "board/tests/test_watch_runs.py", "board/tests/test_watch_stall.py"]}
```

## Global Constraints

- A ping is an outbox `post` op with `mention_user: true`. After this plan, the notifier and watch kinds that ping are exactly `needs_you` (tier `decision`) and `weekly_pace` (tier `critical`). Engine lines keep their tiers from `engine/lib/engine/feed.js`: `fail_spec`/`engine_error` (critical) and `park`/`awaiting_you`/`stale_wait` (decision) still ping, and a `spec_outcome` whose text starts with `failed` is still forced critical.
- Silent kinds (tier `progress`): `test_failed`, `failing`, `stuck`, `teammate_gone`, `teammate_silent`, `awake_dropped`, `run_overdue`, `stall`, `standstill`, `limit_hold`, `watch`, `plan_done`. `lead_idle`, `context`, `usage` stay `routine` (card only, never posted).
- A silent post goes to its own `thread_key`, else the running spec's thread (`state["running_thread_key"]`), else the home channel, except that while the engine has the project's queue (`state["engine_busy"]`) a silent post with no thread is not sent. `report_written` is exempt (it always goes home).
- Weekly pace: `PACE_STEP = 15`. After a ping at usage U, no ping until usage ≥ U + 15, even if the condition clears and returns; a new 7-day window (usage or elapsed share lower than the latch's) clears the latch; a project already ahead of pace at the first overview seeds the latch without a ping. The latch is in memory (a board restart re-seeds it).
- No live Discord posts in tests: every test uses a temp `TC_STATE` (and a temp `TC_ENGINE_DIR` where the engine dir is read). Never write under `~/.local/state`.
- `TC_DISCORD_ALERTS=0` and `TC_NOTIFY=0` keep their meaning; no new settings.
- Run every command from the worktree root. The full board suite takes several minutes: give it `tmux-ctl run -t 1200 tests "…; echo rc=$?"` or a Bash call with `timeout: 600000`. macOS has no `timeout` command.
- Commit only the task's files, path-scoped (`git add <paths>` then `git commit -m … -- <paths>`); end the message with the attribution trailer your harness specifies.
- No path in `docs/superpowers/improve/protected.txt` is edited.

**User decisions (already made):**
- the user (Discord, 2026-12-16 17:06Z): "Weekly pace pings once every 15% otherwise go" (spec header).
- Approach 1, tier table only, all in the board (spec, Approaches).

## Choices this plan makes where the spec leaves them open

- `context`, `usage` and `lead_idle` stay `routine` (card only). The spec lists `context` and `usage` among the "silent in the thread" kinds, but they post nothing today; making them `progress` would add posts, against the spec's goal. No ping either way.
- Engine per-job lines (`job_done`, `review`) carry no thread key: the board has threads only for the lead's `Plan & run:` tasks. While the engine has the queue and no lead spec runs, they (and every other silent line with no thread) are not posted; when no engine runs they go to the home channel unpinged, as today.
- The weekly pace alert keeps its `critical` tier, so its post keeps the ❌ icon of a critical line; only silent lines lose ❌.
- A weekly pace condition held back by the latch posts nothing (no silent line).
- Why `lead_idle` arrived with a mention (the spec's question): `board/watch.py` posts its own alert for `lead_idle` with kind `watch`, which `NOTIFY_TIERS` maps to `critical` (feed lines 2026-12-16 16:44:53Z: `lead_idle routine` then `watch critical`). Task 1 makes `watch` silent; Task 2 removes the condition itself while the engine has the queue.
- Why `engine_quiet` did not hold (evidence for Task 2, to confirm): `engine_pause.quiet()` is true only while the engine is paused or stopped by the user; at 16:44Z the engine (pid 28592, `engine.js start --here`) was running S1 c unpaused (`agent-board.pause.json`: `"paused": false`). Nothing in the record says "the engine has the queue".

## Review Focus

- The 74% weekly pace after a 72% ping, with the margin flapping in between: no ping (Task 4, `test_flapping_margin_pings_once_per_15_points`).
- The weekly pace held continuously from 80% to 87% with no flap: pings at 87% (Task 4, same test; the old edge rule would not).
- A new week whose usage passes the old latch's: pings (Task 4, `test_a_new_week_clears_the_latch`).
- A failed spec or a needs-you while the engine runs and no thread exists: still pings, in the home channel (Task 3, `test_pings_survive_a_busy_engine`).
- An engine process alive with a finished queue: `engine_busy` is false, so lead_idle still fires (Task 2, acceptance criterion and test).

---

### Task 1: Ping-only tier table for notifier and watch kinds

**Goal:** `NOTIFY_TIERS` gives a ping tier only to `needs_you` and `weekly_pace`; every other notifier and watch kind becomes a silent `progress` line (or stays `routine`).

**Files:**
- Modify: `board/discord_feed.py` (the `NOTIFY_TIERS` block, line 728 on main)
- Create: `board/tests/test_quiet_pings.py`
- Modify: `board/tests/test_discord_wiring.py:518`, and in variant A only (S1 deletes these files): `board/tests/test_notify_watch.py:88-89`, `board/tests/test_watch_limit.py:296`, `board/tests/test_watch_runs.py:356`, `board/tests/test_watch_stall.py:108-111`

**Acceptance Criteria:**
- [ ] For every key of `NOTIFY_TIERS`, `ops_for_events` on one event of that kind yields a `mention_user: true` op only for `needs_you` and `weekly_pace`.
- [ ] No op of a silent kind has text starting with `❌`.
- [ ] Every kind in `notify.KINDS` has a `NOTIFY_TIERS` entry.
- [ ] The existing tier tests assert the new tiers and pass (five in variant A; only `test_discord_wiring.py` in variant B).

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_quiet_pings.py' && python3 -m unittest discover -s board/tests -p 'test_discord_*.py' && python3 -m unittest discover -s board/tests -p 'test_*notify*.py' && { [ ! -e board/tests/test_watch.py ] || python3 -m unittest discover -s board/tests -p 'test_watch*.py'; }` → every run ends `OK`

**Steps:**

- [ ] **Step 0: Re-read after S4 b and check for S1.** Run `git log --oneline -5 -- board/discord_feed.py` and read `board/discord_feed.py` from `# ---- board wiring` to the end. The `NOTIFY_TIERS` block below is quoted from main at c33094f4. If S4 b changed it, replace whatever `NOTIFY_TIERS` is now with the new block and keep any kind S4 b added at its own tier (report it). Then run `grep -c '"lead_idle"' board/notify.py`: 1 or more is **variant A**, 0 is **variant B** (S1 merged; see the plan header). Report which variant you followed.

- [ ] **Step 1: Write the failing test** `board/tests/test_quiet_pings.py` (Task 5 appends a second class to this file; the extra imports are for it):

```python
"""Quiet Discord pings (spec 2026-12-16-quiet-discord-pings-design.md): a ping (mention_user) means the user must tap
something. Only needs_you and weekly_pace ping among the notifier and watch kinds; every other kind is silent."""
import json
import os
import re
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

import discord_feed as df  # noqa: E402
import notify  # noqa: E402
import tc_env  # noqa: E402

PING_KINDS = {"needs_you", "weekly_pace"}


def ev(kind, refs=None):
    return {"ts": 1.0, "project": "p", "spec": "", "kind": kind, "tier": df.NOTIFY_TIERS.get(kind, "routine"),
            "text": f"p: {kind} text", "refs": refs or {}}


class TierTest(unittest.TestCase):
    def test_every_notify_kind_has_a_tier(self):
        self.assertLessEqual(set(notify.KINDS), set(df.NOTIFY_TIERS))

    def test_only_needs_you_and_weekly_pace_ping(self):
        # mutation: set "test_failed" back to "critical" in NOTIFY_TIERS -> test_failed mentions, this fails
        for kind in df.NOTIFY_TIERS:
            ops = df.ops_for_events([ev(kind)], {})
            mentions = [o for o in ops if o.get("mention_user")]
            self.assertEqual(bool(mentions), kind in PING_KINDS, kind)

    def test_silent_kinds_carry_no_failed_icon(self):
        for kind in set(df.NOTIFY_TIERS) - PING_KINDS:
            for o in df.ops_for_events([ev(kind)], {}):
                self.assertFalse(o["text"].startswith("❌"), (kind, o["text"]))

    def test_silent_kinds_go_to_the_running_thread(self):
        for kind in ("test_failed", "failing", "stuck", "teammate_gone"):
            ops = df.ops_for_events([ev(kind, {"thread_key": "7"})], {"running_thread_key": "7"})
            self.assertEqual([(o["op"], o.get("thread_key"), o["mention_user"]) for o in ops], [("post", "7", False)], kind)


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run it to see it fail**

Run: `python3 -m unittest discover -s board/tests -p 'test_quiet_pings.py'`
Expected: FAIL in `test_only_needs_you_and_weekly_pace_ping` (`test_failed` mentions), `test_silent_kinds_carry_no_failed_icon` and `test_silent_kinds_go_to_the_running_thread`.

- [ ] **Step 3: Replace the `NOTIFY_TIERS` block in `board/discord_feed.py`**

Old:

```python
NOTIFY_TIERS = {"needs_you": "decision", "test_failed": "critical", "failing": "critical", "stuck": "critical",
                "plan_done": "progress", "lead_idle": "routine", "context": "routine", "usage": "routine",
                "teammate_gone": "critical", "teammate_silent": "critical", "awake_dropped": "critical", "weekly_pace": "critical",
                "watch": "critical", "run_overdue": "critical", "stall": "critical", "standstill": "critical", "limit_hold": "critical"}
```

New:

```python
# A ping (mention_user) means the user must tap something (spec 2026-12-16-quiet-discord-pings-design.md): needs_you and
# weekly_pace (latched per 15 points in notify.Notifier) ping; every other kind is a silent progress line or card-only.
NOTIFY_TIERS = {"needs_you": "decision", "weekly_pace": "critical",
                "test_failed": "progress", "failing": "progress", "stuck": "progress", "plan_done": "progress",
                "teammate_gone": "progress", "teammate_silent": "progress", "awake_dropped": "progress",
                "watch": "progress", "run_overdue": "progress", "stall": "progress", "standstill": "progress",
                "limit_hold": "progress", "lead_idle": "routine", "context": "routine", "usage": "routine"}
```

**Variant B** (S1 merged): S1's block has no `watch`, `run_overdue`, `stall` or `standstill` (its last line is `"limit_hold": "critical"}`). Replace the whole S1 `NOTIFY_TIERS` block with the new block minus those four entries, so the line `"watch": "progress", "run_overdue": "progress", "stall": "progress", "standstill": "progress",` is left out.

- [ ] **Step 4: Update the tests that pin the old tiers** (each is an exact one-place replacement). In variant B only the `test_discord_wiring.py` edit applies, because S1 deleted the other four files:

`board/tests/test_discord_wiring.py` (in `test_tiers`):

```python
                         {"needs_you": "decision", "test_failed": "critical", "failing": "critical", "stuck": "critical",
```
→
```python
                         {"needs_you": "decision", "test_failed": "progress", "failing": "progress", "stuck": "progress",
```

`board/tests/test_notify_watch.py` (in `test_kinds_and_feed_tiers`):

```python
            self.assertEqual(discord_feed.NOTIFY_TIERS[k], "critical")
        self.assertEqual(discord_feed.NOTIFY_TIERS["watch"], "critical")
```
→
```python
            self.assertEqual(discord_feed.NOTIFY_TIERS[k], "critical" if k == "weekly_pace" else "progress")
        self.assertEqual(discord_feed.NOTIFY_TIERS["watch"], "progress")
```

`board/tests/test_watch_limit.py`: `self.assertEqual(discord_feed.NOTIFY_TIERS["limit_hold"], "critical")` → `self.assertEqual(discord_feed.NOTIFY_TIERS["limit_hold"], "progress")`

`board/tests/test_watch_runs.py`: `self.assertEqual(discord_feed.NOTIFY_TIERS["run_overdue"], "critical")` → `self.assertEqual(discord_feed.NOTIFY_TIERS["run_overdue"], "progress")`

`board/tests/test_watch_stall.py`:

```python
    def test_stall_kinds_are_critical_notify_kinds(self):
        for k in ("stall", "standstill"):
            self.assertIn(k, notify.KINDS)
            self.assertEqual(discord_feed.NOTIFY_TIERS[k], "critical")
```
→
```python
    def test_stall_kinds_are_silent_notify_kinds(self):
        for k in ("stall", "standstill"):
            self.assertIn(k, notify.KINDS)
            self.assertEqual(discord_feed.NOTIFY_TIERS[k], "progress")
```

- [ ] **Step 5: Run the Verify command.** Expected: every run ends `OK`. Then the mutation: set `"test_failed"` back to `"critical"` in `NOTIFY_TIERS`, run `python3 -m unittest discover -s board/tests -p 'test_quiet_pings.py'`, see `test_only_needs_you_and_weekly_pace_ping` FAIL, and restore it.

- [ ] **Step 6: Commit**

```bash
git add board/discord_feed.py board/tests/test_quiet_pings.py board/tests/test_discord_wiring.py board/tests/test_notify_watch.py board/tests/test_watch_limit.py board/tests/test_watch_runs.py board/tests/test_watch_stall.py
git commit -m "fix(board): only needs-you and weekly pace ping among notifier kinds" -- board/discord_feed.py board/tests/test_quiet_pings.py board/tests/test_discord_wiring.py board/tests/test_notify_watch.py board/tests/test_watch_limit.py board/tests/test_watch_runs.py board/tests/test_watch_stall.py
```

In variant B, name only the files that exist (`board/discord_feed.py board/tests/test_quiet_pings.py board/tests/test_discord_wiring.py`) in both commands.

(End the message with the attribution trailer your harness specifies.)

```json:metadata
{"files": ["board/discord_feed.py", "board/tests/test_quiet_pings.py", "board/tests/test_discord_wiring.py", "board/tests/test_notify_watch.py", "board/tests/test_watch_limit.py", "board/tests/test_watch_runs.py", "board/tests/test_watch_stall.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_quiet_pings.py' && python3 -m unittest discover -s board/tests -p 'test_discord_*.py' && python3 -m unittest discover -s board/tests -p 'test_*notify*.py' && { [ ! -e board/tests/test_watch.py ] || python3 -m unittest discover -s board/tests -p 'test_watch*.py'; }", "acceptanceCriteria": ["only needs_you and weekly_pace yield a mention_user op among NOTIFY_TIERS kinds", "no silent kind's op text starts with the failed icon", "every notify.KINDS kind has a NOTIFY_TIERS entry", "the existing tier tests (five in variant A, test_discord_wiring in variant B) assert the new tiers and pass"], "modelTier": "mechanical"}
```

---

### Task 2: lead_idle quiet while the engine has the queue

**Goal:** The lead-idle alert does not reach Discord while the engine has the project's queue, whether S1 has merged or not.
- In both variants, `engine_pause.busy(project)` tells whether the engine has the queue. Task 3 needs it.
- **Variant A** (S1 not merged): the overview record gains `engine_busy`, and while it is true the `lead_idle` condition does not fire, so neither does the watch's lead-idle alert or nudge. This fixes the cause: until now the record had no "engine has the queue" signal, only `engine_quiet` (paused or stopped).
- **Variant B** (S1 merged): watchdog rule 1 still nudges an idle lead row that has open tasks (typed into its pane), but it never sends that row's question to the user (`watch_ask`, which pings) while the engine has an unfinished queue. A lead whose own lead-run turn is open is still asked.

**Files:**
- Modify: `board/engine_pause.py` (add `busy`)
- Modify: `board/overview.py` (`RECORD_KEYS`, `record()`: add `engine_busy` after `engine_quiet`)
- Modify: `board/notify.py` (the `lead_idle` condition, line 44 on main)
- Modify: `board/tests/test_engine_pause.py`, `board/tests/test_overview.py:224-225`, `board/tests/test_overview_watch.py:101,144`
- Variant B instead of `overview.py`, `notify.py` and the two overview tests: Modify `engine/lib/engine/watchdog/rule1.js`, `engine/test/watchdog_rule1.test.js` (both arrive with S1)

**Acceptance Criteria:**
- [ ] The root cause is confirmed with evidence before the fix (REQUIRED SUB-SKILL: superpowers-extended-cc:systematic-debugging): the 2026-12-16 16:44:53Z feed lines (`~/.local/state/agent-board/feed/agent-board.jsonl`, read-only), `engine_pause.quiet` source, and the engine state at that time (pause file, engine log `~/.local/state/agent-board/engine/agent-board.log` around 16:44Z). The report states the cause in one sentence, or a different cause with its evidence if the plan's header guess is wrong.
- [ ] `engine_pause.busy(project) -> bool` is true exactly when the engine has the project's queue, the predicate `tmux-ctl engine status --unfinished` uses (`queue.unfinished` in `engine/lib/engine/queue.js`) with a live engine process: false with no engine dir, no lock file, a dead lock PID, or a live engine whose queue is finished. If the executor finds the engine process exits when its queue finishes, the lock PID check alone is enough; the report cites the code (`engine/lib/engine/core.js`) that shows it.
- [ ] `busy` costs at most one subprocess per project per 60 s (overviews run every 10 s), and opens no engine sqlite database for writing. Do not open `<project>.sqlite` at all unless read-only with `mode=ro` URI (closing the last connection can remove the live `-wal`/`-shm` files: shared context, Gotchas).
- [ ] Variant A: `overview.RECORD_KEYS` ends with `"engine_quiet", "engine_busy"`, and `record()` fills `engine_busy` from `engine_pause.busy(name)`.
- [ ] Variant A: `notify.conditions` yields no `lead_idle` for a record with `engine_busy: True`. Mutation: drop the new check, and `test_busy_engine_silences_lead_idle` fails.
- [ ] Variant B: a lead row idle with open tasks while an engine-run spec is open (`queue.unfinished(ctx.db)` is non-empty) is typed its nudge once and gets no `watch_waits` row after `r1_ask_s` more. With no open engine queue, the same row is asked as S1's tests expect. A lead with an unclaimed lead-run turn is still asked. Mutation: drop the new check, and `a lead with open tasks is not asked while the engine has the queue` fails. S1's existing `watchdog_rule1.test.js` tests still pass.
- [ ] Read-only real-state check: on this machine, `python3 -c 'import sys; sys.path.insert(0, "board"); import engine_pause; print(engine_pause.busy("agent-board"))'` prints `True` exactly when `tmux-ctl engine status --unfinished --project agent-board` exits 0; both outputs are in the report.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_engine_pause.py' && python3 -m unittest discover -s board/tests -p 'test_overview*.py' && python3 -m unittest discover -s board/tests -p 'test_*notify*.py' && if grep -q '"lead_idle"' board/notify.py; then python3 -m unittest discover -s board/tests -p 'test_watch*.py'; else (cd engine && node --test --test-reporter=tap --test-timeout=540000 test/watchdog_rule1.test.js); fi` → every unittest run ends `OK`; the node run (variant B) ends `# fail 0`

**Steps:**

- [ ] **Step 0: Which variant.** `grep -c '"lead_idle"' board/notify.py`: 1 or more is variant A, 0 is variant B. Report it. Steps 1 and 3's `engine_pause.busy` apply to both. In variant B, Steps 2 and 3's overview and notify parts are replaced by Step 3B.
- [ ] **Step 1: Root cause.** Follow systematic-debugging. Starting evidence (the plan author's, 2026-12-16): the feed has `lead_idle routine` and `watch critical` at 16:44:53Z while the engine posted `job_done: fix20 done` at 16:44:51Z; `engine_pause.quiet()` reads only `<engine dir>/<project>.pause.json`, and that file says `"paused": false`. Confirm or replace this with the engine log and code.
- [ ] **Step 2: Tests first** in `board/tests/test_engine_pause.py` (temp `TC_ENGINE_DIR`, as the file's `setUp` already does): `test_busy_false_without_a_lock`, `test_busy_false_for_a_dead_pid` (write a PID that is not running, e.g. from a finished `subprocess.Popen(["true"])` after `wait()`), `test_busy_true_for_a_live_engine_with_an_open_queue`, `test_busy_false_for_a_live_engine_with_a_finished_queue` (or, when the lock PID alone is the answer, the test the report's cited code implies), and `test_busy_engine_silences_lead_idle` next to `test_quiet_engine_silences_lead_idle` (`kinds(rec(engine_busy=True))` has no `lead_idle`, `kinds(rec(engine_busy=False))` has it). Update `RECORD_KEYS` expectations in `test_overview.py` (`[-3:]` becomes `("progress", "engine_quiet", "engine_busy")` or the equivalent slice) and `test_overview_watch.py` (both `[-8:]` tuples gain `"engine_busy"` at the end, slice widened to `[-9:]`).
- [ ] **Step 3: Implement** `engine_pause.busy(project, now=None) -> bool` (a PID-alive check of `<engine dir>/<project>.lock` mirrors `engineRunning` in `engine/lib/engine/cli.js:92`; add the queue check if Step 1 shows an engine outlives its queue, with a 60 s cache per project); `overview.record()` adds `"engine_busy": engine_pause.busy(name)`; `notify.conditions` adds `and not p.get("engine_busy")` to the `lead_idle` test, with a comment naming the cause.
- [ ] **Step 3B (variant B only): rule 1's lead row.** Write the test first in `engine/test/watchdog_rule1.test.js`, next to `a lead's unclaimed turn is named before its open tasks…`, using the file's helpers: `a lead with open tasks is not asked while the engine has the queue`. Set up `mk(t, [lead({ since: IDLE, open_tasks: 3 })])` and `spec(w, "docs/engine.md", { runner: "engine" })`. After `tick(w)`, `typed(w, "%1")` is `["[Engine] idle 15 min with work pending: 3 open tasks"]`. After `pass(w, ASK_TICKS + CAPS.tick_s)`, `waitRows(w).length === 0` and `acted(w)` holds no `ask`. Pair it with the same world where the engine spec is `state: "done"`, which still gets its ask. Then implement in `rule1.js`'s `check()`: compute `const engineQueue = require("../queue").unfinished(ctx.db).length > 0;` once per tick. Skip the `stage === 1` ask (stay at stage 1) when `row.role === "lead" && engineQueue && !(turn && turn.id)`. The nudge (stage 0) is unchanged: it goes to the lead's pane, and its feed line is a silent `progress` line that Task 3 keeps out of the home channel. Comment the skip with this spec's name. If `rule1.js` no longer matches this description (S1 changed after 05599575), apply the same rule at its ask, report the difference, and keep the test.
- [ ] **Step 4:** Run the Verify command, the mutation, and the read-only real-state check; put all three outputs in the report.
- [ ] **Step 5: Commit** `fix(board): no lead-idle alert while the engine has the queue` with the files above (path-scoped, attribution trailer your harness specifies). The commit body states the root cause.

```json:metadata
{"files": ["board/engine_pause.py", "board/overview.py", "board/notify.py", "board/tests/test_engine_pause.py", "board/tests/test_overview.py", "board/tests/test_overview_watch.py", "engine/lib/engine/watchdog/rule1.js", "engine/test/watchdog_rule1.test.js"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_engine_pause.py' && python3 -m unittest discover -s board/tests -p 'test_overview*.py' && python3 -m unittest discover -s board/tests -p 'test_*notify*.py' && if grep -q '\"lead_idle\"' board/notify.py; then python3 -m unittest discover -s board/tests -p 'test_watch*.py'; else (cd engine && node --test --test-reporter=tap --test-timeout=540000 test/watchdog_rule1.test.js); fi", "acceptanceCriteria": ["variant chosen by grep -c lead_idle board/notify.py and reported", "root cause confirmed with the 16:44:53Z feed lines, engine_pause.quiet source and engine state, stated in one sentence", "engine_pause.busy true exactly when the engine has the queue (unfinished predicate) with a live process; false for no dir, no lock, dead pid, finished queue", "busy: at most one subprocess per project per 60 s, no writable sqlite open", "variant A: RECORD_KEYS ends engine_quiet, engine_busy and record() fills it", "variant A: no lead_idle condition with engine_busy True; mutation drop check -> test_busy_engine_silences_lead_idle fails", "variant B: rule 1 nudges a lead row with open tasks but never asks it while the engine queue is unfinished; the turn case and the no-queue case still ask; mutation drop check -> the new rule1 test fails", "read-only: busy('agent-board') agrees with tmux-ctl engine status --unfinished exit code on this machine"], "modelTier": "standard"}
```

---

### Task 3: No silent home posts while the engine runs

**Goal:** `ops_for_events` sends no op for a silent (non-ping) event that has no thread while `state["engine_busy"]` is true, and `tick` sets `st["engine_busy"]` from `engine_pause.busy(project)` (Task 2) on every pass.

**Files:**
- Modify: `board/discord_feed.py` (`ops_for_events`, `tick`)
- Modify: `board/tests/test_quiet_pings.py` (add `class RoutingTest`)

**Acceptance Criteria:**
- [ ] With `state = {"running_thread_key": "", "engine_busy": True}`: an engine `job_done` line (`src` `engine`, tier `progress`, refs `{"run": …}`), a `review` line and a notifier `test_failed` (tier `progress`) yield `[]`; mutation: drop the new skip → `test_busy_engine_keeps_home_quiet` fails.
- [ ] Same state with `running_thread_key: "7"`: the `job_done` line is one post with `thread_key: "7"` and `mention_user: False`.
- [ ] `engine_busy` false (or missing), no thread: the `job_done` line is one home post (no `thread_key`) with `mention_user: False`, as today.
- [ ] `report_written` still posts with its file while the engine is busy.
- [ ] Busy engine, no thread: a `needs_you` (decision), a `fail_spec` (critical), a `spec_outcome` with text `failed — tests red`, and `weekly_pace` (critical) each still yield a `mention_user: True` post (`test_pings_survive_a_busy_engine`).
- [ ] `tick` with `engine_pause.busy` patched to return True writes `"engine_busy": true` to `feed-state.json`, and a pending `job_done` feed line produces no outbox file; patched False, it produces one.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_quiet_pings.py' && python3 -m unittest discover -s board/tests -p 'test_discord_feed.py' && python3 -m unittest discover -s board/tests -p 'test_discord_wiring.py' && python3 -m unittest discover -s board/tests -p 'test_discord_ops.py'` → every run ends `OK`

**Steps:**

- [ ] **Step 1: Tests first** in `board/tests/test_quiet_pings.py`, a `class RoutingTest(unittest.TestCase)` placed after `TierTest`: `test_busy_engine_keeps_home_quiet`, `test_busy_engine_posts_in_the_running_thread`, `test_idle_engine_posts_home_unpinged`, `test_report_written_still_posts`, `test_pings_survive_a_busy_engine`, `test_tick_records_engine_busy` (temp `TC_STATE` via `mock.patch.dict(os.environ, …)`, `bridge.json` with a channel, `mock.patch("engine_pause.busy", return_value=…)`, a raw engine `job_done` line appended to `tc_env.feed_path(project)`, then `df.tick(project, {}, root, now)` with `root` a temp dir; count files in `tc_env.discord_dir(project) / "outbox"`). Run them: expect the busy cases to FAIL.
- [ ] **Step 2: Implement.** In `ops_for_events`, right after `if tier == "routine": continue`:

```python
        if tier not in ("critical", "decision") and not thread and kind != "report_written" and (state or {}).get("engine_busy"):
            continue   # the engine runs a spec the board has no thread for: a silent line stays out of the home channel
```

  In `tick`, before `ops = []`: `import engine_pause` (a local import, as `tc_env` is) and `st["engine_busy"] = engine_pause.busy(project)`. Update the `ops_for_events` docstring: a silent line with no thread is dropped while the engine has the queue.
- [ ] **Step 3:** Run the Verify command, then the mutation (replace the new condition with `False`, see `test_busy_engine_keeps_home_quiet` FAIL, restore).
- [ ] **Step 4: Commit** `fix(board): keep silent feed lines out of the home channel while the engine runs` (path-scoped, attribution trailer your harness specifies).

```json:metadata
{"files": ["board/discord_feed.py", "board/tests/test_quiet_pings.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_quiet_pings.py' && python3 -m unittest discover -s board/tests -p 'test_discord_feed.py' && python3 -m unittest discover -s board/tests -p 'test_discord_wiring.py' && python3 -m unittest discover -s board/tests -p 'test_discord_ops.py'", "acceptanceCriteria": ["busy engine, no thread: job_done, review, test_failed yield no op; mutation drop skip -> test_busy_engine_keeps_home_quiet fails", "busy engine, running thread 7: job_done posts in thread 7 unpinged", "engine not busy, no thread: job_done posts home unpinged", "report_written still posts while busy", "busy engine: needs_you, fail_spec, failed spec_outcome, weekly_pace still ping", "tick stores engine_busy from engine_pause.busy and writes no outbox file for job_done when busy, one when not"], "modelTier": "standard"}
```

---

### Task 4: Weekly pace pings once per 15 points of usage

**Goal:** `notify.Notifier` latches the weekly pace: after a `weekly_pace` event at usage U, no new one until usage ≥ U + `PACE_STEP` (15), whether or not the condition cleared in between; a new week clears the latch; a project ahead of pace at startup seeds it. In variant B (S1 merged, which deleted the condition), this task first adds the `weekly_pace` condition back to `board/notify.py`, so the user's rule exists whichever spec merges first.

**Files:**
- Modify: `board/notify.py`
- Create: `board/tests/test_notify_pace.py`
- Variant B also: Modify `board/tests/test_notify.py` (arrives with S1)

**Acceptance Criteria:**
- [ ] Usage 72 → 74 → 80 with the margin flapping pings once; 87 pings again (with no flap before it); a new week (usage 5 at elapsed 1, then 40 at elapsed 20) pings again.
- [ ] Ahead of pace at the first overview: no ping, the latch holds at that usage.
- [ ] Other kinds keep the edge rule: a condition still held fires once.
- [ ] Each named mutation fails its test (drop `_pace_due` check, drop the week-rollover delete, drop the startup seed).
- [ ] Variant B: `notify.KINDS` contains `weekly_pace`, `notify.conditions` yields it for a queue-mode record with `used - elapsed > 15`, and S1's `board/tests/test_notify.py` expects it.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_*notify*.py' && python3 -m unittest discover -s board/tests -p 'test_quiet_pings.py'` → both runs end `OK`

**Steps:**

- [ ] **Step 0: Which variant.** `grep -c '"weekly_pace"' board/notify.py`: 1 or more means the pace condition exists (latch only, skip Step 3B), 0 means it is gone (do Step 3B before Step 3). This check, not `lead_idle`, decides Step 3B: an S1 merge may drop lead_idle but keep weekly_pace. Also run `grep -rn -i "pace" engine/lib/engine/watchdog/ 2>/dev/null`. At S1 05599575 it prints nothing. If it prints a weekly pace rule, stop and report it to the lead instead of adding a second one.

- [ ] **Step 1: Write the failing test** `board/tests/test_notify_pace.py`:

```python
"""notify: the weekly pace latch (spec 2026-12-16-quiet-discord-pings-design.md). A weekly_pace ping at usage U is the
last until usage reaches U + PACE_STEP, even when the condition clears and comes back; a new 7-day window clears it."""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

import notify  # noqa: E402


def ov(pace):
    return {"projects": [{"project": "p", "queue": True, "owned": [], "awake": True, "pace": pace, "agents": []}]}


class PaceLatchTest(unittest.TestCase):
    def setUp(self):
        self.t = 1000.0
        self.n = notify.Notifier(enabled=False, sinks=[], now=lambda: self.t)
        self.pings = []

    def step(self, used, elapsed):
        self.t += 600   # past RATE_S: only the latch can hold a ping back
        pace = None if used is None else {"used": used, "elapsed": elapsed}
        self.pings += [e["text"] for e in self.n.observe(ov(pace)) if e["kind"] == "weekly_pace"]
        return len(self.pings)

    def test_flapping_margin_pings_once_per_15_points(self):
        # mutation: drop the _pace_due check in observe -> the 74% step pings, count 2 there, this fails
        self.step(None, None)                      # first overview: seed only
        self.assertEqual(self.step(72, 56), 1)     # margin 16: the first ping
        self.assertEqual(self.step(72, 58), 1)     # margin 14: the condition clears
        self.assertEqual(self.step(74, 58), 1)     # margin 16 again: 74 < 87, no ping
        self.assertEqual(self.step(74, 60), 1)
        self.assertEqual(self.step(80, 64), 1)     # margin 16: 80 < 87, no ping
        self.assertEqual(self.step(87, 70), 2)     # margin 17 and 87 >= 72 + 15: pings again, with no flap before it
        self.assertIn("87%", self.pings[-1])

    def test_a_new_week_clears_the_latch(self):
        # mutation: drop the week-rollover delete of self._pace in observe -> the new week's 40% never pings, this fails
        self.step(None, None)
        self.assertEqual(self.step(72, 56), 1)
        self.assertEqual(self.step(5, 1), 1)       # the window rolled over: usage and elapsed fell, margin 4
        self.assertEqual(self.step(40, 20), 2)     # margin 20 in the new week: pings although 40 < 87

    def test_ahead_of_pace_at_startup_seeds_the_latch(self):
        # mutation: drop the seed (self._pace[...] = ...) in the first-overview branch -> the 80% step pings, this fails
        self.step(72, 56)                          # first overview, already ahead: no ping, latch at 72
        self.assertEqual(self.step(72, 58), 0)
        self.assertEqual(self.step(80, 64), 0)     # 80 < 87
        self.assertEqual(self.step(87, 70), 1)

    def test_other_kinds_still_fire_once_per_appearance(self):
        # a kind other than weekly_pace still held: no second event (the edge rule is unchanged for it)
        o = {"projects": [{"project": "p", "needs_you": [{"pane": "%1", "window": "w"}]}]}
        self.n.observe({"projects": [{"project": "p"}]})
        self.t += 600
        self.assertEqual([e["kind"] for e in self.n.observe(o)], ["needs_you"])
        self.t += 600
        self.assertEqual(self.n.observe(o), [])


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run it to see it fail**

Run: `python3 -m unittest discover -s board/tests -p 'test_notify_pace.py'`
Expected: FAIL in `test_flapping_margin_pings_once_per_15_points` (the 74% step pings) and `test_ahead_of_pace_at_startup_seeds_the_latch`. In variant B, before Step 3B, every pace test that expects a ping fails instead: there is no `weekly_pace` condition yet.

- [ ] **Step 3B (variant B only): the condition comes back.** In `board/notify.py`, make these three edits.

Replace `KINDS = ("needs_you", "plan_done", "test_failed", "context", "usage", "failing", "stuck", "limit_hold")` with:

```python
KINDS = ("needs_you", "plan_done", "test_failed", "context", "usage", "failing", "stuck", "limit_hold", "weekly_pace")
```

After `USAGE_KINDS = ("burn", "total", "day_total")` add:

```python
PACE_MARGIN = 15  # weekly usage this many points above the elapsed share of the week (queue mode only)
```

In `conditions`, right after the `test_failed` `add(...)` line (inside the `if r and …` block's level, i.e. at the loop body's indentation), add:

```python
        pace = p.get("pace")
        if p.get("queue") and pace and pace["used"] - pace["elapsed"] > PACE_MARGIN:
            add(name, "weekly_pace", "seven_day", f"{name}: weekly usage ahead of pace",
                f"weekly usage {pace['used']:g}% with {pace['elapsed']:g}% of the week gone")
```

In `board/tests/test_notify.py`, take `"weekly_pace", ` out of the `GONE` tuple and end that line with `   # weekly_pace is back (quiet-discord-pings)`. Change `self.assertEqual(got, ["needs_you", "test_failed", "context", "failing", "stuck", "usage"])` to `self.assertEqual(got, ["needs_you", "test_failed", "weekly_pace", "context", "failing", "stuck", "usage"])`.

- [ ] **Step 3: Implement in `board/notify.py`** (four edits). In variant B, `PACE_MARGIN` sits after `USAGE_KINDS` (Step 3B): add `PACE_STEP` right after it. S1's `observe` has the same `events = []` loop quoted below, so the replacement applies unchanged.

After the `PACE_MARGIN` line add:

```python
PACE_STEP = 15    # after a weekly_pace ping at usage U, none again until usage reaches U + PACE_STEP or the week resets
```

In `Notifier.__init__`, after `self._last = {}` add:

```python
        self._pace = {}             # project -> {used, elapsed} of the last weekly_pace ping (or the startup seed); memory only
```

In `observe`, replace:

```python
        events = []
        for k in sorted(set(cur) - self._active):
            c = cur[k]
            if self._projects is None or c["project"] not in self._projects:
                continue   # first overview, or a project that just appeared: seed only
            last = self._last.get((c["project"], c["kind"]))
            if last is not None and now - last < self.rate_s:
                continue
            self._last[(c["project"], c["kind"])] = now
```

with:

```python
        paces = {p["project"]: p.get("pace") for p in ov.get("projects") or []}
        for name, at in list(self._pace.items()):
            pace = paces.get(name)
            if pace and (pace["used"] < at["used"] or pace["elapsed"] < at["elapsed"]):
                del self._pace[name]   # the 7-day window rolled over: a new week clears the latch
        events = []
        fresh = set(cur) - self._active
        for k in sorted(cur):
            c = cur[k]
            pace = c["kind"] == "weekly_pace"
            if k not in fresh and not pace:
                continue   # still true since the last overview: fires once (weekly_pace is latched by usage instead)
            if self._projects is None or c["project"] not in self._projects:
                if pace:
                    self._pace[c["project"]] = dict(paces[c["project"]])
                continue   # first overview, or a project that just appeared: seed only
            if pace and not self._pace_due(c["project"], paces[c["project"]]):
                continue
            last = self._last.get((c["project"], c["kind"]))
            if last is not None and now - last < self.rate_s:
                continue
            self._last[(c["project"], c["kind"])] = now
            if pace:
                self._pace[c["project"]] = dict(paces[c["project"]])
```

Before `def banner(self, ev):` add:

```python
    def _pace_due(self, project, pace):
        """True when a weekly_pace ping may fire: no latch yet, or usage reached the latch's usage + PACE_STEP."""
        at = self._pace.get(project)
        return at is None or pace["used"] >= at["used"] + PACE_STEP

```

Also add to the module docstring's rules sentence: "weekly_pace is latched by usage instead (PACE_STEP)".

- [ ] **Step 4: Run the Verify command.** Expected: `OK`. Then each mutation once (replace `if pace and not self._pace_due(c["project"], paces[c["project"]]):` with `if False:`; replace `del self._pace[name]` with `pass`; replace the seed line in the first-overview branch with `pass`): each makes its named test FAIL; restore after each.

- [ ] **Step 5: Commit**

```bash
git add board/notify.py board/tests/test_notify_pace.py
git commit -m "feat(board): weekly pace pings once per 15 points of usage" -- board/notify.py board/tests/test_notify_pace.py
```

In variant B add `board/tests/test_notify.py` to both commands.

(End the message with the attribution trailer your harness specifies.)

```json:metadata
{"files": ["board/notify.py", "board/tests/test_notify_pace.py", "board/tests/test_notify.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_*notify*.py' && python3 -m unittest discover -s board/tests -p 'test_quiet_pings.py'", "acceptanceCriteria": ["72 -> 74 -> 80 with flapping margin pings once; 87 pings again with no flap; a new week pings again", "ahead of pace at first overview: no ping, latch at that usage", "other kinds still fire once per appearance", "each named mutation fails its test", "variant B: weekly_pace back in KINDS and conditions (queue mode, margin > 15) and S1's test_notify.py expects it"], "modelTier": "mechanical"}
```

---

### Task 5: Replay the 2026-12-16 morning, full suite

**Goal:** A committed fixture of the real 2026-12-16 15:40–17:05Z feed lines, replayed through the notifier and the feed with the engine busy, produces exactly one post (the 71% weekly pace ping at 15:42Z, before the spec's 16:15–17:04Z window) and nothing in the window; then the whole board suite is green.

**Files:**
- Create: `board/tests/fixtures/quiet_pings/feed-2026-12-16.jsonl`
- Modify: `board/tests/test_quiet_pings.py` (add `class ReplayTest` and its constants after the last class, before the `if __name__` guard)

**Acceptance Criteria:**
- [ ] The fixture holds 15 lines copied unchanged from `~/.local/state/agent-board/feed/agent-board.jsonl` (read-only): 3 `weekly_pace`, 1 `test_failed`, 1 `lead_idle`, 1 `watch`, 1 `context`, 2 `usage`, 4 engine `job_done`, 2 engine `review`.
- [ ] `test_the_morning_of_2026_12_16_is_quiet`: no `lead_idle` condition, and the only op is the 71% weekly pace post with `mention_user: True`, outside the window; mutation: drop the `engine_busy` skip in `ops_for_events` → it fails.
- [ ] `test_with_no_engine_the_silent_lines_reach_home_unpinged`: with `engine_busy` false, exactly one mention and more than one op.
- [ ] `python3 -m unittest discover -s board/tests` ends `OK`.

**Verify:** `python3 -m unittest discover -s board/tests` → last line `OK` (run it via `tmux-ctl run -t 1200 tests "python3 -m unittest discover -s board/tests; echo rc=$?"` and read `rc=0`)

**Steps:**

- [ ] **Step 1: Make the fixture** (read-only on the real feed), from the worktree root:

```bash
mkdir -p board/tests/fixtures/quiet_pings
python3 - <<'EOF'
import collections, datetime, json, os
src = os.path.expanduser("~/.local/state/agent-board/feed/agent-board.jsonl")
lo = datetime.datetime(2026, 12, 16, 15, 40, tzinfo=datetime.UTC).timestamp()
hi = datetime.datetime(2026, 12, 16, 17, 5, tzinfo=datetime.UTC).timestamp()
out = []
for raw in open(src, encoding="utf-8"):
    try:
        o = json.loads(raw)
    except ValueError:
        continue
    if not isinstance(o.get("ts"), (int, float)) or not lo <= o["ts"] <= hi:
        continue
    if (o.get("src") == "engine" and o.get("tier") == "routine") or o.get("src") == "desk":
        continue
    out.append(o)
with open("board/tests/fixtures/quiet_pings/feed-2026-12-16.jsonl", "w", encoding="utf-8") as f:
    for o in out:
        f.write(json.dumps(o, ensure_ascii=False) + "\n")
print(len(out), sorted(collections.Counter((o.get("src", ""), o["kind"]) for o in out).items()))
EOF
```

Expected output: `15 [(('', 'context'), 1), (('', 'lead_idle'), 1), (('', 'test_failed'), 1), (('', 'usage'), 2), (('', 'watch'), 1), (('', 'weekly_pace'), 3), (('engine', 'job_done'), 4), (('engine', 'review'), 2)]`. Any other count: stop and report it (do not edit the fixture by hand).

- [ ] **Step 2: Add the replay test** to `board/tests/test_quiet_pings.py`, after the last class and before `if __name__ == "__main__":`:

```python
FIXTURE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "quiet_pings", "feed-2026-12-16.jsonl")
WINDOW = (1797437700.0, 1797440640.0)   # 2026-12-16 16:15Z .. 17:04Z, the spec's 11:15-12:04 local
PACE_RE = re.compile(r"weekly usage ([\d.]+)% with ([\d.]+)% of the week gone")


class ReplayTest(unittest.TestCase):
    """The 2026-12-16 15:40-17:05Z feed (real lines, engine routine lines left out) replayed with the engine running S1 c:
    the weekly pace ping at 71% (15:42Z, before the window) is the only post; nothing in the window posts or pings."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        env = mock.patch.dict(os.environ, {"TC_STATE": self.tmp.name})
        env.start()
        self.addCleanup(env.stop)
        self.project = "agent-board"
        d = tc_env.discord_dir(self.project)
        d.mkdir(parents=True)
        (d / "bridge.json").write_text(json.dumps({"channel": "123"}))
        with open(FIXTURE, encoding="utf-8") as f:
            self.lines = [json.loads(x) for x in f if x.strip()]

    def record(self, pace=None, idle_s=0):
        return {"project": self.project, "queue": True, "owned": [], "awake": True, "pace": pace, "agents": [],
                "plan": {"name": "p", "total": 20, "done": 9}, "lead": {"status": "ready", "idle_s": idle_s},
                "engine_quiet": False, "engine_busy": True}

    def replay(self):
        t = [self.lines[0]["ts"] - 600]
        n = notify.Notifier(enabled=False, sinks=[notify.discord_sink], now=lambda: t[0])
        n.observe({"projects": [self.record()]})   # the board was up before the window: seed
        conds = []
        for line in self.lines:
            if line.get("src") == "engine":
                with open(tc_env.feed_path(self.project), "a", encoding="utf-8") as f:
                    f.write(json.dumps(line, ensure_ascii=False) + "\n")
                continue
            t[0] = line["ts"]
            if line["kind"] == "weekly_pace":
                m = PACE_RE.search(line["text"])
                n.observe({"projects": [self.record()]})   # the margin flapped between the real lines (each one fired)
                n.observe({"projects": [self.record(pace={"used": float(m[1]), "elapsed": float(m[2])})]})
            elif line["kind"] in ("lead_idle", "watch"):
                rec = self.record(idle_s=48 * 60)
                conds += notify.conditions({"projects": [rec]})   # the watch's lead_idle alert reads the same conditions
                n.observe({"projects": [rec]})
            else:
                df.sink_event({"project": self.project, "kind": line["kind"], "title": "", "text": line["text"], "ts": line["ts"]})
        return conds

    def ops(self):
        events, _ = df.read_events(self.project, 0)
        return [(e, o) for e in events for o in df.ops_for_events([e], {"running_thread_key": "", "engine_busy": True})]

    def test_the_morning_of_2026_12_16_is_quiet(self):
        # mutation: drop the engine_busy skip in ops_for_events -> the job_done and test_failed lines post, this fails
        conds = self.replay()
        self.assertEqual([c["kind"] for c in conds], [])   # no lead_idle while the engine has the queue
        ops = self.ops()
        self.assertEqual([(e["kind"], o["mention_user"]) for e, o in ops], [("weekly_pace", True)])
        self.assertIn("71%", ops[0][1]["text"])
        self.assertFalse(WINDOW[0] <= ops[0][0]["ts"] <= WINDOW[1])
        self.assertEqual([e for e, _ in ops if WINDOW[0] <= e["ts"] <= WINDOW[1]], [])

    def test_with_no_engine_the_silent_lines_reach_home_unpinged(self):
        self.replay()
        events, _ = df.read_events(self.project, 0)
        ops = [o for e in events for o in df.ops_for_events([e], {"running_thread_key": "", "engine_busy": False})]
        self.assertEqual(sum(1 for o in ops if o.get("mention_user")), 1)   # still only the 71% pace ping
        self.assertGreater(len(ops), 1)                                      # job_done, review, test_failed post silently
```

- [ ] **Step 3: Run** `python3 -m unittest discover -s board/tests -p 'test_quiet_pings.py'` → `OK` (the same in variant B: the replay needs Task 4's `weekly_pace` condition, which variant B re-adds). Then the mutation: in `ops_for_events` replace `and (state or {}).get("engine_busy"):` with `and False:`, see `test_the_morning_of_2026_12_16_is_quiet` FAIL, restore.

- [ ] **Step 4: Run the Verify command** (the whole board suite) and read `rc=0` and the `OK` line. A failure outside this plan's files: rerun that file alone once; if it still fails on this branch and passes on `main`, fix it here; otherwise report it with its output. Known on main c33094f4 (plan author's run, 2026-12-16): `test_improve_store.CliTest.test_outcome_status` fails on main too (pre-existing, not this plan's), and `test_metrics_append` `test_append_refuses_stage1_kinds` failed once in the full run under load and passed alone.

- [ ] **Step 5: Commit**

```bash
git add board/tests/fixtures/quiet_pings/feed-2026-12-16.jsonl board/tests/test_quiet_pings.py
git commit -m "test(board): replay the 2026-12-16 morning: one weekly pace ping, nothing in the window" -- board/tests/fixtures/quiet_pings/feed-2026-12-16.jsonl board/tests/test_quiet_pings.py
```

(End the message with the attribution trailer your harness specifies.)

```json:metadata
{"files": ["board/tests/fixtures/quiet_pings/feed-2026-12-16.jsonl", "board/tests/test_quiet_pings.py"], "verifyCommand": "python3 -m unittest discover -s board/tests", "acceptanceCriteria": ["fixture: 15 real feed lines 2026-12-16 15:40-17:05Z with the stated kind counts", "replay with engine busy: no lead_idle condition, only op is the 71% weekly pace ping outside 16:15-17:04Z; mutation drop engine_busy skip -> fails", "replay with engine not busy: exactly one mention and more than one op", "python3 -m unittest discover -s board/tests ends OK"], "modelTier": "mechanical"}
```
