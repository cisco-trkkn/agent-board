"""Stall watch D9 (spec docs/superpowers/specs/2026-11-26-stall-watch-design.md): while the lead's pane shows a usage-limit
line the watch sends no nudge, typed line or Escape, posts once, and restarts its counts when the line is gone. Fake
clock, shape-exact records, recorder seams; temp state dir (TC_STATE too)."""
import datetime
import json
import os
import signal
import sys
import tempfile
import unittest
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import discord_feed, notify, overview, watch  # noqa: E402

T0 = 1_800_000_000.0
MIN = 60
WHEN = "Nov 28 at 1pm (America/New_York)"


def agent(window, pane, state="working", spinner=False, tokens=None, tool_child=None, limit=None):
    return {"window": window, "pane": pane, "state": state, "state_s": None, "turn_s": None, "tool": None,
            "spinner": spinner, "tokens": tokens, "tool_child": tool_child, "limit": limit}


def project(agents, idle_s, runs=()):
    r = dict.fromkeys(overview.RECORD_KEYS)
    r.update({"project": "p", "path": "/p", "attached": True, "needs_you": [], "last_run": None, "alerts": [],
              "plan": {"name": "plan-a", "active": True, "done": 0, "total": 5, "in_progress": []},
              "lead": {"status": "ready", "last_active": 100.0, "idle_s": idle_s}, "artifacts": [], "epoch": 0,
              "spend_today": 0.0, "queue": True, "owned": [], "awake": True, "pace": None, "runs": list(runs),
              "agents": agents, "progress": {"tasks": "t0", "heads": "h0"}})
    return r


class Clock:
    def __init__(self):
        self.t = T0

    def __call__(self):
        return self.t


class LimitHoldTest(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.dir = Path(td.name)
        old = os.environ.get("TC_STATE")
        os.environ["TC_STATE"] = str(self.dir)
        self.addCleanup(lambda: os.environ.pop("TC_STATE") if old is None else os.environ.__setitem__("TC_STATE", old))
        caps = self.dir / "caps.json"
        caps.write_text(json.dumps({"caps": []}))
        self.clock = Clock()
        self.nudges, self.alerts, self.told, self.keys, self.kills = [], [], [], [], []
        self.make = lambda: watch.Watch(now=self.clock, nudge=lambda p, line: self.nudges.append(line), alert=self.alerts.append,
                                        tell=lambda pane, line: self.told.append(line) or True,
                                        keys=lambda pane, key: self.keys.append((pane, key)),
                                        kill=lambda pid, sig: self.kills.append((pid, sig)), state_dir=self.dir, caps_file=caps)
        self.w = self.make()
        self.start = None   # minute the lead pane started idling

    def at(self, minute, limited, runs=()):
        """The lead at its prompt (limited: showing the limit line), idle since minute 0; rev flat at 21.0k."""
        self.clock.t = T0 + minute * MIN
        lead = agent("claude", "%1", state="ready", limit=WHEN if limited else None)
        rev = agent("✦ rev", "%9", spinner=True, tokens="21.0k", tool_child=False)
        return self.w.observe({"projects": [project([lead, rev], idle_s=int(minute * MIN), runs=runs)]}, [])

    def holds(self):
        return [ev["text"] for ev in self.alerts if ev["kind"] == "limit_hold"]

    def test_nothing_typed_during_the_limit_then_counts_restart(self):
        for m in range(0, 41):
            self.at(m, limited=True)
        # mutation: _may_nudge always True and no hold check in _watch_stalls -> the lead_idle nudge at 15, the D2 nudge
        # and an Escape at 30: this fails
        self.assertEqual((self.nudges, self.keys, self.told), ([], [], []))
        self.assertEqual(self.holds(), [f"usage limit until {WHEN}; the watch holds its nudges"])
        self.assertEqual([ev["kind"] for ev in self.alerts if ev["kind"] == "stall"], [])
        self.at(41, limited=False)   # the line is gone: the held lead nudge goes at once (it wakes the lead)
        self.assertEqual(self.nudges, ["[Watch] you have been idle 41 min with 5 open tasks: continue the queue."])
        for m in range(42, 56):   # rev's flat stretch restarted at 41
            self.at(m, limited=False)
        self.assertEqual(len(self.nudges), 1)
        self.at(56, limited=False)
        self.assertEqual(self.nudges[1:], ["[Watch] teammate rev busy 15 min with no progress (↓ 21.0k tokens unchanged): check it."])
        for m in range(57, 71):
            self.at(m, limited=False)
        self.assertEqual(self.keys, [])
        self.at(71, limited=False)
        self.assertEqual(self.keys, [("%9", "Escape")])   # 30 min after the end, not after the start

    def test_one_post_per_hold_and_a_restart_does_not_post_again(self):
        for m in range(0, 10):
            self.at(m, limited=True)
        self.w = self.make()   # a board restart during the limit
        for m in range(10, 20):
            self.at(m, limited=True)
        # mutation: do not persist self.hold in watch.json -> a second post after the restart, this fails
        self.assertEqual(len(self.holds()), 1)
        self.assertEqual(self.nudges, [])

    def test_a_killed_run_is_not_reported_while_held(self):
        cmd = "node /usr/local/bin/npm test"
        run = {"window": "✦ rev", "pane": "%9", "pid": 700, "cmd": cmd, "elapsed_s": 2000, "cpu_s": 5.0, "pids": [700],
               "pcmds": [cmd]}
        for m in range(0, 5):
            self.at(m, limited=True, runs=[dict(run, elapsed_s=2000 + m * MIN)])
        self.assertIn((700, signal.SIGTERM), self.kills)   # the run watch still kills (not a nudge)
        # mutation: drop the _may_nudge gate in _after_kill -> the teammate line is typed during the limit, this fails
        self.assertEqual((self.told, self.nudges), ([], []))
        self.at(5, limited=False, runs=[])   # the line is gone: the held teammate line and lead nudge go at once
        self.assertEqual(len(self.told), 1)
        self.assertTrue(self.told[0].startswith("[Watch] killed node /usr/local/bin/npm test after "))
        self.assertTrue(any("killed rev's" in n for n in self.nudges))

    def lead_only(self, minute, when):
        self.clock.t = T0 + minute * MIN
        lead = agent("claude", "%1", state="ready", limit=when)
        self.w.observe({"projects": [project([lead], idle_s=int(minute * MIN))]}, [])

    def test_the_reset_time_passes_with_the_line_still_on_screen(self):
        when = datetime.datetime.fromtimestamp(T0 + 60 * MIN, datetime.timezone.utc).strftime("%b %d at %I%p (UTC)").replace(" at 0", " at ").replace("AM", "am").replace("PM", "pm")
        self.assertEqual(watch.reset_at(when, T0), T0 + 60 * MIN)
        for m in range(0, 60):
            self.lead_only(m, when)
        self.assertEqual(self.nudges, [])
        for m in range(60, 121):   # nobody wrote to the lead: its pane still shows the same line
            self.lead_only(m, when)
        # mutation: in _limits, never end an open hold at ends_at (only when the line is gone) -> no nudge, this fails
        self.assertEqual(self.nudges, ["[Watch] you have been idle 60 min with 5 open tasks: continue the queue."])
        self.assertEqual(len(self.holds()), 1)   # the stale line is not re-taken or re-posted

    def test_an_unparsed_reset_time_holds_at_most_60_min(self):
        for m in range(0, 60):
            self.lead_only(m, "soon")
        self.assertEqual(self.nudges, [])
        self.lead_only(60, "soon")
        # mutation: ends_at = None (no HOLD_CAP_S) for an unparsed time -> no nudge at 60, this fails
        self.assertEqual(self.nudges, ["[Watch] you have been idle 60 min with 5 open tasks: continue the queue."])
        self.lead_only(61, "soon")   # the line is still the lowest: re-taken, not re-posted
        self.assertIsNone(self.w.hold["p"]["ended_at"])
        self.assertEqual(len(self.holds()), 1)

    def test_a_new_line_after_the_reset_is_a_new_hold(self):
        self.lead_only(0, "soon")
        self.lead_only(1, None)
        self.assertNotIn("p", self.w.hold)
        self.lead_only(2, "later")
        self.assertEqual(len(self.holds()), 2)

    KILLED_RUN = {"window": "✦ rev", "pane": "%9", "pid": 700, "cmd": "node /usr/local/bin/npm test", "elapsed_s": 2000,
                  "cpu_s": 5.0, "pids": [700], "pcmds": ["node /usr/local/bin/npm test"]}

    def see(self, minute, limited, lead="ready", rev=None, runs=()):
        """One overview: the lead pane in state `lead`, rev as given (default: at its prompt, no spinner)."""
        self.clock.t = T0 + minute * MIN
        l = agent("claude", "%1", state=lead, limit=WHEN if limited else None)
        r = rev or agent("✦ rev", "%9", state="ready")
        self.w.observe({"projects": [project([l, r], idle_s=0, runs=runs)]}, [])

    def kill_during_a_limit(self, until):
        """An overdue run killed in the first minutes of a limit that holds to minute `until`; the lead is busy."""
        for m in range(0, 5):
            self.see(m, True, lead="working", runs=[dict(self.KILLED_RUN, elapsed_s=2000 + m * MIN)])
        self.assertIn((700, signal.SIGTERM), self.kills)
        for m in range(5, until):
            self.see(m, True, lead="working")

    def killed_nudges(self):
        return [n for n in self.nudges if "killed rev's" in n]

    def test_a_killed_run_does_not_expire_during_a_long_hold(self):
        self.kill_during_a_limit(200)   # far past KILLED_KEEP_S
        self.assertEqual((self.told, self.nudges), ([], []))
        self.w = self.make()   # a board restart inside the hold
        self.see(200, True, lead="working")
        # the limit ends while nothing can be delivered yet: the teammate has no prompt, the lead is busy
        for m in range(201, 205):
            self.see(m, False, lead="working", rev=agent("✦ rev", "%9", state="waiting"))
        self.assertEqual((self.told, self.killed_nudges()), ([], []))
        self.see(205, False)
        # mutation: expire a killed entry by killed_at alone, hold or not -> the entry is gone, nothing goes out, this fails
        self.assertEqual((len(self.told), len(self.killed_nudges())), (1, 1))

    def test_a_killed_run_still_expires_an_hour_after_the_hold(self):
        self.kill_during_a_limit(200)
        for m in range(200, 262):
            self.see(m, False, lead="working", rev=agent("✦ rev", "%9", state="waiting"))
        self.see(262, False)
        # mutation: never expire an entry that was once held -> the line goes out an hour late, this fails
        self.assertEqual((self.told, self.killed_nudges(), self.w.runs), ([], [], {}))

    def flat(self, tokens="21.0k"):
        return agent("✦ rev", "%9", spinner=True, tokens=tokens, tool_child=False)

    D3_LEAD = "[Watch] interrupted rev after 30 min with no progress: read its report or replace it."
    D3_TELL = "[Watch] you were interrupted after 30 min with no output: re-read your brief and report to the lead."

    def owe_the_lead(self):
        """Esc at 30, the line typed at 31 while the lead is busy: the lead's nudge is owed."""
        for m in range(0, 31):
            self.see(m, False, lead="working", rev=self.flat())
        self.see(31, False, lead="working")
        self.assertEqual((self.keys, self.told), ([("%9", "Escape")], [self.D3_TELL]))
        self.assertNotIn(self.D3_LEAD, self.nudges)

    def test_the_owed_teammate_nudge_does_not_expire_during_a_long_hold(self):
        self.owe_the_lead()
        for m in range(32, 200):
            self.see(m, True)
        self.assertEqual(self.nudges, [])
        self.w = self.make()   # a board restart inside the hold
        self.see(200, True)
        for m in range(201, 205):
            self.see(m, False, lead="working")
        self.see(205, False)
        self.see(206, False)
        # mutation: expire an owed nudge by the time of the interrupt alone, hold or not -> dropped at 201, this fails
        self.assertEqual(self.nudges.count(self.D3_LEAD), 1)

    def test_the_owed_teammate_nudge_still_expires_an_hour_after_the_hold(self):
        self.owe_the_lead()
        for m in range(32, 200):
            self.see(m, True)
        for m in range(200, 262):
            self.see(m, False, lead="working")
        self.see(262, False)
        self.assertNotIn(self.D3_LEAD, self.nudges)
        self.assertEqual(self.w.stall, {})

    def waiting_for_the_end(self):
        """A killed run and an owed nudge, both waiting on a hold that opened at 32."""
        for m in range(0, 31):
            self.see(m, False, lead="working", rev=self.flat(), runs=[dict(self.KILLED_RUN, elapsed_s=2000 + m * MIN)])
        self.see(31, False, lead="working")
        self.see(32, True, lead="working")
        self.assertEqual((len(self.w.runs), [k for k in self.w.stall if "stall-nudge" in k]), (1, ["p\tstall-nudge\t%9"]))
        self.told.clear()
        self.w.runs[next(iter(self.w.runs))].update(told=None, nudged_at=None)   # nothing of the killed run delivered yet
        self.nudges.clear()

    def test_a_board_that_slept_through_the_end_still_delivers_both(self):
        for limited_on_wake in (False, True):   # the line is gone, or still on screen past its reset time
            with self.subTest(limited_on_wake=limited_on_wake):
                self.setUp()
                self.waiting_for_the_end()
                if limited_on_wake:
                    self.w.hold["p"]["ends_at"] = T0 + 100 * MIN
                self.see(500, limited_on_wake, lead="working", rev=agent("✦ rev", "%9", state="waiting"))
                self.see(503, limited_on_wake)
                # mutation: age the entries from the last overview that saw the hold -> both expired at 500, this fails
                self.assertEqual((len(self.told), len(self.killed_nudges()), self.nudges.count(self.D3_LEAD)), (1, 1, 1))

    def stall_texts(self):
        return [ev["text"] for ev in self.alerts if ev["kind"] == "stall"]

    def test_a_hold_reports_an_interrupt_that_was_not_reported_yet(self):
        for m in range(0, 31):
            self.see(m, False, lead="working", rev=self.flat())
        for m in range(31, 100):   # the limit starts before rev is back at its prompt
            self.see(m, True)
        self.assertEqual((self.told, self.nudges), ([], []))
        # mutation: drop the entry with the other stretches of a held project -> the lead never learns of the Esc, this fails
        self.assertEqual(self.stall_texts()[1:], [self.D3_LEAD])
        self.see(100, False)
        self.see(101, False)
        self.assertEqual((self.nudges.count(self.D3_LEAD), self.told, self.keys), (1, [], [("%9", "Escape")]))

    def test_a_hold_says_nothing_more_after_did_not_respond(self):
        for m in range(0, 41):
            self.see(m, False, lead="working", rev=self.flat())
        for m in range(41, 50):
            self.see(m, True, rev=self.flat())
        self.assertEqual(self.stall_texts()[1:], ["rev did not respond to Esc"])
        self.assertEqual(self.w.stall, {})

    def test_a_hold_reports_the_lead_s_interrupt_and_types_nothing(self):
        def lead_flat(minute):
            self.clock.t = T0 + minute * MIN
            l = agent("claude", "%1", spinner=True, tokens="88.1k", tool_child=False)
            self.w.observe({"projects": [project([l], idle_s=0)]}, [])
        for m in range(0, 31):
            lead_flat(m)
        for m in range(31, 40):
            self.lead_only(m, WHEN)
        self.lead_only(40, None)
        self.assertEqual(self.stall_texts()[1:], ["[Watch] interrupted the lead after 30 min with no progress."])
        self.assertEqual((self.told, self.keys), ([], [("%1", "Escape")]))

    def test_kind_and_tier(self):
        self.assertIn("limit_hold", notify.KINDS)
        self.assertEqual(discord_feed.NOTIFY_TIERS["limit_hold"], "critical")



class ResetAtTest(unittest.TestCase):
    NY = ZoneInfo("America/New_York")

    def ts(self, *a, tz=None):
        return datetime.datetime(*a, tzinfo=tz or self.NY).timestamp()

    def test_the_real_line(self):
        since = self.ts(2026, 11, 26, 18, 0)
        # mutation: hour = int(h) (no am/pm) -> 1:00, this fails
        self.assertEqual(watch.reset_at("Nov 28 at 1pm (America/New_York)", since), self.ts(2026, 11, 28, 13, 0))

    def test_minutes_and_the_local_zone(self):
        since = datetime.datetime(2026, 11, 28, 9, 0).astimezone().timestamp()
        self.assertEqual(watch.reset_at("Nov 28 at 1:30pm", since), datetime.datetime(2026, 11, 28, 13, 30).astimezone().timestamp())

    def test_time_only_today_tomorrow_or_stale(self):
        self.assertEqual(watch.reset_at("1pm (America/New_York)", self.ts(2026, 11, 28, 9, 0)), self.ts(2026, 11, 28, 13, 0))
        self.assertEqual(watch.reset_at("1am (America/New_York)", self.ts(2026, 11, 28, 23, 0)), self.ts(2026, 11, 29, 1, 0))
        self.assertEqual(watch.reset_at("1pm (America/New_York)", self.ts(2026, 11, 28, 15, 0)), self.ts(2026, 11, 28, 13, 0))

    def test_a_date_across_new_year(self):
        self.assertEqual(watch.reset_at("Jan 2 at 9am (UTC)", self.ts(2026, 12, 30, 12, 0, tz=datetime.timezone.utc)),
                         self.ts(2027, 1, 2, 9, 0, tz=datetime.timezone.utc))

    def test_unparsed(self):
        for when in ("soon", "Foo 3 at 1pm", "Nov 28 at 1pm (Mars/Olympus)", "Feb 30 at 1pm (UTC)", ""):
            self.assertIsNone(watch.reset_at(when, self.ts(2026, 11, 28, 9, 0)), when)


if __name__ == "__main__":
    unittest.main()
