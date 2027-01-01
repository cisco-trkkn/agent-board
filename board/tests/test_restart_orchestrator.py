import importlib.util
import json
import os
import subprocess
import tempfile
import time
import unittest
from unittest import mock
from pathlib import Path

os.environ.setdefault("TMUX_DASH_TOKEN", "test-token")
SERVER = Path(__file__).resolve().parent.parent / "server.py"
spec = importlib.util.spec_from_file_location("tmux_dash_server", SERVER)
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)
SEP = server.SEP
sessions = server.sessions


class Fake:
    """Records tmux calls; answers list-windows / list-panes / has-session."""

    def __init__(self, windows, cmd="2.1.0", rows=(), bell="0", has=True):
        self.windows = windows  # list of (index, name, teammate)
        self.session_path = ""  # answer for #{session_path}
        self.pane_path = ""     # answer for #{pane_current_path}: wherever the lead last cd'd
        self.cmd, self.rows, self.bell, self.has = cmd, list(rows), bell, has
        self.calls = []

    def tmux(self, *args, check=False):
        self.calls.append(args)
        if args[0] == "has-session":
            if not self.has and check:
                raise RuntimeError("can't find session")
            return ""
        if args[0] == "list-windows":
            return "\n".join(f"{i}{SEP}{n}{SEP}{'1' if t else '0'}" for i, n, t in self.windows) + "\n"
        if args[0] == "list-panes":
            return f"%7{SEP}{self.cmd}{SEP}{self.bell}\n"
        if args[0] == "new-window":
            return "%9\n"
        if args[0] == "show-options":
            return "1\n"
        if args[0] == "display":
            return (self.session_path if args[-1] == "#{session_path}" else self.pane_path) + "\n"
        return ""

    def names(self):
        return [c[0] for c in self.calls]

    def find(self, name):
        return [c for c in self.calls if c[0] == name]


class RestartOrchestratorTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        env = mock.patch.dict(os.environ, {"TC_STATE": tmp.name + "/state"})   # _act reads the agent-status files: never the live ones
        env.start()
        self.addCleanup(env.stop)
        self.root = str(Path(tmp.name).resolve() / "root")
        os.makedirs(self.root + "/sub")
        subprocess.run(["git", "-C", self.root, "init", "-q"], check=True, capture_output=True)
        self.elsewhere = str(Path(tmp.name).resolve() / "elsewhere")
        os.makedirs(self.elsewhere)

    def run_act(self, fake, **body):
        fake.session_path = self.root + "/sub"
        fake.pane_path = self.elsewhere
        saved = (server.tmux, server.pane_text)
        server.tmux = fake.tmux
        server.pane_text = lambda target, lines=40: fake.rows
        try:
            return server._act({"action": "restart_orchestrator", "session": "proj", **body})
        finally:
            server.tmux, server.pane_text = saved

    def test_restarts_in_session_root_not_pane_path(self):
        fake = Fake([(1, "claude", False)], cmd="zsh")
        self.run_act(fake)
        self.assertEqual(fake.find("respawn-pane")[0], ("respawn-pane", "-k", "-t", "%7", "-c", self.root, sessions.login_shell(fake.tmux), "-l"))

    def test_close_session_also_kills_bg_by_exact_name(self):
        fake = Fake([(1, "claude", False)])
        saved = server.tmux
        server.tmux = fake.tmux
        try:
            server._act({"action": "close_session", "session": "proj"})
        finally:
            server.tmux = saved
        killed = [c[2] for c in fake.find("kill-session")]
        self.assertIn("=proj", killed)
        self.assertIn("=proj-bg", killed)

    def test_name_re_matches_ideas_rule(self):
        for bad in (".", "..", ".hidden", "a/b", ""):
            self.assertIsNone(server.NAME_RE.fullmatch(bad), bad)
        for good in ("proj", "my-proj_1", "a.b", "_web-1"):
            self.assertIsNotNone(server.NAME_RE.fullmatch(good), good)

    def test_close_session_spares_a_user_session_named_like_bg(self):
        class NoTag(Fake):
            def tmux(self, *args, check=False):
                if args[0] == "show-options":
                    self.calls.append(args)
                    return ""    # no @tc_bg: not one of ours
                return super().tmux(*args, check=check)
        fake = NoTag([(1, "claude", False)])
        saved = server.tmux
        server.tmux = fake.tmux
        try:
            server._act({"action": "close_session", "session": "proj"})
        finally:
            server.tmux = saved
        self.assertNotIn("=proj-bg", [c[2] for c in fake.find("kill-session")])

    def test_gone_folder_refuses_without_respawn(self):   # mutation: catch FolderGone and fall back to $HOME -> respawn-pane called
        fake = Fake([(1, "claude", False)], cmd="zsh")
        fake.session_path = self.elsewhere + "/gone"
        saved = (server.tmux, server.pane_text)
        server.tmux, server.pane_text = fake.tmux, (lambda target, lines=40: fake.rows)
        try:
            with mock.patch.dict(os.environ, {"HOME": self.elsewhere}), self.assertRaises(RuntimeError) as cm:
                server._act({"action": "restart_orchestrator", "session": "proj"})
        finally:
            server.tmux, server.pane_text = saved
        self.assertEqual(str(cm.exception), f"project folder is gone: {self.elsewhere}/gone")
        self.assertEqual(fake.find("respawn-pane"), [])
        self.assertEqual(fake.find("new-window"), [])

    def test_web_session_rejected(self):
        fake = Fake([(1, "claude", False)])
        with self.assertRaises(RuntimeError):
            self.run_act(fake, session="_web-x")
        self.assertEqual(fake.find("respawn-pane"), [])

    def test_missing_session_rejected(self):
        fake = Fake([(1, "claude", False)], has=False)
        with self.assertRaises(RuntimeError):
            self.run_act(fake)
        self.assertEqual(fake.find("respawn-pane"), [])

    def test_busy_without_confirm_refuses(self):
        fake = Fake([(1, "claude", False)], rows=["esc to interrupt"])
        with self.assertRaises(RuntimeError) as cm:
            self.run_act(fake)
        self.assertIn("busy", str(cm.exception))
        self.assertIn("working", str(cm.exception))
        self.assertEqual(fake.find("respawn-pane"), [])
        self.assertEqual(fake.find("send-keys"), [])

    def test_busy_new_spinner_without_confirm_refuses(self):
        fake = Fake([(1, "claude", False)], rows=["· Spelunking… (6m 56s · ↓ 25.0k tokens)", "", "─" * 60, "❯ ", "─" * 60])
        with self.assertRaises(RuntimeError) as cm:
            self.run_act(fake)
        self.assertIn("busy", str(cm.exception))
        self.assertEqual(fake.find("respawn-pane"), [])

    def test_busy_with_confirm_restarts(self):
        fake = Fake([(1, "claude", False)], rows=["esc to interrupt"])
        msg = self.run_act(fake, confirm=True)
        self.assertEqual(len(fake.find("respawn-pane")), 1)
        self.assertIn("restarted", msg)

    def test_idle_respawns_in_root_then_sends_keys(self):
        fake = Fake([(1, "claude", False)], rows=["> "])
        msg = self.run_act(fake)
        self.assertEqual(fake.find("respawn-pane")[0], ("respawn-pane", "-k", "-t", "%7", "-c", self.root, sessions.login_shell(fake.tmux), "-l"))
        sk = fake.find("send-keys")
        self.assertEqual(sk[0], ("send-keys", "-t", "%7", "-l", "--", sessions.launch_line(self.root)))
        self.assertEqual(sk[1], ("send-keys", "-t", "%7", "Enter"))
        self.assertLess(fake.names().index("respawn-pane"), fake.names().index("send-keys"))
        self.assertEqual(msg, "restarted the orchestrator in proj:claude")

    def test_shell_in_claude_window_restarts_without_confirm(self):
        fake = Fake([(1, "claude", False)], cmd="zsh")
        self.run_act(fake)
        self.assertEqual(len(fake.find("respawn-pane")), 1)

    def test_a_busy_status_in_the_default_state_folder_is_not_read(self):   # mutation: no TC_STATE in setUp -> refused as busy
        status = Path(self.elsewhere) / f"tmux-ctl-{os.getuid()}" / "agent-status"   # tc_env.state_dir without TC_STATE
        status.mkdir(parents=True)
        (status / "s.json").write_text(json.dumps({"pane": "%7", "state": "busy", "updatedAt": time.time()}))
        fake = Fake([(1, "claude", False)], rows=["> "])
        with mock.patch.dict(os.environ, {"TMPDIR": self.elsewhere}):
            self.assertEqual(server.mod_states(d=status), {"%7": "working"})   # the file is one the board would read
            self.run_act(fake)
        self.assertEqual(len(fake.find("respawn-pane")), 1)

    def test_no_claude_window_creates_one(self):
        fake = Fake([(2, "shell", False)])
        msg = self.run_act(fake)
        nw = fake.find("new-window")[0]
        self.assertEqual(nw[:2], ("new-window", "-d"))
        self.assertEqual(nw[nw.index("-t") + 1], "=proj:")
        self.assertIn("claude", nw)
        self.assertIn(self.root, nw)
        self.assertEqual([r[3] for r in fake.find("respawn-pane")], ["%9"])
        self.assertIn("-P", nw)
        self.assertEqual(nw[nw.index("-F") + 1], "#{pane_id}")
        self.assertEqual(fake.find("send-keys"), [("send-keys", "-t", "%9", "-l", "--", sessions.launch_line(self.root)),
                                                  ("send-keys", "-t", "%9", "Enter")])
        self.assertEqual(len(fake.find("move-window")), 1)  # index 1 is free
        self.assertEqual(msg, "started an orchestrator in proj:claude")

    def test_no_move_when_index_one_taken(self):
        fake = Fake([(1, "shell", False)])
        self.run_act(fake)
        self.assertEqual(fake.find("move-window"), [])
        self.assertEqual(fake.find("send-keys")[0][2], "%9")

    def test_teammate_count_in_message(self):
        fake = Fake([(1, "claude", False), (2, "✦ a", True), (3, "✦ b", True)])
        msg = self.run_act(fake)
        self.assertIn("2 teammate windows", msg)

    def test_one_teammate_singular(self):
        fake = Fake([(1, "claude", False), (2, "✦ a", True)])
        self.assertIn("1 teammate window ", self.run_act(fake))


if __name__ == "__main__":
    unittest.main()
