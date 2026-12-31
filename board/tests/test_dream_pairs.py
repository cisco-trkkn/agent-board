import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import dream_check  # noqa: E402
import dream_pairs as DP  # noqa: E402
import dream_paths as P  # noqa: E402

A = "- the board listens on 7700 (files: docs/ports.md) · 2026-11-02 · src:abc234"
B = "- the board listens on 7701 (files: docs/ports.md) · 2026-11-20 · src:def567"
TWIN = "- the bridge listens on 7800 (files: docs/ports.md) · 2026-11-02 · src:abc234"
M = "- the board listens on 7700, set by PORT (files: docs/ports.md) · 2026-11-02 · src:abc234,ghi234"
ARCH = " · archived 2026-12-01"
MARK = " · superseded by def567"
NOW = 1798675200.0   # 2026-12-31 00:00 UTC


def rep(a, b):
    return [{"a": a, "b": b, "note": "ports differ"}]


def one(lines=(A, B), a=A, b=B):
    d = DP.new()
    [pid] = DP.record(d, list(lines), rep(a, b), NOW)
    return d, pid


class RecordTest(unittest.TestCase):
    def test_the_record(self):
        d = DP.new()
        [pid] = DP.record(d, [A, B], rep(A, B), NOW, sections={A: "Gotchas", B: "Map"})
        self.assertEqual(d, {"v": 1, "pairs": {pid: {
            "id": pid, "note": "ports differ", "first_seen": "2026-12-31T00:00:00Z",
            "a": {"ids": ["abc234"], "text": A, "section": "Gotchas"},
            "b": {"ids": ["def567"], "text": B, "section": "Map"},
            "state": "open", "judged": None, "why": None, "missed": 0, "asked": None, "ask_only": False,
            "closed": None}}})
        self.assertRegex(pid, r"^[a-z2-7]{6}$")

    def test_a_pair_is_recorded_once(self):
        d = DP.new()
        self.assertEqual(len(DP.record(d, [A, B], rep(A, B), NOW)), 1)
        self.assertEqual(DP.record(d, [A, B + ARCH], rep(B, A), NOW + 86400), [])
        self.assertEqual(len(d["pairs"]), 1)

    def test_the_stored_text_has_no_archive_suffixes(self):
        d, pid = one([A + ARCH + " · stale: docs/ports.md gone", B])
        self.assertEqual(d["pairs"][pid]["a"]["text"], A)

    def test_a_shared_src_id_does_not_mix_entries_up(self):     # mutation: match a side by ids before its text -> fails
        d = DP.new()
        DP.record(d, [TWIN, A, B], rep(A, B), NOW)
        DP.record(d, [TWIN, A, B], rep(TWIN, B), NOW)
        self.assertEqual(len(d["pairs"]), 2)
        first = min(d["pairs"].values(), key=lambda p: p["a"]["text"] != A)
        self.assertEqual(DP.find([TWIN, A, B], first["a"]), A)

    def test_find_returns_the_line_as_it_is_in_the_file(self):
        d, pid = one()
        self.assertEqual(DP.find([A + ARCH, B], d["pairs"][pid]["a"]), A + ARCH)

    def test_a_long_report_line_is_matched_by_its_first_60_characters(self):
        d = DP.new()
        self.assertEqual(len(DP.record(d, [A, B], rep(A[:60] + " and then reworded", B), NOW)), 1)
        self.assertEqual(DP.record(DP.new(), [A, B], rep(A[:59], B), NOW), [])
        other = A[:60] + " something else · 2026-11-02"
        self.assertEqual(DP.record(DP.new(), [A, other, B], rep(A[:60], B), NOW), [])

    def test_ignored_reports(self):
        for contradictions in (rep(A, "- not in either file · 2026-11-02"), rep("- nor this one · 2026-11-02", B),
                               rep(A, A), rep(A, A + ARCH), [{"a": A}], ["junk"]):
            self.assertEqual(DP.record(DP.new(), [A, B], contradictions, NOW), [], contradictions)
        self.assertEqual(DP.record(DP.new(), [A + ARCH + MARK, B], rep(A, B), NOW), [])

    def test_a_closed_pair_stays_closed(self):
        for state in ("settled", "answered", "no_conflict"):
            d, pid = one()
            DP.close(d["pairs"][pid], state, "run", NOW)
            self.assertEqual(DP.record(d, [A, B], rep(A, B), NOW + 86400), [])
            self.assertEqual((len(d["pairs"]), d["pairs"][pid]["state"]), (1, state))

    def test_a_gone_pair_opens_again(self):
        d, pid = one()
        d["pairs"][pid].update(judged="sig", asked="2026-12-01T00:00:00Z", missed=1)
        DP.sync(d, [B], NOW)
        self.assertEqual(DP.record(d, [A, B], rep(B, A), NOW + 86400), [])
        p = d["pairs"][pid]
        self.assertEqual((p["state"], p["closed"], p["judged"], p["asked"], p["missed"], p["ask_only"]),
                         ("open", None, None, None, 0, False))
        self.assertEqual(len(d["pairs"]), 1)

    def test_the_note_is_redacted(self):
        d = DP.new()
        [pid] = DP.record(d, [A, B], [{"a": A, "b": B, "note": "token ghp_" + "a" * 36}], NOW)
        self.assertNotIn("a" * 36, d["pairs"][pid]["note"])


class SyncTest(unittest.TestCase):
    def test_nothing_changed(self):
        d, pid = one()
        before = json.dumps(d)
        self.assertEqual(DP.sync(d, [A + ARCH, B], NOW), {"closed": [], "changed": []})
        self.assertEqual(json.dumps(d), before)

    def test_a_merged_entry_is_followed_by_its_ids(self):
        d, pid = one()
        d["pairs"][pid].update(judged="sig", asked="2026-12-01T00:00:00Z", missed=1)
        self.assertEqual(DP.sync(d, [M, B], NOW, sections={M: "Map"}), {"closed": [], "changed": [pid]})
        p = d["pairs"][pid]
        self.assertEqual((p["a"]["text"], p["a"]["ids"], p["a"]["section"]), (M, ["abc234", "ghi234"], "Map"))
        self.assertEqual((p["judged"], p["asked"], p["missed"]), (None, None, 0))

    def gone(self, lines):
        d, pid = one()
        self.assertEqual(DP.sync(d, lines, NOW), {"closed": [pid], "changed": []})
        p = d["pairs"][pid]
        self.assertEqual((p["state"], p["closed"]["by"], p["closed"]["at"]), ("gone", "run", "2026-12-31T00:00:00Z"))

    def test_gone_when_a_side_is_missing(self):
        self.gone([A])
        self.gone([B])

    def test_gone_when_both_were_merged_into_one_line(self):
        self.gone(["- the board listens on 7700 or 7701 · 2026-12-01 · src:abc234,def567"])

    def test_gone_when_two_lines_cite_the_id_and_neither_has_the_text(self):
        self.gone([TWIN, "- the board port · 2026-12-01 · src:abc234", B])

    def test_a_marked_side_closes_as_settled(self):
        d, pid = one()
        self.assertEqual(DP.sync(d, [B, A + ARCH + MARK], NOW), {"closed": [pid], "changed": []})
        p = d["pairs"][pid]
        self.assertEqual(p["state"], "settled")
        self.assertEqual(p["closed"], {"at": "2026-12-31T00:00:00Z", "by": "run", "run": None, "loser": "a",
                                       "from": "archive", "line": A + ARCH, "evidence": None})

    def test_a_closed_pair_is_left_alone(self):
        d, pid = one()
        DP.close(d["pairs"][pid], "answered", "user", NOW)
        before = json.dumps(d)
        self.assertEqual(DP.sync(d, [], NOW), {"closed": [], "changed": []})
        self.assertEqual(json.dumps(d), before)


class StateTest(unittest.TestCase):
    def test_open_pairs_oldest_first_then_id(self):
        d = DP.new()
        for pid, seen, state in (("ccc", "2026-12-02", "open"), ("bbb", "2026-12-01", "open"),
                                 ("aaa", "2026-12-02", "open"), ("ddd", "2026-11-01", "settled")):
            d["pairs"][pid] = {"id": pid, "first_seen": seen, "state": state}
        self.assertEqual([p["id"] for p in DP.open_pairs(d)], ["bbb", "aaa", "ccc"])

    def test_close_and_reopen(self):
        d, pid = one()
        p = d["pairs"][pid]
        p.update(judged="sig", asked="x")
        DP.close(p, "answered", "user", NOW, loser="b", line=B)
        self.assertEqual((p["state"], p["closed"]["by"], p["closed"]["run"], p["closed"]["loser"], p["closed"]["line"]),
                         ("answered", "user", None, "b", B))
        DP.reopen(p, NOW)
        self.assertEqual((p["state"], p["ask_only"], p["asked"], p["judged"], p["closed"]),
                         ("open", True, None, None, None))


class FileTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        p = mock.patch.dict(os.environ, {"TC_CONTEXT_DIR": self.tmp.name, "HOME": self.tmp.name})
        p.start()
        self.addCleanup(p.stop)
        self.f = Path(self.tmp.name) / "dream" / "p" / "pairs.json"

    def run_dir(self, run, outcome, contradictions):
        out = P.run_dir("p", run) / "out"
        out.mkdir(parents=True)
        (out / "run.json").write_text(json.dumps({"outcome": outcome}))
        (out / "report.json").write_text(json.dumps({"contradictions": contradictions}))

    def test_save_then_load(self):
        self.assertEqual(DP.pairs_path("p"), self.f)
        d, pid = one()
        DP.save("p", d)
        self.assertEqual(DP.load("p", [], NOW), d)
        self.assertEqual([x.name for x in self.f.parent.iterdir()], ["pairs.json"])

    def test_the_reports_on_disk_are_taken_over_once(self):
        C = "- logs are in state/ · 2026-11-02"
        D = "- logs are in var/ · 2026-11-03"
        self.run_dir("20261201-0330", "ok", rep(A, B))
        self.run_dir("20261202-0330", "unchanged", rep(B, A))
        self.run_dir("20261203-0330", "failed", rep(C, D))
        (P.run_dir("p", "20261204-0330") / "out").mkdir(parents=True)          # a run with no record
        self.run_dir("20261205-0330", "ok", rep(C, A))
        d = DP.load("p", [A, B, C, D], NOW)
        self.assertEqual([(p["a"]["text"], p["b"]["text"]) for p in DP.open_pairs(d)], [(A, B), (C, A)])
        first = DP.open_pairs(d)[0]
        self.assertEqual(first["first_seen"], P.iso_utc(P.id_time("20261201-0330")))
        self.assertEqual((first["judged"], first["asked"]), (None, None))
        self.assertFalse(self.f.exists())
        DP.save("p", d)
        self.run_dir("20261206-0330", "ok", rep(C, D))
        self.assertEqual(DP.load("p", [A, B, C, D], NOW), d)

    def test_an_unreadable_file_raises_and_keeps_its_bytes(self):
        self.f.parent.mkdir(parents=True)
        self.run_dir("20261201-0330", "ok", rep(A, B))
        for bad in (b"{", b"\xff\xfe", b"[]", b'{"v": 1}'):
            self.f.write_bytes(bad)
            with self.assertRaises(ValueError):
                DP.load("p", [A, B], NOW)
            self.assertEqual(self.f.read_bytes(), bad)


if __name__ == "__main__":
    unittest.main()
