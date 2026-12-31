# tier: fast
"""discord_views: _shared/views.json for the project bots. Scratch TC_STATE and HOME; the holder lookup is a fake."""
import fcntl
import json
import os
import shutil
import sqlite3
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import discord_dialogs as dd  # noqa: E402
import discord_views as views  # noqa: E402
import tc_env  # noqa: E402

NOW = 1_800_000_000.0
ENGINE_DB = HERE.parent / "engine" / "lib" / "engine" / "db.js"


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
        p = mock.patch.dict(os.environ, {"TC_STATE": self.tmp.name, "HOME": self.tmp.name,
                                         "TC_ENGINE_DIR": str(Path(self.tmp.name) / "engine")})
        p.start()
        self.addCleanup(p.stop)
        os.environ.pop("TC_DESK", None)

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
    def test_the_texts_of_each_project(self):
        # mutations: swap the blockers and alerts filter, drop the floor, or look the holder up once per project -> fails
        records, tasks, info, hd = self.fixture()
        calls = []
        self.assertIs(views.write(records, tasks, NOW, lead_info=info, holder_panes=lambda panes: calls.append(panes) or {"%3"},
                                  handoffs=hd), True)
        new = self.file()
        self.assertEqual(new["status"], {
            "alpha": "**alpha** · queue: running y (tasks 1/2 · spec 2 of 3) · blockers: stuck 5m · alerts: ctx 90%"
                     " · waiting on you: 1 · <https://discord.com/channels/999/123>",
            "beta": "**beta** · queue: idle · blockers: none · waiting on you: 0"})
        self.assertEqual(new["queue"], {"alpha": "queue: running y (tasks 1/2 · spec 2 of 3)\n✓ x — merged\n▶ y\n· z",
                                        "beta": "queue: idle"})
        self.assertEqual(new["tasks"], {"alpha": "#4 completed w1 standard " + "S" * 60 + "\n#5 pending - - next"})
        self.assertEqual(new["leads"], {
            "alpha": {"window": "claude", "pane": "%3", "pid": 101, "state": "busy", "holds_bot": True, "context_pct": 42,
                      "session_id": "sid-a", "doc": os.path.join(hd, "h.md"), "doc_age_s": 90},
            "beta": {"window": "claude", "pane": "%4", "pid": None, "state": "idle", "holds_bot": False, "context_pct": None,
                     "session_id": None, "doc": None, "doc_age_s": None}})
        self.assertEqual(len(calls), 1)
        self.assertEqual(sorted(calls[0]), [("%3", 100), ("%4", 200)])

    def test_the_queue_and_tasks_texts_are_cut_at_1800(self):
        many = [run_task(i, "s" * 100, "pending") for i in range(1, 60)]
        self.assertLessEqual(len(views.queue_text(many)), 1800)
        own = [{"id": str(i), "subject": "s" * 100, "status": "pending"} for i in range(1, 80)]
        self.assertLessEqual(len(views.tasks_text(own, 0)), 1800)

    def test_a_blocker_alone_has_no_alerts_part(self):
        self.project("alpha")
        views.write([rec("alpha", alerts=[("stuck", "stuck 12m")])], {}, NOW)
        line = self.file()["status"]["alpha"]
        self.assertIn("blockers: stuck 12m · waiting", line)
        self.assertNotIn("alerts:", line)

    def test_lead_view_survives_a_non_dict_context_window(self):
        for bad in ("x", 5, None, ["a"]):
            v = views.lead_view({"session_id": "s"}, set(), {"s": {"context_window": bad}}, "/nonexistent", 1.0)
            self.assertIsNone(v.get("context_pct"), bad)

    def test_shape(self):
        records, tasks, info, hd = self.fixture()
        views.write(records, tasks, NOW, lead_info=info, handoffs=hd)
        v = self.file()
        self.assertEqual(sorted(v), ["approvals", "leads", "projects", "queue", "status", "tasks", "ts"])
        self.assertEqual((v["ts"], v["projects"]), (NOW, ["alpha", "beta"]))
        self.assertEqual(sorted(v["approvals"]), ["alpha", "beta"])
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

    def test_a_closed_project_has_a_status_and_approvals(self):
        # mutations: drop `closed` in _build, or the channel filter for closed projects -> fails
        self.project("alpha")
        self.project("agent-board")
        self.project("beta", channel="")
        views.write([rec("alpha")], {}, NOW, closed=("agent-board", "beta"))
        v = self.file()
        self.assertEqual(v["status"]["agent-board"], "**agent-board** · session closed")
        self.assertEqual(v["approvals"]["agent-board"], {"desk": True, "read": True, "items": [], "closed": True})
        self.assertEqual((sorted(v["status"]), sorted(v["approvals"])), (["agent-board", "alpha"],) * 2)
        self.assertNotIn("closed", v["approvals"]["alpha"])
        for key in ("queue", "tasks", "leads"):
            self.assertNotIn("agent-board", v[key], key)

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


def gate(tid, subject, status="pending"):
    return {"id": tid, "subject": subject, "status": status, "metadata": {"userGate": True}}


class OpenItems(Base):
    @classmethod
    def setUpClass(cls):
        """One database made by the engine's own schema (db.js), copied into each test's engine folder."""
        cls.template = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.template.cleanup)
        js = f"require({json.dumps(str(ENGINE_DB))}).open('alpha').close()"
        subprocess.run(["node", "--no-warnings", "-e", js], env={**os.environ, "TC_ENGINE_DIR": cls.template.name},
                       check=True, timeout=30)

    def setUp(self):
        super().setUp()
        self.project("alpha")
        self.project("beta")

    def database(self, project, *rows):
        """rows of (subject, question, asked_at, answered_at, withdrawn_at[, card]), written through a connection that stays open."""
        d = Path(os.environ["TC_ENGINE_DIR"])
        d.mkdir(exist_ok=True)
        shutil.copy(Path(self.template.name) / "alpha.sqlite", d / f"{project}.sqlite")
        w = sqlite3.connect(d / f"{project}.sqlite", isolation_level=None)
        self.addCleanup(w.close)
        w.execute("PRAGMA journal_mode=WAL")
        w.executemany("INSERT INTO questions(subject, question, asked_at, answered_at, withdrawn_at, card) VALUES (?,?,?,?,?,?)",
                      [(*r, None)[:6] for r in rows])
        return d / f"{project}.sqlite"

    def state(self, dialogs=None, gates=None):
        sp = dd.state_path()
        sp.parent.mkdir(parents=True, exist_ok=True)
        sp.write_text(json.dumps({"dialogs": dialogs or {}, "gates": gates or {}}))

    def dialog(self, project, header, **kw):
        return {"project": project, "header": header, "dir": str(tc_env.discord_dir(project)), "pane": "%1", **kw}

    def titles(self, got):
        return [i["title"] for i in got["items"]]

    def test_row_gate_and_dialog_of_this_project_only(self):
        self.database("alpha", ("merge", "Merge spec-b?\nsecond line", 20, None, None), ("scout", "A" * 200, 10, None, None),
                      ("merge", "answered", 5, 6, None), ("merge", "withdrawn", 7, None, 8))
        self.database("beta", ("merge", "beta question", 1, None, None))
        self.state({"a": self.dialog("alpha", "alpha dialog"), "b": self.dialog("beta", "beta dialog")},
                   {dd.gkey("beta", "User gate: b"): {"project": "beta", "subject": "User gate: b", "state": "open"}})
        got = views.open_items("alpha", [gate("1", "User gate: a"), gate("2", "User gate: done", "completed")])
        self.assertIs(got["desk"], True)
        self.assertIs(got["read"], True)
        self.assertEqual(self.titles(got), [("scout: " + "A" * 200)[:100], "merge: Merge spec-b?", "alpha dialog",
                                            "alpha · user gate: User gate: a"])
        beta = views.open_items("beta", [gate("1", "User gate: b")])
        self.assertEqual(self.titles(beta), ["merge: beta question", "beta dialog", "beta · user gate: User gate: b"])

    def bridge_state(self, **st):
        (tc_env.discord_dir("alpha") / "bridge-state.json").write_text(json.dumps({"guild_id": "999", **st}))

    def linked(self):
        """One row, one dialog and one gate of alpha; their links."""
        self.database("alpha", ("merge", "q", 1, None, None, "c4"))
        self.state({"d1": self.dialog("alpha", "alpha dialog")})
        return [i["link"] for i in views.open_items("alpha", [gate("1", "User gate: a")])["items"]]

    def test_an_item_links_to_its_own_message(self):
        k = dd.gkey("alpha", "User gate: a")
        self.bridge_state(desk_msgs={"500": "c3", "501": "c4"}, dialogs={"d1": "601", k: "701"})
        self.assertEqual(self.linked(), [f"https://discord.com/channels/999/123/{m}" for m in ("501", "601", "701")])

    def test_an_item_without_a_message_id_has_no_link(self):
        self.bridge_state(desk_msgs={"500": "c3"}, dialogs={"other": "601"})
        self.assertEqual(self.linked(), ["", "", ""])

    def test_an_item_in_a_thread_links_into_the_thread(self):
        """A dialog of an idea-thread pane is a keyed `post`: its message id is in `posts` alone, never in `dialogs`."""
        k = dd.gkey("alpha", "User gate: a")
        self.bridge_state(desk_msgs={"501": "c4"}, desk_chans={"501": "41"}, dialogs={k: "701"}, posts={"d1": "601"},
                          post_channels={"d1": "42"})
        self.assertEqual(self.linked(), ["https://discord.com/channels/999/41/501", "https://discord.com/channels/999/42/601",
                                         "https://discord.com/channels/999/123/701"])

    def test_no_link_without_the_server_id(self):
        self.bridge_state(desk_msgs={"501": "c4"}, dialogs={"d1": "601"}, guild_id=None)
        self.assertEqual(self.linked(), ["", "", ""])

    def test_a_dialog_with_a_question_is_listed_once(self):
        self.database("alpha", ("alpha · claude", "may it run?", 1, None, None))
        self.state({"a": self.dialog("alpha", "the same prompt", qid="q1"), "b": self.dialog("alpha", "another dialog"),
                    "foreign": {**self.dialog("alpha", "old place"), "dir": str(tc_env.agent_base() / "discord" / "_ops")}, "bad": 5})   # old ops folder
        self.assertEqual(self.titles(views.open_items("alpha", [])), ["alpha · claude: may it run?", "another dialog"])

    def test_a_gate_completed_elsewhere_is_gone(self):
        records = {dd.gkey("alpha", s): {"project": "alpha", "subject": s, "state": st}
                   for s, st in (("User gate: gone", "open"), ("User gate: said done", "done"), ("User gate: waits", "open"))}
        self.state(gates=records)
        tasks = [gate("1", "User gate: gone", "completed"), gate("2", "User gate: said done"), gate("3", "User gate: waits"),
                 {**gate("4", "User gate: blocked"), "blockedBy": ["3"]}, {"id": "5", "subject": "plain", "status": "pending"}]
        self.assertEqual(self.titles(views.open_items("alpha", tasks)), ["alpha · user gate: User gate: waits"])

    def test_a_closed_project_lists_its_open_question_rows(self):
        self.project("agent-board")
        self.database("agent-board", ("merge", "Merge spec-b?", 1, None, None), ("merge", "answered", 2, 3, None))
        views.write([], {}, NOW, closed=("agent-board",))
        got = self.file()["approvals"]["agent-board"]
        self.assertEqual((got["closed"], self.titles(got)), (True, ["merge: Merge spec-b?"]))

    def test_a_closed_project_whose_items_fail_is_still_closed(self):
        self.project("agent-board")
        with mock.patch.object(views, "open_items", side_effect=RuntimeError("odd")), mock.patch("sys.stderr"):
            views.write([], {}, NOW, closed=("agent-board",))
        self.assertEqual(self.file()["approvals"]["agent-board"], {"desk": True, "read": False, "items": [], "closed": True})

    def test_no_database_is_read_and_empty(self):
        self.assertEqual(views.open_items("alpha", None), {"desk": True, "read": True, "items": []})
        self.assertFalse((Path(os.environ["TC_ENGINE_DIR"]) / "alpha.sqlite").exists())

    def test_unreadable_table_is_not_an_empty_list(self):
        self.state({"a": self.dialog("alpha", "alpha dialog")})
        d = Path(os.environ["TC_ENGINE_DIR"])
        d.mkdir()
        want = ["alpha dialog", "alpha · user gate: User gate: a"]

        def check(case):
            got = views.open_items("alpha", [gate("1", "User gate: a")])
            self.assertIs(got["read"], False, case)
            self.assertEqual(self.titles(got), want, case)

        (d / "alpha.sqlite").write_bytes(b"not a database, " * 100)
        check("damaged")
        (d / "alpha.sqlite").unlink()
        old = sqlite3.connect(d / "alpha.sqlite", isolation_level=None)
        old.execute("CREATE TABLE specs(id)")
        old.close()
        check("no table")
        (d / "alpha.sqlite").unlink()
        held = sqlite3.connect(d / "alpha.sqlite", isolation_level=None)
        self.addCleanup(held.close)
        held.execute("CREATE TABLE questions(id)")
        held.execute("BEGIN EXCLUSIVE")
        with mock.patch.object(views, "DB_TIMEOUT_S", 0.05):
            check("locked")

    def test_reading_changes_nothing(self):
        db = self.database("alpha", ("merge", "q", 1, None, None))
        files = (db, db.with_name(db.name + "-wal"))
        for f in files:
            os.utime(f, (NOW, NOW))
        before = [(f.stat().st_mtime_ns, f.read_bytes()) for f in files]
        self.assertEqual(self.titles(views.open_items("alpha", [])), ["merge: q"])
        self.assertEqual([(f.stat().st_mtime_ns, f.read_bytes()) for f in files], before)

    def test_desk_off_is_marked(self):
        os.environ["TC_DESK"] = "0"
        self.state({"a": self.dialog("alpha", "alpha dialog")})
        got = views.open_items("alpha", [])
        self.assertEqual((got["desk"], got["read"], self.titles(got)), (False, True, ["alpha dialog"]))

    def test_write_holds_each_projects_items_and_one_failure_is_its_own(self):
        self.database("alpha", ("merge", "q", 1, None, None))
        real = views.open_items

        def boom(project, tasks):
            if project == "beta":
                raise RuntimeError("odd")
            return real(project, tasks)

        with mock.patch.object(views, "open_items", boom), mock.patch("sys.stderr"):
            views.write([rec("alpha"), rec("beta")], {"alpha": [gate("1", "User gate: a")]}, NOW)
        got = self.file()["approvals"]
        self.assertEqual(self.titles(got["alpha"]), ["merge: q", "alpha · user gate: User gate: a"])
        self.assertEqual(got["beta"], {"desk": True, "read": False, "items": []})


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
