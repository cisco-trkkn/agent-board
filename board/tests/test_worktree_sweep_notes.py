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


if __name__ == "__main__":
    unittest.main()
