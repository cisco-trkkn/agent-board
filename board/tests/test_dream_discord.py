# tier: fast
"""dream_discord.post_run: the nightly post lists the entries added from lead transcripts. Scratch TC_STATE; nothing is posted."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import dream_discord as DD  # noqa: E402
import tc_env  # noqa: E402

RUN = "20261211-0300"


class PostRunTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        p = mock.patch.dict(os.environ, {"TC_STATE": tmp.name + "/state", "TC_CONTEXT_DIR": tmp.name + "/ctx"})
        p.start()
        self.addCleanup(p.stop)
        self.d = tc_env.discord_dir("p")
        self.d.mkdir(parents=True)
        (self.d / "bridge.json").write_text(json.dumps({"channel": "C1"}))

    def res(self, **kw):
        r = {"project": "p", "run": RUN, "outcome": "ok", "dry_run": False, "counts": {"merged": 0, "archived": 0, "stale": 0,
             "added": 1}, "proposals": [], "contradictions": [], "summary": "fake summary", "from_sessions": []}
        r.update(kw)
        return r

    def text(self):
        [op] = [json.loads(f.read_text()) for f in sorted((self.d / "outbox").glob("*.json"))]
        return op["text"]

    def test_entries_from_transcripts_are_listed_with_their_ids(self):   # mutation: drop `learned` from text -> fails
        item = {"entry": "the user (2026-12-11): \"Keep the awake hold on\" even when the queue pauses (files", "id": "abc234"}
        self.assertTrue(DD.post_run(self.res(from_sessions=[item])))
        self.assertEqual(self.text(), "🌙 memory: merged 0, archived 0, stale 0, added 1; 0 proposals; 0 contradictions\n"
                                      "from lead transcripts (reply `drop <id>` to remove one):\n"
                                      f"+ {item['entry']} · src:abc234\nfake summary")

    def ops(self):
        return [json.loads(f.read_text()) for f in sorted((self.d / "outbox").glob("*.json"))]

    FILED = [{"kind": "idea", "text": "cache the digest"}]

    def test_filed_proposals_are_listed_and_the_only_button_is_revert(self):   # mutation: keep File proposals -> 2 buttons
        DD.notify(self.res(proposals=[dict(self.FILED[0], evidence=[])], filed=self.FILED,
                           filed_note="skipped 1 observer (no task-observer script)"))
        [op] = self.ops()
        t = op["text"]
        self.assertLess(t.index("skipped 1 observer (no task-observer script)"), t.index('filed: idea "cache the digest"'))
        self.assertLess(t.index('filed: idea "cache the digest"'), t.index("fake summary"))
        self.assertEqual([b["label"] for b in op["buttons"]], ["Revert"])

    def test_an_unchanged_night_that_filed_posts_one_line_without_buttons(self):
        r = self.res(outcome="unchanged", counts=None, filed=self.FILED, filed_note="")
        DD.notify(r)
        [op] = self.ops()
        self.assertEqual(op["text"], '🌙 memory: no changes\nfiled: idea "cache the digest"')
        self.assertNotIn("buttons", op)
        self.assertTrue(r["posted"])

    def test_a_long_post_keeps_the_note_and_lists_eight(self):   # mutation: note after the lines -> cut away
        filed = [{"kind": "idea", "text": f"proposal {i:02d} " + "x" * 200} for i in range(30)]
        note = "5 left over the limit of 100 a run"
        DD.notify(self.res(filed=filed, filed_note=note, summary="s" * 3000, proposals=filed))
        t = self.text()
        self.assertLessEqual(len(t), DD.TEXT_MAX)
        lines = t.split("\n")
        self.assertEqual(lines[1], note)
        self.assertEqual(len([l for l in lines if l.startswith("filed: ")]), 8)
        self.assertEqual(lines[10], "… and 22 more filed")
        self.assertTrue(lines[11].startswith("sss"))

    def test_an_unchanged_night_with_only_a_note_is_posted(self):   # mutation: require filed -> nothing posted
        DD.notify(self.res(outcome="unchanged", counts=None, filed=[], filed_note="3 proposals not filed: x"))
        self.assertEqual(self.text(), "🌙 memory: no changes\n3 proposals not filed: x")

    def test_an_unchanged_night_that_filed_nothing_posts_nothing(self):
        DD.notify(self.res(outcome="unchanged", counts=None, filed=[], filed_note=""))
        self.assertEqual(self.ops(), [])

    def test_no_list_without_transcript_entries(self):
        self.assertTrue(DD.post_run(self.res()))
        self.assertEqual(self.text(), "🌙 memory: merged 0, archived 0, stale 0, added 1; 0 proposals; 0 contradictions\n"
                                      "fake summary")

    def test_a_long_summary_is_cut_before_the_list(self):
        item = {"entry": "x" * 80, "id": "abc234"}
        DD.post_run(self.res(from_sessions=[item], summary="s" * 3000))
        t = self.text()
        self.assertEqual(len(t), DD.TEXT_MAX)
        self.assertIn(f"+ {'x' * 80} · src:abc234\n", t)


if __name__ == "__main__":
    unittest.main()
