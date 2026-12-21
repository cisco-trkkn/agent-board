# S4 d1 Worktree Sweep Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Merged, clean worktrees held only by notes or generated plugin files are removed, after their notes are archived, and the sweep log records changes only.

**Architecture:** All in `board/worktree_safety.py`, staged so no commit can delete notes unarchived: first `remove()` archives (so the sweep, `worktrees remove` and the board all do), then the ignored-file check lets the notes and generated paths go, then the log writer compares each row with the worktree's last one (the log is its own memory; no new state file).

**Tech Stack:** Python 3 standard library, `unittest`, git worktrees.

**Spec:** `docs/superpowers/specs/2026-12-16-s4-d1-worktree-sweep-design.md`

## Global Constraints

- Tests use temp git repos and a temp state dir (`StateBase` sets `AW_STATE_DIR`, `Base` stubs tmux with `AW_TMUX`). Never run `agent-worktrees sweep` or `remove` (dry run included) against a real repo, and never write under `~/.local/state`.
- Run every command from the worktree root. The unittest commands can take several minutes: give the Bash call `timeout: 600000`. macOS has no `timeout` command.
- Commit only the task's files, path-scoped; end the message with the attribution trailer your harness specifies.
- `stale` and unmerged worktrees are still only reported; dirty, locked-live and pane-occupied worktrees are still kept.
- No path in `docs/superpowers/improve/protected.txt` is edited.

**User decisions (already made):**
- "S4 d, split by the user on 2026-12-16 into four parts; this is the first (sweep)" (spec header).
- Archive outside the repo, under the state dir, not committed; the first run after the merge removes the held worktrees (spec, "Decided (lead's calls)").

## Choices this plan makes where the spec leaves them open

- Generated plugin paths are exactly `claude/plugin/.claude-plugin/types/` and `claude/plugin/tsconfig.json`: Claude Code writes them when it loads the mods (the header of `types/claude-code/index.d.ts`), and `types/` carries its own `.gitignore`.
- "`.superpowers/engine/**` notes" is read as every file under `engine/`, job logs included (a worktree's `.superpowers` is at most 3.4 MB).
- Non-`.md` files elsewhere in `.superpowers/` are deleted with the worktree.
- The archive runs inside `remove()`, so it covers every removal path through this module. The engine's own worktree removal (`engine/lib/engine/integrate.js`) is not changed.

## Review Focus

- A later worktree reusing a name: the older archive must survive (Task 1, `test_an_older_archive_is_never_overwritten`).
- A notes directory the sweep cannot read must keep the worktree, not archive half of it (Task 1, `test_unreadable_notes_dir_keeps_the_worktree`).
- A symlink among the notes must not copy what it points to (Task 1, `test_a_link_among_the_notes_is_not_followed`).
- A path that only starts like a removable one must still keep the worktree (Task 2, `test_a_lookalike_path_is_not_removable`).
- A removed name coming back must log its first `kept` again (Task 3, `test_a_new_worktree_of_a_removed_name_logs_its_first_kept`).

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-16-s4-d1-worktree-sweep-design.md",
 "base": "bac056f51d2ca028f7827e7db65c14f2447ccfc3",
 "depends_on": [],
 "writes": [
  {
   "path": "board/worktree_safety.py",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_worktree_sweep_notes.py",
   "mode": "create"
  },
  {
   "path": "board/server.py",
   "mode": "modify"
  },
  {
   "path": "board/index.html",
   "mode": "modify"
  },
  {
   "path": "board/tests/test_worktree_board.py",
   "mode": "modify"
  },
  {
   "path": "docs/INSTALL.md",
   "mode": "modify"
  }
 ],
 "reads": [
  "board/tests/worktree_fixtures.py",
  "bin/agent-worktrees"
 ],
 "produces": [
  "worktree-notes-archive"
 ],
 "consumes": [],
 "tests": [
  "board/tests/test_worktree_sweep_notes.py",
  "board/tests/test_worktree_board.py"
 ]
}
```

---

## Task 1: Archive a worktree's notes before removal

**Goal:** `remove()` copies a worktree's `.superpowers` notes to `<state dir>/archive/<project>/<name>/` before removing it, and keeps the worktree when the copy fails.

**Files:**
- Modify: `board/worktree_safety.py`
- Create: `board/tests/test_worktree_sweep_notes.py`

**Acceptance Criteria:**
- [ ] Every `.superpowers/**/*.md` and every file under `.superpowers/engine/` is in `<state dir>/archive/<project>/<name>/` after removal; links are not followed
- [ ] A failed copy or an unreadable notes directory raises `archive failed, worktree kept: …`, leaves the worktree and restores a lifted lock
- [ ] An archived file with different content is never overwritten (`<stem>~2<suffix>`)
- [ ] An `archived` row is logged only when at least one file was newly written

**Verify:** `python3 -m unittest board.tests.test_worktree_sweep_notes board.tests.test_worktree_safety_recent board.tests.test_worktree_board_remove` → last line `OK`

**Rules:**
- Tests use temp git repos and a temp state dir (`StateBase` sets `AW_STATE_DIR`, `Base` stubs tmux with `AW_TMUX`). Never run `agent-worktrees sweep` or `remove` (dry run included) against a real repo, and never write under `~/.local/state`.
- Run every command from the worktree root. The unittest commands can take several minutes: give the Bash call `timeout: 600000`. macOS has no `timeout` command.
- Commit only the task's files, path-scoped; end the message with the attribution trailer your harness specifies.

**Steps:**

- [ ] **Step 1: Create `board/tests/test_worktree_sweep_notes.py` with exactly this content**

```python
"""The sweep and the notes a worktree holds: archived before removal, never a reason to keep it, and a log that
records changes only (fixtures in worktree_fixtures.py)."""
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
from worktree_fixtures import (  # noqa: E402
    NOW,
    StateBase,
    WITH_START,
    add_worktree,
    git,
    ws)


class NotesBase(StateBase):
    def ignore(self, *patterns):
        with open(self.repo / ".git" / "info" / "exclude", "a") as f:
            f.write("".join(p + "\n" for p in patterns))

    def put(self, root, rel, text="note"):
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)
        return p

    def noted(self, name="w1"):
        """A merged worktree whose only ignored files are notes."""
        self.ignore(".superpowers/")
        wt = add_worktree(self.repo, name)
        self.put(wt, ".superpowers/sdd/ledger.md", "ledger")
        return wt

    def archive(self, name="w1"):
        return self.state / "archive" / "repo" / name


class Archive(NotesBase):
    def test_remove_archives_markdown_and_engine_files(self):   # mutation: drop the archive_notes call -> fails
        wt = self.noted()
        self.put(wt, ".superpowers/engine/logs/job.log", "log")
        self.put(wt, ".superpowers/sdd/suite.log", "not a note")
        msg = ws.remove(str(self.repo), str(wt))
        self.assertIn("archived 2 notes to ", msg)
        self.assertEqual((self.archive() / "sdd" / "ledger.md").read_text(), "ledger")
        self.assertEqual((self.archive() / "engine" / "logs" / "job.log").read_text(), "log")
        self.assertFalse((self.archive() / "sdd" / "suite.log").exists())
        self.assertFalse(wt.exists())
        self.assertEqual([l.split("\t")[2:4] for l in self.log_lines()], [["archived", "w1"]])

    def test_failed_copy_keeps_the_worktree_and_its_lock(self):   # mutation: swallow the OSError, or drop relock() -> fails
        wt = self.noted()
        reason = WITH_START.format(n="w1", pid=self.dead_pid())
        self.lock(wt, reason)
        with mock.patch.object(ws.shutil, "copy2", side_effect=OSError("disk full")):
            with self.assertRaisesRegex(RuntimeError, "archive failed, worktree kept: disk full"):
                ws.remove(str(self.repo), str(wt))
        self.assertTrue((wt / ".superpowers" / "sdd" / "ledger.md").exists())
        self.assertIn(reason, git("worktree", "list", "--porcelain", cwd=self.repo).stdout)

    @unittest.skipIf(os.geteuid() == 0, "root reads a 000 directory")
    def test_unreadable_notes_dir_keeps_the_worktree(self):   # mutation: drop os.walk's onerror -> fails
        wt = self.noted()
        locked = self.put(wt, ".superpowers/engine/reports/r.md").parent
        locked.chmod(0)
        self.addCleanup(lambda: locked.exists() and locked.chmod(0o755))
        with self.assertRaisesRegex(RuntimeError, "archive failed"):
            ws.remove(str(self.repo), str(wt))
        self.assertTrue(wt.exists())

    def test_an_older_archive_is_never_overwritten(self):   # mutation: drop the `while` loop -> fails
        wt = self.noted()
        self.put(self.archive(), "sdd/ledger.md", "from an earlier w1")
        ws.remove(str(self.repo), str(wt))
        self.assertEqual((self.archive() / "sdd" / "ledger.md").read_text(), "from an earlier w1")
        self.assertEqual((self.archive() / "sdd" / "ledger~2.md").read_text(), "ledger")

    def test_a_link_among_the_notes_is_not_followed(self):   # mutation: drop the islink(full) check -> fails
        wt = self.noted()
        outside = self.put(Path(self.tmp), "outside.md", "secret")
        os.symlink(outside, wt / ".superpowers" / "sdd" / "out.md")
        ws.remove(str(self.repo), str(wt))
        self.assertFalse((self.archive() / "sdd" / "out.md").exists())
        self.assertTrue(outside.exists())


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run it, expect failure**

Run: `python3 -m unittest board.tests.test_worktree_sweep_notes` → `FAILED` (no `archived` in the message, no archive files).

- [ ] **Step 3: Edit `board/worktree_safety.py`**

a. Add `import filecmp` above `import hashlib`.

b. Under the line `STATES = ("safe", "stale", "in_use", "dirty", "kept")` add:

```python
NOTES_DIR = ".superpowers"   # a worktree's own notes (SDD ledgers, engine briefs, reports, logs)
```

c. Insert directly above the line `# ---- remove ----`:

```python
# ---- notes archive ----

def _walk_error(e):
    raise e


def _note_files(wt):
    """The files to archive, relative to `wt`/.superpowers: every *.md in it and every file under its engine/. Links are
    skipped (they hold no data). Raises OSError when a directory can't be read, so nothing is silently left behind."""
    top = os.path.join(wt, NOTES_DIR)
    if os.path.islink(top) or not os.path.isdir(top):
        return []
    engine = os.path.join(top, "engine") + os.sep
    out = []
    for here, _, files in os.walk(top, onerror=_walk_error):
        for f in sorted(files):
            full = os.path.join(here, f)
            if not os.path.islink(full) and (f.endswith(".md") or full.startswith(engine)):
                out.append(os.path.relpath(full, top))
    return out


def archive_notes(main, wt, name):
    """Copy the notes of the worktree at `wt` to <state dir>/archive/<project>/<name>/. Never overwrites: where a
    different file already sits (an earlier worktree of this name), the copy goes beside it as `<stem>~2<suffix>`; an
    identical one is left alone. Returns (files newly written, destination). Raises OSError on any failure."""
    dest = state_dir() / "archive" / Path(os.path.realpath(main)).name / name
    copied = 0
    for rel in _note_files(wt):
        src = Path(wt) / NOTES_DIR / rel
        target, n = dest / rel, 1
        while target.exists() and not filecmp.cmp(src, target, shallow=False):
            n += 1
            target = (dest / rel).with_name(f"{Path(rel).stem}~{n}{Path(rel).suffix}")
        if target.exists():
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        part = target.with_name(target.name + ".part")   # a half-written copy never takes the real name
        shutil.copy2(src, part)
        os.replace(part, target)
        copied += 1
    return copied, dest
```

d. In `remove()`, insert directly above `    for _, rel in links:   # disposable links` (after the `def relock():` block), indented as the function body:

```python
    try:   # before anything is removed: a failed copy keeps the worktree
        copied, dest = archive_notes(main, wpath, name)
    except OSError as e:
        relock()
        raise RuntimeError(f"archive failed, worktree kept: {e}")
    if copied:
        _log(main, "archived", name, f"{copied} files to {dest}")
        note += f"archived {copied} notes to {dest}; "
```

- [ ] **Step 4: Run the Verify command, expect `OK`**

Mutation check: delete the `relock()` line added in Step 3d and run `python3 -m unittest board.tests.test_worktree_sweep_notes`; `test_failed_copy_keeps_the_worktree_and_its_lock` must fail. Restore the line.

- [ ] **Commit**

```bash
git add board/worktree_safety.py board/tests/test_worktree_sweep_notes.py
git commit -m "feat(worktrees): archive .superpowers notes before removing a worktree" -- board/worktree_safety.py board/tests/test_worktree_sweep_notes.py
```

```json:metadata
{"files": ["board/worktree_safety.py", "board/tests/test_worktree_sweep_notes.py"], "verifyCommand": "python3 -m unittest board.tests.test_worktree_sweep_notes board.tests.test_worktree_safety_recent board.tests.test_worktree_board_remove", "acceptanceCriteria": ["Every `.superpowers/**/*.md` and every file under `.superpowers/engine/` is in `<state dir>/archive/<project>/<name>/` after removal; links are not followed", "A failed copy or an unreadable notes directory raises `archive failed, worktree kept: \u2026`, leaves the worktree and restores a lifted lock", "An archived file with different content is never overwritten (`<stem>~2<suffix>`)", "An `archived` row is logged only when at least one file was newly written"], "modelTier": "mechanical"}
```

## Task 2: Notes and generated plugin files stop keeping a worktree

**Goal:** A merged, clean worktree whose only ignored files are `.superpowers/`, `claude/plugin/.claude-plugin/types/` and `claude/plugin/tsconfig.json` is `safe`.

**Files:**
- Modify: `board/worktree_safety.py`
- Modify: `docs/INSTALL.md`
- Test: `board/tests/test_worktree_sweep_notes.py`

**Acceptance Criteria:**
- [ ] A sweep removes such a worktree and its notes are in the archive
- [ ] Any other ignored non-cache file (`.env`, `.superpowers-old/`) still keeps it
- [ ] Uncommitted or untracked work still makes it `dirty`, and nothing is archived
- [ ] `docs/INSTALL.md` says what is removable, where the archive is and what the log records

**Verify:** `python3 -m unittest board.tests.test_worktree_sweep_notes board.tests.test_worktree_safety_classify board.tests.test_worktree_safety_squash board.tests.test_worktree_safety_recent` → last line `OK`

**Rules:**
- Tests use temp git repos and a temp state dir (`StateBase` sets `AW_STATE_DIR`, `Base` stubs tmux with `AW_TMUX`). Never run `agent-worktrees sweep` or `remove` (dry run included) against a real repo, and never write under `~/.local/state`.
- Run every command from the worktree root. The unittest commands can take several minutes: give the Bash call `timeout: 600000`. macOS has no `timeout` command.
- Commit only the task's files, path-scoped; end the message with the attribution trailer your harness specifies.

**Steps:**

- [ ] **Step 1: Add the tests**

In `board/tests/test_worktree_sweep_notes.py`, insert directly above the line `if __name__ == "__main__":`:

```python

GENERATED = ("claude/plugin/tsconfig.json", "claude/plugin/.claude-plugin/types/tsconfig.json")


class Removable(NotesBase):
    def plugin_repo(self):
        # claude/plugin is tracked, as in the real repo, so git lists the two generated paths themselves
        self.put(self.repo, "claude/plugin/.claude-plugin/plugin.json", "{}")
        git("add", "claude", cwd=self.repo)
        git("commit", "-m", "plugin", cwd=self.repo)
        self.ignore(".superpowers/", "claude/plugin/tsconfig.json", "claude/plugin/.claude-plugin/types/")

    def test_sweep_removes_a_worktree_held_only_by_notes_and_generated_files(self):   # mutation: drop `_removable(p)` -> fails
        self.plugin_repo()
        wt = add_worktree(self.repo, "w1")
        self.put(wt, ".superpowers/sdd/ledger.md", "ledger")
        for rel in GENERATED:
            self.put(wt, rel, "{}")
        self.assertEqual(ws.sweep(str(self.repo), now=NOW), ["removed w1"])
        self.assertFalse(wt.exists())
        self.assertEqual((self.archive() / "sdd" / "ledger.md").read_text(), "ledger")

    def test_another_ignored_file_still_keeps_it(self):   # mutation: `_removable` returns True -> fails
        wt = self.noted()
        self.ignore(".env")
        self.put(wt, ".env", "x")
        item = self.one()
        self.assertEqual((item["state"], item["reason"]), ("kept", "ignored files: .env"))

    def test_a_lookalike_path_is_not_removable(self):   # mutation: startswith(r) without the "/" -> fails
        self.ignore(".superpowers-old/")
        wt = add_worktree(self.repo, "w1")
        self.put(wt, ".superpowers-old/x.md")
        self.assertEqual(self.one()["reason"], "ignored files: .superpowers-old/")

    def test_untracked_work_beside_notes_stays_dirty(self):   # mutation: skip the status check for noted worktrees -> fails
        wt = self.noted()
        self.put(wt, "work.txt")
        self.assertEqual(ws.sweep(str(self.repo), now=NOW), ["kept w1 (uncommitted or untracked files)"])
        self.assertTrue(wt.exists())
        self.assertFalse(self.archive().exists())
```

- [ ] **Step 2: Run, expect failure**

Run: `python3 -m unittest board.tests.test_worktree_sweep_notes` → `test_sweep_removes_a_worktree_held_only_by_notes_and_generated_files` fails with `kept w1 (ignored files: …)`, and `test_another_ignored_file_still_keeps_it` fails because the reason also lists `.superpowers/`.

- [ ] **Step 3: Edit `board/worktree_safety.py`**

a. Replace the two comment lines above `CACHE_NAMES = ` with:

```python
# git-ignored paths that are only caches: removing the worktree may delete these. Anything else ignored
# (.agent-ci/, venvs) is work state, so the worktree is kept, except the REMOVABLE paths below.
```

b. Under the `NOTES_DIR = ` line add:

```python
# ignored paths a worktree may take with it: its notes (remove() archives them first) and the two Claude Code generates
# when it loads this repo's plugin mods
REMOVABLE = (NOTES_DIR, "claude/plugin/.claude-plugin/types", "claude/plugin/tsconfig.json")
```

c. Insert directly above `def _holds_non_cache(root):`:

```python
def _removable(rel):
    """True when the ignored path `rel` is one of REMOVABLE or inside one."""
    return any(rel == r or rel.startswith(r + "/") for r in REMOVABLE)
```

d. In `_ignored_files`, change `if p.endswith(".pyc") or CACHE_NAMES & set(p.split("/")):` to:

```python
if p.endswith(".pyc") or CACHE_NAMES & set(p.split("/")) or _removable(p):
```

- [ ] **Step 4: Edit `docs/INSTALL.md`**

In the section "Daily worktree cleanup (optional)", add this paragraph (blank line before and after) after the paragraph that ends "without removing anything.":

```markdown
The sweep keeps a worktree that holds git-ignored files other than caches, except its `.superpowers/` notes and the two files Claude Code generates for the plugin mods (`claude/plugin/.claude-plugin/types/`, `claude/plugin/tsconfig.json`). Before any removal (sweep, `worktrees remove`, or the board) it copies `.superpowers/**/*.md` and everything under `.superpowers/engine/` to `~/.local/state/agent-board/archive/<project>/<worktree>/`; if the copy fails, the worktree stays. `~/.local/state/agent-board/worktree-sweep.log` records changes only: removals, archives, and a `kept` or `stale` worktree the first time or when its reason changes.
```

The paragraph's last sentence describes the log behaviour that the next task adds; keep it.

- [ ] **Step 5: Run the Verify command, expect `OK`**

- [ ] **Commit**

```bash
git add board/worktree_safety.py board/tests/test_worktree_sweep_notes.py docs/INSTALL.md
git commit -m "feat(worktrees): sweep merged worktrees held only by notes and generated files" -- board/worktree_safety.py board/tests/test_worktree_sweep_notes.py docs/INSTALL.md
```

```json:metadata
{"files": ["board/worktree_safety.py", "docs/INSTALL.md", "board/tests/test_worktree_sweep_notes.py"], "verifyCommand": "python3 -m unittest board.tests.test_worktree_sweep_notes board.tests.test_worktree_safety_classify board.tests.test_worktree_safety_squash board.tests.test_worktree_safety_recent", "acceptanceCriteria": ["A sweep removes such a worktree and its notes are in the archive", "Any other ignored non-cache file (`.env`, `.superpowers-old/`) still keeps it", "Uncommitted or untracked work still makes it `dirty`, and nothing is archived", "`docs/INSTALL.md` says what is removable, where the archive is and what the log records"], "modelTier": "mechanical"}
```

## Task 3: The sweep log records changes only

**Goal:** The sweep log gets a row for a removal, an archive, a first `kept`/`stale` and a changed reason, never a repeat; the board reads it accordingly.

**Files:**
- Modify: `board/worktree_safety.py`
- Modify: `board/server.py` (`last_sweep`)
- Modify: `board/index.html` (last-sweep label)
- Test: `board/tests/test_worktree_sweep_notes.py`, `board/tests/test_worktree_board.py`

**Acceptance Criteria:**
- [ ] A second sweep with the same `kept` reason adds no row; a changed reason adds one
- [ ] A stale worktree is logged once, not again as its age in days changes
- [ ] A new worktree with a removed one's name logs its first `kept`
- [ ] A dry run writes no log row
- [ ] `last_sweep()` ignores `archived` rows, and the board label says `last sweep change`

**Verify:** `python3 -m unittest board.tests.test_worktree_sweep_notes board.tests.test_worktree_safety_recent board.tests.test_worktree_board` → last line `OK`

**Rules:**
- Tests use temp git repos and a temp state dir (`StateBase` sets `AW_STATE_DIR`, `Base` stubs tmux with `AW_TMUX`). Never run `agent-worktrees sweep` or `remove` (dry run included) against a real repo, and never write under `~/.local/state`.
- Run every command from the worktree root. The unittest commands can take several minutes: give the Bash call `timeout: 600000`. macOS has no `timeout` command.
- Commit only the task's files, path-scoped; end the message with the attribution trailer your harness specifies.

**Steps:**

- [ ] **Step 1: Add the tests**

a. In `board/tests/test_worktree_sweep_notes.py`, add `from datetime import timedelta` above `from pathlib import Path`, and insert directly above the line `if __name__ == "__main__":`:

```python

class LogChangesOnly(NotesBase):
    def rows(self):
        return [tuple(l.split("\t")[2:]) for l in self.log_lines()]

    def test_a_repeated_kept_row_is_logged_once(self):   # mutation: drop the `same` check -> fails
        wt = add_worktree(self.repo, "w1")
        self.put(wt, "work.txt")
        for _ in range(2):
            self.assertEqual(ws.sweep(str(self.repo), now=NOW), ["kept w1 (uncommitted or untracked files)"])
        self.assertEqual(self.rows(), [("kept", "w1", "uncommitted or untracked files")])

    def test_a_changed_reason_is_logged_again(self):   # mutation: compare the action only -> fails
        wt = add_worktree(self.repo, "w1")
        self.put(wt, "work.txt")
        ws.sweep(str(self.repo), now=NOW)
        (wt / "work.txt").unlink()
        self.lock(wt, "manual hold")
        ws.sweep(str(self.repo), now=NOW)
        self.assertEqual([r[2] for r in self.rows()], ["uncommitted or untracked files", "locked: manual hold"])

    def test_a_stale_worktree_is_logged_once_as_it_ages(self):   # mutation: compare the reason for stale -> fails
        add_worktree(self.repo, "w1", commits=1, age_days=9)
        ws.sweep(str(self.repo), now=NOW)
        ws.sweep(str(self.repo), now=NOW + timedelta(days=1))
        self.assertEqual(self.rows(), [("stale", "w1", "9d")])

    def test_a_new_worktree_of_a_removed_name_logs_its_first_kept(self):   # mutation: remember any earlier kept row -> fails
        wt = add_worktree(self.repo, "w1")
        self.put(wt, "work.txt")
        ws.sweep(str(self.repo), now=NOW)
        (wt / "work.txt").unlink()
        ws.sweep(str(self.repo), now=NOW)
        wt = add_worktree(self.repo, "w1")
        self.put(wt, "work.txt")
        ws.sweep(str(self.repo), now=NOW)
        self.assertEqual([r[0] for r in self.rows()], ["kept", "removed", "kept"])

    def test_dry_run_writes_nothing(self):   # mutation: log before the dry_run return -> fails
        self.noted()
        self.assertEqual(ws.sweep(str(self.repo), dry_run=True, now=NOW), ["would-remove w1"])
        self.assertEqual(self.log_lines(), [])
        self.assertFalse(self.archive().exists())
```

b. In `board/tests/test_worktree_board.py`, class `LastSweep`, insert above `def test_dry_run_lines_are_ignored`:

```python
    def test_archived_rows_are_not_a_sweep(self):
        self.write_log([("2026-10-26T04:00:01+00:00", str(self.repo), "archived", "a", "2 files to x")])
        self.assertIsNone(server.last_sweep())
```

- [ ] **Step 2: Run, expect failure**

Run: `python3 -m unittest board.tests.test_worktree_sweep_notes board.tests.test_worktree_board` → the repeated-row, stale, dry-run and archived-row tests fail.

- [ ] **Step 3: Edit `board/worktree_safety.py`**

a. Insert directly above `def _log(main, action, name, reason=""):`:

```python
def _clean(text):
    """One log field: no tabs, no newlines."""
    return str(text).replace("\t", " ").replace("\n", " ")


def _last_logged(main):
    """{worktree name: (action, reason)} of each one's latest row for the repo `main`; `archived` rows don't count.
    The log is the sweep's only memory: no log, or an unreadable one, logs everything again."""
    last = {}
    try:
        with open(state_dir() / "worktree-sweep.log", errors="replace") as f:
            for line in f:
                row = line.rstrip("\n").split("\t")
                if len(row) == 5 and row[1] == main and row[2] != "archived":
                    last[row[3]] = (row[2], row[4])
    except OSError:
        pass
    return last
```

b. In `_log`, delete the line `clean = lambda t: str(t).replace("\t", " ").replace("\n", " ")` and write the row with:

```python
f.write("\t".join([stamp, main, action, _clean(name), _clean(reason)]) + "\n")
```

c. In `sweep()`, replace the whole nested `def note(...)` (3 lines) with (same indentation level, inside `try:`):

```python
        seen = _last_logged(main)

        def note(action, name, reason="", shown=None):
            lines.append(shown or f"{action} {name}")
            if dry_run:
                return
            key, row = _clean(name), (action, _clean(reason))
            was = seen.get(key)
            # a stale row's reason is its age in days, which changes daily: the action alone is the change
            same = was is not None and was[0] == action and (action == "stale" or was == row)
            if action in ("kept", "stale") and same:
                return
            seen[key] = row
            _log(main, action, name, reason)
```

d. Replace the `sweep()` docstring with:

```python
"""Remove the safe agent worktrees of the repo. Returns report lines:
    `removed X` / `would-remove X` / `kept X (reason)` / `stale X (Nd)`. The log gets changes only: every removal, and a
    `kept` or `stale` row when it differs from the worktree's last one. A dry run writes no log. Each removal re-checks
    that one worktree first."""
```

- [ ] **Step 4: Edit the board's reader of the log**

a. `board/server.py`, `last_sweep`: change `if len(f) == 5 and f[2] != "would-remove":` to `if len(f) == 5 and f[2] not in ("would-remove", "archived"):` and replace its docstring with:

```python
"""Counts of the latest sweep change in the engine's log: {"at": "HH:MM", "removed": n, "stale": n}, or None.
    The log holds changes only: the trailing rows within 10 minutes of the last one; would-remove (old dry runs) and
    archived rows don't count."""
```

b. `board/index.html`: change `` `last sweep ${ls.at}: removed ${ls.removed}, ${ls.stale} stale` `` to `` `last sweep change ${ls.at}: removed ${ls.removed}, ${ls.stale} newly stale` ``.

- [ ] **Step 5: Run the Verify command, expect `OK`**

- [ ] **Commit**

```bash
git add board/worktree_safety.py board/tests/test_worktree_sweep_notes.py board/server.py board/index.html board/tests/test_worktree_board.py
git commit -m "feat(worktrees): the sweep log records changes only" -- board/worktree_safety.py board/tests/test_worktree_sweep_notes.py board/server.py board/index.html board/tests/test_worktree_board.py
```

```json:metadata
{"files": ["board/worktree_safety.py", "board/server.py", "board/index.html", "board/tests/test_worktree_sweep_notes.py", "board/tests/test_worktree_board.py"], "verifyCommand": "python3 -m unittest board.tests.test_worktree_sweep_notes board.tests.test_worktree_safety_recent board.tests.test_worktree_board", "acceptanceCriteria": ["A second sweep with the same `kept` reason adds no row; a changed reason adds one", "A stale worktree is logged once, not again as its age in days changes", "A new worktree with a removed one's name logs its first `kept`", "A dry run writes no log row", "`last_sweep()` ignores `archived` rows, and the board label says `last sweep change`"], "modelTier": "mechanical"}
```

## After the merge (lead, not a task)

Not in `.tasks.json`: the engine would run it as a job against the real worktrees.

1. Before `main` is pulled, preview with the branch's code and a throwaway state dir: `AW_STATE_DIR=$(mktemp -d) /Users/francisco.ruiz/agent-board/.claude/worktrees/s4-d1-worktree-sweep/bin/agent-worktrees sweep --dry-run /Users/francisco.ruiz/agent-board` (it still runs `git fetch --prune`).
2. Pulling `main` fires the `worktree-sweep` hook, which is the first real sweep. Otherwise run `agent-board worktrees sweep /Users/francisco.ruiz/agent-board`.
3. Report what it removed: `grep -E 'removed|archived' ~/.local/state/agent-board/worktree-sweep.log | tail -40` and `ls ~/.local/state/agent-board/archive/agent-board/`.
