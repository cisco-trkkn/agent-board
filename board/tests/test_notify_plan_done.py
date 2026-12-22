# tier: fast
"""notify plan_done: a named plan is announced once per board process, and a finish seen only in the plan's file only
when the same plan was seen live and unfinished before (Claude Code empties a finished list within seconds, the board
looks every 10 s). On 2026-12-22 the same finished plan reached Discord three times: each time the lead's live list
vanished, the view fell back to the plan's .md.tasks.json (active False, 12/12) and the condition counted as new."""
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

    # Follows session 8155edd6-9cd7-438c-adfa-9717cca9eada (~/.claude/tasks/session-8155edd6 and its transcript): tasks 2
    # and 3 of 3 completed at 06:56 and 07:26 on 2026-11-29, task 1 at 08:56:06.789, the list emptied 4.7 s later, so no
    # tick saw it live at 3/3. The plan name is the one its transcript works on; the file view's counts are assumed.
    # mutation: require a live list for every plan_done -> no event at all
    def test_a_finish_that_shows_up_only_in_the_file_is_announced_once(self):
        desk = "2026-11-25-engine-desk"
        live = plan(2, total=3, name=desk)
        on_disk = plan(3, total=3, active=False, name=desk)
        self.see(NONE)
        self.assertEqual(self.see(live), [])
        self.assertEqual(self.see(on_disk), [f"{desk} · 3/3 done"])
        for p in (NONE, on_disk, plan(0, total=2, name="other"), on_disk):
            self.assertEqual(self.see(p), [], p)

    # mutation: announce every finished file view -> the file view after another live list fires (18:27 and 18:42)
    def test_a_file_view_of_a_plan_never_seen_live_is_silent(self):
        self.see(NONE)
        self.see(plan(1, total=3, name="other"))
        self.assertEqual(self.see(FILE), [])
        self.see(NONE)
        self.assertEqual(self.see(FILE), [])

    # mutation: skip the silent file view after it entered _active -> the live finish counts as still true
    def test_a_live_finish_right_after_a_silent_file_view_is_announced(self):
        self.see(NONE)
        self.see(FILE)
        self.assertEqual(self.see(plan(12)), [f"{NAME} · 12/12 done"])

    # mutation: never add to _announced on an event -> the file view after the live finish fires again
    def test_a_finish_seen_live_then_in_the_file_is_one_event(self):
        self.see(NONE)
        self.see(plan(11))
        self.assertEqual(self.see(plan(12)), [f"{NAME} · 12/12 done"])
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
