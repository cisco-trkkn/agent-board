# tier: fast
"""discord_views: _shared/views.json for the project bots. Scratch TC_STATE and HOME; the holder lookup is a fake."""
import fcntl
import json
import os
import stat
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import discord_views as views  # noqa: E402
import tc_env  # noqa: E402

NOW = 1_800_000_000.0


def rec(project, needs=(), alerts=()):
    return {"project": project, "needs_you": [{"window": w, "pane": "%1", "kind": "claude", "reason": ""} for w in needs],
            "alerts": [{"kind": k, "label": l} for k, l in alerts], "spend_today": 1.5}


def run_task(i, spec, status, outcome=None):
    t = {"id": str(i), "subject": f"Plan & run: docs/superpowers/specs/{spec}.md", "status": status}
    if outcome:
        t["metadata"] = {"outcome": outcome}
    return t


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        p = mock.patch.dict(os.environ, {"TC_STATE": self.tmp.name, "HOME": self.tmp.name})
        p.start()
        self.addCleanup(p.stop)

    def project(self, name, channel="123", guild="999"):
        d = tc_env.discord_dir(name)
        d.mkdir(parents=True, exist_ok=True)
        (d / "bridge.json").write_text(json.dumps({"channel": channel} if channel else {}))
        if guild:
            (d / "bridge-state.json").write_text(json.dumps({"guild_id": guild}))
        return d

    def file(self):
        return json.loads((tc_env.shared_dir() / "views.json").read_text(encoding="utf-8"))

    def fixture(self):
        """Two projects with a running spec, a floor, alerts, leads, a handoff doc and a tap: (records, tasks, info, handoffs)."""
        self.project("alpha")
        self.project("beta", guild="")
        (tc_env.discord_dir("alpha") / "feed-state.json").write_text(json.dumps({"spec_floor": {"k": 3}, "running_thread_key": "k"}))
        tasks = {"alpha": [run_task(1, "x", "completed", "merged"), run_task(2, "y", "in_progress"), run_task(3, "z", "pending"),
                           {"id": "4", "subject": "S" * 80, "status": "completed", "owner": "w1", "metadata": {"modelTier": "standard"}},
                           {"id": "5", "subject": "next", "status": "pending"}], "beta": []}
        records = [rec("beta"), rec("alpha", needs=["claude"], alerts=[("context", "ctx 90%"), ("stuck", "stuck 5m")])]
        hd = Path(self.tmp.name) / "handoffs"
        hd.mkdir()
        (hd / "h.md").write_text("Project: /root/alpha\nFocus\n")
        os.utime(hd / "h.md", (NOW - 90, NOW - 90))
        sd = Path(self.tmp.name) / "statusline"
        sd.mkdir()
        (sd / "s.json").write_text(json.dumps({"session_id": "sid-a", "received_at": NOW - 5, "context_window": {"used_percentage": 42}}))
        info = {"alpha": {"window": "claude", "pane": "%3", "pane_pid": 100, "pid": 101, "session_id": "sid-a", "state": "busy",
                          "root": "/root/alpha"},
                "beta": {"window": "claude", "pane": "%4", "pane_pid": 200, "pid": 0, "session_id": "", "state": "idle", "root": "/root/beta"}}
        return records, tasks, info, str(hd)


class Write(Base):
    def test_same_text_as_the_ops_tick(self):
        import discord_ops as ops
        records, tasks, info, hd = self.fixture()
        tc_env.ops_dir().mkdir(parents=True)
        (tc_env.ops_dir() / "bridge.json").write_text(json.dumps({"command_center": "1", "approvals": "2"}))
        holders = lambda panes: {"%3"}
        ops.tick(records, tasks, None, NOW, lambda *a: None, lead_info=info, holder_panes=holders, handoffs=hd)
        old = json.loads((tc_env.ops_dir() / "views.json").read_text(encoding="utf-8"))
        self.assertIs(views.write(records, tasks, NOW, lead_info=info, holder_panes=holders, handoffs=hd), True)
        new = self.file()
        for key in ("status", "queue", "tasks", "leads"):
            for p in ("alpha", "beta"):
                self.assertEqual(new[key].get(p), old[key].get(p), (key, p))
        self.assertTrue(new["leads"]["alpha"]["holds_bot"])
        self.assertIn("alpha", new["tasks"])

    def test_shape(self):
        records, tasks, info, hd = self.fixture()
        views.write(records, tasks, NOW, lead_info=info, handoffs=hd)
        v = self.file()
        self.assertEqual(sorted(v), ["approvals", "leads", "projects", "queue", "status", "tasks", "ts"])
        self.assertEqual((v["ts"], v["projects"], v["approvals"]), (NOW, ["alpha", "beta"], {}))
        self.assertEqual(sorted(v["status"]), ["alpha", "beta"])
        self.assertEqual(list(v["tasks"]), ["alpha"])
        self.assertEqual(list(tc_env.shared_dir().glob("*.tmp")), [])

    def test_no_ops_folder_is_needed_or_made(self):
        records, tasks, info, hd = self.fixture()
        self.assertIs(views.write(records, tasks, NOW, lead_info=info, handoffs=hd), True)
        self.assertFalse((tc_env.agent_base() / "discord" / "_ops").exists())   # old ops folder

    def test_a_project_without_a_channel_is_left_out(self):
        # mutation: drop the channel_of filter -> beta and gamma are listed
        self.project("alpha")
        self.project("beta", channel="")
        info = {p: {"window": "claude", "pane": "%1", "pane_pid": 1} for p in ("alpha", "beta", "gamma")}
        seen = []
        views.write([rec("alpha"), rec("beta"), rec("gamma")], {}, NOW, lead_info=info, holder_panes=lambda panes: seen.extend(panes) or set())
        v = self.file()
        self.assertEqual(v["projects"], ["alpha"])
        for key in ("status", "queue", "leads"):
            self.assertEqual(list(v[key]), ["alpha"], key)
        self.assertEqual(len(seen), 1)

    def test_a_held_lock_writes_nothing(self):
        # mutation: drop LOCK_NB or the lock -> this blocks, or the second writer replaces the file
        self.project("alpha")
        views.write([rec("alpha")], {}, NOW)
        before = (tc_env.shared_dir() / "views.json").read_bytes()
        with open(tc_env.shared_dir() / "views.lock", "w") as held:
            fcntl.flock(held, fcntl.LOCK_EX)
            self.assertIs(views.write([rec("alpha", needs=["w"])], {}, NOW + 5), False)
        self.assertEqual((tc_env.shared_dir() / "views.json").read_bytes(), before)

    def test_one_bad_record_loses_only_its_own_part(self):
        self.project("alpha")
        self.project("beta")
        self.project("gamma")
        bad = {"project": "beta", "needs_you": 5, "alerts": 5}
        records = [None, {}, {"project": ["x"]}, rec("alpha"), bad, rec("gamma")]
        info = {"alpha": {"pane": ["not a pane"]}, "gamma": {"pane": "%2"}}
        with mock.patch("sys.stderr"):
            self.assertIs(views.write(records, {"gamma": 5}, NOW, lead_info=info), True)
        v = self.file()
        self.assertEqual(v["projects"], ["alpha", "beta", "gamma"])
        self.assertEqual(sorted(v["status"]), ["alpha"])
        self.assertEqual(sorted(v["queue"]), ["alpha", "beta"])
        self.assertEqual(list(v["leads"]), ["gamma"])

    def test_a_failing_holder_lookup_and_missing_taps_keep_the_leads(self):
        self.project("alpha")

        def boom(panes):
            raise RuntimeError("no ps")

        with mock.patch("sys.stderr"), mock.patch.object(views.usage, "tap_entries", side_effect=OSError("gone")):
            views.write([rec("alpha")], {}, NOW, lead_info={"alpha": {"pane": "%1", "session_id": "s"}}, holder_panes=boom)
        lead = self.file()["leads"]["alpha"]
        self.assertEqual((lead["pane"], lead["holds_bot"], lead["context_pct"]), ("%1", False, None))

    def test_the_shared_folder_is_mode_700(self):
        self.project("alpha")
        old = os.umask(0o022)
        try:
            views.write([rec("alpha")], {}, NOW)
        finally:
            os.umask(old)
        self.assertEqual(stat.S_IMODE(tc_env.shared_dir().stat().st_mode), 0o700)


class Known(Base):
    def test_known_is_a_listed_project_or_one_with_a_folder(self):
        self.project("alpha")
        views.write([rec("alpha")], {}, NOW)
        (tc_env.discord_dir("alpha") / "bridge.json").unlink()
        (tc_env.discord_dir("alpha") / "bridge-state.json").unlink()
        tc_env.discord_dir("alpha").rmdir()
        self.project("beta")
        self.assertIs(views.known("alpha"), True)    # in the file
        self.assertIs(views.known("beta"), True)     # has a folder
        for name in ("gamma", "", None, "..", "_shared"):
            self.assertIs(views.known(name), False, name)


if __name__ == "__main__":
    unittest.main()
