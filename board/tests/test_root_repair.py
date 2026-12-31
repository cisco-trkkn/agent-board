import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import root_repair as R  # noqa: E402

ARCH = """# p: archived agent context

## Map
- kept fact (files: a.txt) · 2026-12-01 · archived 2026-12-05 · stale: a.txt gone
- truly gone (files: gone.txt) · 2026-12-01 · archived 2026-12-05 · stale: gone.txt gone

## How to run
- size-condensed (files: b.txt) · 2026-12-01 · archived 2026-12-05
- second fact (files: c.txt) · 2026-12-01 · archived 2026-12-05 · stale: c.txt gone

## Gotchas
- old stale (files: c.txt) · 2026-11-01 · archived 2026-11-20 · stale: c.txt gone

## Decisions
"""

CORE = """# p: shared agent context
Last curated: 2026-12-10

## Map
- live fact (files: a.txt) · 2026-12-10

## How to run

## Gotchas

## Decisions
"""


def git_repo(d):
    d.mkdir(parents=True)
    subprocess.run(["git", "init", "-q", str(d)], check=True, capture_output=True)
    return d


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.t = Path(self.tmp.name).resolve()
        self.ctx = self.t / "ctx"
        self.ctx.mkdir()
        self.state = self.t / "state"
        (self.state / "discover").mkdir(parents=True)
        self.home = self.t / "home"
        self.home.mkdir()
        p = mock.patch.dict(os.environ, {"TC_CONTEXT_DIR": str(self.ctx), "TC_STATE": str(self.state),
                                         "HOME": str(self.home), "TC_TMUX": "/nonexistent/tmux"})
        p.start()
        self.addCleanup(p.stop)
        self.own = git_repo(self.t / "repos" / "p")
        self.other = git_repo(self.t / "repos" / "interiors")

    def write_state(self, dream_root, discover_root):
        (self.ctx / "p.dream.json").write_text(json.dumps({"root": str(dream_root), "failures": 0}))
        (self.state / "discover" / "p.json").write_text(json.dumps({"root": str(discover_root), "failures": 0,
                                                                     "posts": {}, "reported": {}}))

    def cli(self, *argv):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            rc = R.main(list(argv))
        return rc, out.getvalue(), err.getvalue()


class RootsTest(Base):
    def test_owns_by_main_checkout_name(self):
        self.assertTrue(R.owns("p", self.own))
        self.assertFalse(R.owns("p", self.other))
        self.assertFalse(R.owns("p", self.t / "nope"))
        self.assertFalse(R.owns("p", None))

    def test_worktree_of_own_repo_is_own(self):
        subprocess.run(["git", "-C", str(self.own), "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q",
                        "--allow-empty", "-m", "i"], check=True, capture_output=True)
        wt = self.own / ".claude" / "worktrees" / "x"
        subprocess.run(["git", "-C", str(self.own), "worktree", "add", "-q", str(wt)], check=True, capture_output=True)
        self.assertTrue(R.owns("p", wt))

    def test_stored_roots_flags_other_repo(self):
        self.write_state(self.other, self.own)
        rows = R.stored_roots()
        self.assertEqual([(r["project"], Path(r["file"]).name, r["own"]) for r in rows],
                         [("p", "p.dream.json", False), ("p", "p.json", True)])

    def test_suggest_prefers_an_owned_stored_root(self):
        self.write_state(self.other, self.own)
        self.assertEqual(R.suggest("p"), str(self.own))

    def test_suggest_falls_back_to_home_project_dir(self):
        self.write_state(self.other, self.other)
        self.assertIsNone(R.suggest("p"))
        git_repo(self.home / "p")
        self.assertEqual(R.suggest("p"), str((self.home / "p").resolve()))

    def test_roots_cli_prints_other_and_suggestion(self):
        self.write_state(self.other, self.own)
        rc, out, _ = self.cli("roots")
        self.assertEqual(rc, 0)
        lines = sorted(out.splitlines())
        self.assertEqual(lines, sorted([f"p\t{self.state}/discover/p.json\t{self.own}\town\t{self.own}",
                                        f"p\t{self.ctx}/p.dream.json\t{self.other}\tOTHER\t{self.own}"]))


class FixRootTest(Base):
    def test_fix_root_rewrites_both_files_and_keeps_other_keys(self):
        self.write_state(self.other, self.other)
        rc, out, _ = self.cli("fix-root", "p", "--root", str(self.own))
        self.assertEqual(rc, 0)
        dj = json.loads((self.ctx / "p.dream.json").read_text())
        dc = json.loads((self.state / "discover" / "p.json").read_text())
        self.assertEqual((dj["root"], dj["failures"]), (str(self.own), 0))
        self.assertEqual((dc["root"], dc["posts"]), (str(self.own), {}))
        self.assertEqual(out.count("root = "), 2)

    def test_fix_root_refuses_another_projects_repo(self):
        """Mutation: drop the owns() check in fix_root -> this test fails (the file gets the interiors root)."""
        self.write_state(self.other, self.other)
        before = (self.ctx / "p.dream.json").read_text()
        rc, _, err = self.cli("fix-root", "p", "--root", str(self.other))
        self.assertEqual(rc, 2)
        self.assertIn("is not p's repo", err)
        self.assertEqual((self.ctx / "p.dream.json").read_text(), before)

    def test_fix_root_with_a_worktree_path_stores_the_main_checkout(self):
        """Mutation: store Path(root).resolve() instead of the main checkout -> the worktree path is stored."""
        subprocess.run(["git", "-C", str(self.own), "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q",
                        "--allow-empty", "-m", "i"], check=True, capture_output=True)
        wt = self.own / ".claude" / "worktrees" / "x"
        subprocess.run(["git", "-C", str(self.own), "worktree", "add", "-q", str(wt)], check=True, capture_output=True)
        self.write_state(self.other, self.other)
        rc, _, _ = self.cli("fix-root", "p", "--root", str(wt))
        self.assertEqual(rc, 0)
        self.assertEqual(json.loads((self.ctx / "p.dream.json").read_text())["root"], str(self.own))

    def test_fix_root_creates_no_missing_file(self):
        (self.ctx / "p.dream.json").write_text(json.dumps({"root": str(self.other)}))
        self.cli("fix-root", "p", "--root", str(self.own))
        self.assertFalse((self.state / "discover" / "p.json").exists())


def commit(repo, when, *files):
    """Commit `files` (created with content x) at `when` (author and committer date, local time)."""
    for f in files:
        (repo / f).write_text("x\n")
    env = dict(os.environ, GIT_AUTHOR_DATE=when, GIT_COMMITTER_DATE=when)
    for c in (["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", when]):
        subprocess.run(["git", "-C", str(repo), *c], check=True, capture_output=True, env=env)


class ListTest(Base):
    """Repo p: x.txt committed 2026-11-01, a/b/c.txt committed 2026-12-01. Run 20261120-0300 listed c.txt missing (it
    did not exist yet: a right-root run). Run 20261205-0501 listed a.txt, c.txt and gone.txt missing although a.txt and
    c.txt existed: a wrong-root run."""
    def setUp(self):
        super().setUp()
        commit(self.own, "2026-11-01T00:00:00", "x.txt")
        commit(self.own, "2026-12-01T00:00:00", "a.txt", "b.txt", "c.txt")
        (self.ctx / "p.md").write_text(CORE)
        (self.ctx / "p.archive.md").write_text(ARCH)
        for rid, missing in (("20261120-0300", "c.txt\n"), ("20261205-0501", "a.txt\nc.txt\ngone.txt\n")):
            d = self.ctx / "dream" / "p" / rid / "inputs"
            d.mkdir(parents=True)
            (d / "missing-files.txt").write_text(missing)

    def test_wrong_root_runs(self):
        """Mutation: count every run with a non-empty missing list -> 2026-11-20 is listed too."""
        self.assertEqual(R.wrong_root_runs("p", self.own), {"2026-12-05": "20261205-0501"})

    def test_candidates_are_stale_entries_of_wrong_root_runs(self):
        """Mutation: drop the STALE_RE check -> 'size-condensed' is listed; drop the run-day check -> 'old stale' is."""
        rows = R.candidates("p", self.own)
        self.assertEqual([(r["line"].split(" (")[0][2:], r["section"], r["run"]) for r in rows],
                         [("kept fact", "Map", "20261205-0501"), ("truly gone", "Map", "20261205-0501"),
                          ("second fact", "How to run", "20261205-0501")])

    def test_render_table(self):
        md = R.render("p", str(self.own), R.candidates("p", self.own), R.wrong_root_runs("p", self.own))
        self.assertTrue(md.startswith("## p\n\nRight root: `" + str(self.own) + "`\n\nWrong-root dream runs: 20261205-0501\n"))
        self.assertIn("| entry | archived | run | cited path | exists now |", md)
        self.assertIn("| kept fact (files: a.txt) · 2026-12-01 | 2026-12-05 | 20261205-0501 | `a.txt` | yes |", md)
        self.assertIn("| truly gone (files: gone.txt) · 2026-12-01 | 2026-12-05 | 20261205-0501 | `gone.txt` | no |", md)
        self.assertIn("Restorable (every cited file exists): 2 of 3", md)

    def test_render_unknown_root_and_empty(self):
        self.assertIn("Right root unknown: pass --root.", R.render("p", None, [], {}))
        md = R.render("p", str(self.own), [], {})
        self.assertIn("Wrong-root dream runs: none", md)
        self.assertIn("No entry was archived as stale by a wrong-root run.", md)

    def test_list_cli_all_projects_uses_suggestion(self):
        (self.ctx / "p.dream.json").write_text(json.dumps({"root": str(self.own)}))
        rc, out, _ = self.cli("list")
        self.assertEqual(rc, 0)
        self.assertIn(f"Right root: `{self.own}`", out)
        self.assertEqual(out.count("\n## "), 0)
        self.assertEqual(out.count("## p"), 1)

    def test_list_changes_nothing(self):
        self.cli("list", "--project", "p", "--root", str(self.own))
        self.assertEqual((self.ctx / "p.archive.md").read_text(), ARCH)
        self.assertEqual((self.ctx / "p.md").read_text(), CORE)


class SupersededTest(ListTest):
    def test_a_superseded_entry_is_never_restored(self):
        """Mutation: drop the superseded_by() skip -> 'kept fact' is a candidate again."""
        (self.ctx / "p.archive.md").write_text(
            ARCH.replace("stale: a.txt gone\n", "stale: a.txt gone · superseded by def567\n"))
        self.assertEqual([r["line"].split(" (")[0][2:] for r in R.candidates("p", self.own)],
                         ["truly gone", "second fact"])


class RestoreTest(ListTest):
    def test_restore_moves_only_entries_whose_files_exist(self):
        rc, out, _ = self.cli("restore", "p", "--root", str(self.own))
        self.assertEqual(rc, 0)
        self.assertIn("p: 2 restored", out)
        core = (self.ctx / "p.md").read_text()
        arch = (self.ctx / "p.archive.md").read_text()
        self.assertIn("## Map\n- live fact (files: a.txt) · 2026-12-10\n- kept fact (files: a.txt) · 2026-12-01\n", core)
        self.assertIn("## How to run\n- second fact (files: c.txt) · 2026-12-01\n", core)
        self.assertNotIn("kept fact", arch)
        self.assertNotIn("second fact", arch)
        for line in ("truly gone", "size-condensed", "old stale"):
            self.assertIn(line, arch)
            self.assertNotIn(line, core)

    def test_restore_refuses_another_projects_repo(self):
        """Mutation: drop the owns() check in restore -> rc 0, not 2."""
        rc, _, err = self.cli("restore", "p", "--root", str(self.other))
        self.assertEqual(rc, 2)
        self.assertEqual((self.ctx / "p.archive.md").read_text(), ARCH)
        self.assertEqual((self.ctx / "p.md").read_text(), CORE)

    def test_restore_twice_is_a_noop(self):
        self.cli("restore", "p", "--root", str(self.own))
        core, arch = (self.ctx / "p.md").read_text(), (self.ctx / "p.archive.md").read_text()
        rc, out, _ = self.cli("restore", "p", "--root", str(self.own))
        self.assertEqual(rc, 0)
        self.assertIn("p: 0 restored", out)
        self.assertEqual(((self.ctx / "p.md").read_text(), (self.ctx / "p.archive.md").read_text()), (core, arch))

    def test_restore_into_missing_core_uses_skeleton(self):
        (self.ctx / "p.md").unlink()
        self.cli("restore", "p", "--root", str(self.own))
        core = (self.ctx / "p.md").read_text()
        self.assertTrue(core.startswith("# p: shared agent context\n"))
        self.assertIn("- kept fact (files: a.txt) · 2026-12-01", core)


if __name__ == "__main__":
    unittest.main()
