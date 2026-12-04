import json, sys, unittest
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


TASKS = json.dumps({"tasks": [{"subject": "Task 1: x", "description": "x\n```json:metadata\n{\"modelTier\": \"mechanical\"}\n```"}]})
ROUTING = {"mechanical": "haiku", "standard": "sonnet", "frontier": "fable"}
PRICES = {"models": {}}


def row(agent, model, tokens, ts=1000):
    return {"agent_name": agent, "ts": ts, "model": model, "sidechain": 0, "subagent_file": None,
            "input": tokens, "output": 0, "cache_read": 0, "cache_write_5m": 0, "cache_write_1h": 0}


def build(progress, rows, task=1):
    tasks = TASKS.replace("Task 1:", f"Task {task}:")
    return mt.build_task_lines("s.md", "B", tasks, progress, ROUTING, rows, lambda sha: None, 2000, prices=PRICES)[0]


class ModelUsedTest(unittest.TestCase):
    def test_ledger_wins_when_usage_disagrees(self):
        # mutation: keep `used = max(per_model)` without the ledger check → model_used == "claude-sonnet-4-5"
        t = build("Task 1: dispatched impl (mechanical, haiku)\n",
                  [row("impl", "claude-sonnet-4-5", 900), row("impl", "claude-haiku-4-5", 100)])
        self.assertEqual((t["model_used"], t["model_source"], t["escalated"]), ("haiku", "ledger", False))

    def test_usage_kept_when_family_agrees_or_ledger_silent(self):
        t = build("Task 1: dispatched impl (mechanical, haiku)\n", [row("impl", "claude-haiku-4-5", 100)])
        self.assertEqual((t["model_used"], t["model_source"]), ("claude-haiku-4-5", "usage"))
        t = build("Task 1: dispatched impl\n", [row("impl", "claude-sonnet-4-5", 100)])
        self.assertEqual((t["model_used"], t["model_source"]), ("claude-sonnet-4-5", "usage"))


class EscalatedTest(unittest.TestCase):
    def test_first_dispatch_on_another_family_is_not_escalation(self):
        # mutation: keep `{family(m) for m in led["dispatch_models"]}` in the test → escalated True
        t = build("Task 1: dispatched impl (standard, sonnet)\n", [row("impl", "claude-sonnet-4-5", 100)])
        self.assertFalse(t["escalated"])

    def test_reviewer_or_usage_family_is_not_escalation(self):
        # mutation: keep `| {family(used)}` → escalated True (no ledger model, so usage's sonnet is model_used)
        t = build("Task 1: dispatched impl\nTask 1: review dispatched to rev (sonnet)\n",
                  [row("impl", "claude-sonnet-4-5", 100), row("rev", "claude-sonnet-4-5", 500)])
        self.assertEqual((t["model_used"], t["escalated"]), ("claude-sonnet-4-5", False))

    def test_later_dispatch_on_another_family_is_escalation(self):
        t = build("Task 1: dispatched impl (mechanical, haiku)\nTask 1: re-dispatched impl2 (standard, sonnet)\n",
                  [row("impl2", "claude-sonnet-4-5", 100)])
        self.assertTrue(t["escalated"])


class RealLedgerLinesTest(unittest.TestCase):
    def test_redispatch_written_as_at_tier_model(self):
        # verbatim from docs/superpowers/ledgers/2026-11-05-queue-keep-awake/progress.md, lines 13-14
        # mutation: take the model only from `(…)`, not ` at <tier>/<model>` → model_used "haiku", escalated False
        progress = ("Task 3: dispatched rules9 (mechanical/haiku) base eaf781b (parallel, disjoint files)\n"
                    "Task 3: re-dispatched rules9 at standard/sonnet (routing gate blocked haiku while T1 standard in progress)\n")
        t = build(progress, [row("rules9", "claude-sonnet-5-5", 100)], task=3)
        self.assertEqual((t["model_used"], t["model_source"], t["escalated"]), ("claude-sonnet-5-5", "usage", True))

    def test_resume_line_without_a_model_is_not_escalation(self):
        # verbatim from docs/superpowers/ledgers/2026-11-16-queue-reliability/progress.md, lines 15 and 34
        # mutation: `family(d["model"]) != mf` instead of `not in (None, mf)` → escalated True
        progress = ("Task 1: dispatched qr-wait (haiku, BASE c02bf42)\n"
                    "Task 1: fix round 1/5 dispatched to qr-wait (tmux error read as gone)\n")
        t = build(progress, [row("qr-wait", "claude-haiku-4-5", 100)])
        self.assertEqual((t["owner"], t["fix_rounds"], t["escalated"]), ("qr-wait", 1, False))


if __name__ == "__main__":
    unittest.main()
