"""server wiring of the stall watch (spec docs/superpowers/specs/2026-11-26-stall-watch-design.md): build_state's pane
spinner sample and pane pid, the Escape sender, the branch heads handed to overview.build. TC_STATE is a temp dir; no key
reaches a real pane (tmux is mocked)."""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

os.environ.setdefault("TMUX_DASH_TOKEN", "test-token")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server  # noqa: E402

SEP = server.SEP
RULE = "─" * 40
LIMITED = ["  ⎿  You've hit your weekly limit · resets Nov 28 at 1pm", "     (America/New_York)",
           "     /upgrade or /usage-credits to finish what you’re working on.", "", RULE, "❯ ", RULE]
FLAT = ["⏺ Reading the diff", "", "✽ Nesting… (16h 21m · ↓ 21.0k tokens · thinking)", "", RULE, "❯ ", RULE]


def row(sess, wname, cmd, pane, pane_pid="999"):
    f = [sess, "1", "1", wname, "0", "0", "0", pane, "", cmd, "/r", "1", "1", "1", "0", "/r", pane_pid]
    assert len(f) == 17   # build_state's fmt has 17 fields
    return SEP.join(f)


class PaneSampleTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.mkdtemp(); self.addCleanup(shutil.rmtree, tmp)
        self.layout, self.rows = [], {}
        for p in (mock.patch.dict(os.environ, {"TC_STATE": tmp}),
                  mock.patch.object(server, "tmux", side_effect=lambda *a, **k: "\n".join(self.layout)),
                  mock.patch.object(server, "capture_panes", side_effect=lambda ids: {i: self.rows.get(i, []) for i in ids}),
                  mock.patch.object(server, "cached_worktrees", return_value=None),
                  mock.patch.object(server.sessions, "root_for", side_effect=lambda p: p)):
            p.start(); self.addCleanup(p.stop)
        server._last["panes"] = []

    def panes(self):
        return {p["id"]: p for s in server.build_state()["sessions"] for w in s["windows"] for p in w["panes"]}

    def test_a_claude_pane_carries_its_spinner_sample_and_pid(self):
        self.layout = [row("proj", "✦ rev", "2.1.332", "%9", "500"), row("proj", "shell", "zsh", "%3", "501")]
        self.rows = {"%9": FLAT, "%3": FLAT}
        got = self.panes()
        # mutation: leave "spinner" out of the pane dict -> overview.agents reads not live, the watch never fires; this fails
        self.assertEqual((got["%9"]["spinner"], got["%9"]["pid"]), ([True, "21.0k"], 500))
        self.assertEqual(got["%3"]["spinner"], [False, None])   # not a claude pane: never sampled

    def test_a_claude_pane_carries_its_usage_limit(self):
        self.layout = [row("proj", "claude", "2.1.332", "%1", "400")]
        self.rows = {"%1": LIMITED}
        # mutation: leave "limit" out of the pane dict -> None, this fails
        self.assertEqual(self.panes()["%1"]["limit"], "Nov 28 at 1pm (America/New_York)")

    def test_a_pane_without_a_pid(self):
        self.layout = [row("proj", "✦ rev", "2.1.332", "%9", "")]
        self.assertIsNone(self.panes()["%9"]["pid"])


ASK = mock.call("display-message", "-p", "-t", "%9", "#{pane_in_mode}", check=True)
ESC = mock.call("send-keys", "-t", "%9", "Escape", check=True)


class SendKeyTest(unittest.TestCase):
    def calls(self, in_mode):
        with mock.patch.object(server, "tmux", side_effect=lambda *a, **k: in_mode + "\n" if a[0] == "display-message" else "") as t:
            server.WATCH.keys("%9", "Escape")
        return t.call_args_list

    def test_the_watch_escape_goes_through_send_key(self):
        # mutation: build WATCH without keys= -> the default sender raises "no key sender", this fails
        self.assertEqual(self.calls("0"), [ASK, ESC])

    def test_a_pane_in_a_tmux_mode_leaves_it_first(self):
        for n in ("1", "2"):   # #{pane_in_mode} counts stacked modes
            with self.subTest(in_mode=n):
                # mutation: compare with "1" only -> two stacked modes keep the key, this fails
                self.assertEqual(self.calls(n), [ASK, mock.call("copy-mode", "-q", "-t", "%9", check=True), ESC])


class BranchHeadsTest(unittest.TestCase):
    def test_real_git_heads_and_a_failing_repo(self):
        tmp = tempfile.mkdtemp(); self.addCleanup(shutil.rmtree, tmp)
        env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
        for argv in (["init", "-q", "-b", "main"], ["commit", "-q", "--allow-empty", "-m", "x"]):
            subprocess.run(["git", "-C", tmp, *argv], check=True, env=env, capture_output=True)
        out = server.branch_heads(tmp)
        self.assertRegex(out, r"^[0-9a-f]{40} refs/heads/main\n$")
        with self.assertRaises(RuntimeError):
            server.branch_heads(os.path.join(tmp, "absent"))

    def test_build_overview_passes_branch_heads(self):
        tmp = tempfile.mkdtemp(); self.addCleanup(shutil.rmtree, tmp)
        with mock.patch.dict(os.environ, {"TC_STATE": tmp}), \
             mock.patch.object(server.usage, "ALERTS_PATH", Path(tmp) / "none.json"), \
             mock.patch.object(server, "window_activity", return_value={}), \
             mock.patch.object(server, "read_limits", return_value={}), \
             mock.patch.object(server.overview, "build", return_value={"generated": 0, "projects": []}) as b, \
             mock.patch.object(server, "state", return_value={"sessions": []}):
            server.build_overview(1.0)
        # mutation: drop heads= from build_overview -> the standstill never sees a branch move; this fails
        self.assertIs(b.call_args.kwargs["heads"], server.branch_heads)


if __name__ == "__main__":
    unittest.main()
