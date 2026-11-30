# Stall Watch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The board catches a Claude pane (a `✦` teammate or the lead) whose live spinner's token count stops moving: it alerts at 15 min, interrupts with one Escape at 30 min in queue mode, posts a queue standstill after an hour with nothing moving, and holds all of it while a usage limit blocks the lead.

**Architecture:** `board/paneclass.py` reads the live spinner row's token count; `board/server.py` puts that sample and the pane pid on every pane in `build_state`; `board/overview.py` carries it into `agents[]` (with a Bash-child flag from the one `ps` sample) and adds a `progress` record key (task and branch fingerprints). `board/watch.py` gets a deterministic stall state machine (`_watch_stalls`) next to the run watch, with injected clock, key sender, tell, nudge and alert sinks; it never raises from `observe`.

**Tech Stack:** Python 3 stdlib (unittest), tmux, `ps`, git; one C fixture (`cc`) for the real-pane test.

**Spec:** `docs/superpowers/specs/2026-11-26-stall-watch-design.md` (extends `docs/superpowers/specs/2026-11-23-night-watch-design.md` and `docs/superpowers/specs/2026-11-24-run-watch-design.md`).

```json:manifest
{"spec": "docs/superpowers/specs/2026-11-26-stall-watch-design.md",
 "base": "b81c3198140c7de2bf59e4297f42de8b4e85889f",
 "refreshed_from": {"base": "6cdfc6265659e290b960d60027370377342a3aff",
  "stale_paths": ["board/discord_feed.py", "board/overview.py", "board/server.py", "board/tests/test_paneclass.py",
                  "board/tests/test_watch_runs.py", "board/watch.py", "docs/ARCHITECTURE.md"]},
 "depends_on": [{"spec": "docs/superpowers/specs/2026-11-24-run-watch-design.md", "kind": "hard"},
                {"spec": "docs/superpowers/specs/2026-11-23-night-watch-design.md", "kind": "hard"}],
 "writes": [
  {"path": "board/paneclass.py", "mode": "modify"},
  {"path": "board/tests/test_paneclass.py", "mode": "append"},
  {"path": "board/overview.py", "mode": "modify"},
  {"path": "board/tests/test_overview.py", "mode": "modify"},
  {"path": "board/tests/test_overview_api.py", "mode": "modify"},
  {"path": "board/tests/test_overview_watch.py", "mode": "modify"},
  {"path": "board/tests/test_overview_stall.py", "mode": "create"},
  {"path": "board/watch.py", "mode": "modify"},
  {"path": "board/notify.py", "mode": "modify"},
  {"path": "board/discord_feed.py", "mode": "modify"},
  {"path": "docs/superpowers/run-caps.json", "mode": "modify"},
  {"path": "board/tests/test_watch_stall.py", "mode": "create"},
  {"path": "board/server.py", "mode": "modify"},
  {"path": "board/tests/test_stall_wiring.py", "mode": "create"},
  {"path": "board/tests/fixtures/stall/fake_claude.c", "mode": "create"},
  {"path": "board/tests/test_stall_watch_real.py", "mode": "create"},
  {"path": "board/tests/test_watch_limit.py", "mode": "create"},
  {"path": "docs/ARCHITECTURE.md", "mode": "modify"}],
 "reads": ["docs/superpowers/specs/2026-11-26-stall-watch-design.md", "docs/superpowers/specs/2026-11-23-night-watch-design.md",
           "docs/superpowers/specs/2026-11-24-run-watch-design.md", "board/tests/test_watch_awake_real.py",
           "board/tests/test_terminal_session.py", "board/tests/test_watch.py", "board/tests/test_watch_runs.py", "board/tests/test_watch_runs_fixes.py",
           "board/tests/test_watch_runs_wiring.py", "board/tests/test_watch_wiring.py", "board/tests/test_notify_watch.py",
           "board/tests/test_discord_feed.py"],
 "produces": ["paneclass.spinner_sample", "overview.agents[].spinner/tokens/tool_child", "overview.tool_child", "overview.progress",
              "record.progress", "watch.load_stall", "watch.STALL_DEFAULTS", "Watch(keys=)", "watch.json stall", "server.send_key",
              "server.branch_heads", "notify kinds stall/standstill/limit_hold", "paneclass.usage_limit", "overview.agents[].limit", "watch.json hold"],
 "consumes": ["watch.Watch", "watch._lead_ready", "watch._key", "overview.parse_ps", "overview._is_claude", "overview._is_bash_tool",
              "server.tell_pane", "server.git", "paneclass._live_spinner_row"],
 "tests": ["board/tests/test_paneclass.py", "board/tests/test_overview_stall.py", "board/tests/test_overview.py",
           "board/tests/test_overview_api.py", "board/tests/test_overview_watch.py", "board/tests/test_watch_stall.py",
           "board/tests/test_stall_wiring.py", "board/tests/test_stall_watch_real.py", "board/tests/test_watch_limit.py"]}
```

## Global Constraints

- Thresholds (spec D6): `"stall": {"warn_s": 900, "interrupt_s": 1800, "esc_grace_s": 600, "standstill_s": 3600}` in `docs/superpowers/run-caps.json`; the same values are the built-in defaults (`watch.STALL_DEFAULTS`) when the key or file is missing.
- Texts, exact (spec D2-D5; `<n>` is whole minutes flat, `<tokens>` the count as drawn):
  - teammate, 15 min (alert and, in queue mode, lead nudge): `[Watch] teammate <name> busy <n> min with no progress (↓ <tokens> tokens unchanged): check it.`
  - typed into a teammate after the Esc: `[Watch] you were interrupted after <n> min with no output: re-read your brief and report to the lead.`
  - lead nudge and alert after that: `[Watch] interrupted <name> after <n> min with no progress: read its report or replace it.`
  - no response 10 min after the Esc: `<name> did not respond to Esc`
  - lead, 15 min (alert only): `[Watch] lead busy <n> min with no progress (↓ <tokens> tokens unchanged).`
  - typed into the lead after the Esc: `[Watch] you were interrupted after <n> min with no output: continue the queue.`; alert: `[Watch] interrupted the lead after <n> min with no progress: told it to continue the queue.`
  - standstill (alert title is the project, so the feed line reads `<project>: …`): `nothing has moved for <n> min (<k> open tasks; lead <status>)`
  - usage-limit hold (D9, once per hold, queue mode): `usage limit until <when>; the watch holds its nudges`
- Alert kinds `stall`, `standstill` and `limit_hold` are in `notify.KINDS` and map to `critical` in `discord_feed.NOTIFY_TIERS`.
- Watched panes: windows named `claude` (the lead) and `✦ <name>` only, task owner or not (spec gap 1). Outside queue mode only the 15-min alert fires (D7).
- A pane is flat only while `spinner` is True, `tool_child is False` (a live Bash child, or an unknown process sample, is never flat) and `tokens` equals the stretch's tokens.
- `Watch.observe` never raises (spec D8); every sink failure is logged to stderr and retried on the next overview. No LLM.
- Board tests: `python3 -m unittest board.tests.<module>`; modules that read agent-status or statusline state run with `TC_STATE` set to a temp dir (the Verify lines do this). `PaneStatusTest` in `test_paneclass.py` sets its own temp `TC_STATE` (queue-fixes), so a failure there is a real one.
- Scratch tmux servers start with `-f /dev/null`; nothing in this plan presses keys in a live pane (Task 5's real run uses a scratch server with `TMUX=` empty).
- macOS has no `timeout`; no Verify line uses it.
- Commit steps end the message with the attribution trailer your harness specifies. Stage only the task's paths (`git add <paths>`, `git commit -- <paths>` style); no `stash`, `reset`, `checkout`, `clean` or `rebase`.

**User decisions (already made):**
- The spec is approved by the user (Discord "1", 2026-11-26T18:48Z); it runs after engine-queue-fixes and before engine-desk (Discord "2").
- Brief (lead, 2026-11-26): plan file and `.tasks.json` only, no native tasks at plan time; every task carries `modelTier` and `verifyCommand`; one real-state task drives a scratch tmux pane with a frozen spinner row and checks that the Esc and the typed line reach it; nothing else presses keys in a live pane.

**Assumptions (planner's choices where the spec is silent; the lead may overrule):**
- A1. D5's "head commit of any queued branch" is read as every local branch head (`git for-each-ref refs/heads/`, one call per queue-mode project per overview): a superset, so an unrelated branch moving also counts as movement (fewer false standstills, never more).
- A2. D5's task-list signal is a digest of every task's (id, status, owner) from the plan view, put in the record's new `progress` key; the standstill state (`moved`) is memory only, so a board restart restarts the hour. The spec asks for persistence only for `flat_since`.
- A3. A record whose `progress` is None (outside queue mode, or a hand-built fixture) is never read as standing still.
- A4. Only a live Bash tool child exempts a pane (spec D1). A long Agent or MCP tool call with a static token count would count as flat; the spec does not exempt it.
- A5. The `30 min` in the D3/D4 lines is the minutes flat at the Escape (30 with the defaults). The D3 Discord post and lead nudge are sent when the line is typed (the pane is ready again), not at the Escape; a pane that never returns gets the no-response alert instead.
- A7. D9's "the lead's pane shows a usage-limit line" means: the lowest `You've hit your … limit · resets <when>` row in the pane's 40 captured rows, with no `⏺` (assistant output) row after it; `<when>` joins a wrapped `(<zone>)` row. Lead ruling (2026-11-28): ending the hold only when the line is gone would deadlock, because a held lead is woken only by a nudge and the hold blocks nudges. So the hold ends at the first of: the line is gone; the reset time parsed from `<when>` (`<Mon> <D> at <h>[:mm]am|pm (<zone>)`, zone default the local zone; the real time-only form `1pm (<zone>)` is read as today, or tomorrow when it is more than 12 h past); or, when `<when>` does not parse, 60 min, after which the hold is re-taken while the line is still the lowest. The first nudge after the hold ends goes at once.
- A8. During a hold the watch also resets the standstill (D5) count and holds the run watch's teammate line and lead nudge; the run watch's kill still runs (it is not a nudge). The night watch's one Discord re-alert per stall is not held (the spec holds nudges and Esc, not Discord posts). The `limit_hold` post goes out only for a queue-mode project.
- A9. Base: b81c319 (the unmerged branch `queue-fixes`), onto which `stall-watch` is rebased; the spec there carries D9 and its acceptance bullet. What queue-fixes changed beside this plan, and how the stall watch fits it: the overview's `runs` now also lists `tmux-ctl run` commands in `<project>-bg` (`bg`, `nokill`), which the stall watch does not read (it reads `agents[]`); an agent waiting on `tmux-ctl run` keeps a Bash tool shell child, so it is not flat (D1); `_is_claude` now also accepts a node-run claude, which `tool_child` inherits; the run watch's kill notice goes to the run's own pane, and Task 6's hold gate wraps that lookup unchanged.
- A6. `claude/orchestrator.md` is not changed: the new `[Watch]` lines say what to do. `docs/ARCHITECTURE.md` gets one `**Stalled agents.**` bullet in `## Night watch`.

## File map

| File | Change |
| --- | --- |
| `board/paneclass.py` | `_live_spinner_row` (the old `spinner_live` body, returning the row), `spinner_live` wraps it, new `TOKENS_RE` and `spinner_sample(rows) -> (live, tokens)`; Task 6: `LIMIT_RE`, `usage_limit(rows)` |
| `board/overview.py` | `agents()` adds `spinner`, `tokens`, `tool_child`; new `_kids`, `tool_child`, `progress`; record key `progress` (last in `RECORD_KEYS`); `record`/`build` take `heads=` |
| `board/watch.py` | `load_stall`, `STALL_DEFAULTS`, `STALL_KEEP_S`; `Watch(keys=)`; `self.stall` (persisted under `stall` in `watch.json`) and `self.moved` (memory); `_watch_stalls`, `_stall_pane`, `_stall_nudge`, `_after_esc`, `_standstill`; Task 6: `self.hold` (under `hold` in `watch.json`), `_limits`, `_may_nudge` |
| `board/notify.py`, `board/discord_feed.py` | kinds `stall`, `standstill`, `limit_hold`, tier `critical` |
| `board/server.py` | pane dict `spinner` and `pid`; `send_key`, `branch_heads`; `WATCH` gets `keys=`; `build_overview` passes `heads=` |
| `docs/superpowers/run-caps.json` | the `stall` key |
| `docs/ARCHITECTURE.md` | `**Stalled agents.**` bullet |

All code below was written and run once by the planner, then refreshed onto b81c319: the seven diffs were applied in task order to a `git archive` of the rebased branch, the three hunks that no longer applied (`pane_runs`' `_kids` line and `record`'s `runs` line in `board/overview.py`; the inserts before `cap_for` and the `_after_kill` gate in `board/watch.py`) were redone by hand, and each diff was regenerated with `git diff`. Each diff applies on top of the tasks before it, so apply them in task order. Apply a diff by saving the block to a file and running `git apply <file>` from the worktree root.

---
### Task 1: Spinner token sample in paneclass

**Goal:** `paneclass.spinner_sample(rows)` returns `(live, tokens)` for the lowest spinner row: `(True, "21.0k")` for rev-t9's 16 h row, `(False, None)` when that row is transcript.

**Files:**
- Modify: `board/paneclass.py:137-175` (`spinner_live` body moves to `_live_spinner_row`)
- Test: `board/tests/test_paneclass.py` (new class `SpinnerSampleTest`, appended before the `__main__` block)

**Acceptance Criteria:**
- [ ] `spinner_sample(["⏺ Reading the diff", "", "✽ Nesting… (16h 21m · ↓ 21.0k tokens · thinking)", "", RULE, "❯ ", RULE]) == (True, "21.0k")`.
- [ ] The same row above a `⏺ Done.` line gives `(False, None)`.
- [ ] A real 2.1.332 row `· Scampering… (3m 38s · ↓ 16.7k tokens · thought for 16s)` gives `(True, "16.7k")`; a wrapped row gives `(True, "512")`; a first frame `✢ Thinking…` gives `(True, None)`.
- [ ] `spinner_live(rows) == spinner_sample(rows)[0]` for live, transcript and empty captures; every existing `test_paneclass` test still passes.

**Verify:** `TC_STATE=$(mktemp -d) python3 -m unittest board.tests.test_paneclass` → `OK` (85 tests)

**Steps:**

- [ ] **Step 1: Add the failing tests.** Apply only the `board/tests/test_paneclass.py` part of the diff below (the second `diff --git` section), then run `TC_STATE=$(mktemp -d) python3 -m unittest board.tests.test_paneclass.SpinnerSampleTest`. Expected: 6 errors, `AttributeError: module 'paneclass' has no attribute 'spinner_sample'`.
- [ ] **Step 2: Implement.** Apply the `board/paneclass.py` part. `spinner_live` keeps its behaviour: the body is unchanged except that `return True` becomes `return row` (the possibly wrap-joined row) and each `return False` becomes `return None`.
- [ ] **Step 3: Mutation check.** In `TOKENS_RE`, change `[\d.,]+` to `[\d,]+`; `SpinnerSampleTest.test_the_16h_row_reads_21k` and `test_a_real_row_with_thought_for` must fail. Restore it.
- [ ] **Step 4: Run the Verify line.** Expected `OK`.
- [ ] **Step 5: Commit.** `git add board/paneclass.py board/tests/test_paneclass.py` and commit `feat(board): spinner token sample for the stall watch`, ending with the attribution trailer your harness specifies.

```diff
diff --git a/board/paneclass.py b/board/paneclass.py
index ddb0abd..4f0fe75 100644
--- a/board/paneclass.py
+++ b/board/paneclass.py
@@ -135,7 +135,24 @@ def input_has_text(rows):
 
 
 def spinner_live(rows):
-    """True when the lowest spinner line is in the live area above the input box's rule.
+    """True when the lowest spinner line is in the live area above the input box's rule (see _live_spinner_row)."""
+    return _live_spinner_row(rows) is not None
+
+
+TOKENS_RE = re.compile(r"[↓↑]\s*([\d.,]+\s*[kKmM]?)\s*tokens\b")   # `↓ 21.0k tokens` inside the spinner's bracket
+
+
+def spinner_sample(rows):
+    """(live, tokens) for the stall watch (spec 2026-11-26-stall-watch-design.md D1): live is spinner_live(rows); tokens is
+    the live spinner row's token count as drawn (`21.0k`, `512`), None when the spinner is not live or shows no count."""
+    row = _live_spinner_row(rows)
+    m = TOKENS_RE.search(row) if row is not None else None
+    return row is not None, (m.group(1).replace(" ", "") if m else None)
+
+
+def _live_spinner_row(rows):
+    """The lowest spinner line (joined when the pane width wrapped it) when it is in the live area above the input box's
+    rule, else None.
 
     Rows between the spinner and the rule may be blank or indented (a tip, its wrapped line, a task list); a row at
     column 0 (a finished line, `⏺` output, an open prompt) means the spinner is transcript. The first-frame form
@@ -155,7 +172,7 @@ def spinner_live(rows):
         in_tip = False   # the previous non-blank row was a tip row or its wrapped continuation
         for below in rows[n + skip:]:
             if RULE_RE.match(below):
-                return True
+                return row
             if not below.strip():
                 in_tip = False
                 continue
@@ -168,11 +185,11 @@ def spinner_live(rows):
                     continue
                 if in_tip and below[0].isspace():
                     continue
-                return False
+                return None
             if not below[0].isspace():
-                return False
-        return not any(r.strip() for r in rows[n + skip:])   # no rule in view (a short capture): spinner at the bottom
-    return False
+                return None
+        return None if any(r.strip() for r in rows[n + skip:]) else row   # no rule in view (a short capture): spinner at the bottom
+    return None
 
 
 def is_claude_cmd(cmd):
diff --git a/board/tests/test_paneclass.py b/board/tests/test_paneclass.py
index 1b255a8..7e80210 100644
--- a/board/tests/test_paneclass.py
+++ b/board/tests/test_paneclass.py
@@ -578,5 +578,38 @@ class ModStatesTest(unittest.TestCase):
         self.assertEqual(paneclass.pane_status(tmux, "%7"), ("claude", "waiting"))
 
 
+RULE = "─" * 40
+STALL_ROW = "✽ Nesting… (16h 21m · ↓ 21.0k tokens · thinking)"   # rev-t9's row, 2026-11-26 (stall watch spec)
+
+
+class SpinnerSampleTest(unittest.TestCase):
+    """paneclass.spinner_sample (stall watch spec D1): (live, tokens) from the lowest spinner row."""
+
+    def test_the_16h_row_reads_21k(self):
+        rows = ["⏺ Reading the diff", "", STALL_ROW, "", RULE, "❯ ", RULE]
+        # mutation: drop the `.` from TOKENS_RE's number class -> `21.0k` does not match, tokens None, this fails
+        self.assertEqual(paneclass.spinner_sample(rows), (True, "21.0k"))
+
+    def test_a_transcript_spinner_has_no_tokens(self):
+        rows = [STALL_ROW, "⏺ Done.", "", RULE, "❯ ", RULE]
+        # mutation: compute tokens from any SPINNER_RE row without the live check -> (False, "21.0k"), this fails
+        self.assertEqual(paneclass.spinner_sample(rows), (False, None))
+
+    def test_a_real_row_with_thought_for(self):
+        rows = ["· Scampering… (3m 38s · ↓ 16.7k tokens · thought for 16s)", "", RULE, "❯ ", RULE]   # captured 2026-11-26
+        self.assertEqual(paneclass.spinner_sample(rows), (True, "16.7k"))
+
+    def test_a_wrapped_row_and_a_plain_count(self):
+        rows = ["✻ Cogitating… (2s · ↓ 512", "tokens)", "", RULE, "❯ ", RULE]
+        self.assertEqual(paneclass.spinner_sample(rows), (True, "512"))
+
+    def test_a_first_frame_is_live_with_no_count(self):
+        self.assertEqual(paneclass.spinner_sample(["✢ Thinking…", "", RULE, "❯ ", RULE]), (True, None))
+
+    def test_spinner_live_agrees(self):
+        for rows in ([STALL_ROW, "", RULE], [STALL_ROW, "⏺ x", RULE], ["✢ Thinking…", "", RULE], ["❯ "]):
+            self.assertEqual(paneclass.spinner_live(rows), paneclass.spinner_sample(rows)[0], rows)
+
+
 if __name__ == "__main__":
     unittest.main()
```

```json:metadata
{"files": ["board/paneclass.py", "board/tests/test_paneclass.py"], "verifyCommand": "TC_STATE=$(mktemp -d) python3 -m unittest board.tests.test_paneclass", "acceptanceCriteria": ["spinner_sample of the 16 h row above the input rule is (True, \"21.0k\")", "the same row as transcript gives (False, None)", "the real 2.1.332 row gives (True, \"16.7k\"), a wrapped row (True, \"512\"), a first frame (True, None)", "spinner_live agrees with spinner_sample[0]; all test_paneclass tests pass"], "modelTier": "mechanical"}
```

---

### Task 2: Overview spinner sample and progress key

**Goal:** Each `agents[]` entry carries `spinner`, `tokens` and `tool_child`, and every queue-mode record carries `progress` (`{"tasks", "heads"}` digests), so the watch can tell a flat pane and a standing queue from overview records alone.

**Files:**
- Modify: `board/overview.py` (`RECORD_KEYS`, `agents`, new `_kids` / `tool_child` / `progress`, `pane_runs` uses `_kids` and keeps its `state_dir` argument and `<project>-bg` listing, `record` and `build` take `heads=`)
- Modify: `board/tests/test_overview.py`, `board/tests/test_overview_api.py`, `board/tests/test_overview_watch.py` (exact-shape assertions gain the three agent keys and the `progress` record key)
- Create: `board/tests/test_overview_stall.py`

**Acceptance Criteria:**
- [ ] `RECORD_KEYS` ends `("queue", "owned", "awake", "pace", "runs", "agents", "progress")`.
- [ ] A claude pane with `"spinner": [True, "21.0k"]` and `"pid": 500` and a `ps` sample where 500 is claude with only an MCP child gives `spinner True, tokens "21.0k", tool_child False`; with a Bash tool shell child (`-c` and a `.claude/shell-snapshots/` path) `tool_child` is True; the lead layout (zsh root, claude child, Bash grandchild) is True too.
- [ ] `tool_child` is None with no `ps` getter, an empty sample or no pid; with no live spinner the `ps` getter is not called at all.
- [ ] `progress(view, root, heads)["tasks"]` differs when a task's status, owner or the task count changes; `heads` differs when the `heads(root)` text changes and is None when `heads` raises or is missing; `record()["progress"]` is None outside queue mode.

**Verify:** `TC_STATE=$(mktemp -d) python3 -m unittest board.tests.test_overview_stall board.tests.test_overview board.tests.test_overview_api board.tests.test_overview_watch board.tests.test_watch_runs_fixes` → `OK` (130 tests)

**Steps:**

- [ ] **Step 1: Add the failing tests.** Apply the four test-file sections of the diff below (`test_overview.py`, `test_overview_api.py`, `test_overview_watch.py`, `test_overview_stall.py`). Run the Verify line. Expected: failures in the exact-shape tests (the agent dicts lack `spinner`/`tokens`/`tool_child`, `RECORD_KEYS` lacks `progress`) and `AttributeError` on `overview.progress` / `tool_child` in `test_overview_stall`.
- [ ] **Step 2: Implement.** Apply the `board/overview.py` section. Note: the `ps` getter `record()` already receives (`_once(ps)`, one `ps` per overview) is the one `agents()` uses, and it is now called whenever any claude pane has a live spinner, in queue mode or not (still at most once per overview).
- [ ] **Step 3: Mutation checks.** (a) In `tool_child`, replace `roots = [pid] if … else [...]` by `roots = [pid]`: `test_the_lead_layout_zsh_then_claude` fails. (b) In `tool_child`, drop `_is_bash_tool(...)` and test `True` for any child: `test_live_spinner_with_no_bash_child` fails (the MCP server counts). (c) In `record()`, call `progress(view, root, None)`: `test_record_has_progress_only_in_queue_mode` fails. Restore each.
- [ ] **Step 4: Run the Verify line.** Expected `OK`.
- [ ] **Step 5: Commit.** `git add board/overview.py board/tests/test_overview.py board/tests/test_overview_api.py board/tests/test_overview_watch.py board/tests/test_overview_stall.py`, commit `feat(board): overview spinner sample and progress fingerprints`, ending with the attribution trailer your harness specifies.

```diff
diff --git a/board/overview.py b/board/overview.py
index a80859f..09252f1 100755
--- a/board/overview.py
+++ b/board/overview.py
@@ -12,6 +12,7 @@ ${TMUX_DASH_STATE:-~/.local/state/tmux-dash}/token, port TMUX_DASH_PORT); withou
 usage data ("source": "local"). `tmux-ctl overview` calls this.
 """
 import argparse
+import hashlib
 import json
 import os
 import re
@@ -26,7 +27,7 @@ import activity as activity_mod  # noqa: E402
 import artifacts, planview, tc_env, usage  # noqa: E402
 
 RECORD_KEYS = ("project", "path", "attached", "plan", "needs_you", "last_run", "lead", "artifacts", "epoch", "alerts", "spend_today",
-               "queue", "owned", "awake", "pace", "runs", "agents")
+               "queue", "owned", "awake", "pace", "runs", "agents", "progress")
 PLAN_RUN = "Plan & run:"
 WEEK_S = 7 * 86400
 NOT_TEAMMATES = ("team-lead",)   # an owner the lead gives itself has no ✦ window
@@ -50,8 +51,12 @@ def _tool_text(rec):
     return (f"{t['name']}: {t['arg']}" if t.get("arg") else t.get("name")) if isinstance(t, dict) and t.get("name") else None
 
 
-def agents(s, mods, now):
-    """One entry per claude pane in window order; state_s / turn_s / tool come from the pane's fresh agent-status record, else None."""
+def agents(s, mods, now, procs=None):
+    """One entry per claude pane in window order; state_s / turn_s / tool come from the pane's fresh agent-status record, else None.
+    spinner / tokens: the pane's spinner sample (server.build_state's pane "spinner", paneclass.spinner_sample), else False / None.
+    tool_child (stall watch spec D1): with a live spinner, True when the pane's claude has a Bash tool shell child, False
+    when it has none, None when unknown (no process sample, no pane pid); None without a live spinner. procs() -> parse_ps
+    dict, called only for a live spinner."""
     out = []
     for w in s.get("windows") or []:
         for p in w.get("panes") or []:
@@ -59,9 +64,14 @@ def agents(s, mods, now):
                 continue
             rec = (mods or {}).get(p["id"])
             tool = _tool_text(rec)
+            live, tokens = (list(p.get("spinner") or ()) + [False, None])[:2]
+            child = None
+            if live and procs and isinstance(p.get("pid"), int):
+                child = tool_child(p["pid"], procs())
             out.append({"window": w["name"], "pane": p["id"], "state": p.get("status"),
                         "state_s": _secs(now, rec.get("since")) if rec else None,
-                        "turn_s": _secs(now, rec.get("turnStartedAt")) if rec else None, "tool": tool})
+                        "turn_s": _secs(now, rec.get("turnStartedAt")) if rec else None, "tool": tool,
+                        "spinner": bool(live), "tokens": tokens if live else None, "tool_child": child})
     return out
 
 
@@ -348,6 +358,37 @@ def run_roots(pid, procs, kids, root=False):
     return [pid]
 
 
+def _kids(procs):
+    kids = {}
+    for pid in sorted(procs):
+        if procs[pid]["ppid"] != pid:
+            kids.setdefault(procs[pid]["ppid"], []).append(pid)
+    return kids
+
+
+def tool_child(pid, procs):
+    """True when the pane's claude process (the pane root, or a claude child of a root shell: a lead's window) has a Bash
+    tool shell child; False when not; None when the pane pid is not in the sample (an empty or failed ps)."""
+    if pid not in procs:
+        return None
+    kids = _kids(procs)
+    roots = [pid] if _is_claude(procs[pid]["cmd"]) else [c for c in kids.get(pid, []) if _is_claude(procs[c]["cmd"])]
+    return any(_is_bash_tool(procs[c]["cmd"]) for r in roots for c in kids.get(r, []))
+
+
+def progress(view, root, heads):
+    """The queue standstill's task and branch fingerprints (stall watch spec D5): {"tasks": digest of every task's
+    (id, status, owner), "heads": digest of heads(root) (local branch heads), None when heads is missing or fails}."""
+    tasks = json.dumps([[t.get("id"), t.get("status"), t.get("owner") or ""] for t in view.get("tasks") or []])
+    h = None
+    if heads and root:
+        try:
+            h = hashlib.sha1(str(heads(root)).encode()).hexdigest()[:12]
+        except Exception:   # noqa: BLE001 - a failing git leaves the field empty
+            h = None
+    return {"tasks": hashlib.sha1(tasks.encode()).hexdigest()[:12], "heads": h}
+
+
 def _subtree(pid, kids):
     out, todo = [], [pid]
     while todo:
@@ -400,10 +441,7 @@ def pane_runs(name, tmux, procs, state_dir=None, now=None):
         rows = tmux("list-panes", "-s", "-t", f"={name}", "-F", "#{window_name}\t#{pane_id}\t#{pane_pid}")
     except Exception:   # noqa: BLE001 - a failing tmux leaves the field empty
         return []
-    kids = {}
-    for pid in sorted(procs):
-        if procs[pid]["ppid"] != pid:
-            kids.setdefault(procs[pid]["ppid"], []).append(pid)
+    kids = _kids(procs)
     def chain(r, top):
         """The commands run_roots collapsed above the run (a shell with one child stands for it), outermost first;
         claude's own Bash tool shell is not one of them."""
@@ -463,7 +501,8 @@ def _once(ps):
     return get
 
 
-def record(s, live, now, *, home, state_dir, tmux, th, spend, activity, mods=None, limits=None, pid_alive=_pid_alive, ps=None):
+def record(s, live, now, *, home, state_dir, tmux, th, spend, activity, mods=None, limits=None, pid_alive=_pid_alive, ps=None,
+           heads=None):
     name = s["name"]
     root = s.get("path")
     try:
@@ -482,15 +521,16 @@ def record(s, live, now, *, home, state_dir, tmux, th, spend, activity, mods=Non
             "alerts": project_alerts(s, live, spent, th) + agent_alerts(s, mods, now, th), "spend_today": spent,
             "queue": queue, "owned": owned_tasks(name, view, tmux, mods, now) if queue else [],
             "awake": awake_live(state_dir, pid_alive), "pace": weekly_pace(limits, now),
-            "runs": pane_runs(name, tmux, ps(), state_dir) if (queue and ps) else [], "agents": agents(s, mods, now)}
+            "runs": pane_runs(name, tmux, ps(), state_dir) if (queue and ps) else [], "agents": agents(s, mods, now, ps),
+            "progress": progress(view, root, heads) if queue else None}
 
 
 def build(sessions, live, now, *, home, state_dir, tmux, th=None, spend=None, activity=None, mods=None, limits=None, pid_alive=_pid_alive,
-          ps=None):
+          ps=None, heads=None):
     th = th if th is not None else usage.DEFAULT_ALERTS
     sample = _once(ps) if ps else None
     projects = [record(s, live or [], now, home=home, state_dir=state_dir, tmux=tmux, th=th, spend=spend, activity=activity, mods=mods,
-                       limits=limits, pid_alive=pid_alive, ps=sample)
+                       limits=limits, pid_alive=pid_alive, ps=sample, heads=heads)
                 for s in sessions if not s["name"].startswith("_web-") and s["name"] != "overseer"]
     return {"generated": now, "projects": projects}
 
diff --git a/board/tests/test_overview.py b/board/tests/test_overview.py
index be37d63..7549755 100644
--- a/board/tests/test_overview.py
+++ b/board/tests/test_overview.py
@@ -221,20 +221,20 @@ class AgentsTest(Base):
     def alerts(self, mods, kinds=("failing", "stuck")):
         return [a for a in self.build(mods=mods)["projects"][0]["alerts"] if a["kind"] in kinds]
 
-    def test_record_keys_end_with_agents(self):
-        self.assertEqual(overview.RECORD_KEYS[-1], "agents")
+    def test_record_keys_end_with_agents_and_progress(self):
+        self.assertEqual(overview.RECORD_KEYS[-2:], ("agents", "progress"))
         self.assertEqual(tuple(self.build()["projects"][0]), overview.RECORD_KEYS)
 
     def test_without_mods_every_agent_has_null_extras_and_no_new_alerts(self):
         self.assertEqual(self.agents(), [
-            {"window": "claude", "pane": "%82", "state": "working", "state_s": None, "turn_s": None, "tool": None},
-            {"window": "✦ parse", "pane": "%90", "state": "working", "state_s": None, "turn_s": None, "tool": None}])
+            {"window": "claude", "pane": "%82", "state": "working", "state_s": None, "turn_s": None, "tool": None, "spinner": False, "tokens": None, "tool_child": None},
+            {"window": "✦ parse", "pane": "%90", "state": "working", "state_s": None, "turn_s": None, "tool": None, "spinner": False, "tokens": None, "tool_child": None}])
         self.assertEqual(self.alerts(None), [])
 
     def test_fresh_file_gives_durations_and_tool(self):
         a = self.agents(mods=self.mods(lead=rec("busy-tool.json")))
         self.assertEqual(a[0], {"window": "claude", "pane": "%82", "state": "working", "state_s": 600, "turn_s": 600,
-                                "tool": "Bash: zsh tools/tests/run-all.zsh"})
+                                "tool": "Bash: zsh tools/tests/run-all.zsh", "spinner": False, "tokens": None, "tool_child": None})
         self.assertEqual((a[1]["state_s"], a[1]["turn_s"], a[1]["tool"]), (None, None, None))   # no file for the teammate
 
     def test_a_status_file_captured_from_a_real_run_with_the_new_mod(self):
@@ -243,7 +243,7 @@ class AgentsTest(Base):
         now = r["updatedAt"] + 1
         p = self.build(mods={"%82": r}, now=now)["projects"][0]
         self.assertEqual(p["agents"][0], {"window": "claude", "pane": "%82", "state": "working", "state_s": 11, "turn_s": 11,
-                                          "tool": "Bash: sleep 20; echo done"})
+                                          "tool": "Bash: sleep 20; echo done", "spinner": False, "tokens": None, "tool_child": None})
         self.assertEqual([a for a in p["alerts"] if a["kind"] in ("failing", "stuck")], [])
 
     def test_a_tool_with_no_arg_is_just_its_name(self):
diff --git a/board/tests/test_overview_api.py b/board/tests/test_overview_api.py
index 5da0378..b755694 100644
--- a/board/tests/test_overview_api.py
+++ b/board/tests/test_overview_api.py
@@ -111,7 +111,7 @@ class OverviewApiTest(unittest.TestCase):
         (d / "s.json").write_text(json.dumps(rec))
         ov = server.build_overview(1000.0)
         self.assertEqual(ov["projects"][0]["agents"], [{"window": "claude", "pane": "%1", "state": "working", "state_s": 2, "turn_s": 10,
-                                                        "tool": "Bash: zsh tools/tests/run-all.zsh"}])
+                                                        "tool": "Bash: zsh tools/tests/run-all.zsh", "spinner": False, "tokens": None, "tool_child": None}])
 
     def test_tc_overseer_off_never_spawns(self):
         server._last["windows"] = {"proj": {"claude": 1}}     # no overseer running, a project with a claude window
diff --git a/board/tests/test_overview_stall.py b/board/tests/test_overview_stall.py
new file mode 100644
index 0000000..5ba0aaf
--- /dev/null
+++ b/board/tests/test_overview_stall.py
@@ -0,0 +1,110 @@
+"""Overview fields for the stall watch (spec docs/superpowers/specs/2026-11-26-stall-watch-design.md D1, D5): each agent's
+spinner sample and Bash-child flag, and the queue standstill's task and branch fingerprints."""
+import sys
+import tempfile
+import unittest
+from pathlib import Path
+from unittest import mock
+
+HERE = Path(__file__).resolve().parent.parent
+sys.path.insert(0, str(HERE))
+import overview  # noqa: E402
+
+NOW = 1_800_000_000.0
+CLAUDE = "/Users/u/.local/share/claude/versions/2.1.332 --agent-id rev@t --agent-name rev"
+BASH = "/bin/zsh -c source /Users/u/.claude/shell-snapshots/snapshot-zsh-1.sh && eval 'npm test' < /dev/null"
+
+
+def ps(*lines):
+    return overview.parse_ps("\n".join(lines) + "\n")
+
+
+TEAMMATE_IDLE = ps(f"  500     1  16:00:00  1:10.00 {CLAUDE}",
+                   "  510   500  16:00:00  0:00.08 node /Users/u/.claude/plugins/cache/discord/discord-mcp-stub.js")
+TEAMMATE_BASH = ps(f"  500     1  16:00:00  1:10.00 {CLAUDE}", f"  600   500     07:00  0:00.01 {BASH}",
+                   "  700   600     07:00  0:05.00 node /usr/local/bin/npm test")
+LEAD_BASH = ps("  400     1  16:00:00  0:01.00 -zsh", "  401   400  16:00:00  1:00.00 claude --model opus",
+               f"  402   401     02:00  0:00.01 {BASH}")
+
+
+def session(spinner=(True, "21.0k"), pid=500):
+    pane = {"id": "%9", "index": 0, "title": "", "command": "2.1.332", "path": "/p", "active": True, "kind": "claude",
+            "status": "working", "preview": [], "spinner": list(spinner), "pid": pid}
+    return {"name": "p", "path": "/p", "windows": [{"index": 2, "name": "✦ rev", "panes": [pane]}]}
+
+
+class AgentSampleTest(unittest.TestCase):
+    def agent(self, procs, **kw):
+        return overview.agents(session(**kw), {}, NOW, lambda: procs)[0]
+
+    def test_live_spinner_with_no_bash_child(self):
+        a = self.agent(TEAMMATE_IDLE)
+        # mutation: count the MCP server as a tool child (any child of claude) -> tool_child True, this fails
+        self.assertEqual((a["spinner"], a["tokens"], a["tool_child"]), (True, "21.0k", False))
+
+    def test_a_bash_tool_shell_is_a_tool_child(self):
+        # mutation: tool_child returns False always -> this fails
+        self.assertIs(self.agent(TEAMMATE_BASH)["tool_child"], True)
+
+    def test_the_lead_layout_zsh_then_claude(self):
+        a = overview.agents(session(pid=400), {}, NOW, lambda: LEAD_BASH)[0]
+        # mutation: look only at the pane root's own children -> the zsh root has no Bash child, False, this fails
+        self.assertIs(a["tool_child"], True)
+
+    def test_unknown_without_a_sample_or_pid(self):
+        self.assertIsNone(self.agent({})["tool_child"])          # ps failed: _once gives {}
+        self.assertIsNone(self.agent(TEAMMATE_IDLE, pid=None)["tool_child"])
+        self.assertIsNone(overview.agents(session(), {}, NOW)[0]["tool_child"])   # no procs getter
+
+    def test_no_live_spinner_skips_the_sample(self):
+        calls = []
+        a = overview.agents(session(spinner=(False, None)), {}, NOW, lambda: calls.append(1) or TEAMMATE_IDLE)[0]
+        self.assertEqual((a["spinner"], a["tokens"], a["tool_child"], calls), (False, None, None, []))
+
+    def test_a_pane_without_a_sample_reads_not_live(self):
+        s = session()
+        del s["windows"][0]["panes"][0]["spinner"]
+        self.assertEqual(overview.agents(s, {}, NOW)[0]["spinner"], False)
+
+
+def view(*tasks, active=True):
+    return {"name": "plan", "active": active, "tasks": list(tasks)}
+
+
+def task(i, subject, status, owner="", queue=False):
+    return {"id": str(i), "subject": subject, "status": status, "owner": owner, "state": "", "queue": queue}
+
+
+QUEUED = (task(1, "Plan & run: d.md", "in_progress", queue=True),)
+
+
+class ProgressTest(unittest.TestCase):
+    def test_tasks_digest_follows_status_owner_and_new_tasks(self):
+        a = overview.progress(view(*QUEUED, task(2, "x", "pending")), None, None)
+        b = overview.progress(view(*QUEUED, task(2, "x", "blocked")), None, None)
+        c = overview.progress(view(*QUEUED, task(2, "x", "pending", owner="rev")), None, None)
+        d = overview.progress(view(*QUEUED, task(2, "x", "pending"), task(3, "y", "pending")), None, None)
+        self.assertEqual(len({a["tasks"], b["tasks"], c["tasks"], d["tasks"]}), 4)
+        self.assertEqual(a, overview.progress(view(*QUEUED, task(2, "x", "pending")), None, None))
+
+    def test_heads_digest_and_a_failing_git(self):
+        h1 = overview.progress(view(), "/p", lambda root: "abc refs/heads/main\n")["heads"]
+        h2 = overview.progress(view(), "/p", lambda root: "abd refs/heads/main\n")["heads"]
+        self.assertNotEqual(h1, h2)
+        self.assertIsNone(overview.progress(view(), "/p", lambda root: (_ for _ in ()).throw(OSError("no git")))["heads"])
+        self.assertIsNone(overview.progress(view(), "/p", None)["heads"])
+
+    def test_record_has_progress_only_in_queue_mode(self):
+        def rec(v):
+            with tempfile.TemporaryDirectory() as td, mock.patch("overview.planview.view", return_value=v):
+                return overview.record({"name": "p", "path": td}, [], NOW, home=Path(td), state_dir=Path(td),
+                                       tmux=lambda *a, check=False: "", th=overview.usage.DEFAULT_ALERTS, spend=None,
+                                       activity={}, mods={}, heads=lambda root: "abc refs/heads/main\n")
+        self.assertIsNone(rec(view(task(2, "x", "pending")))["progress"])
+        p = rec(view(*QUEUED))["progress"]
+        # mutation: record() calls progress(view, root, None) (heads not passed on) -> heads None, this fails
+        self.assertIsNotNone(p["heads"])
+
+
+if __name__ == "__main__":
+    unittest.main()
diff --git a/board/tests/test_overview_watch.py b/board/tests/test_overview_watch.py
index 6ac709b..7ca97b8 100644
--- a/board/tests/test_overview_watch.py
+++ b/board/tests/test_overview_watch.py
@@ -97,7 +97,7 @@ class RecordGatingTest(unittest.TestCase):
         r = self.rec(view(task(1, "Plan & run: d.md", "in_progress", queue=True), task(2, "Task 2: x", "in_progress", owner="fake")), calls)
         self.assertTrue(r["queue"])
         self.assertEqual(len(r["owned"]), 1)
-        self.assertEqual(tuple(r)[-6:], ("queue", "owned", "awake", "pace", "runs", "agents"))
+        self.assertEqual(tuple(r)[-7:], ("queue", "owned", "awake", "pace", "runs", "agents", "progress"))
 
 
 class AwakeTest(unittest.TestCase):
@@ -140,7 +140,7 @@ class PlanviewQueueFlagTest(unittest.TestCase):
 
 class RecordKeysTest(unittest.TestCase):
     def test_new_keys_sit_before_agents(self):
-        self.assertEqual(overview.RECORD_KEYS[-6:], ("queue", "owned", "awake", "pace", "runs", "agents"))
+        self.assertEqual(overview.RECORD_KEYS[-7:], ("queue", "owned", "awake", "pace", "runs", "agents", "progress"))
 
 
 if __name__ == "__main__":
```

```json:metadata
{"files": ["board/overview.py", "board/tests/test_overview.py", "board/tests/test_overview_api.py", "board/tests/test_overview_watch.py", "board/tests/test_overview_stall.py"], "verifyCommand": "TC_STATE=$(mktemp -d) python3 -m unittest board.tests.test_overview_stall board.tests.test_overview board.tests.test_overview_api board.tests.test_overview_watch board.tests.test_watch_runs_fixes", "acceptanceCriteria": ["RECORD_KEYS ends with agents, progress", "agents entries carry spinner/tokens/tool_child; MCP child -> False, Bash tool shell child -> True, lead zsh->claude->Bash layout -> True", "tool_child None without a ps getter, sample or pid; no ps call without a live spinner", "progress tasks digest follows status/owner/count, heads digest follows heads(root), None on failure; progress None outside queue mode"], "modelTier": "mechanical"}
```

---

### Task 3: The stall watch in board/watch.py

**Goal:** `Watch.observe` acts on flat panes and standing queues as spec D2-D7 say: one alert (and in queue mode one lead nudge) at 15 min flat, one Escape at 30 min in queue mode, the typed line, lead nudge and post once the pane is ready, one no-response alert 10 min after the Esc, and an hourly standstill post.

**Files:**
- Modify: `board/watch.py` (module docstring; `STALL_DEFAULTS`, `STALL_KEEP_S`, `load_stall`; `Watch.__init__(keys=)`, `self.stall`, `self.moved`; `_save` writes `stall`; `observe` loads `stall` and calls `_watch_stalls` in its own try; new `_watch_stalls`, `_stall_pane`, `_stall_nudge`, `_after_esc`, `_standstill`)
- Modify: `board/notify.py` (`KINDS` gains `stall`, `standstill`), `board/discord_feed.py` (`NOTIFY_TIERS` maps both to `critical`), `docs/superpowers/run-caps.json` (the `stall` key)
- Create: `board/tests/test_watch_stall.py`

**Acceptance Criteria:** (each is a test in `test_watch_stall.py`; records are shape-exact, `dict.fromkeys(overview.RECORD_KEYS)`)
- [ ] `✦ rev`, no task owner, live spinner, tokens `21.0k` on every overview: nothing at 14 min; at 15 min exactly one nudge and one `stall` alert, both the D2 text; nothing more at 20 min.
- [ ] Same pane: exactly one `("%9", "Escape")` at 30 min; after it reports `ready`, one typed D3 line and one lead nudge with the D3 lead text; still flat through 45 min: one `rev did not respond to Esc` and no second Escape, however long it stays flat.
- [ ] Tokens change at 20 min: no Escape at 30; a fresh 15-min alert at 35 (`↓ 22.4k`); the Escape at 50.
- [ ] `tool_child True` (a live Bash child) or None (no sample) for 40 min: no alert, nudge or key.
- [ ] Lead pane flat: at 15 min the lead alert only (no nudge); at 30 one Escape to `%1`; once ready the D4 line and the D4 alert; no nudge at any point.
- [ ] A new `Watch` on the same state dir at 20 min flat: the Escape comes at 30, not 51, and the D2 nudge is not repeated.
- [ ] Outside queue mode: only the D2 alert; no nudge, key or typed line by 40 min.
- [ ] Standstill: posts at 60 and 120 min with the exact D5 text and `project` `p`; a token change at 70 means no post at 120; a change in `progress.tasks`, `progress.heads` or `last_run` restarts the hour; no post outside queue mode.
- [ ] `load_stall` reads the `stall` key and fills missing values from `STALL_DEFAULTS`; a missing key, a bad file and a missing file give the defaults; `docs/superpowers/run-caps.json` carries exactly the defaults.
- [ ] A raising key sender and a malformed agent entry never make `observe` raise.
- [ ] Existing watch, run-watch, notify and discord-feed tests still pass.

**Verify:** `TC_STATE=$(mktemp -d) python3 -m unittest board.tests.test_watch_stall board.tests.test_watch board.tests.test_watch_runs board.tests.test_watch_runs_fixes board.tests.test_notify_watch board.tests.test_notify board.tests.test_discord_feed` → `OK`

**Steps:**

- [ ] **Step 1: Add the failing tests.** Apply the `board/tests/test_watch_stall.py` section of the diff below. Run `TC_STATE=$(mktemp -d) python3 -m unittest board.tests.test_watch_stall`. Expected: errors, `TypeError: Watch.__init__() got an unexpected keyword argument 'keys'` (and `AttributeError` for `load_stall`).
- [ ] **Step 2: Implement.** Apply the `board/watch.py`, `board/notify.py`, `board/discord_feed.py` and `docs/superpowers/run-caps.json` sections. How it fits the existing watch (differences from the run watch it sits beside, checked): it runs for every project in the overview, not only queue-mode ones (`recs`), because D7's alert fires outside queue mode; its entries are keyed `<project>\tstall\t<window>` and reset when the window's pane id changes; the standstill state is memory only (assumption A2) and is skipped for a record whose `progress` is None (A3); `_watch_stalls` runs inside its own `try`, so a bug there never stops the night watch or the run watch. `load_stall` goes between `load_caps` and `cap_for`; leave `cap_for` (now matched over a list of command lines), the `nokill` skip and the `pane`/`bg` fields of a killed entry as they are.
- [ ] **Step 3: Mutation checks** (each must fail the named test; restore after each):
  - `_save` writes no `stall` key → `test_a_board_restart_at_20_min_keeps_the_stretch`.
  - `live = bool(a.get("spinner"))` (ignore `tool_child`) → `test_a_live_bash_child_is_the_run_watch_case`, `test_an_unknown_child_is_not_flat`.
  - drop `queue and` from the Escape condition → `test_only_the_discord_alert`.
  - in `_after_esc`, `st["nudge"] = text` for the lead too → `test_discord_only_at_15_then_escape_and_the_d4_line`.
  - in `_stall_pane`, skip agents whose name is not an owner in `p["owned"]` → `test_one_nudge_and_one_alert_at_15_min_none_before_none_again`.
- [ ] **Step 4: Run the Verify line.** Expected `OK`.
- [ ] **Step 5: Commit.** `git add board/watch.py board/notify.py board/discord_feed.py docs/superpowers/run-caps.json board/tests/test_watch_stall.py`, commit `feat(board): stall watch, interrupt a flat agent and post a standing queue`, ending with the attribution trailer your harness specifies.

```diff
diff --git a/board/discord_feed.py b/board/discord_feed.py
index 846c86b..177987d 100644
--- a/board/discord_feed.py
+++ b/board/discord_feed.py
@@ -675,7 +675,7 @@ def tick(project, record, root, now, lead_tasks=None, list_id="", live=None, lim
 NOTIFY_TIERS = {"needs_you": "decision", "test_failed": "critical", "failing": "critical", "stuck": "critical",
                 "plan_done": "progress", "lead_idle": "routine", "context": "routine", "usage": "routine",
                 "teammate_gone": "critical", "teammate_silent": "critical", "awake_dropped": "critical", "weekly_pace": "critical",
-                "watch": "critical", "run_overdue": "critical"}
+                "watch": "critical", "run_overdue": "critical", "stall": "critical", "standstill": "critical"}
 
 
 def channel_of(project):
diff --git a/board/notify.py b/board/notify.py
index c80f773..94ce704 100644
--- a/board/notify.py
+++ b/board/notify.py
@@ -12,7 +12,7 @@ import time
 from collections import deque
 
 KINDS = ("needs_you", "plan_done", "test_failed", "lead_idle", "context", "usage", "failing", "stuck",
-         "teammate_gone", "teammate_silent", "awake_dropped", "weekly_pace", "run_overdue")
+         "teammate_gone", "teammate_silent", "awake_dropped", "weekly_pace", "run_overdue", "stall", "standstill")
 RATE_S = 300      # at most one event of a kind per project in this window
 IDLE_S = 900      # a lead idle this long with open tasks is event 4
 USAGE_KINDS = ("burn", "total", "day_total")
diff --git a/board/tests/test_watch_stall.py b/board/tests/test_watch_stall.py
new file mode 100644
index 0000000..178326b
--- /dev/null
+++ b/board/tests/test_watch_stall.py
@@ -0,0 +1,273 @@
+"""Stall watch (spec docs/superpowers/specs/2026-11-26-stall-watch-design.md): fake clock, shape-exact overview records
+(RECORD_KEYS) built here, recorder seams for nudge, alert, tell and keys. Every test runs in a temp state dir (TC_STATE too)."""
+import json
+import os
+import sys
+import tempfile
+import unittest
+from pathlib import Path
+
+HERE = Path(__file__).resolve().parent.parent
+sys.path.insert(0, str(HERE))
+import discord_feed, notify, overview, watch  # noqa: E402
+
+T0 = 1_800_000_000.0
+MIN = 60
+
+
+def agent(window, pane, state="working", spinner=True, tokens="21.0k", tool_child=False):
+    return {"window": window, "pane": pane, "state": state, "state_s": None, "turn_s": None, "tool": None,
+            "spinner": spinner, "tokens": tokens if spinner else None, "tool_child": tool_child if spinner else None}
+
+
+def project(agents, name="p", queue=True, progress=None, last_run=None, total=3, done=1):
+    r = dict.fromkeys(overview.RECORD_KEYS)
+    r.update({"project": name, "path": f"/{name}", "attached": True, "needs_you": [], "last_run": last_run, "alerts": [],
+              "plan": {"name": "plan-a", "active": True, "done": done, "total": total, "in_progress": []},
+              "lead": {"status": "working", "last_active": 100.0, "idle_s": 0}, "artifacts": [], "epoch": 0,
+              "spend_today": 0.0, "queue": queue, "owned": [], "awake": True, "pace": None, "runs": [], "agents": agents,
+              "progress": (progress or {"tasks": "t0", "heads": "h0"}) if queue else None})
+    return r
+
+
+def lead(state="ready", **kw):
+    return agent("claude", "%1", state=state, spinner=kw.pop("spinner", False), **kw)
+
+
+def rev(**kw):
+    return agent("✦ rev", "%9", **kw)
+
+
+class Clock:
+    def __init__(self, t=T0):
+        self.t = t
+
+    def __call__(self):
+        return self.t
+
+
+class Base(unittest.TestCase):
+    def setUp(self):
+        self.td = tempfile.TemporaryDirectory()
+        self.addCleanup(self.td.cleanup)
+        self.dir = Path(self.td.name)
+        old = os.environ.get("TC_STATE")
+        os.environ["TC_STATE"] = str(self.dir)
+        self.addCleanup(lambda: os.environ.pop("TC_STATE") if old is None else os.environ.__setitem__("TC_STATE", old))
+        self.caps = self.dir / "run-caps.json"
+        self.caps.write_text(json.dumps({"default_s": 900, "caps": []}))   # no "stall" key: the defaults
+        self.clock = Clock()
+        self.nudges, self.alerts, self.told, self.keys = [], [], [], []
+        self.w = self.watch()
+
+    def watch(self):
+        return watch.Watch(now=self.clock, nudge=lambda p, line: self.nudges.append(line),
+                           alert=lambda ev: self.alerts.append(ev), tell=lambda pane, line: self.told.append((pane, line)) or True,
+                           keys=lambda pane, key: self.keys.append((pane, key)), state_dir=self.dir, caps_file=self.caps)
+
+    def at(self, minutes, *agents, **kw):
+        """One overview at T0 + minutes with the given agents (default: the lead ready, rev flat at 21.0k)."""
+        self.clock.t = T0 + minutes * MIN
+        return self.w.observe({"projects": [project(list(agents) or [lead(), rev()], **kw)]}, [])
+
+    def run_minutes(self, until, step=1, **kw):
+        for m in range(0, until + 1, step):
+            self.at(m, **kw)
+
+    def texts(self, kind="stall"):
+        return [ev["text"] for ev in self.alerts if ev["kind"] == kind]
+
+
+D2 = "[Watch] teammate rev busy 15 min with no progress (↓ 21.0k tokens unchanged): check it."
+D3_TELL = "[Watch] you were interrupted after 30 min with no output: re-read your brief and report to the lead."
+D3_LEAD = "[Watch] interrupted rev after 30 min with no progress: read its report or replace it."
+D4_TELL = "[Watch] you were interrupted after 30 min with no output: continue the queue."
+
+
+class TeammateWarnTest(Base):
+    def test_one_nudge_and_one_alert_at_15_min_none_before_none_again(self):
+        self.run_minutes(14)
+        self.assertEqual((self.nudges, self.alerts), ([], []))
+        self.run_minutes(20)
+        # mutation: key the check on task owners (skip agents not in rec["owned"]) -> rev owns no task, no nudge, this fails
+        self.assertEqual(self.nudges, [D2])
+        self.assertEqual(self.texts(), [D2])
+        self.assertEqual(self.alerts[0]["project"], "p")
+        self.assertEqual(self.keys, [])
+
+    def test_the_nudge_waits_for_the_lead_to_be_ready(self):
+        for m in range(0, 17):
+            self.at(m, lead(state="working"), rev())
+        self.assertEqual((self.nudges, self.texts()), ([], [D2]))   # the alert does not wait
+        self.at(17)
+        self.assertEqual(self.nudges, [D2])
+
+    def test_stall_kinds_are_critical_notify_kinds(self):
+        for k in ("stall", "standstill"):
+            self.assertIn(k, notify.KINDS)
+            self.assertEqual(discord_feed.NOTIFY_TIERS[k], "critical")
+
+
+class TeammateInterruptTest(Base):
+    def test_one_escape_at_30_then_the_line_and_the_lead_nudge(self):
+        self.run_minutes(29)
+        self.assertEqual(self.keys, [])
+        self.at(30)
+        self.assertEqual(self.keys, [("%9", "Escape")])
+        self.at(31)   # still drawn busy: nothing typed yet
+        self.assertEqual(self.told, [])
+        self.at(32, lead(), rev(state="ready", spinner=False))
+        self.assertEqual(self.told, [("%9", D3_TELL)])
+        self.assertEqual(self.nudges, [D2, D3_LEAD])
+        self.assertIn(D3_LEAD, self.texts())
+        self.at(33, lead(), rev(state="ready", spinner=False))
+        self.assertEqual((len(self.told), len(self.nudges), len(self.keys)), (1, 2, 1))
+
+    def test_still_flat_10_min_after_the_escape(self):
+        self.run_minutes(45)
+        # mutation: drop the esc_at branch (an entry with esc_at goes through the warn/Esc path again) -> a second Escape, this fails
+        self.assertEqual(self.keys, [("%9", "Escape")])
+        self.assertEqual(self.texts().count("rev did not respond to Esc"), 1)
+        self.assertEqual(self.told, [])
+        self.assertLess(self.texts().index(D2), self.texts().index("rev did not respond to Esc"))
+        for m in range(46, 200, 5):   # does nothing more, however long it stays flat
+            self.at(m)
+        self.assertEqual((len(self.keys), self.texts().count("rev did not respond to Esc")), (1, 1))
+
+    def test_tokens_moving_at_20_min_reset_the_stretch(self):
+        self.run_minutes(19)
+        self.assertEqual(self.texts(), [D2])
+        for m in range(20, 50):
+            self.at(m, lead(), rev(tokens="22.4k"))
+        # mutation: keep flat_since when tokens change -> an Escape at 30, this fails
+        self.assertEqual(self.keys, [])
+        self.assertEqual(self.texts()[-1], "[Watch] teammate rev busy 15 min with no progress (↓ 22.4k tokens unchanged): check it.")
+        self.assertEqual(self.alerts[-1]["ts"], T0 + 35 * MIN)   # a fresh 15 min count from minute 20
+        self.at(50, lead(), rev(tokens="22.4k"))
+        self.assertEqual(self.keys, [("%9", "Escape")])
+
+
+class BashChildTest(Base):
+    def test_a_live_bash_child_is_the_run_watch_case(self):
+        for m in range(0, 41):
+            self.at(m, lead(), rev(tool_child=True))
+        # mutation: ignore tool_child (flat = spinner live and tokens unchanged) -> an alert at 15 and an Escape at 30, this fails
+        self.assertEqual((self.alerts, self.nudges, self.keys), ([], [], []))
+
+    def test_an_unknown_child_is_not_flat(self):
+        for m in range(0, 41):
+            self.at(m, lead(), rev(tool_child=None))   # no process sample
+        self.assertEqual((self.alerts, self.keys), ([], []))
+
+
+class LeadStallTest(Base):
+    def lead_busy(self, state="working"):
+        return lead(state=state, spinner=state != "ready", tokens="88.1k")
+
+    def test_discord_only_at_15_then_escape_and_the_d4_line(self):
+        for m in range(0, 30):
+            self.at(m, self.lead_busy())
+        self.assertEqual(self.texts(), ["[Watch] lead busy 15 min with no progress (↓ 88.1k tokens unchanged)."])
+        self.assertEqual(self.nudges, [])
+        self.at(30, self.lead_busy())
+        self.assertEqual(self.keys, [("%1", "Escape")])
+        self.at(31, self.lead_busy("ready"))
+        self.assertEqual(self.told, [("%1", D4_TELL)])
+        self.assertEqual(self.texts()[-1], "[Watch] interrupted the lead after 30 min with no progress: told it to continue the queue.")
+        # mutation: in _after_esc set st["nudge"] = text for the lead too -> the lead is nudged about itself, this fails
+        self.assertEqual(self.nudges, [])
+
+
+class RestartTest(Base):
+    def test_a_board_restart_at_20_min_keeps_the_stretch(self):
+        self.run_minutes(20)
+        self.w = self.watch()   # a new board process on the same state dir
+        for m in range(21, 30):
+            self.at(m)
+        self.assertEqual(self.keys, [])
+        self.at(30)
+        # mutation: do not persist self.stall in watch.json -> the new Watch starts the stretch at 21, no Escape until 51, this fails
+        self.assertEqual(self.keys, [("%9", "Escape")])
+        self.assertEqual(self.nudges, [D2])   # not nudged a second time after the restart
+
+
+class OutsideQueueTest(Base):
+    def test_only_the_discord_alert(self):
+        self.run_minutes(40, queue=False)
+        # mutation: drop the queue check on the Escape -> an Escape at 30, this fails
+        self.assertEqual(self.texts(), [D2])
+        self.assertEqual((self.nudges, self.keys, self.told), ([], [], []))
+
+
+class StandstillTest(Base):
+    def still(self, minutes, **kw):
+        return self.at(minutes, lead(), rev(spinner=False), **kw)
+
+    def test_posts_at_60_and_120(self):
+        for m in range(0, 121, 5):
+            self.still(m)
+        self.assertEqual(self.texts("standstill"), ["nothing has moved for 60 min (2 open tasks; lead working)",
+                                                    "nothing has moved for 120 min (2 open tasks; lead working)"])
+        self.assertEqual(self.alerts[0]["project"], "p")   # the feed line reads `p: nothing has moved …`
+
+    def test_a_change_at_70_means_no_post_at_120(self):
+        for m in range(0, 66, 5):
+            self.still(m)
+        self.at(70, lead(), rev(spinner=True, tokens="3.0k", tool_child=True))   # a token count moved
+        for m in range(75, 126, 5):
+            self.still(m)
+        # mutation: leave moved_at alone when the signature changes -> a second post at 120, this fails
+        self.assertEqual(self.texts("standstill"), ["nothing has moved for 60 min (2 open tasks; lead working)"])
+
+    def test_each_signal_counts_as_movement(self):
+        for kw in ({"progress": {"tasks": "t1", "heads": "h0"}}, {"progress": {"tasks": "t0", "heads": "h1"}},
+                   {"last_run": {"id": "r1", "exit": None}}):
+            with self.subTest(kw=kw):
+                self.alerts.clear()
+                self.w = self.watch()
+                for m in range(0, 31, 5):
+                    self.still(m)
+                for m in range(35, 100, 5):
+                    self.still(m, **kw)
+                # the change at 35 restarts the hour: no post before 95
+                self.assertEqual(self.texts("standstill"), ["nothing has moved for 60 min (2 open tasks; lead working)"])
+                self.assertEqual(self.alerts[0]["ts"], T0 + 95 * MIN)
+
+    def test_not_outside_queue_mode(self):
+        for m in range(0, 121, 5):
+            self.still(m, queue=False)
+        self.assertEqual(self.texts("standstill"), [])
+
+
+class ThresholdTest(Base):
+    def test_a_stall_key_sets_the_thresholds(self):
+        self.caps.write_text(json.dumps({"caps": [], "stall": {"warn_s": 120, "interrupt_s": 300}}))
+        self.assertEqual(watch.load_stall(self.caps), {"warn_s": 120, "interrupt_s": 300, "esc_grace_s": 600, "standstill_s": 3600})
+        self.run_minutes(6)
+        self.assertEqual(self.texts()[0], "[Watch] teammate rev busy 2 min with no progress (↓ 21.0k tokens unchanged): check it.")
+        self.assertEqual(self.keys, [("%9", "Escape")])
+
+    def test_missing_key_and_bad_file_fall_back(self):
+        self.assertEqual(watch.load_stall(self.caps), watch.STALL_DEFAULTS)
+        bad = self.dir / "bad.json"
+        bad.write_text("{nope")
+        self.assertEqual(watch.load_stall(bad), watch.STALL_DEFAULTS)
+        self.assertEqual(watch.load_stall(self.dir / "absent.json"), watch.STALL_DEFAULTS)
+
+    def test_the_repo_file_carries_the_defaults(self):
+        self.assertEqual(json.loads(watch.CAPS_FILE.read_text())["stall"], watch.STALL_DEFAULTS)
+
+
+class NeverRaisesTest(Base):
+    def test_a_failing_escape_and_a_malformed_agent(self):
+        def boom(pane, key):
+            raise RuntimeError("no server")
+        self.w.keys = boom
+        self.run_minutes(31)
+        self.assertEqual(self.keys, [])
+        self.at(32, {"window": "✦ odd"}, lead(), rev())   # an agent entry missing every field
+        self.assertIn(D2, self.texts())
+
+
+if __name__ == "__main__":
+    unittest.main()
diff --git a/board/watch.py b/board/watch.py
index 6d98ec0..4e349df 100644
--- a/board/watch.py
+++ b/board/watch.py
@@ -1,5 +1,7 @@
 """watch: the night watch. Acts on the notifier's events for projects in queue mode: one nudge to the lead per stall,
 the awake fix, one re-alert after REALERT_S, a heartbeat on every overview. Spec docs/superpowers/specs/2026-11-23-night-watch-design.md.
+The stall watch (spec 2026-11-26-stall-watch-design.md): a Claude pane whose live spinner's token count stays flat is
+alerted, then interrupted with one Escape; a queue where nothing moves for an hour is posted.
 
 Deterministic, no LLM, no thread of its own: server.py calls Watch.observe(ov, events) after Notifier.observe on each
 overview. Clock, tmux-ctl runner, nudge and alert sinks are injected. State: <state_dir>/watch.json (open stalls),
@@ -27,6 +29,8 @@ DEFAULT_CAPS = {"default_s": 900, "caps": [
     {"match": "node --test", "cap_s": 360}, {"match": "npm test", "cap_s": 360},
     {"match": "unittest discover -s board/tests", "cap_s": 1080},
     {"match": "tools/tests/all.zsh", "cap_s": 1620}, {"match": "tools/tests/run-all.zsh", "cap_s": 1620}]}
+STALL_DEFAULTS = {"warn_s": 900, "interrupt_s": 1800, "esc_grace_s": 600, "standstill_s": 3600}   # run-caps.json "stall"
+STALL_KEEP_S = 3600   # an interrupted pane's entry never outlives this after its Esc, unless it is still flat (no response)
 FLAT_KILL = 2
 FLAT_KILL_S = 120
 KILL_GRACE_S = 10
@@ -50,6 +54,21 @@ def load_caps(path=None):
         return DEFAULT_CAPS
 
 
+def load_stall(path=None):
+    """The stall thresholds {warn_s, interrupt_s, esc_grace_s, standstill_s}: the run-caps file's "stall" key (same lookup
+    as load_caps), each missing or unreadable value from STALL_DEFAULTS."""
+    p = Path(path or os.environ.get("TC_RUN_CAPS") or CAPS_FILE)
+    try:
+        d = json.loads(p.read_text()).get("stall") or {}
+        return {k: int(d.get(k, v)) for k, v in STALL_DEFAULTS.items()}
+    except (OSError, ValueError, TypeError, AttributeError) as e:
+        k = (str(p), "stall", type(e).__name__)
+        if k not in _caps_logged:
+            _caps_logged.add(k)
+            print(f"watch: stall thresholds {p}: {type(e).__name__}: {e}; using the defaults", file=sys.stderr, flush=True)
+        return dict(STALL_DEFAULTS)
+
+
 def cap_for(cmd, caps):
     """The cap of the first line that any cap's `match` is a substring of (within one line, the first such cap), else
     default_s. `cmd` is one command line or a list, outermost first: the run's collapsed chain, the run, its subtree.
@@ -99,7 +118,8 @@ def nudge_line(kind, key, rec, stall):
 
 
 class Watch:
-    def __init__(self, now=time.time, run=None, nudge=None, alert=None, state_dir=None, tell=None, kill=os.kill, caps_file=None):
+    def __init__(self, now=time.time, run=None, nudge=None, alert=None, state_dir=None, tell=None, kill=os.kill, caps_file=None,
+                 keys=None):
         """run(argv) -> output, raises on failure (argv starts with "awake"; the caller prefixes tmux-ctl).
         nudge(project, line) queues one line for the lead's pane. alert(event) posts one Discord line (notify.discord_sink)."""
         self.now = now
@@ -113,6 +133,9 @@ class Watch:
         self.tell = tell or (lambda pane, line: False)   # tell(pane, line) -> True when typed into a teammate's pane
         self.kill = kill     # kill(pid, sig), os.kill's shape
         self.caps_file = caps_file
+        self.keys = keys or (lambda pane, key: (_ for _ in ()).throw(RuntimeError("no key sender")))   # keys(pane, "Escape")
+        self.stall = None    # stall watch entries, "<project>\tstall\t<window>" -> {...}, from the same file
+        self.moved = {}      # queue standstill, project -> {sig, moved_at, posted_at}; memory only (a restart restarts the hour)
 
     @property
     def dir(self):
@@ -140,7 +163,7 @@ class Watch:
 
     def _save(self):
         try:
-            _write_json(self.file, {"stalls": self.stalls, "runs": self.runs or {}})
+            _write_json(self.file, {"stalls": self.stalls, "runs": self.runs or {}, "stall": self.stall or {}})
         except OSError as e:
             print(f"watch: save failed: {e}", file=sys.stderr, flush=True)
 
@@ -160,6 +183,8 @@ class Watch:
             self._queue = frozenset(k.split("\t")[0] for k in self.stalls)
         if self.runs is None:
             self.runs = self._load("runs")
+        if self.stall is None:
+            self.stall = self._load("stall")
         recs = {p["project"]: p for p in ov.get("projects") or [] if p.get("queue")}
         try:
             _write_json(self.heartbeat, {"at": iso(now), "queue": sorted(recs)})
@@ -213,6 +238,12 @@ class Watch:
                 acts.append(("realert", project, kind, key, text))
         if self._watch_runs(recs, now, acts):
             changed = True
+        try:
+            if self._watch_stalls(ov, recs, now, acts):
+                changed = True
+        except Exception as e:   # noqa: BLE001 - observe never raises; the rest of the watch has run
+            print(f"watch: stall watch failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
+            changed = True
         if changed:
             self._save()
         return acts
@@ -350,3 +381,136 @@ class Watch:
             st["escalated"] = True
             changed = True
         return changed
+
+    # ---------------------------------------------------------------- stall watch (spec 2026-11-26-stall-watch-design.md)
+
+    def _watch_stalls(self, ov, recs, now, acts):
+        """D1-D7 for every project (queue mode or not): each `✦` pane and the lead's `claude` pane; D5 for queue-mode
+        projects. True when self.stall changed (self.moved is memory only: its changes never write watch.json)."""
+        th, changed, seen = load_stall(self.caps_file), False, set()
+        for p in ov.get("projects") or []:
+            project, queue = p["project"], p["project"] in recs
+            for a in p.get("agents") or []:
+                w = a.get("window") or ""
+                if w != "claude" and not w.startswith("✦ "):
+                    continue
+                k = _key(project, "stall", w)
+                seen.add(k)
+                changed |= self._stall_pane(p, queue, a, k, now, th, acts)
+            if queue and p.get("progress") is not None:   # no fingerprint: unknown is never read as standing still
+                self._standstill(p, now, th, acts)
+        for k in [k for k in self.stall if k not in seen]:
+            del self.stall[k]   # the window is gone, or its project closed
+            changed = True
+        for project in [x for x in self.moved if x not in recs]:
+            del self.moved[project]   # queue mode off
+        return changed
+
+    def _stall_pane(self, p, queue, a, k, now, th, acts):
+        project, w = p["project"], a["window"]
+        lead, name = w == "claude", ("lead" if w == "claude" else w.removeprefix("✦ "))
+        st, changed = self.stall.get(k), False
+        if st is not None and st.get("pane") != a.get("pane"):
+            del self.stall[k]   # another pane in the same window (a replaced teammate): a fresh stretch
+            st, changed = None, True
+        live = bool(a.get("spinner")) and a.get("tool_child") is False   # a live Bash child: the run watch's case (D1)
+        if st is not None and st.get("esc_at") is not None:
+            return self._after_esc(p, a, k, st, lead, name, live, now, th, acts) or changed
+        if not live:
+            if st is not None:
+                del self.stall[k]
+                changed = True
+            return changed
+        if st is None or st.get("tokens") != a.get("tokens"):
+            self.stall[k] = {"project": project, "pane": a["pane"], "tokens": a.get("tokens"), "flat_since": now,
+                             "warned_at": None, "nudge": None, "esc_at": None}
+            return True
+        flat_s = now - st["flat_since"]
+        n, tok = int(flat_s // 60), st.get("tokens") or "?"
+        if st.get("warned_at") is None and flat_s >= th["warn_s"]:
+            text = (f"[Watch] lead busy {n} min with no progress (↓ {tok} tokens unchanged)." if lead else
+                    f"[Watch] teammate {name} busy {n} min with no progress (↓ {tok} tokens unchanged): check it.")
+            self._alert(project, text, kind="stall", key=k)
+            acts.append(("alert", project, "stall", k, text))
+            st["warned_at"] = now
+            st["nudge"] = text if (queue and not lead) else None   # D4: a hung lead never reads a nudge; D7: no nudge outside queue mode
+            changed = True
+        changed |= self._stall_nudge(p, k, st, acts)
+        if queue and flat_s >= th["interrupt_s"]:
+            try:
+                self.keys(a["pane"], "Escape")
+            except Exception as e:   # noqa: BLE001 - try again on the next overview
+                print(f"watch: Escape to {a['pane']} failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
+                return changed
+            st.update(esc_at=now, esc_min=n, told=None, noresp_at=None)
+            acts.append(("esc", project, "stall", k, a["pane"]))
+            changed = True
+        return changed
+
+    def _stall_nudge(self, p, k, st, acts):
+        """The pending lead nudge of one entry, typed through the nudge sink once the lead's pane is ready."""
+        if not st.get("nudge") or not _lead_ready(p):
+            return False
+        try:
+            self.nudge(p["project"], st["nudge"])
+        except Exception as e:   # noqa: BLE001 - try again on the next overview
+            print(f"watch: nudge failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
+            return False
+        acts.append(("nudge", p["project"], "stall", k, st["nudge"]))
+        st["nudge"] = None
+        return True
+
+    def _after_esc(self, p, a, k, st, lead, name, live, now, th, acts):
+        """D3/D4 after the Escape: the typed line once the pane is ready, the lead nudge and Discord post, the
+        no-response alert after esc_grace_s; then the entry is dropped and a new stretch can start."""
+        project, n, changed = p["project"], st.get("esc_min", 0), False
+        if st.get("told") is None and a.get("state") == "ready":
+            line = (f"[Watch] you were interrupted after {n} min with no output: continue the queue." if lead else
+                    f"[Watch] you were interrupted after {n} min with no output: re-read your brief and report to the lead.")
+            try:
+                typed = self.tell(a["pane"], line)
+            except Exception as e:   # noqa: BLE001 - try again on the next overview
+                print(f"watch: tell failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
+                typed = False
+            if typed:
+                st["told"] = now
+                acts.append(("tell", project, "stall", k, line))
+                text = (f"[Watch] interrupted the lead after {n} min with no progress: told it to continue the queue." if lead else
+                        f"[Watch] interrupted {name} after {n} min with no progress: read its report or replace it.")
+                self._alert(project, text, kind="stall", key=k)
+                acts.append(("alert", project, "stall", k, text))
+                st["nudge"] = None if lead else text
+                changed = True
+        changed |= self._stall_nudge(p, k, st, acts)
+        still = live and a.get("tokens") == st.get("tokens")
+        if st.get("told") is None and st.get("noresp_at") is None and still and now - st["esc_at"] >= th["esc_grace_s"]:
+            text = f"{name} did not respond to Esc"
+            self._alert(project, text, kind="stall", key=k)
+            acts.append(("alert", project, "stall", k, text))
+            st["noresp_at"] = now
+            changed = True
+        settled = st.get("told") is not None and not st.get("nudge")
+        if settled or (not still and now - st["esc_at"] > STALL_KEEP_S):
+            del self.stall[k]   # done, or the pane moved on long ago: the next flat stretch starts fresh
+            changed = True
+        return changed
+
+    def _standstill(self, p, now, th, acts):
+        """D5: post once per standstill_s while nothing in a queue-mode project changes (tasks, branch heads, the last run,
+        any Claude pane's token count)."""
+        project, r = p["project"], p.get("last_run") or {}
+        panes = sorted([a.get("window") or "", a.get("pane") or "", a.get("tokens") or ""] for a in p.get("agents") or [])
+        sig = json.dumps([p.get("progress"), [r.get("id"), r.get("exit")], panes], sort_keys=True)
+        m = self.moved.get(project)
+        if m is None or m.get("sig") != sig:
+            self.moved[project] = {"sig": sig, "moved_at": now, "posted_at": None}
+            return
+        idle = now - m["moved_at"]
+        if idle < th["standstill_s"] or (m.get("posted_at") is not None and now - m["posted_at"] < th["standstill_s"]):
+            return
+        plan, lead = p.get("plan") or {}, p.get("lead") or {}
+        text = (f"nothing has moved for {int(idle // 60)} min ({(plan.get('total') or 0) - (plan.get('done') or 0)} open tasks; "
+                f"lead {lead.get('status') or 'missing'})")
+        self._alert(project, text, kind="standstill", key="queue")
+        acts.append(("alert", project, "standstill", "queue", text))
+        m["posted_at"] = now
diff --git a/docs/superpowers/run-caps.json b/docs/superpowers/run-caps.json
index d946c98..f400a9f 100644
--- a/docs/superpowers/run-caps.json
+++ b/docs/superpowers/run-caps.json
@@ -4,4 +4,5 @@
    {"match": "npm test", "cap_s": 360},
    {"match": "unittest discover -s board/tests", "cap_s": 1080},
    {"match": "tools/tests/all.zsh", "cap_s": 1620},
-   {"match": "tools/tests/run-all.zsh", "cap_s": 1620}]}
+   {"match": "tools/tests/run-all.zsh", "cap_s": 1620}],
+ "stall": {"warn_s": 900, "interrupt_s": 1800, "esc_grace_s": 600, "standstill_s": 3600}}
```

```json:metadata
{"files": ["board/watch.py", "board/notify.py", "board/discord_feed.py", "docs/superpowers/run-caps.json", "board/tests/test_watch_stall.py"], "verifyCommand": "TC_STATE=$(mktemp -d) python3 -m unittest board.tests.test_watch_stall board.tests.test_watch board.tests.test_watch_runs board.tests.test_watch_runs_fixes board.tests.test_notify_watch board.tests.test_notify board.tests.test_discord_feed", "acceptanceCriteria": ["unowned flat teammate: one D2 nudge and one stall alert at 15 min, none at 14, none again at 20", "one Escape at 30 min; once ready one D3 line and one D3 lead nudge; still flat at 40+: one did-not-respond alert, no second Escape", "tokens change at 20 min: no Escape at 30, fresh alert at 35, Escape at 50", "tool_child True or None: never flat", "lead: alert only at 15, Escape at 30, D4 line and alert once ready, never nudged", "restart at 20 min keeps flat_since: Escape at 30, no repeated nudge", "outside queue mode: only the D2 alert", "standstill posts at 60 and 120 with the D5 text; any change restarts the hour; none outside queue mode", "load_stall reads the stall key with defaults; run-caps.json carries the defaults", "observe never raises on a failing key sender or malformed agent", "existing watch/notify/discord_feed tests pass"], "modelTier": "standard"}
```

---

### Task 4: Server wiring for the stall watch

**Goal:** The running board feeds the stall watch: `build_state` puts `spinner` and `pid` on every pane, `WATCH` sends its Escape through `server.send_key`, and `build_overview` hands `overview.build` `heads=server.branch_heads`.

**Files:**
- Modify: `board/server.py` (import `spinner_sample`; `WATCH = watch.Watch(..., keys=lambda pane, key: send_key(pane, key))`; new `send_key`, `branch_heads` after `send_line`; the pane dict in `build_state`; `build_overview` passes `heads=branch_heads`)
- Create: `board/tests/test_stall_wiring.py`

**Acceptance Criteria:**
- [ ] With a mocked tmux listing, a `2.1.332` pane in `✦ rev` whose capture shows the 16 h row gets `"spinner": [True, "21.0k"]` and `"pid": 500`; a zsh pane gets `[False, None]`; an empty pane_pid gives `"pid": None`.
- [ ] `server.WATCH.keys("%9", "Escape")` calls `tmux("send-keys", "-t", "%9", "Escape", check=True)` once.
- [ ] `server.branch_heads(<fresh git repo>)` returns one `<40 hex> refs/heads/main` line; a missing repo raises `RuntimeError`.
- [ ] `server.build_overview(1.0)` calls `overview.build` with `heads=server.branch_heads` (and still `ps=server.ps_text`).
- [ ] The existing `test_terminal_session`, `test_watch_runs_wiring` and `test_watch_wiring` tests still pass.

**Verify:** `TC_STATE=$(mktemp -d) python3 -m unittest board.tests.test_stall_wiring board.tests.test_terminal_session board.tests.test_watch_runs_wiring board.tests.test_watch_wiring` → `OK`

**Steps:**

- [ ] **Step 1: Add the failing test.** Apply the `board/tests/test_stall_wiring.py` section of the diff below; run `TC_STATE=$(mktemp -d) python3 -m unittest board.tests.test_stall_wiring`. Expected: `KeyError: 'spinner'`, `AttributeError: … 'branch_heads'`, and `RuntimeError: no key sender` from the default key sender.
- [ ] **Step 2: Implement.** Apply the `board/server.py` section. The pane dict is also what the page reads; the two keys are additive, and `index.html` reads neither (checked: no `.pid` or `.spinner` use in `board/*.html`).
- [ ] **Step 3: Mutation checks.** (a) Remove `keys=…` from `WATCH`: `test_the_watch_escape_goes_through_send_key` fails. (b) Remove `heads=branch_heads` from `build_overview`: `test_build_overview_passes_branch_heads` fails. Restore both.
- [ ] **Step 4: Run the Verify line.** Expected `OK`.
- [ ] **Step 5: Commit.** `git add board/server.py board/tests/test_stall_wiring.py`, commit `feat(board): wire the stall watch into the board`, ending with the attribution trailer your harness specifies.

```diff
diff --git a/board/server.py b/board/server.py
index c360850..3cb3b8d 100644
--- a/board/server.py
+++ b/board/server.py
@@ -30,7 +30,7 @@ TMUX_CTL = str(BIN / "tmux-ctl")
 DEV = str(BIN / "dev")
 sys.path.insert(0, str(HERE))
 import tc_env  # noqa: E402
-from paneclass import SHELLS, VERSION_RE, WAITING_RE, WORKING_RE, classify, input_has_text, is_claude_cmd, mod_records, mod_states, tmux_cmd  # noqa: E402,F401
+from paneclass import SHELLS, VERSION_RE, WAITING_RE, WORKING_RE, classify, input_has_text, is_claude_cmd, mod_records, mod_states, spinner_sample, tmux_cmd  # noqa: E402,F401
 TMUX = tmux_cmd()   # which tmux server the board shows: bin/_tc_bins.zsh decides (tmux-dash passes TMUX_DASH_TMUX_ARGS)
 import activity, artifacts, dirs, discord_controls, discord_dialogs, discord_digest, discord_feed, engine_lines, discord_ideas, discord_merge, discord_ops, gitlab_sync, ideas, lead_state, newproject, notify, overview, planview, relay, restore, usage, watch, worktree_safety  # noqa: E402
 from worktree_safety import claude_lock_owner  # noqa: E402,F401
@@ -232,7 +232,7 @@ NOTIFIER = notify.Notifier()   # TC_NOTIFY=0 turns banners and the events list o
 WATCH = watch.Watch(run=lambda argv: run_script([TMUX_CTL, *argv], timeout=30),   # the night watch; TC_WATCH=0 turns it off
                     nudge=lambda project, line: COMMENTS.add_line(project, line),
                     alert=None if os.environ.get("TC_DISCORD_ALERTS") == "0" else notify.discord_sink,
-                    tell=lambda pane, line: tell_pane(pane, line))
+                    tell=lambda pane, line: tell_pane(pane, line), keys=lambda pane, key: send_key(pane, key))
 OVERSEER_SESSION = "overseer"   # the read-only overseer's tmux session: never a project card
 TERMINAL_SESSION = os.environ.get("TC_TERMINAL_SESSION", "main")   # the session new terminals attach to: no card unless Claude runs in it; "" shows it always
 OVERVIEW_EVERY = 10   # seconds between overview builds (the notifier thread) and the cache life of /api/overview
@@ -252,6 +252,19 @@ def send_line(pane, text):
     tmux("send-keys", "-t", pane, "Enter", check=True)
 
 
+def send_key(pane, key):
+    """One tmux key name (Escape) to a pane: the stall watch's interrupt (spec 2026-11-26-stall-watch-design.md D3, D4)."""
+    tmux("send-keys", "-t", pane, key, check=True)
+
+
+def branch_heads(repo):
+    """`<sha> <ref>` per local branch: the queue standstill's branch fingerprint (stall watch spec D5). Raises when git fails."""
+    r = git(repo, "for-each-ref", "--format=%(objectname) %(refname)", "refs/heads/")
+    if r.returncode != 0:
+        raise RuntimeError(r.stderr.strip() or "git for-each-ref failed")
+    return r.stdout
+
+
 def _input_busy(pane):
     try:   # -e keeps the escape sequences: a dimmed suggested prompt is not typed input
         return input_has_text(_rows(tmux("capture-pane", "-p", "-e", "-J", "-t", pane, "-S", "-40")))
@@ -443,6 +456,8 @@ def build_state():
         w["panes"].append({
             "id": pid, "index": int(pidx), "title": title, "command": cmd, "path": path,
             "active": pact == "1", "kind": kind, "status": status, "preview": preview(rows), "discord": False,
+            "spinner": list(spinner_sample(rows)) if kind == "claude" else [False, None],   # the stall watch's sample (D1)
+            "pid": int(f[16]) if f[16].isdigit() else None,
         })
         if wname == "claude" and kind == "claude" and mate != "1" and f[16].isdigit():
             leads.append((pid, int(f[16])))
@@ -699,7 +714,7 @@ def build_overview(now=None, limits=None):
         limits = read_limits(now)
     return overview.build(st["sessions"], live, now, home=HOME / ".claude", state_dir=tc_env.state_dir(), tmux=tmux, th=th,
                           spend=lambda repo: spend_today(repo, now), activity=window_activity(), mods=mod_records(now), limits=limits,
-                          ps=ps_text)
+                          ps=ps_text, heads=branch_heads)
 
 
 def observe_overview(ov):
diff --git a/board/tests/test_stall_wiring.py b/board/tests/test_stall_wiring.py
new file mode 100644
index 0000000..65f080a
--- /dev/null
+++ b/board/tests/test_stall_wiring.py
@@ -0,0 +1,89 @@
+"""server wiring of the stall watch (spec docs/superpowers/specs/2026-11-26-stall-watch-design.md): build_state's pane
+spinner sample and pane pid, the Escape sender, the branch heads handed to overview.build. TC_STATE is a temp dir; no key
+reaches a real pane (tmux is mocked)."""
+import os
+import shutil
+import subprocess
+import sys
+import tempfile
+import unittest
+from pathlib import Path
+from unittest import mock
+
+os.environ.setdefault("TMUX_DASH_TOKEN", "test-token")
+sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
+import server  # noqa: E402
+
+SEP = server.SEP
+RULE = "─" * 40
+FLAT = ["⏺ Reading the diff", "", "✽ Nesting… (16h 21m · ↓ 21.0k tokens · thinking)", "", RULE, "❯ ", RULE]
+
+
+def row(sess, wname, cmd, pane, pane_pid="999"):
+    f = [sess, "1", "1", wname, "0", "0", "0", pane, "", cmd, "/r", "1", "1", "1", "0", "/r", pane_pid]
+    assert len(f) == 17   # build_state's fmt has 17 fields
+    return SEP.join(f)
+
+
+class PaneSampleTest(unittest.TestCase):
+    def setUp(self):
+        tmp = tempfile.mkdtemp(); self.addCleanup(shutil.rmtree, tmp)
+        self.layout, self.rows = [], {}
+        for p in (mock.patch.dict(os.environ, {"TC_STATE": tmp}),
+                  mock.patch.object(server, "tmux", side_effect=lambda *a, **k: "\n".join(self.layout)),
+                  mock.patch.object(server, "capture_panes", side_effect=lambda ids: {i: self.rows.get(i, []) for i in ids}),
+                  mock.patch.object(server, "cached_worktrees", return_value=None),
+                  mock.patch.object(server.relay, "root_for", side_effect=lambda p: p)):
+            p.start(); self.addCleanup(p.stop)
+        server._last["panes"] = []
+
+    def panes(self):
+        return {p["id"]: p for s in server.build_state()["sessions"] for w in s["windows"] for p in w["panes"]}
+
+    def test_a_claude_pane_carries_its_spinner_sample_and_pid(self):
+        self.layout = [row("proj", "✦ rev", "2.1.332", "%9", "500"), row("proj", "shell", "zsh", "%3", "501")]
+        self.rows = {"%9": FLAT, "%3": FLAT}
+        got = self.panes()
+        # mutation: leave "spinner" out of the pane dict -> overview.agents reads not live, the watch never fires; this fails
+        self.assertEqual((got["%9"]["spinner"], got["%9"]["pid"]), ([True, "21.0k"], 500))
+        self.assertEqual(got["%3"]["spinner"], [False, None])   # not a claude pane: never sampled
+
+    def test_a_pane_without_a_pid(self):
+        self.layout = [row("proj", "✦ rev", "2.1.332", "%9", "")]
+        self.assertIsNone(self.panes()["%9"]["pid"])
+
+
+class SendKeyTest(unittest.TestCase):
+    def test_the_watch_escape_goes_through_send_key(self):
+        with mock.patch.object(server, "tmux") as t:
+            server.WATCH.keys("%9", "Escape")
+        # mutation: build WATCH without keys= -> the default sender raises "no key sender", this fails
+        t.assert_called_once_with("send-keys", "-t", "%9", "Escape", check=True)
+
+
+class BranchHeadsTest(unittest.TestCase):
+    def test_real_git_heads_and_a_failing_repo(self):
+        tmp = tempfile.mkdtemp(); self.addCleanup(shutil.rmtree, tmp)
+        env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
+        for argv in (["init", "-q", "-b", "main"], ["commit", "-q", "--allow-empty", "-m", "x"]):
+            subprocess.run(["git", "-C", tmp, *argv], check=True, env=env, capture_output=True)
+        out = server.branch_heads(tmp)
+        self.assertRegex(out, r"^[0-9a-f]{40} refs/heads/main\n$")
+        with self.assertRaises(RuntimeError):
+            server.branch_heads(os.path.join(tmp, "absent"))
+
+    def test_build_overview_passes_branch_heads(self):
+        tmp = tempfile.mkdtemp(); self.addCleanup(shutil.rmtree, tmp)
+        with mock.patch.dict(os.environ, {"TC_STATE": tmp}), \
+             mock.patch.object(server.usage, "ALERTS_PATH", Path(tmp) / "none.json"), \
+             mock.patch.object(server, "window_activity", return_value={}), \
+             mock.patch.object(server, "read_limits", return_value={}), \
+             mock.patch.object(server.overview, "build", return_value={"generated": 0, "projects": []}) as b, \
+             mock.patch.object(server, "state", return_value={"sessions": []}):
+            server.build_overview(1.0)
+        # mutation: drop heads= from build_overview -> the standstill never sees a branch move; this fails
+        self.assertIs(b.call_args.kwargs["heads"], server.branch_heads)
+
+
+if __name__ == "__main__":
+    unittest.main()
```

```json:metadata
{"files": ["board/server.py", "board/tests/test_stall_wiring.py"], "verifyCommand": "TC_STATE=$(mktemp -d) python3 -m unittest board.tests.test_stall_wiring board.tests.test_terminal_session board.tests.test_watch_runs_wiring board.tests.test_watch_wiring", "acceptanceCriteria": ["build_state pane dict: spinner [True, \"21.0k\"] and pid 500 for the flat claude pane, [False, None] for a shell, pid None when empty", "WATCH.keys sends tmux send-keys -t <pane> Escape once", "branch_heads returns <sha> refs/heads/main for a real repo and raises on a missing one", "build_overview passes heads=server.branch_heads", "existing wiring and terminal-session tests pass"], "modelTier": "mechanical"}
```

---

### Task 5: Real run on a scratch tmux pane

**Goal:** One real run proves the chain end to end: a scratch tmux pane (server started with `-f /dev/null`) showing a frozen spinner row is sampled by the real `server.build_state`, `overview.build` (real `ps`, real git) and `Watch`, and the Escape and the typed D3 line reach that pane.

**Files:**
- Create: `board/tests/fixtures/stall/fake_claude.c` (a fake pane program built as `claude`, so tmux's `pane_current_command` reads `claude`)
- Create: `board/tests/test_stall_watch_real.py`

**Acceptance Criteria:**
- [ ] At minute 0 the real record's `✦ rev` agent reads `state "working", spinner True, tokens "21.0k", tool_child False` (the real `ps` sample shows the fake `claude` with no Bash child), and the record is in queue mode.
- [ ] At 15 min the rev nudge is the exact D2 text.
- [ ] At 30 min the watch's actions include `esc`, and the fake's log gets `key:1b` (the Escape byte) exactly once.
- [ ] At 31 min the pane reads `ready` with no live spinner, and the fake's log gets `line:[Watch] you were interrupted after 30 min with no output: re-read your brief and report to the lead.`; the last rev nudge is the D3 lead text.
- [ ] Real-state, read-only: `spinner_sample` on a capture of the executor's own live pane (`$TMUX_PANE` on the user's real tmux server, `capture-pane` only) prints `(True, '<n>k')` while the executor's Bash call runs.
- [ ] After the test, no scratch tmux server or fake `claude` process from it is left (checked with `ps`).

**Verify:** `python3 -m unittest board.tests.test_stall_watch_real -v` → `test_frozen_spinner_gets_the_escape_and_the_line … ok`, `OK`

**Steps:**

- [ ] **Step 1: Add the fixture and the test.** Apply the diff below. The test builds the fixture with `cc` into its temp dir (skipped without `cc` or tmux), starts a scratch server `tmux -L swreal<pid> -f /dev/null` with `TMUX=` empty and `TMUX_DASH_TMUX_ARGS="-L <sock> -f /dev/null"` (the pattern of `board/tests/test_watch_awake_real.py`), opens window `claude` (the fake in `ready` mode) and window `✦ rev` (the fake showing `✽ Nesting… (16h 21m · ↓ 21.0k tokens · thinking)` above the input box), and loads a fresh `server` module after the env is set. The one stub is `overview.planview.view` (a queue-mode task list); the clock is fake (0, 15, 30, 31 min); the nudge and alert sinks are recorders (the awake fix also nudges in this state, so the test filters nudges naming ` rev `).
- [ ] **Step 2: Run the Verify line.** Expected `OK`. Why the fake redraws in place (`\033[5A\r\033[J`) rather than clearing the screen: a clear pushes the old screen into the scrollback that `capture-pane -S -40` reads, so the frozen row stays directly above a rule and still reads live (seen in the planner's run). Real Claude replaces the spinner row in place.
- [ ] **Step 3: Real-state check (read-only, live tmux server, no keys).** Run this as one Bash call and paste its output into the task report:

```bash
python3 -c '
import os, subprocess, sys
sys.path.insert(0, "board")
import paneclass
rows = [r.rstrip() for r in subprocess.run(paneclass.tmux_cmd() + ["capture-pane", "-p", "-J", "-t", os.environ["TMUX_PANE"], "-S", "-40"], capture_output=True, text=True).stdout.splitlines()]
while rows and not rows[-1]: rows.pop()
print(os.environ["TMUX_PANE"], paneclass.spinner_sample(rows))'
```

Expected: `%<id> (True, '<n>k')` (the planner's run printed `%339 (True, '60.6k')`). `(False, None)` means the capture missed the spinner: report the last 8 captured rows instead of changing the parser.
- [ ] **Step 4: Leak check.** `ps -ax -o pid=,command= | grep -E '[/]tmp/swr-|[s]wreal'` must print nothing but this grep's own shell line; kill any leftover by PID only.
- [ ] **Step 5: Commit.** `git add board/tests/fixtures/stall/fake_claude.c board/tests/test_stall_watch_real.py`, commit `test(board): stall watch real run on a scratch tmux pane`, ending with the attribution trailer your harness specifies.

```diff
diff --git a/board/tests/fixtures/stall/fake_claude.c b/board/tests/fixtures/stall/fake_claude.c
new file mode 100644
index 0000000..e8154f5
--- /dev/null
+++ b/board/tests/fixtures/stall/fake_claude.c
@@ -0,0 +1,42 @@
+/* A fake claude pane for the stall watch's real run (board/tests/test_stall_watch_real.py). Built as `claude`, so tmux's
+   pane_current_command reads claude. `claude LOG` draws a frozen spinner row above the input box, logs the first key it
+   reads (raw mode) as `key:<hex>`, redraws from the spinner row down as a ready prompt, then logs the next line it reads as `line:<text>`.
+   `claude LOG ready` only draws the ready prompt (the lead's pane). */
+#include <stdio.h>
+#include <string.h>
+#include <termios.h>
+#include <unistd.h>
+
+static const char *RULE = "────────────────────────────────────────";
+
+int main(int argc, char **argv) {
+    FILE *log = fopen(argv[1], "a");
+    struct termios cooked, raw;
+    char line[512];
+    int c;
+    if (argc > 2) {
+        printf("⏺ Waiting for the queue\n\n%s\n❯ \n%s\n", RULE, RULE);
+        fflush(stdout);
+        sleep(600);
+        return 0;
+    }
+    tcgetattr(0, &cooked);
+    raw = cooked;
+    raw.c_lflag &= ~(ICANON | ECHO);
+    tcsetattr(0, TCSANOW, &raw);
+    printf("⏺ Reading the diff\n\n✽ Nesting… (16h 21m · ↓ 21.0k tokens · thinking)\n\n%s\n❯ \n%s\n", RULE, RULE);
+    fflush(stdout);
+    c = getchar();
+    fprintf(log, "key:%02x\n", c & 0xff);
+    fflush(log);
+    tcsetattr(0, TCSANOW, &cooked);
+    printf("\033[5A\r\033[J  ⎿  Interrupted by user\n\n%s\n❯ ", RULE);   /* in place, from the spinner row down */
+    fflush(stdout);
+    if (fgets(line, sizeof line, stdin)) {
+        line[strcspn(line, "\r\n")] = 0;
+        fprintf(log, "line:%s\n", line);
+        fflush(log);
+    }
+    sleep(600);
+    return 0;
+}
diff --git a/board/tests/test_stall_watch_real.py b/board/tests/test_stall_watch_real.py
new file mode 100644
index 0000000..fa5be4c
--- /dev/null
+++ b/board/tests/test_stall_watch_real.py
@@ -0,0 +1,117 @@
+"""One real run of the stall watch (spec docs/superpowers/specs/2026-11-26-stall-watch-design.md D2, D3): a scratch tmux
+server (-f /dev/null) with a fake claude pane (fixtures/stall/fake_claude.c, built as `claude`) showing a frozen spinner
+row. The real server.build_state, overview.build (real ps, real git heads) and Watch run on a fake clock; the Escape goes
+through server.send_key and the typed line through server.tell_pane. The one stub is the lead's task list (planview.view,
+so the project is in queue mode). Nothing reaches a live pane: TMUX is empty and every tmux call names the scratch socket."""
+import importlib.util
+import json
+import os
+import shutil
+import subprocess
+import sys
+import tempfile
+import time
+import unittest
+from pathlib import Path
+from unittest import mock
+
+BOARD = Path(__file__).resolve().parent.parent
+sys.path.insert(0, str(BOARD))
+import paneclass  # noqa: E402
+
+REAL_TMUX = os.environ.get("TC_REAL_TMUX") or paneclass.tmux_bin()
+FAKE_C = BOARD / "tests" / "fixtures" / "stall" / "fake_claude.c"
+T0 = 1_800_000_000.0
+QUEUE_VIEW = {"name": "plan", "active": True,
+              "tasks": [{"id": "1", "subject": "Plan & run: d.md", "status": "in_progress", "owner": "", "state": "", "queue": True}]}
+
+
+@unittest.skipUnless(shutil.which("tmux") or os.path.exists(REAL_TMUX), "tmux not on PATH")
+@unittest.skipUnless(shutil.which("cc"), "no C compiler")
+class StallWatchRealTest(unittest.TestCase):
+    def setUp(self):
+        self.tmp = Path(tempfile.mkdtemp(prefix="swr-", dir="/tmp"))   # short: a long socket path fails
+        self.addCleanup(shutil.rmtree, self.tmp, True)
+        self.state = self.tmp / "state"
+        self.state.mkdir()
+        (self.tmp / "tmx").mkdir()
+        r = subprocess.run(["cc", "-o", str(self.tmp / "claude"), str(FAKE_C)], capture_output=True, text=True)
+        self.assertEqual(r.returncode, 0, r.stderr)
+        sock = f"swreal{os.getpid()}"
+        self.env = {"TMUX": "", "TMUX_TMPDIR": str(self.tmp / "tmx"), "TC_STATE": str(self.state),
+                    "AGENT_BOARD_TMUX_SOCKET": sock, "TMUX_DASH_TMUX_ARGS": f"-L {sock} -f /dev/null",
+                    "TMUX_DASH_TOKEN": "x", "TC_NOTIFY": "0", "TC_DISCORD_ALERTS": "0"}
+        self.saved = {k: os.environ.get(k) for k in self.env}
+        os.environ.update(self.env)
+        self.addCleanup(self._restore_env)
+        self.real = [REAL_TMUX, "-L", sock, "-f", "/dev/null"]
+        self.log = self.tmp / "log"
+        fake = str(self.tmp / "claude")
+        for argv in (["new-session", "-d", "-s", "proj", "-n", "claude", "-c", str(self.tmp), f"{fake} {self.tmp / 'lead.log'} ready"],
+                     ["new-window", "-t", "=proj:", "-n", "✦ rev", f"{fake} {self.log}"]):
+            r = subprocess.run(self.real + argv, capture_output=True, text=True)
+            self.assertEqual(r.returncode, 0, r.stderr)
+        self.addCleanup(lambda: subprocess.run(self.real + ["kill-server"], capture_output=True, text=True))
+        spec = importlib.util.spec_from_file_location("tmux_dash_server_stall_real", BOARD / "server.py")
+        self.server = importlib.util.module_from_spec(spec)
+        spec.loader.exec_module(self.server)
+        import overview, watch
+        self.overview, self.watch = overview, watch
+        caps = self.tmp / "caps.json"
+        caps.write_text(json.dumps({"caps": []}))   # no "stall" key: the defaults (15 / 30 min)
+        self.clock = [T0]
+        self.nudges, self.alerts = [], []
+        self.w = watch.Watch(now=lambda: self.clock[0], nudge=lambda p, line: self.nudges.append(line),
+                             alert=self.alerts.append, tell=self.server.tell_pane, keys=self.server.send_key,
+                             state_dir=self.state, caps_file=caps)
+
+    def _restore_env(self):
+        for k, v in self.saved.items():
+            if v is None:
+                os.environ.pop(k, None)
+            else:
+                os.environ[k] = v
+
+    def wait_for(self, text, secs=10):
+        end = time.time() + secs
+        while time.time() < end:
+            if self.log.exists() and text in self.log.read_text():
+                return True
+            time.sleep(0.2)
+        return False
+
+    def observe(self, minutes):
+        self.clock[0] = T0 + minutes * 60
+        self.server._last["panes"] = []
+        st = self.server.build_state()
+        with mock.patch.object(self.overview.planview, "view", return_value=QUEUE_VIEW):
+            ov = self.overview.build(st["sessions"], [], self.clock[0], home=self.tmp, state_dir=self.state, tmux=self.server.tmux,
+                                     mods={}, ps=self.server.ps_text, heads=self.server.branch_heads)
+        return ov, self.w.observe(ov, [])
+
+    def test_frozen_spinner_gets_the_escape_and_the_line(self):
+        time.sleep(0.5)   # let both panes draw
+        ov, _ = self.observe(0)
+        p = ov["projects"][0]
+        rev = next(a for a in p["agents"] if a["window"] == "✦ rev")
+        # the real chain: build_state's sample, a real ps showing no Bash child
+        self.assertEqual((rev["state"], rev["spinner"], rev["tokens"], rev["tool_child"]), ("working", True, "21.0k", False))
+        self.assertTrue(p["queue"])
+        self.observe(15)
+        mine = lambda: [n for n in self.nudges if " rev " in n]   # the awake fix nudges too: no awake hold in this scratch state
+        self.assertEqual(mine(), ["[Watch] teammate rev busy 15 min with no progress (↓ 21.0k tokens unchanged): check it."])
+        _, acts = self.observe(30)
+        self.assertIn("esc", [a[0] for a in acts])
+        self.assertTrue(self.wait_for("key:1b"), self.log.read_text() if self.log.exists() else "no log")
+        time.sleep(0.5)   # the fake redraws as a ready prompt
+        ov, acts = self.observe(31)
+        rev = next(a for a in ov["projects"][0]["agents"] if a["window"] == "✦ rev")
+        self.assertEqual((rev["state"], rev["spinner"]), ("ready", False))
+        line = "[Watch] you were interrupted after 30 min with no output: re-read your brief and report to the lead."
+        self.assertTrue(self.wait_for(f"line:{line}"), self.log.read_text())
+        self.assertEqual(mine()[-1], "[Watch] interrupted rev after 30 min with no progress: read its report or replace it.")
+        self.assertEqual(self.log.read_text().count("key:"), 1)
+
+
+if __name__ == "__main__":
+    unittest.main()
```

```json:metadata
{"files": ["board/tests/fixtures/stall/fake_claude.c", "board/tests/test_stall_watch_real.py"], "verifyCommand": "python3 -m unittest board.tests.test_stall_watch_real -v", "acceptanceCriteria": ["minute 0: real record agent ✦ rev reads working, spinner True, tokens 21.0k, tool_child False, queue True", "15 min: D2 nudge text", "30 min: esc action and key:1b in the fake log exactly once", "31 min: pane ready, D3 line in the fake log, D3 lead nudge", "read-only spinner_sample of the executor own live pane prints (True, <n>k)", "no scratch tmux server or fake claude process left"], "modelTier": "standard"}
```

---

### Task 6: Usage-limit hold (D9)

**Goal:** While the lead's pane shows a usage-limit line, the watch sends no nudge, typed line or Escape for that project and posts `usage limit until <when>; the watch holds its nudges` once. The hold ends at the first of: the line is gone, the reset time parsed from the line, or 60 min when the time does not parse. Held nudges then go at once (the first one wakes the lead), and the flat and standstill counts restart from that moment (spec D9, added on main in 6cdfc62; the lead's ruling of 2026-11-28 on the end of the hold).

**Files:**
- Modify: `board/paneclass.py` (new `LIMIT_RE`, `usage_limit(rows)`)
- Modify: `board/overview.py` (`agents()` entries gain `limit`), `board/server.py` (pane dict `limit`; import `usage_limit`)
- Modify: `board/watch.py` (`reset_at`, `RESET_RE`, `HOLD_CAP_S`; `self.hold`, persisted under `hold` in `watch.json`; `_limits`, `_may_nudge`; the night-watch nudge, the run watch's teammate line and lead nudge, and `_watch_stalls` respect the hold)
- Modify: `board/notify.py`, `board/discord_feed.py` (kind `limit_hold`, tier `critical`)
- Modify: `board/tests/test_paneclass.py` (class `UsageLimitTest`), `board/tests/test_overview.py`, `board/tests/test_overview_api.py` (agent dicts gain `"limit": None`), `board/tests/test_overview_stall.py`, `board/tests/test_stall_wiring.py`
- Create: `board/tests/test_watch_limit.py`

**Acceptance Criteria:**
- [ ] `usage_limit` on the rows a real teammate pane drew on 2026-11-28 (`  ⎿  You've hit your weekly limit · resets Nov 28 at 1pm` / `     (America/New_York)` / `/upgrade …`) returns `Nov 28 at 1pm (America/New_York)`; the one-row form `… resets 1pm (America/New_York)` returns `1pm (America/New_York)`; with a `⏺` row after the line, or no line, it returns None.
- [ ] `build_state` gives a claude pane showing those rows `"limit": "Nov 28 at 1pm (America/New_York)"`, and `overview.agents()` carries it as `limit`.
- [ ] Spec acceptance: the lead pane shows the limit line, the lead is idle (the `lead_idle` stall holds) and `✦ rev` is flat for 40 min: no nudge, no typed line, no Escape, no `stall` alert, and exactly one `limit_hold` post `usage limit until Nov 28 at 1pm (America/New_York); the watch holds its nudges`. The line is gone at minute 41: the held `lead_idle` nudge goes at once at 41, the D2 nudge at 56, and the Escape at 71 (rev's stretch restarted at the end).
- [ ] A board restart during the limit does not post a second time and does not nudge.
- [ ] Lead ruling: the reset time passes with the line still on screen (nobody wrote to the lead) → exactly one `lead_idle` nudge at the reset minute, one `limit_hold` post in all, and the stale line is not re-taken.
- [ ] Lead ruling: an unparseable `<when>` (`soon`) → the first nudge at 60 min; on the next overview, with the line still the lowest, the hold is re-taken with no second post.
- [ ] `reset_at`: `Nov 28 at 1pm (America/New_York)` → 13:00 New York on Nov 28; `Nov 28 at 1:30pm` (no zone) → local 13:30; `1pm (…)` at 9am → today, `1am (…)` at 11pm → tomorrow, `1pm (…)` at 3pm → today (stale); `Jan 2 at 9am (UTC)` on Dec 30 → next year; `soon`, an unknown month, an unknown zone, `Feb 30` → None.
- [ ] During the limit the run watch still kills an overdue run, but its teammate line and lead nudge wait; both go out on the first overview after the line is gone.
- [ ] `limit_hold` is in `notify.KINDS` and maps to `critical`.

**Verify:** `TC_STATE=$(mktemp -d) python3 -m unittest board.tests.test_watch_limit board.tests.test_paneclass board.tests.test_overview_stall board.tests.test_overview board.tests.test_overview_api board.tests.test_stall_wiring board.tests.test_watch_stall board.tests.test_watch board.tests.test_watch_runs board.tests.test_watch_runs_fixes` → `OK`

**Steps:**

- [ ] **Step 1: Add the failing tests.** Apply the six test-file sections of the diff below (`test_paneclass.py`, `test_overview.py`, `test_overview_api.py`, `test_overview_stall.py`, `test_stall_wiring.py`, `test_watch_limit.py`). Run the Verify line. Expected: `AttributeError: … 'usage_limit'`, `KeyError: 'limit'`, and the `test_watch_limit` nudge, Escape and kind assertions failing.
- [ ] **Step 2: Implement.** Apply the `board/paneclass.py`, `board/overview.py`, `board/server.py`, `board/watch.py`, `board/notify.py` and `board/discord_feed.py` sections. How the hold works: `observe` calls `_limits` first. It opens a hold for a project whose `claude` agent has `limit` set, with `ends_at` = `reset_at(<when>, now)` or `now + HOLD_CAP_S` (3600) when that is None, and posts once per new line in queue mode. It marks the hold `ended_at` once `now >= ends_at`, and drops it when the line is gone. A capped hold is re-taken on the next overview while the same line is still the lowest; a hold that ended at a parsed reset time is not re-taken for the same line. `_may_nudge` is False only while a hold is open, so every held nudge goes in the same overview the hold ends. `_watch_stalls` skips a held project, so its stall entries are dropped and its standstill state is reset, and both restart from the end. The run watch's kill is not a nudge and still runs. In `_after_kill` the gate goes before the `told` branch only: the branch's own lookup of the run's pane (`st["pane"]`, or the agent's window for a `bg` run) stays as it is.
- [ ] **Step 3: Mutation checks** (each must fail the named test; restore after each):
  - `_may_nudge` returns `h is None` (a hold never releases) → `test_the_reset_time_passes_with_the_line_still_on_screen`, `test_an_unparsed_reset_time_holds_at_most_60_min`.
  - in `_limits`, never end an open hold at `ends_at` (`if False:`) → `test_the_reset_time_passes_with_the_line_still_on_screen`, `test_an_unparsed_reset_time_holds_at_most_60_min`.
  - `ends_at = float("inf")` for an unparsed time (no `HOLD_CAP_S`) → `test_an_unparsed_reset_time_holds_at_most_60_min`.
  - `hour = int(m.group("h"))` (am/pm ignored) → `test_the_real_line`, `test_minutes_and_the_local_zone`, `test_time_only_today_tomorrow_or_stale`.
  - `_save` writes no `hold` key → `test_one_post_per_hold_and_a_restart_does_not_post_again`.
  - drop the `_may_nudge` gate in `_after_kill` → `test_a_killed_run_is_not_reported_while_held`.
  - drop the `⏺` check in `usage_limit` → `test_assistant_output_after_it_ends_the_limit`.
  - drop the `(<zone>)` join → `test_the_real_rows_give_the_reset_time`, `test_a_claude_pane_carries_its_usage_limit`.
  - leave `limit` out of the pane dict → `test_a_claude_pane_carries_its_usage_limit`; leave it out of the agent entry → `test_the_pane_limit_is_carried`.
- [ ] **Step 4: Run the Verify line**, then `python3 -m unittest board.tests.test_stall_watch_real` (the real run must still pass). Expected `OK` twice.
- [ ] **Step 5: Commit.** `git add board/paneclass.py board/overview.py board/server.py board/watch.py board/notify.py board/discord_feed.py board/tests/test_paneclass.py board/tests/test_overview.py board/tests/test_overview_api.py board/tests/test_overview_stall.py board/tests/test_stall_wiring.py board/tests/test_watch_limit.py`, commit `feat(board): hold the watch's nudges during a usage limit`, ending with the attribution trailer your harness specifies.

```diff
diff --git a/board/discord_feed.py b/board/discord_feed.py
index 177987d..5c1f151 100644
--- a/board/discord_feed.py
+++ b/board/discord_feed.py
@@ -675,7 +675,7 @@ def tick(project, record, root, now, lead_tasks=None, list_id="", live=None, lim
 NOTIFY_TIERS = {"needs_you": "decision", "test_failed": "critical", "failing": "critical", "stuck": "critical",
                 "plan_done": "progress", "lead_idle": "routine", "context": "routine", "usage": "routine",
                 "teammate_gone": "critical", "teammate_silent": "critical", "awake_dropped": "critical", "weekly_pace": "critical",
-                "watch": "critical", "run_overdue": "critical", "stall": "critical", "standstill": "critical"}
+                "watch": "critical", "run_overdue": "critical", "stall": "critical", "standstill": "critical", "limit_hold": "critical"}
 
 
 def channel_of(project):
diff --git a/board/notify.py b/board/notify.py
index 94ce704..c460836 100644
--- a/board/notify.py
+++ b/board/notify.py
@@ -12,7 +12,7 @@ import time
 from collections import deque
 
 KINDS = ("needs_you", "plan_done", "test_failed", "lead_idle", "context", "usage", "failing", "stuck",
-         "teammate_gone", "teammate_silent", "awake_dropped", "weekly_pace", "run_overdue", "stall", "standstill")
+         "teammate_gone", "teammate_silent", "awake_dropped", "weekly_pace", "run_overdue", "stall", "standstill", "limit_hold")
 RATE_S = 300      # at most one event of a kind per project in this window
 IDLE_S = 900      # a lead idle this long with open tasks is event 4
 USAGE_KINDS = ("burn", "total", "day_total")
diff --git a/board/overview.py b/board/overview.py
index 09252f1..1cb866e 100755
--- a/board/overview.py
+++ b/board/overview.py
@@ -54,6 +54,7 @@ def _tool_text(rec):
 def agents(s, mods, now, procs=None):
     """One entry per claude pane in window order; state_s / turn_s / tool come from the pane's fresh agent-status record, else None.
     spinner / tokens: the pane's spinner sample (server.build_state's pane "spinner", paneclass.spinner_sample), else False / None.
+    limit: the reset time of a usage-limit line the pane shows (pane "limit", paneclass.usage_limit), else None (spec D9).
     tool_child (stall watch spec D1): with a live spinner, True when the pane's claude has a Bash tool shell child, False
     when it has none, None when unknown (no process sample, no pane pid); None without a live spinner. procs() -> parse_ps
     dict, called only for a live spinner."""
@@ -71,7 +72,8 @@ def agents(s, mods, now, procs=None):
             out.append({"window": w["name"], "pane": p["id"], "state": p.get("status"),
                         "state_s": _secs(now, rec.get("since")) if rec else None,
                         "turn_s": _secs(now, rec.get("turnStartedAt")) if rec else None, "tool": tool,
-                        "spinner": bool(live), "tokens": tokens if live else None, "tool_child": child})
+                        "spinner": bool(live), "tokens": tokens if live else None, "tool_child": child,
+                        "limit": p.get("limit")})
     return out
 
 
diff --git a/board/paneclass.py b/board/paneclass.py
index 4f0fe75..ab51244 100644
--- a/board/paneclass.py
+++ b/board/paneclass.py
@@ -150,6 +150,23 @@ def spinner_sample(rows):
     return row is not None, (m.group(1).replace(" ", "") if m else None)
 
 
+LIMIT_RE = re.compile(r"You['’]ve hit your (?:\S+ )*?limit\s*·\s*resets\s+(.+?)\s*$")   # `⎿  You've hit your weekly limit · resets Nov 28 at 1pm`
+
+
+def usage_limit(rows):
+    """The reset time of the lowest usage-limit line (stall watch spec D9), e.g. `Nov 28 at 1pm (America/New_York)` (a
+    wrapped `(<zone>)` row is joined), when no assistant output (a `⏺` row) follows it; else None."""
+    for n in range(len(rows) - 1, -1, -1):
+        m = LIMIT_RE.search(rows[n])
+        if not m:
+            continue
+        if any(r.lstrip().startswith("⏺") for r in rows[n + 1:]):
+            return None   # the lead worked after it: the limit has passed
+        when, nxt = m.group(1), (rows[n + 1].strip() if n + 1 < len(rows) else "")
+        return f"{when} {nxt}" if nxt.startswith("(") and nxt.endswith(")") and "(" not in when else when
+    return None
+
+
 def _live_spinner_row(rows):
     """The lowest spinner line (joined when the pane width wrapped it) when it is in the live area above the input box's
     rule, else None.
diff --git a/board/server.py b/board/server.py
index 3cb3b8d..6a6d165 100644
--- a/board/server.py
+++ b/board/server.py
@@ -30,7 +30,7 @@ TMUX_CTL = str(BIN / "tmux-ctl")
 DEV = str(BIN / "dev")
 sys.path.insert(0, str(HERE))
 import tc_env  # noqa: E402
-from paneclass import SHELLS, VERSION_RE, WAITING_RE, WORKING_RE, classify, input_has_text, is_claude_cmd, mod_records, mod_states, spinner_sample, tmux_cmd  # noqa: E402,F401
+from paneclass import SHELLS, VERSION_RE, WAITING_RE, WORKING_RE, classify, input_has_text, is_claude_cmd, mod_records, mod_states, spinner_sample, tmux_cmd, usage_limit  # noqa: E402,F401
 TMUX = tmux_cmd()   # which tmux server the board shows: bin/_tc_bins.zsh decides (tmux-dash passes TMUX_DASH_TMUX_ARGS)
 import activity, artifacts, dirs, discord_controls, discord_dialogs, discord_digest, discord_feed, engine_lines, discord_ideas, discord_merge, discord_ops, gitlab_sync, ideas, lead_state, newproject, notify, overview, planview, relay, restore, usage, watch, worktree_safety  # noqa: E402
 from worktree_safety import claude_lock_owner  # noqa: E402,F401
@@ -458,6 +458,7 @@ def build_state():
             "active": pact == "1", "kind": kind, "status": status, "preview": preview(rows), "discord": False,
             "spinner": list(spinner_sample(rows)) if kind == "claude" else [False, None],   # the stall watch's sample (D1)
             "pid": int(f[16]) if f[16].isdigit() else None,
+            "limit": usage_limit(rows) if kind == "claude" else None,   # the stall watch's hold (D9)
         })
         if wname == "claude" and kind == "claude" and mate != "1" and f[16].isdigit():
             leads.append((pid, int(f[16])))
diff --git a/board/tests/test_overview.py b/board/tests/test_overview.py
index 7549755..b2df107 100644
--- a/board/tests/test_overview.py
+++ b/board/tests/test_overview.py
@@ -227,14 +227,14 @@ class AgentsTest(Base):
 
     def test_without_mods_every_agent_has_null_extras_and_no_new_alerts(self):
         self.assertEqual(self.agents(), [
-            {"window": "claude", "pane": "%82", "state": "working", "state_s": None, "turn_s": None, "tool": None, "spinner": False, "tokens": None, "tool_child": None},
-            {"window": "✦ parse", "pane": "%90", "state": "working", "state_s": None, "turn_s": None, "tool": None, "spinner": False, "tokens": None, "tool_child": None}])
+            {"window": "claude", "pane": "%82", "state": "working", "state_s": None, "turn_s": None, "tool": None, "spinner": False, "tokens": None, "tool_child": None, "limit": None},
+            {"window": "✦ parse", "pane": "%90", "state": "working", "state_s": None, "turn_s": None, "tool": None, "spinner": False, "tokens": None, "tool_child": None, "limit": None}])
         self.assertEqual(self.alerts(None), [])
 
     def test_fresh_file_gives_durations_and_tool(self):
         a = self.agents(mods=self.mods(lead=rec("busy-tool.json")))
         self.assertEqual(a[0], {"window": "claude", "pane": "%82", "state": "working", "state_s": 600, "turn_s": 600,
-                                "tool": "Bash: zsh tools/tests/run-all.zsh", "spinner": False, "tokens": None, "tool_child": None})
+                                "tool": "Bash: zsh tools/tests/run-all.zsh", "spinner": False, "tokens": None, "tool_child": None, "limit": None})
         self.assertEqual((a[1]["state_s"], a[1]["turn_s"], a[1]["tool"]), (None, None, None))   # no file for the teammate
 
     def test_a_status_file_captured_from_a_real_run_with_the_new_mod(self):
@@ -243,7 +243,7 @@ class AgentsTest(Base):
         now = r["updatedAt"] + 1
         p = self.build(mods={"%82": r}, now=now)["projects"][0]
         self.assertEqual(p["agents"][0], {"window": "claude", "pane": "%82", "state": "working", "state_s": 11, "turn_s": 11,
-                                          "tool": "Bash: sleep 20; echo done", "spinner": False, "tokens": None, "tool_child": None})
+                                          "tool": "Bash: sleep 20; echo done", "spinner": False, "tokens": None, "tool_child": None, "limit": None})
         self.assertEqual([a for a in p["alerts"] if a["kind"] in ("failing", "stuck")], [])
 
     def test_a_tool_with_no_arg_is_just_its_name(self):
diff --git a/board/tests/test_overview_api.py b/board/tests/test_overview_api.py
index b755694..b29c86a 100644
--- a/board/tests/test_overview_api.py
+++ b/board/tests/test_overview_api.py
@@ -111,7 +111,7 @@ class OverviewApiTest(unittest.TestCase):
         (d / "s.json").write_text(json.dumps(rec))
         ov = server.build_overview(1000.0)
         self.assertEqual(ov["projects"][0]["agents"], [{"window": "claude", "pane": "%1", "state": "working", "state_s": 2, "turn_s": 10,
-                                                        "tool": "Bash: zsh tools/tests/run-all.zsh", "spinner": False, "tokens": None, "tool_child": None}])
+                                                        "tool": "Bash: zsh tools/tests/run-all.zsh", "spinner": False, "tokens": None, "tool_child": None, "limit": None}])
 
     def test_tc_overseer_off_never_spawns(self):
         server._last["windows"] = {"proj": {"claude": 1}}     # no overseer running, a project with a claude window
diff --git a/board/tests/test_overview_stall.py b/board/tests/test_overview_stall.py
index 5ba0aaf..8194662 100644
--- a/board/tests/test_overview_stall.py
+++ b/board/tests/test_overview_stall.py
@@ -61,6 +61,13 @@ class AgentSampleTest(unittest.TestCase):
         a = overview.agents(session(spinner=(False, None)), {}, NOW, lambda: calls.append(1) or TEAMMATE_IDLE)[0]
         self.assertEqual((a["spinner"], a["tokens"], a["tool_child"], calls), (False, None, None, []))
 
+    def test_the_pane_limit_is_carried(self):
+        s = session()
+        s["windows"][0]["panes"][0]["limit"] = "Nov 28 at 1pm (America/New_York)"
+        # mutation: leave "limit" out of the agent entry -> the watch never holds; this fails
+        self.assertEqual(overview.agents(s, {}, NOW)[0]["limit"], "Nov 28 at 1pm (America/New_York)")
+        self.assertIsNone(overview.agents(session(), {}, NOW)[0]["limit"])
+
     def test_a_pane_without_a_sample_reads_not_live(self):
         s = session()
         del s["windows"][0]["panes"][0]["spinner"]
diff --git a/board/tests/test_paneclass.py b/board/tests/test_paneclass.py
index 7e80210..c7783ed 100644
--- a/board/tests/test_paneclass.py
+++ b/board/tests/test_paneclass.py
@@ -611,5 +611,29 @@ class SpinnerSampleTest(unittest.TestCase):
             self.assertEqual(paneclass.spinner_live(rows), paneclass.spinner_sample(rows)[0], rows)
 
 
+class UsageLimitTest(unittest.TestCase):
+    """paneclass.usage_limit (stall watch spec D9). Rows as a real teammate pane drew them on 2026-11-28."""
+    REAL = ["  Searched for 2 patterns, listed 1 directory, ran 6 shell commands",
+            "  ⎿  You've hit your weekly limit · resets Nov 28 at 1pm", "     (America/New_York)",
+            "     /upgrade or /usage-credits to finish what you’re working on.", "", RULE, "❯ ", RULE]
+
+    def test_the_real_rows_give_the_reset_time(self):
+        # mutation: drop the wrapped `(<zone>)` join -> "Nov 28 at 1pm", this fails
+        self.assertEqual(paneclass.usage_limit(self.REAL), "Nov 28 at 1pm (America/New_York)")
+
+    def test_one_row_form_and_the_spec_form(self):
+        self.assertEqual(paneclass.usage_limit(["⎿  You've hit your weekly limit · resets 1pm (America/New_York)", RULE]),
+                         "1pm (America/New_York)")
+        self.assertEqual(paneclass.usage_limit(["You've hit your weekly limit · resets Nov 28 at 1pm"]), "Nov 28 at 1pm")
+
+    def test_assistant_output_after_it_ends_the_limit(self):
+        rows = self.REAL[:4] + ["", "› Message from @team-lead", "⏺ Picking up Task 10.", "", RULE, "❯ ", RULE]
+        # mutation: drop the `⏺` check -> the hold never ends after the reset; this fails
+        self.assertIsNone(paneclass.usage_limit(rows))
+
+    def test_no_limit_line(self):
+        self.assertIsNone(paneclass.usage_limit(["⏺ done", "", RULE, "❯ ", RULE]))
+
+
 if __name__ == "__main__":
     unittest.main()
diff --git a/board/tests/test_stall_wiring.py b/board/tests/test_stall_wiring.py
index 65f080a..b2556e5 100644
--- a/board/tests/test_stall_wiring.py
+++ b/board/tests/test_stall_wiring.py
@@ -16,6 +16,8 @@ import server  # noqa: E402
 
 SEP = server.SEP
 RULE = "─" * 40
+LIMITED = ["  ⎿  You've hit your weekly limit · resets Nov 28 at 1pm", "     (America/New_York)",
+           "     /upgrade or /usage-credits to finish what you’re working on.", "", RULE, "❯ ", RULE]
 FLAT = ["⏺ Reading the diff", "", "✽ Nesting… (16h 21m · ↓ 21.0k tokens · thinking)", "", RULE, "❯ ", RULE]
 
 
@@ -48,6 +50,12 @@ class PaneSampleTest(unittest.TestCase):
         self.assertEqual((got["%9"]["spinner"], got["%9"]["pid"]), ([True, "21.0k"], 500))
         self.assertEqual(got["%3"]["spinner"], [False, None])   # not a claude pane: never sampled
 
+    def test_a_claude_pane_carries_its_usage_limit(self):
+        self.layout = [row("proj", "claude", "2.1.332", "%1", "400")]
+        self.rows = {"%1": LIMITED}
+        # mutation: leave "limit" out of the pane dict -> None, this fails
+        self.assertEqual(self.panes()["%1"]["limit"], "Nov 28 at 1pm (America/New_York)")
+
     def test_a_pane_without_a_pid(self):
         self.layout = [row("proj", "✦ rev", "2.1.332", "%9", "")]
         self.assertIsNone(self.panes()["%9"]["pid"])
diff --git a/board/tests/test_watch_limit.py b/board/tests/test_watch_limit.py
new file mode 100644
index 0000000..fd1bb54
--- /dev/null
+++ b/board/tests/test_watch_limit.py
@@ -0,0 +1,191 @@
+"""Stall watch D9 (spec docs/superpowers/specs/2026-11-26-stall-watch-design.md): while the lead's pane shows a usage-limit
+line the watch sends no nudge, typed line or Escape, posts once, and restarts its counts when the line is gone. Fake
+clock, shape-exact records, recorder seams; temp state dir (TC_STATE too)."""
+import datetime
+import json
+import os
+import signal
+import sys
+import tempfile
+import unittest
+from pathlib import Path
+from zoneinfo import ZoneInfo
+
+HERE = Path(__file__).resolve().parent.parent
+sys.path.insert(0, str(HERE))
+import discord_feed, notify, overview, watch  # noqa: E402
+
+T0 = 1_800_000_000.0
+MIN = 60
+WHEN = "Nov 28 at 1pm (America/New_York)"
+
+
+def agent(window, pane, state="working", spinner=False, tokens=None, tool_child=None, limit=None):
+    return {"window": window, "pane": pane, "state": state, "state_s": None, "turn_s": None, "tool": None,
+            "spinner": spinner, "tokens": tokens, "tool_child": tool_child, "limit": limit}
+
+
+def project(agents, idle_s, runs=()):
+    r = dict.fromkeys(overview.RECORD_KEYS)
+    r.update({"project": "p", "path": "/p", "attached": True, "needs_you": [], "last_run": None, "alerts": [],
+              "plan": {"name": "plan-a", "active": True, "done": 0, "total": 5, "in_progress": []},
+              "lead": {"status": "ready", "last_active": 100.0, "idle_s": idle_s}, "artifacts": [], "epoch": 0,
+              "spend_today": 0.0, "queue": True, "owned": [], "awake": True, "pace": None, "runs": list(runs),
+              "agents": agents, "progress": {"tasks": "t0", "heads": "h0"}})
+    return r
+
+
+class Clock:
+    def __init__(self):
+        self.t = T0
+
+    def __call__(self):
+        return self.t
+
+
+class LimitHoldTest(unittest.TestCase):
+    def setUp(self):
+        td = tempfile.TemporaryDirectory()
+        self.addCleanup(td.cleanup)
+        self.dir = Path(td.name)
+        old = os.environ.get("TC_STATE")
+        os.environ["TC_STATE"] = str(self.dir)
+        self.addCleanup(lambda: os.environ.pop("TC_STATE") if old is None else os.environ.__setitem__("TC_STATE", old))
+        caps = self.dir / "caps.json"
+        caps.write_text(json.dumps({"caps": []}))
+        self.clock = Clock()
+        self.nudges, self.alerts, self.told, self.keys, self.kills = [], [], [], [], []
+        self.make = lambda: watch.Watch(now=self.clock, nudge=lambda p, line: self.nudges.append(line), alert=self.alerts.append,
+                                        tell=lambda pane, line: self.told.append(line) or True,
+                                        keys=lambda pane, key: self.keys.append((pane, key)),
+                                        kill=lambda pid, sig: self.kills.append((pid, sig)), state_dir=self.dir, caps_file=caps)
+        self.w = self.make()
+        self.start = None   # minute the lead pane started idling
+
+    def at(self, minute, limited, runs=()):
+        """The lead at its prompt (limited: showing the limit line), idle since minute 0; rev flat at 21.0k."""
+        self.clock.t = T0 + minute * MIN
+        lead = agent("claude", "%1", state="ready", limit=WHEN if limited else None)
+        rev = agent("✦ rev", "%9", spinner=True, tokens="21.0k", tool_child=False)
+        return self.w.observe({"projects": [project([lead, rev], idle_s=int(minute * MIN), runs=runs)]}, [])
+
+    def holds(self):
+        return [ev["text"] for ev in self.alerts if ev["kind"] == "limit_hold"]
+
+    def test_nothing_typed_during_the_limit_then_counts_restart(self):
+        for m in range(0, 41):
+            self.at(m, limited=True)
+        # mutation: _may_nudge always True and no hold check in _watch_stalls -> the lead_idle nudge at 15, the D2 nudge
+        # and an Escape at 30: this fails
+        self.assertEqual((self.nudges, self.keys, self.told), ([], [], []))
+        self.assertEqual(self.holds(), [f"usage limit until {WHEN}; the watch holds its nudges"])
+        self.assertEqual([ev["kind"] for ev in self.alerts if ev["kind"] == "stall"], [])
+        self.at(41, limited=False)   # the line is gone: the held lead nudge goes at once (it wakes the lead)
+        self.assertEqual(self.nudges, ["[Watch] you have been idle 41 min with 5 open tasks: continue the queue."])
+        for m in range(42, 56):   # rev's flat stretch restarted at 41
+            self.at(m, limited=False)
+        self.assertEqual(len(self.nudges), 1)
+        self.at(56, limited=False)
+        self.assertEqual(self.nudges[1:], ["[Watch] teammate rev busy 15 min with no progress (↓ 21.0k tokens unchanged): check it."])
+        for m in range(57, 71):
+            self.at(m, limited=False)
+        self.assertEqual(self.keys, [])
+        self.at(71, limited=False)
+        self.assertEqual(self.keys, [("%9", "Escape")])   # 30 min after the end, not after the start
+
+    def test_one_post_per_hold_and_a_restart_does_not_post_again(self):
+        for m in range(0, 10):
+            self.at(m, limited=True)
+        self.w = self.make()   # a board restart during the limit
+        for m in range(10, 20):
+            self.at(m, limited=True)
+        # mutation: do not persist self.hold in watch.json -> a second post after the restart, this fails
+        self.assertEqual(len(self.holds()), 1)
+        self.assertEqual(self.nudges, [])
+
+    def test_a_killed_run_is_not_reported_while_held(self):
+        cmd = "node /usr/local/bin/npm test"
+        run = {"window": "✦ rev", "pane": "%9", "pid": 700, "cmd": cmd, "elapsed_s": 2000, "cpu_s": 5.0, "pids": [700],
+               "pcmds": [cmd]}
+        for m in range(0, 5):
+            self.at(m, limited=True, runs=[dict(run, elapsed_s=2000 + m * MIN)])
+        self.assertIn((700, signal.SIGTERM), self.kills)   # the run watch still kills (not a nudge)
+        # mutation: drop the _may_nudge gate in _after_kill -> the teammate line is typed during the limit, this fails
+        self.assertEqual((self.told, self.nudges), ([], []))
+        self.at(5, limited=False, runs=[])   # the line is gone: the held teammate line and lead nudge go at once
+        self.assertEqual(len(self.told), 1)
+        self.assertTrue(self.told[0].startswith("[Watch] killed node /usr/local/bin/npm test after "))
+        self.assertTrue(any("killed rev's" in n for n in self.nudges))
+
+    def lead_only(self, minute, when):
+        self.clock.t = T0 + minute * MIN
+        lead = agent("claude", "%1", state="ready", limit=when)
+        self.w.observe({"projects": [project([lead], idle_s=int(minute * MIN))]}, [])
+
+    def test_the_reset_time_passes_with_the_line_still_on_screen(self):
+        when = datetime.datetime.fromtimestamp(T0 + 60 * MIN, datetime.timezone.utc).strftime("%b %d at %I%p (UTC)").replace(" at 0", " at ").replace("AM", "am").replace("PM", "pm")
+        self.assertEqual(watch.reset_at(when, T0), T0 + 60 * MIN)
+        for m in range(0, 60):
+            self.lead_only(m, when)
+        self.assertEqual(self.nudges, [])
+        for m in range(60, 121):   # nobody wrote to the lead: its pane still shows the same line
+            self.lead_only(m, when)
+        # mutation: in _limits, never end an open hold at ends_at (only when the line is gone) -> no nudge, this fails
+        self.assertEqual(self.nudges, ["[Watch] you have been idle 60 min with 5 open tasks: continue the queue."])
+        self.assertEqual(len(self.holds()), 1)   # the stale line is not re-taken or re-posted
+
+    def test_an_unparsed_reset_time_holds_at_most_60_min(self):
+        for m in range(0, 60):
+            self.lead_only(m, "soon")
+        self.assertEqual(self.nudges, [])
+        self.lead_only(60, "soon")
+        # mutation: ends_at = None (no HOLD_CAP_S) for an unparsed time -> no nudge at 60, this fails
+        self.assertEqual(self.nudges, ["[Watch] you have been idle 60 min with 5 open tasks: continue the queue."])
+        self.lead_only(61, "soon")   # the line is still the lowest: re-taken, not re-posted
+        self.assertIsNone(self.w.hold["p"]["ended_at"])
+        self.assertEqual(len(self.holds()), 1)
+
+    def test_a_new_line_after_the_reset_is_a_new_hold(self):
+        self.lead_only(0, "soon")
+        self.lead_only(1, None)
+        self.assertNotIn("p", self.w.hold)
+        self.lead_only(2, "later")
+        self.assertEqual(len(self.holds()), 2)
+
+    def test_kind_and_tier(self):
+        self.assertIn("limit_hold", notify.KINDS)
+        self.assertEqual(discord_feed.NOTIFY_TIERS["limit_hold"], "critical")
+
+
+
+class ResetAtTest(unittest.TestCase):
+    NY = ZoneInfo("America/New_York")
+
+    def ts(self, *a, tz=None):
+        return datetime.datetime(*a, tzinfo=tz or self.NY).timestamp()
+
+    def test_the_real_line(self):
+        since = self.ts(2026, 11, 26, 18, 0)
+        # mutation: hour = int(h) (no am/pm) -> 1:00, this fails
+        self.assertEqual(watch.reset_at("Nov 28 at 1pm (America/New_York)", since), self.ts(2026, 11, 28, 13, 0))
+
+    def test_minutes_and_the_local_zone(self):
+        since = datetime.datetime(2026, 11, 28, 9, 0).astimezone().timestamp()
+        self.assertEqual(watch.reset_at("Nov 28 at 1:30pm", since), datetime.datetime(2026, 11, 28, 13, 30).astimezone().timestamp())
+
+    def test_time_only_today_tomorrow_or_stale(self):
+        self.assertEqual(watch.reset_at("1pm (America/New_York)", self.ts(2026, 11, 28, 9, 0)), self.ts(2026, 11, 28, 13, 0))
+        self.assertEqual(watch.reset_at("1am (America/New_York)", self.ts(2026, 11, 28, 23, 0)), self.ts(2026, 11, 29, 1, 0))
+        self.assertEqual(watch.reset_at("1pm (America/New_York)", self.ts(2026, 11, 28, 15, 0)), self.ts(2026, 11, 28, 13, 0))
+
+    def test_a_date_across_new_year(self):
+        self.assertEqual(watch.reset_at("Jan 2 at 9am (UTC)", self.ts(2026, 12, 30, 12, 0, tz=datetime.timezone.utc)),
+                         self.ts(2027, 1, 2, 9, 0, tz=datetime.timezone.utc))
+
+    def test_unparsed(self):
+        for when in ("soon", "Foo 3 at 1pm", "Nov 28 at 1pm (Mars/Olympus)", "Feb 30 at 1pm (UTC)", ""):
+            self.assertIsNone(watch.reset_at(when, self.ts(2026, 11, 28, 9, 0)), when)
+
+
+if __name__ == "__main__":
+    unittest.main()
diff --git a/board/watch.py b/board/watch.py
index 4e349df..83ee8c4 100644
--- a/board/watch.py
+++ b/board/watch.py
@@ -1,18 +1,22 @@
 """watch: the night watch. Acts on the notifier's events for projects in queue mode: one nudge to the lead per stall,
 the awake fix, one re-alert after REALERT_S, a heartbeat on every overview. Spec docs/superpowers/specs/2026-11-23-night-watch-design.md.
 The stall watch (spec 2026-11-26-stall-watch-design.md): a Claude pane whose live spinner's token count stays flat is
-alerted, then interrupted with one Escape; a queue where nothing moves for an hour is posted.
+alerted, then interrupted with one Escape; a queue where nothing moves for an hour is posted. While the lead's pane shows a
+usage-limit line (D9) the watch holds every nudge, typed line and Escape of that project.
 
 Deterministic, no LLM, no thread of its own: server.py calls Watch.observe(ov, events) after Notifier.observe on each
 overview. Clock, tmux-ctl runner, nudge and alert sinks are injected. State: <state_dir>/watch.json (open stalls),
 <state_dir>/watch/heartbeat ({"at", "queue"}). Never raises from observe: a failing piece is logged to stderr.
 """
+import datetime
 import json
 import os
+import re
 import signal
 import sys
 import time
 from pathlib import Path
+from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
 
 sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I does not add the script dir
 import notify, tc_env  # noqa: E402
@@ -30,6 +34,7 @@ DEFAULT_CAPS = {"default_s": 900, "caps": [
     {"match": "unittest discover -s board/tests", "cap_s": 1080},
     {"match": "tools/tests/all.zsh", "cap_s": 1620}, {"match": "tools/tests/run-all.zsh", "cap_s": 1620}]}
 STALL_DEFAULTS = {"warn_s": 900, "interrupt_s": 1800, "esc_grace_s": 600, "standstill_s": 3600}   # run-caps.json "stall"
+HOLD_CAP_S = 3600     # a usage-limit hold whose reset time does not parse lasts at most this, then is re-taken (D9)
 STALL_KEEP_S = 3600   # an interrupted pane's entry never outlives this after its Esc, unless it is still flat (no response)
 FLAT_KILL = 2
 FLAT_KILL_S = 120
@@ -69,6 +74,43 @@ def load_stall(path=None):
         return dict(STALL_DEFAULTS)
 
 
+_MONTHS = ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
+RESET_RE = re.compile(r"^(?:(?P<mon>[A-Za-z]{3})[a-z]*\.?\s+(?P<day>\d{1,2})\s+at\s+)?(?P<h>\d{1,2})(?::(?P<mi>\d{2}))?\s*(?P<ap>am|pm)"
+                      r"\s*(?:\((?P<zone>[^)]+)\))?\s*$", re.I)
+
+
+def reset_at(when, since):
+    """The epoch of a usage-limit reset time as the line draws it (`Nov 28 at 1pm (America/New_York)`, `1pm (UTC)`,
+    `Nov 28 at 1:30pm`; zone default the local zone) relative to `since`: a date with no year is this year, or next year
+    when it lies more than a day before `since`; a time-only form is today, or tomorrow when it lies more than 12 h before
+    `since`. A time already past (a stale line) is returned as is. None when it does not parse."""
+    m = RESET_RE.match(str(when or "").strip())
+    if not m:
+        return None
+    tz = None
+    if m.group("zone"):
+        try:
+            tz = ZoneInfo(m.group("zone").strip())
+        except (ZoneInfoNotFoundError, ValueError):
+            return None
+    base = datetime.datetime.fromtimestamp(since, tz) if tz else datetime.datetime.fromtimestamp(since).astimezone()
+    hour = int(m.group("h")) % 12 + (12 if m.group("ap").lower() == "pm" else 0)
+    try:
+        dt = base.replace(hour=hour, minute=int(m.group("mi") or 0), second=0, microsecond=0)
+        if m.group("mon"):
+            mon = m.group("mon").lower()
+            if mon not in _MONTHS:
+                return None
+            dt = dt.replace(month=_MONTHS.index(mon) + 1, day=int(m.group("day")))
+            if dt < base - datetime.timedelta(days=1):
+                dt = dt.replace(year=dt.year + 1)
+        elif base - dt > datetime.timedelta(hours=12):
+            dt += datetime.timedelta(days=1)   # `1am` seen at 11pm is tomorrow; `1pm` seen at 3pm is a stale line
+    except ValueError:
+        return None
+    return dt.timestamp()
+
+
 def cap_for(cmd, caps):
     """The cap of the first line that any cap's `match` is a substring of (within one line, the first such cap), else
     default_s. `cmd` is one command line or a list, outermost first: the run's collapsed chain, the run, its subtree.
@@ -135,6 +177,7 @@ class Watch:
         self.caps_file = caps_file
         self.keys = keys or (lambda pane, key: (_ for _ in ()).throw(RuntimeError("no key sender")))   # keys(pane, "Escape")
         self.stall = None    # stall watch entries, "<project>\tstall\t<window>" -> {...}, from the same file
+        self.hold = None     # usage-limit holds (D9), project -> {until, since, ends_at, parsed, ended_at}, from the same file
         self.moved = {}      # queue standstill, project -> {sig, moved_at, posted_at}; memory only (a restart restarts the hour)
 
     @property
@@ -163,7 +206,7 @@ class Watch:
 
     def _save(self):
         try:
-            _write_json(self.file, {"stalls": self.stalls, "runs": self.runs or {}, "stall": self.stall or {}})
+            _write_json(self.file, {"stalls": self.stalls, "runs": self.runs or {}, "stall": self.stall or {}, "hold": self.hold or {}})
         except OSError as e:
             print(f"watch: save failed: {e}", file=sys.stderr, flush=True)
 
@@ -185,15 +228,21 @@ class Watch:
             self.runs = self._load("runs")
         if self.stall is None:
             self.stall = self._load("stall")
+        if self.hold is None:
+            self.hold = self._load("hold")
         recs = {p["project"]: p for p in ov.get("projects") or [] if p.get("queue")}
         try:
             _write_json(self.heartbeat, {"at": iso(now), "queue": sorted(recs)})
         except OSError as e:
             print(f"watch: heartbeat failed: {e}", file=sys.stderr, flush=True)
+        acts, changed = [], False
+        try:
+            changed = self._limits(ov, recs, now, acts)
+        except Exception as e:   # noqa: BLE001 - observe never raises
+            print(f"watch: limit hold failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
         cur = {_key(c["project"], c["kind"], c["key"]): c for c in notify.conditions(ov, self._queue)
                if c["project"] in recs and c["kind"] in WATCH_KINDS}
         self._queue = frozenset(recs)
-        acts, changed = [], False
         # The watch latches on the record fields, not on the notifier's events (its RATE_S would swallow a second stall).
         for k, c in cur.items():
             if k in self.stalls or c["kind"] not in STALL_KINDS:
@@ -221,7 +270,7 @@ class Watch:
                 text = f"awake hold restarted: {st['fix']}"
                 self._alert(project, text)
                 acts.append(("fix", project, kind, key, text))
-            if kind in STALL_KINDS and st.get("nudged_at") is None and _lead_ready(rec):
+            if kind in STALL_KINDS and st.get("nudged_at") is None and _lead_ready(rec) and self._may_nudge(project, kind, now):
                 line = nudge_line(kind, key, rec, st)
                 try:
                     self.nudge(project, line)
@@ -335,7 +384,9 @@ class Watch:
         """The teammate line, the lead nudge and the KILL escalation of one killed run, each once; True when st changed."""
         changed, project = False, rec["project"]
         cmd80, n, window = notify.flat_cmd(st["cmd"], 80), st.get("min", 0), st.get("window") or k.rsplit(":", 1)[0]
-        if st.get("told") is None:
+        if not self._may_nudge(project, "run_overdue", now):
+            pass   # D9: the teammate line and the lead nudge wait for the usage limit to end
+        elif st.get("told") is None:
             # the run's own pane; a bg run's notice goes to its agent's pane (the window's claude pane)
             pane = None if st.get("bg") else st.get("pane")
             mate = next((a for a in rec.get("agents") or [] if (a.get("pane") == pane if pane else a.get("window") == window)), None)
@@ -351,7 +402,7 @@ class Watch:
                         acts.append(("tell", project, "run_overdue", k, line))
                 except Exception as e:   # noqa: BLE001 - try again on the next overview
                     print(f"watch: tell failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
-        if st.get("nudged_at") is None and _lead_ready(rec):
+        if st.get("nudged_at") is None and _lead_ready(rec) and self._may_nudge(project, "run_overdue", now):
             line = f"[Watch] killed {window.removeprefix('✦ ')}'s {cmd80} after {n} min, no progress: read its report."
             try:
                 self.nudge(project, line)
@@ -390,6 +441,9 @@ class Watch:
         th, changed, seen = load_stall(self.caps_file), False, set()
         for p in ov.get("projects") or []:
             project, queue = p["project"], p["project"] in recs
+            if (self.hold.get(project) or {}).get("since") is not None and self.hold[project].get("ended_at") is None:
+                self.moved.pop(project, None)   # D9: a flat stretch or a standstill overlapping the limit restarts when it ends
+                continue   # its stall entries are not seen, so they are dropped below
             for a in p.get("agents") or []:
                 w = a.get("window") or ""
                 if w != "claude" and not w.startswith("✦ "):
@@ -514,3 +568,48 @@ class Watch:
         self._alert(project, text, kind="standstill", key="queue")
         acts.append(("alert", project, "standstill", "queue", text))
         m["posted_at"] = now
+
+    # ---------------------------------------------------------------- usage-limit hold (stall watch spec D9)
+
+    def _limits(self, ov, recs, now, acts):
+        """Open a hold when a project's lead pane shows a usage-limit line (one Discord post per new line, queue mode
+        only). It ends at the first of: the line is gone, the reset time parsed from it (reset_at), or HOLD_CAP_S
+        after it opened when the time does not parse; a capped hold is re-taken while the line is still the lowest.
+        A hold ended at its reset time is not re-taken for the same line. True when self.hold changed."""
+        changed, names = False, set()
+        for p in ov.get("projects") or []:
+            project = p["project"]
+            names.add(project)
+            lim = next((a.get("limit") for a in p.get("agents") or [] if a.get("window") == "claude" and a.get("limit")), None)
+            h = self.hold.get(project)
+            if not lim:
+                if h is not None:
+                    del self.hold[project]   # the line is gone: the hold (open or ended) is over
+                    changed = True
+                continue
+            if h is not None and h.get("ended_at") is None:
+                if now >= h["ends_at"]:
+                    h["ended_at"] = now   # the reset time (or the cap) has passed with the line still on screen
+                    changed = True
+                continue
+            if h is not None and h.get("until") == lim and h.get("parsed"):
+                continue   # ended at its reset time: the line is stale until the lead writes again
+            parsed = reset_at(lim, now)
+            new = h is None or h.get("until") != lim
+            self.hold[project] = {"until": lim, "since": now, "ended_at": None, "parsed": parsed is not None,
+                                  "ends_at": parsed if parsed is not None else now + HOLD_CAP_S}
+            changed = True
+            if new and project in recs:
+                text = f"usage limit until {lim}; the watch holds its nudges"
+                self._alert(project, text, kind="limit_hold", key="lead")
+                acts.append(("alert", project, "limit_hold", "lead", text))
+        for project in [x for x in self.hold if x not in names]:
+            del self.hold[project]
+            changed = True
+        return changed
+
+    def _may_nudge(self, project, kind, now):
+        """False while the project's usage-limit hold is open. Once it ends every held nudge goes at once: the first
+        one is what wakes a lead that was blocked by the limit."""
+        h = (self.hold or {}).get(project)
+        return h is None or h.get("ended_at") is not None
```

```json:metadata
{"files": ["board/paneclass.py", "board/overview.py", "board/server.py", "board/watch.py", "board/notify.py", "board/discord_feed.py", "board/tests/test_paneclass.py", "board/tests/test_overview.py", "board/tests/test_overview_api.py", "board/tests/test_overview_stall.py", "board/tests/test_stall_wiring.py", "board/tests/test_watch_limit.py"], "verifyCommand": "TC_STATE=$(mktemp -d) python3 -m unittest board.tests.test_watch_limit board.tests.test_paneclass board.tests.test_overview_stall board.tests.test_overview board.tests.test_overview_api board.tests.test_stall_wiring board.tests.test_watch_stall board.tests.test_watch board.tests.test_watch_runs board.tests.test_watch_runs_fixes", "acceptanceCriteria": ["usage_limit reads Nov 28 at 1pm (America/New_York) from the real wrapped rows, the one-row form, None after a ⏺ row or without a line", "build_state pane and overview agent carry limit", "limited lead + idle lead + flat rev for 40 min: no nudge, typed line, Escape or stall alert; one limit_hold post naming the reset; after the line goes at 41: lead_idle nudge at 41, D2 at 56, Escape at 71", "a restart during the limit posts no second time", "run watch kills during the limit but its teammate line and lead nudge wait until the line is gone", "limit_hold is a critical notify kind", "reset time passing with the line on screen: one lead_idle nudge, no re-take", "unparseable when: first nudge at 60 min, re-taken with no second post", "reset_at parses the date, minutes, local zone, time-only, new-year forms and rejects bad ones"], "modelTier": "standard"}
```

---

### Task 7: Architecture doc and the full suites

**Goal:** `docs/ARCHITECTURE.md` describes the stall watch, and the full board suite and `zsh tools/tests/all.zsh` pass on the branch (spec Acceptance, last bullet).

**Files:**
- Modify: `docs/ARCHITECTURE.md` (one `**Stalled agents.**` bullet at the end of `## Night watch`, after `**Overdue runs.**`)

**Acceptance Criteria:**
- [ ] `grep -c '^- \*\*Stalled agents\.\*\*' docs/ARCHITECTURE.md` prints `1`, and the bullet names `run-caps.json`'s `stall` key, the usage-limit hold (`limit_hold`) and the spec path.
- [ ] The full board suite prints `rc=0` (`python3 -m unittest discover -s board/tests`).
- [ ] `zsh tools/tests/all.zsh` prints `rc=0`, or `rc=4` (all jobs passed, over the 300 s budget, accepted on this machine).

**Verify:** `tmux-ctl run -t 900 tests "python3 -m unittest discover -s board/tests; echo rc=\$?"; tmux-ctl run -t 1800 tests "zsh tools/tests/all.zsh; echo rc=\$?"` → the two `rc=` lines read `rc=0` and `rc=0` (or `rc=4`)

**Steps:**

- [ ] **Step 1: Apply the doc diff below.** Check: `grep -c '^- \*\*Stalled agents\.\*\*' docs/ARCHITECTURE.md` → `1`.
- [ ] **Step 2: Board suite.** `tmux-ctl run -t 900 tests "python3 -m unittest discover -s board/tests; echo rc=\$?"`. Read the `rc=` line from the run's output, not `tmux-ctl run`'s own exit code. Do not edit any `board/*.py` file while it runs (the server tests re-exec and the suite aborts with rc=2).
- [ ] **Step 3: All suites.** `tmux-ctl run -t 1800 tests "zsh tools/tests/all.zsh; echo rc=\$?"`. If a job fails, rerun that job alone (`zsh tools/tests/all.zsh --job <name>`; `--list` shows the names) to see its failing test names before fixing.
- [ ] **Step 4: Commit.** `git add docs/ARCHITECTURE.md`, commit `docs(architecture): stall watch`, ending with the attribution trailer your harness specifies.

```diff
diff --git a/docs/ARCHITECTURE.md b/docs/ARCHITECTURE.md
index 1de9848..78bbb1b 100644
--- a/docs/ARCHITECTURE.md
+++ b/docs/ARCHITECTURE.md
@@ -251,6 +251,7 @@ While a queue runs (queue mode: the lead's live task list holds an open `Plan &
 - **Actions.** `board/watch.py`, called by `server.observe_overview` after the notifier. Per stall (those kinds except `weekly_pace`, plus `lead_idle`): one `[Watch] …` line for the lead, queued like `[Board]` lines and typed only while the lead's own pane is ready; for `awake_dropped`, one `tmux-ctl awake on --queue --lid`, its result posted and put in the line; one re-alert `… — lead did not react (15 min)` when the stall still holds 15 min after it opened. `weekly_pace` is alert only. Open stalls live in `watch.json`, so a board restart does not nudge twice. `TC_WATCH=0` turns the watch off.
 - **Board down.** Every overview writes `watch/heartbeat` (`{"at", "queue"}`). Each project's Discord bridge (`tools/discord-bridge/lib/watch.js`) reads it every minute. While its project was in queue mode in the last heartbeat read, a heartbeat older than 5 min gets one `⚠️ <project>: board down, night watch off (last heartbeat <at>)` post, and the next fresh one gets `<project>: board back, night watch on`.
 - **Overdue runs.** In queue mode the overview also samples `ps` once (`overview.PS_ARGV`) and lists each run in a `✦` pane (`runs`): a descendant of the pane's process reached through a Bash tool shell (`-c` with a `.claude/shell-snapshots/` path), not the `claude` process, its MCP servers and their start scripts, or an idle shell; its CPU time counts its whole subtree. `board/watch.py` gives a run past its cap (`docs/superpowers/run-caps.json`: the first `match` substring of the command line, else `default_s`; built-in defaults when the file is missing) one `run_overdue` alert; with its CPU time not risen and the same processes on two overviews in a row and for at least 2 minutes it sends TERM to the run and its descendants by PID, and KILL 10 s later (dropped when it would come more than 60 s after the TERM) only to a PID still in the current ps sample with the same command (the pane's root process is never a run), types `[Watch] killed <cmd> …: report to the lead` into the teammate's pane, nudges the lead once and appends a line to `watch/kills.jsonl`, which the morning report lists under **Seen**. The entries live in `watch.json` under `runs`, so a restart neither alerts nor kills a PID twice (`docs/superpowers/specs/2026-11-24-run-watch-design.md` §b). Commands run with `tmux-ctl run` execute in the `<project>-bg` session's windows, which are not `✦` panes, so they are not watched.
+- **Stalled agents.** Every overview samples each Claude pane's live spinner row (`paneclass.spinner_sample`: live, and the token count it shows, e.g. `21.0k`) and, with a live spinner, whether its `claude` has a Bash tool shell child (`agents[].spinner`, `tokens`, `tool_child`). `board/watch.py` treats a `✦` pane or the lead's `claude` pane as flat while its spinner is live, it has no Bash child (a run is the run watch's case) and its token count does not change; the stretch's start lives in `watch.json` under `stall`, so a restart keeps it. After 15 min flat: a `stall` alert (`critical`) and, in queue mode, one `[Watch] teammate <name> busy <n> min with no progress …: check it.` nudge to the lead (none for the lead's own pane). After 30 min, in queue mode only: one `Escape` to the pane (`server.send_key`), then once it is ready one typed `[Watch] you were interrupted after <n> min with no output: …` line (`re-read your brief and report to the lead`, or for the lead `continue the queue`), an alert, and for a teammate one lead nudge `[Watch] interrupted <name> …: read its report or replace it.`; a pane still flat 10 min after the Escape gets one `<name> did not respond to Esc` alert and nothing more. In queue mode the watch also keeps, in memory, when anything last moved (the task list's ids, statuses and owners and the local branch heads, both in the record's `progress`; the last run; any Claude pane's token count) and posts `nothing has moved for <n> min (<k> open tasks; lead <status>)` (`standstill`, `critical`) after an hour and every hour while it lasts. While the lead's pane shows a usage-limit line (`You've hit your … limit · resets <when>` with no `⏺` output after it, `paneclass.usage_limit`, `agents[].limit`), the watch holds that project's nudges, typed lines and Escapes, posts `usage limit until <when>; the watch holds its nudges` (`limit_hold`, `critical`, once per hold, kept in `watch.json` under `hold`), and ends the hold at the first of: the line is gone, the reset time parsed from it (`watch.reset_at`, zone default the local zone), or 60 min when it does not parse (then re-taken while the line is still the lowest; a hold ended at its reset time is not re-taken for the same line). When it ends, held nudges go at once (the first one wakes the lead), and the flat and standstill counts restart from that moment. Thresholds: `stall` in `docs/superpowers/run-caps.json` (`warn_s`, `interrupt_s`, `esc_grace_s`, `standstill_s`; spec `docs/superpowers/specs/2026-11-26-stall-watch-design.md`).
 
 ## Handoff relay
 
```

```json:metadata
{"files": ["docs/ARCHITECTURE.md"], "verifyCommand": "tmux-ctl run -t 900 tests \"python3 -m unittest discover -s board/tests; echo rc=\\$?\"; tmux-ctl run -t 1800 tests \"zsh tools/tests/all.zsh; echo rc=\\$?\"", "acceptanceCriteria": ["ARCHITECTURE.md has one Stalled agents bullet naming the stall key and the spec", "full board suite rc=0", "all.zsh rc=0 or rc=4"], "modelTier": "standard"}
```

---

## Self-review (planner)

- Spec coverage: D1 → Tasks 1, 2, 4; D2, D3, D4, D7, D8 → Task 3 (and Task 5 for D2/D3 on a real pane); D5 → Tasks 2 (`progress`), 3, 4 (`branch_heads`); D6 → Task 3; D9 → Task 6; the Acceptance bullets for `test_watch_stall.py` → Task 3 tests one to one; the usage-limit bullet → Task 6 (`test_watch_limit.py`); `test_paneclass.py` bullet → Task 1; full suites → Task 7.
- Refresh onto b81c319: each task's Verify modules ran on a scratch tree holding that task and the ones before it (85, 130, 250, 23, 1 and 290 tests, all OK; the real run OK again after Task 6). Task 6's `_after_kill` mutation was re-run on the regenerated hunk and fails `test_a_killed_run_is_not_reported_while_held`; the other mutations named in Tasks 1, 2, 3 and 6 were run by the planner on 119693d and not re-run. Task 7 on the full scratch tree: board suite 3501 tests with 1 error, `all.zsh` 254 of 256 jobs green; the two red ones (`board/test_metrics_backfill`, `zsh/test_discord_ideas_cli.zsh`) need the repository's git history, which an export lacks, and pass with `all.zsh --job` in the real worktree (which holds none of the plan's code).
- The seven diff blocks were applied in order to a fresh `git archive` of the rebased branch, and the result matches the scratch tree file for file.
