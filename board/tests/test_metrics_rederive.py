"""`backfill-tasks --rederive`: stored task lines get the re-derived model, escalation and owner fields."""
import json, sys, unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE))
import metrics  # noqa: E402
import test_metrics_log  # noqa: E402


class RederiveUpdatesTest(unittest.TestCase):
    OLD = {"batch": "B", "spec": "s.md", "task_id": 1, "tokens": 5, "model_used": "claude-sonnet-4-5",
           "model_source": "usage", "escalated": True, "owner": "impl"}

    def test_changed_model_fields_replace_only_those_keys(self):
        new = dict(self.OLD, tokens=999, model_used="haiku", model_source="ledger", escalated=False)
        self.assertEqual(metrics.rederive_updates([self.OLD], [new]),
                         [dict(self.OLD, model_used="haiku", model_source="ledger", escalated=False)])

    def test_unchanged_or_missing_task_gives_nothing(self):
        # mutation: return every old line → both asserts fail
        self.assertEqual(metrics.rederive_updates([self.OLD], [dict(self.OLD, tokens=1)]), [])
        self.assertEqual(metrics.rederive_updates([self.OLD], [dict(self.OLD, task_id=2, escalated=False)]), [])

    def test_a_line_without_ledger_or_usage_erases_nothing(self):
        # mutation: copy all four keys → known model, owner and escalation are overwritten with nothing
        new = dict(self.OLD, model_used=None, model_source="none", escalated=False, owner=None)
        self.assertEqual(metrics.rederive_updates([self.OLD], [new]), [])
        # a usage model with no ledger dispatch replaces the model, and still leaves owner and escalated
        new = dict(new, model_used="haiku", model_source="usage")
        self.assertEqual(metrics.rederive_updates([self.OLD], [new]),
                         [dict(self.OLD, model_used="haiku", model_source="usage")])


class RederiveCliTest(test_metrics_log.Base):
    OLD = dict(RederiveUpdatesTest.OLD)

    def setUp(self):
        super().setUp()
        self.log = Path(self.tmp.name) / "scratch-tasks.jsonl"
        metrics.append(self.repo, {"kind": "run", "batch": "B", "spec": "s.md"})
        self.log.write_text(json.dumps(self.OLD) + "\n")

    def rederive(self, **built):
        with mock.patch.object(metrics, "task_lines_for_run", **built), mock.patch.object(metrics.usage, "connect"):
            return self.run_main("backfill-tasks", "--rederive", "--no-ingest", "--log", str(self.log))

    def stored(self):
        return [json.loads(l) for l in self.log.read_text().splitlines()]

    def test_appends_the_update(self):
        rc, out, err = self.rederive(return_value=[dict(self.OLD, escalated=False)])
        self.assertEqual((rc, err), (0, ""))
        self.assertEqual(out, "rederived 1 tasks in 1 specs\n")
        self.assertEqual(self.stored(), [self.OLD, dict(self.OLD, escalated=False)])

    def test_compares_with_the_last_line_so_a_second_pass_appends_nothing(self):
        built = {"return_value": [dict(self.OLD, escalated=False)]}
        self.rederive(**built)
        rc, out, _ = self.rederive(**built)
        self.assertEqual((rc, out), (0, "rederived 0 tasks in 0 specs\n"))
        self.assertEqual(len(self.stored()), 2)

    def test_a_run_whose_lines_cannot_be_built_is_named(self):
        rc, out, err = self.rederive(side_effect=metrics.MetricsError("run has no window"))
        self.assertEqual((rc, out), (0, "rederived 0 tasks in 0 specs\n"))
        self.assertIn("skipped s.md: run has no window", err)
        self.assertEqual(self.stored(), [self.OLD])

    def test_a_run_without_task_lines_is_left_alone(self):
        metrics.append(self.repo, {"kind": "run", "batch": "B", "spec": "other.md"})
        rc, out, _ = self.rederive(return_value=[dict(self.OLD, escalated=False)])
        self.assertEqual((rc, out), (0, "rederived 1 tasks in 1 specs\n"))
        self.assertEqual([l["spec"] for l in self.stored()], ["s.md", "s.md"])


if __name__ == "__main__":
    unittest.main()
