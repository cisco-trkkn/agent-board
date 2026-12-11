"""`backfill --recount-touched`: stored run lines get the own-files definition of the touched fields. Every case
runs real git in a temp repo; the stored line counts m1.txt, which main brought into the branch mid-way."""
import json, os, shlex, sys, unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE))
import metrics  # noqa: E402
import test_metrics_log  # noqa: E402
import test_metrics_own_files  # noqa: E402

SPEC = "docs/superpowers/specs/s.md"
PLAN = "docs/superpowers/plans/2026-01-01-s.md"
FOUR = ("touched_files", "diff_lines", "touched_list", "manifest")


class RecountBase(test_metrics_log.Base):
    def setUp(self):
        super().setUp()
        self.r = test_metrics_own_files.Repo(self.repo)
        self.fork = self.r.commit("root.txt")
        self.log = str(Path(self.tmp.name) / "scratch-runs.jsonl")

    def midway(self, plan_text=None):
        r = self.r
        r.git("checkout", "-q", "-b", "b")
        if plan_text:
            r.commit(PLAN, plan_text)
        r.commit("a.txt")
        r.git("checkout", "-q", "main")
        r.commit("m1.txt", "1\n2\n3\n")
        r.git("checkout", "-q", "b")
        r.merge("main")
        self.head = r.commit("b.txt")
        r.git("checkout", "-q", "main")
        r.commit("m2.txt")
        r.merge("b")

    def line(self, **kv):
        d = {"kind": "run", "batch": "B1", "spec": SPEC, "plan": PLAN, "base": self.fork, "head": self.head,
             "touched_files": 3, "diff_lines": 5, "touched_list": ["a.txt", "b.txt", "m1.txt"], "manifest": None,
             "declared_list": ["a.txt", "b.txt"], "outcome": "merged", "missing": ["manifest"]}
        d.update(kv)
        return d

    def write(self, *lines, log=None):
        p = Path(log or self.log)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text("".join(json.dumps(l, sort_keys=True) + "\n" for l in lines))
        return p

    def recount(self, *extra):
        return self.run_main("backfill", "--recount-touched", "--log", self.log, *extra)

    def stub_facts(self, payload=None, rc=0):
        """Stand in for `registry facts`: print `payload` and exit `rc`."""
        script = Path(self.tmp.name) / "facts.py"
        script.write_text(f"import sys\nprint({json.dumps(json.dumps(payload))})\nsys.exit({rc})\n")
        p = mock.patch.dict(os.environ, {"TC_REGISTRY_FACTS_CMD": shlex.join([sys.executable, str(script)])})
        p.start()
        self.addCleanup(p.stop)


class CliTest(RecountBase):
    def setUp(self):
        super().setUp()
        self.midway()

    def test_dry_run_lists_change_and_leaves_file(self):
        # mutation: write in dry mode -> the bytes differ
        p = self.write(self.line())
        before = p.read_bytes()
        rc, out, err = self.recount()
        self.assertEqual(rc, 0, err)
        self.assertEqual(out.splitlines(), [f"{SPEC} (batch B1)", "  touched_files 3 -> 2",
                                            "  manifest.recall None -> 1.0", "1 records to recount"])
        self.assertEqual(p.read_bytes(), before)
        self.assertEqual(list(p.parent.glob(p.name + ".bak-*")), [])

    def test_apply_rewrites_only_touched_fields(self):
        # mutation: re-serialise every line -> the compact batch line changes; copy the whole fresh record -> keys differ
        batch = '{"kind":"batch","batch":"B1","base":"x"}'
        junk = "not json"
        old = self.line()
        p = Path(self.log)
        p.write_text("\n".join([batch, json.dumps(old, sort_keys=True), junk]) + "\n")
        before = p.read_bytes()
        rc, out, err = self.recount("--apply")
        self.assertEqual(rc, 0, err)
        self.assertEqual(out.splitlines()[-1], "1 records recounted")
        got = p.read_text().splitlines()
        self.assertEqual([got[0], got[2]], [batch, junk])
        new = json.loads(got[1])
        self.assertEqual(new["touched_list"], ["a.txt", "b.txt"])
        self.assertEqual(new["touched_files"], 2)
        self.assertEqual(new["diff_lines"], 2)
        self.assertEqual(new["manifest"], {"declared": 2, "touched": 2, "both": 2, "precision": 1.0, "recall": 1.0,
                                           "source": "tasks"})
        self.assertEqual(set(new), set(old))
        self.assertEqual({k: v for k, v in new.items() if k not in FOUR}, {k: v for k, v in old.items() if k not in FOUR})
        baks = list(p.parent.glob(p.name + ".bak-*"))
        self.assertEqual(len(baks), 1)
        self.assertEqual(baks[0].read_bytes(), before)
        rc, out, err = self.recount()
        self.assertEqual((rc, out), (0, "0 records to recount\n"), err)

    def test_recount_with_spec_is_an_error(self):
        # mutation: the parser's MetricsError, or no check at all -> exit 1 or 0
        self.write(self.line())
        rc, out, err = self.recount("s.md")
        self.assertEqual(rc, 2, err)
        self.assertIn("--recount-touched", err)
        self.assertEqual(out, "")

    def test_recount_with_all_null_is_an_error(self):
        p = self.write(self.line())
        rc, out, err = self.recount("--all-null", "--apply")
        self.assertEqual(rc, 2, err)
        self.assertIn("--all-null", err)
        self.assertEqual(list(p.parent.glob(p.name + ".bak-*")), [])

    def test_only_the_last_line_of_a_run_with_base_and_head(self):
        # mutation: recount every run line -> the superseded first line changes too
        other = self.line(spec="docs/superpowers/specs/t.md", base=None)
        p = self.write(self.line(), self.line(), other)
        first, _, third = p.read_text().splitlines()
        rc, out, err = self.recount("--apply")
        self.assertEqual(out.splitlines()[-1], "1 records recounted", err)
        got = p.read_text().splitlines()
        self.assertEqual([got[0], got[2]], [first, third])
        self.assertEqual(json.loads(got[1])["touched_files"], 2)

    def test_old_manifest_without_source_is_a_tasks_manifest(self):
        # mutation: read a missing source as a different source -> skipped; compare it literally -> the right line changes
        wrong = {"declared": 2, "touched": 3, "both": 2, "precision": 1.0, "recall": 0.6667}
        right = {"declared": 2, "touched": 2, "both": 2, "precision": 1.0, "recall": 1.0}
        done = self.line(batch="B2", touched_files=2, diff_lines=2, touched_list=["a.txt", "b.txt"], manifest=right)
        self.write(self.line(manifest=wrong), done)
        rc, out, err = self.recount()
        self.assertEqual(out.splitlines(), [f"{SPEC} (batch B1)", "  touched_files 3 -> 2",
                                            "  manifest.recall 0.6667 -> 1.0", "1 records to recount"], err)


class ManifestBase(RecountBase):
    """Stored and fresh manifests of both sources."""

    def skipped(self, why):
        p = Path(self.log)
        before = p.read_bytes()
        rc, out, err = self.recount("--apply")
        self.assertEqual(rc, 0, err)
        lines = out.splitlines()
        self.assertEqual(lines[-1], "0 records recounted", out)
        self.assertEqual(len(lines), 2, out)
        self.assertTrue(lines[0].startswith(f"skipped {SPEC}: "), out)
        self.assertIn(why, lines[0])
        self.assertEqual(p.read_bytes(), before)

    def tasks_manifest(self, **kv):
        return dict({"declared": 2, "touched": 3, "both": 2, "precision": 1.0, "recall": 0.6667, "source": "tasks"}, **kv)

    def manifest_manifest(self, **kv):
        return dict(self.tasks_manifest(source="manifest", recall_existing=None, recall_created=0.6667,
                                        append_violations=[]), **kv)

    def facts(self, **kv):
        return dict({"declared": 2, "touched": 2, "both": 2, "precision": 1.0, "recall_existing": None,
                     "recall_created": 1.0, "append_violations": []}, **kv)

    def plan_with_manifest(self):
        mf = {"spec": SPEC, "base": "main", "writes": [{"path": p, "mode": "create"} for p in ("a.txt", "b.txt")]}
        return f"**Spec:** {SPEC}\n\n```json:manifest\n{json.dumps(mf)}\n```\n"

class SkipTest(ManifestBase):
    """A recount that would lose or silently redefine a stored value skips the record and names it."""

    def test_unknown_head(self):
        # mutation: write what build_record_static would -> touched_files becomes null
        self.midway()
        self.write(self.line(head="0" * 40))
        self.skipped("cannot diff")

    def test_registry_facts_failure(self):
        # mutation: fall back to the tasks manifest on a null stored manifest -> written despite the failure
        self.midway(self.plan_with_manifest())
        self.stub_facts(rc=1)
        self.write(self.line())
        self.skipped("registry facts failed")

    def test_a_value_would_become_null(self):
        # mutation: no null check -> recall 0.6667 is replaced by null (nothing of the range is own)
        self.midway()
        self.head = self.fork
        self.write(self.line(manifest=self.tasks_manifest()))
        self.skipped("would become null")

    def test_manifest_would_be_erased(self):
        self.midway()
        self.write(self.line(manifest=self.tasks_manifest(), declared_list=None))
        self.skipped("would become null")

    def test_source_would_change(self):
        # the stored plan has no manifest fence: a manifest-sourced line would turn into a tasks one
        self.midway()
        self.write(self.line(manifest=self.manifest_manifest(recall_created=None)))
        self.skipped("source would change")

    def test_declared_count_of_the_facts_differs(self):
        # registry facts finds the plan by spec on its own, and it may find another one
        self.midway(self.plan_with_manifest())
        self.stub_facts(self.facts(declared=5))
        self.write(self.line(manifest=self.manifest_manifest()))
        self.skipped("declared 2 -> 5")

    def test_declared_list_disagrees_with_the_stored_manifest(self):
        self.midway()
        self.write(self.line(manifest=self.tasks_manifest(declared=7)))
        self.skipped("declared 7 -> 2")


class RealFactsTest(ManifestBase):
    """The real `registry facts`, on the stored plan read from the repo."""

    def test_manifest_line_is_recounted(self):
        # mutation: pass no plan text to touched_fields -> the source would become `tasks` and the line is skipped
        self.midway(self.plan_with_manifest())
        old = self.line(manifest=self.manifest_manifest(), refreshes=0, stale_paths=0)
        p = self.write(old)
        with mock.patch.dict(os.environ):
            os.environ.pop("TC_REGISTRY_FACTS_CMD", None)
            rc, out, err = self.recount("--apply")
        self.assertEqual(out.splitlines(), [f"{SPEC} (batch B1)", "  touched_files 3 -> 2",
                                            "  manifest.recall 0.6667 -> 1.0", "1 records recounted"], err)
        new = json.loads(p.read_text())
        self.assertEqual(new["manifest"], dict(self.manifest_manifest(), touched=2, recall=1.0, recall_created=1.0))
        self.assertEqual(set(new), set(old))


class LibTest(RecountBase):
    def setUp(self):
        super().setUp()
        self.midway()

    def test_line_changed_meanwhile_is_skipped(self):
        # mutation: write without the byte-equal check -> the newer line is overwritten
        p = self.write(self.line(), log=metrics.log_path(self.repo))
        newer = json.dumps(self.line(outcome="mr"), sort_keys=True) + "\n"
        skipped = []
        with mock.patch("sys.stderr"):
            got = metrics.backfill_touched(self.repo, apply=True, skipped=skipped,
                                           _after_resolve=lambda: p.write_text(newer))
        self.assertEqual(got, [])
        self.assertEqual([s for s, _ in skipped], [SPEC])
        self.assertEqual(p.read_text(), newer)

    def test_returns_old_and_new_per_changed_field(self):
        self.write(self.line(), log=metrics.log_path(self.repo))
        (rec, diff), = metrics.backfill_touched(self.repo)
        self.assertEqual(rec["touched_list"], ["a.txt", "b.txt"])
        self.assertEqual(diff["touched_files"], (3, 2))
        self.assertEqual(diff["diff_lines"], (5, 2))
        self.assertEqual(diff["touched_list"], (["a.txt", "b.txt", "m1.txt"], ["a.txt", "b.txt"]))
        self.assertEqual(diff["manifest"][0], None)
        self.assertEqual(diff["manifest.recall"], (None, 1.0))


if __name__ == "__main__":
    unittest.main()
