# S4 d3: Remove the Ops Bot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The ops bot, `#approvals`, `#command-center` and the bridge's ops mode are gone, every project bot command still works, and `/new-project` runs on the `agent-board` bot and can be finished from the phone.

**Architecture:** What the project bots read from the ops folder moves to `discord/_shared/` (views, ideas, pending Google sign-ins, merge evidence, pasted-token files), written by new modules next to `discord_ops.py`. The new modules are built and tested first; `board/server.py` then switches to them and the ops modules are deleted. `/new-project` keeps its seven steps; its bot step first takes a ready-made spare bot from `discord/_spare/`.

**Tech Stack:** Python 3 `unittest` (board), Node `node:test` (bridge, engine), zsh (`tmux-ctl`), Discord REST API v10.

**Spec:** `docs/superpowers/specs/2026-12-31-s4-d3-ops-removal-design.md` (it reaches `main` through the small-fixes PR; until the rebase of Task 20 read it in the main checkout, `/Users/francisco.ruiz/agent-board/docs/superpowers/specs/`)

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-31-s4-d3-ops-removal-design.md",
 "base": "202398b84c90530f4531c0385e1aaca774006abb",
 "depends_on": [
  {
   "spec": "docs/superpowers/specs/2026-12-31-small-fixes-design.md",
   "kind": "hard"
  }
 ],
 "writes": [
  {
   "path": "board/metrics.py",
   "mode": "modify"
  },
  {
   "path": "board/tc_env.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_weekly_destinations.py",
   "mode": "create"
  },
  {
   "path": "tools/discord-bridge/test/own_commands.test.js",
   "mode": "create"
  },
  {
   "path": "board/discord_views.py",
   "mode": "create"
  },
  {
   "path": "board/tests/test_discord_views.py",
   "mode": "create"
  },
  {
   "path": "board/tests/test_tc_env.py",
   "mode": "modify"
  },
  {
   "path": "board/discord_commands.py",
   "mode": "create"
  },
  {
   "path": "board/discord_controls.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_commands.py",
   "mode": "create"
  },
  {
   "path": "board/tests/test_discord_controls.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_ops.py",
   "mode": "modify"
  },
  {
   "path": "board/discord_ideas.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_ideas_shared.py",
   "mode": "create"
  },
  {
   "path": "board/discord_merge.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_merge.py",
   "mode": "modify"
  },
  {
   "path": "board/discord_dialogs.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_dialogs.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_gates.py",
   "mode": "modify"
  },
  {
   "path": "board/newproject.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_newproject.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_newproject_ops.py",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/lib/commands.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/bridge.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/newproject.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/commands.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/README.md",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/ops.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/bridge.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/board.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/outbox.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/sources.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/discord-bridge/test/watch.test.js",
   "mode": "modify"
  },
  {
   "path": "docs/superpowers/notes/2026-12-31-s4-d3-discord-probes.md",
   "mode": "create"
  },
  {
   "path": "board/discord_feed.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_feed.py",
   "mode": "modify"
  },
  {
   "path": "board/discord_spares.py",
   "mode": "create"
  },
  {
   "path": "board/tests/test_discord_spares.py",
   "mode": "create"
  },
  {
   "path": "board/tests/test_newproject_spare.py",
   "mode": "create"
  },
  {
   "path": "engine/lib/desk/board.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/desk/questions.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/desk_board.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/desk_questions.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/ops_archive.py",
   "mode": "create"
  },
  {
   "path": "tools/tests/test_ops_archive.py",
   "mode": "create"
  },
  {
   "path": "claude/plugin/skills/new-bot/SKILL.md",
   "mode": "create"
  },
  {
   "path": "tools/tests/test_plugin.zsh",
   "mode": "modify"
  },
  {
   "path": "board/server.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_wiring.py",
   "mode": "modify"
  },
  {
   "path": "board/sessions.py",
   "mode": "modify"
  },
  {
   "path": "board/discord_ops.py",
   "mode": "modify"
  },
  {
   "path": "board/discord_digest.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_discord_lead_line.py",
   "mode": "modify"
  },
  {
   "path": "engine/lib/engine/launchd.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/engine_migrate.test.js",
   "mode": "modify"
  },
  {
   "path": "tools/lib/discord.zsh",
   "mode": "modify"
  },
  {
   "path": "bin/tmux-ctl",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_ctl_discord_ops.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_ctl_merge_request.zsh",
   "mode": "create"
  },
  {
   "path": "tools/tests/test_ctl_discord.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_remote_marker.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_thinker_rules.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_ctl_discord_spare.zsh",
   "mode": "create"
  },
  {
   "path": "docs/INSTALL.md",
   "mode": "modify"
  },
  {
   "path": "docs/ARCHITECTURE.md",
   "mode": "modify"
  },
  {
   "path": "claude/plugin/skills/remote-discord/SKILL.md",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_no_ops_mode.zsh",
   "mode": "create"
  },
  {
   "path": "docs/superpowers/reports/2026-12-31-s4-d3-final-checks.md",
   "mode": "create"
  },
  {
   "path": "docs/superpowers/reports/2026-12-31-s4-d3-live-run.md",
   "mode": "create"
  }
 ],
 "reads": [
  "docs/superpowers/specs/2026-12-31-s4-d3-ops-removal-design.md",
  "docs/superpowers/notes/2026-12-31-new-bot-steps.md"
 ],
 "produces": [
  "discord/_shared",
  "discord/_spare",
  "tmux-ctl discord spare",
  "agent-board:new-bot"
 ],
 "consumes": [],
 "tests": [
  "board/tests/test_weekly_destinations.py",
  "tools/discord-bridge/test/own_commands.test.js",
  "board/tests/test_discord_views.py",
  "board/tests/test_tc_env.py",
  "board/tests/test_discord_commands.py",
  "board/tests/test_discord_controls.py",
  "board/tests/test_discord_ops.py",
  "board/tests/test_discord_ideas_shared.py",
  "board/tests/test_discord_merge.py",
  "board/tests/test_discord_dialogs.py",
  "board/tests/test_discord_gates.py",
  "board/tests/test_newproject.py",
  "board/tests/test_newproject_ops.py",
  "tools/discord-bridge/test/newproject.test.js",
  "tools/discord-bridge/test/commands.test.js",
  "tools/discord-bridge/test/bridge.test.js",
  "tools/discord-bridge/test/board.test.js",
  "tools/discord-bridge/test/outbox.test.js",
  "tools/discord-bridge/test/sources.test.js",
  "tools/discord-bridge/test/watch.test.js",
  "board/tests/test_discord_feed.py",
  "board/tests/test_discord_spares.py",
  "board/tests/test_newproject_spare.py",
  "engine/test/desk_board.test.js",
  "engine/test/desk_questions.test.js",
  "tools/tests/test_ops_archive.py",
  "tools/tests/test_plugin.zsh",
  "board/tests/test_discord_wiring.py",
  "board/tests/test_discord_lead_line.py",
  "engine/test/engine_migrate.test.js",
  "tools/tests/test_ctl_merge_request.zsh",
  "tools/tests/test_ctl_discord.zsh",
  "tools/tests/test_remote_marker.zsh",
  "tools/tests/test_thinker_rules.zsh",
  "tools/tests/test_ctl_discord_spare.zsh",
  "tools/tests/test_no_ops_mode.zsh"
 ]
}
```

## Global Constraints

- Run every command from the worktree root, `/Users/francisco.ruiz/agent-board/.claude/worktrees/s4-d3-ops-removal`; start each Bash call with `cd` to it. Suites over 2 minutes go through `tmux-ctl run -t 1200 tests "(cd <worktree> && <cmd>); echo rc=$?"`; read the `rc=` line. macOS has no `timeout`.
- Final checks are the changed files' tests plus `zsh tools/tests/all.zsh --tier fast`. The full suite runs on GitHub, on the PR.
- Engine tests run with `TMUX`, `TMUX_PANE` and `TMUX_DASH_TMUX_ARGS` unset.
- The repository is public. No client name, no name of another project, no Discord id and no token in any committed file, commit message or PR text. Tests use `alpha`, `beta`, `np1`.
- Tests use a temp `TC_STATE` and `HOME`. Nothing before Task 28 writes to the live engine, board, bridges, tmux sessions, Discord or `~/.local/state/agent-board`; Task 13 is the one exception, and it waits for the user's yes.
- Stage only your own paths and commit with `git commit -m … -- <paths>`; end the message with the attribution trailer your harness specifies. No whole-tree git operation (`stash`, `reset`, `checkout`, `clean`, `rebase`). Never commit `docs/superpowers/metrics/*.jsonl` or other uncommitted files of the main checkout. `main` changes only through a PR with green checks.
- Tasks 1 to 19 do not touch the files the `small-fixes` branch changes. Tasks 21 to 25 do, and start after Task 20.
- Until Task 23, `board/discord_ops.py`, `board/discord_digest.py` and their wiring in `board/server.py` stay in the tree, so every commit is green. When a task moves a behaviour out of the ops side and a test in `test_discord_ops.py` or `ops.test.js` pins only the old place, delete that test in the same commit and name it in the report. Never weaken a test that pins a project bot's behaviour.
- The new code never reads, writes or creates the old ops folder `discord/_ops`, also when that folder is there and an old ops bridge still runs on it. A test line that has to name that folder ends with the comment `old ops folder`.
- No token in a log, event, card, audit line, state file, exception text or command line. A token moves by stdin or by a mode-600 file.

**Names every task uses**

- `tc_env.HOST_PROJECT = "agent-board"`: the project whose bot runs `/new-project` (Task 1). In the bridge it is `commands.SOURCE_PROJECT`.
- `tc_env.shared_dir()` = `<state>/discord/_shared` (Task 3). In it: `views.json`, `ideas/`, `gauth-pending.json`, `evidence/<project>-<task>.json`, `np-token/`.
- `views.json`: `{"ts", "projects": [name], "status": {p: text}, "queue": {p: text}, "tasks": {p: text}, "leads": {p: {...}}, "approvals": {p: {"desk": bool, "read": bool, "items": [{"title", "link"}]}}}`. The keys `specs`, `evidence` and `status._all` of the old file are gone.
- A spare: `<state>/discord/_spare/<name>/` (mode 700) with `.env` (mode 600, `DISCORD_BOT_TOKEN=…`) and `spare.json` (mode 600): `{"app_id", "bot_id", "added": <epoch s>, "state": "ok"|"claimed"|"bad", "project": "", "error": ""}`. Lock: `_spare/.lock`. A spare is left when its state is `ok`.
- Permissions: `newproject.PERMS` = `2252109051432000` (the eight); a spare is invited with `2252109051440192` (the eight plus Manage Messages).

**The ops search** is `zsh tools/tests/test_no_ops_mode.zsh` (created by Task 26 with this body; before it exists, run the body by hand). It must print a file count above 700 and `ALL PASS`:

```zsh
#!/usr/bin/env zsh
# tier: fast
# No file names the removed ops bot (spec 2026-12-31-s4-d3-ops-removal). A line that has to ends with the comment "old ops folder".
cd "${0:A:h}/../.." || exit 1
RE='discord/_ops|["'"'"'`<]_ops\b|_ops[/>]|--ops\b|ops-channels|ops_dir|ops-state|discord_ops|discord_digest|TC_DISCORD_DIGEST_AT|[cC]ommand.center|#approvals|\b[oO]ps (bot|mode|bridge|channel)|discord-ops|ab:ops|paused_by_ops|opsAllow|isOps'
files=(${(f)"$(git ls-files board bin tools engine claude config docs README.md CLAUDE.md .github | grep -vE '^docs/superpowers/|/fixtures/|^tools/ops_archive\.py$|^tools/tests/test_(ops_archive\.py|no_ops_mode\.zsh)$')"})
print -r -- "searched ${#files} files"
(( ${#files} > 700 )) || { print -r -- "FAIL too few files"; exit 1 }
hits="$(grep -nE "$RE" "${files[@]}" | grep -v 'old ops folder')"
[[ -z "$hits" ]] && { print -r -- "ALL PASS"; exit 0 }
print -r -- "$hits"; print -r -- "FAIL"; exit 1
```

**User decisions (already made):**
- 2026-12-31, on bots: "I never want to create bots by hand", and "If I am remote not being at the mac cant stop me. claude or my phone must be viable solutions".
- 2026-12-31: approach 1 was picked (the `agent-board` bot runs `/new-project`), and the spec was approved.
- The rest of the spec's choices are listed there under "Calls made by the lead" and stand.

## Review Focus

- A project name Discord refuses as a bot name (over 32 characters, or holding a reserved word): the setup goes on with a nickname cut to 32 characters, and the card says the bot is still `spare-N` (Task 16, `test_refused_rename_sets_a_nickname_cut_to_32`).
- `/approvals` when the desk is off or the question table cannot be read: it says so, and never "No open decisions." (Task 4, `test_unreadable_table_is_not_an_empty_list`; Task 12, `approvals: desk off and unreadable`).
- A record left from the ops time (a dialog, an `/ideas` request) that closes after the archive step: it is dropped, and the old folder does not come back (Task 6, `test_an_old_request_is_closed_without_a_post`; Task 8, `test_a_record_of_another_folder_is_dropped_without_an_edit`).
- `/new-project` or a pasted token sent while the `agent-board` session is closed: it is handled at the next tick (Task 22, `test_new_project_is_served_without_a_session`).
- Two setups at once, or a setup that dies between claiming a spare and saving its token: no spare goes to two projects, and Retry takes the same spare (Task 15, `test_two_claims_get_two_spares`; Task 16, `test_retry_after_a_crash_takes_the_claimed_spare`).

## Where the code differs from the spec

1. **The board restarts itself.** `board/server.py` `reexec_if_changed()` reloads as soon as the main checkout moves, so "merge, then restart" leaves no gap to copy data in. Task 28 runs the copy half of the archive script from this worktree before the pull, and again after it.
2. **`--ops` is gone from `tmux-ctl` once `main` has the change**, so the archive script stops the old ops bridge itself, by its checked PID.
3. **An existing channel may need Manage Roles.** Discord documents channel permission edits as needing Manage Roles, while a private channel can be created with its permissions in one call. Task 13 measures both. Task 14 needs Manage Roles for neither: when the new bot already sees the existing channel, no permission is edited; when it does not and Discord refuses, the card says to give the bot access in Discord and press Retry.
4. **The two real calls come before the live phase.** The spec wants them before the code that rests on them. Task 13 makes them early, as a user gate of its own; it blocks only Tasks 14 and 16.
5. **Sign-in timeouts are answered in the wrong place today.** The sweep writes "timed out" to the ops outbox, also for a sign-in started on a project bot, whose bridge holds the interaction. Task 5 writes it to that project's outbox.
6. **A closed gate can look open.** The gate records of `discord_dialogs` stay `open` when the task is completed elsewhere. Task 4 lists gates from the lead's task list, not from those records.
7. **`board/metrics.py` and the `remote-discord` skill** are on the improve loop's protected list. That list limits the nightly loop, not an approved plan; Tasks 1 and 26 edit them.
8. **The usage report** keeps today's fallback of one report per project when the `agent-board` project has no channel. The spec does not name this case.


## Tasks

### Task 1: Usage report goes to the agent-board channel

**Goal:** The weekly usage report is one post set over all projects in the `agent-board` project's channel.

**Files:**
- Modify: `board/metrics.py` (`_destinations`)
- Modify: `board/tc_env.py` (`HOST_PROJECT`)
- Create: `board/tests/test_weekly_destinations.py`

**Acceptance Criteria:**
- [ ] with a channel in `agent-board`'s `bridge.json`, `_destinations` returns one row for that project's folder, over all projects
- [ ] an old ops folder on disk changes nothing
- [ ] without that channel, each project with a channel gets its own row, as today

**Verify:** `python3 -m unittest board.tests.test_weekly_destinations`

**Steps:**

- [ ] **Step 1: Apply the patch.** The author ran the tests with it (3 pass) and without the `metrics.py` change (2 fail).
- [ ] **Step 2: Run Verify**, expect `OK`.
- [ ] **Step 3: Commit** `git commit -m "feat(metrics): post the weekly usage report in the agent-board channel"`.

**Patch:**

```diff
diff --git a/board/metrics.py b/board/metrics.py
index d8e00966..2964d728 100644
--- a/board/metrics.py
+++ b/board/metrics.py
@@ -2760,11 +2760,11 @@ def _analytics_off():
 
 
 def _destinations(repo):
-    """[(dir, idea project, projects or None, stats out or None, multi_project)]: the ops dir when the ops bot is
-    configured, else each project with a Discord home channel."""
-    import discord_feed, discord_ops, metrics_analyze
-    if discord_ops.configured():
-        return [(tc_env.ops_dir(), Path(main_root(repo)).name, None, None, True)]
+    """[(dir, idea project, projects or None, stats out or None, multi_project)]: one report over all projects in the
+    agent-board project's channel; without that channel, one report per project with a Discord home channel."""
+    import discord_feed, metrics_analyze
+    if discord_feed.channel_of(tc_env.HOST_PROJECT):
+        return [(tc_env.discord_dir(tc_env.HOST_PROJECT), Path(main_root(repo)).name, None, None, True)]
     try:
         paths = metrics_analyze.overview_projects()
     except Exception:
diff --git a/board/tc_env.py b/board/tc_env.py
index 295a07d0..9625b30e 100644
--- a/board/tc_env.py
+++ b/board/tc_env.py
@@ -63,6 +63,9 @@ def discord_dir(project):
     return agent_base() / "discord" / project
 
 
+HOST_PROJECT = "agent-board"   # its bot runs /new-project and gets the usage report; SOURCE_PROJECT in tools/discord-bridge/lib/commands.js
+
+
 def ops_dir():
     """The ops bot's state dir; same path as _dc_ops_dir in tools/lib/discord.zsh. `_ops` is never a valid project name."""
     return agent_base() / "discord" / "_ops"
diff --git a/board/tests/test_weekly_destinations.py b/board/tests/test_weekly_destinations.py
new file mode 100644
index 00000000..f1cb5d1c
--- /dev/null
+++ b/board/tests/test_weekly_destinations.py
@@ -0,0 +1,50 @@
+# tier: fast
+"""metrics._destinations: where the weekly usage report goes. Run: python3 -m unittest board.tests.test_weekly_destinations"""
+import json
+import os
+import sys
+import tempfile
+import unittest
+from pathlib import Path
+from unittest import mock
+
+sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
+import metrics  # noqa: E402
+import metrics_analyze  # noqa: E402
+
+
+class Destinations(unittest.TestCase):
+    def setUp(self):
+        tmp = tempfile.TemporaryDirectory()
+        self.addCleanup(tmp.cleanup)
+        self.base = Path(tmp.name)
+        for p in (mock.patch.dict(os.environ, {"TC_STATE": tmp.name}),
+                  mock.patch.object(metrics, "main_root", lambda repo: "/r/agent-board"),
+                  mock.patch.object(metrics_analyze, "overview_projects", lambda: ["/r/agent-board", "/r/alpha", "/r/beta"])):
+            p.start()
+            self.addCleanup(p.stop)
+
+    def bridge(self, name, **keys):
+        d = self.base / "discord" / name
+        d.mkdir(parents=True)
+        (d / "bridge.json").write_text(json.dumps(keys))
+
+    def test_one_report_over_all_projects_in_the_agent_board_channel(self):   # mutation: drop the HOST_PROJECT branch -> two rows
+        self.bridge("agent-board", channel="1")
+        self.bridge("alpha", channel="2")
+        self.assertEqual(metrics._destinations("/r/agent-board"),
+                         [(self.base / "discord" / "agent-board", "agent-board", None, None, True)])
+
+    def test_an_ops_folder_changes_nothing(self):   # mutation: put the ops branch back -> the row names _ops
+        self.bridge("_ops", command_center="8", approvals="9")   # old ops folder
+        self.bridge("agent-board", channel="1")
+        self.assertEqual([r[0].name for r in metrics._destinations("/r/agent-board")], ["agent-board"])
+
+    def test_without_that_channel_each_project_with_one_gets_its_own(self):
+        self.bridge("alpha", channel="2")
+        self.assertEqual([(r[0].name, r[1], r[2], r[4]) for r in metrics._destinations("/r/agent-board")],
+                         [("alpha", "alpha", ["/r/alpha"], False)])
+
+
+if __name__ == "__main__":
+    unittest.main()
```

```json:metadata
{"files": ["board/metrics.py", "board/tc_env.py", "board/tests/test_weekly_destinations.py"], "verifyCommand": "python3 -m unittest board.tests.test_weekly_destinations", "acceptanceCriteria": ["with a channel in `agent-board`'s `bridge.json`, `_destinations` returns one row for that project's folder, over all projects", "an old ops folder on disk changes nothing", "without that channel, each project with a channel gets its own row, as today"], "modelTier": "mechanical"}
```

### Task 2: Pin what the project bot commands answer today

**Goal:** One test file states, with literal texts, what every kept command of a project bot answers and which event it writes, before anything moves.

**Files:**
- Create: `tools/discord-bridge/test/own_commands.test.js`

**Acceptance Criteria:**
- [ ] cases for `/status`, `/queue`, `/tasks`, `/lead status`, `/lead restart` and `/lead handoff` (preview, then Confirm), `/pause`, `/resume`, `/idea` and `/new-spec` (form, then submit), `/ideas`, `/gauth` (command, then the code form), each sent in the project's home channel without a `project` option
- [ ] each case asserts the full reply text (or form fields) and the full event object as literals, not values computed by the code under test
- [ ] a user outside the allowlist gets `Not authorized.` and one `rejected` event for every one of them
- [ ] the fixture writes the same `views.json` to the old ops folder and to `_shared/`, so the file passes unchanged before and after Task 12; `/approvals` is left to Task 12, because its answer changes
- [ ] the file passes on the unchanged bridge

**Verify:** `node --test tools/discord-bridge/test/own_commands.test.js`

**Steps:**

- [ ] **Step 1: Write the file** with the helpers of `commands.test.js` (`setup`, the fake interaction). Difference: one project folder `alpha`, never an ops-mode bridge. The line that writes the old folder ends with `// old ops folder`.
- [ ] **Step 2: Run Verify** on the unchanged code, expect all pass. Then change one literal and see that case fail, and put it back.
- [ ] **Step 3: Commit** `test(discord): pin the project bot commands before the ops side goes`.

```json:metadata
{"files": ["tools/discord-bridge/test/own_commands.test.js"], "verifyCommand": "node --test tools/discord-bridge/test/own_commands.test.js", "acceptanceCriteria": ["cases for `/status`, `/queue`, `/tasks`, `/lead status`, `/lead restart` and `/lead handoff` (preview, then Confirm), `/pause`, `/resume`, `/idea` and `/new-spec` (form, then submit), `/ideas`, `/gauth` (command, then the code form), each sent in the project's home channel without a `project` option", "each case asserts the full reply text (or form fields) and the full event object as literals, not values computed by the code under test", "a user outside the allowlist gets `Not authorized.` and one `rejected` event for every one of them", "the fixture writes the same `views.json` to the old ops folder and to `_shared/`, so the file passes unchanged before and after Task 12; `/approvals` is left to Task 12, because its answer changes", "the file passes on the unchanged bridge"], "modelTier": "standard"}
```

### Task 3: Shared views, written without an ops bot

**Goal:** `board/discord_views.py` writes `_shared/views.json` for every project with a channel, whether or not an ops bot exists.

**Files:**
- Create: `board/discord_views.py`
- Modify: `board/tc_env.py` (`shared_dir`)
- Create: `board/tests/test_discord_views.py`
- Modify: `board/tests/test_tc_env.py`

**Acceptance Criteria:**
- [ ] `write(records, tasks_by_project, now, lead_info=None, holder_panes=None, handoffs=None) -> bool` writes the `views.json` of Global Constraints (`approvals` is `{}` until Task 4); `known(project) -> bool` is true for a name in its `projects` or with a folder under `discord/`
- [ ] for the same inputs, the `status`, `queue`, `tasks` and `leads` entry of a project equals what `discord_ops.tick` writes today: a test runs both on one fixture and compares
- [ ] only projects with a home channel are in the file; a record without one is skipped
- [ ] the write is atomic and under a non-blocking lock in `_shared/`: a second writer returns False and leaves the file whole
- [ ] one bad record, a failing holder lookup or a missing tap file loses only that part, never the file
- [ ] `shared_dir()` follows `TC_STATE`; the folder is created mode 700

**Verify:** `python3 -m unittest board.tests.test_discord_views board.tests.test_tc_env`

**Steps:**

- [ ] **Step 1: Write the failing tests**, among them `test_same_text_as_the_ops_tick`, `test_no_ops_folder_is_needed_or_made`, `test_a_project_without_a_channel_is_left_out`, `test_a_held_lock_writes_nothing`.
- [ ] **Step 2: Copy into the new module** `queue_text`, `tasks_text`, `lead_view`, `_project_line`, `_pct`, `_link` and the parts of `tick` that fill `status`, `queue`, `tasks` and `leads`. Differences from `discord_ops`: no card, no presence, no mirror, no `specs`, no `evidence`, no `_all`, no `configured()` check, no ops state file. `discord_ops.py` stays as it is until Task 23.
- [ ] **Step 3: Run Verify**, then commit `feat(board): shared views for the project bots`.

```json:metadata
{"files": ["board/discord_views.py", "board/tc_env.py", "board/tests/test_discord_views.py", "board/tests/test_tc_env.py"], "verifyCommand": "python3 -m unittest board.tests.test_discord_views board.tests.test_tc_env", "acceptanceCriteria": ["`write(records, tasks_by_project, now, lead_info=None, holder_panes=None, handoffs=None) -> bool` writes the `views.json` of Global Constraints (`approvals` is `{}` until Task 4); `known(project) -> bool` is true for a name in its `projects` or with a folder under `discord/`", "for the same inputs, the `status`, `queue`, `tasks` and `leads` entry of a project equals what `discord_ops.tick` writes today: a test runs both on one fixture and compares", "only projects with a home channel are in the file; a record without one is skipped", "the write is atomic and under a non-blocking lock in `_shared/`: a second writer returns False and leaves the file whole", "one bad record, a failing holder lookup or a missing tap file loses only that part, never the file", "`shared_dir()` follows `TC_STATE`; the folder is created mode 700"], "modelTier": "standard"}
```

### Task 4: Open items of one project for /approvals

**Goal:** `views.json` holds, per project, the open question rows plus the waiting user gates and dialogs that are not rows.

**Files:**
- Modify: `board/discord_views.py`
- Modify: `board/tests/test_discord_views.py`

**Acceptance Criteria:**
- [ ] `open_items(project, tasks) -> {"desk", "read", "items"}`; `desk` is `tc_env.desk_on(project)`
- [ ] rows: the project's engine database, opened read-only (`mode=ro`, 1 s timeout, as in `engine_pause.py`), `answered_at IS NULL AND withdrawn_at IS NULL ORDER BY asked_at, id`; the title is `<subject>: <first line of the question>` cut to 100 characters
- [ ] dialogs: records of `discord_dialogs.state_path()` for this project that have no `qid`; one with a `qid` is already a row and is not listed twice
- [ ] gates: pending, unblocked user gates of the lead's task list (`discord_dialogs._is_gate`), except those whose record says `done`; a gate completed elsewhere is not listed although its record is still `open`
- [ ] a waiting question, gate and dialog of another project never appear
- [ ] no database file means no rows and `read: true`; a locked, damaged or older database without the table gives `read: false`, and gates and dialogs are still listed
- [ ] reading changes nothing: the mtimes of the database and its `-wal` are the same before and after

**Verify:** `python3 -m unittest board.tests.test_discord_views`

**Steps:**

- [ ] **Step 1: Write the failing tests**: `test_row_gate_and_dialog_of_this_project_only`, `test_a_dialog_with_a_question_is_listed_once`, `test_a_gate_completed_elsewhere_is_gone`, `test_unreadable_table_is_not_an_empty_list`, `test_desk_off_is_marked`. Build the database with the engine's own schema, as `test_engine_pause.py` does.
- [ ] **Step 2: Implement `open_items`** and call it from `write` for each project; a failure in one project gives `{"desk": …, "read": false, "items": []}`.
- [ ] **Step 3: Run Verify**, then commit `feat(board): open questions, gates and dialogs per project in the views`.

```json:metadata
{"files": ["board/discord_views.py", "board/tests/test_discord_views.py"], "verifyCommand": "python3 -m unittest board.tests.test_discord_views", "acceptanceCriteria": ["`open_items(project, tasks) -> {\"desk\", \"read\", \"items\"}`; `desk` is `tc_env.desk_on(project)`", "rows: the project's engine database, opened read-only (`mode=ro`, 1 s timeout, as in `engine_pause.py`), `answered_at IS NULL AND withdrawn_at IS NULL ORDER BY asked_at, id`; the title is `<subject>: <first line of the question>` cut to 100 characters", "dialogs: records of `discord_dialogs.state_path()` for this project that have no `qid`; one with a `qid` is already a row and is not listed twice", "gates: pending, unblocked user gates of the lead's task list (`discord_dialogs._is_gate`), except those whose record says `done`; a gate completed elsewhere is not listed although its record is still `open`", "a waiting question, gate and dialog of another project never appear", "no database file means no rows and `read: true`; a locked, damaged or older database without the table gives `read: false`, and gates and dialogs are still listed", "reading changes nothing: the mtimes of the database and its `-wal` are the same before and after"], "modelTier": "standard"}
```

### Task 5: Command handlers in their own module

**Goal:** `board/discord_commands.py` handles a project bot's slash, form, read and rejected events for its own project, without the ops side.

**Files:**
- Create: `board/discord_commands.py`
- Modify: `board/discord_controls.py`
- Create: `board/tests/test_discord_commands.py`
- Modify: `board/tests/test_discord_controls.py`
- Modify: `board/tests/test_discord_ops.py`

**Acceptance Criteria:**
- [ ] `handle_event(project, d, ev, add_line, allow, run=None, spawn=None) -> str` and `gauth_sweep(now) -> None`; `discord_controls.consume_events` calls `handle_event`, and `_ops` and `_cross_denied` are gone from it
- [ ] lead restart and handoff, Google sign-in, idea, new spec, pause, resume, ideas, read and rejected give the same audit result, reply and lead line as today for the bot's own project: the handler tests of `test_discord_ops.py` (`LeadGauth`, `ControlsHooks`, the slash and modal tests of `Events`) are ported with their assertions unchanged
- [ ] an event that names another project is refused: nothing runs, no line is sent, the audit result is `refused: other project`
- [ ] the audit line of every action is in the project's own `audit.jsonl`
- [ ] pending sign-ins live in `_shared/gauth-pending.json` (mode 600); a sign-in that times out is answered in the outbox of the project it belongs to, and audited there
- [ ] delivery: the same sign-in code event twice sends the code once; a code after the window is answered `timed out`; two workers writing the pending file at once lose neither record
- [ ] a sign-in code never appears in an audit line, reply, log line or raised error (port `test_code_never_in_audit_logs_posts_or_reraised_errors`)

**Verify:** `python3 -m unittest board.tests.test_discord_commands board.tests.test_discord_controls board.tests.test_discord_ops`

**Steps:**

- [ ] **Step 1: Port the tests** to `test_discord_commands.py` and add `test_another_project_is_refused` (mutation: drop the check, and the pause line reaches `beta`) and `test_timeout_is_answered_on_the_projects_own_bot`.
- [ ] **Step 2: Move the handlers.** Differences from `discord_ops`: the pending file's folder; `lead handoff` reads the doc from `_shared/views.json`; `known` is `discord_views.known`; no `st`, no `paused_by_ops` (only Resume all read it); no queue cards.
- [ ] **Step 3: Run Verify**, then commit `refactor(board): project bot commands no longer go through the ops module`.

```json:metadata
{"files": ["board/discord_commands.py", "board/discord_controls.py", "board/tests/test_discord_commands.py", "board/tests/test_discord_controls.py", "board/tests/test_discord_ops.py"], "verifyCommand": "python3 -m unittest board.tests.test_discord_commands board.tests.test_discord_controls board.tests.test_discord_ops", "acceptanceCriteria": ["`handle_event(project, d, ev, add_line, allow, run=None, spawn=None) -> str` and `gauth_sweep(now) -> None`; `discord_controls.consume_events` calls `handle_event`, and `_ops` and `_cross_denied` are gone from it", "lead restart and handoff, Google sign-in, idea, new spec, pause, resume, ideas, read and rejected give the same audit result, reply and lead line as today for the bot's own project: the handler tests of `test_discord_ops.py` (`LeadGauth`, `ControlsHooks`, the slash and modal tests of `Events`) are ported with their assertions unchanged", "an event that names another project is refused: nothing runs, no line is sent, the audit result is `refused: other project`", "the audit line of every action is in the project's own `audit.jsonl`", "pending sign-ins live in `_shared/gauth-pending.json` (mode 600); a sign-in that times out is answered in the outbox of the project it belongs to, and audited there", "delivery: the same sign-in code event twice sends the code once; a code after the window is answered `timed out`; two workers writing the pending file at once lose neither record", "a sign-in code never appears in an audit line, reply, log line or raised error (port `test_code_never_in_audit_logs_posts_or_reraised_errors`)"], "modelTier": "standard"}
```

### Task 6: /ideas state in the shared folder

**Goal:** `/ideas` requests and posts live in `_shared/ideas/` and belong to one project bot.

**Files:**
- Modify: `board/discord_ideas.py`
- Create: `board/tests/test_discord_ideas_shared.py`
- Modify: `board/tests/test_discord_ops.py`

**Acceptance Criteria:**
- [ ] request, post, button click and time-out work from a project bot with no ops folder on disk
- [ ] a bridge value is valid only when it names a project with a folder; there is no default bridge
- [ ] an old open request or post whose bridge is the ops bot is closed or answered `unknown`, with no post, and the old folder is not created
- [ ] delivery: a second tap on a used button does nothing and says `unknown`

**Verify:** `python3 -m unittest board.tests.test_discord_ideas_shared board.tests.test_discord_ops`

**Steps:**

- [ ] **Step 1: Write the failing tests**, among them `test_a_full_round_without_an_ops_folder` and `test_an_old_request_is_closed_without_a_post` (mutation: keep the old `_box` default, and the folder appears).
- [ ] **Step 2: Implement**: `_locked` on `shared_dir() / "ideas"`; `_box(bridge)` returns `tc_env.discord_dir(bridge)`; `_known_project` uses `discord_views.known`.
- [ ] **Step 3: Run Verify**, then commit `refactor(board): keep the /ideas state in the shared folder`.

```json:metadata
{"files": ["board/discord_ideas.py", "board/tests/test_discord_ideas_shared.py", "board/tests/test_discord_ops.py"], "verifyCommand": "python3 -m unittest board.tests.test_discord_ideas_shared board.tests.test_discord_ops", "acceptanceCriteria": ["request, post, button click and time-out work from a project bot with no ops folder on disk", "a bridge value is valid only when it names a project with a folder; there is no default bridge", "an old open request or post whose bridge is the ops bot is closed or answered `unknown`, with no post, and the old folder is not created", "delivery: a second tap on a used button does nothing and says `unknown`"], "modelTier": "standard"}
```

### Task 7: Merge evidence in the shared folder

**Goal:** A merge request stores in `_shared/evidence/` only what the merge check and the question need.

**Files:**
- Modify: `board/discord_merge.py`
- Modify: `board/tests/test_discord_merge.py`
- Modify: `board/tests/test_discord_ops.py`

**Acceptance Criteria:**
- [ ] the stored file has exactly `project, task, spec, branch, target, repo, tests, verdict, findings, ts, sha, text`; no diff is computed or stored, and no file list is stored
- [ ] desk on: the question, its evidence text, the tip re-check on `merge`, `keep`, the withdraw of a moved tip and the fresh request behave as the existing tests say
- [ ] desk off: the feed event is posted in the project's channel as today, nothing is stored, and its text ends with the line `answer at the terminal`
- [ ] `tmux-ctl discord merge-request` prints `merge-request: posted <spec>` with no mention of an ops bot

**Verify:** `python3 -m unittest board.tests.test_discord_merge board.tests.test_discord_ops`

**Steps:**

- [ ] **Step 1: Change the tests** for the stored keys and the printed line, delete `test_long_diff_cut_with_note_short_diff_whole` and the tests that go through `discord_ops`, and add `test_desk_off_stores_nothing`. See them fail.
- [ ] **Step 2: Implement.** `request` no longer returns `ops`; `_ops_configured`, `DIFF_MAX`, `DIFF_NOTE` and the diff loop of `evidence` go.
- [ ] **Step 3: Run Verify**, then commit `refactor(board): merge evidence without diffs, in the shared folder`.

```json:metadata
{"files": ["board/discord_merge.py", "board/tests/test_discord_merge.py", "board/tests/test_discord_ops.py"], "verifyCommand": "python3 -m unittest board.tests.test_discord_merge board.tests.test_discord_ops", "acceptanceCriteria": ["the stored file has exactly `project, task, spec, branch, target, repo, tests, verdict, findings, ts, sha, text`; no diff is computed or stored, and no file list is stored", "desk on: the question, its evidence text, the tip re-check on `merge`, `keep`, the withdraw of a moved tip and the fresh request behave as the existing tests say", "desk off: the feed event is posted in the project's channel as today, nothing is stored, and its text ends with the line `answer at the terminal`", "`tmux-ctl discord merge-request` prints `merge-request: posted <spec>` with no mention of an ops bot"], "modelTier": "standard"}
```

### Task 8: Dialogs only in the project's own channel

**Goal:** Dialogs and user gates of a session without a channel are not posted anywhere, and old records that point elsewhere end quietly.

**Files:**
- Modify: `board/discord_dialogs.py`
- Modify: `board/tests/test_discord_dialogs.py`
- Modify: `board/tests/test_discord_gates.py`

**Acceptance Criteria:**
- [ ] `target_dir(project)` is the project's folder when it has a channel, else None, whatever else is on disk
- [ ] a dialog or gate of a project without a channel writes no op and no record; when the project gets a channel later, the next scan posts it
- [ ] a stored dialog or gate record whose `dir` is not its project's own folder is dropped at the next scan, with no edit written and no folder created
- [ ] dialogs and gates of a project with a channel behave as the existing tests say

**Verify:** `python3 -m unittest board.tests.test_discord_dialogs board.tests.test_discord_gates`

**Steps:**

- [ ] **Step 1: Change the tests**: the ones that expect an ops post now expect nothing; add `test_a_record_of_another_folder_is_dropped_without_an_edit` for a dialog and for a gate (mutation: remove the drop, and the folder appears).
- [ ] **Step 2: Implement**; the `import discord_ops` in `target_dir` goes.
- [ ] **Step 3: Run Verify**, then commit `refactor(board): dialogs post only in the project's own channel`.

```json:metadata
{"files": ["board/discord_dialogs.py", "board/tests/test_discord_dialogs.py", "board/tests/test_discord_gates.py"], "verifyCommand": "python3 -m unittest board.tests.test_discord_dialogs board.tests.test_discord_gates", "acceptanceCriteria": ["`target_dir(project)` is the project's folder when it has a channel, else None, whatever else is on disk", "a dialog or gate of a project without a channel writes no op and no record; when the project gets a channel later, the next scan posts it", "a stored dialog or gate record whose `dir` is not its project's own folder is dropped at the next scan, with no edit written and no folder created", "dialogs and gates of a project with a channel behave as the existing tests say"], "modelTier": "standard"}
```

### Task 9: /new-project events on the agent-board bot (board)

**Goal:** The board takes `/new-project`'s form, token, buttons and bridge answers from the `agent-board` bot's events, and only from there.

**Files:**
- Modify: `board/newproject.py`
- Modify: `board/discord_controls.py`
- Modify: `board/discord_commands.py`
- Modify: `board/tests/test_newproject.py`
- Modify: `board/tests/test_newproject_ops.py`

**Acceptance Criteria:**
- [ ] the server id comes from `agent-board`'s `bridge-state.json` (`guild_id`), the accepted channel from its `bridge.json` (`channel`); cards and replies go to its outbox; token files are read from `_shared/np-token/`
- [ ] `new-project` slash and form, `np_token`, `np_result` and `ab:np:` clicks work when they arrive in that bot's events folder; the same events in another project's folder do nothing and are audited `refused: other project`, and a token file named there is deleted
- [ ] outside the home channel the answer is `Use /new-project in #agent-board.`; before the bot has connected it is `The agent-board bot has not connected yet; try again in a minute.`
- [ ] the seven steps, Retry, resume, the corrections, the 15-minute stale rule and the 10-minute token file sweep behave as the existing tests say
- [ ] delivery: a repeated or late `np_result` changes nothing; a token event for a setup that is not waiting deletes the file unread
- [ ] the leak tests pass with every file under the temp state folder searched for the token

**Verify:** `python3 -m unittest board.tests.test_newproject board.tests.test_newproject_ops board.tests.test_discord_controls board.tests.test_discord_commands`

**Steps:**

- [ ] **Step 1: Move the tests' folder** from the ops folder to `agent-board`, and make `through_consume` go through `discord_controls.consume_events`. Add `test_the_same_events_on_another_bot_do_nothing`. See them fail.
- [ ] **Step 2: Implement**: `_command_center()` becomes `_home_channel()`; `token_dir()` is `shared_dir() / "np-token"`; every "ops bot" text says "the agent-board bot"; the dispatch of `discord_ops.consume` and `_click` for these events moves to `discord_controls` (allowlist checked first, except `np_result`, which has no user).
- [ ] **Step 3: Run Verify**, then commit `feat(board): /new-project runs on the agent-board bot`.

```json:metadata
{"files": ["board/newproject.py", "board/discord_controls.py", "board/discord_commands.py", "board/tests/test_newproject.py", "board/tests/test_newproject_ops.py"], "verifyCommand": "python3 -m unittest board.tests.test_newproject board.tests.test_newproject_ops board.tests.test_discord_controls board.tests.test_discord_commands", "acceptanceCriteria": ["the server id comes from `agent-board`'s `bridge-state.json` (`guild_id`), the accepted channel from its `bridge.json` (`channel`); cards and replies go to its outbox; token files are read from `_shared/np-token/`", "`new-project` slash and form, `np_token`, `np_result` and `ab:np:` clicks work when they arrive in that bot's events folder; the same events in another project's folder do nothing and are audited `refused: other project`, and a token file named there is deleted", "outside the home channel the answer is `Use /new-project in #agent-board.`; before the bot has connected it is `The agent-board bot has not connected yet; try again in a minute.`", "the seven steps, Retry, resume, the corrections, the 15-minute stale rule and the 10-minute token file sweep behave as the existing tests say", "delivery: a repeated or late `np_result` changes nothing; a token event for a setup that is not waiting deletes the file unread", "the leak tests pass with every file under the temp state folder searched for the token"], "modelTier": "standard"}
```

### Task 10: /new-project on the agent-board bridge

**Goal:** The `agent-board` project's bridge registers `/new-project`, takes its forms in the home channel, and does the two channel operations; no other bridge does.

**Files:**
- Modify: `tools/discord-bridge/lib/commands.js`
- Modify: `tools/discord-bridge/bridge.js`
- Modify: `tools/discord-bridge/test/newproject.test.js`
- Modify: `tools/discord-bridge/test/commands.test.js`

**Acceptance Criteria:**
- [ ] `/new-project` is in the registered commands of the bridge whose folder is `agent-board` and of no other
- [ ] the command, both forms and the Paste token button work there for an allowlisted user in the home channel; in another channel the answer is `Use /new-project in #agent-board.`; on another bridge it is `Not available here.` and no event or file is written
- [ ] the token goes to `<state>/discord/_shared/np-token/` (folder mode 700, file mode 600, created exclusively); the event carries only the file's name
- [ ] `create_channel` and `channel_overwrite` ops on another bridge fail and call nothing
- [ ] a token in a rejected or failed form is in no log line and no event

**Verify:** `node --test tools/discord-bridge/test/newproject.test.js tools/discord-bridge/test/commands.test.js`

**Steps:**

- [ ] **Step 1: Change `newproject.test.js`** to a project bridge in a folder named `agent-board`; add the other-bridge cases. See them fail.
- [ ] **Step 2: Implement** with one check, `isHost = path.basename(dir) === SOURCE_PROJECT`, in place of `ops` for these paths. The rest of ops mode stays until Task 11.
- [ ] **Step 3: Run Verify**, then commit `feat(discord): /new-project on the agent-board bot`.

```json:metadata
{"files": ["tools/discord-bridge/lib/commands.js", "tools/discord-bridge/bridge.js", "tools/discord-bridge/test/newproject.test.js", "tools/discord-bridge/test/commands.test.js"], "verifyCommand": "node --test tools/discord-bridge/test/newproject.test.js tools/discord-bridge/test/commands.test.js", "acceptanceCriteria": ["`/new-project` is in the registered commands of the bridge whose folder is `agent-board` and of no other", "the command, both forms and the Paste token button work there for an allowlisted user in the home channel; in another channel the answer is `Use /new-project in #agent-board.`; on another bridge it is `Not available here.` and no event or file is written", "the token goes to `<state>/discord/_shared/np-token/` (folder mode 700, file mode 600, created exclusively); the event carries only the file's name", "`create_channel` and `channel_overwrite` ops on another bridge fail and call nothing", "a token in a rejected or failed form is in no log line and no event"], "modelTier": "standard"}
```

### Task 11: Remove the bridge's ops mode

**Goal:** The bridge has one mode, a project's.

**Files:**
- Modify: `tools/discord-bridge/bridge.js`
- Modify: `tools/discord-bridge/lib/commands.js`
- Modify: `tools/discord-bridge/README.md`
- Delete: `tools/discord-bridge/test/ops.test.js`
- Modify: `tools/discord-bridge/test/bridge.test.js`
- Modify: `tools/discord-bridge/test/board.test.js`
- Modify: `tools/discord-bridge/test/commands.test.js`
- Modify: `tools/discord-bridge/test/outbox.test.js`
- Modify: `tools/discord-bridge/test/sources.test.js`
- Modify: `tools/discord-bridge/test/watch.test.js`

**Acceptance Criteria:**
- [ ] gone: the `ops` parameter and every branch on it, `--ops`, the `ab:ops:` buttons, the `approval` op, the ops card (`createCard`, `doCard`, `opCard`, `CARD_ROW`), `filesPage`, the Inbox, `opsAllow`, `commandCenter`
- [ ] `dropOldCard` stays: a project channel that still shows a card from before S4 d2 loses it
- [ ] an old `approval` or `card` op left in an outbox is dropped with one log line and does not block the ops after it
- [ ] `node bridge.js <folder>` exits 2 with `not a project folder` when the folder's name starts with `_`
- [ ] every test that ran a project bridge passes; a test that ran an ops bridge to pin shared behaviour (spill, sent log, ireply fallback) now runs on a project bridge
- [ ] the task's report lists every deleted test with one reason each

**Verify:** `node --test tools/discord-bridge/test/*.test.js`

**Steps:**

- [ ] **Step 1: Convert the shared-behaviour tests** to a project bridge and see them pass on the old code. Add the test for the folder name and for the dropped old ops, and see them fail.
- [ ] **Step 2: Remove ops mode**, then update the README's ops paragraphs.
- [ ] **Step 3: Run Verify**, then commit `refactor(discord): remove the bridge's ops mode`.

```json:metadata
{"files": ["tools/discord-bridge/bridge.js", "tools/discord-bridge/lib/commands.js", "tools/discord-bridge/README.md", "tools/discord-bridge/test/ops.test.js", "tools/discord-bridge/test/bridge.test.js", "tools/discord-bridge/test/board.test.js", "tools/discord-bridge/test/commands.test.js", "tools/discord-bridge/test/outbox.test.js", "tools/discord-bridge/test/sources.test.js", "tools/discord-bridge/test/watch.test.js"], "verifyCommand": "node --test tools/discord-bridge/test/*.test.js", "acceptanceCriteria": ["gone: the `ops` parameter and every branch on it, `--ops`, the `ab:ops:` buttons, the `approval` op, the ops card (`createCard`, `doCard`, `opCard`, `CARD_ROW`), `filesPage`, the Inbox, `opsAllow`, `commandCenter`", "`dropOldCard` stays: a project channel that still shows a card from before S4 d2 loses it", "an old `approval` or `card` op left in an outbox is dropped with one log line and does not block the ops after it", "`node bridge.js <folder>` exits 2 with `not a project folder` when the folder's name starts with `_`", "every test that ran a project bridge passes; a test that ran an ops bridge to pin shared behaviour (spill, sent log, ireply fallback) now runs on a project bridge", "the task's report lists every deleted test with one reason each"], "modelTier": "standard"}
```

### Task 12: Commands act on the bot's own project only

**Goal:** Every command of a project bot acts on its own project, reads `_shared/views.json`, and `/approvals` lists that project's open items.

**Files:**
- Modify: `tools/discord-bridge/lib/commands.js`
- Modify: `tools/discord-bridge/bridge.js`
- Modify: `tools/discord-bridge/test/commands.test.js`
- Modify: `tools/discord-bridge/test/own_commands.test.js`

**Acceptance Criteria:**
- [ ] no command is registered with a `project` option; an old client that still sends one gets `This bot covers only <own>.` when it names another project, with a `rejected` event, and a normal answer when it names its own
- [ ] outside the home channel a command acts on the own project too; the `Pick a project` answers and menus are gone
- [ ] `own_commands.test.js` passes with its literals unchanged and only the old-folder line of its fixture removed
- [ ] `/approvals`: the items of the own project; `No open decisions.` only when `desk` and `read` are true and the list is empty
- [ ] `/approvals` with the desk off starts with `The desk is off: open decisions are in this channel's messages.`; with `read: false` it starts with `The question table could not be read; open the board.`; waiting gates and dialogs follow in both
- [ ] no `views.json`: `Board data not available yet.`

**Verify:** `node --test tools/discord-bridge/test/commands.test.js tools/discord-bridge/test/own_commands.test.js`

**Steps:**

- [ ] **Step 1: Write the failing tests**: `approvals: desk off and unreadable`, `approvals: own project only`, `a named other project is refused` (mutation: drop the check, and the pause event names `beta`). Remove the old-folder line from the fixture of `own_commands.test.js`.
- [ ] **Step 2: Implement.** `crossDenied`, `NEEDS_PROJECT`, `NOT_SET_UP` and the ops paths of `inHome` go.
- [ ] **Step 3: Run Verify**, then commit `feat(discord): commands and /approvals cover the bot's own project`.

```json:metadata
{"files": ["tools/discord-bridge/lib/commands.js", "tools/discord-bridge/bridge.js", "tools/discord-bridge/test/commands.test.js", "tools/discord-bridge/test/own_commands.test.js"], "verifyCommand": "node --test tools/discord-bridge/test/commands.test.js tools/discord-bridge/test/own_commands.test.js", "acceptanceCriteria": ["no command is registered with a `project` option; an old client that still sends one gets `This bot covers only <own>.` when it names another project, with a `rejected` event, and a normal answer when it names its own", "outside the home channel a command acts on the own project too; the `Pick a project` answers and menus are gone", "`own_commands.test.js` passes with its literals unchanged and only the old-folder line of its fixture removed", "`/approvals`: the items of the own project; `No open decisions.` only when `desk` and `read` are true and the list is empty", "`/approvals` with the desk off starts with `The desk is off: open decisions are in this channel's messages.`; with `read: false` it starts with `The question table could not be read; open the board.`; waiting gates and dialogs follow in both", "no `views.json`: `Board data not available yet.`"], "modelTier": "standard"}
```

### Task 13: User gate: two real Discord calls

**Goal:** A note records, from one real call each, whether a bot can rename its own user and whether a private channel can be created with only Manage Channels.

> **USER-ORDERED GATE — NON-SKIPPABLE.** This task was requested by the user in the current conversation. It MUST NOT be closed by walking around it, by declaring it "verified inline", or by substituting a cheaper check. Close only after every item in `acceptanceCriteria` has been re-validated independently, with output captured.

**Files:**
- Create: `docs/superpowers/notes/2026-12-31-s4-d3-discord-probes.md`

**Acceptance Criteria:**
- [ ] before the first call the user has said yes to: renaming the ops bot and back, creating and deleting one private channel, and giving the `agent-board` bot Manage Channels (the user does that in the server's role settings, without Manage Roles)
- [ ] rename: `PATCH /users/@me` with the ops bot's own token, first with a 33-character name (expected refusal), then to a probe name, then back; the note has the HTTP status and Discord's error code of each
- [ ] private channel: `POST /guilds/{id}/channels` by the `agent-board` bot with `permission_overwrites` that deny View Channel to everyone and allow it to the user and to another bot; the note says whether the eight permissions or only View Channel were accepted for the bot
- [ ] existing channel: whether the channel list shows that channel to the `agent-board` bot, and the answer to `PUT /channels/{id}/permissions/{bot}` without Manage Roles
- [ ] afterwards the ops bot has its old name and the probe channel is deleted (by hand by the user, if the bot may not)
- [ ] the note has the sections `## Rename`, `## Private channel`, `## Existing channel`, `## Decision`; it holds no token, no id and no other project's name

**Verify:** `test "$(grep -cE '^## (Rename|Private channel|Existing channel|Decision)$' docs/superpowers/notes/2026-12-31-s4-d3-discord-probes.md)" = 4 && ! grep -nE '[0-9]{17,20}|[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6}\.' docs/superpowers/notes/2026-12-31-s4-d3-discord-probes.md`

**Steps:**

- [ ] **Step 1: The lead gets the user's yes** and the Manage Channels grant.
- [ ] **Step 2: Run the calls** from a Python script in the scratchpad that reads each token from its `.env` file and prints only status and error code. Discord limits renames to about two an hour, so rename once and back once.
- [ ] **Step 3: Write the note.** `## Decision` names the permission set Task 14 sends and says whether Task 16's rename is expected to work.
- [ ] **Step 4: Commit** `docs(notes): what Discord allows for renames and private channels`.

```json:metadata
{"files": ["docs/superpowers/notes/2026-12-31-s4-d3-discord-probes.md"], "verifyCommand": "test \"$(grep -cE '^## (Rename|Private channel|Existing channel|Decision)$' docs/superpowers/notes/2026-12-31-s4-d3-discord-probes.md)\" = 4 && ! grep -nE '[0-9]{17,20}|[A-Za-z0-9_-]{20,}\\.[A-Za-z0-9_-]{6}\\.' docs/superpowers/notes/2026-12-31-s4-d3-discord-probes.md", "acceptanceCriteria": ["before the first call the user has said yes to: renaming the ops bot and back, creating and deleting one private channel, and giving the `agent-board` bot Manage Channels (the user does that in the server's role settings, without Manage Roles)", "rename: `PATCH /users/@me` with the ops bot's own token, first with a 33-character name (expected refusal), then to a probe name, then back; the note has the HTTP status and Discord's error code of each", "private channel: `POST /guilds/{id}/channels` by the `agent-board` bot with `permission_overwrites` that deny View Channel to everyone and allow it to the user and to another bot; the note says whether the eight permissions or only View Channel were accepted for the bot", "existing channel: whether the channel list shows that channel to the `agent-board` bot, and the answer to `PUT /channels/{id}/permissions/{bot}` without Manage Roles", "afterwards the ops bot has its old name and the probe channel is deleted (by hand by the user, if the bot may not)", "the note has the sections `## Rename`, `## Private channel`, `## Existing channel`, `## Decision`; it holds no token, no id and no other project's name"], "modelTier": "standard", "userGate": true, "tags": ["user-gate"], "leadOnly": true, "requireEvidenceTokens": [["rename", "PATCH"], ["private channel", "overwrite"]]}
```

### Task 14: The new project's channel is private

**Goal:** `/new-project` creates the channel private in one call, and uses an existing channel only after the user confirms.

**Files:**
- Modify: `board/newproject.py`
- Modify: `board/discord_feed.py` (`_check`)
- Modify: `tools/discord-bridge/bridge.js`
- Modify: `board/tests/test_newproject.py`
- Modify: `board/tests/test_discord_feed.py`
- Modify: `tools/discord-bridge/test/newproject.test.js`

**Acceptance Criteria:**
- [ ] the `create_channel` op is `{op, guild, name, user, bot, allow, req}`; the bridge sends one POST whose overwrites deny View Channel to everyone and allow the set of Task 13's `## Decision` to the user and the new bot; on success the step is done with no second call
- [ ] a channel of that name (any case) exists: nothing is created or changed, the answer is `{ok: false, error: "channel exists", channel_id}`, the step fails with `channel exists`, and the card has **Use #<name>** (`ab:np:use:<name>`) next to Retry; Retry alone checks again and never takes the channel
- [ ] Use #<name>: when the new bot already sees the channel (`GET /channels/{id}` with its token gives 200) the step is done and no permission is touched; else one `channel_overwrite` is tried; when Discord refuses it, the card says `give <bot> access to #<name> in Discord, then press Retry`, and Retry repeats the check
- [ ] missing permission on create: the card says the `agent-board` bot needs Manage Channels
- [ ] delivery: an op repeated after a lost answer finds the channel and ends in `channel exists`, never in a second channel; a late or repeated `np_result` changes nothing; a click on Use when the step is not failed does nothing

**Verify:** `python3 -m unittest board.tests.test_newproject board.tests.test_discord_feed && node --test tools/discord-bridge/test/newproject.test.js`

**Steps:**

- [ ] **Step 1: Write the failing tests** on both sides, among them `test_existing_channel_waits_for_the_button` (mutation: take the existing id at once, and the step is done without a click) and, in the bridge, one that asserts the exact POST body.
- [ ] **Step 2: Implement** both sides of the op.
- [ ] **Step 3: Run Verify**, then commit `feat(discord): new project channels are private`.

```json:metadata
{"files": ["board/newproject.py", "board/discord_feed.py", "tools/discord-bridge/bridge.js", "board/tests/test_newproject.py", "board/tests/test_discord_feed.py", "tools/discord-bridge/test/newproject.test.js"], "verifyCommand": "python3 -m unittest board.tests.test_newproject board.tests.test_discord_feed && node --test tools/discord-bridge/test/newproject.test.js", "acceptanceCriteria": ["the `create_channel` op is `{op, guild, name, user, bot, allow, req}`; the bridge sends one POST whose overwrites deny View Channel to everyone and allow the set of Task 13's `## Decision` to the user and the new bot; on success the step is done with no second call", "a channel of that name (any case) exists: nothing is created or changed, the answer is `{ok: false, error: \"channel exists\", channel_id}`, the step fails with `channel exists`, and the card has **Use #<name>** (`ab:np:use:<name>`) next to Retry; Retry alone checks again and never takes the channel", "Use #<name>: when the new bot already sees the channel (`GET /channels/{id}` with its token gives 200) the step is done and no permission is touched; else one `channel_overwrite` is tried; when Discord refuses it, the card says `give <bot> access to #<name> in Discord, then press Retry`, and Retry repeats the check", "missing permission on create: the card says the `agent-board` bot needs Manage Channels", "delivery: an op repeated after a lost answer finds the channel and ends in `channel exists`, never in a second channel; a late or repeated `np_result` changes nothing; a click on Use when the step is not failed does nothing"], "modelTier": "standard"}
```

### Task 15: The spare bots' store

**Goal:** `board/discord_spares.py` files, lists, claims and marks spare bots in `discord/_spare/`.

**Files:**
- Create: `board/discord_spares.py`
- Create: `board/tests/test_discord_spares.py`

**Acceptance Criteria:**
- [ ] `add(token, name="") -> str` returns the name; without one it takes the lowest free `spare-N`. It checks with Discord that the token is valid, that Message Content Intent is on and that the bot is in the server (`guild_id` of `agent-board`'s `bridge-state.json`), and files nothing when a check fails
- [ ] a bot that is already a spare, or whose id is the bot id of a project's saved token, is refused with `already used by <name>`
- [ ] `listing() -> [{"name", "state", "project", "error"}]`, `left() -> int` (state `ok`), `claim(project) -> {"name", "app_id", "bot_id"} | None`, `token(name) -> str`, `mark_bad(name, error)`, `release(name)` (deletes the folder once the token is with the project)
- [ ] `claim` returns the spare already claimed for that project, else the oldest `ok` one by `added`, else None; it runs under `_spare/.lock`
- [ ] modes: `_spare/` and each folder 700, `.env` and `spare.json` 600, also under umask 022; a half-written spare (no `spare.json`) is neither listed nor claimed
- [ ] names match `^[a-z0-9][a-z0-9-]{0,31}$`; anything else is refused before a path is built
- [ ] CLI: `python3 -I board/discord_spares.py add [<name>]` reads the token from stdin only; `list` prints one line per spare (name, state, project or error) and `N left`; neither prints a token, also on an error, and errors exit 1

**Verify:** `python3 -m unittest board.tests.test_discord_spares`

**Steps:**

- [ ] **Step 1: Write the failing tests** with a fake `_http`: `test_two_claims_get_two_spares` (two threads; mutation: drop the lock, with a pause between read and write, and both get `spare-1`), `test_a_claimed_spare_comes_back_to_its_project`, `test_a_failed_check_files_nothing`, `test_a_projects_bot_is_refused`, `test_no_output_or_file_but_env_holds_the_token`.
- [ ] **Step 2: Implement** with `newproject`'s `_http` and `INTENT_FLAGS`. Write `.env` before `spare.json`, both through a temp file and `os.replace`.
- [ ] **Step 3: Run Verify**, then commit `feat(board): a store of spare Discord bots`.

```json:metadata
{"files": ["board/discord_spares.py", "board/tests/test_discord_spares.py"], "verifyCommand": "python3 -m unittest board.tests.test_discord_spares", "acceptanceCriteria": ["`add(token, name=\"\") -> str` returns the name; without one it takes the lowest free `spare-N`. It checks with Discord that the token is valid, that Message Content Intent is on and that the bot is in the server (`guild_id` of `agent-board`'s `bridge-state.json`), and files nothing when a check fails", "a bot that is already a spare, or whose id is the bot id of a project's saved token, is refused with `already used by <name>`", "`listing() -> [{\"name\", \"state\", \"project\", \"error\"}]`, `left() -> int` (state `ok`), `claim(project) -> {\"name\", \"app_id\", \"bot_id\"} | None`, `token(name) -> str`, `mark_bad(name, error)`, `release(name)` (deletes the folder once the token is with the project)", "`claim` returns the spare already claimed for that project, else the oldest `ok` one by `added`, else None; it runs under `_spare/.lock`", "modes: `_spare/` and each folder 700, `.env` and `spare.json` 600, also under umask 022; a half-written spare (no `spare.json`) is neither listed nor claimed", "names match `^[a-z0-9][a-z0-9-]{0,31}$`; anything else is refused before a path is built", "CLI: `python3 -I board/discord_spares.py add [<name>]` reads the token from stdin only; `list` prints one line per spare (name, state, project or error) and `N left`; neither prints a token, also on an error, and errors exit 1"], "modelTier": "standard"}
```

### Task 16: The bot step takes a spare, else the phone

**Goal:** Step 2 of `/new-project` takes a spare bot by itself, and asks for the phone only when none is left.

**Files:**
- Modify: `board/newproject.py`
- Modify: `board/tests/test_newproject.py`
- Create: `board/tests/test_newproject_spare.py`

**Acceptance Criteria:**
- [ ] with a spare: it is claimed, its name goes to `st["spare"]`, its bot user is renamed with `PATCH /users/@me`, its token goes through `tmux-ctl discord token --project <name>` on stdin, the spare's folder is deleted after that, and check and joined pass with no action by the user
- [ ] rename refused, rate-limited or unreachable: `PATCH /guilds/{id}/members/@me` sets the project's name, cut to 32 characters, as nickname, and the card says `the bot's own name is still spare-N`; when the nickname is refused too, the setup still goes on and the card says so
- [ ] Discord answers 401 for the spare's token: it is marked bad, the next one is taken, and the card names the bad one
- [ ] Retry, a board restart or a crash at any point after the claim goes on with the same spare; a crash after the token was saved does not ask for a spare again
- [ ] no spare: the step is `waiting`, and the card says `No spare bot left.`, then the portal link and the four numbered steps of today (New Application, Bot, Message Content Intent, Reset Token) and the Paste token button; it names nothing that needs the Mac
- [ ] when fewer than two spares are left the card ends with `Spare bots: N left, top up at the Mac`
- [ ] the leak test covers a spare's token: only `.env` files hold it, also after an exception in each call

**Verify:** `python3 -m unittest board.tests.test_newproject_spare board.tests.test_newproject`

**Steps:**

- [ ] **Step 1: Write the failing tests**: `test_a_spare_needs_no_click`, `test_refused_rename_sets_a_nickname_cut_to_32`, `test_a_dead_spare_is_named_and_the_next_taken`, `test_retry_after_a_crash_takes_the_claimed_spare` (mutation: claim without looking for the project's own spare), `test_no_spare_shows_the_phone_steps`.
- [ ] **Step 2: Implement.** `_http` gets an optional JSON body. In `_advance`, the `bot` step claims a spare and starts a worker `_do_spare`, or goes to `waiting` as today. A stale run (`STALE_RUN_S`) ends in `failed` with Retry, as for the other steps. If Task 13's `## Decision` says a bot cannot rename itself, keep the call and its fallback, and tell the lead.
- [ ] **Step 3: Run Verify**, then commit `feat(board): /new-project takes a spare bot`.

```json:metadata
{"files": ["board/newproject.py", "board/tests/test_newproject.py", "board/tests/test_newproject_spare.py"], "verifyCommand": "python3 -m unittest board.tests.test_newproject_spare board.tests.test_newproject", "acceptanceCriteria": ["with a spare: it is claimed, its name goes to `st[\"spare\"]`, its bot user is renamed with `PATCH /users/@me`, its token goes through `tmux-ctl discord token --project <name>` on stdin, the spare's folder is deleted after that, and check and joined pass with no action by the user", "rename refused, rate-limited or unreachable: `PATCH /guilds/{id}/members/@me` sets the project's name, cut to 32 characters, as nickname, and the card says `the bot's own name is still spare-N`; when the nickname is refused too, the setup still goes on and the card says so", "Discord answers 401 for the spare's token: it is marked bad, the next one is taken, and the card names the bad one", "Retry, a board restart or a crash at any point after the claim goes on with the same spare; a crash after the token was saved does not ask for a spare again", "no spare: the step is `waiting`, and the card says `No spare bot left.`, then the portal link and the four numbered steps of today (New Application, Bot, Message Content Intent, Reset Token) and the Paste token button; it names nothing that needs the Mac", "when fewer than two spares are left the card ends with `Spare bots: N left, top up at the Mac`", "the leak test covers a spare's token: only `.env` files hold it, also after an exception in each call"], "modelTier": "standard"}
```

### Task 17: The pinned board says when spares run low

**Goal:** The pinned board of `#agent-board` has one line when fewer than two spares are left.

**Files:**
- Modify: `engine/lib/desk/board.js`
- Modify: `engine/lib/desk/questions.js`
- Modify: `engine/test/desk_board.test.js`
- Modify: `engine/test/desk_questions.test.js`

**Acceptance Criteria:**
- [ ] `readSpares(project)` in `board.js` returns the number of `spare.json` files in `discord/_spare/*/` with state `ok` for the project `agent-board` (0 without the folder), and null for every other project; an unreadable spare counts as not left
- [ ] `render` shows `Spare bots: N left, top up at the Mac` when that number is 0 or 1, in the full text and in every shortened one; the text stays within `CARD_MAX`
- [ ] with 2 or more, or null, the board text is what it is today
- [ ] a change of the number edits the pinned message and writes no ping

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/desk_board.test.js test/desk_questions.test.js`

**Steps:**

- [ ] **Step 1: Write the failing tests**: `spares: one left shows a line`, `spares: another project never shows it`, `spares: a board cut to CARD_MAX keeps the line`, `spares: the number changes without a ping`.
- [ ] **Step 2: Implement.** `gather` takes `spares` in its options next to `seenAt` and passes it on; `questions.js` reads it where it calls `readLead`. `engine/lib/desk/index.js` is not touched.
- [ ] **Step 3: Run Verify**, then commit `feat(desk): the pinned board says when spare bots run low`.

```json:metadata
{"files": ["engine/lib/desk/board.js", "engine/lib/desk/questions.js", "engine/test/desk_board.test.js", "engine/test/desk_questions.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/desk_board.test.js test/desk_questions.test.js", "acceptanceCriteria": ["`readSpares(project)` in `board.js` returns the number of `spare.json` files in `discord/_spare/*/` with state `ok` for the project `agent-board` (0 without the folder), and null for every other project; an unreadable spare counts as not left", "`render` shows `Spare bots: N left, top up at the Mac` when that number is 0 or 1, in the full text and in every shortened one; the text stays within `CARD_MAX`", "with 2 or more, or null, the board text is what it is today", "a change of the number edits the pinned message and writes no ping"], "modelTier": "standard"}
```

### Task 18: The one-off archive script

**Goal:** `tools/ops_archive.py` copies what is still used out of the old ops folder, stops the old bridge and archives the rest.

**Files:**
- Create: `tools/ops_archive.py`
- Create: `tools/tests/test_ops_archive.py`

**Acceptance Criteria:**
- [ ] `check` prints, and changes nothing: projects with a tmux session but without a channel or a running bridge, the number of open Google sign-ins, unfinished `/new-project` setups, and the old bridge's PID; it exits 1 when a project has a bot but no running bridge
- [ ] `copy` brings `ideas/` and `evidence/` to `_shared/`, the evidence with only the keys of Task 7; run again it takes new and changed files, but never overwrites a target that changed since the last copy (hashes in `_shared/.ops-copy.json`), and it prints the counts
- [ ] `archive` refuses with exit 1 while the main checkout still has `board/discord_ops.py`; else it runs `copy`, stops the old bridge, moves the folder to `<state>/archive/ops-<YYYY-MM-DD>/` (mode 700) without `.env`, `np-token/` and `gauth-pending.json`, which it deletes, and prints the archive path
- [ ] the bridge is stopped by the PID in `bridge.pid`, with SIGTERM, only when that process's command line holds both `bridge.js` and this ops folder; it waits up to 10 s, and when the process stays it exits 1 before anything is moved
- [ ] every subcommand takes `--dry-run`; a second `archive` prints `nothing to do` and exits 0
- [ ] no file content is printed; a token in `.env` appears in no output and not in the archive

**Verify:** `python3 -m unittest discover -s tools/tests -p 'test_ops_archive.py'`

**Steps:**

- [ ] **Step 1: Write the failing tests** on a temp state whose files are dated three days back, with several projects, answered and open `/ideas` requests and an evidence file with a diff: `test_a_second_copy_keeps_a_newer_target` (mutation: always overwrite), `test_a_foreign_pid_is_not_stopped` (a `sleep` started by the test), `test_archive_refuses_on_the_old_code`, `test_the_token_is_not_archived`.
- [ ] **Step 2: Implement**, stdlib only; the state root is `TC_STATE` or `~/.local/state/agent-board`, the main checkout is `--main <dir>`.
- [ ] **Step 3: Run Verify**, then `python3 tools/ops_archive.py check` and `python3 tools/ops_archive.py copy --dry-run` once against the real state (both only read) and put the counts, without project names, in the report. Commit `feat(tools): one-off archive of the ops folder`.

```json:metadata
{"files": ["tools/ops_archive.py", "tools/tests/test_ops_archive.py"], "verifyCommand": "python3 -m unittest discover -s tools/tests -p 'test_ops_archive.py'", "acceptanceCriteria": ["`check` prints, and changes nothing: projects with a tmux session but without a channel or a running bridge, the number of open Google sign-ins, unfinished `/new-project` setups, and the old bridge's PID; it exits 1 when a project has a bot but no running bridge", "`copy` brings `ideas/` and `evidence/` to `_shared/`, the evidence with only the keys of Task 7; run again it takes new and changed files, but never overwrites a target that changed since the last copy (hashes in `_shared/.ops-copy.json`), and it prints the counts", "`archive` refuses with exit 1 while the main checkout still has `board/discord_ops.py`; else it runs `copy`, stops the old bridge, moves the folder to `<state>/archive/ops-<YYYY-MM-DD>/` (mode 700) without `.env`, `np-token/` and `gauth-pending.json`, which it deletes, and prints the archive path", "the bridge is stopped by the PID in `bridge.pid`, with SIGTERM, only when that process's command line holds both `bridge.js` and this ops folder; it waits up to 10 s, and when the process stays it exits 1 before anything is moved", "every subcommand takes `--dry-run`; a second `archive` prints `nothing to do` and exits 0", "no file content is printed; a token in `.env` appears in no output and not in the archive"], "modelTier": "standard"}
```

### Task 19: The skill agent-board:new-bot

**Goal:** A skill leads Claude through making a Discord bot in Chrome, with the user only at the captcha and the token.

**Files:**
- Create: `claude/plugin/skills/new-bot/SKILL.md`
- Modify: `tools/tests/test_plugin.zsh`

**Acceptance Criteria:**
- [ ] written from the new bot steps note, with `writing-for-agents`; the description says when to load it: the user asks to top up the spare bots or to make a bot
- [ ] it covers both uses: a spare (no channel, ends with `tmux-ctl discord spare add`) and a project's own bot (all nine steps)
- [ ] it asks once for the user's yes to the names, Discord's developer terms, the invite with its permissions and the channels; it stops at each captcha and each token, and says that Claude never solves a captcha, never reads or types a token and never uses the clipboard for it
- [ ] it keeps the findings: Install Link to None before Public Bot off, switches clicked by position and checked after a reload, the invite number `2252109051440192`, one tab per bot
- [ ] it names `TC_STATE`: before a token is pasted the command must show the live folder
- [ ] no id, no path under `/Users/` and no project name but `agent-board`

**Verify:** `zsh tools/tests/test_plugin.zsh`

**Steps:**

- [ ] **Step 1: Add the check** `new-bot skill: spare add, the invite number, no token by Claude` to `test_plugin.zsh`, next to the other skill checks, and see it fail.
- [ ] **Step 2: Write the skill.** The note is at `/Users/francisco.ruiz/agent-board/docs/superpowers/notes/2026-12-31-new-bot-steps.md` until Task 20.
- [ ] **Step 3: Run Verify**, then commit `feat(plugin): the new-bot skill`.

```json:metadata
{"files": ["claude/plugin/skills/new-bot/SKILL.md", "tools/tests/test_plugin.zsh"], "verifyCommand": "zsh tools/tests/test_plugin.zsh", "acceptanceCriteria": ["written from the new bot steps note, with `writing-for-agents`; the description says when to load it: the user asks to top up the spare bots or to make a bot", "it covers both uses: a spare (no channel, ends with `tmux-ctl discord spare add`) and a project's own bot (all nine steps)", "it asks once for the user's yes to the names, Discord's developer terms, the invite with its permissions and the channels; it stops at each captcha and each token, and says that Claude never solves a captcha, never reads or types a token and never uses the clipboard for it", "it keeps the findings: Install Link to None before Public Bot off, switches clicked by position and checked after a reload, the invite number `2252109051440192`, one tab per bot", "it names `TC_STATE`: before a token is pasted the command must show the live folder", "no id, no path under `/Users/` and no project name but `agent-board`"], "modelTier": "standard"}
```

### Task 20: Rebase onto small-fixes (lead)

**Goal:** The branch holds the small fixes, so that the next tasks edit their final code.

**Files:** none

**Acceptance Criteria:**
- [ ] no other task is in progress and the worktree is clean before the rebase
- [ ] the branch sits on `small-fixes`, or on `main` once that branch is merged
- [ ] the tests of Tasks 1 to 19 pass after it

**Verify:** `git merge-base --is-ancestor "$(git rev-parse -q --verify small-fixes || git rev-parse main)" HEAD && test -f docs/superpowers/specs/2026-12-31-s4-d3-ops-removal-design.md`

**Steps:**

- [ ] **Step 1: The lead rebases** once `small-fixes` is reviewed: `git rebase small-fixes`, or `git rebase main` after its merge.
- [ ] **Step 2: Run Verify**, then the Verify commands of Tasks 1 to 19 except 13.

```json:metadata
{"files": [], "verifyCommand": "git merge-base --is-ancestor \"$(git rev-parse -q --verify small-fixes || git rev-parse main)\" HEAD && test -f docs/superpowers/specs/2026-12-31-s4-d3-ops-removal-design.md", "acceptanceCriteria": ["no other task is in progress and the worktree is clean before the rebase", "the branch sits on `small-fixes`, or on `main` once that branch is merged", "the tests of Tasks 1 to 19 pass after it"], "modelTier": "standard", "leadOnly": true}
```

### Task 21: The board does the shared work without an ops bot

**Goal:** Every feed tick writes the shared views and runs the sign-in sweep, the `/new-project` tick and the `/ideas` expiry, whether or not an ops bot exists.

**Files:**
- Modify: `board/server.py`
- Modify: `board/tests/test_discord_wiring.py`

**Acceptance Criteria:**
- [ ] `shared_tick(records, tasks_by_project, now, lead_info)` runs after every project's step, in this order: `discord_views.write`, `discord_commands.gauth_sweep`, `newproject.tick` on `agent-board`'s folder, `discord_ideas.expire`
- [ ] all four run with no ops folder on disk, and each runs once per tick when an ops bot is still configured
- [ ] a failure in one is logged and does not stop the other three or the overview
- [ ] the views' lead entries come from `lead_infos` of the projects with a channel

**Verify:** `python3 -m unittest board.tests.test_discord_wiring`

**Steps:**

- [ ] **Step 1: Write the failing tests**: `test_shared_work_runs_without_an_ops_bot`, `test_one_failing_part_leaves_the_others`, `test_nothing_runs_twice_with_an_ops_bot`.
- [ ] **Step 2: Implement**; the `/ideas` expiry leaves `ops_tick`. `holder_panes` is `discord_leads`, as there.
- [ ] **Step 3: Run Verify**, then commit `feat(board): shared Discord work no longer needs the ops bot`.

```json:metadata
{"files": ["board/server.py", "board/tests/test_discord_wiring.py"], "verifyCommand": "python3 -m unittest board.tests.test_discord_wiring", "acceptanceCriteria": ["`shared_tick(records, tasks_by_project, now, lead_info)` runs after every project's step, in this order: `discord_views.write`, `discord_commands.gauth_sweep`, `newproject.tick` on `agent-board`'s folder, `discord_ideas.expire`", "all four run with no ops folder on disk, and each runs once per tick when an ops bot is still configured", "a failure in one is logged and does not stop the other three or the overview", "the views' lead entries come from `lead_infos` of the projects with a channel"], "modelTier": "standard"}
```

### Task 22: The agent-board bot is served without a session

**Goal:** The board keeps the `agent-board` bot's bridge up and handles its events when no `agent-board` tmux session exists.

**Files:**
- Modify: `board/server.py`
- Modify: `board/tests/test_discord_wiring.py`

**Acceptance Criteria:**
- [ ] with a token and a channel but no record for `agent-board`, `ensure_discord_bridges` starts its bridge at the usual 60 s recheck, and `feed_tick` runs `discord_controls.step` for it once
- [ ] with a record nothing runs twice; without a token or a channel nothing runs; no other project is served without a session
- [ ] `TC_DISCORD_BRIDGE=0` and a bridge the user stopped (`bridge.stopped`) are honoured
- [ ] with the session closed, a command that needs the lead gets the existing no-lead refusal, and no line is queued for a later lead
- [ ] delivery: an event handled while the session was closed is not handled again when it opens (one offset, in `controls-state.json`)

**Verify:** `python3 -m unittest board.tests.test_discord_wiring board.tests.test_newproject_ops`

**Steps:**

- [ ] **Step 1: Write the failing tests**, among them `test_new_project_is_served_without_a_session` (a real event file, through `feed_tick([])`, to a saved setup state; mutation: drop the extra step call) and `test_a_command_for_the_closed_lead_is_refused`.
- [ ] **Step 2: Implement** with one helper that returns `tc_env.HOST_PROJECT` when it has a token and a channel and is not in `records`. No feed tick, gate or question step runs for it.
- [ ] **Step 3: Run Verify**, then commit `feat(board): serve the agent-board bot without a session`.

```json:metadata
{"files": ["board/server.py", "board/tests/test_discord_wiring.py"], "verifyCommand": "python3 -m unittest board.tests.test_discord_wiring board.tests.test_newproject_ops", "acceptanceCriteria": ["with a token and a channel but no record for `agent-board`, `ensure_discord_bridges` starts its bridge at the usual 60 s recheck, and `feed_tick` runs `discord_controls.step` for it once", "with a record nothing runs twice; without a token or a channel nothing runs; no other project is served without a session", "`TC_DISCORD_BRIDGE=0` and a bridge the user stopped (`bridge.stopped`) are honoured", "with the session closed, a command that needs the lead gets the existing no-lead refusal, and no line is queued for a later lead", "delivery: an event handled while the session was closed is not handled again when it opens (one offset, in `controls-state.json`)"], "modelTier": "standard"}
```

### Task 23: Delete the ops modules

**Goal:** `discord_ops.py`, `discord_digest.py` and everything that calls them are gone from the board.

**Files:**
- Modify: `board/server.py`
- Modify: `board/tc_env.py`
- Modify: `board/sessions.py`
- Modify: `board/discord_feed.py`
- Modify: `board/discord_views.py`
- Delete: `board/discord_ops.py`
- Delete: `board/discord_digest.py`
- Delete: `board/tests/test_discord_ops.py`
- Modify: `board/tests/test_discord_views.py`
- Modify: `board/tests/test_discord_wiring.py`
- Modify: `board/tests/test_discord_lead_line.py`
- Modify: `board/tests/test_discord_feed.py`
- Modify: `board/tests/test_discord_gates.py`
- Modify: `board/tests/test_tc_env.py`
- Modify: `engine/lib/engine/launchd.js`
- Modify: `engine/test/engine_migrate.test.js`

**Acceptance Criteria:**
- [ ] no file in `board/` imports or names `discord_ops`, `discord_digest`, `ops_dir` or `TC_DISCORD_DIGEST_AT`; the engine's `ops digest` migrate line is gone
- [ ] a project without a channel costs the feed tick no lead lookup and no gate scan
- [ ] the comparison with `discord_ops.tick` in `test_discord_views.py` becomes literal expected texts, taken from its last passing run
- [ ] the report lists each deleted test and where its behaviour is pinned now, or that the behaviour is one the spec removes
- [ ] the whole board suite passes, apart from failures that `main` has too (named, with the run that shows it)

**Verify:** `python3 -m unittest discover -s board/tests`

**Steps:**

- [ ] **Step 1: Go through `test_discord_ops.py`** class by class and note for each test where it is pinned now; port what is missing.
- [ ] **Step 2: Delete** the modules, `ops_tick`, the ops part of `ensure_discord_bridges`, the `ops_on` branch and `ops_dir`; change the comments that name them.
- [ ] **Step 3: Run Verify** through `tmux-ctl run -t 1200`, and `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_migrate.test.js`. Commit `refactor(board): remove the ops bot and the daily digest`.

```json:metadata
{"files": ["board/server.py", "board/tc_env.py", "board/sessions.py", "board/discord_feed.py", "board/discord_views.py", "board/discord_ops.py", "board/discord_digest.py", "board/tests/test_discord_ops.py", "board/tests/test_discord_views.py", "board/tests/test_discord_wiring.py", "board/tests/test_discord_lead_line.py", "board/tests/test_discord_feed.py", "board/tests/test_discord_gates.py", "board/tests/test_tc_env.py", "engine/lib/engine/launchd.js", "engine/test/engine_migrate.test.js"], "verifyCommand": "python3 -m unittest discover -s board/tests", "acceptanceCriteria": ["no file in `board/` imports or names `discord_ops`, `discord_digest`, `ops_dir` or `TC_DISCORD_DIGEST_AT`; the engine's `ops digest` migrate line is gone", "a project without a channel costs the feed tick no lead lookup and no gate scan", "the comparison with `discord_ops.tick` in `test_discord_views.py` becomes literal expected texts, taken from its last passing run", "the report lists each deleted test and where its behaviour is pinned now, or that the behaviour is one the spec removes", "the whole board suite passes, apart from failures that `main` has too (named, with the run that shows it)"], "modelTier": "standard"}
```

### Task 24: tmux-ctl discord without ops

**Goal:** `tmux-ctl discord` has no `--ops` option and no `ops-channels` command.

**Files:**
- Modify: `tools/lib/discord.zsh`
- Modify: `bin/tmux-ctl`
- Delete: `tools/tests/test_ctl_discord_ops.zsh`
- Create: `tools/tests/test_ctl_merge_request.zsh`
- Modify: `tools/tests/test_ctl_discord.zsh`
- Modify: `tools/tests/test_remote_marker.zsh`
- Modify: `tools/tests/test_thinker_rules.zsh`

**Acceptance Criteria:**
- [ ] `--ops` and `ops-channels` are usage errors (exit 2) and write nothing; `--project _ops`, `_shared` and `_spare` are refused by the name rule
- [ ] the merge-request checks of the deleted test live on in `test_ctl_merge_request.zsh`, with the evidence in `_shared/evidence/`
- [ ] help and usage name neither; the first word of each part of the usage line is still a subcommand (`test_thinker_rules.zsh` reads it)
- [ ] token, status, channel, bridge and audit behave as before for a project

**Verify:** `zsh tools/tests/test_ctl_discord.zsh && zsh tools/tests/test_ctl_merge_request.zsh && zsh tools/tests/test_ctl_discord_channel.zsh && zsh tools/tests/test_remote_marker.zsh && zsh tools/tests/test_thinker_rules.zsh`

**Steps:**

- [ ] **Step 1: Move the merge-request checks**, add the refusal checks to `test_ctl_discord.zsh` and see those fail.
- [ ] **Step 2: Remove** `_dc_ops_dir`, `_dc_ops_channels`, the `ops` variable and its branches in `discord_cmd`, `_dc_status` and `_dc_bridge`, and the help line. Lines that must name the old folder end with `# old ops folder`.
- [ ] **Step 3: Run Verify**, then commit `refactor(tmux-ctl): remove discord --ops`.

```json:metadata
{"files": ["tools/lib/discord.zsh", "bin/tmux-ctl", "tools/tests/test_ctl_discord_ops.zsh", "tools/tests/test_ctl_merge_request.zsh", "tools/tests/test_ctl_discord.zsh", "tools/tests/test_remote_marker.zsh", "tools/tests/test_thinker_rules.zsh"], "verifyCommand": "zsh tools/tests/test_ctl_discord.zsh && zsh tools/tests/test_ctl_merge_request.zsh && zsh tools/tests/test_ctl_discord_channel.zsh && zsh tools/tests/test_remote_marker.zsh && zsh tools/tests/test_thinker_rules.zsh", "acceptanceCriteria": ["`--ops` and `ops-channels` are usage errors (exit 2) and write nothing; `--project _ops`, `_shared` and `_spare` are refused by the name rule", "the merge-request checks of the deleted test live on in `test_ctl_merge_request.zsh`, with the evidence in `_shared/evidence/`", "help and usage name neither; the first word of each part of the usage line is still a subcommand (`test_thinker_rules.zsh` reads it)", "token, status, channel, bridge and audit behave as before for a project"], "modelTier": "standard"}
```

### Task 25: tmux-ctl discord spare

**Goal:** `tmux-ctl discord spare add|list` files and shows spare bots.

**Files:**
- Modify: `tools/lib/discord.zsh`
- Modify: `bin/tmux-ctl`
- Create: `tools/tests/test_ctl_discord_spare.zsh`
- Modify: `board/discord_spares.py`
- Modify: `board/tests/test_discord_spares.py`

**Acceptance Criteria:**
- [ ] `spare add [<name>]` asks at a terminal without echo, reads stdin otherwise, passes the token to `board/discord_spares.py` on stdin, and prints `spare: <name> saved in <folder>`; the hidden prompt names the folder before the paste
- [ ] a token-shaped argument is refused with exit 2 and not echoed; `spare` with another word is a usage error
- [ ] `spare list` prints the store's lines and `N left`; no token in any output, also on errors
- [ ] works outside tmux and needs no project; help lists it

**Verify:** `zsh tools/tests/test_ctl_discord_spare.zsh`

**Steps:**

- [ ] **Step 1: Write the failing test** with a temp `TC_STATE` and a local fake Discord: `discord_spares.py` takes the API address from `TC_DISCORD_API` only when it starts with `http://127.0.0.1:`, so a token never goes to another host; the test holds a check that any other value is ignored.
- [ ] **Step 2: Implement** next to the other early branches of `discord_cmd`. The address check goes in `board/discord_spares.py`.
- [ ] **Step 3: Run Verify** and `python3 -m unittest board.tests.test_discord_spares`, then commit `feat(tmux-ctl): discord spare add and list`.

```json:metadata
{"files": ["tools/lib/discord.zsh", "bin/tmux-ctl", "tools/tests/test_ctl_discord_spare.zsh", "board/discord_spares.py", "board/tests/test_discord_spares.py"], "verifyCommand": "zsh tools/tests/test_ctl_discord_spare.zsh", "acceptanceCriteria": ["`spare add [<name>]` asks at a terminal without echo, reads stdin otherwise, passes the token to `board/discord_spares.py` on stdin, and prints `spare: <name> saved in <folder>`; the hidden prompt names the folder before the paste", "a token-shaped argument is refused with exit 2 and not echoed; `spare` with another word is a usage error", "`spare list` prints the store's lines and `N left`; no token in any output, also on errors", "works outside tmux and needs no project; help lists it"], "modelTier": "standard"}
```

### Task 26: Docs and rules without the ops bot

**Goal:** The docs and rules describe one bot per project, `/new-project` on the `agent-board` bot, and the spares.

**Files:**
- Modify: `docs/INSTALL.md`
- Modify: `docs/ARCHITECTURE.md`
- Modify: `claude/plugin/skills/remote-discord/SKILL.md`
- Create: `tools/tests/test_no_ops_mode.zsh`

**Acceptance Criteria:**
- [ ] INSTALL: the "Ops bot" section and the digest setting are gone; `/new-project` says where it runs, that the `agent-board` bot needs Manage Channels, that the channel is private, and how to finish from the phone; a section on spares covers `spare add`, `spare list`, the reminder and `agent-board:new-bot`; the usage report's place is right
- [ ] ARCHITECTURE lists `_shared/` and `_spare/` with their writers and readers
- [ ] `remote-discord` says `/new-project` on the `agent-board` bot, with the rule itself unchanged
- [ ] the ops search of Global Constraints is in the tree and passes

**Verify:** `zsh tools/tests/test_no_ops_mode.zsh`

**Steps:**

- [ ] **Step 1: Create the ops search** from Global Constraints, see it fail, and work through its lines. A line in code belongs to an earlier task: fix it here and name it in the report.
- [ ] **Step 2: Edit the three files**; use `writing-for-agents` for the skill.
- [ ] **Step 3: Run Verify**, then commit `docs: Discord without the ops bot`.

```json:metadata
{"files": ["docs/INSTALL.md", "docs/ARCHITECTURE.md", "claude/plugin/skills/remote-discord/SKILL.md", "tools/tests/test_no_ops_mode.zsh"], "verifyCommand": "zsh tools/tests/test_no_ops_mode.zsh", "acceptanceCriteria": ["INSTALL: the \"Ops bot\" section and the digest setting are gone; `/new-project` says where it runs, that the `agent-board` bot needs Manage Channels, that the channel is private, and how to finish from the phone; a section on spares covers `spare add`, `spare list`, the reminder and `agent-board:new-bot`; the usage report's place is right", "ARCHITECTURE lists `_shared/` and `_spare/` with their writers and readers", "`remote-discord` says `/new-project` on the `agent-board` bot, with the rule itself unchanged", "the ops search of Global Constraints is in the tree and passes"], "modelTier": "standard"}
```

### Task 27: Final checks

**Goal:** The branch is shown to be ready for its PR, with nothing of the ops side in use.

**Files:**
- Create: `docs/superpowers/reports/2026-12-31-s4-d3-final-checks.md`

**Acceptance Criteria:**
- [ ] the ops search passes
- [ ] spec acceptance 2: `own_commands.test.js` passes with the literals of Task 2 (`git diff` of that file since its first commit shows only the fixture's old-folder line), and the state folder of a scratch run has no `_ops`
- [ ] a scratch board and bridge from this worktree, on a copy of the live `discord/` folder without `.env` files and without `_ops`, write `_shared/views.json`; its status, queue and tasks texts are compared with the live `views.json` and each difference is explained; the copy is deleted afterwards
- [ ] the tests of every changed file and the fast tier pass; the report has each command with its summary line
- [ ] the report has the sections `## Search`, `## Commands`, `## Real state`, `## Suites`, and no client name, other project's name, id or token

**Verify:** `test "$(grep -cE '^## (Search|Commands|Real state|Suites)$' docs/superpowers/reports/2026-12-31-s4-d3-final-checks.md)" = 4 && zsh tools/tests/all.zsh --tier fast`

**Steps:**

- [ ] **Step 1: Run the checks.** The scratch board gets its own `TC_STATE`, `HOME` and port, `TC_DISCORD_BRIDGE=0`, and no `TMUX`, `TMUX_PANE` or `TMUX_DASH_TMUX_ARGS`; stop it by its PID.
- [ ] **Step 2: Write the report** and commit `docs(report): S4 d3 final checks`.

```json:metadata
{"files": ["docs/superpowers/reports/2026-12-31-s4-d3-final-checks.md"], "verifyCommand": "test \"$(grep -cE '^## (Search|Commands|Real state|Suites)$' docs/superpowers/reports/2026-12-31-s4-d3-final-checks.md)\" = 4 && zsh tools/tests/all.zsh --tier fast", "acceptanceCriteria": ["the ops search passes", "spec acceptance 2: `own_commands.test.js` passes with the literals of Task 2 (`git diff` of that file since its first commit shows only the fixture's old-folder line), and the state folder of a scratch run has no `_ops`", "a scratch board and bridge from this worktree, on a copy of the live `discord/` folder without `.env` files and without `_ops`, write `_shared/views.json`; its status, queue and tasks texts are compared with the live `views.json` and each difference is explained; the copy is deleted afterwards", "the tests of every changed file and the fast tier pass; the report has each command with its summary line", "the report has the sections `## Search`, `## Commands`, `## Real state`, `## Suites`, and no client name, other project's name, id or token"], "modelTier": "standard", "oneDeliverable": "the report is the deliverable; the checks are its content"}
```

### Task 28: User gate: merge and go live (lead)

**Goal:** `main` has the change, and the board, the bridges and the engines run on it with every project's channel working.

> **USER-ORDERED GATE — NON-SKIPPABLE.** This task was requested by the user in the current conversation. It MUST NOT be closed by walking around it, by declaring it "verified inline", or by substituting a cheaper check. Close only after every item in `acceptanceCriteria` has been re-validated independently, with output captured.

**Files:** none

**Acceptance Criteria:**
- [ ] `python3 tools/ops_archive.py check` exits 0: every running project with a bot has a running bridge and posts its own alerts; no Google sign-in is open and no `/new-project` setup is halfway
- [ ] the PR's checks are green and the user has said yes to this merge
- [ ] `ops_archive.py copy` ran from this worktree right before the main checkout was pulled, and again after the board had restarted; both counts are noted
- [ ] the board runs the new code (`_shared/views.json` is younger than a minute), and every project's bridge and engine was restarted at a safe point
- [ ] `/status`, `/queue` and `/approvals` answer in `#agent-board`, and `/status` in one more project's channel; `/new-project` is offered in `#agent-board` only

**Verify:** `python3 tools/ops_archive.py check && python3 -c "import json,os,time;p=os.path.expanduser('~/.local/state/agent-board/discord/_shared/views.json');assert time.time()-json.load(open(p))['ts']<60"`

**Constraints:**

- **Push, open the PR, wait for green checks** and ask the user for the merge.
- **Copy, pull, copy again.** The board restarts itself when the main checkout moves. The old ops bridge keeps running until Task 29.
- **Restart** each bridge (`tmux-ctl discord bridge stop`, then `start`, with `--project`), and each engine while it has no job running. No lead has to restart for this change: leads call `tmux-ctl` from the main checkout. A lead on the old code only keeps the old wording of one rule.
- **Way back** until Task 29: revert the PR; the old folder and the ops bridge are still there.

```json:metadata
{"files": [], "verifyCommand": "python3 tools/ops_archive.py check && python3 -c \"import json,os,time;p=os.path.expanduser('~/.local/state/agent-board/discord/_shared/views.json');assert time.time()-json.load(open(p))['ts']<60\"", "acceptanceCriteria": ["`python3 tools/ops_archive.py check` exits 0: every running project with a bot has a running bridge and posts its own alerts; no Google sign-in is open and no `/new-project` setup is halfway", "the PR's checks are green and the user has said yes to this merge", "`ops_archive.py copy` ran from this worktree right before the main checkout was pulled, and again after the board had restarted; both counts are noted", "the board runs the new code (`_shared/views.json` is younger than a minute), and every project's bridge and engine was restarted at a safe point", "`/status`, `/queue` and `/approvals` answer in `#agent-board`, and `/status` in one more project's channel; `/new-project` is offered in `#agent-board` only"], "modelTier": "frontier", "userGate": true, "tags": ["user-gate"], "leadOnly": true}
```

### Task 29: User gate: archive the ops side (lead)

**Goal:** The ops bridge is stopped and `discord/_ops` is in the archive, while the web board and every project's channel keep working.

> **USER-ORDERED GATE — NON-SKIPPABLE.** This task was requested by the user in the current conversation. It MUST NOT be closed by walking around it, by declaring it "verified inline", or by substituting a cheaper check. Close only after every item in `acceptanceCriteria` has been re-validated independently, with output captured.

**Files:** none

**Acceptance Criteria:**
- [ ] the user has said yes to stopping the ops bot and deleting its saved token on the Mac
- [ ] `ops_archive.py archive` printed the archive path; no process runs `bridge.js` on the old folder, and the folder is still absent five minutes later
- [ ] spec acceptance 6: with the ops bridge stopped, the web board lists every project and `/status` answers in two projects' channels
- [ ] the archive has no `.env`

**Verify:** `test ! -e ~/.local/state/agent-board/discord/_ops && ls -d ~/.local/state/agent-board/archive/ops-* && test -z "$(find ~/.local/state/agent-board/archive -name .env)"`

**Constraints:**

- **Run** `python3 tools/ops_archive.py archive --dry-run --main ~/agent-board`, show the user what it lists, and get the yes.
- **Run it** without `--dry-run`, wait five minutes, run Verify and the acceptance checks.

```json:metadata
{"files": [], "verifyCommand": "test ! -e ~/.local/state/agent-board/discord/_ops && ls -d ~/.local/state/agent-board/archive/ops-* && test -z \"$(find ~/.local/state/agent-board/archive -name .env)\"", "acceptanceCriteria": ["the user has said yes to stopping the ops bot and deleting its saved token on the Mac", "`ops_archive.py archive` printed the archive path; no process runs `bridge.js` on the old folder, and the folder is still absent five minutes later", "spec acceptance 6: with the ops bridge stopped, the web board lists every project and `/status` answers in two projects' channels", "the archive has no `.env`"], "modelTier": "frontier", "userGate": true, "tags": ["user-gate"], "leadOnly": true}
```

### Task 30: User gate: make the first three spares (lead)

**Goal:** `tmux-ctl discord spare list` shows `spare-1`, `spare-2` and `spare-3` as `ok`.

> **USER-ORDERED GATE — NON-SKIPPABLE.** This task was requested by the user in the current conversation. It MUST NOT be closed by walking around it, by declaring it "verified inline", or by substituting a cheaper check. Close only after every item in `acceptanceCriteria` has been re-validated independently, with output captured.

**Files:** none

**Acceptance Criteria:**
- [ ] the user is at the Mac and has said yes to the three names, Discord's developer terms and the invite with its permissions
- [ ] made by following `agent-board:new-bot`; the user does only the captchas and the tokens
- [ ] `spare list` prints three `ok` lines and `3 left`; the reminder is gone from the pinned board
- [ ] a step of the skill that did not work as written is corrected in the skill, in the docs PR of Task 31

**Verify:** `tmux-ctl discord spare list | grep -x '3 left'`

**Steps:**

- [ ] **Step 1: The lead loads `agent-board:new-bot`** and follows it for the three bots.
- [ ] **Step 2: Run Verify** and look at the pinned board.

```json:metadata
{"files": [], "verifyCommand": "tmux-ctl discord spare list | grep -x '3 left'", "acceptanceCriteria": ["the user is at the Mac and has said yes to the three names, Discord's developer terms and the invite with its permissions", "made by following `agent-board:new-bot`; the user does only the captchas and the tokens", "`spare list` prints three `ok` lines and `3 left`; the reminder is gone from the pinned board", "a step of the skill that did not work as written is corrected in the skill, in the docs PR of Task 31"], "modelTier": "standard", "userGate": true, "tags": ["user-gate"], "leadOnly": true}
```

### Task 31: User gate: phone run with a spare (lead)

**Goal:** From the phone, with nobody at the Mac, `/new-project` with a spare ends with the new lead's hello in a private channel, and the user filled in only the form.

> **USER-ORDERED GATE — NON-SKIPPABLE.** This task was requested by the user in the current conversation. It MUST NOT be closed by walking around it, by declaring it "verified inline", or by substituting a cheaper check. Close only after every item in `acceptanceCriteria` has been re-validated independently, with output captured.

**Files:**
- Create: `docs/superpowers/reports/2026-12-31-s4-d3-live-run.md`

**Acceptance Criteria:**
- [ ] the `agent-board` tmux session's state (open or closed) is noted; the user fills in the form on the phone and does nothing else
- [ ] all seven steps are done, the hello message is in the new channel, and another member of the server cannot see it (the channel's permissions deny View Channel to everyone)
- [ ] the bot has the project's name, or the card says it is still `spare-N`
- [ ] the pinned board and `spare list` show one spare fewer
- [ ] a search for the new bot's token over the whole state folder, the bridge and board logs and the feed finds it in the project's `.env` only; the script reads the token from that file, prints the number of files searched and the matching paths, never the token
- [ ] the report has the section `## With a spare` with the line `Result: pass` and the time each step took

**Verify:** `awk '/^## With a spare$/{s=1;next} /^## /{s=0} s' docs/superpowers/reports/2026-12-31-s4-d3-live-run.md | grep -x 'Result: pass'`

**Steps:**

- [ ] **Step 1: Ask the user** for a test project name and a moment away from the Mac.
- [ ] **Step 2: Watch without helping**, then run the checks and write the section. A failure goes to a fix on a new branch, and this task is run again. The report of Tasks 31 and 32 reaches `main` through one docs PR after Task 32.

```json:metadata
{"files": ["docs/superpowers/reports/2026-12-31-s4-d3-live-run.md"], "verifyCommand": "awk '/^## With a spare$/{s=1;next} /^## /{s=0} s' docs/superpowers/reports/2026-12-31-s4-d3-live-run.md | grep -x 'Result: pass'", "acceptanceCriteria": ["the `agent-board` tmux session's state (open or closed) is noted; the user fills in the form on the phone and does nothing else", "all seven steps are done, the hello message is in the new channel, and another member of the server cannot see it (the channel's permissions deny View Channel to everyone)", "the bot has the project's name, or the card says it is still `spare-N`", "the pinned board and `spare list` show one spare fewer", "a search for the new bot's token over the whole state folder, the bridge and board logs and the feed finds it in the project's `.env` only; the script reads the token from that file, prints the number of files searched and the matching paths, never the token", "the report has the section `## With a spare` with the line `Result: pass` and the time each step took"], "modelTier": "standard", "userGate": true, "tags": ["user-gate"], "leadOnly": true, "requireEvidenceTokens": [["spare"], ["hello"]]}
```

### Task 32: User gate: phone run without a spare (lead)

**Goal:** From the phone, with no spare left, `/new-project` ends with the new lead's hello in a private channel, with the captcha and the token done on the phone.

> **USER-ORDERED GATE — NON-SKIPPABLE.** This task was requested by the user in the current conversation. It MUST NOT be closed by walking around it, by declaring it "verified inline", or by substituting a cheaper check. Close only after every item in `acceptanceCriteria` has been re-validated independently, with output captured.

**Files:**
- Modify: `docs/superpowers/reports/2026-12-31-s4-d3-live-run.md`

**Acceptance Criteria:**
- [ ] the two spares left are set aside for the run (their folders moved out of `_spare/` with the user's yes, and back afterwards), and `spare list` prints `0 left`
- [ ] the card says `No spare bot left.` and the user finishes on the phone, with nothing done at the Mac
- [ ] all seven steps are done and the hello message is in the private channel
- [ ] the token search of Task 31 passes for this bot, and for the first one again
- [ ] the pasted-token folder is empty; afterwards `spare list` prints `2 left`
- [ ] the report has the section `## Without a spare` with the line `Result: pass`

**Verify:** `awk '/^## Without a spare$/{s=1;next} /^## /{s=0} s' docs/superpowers/reports/2026-12-31-s4-d3-live-run.md | grep -x 'Result: pass'`

**Steps:**

- [ ] **Step 1: Set the spares aside**, then the user runs `/new-project` on the phone with a second test name.
- [ ] **Step 2: Run the checks**, put the spares back, write the section.

```json:metadata
{"files": ["docs/superpowers/reports/2026-12-31-s4-d3-live-run.md"], "verifyCommand": "awk '/^## Without a spare$/{s=1;next} /^## /{s=0} s' docs/superpowers/reports/2026-12-31-s4-d3-live-run.md | grep -x 'Result: pass'", "acceptanceCriteria": ["the two spares left are set aside for the run (their folders moved out of `_spare/` with the user's yes, and back afterwards), and `spare list` prints `0 left`", "the card says `No spare bot left.` and the user finishes on the phone, with nothing done at the Mac", "all seven steps are done and the hello message is in the private channel", "the token search of Task 31 passes for this bot, and for the first one again", "the pasted-token folder is empty; afterwards `spare list` prints `2 left`", "the report has the section `## Without a spare` with the line `Result: pass`"], "modelTier": "standard", "userGate": true, "tags": ["user-gate"], "leadOnly": true, "requireEvidenceTokens": [["0 left", "No spare"], ["hello"]]}
```

### Task 33: User gate: remove the test projects (lead)

**Goal:** The two test projects, their bots, channels and folders are gone.

> **USER-ORDERED GATE — NON-SKIPPABLE.** This task was requested by the user in the current conversation. It MUST NOT be closed by walking around it, by declaring it "verified inline", or by substituting a cheaper check. Close only after every item in `acceptanceCriteria` has been re-validated independently, with output captured.

**Files:** none

**Acceptance Criteria:**
- [ ] the user has said yes to a list that names each session, folder, state folder, channel and bot application to delete
- [ ] the leads, engines and bridges of the two test projects are stopped by project, and no other session is touched
- [ ] `tmux ls`, `~/`, `discord/`, `newproject/` and the web board no longer show either project, and both channels are gone from the server
- [ ] the user deleted the two applications in the Developer Portal, or keeps one of the bots and says so

**Verify:** `test -n "$TEST_PROJECTS" && test -z "$(ls ~/.local/state/agent-board/discord ~/.local/state/agent-board/newproject | grep -E "^(${TEST_PROJECTS})(\.json)?$")"`

**Steps:**

- [ ] **Step 1: Write the list and ask.** Then delete exactly what is on it.
- [ ] **Step 2: Run Verify** with `TEST_PROJECTS='<name1>|<name2>'` exported.

```json:metadata
{"files": [], "verifyCommand": "test -n \"$TEST_PROJECTS\" && test -z \"$(ls ~/.local/state/agent-board/discord ~/.local/state/agent-board/newproject | grep -E \"^(${TEST_PROJECTS})(\\.json)?$\")\"", "acceptanceCriteria": ["the user has said yes to a list that names each session, folder, state folder, channel and bot application to delete", "the leads, engines and bridges of the two test projects are stopped by project, and no other session is touched", "`tmux ls`, `~/`, `discord/`, `newproject/` and the web board no longer show either project, and both channels are gone from the server", "the user deleted the two applications in the Developer Portal, or keeps one of the bots and says so"], "modelTier": "standard", "userGate": true, "tags": ["user-gate"], "leadOnly": true}
```

### Task 34: User gate: delete the ops channels and app (lead)

**Goal:** `#approvals`, `#command-center` and the ops application no longer exist in Discord.

> **USER-ORDERED GATE — NON-SKIPPABLE.** This task was requested by the user in the current conversation. It MUST NOT be closed by walking around it, by declaring it "verified inline", or by substituting a cheaper check. Close only after every item in `acceptanceCriteria` has been re-validated independently, with output captured.

**Files:** none

**Acceptance Criteria:**
- [ ] at least one day of use has passed since Task 29, with no alert or command the user missed
- [ ] the user says yes at that moment, not from an earlier message
- [ ] both channels and the application are deleted (the application by the user, in the Developer Portal), and the server's channel list, read with the `agent-board` bot, holds neither name
- [ ] the user has decided whether the archive folder stays

**Verify:** `python3 -c "import sys,json;sys.path.insert(0,'board');import newproject as n,tc_env;d=tc_env.discord_dir('agent-board');g=json.load(open(d/'bridge-state.json'))['guild_id'];c,l=n._http('GET',f'/guilds/{g}/channels',n._env_token('agent-board'));names={x['name'] for x in l or []};assert c==200 and names and not names&{'approvals','command-center'};print('gone')"`

**Steps:**

- [ ] **Step 1: Ask the user** a day after Task 29, naming the two channels and the application.
- [ ] **Step 2: Delete, then check** the channel list and the web board.

```json:metadata
{"files": [], "verifyCommand": "python3 -c \"import sys,json;sys.path.insert(0,'board');import newproject as n,tc_env;d=tc_env.discord_dir('agent-board');g=json.load(open(d/'bridge-state.json'))['guild_id'];c,l=n._http('GET',f'/guilds/{g}/channels',n._env_token('agent-board'));names={x['name'] for x in l or []};assert c==200 and names and not names&{'approvals','command-center'};print('gone')\"", "acceptanceCriteria": ["at least one day of use has passed since Task 29, with no alert or command the user missed", "the user says yes at that moment, not from an earlier message", "both channels and the application are deleted (the application by the user, in the Developer Portal), and the server's channel list, read with the `agent-board` bot, holds neither name", "the user has decided whether the archive folder stays"], "modelTier": "standard", "userGate": true, "tags": ["user-gate"], "leadOnly": true}
```
