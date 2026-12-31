import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import context  # noqa: E402
import dream_check as dc  # noqa: E402

REAL = Path.home() / ".local/state/agent-board/context"


def doc(map=(), run=(), gotchas=(), decisions=(), title="# p: shared agent context\nLast curated: 2026-11-18\n"):
    out = [title] if title else []
    for name, lines in (("Map", map), ("How to run", run), ("Gotchas", gotchas), ("Decisions", decisions)):
        out.append(f"## {name}\n")
        out.extend(lines)
        if lines:
            out.append("")
    return "\n".join(out).rstrip("\n") + "\n"


def e(text, date="2026-11-01", files=None, suffix=""):
    f = f" (files: {', '.join(files)})" if files is not None else ""
    return f"- {text}{f} · {date}{suffix}"


REPORT = {"changed": {"merged": [], "archived": 0, "stale": 0, "added": 0},
          "contradictions": [], "proposals": [], "summary": "s"}


def rep(**kw):
    r = json.loads(json.dumps(REPORT))
    r.update(kw)
    return r


EMPTY = doc(title="")
A = e("alpha fact one", files=["a.py"])
B = e("beta fact two", files=["b.py"])


class ParseTest(unittest.TestCase):
    def test_ok(self):
        ents, probs = dc.parse(doc(map=[A], gotchas=[B]))
        self.assertEqual(probs, [])
        self.assertEqual(ents, [("Map", A), ("Gotchas", B)])

    def test_missing_heading(self):
        _, probs = dc.parse("## Map\n\n## Gotchas\n\n## Decisions\n")
        self.assertTrue(any("headings" in p for p in probs))

    def test_stray_line(self):
        _, probs = dc.parse(doc(map=[A, "stray prose"]))
        self.assertTrue(any("not an entry" in p for p in probs))

    def test_undated_entry(self):
        _, probs = dc.parse(doc(map=["- no date here"]))
        self.assertTrue(any("not a valid entry" in p for p in probs))

    def test_date_of_is_the_entry_date_not_archived(self):
        line = e("x", date="2026-10-01", suffix=" · archived 2026-11-18")
        self.assertEqual(dc.date_of(line), "2026-10-01")
        line = e("x", date="2026-10-01", suffix=" · archived 2026-11-18 · stale: a.py gone")
        self.assertEqual(dc.date_of(line), "2026-10-01")
        self.assertEqual(dc.base(line), e("x", date="2026-10-01"))

    def test_real_files_parse(self):
        if not (REAL / "agent-board.md").exists():
            self.skipTest("no real context files")
        for p in sorted(REAL.glob("*.md")):
            if p.name.endswith(".lock"):
                continue
            _, probs = dc.parse(p.read_text())
            self.assertEqual(probs, [], p.name)
        ents, _ = dc.parse((REAL / "agent-board.md").read_text())
        self.assertTrue(ents)


class CapTest(unittest.TestCase):
    @unittest.skipUnless(hasattr(context, "CAP"), "context.CAP not added yet (Task 1)")
    def test_cap_matches_context(self):
        self.assertEqual(dc.CAP, context.CAP)

    def core_of(self, n):
        pad = "x" * (n - len(doc(map=[e("")]).encode()))
        core = doc(map=[e(pad)])
        self.assertEqual(len(core.encode()), n)
        return core

    def test_over_cap_rejected(self):
        core = self.core_of(3500)
        self.assertIsNone(dc.check(core, EMPTY, core, EMPTY, REPORT))
        self.assertEqual(dc.check(EMPTY, EMPTY, self.core_of(3501), EMPTY, REPORT),
                         "core over 3500 bytes (3501)")

    def test_cap_is_bytes_not_chars(self):
        core = doc(map=[e("é" * 1800)])
        self.assertLess(len(core), 3500)
        self.assertTrue(dc.check(EMPTY, EMPTY, core, EMPTY, REPORT).startswith("core over 3500 bytes"))


class CheckTest(unittest.TestCase):
    def chk(self, oc, oa, nc, na, report=REPORT, root=None):
        return dc.check(oc, oa, nc, na, report, root)

    def test_unchanged_passes(self):
        self.assertIsNone(self.chk(doc(map=[A]), EMPTY, doc(map=[A]), EMPTY))

    def test_an_entry_may_not_leave_decisions(self):   # mutation: no section check -> None
        d = e("keep the port", "2026-11-01")
        old = doc(map=[A], decisions=[d])
        moved = d + " · archived 2026-12-01"
        for new_core, new_arch in ((doc(map=[A], gotchas=[d]), EMPTY), (doc(map=[A]), doc(gotchas=[moved], title=""))):
            self.assertEqual(self.chk(old, EMPTY, new_core, new_arch), "entry left Decisions: " + d[:60])

    def test_a_decision_may_stay_or_be_archived_under_decisions(self):
        d = e("keep the port", "2026-11-01")
        self.assertIsNone(self.chk(doc(decisions=[d]), EMPTY, doc(decisions=[d]), EMPTY))
        self.assertIsNone(self.chk(doc(decisions=[d]), EMPTY, doc(),
                                   doc(decisions=[d + " · archived 2026-12-01"], title="")))

    def merged(self, into, *originals):
        return dict(REPORT, changed=dict(REPORT["changed"], merged=[{"into": into[:60], "from": [o[:60] for o in originals]}]))

    def test_a_decision_may_not_leave_through_a_merge_or_a_rewording(self):   # mutation: check verbatim lines only
        d, other = e("keep the port", "2026-11-01"), e("the port is 7700", "2026-11-02")
        new = e("keep the port as it is", "2026-11-02")
        for originals in ((d,), (d, other)):
            old = doc(gotchas=list(originals[1:]), decisions=[d])
            self.assertEqual(self.chk(old, EMPTY, doc(gotchas=[new]), EMPTY, self.merged(new, *originals)),
                             "decision merged out of Decisions: " + new[:60])

    def test_a_short_archived_decision_may_not_leave_through_a_rewording(self):   # mutation: match base lines
        d, new = e("p", "2026-11-01"), e("q", "2026-11-01")
        old_arch = doc(decisions=[d + " · archived 2026-12-01"], title="")
        new_arch = doc(gotchas=[new + " · archived 2026-12-01"], title="")
        report = self.merged(new + " · archived 2026-12-01", d + " · archived 2026-12-01")
        self.assertTrue(self.chk(doc(), old_arch, doc(), new_arch, report).startswith("decision merged out"))
        kept = doc(decisions=[new + " · archived 2026-12-01"], title="")
        self.assertIsNone(self.chk(doc(), old_arch, doc(), kept, report))

    def test_two_decisions_may_be_merged_inside_decisions(self):
        d, f = e("keep the port", "2026-11-01"), e("keep the host", "2026-11-02")
        new = e("keep the port and the host", "2026-11-02")
        old = doc(decisions=[d, f])
        self.assertIsNone(self.chk(old, EMPTY, doc(decisions=[new]), EMPTY, self.merged(new, d, f)))
        archived = doc(decisions=[d + " · archived 2026-12-01", f + " · archived 2026-12-01"], title="")
        self.assertIsNone(self.chk(old, EMPTY, doc(decisions=[new]), archived, self.merged(new, d, f)))

    def test_a_decision_that_stays_may_be_named_in_a_merge_elsewhere(self):   # mutation: fail on any decision in `from`
        d, a, b = e("keep the port", "2026-11-01"), e("the host is x", "2026-11-02"), e("the host is y", "2026-11-02")
        new = e("the host is x or y", "2026-11-02")
        old = doc(gotchas=[a, b], decisions=[d])
        self.assertIsNone(self.chk(old, EMPTY, doc(gotchas=[new], decisions=[d]), EMPTY, self.merged(new, a, b, d)))

    def test_lost_entry_rejected(self):
        r = self.chk(doc(map=[A, B]), EMPTY, doc(map=[A]), EMPTY)
        self.assertEqual(r, "entry lost: " + B[:60])

    def test_moved_entry_with_suffixes_is_not_lost(self):
        moved = A + " · archived 2026-11-18 · stale: a.py gone"
        self.assertIsNone(self.chk(doc(map=[A]), EMPTY, doc(), doc(map=[moved])))

    def test_lost_from_old_archive(self):
        old_a = doc(map=[A + " · archived 2026-11-01"])
        self.assertTrue(self.chk(doc(), old_a, doc(), EMPTY).startswith("entry lost: "))

    def test_archived_entry_in_core(self):
        r = self.chk(doc(map=[A]), EMPTY, doc(map=[A + " · archived 2026-11-18"]), EMPTY)
        self.assertEqual(r, "core invalid: archived entry in the core")
        r = self.chk(doc(map=[A]), EMPTY, doc(map=[A + " · stale: a.py gone"]), EMPTY)
        self.assertEqual(r, "core invalid: archived entry in the core")

    def test_core_invalid_first_problem(self):
        r = self.chk(EMPTY, EMPTY, doc(map=["junk"]), EMPTY)
        self.assertTrue(r.startswith("core invalid: line "))

    def test_archive_invalid(self):
        r = self.chk(EMPTY, EMPTY, EMPTY, doc(map=["junk"]))
        self.assertTrue(r.startswith("archive invalid: "))

    def test_empty_archives_are_skeletons(self):
        self.assertIsNone(self.chk(doc(map=[A]), "", doc(map=[A]), ""))

    def test_report_invalid_comes_first(self):
        r = self.chk(doc(map=[A]), EMPTY, doc(map=["junk"]), EMPTY, report=[])
        self.assertTrue(r.startswith("report invalid: "))

    # merges (G3)
    def merge_case(self, new, into=None, declared=True):
        old = [e("first part", files=["a.py"]), e("second part", files=["b.py"])]
        merged = [{"into": new[:60] if into is None else into, "from": [o[:60] for o in old]}] if declared else []
        report = rep(changed={**REPORT["changed"], "merged": merged})
        return self.chk(doc(map=old), EMPTY, doc(map=[new]), EMPTY, report)

    def test_merged_entry_accepted(self):
        new = e("first and second part", date="2026-11-10", files=["a.py", "b.py", "c.py"])
        self.assertIsNone(self.merge_case(new))

    def test_merge_dropping_a_file_rejected(self):
        new = e("first and second part", date="2026-11-10", files=["a.py"])
        self.assertTrue(self.merge_case(new).startswith("entry lost: "))

    def test_merge_with_older_date_rejected(self):
        new = e("first and second part", date="2026-10-01", files=["a.py", "b.py"])
        self.assertTrue(self.merge_case(new).startswith("entry lost: "))

    def test_undeclared_merge_rejected(self):
        new = e("first and second part", date="2026-11-10", files=["a.py", "b.py"])
        self.assertTrue(self.merge_case(new, declared=False).startswith("entry lost: "))

    def test_merge_into_missing_entry_rejected(self):
        new = e("first and second part", date="2026-11-10", files=["a.py", "b.py"])
        self.assertTrue(self.merge_case(new, into="- nothing like this").startswith("entry lost: "))

    # stale (G5)
    def test_stale_claim_file_exists(self):
        stale = A + " · archived 2026-11-18 · stale: a.py gone"
        with tempfile.TemporaryDirectory() as root:
            args = (doc(map=[A]), EMPTY, doc(), doc(map=[stale]))
            self.assertIsNone(self.chk(*args, root=root))
            (Path(root) / "a.py").write_text("x")
            self.assertEqual(self.chk(*args, root=root), "stale claim: a.py exists")
            self.assertIsNone(self.chk(*args))   # no root: not checked

    def test_stale_claim_without_files(self):
        old = e("no files cited")
        stale = old + " · archived 2026-11-18 · stale: x gone"
        with tempfile.TemporaryDirectory() as root:
            r = self.chk(doc(map=[old]), EMPTY, doc(), doc(map=[stale]), root=root)
        self.assertEqual(r, "stale claim: no files cited")

    def test_already_stale_is_not_rechecked(self):
        stale = A + " · archived 2026-11-01 · stale: a.py gone"
        with tempfile.TemporaryDirectory() as root:
            (Path(root) / "a.py").write_text("x")
            self.assertIsNone(self.chk(EMPTY, doc(map=[stale]), EMPTY, doc(map=[stale]), root=root))


class ReportPairsTest(unittest.TestCase):
    OK = {"pair": "k3v7ab", "verdict": "a_wrong", "evidence": "e1", "quote": "port = 7701"}

    def test_pairs_never_fails_the_report(self):   # T10-3; mutation: check the items again
        for found in ([], [self.OK], "x", {}, None, 3, ["x"], [{**self.OK, "pair": 1}], [{**self.OK, "quote": None}],
                      [{k: v for k, v in self.OK.items() if k != "evidence"}], [{**self.OK, "verdict": "c_wrong"}],
                      [{**self.OK, "verdict": ["a_wrong"]}], [{**self.OK, "pair": {"a": 1}}]):
            self.assertIsNone(dc.report_problem(rep(pairs=found)), found)
        self.assertIsNone(dc.check(EMPTY, "", EMPTY, "", rep(pairs="x")))


class SupersededTest(unittest.TestCase):
    L = "- the board listens on 7700 (files: board/server.py) · 2026-11-02 · src:abc234"
    W = e("the board listens on 7701", files=["board/server.py"], suffix=" · src:def567")

    def test_the_mark_is_a_suffix(self):
        L = self.L
        for tail in (" · archived 2026-11-20", " · archived 2026-11-20 · stale: board/x.py gone", ""):
            for mark in (" · superseded by def567", " · superseded by ~k3v7ab"):
                line = L + tail + mark
                self.assertTrue(dc.ENTRY_RE.match(line), line)
                self.assertEqual((dc.base(line), dc.plain(line)), (L, L + tail))
                self.assertEqual(dc.superseded_by(line), mark.rsplit(" ", 1)[1])
                self.assertEqual(bool(dc.STALE_RE.search(line)), "stale" in tail)
        self.assertIsNone(dc.superseded_by(L))

    def test_entry_id_skips_a_shared_src_id(self):   # mutation: return the first id always -> fails
        L = self.L
        other = "- another fact (files: a) · 2026-11-03 · src:abc234"
        self.assertEqual(dc.entry_id(L, [L]), "abc234")
        self.assertEqual(dc.entry_id(L, [L, other]), "~" + dc.text_id(L))
        self.assertRegex(dc.text_id(L), r"^[a-z2-7]{6}$")

    def test_entry_id_takes_the_first_unshared_id_in_line_order(self):
        line = "- x · 2026-11-03 · src:zzzzzz,aaaaaa,bbbbbb"
        self.assertEqual(dc.entry_id(line, [line, "- y · 2026-11-03 · src:zzzzzz"]), "aaaaaa")

    def test_entry_id_does_not_count_the_same_entry_with_suffixes(self):
        self.assertEqual(dc.entry_id(self.L, [self.L + " · archived 2026-11-20"]), "abc234")

    def test_find_entry(self):
        a = self.L + " · archived 2026-11-20 · superseded by def567"
        b = "- shares the id · 2026-11-03 · src:abc234"
        c = "- shares it too · 2026-11-03 · src:abc234"
        self.assertEqual(dc.find_entry("abc234", [a, b, c]), b)     # unmarked first, then file order
        self.assertEqual(dc.find_entry("abc234", [a]), a)
        self.assertEqual(dc.find_entry("~" + dc.text_id(self.L), [b, a]), a)
        self.assertIsNone(dc.find_entry("qqqqqq", [a, b]))
        self.assertIsNone(dc.find_entry("~qqqqqq", [a, b]))

    def test_check_keeps_an_old_mark(self):
        marked = self.L + " · archived 2026-11-20 · superseded by def567"
        arch = doc(map=[marked])
        self.assertIsNone(dc.check(doc(map=[self.W]), arch, doc(map=[self.W]), arch, REPORT))

    def test_check_refuses_a_mark_the_model_wrote(self):
        old = self.L + " · archived 2026-11-20"
        new = old + " · superseded by def567"
        r = dc.check(doc(map=[self.W]), doc(map=[old]), doc(map=[self.W]), doc(map=[new]), REPORT)
        self.assertEqual(r, "superseded mark not allowed: " + new[:60])

    def test_check_refuses_a_changed_mark(self):
        old = self.L + " · archived 2026-11-20 · superseded by def567"
        new = self.L + " · archived 2026-11-20 · superseded by qqqqqq"
        r = dc.check(doc(map=[self.W]), doc(map=[old]), doc(map=[self.W]), doc(map=[new]), REPORT)
        self.assertEqual(r, "superseded mark not allowed: " + new[:60])

    def test_check_refuses_a_dropped_mark(self):
        old = self.L + " · archived 2026-11-20 · superseded by def567"
        new = self.L + " · archived 2026-11-20"
        r = dc.check(doc(map=[self.W]), doc(map=[old]), doc(map=[self.W]), doc(map=[new]), REPORT)
        self.assertEqual(r, "superseded mark lost: " + old[:60])


class SupersededCopyTest(unittest.TestCase):
    """T10-1: a held-back (superseded) entry may not come back as a new one."""
    L = SupersededTest.L
    W = SupersededTest.W
    HELD = L + " · archived 2026-11-20 · superseded by def567"
    REPORT = rep(sources=[{"entry": L[:60], "ref": "inputs/reports/r.md:1"}])

    def chk(self, new_core=(), new_arch=(), old_core=(), old_arch=(), held=None):
        kw = {} if held is None else {"held": held}
        return dc.check(doc(map=[self.W, *old_core]), doc(map=list(old_arch)), doc(map=[self.W, *new_core]),
                        doc(map=list(new_arch)), self.REPORT, **kw)

    def refused(self, line):
        return "superseded entry added again: " + line[:60]

    def test_a_copy_of_a_held_back_entry_is_refused(self):   # mutation: ignore `held`
        self.assertEqual(self.chk(new_core=[self.L], held=[self.HELD]), self.refused(self.L))
        line = self.L + " · archived 2026-12-31"
        self.assertEqual(self.chk(new_arch=[line], held=[self.HELD]), self.refused(line))

    def test_a_copy_with_another_date_src_or_files_is_refused(self):   # mutation: compare base()
        text = "- the board listens on 7700"
        for line in (text + " (files: board/server.py) · 2026-12-31 · src:abc234",
                     text + " (files: board/server.py) · 2026-11-02 · src:def567",
                     text + " (files: board/dream.py, x.py) · 2026-11-02 · src:abc234",
                     text.replace(" listens", "   listens") + " · 2026-12-31"):
            self.assertEqual(self.chk(new_core=[line], held=[self.HELD]), self.refused(line), line)

    def test_an_entry_of_the_old_core_with_the_same_text_is_not_new(self):   # mutation: refuse what stood already
        line = self.L.replace("2026-11-02", "2026-12-30").replace("abc234", "ghi234")
        self.assertIsNone(self.chk(old_core=[line], new_core=[line], held=[self.HELD]))

    def test_two_live_duplicates_of_a_superseded_text_may_merge(self):   # mutation: refuse any new line of that text
        text = "- the board listens on 7700"
        t2 = text + " (files: b.py) · 2026-10-05"
        t3 = text + " (files: a.py) · 2026-10-05"
        m = text + " (files: a.py, b.py) · 2026-10-05"
        report = rep(changed=dict(REPORT["changed"], merged=[{"into": m[:60], "from": [t2[:60], t3[:60]]}]))
        self.assertIsNone(dc.check(doc(map=[self.W, t2, t3]), doc(), doc(map=[self.W, m]), doc(), report,
                                   held=[self.HELD]))

    def test_a_copy_beside_the_marked_line_of_the_old_archive_is_refused(self):   # the `verify` command's case
        self.assertEqual(self.chk(new_core=[self.L], old_arch=[self.HELD], new_arch=[self.HELD]), self.refused(self.L))

    def test_an_entry_that_stood_unmarked_already_may_stay(self):   # a settlement that stopped between two files
        self.assertIsNone(self.chk(old_core=[self.L], new_core=[self.L], held=[self.HELD]))

    def test_other_new_entries_pass(self):
        new = e("the board listens on 7702", files=["board/server.py"])
        report = rep(sources=[{"entry": new[:60], "ref": "inputs/reports/r.md:1"}])
        self.assertIsNone(dc.check(doc(map=[self.W]), doc(), doc(map=[self.W, new]), doc(), report, held=[self.HELD]))


class CountsTest(unittest.TestCase):
    def test_counts_ignore_the_report(self):
        old = [e("first part", files=["a.py"]), e("second part", files=["b.py"]), A, B]
        merged_into = e("first and second part", date="2026-11-10", files=["a.py", "b.py"])
        stale_b = B + " · archived 2026-11-18 · stale: b.py gone"
        new_core = doc(map=[merged_into, e("brand new")])
        new_arch = doc(map=[A + " · archived 2026-11-18", stale_b])
        liar = rep(changed={"merged": [{"into": merged_into[:60], "from": [o[:60] for o in old[:2]]}],
                            "archived": 99, "stale": 99, "added": 99})
        got = dc.counts(doc(map=old), EMPTY, new_core, new_arch, liar)
        self.assertEqual(got, {"merged": 2, "archived": 2, "stale": 1, "added": 1})

    def test_no_change_is_zero(self):
        self.assertEqual(dc.counts(doc(map=[A]), EMPTY, doc(map=[A]), EMPTY, REPORT),
                         {"merged": 0, "archived": 0, "stale": 0, "added": 0})


class ReportProblemTest(unittest.TestCase):
    def bad(self, report):
        r = dc.report_problem(report)
        self.assertIsInstance(r, str)
        self.assertTrue(r)

    def test_valid(self):
        good = rep(contradictions=[{"a": "x", "b": "y", "note": "n"}],
                   proposals=[{"kind": "idea", "text": "t", "evidence": ["e"]}])
        self.assertIsNone(dc.report_problem(good))

    def test_wrong_shapes(self):
        self.bad([])
        self.bad({})
        self.bad(rep(changed=[]))
        for k in ("merged", "archived", "stale", "added"):
            r = rep()
            del r["changed"][k]
            self.bad(r)
        self.bad(rep(changed={**REPORT["changed"], "merged": "x"}))
        self.bad(rep(changed={**REPORT["changed"], "merged": [{"into": 1, "from": []}]}))
        self.bad(rep(changed={**REPORT["changed"], "merged": [{"into": "i", "from": "f"}]}))
        self.bad(rep(changed={**REPORT["changed"], "archived": "3"}))
        self.bad(rep(changed={**REPORT["changed"], "stale": 1.5}))
        self.bad(rep(changed={**REPORT["changed"], "added": True}))
        self.bad(rep(contradictions={}))
        self.bad(rep(contradictions=[{"a": "x", "b": "y"}]))
        self.bad(rep(proposals="x"))
        self.bad(rep(proposals=[{"kind": "rule", "text": "t", "evidence": []}]))
        self.bad(rep(proposals=[{"kind": "idea", "text": "", "evidence": []}]))
        self.bad(rep(proposals=[{"kind": "idea", "text": "  ", "evidence": []}]))
        self.bad(rep(proposals=[{"kind": "observer", "text": "t", "evidence": "e"}]))
        self.bad(rep(summary=3))
        r = rep()
        del r["summary"]
        self.bad(r)


class SourceIdsTest(unittest.TestCase):
    OLD = "- a · 2026-12-01 · src:aaaaaa"
    REF = "inputs/ledgers/s1/progress.md:3"

    def merged(self, old, new):
        report = rep(changed={**REPORT["changed"], "merged": [{"into": new[:60], "from": [o[:60] for o in old]}]})
        return dc.check(doc(map=old), EMPTY, doc(map=[new]), EMPTY, report)

    def test_grammar(self):
        for line in ("- a · 2026-12-04", "- a · 2026-12-04 · src:abc234",
                     "- a · 2026-12-04 · src:abc234,zzzzzz · archived 2026-12-05 · stale: x gone"):
            self.assertTrue(dc.ENTRY_RE.match(line), line)
        for line in ("- a · 2026-12-04 · src:ABC234", "- a · 2026-12-04 · src:abc23"):
            self.assertIsNone(dc.ENTRY_RE.match(line), line)

    def test_date_and_base_with_a_src_group(self):
        line = "- a · 2026-12-04 · src:abc234 · archived 2026-12-05 · stale: x gone"
        self.assertEqual(dc.date_of(line), "2026-12-04")
        self.assertEqual(dc.base(line), "- a · 2026-12-04 · src:abc234")
        self.assertEqual(dc.ids_of("- a · 2026-12-04 · src:abc234,zzzzzz"), {"abc234", "zzzzzz"})
        self.assertEqual(dc.ids_of("- a · 2026-12-04"), set())

    def test_malformed_src_is_invalid_and_lint_names_it(self):
        bad = "- a · 2026-12-04 · src:ABC234"
        text = doc(map=[bad])
        n = text.split("\n").index(bad) + 1
        self.assertIn(f"line {n}: not a valid entry", dc.parse(text)[1])
        self.assertEqual(dc.lint_ids([text], set())["bad"], [bad])

    def test_lint_orphans_and_dangling(self):
        got = dc.lint_ids([doc(map=[self.OLD]), doc(map=["- b · 2026-12-01 · src:bbbbbb · archived 2026-12-02"])],
                          {"aaaaaa", "cccccc"})
        self.assertEqual(got, {"orphans": ["cccccc"],
                               "dangling": [("bbbbbb", "- b · 2026-12-01 · src:bbbbbb · archived 2026-12-02")],
                               "bad": []})

    def test_kept_ids_pass(self):
        moved = self.OLD + " · archived 2026-12-05"
        self.assertIsNone(dc.check(doc(map=[self.OLD]), EMPTY, doc(), doc(map=[moved]), REPORT))

    def test_stripped_id_is_a_lost_entry(self):
        r = dc.check(doc(map=[self.OLD]), EMPTY, doc(), doc(map=["- a · 2026-12-01 · archived 2026-12-05"]), REPORT)
        self.assertTrue(r.startswith("entry lost: "), r)

    def test_dropped_id_fails(self):
        r = self.merged([self.OLD], "- a again · 2026-12-02")
        self.assertTrue(r.startswith(("src id lost", "entry lost")), r)

    def test_merge_into_a_line_lacking_an_id_is_a_lost_entry(self):
        old = [self.OLD, "- c · 2026-12-01 · src:cccccc"]
        r = self.merged(old, "- a and c · 2026-12-02 · src:aaaaaa")
        self.assertEqual(r, "entry lost: " + old[1][:60])

    def test_id_lost_with_the_entry_still_matched(self):
        """The id-set check on its own: `lost` is satisfied, the id still has to be somewhere."""
        with mock.patch.object(dc, "lost", return_value=[]):
            r = dc.check(doc(map=[self.OLD]), EMPTY, doc(), EMPTY, REPORT)
        self.assertEqual(r, "src id lost: aaaaaa")

    def test_invented_id_fails(self):
        old = "- a · 2026-12-01"
        with mock.patch.object(dc, "lost", return_value=[]):
            r = dc.check(doc(map=[old]), EMPTY, doc(map=[old + " · src:bbbbbb"]), EMPTY, REPORT)
        self.assertEqual(r, "src id unknown: bbbbbb")

    def test_invented_id_on_an_added_entry_fails(self):
        new = "- brand new · 2026-12-05 · src:bbbbbb"
        r = dc.check(EMPTY, EMPTY, doc(map=[new]), EMPTY, rep(sources=[{"entry": new[:60], "ref": self.REF}]))
        self.assertEqual(r, "src id unknown: bbbbbb")

    def test_merge_keeps_union(self):
        old = [self.OLD, "- c · 2026-12-01 · src:cccccc"]
        self.assertIsNone(self.merged(old, "- a and c · 2026-12-02 · src:aaaaaa,cccccc"))

    NEW = "- an added fact that is longer than sixty characters, so it is cut (files: a.py) · 2026-12-05"

    def test_added_entry_needs_source(self):
        for report in (REPORT, rep(sources=[]), rep(sources=[{"entry": "- another", "ref": self.REF}])):
            self.assertEqual(dc.check(EMPTY, EMPTY, doc(map=[self.NEW]), EMPTY, report),
                             "added entry has no source: " + self.NEW[:60])

    def test_added_archive_entry_needs_source(self):
        new = self.NEW + " · archived 2026-12-05"
        self.assertEqual(dc.check(EMPTY, EMPTY, EMPTY, doc(map=[new]), REPORT),
                         "added entry has no source: " + new[:60])

    def test_added_entry_with_source_passes(self):
        report = rep(sources=[{"entry": self.NEW[:60], "ref": self.REF}])
        self.assertIsNone(dc.check(EMPTY, EMPTY, doc(map=[self.NEW]), EMPTY, report))

    def test_a_merge_of_nothing_old_is_an_added_entry(self):
        old = e("an old fact")
        for frm in (["- no such entry"], []):
            report = rep(changed={**REPORT["changed"], "merged": [{"into": self.NEW[:60], "from": frm}]})
            self.assertEqual(dc.check(doc(map=[old]), EMPTY, doc(map=[old, self.NEW]), EMPTY, report),
                             "added entry has no source: " + self.NEW[:60], frm)
            self.assertEqual(dc.counts(doc(map=[old]), EMPTY, doc(map=[old, self.NEW]), EMPTY, report)["added"], 1, frm)

    def test_a_merge_with_one_old_from_needs_no_source(self):
        old = e("an old fact")
        new = e("an old fact and more, in a line longer than sixty characters in all", date="2026-12-05")
        merged = [{"into": new[:60], "from": ["- no such entry", old[:60]]}]
        report = rep(changed={**REPORT["changed"], "merged": merged})
        self.assertIsNone(dc.check(doc(map=[old]), EMPTY, doc(map=[new]), EMPTY, report))

    def test_lint_bad_agrees_with_context(self):
        good = ["- a · 2026-12-04", "- a · 2026-12-04 · src:abc234",
                "- a · 2026-12-04 · src:abc234,zzzzzz · archived 2026-12-05 · stale: x gone"]
        bad = ["- a · src:abc234 · 2026-12-02", "- a · 2026-12-04 · src:ABC234",
               "- a · 2026-12-04 · src:abc234 · src:abc234", "- a · 2026-12-04 · archived 2026-12-05 · src:abc234",
               "- a · 2026-12-04 · src:abc234 · stale: x gone · src:abc234 gone",
               "- a · src:abc234 · 2026-12-02 · src:abc234"]
        self.assertEqual(dc.lint_ids(["\n".join(good + bad)], set())["bad"], bad)
        self.assertEqual([l for l in good + bad if context._bad_src(l)], bad)

    def test_report_sources_shape(self):
        self.assertIsNone(dc.report_problem(REPORT))
        for ref in (self.REF, "inputs/reports/r1.md:12"):
            self.assertIsNone(dc.report_problem(rep(sources=[{"entry": "e", "ref": ref}])), ref)
        want = ("sources item needs entry and ref (inputs/ledgers/<n>/progress.md:<line>, "
                "inputs/reports/<f>.md:<line> or inputs/sessions/<id>.md:<line>)")
        for item in ({"entry": 1}, {"entry": 1, "ref": self.REF}, {"entry": "e", "ref": "../etc/passwd:1"},
                     {"entry": "e", "ref": "inputs/reports/a/b.md:1"}, {"entry": "e", "ref": "inputs/reports/r1.md:0"},
                     {"entry": "e", "ref": "inputs/reports/r1.md"}, {"entry": "e", "ref": self.REF + "\n"},
                     {"entry": "e", "ref": "inputs/gitlog.txt:1"}, {"entry": "e", "ref": "inputs/sessions/a/b.md:1"},
                     {"entry": "e", "ref": "inputs/sessions/s1.md:0"}, {"entry": "e", "ref": "inputs/sessions/s1.jsonl:3"},
                     "x"):
            self.assertEqual(dc.report_problem(rep(sources=[item])), want, item)
        self.assertEqual(dc.report_problem(rep(sources={})), "sources is not a list")

    def test_report_sources_accepts_session_ref(self):
        ref = "inputs/sessions/abc-_9.md:7"
        self.assertIsNone(dc.report_problem(rep(sources=[{"entry": "e", "ref": ref}])))

    def test_unquoted(self):
        excerpt = "The lead said \"use the  board\nqueue\" and  ⏎ then  \"stop\" here."
        self.assertIsNone(dc.unquoted('- x "use the board queue" y', excerpt))
        self.assertIsNone(dc.unquoted('- x “use the board queue” y', excerpt))
        self.assertEqual(dc.unquoted('- x "never run the migration" y', excerpt), "never run the migration")
        self.assertEqual(dc.unquoted('- x “never run the migration” y', excerpt), "never run the migration")
        self.assertIsNone(dc.unquoted('- "a" and then the other "b"', excerpt))
        self.assertIsNone(dc.unquoted("- no quotes at all", excerpt))


class DiffTest(unittest.TestCase):
    def test_empty_when_unchanged(self):
        self.assertEqual(dc.diff(doc(map=[A]), EMPTY, doc(map=[A]), EMPTY, "p"), "")

    def test_labels_and_both_files(self):
        out = dc.diff(doc(map=[A]), EMPTY, doc(), doc(map=[A + " · archived 2026-11-18"]), "p")
        self.assertIn("--- p.md", out)
        self.assertIn("+++ p.md", out)
        self.assertIn("--- p.archive.md", out)
        self.assertIn("+++ p.archive.md", out)
        self.assertIn("-" + A, out)
        self.assertIn("+" + A + " · archived 2026-11-18", out)


class CliTest(unittest.TestCase):
    def run_cli(self, files, report=REPORT, root=None, skip=()):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            args = []
            for flag, name in (("--old-core", "oc"), ("--old-archive", "oa"), ("--new-core", "nc"),
                               ("--new-archive", "na")):
                p = d / name
                if name not in skip:
                    p.write_text(files[name])
                args += [flag, str(p)]
            (d / "r.json").write_text(json.dumps(report))
            args += ["--report", str(d / "r.json")]
            if root:
                args += ["--root", root]
            return subprocess.run([sys.executable, "-I", str(HERE / "dream_check.py"), "verify", *args],
                                  capture_output=True, text=True)

    def test_verify_cli_ok_and_fail(self):
        ok = self.run_cli({"oc": doc(map=[A]), "oa": EMPTY, "nc": doc(map=[A]), "na": EMPTY})
        self.assertEqual((ok.returncode, ok.stdout.strip()), (0, "ok"))
        bad = self.run_cli({"oc": doc(map=[A, B]), "oa": EMPTY, "nc": doc(map=[A]), "na": EMPTY})
        self.assertEqual(bad.returncode, 1)
        self.assertEqual(bad.stdout.strip(), "entry lost: " + B[:60])

    def test_missing_archives_read_as_empty(self):
        r = self.run_cli({"oc": doc(map=[A]), "nc": doc(map=[A])}, skip=("oa", "na"))
        self.assertEqual((r.returncode, r.stdout.strip()), (0, "ok"))

    def test_root_is_passed(self):
        stale = A + " · archived 2026-11-18 · stale: a.py gone"
        with tempfile.TemporaryDirectory() as root:
            (Path(root) / "a.py").write_text("x")
            r = self.run_cli({"oc": doc(map=[A]), "oa": EMPTY, "nc": doc(), "na": doc(map=[stale])}, root=root)
        self.assertEqual((r.returncode, r.stdout.strip()), (1, "stale claim: a.py exists"))


if __name__ == "__main__":
    unittest.main()
