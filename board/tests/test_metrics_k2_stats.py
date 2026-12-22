import sys, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import metrics_k2 as k2  # noqa: E402


def run(i, total, tokens=1000, diff=10, batch="b1", **kw):
    d = {"spec": f"s{i}", "batch": batch, "outcome": "merged", "tokens": {"total": tokens}, "difficulty": diff,
         "interventions": {"total": total}, "ready_at": "2026-12-01T00:00:00Z", "ended_at": "2026-12-01T02:00:00Z"}
    d.update(kw)
    return d


class Stats(unittest.TestCase):
    def test_addone_ratio(self):
        self.assertAlmostEqual(k2.addone_ratio([0, 0], [1, 3]), 1 / 3)

    def test_zero_is_a_value(self):
        self.assertAlmostEqual(k2.addone_ratio([0], [0]), 1.0)

    def test_perm_exact_and_sampled(self):
        p, mode = k2.mean_diff_p([0, 0, 0], [4, 5, 6, 7])
        self.assertEqual((mode, round(p, 4)), ("exact", round(1 / 35, 4)))
        p, mode = k2.mean_diff_p([0] * 12, [5] * 12)
        self.assertEqual(mode, "sampled")
        self.assertEqual(k2.mean_diff_p([0] * 12, [5] * 12), (p, mode))   # fixed seed
        self.assertLess(p, 0.01)


class Veto(unittest.TestCase):
    def test_share_over_one_and_a_half_with_two_hits(self):
        chal = [run(i, 0, post_fixes=1 if i < 2 else 0) for i in range(6)]
        base = [run(i, 0, post_fixes=0) for i in range(10)] + [run(11, 0, post_fixes=1)]
        holds, lines = k2.veto(chal, base)
        self.assertTrue(holds)
        self.assertIn("post-merge fixes: challenger 2/6", lines[1])

    def test_one_hit_never_vetoes(self):   # mutation: change `hc >= 2` to `hc >= 1` -> fails
        holds, _ = k2.veto([run(i, 0, post_fixes=1 if i == 0 else 0) for i in range(6)], [run(i, 0, post_fixes=0) for i in range(6)])
        self.assertFalse(holds)

    def test_unscored_post_fixes_are_left_out_and_named(self):
        holds, lines = k2.veto([run(i, 0, post_fixes=None) for i in range(4)], [run(i, 0, post_fixes=0) for i in range(4)])
        self.assertFalse(holds)
        self.assertIn("unscored 4 challenger", lines[1])

    def test_failed_specs_and_fix_waves(self):
        chal = [run(i, 0, outcome="failed", fix_wave=True) for i in range(3)] + [run(9, 0)]
        holds, lines = k2.veto(chal, [run(i, 0) for i in range(8)])
        self.assertTrue(holds)
        self.assertIn("over", lines[0])
        self.assertIn("over", lines[2])


class Verdict(unittest.TestCase):
    def v(self, **kw):
        a = dict(n=8, inc_n=8, inc_batches=2, idx_b=0.5, p_b=0.01, idx_a=1.0, vetoed=False)
        a.update(kw)
        return k2.verdict(**a)

    def test_rules_in_order(self):
        self.assertEqual(self.v(n=3), "too early")
        self.assertEqual(self.v(), "replace")
        self.assertEqual(self.v(idx_b=1.2), "kill or adjust")
        self.assertEqual(self.v(vetoed=True), "kill or adjust")
        self.assertEqual(self.v(idx_a=2.0), "continue")           # cost over 1.5 blocks replace, never kills
        self.assertEqual(self.v(idx_a=2.0, n=16, inc_n=16), "weak evidence")
        self.assertEqual(self.v(inc_batches=1), "continue")
        self.assertEqual(self.v(p_b=0.2), "continue")
        self.assertEqual(self.v(n=7, inc_n=7, idx_b=1.2), "continue")   # mutation: change `n >= 8` in rule 2 to `n >= 4` -> fails


class Evaluate(unittest.TestCase):
    def test_end_to_end_and_render(self):
        base = [run(i, 3, tokens=1000, diff=10, batch="base") for i in range(6)]
        chal = [run(i, 1, tokens=1200, diff=10, batch="b1" if i % 2 else "b2", post_fixes=0) for i in range(8)]
        d = k2.evaluate(chal, base, {})
        self.assertEqual(d["verdict"], "replace")
        self.assertAlmostEqual(d["idx_b"], 2 / 4)
        self.assertAlmostEqual(d["idx_a"], 1.2)
        text = k2.render("engine-c2", d)
        self.assertIn("Verdict: replace", text)
        self.assertIn("Target interventions_per_spec (max 1.0): index 0.500", text)
        self.assertIn("Guardrail cost_per_point (max 1.5): index 1.200, met", text)
        self.assertIn("lead_time_h median 2.0 vs 2.0", text)

    def test_baseline_without_interventions_is_left_out_and_said(self):
        base = [run(i, 3, batch="base") for i in range(3)] + [run(9, None, batch="base", interventions=None)]
        d = k2.evaluate([run(1, 1)], base, {})
        self.assertEqual((d["n_b_index"], len(d["base"])), (3, 4))
        self.assertIn("3 in the interventions index (the headline has fewer baseline specs than the 4", k2.render("engine-c2", d))

    def test_failed_challenger_counts_toward_n_not_the_index(self):
        d = k2.evaluate([run(1, 1), run(2, 1, outcome="failed")], [run(3, 2, batch="base")], {})
        self.assertEqual((d["n"], d["n_c_index"]), (2, 1))

    def test_printed_lines_ci_defects_and_unscored_fixes(self):
        chal = [run(1, 1, ci_red_rounds=2, post_fixes=None), run(2, 1, ci_red_rounds=None, post_fixes=0)]
        defects = [{"spec": "s1", "date": "2026-12-05"}, {"spec": "s1", "date": "2026-12-30"}, {"spec": "other", "date": "2026-12-02"}]
        d = k2.evaluate(chal, [run(3, 2, batch="base")], {}, defects)
        self.assertEqual((d["ci_red"], d["ci_scored"], d["escaped"], d["unfixed"]), (2, 1, 1, ["s1"]))
        text = k2.render("engine-c2", d)
        self.assertIn("red CI rounds 2 over 1 scored challenger specs; escaped defects 1 (within 14 days)", text)
        self.assertIn("Left out of the post-merge fix numbers (under 7 days from the merge, merge not found on main, or backfill-k2 not run since): s1", text)

    def test_is_k2(self):
        self.assertTrue(k2.is_k2({"targets": [{"metric": "cost_per_point", "max": 1.5}]}))
        self.assertFalse(k2.is_k2({"targets": [{"metric": "tokens_per_task", "max": 1.0}]}))


if __name__ == "__main__":
    unittest.main()
