import sys, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import metrics_tasks as mt  # noqa: E402


class ParseLedgerDispatchTest(unittest.TestCase):
    def test_multi_task_line_pairs_owners_in_order(self):
        led = mt.parse_ledger("Tasks 1, 5, 8: BASE 5de77af; dispatched c-t1, c-t5, c-t8 (sonnet) in parallel (disjoint files)\n")
        self.assertEqual({n: led[n]["owners"] for n in (1, 5, 8)}, {1: ["c-t1"], 5: ["c-t5"], 8: ["c-t8"]})
        self.assertEqual({n: led[n]["dispatch_models"] for n in (1, 5, 8)}, {1: ["sonnet"], 5: ["sonnet"], 8: ["sonnet"]})

    def test_count_mismatch_gives_every_task_every_owner(self):
        led = mt.parse_ledger("Tasks 1,2,3: dispatched impl-mech (mechanical, haiku), BASE a953bc4\nTasks 4, 5: dispatched a, b, c (sonnet)\n")
        self.assertEqual([led[n]["owners"] for n in (1, 2, 3)], [["impl-mech"]] * 3)
        self.assertEqual(led[1]["dispatch_models"], ["haiku"])
        self.assertEqual([led[n]["owners"] for n in (4, 5)], [["a", "b", "c"]] * 2)

    def test_owner_list_stops_at_base(self):
        # mutations: let the owner list take any `, Name` → owners == ["ctx-impl", "BASE"];
        # exclude only uppercase `BASE|FIX_BASE` → task 3 gets ["fts-fix", "base"]
        led = mt.parse_ledger("Task 2: dispatched ctx-impl, BASE a0b258b\nTask 1: dispatched x (sonnet/effort-medium), BASE 3f0b5ad\n"
                              "Task 3: dispatched fts-fix, base a68a254\nTask 4: dispatched y, fix_base a68a254\n")
        self.assertEqual([led[n]["owners"] for n in (2, 3, 4)], [["ctx-impl"], ["fts-fix"], ["y"]])
        self.assertEqual((led[1]["owners"], led[1]["dispatch_models"]), (["x"], ["sonnet"]))

    def test_review_dispatch_is_not_an_implementer_dispatch(self):
        # mutations: drop the start-or-`;` anchor before `dispatched` → task 4 gets owner "qr";
        # keep a match whose first name is `review`/`reviewer` → tasks 5 and 6 get an owner
        led = mt.parse_ledger("Tasks 11,1: review dispatched to reviewer (sonnet)\n"
                              "Task 4: review dispatched to qr (sonnet)\n"
                              "Task 5: green check passed; dispatched review qr-review5 (sonnet) on a1b2c3d..e4f5a6b\n"
                              "Task 6: dispatched reviewer (sonnet)\n")
        for n in (11, 1, 4, 5, 6):
            self.assertEqual((n, led[n]["owners"], led[n]["dispatch_models"], led[n]["dispatches"]), (n, [], [], []))
        self.assertEqual((led[11]["reviewers"], led[4]["reviewers"]), (["reviewer"], ["qr"]))

    def test_redispatch_and_fix_rounds_are_dispatches_in_order(self):
        led = mt.parse_ledger("Task 8: dispatched impl (mechanical, haiku)\n"
                              "Task 8: re-dispatched impl-t8 (standard, sonnet) after handoff, BASE 7832f57\n"
                              "Task 8: fix round 1/5 dispatched to impl-t8 (resume)\n")
        self.assertEqual(led[8]["owners"], ["impl", "impl-t8"])
        self.assertEqual(led[8]["dispatches"], [{"owners": ["impl"], "model": "haiku"},
                                                {"owners": ["impl-t8"], "model": "sonnet"},
                                                {"owners": ["impl-t8"], "model": None}])
        self.assertEqual(led[8]["fix_rounds"], 1)


if __name__ == "__main__":
    unittest.main()
