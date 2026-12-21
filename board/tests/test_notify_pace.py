"""notify: the weekly pace latch (spec 2026-12-16-quiet-discord-pings-design.md). A weekly_pace ping at usage U is the
last until usage reaches U + PACE_STEP, even when the condition clears and comes back; a new 7-day window clears it."""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

import notify  # noqa: E402


def ov(pace):
    return {"projects": [{"project": "p", "queue": True, "owned": [], "awake": True, "pace": pace, "agents": []}]}


class PaceLatchTest(unittest.TestCase):
    def setUp(self):
        self.t = 1000.0
        self.n = notify.Notifier(enabled=False, sinks=[], now=lambda: self.t)
        self.pings = []

    def step(self, used, elapsed):
        self.t += 600   # past RATE_S: only the latch can hold a ping back
        pace = None if used is None else {"used": used, "elapsed": elapsed}
        self.pings += [e["text"] for e in self.n.observe(ov(pace)) if e["kind"] == "weekly_pace"]
        return len(self.pings)

    def test_flapping_margin_pings_once_per_15_points(self):
        # mutation: drop the _pace_due check in observe -> the 74% step pings, count 2 there, this fails
        self.step(None, None)                      # first overview: seed only
        self.assertEqual(self.step(72, 56), 1)     # margin 16: the first ping
        self.assertEqual(self.step(72, 58), 1)     # margin 14: the condition clears
        self.assertEqual(self.step(74, 58), 1)     # margin 16 again: 74 < 87, no ping
        self.assertEqual(self.step(74, 60), 1)
        self.assertEqual(self.step(80, 64), 1)     # margin 16: 80 < 87, no ping
        self.assertEqual(self.step(87, 70), 2)     # margin 17 and 87 >= 72 + 15: pings again, with no flap before it
        self.assertIn("87%", self.pings[-1])

    def test_a_new_week_clears_the_latch(self):
        # mutation: drop the week-rollover delete of self._pace in observe -> the new week's 40% never pings, this fails
        self.step(None, None)
        self.assertEqual(self.step(72, 56), 1)
        self.assertEqual(self.step(5, 1), 1)       # the window rolled over: usage and elapsed fell, margin 4
        self.assertEqual(self.step(40, 20), 2)     # margin 20 in the new week: pings although 40 < 87

    def test_ahead_of_pace_at_startup_seeds_the_latch(self):
        # mutation: drop the seed (self._pace[...] = ...) in the first-overview branch -> the 80% step pings, this fails
        self.step(72, 56)                          # first overview, already ahead: no ping, latch at 72
        self.assertEqual(self.step(72, 58), 0)
        self.assertEqual(self.step(80, 64), 0)     # 80 < 87
        self.assertEqual(self.step(87, 70), 1)

    def test_other_kinds_still_fire_once_per_appearance(self):
        # a kind other than weekly_pace still held: no second event (the edge rule is unchanged for it)
        o = {"projects": [{"project": "p", "needs_you": [{"pane": "%1", "window": "w"}]}]}
        self.n.observe({"projects": [{"project": "p"}]})
        self.t += 600
        self.assertEqual([e["kind"] for e in self.n.observe(o)], ["needs_you"])
        self.t += 600
        self.assertEqual(self.n.observe(o), [])


if __name__ == "__main__":
    unittest.main()
