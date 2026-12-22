import json, os, subprocess, sys, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import metrics  # noqa: E402
import metrics_k2  # noqa: E402
from test_metrics_decide import Base  # noqa: E402
from test_metrics_k2_count import line  # noqa: E402

DAY = 86400
T0 = 1_800_000_000


class Fixes(Base):
    def git(self, *a, at=None):
        env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
        if at:
            env["GIT_COMMITTER_DATE"] = env["GIT_AUTHOR_DATE"] = f"{int(at)} +0000"
        return subprocess.run(["git", "-C", str(self.repo), *a], env=env, check=True, capture_output=True, text=True).stdout.strip()

    def commit(self, msg, files, at):
        for f in files:
            (self.repo / f).parent.mkdir(parents=True, exist_ok=True)
            with open(self.repo / f, "a") as fh:
                fh.write(msg + "\n")
        self.git("add", *files)
        self.git("commit", "-q", "-m", msg, at=at)
        return self.git("rev-parse", "HEAD")

    def setUp(self):
        super().setUp()
        self.cfg("seq-sdd", True)
        self.commit("chore: root", ["README.md"], T0)
        self.git("checkout", "-q", "-b", "spec1")
        self.commit("feat: spec one", ["a.py", "b.py"], T0 + 10)
        self.git("checkout", "-q", "main")
        self.git("merge", "-q", "--no-ff", "-m", "Merge branch 'spec1'", "spec1", at=T0 + 100)
        self.merge = self.git("rev-parse", "HEAD")
        self.base, self.head = self.git("rev-parse", "HEAD^1"), self.git("rev-parse", "HEAD^2")

    def run_line(self, **kw):
        d = {"kind": "run", "batch": "backfill", "spec": "docs/superpowers/specs/s1.md", "config": "seq-sdd", "outcome": "merged",
             "merge": self.merge, "base": self.base, "head": self.head, "touched_list": ["a.py", "b.py"], "ended_at": metrics.utc(T0 + 100),
             "started_at": metrics.utc(T0), "at": metrics.utc(T0 + 100), "tiers": {"standard": 1}, "plan": None, "declared_list": ["a.py"]}
        d.update(kw)
        metrics.append(self.repo, d)

    def test_counts_only_qualifying_fix_commits(self):
        self.commit("fix: right file", ["a.py"], T0 + 2 * DAY)                    # counts
        self.commit("feat: not a fix", ["a.py"], T0 + 2 * DAY)                    # not a fix
        self.commit("fix: too late", ["a.py"], T0 + 9 * DAY)                      # after 7 days
        self.commit("fix(scope): half the files", ["a.py", "z.py"], T0 + 3 * DAY)   # half in the list: counts
        self.commit("fix: other files", ["y.py", "z.py"], T0 + 3 * DAY)           # none in the list
        self.run_line()
        got = metrics.k2_backfill(self.repo, now=T0 + 20 * DAY)
        self.assertEqual([n["post_fixes"] for _, n in got], [2])
        self.assertEqual(got[0][0]["k2_backfilled"], True)

    def test_unscored_inside_seven_days(self):   # mutation: drop the `now >=` guard -> post_fixes 0 is written, test fails
        self.run_line()
        got = metrics.k2_backfill(self.repo, now=T0 + 3 * DAY)
        self.assertNotIn("post_fixes", got[0][1])

    def test_fix_on_another_measured_spec_branch_is_not_counted(self):
        self.git("checkout", "-q", "-b", "spec2")
        fixsha = self.commit("fix: lands with spec two", ["a.py"], T0 + 2 * DAY)
        self.git("checkout", "-q", "main")
        self.git("merge", "-q", "--no-ff", "-m", "Merge branch 'spec2'", "spec2", at=T0 + 2 * DAY + 5)
        m2 = self.git("rev-parse", "HEAD")
        self.run_line()
        self.run_line(spec="docs/superpowers/specs/s2.md", merge=m2, base=self.git("rev-parse", "HEAD^1"), head=fixsha,
                      touched_list=["q.py"], ended_at=metrics.utc(T0 + 2 * DAY + 5))
        got = dict((r["spec"].rsplit("/", 1)[1], n) for r, n in metrics.k2_backfill(self.repo, now=T0 + 20 * DAY))
        self.assertEqual(got["s1.md"]["post_fixes"], 0)

    def test_hot_files_do_not_count_toward_the_half(self):
        self.commit("fix: only a hot file", ["a.py"], T0 + 2 * DAY)
        for i in range(5):   # five other measured specs also touched a.py
            self.run_line(spec=f"docs/superpowers/specs/h{i}.md", base="0" * 40, head="0" * 40, merge=None, touched_list=["a.py"], outcome="merged")
        self.run_line()
        got = {r["spec"].rsplit("/", 1)[1]: n for r, n in metrics.k2_backfill(self.repo, now=T0 + 20 * DAY)}
        self.assertEqual(got["s1.md"]["post_fixes"], 0)

    def pr_merged_challenger(self, at):
        """An engine-c2 line as the live log has it: merge null, recorded before the PR was merged at `at`."""
        self.cfg("engine-c2", False)
        self.commit("chore: c exists", ["c.py"], T0 + 150)
        self.git("checkout", "-q", "-b", "spec3")
        head = self.commit("feat: spec three", ["c.py"], T0 + 200)
        self.git("checkout", "-q", "main")
        self.commit("fix: on main before the merge", ["c.py"], T0 + 300)
        self.git("merge", "-q", "--no-ff", "-m", "Merge pull request #3 from x/spec3", "-X", "theirs", "spec3", at=at)
        self.run_line(batch="b9", spec="docs/superpowers/specs/s3.md", config="engine-c2", merge=None,
                      base=self.git("rev-parse", head + "^"), head=head, touched_list=["c.py"], ended_at=metrics.utc(T0 + 250))

    def scored(self, now):
        return {r["spec"].rsplit("/", 1)[1]: n.get("post_fixes") for r, n in metrics.k2_backfill(self.repo, now=now)}

    def test_line_without_merge_counts_fixes_after_head_landed(self):   # mutation: log from head..main -> 2
        self.pr_merged_challenger(T0 + 400)
        self.commit("fix: after the merge", ["c.py"], T0 + 2 * DAY)
        self.assertEqual(self.scored(T0 + 20 * DAY)["s3.md"], 1)

    def test_line_without_merge_counts_seven_days_from_the_landing(self):   # mutation: gate on ended_at -> scored
        self.pr_merged_challenger(T0 + 5 * DAY)
        self.assertIsNone(self.scored(T0 + 8 * DAY).get("s3.md"))
        self.assertEqual(self.scored(T0 + 13 * DAY)["s3.md"], 0)

    def test_line_without_merge_fast_forwarded(self):
        head = self.commit("feat: fast forwarded", ["c.py"], T0 + 200)
        self.commit("fix: after it", ["c.py"], T0 + 2 * DAY)
        self.run_line(merge=None, base=self.merge, head=head, touched_list=["c.py"])
        self.assertEqual(self.scored(T0 + 20 * DAY)["s1.md"], 1)

    def test_line_without_merge_and_head_not_on_main_is_unscored(self):
        self.git("checkout", "-q", "-b", "open")
        head = self.commit("feat: still open", ["c.py"], T0 + 200)
        self.git("checkout", "-q", "main")
        self.run_line(merge=None, base=self.merge, head=head)
        self.assertIsNone(self.scored(T0 + 20 * DAY)["s1.md"])

    def test_difficulty_and_apply_append_only(self):
        self.run_line()
        rc, out, _ = self.main("backfill-k2")
        self.assertIn("would backfill", out)
        n = len(metrics.read_log(self.repo)[0])
        rc, out, _ = self.main("backfill-k2", "--apply")
        lines = metrics.read_log(self.repo)[0]
        self.assertEqual(len(lines), n + 1)
        last = metrics.last_runs(lines)[("backfill", "docs/superpowers/specs/s1.md")]
        self.assertEqual((last["difficulty"], last["files_modified"], last["k2_backfilled"]), (3 + 1, 1, True))
        self.assertEqual(self.main("backfill-k2")[1].splitlines()[-1].startswith("0 run lines"), True)   # a second pass finds nothing... for difficulty

    def test_engine_c1_lines_are_never_touched(self):
        self.cfg("engine-c1", False)
        self.run_line(batch="b9", spec="docs/superpowers/specs/c1.md", config="engine-c1")
        self.assertEqual(metrics.k2_backfill(self.repo, now=T0 + 20 * DAY), [])

    def test_baseline_turns_only_when_the_window_is_inside_the_copies(self):
        d = self.t / "copies"
        d.mkdir()
        (d / "a.jsonl").write_text(line(metrics.utc(T0 - 1000), "early") + "\n" + line(metrics.utc(T0 + 50), "inside") + "\n")
        self.run_line()
        self.run_line(spec="docs/superpowers/specs/old.md", started_at=metrics.utc(T0 - 5000), ended_at=metrics.utc(T0 - 4000), merge=None, base=None, head=None)
        got = {r["spec"].rsplit("/", 1)[1]: n for r, n in metrics.k2_backfill(self.repo, now=T0 + DAY, transcripts=d)}
        self.assertEqual(got["s1.md"]["interventions"], {"user_turns": 1, "total": 1})
        self.assertNotIn("interventions", got.get("old.md", {}))   # starts before the oldest copy: unscored, not 0


class Ci(unittest.TestCase):
    def test_counts_failures_and_none_without_runs(self):
        gh = lambda *a: json.dumps([{"conclusion": "failure"}, {"conclusion": "success"}, {"conclusion": "failure"}])
        self.assertEqual(metrics_k2.ci_red_rounds("b", gh), 2)
        self.assertIsNone(metrics_k2.ci_red_rounds("b", lambda *a: "[]"))
        self.assertIsNone(metrics_k2.ci_red_rounds(None, gh))
        def boom(*a):
            raise RuntimeError("no gh")
        self.assertIsNone(metrics_k2.ci_red_rounds("b", boom))


if __name__ == "__main__":
    unittest.main()
