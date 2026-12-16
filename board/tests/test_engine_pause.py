# tier: fast
"""engine-desk-controls Part 3: the board reads the engine's pause file (board/engine_pause.py) and the lead_idle
condition (notify.conditions, which the [Watch] idle nudge also uses) stays silent while the engine is quiet."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import engine_pause, notify  # noqa: E402

NOW = 1797361140.0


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


if __name__ == "__main__":
    unittest.main()
