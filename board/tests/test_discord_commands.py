# tier: fast
"""discord_commands: a project bot's slash, form, read and rejected events, for its own project only, driven through the real
controls step. Scratch TC_STATE and HOME; gauth, tmux, the runner and add_line are fakes. Each guard test names its mutation."""
import contextlib
import hashlib
import io
import json
import os
import stat
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import discord_commands as cmds  # noqa: E402
import discord_controls as dc  # noqa: E402
import tc_env  # noqa: E402

NOW = 1_800_000_000.0
PAUSE = "[Discord] 🛑 pause the queue"
RESUME = "[Discord] ▶️ resume the queue"
CODE = "4/0AQSTgQ-SECRET-CODE-123"


class FakeGauth:
    """Stands in for the gauth module: nothing here starts gcloud or a tmux window."""
    class GauthError(Exception):
        pass

    def __init__(self):
        self.calls, self.cfg, self.waiting = [], {"adc": True, "impersonate": "", "account": ""}, False
        self.url, self.res, self.start_err, self.send_err, self.check = "https://accounts.google.com/o/oauth2/auth?x=1", ("ok", "Credentials saved"), None, None, "token ok"
        self.no_config = False

    def load_config(self, p):
        self.calls.append(("load_config", p))
        if self.no_config:
            raise self.GauthError(f"no gauth config for {p}; set it at the terminal: tmux-ctl gauth config {p} …")
        return self.cfg

    def status(self, p):
        return "waiting" if self.waiting else "idle"

    def start(self, p):
        self.calls.append(("start", p))
        if self.start_err:
            raise self.start_err
        return "gauth-" + p

    def read_url(self, p, tmux=None, timeout=15):
        self.calls.append(("read_url", p))
        return self.url

    def send_code(self, p, code):
        self.calls.append(("send_code", p, code))
        if self.send_err:
            raise self.send_err

    def result(self, p):
        self.calls.append(("result", p))
        return self.res

    def token_check(self, cfg):
        return self.check

    def close(self, p):
        self.calls.append(("close", p))


class FakeClock:
    def __init__(self, t=NOW):
        self.t = t

    def __call__(self):
        return self.t

    def sleep(self, s):
        self.t += s


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        p = mock.patch.dict(os.environ, {"TC_STATE": self.tmp.name, "HOME": self.tmp.name})
        p.start()
        self.addCleanup(p.stop)
        self.lines, self.runs, self.n = [], [], 0
        self.add = lambda s, t: self.lines.append((s, t))
        self.pd = self.project("a")
        self.g, self.clock = FakeGauth(), FakeClock()
        self.run_out, self.run_err = "restarted a: pane %5", None
        self.tmux_sessions = [("a", "", "")]
        self.tmux_windows = {"a": [("claude", "@1", "%5")]}
        for patcher in (mock.patch.object(cmds, "gauth", self.g), mock.patch.object(cmds, "_clock", self.clock),
                        mock.patch.object(cmds, "_sleep", self.clock.sleep), mock.patch.object(cmds, "_tmux", self.fake_tmux)):
            patcher.start()
            self.addCleanup(patcher.stop)

    def project(self, name):
        d = tc_env.discord_dir(name)
        d.mkdir(parents=True, exist_ok=True)
        (d / "bridge.json").write_text(json.dumps({"channel": "123", "user": "U1"}))
        (d / "access.json").write_text(json.dumps({"allowFrom": ["U1"]}))
        return d

    def fake_tmux(self, *a, check=False):
        sep = "~|~"
        if a[0] == "list-sessions":
            return "".join(f"{n}{sep}{g}{sep}{b}\n" for n, g, b in self.tmux_sessions)
        if a[0] == "has-session":
            target = a[a.index("-t") + 1]
            name, names = target.lstrip("="), [n for n, _, _ in self.tmux_sessions]
            if not (name in names if target.startswith("=") else any(n.startswith(name) for n in names)):   # tmux: no "=" matches a prefix
                if check:
                    raise RuntimeError(f"can't find session: {name}")
            return ""
        if a[0] == "list-windows":
            sess = a[a.index("-t") + 1].lstrip("=").rstrip(":")
            if sess not in self.tmux_windows:
                raise RuntimeError(f"can't find session: {sess}")
            return "".join(f"{n}{sep}{i}{sep}{p}\n" for n, i, p in self.tmux_windows[sess])
        return ""

    def fake_run(self, argv):
        self.runs.append(argv)
        if self.run_err:
            raise self.run_err
        return self.run_out

    def event(self, ev, d=None):
        e = (d or self.pd) / "events"
        e.mkdir(exist_ok=True)
        self.n += 1
        (e / f"{self.n:03d}.json").write_text(json.dumps(ev))

    def consume(self, add=None, lead_run=None, spawn=lambda f: f()):
        dc.consume_events(self.pd, "a", {}, self.fake_run, add or self.add, lead_run=lead_run, spawn=spawn)

    def send(self, ev, **kw):
        self.event(ev)
        self.consume(**kw)

    def outbox(self, d=None):
        box = (d or self.pd) / "outbox"
        return [json.loads(f.read_text()) for f in sorted(box.glob("*.json"))] if box.exists() else []

    def audit(self, d=None):
        p = (d or self.pd) / "audit.jsonl"
        return [json.loads(l) for l in p.read_text().splitlines()] if p.exists() else []

    def results(self):
        return [a["result"] for a in self.audit()]

    def ireplies(self):
        """The answers to interactions: all in the agent-board outbox, none in the project's."""
        # mutation: write them to the project's folder -> both checks fail
        self.assertEqual([o for o in self.outbox() if o["op"] == "ireply"], [])
        return [o for o in self.outbox(tc_env.discord_dir(tc_env.HOST_PROJECT)) if o["op"] == "ireply"]

    def lead(self, action="restart", user="U1", project="a", **kw):
        return {"type": "slash", "command": "lead", "action": action, "project": project, "user": user, "iid": "I1", "ts": NOW, **kw}

    def gauth(self, **kw):
        return {"type": "slash", "command": "gauth", "project": "a", "user": "U1", "iid": "I2", **kw}

    def modal(self, user="U1", code=CODE, project="a"):
        return {"type": "modal", "form": "gauth", "project": project, "user": user, "text": code, "ts": NOW}

    def slash(self, command, **kw):
        return {"type": "slash", "command": command, "project": "a", "user": "U1", "ts": NOW, **kw}

    @property
    def pending_file(self):
        return tc_env.shared_dir() / "gauth-pending.json"

    def pending(self):
        return json.loads(self.pending_file.read_text())

    def seed_pending(self, url_ts=NOW, user="U1", projects=("a",)):
        self.pending_file.parent.mkdir(parents=True, exist_ok=True)
        self.pending_file.write_text(json.dumps({p: {"project": p, "user": user, "iid": "I2", "url_ts": url_ts} for p in projects}))

    def requests(self):
        """The states of the /ideas requests."""
        return [json.loads(f.read_text())["state"] for f in (tc_env.shared_dir() / "ideas").glob("req-*.json")]

    def ctl(self, *rest):
        return [str(cmds.discord_dialogs.BIN / "tmux-ctl"), "engine", "pane", *rest]

    def views(self, leads):
        tc_env.shared_dir().mkdir(parents=True, exist_ok=True)
        (tc_env.shared_dir() / "views.json").write_text(json.dumps({"leads": leads}))

    def sent_codes(self):
        return [c for c in self.g.calls if c[0] == "send_code"]


class Lead(Base):
    def test_lead_restart_runs_engine_pane_restart_and_ireplies_its_line(self):
        self.send(self.lead("restart"))
        self.assertEqual(self.runs, [self.ctl("restart", "%5", "--project", "a")])
        self.assertEqual(self.ireplies(), [{"op": "ireply", "iid": "I1", "content": "ℹ️ restarted a: pane %5"}])
        self.assertEqual((self.audit()[-1]["target"], self.audit()[-1]["result"]), ("a:lead:restart", "restarted"))

    def test_lead_restart_through_a_grouped_projects_member_session(self):
        self.tmux_sessions = [("a-web1", "a", ""), ("a-bg", "", "1")]
        self.tmux_windows = {"a-web1": [("claude", "@1", "%7")]}
        self.send(self.lead("restart"))
        self.assertEqual(self.runs, [self.ctl("restart", "%7", "--project", "a")])

    def test_lead_restart_finds_claude_next(self):
        self.tmux_windows = {"a": [("claude-next", "@2", "%9")]}
        self.send(self.lead("restart"))
        self.assertEqual(self.runs, [self.ctl("restart", "%9", "--project", "a")])

    def test_lead_restart_without_a_lead_pane_starts_one(self):
        self.tmux_windows = {"a": [("shell", "@3", "%1")]}
        self.send(self.lead("restart"))
        self.assertEqual(self.runs, [self.ctl("start", "--role", "lead", "--session", "a", "--project", "a")])

    def test_lead_restart_with_the_session_closed_says_so_and_runs_nothing(self):
        # mutation: drop the has-session check -> run is called with `pane start` and its error goes to the user
        # mutation: drop the "=" of its target -> the other project's "alpha" session counts as "a"
        self.tmux_sessions, self.tmux_windows = [("alpha", "", "")], {}
        self.send(self.lead("restart"))
        self.assertEqual(self.runs, [])
        self.assertEqual(self.ireplies(), [{"op": "ireply", "iid": "I1", "content": "ℹ️ the a session is closed; open it with `agent-board dev` and retry"}])
        self.assertEqual([(a["target"], a["result"]) for a in self.audit()], [("a:lead:restart", "no session")])

    def test_lead_handoff_swaps_the_pane_with_the_newest_doc(self):
        self.views({"a": {"doc": "/h/new.md"}})
        self.send(self.lead("handoff"))
        self.assertEqual(self.runs[0], self.ctl("swap", "%5", "--doc", "/h/new.md", "--project", "a"))
        self.assertEqual(self.results()[-1], "restarted")

    def test_lead_handoff_through_a_grouped_member_and_claude_next(self):
        self.views({"a": {"doc": "/h/new.md"}})
        self.tmux_sessions = [("a-web1", "a", "")]
        self.tmux_windows = {"a-web1": [("claude-next", "@2", "%9")]}
        self.send(self.lead("handoff"))
        self.assertEqual(self.runs[0], self.ctl("swap", "%9", "--doc", "/h/new.md", "--project", "a"))

    def test_lead_handoff_without_a_lead_pane_replies_and_runs_nothing(self):
        self.views({"a": {"doc": "/h/new.md"}})
        self.tmux_sessions = []
        self.send(self.lead("handoff"))
        self.assertEqual(self.runs, [])
        self.assertEqual(self.ireplies()[0]["content"], "ℹ️ no lead pane for a")
        self.assertEqual(self.results()[-1], "no lead pane")

    def test_lead_handoff_without_a_doc_does_not_restart(self):
        self.send(self.lead("handoff"))
        self.assertEqual(self.runs, [])
        self.assertEqual(self.ireplies()[0]["content"], "ℹ️ no handoff doc for a")
        self.assertEqual(self.results()[-1], "no handoff doc")

    def test_lead_failure_is_ireplied_and_audited(self):
        self.run_err = RuntimeError("engine: no claude window")
        self.tmux_windows = {"a": [("shell", "@3", "%1")]}   # the session is open, its lead pane is gone
        self.send(self.lead("restart"))
        self.assertEqual(self.ireplies()[0]["content"], "ℹ️ lead restart failed: engine: no claude window")
        self.assertEqual(self.results(), ["failed"])

    def test_lead_bad_action_other_project_or_stranger_runs_nothing(self):
        self.send(self.lead("nuke"))
        self.send(self.lead("restart", project="nope"))
        self.send(self.lead("restart", user="EVIL"))
        self.assertEqual(self.runs, [])
        self.assertEqual(self.results(), ["ignored", "refused: other project", "rejected"])

    def test_lead_run_wins_over_run_for_lead_restart(self):
        calls = []
        self.send(self.lead("restart"), lead_run=lambda a: calls.append(a) or "ok line")
        self.assertEqual(len(calls), 1)
        self.assertEqual(self.runs, [])
        self.assertEqual(self.ireplies()[0]["content"], "ℹ️ ok line")


class Gauth(Base):
    def test_gauth_no_config_ireplies_the_hint(self):
        self.g.no_config = True
        self.send(self.gauth())
        self.assertIn("tmux-ctl gauth config a", self.ireplies()[0]["content"])
        self.assertNotIn(("start", "a"), self.g.calls)
        self.assertEqual(self.results()[-1], "no config")

    def test_gauth_already_waiting_is_refused(self):
        self.g.waiting = True
        self.send(self.gauth())
        self.assertNotIn(("start", "a"), self.g.calls)
        self.assertIn("already", self.ireplies()[0]["content"])
        self.assertEqual(self.results()[-1], "busy")

    def test_gauth_sends_the_url_privately_with_the_button_and_stores_pending(self):
        # mutation: drop private=True -> the URL would be posted to the channel when the interaction expires
        self.send(self.gauth())
        r, = self.ireplies()
        self.assertTrue(r["private"])
        self.assertIn(self.g.url, r["content"])
        self.assertIn("10 min", r["content"])
        self.assertEqual(r["components"], [[{"label": "Enter code", "style": 1, "custom_id": "ab:gauth:code:a"}]])
        self.assertEqual(self.pending(), {"a": {"project": "a", "user": "U1", "iid": "I2", "url_ts": NOW}})
        self.assertEqual(self.results()[-1], "url sent")

    def test_the_pending_file_is_private(self):
        old = os.umask(0o022)
        try:
            self.send(self.gauth())
        finally:
            os.umask(old)
        self.assertEqual(stat.S_IMODE(self.pending_file.stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(tc_env.shared_dir().stat().st_mode), 0o700)

    def test_gauth_url_never_appears_polls_30s_then_closes(self):
        self.g.url = None
        self.send(self.gauth())
        self.assertIn(("close", "a"), self.g.calls)
        self.assertGreaterEqual(self.clock.t - NOW, 30)
        self.assertLess(self.clock.t - NOW, 40)
        self.assertEqual(self.results()[-1], "failed")
        self.assertEqual(self.pending(), {})

    def test_modal_same_user_within_window_sends_code_and_reports(self):
        self.seed_pending(url_ts=NOW - 599)
        self.send(self.modal())
        self.assertIn(("send_code", "a", CODE), self.g.calls)
        self.assertIn(("close", "a"), self.g.calls)
        self.assertIn("token ok", self.ireplies()[0]["content"])
        self.assertEqual(self.ireplies()[0]["iid"], "I2")
        self.assertTrue(self.ireplies()[0].get("private"))   # mutation: drop private -> an expired interaction posts the outcome to the channel
        self.assertEqual(self.results()[-1], "authenticated")
        self.assertEqual(self.pending(), {})

    def test_modal_auth_error_is_reported(self):
        self.seed_pending()
        self.g.res = ("error", "ERROR: invalid_grant")
        self.send(self.modal())
        self.assertIn("invalid_grant", self.ireplies()[0]["content"])
        self.assertEqual(self.results()[-1], "auth failed")
        self.assertIn(("close", "a"), self.g.calls)

    def test_modal_non_allowlisted_user_is_rejected_and_sends_nothing(self):
        self.seed_pending()
        self.send(self.modal(user="U2"))
        self.assertEqual(self.sent_codes(), [])
        self.assertEqual(self.results()[-1], "rejected")

    def test_modal_allowlisted_other_user_is_ignored(self):
        (self.pd / "access.json").write_text(json.dumps({"allowFrom": ["U1", "U2"]}))
        self.seed_pending()
        self.send(self.modal(user="U2"))
        self.assertEqual(self.sent_codes(), [])
        self.assertEqual(self.results()[-1], "ignored")
        self.assertIn("a", self.pending())

    def test_modal_late_is_ignored_closes_and_says_timed_out(self):
        # mutation: change the 600 s window to 700 -> a 650 s old code is sent
        self.seed_pending(url_ts=NOW - 601)
        self.send(self.modal())
        self.assertEqual(self.sent_codes(), [])
        self.assertIn(("close", "a"), self.g.calls)
        self.assertEqual(self.results()[-1], "timed out")
        self.assertIn("timed out", self.ireplies()[0]["content"])
        self.assertTrue(self.ireplies()[0].get("private"))

    def test_modal_without_pending_is_ignored(self):
        self.send(self.modal())
        self.assertEqual(self.sent_codes(), [])
        self.assertEqual(self.results()[-1], "ignored")

    def test_modal_for_a_path_never_reaches_gauth(self):
        self.send(self.modal(project="../x"))
        self.assertEqual(self.g.calls, [])

    def test_the_same_code_event_twice_sends_the_code_once(self):
        self.seed_pending()
        self.send(self.modal())
        self.send(self.modal())
        self.assertEqual(len(self.sent_codes()), 1)

    def test_modal_resubmit_while_sending_is_ignored(self):
        self.seed_pending()
        self.send(self.modal(), spawn=lambda f: None)
        self.send(self.modal())
        self.assertEqual(self.sent_codes(), [])
        self.assertEqual(self.results()[-1], "ignored")

    def test_two_workers_writing_at_once_lose_neither_record(self):
        # mutation: drop _PEND_LOCK -> both load the empty file and the second save drops the first record
        real = cmds._pending_load

        def slow():
            got = real()
            time.sleep(0.05)
            return got

        with mock.patch.object(cmds, "_pending_load", slow):
            ts = [threading.Thread(target=cmds._pending_update, args=(p, lambda r, p=p: {"project": p})) for p in ("a", "b")]
            for t in ts:
                t.start()
            for t in ts:
                t.join(5)
        self.assertEqual(sorted(self.pending()), ["a", "b"])

    def test_code_never_in_audit_logs_posts_or_reraised_errors(self):
        # mutation: put the code in an audit target/result, a print, or let the GauthError text through -> a hit below
        self.seed_pending()
        self.g.send_err = self.g.GauthError(f"tmux failed: {CODE}")
        err = io.StringIO()
        with contextlib.redirect_stderr(err), contextlib.redirect_stdout(err):
            self.send(self.modal())
        self.seed_pending()
        self.g.send_err = None
        self.g.res = ("error", f"ERROR: bad code {CODE}")
        with contextlib.redirect_stderr(err), contextlib.redirect_stdout(err):
            self.send(self.modal())
        files = [self.pd / "audit.jsonl", self.pending_file] + list((tc_env.discord_dir(tc_env.HOST_PROJECT) / "outbox").glob("*.json"))
        self.assertEqual(len(files), 4)
        for f in files:
            self.assertEqual(f.read_text().count(CODE), 0, f.name)
        self.assertEqual(err.getvalue().count(CODE), 0)
        self.assertTrue(self.ireplies())

    def test_consume_returns_before_any_slow_step(self):
        # mutation: call the worker inline in handle_event (spawn(fn) -> fn()) -> start/read_url/run happen inside consume
        spawned = []
        self.event(self.gauth())
        self.event(self.lead("restart"))
        self.consume(spawn=spawned.append)
        self.assertEqual(len(spawned), 2)
        self.assertEqual(self.runs, [])
        self.assertEqual([c for c in self.g.calls if c[0] in ("start", "read_url")], [])
        self.assertEqual(self.ireplies(), [])
        self.assertIn("a", self.pending())   # written before the worker starts
        self.assertEqual(self.clock.t, NOW)
        spawned[0]()
        self.assertIn(("start", "a"), self.g.calls)

    def test_default_spawn_runs_the_worker_on_another_thread(self):
        seen = []
        done = threading.Event()
        self.g.read_url = lambda p, tmux=None, timeout=15: (seen.append(threading.current_thread()), done.set(), self.g.url)[2]
        self.send(self.gauth(), spawn=None)
        self.assertTrue(done.wait(5))
        self.assertIsNot(seen[0], threading.main_thread())
        self.assertTrue(seen[0].daemon)
        seen[0].join(5)   # the worker still writes its reply and audit: let it finish before the temp dir goes
        self.assertFalse(seen[0].is_alive())

    def test_second_gauth_while_pending_is_busy(self):
        self.send(self.gauth(), spawn=lambda f: None)
        self.send(self.gauth(iid="I3"))
        self.assertEqual(self.results()[-1], "busy")

    def test_read_url_raising_closes_and_ireplies(self):
        # mutation: catch only GauthError in the slash worker -> window, .waiting and pending stay
        self.g.read_url = mock.Mock(side_effect=RuntimeError("tmux capture failed"))
        self.send(self.gauth())
        self.assertIn(("close", "a"), self.g.calls)
        self.assertEqual(self.pending(), {})
        self.assertIn("RuntimeError", self.ireplies()[0]["content"])
        self.assertEqual(self.results()[-1], "failed")

    def test_result_raising_closes_and_ireplies(self):
        self.seed_pending()
        self.g.result = mock.Mock(side_effect=RuntimeError("tmux capture failed"))
        self.send(self.modal())
        self.assertIn(("close", "a"), self.g.calls)
        self.assertEqual(self.pending(), {})
        self.assertIn("RuntimeError", self.ireplies()[0]["content"])
        self.assertEqual(self.results()[-1], "auth failed")

    def test_start_raising_plain_exception_closes(self):
        self.g.start_err = RuntimeError("boom")
        self.send(self.gauth())
        self.assertIn(("close", "a"), self.g.calls)
        self.assertEqual(self.results()[-1], "failed")


class Sweep(Base):
    def test_a_dead_gauth_worker_is_closed_by_the_sweep(self):
        self.send(self.gauth(), spawn=lambda f: None)   # the worker never ran
        cmds.gauth_sweep(NOW + 601)
        self.assertIn(("close", "a"), self.g.calls)
        self.assertEqual(self.results()[-1], "timed out")

    def test_timeouts_are_answered_by_the_host_and_audited_in_their_project(self):
        # mutation: answer in the project's outbox -> the host's has none
        bd = self.project("b")
        self.seed_pending(url_ts=NOW - 601, projects=("a", "b"))
        cmds.gauth_sweep(NOW)
        self.assertEqual(self.pending(), {})
        self.assertEqual([(r["content"], r["private"]) for r in self.ireplies()],
                         [(f"ℹ️ gauth for {name} timed out; run /gauth again", True) for name in ("a", "b")])
        self.assertEqual(self.outbox(bd), [])
        for name, d in (("a", self.pd), ("b", bd)):
            self.assertEqual([(a["target"], a["result"]) for a in self.audit(d)], [(f"{name}:gauth", "timed out")])

    def test_a_fresh_gauth_is_left_alone(self):
        self.seed_pending(url_ts=NOW - 100)
        cmds.gauth_sweep(NOW)
        self.assertNotIn(("close", "a"), self.g.calls)
        self.assertIn("a", self.pending())

    def test_one_bad_record_never_stops_the_others(self):
        self.seed_pending(url_ts=NOW - 601, projects=("../x", "a"))
        cmds.gauth_sweep(NOW)
        self.assertEqual(self.pending(), {})
        self.assertEqual([c for c in self.g.calls if c[0] == "close"], [("close", "a")])

    def test_nothing_pending_makes_nothing(self):
        cmds.gauth_sweep(NOW)
        self.assertFalse(tc_env.shared_dir().exists())


class Commands(Base):
    def test_slash_modal_read_rejected_are_handled_by_the_controls_step(self):
        # mutation: delete the routing branch in consume_events -> these fall to the click audit and the results differ
        self.event(self.slash("pause"))
        self.event({"type": "read", "what": "/status", "user": "U1", "ts": NOW})
        self.event({"type": "rejected", "what": "/pause", "user": "EVIL", "ts": NOW})
        self.event({"type": "modal", "form": "idea", "fields": {"title": "T", "text": "d"}, "user": "U1", "ts": NOW})
        with mock.patch.object(cmds.ideas, "add"):
            self.consume()
        self.assertEqual(self.results(), ["queued", "answered", "rejected", "idea added"])
        self.assertEqual(self.lines, [("a", PAUSE)])

    def test_a_failing_new_project_event_audits_error_and_prints_only_the_class(self):
        # mutation: drop the except in _new_project -> the event raises and nothing is audited
        d = self.project(tc_env.HOST_PROJECT)
        err = io.StringIO()
        with mock.patch.object(cmds.newproject, "on_modal", side_effect=RuntimeError("SECRET-TEXT")), mock.patch("sys.stderr", err):
            ev = {"type": "modal", "form": "new-project", "fields": {"name": "np1"}, "user": "U1", "ts": NOW}
            result = cmds.handle_event(tc_env.HOST_PROJECT, d, ev, self.add, {"U1"})
        self.assertEqual(result, "error")
        self.assertIn("RuntimeError", err.getvalue())
        self.assertNotIn("SECRET-TEXT", err.getvalue())
        last = json.loads((d / "audit.jsonl").read_text().splitlines()[-1])
        self.assertEqual((last["target"], last["result"]), ("np1:new-project", "error"))

    def test_slash_pause_and_resume(self):
        self.send(self.slash("pause"))
        self.send(self.slash("resume"))
        self.assertEqual(self.lines, [("a", PAUSE), ("a", RESUME)])
        self.assertEqual([(a["target"], a["result"]) for a in self.audit()], [("a:pause", "queued"), ("a:resume", "queued")])

    def test_a_slash_pause_with_no_lead_says_so(self):
        def nobody(p, t):
            raise dc.NoLead()
        self.send(self.slash("pause"), add=nobody)
        self.assertEqual(self.results(), ["no lead running"])

    def test_ideas_with_no_lead_is_audited_and_closed(self):
        # mutation: leave the request open -> expire posts "the lead didn't answer /ideas"
        def nobody(p, t):
            raise dc.NoLead()
        self.send(self.slash("ideas", bridge="a"), add=nobody)
        self.assertEqual([(a["target"], a["result"]) for a in self.audit()], [("ideas:a", "no lead running")])
        reqs = [json.loads(f.read_text()) for f in (tc_env.shared_dir() / "ideas").glob("req-*.json")]
        self.assertEqual([r["state"] for r in reqs], ["closed"])
        self.assertEqual(cmds.discord_ideas.expire(NOW * 2), 0)
        self.assertEqual(self.outbox(), [])

    def test_ideas_refused_by_the_board_is_told_once_without_the_line(self):
        # mutation: quote the line in refuse() -> the text holds "tmux-ctl"; audit there whatever `held` -> two rows
        def refused(p, t):
            dc.refuse(p, t)
            raise dc.NoLead()
        self.send(self.slash("ideas", bridge="a"), add=refused)
        self.assertEqual([o["text"] for o in self.outbox()],
                         ["ℹ️ no lead is running, so /ideas was not sent; start one with `/lead restart`, then run /ideas again"])
        self.assertEqual([(a["user"], a["target"], a["result"]) for a in self.audit()], [("U1", "ideas:a", "no lead running")])
        self.assertEqual((self.requests(), cmds.discord_ideas.expire(NOW * 2)), (["closed"], 0))

    def test_ideas_that_fails_is_told_closed_and_audited(self):
        # mutation: drop the except in _ideas -> no post and no audit row
        def broken(p, t):
            raise OSError("disk gone")
        with contextlib.redirect_stderr(io.StringIO()):
            self.send(self.slash("ideas", bridge="a"), add=broken)
        self.assertEqual([o["text"] for o in self.outbox()],
                         ["ℹ️ /ideas was not sent: the board could not pass it to the lead; run it again, or ask the lead in this channel"])
        self.assertEqual([(a["target"], a["result"]) for a in self.audit()], [("ideas:a", "failed")])
        self.assertEqual((self.requests(), cmds.discord_ideas.expire(NOW * 2)), (["closed"], 0))

    def test_ideas_that_cannot_be_stored_is_told_and_audited(self):
        with mock.patch.object(cmds.discord_ideas, "_write", side_effect=OSError("disk full")), contextlib.redirect_stderr(io.StringIO()):
            self.send(self.slash("ideas", bridge="a"))
        self.assertEqual((len(self.outbox()), self.results(), self.lines), (1, ["failed"], []))

    def test_a_failing_handler_never_stops_the_step(self):
        # mutation: drop the try around handle_event -> the first event's error ends the step
        def add(p, t):
            if t == PAUSE:
                raise OSError("disk gone")
            self.lines.append((p, t))
        self.event(self.slash("pause"))
        self.event(self.slash("resume"))
        with contextlib.redirect_stderr(io.StringIO()):
            self.consume(add=add)
        self.assertEqual(self.lines, [("a", RESUME)])

    def test_modal_idea_and_new_spec(self):
        with mock.patch.object(cmds.ideas, "add") as add:
            self.event({"type": "modal", "form": "idea", "project": "a", "fields": {"title": "T  x", "text": "more\ndetail"}, "user": "U1", "ts": NOW})
            self.event({"type": "modal", "form": "new-spec", "project": "a", "fields": {"what": "do  it", "why": "b" * 400}, "user": "U1", "ts": NOW})
            self.consume()
        add.assert_called_once_with("a", "T x", detail="more\ndetail")
        self.assertEqual(self.lines, [("a", "[Discord] new spec request: do it — " + "b" * 300)])

    def test_read_and_rejected_audited(self):
        self.send({"type": "read", "what": "/status", "user": "U1", "ts": NOW})
        self.send({"type": "rejected", "what": "ab:x", "user": "EVIL", "ts": NOW})
        self.assertEqual(self.results(), ["answered", "rejected"])

    def test_ideas_stays_on_the_bots_own_project(self):
        # mutation: default the bridge to another bot -> the request file names that bot
        self.send(self.slash("ideas", bridge="a"))
        self.send(self.slash("ideas", project=None, bridge="a"))
        self.send(self.slash("ideas", project=None))
        reqs = [json.loads(f.read_text()) for f in (tc_env.shared_dir() / "ideas").glob("req-*.json")]
        self.assertEqual([(r["project"], r["bridge"], r["state"]) for r in reqs], [("a", "a", "open")] * 3)
        self.assertEqual([p for p, _ in self.lines], ["a"] * 3)
        self.assertEqual([(a["target"], a["result"]) for a in self.audit()], [("ideas:a", "asked"), ("ideas:all", "asked"), ("ideas:all", "asked")])

    def test_another_project_is_refused(self):
        # mutation: drop the check -> the pause line reaches beta
        self.project("beta")
        evs = [self.slash("pause", project="beta"), self.lead("restart", project="beta"), self.gauth(project="beta"),
               self.modal(project="beta"), self.slash("ideas", project="beta", bridge="a"), self.slash("ideas", project=None, bridge="beta"),
               {"type": "modal", "form": "idea", "project": "beta", "fields": {"title": "T"}, "user": "U1", "ts": NOW},
               {"type": "read", "what": "/status", "project": "beta", "user": "U1", "ts": NOW}]
        with mock.patch.object(cmds.ideas, "add") as add, mock.patch.object(cmds.discord_ideas, "request") as req:
            for ev in evs:
                self.send(ev)
        self.assertEqual((self.lines, self.runs, self.g.calls, self.ireplies()), ([], [], [], []))
        add.assert_not_called()
        req.assert_not_called()
        self.assertEqual(self.results(), ["refused: other project"] * len(evs))
        self.assertEqual(self.audit()[0]["target"], "beta:pause")

    def test_handle_event_defaults_project_and_audits_to_d(self):
        r = cmds.handle_event("a", self.pd, {"type": "slash", "command": "pause", "user": "U1", "ts": NOW}, self.add, {"U1"})
        self.assertEqual(self.lines, [("a", PAUSE)])
        self.assertEqual(r, "queued")
        self.assertEqual(self.results(), ["queued"])

    def test_a_project_nobody_knows_is_unknown(self):
        r = cmds.handle_event("nowhere", self.pd, self.lead(project="nowhere"), self.add, {"U1"}, run=self.fake_run)
        self.assertEqual(r, "unknown project")
        self.assertEqual(self.ireplies()[0]["content"], "ℹ️ unknown project")
        self.assertEqual(self.runs, [])


if __name__ == "__main__":
    unittest.main()
