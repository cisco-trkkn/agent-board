# tier: fast
"""discord_ideas: /ideas requests and posts in _shared/ideas/, each owned by one project bot. Scratch TC_STATE, HOME and
ideas folder; add_line is a list, ideas._kick is a fake. No ops folder exists here."""
import json
import os
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import discord_ideas as di  # noqa: E402
import tc_env  # noqa: E402

NOW = 1_800_000_000.0


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        ideas_dir = Path(self.tmp.name) / "ideas"
        ideas_dir.mkdir()
        self.ideas_file = ideas_dir / "a.md"
        self.ideas_file.write_text("- [ ] 2026-11-18 10:00 · a one\n")
        for p in (mock.patch.dict(os.environ, {"TC_STATE": self.tmp.name, "HOME": self.tmp.name, "TC_IDEAS_DIR": str(ideas_dir)}),
                  mock.patch.object(di.ideas, "_kick")):
            p.start()
            self.addCleanup(p.stop)
        tc_env.discord_dir("a").mkdir(parents=True)
        self.lines = []
        self.add = lambda s, t: self.lines.append((s, t))

    @property
    def state_dir(self):
        return tc_env.shared_dir() / "ideas"

    def put(self, name, obj):
        self.state_dir.mkdir(parents=True, exist_ok=True)
        (self.state_dir / name).write_text(json.dumps(obj))

    def get(self, name):
        return json.loads((self.state_dir / name).read_text())

    def outbox(self, project="a"):
        box = tc_env.discord_dir(project) / "outbox"
        return [json.loads(f.read_text()) for f in sorted(box.glob("*.json"))] if box.exists() else []

    def asked(self, now=NOW):
        self.assertEqual(di.request("a", "a", self.add, now), "asked")
        return self.lines[-1][1].split()[2].rstrip(":")

    def groups(self, req):
        return {"request": req, "groups": [{"title": "G", "emoji": "🔧", "project": "a", "ideas": [i for i, _, _ in di.open_ideas("a")]}]}

    def no_old_folder(self):
        self.assertFalse((tc_env.agent_base() / "discord" / "_ops").exists())   # old ops folder


class Round(Base):
    def test_a_full_round_without_an_ops_folder(self):
        old = os.umask(0o022)
        try:
            req = self.asked()
        finally:
            os.umask(old)
        self.assertEqual(stat.S_IMODE(tc_env.shared_dir().stat().st_mode), 0o700)
        self.assertEqual(self.get(f"req-{req}.json")["bridge"], "a")
        self.assertEqual(di.post(self.groups(req), NOW + 1)[0], 0)
        self.assertEqual(di.click("U1", f"ab:ideas:park:{req}:0", self.add, NOW + 2), "parked")
        second = self.asked(NOW + 3)
        self.assertEqual(di.expire(NOW + 10_000), 1)
        self.assertEqual([(o["op"], o["key"]) for o in self.outbox()],
                         [("post", f"ideas-{req}-0"), ("edit", f"ideas-{req}-0"), ("post", f"ideas-{second}-timeout")])
        self.no_old_folder()

    def test_a_second_tap_does_nothing(self):
        req = self.asked()
        di.post(self.groups(req), NOW + 1)
        cid = f"ab:ideas:next:{req}:0"
        self.assertEqual(di.click("U1", cid, self.add, NOW + 2), "queued")
        lines, ops = list(self.lines), self.outbox()
        self.assertEqual(di.click("U1", cid, self.add, NOW + 3), "unknown")
        self.assertEqual((self.lines, self.outbox()), (lines, ops))


    def test_the_request_goes_to_the_projects_lead(self):   # mutation: add_line("other", ...) -> the session is not "a"
        req = self.asked()
        self.assertEqual(self.lines, [("a", f"[Discord] /ideas {req}: group the open ideas of a, "
                                            "then run tmux-ctl discord ideas-post with the groups JSON")])

    def test_a_refused_line_closes_the_request(self):   # mutation: ignore the False -> "asked", expire posts
        self.assertEqual(di.request("a", "a", lambda s, t: False, NOW), "no lead running")
        self.assertEqual([self.get(f.name)["state"] for f in self.state_dir.glob("req-*.json")], ["closed"])
        self.assertEqual((di.expire(NOW + 200), self.outbox()), (0, []))

    def test_a_failing_add_line_closes_the_request_and_raises(self):   # mutation: swallow or keep open
        def broken(s, t):
            raise OSError("disk gone")
        with self.assertRaises(OSError):
            di.request("a", "a", broken, NOW)
        self.assertEqual([self.get(f.name)["state"] for f in self.state_dir.glob("req-*.json")], ["closed"])
        self.assertEqual((di.expire(NOW + 200), self.outbox()), (0, []))

    def test_a_request_without_a_project_asks_no_one(self):   # mutation: drop the None check -> add_line is called
        self.assertEqual(di.request(None, "a", self.add, NOW), "no project")
        self.assertEqual((self.lines, list(self.state_dir.glob("req-*.json"))), ([], []))


class Bridge(Base):
    def test_a_bridge_must_name_a_project_with_a_folder(self):
        for bridge in ("_ops", "_shared", "nope", "", None):   # old ops folder
            self.assertEqual(di.request("a", bridge, self.add, NOW), "invalid bridge", bridge)
        self.assertEqual(self.lines, [])
        self.assertEqual(list(self.state_dir.glob("req-*.json")), [])
        self.no_old_folder()

    def test_a_project_is_known_by_its_folder_without_ideas(self):
        tc_env.discord_dir("b").mkdir()
        self.assertEqual(di.request("b", "b", self.add, NOW), "asked")
        self.assertEqual(di.request("gamma", "a", self.add, NOW), "unknown project")

    def test_an_old_request_is_closed_without_a_post(self):
        for rid, extra in (("aaaaaaaa", {"bridge": "_ops"}), ("bbbbbbbb", {})):   # old ops folder
            self.put(f"req-{rid}.json", {"id": rid, "project": "a", "ts": NOW, "state": "open", **extra})
            self.assertEqual(di.post(self.groups(rid), NOW + 1), (1, "unknown request"), rid)
            self.assertEqual(self.get(f"req-{rid}.json")["state"], "closed", rid)
        for rid, extra in (("cccccccc", {"bridge": "_ops"}), ("dddddddd", {})):   # old ops folder
            self.put(f"req-{rid}.json", {"id": rid, "project": "a", "ts": NOW, "state": "open", **extra})
        self.assertEqual(di.expire(NOW + 10_000), 0)
        self.assertEqual([self.get(f"req-{r}.json")["state"] for r in ("cccccccc", "dddddddd")], ["closed", "closed"])
        self.assertEqual(self.outbox(), [])
        self.no_old_folder()

    def test_a_button_of_an_old_post_is_unknown_and_does_nothing(self):
        row = di.open_ideas("a")[0]
        group = {"title": "G", "emoji": "🔧", "project": "a", "ids": [row[0]], "keys": [di._open("a")[0][3]], "texts": [row[2]],
                 "header": "h", "body": "h", "done": None}
        self.put("req-aaaaaaaa.json", {"id": "aaaaaaaa", "project": "a", "bridge": "_ops", "ts": NOW, "state": "answered"})   # old ops folder
        self.put("post-aaaaaaaa.json", {"request": "aaaaaaaa", "bridge": "_ops", "groups": [group]})   # old ops folder
        before = self.ideas_file.read_text()
        for act in ("next", "park", "drop"):
            self.assertEqual(di.click("U1", f"ab:ideas:{act}:aaaaaaaa:0", self.add, NOW + 1), "unknown", act)
        self.assertEqual((self.lines, self.ideas_file.read_text(), self.outbox()), ([], before, []))
        self.no_old_folder()


class Cli(Base):
    def test_the_script_runs_on_its_own(self):
        r = subprocess.run([sys.executable, str(HERE / "discord_ideas.py"), "list", "a"], capture_output=True, text=True, timeout=30)
        self.assertEqual((r.returncode, r.stdout.split("\t")[1:], r.stderr), (0, ["a", "a one\n"], ""))


if __name__ == "__main__":
    unittest.main()
