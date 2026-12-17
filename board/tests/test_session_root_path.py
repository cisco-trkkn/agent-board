import os, subprocess, sys, tempfile, unittest
from pathlib import Path
from unittest import mock

os.environ.setdefault("TMUX_DASH_TOKEN", "test-token")  # server.py reads it at import
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import sessions, server


def git(*a, cwd):
    subprocess.run(["git", *a], cwd=cwd, check=True, capture_output=True)


class Repo:
    """A scratch git repo with one worktree under .claude/worktrees/w."""
    def __init__(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = Path(os.path.realpath(self.tmp.name)) / "proj"
        self.repo.mkdir()
        git("init", "-q", cwd=self.repo)
        git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "i", cwd=self.repo)
        self.wt = self.repo / ".claude" / "worktrees" / "w"
        git("worktree", "add", "-q", str(self.wt), cwd=self.repo)


class RootForTest(unittest.TestCase):
    def setUp(self):
        sessions._roots.clear()
        self.r = Repo(); self.addCleanup(self.r.tmp.cleanup)
        self.home = tempfile.TemporaryDirectory(); self.addCleanup(self.home.cleanup)

    def test_repo_is_its_own_root(self):
        self.assertEqual(sessions.root_for(str(self.r.repo)), str(self.r.repo))

    def test_worktree_maps_to_main_checkout(self):
        self.assertEqual(sessions.root_for(str(self.r.wt)), str(self.r.repo))

    def test_removed_worktree_maps_to_main_checkout(self):   # mutation: return None for every gone path -> fails
        git("worktree", "remove", "--force", str(self.r.wt), cwd=self.r.repo)
        with mock.patch.dict(os.environ, {"HOME": self.home.name}):
            self.assertEqual(sessions.root_for(str(self.r.wt)), str(self.r.repo))

    def test_gone_non_git_path_and_empty_are_none(self):   # mutation: restore the $HOME fallback -> home returned
        with mock.patch.dict(os.environ, {"HOME": self.home.name}):
            self.assertIsNone(sessions.root_for(str(Path(self.home.name) / "gone" / "deeper")))
            self.assertIsNone(sessions.root_for(""))

    def test_cached_per_start_path(self):   # mutation: drop the cache -> called twice
        with mock.patch.object(sessions, "_git_root", wraps=sessions._git_root) as mc:
            sessions.root_for(str(self.r.repo)); sessions.root_for(str(self.r.repo))
        self.assertEqual(mc.call_count, 1)

def commit(cwd):
    git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "i", cwd=cwd)


class HomeGuardTest(unittest.TestCase):
    """~ is itself a git repo: a plain folder under it must not resolve to ~ (bin/dev's rule)."""
    def setUp(self):
        sessions._roots.clear()
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        base = Path(os.path.realpath(self.tmp.name))
        self.home = base / "home"; self.home.mkdir()
        git("init", "-q", cwd=self.home); commit(self.home)
        p = mock.patch.dict(os.environ, {"HOME": str(self.home)}); p.start(); self.addCleanup(p.stop)
        self.base = base

    def test_gone_path_under_the_home_repo_is_none(self):   # mutation: drop the toplevel == $HOME check -> ~ returned
        with mock.patch.dict(os.environ, {"HOME": str(self.home)}):
            self.assertIsNone(sessions.root_for(str(self.home / "gone-project" / "x")))

    def test_plain_child_of_home_repo_is_itself(self):   # mutation: remove the guard -> home
        child = self.home / "newproj"; child.mkdir()
        self.assertEqual(sessions.main_checkout(str(child)), str(child))
        self.assertEqual(sessions.root_for(str(child)), str(child))

    def test_home_is_home(self):
        self.assertEqual(sessions.main_checkout(str(self.home)), str(self.home))

    def test_plain_child_of_other_repo_is_that_repo(self):
        other = self.base / "other"; other.mkdir(); git("init", "-q", cwd=other)
        child = other / "sub"; child.mkdir()
        self.assertEqual(sessions.main_checkout(str(child)), str(other))

    def test_linked_worktree_of_home_repo_is_home(self):   # mutation: compare common-dir parent, not toplevel -> worktree
        wt = self.base / "hw"
        git("worktree", "add", "-q", str(wt), cwd=self.home)
        self.assertEqual(sessions.main_checkout(str(wt)), str(self.home))

    def test_symlinked_home_still_guards(self):
        link = self.base / "homelink"; link.symlink_to(self.home)
        child = self.home / "np"; child.mkdir()
        with mock.patch.dict(os.environ, {"HOME": str(link)}):
            self.assertEqual(sessions.main_checkout(str(link / "np")), str(link / "np"))


class StaleCacheTest(unittest.TestCase):
    def setUp(self):
        sessions._roots.clear()
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        base = Path(os.path.realpath(self.tmp.name))
        self.home = base / "home"; self.home.mkdir()
        self.parent = base / "parent"; self.parent.mkdir(); git("init", "-q", cwd=self.parent)
        self.child = self.parent / "newproj"; self.child.mkdir()
        p = mock.patch.dict(os.environ, {"HOME": str(self.home)}); p.start(); self.addCleanup(p.stop)

    def test_git_init_after_first_lookup_takes_effect(self):   # mutation: no .git staleness check -> parent
        self.assertEqual(sessions.root_for(str(self.child)), str(self.parent))
        git("init", "-q", cwd=self.child)
        self.assertEqual(sessions.root_for(str(self.child)), str(self.child))

    def test_session_root_sees_git_init(self):
        tm = lambda *a, **k: str(self.child) + "\n"
        self.assertEqual(sessions.session_root(tm, "s"), str(self.parent))
        git("init", "-q", cwd=self.child)
        self.assertEqual(sessions.session_root(tm, "s"), str(self.child))


class GitFailureTest(unittest.TestCase):
    def setUp(self):
        sessions._roots.clear()
        self.r = Repo(); self.addCleanup(self.r.tmp.cleanup)
        self.home = tempfile.TemporaryDirectory(); self.addCleanup(self.home.cleanup)
        p = mock.patch.dict(os.environ, {"HOME": self.home.name}); p.start(); self.addCleanup(p.stop)

    def failing(self, exc):
        return mock.patch.object(sessions.subprocess, "run", side_effect=exc)

    def test_git_missing_or_hung_returns_d_and_is_not_cached(self):   # mutation: drop the except -> raises
        d = str(self.r.repo)
        for exc in (FileNotFoundError("git"), subprocess.TimeoutExpired("git", 10)):
            with self.subTest(exc=type(exc).__name__), self.failing(exc):
                sessions._roots.clear()
                self.assertEqual(sessions.main_checkout(d), d)
                self.assertEqual(sessions.root_for(d), d)
                self.assertNotIn(d, sessions._roots)

    def test_build_state_survives_git_failing(self):
        S = server.SEP
        row = S.join(["proj", "1", "1", "claude", "0", "", "0", "%1", "t", "zsh", "/e", "1", "1", "", "", str(self.r.repo), "999"])
        with mock.patch.object(server, "INDEXER", None), mock.patch.object(server, "tmux", return_value=row), \
             mock.patch.object(server, "pane_text", return_value=[]), mock.patch.object(server, "cached_worktrees", return_value=[]), \
             self.failing(FileNotFoundError("git")):
            sessions = server.build_state()["sessions"]
        self.assertEqual(sessions[0]["path"], str(self.r.repo))

    def test_retry_after_failure_returns_real_root(self):
        with self.failing(FileNotFoundError("git")):
            self.assertEqual(sessions.root_for(str(self.r.wt)), str(self.r.wt))
        self.assertEqual(sessions.root_for(str(self.r.wt)), str(self.r.repo))

    def test_not_a_repo_is_cached(self):
        plain = Path(self.home.name) / "plain"; plain.mkdir()
        sessions.root_for(str(plain))
        self.assertIn(str(plain), sessions._roots)


class RootedBase(unittest.TestCase):
    def setUp(self):
        sessions._roots.clear()
        self.r = Repo(); self.addCleanup(self.r.tmp.cleanup)
        self.home = tempfile.TemporaryDirectory(); self.addCleanup(self.home.cleanup)
        p = mock.patch.dict(os.environ, {"HOME": self.home.name}); p.start(); self.addCleanup(p.stop)


class BuildStateRootTest(RootedBase):
    def state(self, start):
        S = server.SEP
        row = S.join(["proj", "1", "1", "claude", "0", "", "0", "%1", "t", "zsh", "/elsewhere", "1", "1", "", "", start, "999"])
        with mock.patch.object(server, "INDEXER", None), mock.patch.object(server, "tmux", return_value=row), \
             mock.patch.object(server, "pane_text", return_value=[]), mock.patch.object(server, "cached_worktrees", return_value=[]):
            return server.build_state()["sessions"][0]

    def test_path_is_start_folder_root_pane_path_unchanged(self):
        s = self.state(str(self.r.repo))
        # mutation: restore `if s["path"] is None or widx == "1": s["path"] = path` -> "/elsewhere"
        self.assertEqual(s["path"], str(self.r.repo))
        self.assertEqual(s["windows"][0]["panes"][0]["path"], "/elsewhere")

    def test_worktree_start_maps_to_main_checkout(self):
        self.assertEqual(self.state(str(self.r.wt))["path"], str(self.r.repo))

    def test_removed_start_maps_to_repo_gone_non_git_shows_as_given(self):   # mutation: drop `or start` -> None
        self.assertEqual(self.state(str(self.r.repo / "gone"))["path"], str(self.r.repo))
        gone = str(Path(self.home.name) / "gone")
        self.assertEqual(self.state(gone)["path"], gone)
        self.assertEqual(self.state("")["path"], "")


class LabelTargetsRootTest(RootedBase):
    def targets(self, start):
        row = server.SEP.join(["p", "1", "claude", "", "", "", "%1", "/elsewhere", "", start])
        return server.label_targets(run=lambda *a, **k: row)[0]

    def test_path_is_start_folder_root(self):
        s = self.targets(str(self.r.repo))
        self.assertEqual(s["path"], str(self.r.repo))
        self.assertEqual(s["windows"][0]["panes"][0]["path"], "/elsewhere")

    def test_worktree_start_maps_to_main_checkout(self):
        self.assertEqual(self.targets(str(self.r.wt))["path"], str(self.r.repo))

    def test_removed_start_maps_to_repo_gone_non_git_shows_as_given(self):   # mutation: drop `or start` -> None
        self.assertEqual(self.targets(str(self.r.repo / "gone"))["path"], str(self.r.repo))
        gone = str(Path(self.home.name) / "gone")
        self.assertEqual(self.targets(gone)["path"], gone)
        self.assertEqual(self.targets("")["path"], "")


class RootOncePerSessionTest(RootedBase):
    """A session's root is computed once per build, not once per pane (a gone start path costs a git run per call)."""
    def gone(self):
        return str(Path(self.home.name) / "gone")

    def test_build_state_calls_root_for_once_per_session(self):   # mutation: setdefault with the eager default -> 3 calls
        S = server.SEP
        rows = "\n".join(S.join(["proj", "1", str(i), "claude", "0", "", "0", f"%{i}", "t", "zsh", "/elsewhere", "1", "1", "", "", self.gone(), str(990 + i)])
                         for i in (1, 2, 3))
        with mock.patch.object(server, "INDEXER", None), mock.patch.object(server, "tmux", return_value=rows), \
             mock.patch.object(server, "pane_text", return_value=[]), mock.patch.object(server, "cached_worktrees", return_value=[]), \
             mock.patch.object(sessions, "root_for", wraps=sessions.root_for) as rf:
            st = server.build_state()["sessions"][0]
        self.assertEqual(rf.call_count, 1)
        self.assertEqual(st["path"], self.gone())

    def test_label_targets_calls_root_for_once_per_session(self):   # mutation: same
        rows = "\n".join(server.SEP.join(["p", "1", "claude", "", "", "", f"%{i}", "/elsewhere", "", self.gone()]) for i in (1, 2, 3))
        with mock.patch.object(sessions, "root_for", wraps=sessions.root_for) as rf:
            st = server.label_targets(run=lambda *a, **k: rows)[0]
        self.assertEqual(rf.call_count, 1)
        self.assertEqual(st["path"], self.gone())


class LeadRootGoneTest(unittest.TestCase):
    """_lead_root: a gone project folder gives the lead view root "" and keeps the entry (not dropped)."""

    def test_gone_folder_keeps_lead_entry_with_empty_root(self):   # mutation: delete the try/except in _lead_root -> entry dropped
        def gone(t, p):
            raise sessions.FolderGone("project folder is gone: /x")
        with mock.patch.object(server, "tmux", lambda *a, **k: "%7\t4242\tclaude\t0\n"), \
                mock.patch.object(server, "capture_panes", lambda ids: {i: ["row"] for i in ids}), \
                mock.patch.object(server, "classify", lambda cmd, rows, bell, mod: ("claude", "idle")), \
                mock.patch.object(server, "mod_states", lambda: {}), \
                mock.patch.object(server.sessions, "session_root", gone):
            info = server.lead_infos(["p"], {"p": "sid-1"}, {"p": 99})
        self.assertIn("p", info)
        self.assertEqual(info["p"]["root"], "")
        self.assertEqual(info["p"]["pane"], "%7")


if __name__ == "__main__":
    unittest.main()
