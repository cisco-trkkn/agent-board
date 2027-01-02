"""A line a Discord click or reaction makes for the lead (final review I3). With the engine desk on there is normally no
lead: such a line is refused with a reply and never held. With the desk off it is queued as before. Scratch TC_STATE; tmux
is a fake."""
import importlib.util
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

os.environ.setdefault("TMUX_DASH_TOKEN", "test-token")
HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
spec = importlib.util.spec_from_file_location("tmux_dash_server_leadline", HERE / "server.py")
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)
import discord_controls as dc  # noqa: E402
import tc_env  # noqa: E402

LINE = '[Discord] ✅ yes to your message "go?"'
CLAUDE, SHELL = "2.1.332", "zsh"


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        env = mock.patch.dict(os.environ, {"TC_STATE": tmp.name, "TC_ENGINE_DIR": tmp.name, "TC_IDEAS_DIR": tmp.name})   # questions.tick reads no real database
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop("TC_DESK", None)
        self.d = tc_env.discord_dir("p")
        self.d.mkdir(parents=True)
        self.channel("123")
        self.command = SHELL   # what pane 0 of window claude runs; None: no such window
        old_tmux, old_comments = server.tmux, server.COMMENTS
        server.tmux, server.COMMENTS = self.tmux, server.artifacts.CommentQueue()
        self.addCleanup(lambda: (setattr(server, "tmux", old_tmux), setattr(server, "COMMENTS", old_comments)))

    def tmux(self, *args, check=False):
        if args[0] == "list-panes":
            self.assertEqual(args[args.index("-t") + 1], "=p:=claude")
            if self.command is None:
                raise RuntimeError("can't find window: claude")
            return f"{self.command}\nzsh\n"   # pane 0 first: the second pane is not the lead's
        return ""

    def channel(self, cid):
        (self.d / "bridge.json").write_text(json.dumps({"channel": cid, "user": "U1"} if cid else {"user": "U1"}))

    def pending(self):
        return [c["text"] for c in server.COMMENTS.pending("p")]

    def replies(self):
        box = self.d / "outbox"
        return [json.loads(f.read_text()) for f in sorted(box.glob("*.json"))] if box.exists() else []


class Add(Base):
    def test_with_no_claude_in_window_claude_the_line_is_refused_with_a_reply(self):
        for command in (SHELL, "node", None):
            with self.subTest(command=command):
                self.command = command
                with self.assertRaises(dc.NoLead):
                    server.discord_line("p", LINE)
                self.assertEqual(self.pending(), [])
        posts = self.replies()
        self.assertEqual(len(posts), 3)
        self.assertEqual((posts[0]["op"], posts[0]["mention_user"]), ("post", False))
        self.assertEqual(posts[0]["text"], f"ℹ️ no lead is running; not passed on: {LINE}")

    def test_with_a_claude_there_the_line_is_queued(self):
        self.command = CLAUDE
        server.discord_line("p", LINE)
        self.assertEqual((self.pending(), self.replies()), ([LINE], []))

    def test_with_the_desk_off_the_line_is_queued_whatever_runs_there(self):
        for setup in (lambda: self.channel(""), lambda: os.environ.__setitem__("TC_DESK", "0")):
            server.COMMENTS = server.artifacts.CommentQueue()
            self.channel("123")
            setup()
            server.discord_line("p", LINE)
            self.assertEqual((self.pending(), self.replies()), ([LINE], []))


class Held(Base):
    """A line queued while a lead ran is dropped, with the reply, once that lead is gone: never held for a later one."""

    def sessions(self, kind):
        return [{"name": "p", "windows": [{"name": "claude", "panes": [{"id": "%1", "kind": kind, "status": "idle"}]}]}]

    def test_a_held_discord_line_is_dropped_when_the_lead_is_gone_and_other_lines_stay(self):
        self.command = CLAUDE
        server.discord_line("p", LINE)
        server.COMMENTS.add_line("p", "[Board] not from Discord")
        for sessions in (self.sessions("shell"), [{"name": "p", "windows": []}]):
            server.deliver_comments(sessions)
            self.assertEqual(self.pending(), ["[Board] not from Discord"])
        self.assertEqual([p["text"] for p in self.replies()], [f"ℹ️ no lead is running; not passed on: {LINE}"])

    def test_a_held_ideas_line_is_told_closed_and_audited_when_the_lead_is_gone(self):
        # mutation: drop held=True in deliver_comments -> no audit row; leave the request open -> expire posts a second message
        self.command = CLAUDE
        self.assertEqual(dc.discord_ideas.request("p", "p", server.discord_line, 100.0), "asked")
        for _ in range(2):
            server.deliver_comments(self.sessions("shell"))
        self.assertEqual([p["text"] for p in self.replies()],
                         ["ℹ️ no lead is running, so /ideas was not sent; start one with `/lead restart`, then run /ideas again"])
        self.assertEqual(dc.discord_ideas.expire(10_000.0), 0)
        rows = [json.loads(x) for x in (self.d / "audit.jsonl").read_text().splitlines()]
        self.assertEqual([(r["target"], r["result"]) for r in rows], [("ideas:p", "no lead running")])

    def test_a_held_line_stays_for_a_lead_that_is_busy_and_with_the_desk_off(self):
        self.command = CLAUDE
        server.discord_line("p", LINE)
        with mock.patch.object(server, "_input_busy", lambda pane: True):
            server.deliver_comments(self.sessions("claude"))
        os.environ["TC_DESK"] = "0"
        server.deliver_comments(self.sessions("shell"))
        self.assertEqual((self.pending(), self.replies()), ([LINE], []))


class Wiring(Base):
    def test_the_controls_step_gets_the_refusing_add_line(self):
        seen = {}
        with mock.patch.object(server.discord_feed, "channel_of", lambda p: "123"), \
             mock.patch.object(server.discord_feed, "tick", lambda *a, **k: None), \
             mock.patch.object(server.planview, "lead_entry", lambda *a, **k: ("", 0, 0)), \
             mock.patch.object(server.planview, "raw_live_list", lambda *a, **k: ("", [])), \
             mock.patch.object(server, "_gates", lambda *a, **k: None), \
             mock.patch.object(server.engine_lines, "tick", lambda *a, **k: None), \
             mock.patch.object(server.discord_dialogs, "scan", lambda *a, **k: None), \
             mock.patch.object(server.discord_controls, "step", lambda *a, **k: seen.__setitem__("controls", k["add_line"])):
            server.feed_tick([{"project": "p", "path": "."}], 100.0, limits={})
        self.assertIs(seen.get("controls"), server.discord_line)


if __name__ == "__main__":
    unittest.main()
