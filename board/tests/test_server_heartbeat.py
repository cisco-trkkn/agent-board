"""The board writes the bridge's watch/heartbeat and shows the watchdog's age; panes.py owns the run caps. Every test runs on a TC_STATE temp dir."""
import importlib.util
import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stderr
from pathlib import Path
from unittest import mock

os.environ.setdefault("TMUX_DASH_TOKEN", "test-token")
HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
spec = importlib.util.spec_from_file_location("tmux_dash_server_heartbeat", HERE / "server.py")
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)
import panes  # noqa: E402
import tc_env  # noqa: E402

NOW = 1765411200   # 2025-12-11T00:00:00Z


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.state = Path(tmp.name)
        p = mock.patch.dict(os.environ, {"TC_STATE": tmp.name})
        p.start()
        self.addCleanup(p.stop)

    def feed(self, project, *lines):
        f = tc_env.feed_path(project)
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text("".join((x if isinstance(x, str) else json.dumps(x)) + "\n" for x in lines))

    def heartbeat(self):
        return json.loads((self.state / "watch" / "heartbeat").read_text())


class NotifierStoreTest(Base):
    # mutation: give the module-level Notifier the store -> a test that imports the server writes the real state dir
    def test_an_imported_server_has_no_store(self):
        self.assertIsNone(server.NOTIFIER.store)


class WatchdogAgeTest(Base):
    def test_beat_age_from_feed(self):
        self.feed("p", {"ts": NOW - 100, "kind": "step_done"}, {"ts": NOW - 40.5, "kind": "watchdog_beat"},
                  {"ts": NOW - 5, "kind": "step_done"})
        self.assertEqual(server.watchdog_age("p", NOW), 40)

    def test_no_beat_is_none(self):
        self.assertIsNone(server.watchdog_age("nofile", NOW))
        self.feed("p2", {"ts": NOW - 100, "kind": "step_done"}, "not json watchdog_beat", "[1]",
                  {"kind": "watchdog_beat"})
        self.assertIsNone(server.watchdog_age("p2", NOW))

    def test_reads_only_the_tail(self):
        filler = {"ts": NOW, "kind": "step_done", "text": "x" * 1000}
        self.feed("old", {"ts": NOW - 40, "kind": "watchdog_beat"}, *[filler] * 300)
        self.assertIsNone(server.watchdog_age("old", NOW))
        self.feed("new", *[filler] * 300, {"ts": NOW - 40, "kind": "watchdog_beat"})
        self.assertEqual(server.watchdog_age("new", NOW), 40)

    def test_overview_projects_carry_the_age(self):
        self.feed("p", {"ts": NOW - 40, "kind": "watchdog_beat"})
        ov = {"projects": [{"project": "p"}, {"project": "q"}]}
        out = server.with_watchdog_age(ov, NOW)
        self.assertEqual([x["watchdog_age_s"] for x in out["projects"]], [40, None])
        self.assertNotIn("watchdog_age_s", ov["projects"][0])


class HeartbeatTest(Base):
    def test_heartbeat_written_for_the_bridge(self):
        server.write_heartbeat({"projects": [{"project": "b", "queue": True}, {"project": "a", "queue": {"x": 1}},
                                             {"project": "c"}]}, NOW)
        self.assertEqual(self.heartbeat(), {"at": "2025-12-11T00:00:00Z", "queue": ["a", "b"]})
        self.assertEqual(os.listdir(self.state / "watch"), ["heartbeat"])

    def test_write_error_is_one_stderr_line(self):
        (self.state / "watch").write_text("a file where the dir goes")
        err = io.StringIO()
        with redirect_stderr(err):
            server.write_heartbeat({"projects": []}, NOW)
        self.assertEqual(len(err.getvalue().splitlines()), 1)

    def test_overview_payload_writes_heartbeat_and_age(self):
        self.feed("p", {"ts": NOW - 40, "kind": "watchdog_beat"})
        ov = {"projects": [{"project": "p", "queue": True}], "generated": NOW}
        quiet = ("observe_overview", "ensure_discord_bridges", "feed_tick",
                 "read_limits")
        patches = [mock.patch.object(server, n, return_value=None) for n in quiet]
        patches += [mock.patch.object(server, "build_overview", return_value=ov),
                    mock.patch.object(server, "INDEXER", None),
                    mock.patch.object(server.time, "time", return_value=NOW),
                    mock.patch.dict(server._overview_cache, {"at": 0.0, "value": None})]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        value = server.overview_payload()
        self.assertEqual(value["projects"][0]["watchdog_age_s"], 40)
        self.assertEqual(self.heartbeat(), {"at": "2025-12-11T00:00:00Z", "queue": ["p"]})


class CapsTest(Base):
    def test_snapshot_caps_without_watch(self):
        caps = self.state / "caps.json"
        caps.write_text(json.dumps({"caps": [{"match": "sleep 100000", "cap_s": 5}]}))
        with mock.patch.dict(os.environ, {"TC_RUN_CAPS": str(caps)}), mock.patch.dict(sys.modules):
            sys.modules.pop("watch", None)
            self.assertEqual(panes.load_caps()["caps"], [{"match": "sleep 100000", "cap_s": 5}])
            panes.snapshot("p", tmux=lambda *a: "", ps_text="", now=NOW, state_dir=self.state, home=self.state)
            self.assertNotIn("watch", sys.modules)

    def test_bad_caps_file_gives_defaults_and_one_line(self):
        err = io.StringIO()
        with redirect_stderr(err):
            for _ in range(2):
                self.assertEqual(panes.load_caps(self.state / "none.json"), panes.DEFAULT_CAPS)
        self.assertEqual(len(err.getvalue().splitlines()), 1)


if __name__ == "__main__":
    unittest.main()
