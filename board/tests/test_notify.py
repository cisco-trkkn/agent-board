# tier: fast
"""notify.conditions: the events the board still raises. The idle and night-watch kinds are gone (spec
2026-12-04-s1-engine-owns-panes-design.md: the engine's watchdog rules replace them), but for weekly_pace, which has no
watchdog rule and stays, queue mode only."""
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import discord_feed, notify  # noqa: E402

GONE = ("lead_idle", "teammate_silent", "teammate_gone", "awake_dropped", "run_overdue", "stall", "standstill")


class ConditionsTest(unittest.TestCase):
    def test_a_record_that_met_every_removed_condition_yields_only_the_kept_kinds(self):
        rec = {"project": "p", "needs_you": [{"pane": "%1", "window": "claude"}],
               "plan": {"name": "plan-a", "done": 1, "total": 3},
               "last_run": {"id": "r1", "exit": 1, "cmd": "make test"},
               "lead": {"status": "ready", "idle_s": 100000},
               "queue": True, "awake": False, "pace": {"used": 90, "elapsed": 10},
               "owned": [{"owner": "gone", "task": "1", "window": False, "dead": False, "ready_s": None},
                         {"owner": "quiet", "task": "2", "window": True, "dead": False, "ready_s": 100000}],
               "alerts": [{"kind": "context", "context_pct": 85}, {"kind": "failing", "fail_streak": 3},
                          {"kind": "stuck", "turn_s": 3600, "quiet_s": 1800}, {"kind": "total", "label": "$9"}]}
        got = [c["kind"] for c in notify.conditions({"projects": [rec]})]
        self.assertEqual(got, ["needs_you", "test_failed", "weekly_pace", "context", "failing", "stuck", "usage"])

    def test_a_finished_plan_is_still_an_event(self):
        rec = {"project": "p", "plan": {"name": "plan-a", "active": True, "done": 3, "total": 3}}
        self.assertEqual([c["kind"] for c in notify.conditions({"projects": [rec]})], ["plan_done"])

    # mutation: compare with >= -> the 65 case fails; drop the queue gate -> the last one fails
    def test_weekly_pace_over_15_points_in_queue_mode_only(self):
        kinds = lambda used, queue=True: [(c["kind"], c["key"]) for c in notify.conditions(
            {"projects": [{"project": "p", "queue": queue, "pace": {"used": used, "elapsed": 50.0}}]})]
        self.assertEqual(kinds(65), [])
        self.assertEqual(kinds(65.1), [("weekly_pace", "seven_day")])
        self.assertEqual(kinds(90, queue=False), [])
        self.assertIn("weekly_pace", notify.KINDS)
        self.assertEqual(discord_feed.NOTIFY_TIERS["weekly_pace"], "critical")

    def test_kinds_drops_the_removed_events(self):
        self.assertEqual([k for k in GONE if k in notify.KINDS], [])


if __name__ == "__main__":
    unittest.main()
