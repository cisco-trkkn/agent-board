import contextlib, io, json, os, sqlite3, sys, tempfile, unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import metrics  # noqa: E402
from test_metrics_k2_count import line, mkdb  # noqa: E402


class K2Part(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        t = self.t = Path(self.tmp.name).resolve()
        self.root = t / "proj"
        (t / "engine").mkdir()
        p = mock.patch.dict(os.environ, {"USAGE_ROOT": str(t / "usage"), "TC_ENGINE_DIR": str(t / "engine")})
        p.start()
        self.addCleanup(p.stop)
        self.tdir = t / "usage" / metrics.slug_of(self.root)
        self.tdir.mkdir(parents=True)
        self.lo, self.hi = 1_000_000.0, 1_000_100.0

    def iso(self, e):
        return metrics.utc(e)

    def rec(self, **kw):
        d = {"spec": "S", "batch": "b", "plan": None, "tiers": {"mechanical": 2, "standard": 1}, "declared_list": ["a.py", "b.py"]}
        d.update(kw)
        return d

    def part(self, rec, lines=(), batch_line=None):
        missing = []
        out = metrics._k2_part(self.t, rec, list(lines), batch_line, self.root, self.lo, self.hi, self.hi + 5, missing)
        return out, missing

    def test_baseline_spec_has_turns_only(self):   # no engine db: turns counted, no group 2
        (self.tdir / "a.jsonl").write_text(line(self.iso(self.lo + 10), "hello") + "\n" + line(self.iso(self.lo + 20), "<system-reminder>x</system-reminder>") + "\n")
        out, missing = self.part(self.rec(), batch_line={"at": self.iso(self.lo - 50)})
        self.assertEqual(out["user_turns"], 1)
        self.assertEqual(out["interventions"], {"user_turns": 1, "total": 1})
        self.assertEqual((out["difficulty"], out["approved_at"], missing), (2 + 3 + 2, self.iso(self.lo - 50), []))   # declared 2 files, no heads: modified

    def test_engine_spec_adds_group_two_and_dedupes(self):
        mkdb(self.t / "engine" / "proj.sqlite", [("S", "button", "tap", {}, self.lo + 5), (None, "user", "message", {"text": "go", "message_id": "m1"}, self.lo + 6),
                                                 ("S", "user", "enqueue", {}, self.lo - 10), ("OTHER", "approval", "hold", {}, self.lo + 7)], jobs=[("S", 30.0)])
        c = sqlite3.connect(self.t / "engine" / "proj.sqlite")
        c.execute("create table specs(id text)")
        c.execute("insert into specs values('S')")
        c.commit()
        c.close()
        (self.tdir / "a.jsonl").write_text(line(self.iso(self.lo + 6), '<channel message_id="m1">go</channel>') + "\n" + line(self.iso(self.lo + 30), "typed") + "\n")
        out, _ = self.part(self.rec(), batch_line={"at": self.iso(self.lo - 50)})
        i = out["interventions"]
        self.assertEqual((i["user_turns"], i["answer"], i["message"], i["total"], i["user_wait_s"]), (1, 1, 1, 3, 30))
        self.assertEqual(i["hold"], 0)   # OTHER's hold row, inside S's window, is not S's action
        self.assertEqual(out["approved_at"], self.iso(self.lo - 10))

    def test_no_transcript_dir_leaves_turns_null_and_named(self):
        (self.tdir).rmdir()
        out, missing = self.part(self.rec())
        self.assertEqual((out["user_turns"], out["interventions"], "user_turns" in missing, "interventions" in missing), (None, None, True, True))

    def test_failure_gives_nulls(self):
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            out, missing = self.part({"batch": "b"})   # no "spec": KeyError
        self.assertEqual((out["difficulty"], "user_turns" in missing), (None, True))
        self.assertIn("K2 fields skipped", err.getvalue())

    def test_overhead_line(self):
        rec = {"batch": "b", "at": "T", "k2_overhead": {"user_turns": 2, "answer": 0}}
        self.assertEqual(metrics._k2_overhead_line(rec), {"kind": "k2_overhead", "batch": "b", "at": "T", "user_turns": 2, "answer": 0})
        self.assertNotIn("k2_overhead", rec)
        self.assertIsNone(metrics._k2_overhead_line({"batch": "b", "at": "T", "k2_overhead": None}))


if __name__ == "__main__":
    unittest.main()
