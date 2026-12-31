# tier: fast
"""dream_discord.post_run: the nightly post lists the entries added from lead transcripts. Scratch TC_STATE; nothing is posted."""
import json
import os
import re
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
        self.tmp = Path(tmp.name)
        p = mock.patch.dict(os.environ, {k: f"{tmp.name}/{k.lower()}" for k in
                            ("TC_STATE", "TC_CONTEXT_DIR", "TC_ENGINE_DIR", "TC_IDEAS_DIR", "HOME",
                             "TASK_OBSERVER_WORKSPACE")})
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

    def pair(self, i=0, long=False, **evidence):
        kept, gone = "the board listens on 7701", "the board listens on 7700"
        if long:
            kept, gone = kept + " k" * 340, gone + " g" * 340
        ev = {"kind": "file", "ref": "docs/ports.md", "day": "2026-12-20", "quote": "port = 7701"}
        if long:
            ev["quote"] = "port = 7701 " + "q" * 300
        ev.update(evidence)
        line = "- {} (files: docs/ports.md) · 2026-11-02 · src:abc234"
        return {"pair": "k3v7a" + "bcdefghij"[i], "kept": line.format(kept), "superseded": line.format(gone),
                "evidence": ev}

    def run_dir(self):
        d = self.tmp / "run"
        (d / "out").mkdir(parents=True, exist_ok=True)
        (d / "out" / "diff.txt").write_text("d")
        return str(d)

    def quiet(self, **kw):
        """A night that only settled."""
        kw.setdefault("settled", [self.pair()])
        return self.res(counts={"merged": 0, "archived": 0, "stale": 0, "added": 0}, summary="fake summary", **kw)

    def test_a_settled_pair_has_its_line_after_the_counts(self):
        DD.notify(self.quiet(run_dir=self.run_dir()))
        self.assertEqual(self.text(), "🌙 memory: merged 0, archived 0, stale 0, added 0; 0 proposals; 0 contradictions\n"
                         "settled with proof (undo one: tmux-ctl context dream-reopen p <pair>):\n"
                         '⚖️ k3v7ab: kept "the board listens on 7701" over "the board listens on 7700" · '
                         'file docs/ports.md, 2026-12-20: "port = 7701"\nfake summary')

    def test_a_settled_only_night_posts_progress_with_revert_and_both_files(self):   # mutation: drop `settled` from the gate
        r = self.quiet(run_dir=self.run_dir(), settled=[self.pair(long=True)])
        DD.notify(r)
        [op] = self.ops()
        self.assertEqual((op["tier"], op["mention_user"], [b["label"] for b in op["buttons"]]), ("progress", False, ["Revert"]))
        self.assertEqual([Path(f).name for f in op["files"]], ["diff.txt", "settled.txt"])
        full = Path(op["files"][1]).read_text()
        for key in ("kept", "superseded"):
            self.assertIn(r["settled"][0][key], full)
        self.assertIn("port = 7701 " + "q" * 300, full)

    def test_a_commit_shows_twelve_characters(self):
        DD.notify(self.quiet(settled=[self.pair(kind="commit", ref="0123456789abcdef0123", quote="move the port")]))
        self.assertIn('· commit 0123456789ab, 2026-12-20: "move the port"\n', self.text())

    def test_eight_long_pairs_all_keep_their_line(self):   # mutation: a fixed cut per line loses the last pairs
        pairs = [self.pair(i, long=True) for i in range(8)]
        DD.notify(self.quiet(settled=pairs))
        t = self.text()
        self.assertLessEqual(len(t), DD.TEXT_MAX)
        lines = [l for l in t.split("\n") if l.startswith("⚖️")]
        self.assertEqual(len(lines), 8)
        for i, l in enumerate(lines):
            self.assertIn(pairs[i]["pair"], l)
            for part in ('kept "…listens on 7701', 'over "…listens on 7700', 'file docs/ports.md, 2026-12-20: "port'):
                self.assertIn(part, l)
        self.assertTrue(t.endswith("\nfake summary"))

    def test_a_long_evidence_path_keeps_every_line(self):   # mutation: an uncut path -> the post is over the limit
        ref = "report:/" + "very-long-folder/" * 20 + "progress.md:14"
        pairs = [self.pair(i, long=True, kind="record", ref=ref) for i in range(8)]
        DD.notify(self.quiet(settled=pairs))
        t = self.text()
        self.assertLessEqual(len(t), DD.TEXT_MAX)
        lines = [l for l in t.split("\n") if l.startswith("⚖️")]
        self.assertEqual(len(lines), 8)
        for l in lines:
            self.assertIn("progress.md:14, 2026-12-20", l)

    def test_contradictions_alone_post_nothing(self):   # mutation: keep `or n` in the condition
        two = [{"a": "x", "b": "y", "note": "n"}] * 2
        r = self.quiet(settled=[], contradictions=two)
        DD.notify(r)
        self.assertEqual((self.ops(), r["posted"]), ([], False))

    def test_contradictions_get_no_decision_post(self):   # mutation: keep the contradictions op
        DD.notify(self.res(contradictions=[{"a": "x", "b": "y", "note": "n"}]))
        self.assertEqual([op["tier"] for op in self.ops()], ["progress"])

    def test_settled_lines_note_and_summary_survive_a_hundred_filed(self):   # mutation: cut at the end only
        filed = [{"kind": "idea", "text": f"proposal {i:02d} " + "x" * 200} for i in range(100)]
        note = "3 left over the limit of 100 a run"
        item = {"entry": "y" * 80, "id": "abc234"}
        DD.notify(self.quiet(settled=[self.pair(i, long=True) for i in range(3)], proposals=filed, filed=filed,
                             filed_note=note, from_sessions=[item]))
        t = self.text()
        self.assertLessEqual(len(t), DD.TEXT_MAX)
        lines = t.split("\n")
        self.assertEqual(lines[1], note)
        self.assertEqual([i for i, l in enumerate(lines) if l.startswith("⚖️")], [3, 4, 5])
        self.assertEqual(lines[6], "from lead transcripts (reply `drop <id>` to remove one):")
        self.assertIn(f"+ {'y' * 80} · src:abc234", lines)
        shown = len([l for l in lines if l.startswith("filed: ")])
        self.assertLess(shown, 8)
        self.assertIn(f"… and {100 - shown} more filed", lines)
        self.assertEqual(lines[-1], "fake summary")

    def test_a_huge_summary_and_list_still_leave_both_in(self):   # mutation: the list may fill the post
        items = [{"entry": "z" * 200, "id": f"abc{i:03d}"} for i in range(12)]
        r = self.quiet(settled=[self.pair(i, long=True) for i in range(8)], from_sessions=items)
        r["summary"] = "s" * 3000
        DD.notify(r)
        t = self.text()
        self.assertEqual(len(t), DD.TEXT_MAX)
        self.assertEqual(len([l for l in t.split("\n") if l.startswith("⚖️")]), 8)
        self.assertIn("\n" + "s" * DD.SUMMARY_MIN, t)

    def test_a_long_project_name_keeps_the_revert_command_and_the_settled_lines(self):
        p = "p" * 90
        d = tc_env.discord_dir(p)
        d.mkdir(parents=True)
        (d / "bridge.json").write_text(json.dumps({"channel": "C1"}))
        r = self.quiet(project=p, settled=[self.pair(i, long=True) for i in range(3)])
        r["summary"] = "s" * 3000
        DD.notify(r)
        [op] = [json.loads(f.read_text()) for f in (d / "outbox").glob("*.json")]
        self.assertTrue(op["text"].endswith(f"\nrevert: tmux-ctl context dream-revert {p} {RUN}"))
        self.assertIn("\n" + "s" * DD.SUMMARY_MIN, op["text"])

    def test_texts_of_a_pair_are_redacted(self):   # mutation: post the texts as they are
        token = "ghp_" + "a1B2" * 9
        pair = self.pair(quote="token = " + token)
        pair["kept"] = f"- the token is {token} · 2026-11-02"
        DD.notify(self.quiet(settled=[pair], run_dir=self.run_dir()))
        [op] = self.ops()
        self.assertNotIn(token, op["text"])
        self.assertNotIn(token, Path(op["files"][1]).read_text())

    LATE = "the dev server of the board starts with the whole project, reads bridge.json and then listens on port {} for it"

    def late(self, i=0, **evidence):
        """A pair whose entries differ only after character 80."""
        pair = self.pair(i, **evidence)
        pair["kept"], pair["superseded"] = (f"- {self.LATE.format(n)} · 2026-11-02" for n in (7701, 7700))
        return pair

    def shown(self):
        """(line, kept, superseded) of each settled line."""
        lines = [l for l in self.text().split("\n") if l.startswith("⚖️")]
        return [(l, *re.match(r'⚖️ \S+: kept "(.*?)" over "(.*?)" · ', l).groups()) for l in lines]

    def test_eight_pairs_that_differ_late_show_the_difference(self):   # mutation: cut both entries from the end
        ref = "docs/superpowers/plans/" + "a-long-plan-name/" * 6 + "progress.md"
        pairs = [self.late(i, ref=ref, quote="the board listens on port 7701 " + "q" * 80) for i in range(8)]
        for pair in pairs:   # a long tail too: no line can stand whole
            for k in ("kept", "superseded"):
                pair[k] = pair[k].replace(" · ", " and nothing else" * 20 + " · ")
        DD.notify(self.quiet(settled=pairs, filed_note="3 proposals not filed: x", run_dir=self.run_dir()))
        self.assertLessEqual(len(self.text()), DD.TEXT_MAX)
        self.assertIn("undo one: tmux-ctl context dream-reopen p <pair>", self.text())
        got = self.shown()
        self.assertEqual(len(got), 8)
        for i, (line, kept, gone) in enumerate(got):
            self.assertIn(f"⚖️ {pairs[i]['pair']}: ", line)
            self.assertNotEqual(kept, gone)
            self.assertIn("port 7701", kept)
            self.assertIn("port 7700", gone)
            self.assertRegex(line, r' · file …[^ ]{28}progress\.md, 2026-12-20: "')
            self.assertTrue(kept.startswith("…") and gone.startswith("…"), line)
            self.assertIn(kept[1:].split()[0], self.LATE.split())   # starts on a whole word
            self.assertRegex(line, r': "[^"]{20,26}"$')

    def test_one_pair_with_a_very_long_reference_keeps_its_end(self):   # mutation: no cap on the ref
        DD.notify(self.quiet(settled=[self.late(ref="docs/" + "very-long-folder/" * 100 + "progress.md:14")]))
        [(line, kept, gone)] = self.shown()
        self.assertEqual((kept, gone), (self.LATE.format(7701), self.LATE.format(7700)))
        ref = re.search(r" · file (\S+), 2026-12-20", line).group(1)
        self.assertEqual((ref[0], len(ref), ref[-len("progress.md:14"):]), ("…", DD.REF_MAX, "progress.md:14"))

    def test_nothing_is_cut_that_fits(self):   # mutation: a fixed limit a line, or the quote always cut
        pairs = [self.late(i, quote="the board listens on port 7701 and says so in its log") for i in range(2)]
        DD.notify(self.quiet(settled=pairs))
        for line, kept, gone in self.shown():
            self.assertEqual((kept, gone), (self.LATE.format(7701), self.LATE.format(7700)))
            self.assertTrue(line.endswith(': "the board listens on port 7701 and says so in its log"'), line)

    def test_entries_that_differ_only_in_their_files_still_differ(self):   # mutation: always show the bare text
        pair = self.pair()
        pair["kept"], pair["superseded"] = (f"- the port is set here (files: {f}) · 2026-11-02" for f in ("a.py", "b.py"))
        DD.notify(self.quiet(settled=[pair]))
        [(_, kept, gone)] = self.shown()
        self.assertEqual((kept.count("a.py"), gone.count("b.py")), (1, 1))

    def test_markdown_in_a_pair_cannot_swallow_lines(self):   # mutation: post the marks as they are
        pair = self.pair(quote="run ```sh``` || now", ref="docs/`a`|b.md")
        pair["kept"] = "- use ```sh rm``` here ||spoil · 2026-11-02"
        DD.notify(self.quiet(settled=[pair], run_dir=self.run_dir()))
        [op] = self.ops()
        line = [l for l in op["text"].split("\n") if l.startswith("⚖️")][0]
        self.assertNotIn("`", line)
        self.assertNotIn("|", line)
        self.assertIn("```sh rm```", Path(op["files"][1]).read_text())

    def test_no_transcript_header_without_an_entry(self):   # mutation: keep the header
        r = self.quiet(settled=[self.late(i) for i in range(8)], from_sessions=[{"entry": "y" * 900, "id": "abc234"}])
        r["summary"] = "s" * 3000
        DD.notify(r)
        self.assertNotIn("from lead transcripts", self.text())
        self.assertIn("\n… and 1 more from transcripts (see diff.txt)\n", self.text())   # not silently

    def test_eight_long_pairs_count_the_transcript_entries_left_out(self):   # mutation: a floor of 200; no count line
        for count in (1, 3):
            for f in (self.d / "outbox").glob("*.json"):
                f.unlink()
            items = [{"entry": f"learned {i} " + "y" * 70, "id": f"abc23{i}"} for i in range(count)]
            r = self.quiet(settled=[self.pair(i, long=True) for i in range(8)], from_sessions=items)
            r["summary"] = "s" * 3000
            DD.notify(r)
            t = self.text()
            lines = t.split("\n")
            self.assertLessEqual(len(t), DD.TEXT_MAX)
            self.assertEqual(len([l for l in lines if l.startswith("⚖️")]), 8)
            shown = [l for l in lines if l.startswith("+ ")]
            self.assertEqual(shown, [f"+ {i['entry']} · src:{i['id']}" for i in items[:len(shown)]])
            more = [l for l in lines if "more from transcripts" in l]
            left = count - len(shown)
            self.assertEqual(more, [f"… and {left} more from transcripts (see diff.txt)"] if left else [])
            self.assertEqual((len(shown) >= 1, bool(left)), (True, count == 3))
            self.assertIn("\n" + "s" * DD.SUMMARY_MIN, t)

    def test_a_post_with_no_room_left_and_no_transcript_entry_is_still_written(self):   # mutation: split an empty list
        p = "p" * 90
        d = tc_env.discord_dir(p)
        d.mkdir(parents=True)
        (d / "bridge.json").write_text(json.dumps({"channel": "C1"}))
        filed = [{"kind": "idea", "text": f"proposal {i:02d} " + "x" * 200} for i in range(30)]
        note = f"5 left over the limit of 100 a run: tmux-ctl context dream-file {p} {RUN}"
        ref = "docs/superpowers/plans/" + "a-long-plan-name/" * 6 + "progress.md"   # the lines overrun their share
        r = self.quiet(project=p, settled=[self.pair(i, long=True, ref=ref) for i in range(8)], proposals=filed,
                       filed=filed, filed_note=note)
        r["summary"] = "s" * 3000
        self.assertTrue(DD.post_run(r))
        [op] = [json.loads(f.read_text()) for f in (d / "outbox").glob("*.json")]
        self.assertLessEqual(len(op["text"]), DD.TEXT_MAX)
        self.assertIn(note, op["text"])


if __name__ == "__main__":
    unittest.main()
