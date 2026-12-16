# tier: fast
"""engine-desk-controls Part 3: the board reads the engine's pause file (board/engine_pause.py) and the lead_idle
condition (notify.conditions, which the [Watch] idle nudge also uses) stays silent while the engine is quiet."""
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import engine_pause, notify  # noqa: E402

ENGINE_LIB = HERE.parent / "engine" / "lib" / "engine"

NOW = 1797361140.0
SPEC = "INSERT INTO specs(id, state, outcome, runner) VALUES ('%s', '%s', %s, 'engine')"
ADDED = """INSERT INTO events(spec, kind, detail) VALUES ('a', 'spec_added', '{"queued": 1}')"""


class Quiet(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.old = os.environ.get("TC_ENGINE_DIR")
        os.environ["TC_ENGINE_DIR"] = self.dir

    def tearDown(self):
        if self.old is None:
            os.environ.pop("TC_ENGINE_DIR", None)
        else:
            os.environ["TC_ENGINE_DIR"] = self.old

    def put(self, obj):
        Path(self.dir, "proj.pause.json").write_text(obj if isinstance(obj, str) else json.dumps(obj))

    def test_no_file_or_garbage_is_not_quiet(self):
        self.assertFalse(engine_pause.quiet("proj", NOW))
        self.put("{not json")
        self.assertFalse(engine_pause.quiet("proj", NOW))
        self.put("[1, 2]")
        self.assertFalse(engine_pause.quiet("proj", NOW))

    def test_paused_until_a_future_time_or_with_no_end_is_quiet_and_a_past_end_is_not(self):
        self.put({"paused": True, "reason": "by you", "until": NOW + 60, "stopped_by_user": False})
        self.assertTrue(engine_pause.quiet("proj", NOW))
        self.assertFalse(engine_pause.quiet("proj", NOW + 61))   # the engine died before writing its resume
        self.put({"paused": True, "reason": "by you", "until": None, "stopped_by_user": False})
        self.assertTrue(engine_pause.quiet("proj", NOW))
        self.put({"paused": False, "reason": None, "until": None, "stopped_by_user": False})
        self.assertFalse(engine_pause.quiet("proj", NOW))

    def test_stopped_by_the_user_is_quiet(self):
        self.put({"paused": False, "reason": None, "until": None, "stopped_by_user": True})
        self.assertTrue(engine_pause.quiet("proj", NOW))


class Busy(unittest.TestCase):
    """busy() against the engine's own schema (db.js) and checked against its own predicate (queue.js unfinished)."""
    setUp, tearDown = Quiet.setUp, Quiet.tearDown

    @classmethod
    def setUpClass(cls):
        # one node for the whole class (a spawn per question is over the fast tier's 2 s): a directory in, one line out
        js = (f"const db = require({json.dumps(str(ENGINE_LIB / 'db.js'))});"
              f"const q = require({json.dumps(str(ENGINE_LIB / 'queue.js'))});"
              "require('node:readline').createInterface({input: process.stdin}).on('line', (dir) => {"
              " process.env.TC_ENGINE_DIR = dir; const d = db.open('proj');"
              " console.log(q.unfinished(d).length > 0); d.close(); });")
        cls.engine = subprocess.Popen(["node", "--no-warnings", "-e", js], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

    @classmethod
    def tearDownClass(cls):
        cls.engine.communicate(timeout=30)

    def engine_says(self):
        """queue.js unfinished on this test's database (opening it first makes it, with the engine's schema)."""
        self.engine.stdin.write(self.dir + "\n")
        self.engine.stdin.flush()
        answer = self.engine.stdout.readline().strip()
        self.assertIn(answer, ("true", "false"))
        return answer == "true"

    def database(self, *sql):
        """A database made by the engine, then filled through a connection that stays open, as a live engine's does."""
        self.engine_says()
        w = sqlite3.connect(Path(self.dir, "proj.sqlite"), isolation_level=None)
        self.addCleanup(w.close)
        for q in sql:
            w.execute(q)
        return w

    def lock(self, pid):
        Path(self.dir, "proj.lock").write_text(f"{pid}\n")

    def test_busy_false_without_a_lock(self):
        self.database(SPEC % ("a", "running", "NULL"))
        self.assertFalse(engine_pause.busy("proj"))

    def test_busy_false_for_a_dead_pid(self):
        self.database(SPEC % ("a", "running", "NULL"))
        p = subprocess.Popen(["true"])
        p.wait()
        self.lock(p.pid)
        self.assertFalse(engine_pause.busy("proj"))

    def test_busy_false_for_a_garbage_lock_and_for_no_engine_dir(self):
        self.lock("junk")
        self.assertFalse(engine_pause.busy("proj"))
        os.environ["TC_ENGINE_DIR"] = str(Path(self.dir, "absent"))
        self.assertFalse(engine_pause.busy("proj"))

    def test_busy_false_for_a_live_engine_with_no_database_and_none_is_made(self):
        self.lock(os.getpid())
        self.assertFalse(engine_pause.busy("proj"))
        self.assertFalse(Path(self.dir, "proj.sqlite").exists())

    def test_busy_true_for_a_live_engine_with_an_open_queue(self):
        w = self.database(SPEC % ("a", "running", "NULL"))
        self.lock(os.getpid())
        self.assertTrue(engine_pause.busy("proj"))
        self.assertTrue(self.engine_says())
        # parked on an unanswered question: the engine idles for it
        w.execute("UPDATE specs SET state='awaiting_you'")
        w.execute("INSERT INTO waits(id, spec) VALUES ('w1', 'a')")
        self.assertTrue(engine_pause.busy("proj"))
        self.assertTrue(self.engine_says())

    def test_busy_true_until_the_queue_end_is_written(self):
        self.database(SPEC % ("a", "done", "'merged'"), ADDED)
        self.lock(os.getpid())
        self.assertTrue(engine_pause.busy("proj"))
        self.assertTrue(self.engine_says())

    def test_busy_false_for_a_live_engine_with_a_finished_queue(self):
        # an engine outlives its queue while the desk has work (core.js finish), so the lock alone says nothing
        w = self.database(SPEC % ("a", "done", "'merged'"), ADDED, "INSERT INTO events(spec, kind) VALUES ('', 'queue_finished')")
        self.lock(os.getpid())
        self.assertFalse(engine_pause.busy("proj"))
        self.assertFalse(self.engine_says())
        # a forced end leaves a failed parked spec with its wait kept: not open either
        w.execute("UPDATE specs SET state='awaiting_you', outcome='failed'")
        w.execute("INSERT INTO waits(id, spec) VALUES ('w1', 'a')")
        self.assertFalse(engine_pause.busy("proj"))
        self.assertFalse(self.engine_says())
        # its answer is stored and not yet applied: open again
        w.execute("UPDATE waits SET answered_at=1")
        self.assertTrue(engine_pause.busy("proj"))
        self.assertTrue(self.engine_says())


def rec(**kw):
    r = {"project": "proj", "needs_you": [], "last_run": None, "alerts": [], "queue": False,
         "plan": {"name": "plan-a", "active": True, "done": 1, "total": 3, "in_progress": []},
         "lead": {"status": "ready", "last_active": NOW - 3600, "idle_s": 3600}, "engine_quiet": False}
    r.update(kw)
    return r


class LeadIdle(unittest.TestCase):
    # mutation: drop the engine_quiet check in notify.conditions -> test_quiet_engine_silences_lead_idle fails
    def test_quiet_engine_silences_lead_idle(self):
        kinds = lambda r: [c["kind"] for c in notify.conditions({"projects": [r]})]
        self.assertIn("lead_idle", kinds(rec()))
        self.assertNotIn("lead_idle", kinds(rec(engine_quiet=True)))

    # mutation: drop the engine_busy check in notify.conditions -> test_busy_engine_silences_lead_idle fails
    def test_busy_engine_silences_lead_idle(self):
        kinds = lambda r: [c["kind"] for c in notify.conditions({"projects": [r]})]
        self.assertIn("lead_idle", kinds(rec(engine_busy=False)))
        self.assertNotIn("lead_idle", kinds(rec(engine_busy=True)))


if __name__ == "__main__":
    unittest.main()
