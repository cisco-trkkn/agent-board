"""The session helpers in board/sessions.py. Copied from test_relay.py, which keeps its own copies until relay.py is deleted."""
import os
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import sessions  # noqa: E402

SEP = sessions.SEP


class FakeTmux:
    root = str(Path(tempfile.gettempdir()).resolve())  # an existing non-git dir

    def __init__(self):
        self.calls = []

    def __call__(self, *a, check=False):
        self.calls.append(a)
        if a[0] == "list-windows":
            return f"shell{SEP}2\nclaude{SEP}1\n"
        if a[0] == "list-panes":
            return "%5\n"
        if a[0] == "display":
            return self.root + "\n"
        if a[0] == "capture-pane":
            return "% claude-orchestrator 'Read /d.md'\nThe current directory no longer exists (it was deleted or moved).\n\n"
        return ""

    def names(self):
        return [c[0] for c in self.calls]


class RootTmux:
    """tmux stub for session_root: pane_current_path per pane id, session_path per session."""

    def __init__(self, panes, session_path="", active_path=""):
        self.panes, self.session_path, self.active_path = panes, session_path, active_path

    def __call__(self, *a, check=False):
        if a[0] == "list-windows":
            return f"shell{SEP}2\nclaude{SEP}1\n"
        if a[0] == "list-panes":
            return "%5\n"
        if a[0] == "display":
            target, fmt = a[-2], a[-1]
            if fmt == "#{session_path}":
                return self.session_path + "\n"
            if fmt == "#{pane_current_path}":
                return (self.panes[target] if target in self.panes else self.active_path) + "\n"
        return ""


def git(cwd, *args):
    subprocess.run(["git", "-C", str(cwd), "-c", "user.name=t", "-c", "user.email=t@t", *args],
                   check=True, capture_output=True)


class SessionRootTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name).resolve()
        self.repo = self.tmp / "repo"
        self.repo.mkdir()
        git(self.repo, "init", "-q")
        git(self.repo, "commit", "-q", "--allow-empty", "-m", "i")
        self.wt = self.repo / ".claude" / "worktrees" / "w1"
        git(self.repo, "worktree", "add", "-q", str(self.wt), "-b", "w1")
        self.plain = self.tmp / "plain"
        self.plain.mkdir()

    def root(self, tmux, **kw):
        return sessions.session_root(tmux, "proj", **kw)

    def test_session_path_wins_over_pane_path(self):
        # the lead cd'd into a repo; the project is rooted at the session's start dir
        tmux = RootTmux({"%5": str(self.repo)}, session_path=str(self.plain))
        self.assertEqual(self.root(tmux), str(self.plain))

    def test_pane_path_ignored_for_active_window_too(self):
        tmux = RootTmux({"%5": str(self.wt)}, session_path=str(self.plain), active_path=str(self.repo))
        self.assertEqual(self.root(tmux), str(self.plain))

    def test_session_path_in_live_worktree_resolves_to_main_checkout(self):
        self.assertEqual(self.root(RootTmux({}, session_path=str(self.wt))), str(self.repo))

    def test_deleted_worktree_session_path_maps_to_main_checkout(self):
        git(self.repo, "worktree", "remove", "--force", str(self.wt))
        with mock.patch.dict(os.environ, {"HOME": str(self.plain)}):
            self.assertEqual(self.root(RootTmux({"%5": str(self.plain)}, session_path=str(self.wt))), str(self.repo))

    def test_gone_non_git_session_path_raises_folder_gone(self):   # mutation: return $HOME instead -> no raise
        gone = str(self.plain / "gone")
        with mock.patch.dict(os.environ, {"HOME": str(self.plain)}), self.assertRaises(sessions.FolderGone) as cm:
            self.root(RootTmux({"%5": str(self.repo)}, session_path=gone))
        self.assertEqual(str(cm.exception), f"project folder is gone: {gone}")

    def test_session_subdir_resolves_to_main_checkout(self):
        self.assertEqual(self.root(RootTmux({}, session_path=str(self.repo / ".claude"))), str(self.repo))

    def test_session_path_that_is_a_git_repo_is_returned_unchanged(self):
        # a project rooted at $HOME which is itself a repo
        self.assertEqual(self.root(RootTmux({"%5": str(self.plain)}, session_path=str(self.repo))), str(self.repo))

    def test_non_git_session_path_is_returned_as_is(self):
        self.assertEqual(self.root(RootTmux({}, session_path=str(self.plain))), str(self.plain))

    def test_empty_session_path_raises_folder_gone(self):
        with mock.patch.dict(os.environ, {"HOME": str(self.plain)}), self.assertRaises(sessions.FolderGone) as cm:
            self.root(RootTmux({"%5": "/gone"}, session_path=""))
        self.assertEqual(str(cm.exception), "project folder is gone: ")


TMUX_BIN = os.path.expanduser("~/.local/bin/tmux") if os.access(os.path.expanduser("~/.local/bin/tmux"), os.X_OK) else shutil.which("tmux")


@unittest.skipUnless(TMUX_BIN, "no tmux")
class RealTmuxSessionRootTest(unittest.TestCase):
    """session_root against a real scratch tmux server: the lead's pane moves, the session path stays."""

    def test_pane_cd_does_not_move_the_root(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        a, b = Path(tmp.name).resolve() / "A", Path(tmp.name).resolve() / "B"
        a.mkdir()
        b.mkdir()
        sock = f"sessions-root-{os.getpid()}"

        def tmux(*args, check=False):
            r = subprocess.run([TMUX_BIN, "-L", sock, "-f", "/dev/null", *args], capture_output=True, text=True)
            if check and r.returncode:
                raise RuntimeError(r.stderr)
            return r.stdout

        self.addCleanup(lambda: tmux("kill-server"))
        # the pane process cd's like a lead does, then stays alive
        tmux("new-session", "-d", "-s", "proj", "-n", "claude", "-c", str(a), f"cd {b} && exec sleep 60", check=True)
        pane = tmux("list-panes", "-t", "=proj:claude", "-F", "#{pane_id}").split()[0]
        for _ in range(50):
            if tmux("display", "-p", "-t", pane, "#{pane_current_path}").strip() == str(b):
                break
            time.sleep(0.1)
        self.assertEqual(tmux("display", "-p", "-t", pane, "#{pane_current_path}").strip(), str(b))  # really diverged
        self.assertEqual(sessions.session_root(tmux, "proj"), str(a))


class RespawnCommandTest(unittest.TestCase):
    """respawn-pane without a command re-runs the pane's old start command: pass a login shell explicitly."""

    class Rec:
        def __init__(self, default_shell=""):
            self.calls, self.default_shell = [], default_shell

        def __call__(self, *a, check=False):
            self.calls.append(a)
            return self.default_shell + "\n" if a[:3] == ("show-options", "-gv", "default-shell") else ""

    def respawn_call(self, rec):
        return [c for c in rec.calls if c[0] == "respawn-pane"][0]

    def test_respawn_pane_ends_with_the_tmux_default_shell_as_login_shell(self):
        rec = self.Rec("/bin/zsh")
        sessions.respawn(rec, "%1", "/r", "p")
        self.assertEqual(self.respawn_call(rec), ("respawn-pane", "-k", "-t", "%1", "-c", "/r", "/bin/zsh", "-l"))

    def test_falls_back_to_SHELL_then_bin_sh(self):
        with mock.patch.dict(os.environ, {"SHELL": "/opt/x/fish"}):
            rec = self.Rec("")
            sessions.respawn(rec, "%1", "/r")
            self.assertEqual(self.respawn_call(rec)[-2:], ("/opt/x/fish", "-l"))
        with mock.patch.dict(os.environ, {}, clear=True):
            rec = self.Rec("")
            sessions.respawn(rec, "%1", "/r")
            self.assertEqual(self.respawn_call(rec)[-2:], ("/bin/sh", "-l"))

    def test_send_keys_still_follow_respawn(self):
        rec = self.Rec("/bin/zsh")
        sessions.respawn(rec, "%1", "/r", "p")
        names = [c[0] for c in rec.calls if c[0] in ("respawn-pane", "send-keys")]
        self.assertEqual(names, ["respawn-pane", "send-keys", "send-keys"])
        self.assertEqual(rec.calls[-1], ("send-keys", "-t", "%1", "Enter"))


class LeadTmux:
    """tmux stub for lead_pane / restart_lead: sessions as (name, group, bg) and windows as {session: [(name, id, pane)]}."""

    def __init__(self, sessions, windows, root="/tmp", status="claude"):
        self.sessions, self.windows, self.root, self.calls = sessions, windows, root, []

    def __call__(self, *a, check=False):
        self.calls.append(a)
        if a[0] == "list-sessions":
            return "".join(f"{n}{SEP}{g}{SEP}{b}\n" for n, g, b in self.sessions)
        if a[0] == "list-windows":
            sess = a[a.index("-t") + 1].lstrip("=").rstrip(":")
            if sess not in self.windows:
                raise RuntimeError(f"can't find session: {sess}")
            return "".join(f"{n}{SEP}{i}{SEP}{p}\n" for n, i, p in self.windows[sess])
        if a[0] == "display":
            return self.root + "\n" if a[-1] == "#{session_path}" else "/bin/zsh\n"
        return ""

    def names(self):
        return [c[0] for c in self.calls]


class LeadPaneTest(unittest.TestCase):
    def tmux(self, sessions, windows):
        return LeadTmux(sessions, windows)

    def test_claude_window_wins_over_claude_next(self):
        t = self.tmux([("proj", "", "")], {"proj": [("claude-next", "@2", "%9"), ("claude", "@1", "%5")]})
        self.assertEqual(sessions.lead_pane(t, "proj"), ("proj", "%5", "claude"))

    def test_claude_next_when_no_claude(self):
        t = self.tmux([("proj", "", "")], {"proj": [("shell", "@1", "%3"), ("claude-next", "@2", "%9")]})
        self.assertEqual(sessions.lead_pane(t, "proj"), ("proj", "%9", "claude-next"))

    def test_none_when_neither(self):
        t = self.tmux([("proj", "", "")], {"proj": [("shell", "@1", "%3")]})
        self.assertIsNone(sessions.lead_pane(t, "proj"))

    def test_unknown_project_is_none(self):
        self.assertIsNone(sessions.lead_pane(self.tmux([("other", "", "")], {}), "proj"))

    def test_bg_session_is_never_the_project_session(self):
        t = self.tmux([("proj-bg", "", "1"), ("proj", "", "")], {"proj-bg": [("claude", "@7", "%70")], "proj": [("claude", "@1", "%5")]})
        self.assertEqual(sessions.lead_pane(t, "proj"), ("proj", "%5", "claude"))

    def test_a_bg_flagged_session_is_never_the_lead_even_under_the_project_name(self):
        t = self.tmux([("proj", "", "1")], {"proj": [("claude", "@1", "%5")]})
        self.assertIsNone(sessions.lead_pane(t, "proj"))

    def test_group_name_resolves_to_a_real_member_session(self):
        # a grouped session: the project key is the group; list-windows -t =<group> would fail, a member name works
        t = self.tmux([("proj-web1", "proj", ""), ("proj-bg", "", "1")], {"proj-web1": [("claude", "@1", "%5")]})
        self.assertEqual(sessions.lead_pane(t, "proj"), ("proj-web1", "%5", "claude"))
        self.assertTrue(all("=proj-web1" in c or c[0] == "list-sessions" for c in t.calls))


class NewestHandoffTest(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.d, True)
        (self.d / "drafts").mkdir()

    def doc(self, rel, project, age):
        p = self.d / rel
        p.write_text(f"Project: {project}\n\n# h\n")
        t = time.time() - age
        os.utime(p, (t, t))
        return str(p)

    def test_newest_of_this_project_ignores_another_projects_newer_doc(self):
        old = self.doc("a.md", "/r/one", 500)
        new = self.doc("b.md", "/r/one", 100)
        self.doc("c.md", "/r/two", 1)
        self.assertEqual(sessions.newest_handoff("/r/one", str(self.d)), new)
        self.assertNotEqual(sessions.newest_handoff("/r/one", str(self.d)), old)

    def test_drafts_are_not_handoffs(self):
        self.doc("drafts/x.md", "/r/one", 1)
        self.assertIsNone(sessions.newest_handoff("/r/one", str(self.d)))

    def test_project_line_must_match_exactly(self):
        self.doc("a.md", "/r/one-more", 10)
        self.doc("b.md", "/r/one ", 10)
        self.assertIsNone(sessions.newest_handoff("/r/one", str(self.d)))

    def test_missing_dir_is_none(self):
        self.assertIsNone(sessions.newest_handoff("/r/one", str(self.d / "nope")))


class LaunchLineTest(unittest.TestCase):
    def test_launch_line_cds_to_root_first(self):
        self.assertEqual(sessions.launch_line("/a b", "go"), "cd -- '/a b' && " + shlex.quote(sessions.orchestrator()) + " go")

