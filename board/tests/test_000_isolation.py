"""isolation.py: no board test reaches the real engine directory. The name sorts first, so `discover -s board/tests`
(which does not import __init__.py) has the isolation in place before any test runs. Every "real" dir here is a temp dir."""
import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent)]
if __package__:
    from . import isolation
else:
    import isolation
import engine_lines  # noqa: E402


class DefaultTest(unittest.TestCase):
    def test_a_test_that_names_no_engine_dir_gets_the_temp_one(self):
        self.assertEqual(str(engine_lines.engine_dir()), isolation.SANDBOX)
        self.assertNotIn(os.path.realpath(engine_lines.engine_dir()), isolation.REAL)


class GuardTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = os.path.realpath(tmp.name)
        self.real = os.path.join(self.home, isolation.TAIL)
        os.makedirs(self.real)
        for p in (mock.patch.object(isolation, "REAL", {self.real}), mock.patch.object(isolation, "LEAKS", [])):
            p.start()
            self.addCleanup(p.stop)

    def leaks(self, fn):
        with self.assertRaises(isolation.EngineLeak):
            fn()
        self.assertEqual(os.listdir(self.real), [])   # refused before anything was written

    def test_writes_into_the_real_dir_are_refused(self):
        f = os.path.join(self.real, "p.sqlite")
        self.leaks(lambda: open(f, "w"))
        self.leaks(lambda: sqlite3.connect(f))
        self.leaks(lambda: os.mkdir(os.path.join(self.real, "d")))

    def test_an_engine_child_that_would_use_the_real_dir_is_refused(self):
        # the leak this guard was written for: questions.tick ran `tmux-ctl engine question tick` with only TC_STATE set
        env = {"HOME": self.home, "TC_STATE": self.home + "/state"}
        for argv in (["/x/bin/tmux-ctl", "engine", "question", "tick"], ["node", "-e", "0"]):
            self.leaks(lambda: subprocess.run(argv, env=env))
        self.leaks(lambda: subprocess.run(["/x/bin/tmux-ctl", "engine", "status"], env={"TC_ENGINE_DIR": self.real}))

    def test_an_engine_child_with_a_temp_dir_runs(self):
        env = {"HOME": self.home, "TC_ENGINE_DIR": self.home + "/eng"}
        with self.assertRaises(FileNotFoundError):   # past the guard: there is no such program
            subprocess.run(["/x/bin/tmux-ctl", "engine", "status"], env=env)

    def test_reads_of_the_real_dir_are_allowed(self):
        with self.assertRaises(sqlite3.OperationalError):
            sqlite3.connect(Path(self.real, "p.sqlite").as_uri() + "?mode=ro", uri=True)


class ExitCodeTest(unittest.TestCase):
    def test_a_caught_leak_still_fails_the_run(self):
        code = ("import isolation, os\n"
                "isolation.REAL = {os.environ['R']}\n"
                "try:\n open(os.environ['R'] + '/f', 'w')\n"
                "except BaseException:\n pass\n")
        with tempfile.TemporaryDirectory() as t:
            r = subprocess.run([sys.executable, "-B", "-c", code], capture_output=True, text=True,
                               env={**os.environ, "R": os.path.realpath(t), "PYTHONPATH": str(HERE)})
        self.assertEqual(r.returncode, 1, r.stderr)
        self.assertIn("ENGINE LEAK: open:", r.stderr)


if __name__ == "__main__":
    unittest.main()
