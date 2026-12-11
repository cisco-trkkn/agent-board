"""scout_list: /sources in Discord, the board side (spec docs/superpowers/specs/2026-12-04-discord-noise-and-scout-sources-design.md,
goal 2). Pages of PAGE rows with a Remove button each and Prev / Next; Remove calls remove_source and edits the row to
`removed`; events of a user outside allowFrom do nothing. Temp TC_STATE and TC_SCOUT_DIR; no network."""
import contextlib
import io
import json
import os
import shlex
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import discord_controls as dc  # noqa: E402
import scout_list  # noqa: E402
import scout_sources as ss  # noqa: E402
import tc_env  # noqa: E402

P = "agent-board"


def src(i):
    return {"name": f"src-{i}", "kind": "rss", "url": f"https://e{i}.example/feed", "why": "", "added": "2026-11-0%dT10:00:00Z" % (i % 9 + 1),
            "builtin": False}


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        p = mock.patch.dict(os.environ, {"TC_STATE": self.tmp.name + "/state", "TC_SCOUT_DIR": self.tmp.name + "/scout"})
        p.start()
        self.addCleanup(p.stop)
        self.d = tc_env.discord_dir(P)
        self.d.mkdir(parents=True)
        (self.d / "access.json").write_text(json.dumps({"allowFrom": ["U1"]}))
        self.lines = []

    def sources(self, n):
        ss.save({"sources": [src(i) for i in range(1, n + 1)], "health": {"src-2": {"failures": 1}}})

    def names(self):
        return [s["name"] for s in ss.load(create=False)["sources"]]

    def ops(self):
        return [json.loads(f.read_text()) for f in sorted((self.d / "outbox").glob("*.json"))] if (self.d / "outbox").exists() else []

    def audit(self):
        p = self.d / "audit.jsonl"
        return [(a["user"], a["action"], a["target"], a["result"]) for a in map(json.loads, p.read_text().splitlines())] if p.exists() else []

    def put(self, n, ev):
        (self.d / "events").mkdir(exist_ok=True)
        (self.d / "events" / f"{n}-a.json").write_text(json.dumps(dict(ev, ts=int(time.time() * 1000))))
        dc.step(P, {"needs_you": []}, 100.0 + n, lambda argv: "", lambda s, t: self.lines.append((s, t)))

    def ids(self, rows):
        return [[b["custom_id"] for b in r] for r in rows]


class RenderTest(Base):
    def test_one_page_one_row_per_source_with_remove_buttons(self):
        text, rows = scout_list.render([src(1), src(2)], 0)
        self.assertEqual(text, "```\n1. src-1 · rss · https://e1.example/feed · 2026-11-02\n"
                               "2. src-2 · rss · https://e2.example/feed · 2026-11-03\n```\npage 1/1 · 2 sources")
        self.assertEqual(self.ids(rows), [["ab:scout:src-rm:0:src-1", "ab:scout:src-rm:0:src-2"]])
        self.assertEqual([b["label"] for b in rows[0]], ["Remove src-1", "Remove src-2"])

    def test_twelve_sources_page_in_fives_with_prev_and_next(self):
        # mutation: PAGE = 25 -> one page of 12 rows, over Discord's 5 buttons a row, this fails
        many = [src(i) for i in range(1, 13)]
        text, rows = scout_list.render(many, 0)
        self.assertEqual(self.ids(rows), [[f"ab:scout:src-rm:0:src-{i}" for i in range(1, 6)], ["ab:scout:src-pg:1"]])
        self.assertTrue(text.endswith("page 1/3 · 12 sources"))
        text, rows = scout_list.render(many, 1)
        self.assertEqual(self.ids(rows)[1], ["ab:scout:src-pg:0", "ab:scout:src-pg:2"])
        self.assertIn("6. src-6 ·", text)
        text, rows = scout_list.render(many, 2)
        self.assertEqual(self.ids(rows), [["ab:scout:src-rm:2:src-11", "ab:scout:src-rm:2:src-12"], ["ab:scout:src-pg:1"]])
        self.assertEqual(scout_list.render(many, 9), scout_list.render(many, 2))   # a page past the end shows the last

    def test_every_page_fits_discord(self):
        many = [dict(src(i), name=("n" * 36) + f"{i:03d}", url="https://e.example/" + "x" * 480) for i in range(40)]
        for page in range(8):
            text, rows = scout_list.render(many, page)
            self.assertLessEqual(len(text), 2000)
            self.assertLessEqual(len(rows), 5)
            self.assertTrue(all(len(r) <= 5 and all(len(b["custom_id"]) <= 100 and len(b["label"]) <= 80 for b in r) for r in rows))

    def test_removed_row_stays_in_place_without_a_button(self):
        text, rows = scout_list.render([src(1), src(3)], 0, removed=(1, src(2)))
        self.assertIn("2. src-2 · removed · re-add: tmux-ctl scout source add src-2 --kind rss --url https://e2.example/feed", text)
        self.assertEqual(self.ids(rows), [["ab:scout:src-rm:0:src-1", "ab:scout:src-rm:0:src-3"]])
        self.assertTrue(text.endswith("page 1/1 · 2 sources"))

    def test_empty_list(self):
        self.assertEqual(scout_list.render([], 0), ("```\nno sources followed\n```\nadd one with /source <url>", []))


class RemoveSourceTest(Base):
    def test_returns_index_and_row_and_drops_health(self):
        self.sources(3)
        self.assertEqual(ss.remove_source("src-2"), (1, src(2)))
        self.assertEqual(self.names(), ["src-1", "src-3"])
        self.assertEqual(ss.load(create=False)["health"], {})

    def test_busy_with_a_wait(self):
        self.sources(1)
        import fcntl
        (Path(self.tmp.name) / "scout").mkdir(exist_ok=True)
        with open(Path(self.tmp.name) / "scout" / "sources.lock", "a") as f:
            fcntl.flock(f, fcntl.LOCK_EX)
            with self.assertRaises(ss.Busy):
                ss.remove_source("src-1", wait=0.1)
        self.assertEqual(self.names(), ["src-1"])


class ReAddTest(Base):
    def test_the_shown_command_restores_every_kind(self):
        # mutation: show `/source <url>`, drop --prefix, or refuse the plugin path in _check_url -> a kind is not restored, this fails
        rows = ss._defaults()["sources"] + [
            {"name": "scout", "kind": "discord_channel", "url": "123456789012345678"},
            {"name": "gh", "kind": "github_releases", "url": "https://api.github.com/repos/o/r/releases"},
            {"name": "long", "kind": "rss", "url": "https://e.example/feed?a=1&b=" + "x" * 300}]
        self.assertEqual({r["kind"] for r in rows}, set(ss.scout_fetch.KINDS))
        for row in rows:
            with self.subTest(name=row["name"]):
                ss.save({"sources": [row], "health": {}})
                text, _ = scout_list.render([], 0, removed=ss.remove_source(row["name"]))
                [line] = [x for x in text.splitlines() if "re-add: " in x]
                argv = shlex.split(line.split("re-add: ", 1)[1])
                self.assertEqual(argv[:3], ["tmux-ctl", "scout", "source"])
                with mock.patch.object(ss, "_resolve", return_value=["93.184.216.34"]), contextlib.redirect_stdout(io.StringIO()):
                    self.assertEqual(ss.main(argv[2:]), 0)
                [got] = ss.load(create=False)["sources"]
                keys = ("name", "kind", "url", "prefix")
                self.assertEqual([got.get(k) for k in keys], [row.get(k) for k in keys])


class ControlsTest(Base):
    LIST = {"type": "sources", "iid": "I1", "message_id": "777", "channel_id": "555"}

    def test_sources_event_answers_with_page_one(self):
        self.sources(7)
        self.put(1, dict(self.LIST, user="U1"))
        [op] = self.ops()
        self.assertEqual((op["op"], op["iid"]), ("ireply", "I1"))
        self.assertTrue(op["content"].startswith("```\n1. src-1 · rss · https://e1.example/feed"))
        self.assertEqual(self.ids(op["components"]), [[f"ab:scout:src-rm:0:src-{i}" for i in range(1, 6)], ["ab:scout:src-pg:1"]])
        self.assertEqual(self.audit(), [("U1", "scout-sources", "list", "listed")])

    def test_next_page_click_edits_the_reply(self):
        self.sources(7)
        self.put(1, {"type": "click", "custom_id": "ab:scout:src-pg:1", "user": "U1", "message_id": "777", "channel_id": "555"})
        [op] = self.ops()
        self.assertEqual((op["op"], op["key"]), ("edit", "scout-src:777"))
        self.assertIn("6. src-6 ·", op["text"])
        self.assertEqual(self.ids(op["rows"]), [["ab:scout:src-rm:1:src-6", "ab:scout:src-rm:1:src-7"], ["ab:scout:src-pg:0"]])
        self.assertEqual(self.audit(), [("U1", "scout-sources", "page 2", "page")])

    def test_remove_by_an_allowlisted_user(self):
        # mutation: route ab:scout:src-* clicks to scout_post.click (drop the is_list_click guard in _scout) -> nothing removed, this fails
        self.sources(3)
        self.put(1, {"type": "click", "custom_id": "ab:scout:src-rm:0:src-2", "user": "U1", "message_id": "777", "channel_id": "555"})
        self.assertEqual(self.names(), ["src-1", "src-3"])
        [op] = self.ops()
        self.assertIn("2. src-2 · removed · re-add: tmux-ctl scout source add src-2 --kind rss --url https://e2.example/feed", op["text"])
        self.assertEqual(self.ids(op["rows"]), [["ab:scout:src-rm:0:src-1", "ab:scout:src-rm:0:src-3"]])
        self.assertEqual(self.audit(), [("U1", "scout-sources", "src-2", "removed")])
        self.put(2, {"type": "click", "custom_id": "ab:scout:src-rm:0:src-2", "user": "U1", "message_id": "777", "channel_id": "555"})
        self.assertEqual(self.audit()[-1], ("U1", "scout-sources", "src-2", "gone"))

    def test_a_stranger_removes_nothing_and_lists_nothing(self):
        # mutation: drop the allowFrom check on the click branch -> src-2 is removed, this fails
        self.sources(3)
        self.put(1, {"type": "click", "custom_id": "ab:scout:src-rm:0:src-2", "user": "X", "message_id": "777", "channel_id": "555"})
        self.put(2, dict(self.LIST, user="X"))
        self.assertEqual(self.names(), ["src-1", "src-2", "src-3"])
        self.assertEqual(self.ops(), [])
        self.assertEqual(self.audit(), [("X", "scout-sources", "ab:scout:src-rm:0:src-2", "rejected"), ("X", "scout-sources", "list", "rejected")])

    def test_busy_lock_keeps_the_click_for_the_next_tick(self):
        self.sources(3)
        with mock.patch.object(ss, "remove_source", side_effect=ss.Busy()):
            self.put(1, {"type": "click", "custom_id": "ab:scout:src-rm:0:src-2", "user": "U1", "message_id": "777", "channel_id": "555"})
        self.assertEqual(len(list((self.d / "events").glob("*.json"))), 1)
        self.assertEqual(self.audit(), [])

    def test_another_projects_bot_ignores_them(self):
        d = tc_env.discord_dir("p")
        (d / "events").mkdir(parents=True)
        (d / "access.json").write_text(json.dumps({"allowFrom": ["U1"]}))
        self.sources(3)
        (d / "events" / "1-a.json").write_text(json.dumps(dict(self.LIST, user="U1", ts=1)))
        dc.step("p", {"needs_you": []}, 100.0, lambda argv: "", lambda s, t: None)
        self.assertEqual(self.ops(), [])


if __name__ == "__main__":
    unittest.main()
