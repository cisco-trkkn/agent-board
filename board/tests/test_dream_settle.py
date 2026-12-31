"""dream_settle: the four state changes of a pair on the live files. questions.default_run is a recorder; every path is a
temp dir. Each guard test names the mutation that must fail it."""
import contextlib
import fcntl
import io
import json
import os
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import context  # noqa: E402
import dream_actions  # noqa: E402
import dream_check  # noqa: E402
import dream_pairs  # noqa: E402
import dream_paths as P  # noqa: E402
import dream_settle as S  # noqa: E402
import questions  # noqa: E402

NOW = 1_800_000_000
REAL_RUN = questions.default_run
# the desk's write of a tapped answer; no `engine question` verb does it
TAP = """const dbm = require(process.argv[1] + "/engine/db"); const s = require(process.argv[1] + "/questions/store");
const d = dbm.open("p"); s.save(d, "answered", s.answered(s.get(d, s.parseQid(process.argv[2])), process.argv[3], "<@1>")); d.close();"""
W = "- the board listens on 7701 (files: docs/ports.md) · 2026-11-20 · src:def567"
L = "- the board listens on 7700 (files: docs/ports.md) · 2026-11-02 · src:abc234"
OTHER = "- tests run with make check · 2026-10-01"
TODAY = context._today(NOW)
LX = f"{L} · archived {TODAY} · superseded by def567"


def text(name, gotchas):
    heads = "".join(f"## {s}\n" + ("".join(l + "\n" for l in gotchas) if s == "Gotchas" else "") + "\n"
                    for s in ("Map", "How to run", "Gotchas", "Decisions"))
    return f"# p: {name}\n\n{heads}"


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        p = mock.patch.dict(os.environ, {
            "TC_CONTEXT_DIR": str(self.tmp / "ctx"), "TC_STATE": str(self.tmp / "state"), "TC_ENGINE_DIR": str(self.tmp / "engine"),
            "TC_IDEAS_DIR": str(self.tmp / "ideas"), "HOME": str(self.tmp / "home"), "TASK_OBSERVER_WORKSPACE": str(self.tmp / "obs")})
        p.start()
        self.addCleanup(p.stop)
        self.calls, self.broken = [], False
        p = mock.patch.object(questions, "default_run", self.fake_run)
        p.start()
        self.addCleanup(p.stop)
        self.core, self.arch = context.context_path("p"), context.archive_path("p")
        self.core.parent.mkdir(parents=True)
        self.core.write_text(text("shared agent context", [W, L, OTHER]))
        self.data = dream_pairs.new()
        [self.pid] = dream_pairs.record(self.data, self.lines(), [{"a": W, "b": L, "note": "ports differ"}], NOW)
        dream_pairs.save("p", self.data)

    def fake_run(self, argv):
        self.calls.append(argv)
        if self.broken:
            raise RuntimeError("engine down")
        return "q1\n"

    def lines(self):
        return [l for p in (self.core, self.arch) if p.is_file() for _, l in context.entries(p.read_text())]

    def files(self):
        return tuple(p.read_text() if p.is_file() else None for p in (self.core, self.arch))

    def pair(self):
        return dream_pairs.load("p", self.lines(), NOW)["pairs"][self.pid]

    def opened(self):
        return [c for c in self.calls if "open" in c]

    def row(self, choice, ref=None):
        ref = ref or {k: dream_check.text_id(self.data["pairs"][self.pid][k]["text"]) for k in ("a", "b")}
        return {"id": "q1", "source": "memory", "key": f"memory:{self.pid}", "answer": choice, "answered_by": "<@1>", "ref": ref}

    def apply(self, choice):
        return S.apply_answer("p", self.row(choice), None, None, NOW)

    @contextlib.contextmanager
    def run_lock_held(self):
        d = P.project_dir("p")
        d.mkdir(parents=True, exist_ok=True)
        with open(d / "run.lock", "w") as f:
            fcntl.flock(f, fcntl.LOCK_EX)
            yield


class TextsTest(unittest.TestCase):
    CORE, ARCH = text("shared agent context", [W, L]), ""

    def test_a_core_loser_moves_to_the_same_section_of_the_archive(self):   # mutation: delete it only -> gone
        core, arch = S.settle_texts(self.CORE, self.ARCH, L, W, TODAY)
        self.assertEqual([l for _, l in context.entries(core)], [W])
        self.assertEqual(context.entries(arch), [("Gotchas", LX)])
        self.assertTrue(arch.startswith("# p: archived agent context\n"), arch)

    def test_an_archived_loser_gets_the_mark_where_it_is(self):
        old = L + " · archived 2026-12-01"
        core, arch = S.settle_texts(text("c", [W]), text("a", [old]), L, W, TODAY)
        self.assertEqual(core, text("c", [W]))
        self.assertEqual(arch, text("a", [old + " · superseded by def567"]))

    def test_settling_again_changes_nothing(self):    # mutation: always append -> two marked lines
        once = S.settle_texts(self.CORE, self.ARCH, L, W, TODAY)
        self.assertEqual(S.settle_texts(*once, L, W, TODAY), once)
        self.assertEqual(S.settle_texts(*once, L, W, "2030-01-01"), once)

    def test_a_half_done_settle_tried_on_a_later_day_adds_no_second_line(self):   # mutation: always append -> two
        _, arch = S.settle_texts(self.CORE, self.ARCH, L, W, TODAY)
        core, again = S.settle_texts(self.CORE, arch, L, W, "2030-01-01")   # the archive was written, the core not
        self.assertEqual([l for _, l in context.entries(core)], [W])
        self.assertEqual(again, arch)

    def test_a_missing_line_raises(self):
        with self.assertRaises(ValueError):
            S.settle_texts(text("c", [W]), "", L, W, TODAY)
        with self.assertRaises(ValueError):
            S.settle_texts(text("c", [L]), "", L, W, TODAY)

    def test_unsettle_puts_the_loser_back_where_it_was(self):   # mutation: leave it in the archive -> core lacks L
        core, arch = S.settle_texts(self.CORE, self.ARCH, L, W, TODAY)
        back = {"loser": "b", "from": "core", "line": L}
        core, arch = S.unsettle_texts(core, arch, back)
        self.assertIn(L + "\n", core)
        self.assertEqual(context.entries(arch), [])
        self.assertEqual(S.unsettle_texts(core, arch, back), (core, arch))

    def test_unsettle_of_an_archived_loser_drops_only_the_mark(self):
        old = L + " · archived 2026-12-01"
        core, arch = S.unsettle_texts(text("c", [W]), text("a", [old + " · superseded by def567"]),
                                      {"loser": "b", "from": "archive", "line": old})
        self.assertEqual((core, arch), (text("c", [W]), text("a", [old])))

    def test_unsettle_raises_when_the_entry_is_gone(self):
        with self.assertRaises(ValueError):
            S.unsettle_texts(text("c", [W]), text("a", []), {"loser": "b", "from": "core", "line": L})


class AskTest(Base):
    def test_one_question_over_three_calls(self):   # mutation: no `asked` -> three opens
        self.data["pairs"][self.pid]["judged"] = "sig"
        got = [S.ask_due("p", self.data, NOW) for _ in range(3)]
        self.assertEqual(got, [[self.pid], [], []])
        [cmd] = self.opened()
        for part in (f"memory {self.pid}", f"memory:{self.pid}", "Which entry is right?", "memory",
                     f"A: {W}\nB: {L}"):
            self.assertIn(part, cmd)
        self.assertEqual([cmd[i + 1] for i, a in enumerate(cmd) if a == "--option"], ["a", "b", "both"])

    def test_only_a_judged_or_ask_only_pair_with_a_side_in_the_core_is_asked(self):
        self.assertEqual(S.ask_due("p", self.data, NOW), [])
        pair = self.data["pairs"][self.pid]
        pair["judged"] = "sig"
        self.assertEqual(S.ask_due("p", self.data, NOW, ask_only_only=True), [])
        pair["ask_only"] = True
        old = [l + " · archived 2026-12-01" for l in (W, L)]
        self.core.write_text(text("c", [OTHER]))
        self.arch.write_text(text("a", old))
        self.assertEqual(S.ask_due("p", self.data, NOW), [])     # mutation: no core check -> asked
        self.assertEqual(self.opened(), [])
        self.core.write_text(text("c", [W]))
        self.arch.write_text(text("a", old[1:]))
        self.assertEqual(S.ask_due("p", self.data, NOW, ask_only_only=True), [self.pid])

    def test_a_question_that_cannot_be_opened_is_tried_again(self):   # mutation: set `asked` before the call
        self.data["pairs"][self.pid]["ask_only"] = True
        self.broken = True
        with contextlib.redirect_stderr(io.StringIO()) as err:
            self.assertEqual(S.ask_due("p", self.data, NOW), [])
        self.assertIn("engine down", err.getvalue())
        self.broken = False
        self.assertEqual(S.ask_due("p", self.data, NOW), [self.pid])

    def test_the_question_is_redacted(self):   # mutation: put the stored text in the evidence
        secret = "- export API_TOKEN=abcdef0123456789abcdef0123456789 · 2026-11-03"
        self.core.write_text(text("c", [W, secret]))
        data = dream_pairs.new()
        [pid] = dream_pairs.record(data, self.lines(), [{"a": W, "b": secret, "note": ""}], NOW)
        data["pairs"][pid]["ask_only"] = True
        self.assertEqual(S.ask_due("p", data, NOW), [pid])
        self.assertNotIn("abcdef0123456789", " ".join(self.opened()[0]))

    def test_withdraw_question_never_raises(self):
        self.broken = True
        with contextlib.redirect_stderr(io.StringIO()):
            S.withdraw_question("p", self.pid, "gone")
        self.assertIn(f"memory:{self.pid}", self.calls[0])


class AnswerTest(Base):
    def test_a_supersedes_the_other_entry_and_keeps_one_added_meanwhile(self):
        added = context.add("p", "Map", "added meanwhile")
        verdict, note = self.apply("a")
        self.assertEqual(verdict, "applied")
        self.assertIn("A is right", note)
        core = [l for _, l in context.entries(self.core.read_text())]
        self.assertEqual(core, [added, W, OTHER])
        self.assertEqual(context.entries(self.arch.read_text()), [("Gotchas", LX)])
        closed = self.pair()["closed"]
        self.assertEqual((self.pair()["state"], closed["by"], closed["run"], closed["loser"], closed["from"], closed["line"]),
                         ("answered", "user", None, "b", "core", L))

    def test_b_supersedes_a_also_when_it_rests_on_the_users_words(self):
        mine = '- the user (2026-11-20): "use 7701" (files: none) · 2026-11-20 · src:def567'
        self.core.write_text(self.core.read_text().replace(W, mine))
        data = dream_pairs.new()
        [self.pid] = dream_pairs.record(data, self.lines(), [{"a": mine, "b": L, "note": ""}], NOW)
        dream_pairs.save("p", data)
        self.data = data
        self.assertEqual(self.apply("b")[0], "applied")
        self.assertIn(f"{mine} · archived {TODAY} · superseded by abc234", self.arch.read_text())

    def test_both_changes_no_entry(self):
        before = self.files()
        self.assertEqual(self.apply("both")[0], "applied")
        self.assertEqual(self.files(), before)
        self.assertEqual((self.pair()["state"], self.pair()["closed"]["loser"]), ("answered", None))

    def test_the_same_answer_twice(self):                     # mutation: no check for a pair closed by the same answer
        first = self.apply("a")
        before = self.files()
        self.assertEqual(self.apply("a"), first)
        self.assertEqual(self.files(), before)

    def test_an_answer_for_a_pair_closed_meanwhile_is_withdrawn(self):
        self.apply("a")
        before = self.files()
        self.assertEqual(self.apply("b")[0], "withdrawn")
        self.assertEqual(self.apply("both")[0], "withdrawn")
        self.assertEqual(self.files(), before)

    def test_an_unknown_pair_or_option_is_withdrawn(self):
        self.assertEqual(S.answer("p", "zzzzzz", "a", NOW, "u")[0], "withdrawn")
        self.assertEqual(self.apply("c")[0], "withdrawn")

    def test_an_answer_during_the_nightly_run_waits(self):    # mutation: map busy to "withdrawn" -> the answer is lost
        with self.run_lock_held():
            self.assertEqual(self.apply("a")[0], "later")
        self.assertEqual(self.apply("a")[0], "applied")

    def test_an_answer_while_the_context_lock_is_held_waits(self):
        before = self.files()
        holder = subprocess.Popen([sys.executable, "-c", textwrap.dedent(f"""
            import sys, time; sys.path.insert(0, {str(HERE)!r})
            import context
            with context.locked("p", wait=5):
                print("held", flush=True); time.sleep(4.5)""")], stdout=subprocess.PIPE, text=True, env=dict(os.environ))
        self.addCleanup(holder.wait)
        self.addCleanup(holder.stdout.close)
        self.assertEqual(holder.stdout.readline().strip(), "held")
        self.assertEqual(self.apply("a")[0], "later")
        self.assertEqual(self.files(), before)

    def test_an_answer_on_a_reworded_entry_is_withdrawn_and_judged_again(self):   # mutation: no ref check -> applied
        data = dream_pairs.load("p", self.lines(), NOW)
        data["pairs"][self.pid].update(judged="sig", asked="x", missed=1)
        dream_pairs.save("p", data)
        row = self.row("a")
        self.core.write_text(self.core.read_text().replace("on 7700 ", "on port 7700 "))
        before = self.files()
        self.assertEqual(S.apply_answer("p", row, None, None, NOW)[0], "withdrawn")
        self.assertEqual(self.files(), before)
        p = self.pair()
        self.assertEqual((p["state"], p["judged"], p["asked"], p["missed"]), ("open", None, None, 0))

    def test_an_answer_from_the_command_line_withdraws_the_question(self):
        self.assertEqual(S.answer("p", self.pid, "a", NOW, "you")[0], "applied")
        self.assertEqual([c[3] for c in self.calls], ["withdraw"])
        self.calls.clear()
        self.apply("a")
        self.assertEqual(self.calls, [])     # mutation: withdraw on a tapped answer -> tick cannot mark it applied

    def half(self, call, fail_at):
        """call() with the `fail_at`-th file write failing."""
        real, n = dream_actions._atomic, []

        def boom(path, body):
            n.append(path)
            if len(n) == fail_at:
                raise OSError("disk")
            real(path, body)
        with mock.patch.object(dream_actions, "_atomic", boom):
            return call()

    def test_a_settle_that_stops_at_any_write_is_safe_to_try_again(self):   # mutation: core before archive -> L lost
        want_core = [W, OTHER]
        for fail_at in (1, 2):
            with self.subTest(fail_at=fail_at):
                self.core.write_text(text("shared agent context", [W, L, OTHER]))
                self.arch.unlink(missing_ok=True)
                dream_pairs.save("p", self.data)
                with contextlib.redirect_stderr(io.StringIO()):
                    self.assertEqual(self.half(lambda: self.apply("a"), fail_at)[0], "later")
                self.assertIn(L, "".join(t or "" for t in self.files()))
                self.assertEqual(self.apply("a")[0], "applied")
                self.assertEqual([l for _, l in context.entries(self.core.read_text())], want_core)
                self.assertEqual(context.entries(self.arch.read_text()), [("Gotchas", LX)])
                self.assertEqual((self.pair()["closed"]["from"], self.pair()["closed"]["line"]), ("core", L))

    def test_a_stop_before_the_pairs_are_saved_keeps_where_the_loser_was(self):   # mutation: no pending note -> "archive"
        real = dream_pairs.save
        n = []

        def boom(project, data):
            n.append(1)
            if len(n) == 2:
                raise OSError("disk")
            real(project, data)
        with mock.patch.object(dream_pairs, "save", boom), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(self.apply("a")[0], "later")
        self.assertEqual(self.apply("a")[0], "applied")
        self.assertEqual((self.pair()["closed"]["from"], self.pair()["closed"]["line"]), ("core", L))
        self.assertNotIn("pending", self.pair())


class ReopenTest(Base):
    def test_reopen_puts_the_loser_back_and_asks_at_once(self):   # mutation: no ask_due in reopen
        before = self.files()[0]
        self.apply("a")
        self.assertEqual(S.reopen("p", self.pid, NOW), f"reopened {self.pid}")
        self.assertEqual(sorted(l for _, l in context.entries(self.core.read_text())),
                         sorted(l for _, l in context.entries(before)))
        self.assertEqual(context.entries(self.arch.read_text()), [])
        p = self.pair()
        self.assertEqual((p["state"], p["ask_only"], bool(p["asked"])), ("open", True, True))
        self.assertEqual(len(self.opened()), 1)

    def test_reopen_results(self):
        self.assertEqual(S.reopen("p", "zzzzzz", NOW), "unknown pair")
        self.assertEqual(S.reopen("p", self.pid, NOW), "not closed")
        self.apply("a")
        with self.run_lock_held():
            self.assertEqual(S.reopen("p", self.pid, NOW), "busy")
        self.arch.write_text(text("a", []))
        self.assertEqual(S.reopen("p", self.pid, NOW), "the entry is gone")

    def test_a_reopen_that_stops_at_any_write_is_safe_to_try_again(self):   # mutation: archive before core -> L lost
        self.apply("a")
        for fail_at in (1, 2):
            with self.subTest(fail_at=fail_at):
                self.core.write_text(text("shared agent context", [W, OTHER]))
                self.arch.write_text(text("archived agent context", [LX]))
                data = dream_pairs.load("p", self.lines(), NOW)
                dream_pairs.close(data["pairs"][self.pid], "answered", "user", NOW, loser="b", line=L, **{"from": "core"})
                dream_pairs.save("p", data)
                real, n = dream_actions._atomic, []

                def boom(path, body):
                    n.append(path)
                    if len(n) == fail_at:
                        raise OSError("disk")
                    real(path, body)
                with mock.patch.object(dream_actions, "_atomic", boom), self.assertRaises(OSError):
                    S.reopen("p", self.pid, NOW)
                self.assertIn(L, self.core.read_text() + self.arch.read_text())
                self.assertEqual(S.reopen("p", self.pid, NOW), f"reopened {self.pid}")
                self.assertEqual([l for _, l in context.entries(self.core.read_text())], [W, OTHER, L])
                self.assertEqual(context.entries(self.arch.read_text()), [])


class HalfSettledTest(Base):
    def stop(self, fail_at):
        """Answer "a" with the `fail_at`-th file write failing: the pending note is saved, the close is not."""
        with mock.patch.object(dream_actions, "_atomic", self.failing(fail_at)), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(self.apply("a")[0], "later")

    def failing(self, fail_at):
        real, n = dream_actions._atomic, []

        def boom(path, body):
            n.append(path)
            if len(n) == fail_at:
                raise OSError("disk")
            real(path, body)
        return boom

    def fresh(self):
        self.core.write_text(text("shared agent context", [W, L, OTHER]))
        self.arch.unlink(missing_ok=True)
        dream_pairs.save("p", self.data)

    def test_a_second_answer_is_refused_and_the_first_finishes(self):   # mutation: no pending check -> "both" closes it
        self.stop(2)   # the archive carries the mark, the core still has the line
        before = self.files()
        for other in ("b", "both"):
            self.assertEqual(self.apply(other), ("withdrawn", "the pair was closed meanwhile"))
        self.assertEqual((self.files(), self.pair()["state"]), (before, "open"))
        self.assertEqual(self.apply("a")[0], "applied")
        self.assertEqual([l for _, l in context.entries(self.core.read_text())], [W, OTHER])

    def test_a_note_with_nothing_written_binds_no_answer(self):   # mutation: the note alone refuses -> "b" is lost
        for choice, core, loser in (("a", [W, OTHER], "b"), ("b", [L, OTHER], "a"), ("both", [W, L, OTHER], None)):
            with self.subTest(choice=choice):
                self.fresh()
                self.stop(1)
                self.assertEqual(self.apply(choice)[0], "applied")
                self.assertEqual([l for _, l in context.entries(self.core.read_text())], core)
                p = self.pair()
                self.assertEqual((p["state"], p["closed"]["loser"], "pending" in p), ("answered", loser, False))

    def test_a_note_about_a_reworded_entry_binds_no_answer(self):   # mutation: any pending note refuses -> "b" refused
        self.stop(1)
        self.core.write_text(self.core.read_text().replace("on 7700 ", "on port 7700 "))
        self.assertEqual(self.apply("a")[0], "withdrawn")   # the question showed the old text
        new = L.replace("on 7700 ", "on port 7700 ")   # the next question shows this text
        ref = {k: dream_check.text_id(dream_check.base(l)) for k, l in (("a", W), ("b", new))}
        self.assertEqual(S.apply_answer("p", self.row("b", ref), None, None, NOW)[0], "applied")

    def test_a_reopen_forgets_the_note(self):   # mutation: reopen keeps `pending` -> "b" refused
        data = dream_pairs.load("p", self.lines(), NOW)
        pair = data["pairs"][self.pid]
        pair["pending"] = {"loser": "b", "from": "core", "line": L}   # as a close that sync found leaves it
        dream_pairs.close(pair, "no_conflict", "run", NOW, run="r1")
        dream_pairs.save("p", data)
        for undo in (lambda: S.reopen("p", self.pid, NOW), lambda: S.on_reverted("p", "r1", NOW)):
            dream_pairs.save("p", data)
            undo()
            self.assertEqual(self.pair()["state"], "open")
            self.assertNotIn("pending", self.pair())


class WithdrawnTest(Base):
    """Minor 6: a withdrawn answer takes its question with it, so the pair may not count as asked any more."""
    def asked(self):
        data = dream_pairs.load("p", self.lines(), NOW)
        data["pairs"][self.pid].update(judged="sig", asked="2026-12-30T01:00:00Z")
        dream_pairs.save("p", data)

    def test_a_loser_already_marked_for_another_entry(self):   # mutation: leave `asked` set -> never asked again
        self.asked()
        self.arch.write_text(text("a", [L + " · archived 2026-12-01 · superseded by zzz234"]))
        self.assertEqual(self.apply("a"), ("withdrawn", "superseded by another entry"))
        self.assertEqual((self.pair()["state"], self.pair()["asked"], "pending" in self.pair()), ("open", None, False))

    def test_the_other_entry_already_superseded(self):
        self.asked()
        self.core.write_text(text("c", [L]))
        self.arch.write_text(text("a", [W + " · archived 2026-12-01 · superseded by zzz234"]))
        self.assertEqual(self.apply("a"), ("withdrawn", "an entry is already superseded"))
        self.assertIsNone(self.pair()["asked"])


class RealTableTest(Base):
    """reopen and on_reverted against the real question table: a row answered and not applied must not survive them."""
    def setUp(self):
        super().setUp()
        p = mock.patch.object(questions, "default_run", REAL_RUN)
        p.start()
        self.addCleanup(p.stop)
        for k in ("TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "TC_PROJECT"):   # mock.patch.dict in Base restores them
            os.environ.pop(k, None)

    def rows(self, verb):
        out = questions._q(questions.default_run, "p", verb)
        return [json.loads(l) for l in out.splitlines() if l.startswith("{")]

    def tapped_but_not_marked(self):
        """The pair is asked, the user taps "a", and `applied` never reaches the table."""
        data = dream_pairs.load("p", self.lines(), NOW)
        data["pairs"][self.pid]["judged"] = "sig"
        self.assertEqual(S.ask_due("p", data, NOW), [self.pid])
        dream_pairs.save("p", data)
        [row] = self.rows("list")
        subprocess.run(["node", "--no-warnings", "-e", TAP, str(HERE.parent / "engine" / "lib"), row["id"], "a"],
                       check=True, capture_output=True, text=True, timeout=30)
        return row["id"]

    def assert_asked_anew(self, old):
        self.assertEqual(self.rows("answered"), [], "the old answer is still delivered")
        [row] = self.rows("list")
        self.assertNotEqual(row["id"], old)
        self.assertEqual((row["key"], self.pair()["state"]), (f"memory:{self.pid}", "open"))

    def test_a_reopen_withdraws_the_answered_question(self):   # mutation: no withdraw -> the old row comes back
        old = self.tapped_but_not_marked()
        [row] = self.rows("answered")
        self.assertEqual(S.apply_answer("p", row, None, None, NOW)[0], "applied")
        self.assertEqual(S.reopen("p", self.pid, NOW), f"reopened {self.pid}")
        self.assert_asked_anew(old)

    def test_a_revert_withdraws_the_answered_question(self):   # mutation: no withdraw in on_reverted
        old = self.tapped_but_not_marked()
        data = dream_pairs.load("p", self.lines(), NOW)
        dream_pairs.close(data["pairs"][self.pid], "no_conflict", "run", NOW, run="r1")
        dream_pairs.save("p", data)
        S.on_reverted("p", "r1", NOW)
        self.assert_asked_anew(old)

    def test_a_reopen_without_a_live_question_just_asks(self):
        data = dream_pairs.load("p", self.lines(), NOW)
        dream_pairs.close(data["pairs"][self.pid], "no_conflict", "run", NOW, run="r1")
        dream_pairs.save("p", data)
        with contextlib.redirect_stderr(io.StringIO()) as err:
            self.assertEqual(S.reopen("p", self.pid, NOW), f"reopened {self.pid}")
        self.assertEqual((err.getvalue(), len(self.rows("list"))), ("", 1))


class RevertedTest(Base):
    RUN = "20261220-0300"

    def closed_pairs(self, state, **fields):
        data = dream_pairs.load("p", self.lines(), NOW)
        dream_pairs.close(data["pairs"][self.pid], state, fields.pop("by", "run"), NOW, **fields)
        dream_pairs.save("p", data)

    def test_the_runs_pairs_open_again_and_are_asked(self):   # mutation: only `settled` pairs -> no_conflict stays
        for state in ("settled", "no_conflict"):
            with self.subTest(state=state):
                self.calls.clear()
                self.closed_pairs(state, run=self.RUN)
                S.on_reverted("p", self.RUN, NOW)
                p = self.pair()
                self.assertEqual((p["state"], p["ask_only"], bool(p["asked"])), ("open", True, True))
                self.assertEqual(len(self.opened()), 1)

    def test_other_runs_and_answers_stay_closed(self):   # mutation: match the run without `by`
        for state, fields in (("settled", {"run": "20261101-0300"}), ("answered", {"by": "user", "loser": None})):
            self.closed_pairs(state, **fields)
            S.on_reverted("p", self.RUN, NOW)
            self.assertEqual(self.pair()["state"], state)

    def test_a_settlement_sync_found_opens_again_once_its_mark_is_gone(self):   # mutation: match by run only
        self.closed_pairs("settled", loser="b", line=L, **{"from": "archive"})
        self.arch.write_text(text("a", [LX]))
        S.on_reverted("p", self.RUN, NOW)
        self.assertEqual(self.pair()["state"], "settled")
        self.arch.unlink()
        S.on_reverted("p", self.RUN, NOW)
        self.assertEqual(self.pair()["state"], "open")

    def test_without_a_pairs_file_nothing_is_made(self):
        dream_pairs.pairs_path("p").unlink()
        S.on_reverted("p", self.RUN, NOW)
        self.assertFalse(dream_pairs.pairs_path("p").exists())

    def test_revert_calls_on_reverted_and_a_failure_there_keeps_the_result(self):
        for boom in (None, RuntimeError("pairs broke")):
            seen = []

            def on_reverted(project, run, now):
                seen.append((project, run))
                if boom:
                    raise boom
            with mock.patch.object(S, "on_reverted", on_reverted), \
                    mock.patch.object(dream_actions, "_revert", return_value="reverted"), \
                    contextlib.redirect_stderr(io.StringIO()) as err:
                self.assertEqual(dream_actions.revert("p", self.RUN), "reverted")
            self.assertEqual(seen, [("p", self.RUN)])
            self.assertEqual("pairs broke" in err.getvalue(), bool(boom))


if __name__ == "__main__":
    unittest.main()
