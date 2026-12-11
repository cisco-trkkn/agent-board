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


# Copied verbatim from docs/superpowers/metrics/tasks.jsonl of the main checkout (line 31, read 2026-12-04): a line
# written before `model_source` existed, the shape of most stored lines.
REAL_NO_SOURCE = r'''{"active_s": 120, "batch": "backfill", "code_in_steps": false, "ended_at": "2026-11-09T19:24:20Z", "escalated": true, "findings": {"critical": 0, "important": 0, "minor": 3}, "fix_rounds": 0, "model_mapped": "haiku", "model_used": "claude-sonnet-5-5", "outcome": "complete", "owner": "rules9", "partial": false, "review_rounds": 0, "review_tokens": null, "review_usd": null, "spec": "docs/superpowers/specs/2026-11-05-queue-keep-awake-design.md", "started_at": "2026-11-09T19:19:24Z", "subject": "Task 3: rules use `awake`", "task_id": 3, "tier": "mechanical", "tokens": 713384, "usd": 0.26629}'''


class RealLineTest(unittest.TestCase):
    OLD = json.loads(REAL_NO_SOURCE)

    def new(self, **kv):
        return dict(self.OLD, model_source="usage", escalated=False, **kv)

    def test_a_rederived_source_is_added(self):
        self.assertNotIn("model_source", self.OLD)
        self.assertEqual(metrics.rederive_updates([self.OLD], [self.new()]),
                         [dict(self.OLD, model_source="usage", escalated=False)])

    def test_a_kept_model_leaves_the_missing_source_absent(self):
        # mutation: keep with `upd[k] = old.get(k)` → the update gains `model_source: null`
        new = self.new()
        new.update(model_used=None, model_source="none")
        [upd] = metrics.rederive_updates([self.OLD], [new])
        self.assertEqual(upd, dict(self.OLD, escalated=False))
        self.assertNotIn("model_source", upd)


class RederivePlanTest(test_metrics_log.Base):
    """The real build over two plans of one `#part-2` spec: the run was recorded against the part-1 file."""
    SPEC = "docs/superpowers/specs/s.md#part-2"
    RECORDED = "docs/superpowers/plans/2026-01-01-s-part-1.md"
    FOUND = "docs/superpowers/plans/2026-01-02-s-part2.md"

    def setUp(self):
        super().setUp()
        for plan, owner in ((self.RECORDED, "ea-impl"), (self.FOUND, "impl-t1")):
            f = self.repo / plan
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text(f"**Spec:** {self.SPEC}\n")
            Path(str(f) + ".tasks.json").write_text(json.dumps({"tasks": [{"subject": "Task 1: t", "description": ""}]}))
            ledger = self.repo / ".superpowers/sdd" / f.stem / "progress.md"
            ledger.parent.mkdir(parents=True)
            ledger.write_text(f"Task 1: dispatched {owner} (sonnet)\n")
        spawns = mock.patch.dict("os.environ", AGENT_BOARD_SPAWNS=str(self.state / "spawns.jsonl"))
        spawns.start()
        self.addCleanup(spawns.stop)
        self.log = Path(self.tmp.name) / "scratch-tasks.jsonl"

    def rederive(self, recorded):
        old = {"batch": "B", "spec": self.SPEC, "task_id": 1, "model_used": None, "owner": None, "escalated": False}
        metrics.append(self.repo, {"kind": "run", "batch": "B", "spec": self.SPEC, "plan": recorded,
                                   "started_at": "2026-01-01T00:00:00Z", "ended_at": "2026-01-01T01:00:00Z"})
        self.log.write_text(json.dumps(old) + "\n")
        # `.superpowers/sdd` of the temp repo is the ledger's place only for a listed worktree dir
        with mock.patch.object(metrics, "worktree_dirs", return_value={str(self.repo)}):
            return self.run_main("backfill-tasks", "--rederive", "--no-ingest", "--log", str(self.log),
                                 "--usage-db", str(self.state / "usage.sqlite"))

    def test_a_run_recorded_against_another_plan_is_skipped_and_named(self):
        rc, out, err = self.rederive(self.RECORDED)
        self.assertEqual((rc, out), (0, "rederived 0 tasks in 0 specs\n"))
        self.assertEqual(err, f"metrics: backfill-tasks: skipped {self.SPEC}: "
                              f"plan {self.FOUND} differs from recorded {self.RECORDED}\n")
        self.assertEqual(len(self.log.read_text().splitlines()), 1)
        # the same fixture does give an update when the recorded plan is the one found
        rc, out, err = self.rederive(self.FOUND)
        self.assertEqual((rc, out, err), (0, "rederived 1 tasks in 1 specs\n", ""))
        self.assertEqual(json.loads(self.log.read_text().splitlines()[-1])["owner"], "impl-t1")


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
