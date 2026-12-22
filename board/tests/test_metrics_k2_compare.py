import json, sys, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import metrics  # noqa: E402
from test_metrics_decide import Base  # noqa: E402


class K2Compare(Base):
    def setUp(self):
        super().setUp()
        self.cfg("seq", True)
        self.cfg("engine-c2", False, targets=[{"metric": "interventions_per_spec", "max": 1.0},
                                              {"metric": "cost_per_point", "max": 1.5, "guardrail": True}],
                 veto=["failed_specs", "post_fixes", "fix_waves"])
        (self.repo / "docs/superpowers/metrics/gates/K2.md").write_text('```json:gate\n{"id":"K2","compare":"engine-c2"}\n```\n')

    def spec(self, config, total, batch, **kw):
        kw.update(interventions={"total": total}, difficulty=10, ready_at="2026-12-01T00:00:00Z", ended_at="2026-12-01T03:00:00Z")
        return self.add(config, 100, batch=batch, **kw)

    def fill(self, n_c, c_total=0, b_total=3, post_fixes=0):
        for i in range(8):
            self.spec("seq", b_total, "base")
        for i in range(n_c):
            self.spec("engine-c2", c_total, "b1" if i % 2 else "b2", post_fixes=post_fixes)

    def gate(self):
        return self.main("gate", "K2")

    def test_too_early_under_four(self):
        self.fill(3)
        rc, out, _ = self.gate()
        self.assertEqual((rc, out.splitlines()[0]), (3, "gate K2: too early"))

    def test_replace_passes_the_gate(self):
        self.fill(8)
        rc, out, _ = self.gate()
        self.assertEqual((rc, out.splitlines()[0]), (0, "gate K2: pass"))
        rc, text, _ = self.main("compare", "engine-c2")
        self.assertIn("Verdict: replace", text)
        self.assertIn("Target interventions_per_spec (max 1.0): index 0.250", text)

    def test_more_interventions_than_baseline_fails(self):
        self.fill(8, c_total=5)
        rc, out, _ = self.gate()
        self.assertEqual((rc, out.splitlines()[0]), (1, "gate K2: fail"))

    def test_veto_on_post_merge_fixes_fails(self):   # mutation: drop the post-fix category from veto.CATEGORIES -> passes, test fails
        self.fill(8, post_fixes=1)
        _, text, _ = self.main("compare", "engine-c2")
        self.assertIn("Quality veto: holds", text)
        self.assertEqual(self.gate()[0], 1)

    def test_engine_c1_verdict_path_unchanged(self):
        self.cfg("engine-c1", False, targets=[{"metric": "tokens_per_task", "max": 1.0}])
        self.baseline()
        for v in (50, 52, 54, 56):
            self.add("engine-c1", v, batch="b1")
        _, text, _ = self.main("compare", "engine-c1")
        self.assertIn("Target tokens_per_task", text)
        self.assertNotIn("K2:", text)

    def test_overhead_is_printed_from_the_last_line_per_batch(self):
        self.fill(4)
        for b, n in (("b1", 1), ("b1", 2), ("b2", 4)):
            metrics.append(self.repo, {"kind": "k2_overhead", "batch": b, "at": "x", "user_turns": n})
        _, text, _ = self.main("compare", "engine-c2")
        self.assertIn("Overhead (turns and rows outside every spec window, not counted): user_turns 6", text)


if __name__ == "__main__":
    unittest.main()
