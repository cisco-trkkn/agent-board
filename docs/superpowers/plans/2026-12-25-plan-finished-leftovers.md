# Plan Finished Leftovers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The board announces a finished plan once, also across its restarts, and never takes a session of another tmux server for a project's lead.

**Architecture:** `lead_entry` keeps its window and pane match and also requires that the entry's process runs in that pane; a small module, `board/proctree.py`, asks the kernel for one parent at a time. The notifier's announced set gets a file that it writes before a post goes out and reads at start; only the running board passes that file, so nothing else can write it.

**Tech Stack:** Python 3 standard library (`ctypes` for macOS `libproc`), zsh tests with scratch tmux servers.

**Spec:** `docs/superpowers/specs/2026-12-23-plan-finished-leftovers-design.md`

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-23-plan-finished-leftovers-design.md",
 "base": "db5467b8a4b9f51b50c97e0594fee17b5b6beeeb",
 "refreshed_from": {"base": "5203844ad1703b4b4a36c6347e2302d08fbee255", "stale_paths": ["board/overview.py", "board/paneclass.py", "board/server.py", "board/tc_env.py", "board/tests/test_overview.py", "docs/ARCHITECTURE.md", "tools/tests/all.zsh"]},
 "depends_on": [],
 "writes": [
  {
   "path": "board/proctree.py",
   "mode": "create"
  },
  {
   "path": "board/planview.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_lead_entry.py",
   "mode": "create"
  },
  {
   "path": "board/tests/test_planview.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_overview.py",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_handoff_state.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_lead_entry_servers.zsh",
   "mode": "create"
  },
  {
   "path": "board/overview.py",
   "mode": "modify"
  },
  {
   "path": "board/notify.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_notify_announced.py",
   "mode": "create"
  },
  {
   "path": "board/server.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_server_heartbeat.py",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_board_restart_plan_done.zsh",
   "mode": "create"
  },
  {
   "path": "docs/ARCHITECTURE.md",
   "mode": "modify"
  },
  {
   "path": "board/tests/bench_overview.py",
   "mode": "create"
  },
  {
   "path": "docs/superpowers/notes/2026-12-25-plan-finished-leftovers-latency.md",
   "mode": "create"
  }
 ],
 "reads": [
  "board/tc_env.py",
  "board/paneclass.py",
  "tools/tests/lib.zsh",
  "tools/tests/all.zsh"
 ],
 "produces": [
  "board/proctree.py: parent(pid), runs_under(pid, top)",
  "notify.Notifier(store=path)",
  "notify.announced_path()",
  "plan.file in the overview"
 ],
 "consumes": [],
 "tests": [
  "board/tests/test_lead_entry.py",
  "board/tests/test_notify_announced.py",
  "board/tests/test_planview.py",
  "board/tests/test_overview.py",
  "board/tests/test_server_heartbeat.py",
  "tools/tests/test_lead_entry_servers.zsh",
  "tools/tests/test_board_restart_plan_done.zsh",
  "tools/tests/test_handoff_state.zsh"
 ]
}
```

## Global Constraints

- Runner: the engine. Six tasks carry a generated patch that applies in task order on the base commit.
- No file in `docs/superpowers/improve/protected.txt` is edited.
- Tests and the measurement never touch the live tmux server, the board on :7700, `~/.claude`, `~/.local/state/agent-board` or Discord: scratch tmux servers start with `-f /dev/null`, HOME and `TC_STATE` are temp dirs.
- Every task commits only its own files, with the subject its commit step names, and ends the message with the attribution trailer the harness specifies.
- **Overview latency** (Tasks 6 and 7): the time of one uncached `GET /api/overview` on an ephemeral board running the code under test. The two sides take turns, 40 GETs each after 3 warm-ups. **Slower** means that the median of the pairs' differences is over 5 % of the base's median and at least 65 % of the pairs are slower. The load average is printed with it.

**User decisions (already made):**
- The design is approved: "approved by the user on 2026-12-23 (Discord)" (spec, Status), with both recommended approaches.
- This spec runs before S3 b (planner brief, "the user decided on 2026-12-25 that these four specs run first"). S3 b has since been merged (see the refresh section); nothing here depends on the order.

## Planner's calls

1. **The file is `plans-announced.json` in `~/.local/state/agent-board/`** (`tc_env.agent_base()`; `$TC_STATE` when set), beside the feed. The project's docs use "state dir" for `$TMPDIR/tmux-ctl-<uid>`, which a reboot may empty; a reboot restarts the board too, so the announced names would be lost there.
2. **The parent of a process is read from the kernel, not from a `ps` listing.** The first version ran one `ps -A` per overview, and the overview's median went from 361 to 472 ms (2026-12-30, load 8 to 10): that fails "not measurably slower". `libproc` (macOS) and `/proc` (Linux) start no process; with them the pairs' median difference was -10 and -5 ms in two runs. `ps -o ppid=` stays as the fallback for a system where the direct read gives a wrong answer for the board's own process.
3. **In tests** the kernel read is replaced by patching `proctree._read` with a table; four tests use real processes, and Task 2 uses two real tmux servers.
4. **Plans finished at first sight are saved too**, not only the posted ones: they are in the announced set today.
5. **An entry holds the plan's path and the project's root**, so the check at load works before the first overview. The overview's plan therefore carries `file` (Task 3). A plan file in a removed worktree still counts when the repo has a plan of that name.
6. **Only `server.py`'s `__main__` block passes the store.** A test that imports the server gets a notifier with none.
7. `Notifier` keeps announcing when the file cannot be written: it logs a line and tries again at the next overview.

## Known limits (from the spec, no task changes them)

- An entry is removed when its plan file exists neither at its path nor in the project's folder. A plan merged by pull request whose worktree is gone, while the local checkout has not pulled it, is such a case: after a restart its finished list could be announced again. The spec asks for the removal; see the message to the lead.
- After a lead's process has died, its leftover sessions entry no longer matches, so the board shows the plan's file instead of the dead lead's list.
- A `claude` started inside the lead's own pane runs under that pane, so it still counts as today: the newest entry wins.

## Done-when map

| Spec, "Done when" | Task and check |
|---|---|
| three recon cases silent after a restart; a new plan posts once | 4 `RestartTest`; 5 with a real board that re-executes itself |
| scratch server's newer entry not taken, also with the same session name | 1 `LeadEntryTest`; 2 with two real servers |
| the real lead is, with `lead --continue` and through a web session | 2 |
| no test writes the real state directory | 4 `test_a_notifier_without_a_store_writes_nothing`; 5 `test_an_imported_server_has_no_store`; 7 checks that the real file does not exist |
| the overview is not measurably slower | 6, 7 |

## Refreshed against `main` on 2026-12-31

- Base is now `db5467b8`. All six patches applied to it without a conflict; they are regenerated here, so their line numbers and index lines are that commit's. No added or removed line changed.
- `s3-b-design`, which this section used to compare with, is merged and part of the base. `board/server.py` changes at line 239 and in the `__main__` block (line 1447).
- The ops bot is gone from `main`, and `board/tests/test_discord_ops.py` with it. Task 7 runs `board/test_discord_views` in its place: `board/discord_views.py` now gets the lead's session and pid from the overview's tick.
- `board/test_dream` got much slower on `main`, so Task 7's Verify sets `TC_TEST_BUDGET`. The time budget is no criterion of this plan; a failed job still fails the command.

## For the lead after the merge

- The live board re-executes itself when local `main` gets the change. The first start finds no file, so for that one restart the old behaviour holds. Nothing has to be installed or restarted by hand.

## Review Focus

Each line has its test in the task that owns the code.

1. A reboot empties `$TMPDIR`: the announced plans must survive it (Task 4, `test_the_file_is_in_the_persistent_state_dir`).
2. The lead crashed and left its sessions entry: a dead process is nobody's lead (Task 1, `test_the_entry_of_a_process_that_is_gone_is_not_taken`).
3. The plan's worktree was removed after the merge: the plan is still known (Task 4, `test_a_plan_whose_worktree_is_gone_counts_when_the_repo_has_it`).
4. The store cannot be written: the post still goes out (Task 4, `test_a_store_that_cannot_be_written_still_posts`).
5. The same plan name in two projects: each is announced (Task 4, `test_the_same_name_in_another_project_posts`).

---


### Task 1: the lead's process must run in its pane

**Goal:** `lead_entry` takes a sessions entry only when its process is the pane's own process or runs under it, without starting a process for the check.

**Files:**
- Create: `board/proctree.py`
- Modify: `board/planview.py`
- Create: `board/tests/test_lead_entry.py`
- Modify: `board/tests/test_planview.py`
- Modify: `board/tests/test_overview.py`
- Modify: `tools/tests/test_handoff_state.zsh`

**Acceptance Criteria:**
- [ ] a newer entry with the same session name, window and pane numbers whose process is not under the pane is not taken; the real lead beside it is
- [ ] the pane's own process and any descendant of it match; a gone process, an unreadable parent, a cycle, a missing or non-integer pid and a tmux answer without a pane pid give ("", 0, 0)
- [ ] `proctree.parent` reads the parent without `ps` on macOS and Linux (`_read` is not `_ps`), and `ps` gives the same answer

**Verify:** `python3 -m unittest board/tests/test_lead_entry.py board/tests/test_planview.py board/tests/test_overview.py && zsh tools/tests/test_handoff_state.zsh` → `OK`, then `ALL PASS`

**Steps:**

- [ ] **Step 1: Apply the patch below** with `git apply`. It is the task's complete code and tests.
- [ ] **Step 2: Run the Verify command.** Before the code change, `test_lead_entry.py` cannot import `proctree`. With `proctree.py` in place and `planview.py` unchanged, 4 of its 12 tests fail (run on 2026-12-30). The gone-process, unreadable-parent and cycle tests pass there by accident, because the old code does not split the pane pid from tmux's answer; they fail when only the `runs_under` condition is dropped, the mutation named above each.

  The fakes in `test_planview.py` and `test_overview.py` and the entry in `test_handoff_state.zsh` get a pane pid because `lead_entry` now asks tmux for `#{pane_pid}` too. No assertion of an existing test changes.
- [ ] **Step 3: Commit**

```bash
git add board/proctree.py board/planview.py board/tests/test_lead_entry.py board/tests/test_planview.py board/tests/test_overview.py tools/tests/test_handoff_state.zsh
git commit -m "fix(board): the lead's process must run in its pane" -- board/proctree.py board/planview.py board/tests/test_lead_entry.py board/tests/test_planview.py board/tests/test_overview.py tools/tests/test_handoff_state.zsh
```

End the message with the attribution trailer your harness specifies.

**Patch:**

````diff
diff --git a/board/planview.py b/board/planview.py
index afbd2281..080faafd 100644
--- a/board/planview.py
+++ b/board/planview.py
@@ -15,7 +15,7 @@ import sys
 from pathlib import Path
 
 sys.path.insert(0, str(Path(__file__).resolve().parent))  # python3 -I does not add the script dir
-import paneclass, tc_env  # noqa: E402,F401
+import paneclass, proctree, tc_env  # noqa: E402,F401
 
 ERRORS = (OSError, ValueError, RuntimeError, subprocess.SubprocessError)
 STATUSES = ("completed", "in_progress", "pending")
@@ -28,17 +28,21 @@ def _id_key(i):
 
 
 def lead_session(session, home, tmux):
-    """sessionId of the claude in `=<session>:claude`: the sessions entry whose tmux ends with <window_id>.<pane_id>."""
+    """sessionId of the claude in `=<session>:claude` (lead_entry)."""
     return lead_entry(session, home, tmux)[0]
 
 
 def lead_entry(session, home, tmux):
-    """(sessionId, pid, startedAt ms) of that sessions entry; ("", 0, 0) when there is none."""
+    """(sessionId, pid, startedAt ms) of the newest sessions entry whose tmux ends with the pane's <window_id>.<pane_id> and
+    whose pid is the pane's own process or runs under it; ("", 0, 0) when there is none. Window and pane numbers repeat
+    between tmux servers, the process does not."""
     try:
-        pane = tmux("display", "-p", "-t", f"={session}:claude", "#{window_id}.#{pane_id}").strip()
+        pane = tmux("display", "-p", "-t", f"={session}:claude", "#{window_id}.#{pane_id} #{pane_pid}").strip()
+        pane, _, top = pane.partition(" ")
+        top = int(top or 0)
     except ERRORS:
         return "", 0, 0
-    if not pane:
+    if not pane or not top:
         return "", 0, 0
     best = (-1, "", 0, 0)
     for f in sorted((Path(home) / "sessions").glob("*.json")):
@@ -46,7 +50,7 @@ def lead_entry(session, home, tmux):
             e = json.loads(f.read_text())
             if str(e.get("tmux", "")).endswith(pane) and e.get("sessionId"):
                 upd = e.get("updatedAt") or 0
-                if upd > best[0]:
+                if upd > best[0] and proctree.runs_under(e.get("pid"), top):
                     best = (upd, str(e["sessionId"]), e.get("pid") if isinstance(e.get("pid"), int) else 0,
                             e.get("startedAt") if isinstance(e.get("startedAt"), (int, float)) else 0)
         except (ERRORS + (AttributeError, TypeError)):
diff --git a/board/proctree.py b/board/proctree.py
new file mode 100644
index 00000000..e04b5da0
--- /dev/null
+++ b/board/proctree.py
@@ -0,0 +1,63 @@
+"""proctree: does a process run under another one? Asks the kernel for one parent at a time (libproc on macOS, /proc on
+Linux), so a check starts no process: a `ps` listing costs the overview about 100 ms (measured 2026-12-30). A system where
+the direct read does not answer right for this very process uses `ps -o ppid=`."""
+import ctypes
+import os
+import subprocess
+import sys
+
+PROC_PIDTBSDINFO, BSDINFO_SIZE, PPID_AT = 3, 136, 4   # sys/proc_info.h: struct proc_bsdinfo, pbi_ppid is the fifth uint32
+
+
+def _darwin():
+    lib = ctypes.CDLL("/usr/lib/libproc.dylib")
+
+    def read(pid):
+        buf = (ctypes.c_uint32 * (BSDINFO_SIZE // 4))()
+        n = lib.proc_pidinfo(pid, PROC_PIDTBSDINFO, ctypes.c_uint64(0), buf, BSDINFO_SIZE)
+        return buf[PPID_AT] if n == BSDINFO_SIZE else 0
+    return read
+
+
+def _linux():
+    def read(pid):
+        with open(f"/proc/{pid}/stat", encoding="utf-8", errors="replace") as f:
+            return int(f.read().rpartition(")")[2].split()[1])   # the name in parentheses may hold spaces and parentheses
+    return read
+
+
+def _ps(pid):
+    out = subprocess.run(["ps", "-o", "ppid=", "-p", str(pid)], capture_output=True, text=True, timeout=5).stdout
+    return int(out.strip() or 0)
+
+
+def _pick():
+    try:
+        read = {"darwin": _darwin, "linux": _linux}[sys.platform]()
+        if read(os.getpid()) == os.getppid():
+            return read
+    except (KeyError, OSError, ValueError, IndexError, AttributeError):
+        pass
+    return _ps
+
+
+_read = _pick()
+
+
+def parent(pid):
+    """The parent's pid; 0 when there is none, the process is gone or it cannot be read."""
+    try:
+        return _read(pid)
+    except (OSError, ValueError, IndexError, OverflowError, ctypes.ArgumentError, subprocess.SubprocessError):
+        return 0
+
+
+def runs_under(pid, top, parent=parent):
+    """pid is top or a descendant of it. False when a parent on the way cannot be read."""
+    seen = set()
+    while isinstance(pid, int) and not isinstance(pid, bool) and pid > 0 and pid not in seen:
+        if pid == top:
+            return True
+        seen.add(pid)
+        pid = parent(pid)
+    return False
diff --git a/board/tests/test_lead_entry.py b/board/tests/test_lead_entry.py
new file mode 100644
index 00000000..0b9e86dc
--- /dev/null
+++ b/board/tests/test_lead_entry.py
@@ -0,0 +1,100 @@
+# tier: fast
+"""planview.lead_entry: the sessions entry whose window and pane match AND whose process runs in that pane. Window and pane
+numbers repeat between tmux servers, so a newer entry of another server must not win. No tmux runs here."""
+import json
+import os
+import subprocess
+import sys
+import tempfile
+import unittest
+from pathlib import Path
+from unittest import mock
+
+sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
+import planview  # noqa: E402
+import proctree  # noqa: E402
+
+# the pane's shell 500 -> launcher 510 -> claude 520; another server's shell 900 -> claude 920; 1 is launchd
+PARENTS = {1: 0, 500: 1, 510: 500, 520: 510, 900: 1, 920: 900}
+LEAD = {"sessionId": "lead", "pid": 520, "tmux": "proj:@1.%1", "updatedAt": 10, "startedAt": 7}
+OTHER = {"sessionId": "other", "pid": 920, "tmux": "proj:@1.%1", "updatedAt": 99, "startedAt": 8}
+
+
+class LeadEntryTest(unittest.TestCase):
+    def setUp(self):
+        td = tempfile.TemporaryDirectory()
+        self.addCleanup(td.cleanup)
+        self.home = Path(td.name)
+        (self.home / "sessions").mkdir()
+
+    def entry(self, *entries, pane="@1.%1 500\n", parents=PARENTS):
+        for i, e in enumerate(entries):
+            (self.home / "sessions" / f"{i}.json").write_text(json.dumps(e))
+        with mock.patch.object(proctree, "_read", lambda pid: parents.get(pid, 0)):
+            return planview.lead_entry("proj", self.home, lambda *a, **k: pane)
+
+    # mutation: drop the process check -> "other" (the newer entry) wins
+    def test_newer_entry_of_another_server_with_the_same_session_name_is_not_taken(self):
+        self.assertEqual(self.entry(LEAD, OTHER), ("lead", 520, 7))
+
+    # mutation: drop the process check -> ("other", 920, 8)
+    def test_no_lead_here_is_not_found_even_when_another_server_matches(self):
+        self.assertEqual(self.entry(OTHER), ("", 0, 0))
+
+    # mutation: accept only descendants -> ("", 0, 0)
+    def test_the_panes_own_process_is_taken(self):
+        self.assertEqual(self.entry({**LEAD, "pid": 500}), ("lead", 500, 7))
+
+    # mutation: drop the process check -> ("dead", 777, 9)
+    def test_the_entry_of_a_process_that_is_gone_is_not_taken(self):
+        self.assertEqual(self.entry({**LEAD, "sessionId": "dead", "pid": 777, "startedAt": 9}), ("", 0, 0))
+
+    # mutation: treat parent 0 as "cannot tell, accept" -> "lead"
+    def test_an_unreadable_parent_is_not_found(self):
+        self.assertEqual(self.entry(LEAD, parents={}), ("", 0, 0))
+
+    # mutation: compare int(pid) -> an exception for None
+    def test_an_entry_without_a_usable_pid_is_skipped(self):
+        self.assertEqual(self.entry({**OTHER, "pid": None}, {**OTHER, "pid": "500"}, {**OTHER, "pid": True}, LEAD), ("lead", 520, 7))
+
+    # mutation: drop the seen set -> the walk never ends
+    def test_a_cycle_in_the_table_ends(self):
+        self.assertEqual(self.entry(LEAD, parents={520: 510, 510: 520}), ("", 0, 0))
+
+    # mutation: int() without a guard -> ValueError
+    def test_tmux_answers_without_a_pane_pid(self):
+        for pane in ("", "\n", "@1.%1\n", "@1.%1 x\n"):
+            with self.subTest(pane=pane):
+                self.assertEqual(self.entry(LEAD, pane=pane), ("", 0, 0))
+
+
+class ProctreeTest(unittest.TestCase):
+    # mutation: read another field of the struct (PPID_AT = 3, the pid) -> _pick falls back to ps and the second line fails
+    def test_the_real_read_names_the_parent_without_ps(self):
+        self.assertEqual(proctree.parent(os.getpid()), os.getppid())
+        self.assertIsNot(proctree._read, proctree._ps)
+
+    def test_ps_gives_the_same_answer(self):
+        self.assertEqual(proctree._ps(os.getpid()), os.getppid())
+
+    def test_a_real_grandchild_runs_under_this_process_and_not_the_reverse(self):
+        p = subprocess.Popen(["/bin/sh", "-c", "sleep 30 & echo $!; wait"], stdout=subprocess.PIPE, text=True)
+        self.addCleanup(p.stdout.close)
+        self.addCleanup(p.wait)
+        self.addCleanup(p.kill)
+        kid = int(p.stdout.readline())
+        self.addCleanup(os.kill, kid, 9)
+        self.assertTrue(proctree.runs_under(kid, os.getpid()))
+        self.assertFalse(proctree.runs_under(os.getpid(), kid))
+
+    # mutation: let the error through -> an exception
+    def test_a_gone_process_or_a_failing_read_has_no_parent(self):
+        p = subprocess.Popen(["/usr/bin/true"])
+        p.wait()
+        self.assertEqual(proctree.parent(p.pid), 0)
+        with mock.patch.object(proctree, "_read", side_effect=OSError("no")):
+            self.assertFalse(proctree.runs_under(5, 1))
+
+
+if __name__ == "__main__":
+    unittest.main()
diff --git a/board/tests/test_overview.py b/board/tests/test_overview.py
index b8c6e205..8075ffd5 100644
--- a/board/tests/test_overview.py
+++ b/board/tests/test_overview.py
@@ -27,12 +27,15 @@ FIX = Path(__file__).resolve().parent / "fixtures" / "planview"
 NOW = 1_800_000_000.0
 
 
+PANE_PIDS = {"@80.%82": 1001, "@81.%83": 1002}   # the fixtures' leads are their pane's own process
+
+
 def fake_tmux(claude_pane="@80.%82", windows=(("claude", "%82"), ("✦ parse", "%90"))):
     def run(*args, check=False):
         if args[0] == "display" and "session_group" in args[-1]:
             return "proj\n"
         if args[0] == "display" and "#{window_id}.#{pane_id}" in args[-1]:
-            return claude_pane + "\n"
+            return f"{claude_pane} {PANE_PIDS.get(claude_pane, 1)}\n"
         if args[0] == "list-windows":
             return "".join(f"{n}\t{p}\n" for n, p in windows)
         raise AssertionError(args)
diff --git a/board/tests/test_planview.py b/board/tests/test_planview.py
index 23dbb49e..f4372f64 100644
--- a/board/tests/test_planview.py
+++ b/board/tests/test_planview.py
@@ -17,6 +17,9 @@ SID1 = "11111111-1111-1111-1111-111111111111"
 SID2 = "22222222-2222-2222-2222-222222222222"
 
 
+PANE_PIDS = {"@80.%82": 1001, "@81.%83": 1002}   # the fixtures' leads are their pane's own process
+
+
 def fake_tmux(claude_pane="@80.%82", windows=(("claude", "%82"), ("✦ parse", "%90")), status=None, group=""):
     status = status or {}
 
@@ -24,7 +27,7 @@ def fake_tmux(claude_pane="@80.%82", windows=(("claude", "%82"), ("✦ parse", "
         if args[0] == "display" and "session_group" in args[-1]:
             return (group or "proj") + "\n"
         if args[0] == "display" and "#{window_id}.#{pane_id}" in args[-1]:
-            return claude_pane + "\n"
+            return f"{claude_pane} {PANE_PIDS.get(claude_pane, 1)}\n"
         if args[0] == "list-windows":
             return "".join(f"{n}\t{p}\n" for n, p in windows)
         raise AssertionError(args)
@@ -323,11 +326,11 @@ class TestCli(unittest.TestCase):
             tdir = tmp / ".claude" / "tasks" / "session-cccccccc"
             tdir.mkdir(parents=True)
             (tmp / ".claude" / "sessions" / "1.json").write_text(json.dumps(
-                {"sessionId": "cccccccc-0000-0000-0000-000000000000", "tmux": "proj:@7.%8", "updatedAt": 1}))
+                {"sessionId": "cccccccc-0000-0000-0000-000000000000", "pid": 4242, "tmux": "proj:@7.%8", "updatedAt": 1}))
             (tdir / "1.json").write_text(json.dumps({"id": "1", "subject": "real default", "status": "in_progress", "owner": ""}))
             shim = tmp / "tmux-shim"
             shim.write_text("#!/bin/sh\nfor a in \"$@\"; do case \"$a\" in\n"
-                            "display) case \"$*\" in *session_group*) echo proj;; *) echo @7.%8;; esac; exit 0;;\n"
+                            "display) case \"$*\" in *session_group*) echo proj;; *) echo @7.%8 4242;; esac; exit 0;;\n"
                             "list-windows) printf 'claude\\t%%8\\n'; exit 0;; esac; done\nexit 1\n")
             shim.chmod(0o755)
             env = {"PATH": os.environ["PATH"], "HOME": str(tmp), "TC_STATE": str(tmp / "state"), "TC_TMUX": str(shim)}
diff --git a/tools/tests/test_handoff_state.zsh b/tools/tests/test_handoff_state.zsh
index 489e513e..8f7cc3aa 100644
--- a/tools/tests/test_handoff_state.zsh
+++ b/tools/tests/test_handoff_state.zsh
@@ -24,8 +24,9 @@ EOF
 chmod +x "$TT_DIR/fakectl"
 
 pane="$(tt display -p -t '=tt:claude' '#{window_id}.#{pane_id}')"
+lead="$(tt display -p -t '=tt:claude' '#{pane_pid}')"
 tasks="$CLAUDE_CONFIG_DIR/tasks/session-abcdef12"; mkdir -p "$CLAUDE_CONFIG_DIR/sessions" "$tasks"
-print -r -- "{\"sessionId\":\"abcdef12-0000\",\"pid\":1,\"startedAt\":0,\"updatedAt\":1,\"tmux\":\"$pane\"}" > "$CLAUDE_CONFIG_DIR/sessions/1.json"
+print -r -- "{\"sessionId\":\"abcdef12-0000\",\"pid\":$lead,\"startedAt\":0,\"updatedAt\":1,\"tmux\":\"$pane\"}" > "$CLAUDE_CONFIG_DIR/sessions/1.json"
 cat > "$tasks/1.json" <<'EOF'
 {"id":"1","subject":"Plan & run: docs/superpowers/specs/a-design.md","status":"in_progress","metadata":{"queue":{"batch":"b1","position":1},"worktree":".claude/worktrees/ctx","branch":"ctx","plan":"docs/superpowers/plans/2026-12-04-ctx.md"}}
 EOF
````

```json:metadata
{"files": ["board/proctree.py", "board/planview.py", "board/tests/test_lead_entry.py", "board/tests/test_planview.py", "board/tests/test_overview.py", "tools/tests/test_handoff_state.zsh"], "verifyCommand": "python3 -m unittest board/tests/test_lead_entry.py board/tests/test_planview.py board/tests/test_overview.py && zsh tools/tests/test_handoff_state.zsh", "acceptanceCriteria": ["a newer entry with the same session name, window and pane numbers whose process is not under the pane is not taken; the real lead beside it is", "the pane's own process and any descendant of it match; a gone process, an unreadable parent, a cycle, a missing or non-integer pid and a tmux answer without a pane pid give (\"\", 0, 0)", "`proctree.parent` reads the parent without `ps` on macOS and Linux (`_read` is not `_ps`), and `ps` gives the same answer"], "modelTier": "mechanical"}
```

### Task 2: the lead lookup against two real tmux servers

**Goal:** A test that starts `agent-board lead --continue` (with a stub `claude`) on one scratch tmux server and a look-alike on a second one, and asks `lead_entry` for the lead.

**Files:**
- Create: `tools/tests/test_lead_entry_servers.zsh`

**Acceptance Criteria:**
- [ ] both scratch servers report the same `#{window_id}.#{pane_id}` for a session of the same name (checked, not assumed)
- [ ] the second server's newer entry is not taken, alone or beside the lead's
- [ ] the lead started with `agent-board lead --continue` is found from its own session and through a grouped `_web-1` session

**Verify:** `zsh tools/tests/test_lead_entry_servers.zsh` → `ALL PASS`, 7 `ok` lines

**Steps:**

- [ ] **Step 1: Apply the patch below** with `git apply`. It is the task's complete code and tests.
- [ ] **Step 2: Run the Verify command.** Against the old `planview.py` the last three checks fail (run on 2026-12-30).
- [ ] **Step 3: Commit**

```bash
git add tools/tests/test_lead_entry_servers.zsh
git commit -m "test(board): the lead lookup against two real tmux servers" -- tools/tests/test_lead_entry_servers.zsh
```

End the message with the attribution trailer your harness specifies.

**Patch:**

````diff
diff --git a/tools/tests/test_lead_entry_servers.zsh b/tools/tests/test_lead_entry_servers.zsh
new file mode 100644
index 00000000..4b4bd899
--- /dev/null
+++ b/tools/tests/test_lead_entry_servers.zsh
@@ -0,0 +1,37 @@
+# The board's lead lookup against real tmux servers: the lead started with `agent-board lead --continue` is found, from its
+# own session and through a grouped web session; a newer entry of a second scratch server, with the same session name and
+# the same window and pane numbers, is not. claude is a stub that records its pid and sleeps.
+source "${0:A:h}/lib.zsh"
+R="${0:A:h:h:h}"
+path=(${path:#$R/bin})
+tt_setup claude
+SOCK2="tctest2-$$-$RANDOM"
+two() { "$TT_BIN" -L "$SOCK2" -f /dev/null "$@" }
+trap 'two kill-server 2>/dev/null; tt_teardown' EXIT INT TERM
+stub="$TT_DIR/stub"; mkdir -p "$stub" "$TT_DIR/home/sessions"
+print -r -- '#!/bin/sh
+printf "%s\n" "$@" > "$CLAUDE_STUB_OUT.args"
+echo $$ > "$CLAUDE_STUB_OUT"
+exec sleep 120' > "$stub/claude"; chmod +x "$stub/claude"
+
+tt send-keys -t '=tt:claude' "HOME=${(q)TT_DIR}/h TC_TMUX=${(q)TT_BIN} CLAUDE_STUB_OUT=${(q)TT_DIR}/lead PATH=${(q)stub}:\$PATH ${(q)R}/bin/agent-board lead --continue" Enter
+check "the lead's claude started"          tt_wait 15 test -s "$TT_DIR/lead"
+check "it was started with --continue"     grep -qxF -- '--continue' "$TT_DIR/lead.args"
+two new-session -d -s tt -n claude "echo \$\$ > ${(q)TT_DIR}/other; exec sleep 120"
+check "the second server's process started" tt_wait 15 test -s "$TT_DIR/other"
+ids="$(tt display -p -t '=tt:claude' '#{window_id}.#{pane_id}')"
+check "both servers use the same numbers"  test "$ids" = "$(two display -p -t '=tt:claude' '#{window_id}.#{pane_id}')"
+
+# entry <file> <session id> <pid> <updatedAt>
+entry() { print -r -- "{\"sessionId\":\"$2\",\"pid\":$3,\"startedAt\":1,\"updatedAt\":$4,\"tmux\":\"tt:$ids\"}" > "$TT_DIR/home/sessions/$1.json" }
+found() { TC_TMUX="$TT_BIN" python3 -c 'import sys
+sys.path.insert(0, sys.argv[1])
+import paneclass, planview
+print(planview.lead_entry(sys.argv[2], sys.argv[3], paneclass.tmux_runner())[0] or "none")' "$R/board" "$1" "$TT_DIR/home" }
+entry 2 other "$(<$TT_DIR/other)" 99
+check "another server's entry alone is not the lead" test "$(found tt)" = none
+entry 1 lead "$(<$TT_DIR/lead)" 10
+check "the real lead is found beside a newer entry"  test "$(found tt)" = lead
+tt new-session -d -t '=tt' -s _web-1
+check "and through a web session"                    test "$(found _web-1)" = lead
+tt_done
````

```json:metadata
{"files": ["tools/tests/test_lead_entry_servers.zsh"], "verifyCommand": "zsh tools/tests/test_lead_entry_servers.zsh", "acceptanceCriteria": ["both scratch servers report the same `#{window_id}.#{pane_id}` for a session of the same name (checked, not assumed)", "the second server's newer entry is not taken, alone or beside the lead's", "the lead started with `agent-board lead --continue` is found from its own session and through a grouped `_web-1` session"], "modelTier": "mechanical", "review": "skip"}
```

### Task 3: the overview names the plan's file

**Goal:** `planview.view` and the overview's `plan` digest carry `file`, the path of the plan they name, so the notifier can tell later whether that plan still exists.

**Files:**
- Modify: `board/planview.py`
- Modify: `board/overview.py`
- Modify: `board/tests/test_planview.py`
- Modify: `board/tests/test_overview.py`

**Acceptance Criteria:**
- [ ] `file` is the `.md` path of the plan the view names, for a live list and for a plan file
- [ ] without a plan the key is absent: the empty view and the empty digest stay exactly as they were

**Verify:** `python3 -m unittest board/tests/test_planview.py board/tests/test_overview.py` → `OK`

**Steps:**

- [ ] **Step 1: Apply the patch below** with `git apply`. It is the task's complete code and tests.
- [ ] **Step 2: Run the Verify command.** `test_the_digest_names_the_plan_file` and the key list in `test_team_list_when_own_dir_is_empty_matched_by_lead_pid` fail without the code change.

  One existing assertion changes on purpose: the sorted key list of a view with a plan now includes `file`.
- [ ] **Step 3: Commit**

```bash
git add board/planview.py board/overview.py board/tests/test_planview.py board/tests/test_overview.py
git commit -m "feat(board): the overview names the plan's file" -- board/planview.py board/overview.py board/tests/test_planview.py board/tests/test_overview.py
```

End the message with the attribution trailer your harness specifies.

**Patch:**

````diff
diff --git a/board/overview.py b/board/overview.py
index bad5bce8..a858ba73 100755
--- a/board/overview.py
+++ b/board/overview.py
@@ -40,6 +40,7 @@ def plan_digest(view):
     tasks = view.get("tasks") or []
     done = sum(1 for t in tasks if t.get("status") == "completed")
     return {"name": view.get("name") or "", "active": bool(view.get("active")), "done": done, "total": len(tasks),
+            **({"file": view["file"]} if view.get("file") else {}),
             "in_progress": [{"id": t["id"], "subject": t["subject"], "owner": t.get("owner") or "", "state": t.get("state") or ""}
                             for t in tasks if t.get("status") == "in_progress"]}
 
diff --git a/board/planview.py b/board/planview.py
index 080faafd..e675ebd3 100644
--- a/board/planview.py
+++ b/board/planview.py
@@ -1,7 +1,7 @@
 #!/usr/bin/env python3
 """planview: the active plan's tasks with their owners' pane state, for board consumers (`view()`).
 
-view(session, root, home, state_dir, tmux) -> {"name", "active", "tasks": [{"id","subject","status","owner","state","tier","blockedBy",
+view(session, root, home, state_dir, tmux) -> {"name", "active", "file" (the plan's path, only when there is a plan), "tasks": [{"id","subject","status","owner","state","tier","blockedBy",
   "outcome","answeredAt","planPath"}]}  (the last three: metadata.outcome, metadata.queue.answeredAt, metadata.plan, else "")
 `home` is the Claude config dir (~/.claude): it holds sessions/ and tasks/.
 Reads the lead's live task list (<home>/tasks/session-<id8>/, else its team's <home>/tasks/<team>/), falls back to the plan's .md.tasks.json.
@@ -286,9 +286,14 @@ def _idle_view(root, plan, tmux, session):
         tj = next((c for c in (own, under_root) if c.is_file()), None)
     tj = tj or _newest_repo_tasks_json(root)
     if tj is None:
-        return {"name": _plan_name(plan), "active": False, "tasks": []}
+        return {"name": _plan_name(plan), "active": False, "tasks": [], **_file(plan)}
     name = tj.name[:-len(".md.tasks.json")] if tj.name.endswith(".md.tasks.json") else tj.name
-    return {"name": name, "active": False, "tasks": owner_states(session, file_tasks(tj), tmux)}
+    return {"name": name, "active": False, "tasks": owner_states(session, file_tasks(tj), tmux), **_file(str(tj)[:-len(".tasks.json")])}
+
+
+def _file(plan):
+    """The view's "file" entry: the plan's .md path, whether or not it still exists; nothing without a plan."""
+    return {"file": str(plan)} if plan else {}
 
 
 def _plan_name(plan):
@@ -300,7 +305,7 @@ def view(session, root, home, state_dir, tmux):
     plan = plan_entry(state_dir, project_of(session, tmux), sid)
     tasks = live_tasks(home, sid, pid, started)
     if tasks:
-        return {"name": _plan_name(plan), "active": True, "tasks": owner_states(session, tasks, tmux)}
+        return {"name": _plan_name(plan), "active": True, "tasks": owner_states(session, tasks, tmux), **_file(plan)}
     return _idle_view(root, plan, tmux, session)
 
 
diff --git a/board/tests/test_overview.py b/board/tests/test_overview.py
index 8075ffd5..ef12ab82 100644
--- a/board/tests/test_overview.py
+++ b/board/tests/test_overview.py
@@ -170,6 +170,10 @@ class BuildTest(Base):
         named = dict(lead, name="orchestrator")      # a tap that supplies a name keeps it
         self.assertEqual([a["session"] for a in self.build(live=[named])["projects"][0]["alerts"]], ["orchestrator"])
 
+    # mutation: drop "file" from plan_digest -> KeyError; the empty plan's keys are pinned by the test below
+    def test_the_digest_names_the_plan_file(self):
+        self.assertEqual(Path(self.build()["projects"][0]["plan"]["file"]).name, "2026-01-01-demo.md")
+
     def test_empty_project_no_plan_no_runs_no_alerts(self):
         self.state.joinpath("artifacts-proj.jsonl").unlink()
         shutil.rmtree(self.home / "tasks")
diff --git a/board/tests/test_planview.py b/board/tests/test_planview.py
index f4372f64..d1fa43ae 100644
--- a/board/tests/test_planview.py
+++ b/board/tests/test_planview.py
@@ -242,7 +242,7 @@ class TestTeamAndWorktree(Base):
         v = self.view()
         self.assertEqual([t["subject"] for t in v["tasks"]], ["team1", "team2", "team3"])
         self.assertTrue(v["active"])
-        self.assertEqual(sorted(v), ["active", "name", "tasks"])
+        self.assertEqual(sorted(v), ["active", "file", "name", "tasks"])
 
     def test_team_list_when_own_dir_is_missing_matched_by_lead_session_id(self):
         shutil.rmtree(self.home / "tasks" / "session-11111111")
````

```json:metadata
{"files": ["board/planview.py", "board/overview.py", "board/tests/test_planview.py", "board/tests/test_overview.py"], "verifyCommand": "python3 -m unittest board/tests/test_planview.py board/tests/test_overview.py", "acceptanceCriteria": ["`file` is the `.md` path of the plan the view names, for a live list and for a plan file", "without a plan the key is absent: the empty view and the empty digest stay exactly as they were"], "modelTier": "mechanical"}
```

### Task 4: the notifier remembers announced plans in a file

**Goal:** `Notifier(store=<path>)` loads the announced plans from a file and saves them before a post goes out; without a store it behaves as today.

**Files:**
- Modify: `board/notify.py`
- Create: `board/tests/test_notify_announced.py`

**Acceptance Criteria:**
- [ ] the three cases of the recon post nothing after a restart when the plan was announced before it, and post exactly once when it was not
- [ ] a sink that reads the store finds the plan's name there already; the file is written with a temp file and a rename
- [ ] a missing or broken file counts as empty, and a store that cannot be written still lets the post out and logs one line
- [ ] at load an entry is removed when its plan is neither at its recorded path nor in the repo's `docs/superpowers/plans/`
- [ ] a `Notifier` without a store writes no file

**Verify:** `python3 -m unittest board/tests/test_notify_announced.py board/tests/test_notify_plan_done.py board/tests/test_notify.py board/tests/test_notify_pace.py board/tests/test_quiet_pings.py` → `OK`

**Steps:**

- [ ] **Step 1: Apply the patch below** with `git apply`. It is the task's complete code and tests.
- [ ] **Step 2: Run the Verify command.** Without the code change every test fails on the unknown argument `store`. The mutation above each test names what it guards; five of them were run on 2026-12-30 and each failed its test.
- [ ] **Step 3: Commit**

```bash
git add board/notify.py board/tests/test_notify_announced.py
git commit -m "feat(board): the notifier remembers announced plans in a file" -- board/notify.py board/tests/test_notify_announced.py
```

End the message with the attribution trailer your harness specifies.

**Patch:**

````diff
diff --git a/board/notify.py b/board/notify.py
index ef5bbee7..dc049116 100644
--- a/board/notify.py
+++ b/board/notify.py
@@ -4,18 +4,23 @@ Rules (spec 2026-10-28-overseer-design.md): an event fires once when its conditi
 holds, again after it clears and comes back; at most one event of a kind per project every RATE_S seconds; the first
 overview, and a project's first appearance, only seed the latch (nothing "appears" at startup). TC_NOTIFY=0 turns
 banners off only; the events list and the sinks (the discord feed, TC_DISCORD_ALERTS=0 turns it off) still run. weekly_pace
-is latched by usage instead (PACE_STEP). A named plan's plan_done is announced once per board process: clearing and coming
-back does not announce it again, and one already finished at the first overview or a project's first appearance counts as
-announced. Claude Code empties a finished task list within seconds, so the finish usually shows only in the plan's file
+is latched by usage instead (PACE_STEP). A named plan's plan_done is announced once: clearing and coming back does
+not announce it again, and one already finished at the first overview or a project's first appearance counts as announced.
+With a store (the board gives announced_path()) that also holds across restarts: the names are written there before the
+post goes out, so a crash in between loses a post and never repeats one. Claude Code empties a finished task list within seconds, so the finish usually shows only in the plan's file
 (active False): that file view is announced only when this process has seen the same (project, name) live and unfinished,
 else it is ignored. A list with no name follows the general rule. The osascript call goes through an injected runner. Pure
-except for the runner and the clock.
+except for the runner, the clock and the store.
 """
+import json
 import os
 import subprocess
 import sys
 import time
 from collections import deque
+from pathlib import Path
+
+import tc_env
 
 KINDS = ("needs_you", "plan_done", "test_failed", "context", "usage", "failing", "stuck", "weekly_pace", "limit_hold")
 RATE_S = 300      # at most one event of a kind per project in this window
@@ -91,8 +96,43 @@ def discord_sink(ev):
         print(f"notify: discord sink failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
 
 
+def announced_path():
+    """The board's store. In agent_base(), not state_dir(): that one is under $TMPDIR and a reboot may empty it."""
+    return tc_env.agent_base() / "plans-announced.json"
+
+
+def _plan_exists(e):
+    """The entry's plan (its .md or .md.tasks.json) is at its recorded path or, for a worktree since removed, in the repo."""
+    try:
+        files = [e["file"]] if e["file"] else []
+        if e["root"]:
+            files.append(str(Path(e["root"]) / "docs" / "superpowers" / "plans" / f"{e['name']}.md"))
+        return any(Path(f + end).is_file() for f in files for end in ("", ".tasks.json"))
+    except (OSError, ValueError):
+        return True
+
+
+def load_announced(path):
+    """{(project, name): entry} without the plans whose file is gone; a missing or broken file is empty."""
+    try:
+        rows = json.loads(Path(path).read_text(encoding="utf-8"))["plans"]
+        rows = [{k: str(r.get(k) or "") for k in ("project", "name", "file", "root")} for r in rows if isinstance(r, dict)]
+    except (OSError, ValueError, KeyError, TypeError):
+        return {}
+    return {(r["project"], r["name"]): r for r in rows if r["project"] and r["name"] and _plan_exists(r)}
+
+
+def save_announced(path, plans):
+    """{"plans": [{"project", "name", "file", "root"}]}, tmp and rename."""
+    path = Path(path)
+    path.parent.mkdir(parents=True, exist_ok=True)
+    tmp = path.with_name(path.name + ".tmp")
+    tmp.write_text(json.dumps({"plans": [plans[k] for k in sorted(plans)]}, ensure_ascii=False, indent=1), encoding="utf-8")
+    os.replace(tmp, path)
+
+
 class Notifier:
-    def __init__(self, runner=None, enabled=None, now=time.time, rate_s=RATE_S, keep=100, sinks=None):
+    def __init__(self, runner=None, enabled=None, now=time.time, rate_s=RATE_S, keep=100, sinks=None, store=None):
         self.runner = runner or osascript_runner
         self.sinks = ([] if os.environ.get("TC_DISCORD_ALERTS") == "0" else [discord_sink]) if sinks is None else list(sinks)
         self.enabled = (os.environ.get("TC_NOTIFY") != "0") if enabled is None else enabled
@@ -102,7 +142,9 @@ class Notifier:
         self._projects = None       # projects seen in the last overview; None before the first
         self._last = {}             # (project, kind) -> ts of the last event emitted
         self._pace = {}             # project -> {used, elapsed} of the last weekly_pace ping (or the startup seed); memory only
-        self._announced = set()     # (project, plan name) never to announce again; memory only
+        self.store = store          # file of the announced plans; None: memory only
+        self._announced = load_announced(store) if store else {}   # (project, plan name) -> entry, never to announce again
+        self._unsaved = False       # an announced plan is not in the store yet
         self._running = set()       # (project, plan name) seen live and unfinished; memory only
         self._seq = 0
 
@@ -116,6 +158,7 @@ class Notifier:
         # a finished file of a plan never seen running is dropped here, so it never counts as "still true" for a live finish
         cur = {(c["project"], c["kind"], c["key"]): c for c in conditions(ov)
                if c.pop("live", True) or (c["project"], c["key"]) in self._running}
+        records = {p["project"]: p for p in ov.get("projects") or []}
         paces = {p["project"]: p.get("pace") for p in ov.get("projects") or []}
         for name, at in list(self._pace.items()):
             pace = paces.get(name)
@@ -125,7 +168,7 @@ class Notifier:
             plan = p.get("plan") or {}
             seed = self._projects is None or p["project"] not in self._projects
             if seed and plan.get("name") and finished(plan):   # a file view counts too: its list may come back
-                self._announced.add((p["project"], plan["name"]))
+                self._announce(p, plan["name"])
         events = []
         fresh = set(cur) - self._active
         for k in sorted(cur):
@@ -148,11 +191,12 @@ class Notifier:
             if pace:
                 self._pace[c["project"]] = dict(paces[c["project"]])
             if c["kind"] == "plan_done" and c["key"]:
-                self._announced.add((c["project"], c["key"]))
+                self._announce(records[c["project"]], c["key"])
             self._seq += 1
             events.append({"id": self._seq, "ts": now, **c})
         self._active = set(cur)
         self._projects = {p["project"] for p in ov.get("projects") or []}
+        self._save()   # before any post
         for ev in events:
             self.events.append(ev)
             if self.enabled:
@@ -164,6 +208,22 @@ class Notifier:
                     print(f"notify: sink failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
         return events
 
+    def _announce(self, record, name):
+        key = (record["project"], name)
+        if key not in self._announced:
+            self._announced[key] = {"project": key[0], "name": name, "file": (record.get("plan") or {}).get("file") or "",
+                                    "root": record.get("path") or ""}
+            self._unsaved = True
+
+    def _save(self):
+        if not (self.store and self._unsaved):
+            return
+        try:
+            save_announced(self.store, self._announced)
+            self._unsaved = False
+        except OSError as e:
+            print(f"notify: announced plans not saved: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
+
     def _pace_due(self, project, pace):
         """True when a weekly_pace ping may fire: no latch yet, or usage reached the latch's usage + PACE_STEP."""
         at = self._pace.get(project)
diff --git a/board/tests/test_notify_announced.py b/board/tests/test_notify_announced.py
new file mode 100644
index 00000000..364266a5
--- /dev/null
+++ b/board/tests/test_notify_announced.py
@@ -0,0 +1,169 @@
+# tier: fast
+"""notify: a finished plan is announced once, also across board restarts. A restart is a new Notifier on the same store file."""
+import contextlib
+import io
+import json
+import os
+import sys
+import tempfile
+import unittest
+from pathlib import Path
+from unittest import mock
+
+sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
+import notify  # noqa: E402
+
+P = "2026-12-22-engine-step-table"
+TEXT = f"{P} · 3/3 done"
+NONE = {"name": "", "active": False, "done": 0, "total": 0}
+
+
+class Base(unittest.TestCase):
+    def setUp(self):
+        td = tempfile.TemporaryDirectory()
+        self.addCleanup(td.cleanup)
+        self.root = Path(td.name) / "repo"
+        self.plans = self.root / "docs" / "superpowers" / "plans"
+        self.plans.mkdir(parents=True)
+        for name in (P, "other"):
+            (self.plans / f"{name}.md").write_text("# plan\n")
+        self.store = Path(td.name) / "state" / "plans-announced.json"
+        self.t = 1000.0
+        self.sent = []
+        self.start()
+
+    def start(self, store=None, sinks=None):
+        self.n = notify.Notifier(enabled=False, sinks=[self.sent.append] if sinks is None else sinks, now=lambda: self.t,
+                                 store=store or self.store)
+
+    def plan(self, done, total=3, active=True, name=P, file=None):
+        return {"name": name, "active": active, "done": done, "total": total, "file": file or str(self.plans / f"{name}.md")}
+
+    def see(self, *plans):
+        """One overview per plan, each past RATE_S; the plan_done texts of all of them."""
+        out = []
+        for p in plans:
+            self.t += notify.RATE_S + 1
+            ov = {"projects": [{"project": "p", "path": str(self.root), "plan": p}]}
+            out += [e["text"] for e in self.n.observe(ov) if e["kind"] == "plan_done"]
+        return out
+
+    def names(self):
+        return [r["name"] for r in json.loads(self.store.read_text())["plans"]]
+
+    def cases(self):
+        """The recon's three ways to a repeat: what the overviews show after a restart."""
+        return {"finished live list after another plan": (self.plan(1, name="other"), self.plan(3)),
+                "finished live list after none": (NONE, self.plan(3)),
+                "stale file after an unrelated open list": (self.plan(0, total=2), self.plan(3, active=False))}
+
+
+class RestartTest(Base):
+    # mutation: start with an empty set in place of load_announced -> each case posts again
+    def test_an_announced_plan_stays_silent_after_a_restart(self):
+        for case, seen in self.cases().items():
+            with self.subTest(case):
+                self.store.unlink(missing_ok=True)
+                self.start()
+                self.assertEqual(self.see(NONE, self.plan(2), self.plan(3)), [TEXT])
+                self.start()
+                self.assertEqual(self.see(*seen), [])
+
+    # mutation: treat every plan as announced -> []
+    def test_a_plan_not_announced_before_posts_once(self):
+        for case, seen in self.cases().items():
+            with self.subTest(case):
+                self.store.unlink(missing_ok=True)
+                self.start()
+                self.assertEqual(self.see(*seen, NONE, *seen), [TEXT])
+                self.start()
+                self.assertEqual(self.see(*seen), [])
+
+    # mutation: save only announced events, not the plans finished at first sight -> the last overview posts
+    def test_a_plan_finished_at_first_sight_is_remembered_too(self):
+        self.assertEqual(self.see(self.plan(3, active=False)), [])
+        self.start()
+        self.assertEqual(self.see(NONE, self.plan(3)), [])
+
+    # mutation: key by name alone -> []
+    def test_the_same_name_in_another_project_posts(self):
+        self.see(NONE, self.plan(3))
+        self.start()
+        self.t += notify.RATE_S + 1
+        for p in (NONE, self.plan(3)):
+            events = self.n.observe({"projects": [{"project": "q", "path": str(self.root), "plan": p}]})
+        self.assertEqual([e["project"] for e in events], ["q"])
+
+
+class StoreTest(Base):
+    # mutation: save after the sinks -> the sink finds no file
+    def test_the_name_is_on_disk_before_the_post_goes_out(self):
+        seen = []
+        self.start(sinks=[lambda ev: seen.append(self.names())])
+        self.see(NONE, self.plan(3))
+        self.assertEqual(seen, [[P]])
+
+    # mutation: let the error through -> an exception from Notifier()
+    def test_a_missing_or_broken_file_counts_as_empty(self):
+        self.store.parent.mkdir(parents=True)
+        for text in (None, "", "{", "[]", "3", '{"plans": 3}', '{"plans": null}', '{"plans": [3, null, {}, {"project": "p"}]}', "\xff"):
+            with self.subTest(text=text):
+                self.store.unlink(missing_ok=True)
+                if text is not None:
+                    self.store.write_bytes(text.encode("latin-1"))
+                self.start()
+                self.assertEqual(self.see(NONE, self.plan(3)), [TEXT])
+                self.assertEqual(self.names(), [P])
+
+    # mutation: drop the _plan_exists filter -> "gone" stays
+    def test_entries_of_plans_whose_file_is_gone_are_removed_at_load(self):
+        tree = self.root / ".claude" / "worktrees" / "w" / "plan.md"
+        tree.parent.mkdir(parents=True)
+        tree.write_text("# plan\n")
+        self.see(NONE, self.plan(3), self.plan(3, name="gone"), self.plan(3, name="plan", file=str(tree)))
+        self.assertEqual(self.names(), [P, "gone", "plan"])
+        self.start()
+        self.see(NONE, self.plan(3, name="other"))
+        self.assertEqual(self.names(), [P, "other", "plan"])
+
+    # mutation: look only at the stored path -> the merged plan is dropped and posts again
+    def test_a_plan_whose_worktree_is_gone_counts_when_the_repo_has_it(self):
+        self.see(NONE, self.plan(3, file=str(self.root / ".claude/worktrees/w/docs/superpowers/plans" / f"{P}.md")))
+        self.start()
+        self.assertEqual(self.see(NONE, self.plan(3)), [])
+
+    # mutation: let the OSError out of observe -> the post is lost
+    def test_a_store_that_cannot_be_written_still_posts(self):
+        blocker = self.root / "file"
+        blocker.write_text("")
+        self.start(store=blocker / "plans-announced.json")
+        with contextlib.redirect_stderr(io.StringIO()) as err:
+            self.assertEqual(self.see(NONE, self.plan(3)), [TEXT])
+        self.assertIn("announced plans not saved", err.getvalue())
+
+    # mutation: write on every overview -> the mtime moves
+    def test_nothing_new_writes_nothing(self):
+        self.see(NONE, self.plan(3))
+        os.utime(self.store, (1, 1))
+        self.see(NONE, self.plan(3), NONE)
+        self.assertEqual(self.store.stat().st_mtime, 1)
+
+
+class PathTest(Base):
+    def test_the_file_is_in_the_persistent_state_dir(self):
+        with mock.patch.dict(os.environ, {"TC_STATE": "/x"}):
+            self.assertEqual(notify.announced_path(), Path("/x/plans-announced.json"))
+        with mock.patch.dict(os.environ, {"HOME": "/h"}):
+            os.environ.pop("TC_STATE", None)
+            self.assertEqual(notify.announced_path(), Path("/h/.local/state/agent-board/plans-announced.json"))
+
+    # mutation: give Notifier a default store -> a file under the fake home
+    def test_a_notifier_without_a_store_writes_nothing(self):
+        with tempfile.TemporaryDirectory() as home, mock.patch.dict(os.environ, {"HOME": home, "TC_STATE": home}):
+            self.n = notify.Notifier(enabled=False, sinks=[], now=lambda: self.t)
+            self.assertEqual(self.see(NONE, self.plan(3)), [TEXT])
+            self.assertEqual(list(Path(home).rglob("*")), [])
+
+
+if __name__ == "__main__":
+    unittest.main()
````

```json:metadata
{"files": ["board/notify.py", "board/tests/test_notify_announced.py"], "verifyCommand": "python3 -m unittest board/tests/test_notify_announced.py board/tests/test_notify_plan_done.py board/tests/test_notify.py board/tests/test_notify_pace.py board/tests/test_quiet_pings.py", "acceptanceCriteria": ["the three cases of the recon post nothing after a restart when the plan was announced before it, and post exactly once when it was not", "a sink that reads the store finds the plan's name there already; the file is written with a temp file and a rename", "a missing or broken file counts as empty, and a store that cannot be written still lets the post out and logs one line", "at load an entry is removed when its plan is neither at its recorded path nor in the repo's `docs/superpowers/plans/`", "a `Notifier` without a store writes no file"], "modelTier": "mechanical"}
```

### Task 5: a plan is announced once across board restarts

**Goal:** The running board gives its notifier the store, proved by a real board that re-executes itself on changed code.

**Files:**
- Modify: `board/server.py`
- Modify: `board/tests/test_server_heartbeat.py`
- Create: `tools/tests/test_board_restart_plan_done.zsh`
- Modify: `docs/ARCHITECTURE.md`

**Acceptance Criteria:**
- [ ] a real `server.py` posts plan-a's finish, re-executes itself, shows plan-b, then plan-a's finished list, and posts nothing
- [ ] importing `server` (as tests do) gives a notifier without a store, so no test can write the real state directory
- [ ] `docs/ARCHITECTURE.md` names `plans-announced.json`, its writer and its reader

**Verify:** `python3 -m unittest board/tests/test_server_heartbeat.py && zsh tools/tests/test_board_restart_plan_done.zsh` → `OK`, then `ALL PASS`

**Steps:**

- [ ] **Step 1: Apply the patch below** with `git apply`. It is the task's complete code and tests.
- [ ] **Step 2: Run the Verify command.** Without the line in `server.py`'s `__main__` block, `and it is on disk` and `which posts nothing` fail (run on 2026-12-30).
- [ ] **Step 3: Commit**

```bash
git add board/server.py board/tests/test_server_heartbeat.py tools/tests/test_board_restart_plan_done.zsh docs/ARCHITECTURE.md
git commit -m "fix(board): a plan is announced once across board restarts" -- board/server.py board/tests/test_server_heartbeat.py tools/tests/test_board_restart_plan_done.zsh docs/ARCHITECTURE.md
```

End the message with the attribution trailer your harness specifies.

**Patch:**

````diff
diff --git a/board/server.py b/board/server.py
index 955a61cd..2e16143b 100644
--- a/board/server.py
+++ b/board/server.py
@@ -236,7 +236,7 @@ def vendor_file(name):
 COMMENTS = artifacts.CommentQueue()
 ENGINE_LINE_STATE = {}   # project -> engine_lines in-flight state (memory only: the cursor file is the durable part)
 INDEXER = None   # usage.Indexer, set only when run as a script (see __main__)
-NOTIFIER = notify.Notifier()   # TC_NOTIFY=0 turns banners and the events list off
+NOTIFIER = notify.Notifier()   # no store: only the running board (see __main__) remembers announced plans on disk
 TERMINAL_SESSION = os.environ.get("TC_TERMINAL_SESSION", "main")   # the session new terminals attach to: no card unless Claude runs in it; "" shows it always
 OVERVIEW_EVERY = 10   # seconds between overview builds (the notifier thread) and the cache life of /api/overview
 NAME_RE = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9._-]*")   # the same rule as ideas.py
@@ -1445,6 +1445,7 @@ def gitlab_loop():
 
 
 if __name__ == "__main__":
+    NOTIFIER = notify.Notifier(store=notify.announced_path())   # before the overview thread starts
     threading.Thread(target=gitlab_loop, name="gitlab-sync", daemon=True).start()
     srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
     INDEXER = usage.Indexer(usage.root(), usage.db_path(), on_snapshot=sync_labels)
diff --git a/board/tests/test_server_heartbeat.py b/board/tests/test_server_heartbeat.py
index f2f18e2c..b864a6d2 100644
--- a/board/tests/test_server_heartbeat.py
+++ b/board/tests/test_server_heartbeat.py
@@ -40,6 +40,12 @@ class Base(unittest.TestCase):
         return json.loads((self.state / "watch" / "heartbeat").read_text())
 
 
+class NotifierStoreTest(Base):
+    # mutation: give the module-level Notifier the store -> a test that imports the server writes the real state dir
+    def test_an_imported_server_has_no_store(self):
+        self.assertIsNone(server.NOTIFIER.store)
+
+
 class WatchdogAgeTest(Base):
     def test_beat_age_from_feed(self):
         self.feed("p", {"ts": NOW - 100, "kind": "step_done"}, {"ts": NOW - 40.5, "kind": "watchdog_beat"},
diff --git a/docs/ARCHITECTURE.md b/docs/ARCHITECTURE.md
index 98533b75..aa172467 100644
--- a/docs/ARCHITECTURE.md
+++ b/docs/ARCHITECTURE.md
@@ -254,7 +254,7 @@ Plan comments and `[Board]` requests sit in an in-memory `CommentQueue` per proj
 One read-only view across every project, on the board's home page. Two parts:
 
 - **Digest.** `board/overview.py` builds one record per project from state the board already has (no LLM): the active plan and `done/total` (planview), in-progress tasks with owners, "Needs you" panes, the last `tmux-ctl run` (command, exit, age), the lead's state and idle time (`#{window_activity}` of the `claude` window), the last three registered artifacts, the epoch, live usage alerts and today's spend (`usage.spend_since`). `GET api/overview` returns `{generated, projects, events}`; each project also carries `watchdog_age_s`, the seconds since the engine watchdog's last heartbeat in the project's feed.
-- **Notifier.** `board/notify.py`, run by a server thread every 10 s. It compares each overview with the previous one and emits these event kinds: `needs_you` (a pane starts waiting), `plan_done` (a plan's tasks are all complete), `test_failed` (a run ends non-zero), `context` (a session crosses `context_pct`), `usage` (`burn_per_hour`, `session_total`, or the project's spend today over `day_total`), `failing` (an agent's tool calls fail in a row) and `stuck` (a long turn with no finished tool call). An event fires once when its condition appears, not again while it holds, again after it clears and returns; at most one of a kind per project every 5 minutes; the first overview and a project's first appearance only seed the state. Delivery: a macOS banner (`osascript -e 'display notification …'`; a failure is logged; `TC_NOTIFY=0` turns banners off), the events list the page turns into browser notifications and a `(n)` badge in the tab title, and the project's Discord feed (`TC_DISCORD_ALERTS=0` turns that off).
+- **Notifier.** `board/notify.py`, run by a server thread every 10 s. It compares each overview with the previous one and emits these event kinds: `needs_you` (a pane starts waiting), `plan_done` (a plan's tasks are all complete), `test_failed` (a run ends non-zero), `context` (a session crosses `context_pct`), `usage` (`burn_per_hour`, `session_total`, or the project's spend today over `day_total`), `failing` (an agent's tool calls fail in a row) and `stuck` (a long turn with no finished tool call). An event fires once when its condition appears, not again while it holds, again after it clears and returns; at most one of a kind per project every 5 minutes; the first overview and a project's first appearance only seed the state. A named plan is announced once, also across board restarts: `plans-announced.json` holds the announced names and is written before the post goes out. Delivery: a macOS banner (`osascript -e 'display notification …'`; a failure is logged; `TC_NOTIFY=0` turns banners off), the events list the page turns into browser notifications and a `(n)` badge in the tab title, and the project's Discord feed (`TC_DISCORD_ALERTS=0` turns that off).
 
 ## Watchdog
 
@@ -487,6 +487,7 @@ Runtime state lives in `TC_STATE`, default `${TMPDIR:-/tmp}/tmux-ctl-$UID/`. It
 | `recent-projects.json` | board `dev` action | Open project dialog |
 | `watch/heartbeat` | board, every overview | Discord bridge (`lib/watch.js`). `{"at": "<UTC ISO>", "queue": [<projects in queue mode>]}` |
 | `watch/kills.jsonl` | engine watchdog (rule 4), one line per process sent SIGTERM | the queue's morning report (**Seen**). `{"at", "project", "window", "pid", "cmd", "elapsed_s", "cap_s"}` |
+| `~/.local/state/agent-board/plans-announced.json` | board (`notify.py`, before each post, via `.tmp` + rename) | board, at start: an entry whose plan file is gone is dropped. `{"plans": [{"project", "name", "file", "root"}]}`. Persistent: not in the state dir |
 | `~/.local/state/agent-board/feed/<p>.jsonl` | board (`discord_feed.append_event`), PCEE | board feed derivation. Persistent: not in the state dir (see [Feed events](#feed-events)) |
 | `~/.local/state/agent-board/discord/<p>/outbox/<ts>-<id>.json`, `outbox/failed/` (+ `.err`) | board (`outbox_write`) | Discord bridge. Persistent. Two control ops: `{"op":"prompt","key","window","tool","lines","tier":"decision","mention_user":true}` posts a teammate's or worker's permission prompt with `Allow once` / `Deny` buttons (custom ids `ab:perm:<key>:allow` and `ab:perm:<key>:deny`; `key` = `<pane id>:<sha1 of the lines>`); `{"op":"edit","key","text"}` edits the post made for that prompt key to `text` and removes its buttons. `_check` validates both, and `_enforce_cap` never drops a `prompt` or an `edit` op |
 | `~/.local/state/agent-board/discord/<p>/bridge-state.json` | bridge | board, `tmux-ctl discord status`. Also `prompts: {"<key>": "<message id>"}`, the newest 200 prompt posts |
diff --git a/tools/tests/test_board_restart_plan_done.zsh b/tools/tests/test_board_restart_plan_done.zsh
new file mode 100644
index 00000000..dc823957
--- /dev/null
+++ b/tools/tests/test_board_restart_plan_done.zsh
@@ -0,0 +1,45 @@
+# A plan the board announced stays silent after the board re-executes itself on changed code. The real server.py runs from a
+# copy of this checkout (overview every second), on a scratch tmux server, HOME, state dir and port; no banner, no Discord.
+source "${0:A:h}/lib.zsh"
+R="${0:A:h:h:h}"
+tt_setup claude
+SRV=
+trap '[[ -n $SRV ]] && kill $SRV 2>/dev/null; tt_teardown' EXIT INT TERM
+C="$TT_DIR/copy"; mkdir -p "$C/tools" "$TT_DIR/stub"
+cp -R "$R/board" "$R/bin" "$R/config" "$C/"; cp -R "$R/tools/lib" "$C/tools/"
+sed -i.bak 's/^OVERVIEW_EVERY = 10 /OVERVIEW_EVERY = 1 /; s/^RELOAD_EVERY = [0-9]*/RELOAD_EVERY = 1/' "$C/board/server.py"
+check "the copy's timers are short" test "$(grep -cE '^(OVERVIEW_EVERY|RELOAD_EVERY) = 1( |$)' "$C/board/server.py")" = 2
+print -r -- '#!/bin/sh
+exit 1' > "$TT_DIR/stub/glab"; chmod +x "$TT_DIR/stub/glab"
+H="$TT_DIR/home"; L="$H/.claude/tasks/session-abcdef12"; plans="$TT_DIR/docs/superpowers/plans"
+mkdir -p "$H/.claude/sessions" "$L" "$plans"; print '# plan' | tee "$plans/plan-a.md" > "$plans/plan-b.md"
+print -r -- "{\"sessionId\":\"abcdef12-0\",\"pid\":$(tt display -p -t '=tt:claude' '#{pane_pid}'),\"startedAt\":1,\"updatedAt\":1,\"tmux\":\"tt:$(tt display -p -t '=tt:claude' '#{window_id}.#{pane_id}')\"}" > "$H/.claude/sessions/1.json"
+n=0
+use()  { print -r -- "{\"kind\":\"plan\",\"session_id\":\"abcdef12-0\",\"ts\":$((++n)),\"path\":\"$plans/$1.md\"}" >> "$TC_STATE/artifacts-tt.jsonl" }
+list() { local i; for i in 1 2 3; do print -r -- "{\"id\":\"$i\",\"subject\":\"T$i\",\"status\":\"$( (( i <= $1 )) && print completed || print pending)\"}" > "$L/$i.json"; done }
+port="$(tt_free_port)"; log="$TT_DIR/board.log"
+get()    { curl -fsS "http://127.0.0.1:$port/t/api/overview" 2>/dev/null }
+shows()  { get | jq -e --arg n "$1" --argjson d "$2" '.projects[] | select(.project == "tt") | .plan | .name == $n and .done == $d' >/dev/null }
+posts()  { get | jq '[.events[] | select(.kind == "plan_done")] | length' }
+posted() { [[ "$(posts)" == "$1" ]] }
+starts() { [[ "$(grep -c '^tmux-dash on ' "$log")" == "$1" ]] }
+
+use plan-a; list 2
+( cd "$TT_DIR" && exec env HOME="$H" PATH="$TT_DIR/stub:$PATH" TC_TMUX="$TT_BIN" TMUX_DASH_TMUX_ARGS="-L $TT_SOCK_NAME" TMUX_DASH_STATE="$TT_DIR/dash" \
+  TMUX_DASH_TOKEN=t TMUX_DASH_PORT="$port" TC_NOTIFY=0 TC_DISCORD_ALERTS=0 TC_DISCORD_BRIDGE=0 python3 "$C/board/server.py" > "$log" 2>&1 ) &
+SRV=$!
+check "the board shows plan-a at 2 of 3"        tt_wait 20 shows plan-a 2
+list 3
+check "its finish is posted"                    tt_wait 10 posted 1
+check "and it is on disk"                       grep -qF '"plan-a"' "$TC_STATE/plans-announced.json"
+use plan-b; list 1
+check "the board shows plan-b"                  tt_wait 10 shows plan-b 1
+print '# changed' >> "$C/board/notify.py"
+check "the board re-executed on changed code"   tt_wait 30 starts 2
+check "it shows plan-b again, with no post yet" tt_wait 20 shows plan-b 1
+use plan-a; list 3
+check "then plan-a's finished list"             tt_wait 10 shows plan-a 3
+sleep 2
+check "which posts nothing"                     posted 0
+(( TT_FAILS )) && tail -20 "$log"
+tt_done
````

```json:metadata
{"files": ["board/server.py", "board/tests/test_server_heartbeat.py", "tools/tests/test_board_restart_plan_done.zsh", "docs/ARCHITECTURE.md"], "verifyCommand": "python3 -m unittest board/tests/test_server_heartbeat.py && zsh tools/tests/test_board_restart_plan_done.zsh", "acceptanceCriteria": ["a real `server.py` posts plan-a's finish, re-executes itself, shows plan-b, then plan-a's finished list, and posts nothing", "importing `server` (as tests do) gives a notifier without a store, so no test can write the real state directory", "`docs/ARCHITECTURE.md` names `plans-announced.json`, its writer and its reader"], "modelTier": "mechanical"}
```

### Task 6: compare overview latency with a base commit

**Goal:** A script that measures uncached `GET /api/overview` on two ephemeral boards, one from a base commit and one from this checkout, under the same load.

**Files:**
- Create: `board/tests/bench_overview.py`

**Acceptance Criteria:**
- [ ] it uses a scratch tmux server, HOME, state dir and free ports, and never the live board
- [ ] it stops with an error when either side does not find all 5 leads
- [ ] it prints the load average before and after, both medians and one `verdict:` line, and exits 1 on `SLOWER`

**Verify:** `python3 board/tests/bench_overview.py HEAD` → a `verdict: not measurably slower` line, exit 0

**Steps:**

- [ ] **Step 1: Apply the patch below** with `git apply`. It is the task's complete code and tests.
- [ ] **Step 2: Run the Verify command.** Not a test. It was checked on 2026-12-30 with one `ps -A` added to each overview: `verdict: SLOWER`, exit 1.
- [ ] **Step 3: Commit**

```bash
git add board/tests/bench_overview.py
git commit -m "test(board): compare overview latency with a base commit" -- board/tests/bench_overview.py
```

End the message with the attribution trailer your harness specifies.

**Patch:**

````diff
diff --git a/board/tests/bench_overview.py b/board/tests/bench_overview.py
new file mode 100644
index 00000000..f9f4d28e
--- /dev/null
+++ b/board/tests/bench_overview.py
@@ -0,0 +1,111 @@
+"""Overview latency of a base commit and of this checkout, side by side: python3 board/tests/bench_overview.py <base commit>.
+Not a test (no test_ name): run it by hand or from a plan. One ephemeral board per side, on a free port, with that
+side's code (the base from `git archive`), against one scratch tmux server of 5 projects, a scratch HOME and state dir. The loops of server.py do not run
+and the overview cache is cleared before each GET, so every GET builds an overview. The two boards take turns, so both
+see the same load. Prints the load average before and after, each side's median and quartiles, and one verdict line; exits 1
+when it is slower: the median of the pairs' differences is over 5 % of the base's median and at least 65 % of the pairs are slower."""
+import io
+import json
+import os
+import statistics
+import subprocess
+import sys
+import tarfile
+import tempfile
+import time
+import urllib.request
+from pathlib import Path
+
+PROJECTS, ROUNDS, WARMUP = 5, 40, 3
+SERVE = """
+import sys, threading
+sys.path.insert(0, sys.argv[1])
+import server
+class H(server.Handler):
+    def do_GET(self):
+        server._overview_cache.update(at=0.0, value=None)
+        super().do_GET()
+srv = server.ThreadingHTTPServer(("127.0.0.1", 0), H)
+port = srv.server_address[1]
+server.ALLOWED_HOSTS.add(f"127.0.0.1:{port}")
+print(port, flush=True)
+srv.serve_forever()
+"""
+
+
+def get(port):
+    t = time.perf_counter()
+    with urllib.request.urlopen(f"http://127.0.0.1:{port}/bench/api/overview", timeout=60) as r:
+        body = json.load(r)
+    return (time.perf_counter() - t) * 1000, body
+
+
+def main(base_rev):
+    here = Path(__file__).resolve().parents[2]
+    tar = subprocess.run(["git", "-C", str(here), "archive", base_rev, "board", "bin", "tools/lib", "config"], capture_output=True, check=True).stdout
+    tmux_bin = os.environ.get("TC_TMUX") or str(Path.home() / ".local/bin/tmux")
+    sock = f"bench-{os.getpid()}"
+    procs = []
+    with tempfile.TemporaryDirectory() as td:
+        td = Path(td).resolve()
+        with tarfile.open(fileobj=io.BytesIO(tar)) as t:
+            t.extractall(td / "base", filter="data")
+        trees = (td / "base", here)
+        home = td / "home"
+        (home / ".claude" / "sessions").mkdir(parents=True)
+        env = {k: v for k, v in os.environ.items() if k not in ("TMUX", "TMUX_PANE")}
+        env.update(HOME=str(home), TC_STATE=str(td / "state"), TMUX_DASH_STATE=str(td / "dash"), TMUX_DASH_TOKEN="bench", TC_TMUX=tmux_bin,
+                   TMUX_DASH_TMUX_ARGS=f"-L {sock}", TC_NOTIFY="0", TC_DISCORD_ALERTS="0", TC_DISCORD_BRIDGE="0")
+
+        def tmux(*a):
+            return subprocess.run([tmux_bin, "-L", sock, "-f", "/dev/null", *a], capture_output=True, text=True, env=env, check=True).stdout
+        try:
+            for i in range(PROJECTS):
+                name = f"p{i}"
+                (td / name).mkdir()
+                # like a real lead: a shell in the pane, the lead's process under it
+                tmux("new-session", "-d", "-s", name, "-n", "claude", "-c", str(td / name), "sleep 3600 & echo $! > lead.pid; wait")
+                while not (td / name / "lead.pid").exists() or not (td / name / "lead.pid").read_text().strip():
+                    time.sleep(0.05)
+                sid = f"{i:08d}-0"
+                ids = tmux("display", "-p", "-t", f"={name}:claude", "#{window_id}.#{pane_id}").strip()
+                (home / ".claude/sessions" / f"{i}.json").write_text(json.dumps(
+                    {"sessionId": sid, "pid": int((td / name / "lead.pid").read_text()), "tmux": f"{name}:{ids}", "updatedAt": 1, "startedAt": 1}))
+                tasks = home / ".claude/tasks" / f"session-{sid[:8]}"
+                tasks.mkdir(parents=True)
+                (tasks / "1.json").write_text(json.dumps({"id": "1", "subject": "T", "status": "in_progress"}))
+            ports = []
+            for tree in trees:
+                p = subprocess.Popen([sys.executable, "-c", SERVE, str(tree / "board")], stdout=subprocess.PIPE, text=True, env=env, cwd=td)
+                procs.append(p)
+                ports.append(int(p.stdout.readline()))
+            print("load average before: %.2f %.2f %.2f" % os.getloadavg())
+            times = ([], [])
+            for n in range(WARMUP + ROUNDS):
+                for side in ((0, 1) if n % 2 else (1, 0)):
+                    ms, body = get(ports[side])
+                    live = sum(1 for p in body["projects"] if p["plan"]["active"])
+                    if live != PROJECTS:
+                        sys.exit(f"{trees[side]}: {live} of {PROJECTS} leads found: nothing to compare")
+                    if n >= WARMUP:
+                        times[side].append(ms)
+            print("load average after:  %.2f %.2f %.2f" % os.getloadavg())
+        finally:
+            for p in procs:
+                p.terminate()
+                p.wait()
+            subprocess.run([tmux_bin, "-L", sock, "kill-server"], capture_output=True)
+    (q1, base, q3), (c1, changed, c3) = (statistics.quantiles(t, n=4) for t in times)
+    print(f"base:    median {base:.0f} ms, quartiles {q1:.0f}-{q3:.0f} ({ROUNDS} uncached GETs)")
+    print(f"changed: median {changed:.0f} ms, quartiles {c1:.0f}-{c3:.0f} ({ROUNDS} uncached GETs)")
+    diffs = [c - b for b, c in zip(*times)]
+    diff, worse = statistics.median(diffs), sum(d > 0 for d in diffs) / len(diffs)
+    slower = diff > 0.05 * base and worse >= 0.65
+    print(f"verdict: {'SLOWER' if slower else 'not measurably slower'} (median of the pairs {diff:+.0f} ms, {worse:.0%} of the pairs slower)")
+    return 1 if slower else 0
+
+
+if __name__ == "__main__":
+    if len(sys.argv) != 2:
+        sys.exit(__doc__)
+    sys.exit(main(sys.argv[1]))
````

```json:metadata
{"files": ["board/tests/bench_overview.py"], "verifyCommand": "python3 board/tests/bench_overview.py HEAD", "acceptanceCriteria": ["it uses a scratch tmux server, HOME, state dir and free ports, and never the live board", "it stops with an error when either side does not find all 5 leads", "it prints the load average before and after, both medians and one `verdict:` line, and exits 1 on `SLOWER`"], "modelTier": "mechanical"}
```

### Task 7: measure the overview and run every reachable suite

**Goal:** A committed note with the measured overview latency against the base commit, and a green run of every suite this change can reach.

**Files:**
- Create: `docs/superpowers/notes/2026-12-25-plan-finished-leftovers-latency.md`

**Acceptance Criteria:**
- [ ] the note holds the unedited output of `python3 board/tests/bench_overview.py db5467b8`, with both load average lines and `verdict: not measurably slower`
- [ ] the note says what was measured: uncached GETs on ephemeral boards with 5 scratch projects, Discord off; the feed tick's own lead lookups are not in the number
- [ ] all 23 jobs of the Verify command pass
- [ ] after them `~/.local/state/agent-board/plans-announced.json` does not exist: no test wrote the real state directory

**Verify:** `grep -q '^load average before: ' docs/superpowers/notes/2026-12-25-plan-finished-leftovers-latency.md && grep -q '^verdict: not measurably slower' docs/superpowers/notes/2026-12-25-plan-finished-leftovers-latency.md && TC_TEST_BUDGET=1500 zsh tools/tests/all.zsh --job board/test_000_isolation --job board/test_lead_entry --job board/test_planview --job board/test_overview --job board/test_notify --job board/test_notify_announced --job board/test_notify_plan_done --job board/test_notify_pace --job board/test_quiet_pings --job board/test_server_heartbeat --job board/test_discord_wiring --job board/test_discord_lead_line --job board/test_discord_views --job board/test_dream --job board/test_panes --job board/test_session_path --job board/test_session_root_path --job zsh/test_lead_entry_servers.zsh --job zsh/test_board_restart_plan_done.zsh --job zsh/test_handoff_state.zsh --job zsh/test_dedicated_server.zsh --job zsh/test_session_closed.zsh --job zsh/test_clean_env.zsh && test ! -e "$HOME/.local/state/agent-board/plans-announced.json"` → `ALL PASS 23 jobs`, exit 0 (10 min 58 s on 2026-12-31 at load 10 to 12, of which `board/test_dream` 423 s; `all.zsh` exits 4 after 5 minutes even when every job passed, hence the budget)

**Steps:**

- [ ] **Step 1: Measure.** Run `python3 board/tests/bench_overview.py db5467b8`. On `SLOWER`, run it once more; if the second run says `SLOWER` too, stop and report both outputs: the spec's "not measurably slower" is not met, and the threshold is not yours to change.
- [ ] **Step 2: Write the note.** A title, the date, one paragraph with what was measured (second acceptance criterion), the command, and its output in a code block, each output line at the start of its line. If Step 1 ran twice, put both outputs in, the passing one last.
- [ ] **Step 3: Run the Verify command.** It takes 5 to 11 minutes: run it in the background or through `tmux-ctl run -t 1500`, not as a foreground Bash call. A red job is a finding about Tasks 1 to 6: fix the code there, never the check.
- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/notes/2026-12-25-plan-finished-leftovers-latency.md
git commit -m "docs(board): overview latency after the lead check" -- docs/superpowers/notes/2026-12-25-plan-finished-leftovers-latency.md
```

End the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["docs/superpowers/notes/2026-12-25-plan-finished-leftovers-latency.md"], "verifyCommand": "grep -q '^load average before: ' docs/superpowers/notes/2026-12-25-plan-finished-leftovers-latency.md && grep -q '^verdict: not measurably slower' docs/superpowers/notes/2026-12-25-plan-finished-leftovers-latency.md && TC_TEST_BUDGET=1500 zsh tools/tests/all.zsh --job board/test_000_isolation --job board/test_lead_entry --job board/test_planview --job board/test_overview --job board/test_notify --job board/test_notify_announced --job board/test_notify_plan_done --job board/test_notify_pace --job board/test_quiet_pings --job board/test_server_heartbeat --job board/test_discord_wiring --job board/test_discord_lead_line --job board/test_discord_views --job board/test_dream --job board/test_panes --job board/test_session_path --job board/test_session_root_path --job zsh/test_lead_entry_servers.zsh --job zsh/test_board_restart_plan_done.zsh --job zsh/test_handoff_state.zsh --job zsh/test_dedicated_server.zsh --job zsh/test_session_closed.zsh --job zsh/test_clean_env.zsh && test ! -e \"$HOME/.local/state/agent-board/plans-announced.json\"", "acceptanceCriteria": ["the note holds the unedited output of `python3 board/tests/bench_overview.py db5467b8`, with both load average lines and `verdict: not measurably slower`", "the note says what was measured: uncached GETs on ephemeral boards with 5 scratch projects, Discord off; the feed tick's own lead lookups are not in the number", "all 23 jobs of the Verify command pass", "after them `~/.local/state/agent-board/plans-announced.json` does not exist: no test wrote the real state directory"], "modelTier": "standard", "oneDeliverable": "the note is the deliverable; the suites are its proof"}
```
