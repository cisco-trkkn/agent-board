"""The nightly run and the contradiction pairs (Task 10): real dream.run_project runs against a fake model, on a repo
whose docs/ports.md proves the newer entry. questions.default_run is a recorder. Each guard test names the mutation
that must fail it."""
import contextlib
import io
import json
import os
import subprocess
import sys
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import context  # noqa: E402
import dream  # noqa: E402
import dream_actions as A  # noqa: E402
import dream_check  # noqa: E402
import dream_evidence  # noqa: E402
import dream_judge  # noqa: E402
import dream_pairs  # noqa: E402
import dream_settle  # noqa: E402
import questions  # noqa: E402
from test_dream import FAKE, DreamBase  # noqa: E402

L = "- the board listens on 7700 (files: docs/ports.md) · 2026-11-02"
W = "- the board listens on 7701 (files: docs/ports.md) · 2026-11-20 · src:def567"
LX = L + " · archived 2026-12-01 · superseded by def567"
OLD = "- an old archived fact (files: none) · 2026-10-01 · archived 2026-11-01"
WRONG = {"verdict": "a_wrong", "evidence": "e1", "quote": "port = 7701"}


def doc(title, by_section):
    return f"# p: {title}\n\n" + "".join(f"## {s}\n" + "".join(l + "\n" for l in by_section.get(s, [])) + "\n"
                                        for s in dream_check.SECTIONS)


class Base(DreamBase):
    def setUp(self):
        super().setUp()
        (self.repo / "docs/ports.md").write_text("# ports\n\nport = 7701\n")
        self.commit_repo("fix: the board listens on 7701")
        os.environ["REAL_FAKE"] = str(FAKE)
        os.environ["TC_DREAM_CLAUDE"] = str(FAKE.with_name("claude_pairs"))
        self.addCleanup(lambda: [os.environ.pop(k, None) for k in ("REAL_FAKE", "FAKE_PAIRS", "FAKE_PAIRS_RAW", "FAKE_CONTRADICTIONS",
                                                 "FAKE_COPY_SUPERSEDED", "FAKE_REWORD")])
        self.asked_argv, self.answered_rows = [], []
        p = mock.patch.object(questions, "default_run", self.fake_run)
        p.start()
        self.addCleanup(p.stop)
        self.archive = context.archive_path("p")
        self.core.write_text(doc("shared agent context", {"Gotchas": [L, W]}))
        self.pairs_file = dream_pairs.pairs_path("p")

    def commit_repo(self, subject):
        for c in (["add", "-A"], ["commit", "-qm", subject]):
            subprocess.run(["git", "-C", str(self.repo)] + c, check=True, capture_output=True)

    def fake_run(self, argv):
        self.asked_argv.append(argv[3:])
        if argv[3] == "answered":
            return "".join(json.dumps(r) + "\n" for r in self.answered_rows)
        return "q1\n"

    def verbs(self, verb):
        return [a for a in self.asked_argv if a[0] == verb]

    def lines(self):
        return [l for p in (self.core, self.archive) if p.is_file() for _, l in context.entries(p.read_text())]

    def pair_known(self, a=L, b=W, **fields):
        data = dream_pairs.load("p", self.lines(), self.now)
        pid, = dream_pairs.record(data, self.lines(), [{"a": a, "b": b, "note": "ports differ"}], self.now)
        data["pairs"][pid].update(fields)
        dream_pairs.save("p", data)
        self.pid = pid
        return pid

    def pair(self, pid=None):
        return json.loads(self.pairs_file.read_text())["pairs"][pid or self.pid]

    def state(self):
        return self.pair()["state"]

    def on(self):
        os.environ["TC_DREAM_SETTLE"] = "1"

    def answer(self, verdict=None, **fields):
        os.environ["FAKE_PAIRS"] = json.dumps({"*": dict(WRONG, **fields) if verdict is None
                                               else {"verdict": verdict, "evidence": "", "quote": ""}})

    def calls(self):
        return [c for c in super().calls() if "argv" in c]

    def seen(self):
        return [c for c in super().calls() if "pairs" in c]

    def pair_files_seen(self):
        return self.seen()[-1]["pairs"]

    def run_json(self):
        runs = sorted((self.D / "dream/p").glob("*/out/run.json"))
        return json.loads(runs[-1].read_text())

    def snapshot(self):
        return [p.read_bytes() if p.is_file() else None for p in (self.core, self.archive, self.pairs_file)]

    def night(self, *args, mode="unchanged"):
        rc, out = self.run_dream(*args, mode=mode)
        self.assertEqual(rc, 0, out)
        return out


class SwitchTest(Base):
    def test_off_by_default(self):                             # mutation: settle_on() returns True -> fails
        self.pair_known()
        self.answer()
        self.night("--force")
        self.assertEqual((self.pair_files_seen(), self.state()), ([], "open"))
        self.assertFalse((dream.P.project_dir("p") / self.dj().get("run", "-") / "inputs/pairs").exists())
        self.assertEqual(self.asked_argv, [])

    def test_the_file_turns_it_on_and_the_variable_wins(self):   # mutation: read the file before the variable -> fails
        self.pair_known()
        (self.D / "dream.settle").write_text("")
        os.environ["TC_DREAM_SETTLE"] = "0"
        self.night("--force")
        self.assertEqual(self.pair_files_seen(), [])
        del os.environ["TC_DREAM_SETTLE"]
        self.night("--force")
        self.assertEqual(self.pair_files_seen(), [self.pid])

    def test_off_still_records_contradictions_and_asks_nothing(self):
        os.environ["FAKE_CONTRADICTIONS"] = json.dumps([{"a": L, "b": W, "note": "ports"}])
        self.night("--force")
        pid, = json.loads(self.pairs_file.read_text())["pairs"]
        self.assertEqual((self.pair(pid)["state"], self.pair(pid)["asked"], self.asked_argv), ("open", None, []))

    def test_off_asks_only_the_ask_only_pairs(self):   # mutation: ask_due without ask_only_only -> the judged one is asked
        other = "- the port file is docs/ports.md (files: docs/ports.md) · 2026-11-03"
        self.core.write_text(doc("shared agent context", {"Gotchas": [L, W, other]}))
        judged = self.pair_known(L, other, judged="x")
        reverted = self.pair_known(ask_only=True)
        self.night("--force")
        self.assertEqual((self.pair(reverted)["asked"] is not None, self.pair(judged)["asked"]), (True, None))
        self.assertEqual(self.run_json()["asked"], [reverted])

    def test_the_off_switches_still_stop_everything(self):
        self.pair_known()
        self.on()
        os.environ["TC_DREAM"] = "0"
        h = self.snapshot()
        self.assertEqual(self.run_dream(), (0, "dream: off\n"))
        self.assertEqual((self.snapshot(), self.asked_argv, self.calls()), (h, [], []))


L2 = "- the host is alpha1 (files: docs/hosts.md) · 2026-11-02"
W2 = "- the host is alpha2 (files: docs/hosts.md) · 2026-11-20 · src:ghi567"


class TwoPairs(Base):
    """Two pairs, each with a newer entry its file proves."""
    def setUp(self):
        super().setUp()
        (self.repo / "docs/hosts.md").write_text("# hosts\n\nhost = alpha2\n")
        self.commit_repo("fix: the host is alpha2")
        self.core.write_text(doc("shared agent context", {"Gotchas": [L, W, L2, W2]}))
        self.first = self.pair_known(L, W, first_seen="2026-11-21T00:00:00Z")
        self.second = self.pair_known(L2, W2, first_seen="2026-11-22T00:00:00Z")
        self.on()
        os.environ["FAKE_PAIRS"] = json.dumps({self.first: WRONG, self.second: dict(WRONG, quote="host = alpha2")})

    def assert_left_due(self, pid):
        p = self.pair(pid)
        self.assertEqual((p["state"], p["judged"], p["why"], p["asked"], p["missed"]), ("open", None, None, None, 0))


class HistoryCheckTest(TwoPairs):
    """T6-5: blame can date an old line new, so the history of a quoted file line is searched before it settles."""
    def dated(self, day, content, subject):
        (self.repo / "docs/ports.md").write_text(content)
        env = dict(os.environ, GIT_AUTHOR_DATE=f"{day}T10:00:00", GIT_COMMITTER_DATE=f"{day}T10:00:00")
        for c in (["add", "-A"], ["commit", "-qm", subject]):
            subprocess.run(["git", "-C", str(self.repo)] + c, check=True, capture_output=True, env=env)

    def test_a_line_that_blame_dates_too_new_is_asked_not_settled(self):   # mutation: no history check -> settled
        hosts = self.repo / "docs/hosts.md"
        text = hosts.read_text()
        hosts.unlink()   # the history starts again in date order, with this file last: it did not exist on the entries' days
        subprocess.run(["git", "-C", str(self.repo), "update-ref", "-d", "HEAD"], check=True, capture_output=True)
        self.dated("2026-09-01", "# ports\n", "drop the port")
        self.dated("2026-10-01", "# ports\n\nport = 7701\n", "say the port")
        self.dated("2026-12-01", "# ports\n", "drop it again")
        self.dated("2026-12-20", "# ports\n\nport = 7701\n", "say the port again")
        hosts.write_text(text)
        self.commit_repo("fix: the host is alpha2")
        self.night("--force")
        p = self.pair(self.first)
        self.assertEqual(p["state"], "open")
        self.assertIn("stood in the history on 2026-10-01", p["why"])
        self.assertIsNotNone(p["judged"])
        self.assertIsNotNone(p["asked"])
        self.assertIn(L + "\n", self.core.read_text())
        self.assertEqual(self.pair(self.second)["state"], "settled")   # the rest of the night is not lost

    def test_the_checks_of_a_run_share_one_time_limit(self):   # T10-5; mutation: a limit per call -> both settled
        real, checked = dream_evidence.history_refusal, []

        def slow(*args):
            checked.append(args[1]["pair"])
            time.sleep(0.05)
            return real(*args)
        with mock.patch.object(dream_evidence, "history_refusal", slow), mock.patch.object(dream, "HISTORY_RUN_SECONDS", 0.01):
            self.night("--force")
        self.assertEqual(checked, [self.first])
        self.assertEqual(self.pair(self.first)["state"], "settled")
        self.assert_left_due(self.second)
        self.assertIn(L2 + "\n", self.core.read_text())
        self.assertIsNone(self.run_json()["pairs_error"])
        self.night("--force")
        self.assertEqual(self.pair(self.second)["state"], "settled")


class IsolationTest(TwoPairs):
    """T10-4: one pair that raises does not stop the others."""
    def test_one_raising_pair_leaves_the_others_settled(self):   # mutation: one try around the loop -> none settled
        for module, name, of_pair in ((dream_judge, "judge", lambda a: a[0]["a"]),
                                      (dream_evidence, "history_refusal", lambda a: a[1]["a"]),
                                      (dream_settle, "settle_texts", lambda a: a[2]),
                                      (dream, "_shown", lambda a: a[0])):   # the last step of a settled pair
            with self.subTest(name=name):
                self.core.write_text(doc("shared agent context", {"Gotchas": [L, W, L2, W2]}))
                self.archive.unlink(missing_ok=True)
                self.pairs_file.unlink()
                self.first = self.pair_known(L, W, first_seen="2026-11-21T00:00:00Z")
                self.second = self.pair_known(L2, W2, first_seen="2026-11-22T00:00:00Z")
                os.environ["FAKE_PAIRS"] = json.dumps(
                    {self.first: WRONG, self.second: dict(WRONG, quote="host = alpha2")})
                real = getattr(module, name)

                def boom(*args, **kwargs):
                    if "on 7700" in of_pair(args):
                        raise RuntimeError("boom")
                    return real(*args, **kwargs)
                with mock.patch.object(module, name, boom):
                    self.night("--force")
                self.assert_left_due(self.first)
                self.assertEqual(self.pair(self.second)["state"], "settled")
                self.assertIn(L + "\n", self.core.read_text())
                self.assertNotIn(L2 + "\n", self.core.read_text())
                self.assertEqual([s["pair"] for s in self.run_json()["settled"]], [self.second])
                self.assertEqual(self.run_json()["pairs_error"], f"{self.first}: RuntimeError: boom")


class CopiedBackTest(Base):
    """T10-1: the superseded lines the model was not given may not come back as new ones."""
    def test_a_superseded_entry_copied_back_fails_the_night(self):   # mutation: no held= in the check -> night ok
        self.core.write_text(doc("shared agent context", {"Gotchas": [W]}))
        self.archive.write_text(doc("archived agent context", {"Gotchas": [LX]}))
        os.environ["FAKE_COPY_SUPERSEDED"] = "1"
        before = self.snapshot()
        rc, out = self.run_dream("--force", mode="unchanged")
        self.assertEqual(rc, 1, out)
        self.assertEqual(self.snapshot()[:2], before[:2])
        self.assertIn("superseded entry added again: " + L[:40], self.run_json()["check"])


class GatherFailureTest(TwoPairs):
    """A pair whose gathering raises is named in the run record and goes to the back of the order."""
    def raising(self, *of):
        real = dream_evidence.gather

        def gather(root, pair, *args, **kwargs):
            if pair["id"] in of:
                raise RuntimeError("boom")
            return real(root, pair, *args, **kwargs)
        return mock.patch.object(dream_evidence, "gather", gather)

    def test_the_run_record_names_it_and_the_others_settle(self):   # mutation: no failed= list -> pairs_error None
        with self.raising(self.first):
            self.night("--force")
        self.assertEqual(self.run_json()["pairs_error"], f"{self.first}: RuntimeError: boom")
        self.assertEqual((self.pair(self.first)["state"], self.pair(self.second)["state"]), ("open", "settled"))
        self.assertTrue(self.pair(self.first)["gathered"])

    def test_every_pair_that_raised_is_named(self):   # mutation: keep the first error only
        with self.raising(self.first), mock.patch.object(dream_judge, "judge", side_effect=ValueError("bad")):
            self.night("--force")
        self.assertEqual(self.run_json()["pairs_error"],
                         f"{self.first}: RuntimeError: boom; {self.second}: ValueError: bad")

    def test_the_joined_errors_are_cut_at_1000_characters(self):   # mutation: no cut -> 1,200 and more
        with mock.patch.object(dream_judge, "judge", side_effect=ValueError("x" * 600)):
            self.night("--force")
        why = self.run_json()["pairs_error"]
        self.assertEqual(len(why), 1000)
        self.assertTrue(why.startswith(f"{self.first}: ValueError: x"), why[:40])
        self.assertIn(f"; {self.second}: ", why)


class MalformedPairsTest(Base):
    """T10-3: a sloppy answer about a pair never throws away the rest of the night."""
    def test_a_bad_pairs_item_still_commits_the_rest(self):   # mutation: report_problem refuses it -> night failed
        for switch in ("0", "1"):
            for shape in ("no evidence", "not objects", "not a list"):
                with self.subTest(switch=switch, shape=shape):
                    os.environ["TC_DREAM_SETTLE"] = switch
                    self.core.write_text(doc("shared agent context",
                                             {"Gotchas": [L, W, "- filler one (files: none) · 2026-11-01"]}))
                    self.archive.unlink(missing_ok=True)
                    self.pairs_file.unlink(missing_ok=True)
                    pid = self.pair_known()   # with the switch on the model is asked about it
                    bad = {"no evidence": [{"pair": pid, "verdict": "unproven"}], "not objects": [None, "x"],
                           "not a list": {"pair": pid}}[shape]
                    os.environ["FAKE_PAIRS_RAW"] = json.dumps(bad)
                    self.night("--force", mode="good")
                    self.assertEqual(self.pair_files_seen(), [pid] if switch == "1" else [])
                    self.assertEqual((self.run_json()["outcome"], self.state()), ("ok", "open"))
                    self.assertTrue(self.archive.is_file())


class GatherOrderTest(Base):
    """T10-2: gathering has a time limit, so the pair that waited longest goes first."""
    def setUp(self):
        super().setUp()
        self.on()
        other = "- the port file is docs/ports.md (files: docs/ports.md) · 2026-11-03"
        self.core.write_text(doc("shared agent context", {"Gotchas": [L, W, other]}))
        self.old = self.pair_known(L, W, first_seen="2026-11-21T00:00:00Z")
        self.young = self.pair_known(L, other, first_seen="2026-11-22T00:00:00Z")
        self.orders, self.fits = [], 1

    def gather_some(self, root, todo, *args, **kwargs):
        """The real gathering, cut after `fits` pairs as its time limit cuts it."""
        self.orders.append([t[0]["id"] for t in todo])
        return self.real(root, todo[:self.fits], *args, **kwargs)

    def gathered_night(self, day, save=True):
        self.real = dream_evidence.gather_all
        pairs = dream.Pairs({"pairs_error": "", "asked": []}, "p", self.repo, self.now + day * 86400)
        with mock.patch.object(dream_evidence, "gather_all", self.gather_some):
            pairs.load()
            pairs.choose(0)
        if save:
            pairs.skipped()

    def test_a_pair_the_time_ran_out_before_goes_first_the_next_night(self):   # mutation: oldest first always
        for day in (0, 1, 2):
            self.gathered_night(day)
        self.assertEqual([o[0] for o in self.orders], [self.old, self.young, self.old])

    def test_a_pair_too_slow_to_gather_does_not_hold_the_head(self):   # mutation: mark only the packed ones
        self.fits = 0
        self.gathered_night(0)
        self.gathered_night(1)
        self.assertEqual([o[0] for o in self.orders], [self.old, self.young])

    def test_nothing_is_stored_before_the_night_saves(self):   # mutation: save in choose -> a failed night moves the order
        before = self.pairs_file.read_bytes()
        self.gathered_night(0, save=False)
        self.assertEqual(self.pairs_file.read_bytes(), before)


class UnchangedSourcesTest(Base):
    def setUp(self):
        super().setUp()
        self.night("--force")              # the sources are now "unchanged"
        self.pair_known()
        self.on()

    def test_an_unproven_pair_does_not_run_the_model_again(self):   # mutation: do not store `judged` -> 3 calls
        self.answer("unproven")
        self.night()
        self.assertEqual(len(self.calls()), 2)
        self.assertIsNotNone(self.pair()["judged"])
        out = self.night()
        self.assertEqual(out, "dream: p skipped, unchanged sources\n")
        self.assertEqual(len(self.calls()), 2)

    def test_changed_evidence_runs_it_again(self):   # mutation: compare the pair id, not the signature -> 1 call more missing
        self.answer("unproven")
        self.night()
        (self.repo / "docs/ports.md").write_text("# ports\n\nport = 7701\nthe board listens here\n")
        self.commit_repo("docs: say where the board listens")
        self.night()
        self.assertEqual(len(self.calls()), 3)

    def test_a_pair_left_out_twice_counts_as_unproven(self):   # mutation: never count `missed` -> judged stays None
        self.night()
        self.assertEqual((self.pair()["judged"], self.pair()["missed"]), (None, 1))
        self.night()
        self.assertIsNotNone(self.pair()["judged"])
        self.night()
        self.assertEqual(len(self.calls()), 3)

    def test_a_skipped_night_keeps_the_question_it_asked(self):   # F9; mutation: no save on the skip path -> fails
        data = json.loads(self.pairs_file.read_text())
        data["pairs"][self.pid]["ask_only"] = True
        self.pairs_file.write_text(json.dumps(data))
        self.assertIn("skipped, unchanged sources", self.night())
        self.assertIsNotNone(self.pair()["asked"])

    def test_a_skipped_night_keeps_the_takeover_of_old_reports(self):   # F9; mutation: save only after asking -> no file
        self.pairs_file.unlink()
        os.environ.pop("TC_DREAM_SETTLE")
        self.assertIn("skipped, unchanged sources", self.night())
        self.assertTrue(self.pairs_file.is_file())


class FoundTest(Base):
    def test_a_pair_found_in_one_run_is_judged_in_the_next(self):   # mutation: record before choosing -> seen at once
        self.on()
        self.answer()
        os.environ["FAKE_CONTRADICTIONS"] = json.dumps([{"a": L, "b": W, "note": "ports"}])
        self.night("--force")
        self.assertEqual(self.pair_files_seen(), [])
        pid, = json.loads(self.pairs_file.read_text())["pairs"]
        self.pid = pid
        self.assertEqual(self.state(), "open")
        out = self.night()
        self.assertEqual(self.pair_files_seen(), [pid])
        self.assertEqual(self.state(), "settled", out)


class SettleTest(Base):
    def setUp(self):
        super().setUp()
        self.pair_known()
        self.on()
        self.answer()

    def test_a_night_that_only_settles_commits_and_can_be_reverted(self):   # F8; mutation: `unchanged` before settling
        before = self.core.read_text()
        out = self.night("--force")
        self.assertIn("1 settled", out)
        res = self.run_json()
        self.assertEqual(res["outcome"], "ok")
        self.assertEqual(res["settled"], [{"pair": self.pid, "kept": W, "superseded": L, "evidence": {
            "kind": "file", "ref": "docs/ports.md", "day": res["settled"][0]["evidence"]["day"], "quote": "port = 7701"}}])
        self.assertNotIn(L + "\n", self.core.read_text())
        self.assertIn("superseded by def567", self.archive.read_text())
        closed = self.pair()["closed"]
        self.assertEqual((self.state(), closed["by"], closed["run"], closed["loser"], closed["from"], closed["line"]),
                         ("settled", "run", res["run"], "a", "core", L))
        self.assertNotIn("pending", self.pair())
        self.assertEqual(A.revert("p", res["run"]), "reverted")
        self.assertEqual(self.core.read_text(), before)
        self.assertEqual((self.state(), self.pair()["ask_only"]), ("open", True))

    def test_a_loser_the_run_archived_itself_is_still_settled(self):   # F1; mutation: match the whole line -> open
        self.core.write_text(doc("shared agent context", {"Gotchas": [W, "- filler one (files: none) · 2026-11-01", L]}))
        self.night("--force", mode="good")
        closed = self.pair()["closed"]
        self.assertEqual((self.state(), closed["from"], closed["line"]), ("settled", "core", L))
        self.assertIn(" · archived ", self.archive.read_text())
        self.assertEqual(A.revert("p", self.run_json()["run"]), "reverted")
        self.assertIn(L + "\n", self.core.read_text())

    def test_an_entry_merged_away_is_not_settled(self):   # mutation: settle the old text anyway -> fails the multiset
        w = "- the board listens on 7701 (files: docs/ports.md) · 2026-11-20"   # an id would be lost by the merge
        self.core.write_text(doc("shared agent context", {"Map": [L, w]}))
        self.pairs_file.unlink()
        self.pair_known(L, w)
        self.answer(evidence="e1", quote="port = 7701")
        with mock.patch.object(dream_pairs, "sync", return_value={"closed": [], "changed": []}):
            self.night("--force", mode="merged")
        self.assertEqual((self.state(), self.pair()["judged"], self.run_json()["settled"]), ("open", None, []))
        self.assertIsNone(self.run_json()["pairs_error"])

    def test_no_conflict_closes_the_pair_and_changes_no_entry(self):
        self.answer("no_conflict")
        h = self.snapshot()[:2]
        self.night("--force")
        self.assertEqual((self.state(), self.snapshot()[:2], self.run_json()["outcome"]),
                         ("no_conflict", h, "unchanged"))

    def test_a_failed_check_changes_nothing(self):             # mutation: save pairs before the checks -> fails
        h = self.snapshot()
        rc, out = self.run_dream("--force", mode="lost")
        self.assertEqual(rc, 1, out)
        self.assertEqual(self.snapshot(), h)

    def test_a_failed_commit_changes_nothing(self):   # mutation: leave the pending note saved -> fails
        h = self.snapshot()
        with mock.patch.object(dream, "commit", return_value=("write failed: x", None, None)):
            rc, out = self.run_dream("--force", mode="unchanged")
        self.assertEqual(rc, 1, out)
        self.assertEqual(self.snapshot(), h)

    def test_the_loser_is_noted_before_the_files_change(self):   # mutation: note it after the commit -> fails
        noted = []
        real = dream.commit

        def commit(*a, **k):
            noted.append(self.pair().get("pending"))
            return real(*a, **k)
        with mock.patch.object(dream, "commit", commit):
            self.night("--force")
        self.assertEqual(noted, [{"loser": "a", "from": "core", "line": L}])

    def test_an_answered_question_is_not_settled_by_the_job(self):   # mutation: do not read `answered` -> settled
        self.pair_known_asked()
        self.answered_rows = [{"id": "q1", "source": "memory", "key": f"memory:{self.pid}", "answer": "both"}]
        self.night("--force")
        self.assertEqual((self.state(), self.pair_files_seen()), ("open", []))
        self.assertEqual(self.verbs("withdraw"), [])

    def test_an_answer_given_while_the_model_runs_is_not_overwritten(self):   # mutation: ask only before the model
        self.pair_known_asked()
        replies = [[], [{"id": "q1", "source": "memory", "key": f"memory:{self.pid}", "answer": "both"}]]

        def run(argv):
            if argv[3] == "answered":
                return "".join(json.dumps(r) + "\n" for r in replies.pop(0))
            return self.fake_run(argv)
        with mock.patch.object(questions, "default_run", run):
            self.night("--force")
        self.assertEqual((self.state(), self.pair_files_seen()), ("open", [self.pid]))

    def test_settling_an_asked_pair_withdraws_its_question(self):   # mutation: no withdraw -> fails
        self.pair_known_asked()
        self.night("--force")
        self.assertEqual(self.state(), "settled")
        self.assertIn(f"memory:{self.pid}", self.verbs("withdraw")[0])

    def pair_known_asked(self):
        data = json.loads(self.pairs_file.read_text())
        data["pairs"][self.pid]["asked"] = "2026-12-01T00:00:00Z"
        self.pairs_file.write_text(json.dumps(data))

    def test_dry_run_shows_the_lines_and_writes_nothing(self):   # mutation: save in a dry run -> fails
        h = self.snapshot()
        out = self.night("--dry-run")
        self.assertIn("superseded by def567", out)
        self.assertIn("1 settled", out)
        self.assertEqual((self.snapshot(), self.asked_argv), (h, []))
        self.assertFalse((self.D / "dream/p/run.lock").exists())

    def test_an_unreadable_pairs_file_stops_only_the_pairs(self):   # mutation: let ValueError out -> failed night
        self.pairs_file.write_text("{broken")
        self.night("--force", mode="good")
        res = self.run_json()
        self.assertEqual((res["outcome"], res["settled"], self.pair_files_seen()), ("ok", [], []))
        self.assertIn("pairs.json", res["pairs_error"])
        self.assertEqual(self.pairs_file.read_text(), "{broken")

    def test_an_error_in_a_pair_step_keeps_the_rest_of_the_night(self):
        for name, target in (("gather", (dream_evidence, "gather_all")), ("judge", (dream_judge, "judge")),
                             ("record", (dream_pairs, "record"))):
            with self.subTest(name), mock.patch.object(*target, side_effect=RuntimeError("boom " + name)):
                self.night("--force")
                res = self.run_json()
                self.assertIn("boom " + name, res["pairs_error"])
                self.assertIn(res["outcome"], ("ok", "unchanged"))

    def test_the_time_for_gathering_comes_out_of_the_models_time(self):   # mutation: always pass TIMEOUT
        real, got = dream_evidence.gather_all, []

        def slow(*a, **k):
            time.sleep(1.2)
            return real(*a, **k)
        model = dream.run_model

        def run_model(*a, **k):
            got.append(k.get("timeout"))
            return model(*a, **k)
        with mock.patch.object(dream_evidence, "gather_all", slow), mock.patch.object(dream, "run_model", run_model):
            self.night("--force")
        self.assertLessEqual(got[0], dream.TIMEOUT - 1.2)


class HeldBackTest(Base):
    def setUp(self):
        super().setUp()
        self.core.write_text(doc("shared agent context", {"Gotchas": [W]}))
        self.archive.write_text(doc("archived agent context", {"Gotchas": [LX, OLD]}))

    def test_superseded_lines_are_not_shown_to_the_model(self):   # mutation: prepare the full archive -> fails
        self.night("--force")
        saw = self.seen()[-1]
        self.assertNotIn("superseded", saw["archive"])
        self.assertIn(OLD, saw["archive"])
        self.assertEqual(saw["superseded"], f"| {L}\n")

    def test_an_unchanged_night_leaves_the_archive_as_it_was(self):   # mutation: always put them back at the end
        h = self.archive.read_bytes()
        out = self.night("--force")
        self.assertEqual((self.archive.read_bytes(), self.run_json()["outcome"]), (h, "unchanged"), out)

    def test_they_come_back_at_the_end_of_their_section(self):   # mutation: diff the reduced archive -> a `+` line
        self.core.write_text(doc("shared agent context",
                                 {"Gotchas": [W, "- filler one (files: none) · 2026-11-01",
                                              "- filler two (files: none) · 2026-11-02"]}))
        self.night("--force", mode="good")
        rows = [l for s, l in context.entries(self.archive.read_text()) if s == "Gotchas"]
        self.assertEqual(rows[-1], LX)
        self.assertIn(OLD, rows)
        diff = self.run_json()
        text = (self.D / "dream/p" / diff["run"] / "out/diff.txt").read_text()
        self.assertEqual([l for l in text.splitlines() if l.startswith("+- ") and "7700" in l and "-- " + L not in l], [])
        self.assertEqual(diff["counts"]["archived"], 1)


class BackOffTest(Base):
    def test_the_pair_limit_halves_with_each_failed_night(self):   # mutation: always 8 -> fails
        others = [f"- the board has port number {i} (files: docs/ports.md) · 2026-11-02" for i in range(10)]
        self.core.write_text(doc("shared agent context", {"Gotchas": [W] + others}))
        data = dream_pairs.load("p", self.lines(), self.now)
        dream_pairs.record(data, self.lines(), [{"a": o, "b": W, "note": "n"} for o in others], self.now)
        dream_pairs.save("p", data)
        self.on()
        fresh = self.pairs_file.read_bytes()   # no subtest sees what the one before judged
        for failures, want in ((1, 4), (2, 2), (3, 1), (4, 0), (0, 8)):
            with self.subTest(failures=failures):
                self.pairs_file.write_bytes(fresh)
                state = dict(dream.P.load("p"), failures=failures)
                dream.P.save("p", state)
                self.night("--force")
                self.assertEqual(len(self.pair_files_seen()), want)


class CommandTest(Base):
    """`dream.py reopen|answer|report`: the command-line side of a pair."""
    def main(self, *argv):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            try:
                rc = dream.main(list(argv), now=self.now)
            except SystemExit as e:
                rc = e.code
        return rc, out.getvalue()

    def test_answer_applies_and_withdraws_the_question(self):   # mutation: no withdraw -> no `withdraw` call
        self.pair_known()
        rc, out = self.main("answer", "p", self.pid, "b")
        self.assertEqual((rc, out), (0, f"memory {self.pid}: B is right\n"))
        self.assertNotIn(L + "\n", self.core.read_text())
        self.assertEqual(self.state(), "answered")
        self.assertIn(f"memory:{self.pid}", self.verbs("withdraw")[0])
        rc, out = self.main("answer", "p", self.pid, "a")
        self.assertEqual((rc, out), (1, "the pair was closed meanwhile\n"))

    def test_answer_refuses_another_choice(self):
        self.pair_known()
        before = self.snapshot()
        self.assertEqual(self.main("answer", "p", self.pid, "maybe")[0], 2)
        self.assertEqual(self.snapshot(), before)

    def test_reopen_prints_the_result_and_its_exit_code(self):   # mutation: always 0
        self.pair_known()
        self.assertEqual(self.main("reopen", "p", "zzzzzz"), (1, "unknown pair\n"))
        self.assertEqual(self.main("reopen", "p", self.pid), (1, "not closed\n"))
        self.main("answer", "p", self.pid, "b")
        self.assertEqual(self.main("reopen", "p", self.pid), (0, f"reopened {self.pid}\n"))
        self.assertIn(L + "\n", self.core.read_text())

    def test_a_bad_project_name_exits_2(self):
        for argv in (("reopen", "a/b", "zzzzzz"), ("answer", "..", "zzzzzz", "a"), ("report", "a/b")):
            with self.subTest(argv=argv):
                self.assertEqual(self.main(*argv)[0], 2)

    def twin(self, state):
        """A second pair on the two lines of the first, dropped because the first is `state`."""
        first = self.pair_known()
        data = dream_pairs.load("p", self.lines(), self.now)
        dream_pairs.close(data["pairs"][first], state, "user", self.now)
        copy = json.loads(json.dumps(data["pairs"][first]))
        copy.update(id="twin22")
        dream_pairs.close(copy, "gone", "run", self.now)
        data["pairs"]["twin22"] = copy
        dream_pairs.save("p", data)
        return first

    def test_reopen_of_a_dropped_twin_names_the_pair_to_reopen(self):   # mutation: reopen it -> sync drops it again
        for state in ("answered", "no_conflict"):
            with self.subTest(state=state):
                self.pairs_file.unlink(missing_ok=True)
                first = self.twin(state)
                before = self.snapshot()
                self.assertEqual(self.main("reopen", "p", "twin22"),
                                 (1, f"twin22 was dropped as a second pair of {first}: reopen {first} instead\n"))
                self.assertEqual(self.snapshot(), before)

    def test_the_report_lists_open_and_closed_pairs(self):
        other = "- export API_TOKEN=abcdef0123456789abcdef0123456789 · 2026-11-03"
        self.core.write_text(doc("shared agent context", {"Gotchas": [L, W, other]}))
        asked = self.pair_known(L, W, asked="2026-12-30T01:00:00Z")
        why = self.pair_known(L, other, why="no newer proof")
        before = self.snapshot()
        rc, out = self.main("report", "p")
        self.assertEqual(rc, 0)
        self.assertTrue(out.startswith("dream: p has no run yet\n"), out)
        self.assertIn("open pairs:\n  ", out)
        self.assertIn(f"  {asked} · asked 2026-12-30\n    A: {L}\n    B: {W}\n", out)
        self.assertIn(f"  {why} · no newer proof\n", out)
        self.assertNotIn("abcdef0123456789", out)
        self.assertEqual(self.snapshot(), before)

    def test_the_report_shows_the_10_pairs_closed_last(self):   # mutation: no cut, or oldest first
        first = self.pair_known()
        data = dream_pairs.load("p", self.lines(), self.now)
        base = data["pairs"].pop(first)
        for n in range(12):
            pair = json.loads(json.dumps(base))
            pair["id"] = f"pair{n:02d}"
            dream_pairs.close(pair, "answered", "user", self.now + n * 86400)
            data["pairs"][pair["id"]] = pair
        dream_pairs.save("p", data)
        out = self.main("report", "p")[1]
        shown = [l.split()[0] for l in out.split("closed last:\n")[1].splitlines() if l.startswith("  pair")]
        self.assertEqual(shown, [f"pair{n:02d}" for n in range(11, 1, -1)])
        self.assertNotIn("open pairs:", out)

    def test_the_report_lists_every_no_conflict_pair_with_its_reopen_command(self):   # T7-3; mutation: only the last 10
        first = self.pair_known()
        data = dream_pairs.load("p", self.lines(), self.now)
        base = data["pairs"].pop(first)
        for n in range(12):
            pair = json.loads(json.dumps(base))
            pair["id"] = f"pair{n:02d}"
            dream_pairs.close(pair, "no_conflict", "run", self.now + n * 86400)
            data["pairs"][pair["id"]] = pair
        dream_pairs.save("p", data)
        section = self.main("report", "p")[1].split("no conflict, closed without proof:\n")[1]
        for n in range(12):
            self.assertIn(f"  pair{n:02d} · tmux-ctl context dream-reopen p pair{n:02d}\n    A: {L}\n    B: {W}\n", section)

    def test_a_report_with_a_run_ends_with_the_pairs(self):
        self.night("--force")
        self.pair_known()
        out = self.main("report", "p")[1]
        self.assertIn("outcome: ", out)
        self.assertTrue(out.endswith(f"    A: {L}\n    B: {W}\n"), out)

    def test_an_unreadable_pairs_file_is_named(self):
        self.pairs_file.parent.mkdir(parents=True, exist_ok=True)
        self.pairs_file.write_text("{")
        self.assertEqual(self.main("report", "p")[0], 1)


WU = "- the board listens on 7701 (files: docs/ports.md) · 2026-11-20"   # no source: it can lose to a file
W3 = "- the board listens on 7702 (files: docs/ports.md) · 2026-11-25"


class ConfirmedTest(Base):
    """I1: the job never overrules an entry the user confirmed. A later pair's proof may be older than the tap."""
    def setUp(self):
        super().setUp()
        (self.repo / "docs/ports.md").write_text("# ports\n\nport = 7702\n")
        self.commit_repo("fix: the board listens on 7702")
        self.fresh()
        self.on()

    def fresh(self):
        self.core.write_text(doc("shared agent context", {"Gotchas": [L, WU, W3]}))
        self.archive.unlink(missing_ok=True)
        self.pairs_file.unlink(missing_ok=True)

    def later_night(self, confirmed, **first_fields):
        """A pair against the confirmed entry, with a file that proves the other side."""
        second = self.pair_known(confirmed, W3, **first_fields)
        os.environ["FAKE_PAIRS"] = json.dumps({second: dict(WRONG, quote="port = 7702")})
        self.night("--force")
        p = self.pair(second)
        self.assertEqual((p["state"], p["why"]), ("open", "the user confirmed this entry"))
        self.assertIsNotNone(p["asked"])
        self.assertIn(confirmed + "\n", self.core.read_text())
        self.assertEqual(self.run_json()["settled"], [])

    def test_the_side_the_user_chose_is_not_settled_the_next_night(self):   # mutation: no confirmed check -> settled
        first = self.pair_known(L, WU)
        self.assertEqual(dream_settle.answer("p", first, "b", self.now, "you")[0], "applied")
        self.later_night(WU)

    def test_both_are_true_protects_both_sides(self):   # mutation: protect only the winner of a or b
        for side in (L, WU):
            with self.subTest(side=side):
                self.fresh()
                first = self.pair_known(L, WU)
                self.assertEqual(dream_settle.answer("p", first, "both", self.now, "you")[0], "applied")
                self.later_night(side)

    def test_an_answer_still_waiting_protects_both_sides(self):   # mutation: only closed pairs protect
        for side in (L, WU):
            with self.subTest(side=side):
                self.fresh()
                first = self.pair_known(L, WU, asked="2026-12-30T01:00:00Z")
                self.answered_rows = [{"source": "memory", "key": f"memory:{first}"}]
                self.later_night(side)

    def test_a_confirmed_entry_with_a_new_date_is_still_protected(self):   # mutation: compare the whole line
        first = self.pair_known(L, WU)
        self.assertEqual(dream_settle.answer("p", first, "b", self.now, "you")[0], "applied")
        newer = WU.replace("2026-11-20", "2026-11-21")
        self.core.write_text(self.core.read_text().replace(WU, newer))
        self.later_night(newer)


def reworded(line, old="listens on", new="is on port"):
    return line.replace(old, new)


class ConfirmedRewordedTest(ConfirmedTest):
    """A night's model may reword an entry the user confirmed, through a declared merge. Old and new wording stay
    protected."""
    test_the_side_the_user_chose_is_not_settled_the_next_night = None
    test_both_are_true_protects_both_sides = None
    test_an_answer_still_waiting_protects_both_sides = None
    test_a_confirmed_entry_with_a_new_date_is_still_protected = None

    def confirm(self, choice="b"):
        self.first = self.pair_known(L, WU)
        self.assertEqual(dream_settle.answer("p", self.first, choice, self.now, "you")[0], "applied")

    def reword(self, *olds, new):
        os.environ["FAKE_REWORD"] = json.dumps([[list(olds), new]])
        self.night("--force")
        del os.environ["FAKE_REWORD"]
        self.assertEqual(self.run_json()["outcome"], "ok")
        self.assertIn(new, self.lines())

    def test_a_reworded_choice_is_still_protected(self):   # mutation: no follow -> settled
        for new in (reworded(WU), reworded(WU, "7701", "7701."), reworded(WU, "the board", "The board")):
            with self.subTest(new=new):
                self.fresh()
                self.confirm()
                self.reword(WU, new=new)
                self.later_night(new)

    def test_both_are_true_follows_the_reworded_side(self):
        for side in (L, WU):
            with self.subTest(side=side):
                self.fresh()
                self.confirm("both")
                new = reworded(side, "the board", "The board")
                self.reword(side, new=new)
                self.later_night(new)

    def test_a_merge_of_two_entries_stays_protected(self):
        other = "- the port is in docs/ports.md (files: docs/ports.md) · 2026-11-03"
        self.core.write_text(doc("shared agent context", {"Gotchas": [L, WU, other, W3]}))
        self.confirm()
        new = reworded(WU, "(files", "as docs/ports.md says (files")
        self.reword(WU, other, new=new)
        self.later_night(new)

    def test_two_rewordings_in_a_row(self):   # mutation: match only the pair's own text -> the second one is lost
        self.confirm()
        self.reword(WU, new=reworded(WU))
        newer = reworded(WU, "listens on", "answers on")
        self.reword(reworded(WU), new=newer)
        self.later_night(newer)

    def test_a_revert_of_the_reword_night_changes_nothing(self):   # mutation: replace the old wording -> settled
        self.confirm()
        self.reword(WU, new=reworded(WU))
        self.assertEqual(A.revert("p", self.dj()["run"]), "reverted")
        self.later_night(WU)

    def test_a_reword_with_settling_off_is_followed(self):   # mutation: follow only with packs -> settled
        self.confirm()
        os.environ["TC_DREAM_SETTLE"] = "0"
        self.reword(WU, new=reworded(WU))
        self.on()
        self.later_night(reworded(WU))

    def test_a_short_archived_entry_is_followed(self):   # mutation: match `from` by equality -> settled
        old, new = ("- port 7701 (files: docs/ports.md) · 2026-11-20", "- port: 7701 (files: docs/ports.md) · 2026-11-20")
        suffix = " · archived 2026-12-01"
        self.core.write_text(doc("shared agent context", {"Gotchas": [L, W3]}))
        self.archive.write_text(doc("archived agent context", {"Gotchas": [old + suffix]}))
        first = self.pair_known(L, old + suffix)
        self.assertEqual(dream_settle.answer("p", first, "b", self.now, "you")[0], "applied")
        self.reword(old + suffix, new=new + suffix)
        second = self.pair_known(new, W3)
        os.environ["FAKE_PAIRS"] = json.dumps({second: dict(WRONG, quote="port = 7702")})
        self.night("--force")
        self.assertEqual((self.pair(second)["state"], self.pair(second)["why"]),
                         ("open", "the user confirmed this entry"))

    def test_reopen_ends_the_protection(self):   # mutation: protect reworded texts of an open pair -> refused
        self.confirm()
        self.reword(WU, new=reworded(WU))
        self.assertEqual(dream_settle.reopen("p", self.first, self.now), f"reopened {self.first}")
        second = self.pair_known(reworded(WU), W3)
        os.environ["FAKE_PAIRS"] = json.dumps({second: dict(WRONG, quote="port = 7702")})
        self.night("--force")
        self.assertEqual(self.pair(second)["state"], "settled")

    def test_a_pair_the_job_settled_gives_no_protection(self):   # mutation: follow `settled` pairs too -> refused
        first = self.pair_known(L, W3)
        os.environ["FAKE_PAIRS"] = json.dumps({first: dict(WRONG, quote="port = 7702")})
        self.night("--force")
        self.assertEqual(self.pair(first)["state"], "settled")
        self.reword(W3, new=reworded(W3))
        (self.repo / "docs/ports.md").write_text("# ports\n\nport = 7703\n")
        self.commit_repo("fix: the board listens on 7703")
        w4 = "- the board listens on 7703 (files: docs/ports.md) · 2026-11-27"
        self.core.write_text(self.core.read_text().replace(WU, w4))
        second = self.pair_known(reworded(W3), w4)
        os.environ["FAKE_PAIRS"] = json.dumps({second: dict(WRONG, quote="port = 7703")})
        self.night("--force")
        self.assertEqual(self.pair(second)["state"], "settled")


class EntryTwiceTest(Base):
    """I2: a stop between two writes leaves an entry in both files. That is safe, and the next night finishes it."""
    def setUp(self):
        super().setUp()
        self.pair_known()
        self.on()
        self.answer()

    def assert_finished(self):
        out = self.night("--force")
        self.assertIn("1 settled", out)
        self.assertNotIn("board listens on 7700", self.core.read_text())
        self.assertEqual((self.state(), self.run_json()["outcome"]), ("settled", "ok"))
        self.assertIn(" · superseded by def567", self.archive.read_text())

    def test_a_commit_that_stopped_after_the_archive(self):   # mutation: count the copies -> the night fails
        self.archive.write_text(doc("archived agent context", {"Gotchas": [LX]}))
        self.assert_finished()

    def test_an_answer_that_stopped_halfway(self):
        real, n = A._atomic, []

        def boom(path, body):
            n.append(path)
            if len(n) == 2:
                raise OSError("disk")
            real(path, body)
        with mock.patch.object(A, "_atomic", boom), self.assertRaises(OSError):
            dream_settle.answer("p", self.pid, "b", self.now, "you")
        self.assertIn(L + "\n", self.core.read_text())
        self.assertIn("superseded by", self.archive.read_text())
        self.assert_finished()

    def test_an_entry_that_stands_in_both_files(self):
        self.archive.write_text(doc("archived agent context", {"Gotchas": [L + " · archived 2026-12-01"]}))
        self.assert_finished()

    def test_an_entry_really_lost_still_fails_the_check(self):   # mutation: drop the set comparison
        real = dream_settle.settle_texts

        def losing(*args):
            core, arch = real(*args)
            return core.replace(W + "\n", ""), arch
        before = self.snapshot()
        with mock.patch.object(dream_settle, "settle_texts", losing):
            rc, out = self.run_dream("--force", mode="unchanged")
        self.assertEqual(rc, 1, out)
        self.assertIn("settle check failed", out)
        self.assertEqual(self.snapshot(), before)

if __name__ == "__main__":
    unittest.main()
