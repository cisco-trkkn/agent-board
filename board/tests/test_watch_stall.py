"""Stall watch (spec docs/superpowers/specs/2026-11-26-stall-watch-design.md): fake clock, shape-exact overview records
(RECORD_KEYS) built here, recorder seams for nudge, alert, tell and keys. Every test runs in a temp state dir (TC_STATE too)."""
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
        self.run_minutes(45)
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


class NeverRaisesTest(Base):
    def test_a_failing_escape_and_a_malformed_agent(self):
        def boom(pane, key):
            raise RuntimeError("no server")
        self.w.keys = boom
        self.run_minutes(31)
        self.assertEqual(self.keys, [])
        self.at(32, {"window": "✦ odd"}, lead(), rev())   # an agent entry missing every field
        self.assertIn(D2, self.texts())


if __name__ == "__main__":
    unittest.main()
