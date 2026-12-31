"""questions.py: the CLI wrapper and the answer loop. run is a fake that records argv (RealCliTest runs the real tmux-ctl on a temp engine dir)."""
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import discord_dialogs  # noqa: E402
import discord_merge  # noqa: E402
import dream_settle  # noqa: E402
import questions  # noqa: E402
import scout_post  # noqa: E402

CTL = str(questions.BIN / "tmux-ctl")


def argv(*args):
    return [CTL, "engine", "question", *args, "--project", "p"]


def row(qid, source, key="k"):
    return {"id": qid, "source": source, "key": key, "answer": "allow"}


class FakeRun:
    def __init__(self, rows=(), fail=(), out=None):
        self.calls, self.rows, self.fail, self.out = [], list(rows), set(fail), out or {}

    def __call__(self, a):
        self.calls.append(a)
        verb = a[3]
        if verb in self.fail:
            raise RuntimeError(f"{verb} broke")
        if verb == "answered":
            return "".join(json.dumps(r) + "\n" for r in self.rows)
        return self.out.get(verb, "")


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        p = mock.patch.dict(os.environ, {"TC_ENGINE_DIR": tmp.name})
        p.start()
        self.addCleanup(p.stop)

    def database(self):
        (self.dir / "p.sqlite").write_bytes(b"")

    def appliers(self, **fns):
        for mod, fn in ((discord_dialogs, fns.get("permission")), (discord_merge, fns.get("merge")), (scout_post, fns.get("scout"))):
            if fn is not None:
                p = mock.patch.object(mod, "apply_answer", fn, create=True)
                p.start()
                self.addCleanup(p.stop)


class VerbsTest(Base):
    def test_open_q_argv_and_id(self):
        run = FakeRun(out={"open": "q7 existing\n"})
        qid = questions.open_q(run, "p", "merge", "spec-a", "key1", "merge it?", ["merge", "keep"], spec="spec-a",
                               evidence="ev", ref={"sha": "abc"})
        self.assertEqual(qid, "q7")
        self.assertEqual(run.calls, [argv("open", "merge it?", "--source", "merge", "--subject", "spec-a", "--key", "key1",
                                          "--option", "merge", "--option", "keep", "--spec", "spec-a", "--evidence", "ev",
                                          "--ref", '{"sha": "abc"}')])

    def test_open_q_leaves_out_the_empty_flags(self):
        run = FakeRun(out={"open": "q1\n"})
        questions.open_q(run, "p", "scout", "s", "k", "ok?", ["a", "b"])
        self.assertEqual(run.calls, [argv("open", "ok?", "--source", "scout", "--subject", "s", "--key", "k",
                                          "--option", "a", "--option", "b")])

    def test_withdraw_answered_and_applied_argv(self):
        run = FakeRun(rows=[row("q1", "merge")], out={"withdraw": "withdrawn q1\n", "applied": "applied q2\n"})
        self.assertEqual(questions.withdraw(run, "p", "gone", qid="q1"), "withdrawn q1")
        questions.withdraw(run, "p", "gone", key="k9")
        self.assertEqual(questions.answered(run, "p"), [row("q1", "merge")])
        self.assertEqual(questions.applied(run, "p", "q2", "done"), "applied q2")
        self.assertEqual(run.calls, [argv("withdraw", "q1", "--reason", "gone"), argv("withdraw", "--key", "k9", "--reason", "gone"),
                                     argv("answered"), argv("applied", "q2", "--result", "done")])

    def test_answered_skips_lines_that_are_not_rows(self):
        # server.run_script returns stdout and stderr together, so a node warning can follow the rows
        out = json.dumps(row("q1", "merge")) + "\n(node:1) ExperimentalWarning: SQLite\n"
        self.assertEqual(questions.answered(lambda a: out, "p"), [row("q1", "merge")])


class TickTest(Base):
    def test_tick_without_database_runs_nothing(self):
        run = FakeRun(rows=[row("q1", "merge")])
        self.assertEqual(questions.tick("p", run, None, 1.0), 0)
        self.assertEqual(run.calls, [])

    def test_tick_applies_and_withdraws_by_verdict(self):
        self.database()
        add_line, seen = object(), []

        def fn(verdict):
            def apply(*a):
                seen.append(a)
                return verdict
            return apply
        self.appliers(permission=fn(("applied", "pressed Yes")), merge=fn(("withdrawn", "the tip moved")),
                      scout=fn(("applied", "approved")))
        rows = [row("q1", "permission"), row("q2", "merge"), row("q3", "scout")]
        run = FakeRun(rows=rows)
        self.assertEqual(questions.tick("p", run, add_line, 5.0), 3)
        self.assertEqual(seen, [("p", r, run, add_line, 5.0) for r in rows])
        self.assertEqual(run.calls, [argv("tick"), argv("answered"), argv("applied", "q1", "--result", "pressed Yes"),
                                     argv("withdraw", "q2", "--reason", "the tip moved"), argv("applied", "q3", "--result", "approved")])

    def test_tick_withdraws_on_exception(self):
        self.database()

        def boom(*a):
            raise KeyError("x")
        self.appliers(merge=boom)
        run = FakeRun(rows=[row("q1", "merge")])
        with mock.patch("sys.stderr", new_callable=io.StringIO):
            self.assertEqual(questions.tick("p", run, None, 1.0), 1)
        self.assertEqual(run.calls[-1], argv("withdraw", "q1", "--reason", "failed: KeyError"))

    def test_tick_skips_a_source_with_no_applier(self):
        self.database()
        self.appliers(merge=lambda *a: ("applied", "ok"))
        run = FakeRun(rows=[row("q1", "prompt"), row("q2", "scout"), row("q3", "merge")])
        with mock.patch.object(scout_post, "apply_answer", None, create=True):
            self.assertEqual(questions.tick("p", run, None, 1.0), 1)
        self.assertEqual(run.calls[2:], [argv("applied", "q3", "--result", "ok")])

    def test_tick_applies_after_a_failed_tick_command(self):
        self.database()
        self.appliers(merge=lambda *a: ("applied", "ok"))
        run = FakeRun(rows=[row("q1", "merge")], fail={"tick"})
        with mock.patch("sys.stderr", new_callable=io.StringIO) as err:
            self.assertEqual(questions.tick("p", run, None, 1.0), 1)
        self.assertIn("questions: tick failed (p): RuntimeError: tick broke", err.getvalue())
        self.assertEqual(run.calls[-1], argv("applied", "q1", "--result", "ok"))


class LaterTest(Base):
    def test_a_row_its_owner_leaves_for_later_is_neither_applied_nor_withdrawn(self):   # mutation: the else branch withdraws it
        self.database()
        run = FakeRun(rows=[row("q1", "memory", "memory:abc234")])
        p = mock.patch.object(dream_settle, "apply_answer", lambda *a: ("later", "the nightly run is working"))
        p.start()
        self.addCleanup(p.stop)
        self.assertEqual(questions.tick("p", run, None, 1.0), 0)
        self.assertEqual([c[3] for c in run.calls], ["tick", "answered"])


class RealCliTest(Base):
    """The wrapper against the real `tmux-ctl engine question`, on a temp engine and state dir."""
    def setUp(self):
        super().setUp()
        p = mock.patch.dict(os.environ, {"TC_STATE": str(self.dir), "HOME": str(self.dir)})
        p.start()
        self.addCleanup(p.stop)
        for k in ("TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "TC_PROJECT"):
            os.environ.pop(k, None)

    def test_open_answered_withdraw_and_tick(self):
        run = questions.default_run
        qid = questions.open_q(run, "p", "merge", "spec-a", "key1", "merge it?", ["merge", "keep"], evidence="ev", ref={"sha": "abc"})
        self.assertEqual(qid, "q1")
        self.assertTrue((self.dir / "p.sqlite").exists())
        self.assertEqual(questions.answered(run, "p"), [])
        self.assertEqual(questions.tick("p", run, None, 1.0), 0)
        self.assertEqual(questions.withdraw(run, "p", "gone", key="key1"), "withdrawn q1")

    def test_a_memory_question_opens(self):
        qid = questions.open_q(questions.default_run, "p", "memory", "memory abc234", "memory:abc234", "Which entry is right?",
                               ["a", "b", "both"], evidence="A: x\nB: y", ref={"a": "aaaaaa", "b": "bbbbbb"})
        self.assertEqual(qid, "q1")


if __name__ == "__main__":
    unittest.main()
