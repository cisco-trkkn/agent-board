# Worktree PATH and Settling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A session launched from a worktree runs that worktree's `tmux-ctl`, and a reworded line or a comment no longer settles a pair of contradicting memory notes.

**Architecture:** `ab_path` always puts the checkout's `bin` first, and a small SessionStart script repeats that inside the session through `CLAUDE_ENV_FILE`. `history_refusal` gets two more reasons to refuse a file quote: one compares words with the file as it stood at the end of the losing entry's day, the other uses a new module that finds comments in code.

**Tech Stack:** zsh, bash, Python 3.9 `unittest`, git, the Claude Code plugin hooks.

**Spec:** `docs/superpowers/specs/2026-12-31-worktree-path-and-settling-design.md`

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-31-worktree-path-and-settling-design.md",
 "base": "2e576616f47ff48aaff733ffb4281f5b819f8f2e",
 "depends_on": [],
 "writes": [
  {
   "path": "bin/_ab_claude.zsh",
   "mode": "modify"
  },
  {
   "path": "tools/tests/test_prompt_argv.zsh",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_restart_orchestrator.py",
   "mode": "modify"
  },
  {
   "path": "board/dream_evidence.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_dream_evidence.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_dream_pairs_run.py",
   "mode": "modify"
  },
  {
   "path": "board/code_comments.py",
   "mode": "create"
  },
  {
   "path": "board/tests/test_code_comments.py",
   "mode": "create"
  },
  {
   "path": "claude/plugin/scripts/session-path.sh",
   "mode": "create"
  },
  {
   "path": "claude/hooks/tests/test-session-path.sh",
   "mode": "create"
  },
  {
   "path": "claude/plugin/hooks/hooks.json",
   "mode": "modify"
  },
  {
   "path": "claude/hooks/tests/test-hook-inventory.sh",
   "mode": "modify"
  },
  {
   "path": "docs/ARCHITECTURE.md",
   "mode": "modify"
  }
 ],
 "reads": [],
 "produces": [
  "code_comments.style_of",
  "code_comments.comment_masks",
  "code_comments.code_holds",
  "session-path.sh"
 ],
 "consumes": [],
 "tests": [
  "tools/tests/test_prompt_argv.zsh",
  "board/tests/test_restart_orchestrator.py",
  "board/tests/test_dream_evidence.py",
  "board/tests/test_dream_pairs_run.py",
  "board/tests/test_code_comments.py",
  "claude/hooks/tests/test-session-path.sh",
  "claude/hooks/tests/test-hook-inventory.sh"
 ]
}
```

## Global Constraints

- The code runs on Python 3.9: the Verify lines use `/usr/bin/python3`, which is 3.9 on this Mac. macOS has no `timeout` command.
- The repo is public: no client name and no other project's name in code, tests, commits or the PR.
- Nothing touches the live engine, board, bridges, sessions or state folders. A scratch tmux server uses its own socket and `-f /dev/null`.
- Only Task 7 writes a protected path (`docs/superpowers/improve/protected.txt`), and only `claude/plugin/hooks/hooks.json`.
- `HISTORY_SECONDS` (10 s) covers all git calls of one `history_refusal`, the added ones included.
- Pairs already settled are not reopened. `~/.zshrc` and the `~/.local/bin` links stay as they are.
- Commit messages end with the attribution trailer your harness specifies.

**User decisions (already made):**
- 2026-12-31, on the spec's approaches: "go with your recommendations" (the ones marked **yes** in the spec's table).

## Probe results

Run by the lead on 2026-12-31 with Claude Code 2.1.358. Each run was one headless `claude -p` session launched from the worktree, with the worktree's `bin` first in `PATH`, as `ab_path` now gives it. The question: which `tmux-ctl` does the Bash tool find by name?

| Run | Hook | Started from | Verdict | Found |
| --- | --- | --- | --- | --- |
| Probe | added to a scratch copy of the plugin | not recorded here | `wins` | the worktree's `bin/tmux-ctl` |
| Control 1 | none | the lead's agent shell | `wins` | the worktree's `bin/tmux-ctl` |
| Control 2 | none | a clean login shell (`env -i … zsh -lic`), with `~/.local/bin` second in `PATH` | `wins` | the worktree's `bin/tmux-ctl` |

So, in these headless runs, the hook has no shown effect: with this version, the `PATH` of Task 1 is enough. Limit: an interactive session was not tried.

## Design choices

- **Registered directly, not through the router.** SessionStart scripts normally get a row in `hook-routes.tsv`. The two rows there use up the router's 10 s, and the inventory test requires the router's timeout to cover the sum, so a third row would change two protected files. A direct entry changes one, and it is the form the probe tried.
- **Old passage (rule 1).** A run of words, whatever the line breaks, half as long again as the quoted line. It must hold every different word of the line; order does not count.
- **The branch's own history (rule 1).** The old file is read along the first parents: a side branch merged after the entry's day was not on the branch that day.
- **Unclear means comment (rule 2).** The scan is not a parser. Where it cannot tell, it mostly takes text for a comment, which costs a question. Known gap: an unbalanced quote mark in code before a comment that also holds one can hide that comment. Python docstrings are strings, so they count as code.

## Review Focus

1. A checkout whose path has a space or a quote: the hook must still find its `tmux-ctl` (Task 6, both shells).
2. A session that is resumed or cleared several times: one `export` line, not one per start (Task 6).
3. A side branch with the same sentence, merged after the entry's day: the line is still new proof (Task 3, `test_a_side_branch_merged_later_does_not_count`).
4. A `#` inside a string, `$#` or `${x#y}`: code, not a comment (Task 4, `test_python` and `test_shell`).
5. A script without a file ending, such as those in `bin/`: its comments are still comments (Task 5, `test_a_script_without_an_ending_is_code`).

---

### Task 1: ab_path puts the checkout's bin first, once

**Goal:** `ab_path` returns `PATH` with `$AB_REPO/bin` first and only once, wherever it stood before.

**Files:**
- Modify: `bin/_ab_claude.zsh`
- Test: `tools/tests/test_prompt_argv.zsh`

**Acceptance Criteria:**
- [ ] `ab_path` with `<repo>/bin` late and twice in `PATH` returns it first and once; the other entries keep their order, one with a space included
- [ ] another checkout's `bin` that stood first comes after `<repo>/bin`; an absent `<repo>/bin` is added
- [ ] `tools/tests/test_prompt_argv.zsh` no longer strips `<repo>/bin` from its own path, and passes with `<repo>/bin` late in the caller's `PATH`

**Verify:** `env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS zsh -c 'PATH="/usr/bin:$PWD/bin:$PATH" zsh tools/tests/test_prompt_argv.zsh'` → last line `ALL PASS`, exit 0

**Seen by the planner:** without the change four checks fail (`orchestrator puts <repo>/bin first`, `set-environment PATH has <repo>/bin` and the two first `ab_path` checks) when the caller's `PATH` holds `<repo>/bin` late; with it, `ALL PASS`. Seven other test files that start Claude through these launchers also pass.

**Steps:**

- [ ] **Step 1: Apply the patch** below (`git apply`), which holds the complete code and tests.
- [ ] **Step 2: Run the Verify line.**
- [ ] **Step 3: Commit**, ending with the attribution trailer your harness specifies:

```bash
git add bin/_ab_claude.zsh tools/tests/test_prompt_argv.zsh
git commit -m "fix(bin): ab_path always puts the checkout's own bin first"
```

**Patch:**

```diff
diff --git a/bin/_ab_claude.zsh b/bin/_ab_claude.zsh
index 1ab38780..6e035008 100644
--- a/bin/_ab_claude.zsh
+++ b/bin/_ab_claude.zsh
@@ -1,4 +1,5 @@
 # _ab_claude.zsh — sourced. The flags and PATH every agent-board Claude starts with.
 AB_REPO="${${(%):-%x}:A:h:h}"
 ab_claude_args() { print -r -- "--settings ${(q)AB_REPO}/claude/session-settings.json --plugin-dir ${(q)AB_REPO}/claude/plugin" }
-ab_path() { if (( ${path[(Ie)$AB_REPO/bin]} )); then print -r -- "$PATH"; else print -r -- "$AB_REPO/bin:$PATH"; fi }
+# PATH with <repo>/bin first and only once: a later copy of it, or another checkout's bin before it, must not win.
+ab_path() { local -a dirs=("$AB_REPO/bin" "${(@)path:#$AB_REPO/bin}"); print -r -- "${(@j.:.)dirs}" }
diff --git a/tools/tests/test_prompt_argv.zsh b/tools/tests/test_prompt_argv.zsh
index e2652f20..3a1c3018 100644
--- a/tools/tests/test_prompt_argv.zsh
+++ b/tools/tests/test_prompt_argv.zsh
@@ -1,6 +1,5 @@
 source "${0:A:h}/lib.zsh"
 R="${0:A:h:h:h}"            # the checkout under test, not the live install
-path=(${path:#$R/bin})      # ab_path keeps a PATH that already holds <repo>/bin; the "<repo>/bin first" checks need it absent
 tt_setup
 stub="$(mktemp -d)"; trap 'rm -rf "$stub"; tt_teardown' EXIT INT TERM
 print -r -- '#!/bin/sh
@@ -36,6 +35,13 @@ check "set-environment PATH has <repo>/bin" grep -qE "^PATH=${R}/bin:" <<< "$(tt
 out2="$(TC_TMUX=/nonexistent PATH="$stub:$PATH" $R/bin/claude-orchestrator 2>&1)"
 check "failing set-environment does not stop the launch" grep -qxF -- '--settings' <<< "$out2"
 
+# ab_path alone, on a PATH that holds <repo>/bin late and twice
+abp() { PATH="$1" /bin/zsh -fc 'source "$1/bin/_ab_claude.zsh"; ab_path' _ "$R" }
+# mutation: return PATH as it is when <repo>/bin is in it -> the first two fail
+check "ab_path: a late <repo>/bin comes first, once" test "$(abp "/a:/b c:$R/bin:/usr/bin:$R/bin")" = "$R/bin:/a:/b c:/usr/bin"
+check "ab_path: another checkout's bin does not stay in front" test "$(abp "/other/bin:$R/bin")" = "$R/bin:/other/bin"
+check "ab_path: an absent <repo>/bin is added" test "$(abp "/usr/bin:/bin")" = "$R/bin:/usr/bin:/bin"
+
 # a clone in a directory with a space (and a quote): each path is one argv word, no backslash left over
 sp="$(mktemp -d)/my proj's"; mkdir -p "$sp"; sp="${sp:A}"; cp -R "$R/bin" "$R/claude" "$sp/"
 out3="$(HOME="$sp" TC_TMUX=/nonexistent PATH="$stub:$PATH" "$sp/bin/claude-orchestrator" 2>&1)"
```

```json:metadata
{"files": ["bin/_ab_claude.zsh", "tools/tests/test_prompt_argv.zsh"], "verifyCommand": "env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS zsh -c 'PATH=\"/usr/bin:$PWD/bin:$PATH\" zsh tools/tests/test_prompt_argv.zsh'", "acceptanceCriteria": ["`ab_path` with `<repo>/bin` late and twice in `PATH` returns it first and once; the other entries keep their order, one with a space included", "another checkout's `bin` that stood first comes after `<repo>/bin`; an absent `<repo>/bin` is added", "`tools/tests/test_prompt_argv.zsh` no longer strips `<repo>/bin` from its own path, and passes with `<repo>/bin` late in the caller's `PATH`"], "modelTier": "mechanical"}
```

---

### Task 2: Check that the restart test reads no live state

**Goal:** A test proves that `test_restart_orchestrator.py` ignores a busy status for pane `%7` in the default state folder. The isolation itself is already on main (`ba5521f8`, `TC_STATE` in `setUp`).

**Files:**
- Test: `board/tests/test_restart_orchestrator.py`

**Acceptance Criteria:**
- [ ] run directly with `python3 -m unittest`, the file passes while the default state folder (simulated through `TMPDIR`) holds a busy status for pane `%7`
- [ ] the test first shows that the board would read that status file, so it cannot pass on a file nobody reads
- [ ] nothing is written to the live state folder

**Verify:** `/usr/bin/python3 -m unittest board.tests.test_restart_orchestrator` → `OK`

**Seen by the planner:** with `TC_STATE` taken out of `setUp` the new test and two older ones fail; as it is on main, all 17 pass on Python 3.9. The test passes without any code change, because the fix is already on main.

**Steps:**

- [ ] **Step 1: Apply the patch** below (`git apply`), which holds the complete code and tests.
- [ ] **Step 2: Run the Verify line.**
- [ ] **Step 3: Commit**, ending with the attribution trailer your harness specifies:

```bash
git add board/tests/test_restart_orchestrator.py
git commit -m "test(board): the restart test does not read the default state folder"
```

**Patch:**

```diff
diff --git a/board/tests/test_restart_orchestrator.py b/board/tests/test_restart_orchestrator.py
index cb49ac36..a6220286 100644
--- a/board/tests/test_restart_orchestrator.py
+++ b/board/tests/test_restart_orchestrator.py
@@ -1,7 +1,9 @@
 import importlib.util
+import json
 import os
 import subprocess
 import tempfile
+import time
 import unittest
 from unittest import mock
 from pathlib import Path
@@ -176,6 +178,16 @@ class RestartOrchestratorTest(unittest.TestCase):
         self.run_act(fake)
         self.assertEqual(len(fake.find("respawn-pane")), 1)
 
+    def test_a_busy_status_in_the_default_state_folder_is_not_read(self):   # mutation: no TC_STATE in setUp -> refused as busy
+        status = Path(self.elsewhere) / f"tmux-ctl-{os.getuid()}" / "agent-status"   # tc_env.state_dir without TC_STATE
+        status.mkdir(parents=True)
+        (status / "s.json").write_text(json.dumps({"pane": "%7", "state": "busy", "updatedAt": time.time()}))
+        fake = Fake([(1, "claude", False)], rows=["> "])
+        with mock.patch.dict(os.environ, {"TMPDIR": self.elsewhere}):
+            self.assertEqual(server.mod_states(d=status), {"%7": "working"})   # the file is one the board would read
+            self.run_act(fake)
+        self.assertEqual(len(fake.find("respawn-pane")), 1)
+
     def test_no_claude_window_creates_one(self):
         fake = Fake([(2, "shell", False)])
         msg = self.run_act(fake)
```

```json:metadata
{"files": ["board/tests/test_restart_orchestrator.py"], "verifyCommand": "/usr/bin/python3 -m unittest board.tests.test_restart_orchestrator", "acceptanceCriteria": ["run directly with `python3 -m unittest`, the file passes while the default state folder (simulated through `TMPDIR`) holds a busy status for pane `%7`", "the test first shows that the board would read that status file, so it cannot pass on a file nobody reads", "nothing is written to the live state folder"], "modelTier": "mechanical", "review": "skip"}
```

---

### Task 3: A reworded line is not new proof

**Goal:** `history_refusal` refuses a file quote when a passage of the file, as it stood on the pack's branch at the end of the losing entry's day, already holds every word of the quoted line.

**Files:**
- Modify: `board/dream_evidence.py`
- Test: `board/tests/test_dream_evidence.py`
- Test: `board/tests/test_dream_pairs_run.py`

**Acceptance Criteria:**
- [ ] the `4h5x7y` case, rebuilt from the two real versions of the comment, is refused by this rule alone
- [ ] a reflowed prose line is refused; case and punctuation do not count
- [ ] a line whose number, sign, name or path changed after the entry still settles
- [ ] a file that did not exist yet refuses nothing; a git call that fails refuses; the 10 s of `HISTORY_SECONDS` cover the added calls

**Verify:** `/usr/bin/python3 -m unittest board.tests.test_dream_evidence board.tests.test_dream_pairs_run.HistoryCheckTest` → `OK`

**Seen by the planner:** with the added check switched off, the tests for the `4h5x7y` case, a reflowed line, case and punctuation, the end of the day, the time limit and an unreadable old file fail; 12 further mutations of the word pattern, the window, the day, `--first-parent` and each failing git call are each caught by a test. All pass with the change, on Python 3.9.

**Steps:**

- [ ] **Step 1: Apply the patch** below (`git apply`), which holds the complete code and tests.
- [ ] **Step 2: Run the Verify line.**
- [ ] **Step 3: Commit**, ending with the attribution trailer your harness specifies:

```bash
git add board/dream_evidence.py board/tests/test_dream_evidence.py board/tests/test_dream_pairs_run.py
git commit -m "fix(board): a reworded line is not new proof for a memory pair"
```

**Patch:**

```diff
diff --git a/board/dream_evidence.py b/board/dream_evidence.py
index bb7bb742..e2eed4ed 100644
--- a/board/dream_evidence.py
+++ b/board/dream_evidence.py
@@ -28,6 +28,8 @@ PACK_BYTES, RUN_BYTES = 8000, 40000
 BLAME_SECONDS, GATHER_SECONDS = 10, 120   # per file, and for all pairs of a run
 HISTORY_SECONDS = 10   # one history_refusal call: the searches of the whole history for the quoted lines
 WORD_RE = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_./:-]{3,}|\d{2,}")
+# rule 1 of history_refusal: numbers (with their sign), names and paths are words; case and other punctuation do not count
+_PLAIN_WORD = re.compile(r"(?:(?<!\w)-(?=\d))?\w+(?:[./-]\w+)*")
 _DATE_TAIL = re.compile(r" · \d{4}-\d{2}-\d{2}( · src:\S+)?$")
 _TRAILER = re.compile(r"(?:[A-Za-z][A-Za-z-]*: |🤖 )")
 
@@ -220,12 +222,61 @@ def _gone_piece(root, ref, name):
             "text": f'{name} was removed by commit {sha[:12]} "{_clean(subject)}" on {day}'}
 
 
+def _holds_all(old, line):
+    """True when a passage of `old` holds every word of `line`. A passage is a run of words, whatever the line breaks, half
+    as long again as the line: a rewording that added or moved a few words still finds its old self."""
+    need = [w.lower() for w in _PLAIN_WORD.findall(line)]
+    words = [w.lower() for w in _PLAIN_WORD.findall(old)]
+    wanted, size, seen, missing = set(need), len(need) + len(need) // 2, {}, len(set(need))
+    if not missing:
+        return True   # a line without a word says nothing new
+    for i, w in enumerate(words):
+        if w in wanted:
+            seen[w] = seen.get(w, 0) + 1
+            missing -= seen[w] == 1
+        if i >= size and words[i - size] in wanted:
+            seen[words[i - size]] -= 1
+            missing += seen[words[i - size]] == 0
+        if not missing:
+            return True
+    return False
+
+
+def _nothing_new(root, branch, name, texts, since, deadline):
+    """Why the lines `texts` of the file `name` say nothing new after the day `since`, or None. They are compared with
+    the file as it stood on `branch` at the end of that day; a file that did not exist then refuses nothing."""
+    def git(*args):
+        left = deadline - time.monotonic()
+        return None if left <= 0 else _git(root, *args, timeout=left)
+    unread = f"the file as it stood on {since} cannot be read"
+    # the first parents: what the branch itself held that day, not a side branch merged later
+    sha = git("rev-list", "-1", "--first-parent", f"--until={since}T23:59:59", _branch(branch), "--")
+    if sha is None:
+        return unread
+    commit = _text(sha).strip()
+    if not commit:
+        return None
+    entry = git("ls-tree", "--full-tree", commit, "--", name)
+    if entry is None:
+        return unread
+    if _text(entry).split()[1:2] != ["blob"]:
+        return None
+    blob = git("cat-file", "blob", f"{commit}:{name}")
+    if blob is None:
+        return unread
+    old = _clean(_text(blob))
+    if any(_holds_all(old, t) for t in texts):
+        return f"the quoted line only rewords what the file said on {since}"
+    return None
+
+
 def history_refusal(root, pack, loser, evidence):
     """Why the `settled` verdict on `evidence` (from dream_judge.judge) must not be applied to `loser` ("a" or "b"), or
     None when it may. Blame of an excerpt's lines can date old text new, so each file line that holds the quote is
     searched in the whole history of the pack's branch: its oldest commit must be newer than the losing entry. No
-    hit or a search that fails or times out refuses, and HISTORY_SECONDS count for all lines together. Other kinds
-    of evidence are not searched."""
+    hit or a search that fails or times out refuses. The line must also say something the file did not say at the end
+    of the losing entry's day (_nothing_new). HISTORY_SECONDS count for everything together. Other kinds of evidence
+    are not searched."""
     if evidence.get("kind") != "file":
         return None
     since = dream_check.date_of(pack[loser])
@@ -241,7 +292,9 @@ def history_refusal(root, pack, loser, evidence):
             return "the history of the quoted line cannot be read"
         if min(days) <= since:
             return f"the quoted line stood in the history on {min(days)}, not newer than {since}"
-    return None if texts else "the quoted line is not in the evidence"
+    if not texts:
+        return "the quoted line is not in the evidence"
+    return _nothing_new(root, pack["branch"], evidence["ref"], sorted(texts), since, deadline)
 
 
 def _message(body):
diff --git a/board/tests/test_dream_evidence.py b/board/tests/test_dream_evidence.py
index 75a2f099..f428bbe1 100644
--- a/board/tests/test_dream_evidence.py
+++ b/board/tests/test_dream_evidence.py
@@ -341,6 +341,126 @@ class HistoryTest(Base):
             self.assertIsNone(DE.history_refusal(str(self.repo), {}, "a", {"kind": "commit", "ref": "abc"}))
 
 
+# the head comment of claude/plugin/scripts/agent-name-guard.sh before and after d6158db7 (2026-12-15), as it stood on
+# main; the losing entry of pair 4h5x7y dates from 2026-11-30
+GUARD = "claude/plugin/scripts/agent-name-guard.sh"
+GUARD_HEAD = """#!/usr/bin/env bash
+# PreToolUse(Agent): in a dev lead, deny an Agent call that has no name, or a fork, so every agent the lead starts opens
+# in its own \u2726 window where the user can watch it. The lead marker AGENT_BOARD_LEAD=1 is exported only by
+"""
+GUARD_TAIL = """# accepted and changes nothing. Fail-open on any parse or runtime error.
+[[ "$AGENT_NAME_GUARD" == 0 || "$AGENT_BOARD_LEAD" != 1 ]] && { cat >/dev/null; exit 0; }
+input=$(cat) || exit 0
+"""
+GUARD_OLD = GUARD_HEAD + """\
+# bin/claude-orchestrator into the lead's own process (never the tmux session environment), so teammates, tmux-ctl agent
+# workers and the overseer are never checked. Kill switch: AGENT_NAME_GUARD=0. --scoped (the plugin registration) is
+""" + GUARD_TAIL
+GUARD_NEW = GUARD_HEAD + """\
+# bin/claude-orchestrator into the lead's own process (never the tmux session environment), so teammates and tmux-ctl agent
+# workers are never checked. Kill switch: AGENT_NAME_GUARD=0. --scoped (the plugin registration) is
+""" + GUARD_TAIL
+GUARD_A = entry("a teammate cannot web-fetch: agent-name-guard blocks an unnamed web-fetch agent", GUARD, "2026-11-30")
+GUARD_B = entry("teammates and workers are never checked by agent-name-guard", GUARD, "2026-12-20")
+
+
+class RefusalBase(Base):
+    def refused(self, quote, name="docs/ports.md", a=A, b=B, loser="a"):
+        pack = self.gather(a=a, b=b)
+        return DE.history_refusal(str(self.repo), pack, loser, {"kind": "file", "ref": name, "quote": quote})
+
+    def refused_guard(self, quote):
+        self.commit(GUARD, GUARD_OLD, "2026-11-09T12:00:00")
+        self.commit(GUARD, GUARD_NEW, "2026-12-15T12:00:00")
+        return self.refused(quote, GUARD, GUARD_A, GUARD_B)
+
+
+class NothingNewTest(RefusalBase):
+    """A line that only rewords or reflows what the file said on the losing entry's day is not new proof."""
+    OLD_DAY, NEW_DAY = "2026-11-02T12:00:00", "2026-12-20T12:00:00"
+
+    def change(self, old, new, name="docs/ports.md"):
+        self.commit(name, old, self.OLD_DAY)
+        self.commit(name, new, self.NEW_DAY)
+
+    def test_the_reworded_comment_of_4h5x7y_is_refused(self):   # mutation: _nothing_new returns None
+        for quote in ("so teammates and tmux-ctl agent", "workers are never checked."):
+            with self.subTest(quote=quote), mock.patch.object(DE, "_only_comment", lambda *a: None, create=True):
+                self.assertIn("only rewords", self.refused_guard(quote))
+                self.git("update-ref", "-d", "HEAD")
+
+    def test_a_reflowed_line_is_refused(self):   # mutation: compare line by line -> settles
+        self.change("The board listens on\nport 7701 for every\nproject.\n",
+                    "The board listens on port 7701\nfor every project.\n")
+        self.assertIn("only rewords", self.refused("The board listens on port 7701"))
+
+    def test_case_and_punctuation_do_not_count(self):   # mutation: drop .lower() -> settles
+        self.change("the board, on port 7701.\n", "The Board: on port (7701)!\n")
+        self.assertIn("only rewords", self.refused("The Board: on port"))
+
+    def test_a_changed_number_name_or_path_settles(self):   # mutation: drop the digits, "-" or "/" from _PLAIN_WORD
+        for old, new in (("the board listens on port 7700 here", "the board listens on port 7701 here"),
+                         ("the offset of the board is 5 rows", "the offset of the board is -5 rows"),
+                         ("the board runs on host alpha1 now", "the board runs on host alpha2 now"),
+                         ("the board copies docs/a.md over lib/b.md", "the board copies docs/b.md over lib/a.md")):
+            with self.subTest(new=new):
+                self.change(old + "\n", new + "\n")
+                self.assertIsNone(self.refused(new))
+                self.git("update-ref", "-d", "HEAD")
+
+    def test_words_far_apart_in_the_old_file_are_no_passage(self):   # mutation: search the whole file for each word
+        self.change("the board starts\n" + "filler text here\n" * 9 + "port 7701\n", "the board port 7701\n")
+        self.assertIsNone(self.refused("the board port 7701"))
+
+    def test_the_file_as_it_stood_at_the_end_of_the_entrys_day(self):   # mutation: --until without the time, or the day before
+        self.commit("docs/ports.md", "gone\n", "2026-11-01T12:00:00")
+        self.commit("docs/ports.md", "the port is 7701 for all\n", "2026-11-02T23:30:00")
+        self.commit("docs/ports.md", "for all, the port is 7701\n", self.NEW_DAY)
+        self.assertIn("only rewords", self.refused("for all, the port is 7701"))
+
+    def test_a_side_branch_merged_later_does_not_count(self):   # mutation: drop --first-parent -> refused
+        self.commit("docs/ports.md", "intro\n", "2026-11-01T12:00:00")
+        self.git("checkout", "-qb", "side")
+        self.commit("docs/ports.md", "intro\nthe port is 7701 for all\n", "2026-11-02T12:00:00")
+        self.git("checkout", "-q", "main")
+        self.commit("docs/x.md", "x\n", "2026-11-02T11:00:00")
+        env = dict(os.environ, GIT_AUTHOR_DATE=self.NEW_DAY, GIT_COMMITTER_DATE=self.NEW_DAY)
+        self.git("merge", "-q", "--no-ff", "-m", "merge", "side", env=env)
+        self.commit("docs/ports.md", "intro\nfor all, the port is 7701\n", self.NEW_DAY)
+        self.assertIsNone(self.refused("for all, the port is 7701"))
+
+    def test_a_file_that_did_not_exist_yet_refuses_nothing(self):   # mutation: a missing file counts as unread
+        self.commit("docs/other.md", "x\n", "2026-11-01T12:00:00")
+        self.commit("docs/ports.md", "port = 7701\n", self.NEW_DAY)
+        self.assertIsNone(self.refused("port = 7701"))
+
+    def test_an_old_file_that_cannot_be_read_refuses(self):   # mutation: return None when git fails
+        self.change("port = 7700\n", "port = 7701\n")
+        real = DE._git
+        for verb in ("rev-list", "ls-tree", "cat-file"):
+            pack = self.gather()
+            with self.subTest(verb=verb), mock.patch.object(
+                    DE, "_git", lambda root, *a, **kw: None if a[0] == verb else real(root, *a, **kw)):
+                why = DE.history_refusal(str(self.repo), pack, "a",
+                                         {"kind": "file", "ref": "docs/ports.md", "quote": "port = 7701"})
+                self.assertIn("as it stood on 2026-11-02 cannot be read", why or "")
+
+    def test_the_time_limit_covers_the_old_file(self):   # mutation: a limit of its own for _nothing_new
+        self.change("port = 7700\n", "port = 7701\n")
+        pack, real, clock, limits = self.gather(), subprocess.run, [1000.0], []
+
+        def run(cmd, **kw):
+            limits.append(kw["timeout"])
+            clock[0] += 4
+            return real(cmd, **kw)
+
+        with mock.patch.object(DE.subprocess, "run", run), mock.patch.object(DE.time, "monotonic", lambda: clock[0]):
+            why = DE.history_refusal(str(self.repo), pack, "a",
+                                     {"kind": "file", "ref": "docs/ports.md", "quote": "port = 7701"})
+        self.assertIn("cannot be read", why)
+        self.assertEqual(limits, [10, 6, 2])
+
+
 class RedactTest(Base):
     def test_keys_and_tokens_are_redacted_in_the_pack_and_the_file(self):
         key = "-----BEGIN PRIVATE KEY-----\nport7701SECRETBODY\n-----END PRIVATE KEY-----"
diff --git a/board/tests/test_dream_pairs_run.py b/board/tests/test_dream_pairs_run.py
index 5cd641c7..ccee3e0b 100644
--- a/board/tests/test_dream_pairs_run.py
+++ b/board/tests/test_dream_pairs_run.py
@@ -187,14 +187,20 @@ class HistoryCheckTest(TwoPairs):
             subprocess.run(["git", "-C", str(self.repo)] + c, check=True, capture_output=True, env=env)
 
     def test_a_line_that_blame_dates_too_new_is_asked_not_settled(self):   # mutation: no history check -> settled
+        hosts = self.repo / "docs/hosts.md"
+        text = hosts.read_text()
+        hosts.unlink()   # the history starts again in date order, with this file last: it did not exist on the entries' days
+        subprocess.run(["git", "-C", str(self.repo), "update-ref", "-d", "HEAD"], check=True, capture_output=True)
         self.dated("2026-09-01", "# ports\n", "drop the port")
         self.dated("2026-10-01", "# ports\n\nport = 7701\n", "say the port")
         self.dated("2026-12-01", "# ports\n", "drop it again")
         self.dated("2026-12-20", "# ports\n\nport = 7701\n", "say the port again")
+        hosts.write_text(text)
+        self.commit_repo("fix: the host is alpha2")
         self.night("--force")
         p = self.pair(self.first)
         self.assertEqual(p["state"], "open")
-        self.assertIn("stood in the history on 2026-09-01", p["why"])
+        self.assertIn("stood in the history on 2026-10-01", p["why"])
         self.assertIsNotNone(p["judged"])
         self.assertIsNotNone(p["asked"])
         self.assertIn(L + "\n", self.core.read_text())
```

```json:metadata
{"files": ["board/dream_evidence.py", "board/tests/test_dream_evidence.py", "board/tests/test_dream_pairs_run.py"], "verifyCommand": "/usr/bin/python3 -m unittest board.tests.test_dream_evidence board.tests.test_dream_pairs_run.HistoryCheckTest", "acceptanceCriteria": ["the `4h5x7y` case, rebuilt from the two real versions of the comment, is refused by this rule alone", "a reflowed prose line is refused; case and punctuation do not count", "a line whose number, sign, name or path changed after the entry still settles", "a file that did not exist yet refuses nothing; a git call that fails refuses; the 10 s of `HISTORY_SECONDS` cover the added calls"], "modelTier": "mechanical"}
```

---

### Task 4: Find the comments in a line of code

**Goal:** A new module, `board/code_comments.py`, tells which characters of a code file's lines are in a comment, and gives no answer for prose and data files.

**Files:**
- Create: `board/code_comments.py`
- Test: `board/tests/test_code_comments.py`

**Acceptance Criteria:**
- [ ] `style_of(name, first_line="")` is None for Markdown, text, JSON, CSV and unknown files; a script without an ending is known by its `#!` line
- [ ] `comment_masks(lines, style)` handles `#`, `//` and `/* */`, block comments over several lines, and comment marks inside strings
- [ ] `code_holds(line, mask, quote)` is true when the quote stands in the line at least once with a character of code in it

**Verify:** `/usr/bin/python3 -m unittest board.tests.test_code_comments` → `OK`, 7 tests

**Seen by the planner:** six mutations of the module (default style, strings, `#` anywhere, open block comment, open quote, first place only) each fail a test of this file; all pass as written, on Python 3.9.

**Steps:**

- [ ] **Step 1: Apply the patch** below (`git apply`), which holds the complete code and tests.
- [ ] **Step 2: Run the Verify line.**
- [ ] **Step 3: Commit**, ending with the attribution trailer your harness specifies:

```bash
git add board/code_comments.py board/tests/test_code_comments.py
git commit -m "feat(board): find the comments in a line of code"
```

**Patch:**

```diff
diff --git a/board/code_comments.py b/board/code_comments.py
new file mode 100644
index 00000000..0b0bd658
--- /dev/null
+++ b/board/code_comments.py
@@ -0,0 +1,109 @@
+"""code_comments: which part of a line of a code file is a comment. Used by dream_evidence: a comment proves nothing.
+
+A small scan, not a parser. Where it cannot tell, it takes the text for a comment: that costs a question, while code
+taken from a comment could close a pair of memory entries wrongly. It looks at one line at a time (only a block comment
+runs on), so a line that opens with a comment mark counts as a comment also inside a string or a here-document.
+Python docstrings are strings, not comments."""
+import re
+
+# style: (line marks, block pairs, the mark needs a space or a separator before it, backslash escapes in single quotes)
+_HASH = (("#",), (), True, False)                 # shells, YAML, TOML, Make: `$#`, `a#b` and `${x#y}` are no comments
+_PYTHON = (("#",), (), False, True)
+_SLASH = (("//",), (("/*", "*/"),), False, True)
+_STYLES = {
+    **dict.fromkeys(("sh", "bash", "zsh", "yml", "yaml", "toml", "conf", "cfg", "ini", "rb", "pl", "mk"), _HASH),
+    **dict.fromkeys(("py", "pyi"), _PYTHON),
+    **dict.fromkeys(("js", "mjs", "cjs", "jsx", "ts", "mts", "cts", "tsx", "go", "rs", "java", "kt", "swift", "c", "h", "cc", "cpp", "hpp",
+                     "cs", "scss", "php"), _SLASH),
+    "css": ((), (("/*", "*/"),), False, True),
+    "tf": (("#", "//"), (("/*", "*/"),), False, True),
+    "hcl": (("#", "//"), (("/*", "*/"),), False, True),
+    "sql": (("--",), (("/*", "*/"),), False, False),
+    "lua": (("--",), (), False, True),
+}
+_NAMES = {"makefile": _HASH, "dockerfile": _HASH}
+_SHEBANG = re.compile(r"#!.*?\b(python|node|deno|bun|bash|zsh|ksh|dash|sh|ruby|perl)[\d.]*\b")
+
+
+def style_of(name, first_line=""):
+    """The comment style of the file `name`, or None for prose, data and unknown files. A file without a known ending
+    is judged by its #! line."""
+    base = name.rsplit("/", 1)[-1].lower()
+    if base in _NAMES:
+        return _NAMES[base]
+    if "." in base.lstrip("."):
+        return _STYLES.get(base.rsplit(".", 1)[-1])
+    m = _SHEBANG.match(first_line)
+    if not m:
+        return None
+    return {"python": _PYTHON, "node": _SLASH, "deno": _SLASH, "bun": _SLASH}.get(m.group(1), _HASH)
+
+
+def _string_end(line, i, escapes):
+    """The index after the string that opens at `i`, or i + 1 when it does not close on this line: what follows may
+    hold a comment, so an open quote hides nothing."""
+    q, j = line[i], i + 1
+    while j < len(line):
+        if line[j] == "\\" and (q != "'" or escapes):
+            j += 2
+        elif line[j] == q:
+            return j + 1
+        else:
+            j += 1
+    return i + 1
+
+
+def comment_masks(lines, style):
+    """For each line a list with one bool per character: True inside a comment, its marks included."""
+    marks, blocks, spaced, escapes = style
+    out, closing = [], None
+    for line in lines:
+        mask, i = [False] * len(line), 0
+        start = len(line) - len(line.lstrip())
+        while i < len(line):
+            end = None
+            if closing:
+                at = line.find(closing, i)
+                end = len(line) if at < 0 else at + len(closing)
+                closing = closing if at < 0 else None
+            elif any(line.startswith(m, i) for m in marks) and (
+                    i == start or not spaced or line[i - 1].isspace() or line[i - 1] in ";|&()"):
+                end = len(line)
+            else:
+                pair = next((b for b in blocks if line.startswith(b[0], i)), None)
+                if pair:
+                    at = line.find(pair[1], i + len(pair[0]))
+                    end = len(line) if at < 0 else at + len(pair[1])
+                    closing = pair[1] if at < 0 else None
+            if end is not None:
+                mask[i:end] = [True] * (end - i)
+                i = end
+            elif line[i] == "\\":
+                i += 2
+            elif line[i] in "\"'`":
+                i = _string_end(line, i, escapes)
+            else:
+                i += 1
+        out.append(mask)
+    return out
+
+
+def code_holds(line, mask, quote):
+    """True when `quote` stands in `line` at least once with a character of code in it. Runs of white space count as
+    one space, as in the quotes of dream_judge."""
+    text, code = [], []
+    for ch, inside in zip(line, mask):
+        if ch.isspace():
+            if text and text[-1] != " ":
+                text.append(" ")
+                code.append(False)
+        else:
+            text.append(ch)
+            code.append(not inside)
+    flat, at = "".join(text), -1
+    while True:
+        at = flat.find(quote, at + 1)
+        if at < 0:
+            return False
+        if any(code[at:at + len(quote)]):
+            return True
diff --git a/board/tests/test_code_comments.py b/board/tests/test_code_comments.py
new file mode 100644
index 00000000..b026d0a0
--- /dev/null
+++ b/board/tests/test_code_comments.py
@@ -0,0 +1,53 @@
+import sys
+import unittest
+from pathlib import Path
+
+sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
+import code_comments as CC  # noqa: E402
+
+
+def shown(name, *lines, first=""):
+    """The lines with every comment character as `~`."""
+    masks = CC.comment_masks(list(lines), CC.style_of(name, first))
+    return ["".join("~" if m else c for c, m in zip(l, mask)) for l, mask in zip(lines, masks)]
+
+
+class StyleTest(unittest.TestCase):
+    def test_prose_and_data_have_no_comments(self):   # mutation: a default style
+        for name in ("README.md", "notes.txt", "a.json", "a.csv", "LICENSE", ".gitignore"):
+            self.assertIsNone(CC.style_of(name, "# x"), name)
+
+    def test_a_script_is_known_by_its_first_line(self):
+        self.assertEqual(CC.style_of("bin/x", "#!/usr/bin/env zsh"), CC.style_of("x.sh"))
+        self.assertEqual(CC.style_of("bin/x", "#!/usr/bin/python3.9 -I"), CC.style_of("x.py"))
+        self.assertEqual(CC.style_of("bin/x", "#!/usr/bin/env node"), CC.style_of("x.js"))
+
+
+class MaskTest(unittest.TestCase):
+    def test_python(self):   # mutation: no string scan -> the first line fails
+        self.assertEqual(shown("a.py", 'x = "#1"  # one', "    # two", "y = 1# three"),
+                         ['x = "#1"  ~~~~~', "    ~~~~~", "y = 1~~~~~~~"])
+
+    def test_shell(self):   # mutation: a # anywhere opens a comment -> the first line fails
+        self.assertEqual(shown("a.sh", "n=$# x=${y#z} a#b # c", "echo 'a\\' # d"),
+                         ["n=$# x=${y#z} a#b ~~~", "echo 'a\\' ~~~"])
+
+    def test_javascript(self):   # mutation: forget the open block at the end of a line -> the second line fails
+        self.assertEqual(shown("a.js", 'f("http://x"); // a', "g(); /* b", "c */ h();", "i(/* d */ 1);"),
+                         ['f("http://x"); ~~~~', "g(); ~~~~", "~~~~ h();", "i(~~~~~~~ 1);"])
+
+    def test_an_open_quote_hides_no_comment(self):   # mutation: an unclosed string runs to the end of the line
+        self.assertEqual(shown("a.js", "x = /['\"]/; // y"), ["x = /['\"]/; ~~~~"])
+
+
+class CodeHoldsTest(unittest.TestCase):
+    def test_the_second_place_counts_and_spaces_fold(self):   # mutation: look at the first place only
+        line = "/* a  b */ a   b"
+        [mask] = CC.comment_masks([line], CC.style_of("a.js"))
+        self.assertTrue(CC.code_holds(line, mask, "a b"))
+        self.assertFalse(CC.code_holds(line, mask, "/* a b */"))
+        self.assertFalse(CC.code_holds(line, mask, "c"))
+
+
+if __name__ == "__main__":
+    unittest.main()
```

```json:metadata
{"files": ["board/code_comments.py", "board/tests/test_code_comments.py"], "verifyCommand": "/usr/bin/python3 -m unittest board.tests.test_code_comments", "acceptanceCriteria": ["`style_of(name, first_line=\"\")` is None for Markdown, text, JSON, CSV and unknown files; a script without an ending is known by its `#!` line", "`comment_masks(lines, style)` handles `#`, `//` and `/* */`, block comments over several lines, and comment marks inside strings", "`code_holds(line, mask, quote)` is true when the quote stands in the line at least once with a character of code in it"], "modelTier": "mechanical"}
```

---

### Task 5: A comment cannot settle a memory pair

Blocked by: Task 3, Task 4.

**Goal:** `history_refusal` refuses a quote from a code file that lies wholly in a comment.

**Files:**
- Modify: `board/dream_evidence.py`
- Test: `board/tests/test_dream_evidence.py`

**Acceptance Criteria:**
- [ ] the `4h5x7y` case is refused by this rule alone
- [ ] a quote of code after the entry's date settles, also with a comment behind it on the same line; the comment behind it does not
- [ ] a heading in Markdown is no comment; a file that cannot be read refuses
- [ ] the end-to-end settling test still settles its provable pair

**Verify:** `/usr/bin/python3 -m unittest board.tests.test_dream_evidence.HistoryTest board.tests.test_dream_evidence.NothingNewTest board.tests.test_dream_evidence.OnlyCommentTest board.tests.test_dream_settle_e2e` → `OK`

**Seen by the planner:** with the rule switched off, four tests of `OnlyCommentTest` fail; two further mutations (an unreadable file settles, the `#!` line ignored) are each caught. All pass with the change, and so do the 13 end-to-end tests, on Python 3.9.

**Steps:**

- [ ] **Step 1: Apply the patch** below (`git apply`), which holds the complete code and tests.
- [ ] **Step 2: Run the Verify line.**
- [ ] **Step 3: Commit**, ending with the attribution trailer your harness specifies:

```bash
git add board/dream_evidence.py board/tests/test_dream_evidence.py
git commit -m "fix(board): a comment cannot settle a memory pair"
```

**Patch:**

```diff
diff --git a/board/dream_evidence.py b/board/dream_evidence.py
index e2eed4ed..18063031 100644
--- a/board/dream_evidence.py
+++ b/board/dream_evidence.py
@@ -17,6 +17,7 @@ import time
 from pathlib import Path
 
 sys.path.insert(0, str(Path(__file__).resolve().parent))
+import code_comments  # noqa: E402
 import context_sources  # noqa: E402
 import dream_check  # noqa: E402
 import dream_paths as P  # noqa: E402
@@ -270,13 +271,31 @@ def _nothing_new(root, branch, name, texts, since, deadline):
     return None
 
 
+def _only_comment(root, branch, name, texts, quote, deadline):
+    """Why the quote, taken from the lines `texts` of the file `name`, is only a comment, or None: a comment says what
+    the code does, it does not decide it. Prose and data files have no comments."""
+    left = deadline - time.monotonic()
+    blob = None if left <= 0 else _git(root, "cat-file", "blob", f"{_branch(branch)}:{name}", timeout=left)
+    if blob is None:
+        return "the quoted file cannot be read"
+    lines = _clean(_text(blob)).split("\n")
+    style = code_comments.style_of(name, lines[0])
+    if not style:
+        return None
+    lines = [" ".join(l.splitlines()) for l in lines]   # as in _file_piece
+    held = [(l, m) for l, m in zip(lines, code_comments.comment_masks(lines, style)) if l.strip() in texts]
+    if any(code_comments.code_holds(l, m, quote) for l, m in held):
+        return None
+    return f"the quote is only a comment in {name}"
+
+
 def history_refusal(root, pack, loser, evidence):
     """Why the `settled` verdict on `evidence` (from dream_judge.judge) must not be applied to `loser` ("a" or "b"), or
     None when it may. Blame of an excerpt's lines can date old text new, so each file line that holds the quote is
     searched in the whole history of the pack's branch: its oldest commit must be newer than the losing entry. No
     hit or a search that fails or times out refuses. The line must also say something the file did not say at the end
-    of the losing entry's day (_nothing_new). HISTORY_SECONDS count for everything together. Other kinds of evidence
-    are not searched."""
+    of the losing entry's day (_nothing_new), and in a code file the quote must hold code (_only_comment).
+    HISTORY_SECONDS count for everything together. Other kinds of evidence are not searched."""
     if evidence.get("kind") != "file":
         return None
     since = dream_check.date_of(pack[loser])
@@ -294,7 +313,8 @@ def history_refusal(root, pack, loser, evidence):
             return f"the quoted line stood in the history on {min(days)}, not newer than {since}"
     if not texts:
         return "the quoted line is not in the evidence"
-    return _nothing_new(root, pack["branch"], evidence["ref"], sorted(texts), since, deadline)
+    return (_nothing_new(root, pack["branch"], evidence["ref"], sorted(texts), since, deadline)
+            or _only_comment(root, pack["branch"], evidence["ref"], texts, evidence["quote"], deadline))
 
 
 def _message(body):
diff --git a/board/tests/test_dream_evidence.py b/board/tests/test_dream_evidence.py
index f428bbe1..5b063fcf 100644
--- a/board/tests/test_dream_evidence.py
+++ b/board/tests/test_dream_evidence.py
@@ -385,7 +385,7 @@ class NothingNewTest(RefusalBase):
 
     def test_the_reworded_comment_of_4h5x7y_is_refused(self):   # mutation: _nothing_new returns None
         for quote in ("so teammates and tmux-ctl agent", "workers are never checked."):
-            with self.subTest(quote=quote), mock.patch.object(DE, "_only_comment", lambda *a: None, create=True):
+            with self.subTest(quote=quote), mock.patch.object(DE, "_only_comment", lambda *a: None):
                 self.assertIn("only rewords", self.refused_guard(quote))
                 self.git("update-ref", "-d", "HEAD")
 
@@ -461,6 +461,46 @@ class NothingNewTest(RefusalBase):
         self.assertEqual(limits, [10, 6, 2])
 
 
+class OnlyCommentTest(RefusalBase):
+    """In a code file a comment cannot settle a pair."""
+    NAME = "tools/ports.py"
+    A, B = entry("the board listens on 7700", NAME), entry("the board listens on 7701", NAME, "2026-11-20")
+
+    def asked(self, text, quote, name=None):
+        name = name or self.NAME
+        self.commit(name, text, "2026-12-20T12:00:00")
+        return self.refused(quote, name, self.A.replace(self.NAME, name), self.B.replace(self.NAME, name))
+
+    def test_the_reworded_comment_of_4h5x7y_is_refused(self):   # mutation: _only_comment returns None
+        for quote in ("so teammates and tmux-ctl agent", "workers are never checked."):
+            with self.subTest(quote=quote), mock.patch.object(DE, "_nothing_new", lambda *a: None):
+                self.assertIn("only a comment", self.refused_guard(quote))
+                self.git("update-ref", "-d", "HEAD")
+
+    def test_code_with_a_comment_after_it_settles(self):   # mutation: refuse a line that holds a comment
+        self.assertIsNone(self.asked("PORT = 7701  # the board listens here\n", "PORT = 7701"))
+
+    def test_the_comment_after_code_is_refused(self):   # mutation: look at the start of the line only
+        self.assertIn("only a comment", self.asked("PORT = 7701  # the board listens on 7701\n", "the board listens on 7701"))
+
+    def test_a_quote_over_code_and_comment_settles(self):   # mutation: refuse when any character is in a comment
+        self.assertIsNone(self.asked("PORT = 7701  # the board\n", "7701 # the board"))
+
+    def test_a_heading_in_markdown_is_no_comment(self):   # mutation: a default style for unknown endings
+        self.assertIsNone(self.asked("# The board listens on 7701\n", "The board listens on 7701", "docs/ports.md"))
+
+    def test_a_script_without_an_ending_is_code(self):   # mutation: style_of ignores the #! line
+        self.assertIn("only a comment", self.asked("#!/usr/bin/env zsh\n# the board listens on 7701\n",
+                                                   "the board listens on 7701", "bin/ports"))
+
+    def test_a_file_that_cannot_be_read_refuses(self):   # mutation: return None when git fails
+        self.commit(self.NAME, "PORT = 7701\n", "2026-12-20T12:00:00")
+        pack, real = self.gather(a=self.A, b=self.B), DE._git
+        with mock.patch.object(DE, "_git", lambda root, *a, **kw: None if a[0] == "cat-file" else real(root, *a, **kw)):
+            why = DE.history_refusal(str(self.repo), pack, "a", {"kind": "file", "ref": self.NAME, "quote": "PORT = 7701"})
+        self.assertIn("cannot be read", why or "")
+
+
 class RedactTest(Base):
     def test_keys_and_tokens_are_redacted_in_the_pack_and_the_file(self):
         key = "-----BEGIN PRIVATE KEY-----\nport7701SECRETBODY\n-----END PRIVATE KEY-----"
```

```json:metadata
{"files": ["board/dream_evidence.py", "board/tests/test_dream_evidence.py"], "verifyCommand": "/usr/bin/python3 -m unittest board.tests.test_dream_evidence.HistoryTest board.tests.test_dream_evidence.NothingNewTest board.tests.test_dream_evidence.OnlyCommentTest board.tests.test_dream_settle_e2e", "acceptanceCriteria": ["the `4h5x7y` case is refused by this rule alone", "a quote of code after the entry's date settles, also with a comment behind it on the same line; the comment behind it does not", "a heading in Markdown is no comment; a file that cannot be read refuses", "the end-to-end settling test still settles its provable pair"], "modelTier": "mechanical"}
```

---

### Task 6: The session-path hook script

**Goal:** A SessionStart script, not registered yet, appends `export PATH=<AGENT_BOARD_REPO>/bin:"$PATH"` to `CLAUDE_ENV_FILE`.

**Files:**
- Create: `claude/plugin/scripts/session-path.sh`
- Test: `claude/hooks/tests/test-session-path.sh`

**Acceptance Criteria:**
- [ ] a bash and a zsh that source the file find the worktree's `tmux-ctl` before main's, with a space and a quote in the path, and keep the rest of their `PATH`
- [ ] startup, resume and clear together append one line; the other lines of the file stay
- [ ] without `AGENT_BOARD_REPO` or `CLAUDE_ENV_FILE` it does nothing, prints nothing and exits 0
- [ ] `claude/plugin/scripts/session-path.sh` is executable

**Verify:** `test -x claude/plugin/scripts/session-path.sh && bash claude/hooks/tests/test-session-path.sh` → last line `pass=10 fail=0`, exit 0

**Seen by the planner:** five mutations of the script (bin last, `PATH` expanded too early, no duplicate check, no `AGENT_BOARD_REPO` check, no append) each fail a check; all 10 pass as written. Not seen here: a real session. The lead's probe used a draft of this script, and its controls found the same `tmux-ctl` without it.

**Steps:**

- [ ] **Step 1: Apply the patch** below (`git apply`), which holds the complete code and tests.
- [ ] **Step 2: Run the Verify line.**
- [ ] **Step 3: Commit**, ending with the attribution trailer your harness specifies:

```bash
git add claude/plugin/scripts/session-path.sh claude/hooks/tests/test-session-path.sh
git commit -m "feat(plugin): a session-start script puts the checkout's bin first"
```

**Patch:**

```diff
diff --git a/claude/hooks/tests/test-session-path.sh b/claude/hooks/tests/test-session-path.sh
new file mode 100644
index 00000000..f740a00c
--- /dev/null
+++ b/claude/hooks/tests/test-session-path.sh
@@ -0,0 +1,44 @@
+#!/bin/bash
+# Test for claude/plugin/scripts/session-path.sh (SessionStart): the Bash tool of a session finds the commands of the
+# checkout it was launched from. Isolation: CLAUDE_ENV_FILE is a temp file and the checkouts are temp folders.
+set -u
+HERE="$(cd "$(dirname "$0")" && pwd)"
+H="${HOOK:-$HERE/../../plugin/scripts/session-path.sh}"
+T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
+pass=0; fail=0
+check() { if [ "$2" = "$3" ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1: expected '$3', got '$2'"; fail=$((fail+1)); fi; }
+# run <checkout or -> <envfile or ->: stdout+stderr in $out, exit in $rc
+run() {
+  local -a e=(env -u AGENT_BOARD_REPO -u CLAUDE_ENV_FILE)
+  [ "$1" != - ] && e+=("AGENT_BOARD_REPO=$1")
+  [ "$2" != - ] && e+=("CLAUDE_ENV_FILE=$2")
+  out=$(printf '{"hook_event_name":"SessionStart"}' | "${e[@]}" bash "$H" --scoped 2>&1); rc=$?
+}
+lines() { wc -l < "$1" | tr -d ' '; }
+W="$T/my work's tree"; M="$T/main"   # a space and a quote in the path
+for d in "$W" "$M"; do mkdir -p "$d/bin"; printf '#!/bin/sh\n' > "$d/bin/tmux-ctl"; chmod +x "$d/bin/tmux-ctl"; done
+# found <shell> <envfile> <PATH>: the tmux-ctl a shell finds after it sourced the file, as before each Bash command
+found() { PATH="$3" "$1" -c '. "$1"; command -v tmux-ctl' _ "$2"; }
+
+F="$T/env1"; printf 'export OTHER=1\n' > "$F"
+run "$W" "$F"
+check "exit 0, nothing printed" "$rc:$out" "0:"
+check "existing lines kept" "$(head -1 "$F")" 'export OTHER=1'
+for sh in /bin/bash /bin/zsh; do
+  # mutation: append the bin at the end of PATH, or drop the append -> main's copy is found
+  check "$sh: the worktree's copy wins over main's" "$(found "$sh" "$F" "$M/bin:/usr/bin:/bin")" "$W/bin/tmux-ctl"
+  # mutation: write ${PATH} expanded in the hook -> the shell's own PATH is lost
+  check "$sh: the rest of PATH stays" "$(PATH="$M/bin:/usr/bin:/bin" "$sh" -c '. "$1"; printf %s "$PATH"' _ "$F")" "$W/bin:$M/bin:/usr/bin:/bin"
+done
+run "$W" "$F"; run "$W" "$F"
+# mutation: drop the grep -> 4 lines
+check "startup, resume and clear append one line" "$(lines "$F")" 2
+F2="$T/env2"; : > "$F2"
+run - "$F2"
+# mutation: drop the AGENT_BOARD_REPO check -> /bin is put first
+check "no AGENT_BOARD_REPO: nothing" "$rc:$out:$(lines "$F2")" "0::0"
+run "$W" -
+check "no CLAUDE_ENV_FILE: exit 0, nothing printed" "$rc:$out" "0:"
+run "$W" "$T/no/such/env"
+check "an env file that cannot be written: exit 0" "$rc" 0
+echo "pass=$pass fail=$fail"; [ "$fail" = 0 ]
diff --git a/claude/plugin/scripts/session-path.sh b/claude/plugin/scripts/session-path.sh
new file mode 100755
index 00000000..82e44450
--- /dev/null
+++ b/claude/plugin/scripts/session-path.sh
@@ -0,0 +1,12 @@
+#!/usr/bin/env bash
+# SessionStart: put this checkout's bin first in the PATH of the session's Bash tool. The user's shell setup puts
+# ~/.local/bin, whose links lead to the main checkout, in front again, so a session launched from a worktree would run
+# main's tmux-ctl (spec docs/superpowers/specs/2026-12-31-worktree-path-and-settling-design.md, part 1).
+# Claude Code sources $CLAUDE_ENV_FILE before each Bash command. Does nothing when AGENT_BOARD_REPO or CLAUDE_ENV_FILE is
+# unset. --scoped (the plugin registration) is accepted and changes nothing. Appends once. Prints nothing. Fail-open.
+cat >/dev/null 2>&1
+[[ -n "$AGENT_BOARD_REPO" && -n "$CLAUDE_ENV_FILE" ]] || exit 0
+printf -v line 'export PATH=%q:"$PATH"' "$AGENT_BOARD_REPO/bin"
+grep -qxF -- "$line" "$CLAUDE_ENV_FILE" 2>/dev/null && exit 0
+printf '%s\n' "$line" >> "$CLAUDE_ENV_FILE" 2>/dev/null
+exit 0
```

```json:metadata
{"files": ["claude/plugin/scripts/session-path.sh", "claude/hooks/tests/test-session-path.sh"], "verifyCommand": "test -x claude/plugin/scripts/session-path.sh && bash claude/hooks/tests/test-session-path.sh", "acceptanceCriteria": ["a bash and a zsh that source the file find the worktree's `tmux-ctl` before main's, with a space and a quote in the path, and keep the rest of their `PATH`", "startup, resume and clear together append one line; the other lines of the file stay", "without `AGENT_BOARD_REPO` or `CLAUDE_ENV_FILE` it does nothing, prints nothing and exits 0", "`claude/plugin/scripts/session-path.sh` is executable"], "modelTier": "mechanical"}
```

---

### Task 7: Register the session-path hook

Blocked by: Task 1, Task 2, Task 3, Task 4, Task 5, Task 6.

**Goal:** `claude/plugin/hooks/hooks.json` runs `session-path.sh` at SessionStart, and the hook inventory test and ARCHITECTURE name it.

**Files:**
- Modify: `claude/plugin/hooks/hooks.json`
- Test: `claude/hooks/tests/test-hook-inventory.sh`
- Modify: `docs/ARCHITECTURE.md`

**Acceptance Criteria:**
- [ ] `hooks.json` holds one new entry, `session-path.sh --scoped` with timeout 5, in the existing SessionStart group; nothing else in the file changes
- [ ] the hook inventory test lists that registration and passes; `hook-routes.tsv` and `hook-router.py` are unchanged
- [ ] the user got exactly one approval card, for the one Edit of `hooks.json`
- [ ] the hook table of `docs/ARCHITECTURE.md` has a row for the script

**Verify:** `bash claude/hooks/tests/test-hook-inventory.sh && bash claude/hooks/tests/test-session-path.sh && zsh tools/tests/test_hook_gate.zsh && zsh tools/tests/all.zsh --tier fast` → `hook-inventory: 0 failed`, `pass=10 fail=0`, and `ALL PASS` twice

**Seen by the planner:** with the new entry and the old test, the inventory has the one failure of step 2; with the new test and the old `hooks.json` it also fails; with both, it passes, as do `test_hook_gate.zsh` and the fast tier. Not tried: the approval card itself.

**Steps:**

`claude/plugin/hooks/**` is a protected path: inside an engine job the Edit of step 1 is held until the user approves it on a card. Approval of the spec covers this entry and the inventory test, nothing else there.

- [ ] **Step 1: Edit `claude/plugin/hooks/hooks.json`, once.** Make this your first change, so that nothing else is open in the worktree when it is held. Use one Edit call, never Write, Bash or `git apply`. When it is held, report blocked as the message says; after the approval, repeat the same call exactly.

`old_string`:

```json
          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py\" SessionStart sync", "timeout": 10 }
```

`new_string`:

```json
          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/hook-router.py\" SessionStart sync", "timeout": 10 },
          { "type": "command", "command": "\"${CLAUDE_PLUGIN_ROOT}/scripts/session-path.sh\" --scoped", "timeout": 5 }
```

- [ ] **Step 2: See the inventory test fail.** Run `bash claude/hooks/tests/test-hook-inventory.sh`. Expected: one FAIL, `hooks.json: exactly the 7 router registrations and the Discord reply guard`, and `hook-inventory: 1 failed`.

- [ ] **Step 3: Add the entry to the test and the docs row.** Save this block to a file in your scratch folder and run `git apply <file>`. It does not touch `hooks.json`.

```diff
diff --git a/claude/hooks/tests/test-hook-inventory.sh b/claude/hooks/tests/test-hook-inventory.sh
index e5bfc141..f407ae35 100755
--- a/claude/hooks/tests/test-hook-inventory.sh
+++ b/claude/hooks/tests/test-hook-inventory.sh
@@ -3,8 +3,8 @@
 # S4 c before/after inventory (spec docs/superpowers/specs/2026-12-15-s4-c-fewer-hooks-design.md, anti-goal "any hook
 # silently lost"): every one of the 33 registrations of 2026-12-15 (20 in claude/plugin/hooks/hooks.json, 13 in the
 # claude/settings.json mirror) is either one row of claude/plugin/scripts/hook-routes.tsv with the same event, matcher
-# and timeout, or a listed deletion or duplicate; hooks.json registers only the router, 7 times; the deleted scripts
-# are gone. Read-only: reads the checkout, writes nothing.
+# and timeout, or a listed deletion or duplicate; hooks.json registers the router, 7 times, and two scripts directly; the
+# deleted scripts are gone. Read-only: reads the checkout, writes nothing.
 set -u
 R="$(cd "$(dirname "$0")/../../.." && pwd)"
 python3 - "$R" <<'PY'
@@ -89,13 +89,15 @@ WANT = sorted([
     ("PostToolUse", "*", ROUTER % ("PostToolUse", "async"), 20, True),
     ("PostToolUseFailure", "*", ROUTER % ("PostToolUseFailure", "async"), 5, True),
     ("Stop", "*", ROUTER % ("Stop", "sync"), 40, False),
+    # new on 2026-12-31 and outside the router: a table row would need this registration's timeout raised as well
+    ("SessionStart", "*", '"${CLAUDE_PLUGIN_ROOT}/scripts/session-path.sh" --scoped', 5, False),
     # the Discord reply tool's matcher is not "*", so main's direct registration stays outside the router
     ("PreToolUse", "mcp__plugin_discord_discord__reply", '"${CLAUDE_PLUGIN_ROOT}/scripts/remote-ask-guard.sh" --scoped', 10, False),
 ])
 hj = json.load(open(os.path.join(P, "hooks/hooks.json")))["hooks"]
 got = sorted((ev, e.get("matcher") or "*", h["command"], h.get("timeout"), bool(h.get("async")))
              for ev, v in hj.items() for e in v for h in e["hooks"])
-check("hooks.json: exactly the 7 router registrations and the Discord reply guard", got == WANT)
+check("hooks.json: exactly the 7 router registrations, session-path and the Discord reply guard", got == WANT)
 # each router registration's timeout covers its rows' timeouts run one after another (the worst case)
 for ev, _m, cmd, t, a in [w for w in WANT if "hook-router.py" in w[2]]:
     total = sum(r[3] for r in rows if r[0] == ev and r[1] == ("async" if a else "sync"))
diff --git a/docs/ARCHITECTURE.md b/docs/ARCHITECTURE.md
index 8deac894..c9a635ca 100644
--- a/docs/ARCHITECTURE.md
+++ b/docs/ARCHITECTURE.md
@@ -144,6 +144,7 @@ The plugin loads in every agent-board Claude that gets `--plugin-dir` (the leads
 | --- | --- | --- | --- |
 | SessionStart, `*` | `context-inject.sh` | nothing; prints `hookSpecificOutput.additionalContext` | Injects `${TC_CONTEXT_DIR:-~/.local/state/agent-board/context}/<project>.md` under the preface "Shared project context, curated by the lead; propose additions as 'Context learned' in your report." Capped at 3500 bytes on the file part (the whole injection stays under 4000 chars, about 1K tokens): over it, the file is cut at the end of the last whole entry that fits and a truncation note names the full path and `tmux-ctl context search <words>`. No file, an empty one, no tmux pane or any error: silent exit 0. `TC_CONTEXT=0` disables it. See [Shared project context](#shared-project-context). |
 | SessionStart, `*` | `discord-env-scrub.sh` | the lead's `$CLAUDE_ENV_FILE` (an appended `unset`) | In a dev lead with a Discord state dir, makes the lead's Bash-tool shells forget `DISCORD_STATE_DIR` and `DISCORD_BOT_TOKEN`, so a `claude` started from them does not open a second gateway session. Appends once; prints nothing. |
+| SessionStart, `*` | `session-path.sh` | the session's `$CLAUDE_ENV_FILE` (an appended `export PATH`) | Puts `$AGENT_BOARD_REPO/bin` first in the `PATH` of the session's Bash tool, before `~/.local/bin`, so a session launched from a worktree runs that worktree's commands. Does nothing when `AGENT_BOARD_REPO` is unset. Registered directly in `hooks.json`, not through the router. Appends once; prints nothing. |
 | UserPromptSubmit, `*` | `context-size-guard.sh` | nothing persistent; a per-session band file under `~/.local/state/agent-board/context-guard/` | Warns once per 50K-token band of the session's context: `systemMessage` plus `additionalContext`. Also runs on Stop (`systemMessage` only) and PostToolUse `SendMessage\|Agent`. Moved into the plugin in S4 c. |
 | PreToolUse, `*` | `engine-hold.sh` | the engine's hold record (`engine/bin/hold.js`) | Inside an engine worker (`ENGINE_JOB` set) denies a stop-class call until the user approves it once. Outside one it does nothing. |
 | PreToolUse, `Bash` | `kill-guard.sh` | nothing; exit 2 blocks the call | Parses `pkill`/`killall` (also inside `bash -c "…"`), checks the pattern against running Claude processes (`ps` comm and args) and blocks when it would hit one. Fails open on any error. |
```

- [ ] **Step 4: Run the Verify line.**

- [ ] **Step 5: Commit**, ending with the attribution trailer your harness specifies:

```bash
git add claude/plugin/hooks/hooks.json claude/hooks/tests/test-hook-inventory.sh docs/ARCHITECTURE.md
git commit -m "feat(plugin): register the session-path hook"
```

```json:metadata
{"files": ["claude/plugin/hooks/hooks.json", "claude/hooks/tests/test-hook-inventory.sh", "docs/ARCHITECTURE.md"], "verifyCommand": "bash claude/hooks/tests/test-hook-inventory.sh && bash claude/hooks/tests/test-session-path.sh && zsh tools/tests/test_hook_gate.zsh && zsh tools/tests/all.zsh --tier fast", "acceptanceCriteria": ["`hooks.json` holds one new entry, `session-path.sh --scoped` with timeout 5, in the existing SessionStart group; nothing else in the file changes", "the hook inventory test lists that registration and passes; `hook-routes.tsv` and `hook-router.py` are unchanged", "the user got exactly one approval card, for the one Edit of `hooks.json`", "the hook table of `docs/ARCHITECTURE.md` has a row for the script"], "modelTier": "standard", "oneDeliverable": "one registration, with the test and the table that list it"}
```

---

## Final checks

Each task's Verify line runs the tests of its changed files; Task 7 ends with `zsh tools/tests/all.zsh --tier fast`, which must print `ALL PASS`. Then open the PR: GitHub runs every suite.

The PR text gives the probe results, controls included, and lists the spec's two known limits of rule 1.

**For the lead, not a task:** after Task 7, one more paid session with the shipped hook closes the spec's "in a real session launched from a worktree". A session launched from the main checkout resolves to that checkout with or without the hook, because `~/.local/bin` links there.
