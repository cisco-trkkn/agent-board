"""Stall watch (spec docs/superpowers/specs/2026-11-26-stall-watch-design.md): fake clock, shape-exact overview records
(RECORD_KEYS) built here, recorder seams for nudge, alert, tell and keys. Every test runs in a temp state dir (TC_STATE too)."""
import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import discord_feed, notify, overview, watch  # noqa: E402

T0 = 1_800_000_000.0
MIN = 60


def agent(window, pane, state="working", spinner=True, tokens="21.0k", tool_child=False):
    return {"window": window, "pane": pane, "state": state, "state_s": None, "turn_s": None, "tool": None,
            "spinner": spinner, "tokens": tokens if spinner else None, "tool_child": tool_child if spinner else None}


def project(agents, name="p", queue=True, progress=None, last_run=None, total=3, done=1):
    r = dict.fromkeys(overview.RECORD_KEYS)
    r.update({"project": name, "path": f"/{name}", "attached": True, "needs_you": [], "last_run": last_run, "alerts": [],
              "plan": {"name": "plan-a", "active": True, "done": done, "total": total, "in_progress": []},
              "lead": {"status": "working", "last_active": 100.0, "idle_s": 0}, "artifacts": [], "epoch": 0,
              "spend_today": 0.0, "queue": queue, "owned": [], "awake": True, "pace": None, "runs": [], "agents": agents,
              "progress": (progress or {"tasks": "t0", "heads": "h0"}) if queue else None})
    return r


def lead(state="ready", **kw):
    return agent("claude", "%1", state=state, spinner=kw.pop("spinner", False), **kw)


def rev(**kw):
    return agent("✦ rev", "%9", **kw)


class Clock:
    def __init__(self, t=T0):
        self.t = t

    def __call__(self):
        return self.t


class Base(unittest.TestCase):
    def setUp(self):
        self.td = tempfile.TemporaryDirectory()
        self.addCleanup(self.td.cleanup)
        self.dir = Path(self.td.name)
        old = os.environ.get("TC_STATE")
        os.environ["TC_STATE"] = str(self.dir)
        self.addCleanup(lambda: os.environ.pop("TC_STATE") if old is None else os.environ.__setitem__("TC_STATE", old))
        self.caps = self.dir / "run-caps.json"
        self.caps.write_text(json.dumps({"default_s": 900, "caps": []}))   # no "stall" key: the defaults
        self.clock = Clock()
        self.nudges, self.alerts, self.told, self.keys = [], [], [], []
        self.w = self.watch()

    def watch(self):
        return watch.Watch(now=self.clock, nudge=lambda p, line: self.nudges.append(line),
                           alert=lambda ev: self.alerts.append(ev), tell=lambda pane, line: self.told.append((pane, line)) or True,
                           keys=lambda pane, key: self.keys.append((pane, key)), state_dir=self.dir, caps_file=self.caps)

    def at(self, minutes, *agents, **kw):
        """One overview at T0 + minutes with the given agents (default: the lead ready, rev flat at 21.0k)."""
        self.clock.t = T0 + minutes * MIN
        return self.w.observe({"projects": [project(list(agents) or [lead(), rev()], **kw)]}, [])

    def run_minutes(self, until, step=1, **kw):
        for m in range(0, until + 1, step):
            self.at(m, **kw)

    def texts(self, kind="stall"):
        return [ev["text"] for ev in self.alerts if ev["kind"] == kind]


D2 = "[Watch] teammate rev busy 15 min with no progress (↓ 21.0k tokens unchanged): check it."
D3_TELL = "[Watch] you were interrupted after 30 min with no output: re-read your brief and report to the lead."
D3_LEAD = "[Watch] interrupted rev after 30 min with no progress: read its report or replace it."
D4_TELL = "[Watch] you were interrupted after 30 min with no output: continue the queue."
LEAD_CUT = "[Watch] interrupted the lead after 30 min with no progress."   # resumed: no line was typed


class TeammateWarnTest(Base):
    def test_one_nudge_and_one_alert_at_15_min_none_before_none_again(self):
        self.run_minutes(14)
        self.assertEqual((self.nudges, self.alerts), ([], []))
        self.run_minutes(20)
        # mutation: key the check on task owners (skip agents not in rec["owned"]) -> rev owns no task, no nudge, this fails
        self.assertEqual(self.nudges, [D2])
        self.assertEqual(self.texts(), [D2])
        self.assertEqual(self.alerts[0]["project"], "p")
        self.assertEqual(self.keys, [])

    def test_the_nudge_waits_for_the_lead_to_be_ready(self):
        for m in range(0, 17):
            self.at(m, lead(state="working"), rev())
        self.assertEqual((self.nudges, self.texts()), ([], [D2]))   # the alert does not wait
        self.at(17)
        self.assertEqual(self.nudges, [D2])

    def test_stall_kinds_are_critical_notify_kinds(self):
        for k in ("stall", "standstill"):
            self.assertIn(k, notify.KINDS)
            self.assertEqual(discord_feed.NOTIFY_TIERS[k], "critical")


class TeammateInterruptTest(Base):
    def test_one_escape_at_30_then_the_line_and_the_lead_nudge(self):
        self.run_minutes(29)
        self.assertEqual(self.keys, [])
        self.at(30)
        self.assertEqual(self.keys, [("%9", "Escape")])
        self.at(31)   # still drawn busy: nothing typed yet
        self.assertEqual(self.told, [])
        self.at(32, lead(), rev(state="ready", spinner=False))
        self.assertEqual(self.told, [("%9", D3_TELL)])
        self.assertEqual(self.nudges, [D2, D3_LEAD])
        self.assertIn(D3_LEAD, self.texts())
        self.at(33, lead(), rev(state="ready", spinner=False))
        self.assertEqual((len(self.told), len(self.nudges), len(self.keys)), (1, 2, 1))

    def test_still_flat_10_min_after_the_escape(self):
        self.run_minutes(39)
        # mutation: drop the esc_grace_s condition -> "did not respond" one overview after the Esc, this fails
        self.assertNotIn("rev did not respond to Esc", self.texts())
        self.at(40)
        self.assertEqual(self.texts()[-1], "rev did not respond to Esc")
        for m in range(41, 46):
            self.at(m)
        # mutation: drop the esc_at branch (an entry with esc_at goes through the warn/Esc path again) -> a second Escape, this fails
        self.assertEqual(self.keys, [("%9", "Escape")])
        self.assertEqual(self.texts().count("rev did not respond to Esc"), 1)
        self.assertEqual(self.told, [])
        self.assertLess(self.texts().index(D2), self.texts().index("rev did not respond to Esc"))
        for m in range(46, 200, 5):   # does nothing more, however long it stays flat
            self.at(m)
        self.assertEqual((len(self.keys), self.texts().count("rev did not respond to Esc")), (1, 1))

    def test_tokens_moving_at_20_min_reset_the_stretch(self):
        self.run_minutes(19)
        self.assertEqual(self.texts(), [D2])
        for m in range(20, 50):
            self.at(m, lead(), rev(tokens="22.4k"))
        # mutation: keep flat_since when tokens change -> an Escape at 30, this fails
        self.assertEqual(self.keys, [])
        self.assertEqual(self.texts()[-1], "[Watch] teammate rev busy 15 min with no progress (↓ 22.4k tokens unchanged): check it.")
        self.assertEqual(self.alerts[-1]["ts"], T0 + 35 * MIN)   # a fresh 15 min count from minute 20
        self.at(50, lead(), rev(tokens="22.4k"))
        self.assertEqual(self.keys, [("%9", "Escape")])


class BashChildTest(Base):
    def test_a_live_bash_child_is_the_run_watch_case(self):
        for m in range(0, 41):
            self.at(m, lead(), rev(tool_child=True))
        # mutation: ignore tool_child (flat = spinner live and tokens unchanged) -> an alert at 15 and an Escape at 30, this fails
        self.assertEqual((self.alerts, self.nudges, self.keys), ([], [], []))

    def test_an_unknown_child_is_not_flat(self):
        for m in range(0, 41):
            self.at(m, lead(), rev(tool_child=None))   # no process sample
        self.assertEqual((self.alerts, self.keys), ([], []))


class LeadStallTest(Base):
    def lead_busy(self, state="working"):
        return lead(state=state, spinner=state != "ready", tokens="88.1k")

    def test_discord_only_at_15_then_escape_and_the_d4_line(self):
        for m in range(0, 30):
            self.at(m, self.lead_busy())
        self.assertEqual(self.texts(), ["[Watch] lead busy 15 min with no progress (↓ 88.1k tokens unchanged)."])
        self.assertEqual(self.nudges, [])
        self.at(30, self.lead_busy())
        self.assertEqual(self.keys, [("%1", "Escape")])
        self.at(31, self.lead_busy("ready"))
        self.assertEqual(self.told, [("%1", D4_TELL)])
        self.assertEqual(self.texts()[-1], "[Watch] interrupted the lead after 30 min with no progress: told it to continue the queue.")
        # mutation: in _after_esc set st["nudge"] = text for the lead too -> the lead is nudged about itself, this fails
        self.assertEqual(self.nudges, [])


class RestartTest(Base):
    def test_a_board_restart_at_20_min_keeps_the_stretch(self):
        self.run_minutes(20)
        self.w = self.watch()   # a new board process on the same state dir
        for m in range(21, 30):
            self.at(m)
        self.assertEqual(self.keys, [])
        self.at(30)
        # mutation: do not persist self.stall in watch.json -> the new Watch starts the stretch at 21, no Escape until 51, this fails
        self.assertEqual(self.keys, [("%9", "Escape")])
        self.assertEqual(self.nudges, [D2])   # not nudged a second time after the restart


class OutsideQueueTest(Base):
    def test_only_the_discord_alert(self):
        self.run_minutes(40, queue=False)
        # mutation: drop the queue check on the Escape -> an Escape at 30, this fails
        self.assertEqual(self.texts(), [D2])
        self.assertEqual((self.nudges, self.keys, self.told), ([], [], []))


class StandstillTest(Base):
    def still(self, minutes, **kw):
        return self.at(minutes, lead(), rev(spinner=False), **kw)

    def test_posts_at_60_and_120(self):
        for m in range(0, 121, 5):
            self.still(m)
        self.assertEqual(self.texts("standstill"), ["nothing has moved for 60 min (2 open tasks; lead working)",
                                                    "nothing has moved for 120 min (2 open tasks; lead working)"])
        self.assertEqual(self.alerts[0]["project"], "p")   # the feed line reads `p: nothing has moved …`

    def test_a_change_at_70_means_no_post_at_120(self):
        for m in range(0, 66, 5):
            self.still(m)
        self.at(70, lead(), rev(spinner=True, tokens="3.0k", tool_child=True))   # a token count moved
        for m in range(75, 126, 5):
            self.still(m)
        # mutation: leave moved_at alone when the signature changes -> a second post at 120, this fails
        self.assertEqual(self.texts("standstill"), ["nothing has moved for 60 min (2 open tasks; lead working)"])

    def test_each_signal_counts_as_movement(self):
        for kw in ({"progress": {"tasks": "t1", "heads": "h0"}}, {"progress": {"tasks": "t0", "heads": "h1"}},
                   {"last_run": {"id": "r1", "exit": None}}):
            with self.subTest(kw=kw):
                self.alerts.clear()
                self.w = self.watch()
                for m in range(0, 31, 5):
                    self.still(m)
                for m in range(35, 100, 5):
                    self.still(m, **kw)
                # the change at 35 restarts the hour: no post before 95
                self.assertEqual(self.texts("standstill"), ["nothing has moved for 60 min (2 open tasks; lead working)"])
                self.assertEqual(self.alerts[0]["ts"], T0 + 95 * MIN)

    def test_a_quiet_engine_posts_nothing_and_the_hour_restarts_after_it(self):
        def quiet(m, on):
            self.clock.t = T0 + m * MIN
            r = project([lead(), rev(spinner=False)])
            r["engine_quiet"] = on
            self.w.observe({"projects": [r]}, [])

        for m in range(0, 31, 5):
            quiet(m, False)
        for m in range(35, 481, 5):
            quiet(m, True)   # paused or stopped by the user for hours
        # mutation: drop the engine_quiet check before _standstill -> a post every hour, this fails
        self.assertEqual(self.texts("standstill"), [])
        for m in range(485, 541, 5):
            quiet(m, False)
        # mutation: keep self.moved through the quiet stretch -> a post at 485, this fails
        self.assertEqual(self.texts("standstill"), [])
        quiet(545, False)
        self.assertEqual(self.texts("standstill"), ["nothing has moved for 60 min (2 open tasks; lead working)"])

    def test_not_outside_queue_mode(self):
        for m in range(0, 121, 5):
            self.still(m, queue=False)
        self.assertEqual(self.texts("standstill"), [])


class ThresholdTest(Base):
    def test_a_stall_key_sets_the_thresholds(self):
        self.caps.write_text(json.dumps({"caps": [], "stall": {"warn_s": 120, "interrupt_s": 300}}))
        self.assertEqual(watch.load_stall(self.caps), {"warn_s": 120, "interrupt_s": 300, "esc_grace_s": 600, "standstill_s": 3600})
        self.run_minutes(6)
        self.assertEqual(self.texts()[0], "[Watch] teammate rev busy 2 min with no progress (↓ 21.0k tokens unchanged): check it.")
        self.assertEqual(self.keys, [("%9", "Escape")])

    def test_missing_key_and_bad_file_fall_back(self):
        self.assertEqual(watch.load_stall(self.caps), watch.STALL_DEFAULTS)
        bad = self.dir / "bad.json"
        bad.write_text("{nope")
        self.assertEqual(watch.load_stall(bad), watch.STALL_DEFAULTS)
        self.assertEqual(watch.load_stall(self.dir / "absent.json"), watch.STALL_DEFAULTS)

    def test_the_repo_file_carries_the_defaults(self):
        self.assertEqual(json.loads(watch.CAPS_FILE.read_text())["stall"], watch.STALL_DEFAULTS)


def idle_rev(state="ready"):
    return rev(state=state, spinner=False)


class TokenlessSpinnerTest(Base):
    """A live spinner with no token count (a task label cut off before it) says nothing about progress."""

    def test_it_is_never_flat(self):
        for m in range(0, 46):
            self.at(m, lead(), rev(tokens=None))
        # mutation: let tokens None start a stretch -> an alert at 15 and an Escape at 30, this fails
        self.assertEqual((self.alerts, self.nudges, self.keys, self.w.stall), ([], [], [], {}))

    def test_it_ends_a_stretch(self):
        self.run_minutes(10)
        self.at(11, lead(), rev(tokens=None))
        for m in range(12, 27):
            self.at(m)
        # mutation: leave the entry alone on a tokenless sample -> a warning at 15, this fails
        self.assertEqual((self.texts(), self.keys), ([], []))
        self.at(27)
        self.assertEqual(self.texts(), [D2])

    def test_after_the_escape_it_is_not_a_resume(self):
        self.run_minutes(30)
        for m in range(31, 34):
            self.at(m, lead(), rev(tokens=None))
        # mutation: read a changed count of None as resumed -> the interrupt is reported at 31, this fails
        self.assertEqual((self.texts(), self.told), ([D2], []))
        self.at(34, lead(), idle_rev())
        self.assertEqual(self.told, [("%9", D3_TELL)])
        self.assertEqual((self.nudges, self.texts()), ([D2, D3_LEAD], [D2, D3_LEAD]))

    def test_a_teammate_still_without_a_count_at_the_grace_gets_the_interrupt_report(self):
        self.run_minutes(30)
        for m in range(31, 61):
            self.at(m, lead(), rev(tokens=None))
        self.assertEqual((self.texts(), self.nudges, self.told), ([D2, D3_LEAD], [D2, D3_LEAD], []))
        self.assertEqual(self.alerts[-1]["ts"], T0 + 40 * MIN)
        self.assertEqual(self.keys, [("%9", "Escape")])

    def test_a_lead_still_without_a_count_at_the_grace_did_not_respond(self):
        for m in range(0, 31):
            self.at(m, lead(state="working", spinner=True, tokens="88.1k"))
        for m in range(31, 61):
            self.at(m, lead(state="working", spinner=True, tokens=None))
        self.assertEqual(self.texts()[1:], ["lead did not respond to Esc"])
        self.assertEqual(self.alerts[-1]["ts"], T0 + 40 * MIN)
        self.assertEqual(self.keys, [("%1", "Escape")])


class ResumedAfterEscTest(Base):
    """A live spinner with another token count after the Esc ends the interrupted stretch."""

    def test_a_second_hang_after_the_interrupt_is_warned_at_its_own_15_min(self):
        self.run_minutes(30)
        for m in range(31, 61):
            self.at(m, lead(), rev(tokens="30.0k"))
        second = "[Watch] teammate rev busy 15 min with no progress (↓ 30.0k tokens unchanged): check it."
        # mutation: keep the entry on a changed count (every esc_at entry goes to _after_esc) -> no second warning, this fails
        self.assertEqual(self.nudges, [D2, D3_LEAD, second])
        self.assertEqual(self.texts(), [D2, D3_LEAD, second])
        self.assertEqual(self.alerts[-1]["ts"], T0 + 46 * MIN)   # the new stretch counts from the first changed sample
        self.assertEqual(self.keys, [("%9", "Escape")])
        self.at(61, lead(), rev(tokens="30.0k"))
        self.assertEqual(self.keys, [("%9", "Escape")] * 2)
        self.assertEqual(self.told, [])

    def test_a_pane_that_resumed_and_finished_is_never_typed_into(self):
        self.run_minutes(30)
        for m in range(31, 70):
            self.at(m, lead(), rev(tokens=f"{m}.0k"))
        for m in range(70, 90):
            self.at(m, lead(), idle_rev())
        self.assertEqual(self.told, [])
        self.assertEqual(self.nudges, [D2, D3_LEAD])
        self.assertEqual(self.texts(), [D2, D3_LEAD])
        self.assertEqual(self.alerts[-1]["ts"], T0 + 31 * MIN)

    def test_a_resumed_pane_running_a_bash_command_ends_the_stretch_too(self):
        self.run_minutes(30)
        self.at(31, lead(), rev(tokens="30.0k", tool_child=True))
        self.at(32, lead(), idle_rev())
        self.assertEqual((self.told, self.nudges), ([], [D2, D3_LEAD]))

    def test_the_interrupt_nudge_waits_for_the_lead_through_a_new_stretch_and_a_restart(self):
        self.run_minutes(30)
        for m in range(31, 40):
            self.at(m, lead(state="working"), rev(tokens="30.0k"))
        self.w = self.watch()
        for m in range(40, 45):
            self.at(m, lead(state="working"), idle_rev())   # the new stretch is over too: the nudge is still owed
        self.assertEqual((self.nudges, self.told), ([D2], []))
        self.at(45, lead(), idle_rev())
        self.at(46, lead(), idle_rev())
        self.assertEqual(self.nudges, [D2, D3_LEAD])
        self.assertEqual(self.w.stall, {})

    def test_a_resume_after_did_not_respond_still_reports_the_interrupt(self):
        self.run_minutes(44)
        self.at(45, lead(), rev(tokens="30.0k"))
        self.at(46, lead(), rev(tokens="31.0k"))
        want = [D2, "rev did not respond to Esc", D3_LEAD]
        self.assertEqual((self.texts(), self.nudges, self.told), (want, [D2, D3_LEAD], []))

    def test_a_resume_after_the_interrupt_report_says_nothing_more(self):
        self.run_minutes(30)
        for m in range(31, 45):
            self.at(m, lead(), idle_rev(state="waiting"))
        self.at(45, lead(), rev(tokens="30.0k"))
        self.assertEqual((self.texts(), self.nudges), ([D2, D3_LEAD], [D2, D3_LEAD]))

    def test_the_interrupt_nudge_survives_the_teammate_window_closing(self):
        self.run_minutes(30)
        self.at(31, lead(state="working"), rev(tokens="30.0k"))
        self.at(32, lead(state="working"))   # rev is gone
        self.assertEqual(self.nudges, [D2])
        self.at(33, lead())
        self.assertEqual(self.nudges, [D2, D3_LEAD])
        self.assertEqual(self.w.stall, {})

    def test_the_interrupt_nudge_is_dropped_when_its_project_closes(self):
        self.run_minutes(30)
        self.at(31, lead(state="working"), rev(tokens="30.0k"))
        self.clock.t = T0 + 32 * MIN
        self.w.observe({"projects": []}, [])
        self.at(33, lead(), idle_rev())
        self.assertNotIn(D3_LEAD, self.nudges)

    def test_the_interrupt_nudge_replaces_an_unsent_warning(self):
        self.w.tell = lambda pane, line: False
        for m in range(0, 31):
            self.at(m, lead(state="working"), rev())
        for m in range(31, 41):
            self.at(m, lead(state="working"), idle_rev(state="waiting"))
        self.at(41, lead(), idle_rev(state="waiting"))
        self.at(42, lead(), idle_rev(state="waiting"))
        self.assertEqual(self.nudges, [D3_LEAD])

    def test_an_owed_nudge_expires_after_an_hour(self):
        self.run_minutes(30)
        for m in range(31, 100):
            self.at(m, lead(state="working"), idle_rev() if m > 31 else rev(tokens="30.0k"))
        self.at(100, lead(), idle_rev())
        self.assertEqual((self.nudges, self.told, self.w.stall), ([D2], [], {}))

    def test_a_resumed_lead_gets_the_short_alert_only(self):
        for m in range(0, 31):
            self.at(m, lead(state="working", spinner=True, tokens="88.1k"))
        self.at(31, lead(state="working", spinner=True, tokens="90.0k"))
        for m in range(32, 45):
            self.at(m, lead())
        self.assertEqual(self.texts()[-1], LEAD_CUT)
        self.assertEqual(len(self.texts()), 2)
        self.assertEqual((self.nudges, self.told), ([], []))


class HeldLineTest(Base):
    """The typed line cannot go in: after esc_grace_s the interrupt is reported without it."""

    def hold_line(self, raises=False):
        self.tries = []

        def tell(pane, line):
            self.tries.append(self.clock.t)
            if raises:
                raise RuntimeError("capture failed")
            return False
        self.w.tell = tell

    def after_esc(self, first, last, pane=None):
        for m in range(first, last + 1):
            self.at(m, lead(), pane or idle_rev())

    def check_reported_once_at_40(self):
        self.run_minutes(30)
        self.after_esc(31, 39)
        self.assertEqual((self.nudges, self.texts()), ([D2], [D2]))
        self.after_esc(40, 40)
        # mutation: report only when tell succeeds -> nothing is ever said about the interrupt, this fails
        self.assertEqual((self.nudges, self.texts()), ([D2, D3_LEAD], [D2, D3_LEAD]))
        n = len(self.tries)
        self.w.tell = lambda pane, line: self.told.append((pane, line)) or True   # the input is free again: too late
        self.after_esc(41, 120)
        self.assertEqual((len(self.tries), self.told), (n, []))
        self.assertEqual((self.nudges, self.texts()), ([D2, D3_LEAD], [D2, D3_LEAD]))
        self.assertEqual(self.keys, [("%9", "Escape")])

    def test_tell_returns_false(self):
        self.hold_line()
        self.check_reported_once_at_40()
        self.assertEqual(self.tries[0], T0 + 31 * MIN)

    def test_tell_raises(self):
        self.hold_line(raises=True)
        self.check_reported_once_at_40()

    def test_a_pane_that_never_gets_ready(self):
        self.run_minutes(30)
        self.after_esc(31, 80, idle_rev(state="waiting"))
        self.assertEqual((self.nudges, self.texts(), self.told), ([D2, D3_LEAD], [D2, D3_LEAD], []))
        self.assertEqual(self.alerts[-1]["ts"], T0 + 40 * MIN)

    def test_a_line_held_a_few_minutes_still_goes_in(self):
        self.hold_line()
        self.run_minutes(30)
        self.after_esc(31, 34)
        self.w.tell = lambda pane, line: self.told.append((pane, line)) or True
        self.after_esc(35, 60)
        self.assertEqual(self.told, [("%9", D3_TELL)])
        self.assertEqual((self.nudges, self.texts()), ([D2, D3_LEAD], [D2, D3_LEAD]))

    def test_nothing_is_typed_when_the_board_comes_back_after_the_grace(self):
        self.run_minutes(30)
        self.w = self.watch()
        self.at(120, lead(), idle_rev())
        self.assertEqual((self.told, self.nudges), ([], [D2, D3_LEAD]))

    def test_the_lead_gets_did_not_respond(self):
        self.hold_line()
        for m in range(0, 31):
            self.at(m, lead(state="working", spinner=True, tokens="88.1k"))
        for m in range(31, 40):
            self.at(m, lead())
        self.assertEqual(len(self.texts()), 1)
        for m in range(40, 90):
            self.at(m, lead())
        self.assertEqual(self.texts()[1:], ["lead did not respond to Esc"])
        self.assertEqual((self.nudges, len(self.tries)), ([], 10))   # one try an overview, 31 to 40


class PerPaneTest(Base):
    def test_a_flat_pane_is_detected_beside_a_ready_one_in_the_same_window(self):
        other = agent("✦ rev", "%10", state="ready", spinner=False)
        for m in range(0, 31):
            self.at(m, lead(), rev(), other)
        # mutation: key the entry by window only -> the two panes replace each other's entry, nothing happens, this fails
        self.assertEqual(self.nudges, [D2])
        self.assertEqual(self.keys, [("%9", "Escape")])

    def test_two_flat_panes_in_one_window_are_each_interrupted(self):
        for m in range(0, 31):
            self.at(m, lead(), rev(), agent("✦ rev", "%10", tokens="5.0k"))
        self.assertEqual(self.keys, [("%9", "Escape"), ("%10", "Escape")])

    def test_a_watch_json_with_the_old_key_shape_loads(self):
        (self.dir / "watch.json").write_text(json.dumps({"stall": {"p\tstall\t✦ rev": {
            "project": "p", "pane": "%9", "tokens": "21.0k", "flat_since": T0 - 20 * MIN, "warned_at": T0 - 5 * MIN,
            "nudge": None, "esc_at": None}}}))
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            self.run_minutes(15)
        self.assertNotIn("stall watch failed", err.getvalue())
        self.assertNotIn("p\tstall\t✦ rev", self.w.stall)
        self.assertEqual(self.texts(), [D2])


class GapTest(Base):
    """No overview for a while (the Mac slept, the board was down): the first one after it never warns and interrupts at
    once. The Escape comes at least interrupt_s - warn_s (15 min) after the warning."""

    def test_the_first_overview_after_a_gap_only_warns(self):
        self.at(0)
        self.at(1)
        self.at(181)   # longer than standstill_s too: that post goes out, the key does not
        warn = D2.replace("15 min", "181 min")
        # mutation: send the Escape on flat_s alone -> warning and Escape in this one pass, this fails
        self.assertEqual((self.texts(), self.nudges, self.keys), ([warn], [warn], []))
        self.assertEqual(self.texts("standstill"), ["nothing has moved for 181 min (2 open tasks; lead working)"])
        for m in range(182, 196):
            self.at(m)
        self.assertEqual(self.keys, [])
        self.at(196)
        self.assertEqual(self.keys, [("%9", "Escape")])

    def test_the_lead_too(self):
        busy = lead(state="working", spinner=True, tokens="88.1k")
        for m in (0, 1, 181):
            self.at(m, busy)
        self.assertEqual((self.texts(), self.keys), (["[Watch] lead busy 181 min with no progress (↓ 88.1k tokens unchanged)."], []))
        for m in range(182, 196):
            self.at(m, busy)
        self.assertEqual(self.keys, [])
        self.at(196, busy)
        self.assertEqual(self.keys, [("%1", "Escape")])

    def test_a_board_down_across_the_gap(self):
        self.run_minutes(1)
        self.w = self.watch()   # the entry comes from watch.json
        self.at(181)
        self.assertEqual((len(self.texts()), self.keys), (1, []))
        self.at(196)
        self.assertEqual(self.keys, [("%9", "Escape")])

    def test_a_late_warning_moves_the_escape(self):
        self.at(0)
        self.at(20)
        self.assertEqual(self.texts(), [D2.replace("15 min", "20 min")])
        for m in range(21, 35):
            self.at(m)
        # mutation: ask only for an earlier warning (warned_at < now) -> an Escape at 30, this fails
        self.assertEqual(self.keys, [])
        self.at(35)
        self.assertEqual(self.keys, [("%9", "Escape")])


class WaitingPaneTest(Base):
    """A pane the board reads as waiting (a dialog, a permission request) is never flat: an Escape there answers it."""

    def waiting(self):
        return (lead(state="waiting", spinner=True, tokens="88.1k"), rev(state="waiting"),
                agent("✦ rev2", "%10", state="waiting-on-lead", tokens="5.0k"))

    def test_never_flat(self):
        for m in range(0, 46):
            self.at(m, *self.waiting())
        # mutation: drop the state test from the flat rule (or name only "waiting") -> alerts at 15 and Escapes at 30, this fails
        self.assertEqual((self.texts(), self.nudges, self.keys, self.w.stall), ([], [], [], {}))

    def test_it_ends_a_stretch(self):
        self.run_minutes(10)
        self.at(11, lead(), rev(state="waiting"))
        for m in range(12, 27):
            self.at(m)
        self.assertEqual((self.texts(), self.keys), ([], []))
        self.at(27)
        self.assertEqual(self.texts(), [D2])

    def test_after_the_escape_it_is_not_still_flat(self):
        self.run_minutes(30)
        for m in range(31, 46):
            self.at(m, lead(), rev(state="waiting"))
        self.assertEqual((self.texts(), self.nudges, self.told), ([D2, D3_LEAD], [D2, D3_LEAD], []))
        self.assertEqual(self.keys, [("%9", "Escape")])


class NeverRaisesTest(Base):
    def test_a_failing_escape_and_a_malformed_agent(self):
        def boom(pane, key):
            raise RuntimeError("no server")
        self.w.keys = boom
        self.run_minutes(31)
        self.assertEqual(self.keys, [])
        self.at(32, {"window": "✦ odd"}, lead(), rev())   # an agent entry missing every field
        self.assertIn(D2, self.texts())

    def test_an_error_inside_the_stall_watch_does_not_leave_observe(self):
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            acts = self.at(0, {"window": "✦ odd", "spinner": True, "tool_child": False, "tokens": "1k"}, lead(), rev())   # flat, no pane id
        # mutation: drop the try around _watch_stalls -> observe raises KeyError, this fails
        self.assertEqual(acts, [])
        self.assertIn("watch: stall watch failed: KeyError", err.getvalue())


if __name__ == "__main__":
    unittest.main()
