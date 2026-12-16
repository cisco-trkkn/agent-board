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
