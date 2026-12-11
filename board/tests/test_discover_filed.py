"""Discovery's File click records the filed idea on its post item; improve_adapters.discovery drafts one proposal from
each filed item (spec docs/superpowers/specs/2026-12-04-discord-noise-and-scout-sources-design.md, goal 3)."""
import json, os, shutil, sys, tempfile, unittest
from pathlib import Path
from unittest import mock
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import discover_post  # noqa: E402
import findings  # noqa: E402
import improve_adapters as A  # noqa: E402
import improve_fixtures as F  # noqa: E402
import improve_store as S  # noqa: E402

NIGHT = "2026-12-01"
NOW = 1_800_000_000.0


def item(key, n=1, **kw):
    it = {"n": n, "key": key, "kid": findings.kid(key), "title": f"title {key}", "why": f"why {key}", "summary": "s",
          "count": 3, "decision": None, "shown_title": f"title {key}", "shown_why": f"why {key}", "line": "value line"}
    it.update(kw)
    return it


class Base(unittest.TestCase):
    def setUp(self):
        self.d = {k: tempfile.mkdtemp() for k in ("engine", "state", "obs", "ctx", "scout", "ideas")}
        env = mock.patch.dict(os.environ, {"TC_IMPROVE_PROJECT": "proj", "TC_ENGINE_DIR": self.d["engine"], "TC_STATE": self.d["state"],
                                           "TC_OBSERVER_DIR": self.d["obs"], "TC_CONTEXT_DIR": self.d["ctx"],
                                           "TC_SCOUT_DIR": self.d["scout"], "TC_IDEAS_DIR": self.d["ideas"]})
        env.start()
        self.addCleanup(env.stop)
        for v in self.d.values():
            self.addCleanup(shutil.rmtree, v, True)
        F.engine_db(self.d["engine"])
        self.s = S.Store("proj")

    def post(self, *items, night=NIGHT):
        st = discover_post.load_state("proj")
        st["posts"][night] = {"key": f"discover-proj-{night}", "items": list(items), "footer": []}
        discover_post.save_state("proj", st)

    def stored(self, night=NIGHT):
        return discover_post.load_state("proj")["posts"][night]["items"]


class FileRecordsTheIdeaTest(Base):
    def test_file_click_records_project_time_and_idea_line_on_the_item(self):
        # mutation: drop the it["filed"] line in discover_post.click -> "filed" is missing, this fails
        self.post(item("k1"))
        res = discover_post.click("proj", "U1", f"ab:discover:file:proj:{findings.kid('k1')}", NOW)
        self.assertEqual(res, "filed")
        f = self.stored()[0]["filed"]
        self.assertEqual((f["project"], f["at"]), ("proj", findings.iso(NOW)))
        self.assertTrue(f["idea"].startswith("- [ ] "), f["idea"])
        self.assertIn("title k1: why k1 (evidence: s)", f["idea"])
        self.assertIn(f["idea"], (Path(self.d["ideas"]) / "proj.md").read_text())

    def test_dismiss_records_nothing(self):
        self.post(item("k1"))
        self.assertEqual(discover_post.click("proj", "U1", f"ab:discover:dismiss:proj:{findings.kid('k1')}", NOW), "dismissed")
        self.assertNotIn("filed", self.stored()[0])


class AdapterDraftsFiledItemsTest(Base):
    FILED = {"project": "proj", "at": "2026-12-01T10:00:00Z", "idea": "- [ ] 2026-12-01 10:00 · title k1: why k1"}

    def setUp(self):
        super().setUp()
        self.ideas(self.FILED["idea"])

    def ideas(self, *lines):
        (Path(self.d["ideas"]) / "proj.md").write_text("".join(l + "\n" for l in lines))

    def rows(self):
        return [(r["source"], r["kind"], r["state"], r["target"], r["reason"], r["title"]) for r in self.s.list()]

    def evidence(self):
        ev = self.s.list()[0]["evidence"]
        return json.loads(ev) if isinstance(ev, str) else ev

    def test_filed_item_becomes_one_drafted_proposal(self):
        # mutation: drop the filed branch in improve_adapters.discovery -> no row, this fails
        self.post(item("k1", decision="filed", filed=self.FILED), item("k2", n=2))
        self.assertEqual(A.run_all("proj", only="discovery"), {"discovery": 1})
        kid = findings.kid("k1")
        self.assertEqual(self.rows(), [("adapter", "spec", "drafted", f"idea:proj:{kid}", "adapter draft", "title k1")])
        self.assertEqual(self.evidence(), [{"type": "report", "ref": f"discover state#{NIGHT}/{kid}"}, {"type": "note", "ref": self.FILED["idea"]}])

    def test_rerun_and_a_later_post_of_the_same_item_add_nothing(self):
        # mutation: key the target on the night (f"idea:...:{night}:{kid}") -> the second post's copy is a second row, this fails
        self.post(item("k1", decision="filed", filed=self.FILED))
        A.run_all("proj", only="discovery")
        A.run_all("proj", only="discovery")
        self.post(item("k1", decision="filed", filed=self.FILED), night="2026-12-02")
        A.run_all("proj", only="discovery")
        self.assertEqual(len(self.s.list()), 1)

    def test_an_item_filed_before_the_record_uses_the_states_idea_line(self):
        # mutation: drop the fallback to st["filed"][key]["idea_line"] -> no row, this fails
        self.ideas("- [ ] 2026-11-20 10:00 · old idea")
        self.post(item("k1", decision="filed"))
        st = discover_post.load_state("proj")
        st["filed"]["k1"] = {"at": "2026-11-20T10:00:00Z", "idea_line": "- [ ] 2026-11-20 10:00 · old idea"}
        discover_post.save_state("proj", st)
        A.run_all("proj", only="discovery")
        self.assertEqual([r[3] for r in self.rows()], [f"idea:proj:{findings.kid('k1')}"])
        self.assertIn({"type": "note", "ref": "- [ ] 2026-11-20 10:00 · old idea"}, self.evidence())

    def test_a_filed_idea_no_longer_open_is_no_proposal(self):
        # mutation: drop the _still_open check in improve_adapters.discovery -> dropped / taken ideas become rows, this fails
        for line in ("- [-] 2026-12-01 10:00 · title k1: why k1",
                     "- [x] 2026-12-01 10:00 · title k1: why k1 → docs/superpowers/specs/x.md",
                     "- [ ] 2026-12-01 10:00 · title k1: reworded",
                     "- [ ] 2026-12-01 10:01 · something else"):
            with self.subTest(line=line):
                self.ideas(line)
                self.post(item("k1", decision="filed", filed=self.FILED))
                A.run_all("proj", only="discovery")
                self.assertEqual(self.rows(), [])
        self.ideas()   # an empty ideas file: nothing open
        A.run_all("proj", only="discovery")
        self.assertEqual(self.rows(), [])

    def test_a_still_open_idea_pushed_to_gitlab_counts(self):
        self.ideas("- [ ] 2026-12-01 10:00 · title k1: why k1 · gl#12")
        self.post(item("k1", decision="filed", filed=self.FILED))
        A.run_all("proj", only="discovery")
        self.assertEqual(len(self.rows()), 1)

    def test_an_undecided_or_dismissed_item_is_no_proposal(self):
        self.post(item("k1"), item("k2", n=2, decision="dismissed"))
        A.run_all("proj", only="discovery")
        self.assertEqual(self.rows(), [])

    def test_spec_path_items_keep_todays_handling(self):
        self.post(item("k1", path="docs/superpowers/specs/d.md", decision="filed", filed=self.FILED))
        A.run_all("proj", only="discovery")
        self.assertEqual([r[3] for r in self.rows()], ["docs/superpowers/specs/d.md"])

    def test_click_then_adapter_end_to_end(self):
        self.post(item("k1"))
        discover_post.click("proj", "U1", f"ab:discover:file:proj:{findings.kid('k1')}", NOW)
        A.run_all("proj", only="discovery")
        self.assertEqual([r[3] for r in self.rows()], [f"idea:proj:{findings.kid('k1')}"])


if __name__ == "__main__":
    unittest.main()
