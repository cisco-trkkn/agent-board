# Queue Report Gaps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The report after a queue run has its registry part and its sleep part, and what the restore job starts finds the user's `python3`.

**Architecture:** `findPlan` lists each branch's plans once per tip commit and reads their contents with one `git cat-file --batch`; `computeFacts` checks paths with one `--batch-check`. `_aw_epoch` drops a fraction of a second. The five launchd schedule files share one PATH from `board/tc_env.py`.

**Tech Stack:** Node >= 22.13 (`node:test`, `node:sqlite`), Python 3 `unittest`, zsh, git. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-23-queue-report-gaps-design.md`

## Global Constraints

- The engine runs this plan. No task edits a path in `docs/superpowers/improve/protected.txt`; `board/metrics.py` is one of them and stays as it is.
- Which plan a spec is matched to does not change. No timeout changes, and the report stays in the engine's tick.
- Tests never touch the live tmux server, the board on :7700, the live state directories, `~/.claude` or Discord. Task 5's script opens the live engine database read-only, to copy it, and works on the copy.
- Every task is `mechanical` and carries its change as a generated patch. The patches apply in task order on `db5467b8`. When one no longer applies, make the same change by hand.
- Commit only the task's files and end the message with the attribution trailer your harness specifies.

**User decisions (already made):** the spec is approved (its header: "approved by the user on 2026-12-23 (Discord)").

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-23-queue-report-gaps-design.md",
 "base": "db5467b8a4b9f51b50c97e0594fee17b5b6beeeb",
 "refreshed_from": {
  "base": "5203844ad1703b4b4a36c6347e2302d08fbee255",
  "stale_paths": [
   "board/metrics.py",
   "board/tc_env.py",
   "board/tests/test_tc_env.py",
   "engine/lib/engine/queue_report.js"
  ]
 },
 "depends_on": [],
 "writes": [
  {
   "path": "tools/lib/awake.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_ctl_awake.zsh",
   "mode": "modify"
  },
  {
   "path": "board/tc_env.py",
   "mode": "modify"
  },
  {
   "path": "board/restore_schedule.py",
   "mode": "modify"
  },
  {
   "path": "board/discover_schedule.py",
   "mode": "modify"
  },
  {
   "path": "board/analytics_schedule.py",
   "mode": "modify"
  },
  {
   "path": "board/dream_schedule.py",
   "mode": "modify"
  },
  {
   "path": "board/scout_schedule.py",
   "mode": "modify"
  },
  {
   "path": "board/restore.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_tc_env.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_restore_schedule.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_restore.py",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_restore_e2e.zsh",
   "mode": "modify"
  },
  {
   "path": "engine/lib/registry/git.js",
   "mode": "modify"
  },
  {
   "path": "engine/test/manifest.test.js",
   "mode": "modify"
  },
  {
   "path": "engine/lib/registry/facts.js",
   "mode": "modify"
  },
  {
   "path": "docs/superpowers/notes/2026-12-25-queue-report-gaps-check.js",
   "mode": "create"
  }
 ],
 "reads": [
  "board/metrics.py",
  "engine/lib/engine/queue_report.js",
  "engine/lib/registry/report.js"
 ],
 "produces": [
  "tc_env.launchd_path",
  "existingAt"
 ],
 "consumes": [],
 "tests": [
  "tools/tests/test_ctl_awake.zsh",
  "board/tests/test_tc_env.py",
  "board/tests/test_restore_schedule.py",
  "board/tests/test_restore.py",
  "tools/tests/test_restore_e2e.zsh",
  "engine/test/manifest.test.js"
 ]
}
```

## Planner's choices

1. **Where the constant lives:** `LAUNCHD_PATH` and `launchd_path(home)` in `board/tc_env.py`, which four of the five schedule files import already.
2. **How the cache is keyed:** listings by repository, ref and tip commit; contents by blob id. The branch tips and the working tree are read on every call, so a long-lived process never answers from an old branch.
3. **Task 4 goes beyond the spec's Design section.** With only `findPlan` fixed, the 19-spec report took 91.8 s: `computeFacts` started 1,537 `git cat-file -e` processes. With Task 4 it took 27 to 45 s, at a load average of 7 to 11, and the written analysis file was byte-identical. The 60 s goal needs it.
4. **The live check is a script in `docs/superpowers/notes/`,** not a test in a suite: it needs this Mac's data and takes about 4 minutes.
5. Comments and tests that spelled out the old PATH (`board/restore.py`, `test_restore.py`, `test_restore_e2e.zsh`) follow the constant.

## Done when, by task

| Spec line | Task |
|---|---|
| old and new `findPlan` give the same plan | 3, proved on live data in 5 |
| `registry report` for 2026-12-11-2 in under 60 s | 3 and 4, measured in 5 |
| `awake sleeps` with `.815`; a malformed time refused | 1, on the real sleep log in 5 |
| a queue report from a copy has both parts, no error line | 5 |
| `command -v python3` gives `/usr/local/bin/python3` | 2 |

## Review Focus

- A branch gets a new plan while the engine runs: the next lookup sees it (Task 3, moved-branch test).
- A plan blob git cannot read: the other plans are still found (Task 3, unreadable-blob test).
- Facts that fail for one spec: `registry report` still exits 0 and writes an `n/a:` row, so exit codes hide it (Task 5's row check).
- Paths with spaces or non-ASCII letters at the base (Task 4's test).
- A time that only looks like it has milliseconds is refused (Task 1's five malformed times).

## Since the first version of this plan

Refreshed from `5203844a` to `db5467b8`. `s3-b-design` is merged now: `queue_report.js` reads the `threads` table and leaves the keep-awake hold on while an idea thread is active. Neither touches the registry or sleep part, and Task 5's script opens its database copy through the code under test, which adds missing tables. Two patches changed. Task 2's: `test_tc_env.py` has a new import and a new test class. Task 5's: the script reads each plan blob once for the old `findPlan`, which took over 10 minutes with 23 branches.

## For the lead after the merge

- After asking the user, install the scheduled jobs again so that they get the new PATH. On 2026-12-30 only two of the five were installed on this Mac: `agent-board restore schedule install` and `tmux-ctl metrics schedule install`. Do not install the other three only for this.
- A tmux server that is already running keeps its PATH; the change shows after the next restore.
- Follow-up, not in the spec: `board/worktree_safety.py:730` (the worktree sweep job) has a sixth PATH without `/usr/local/bin`.

### Task 1: awake sleeps takes milliseconds

**Goal:** `tmux-ctl awake sleeps 2026-12-11T10:03:11.815Z` reads the time as if it had no `.815`; a malformed time is still refused.

**Files:**
- Modify: `tools/lib/awake.zsh`
- Test: `tools/tests/test_ctl_awake.zsh`

**Acceptance Criteria:**
- [ ] `awake sleeps '2026-11-11T14:00:00.815Z'` prints the same as `'2026-11-11T14:00:00Z'` and exits 0
- [ ] `…:00.Z`, `…:00.8x5Z`, `14:00.815Z` (no seconds), `…:00.815` (no `Z`) and `nonsense.815Z` exit 2 with `awake: cannot read time '<the time>'`

**Verify:** `zsh tools/tests/test_ctl_awake.zsh` → exit 0, last line `ALL PASS` (about 90 s)

**Steps:**

- [ ] **Step 1: See it fail.** Apply only the test part of the patch and run the Verify command. Expected: `FAIL - sleeps ISO UTC with milliseconds == without`, `1 FAILED`. The five malformed times pass already; their mutation is a looser pattern (`*.*Z` instead of `[0-9]##`), which fails three of them.
- [ ] **Step 2: Apply the whole patch** of this task's section in the plan (`git apply`).
- [ ] **Step 3: Run the Verify command.** Expected: exit 0, last line `ALL PASS` (about 90 s).
- [ ] **Step 4: Commit** the task's files: `git commit -m "fix(awake): accept a time with milliseconds"`

**Patch:**

```diff
diff --git a/tools/lib/awake.zsh b/tools/lib/awake.zsh
index 13e26db0..3ee76b3d 100644
--- a/tools/lib/awake.zsh
+++ b/tools/lib/awake.zsh
@@ -93,9 +93,11 @@ _aw_claude_pid() {   # nearest ancestor of this shell whose command name contain
 # that is not listed here counts as real, so a new one still shows in `awake sleeps`.
 _AW_NOT_REAL=('Maintenance Sleep' 'Sleep Service Back to Sleep' 'Notification Wake Back to Sleep')
 
-_aw_epoch() {   # _aw_epoch <ISO UTC | local 'YYYY-MM-DD HH:MM'> -> epoch seconds
+_aw_epoch() {   # _aw_epoch <ISO UTC, a fraction of a second dropped | local 'YYYY-MM-DD HH:MM'> -> epoch seconds
   zmodload -F zsh/datetime b:strftime 2>/dev/null
+  setopt localoptions extendedglob
   local s="$1" e
+  [[ "$s" == *:[0-9][0-9]:[0-9][0-9].[0-9]##Z ]] && s="${s%.*}Z"   # what JavaScript's toISOString() sends: …:11.815Z
   if [[ "$s" == *Z ]]; then TZ=UTC strftime -r -s e '%Y-%m-%dT%H:%M:%SZ' "$s" 2>/dev/null || TZ=UTC strftime -r -s e '%Y-%m-%dT%H:%MZ' "$s" 2>/dev/null
   else strftime -r -s e '%Y-%m-%d %H:%M:%S' "$s" 2>/dev/null || strftime -r -s e '%Y-%m-%d %H:%M' "$s" 2>/dev/null
   fi || return 1
diff --git a/tools/tests/test_ctl_awake.zsh b/tools/tests/test_ctl_awake.zsh
index 0b095ebc..45d401b2 100644
--- a/tools/tests/test_ctl_awake.zsh
+++ b/tools/tests/test_ctl_awake.zsh
@@ -208,6 +208,12 @@ out="$($C awake sleeps '2026-11-11 09:00')"
 check "sleeps: periods that start before the cutoff are left out"  test "$out" = "${(F)KINDS[3,5]}"
 iso="$($C awake sleeps '2026-11-11T14:00:00Z')"
 check "sleeps ISO UTC == local equivalent"     test "$iso" = "$out"
+iso="$($C awake sleeps '2026-11-11T14:00:00.815Z' 2>&1)"; rc=$?
+check "sleeps ISO UTC with milliseconds == without"  test "$iso" = "$out" -a $rc -eq 0
+for bad in '2026-11-11T14:00:00.Z' '2026-11-11T14:00:00.8x5Z' '2026-11-11T14:00.815Z' '2026-11-11T14:00:00.815' 'nonsense.815Z'; do
+  err="$($C awake sleeps "$bad" 2>&1)"; rc=$?
+  check "sleeps: malformed time $bad is refused"  test "$err" = "awake: cannot read time '$bad'" -a $rc -eq 2
+done
 all="$($C awake sleeps '2000-01-01 00:00' --all)"
 check "sleeps --all on the same log: every Sleep, Wake and DarkWake line"  test "$(print -r -- "$all" | wc -l | tr -d ' ')" = "$(grep -vc 'Wake Requests' "$FX/log-sleeps-kinds.txt")"
 check "sleeps --all keeps the old line format"  test "$(print -r -- "$all" | sed -n 2p)" = "2026-11-10 20:45:00 DarkWake Deep Idle"
```

```json:metadata
{"files": ["tools/lib/awake.zsh", "tools/tests/test_ctl_awake.zsh"], "verifyCommand": "zsh tools/tests/test_ctl_awake.zsh", "acceptanceCriteria": ["`awake sleeps '2026-11-11T14:00:00.815Z'` prints the same as `'2026-11-11T14:00:00Z'` and exits 0", "`…:00.Z`, `…:00.8x5Z`, `14:00.815Z` (no seconds), `…:00.815` (no `Z`) and `nonsense.815Z` exit 2 with `awake: cannot read time '<the time>'`"], "modelTier": "mechanical"}
```

### Task 2: one PATH for the scheduled jobs

**Goal:** The five schedule files take their PATH from `tc_env.launchd_path(home)`, which has `/usr/local/bin` before `/usr/bin`.

**Files:**
- Modify: `board/tc_env.py`
- Modify: `board/restore_schedule.py`
- Modify: `board/discover_schedule.py`
- Modify: `board/analytics_schedule.py`
- Modify: `board/dream_schedule.py`
- Modify: `board/scout_schedule.py`
- Modify: `board/restore.py`
- Test: `board/tests/test_tc_env.py`
- Test: `board/tests/test_restore_schedule.py`
- Test: `board/tests/test_restore.py`
- Test: `tools/tests/test_restore_e2e.zsh`

**Acceptance Criteria:**
- [ ] `tc_env.launchd_path('/h')` is `/h/.local/bin:/opt/homebrew/bin:/h/.bun/bin:/usr/local/bin:/usr/bin:/bin`
- [ ] every plist of the five files, both scout jobs included, carries that value and follows a change of `tc_env.LAUNCHD_PATH`
- [ ] with that PATH and an otherwise empty environment, `zsh -c 'command -v python3'` prints `/usr/local/bin/python3`

**Verify:** `python3 -m unittest board.tests.test_tc_env board.tests.test_restore_schedule board.tests.test_restore board.tests.test_restore_tick board.tests.test_restore_engine board.tests.test_scout_weekly board.tests.test_scout_list && zsh tools/tests/test_restore_e2e.zsh` → exit 0; `OK`, then `ALL PASS`

**Steps:**

- [ ] **Step 1: See it fail.** Apply only the `board/tests/` part of the patch and run `python3 -m unittest board.tests.test_tc_env board.tests.test_restore_schedule board.tests.test_restore`. Expected: `FAILED (failures=1, errors=4)`, the errors because `tc_env` has no `launchd_path`. Mutations: a schedule file that keeps its own copy of the string fails `test_every_schedule_takes_it`; `/usr/bin` before `/usr/local/bin` fails `test_the_value_and_its_order`.
- [ ] **Step 2: Apply the whole patch** of this task's section in the plan (`git apply`).
- [ ] **Step 3: Run the Verify command.** Expected: exit 0; `OK`, then `ALL PASS`.
- [ ] **Step 4: Commit** the task's files: `git commit -m "fix(schedules): one PATH for the scheduled jobs, with /usr/local/bin"`

**Patch:**

```diff
diff --git a/board/analytics_schedule.py b/board/analytics_schedule.py
index 2a786565..97e5e485 100644
--- a/board/analytics_schedule.py
+++ b/board/analytics_schedule.py
@@ -79,7 +79,7 @@ def _cli_path(home):
 
 
 def plist_text(cli_path, home, log):
-    env = {"PATH": f"{home}/.local/bin:/opt/homebrew/bin:{home}/.bun/bin:/usr/bin:/bin",
+    env = {"PATH": tc_env.launchd_path(home),
            "LANG": os.environ.get("LANG") or "en_US.UTF-8"}
     # The 85% weekly-usage guard finds the statusline tap under the state dir: pin it for launchd.
     if os.environ.get("TC_STATE"):
diff --git a/board/discover_schedule.py b/board/discover_schedule.py
index cf647990..64fa6a02 100644
--- a/board/discover_schedule.py
+++ b/board/discover_schedule.py
@@ -72,7 +72,7 @@ def _cli_path(home):
 
 
 def plist_text(cli_path, home, log):
-    env = {"PATH": f"{home}/.local/bin:/opt/homebrew/bin:{home}/.bun/bin:/usr/bin:/bin",
+    env = {"PATH": tc_env.launchd_path(home),
            "LANG": os.environ.get("LANG") or "en_US.UTF-8"}
     # The 85% weekly-usage guard finds the statusline tap under the state dir: pin it for launchd.
     if os.environ.get("TC_STATE"):
diff --git a/board/dream_schedule.py b/board/dream_schedule.py
index 90bbc0a3..08b08fa8 100644
--- a/board/dream_schedule.py
+++ b/board/dream_schedule.py
@@ -60,7 +60,7 @@ def _cli_path(home):
 
 
 def plist_text(cli_path, home, log):
-    env = {"PATH": f"{home}/.local/bin:/opt/homebrew/bin:{home}/.bun/bin:/usr/bin:/bin",
+    env = {"PATH": tc_env.launchd_path(home),
            "LANG": os.environ.get("LANG") or "en_US.UTF-8"}
     # The 85% weekly-usage guard finds the statusline tap under the state dir: pin it for launchd.
     if os.environ.get("TC_STATE"):
diff --git a/board/restore.py b/board/restore.py
index 830ddd62..9c71ae6a 100644
--- a/board/restore.py
+++ b/board/restore.py
@@ -23,7 +23,7 @@ BOOT_RE = re.compile(r"\bsec\s*=\s*(\d+)")
 BRIDGE_RE = re.compile(r"(?:^|\s)node\s+\S*discord-bridge/bridge\.js\b")
 # old resurrect snapshots still name the deleted overseer session: never restore it
 SKIP_NAMES = {"overseer"}
-SYSCTL, ROUTE = "/usr/sbin/sysctl", "/sbin/route"   # not on the LaunchAgent PATH (~/.local/bin:/opt/homebrew/bin:~/.bun/bin:/usr/bin:/bin)
+SYSCTL, ROUTE = "/usr/sbin/sysctl", "/sbin/route"   # not on the LaunchAgent PATH (tc_env.LAUNCHD_PATH)
 
 
 def _run(cmd):
diff --git a/board/restore_schedule.py b/board/restore_schedule.py
index ad53649e..dfa77d34 100644
--- a/board/restore_schedule.py
+++ b/board/restore_schedule.py
@@ -59,7 +59,7 @@ def plist_text(cli_path, home, log):
         "StandardOutPath": str(log),
         "StandardErrorPath": str(log),
         "EnvironmentVariables": {
-            "PATH": f"{home}/.local/bin:/opt/homebrew/bin:{home}/.bun/bin:/usr/bin:/bin",
+            "PATH": tc_env.launchd_path(home),
             "LANG": os.environ.get("LANG") or "en_US.UTF-8"},   # the tmux server started under launchd gives every pane this
     })
 
diff --git a/board/scout_schedule.py b/board/scout_schedule.py
index b48c6c96..857ee287 100644
--- a/board/scout_schedule.py
+++ b/board/scout_schedule.py
@@ -17,6 +17,7 @@ from pathlib import Path
 
 sys.path.insert(0, str(Path(__file__).resolve().parent))
 import scout_sources  # noqa: E402
+import tc_env  # noqa: E402
 
 TIMEOUT = 30
 # (name shown by status, label, calendar interval, arguments after the cli, launchd log, scout log)
@@ -63,7 +64,7 @@ def _cli_path(home):
 
 def plist_text(cli_path, home, job, log):
     _name, label, interval, args = job[:4]
-    env = {"PATH": f"{home}/.local/bin:/opt/homebrew/bin:{home}/.bun/bin:/usr/bin:/bin",
+    env = {"PATH": tc_env.launchd_path(home),
            "LANG": os.environ.get("LANG") or "en_US.UTF-8"}
     # The 85% weekly-usage guard finds the statusline tap under the state dir: pin it for launchd.
     if os.environ.get("TC_STATE"):
diff --git a/board/tc_env.py b/board/tc_env.py
index 4c393c6d..c8b2e34d 100644
--- a/board/tc_env.py
+++ b/board/tc_env.py
@@ -39,6 +39,15 @@ def clean_env(env=None):
     return {k: v for k, v in env.items() if k not in LEAKED and not k.startswith(LEAKED_PREFIX)}
 
 
+# The PATH of the scheduled jobs (the five board/*_schedule.py plists); launchd gives them no login shell. /usr/local/bin
+# comes before /usr/bin: the user's python3 is there, and a tmux server the restore job starts hands this PATH to every pane.
+LAUNCHD_PATH = "{home}/.local/bin:/opt/homebrew/bin:{home}/.bun/bin:/usr/local/bin:/usr/bin:/bin"
+
+
+def launchd_path(home):
+    return LAUNCHD_PATH.format(home=home)
+
+
 def lineage_dir():
     """Same rule as TC_LINEAGE_DIR in tc-env.zsh: $TC_LINEAGE, else ${XDG_STATE_HOME:-$HOME/.local/state}/agent-board/lineage."""
     env = os.environ
diff --git a/board/tests/test_restore.py b/board/tests/test_restore.py
index 894aceeb..995591b6 100644
--- a/board/tests/test_restore.py
+++ b/board/tests/test_restore.py
@@ -83,7 +83,7 @@ class BootTime(unittest.TestCase):
     @unittest.skipUnless(sys.platform == "darwin", "kern.boottime is macOS")
     def test_real_boot_time_under_the_launchd_environment(self):
         home = os.environ.get("HOME", "")
-        plist_path = f"{home}/.local/bin:/opt/homebrew/bin:{home}/.bun/bin:/usr/bin:/bin"
+        plist_path = restore.tc_env.launchd_path(home)
         board = str(Path(restore.__file__).resolve().parent)
         code = f"import sys; sys.path.insert(0, {board!r}); import restore; print(restore.boot_time())"
         r = subprocess.run(["/usr/bin/env", "-i", f"HOME={home}", f"PATH={plist_path}", sys.executable, "-I", "-c", code],
diff --git a/board/tests/test_restore_schedule.py b/board/tests/test_restore_schedule.py
index a4edc3e7..f131a066 100644
--- a/board/tests/test_restore_schedule.py
+++ b/board/tests/test_restore_schedule.py
@@ -64,7 +64,7 @@ class Install(Base):
         self.assertEqual(d["ProgramArguments"], [str(cli), "restore", "tick"])
         h = str(self.home)
         self.assertEqual(d["EnvironmentVariables"]["PATH"],
-                         f"{h}/.local/bin:/opt/homebrew/bin:{h}/.bun/bin:/usr/bin:/bin")
+                         f"{h}/.local/bin:/opt/homebrew/bin:{h}/.bun/bin:/usr/local/bin:/usr/bin:/bin")
         log = f"{h}/.local/state/agent-board/restore/launchd.log"
         self.assertEqual(d["StandardOutPath"], log)
         self.assertEqual(d["StandardErrorPath"], log)
diff --git a/board/tests/test_tc_env.py b/board/tests/test_tc_env.py
index 508c2c27..c14d04c4 100644
--- a/board/tests/test_tc_env.py
+++ b/board/tests/test_tc_env.py
@@ -1,5 +1,6 @@
 """paneclass and tc_env must agree with the one definition in tools/lib/tc-env.zsh."""
 import os
+import plistlib
 import stat
 import re
 import subprocess
@@ -145,6 +146,37 @@ class CleanEnvTest(unittest.TestCase):
             self.assertEqual(os.environ.get("CLAUDECODE"), "1")
 
 
+class LaunchdPathTest(unittest.TestCase):
+    """The five scheduled jobs share one PATH, and it finds the user's python3 before the system's."""
+
+    def test_the_value_and_its_order(self):
+        self.assertEqual(tc_env.launchd_path("/h"), "/h/.local/bin:/opt/homebrew/bin:/h/.bun/bin:/usr/local/bin:/usr/bin:/bin")
+
+    def test_every_schedule_takes_it(self):
+        import analytics_schedule, discover_schedule, dream_schedule, restore_schedule, scout_schedule
+        plists = {m.__name__: m.plist_text("/cli", "/h", "/log") for m in
+                  (analytics_schedule, discover_schedule, dream_schedule, restore_schedule)}
+        plists.update({f"scout {j[0]}": scout_schedule.plist_text("/cli", "/h", j, "/log") for j in scout_schedule.JOBS})
+        self.assertEqual(len(plists), 4 + len(scout_schedule.JOBS))
+        with mock.patch.object(tc_env, "LAUNCHD_PATH", "{home}/changed"):   # one constant: none keeps a copy of its own
+            changed = {m.__name__: m.plist_text("/cli", "/h", "/log") for m in
+                       (analytics_schedule, discover_schedule, dream_schedule, restore_schedule)}
+            changed.update({f"scout {j[0]}": scout_schedule.plist_text("/cli", "/h", j, "/log") for j in scout_schedule.JOBS})
+        for name, data in plists.items():
+            with self.subTest(name):
+                self.assertEqual(plistlib.loads(data)["EnvironmentVariables"]["PATH"], tc_env.launchd_path("/h"))
+                self.assertEqual(plistlib.loads(changed[name])["EnvironmentVariables"]["PATH"], "/h/changed")
+
+    @unittest.skipUnless(os.access("/usr/local/bin/python3", os.X_OK), "no /usr/local/bin/python3 here")
+    def test_a_shell_finds_the_users_python3(self):
+        home = os.environ.get("HOME", "")
+        if any(os.access(f"{d}/python3", os.X_OK) for d in (f"{home}/.local/bin", "/opt/homebrew/bin", f"{home}/.bun/bin")):
+            self.skipTest("another python3 comes first on this machine")
+        r = subprocess.run(["/usr/bin/env", "-i", f"HOME={home}", f"PATH={tc_env.launchd_path(home)}", "zsh", "-c", "command -v python3"],
+                           capture_output=True, text=True, timeout=30)
+        self.assertEqual(r.stdout.strip(), "/usr/local/bin/python3", r.stderr)
+
+
 class SharedDirTest(unittest.TestCase):
     def test_shared_dir_follows_tc_state(self):
         with mock.patch.dict(os.environ, {"TC_STATE": "/x/y"}):
diff --git a/tools/tests/test_restore_e2e.zsh b/tools/tests/test_restore_e2e.zsh
index 32e99c27..0f537029 100644
--- a/tools/tests/test_restore_e2e.zsh
+++ b/tools/tests/test_restore_e2e.zsh
@@ -84,7 +84,7 @@ if /sbin/route -n get default >/dev/null 2>&1; then
   # with -f /dev/null: a server started by mistake would otherwise load ~/.tmux.conf (continuum, resurrect) and outlive the run.
   scratch_sock="$(S display -p '#{socket_path}')"
   # (the claude stub's folder leads the plist PATH: a pane takes its PATH from the client that creates it)
-  env -i HOME="$HOME" PATH="$TT_DIR/stubbin:$HOME/.local/bin:/opt/homebrew/bin:$HOME/.bun/bin:/usr/bin:/bin" TC_STATE="$TC_STATE" \
+  env -i HOME="$HOME" PATH="$TT_DIR/stubbin:$HOME/.local/bin:/opt/homebrew/bin:$HOME/.bun/bin:/usr/local/bin:/usr/bin:/bin" TC_STATE="$TC_STATE" \
     ${TMUX_TMPDIR:+TMUX_TMPDIR=$TMUX_TMPDIR} ${TC_REAL_TMUX_TMPDIR:+TC_REAL_TMUX_TMPDIR=$TC_REAL_TMUX_TMPDIR} \
     TMUX_DASH_TMUX_ARGS="-S $scratch_sock -f /dev/null" TC_RESTORE_CTL="$TC_RESTORE_CTL" \
     TC_LAYOUT=/usr/bin/true /usr/bin/python3 "$R/board/restore.py" tick
```

```json:metadata
{"files": ["board/tc_env.py", "board/restore_schedule.py", "board/discover_schedule.py", "board/analytics_schedule.py", "board/dream_schedule.py", "board/scout_schedule.py", "board/restore.py", "board/tests/test_tc_env.py", "board/tests/test_restore_schedule.py", "board/tests/test_restore.py", "tools/tests/test_restore_e2e.zsh"], "verifyCommand": "python3 -m unittest board.tests.test_tc_env board.tests.test_restore_schedule board.tests.test_restore board.tests.test_restore_tick board.tests.test_restore_engine board.tests.test_scout_weekly board.tests.test_scout_list && zsh tools/tests/test_restore_e2e.zsh", "acceptanceCriteria": ["`tc_env.launchd_path('/h')` is `/h/.local/bin:/opt/homebrew/bin:/h/.bun/bin:/usr/local/bin:/usr/bin:/bin`", "every plist of the five files, both scout jobs included, carries that value and follows a change of `tc_env.LAUNCHD_PATH`", "with that PATH and an otherwise empty environment, `zsh -c 'command -v python3'` prints `/usr/local/bin/python3`"], "modelTier": "mechanical"}
```

### Task 3: findPlan reads plans in few git calls

**Goal:** `findPlan` gives the same plan as before from one `for-each-ref` per call, one `ls-tree` per branch tip and one `cat-file --batch` for the plan versions not read yet.

**Files:**
- Modify: `engine/lib/registry/git.js`
- Test: `engine/test/manifest.test.js`

**Acceptance Criteria:**
- [ ] with three branches and eight plans the first call starts exactly `for-each-ref`, three `ls-tree` and one `cat-file`; a second call for another spec starts only `for-each-ref`
- [ ] a commit made on a branch between two calls is seen by the second, and a deleted branch no longer gives a plan
- [ ] a plan blob that git cannot read is left out and the others are still found
- [ ] the matching rule and its order are unchanged: the existing `findPlan` tests pass unedited, and `board/metrics.py` is not touched

**Verify:** `(cd engine && node --test test/manifest.test.js test/own_files.test.js test/stale_facts.test.js)` → exit 0, `fail 0` (about 1 min)

**Steps:**

- [ ] **Step 1: See it fail.** Apply only the test part of the patch and run the Verify command. Expected: one failure, `findPlan: few git processes, one content read per process, and a moved branch is seen`. The unreadable-blob test passes on the old code too; it guards the new parser. Mutations: `return` instead of `continue` for a missing blob fails it, and a cache key without the tip fails the first test.
- [ ] **Step 2: Apply the whole patch** of this task's section in the plan (`git apply`).
- [ ] **Step 3: Run the Verify command.** Expected: exit 0, `fail 0` (about 1 min).
- [ ] **Step 4: Commit** the task's files: `git commit -m "perf(registry): findPlan reads all plans with a few git calls"`

**Patch:**

```diff
diff --git a/engine/lib/registry/git.js b/engine/lib/registry/git.js
index 04708944..0d6cfa36 100644
--- a/engine/lib/registry/git.js
+++ b/engine/lib/registry/git.js
@@ -26,30 +26,75 @@ function mainRoot(repo) {
   return repo;
 }
 
-// findPlan(repo, spec) -> {path, text, ref}|null, the rule of board/metrics.py find_plan: plans in the
-// working tree first, then every refs/heads branch; a plan matches when a `**Spec:**` line in its first
-// 40 lines contains the spec without `#part-N`; a line carrying the full spec (with `#part-N`) wins.
+const PLANS = "docs/superpowers/plans/";
+const listings = new Map(); // repo, ref and tip commit -> [{path, oid}]: a commit's tree never changes
+const blobs = new Map(); // blob id -> {text, specLines}: a blob never changes
+
+// The `**Spec:**` lines in the first 40 lines of a plan: all that findPlan matches on.
+const specLinesOf = (text) => text.split("\n", 40).filter((l) => l.includes("**Spec:**"));
+
+// The plan files of one branch: one git call per tip commit for the life of the process. A failed call is not kept.
+function listPlans(repo, ref, tip) {
+  const key = `${repo}\0${ref}\0${tip}`;
+  if (listings.has(key)) return listings.get(key);
+  const ls = git(repo, ["ls-tree", tip, PLANS]);
+  if (ls.rc !== 0) return [];
+  const out = [];
+  for (const line of ls.out.split("\n")) {
+    const m = /^\d+ blob ([0-9a-f]+)\t(.+\.md)$/.exec(line);
+    if (m) out.push({ path: m[2], oid: m[1] });
+  }
+  listings.set(key, out);
+  return out;
+}
+
+// Reads the blobs into `blobs` with one `git cat-file --batch`; a blob git does not have stays out, as a failed show did.
+function readBlobs(repo, oids) {
+  const r = spawnSync("git", ["-C", repo, "cat-file", "--batch"], { input: oids.join("\n") + "\n", maxBuffer: Infinity });
+  const buf = r.stdout || Buffer.alloc(0);
+  let i = 0;
+  while (i < buf.length) {
+    const nl = buf.indexOf(10, i);
+    if (nl < 0) return;
+    const [oid, type, len] = buf.toString("utf8", i, nl).split(" ");
+    i = nl + 1;
+    if (type !== "blob") continue; // "<oid> missing": no body follows
+    const end = i + Number(len);
+    if (end > buf.length) return; // git died part-way: the next call reads it again
+    const text = buf.toString("utf8", i, end);
+    blobs.set(oid, { text, specLines: specLinesOf(text) });
+    i = end + 1;
+  }
+}
+
+// findPlan(repo, spec) -> {path, text, ref}|null: plans in the working tree first, then every refs/heads branch; a plan
+// matches when a `**Spec:**` line in its first 40 lines contains the spec without `#part-N`; a line carrying the full spec
+// (with `#part-N`) wins. The working tree and the branch tips are read on every call, so a long-lived process never
+// answers from an old branch; a tip's listing and a blob's text are read once per process. board/metrics.py find_plan
+// reads the same way, and also looks at a `part-N` in the plan's file name, which this one does not.
 function findPlan(repo, spec) {
   const core = spec.replace(/#part-\d+$/, "");
   const sources = [];
-  const dir = path.join(repo, "docs/superpowers/plans");
+  const dir = path.join(repo, PLANS);
   let names = [];
   try { names = fs.readdirSync(dir).filter((n) => n.endsWith(".md")).sort(); } catch (_) { /* no plans dir */ }
-  for (const n of names) sources.push({ ref: "", path: `docs/superpowers/plans/${n}`, text: fs.readFileSync(path.join(dir, n), "utf8") });
-  const refs = git(repo, ["for-each-ref", "--format=%(refname)", "refs/heads"]);
-  for (const ref of refs.rc === 0 ? refs.out.split(/\s+/).filter(Boolean) : []) {
-    const ls = git(repo, ["ls-tree", "--name-only", ref, "docs/superpowers/plans/"]);
-    for (const n of ls.rc === 0 ? ls.out.split(/\s+/).filter(Boolean) : []) {
-      if (!n.endsWith(".md")) continue;
-      const t = git(repo, ["show", `${ref}:${n}`]);
-      if (t.rc === 0) sources.push({ ref, path: n, text: t.out });
-    }
+  for (const n of names) {
+    const text = fs.readFileSync(path.join(dir, n), "utf8");
+    sources.push({ ref: "", path: PLANS + n, text, specLines: specLinesOf(text) });
+  }
+  const refs = git(repo, ["for-each-ref", "--format=%(refname) %(objectname)", "refs/heads"]);
+  const listed = [];
+  for (const line of refs.rc === 0 ? refs.out.split("\n").filter(Boolean) : []) {
+    const [ref, tip] = line.split(" ");
+    for (const p of listPlans(repo, ref, tip)) listed.push({ ref, ...p });
   }
+  const need = [...new Set(listed.map((p) => p.oid))].filter((oid) => !blobs.has(oid));
+  if (need.length) readBlobs(repo, need);
+  for (const p of listed) if (blobs.has(p.oid)) sources.push({ ref: p.ref, path: p.path, ...blobs.get(p.oid) });
   const hits = [];
   for (const s of sources) {
-    for (const line of s.text.split("\n").slice(0, 40)) {
-      if (line.includes("**Spec:**") && line.includes(core)) { hits.push({ ...s, exact: line.includes(spec) }); break; }
-    }
+    const line = s.specLines.find((l) => l.includes(core));
+    if (line) hits.push({ ...s, exact: line.includes(spec) });
   }
   if (!hits.length) return null;
   const rank = (h) => (h.exact ? 0 : 2) + (h.ref === "" ? 0 : 1);
diff --git a/engine/test/manifest.test.js b/engine/test/manifest.test.js
index 3b89850a..fe176561 100644
--- a/engine/test/manifest.test.js
+++ b/engine/test/manifest.test.js
@@ -105,6 +105,62 @@ test("findPlan: an exact #part-N line on a branch beats a working-tree plan nami
   assert.strictEqual(f.ref, "refs/heads/feat");
 });
 
+test("findPlan: few git processes, one content read per process, and a moved branch is seen", (t) => {
+  const g = require(LIB + "git.js");
+  const r = scratchRepo();
+  t.after(() => cleanup(r.dir));
+  const P = "docs/superpowers/plans/";
+  const spec = (n) => `docs/superpowers/specs/count-${n}-design.md`;
+  const text = (n) => `# é ${n}\n\n**Spec:** ${spec(n)}\n\nno newline at the end`;
+  r.commit("base");
+  for (const b of ["one", "two"]) {
+    r.git("checkout", "-q", "-b", b, "main");
+    for (const n of [1, 2, 3, 4]) r.write(`${P}${b}-${n}.md`, text(`${b}-${n}`));
+    r.commit(b);
+  }
+  r.git("checkout", "-q", "main");
+  // every git process, this one's children included, writes its argv to the trace file
+  const trace = path.join(r.dir, "trace.log");
+  const calls = (fn) => {
+    fs.rmSync(trace, { force: true });
+    process.env.GIT_TRACE = trace;
+    try { fn(); } finally { delete process.env.GIT_TRACE; }
+    return fs.readFileSync(trace, "utf8").split("\n").filter((l) => /trace: built-in: git /.test(l)).map((l) => l.replace(/^.*built-in: git /, "").split(" ")[0]);
+  };
+  let f;
+  // main, one, two: one listing each; all eight plans in one read
+  assert.deepStrictEqual(calls(() => { f = g.findPlan(r.dir, spec("two-3")); }), ["for-each-ref", "ls-tree", "ls-tree", "ls-tree", "cat-file"]);
+  assert.deepStrictEqual(f, { path: `${P}two-3.md`, text: text("two-3"), ref: "refs/heads/two" });
+  assert.deepStrictEqual(calls(() => { f = g.findPlan(r.dir, spec("one-1")); }), ["for-each-ref"]);
+  assert.strictEqual(f.path, `${P}one-1.md`);
+  r.git("checkout", "-q", "two");
+  r.write(`${P}two-5.md`, text("two-5"));
+  r.commit("later");
+  r.git("checkout", "-q", "main");
+  assert.deepStrictEqual(calls(() => { f = g.findPlan(r.dir, spec("two-5")); }), ["for-each-ref", "ls-tree", "cat-file"]);
+  assert.strictEqual(f.path, `${P}two-5.md`);
+  r.git("branch", "-q", "-D", "two");
+  assert.strictEqual(g.findPlan(r.dir, spec("two-5")), null);
+});
+
+test("findPlan: a plan whose content git cannot read is left out, the others are still found", (t) => {
+  const g = require(LIB + "git.js");
+  const r = scratchRepo();
+  t.after(() => cleanup(r.dir));
+  const P = "docs/superpowers/plans/";
+  const spec = (n) => `docs/superpowers/specs/lost-${n}-design.md`;
+  r.commit("base");
+  r.git("checkout", "-q", "-b", "side");
+  for (const n of ["a", "b", "c"]) r.write(`${P}${n}.md`, `# ${n}\n\n**Spec:** ${spec(n)}\n`);
+  r.commit("plans");
+  const oid = r.git("rev-parse", `side:${P}b.md`);
+  r.git("checkout", "-q", "main");
+  fs.rmSync(path.join(r.dir, ".git/objects", oid.slice(0, 2), oid.slice(2)), { force: true });
+  assert.strictEqual(g.findPlan(r.dir, spec("b")), null);
+  assert.strictEqual(g.findPlan(r.dir, spec("a")).path, `${P}a.md`);
+  assert.strictEqual(g.findPlan(r.dir, spec("c")).path, `${P}c.md`);
+});
+
 // ---- validate ----
 function fixture(t, { manifest = {}, tasks = [["new.txt"]], files = { "old.txt": "x\n", "log.txt": "l\n" }, noTasks = false } = {}) {
   const r = scratchRepo();
```

```json:metadata
{"files": ["engine/lib/registry/git.js", "engine/test/manifest.test.js"], "verifyCommand": "(cd engine && node --test test/manifest.test.js test/own_files.test.js test/stale_facts.test.js)", "acceptanceCriteria": ["with three branches and eight plans the first call starts exactly `for-each-ref`, three `ls-tree` and one `cat-file`; a second call for another spec starts only `for-each-ref`", "a commit made on a branch between two calls is seen by the second, and a deleted branch no longer gives a plan", "a plan blob that git cannot read is left out and the others are still found", "the matching rule and its order are unchanged: the existing `findPlan` tests pass unedited, and `board/metrics.py` is not touched"], "modelTier": "mechanical"}
```

### Task 4: computeFacts checks paths in one git call

**Goal:** `computeFacts` learns which touched paths exist at the base from one `git cat-file --batch-check` instead of two processes per path.

**Files:**
- Modify: `engine/lib/registry/git.js`
- Modify: `engine/lib/registry/facts.js`
- Test: `engine/test/manifest.test.js`

**Acceptance Criteria:**
- [ ] `existingAt(repo, ref, paths)` returns a Set with the same answers as `existsAt` for present, absent, directory, non-ASCII and spaced paths, from one git process
- [ ] an unknown ref and an empty list give an empty Set
- [ ] `computeFacts` gives the same facts as before (`own_files.test.js` and `stale_facts.test.js` pass unedited)

**Verify:** `(cd engine && node --test test/manifest.test.js test/own_files.test.js test/stale_facts.test.js)` → exit 0, `fail 0` (about 1 min)

**Steps:**

- [ ] **Step 1: See it fail.** Apply only the test part of the patch and run the Verify command. Expected: one failure, `g.existingAt is not a function`. Mutation: counting a `missing` line as present fails the same test.
- [ ] **Step 2: Apply the whole patch** of this task's section in the plan (`git apply`).
- [ ] **Step 3: Run the Verify command.** Expected: exit 0, `fail 0` (about 1 min).
- [ ] **Step 4: Commit** the task's files: `git commit -m "perf(registry): check the touched paths of a spec with one git call"`

**Patch:**

```diff
diff --git a/engine/lib/registry/facts.js b/engine/lib/registry/facts.js
index a34070d1..e2e7152d 100644
--- a/engine/lib/registry/facts.js
+++ b/engine/lib/registry/facts.js
@@ -1,5 +1,5 @@
 "use strict";
-const { git, existsAt, show, findPlan, ownFiles } = require("./git.js");
+const { git, existingAt, show, findPlan, ownFiles } = require("./git.js");
 const { parseManifest } = require("./manifest.js");
 
 const EXCLUDED = "docs/superpowers/";
@@ -30,8 +30,9 @@ function computeFacts(repo, spec, base, head) {
   const touchedSet = new Set(touched);
   const violations = writes.filter((w) => w.mode === "append" && touchedSet.has(w.path) && appendViolation(repo, base, head, w.path)).map((w) => w.path);
   const mode = new Map(writes.map((w) => [w.path, w.mode]));
-  const existed = touched.filter((p) => existsAt(repo, base, p));
-  const created = touched.filter((p) => !existsAt(repo, base, p));
+  const atBase = existingAt(repo, base, touched);
+  const existed = touched.filter((p) => atBase.has(p));
+  const created = touched.filter((p) => !atBase.has(p));
   const okExisting = existed.filter((p) => ["modify", "append"].includes(mode.get(p)) && !violations.includes(p));
   const okCreated = created.filter((p) => mode.get(p) === "create");
   const declared = new Set(writes.map((w) => w.path).filter((p) => !violations.includes(p)));
diff --git a/engine/lib/registry/git.js b/engine/lib/registry/git.js
index 0d6cfa36..65fc8e3a 100644
--- a/engine/lib/registry/git.js
+++ b/engine/lib/registry/git.js
@@ -13,6 +13,15 @@ function existsAt(repo, ref, rel) {
   return git(repo, ["cat-file", "-e", `${ref}:${rel}`]).rc === 0;
 }
 
+// existingAt(repo, ref, paths) -> Set of the paths that exist at ref: existsAt's answer for each, from one git process.
+function existingAt(repo, ref, paths) {
+  if (!paths.length) return new Set();
+  const r = spawnSync("git", ["-C", repo, "cat-file", "--batch-check=%(objecttype)"],
+    { input: paths.map((p) => `${ref}:${p}\n`).join(""), encoding: "utf8", maxBuffer: Infinity });
+  const lines = r.status === 0 ? r.stdout.split("\n") : []; // one line per path, in order; "<name> missing" when absent
+  return new Set(paths.filter((_, i) => ["blob", "tree", "commit"].includes(lines[i])));
+}
+
 function show(repo, ref, rel) {
   const r = git(repo, ["show", `${ref}:${rel}`]);
   return r.rc === 0 ? r.out : null;
@@ -140,4 +149,4 @@ function ownFiles(repo, base, head) {
   return [...new Set(log.out.split("\n").filter((p) => p && !p.startsWith(EXCLUDED)))];
 }
 
-module.exports = { git, existsAt, show, mainRoot, findPlan, ownFiles };
+module.exports = { git, existsAt, existingAt, show, mainRoot, findPlan, ownFiles };
diff --git a/engine/test/manifest.test.js b/engine/test/manifest.test.js
index fe176561..2a366569 100644
--- a/engine/test/manifest.test.js
+++ b/engine/test/manifest.test.js
@@ -54,6 +54,26 @@ test("git.js helpers on a real repo", (t) => {
   assert.strictEqual(fs.realpathSync(g.mainRoot(wt)), fs.realpathSync(r.dir));
 });
 
+test("existingAt: the same answers as existsAt, from one git process", (t) => {
+  const g = require(LIB + "git.js");
+  const r = scratchRepo();
+  t.after(() => cleanup(r.dir));
+  for (const p of ["a.txt", "with space.txt", "é.txt", "dir/in.txt"]) r.write(p, "x\n");
+  const sha = r.commit("one");
+  r.write("later.txt", "x\n");
+  r.commit("two");
+  const paths = ["later.txt", "a.txt", "none.txt", "with space.txt", "no such.txt", "é.txt", "dir", "dir/in.txt", "a.txt/x"];
+  const trace = path.join(r.dir, "trace.log");
+  process.env.GIT_TRACE = trace;
+  let got;
+  try { got = g.existingAt(r.dir, sha, paths); } finally { delete process.env.GIT_TRACE; }
+  assert.strictEqual(fs.readFileSync(trace, "utf8").split("built-in: git ").length - 1, 1);
+  assert.deepStrictEqual([...got], ["a.txt", "with space.txt", "é.txt", "dir", "dir/in.txt"]);
+  assert.deepStrictEqual([...got], paths.filter((p) => g.existsAt(r.dir, sha, p)));
+  assert.strictEqual(g.existingAt(r.dir, "nonexistent-ref", ["a.txt"]).size, 0);
+  assert.strictEqual(g.existingAt(r.dir, sha, []).size, 0);
+});
+
 test("findPlan: working tree beats a branch; #part line beats a plain one", (t) => {
   const g = require(LIB + "git.js");
   const r = scratchRepo();
```

```json:metadata
{"files": ["engine/lib/registry/git.js", "engine/lib/registry/facts.js", "engine/test/manifest.test.js"], "verifyCommand": "(cd engine && node --test test/manifest.test.js test/own_files.test.js test/stale_facts.test.js)", "acceptanceCriteria": ["`existingAt(repo, ref, paths)` returns a Set with the same answers as `existsAt` for present, absent, directory, non-ASCII and spaced paths, from one git process", "an unknown ref and an empty list give an empty Set", "`computeFacts` gives the same facts as before (`own_files.test.js` and `stale_facts.test.js` pass unedited)"], "modelTier": "mechanical"}
```

### Task 5: live check on a copy, and the wider suites

**Goal:** A script proves the spec's "Done when" lines on a scratch copy of the live data, and the suites the change can reach pass.

**Files:**
- Create: `docs/superpowers/notes/2026-12-25-queue-report-gaps-check.js`

**Acceptance Criteria:**
- [ ] the old and the new `findPlan` give the same plan for every spec of batches 2026-12-11-2 and 2026-12-21-2 (20 of 20 when planned)
- [ ] `registry report 2026-12-11-2` ends in under 60 s and none of its rows is an `n/a: <error>` row
- [ ] a queue report made from the copy has its registry and sleep parts, and no report call failed
- [ ] `awake sleeps 2026-12-11T10:03:11.815Z` gives the same as without `.815`; `…:11.8x5Z` exits 2
- [ ] the queue report, engine CLI and plan warning tests pass

**Verify:** `node docs/superpowers/notes/2026-12-25-queue-report-gaps-check.js && (cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_queue_report.test.js test/engine_cli.test.js test/plan_warnings.test.js test/split_warning.test.js)` → exit 0; the script ends with `ALL PASS`, the tests with `fail 0` (about 4 min in all)

**Steps:**

- [ ] **Step 1: Know what a failure looks like.** There is no RED run on the old code: its report takes tens of minutes. The planner proved that the script can fail: with a broken `facts.js` it printed `FAIL - registry report 2026-12-11-2 has the facts of every spec: 18 rows, 18 failed` and exited 1.
- [ ] **Step 2: Apply the whole patch** of this task's section in the plan (`git apply`).
- [ ] **Step 3: Run the Verify command.** Expected: exit 0; the script ends with `ALL PASS`, the tests with `fail 0` (about 4 min in all). If only the `under 60 s` line fails, look at the load it prints: the report takes 34 to 41 s at a load average of 7 to 11, but took 88.6 s once while other agents ran git. Run the command again when the Mac is quieter; do not raise the limit. A second failure is a real one.
- [ ] **Step 4: Commit** the task's files: `git commit -m "test(registry): check the queue report on a copy of the live data"`

**Patch:**

```diff
diff --git a/docs/superpowers/notes/2026-12-25-queue-report-gaps-check.js b/docs/superpowers/notes/2026-12-25-queue-report-gaps-check.js
new file mode 100644
index 00000000..bca9fdd1
--- /dev/null
+++ b/docs/superpowers/notes/2026-12-25-queue-report-gaps-check.js
@@ -0,0 +1,134 @@
+"use strict";
+// The live check of docs/superpowers/plans/2026-12-25-queue-report-gaps.md: run it from the checkout under test,
+//   node docs/superpowers/notes/2026-12-25-queue-report-gaps-check.js
+// It copies the live repository's branches, its metrics files and the engine database into a temp directory, then checks
+// there: (1) the old and the new findPlan give the same plan for every spec of two batches; (2) `registry report` of the
+// 19-spec batch ends in under 60 s and has the facts of every spec; (3) the queue report of the queue that held that batch
+// has its registry and sleep parts; (4) `awake sleeps` takes a time with milliseconds. It only reads live data: the
+// metrics, the database, the sleep log. Exit 0: all hold.
+const fs = require("node:fs");
+const os = require("node:os");
+const path = require("node:path");
+const cp = require("node:child_process");
+const { DatabaseSync } = require("node:sqlite");
+
+const OLD = "5203844a"; // the last commit with the old findPlan
+const BIG = "2026-12-11-2";
+const BATCHES = [BIG, "2026-12-21-2"];
+const LIMIT_S = 60;
+
+const CODE = path.resolve(__dirname, "../../..");
+const out = (...a) => console.log(...a);
+let bad = 0;
+const check = (name, ok, more = "") => { out(`${ok ? "ok  " : "FAIL"} - ${name}${more ? `: ${more}` : ""}`); if (!ok) bad += 1; };
+const sh = (cmd, args, o = {}) => cp.execFileSync(cmd, args, { encoding: "utf8", maxBuffer: Infinity, ...o });
+
+const live = path.dirname(sh("git", ["-C", CODE, "rev-parse", "--path-format=absolute", "--git-common-dir"]).trim());
+const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "qrg-")));
+process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
+for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(130));
+
+// The copy: its own refs, index and config; the live objects are borrowed read-only (alternates). Same folder name, because
+// metrics.py names the engine database after it.
+const repo = path.join(tmp, path.basename(live));
+const git = (...a) => sh("git", ["-C", repo, ...a]);
+sh("git", ["init", "-q", "-b", "main", repo]);
+fs.writeFileSync(path.join(repo, ".git/objects/info/alternates"), path.join(live, ".git/objects") + "\n");
+const refs = sh("git", ["-C", live, "for-each-ref", "--format=create %(refname) %(objectname)", "refs/heads"]);
+sh("git", ["-C", repo, "update-ref", "--stdin"], { input: refs });
+for (const [k, v] of [["user.name", "t"], ["user.email", "t@t"], ["commit.gpgsign", "false"], ["core.hooksPath", "/dev/null"]]) git("config", k, v);
+git("reset", "-q", "--hard", "main");
+fs.cpSync(path.join(live, "docs/superpowers/metrics"), path.join(repo, "docs/superpowers/metrics"), { recursive: true });
+
+const engineDir = path.join(tmp, "engine");
+const state = path.join(tmp, "state");
+fs.mkdirSync(engineDir); fs.mkdirSync(state);
+const dbFile = path.join(engineDir, `${path.basename(live)}.sqlite`);
+const liveDb = new DatabaseSync(path.join(os.homedir(), ".local/state/agent-board/engine", `${path.basename(live)}.sqlite`), { readOnly: true });
+liveDb.exec(`VACUUM INTO '${dbFile.replace(/'/g, "''")}'`);
+liveDb.close();
+const env = { ...process.env, TC_ENGINE_DIR: engineDir, TC_STATE: state, TC_IMPROVE_TICK: "0", TMUX: process.env.TMUX || "/dev/null,0,0" };
+delete env.REGISTRY_METRICS_CMD;
+Object.assign(process.env, env);
+const ctl = path.join(CODE, "bin/tmux-ctl");
+
+// 1. The old module runs unchanged; only its repeated git calls are answered from memory, else it takes minutes per spec.
+// A `git show <ref>:<plan>` counts as repeated when another branch has the same blob there.
+const lines = fs.readFileSync(path.join(repo, "docs/superpowers/metrics/runs.jsonl"), "utf8").split("\n").filter(Boolean)
+  .map((l) => { try { return JSON.parse(l); } catch (_) { return {}; } });
+const specs = [...new Set(BATCHES.flatMap((b) => lines.filter((l) => l.batch === b)
+  .flatMap((l) => [...(l.specs && Array.isArray(l.specs) ? l.specs : []), ...Object.keys(l.assignment || {}), ...(typeof l.spec === "string" ? [l.spec] : [])])))].sort();
+const real = cp.spawnSync;
+const seen = new Map();
+const blobOf = new Map(); // "<ref>:<path>" -> blob id
+for (const ref of git("for-each-ref", "--format=%(refname)", "refs/heads").split("\n").filter(Boolean)) {
+  for (const l of git("ls-tree", ref, "docs/superpowers/plans/").split("\n").filter(Boolean)) {
+    const [meta, name] = l.split("\t");
+    blobOf.set(`${ref}:${name}`, meta.split(" ")[2]);
+  }
+}
+const oldFile = path.join(tmp, "old_git.js");
+fs.writeFileSync(oldFile, sh("git", ["-C", CODE, "show", `${OLD}:engine/lib/registry/git.js`]));
+cp.spawnSync = (cmd, args, o) => {
+  const k = (args[2] === "show" && blobOf.get(args[3])) || JSON.stringify([cmd, args]);
+  if (!seen.has(k)) seen.set(k, real(cmd, args, o));
+  return seen.get(k);
+};
+const old = require(oldFile);
+cp.spawnSync = real;
+const now = require(path.join(CODE, "engine/lib/registry/git.js"));
+let same = 0, found = 0;
+for (const s of specs) {
+  const a = old.findPlan(repo, s), b = now.findPlan(repo, s);
+  if (a) found += 1;
+  if (JSON.stringify(a) === JSON.stringify(b)) same += 1;
+  else out(`differs: ${s}: old ${a && `${a.path} ${a.ref}`}, new ${b && `${b.path} ${b.ref}`}`);
+}
+check(`old and new findPlan agree`, specs.length >= 20 && found > 0 && same === specs.length, `${same} of ${specs.length} specs, ${found} with a plan`);
+
+// 2. The analysis file goes first: the report then also makes it, the longest path.
+fs.rmSync(path.join(repo, `docs/superpowers/metrics/analysis/${BIG}.md`), { force: true });
+const t0 = process.hrtime.bigint();
+const r = cp.spawnSync(ctl, ["registry", "report", BIG], { cwd: repo, encoding: "utf8", env });
+const took = Number(process.hrtime.bigint() - t0) / 1e9;
+check(`registry report ${BIG} under ${LIMIT_S} s`, r.status === 0 && took < LIMIT_S, `${took.toFixed(1)} s, exit ${r.status}, load ${os.loadavg()[0].toFixed(1)}, ${(r.stderr || r.stdout).trim().split("\n")[0]}`);
+
+// A spec whose facts fail is one `n/a: <error>` row and exit 0, so the exit code alone does not show it.
+const rows = (fs.readFileSync(path.join(repo, `docs/superpowers/metrics/analysis/${BIG}.md`), "utf8").split("## Prediction against outcome")[1] || "")
+  .split("\n\n").find((p) => p.startsWith("| spec |"))?.split("\n").slice(2) || [];
+const noFacts = rows.filter((l) => /\| n\/a: /.test(l));
+check(`registry report ${BIG} has the facts of every spec`, rows.length >= 18 && noFacts.length === 0, `${rows.length} rows, ${noFacts.length} failed${noFacts.length ? `, first: ${noFacts[0]}` : ""}`);
+
+// 3. The database as it was just before that queue finished, and none of its report steps.
+const db = require(path.join(CODE, "engine/lib/engine/db.js")).open(path.basename(live)); // the copy, through the code under test: it adds the tables and columns the live database does not have yet
+const last = db.prepare("SELECT MAX(e.seq) AS s FROM events e JOIN specs s ON s.id=e.spec WHERE e.kind='spec_added' AND s.batch=?").get(BIG).s;
+const fin = db.prepare("SELECT MIN(seq) AS s FROM events WHERE kind='queue_finished' AND seq>?").get(last).s;
+if (fin) db.prepare("DELETE FROM events WHERE seq>=?").run(fin);
+db.exec("DELETE FROM steps WHERE kind IN ('registry_report', 'commit_report', 'artifact', 'awake_off')");
+// Every call that would leave the copy (a page, the keep-awake hold) is only logged.
+const wrap = path.join(tmp, "tmux-ctl");
+fs.writeFileSync(wrap, `#!/bin/sh\ncase "$1 $2" in\n  "metrics report"|"metrics status"|"registry report"|"awake sleeps") exec "${ctl}" "$@" ;;\nesac\necho "$@" >> "${tmp}/not-run.log"\n`, { mode: 0o755 });
+const qr = require(path.join(CODE, "engine/lib/engine/queue_report.js"));
+const rel = qr.write({ db, repo, project: path.basename(live), tmuxCtl: wrap, env });
+const failed = db.prepare("SELECT key, result FROM steps WHERE kind='registry_report' AND state<>'done'").all();
+const ran = db.prepare("SELECT key FROM steps WHERE kind='registry_report' AND state='done'").all().map((x) => x.key.split(":")[0]);
+db.close();
+const text = fs.readFileSync(path.join(repo, rel), "utf8");
+const SECTIONS = ["Metrics", "Seen", "Sleep", "Improve"]; // in the report's order; a batch's own text has "## " headings too
+const part = (name) => {
+  const from = text.indexOf(`\n## ${name}\n`);
+  const to = text.indexOf(`\n## ${SECTIONS[SECTIONS.indexOf(name) + 1]}\n`, from);
+  return from < 0 || to < 0 ? "" : text.slice(from + name.length + 5, to).trim();
+};
+check("the queue report has every registry part", new RegExp(`^### Batch ${BIG}$`, "m").test(part("Metrics")) && /^Analysis: \S/m.test(part("Metrics")) && !/^Analysis: \(not available/m.test(part("Metrics")),
+  `${(part("Metrics").match(/^Analysis: /gm) || []).length} analysis lines`);
+check("the queue report has its sleep part", part("Sleep") !== "" && !/not available/.test(part("Sleep")) && ran.includes("awake_sleeps"), `${part("Sleep").split("\n").length} lines, first: ${part("Sleep").split("\n")[0]}`);
+check("no report call failed", failed.length === 0 && ran.length >= 4, `${ran.length} calls done${failed.map((f) => `; ${f.key}: ${f.result}`).join("")}`);
+
+// 4. The time the engine sent for that queue, against the same time without its milliseconds, on the real sleep log.
+const sleeps = (t) => { const p = cp.spawnSync(ctl, ["awake", "sleeps", t], { cwd: repo, encoding: "utf8", env }); return JSON.stringify([p.status, p.stdout, p.stderr]); };
+const [ms, plain, broken] = ["2026-12-11T10:03:11.815Z", "2026-12-11T10:03:11Z", "2026-12-11T10:03:11.8x5Z"].map(sleeps);
+check("awake sleeps gives the same with and without milliseconds", ms === plain && JSON.parse(ms)[0] === 0);
+check("awake sleeps refuses a malformed time", JSON.parse(broken)[0] === 2, JSON.parse(broken)[2].trim());
+out(bad ? `FAILED: ${bad}` : "ALL PASS");
+process.exitCode = bad ? 1 : 0;
```

```json:metadata
{"files": ["docs/superpowers/notes/2026-12-25-queue-report-gaps-check.js"], "verifyCommand": "node docs/superpowers/notes/2026-12-25-queue-report-gaps-check.js && (cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_queue_report.test.js test/engine_cli.test.js test/plan_warnings.test.js test/split_warning.test.js)", "acceptanceCriteria": ["the old and the new `findPlan` give the same plan for every spec of batches 2026-12-11-2 and 2026-12-21-2 (20 of 20 when planned)", "`registry report 2026-12-11-2` ends in under 60 s and none of its rows is an `n/a: <error>` row", "a queue report made from the copy has its registry and sleep parts, and no report call failed", "`awake sleeps 2026-12-11T10:03:11.815Z` gives the same as without `.815`; `…:11.8x5Z` exits 2", "the queue report, engine CLI and plan warning tests pass"], "modelTier": "mechanical"}
```
