# tier: fast
"""notify plan_done: only a live list is announced, and a named plan once per board process. On 2026-12-22 the same
finished plan reached Discord three times: each time the lead's live list vanished, the view fell back to the plan's
.md.tasks.json (active False, 12/12) and the condition counted as new."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import notify  # noqa: E402

NAME = "2026-12-22-engine-step-table"


def plan(done, total=12, active=True, name=NAME):
    return {"name": name, "active": active, "done": done, "total": total}


FILE = plan(12, active=False)
NONE = {"name": "", "active": False, "done": 0, "total": 0}


class PlanDoneTest(unittest.TestCase):
    def setUp(self):
        self.t = 1000.0
        self.n = notify.Notifier(enabled=False, sinks=[], now=lambda: self.t)

    def see(self, p):
        """One overview, past RATE_S so that only the latch can hold an event back; the plan_done texts it gave."""
        self.t += notify.RATE_S + 1
        return [e["text"] for e in self.n.observe({"projects": [{"project": "p", "plan": p}]}) if e["kind"] == "plan_done"]

    # mutation: drop the active check in conditions -> the last file view fires
    def test_file_view_live_list_file_view_is_silent(self):
        self.assertEqual(self.see(FILE), [])
        self.assertEqual(self.see(plan(0, total=2)), [])
        self.assertEqual(self.see(FILE), [])

    # mutation: drop the active check in conditions -> the file view after an unfinished list fires
    def test_a_plan_read_from_a_file_is_never_announced(self):
        self.see(NONE)
        self.assertEqual(self.see(FILE), [])
        self.see(NONE)
        self.assertEqual(self.see(FILE), [])

    # mutation: never add to _announced on an event -> the returning list fires again
    def test_a_live_list_that_finishes_is_announced_once(self):
        self.see(plan(11))
        self.assertEqual(self.see(plan(12)), [f"{NAME} · 12/12 done"])
        for p in (FILE, plan(12), NONE, plan(12), plan(12, total=13), plan(13, total=13)):
            self.assertEqual(self.see(p), [], p)

    # mutation: key _announced by project alone -> the second plan is silent
    def test_a_second_plan_is_announced(self):
        self.see(plan(11))
        self.assertEqual(len(self.see(plan(12))), 1)
        self.assertEqual(self.see(plan(3, total=3, name="other")), ["other · 3/3 done"])

    # mutation: drop the add in the seed branch -> the returning list fires
    def test_a_plan_finished_at_first_sight_counts_as_announced(self):
        for first in (plan(12), FILE):
            with self.subTest(active=first["active"]):
                self.setUp()
                self.assertEqual(self.see(first), [])
                self.see(NONE)
                self.assertEqual(self.see(plan(12)), [])

    # mutation: record the empty name too -> the second finish is silent
    def test_a_list_with_no_name_fires_each_time_it_reappears(self):
        self.see(NONE)
        self.assertEqual(len(self.see(plan(12, name=""))), 1)
        self.see(NONE)
        self.assertEqual(len(self.see(plan(12, name=""))), 1)


if __name__ == "__main__":
    unittest.main()
