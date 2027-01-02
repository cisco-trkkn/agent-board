# tier: fast
"""planview.lead_entry: the sessions entry whose window and pane match AND whose process runs in that pane. Window and pane
numbers repeat between tmux servers, so a newer entry of another server must not win. No tmux runs here."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import planview  # noqa: E402
import proctree  # noqa: E402

# the pane's shell 500 -> launcher 510 -> claude 520; another server's shell 900 -> claude 920; 1 is launchd
PARENTS = {1: 0, 500: 1, 510: 500, 520: 510, 900: 1, 920: 900}
LEAD = {"sessionId": "lead", "pid": 520, "tmux": "proj:@1.%1", "updatedAt": 10, "startedAt": 7}
OTHER = {"sessionId": "other", "pid": 920, "tmux": "proj:@1.%1", "updatedAt": 99, "startedAt": 8}


class LeadEntryTest(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.home = Path(td.name)
        (self.home / "sessions").mkdir()

    def entry(self, *entries, pane="@1.%1 500\n", parents=PARENTS):
        for i, e in enumerate(entries):
            (self.home / "sessions" / f"{i}.json").write_text(json.dumps(e))
        with mock.patch.object(proctree, "_read", lambda pid: parents.get(pid, 0)):
            return planview.lead_entry("proj", self.home, lambda *a, **k: pane)

    # mutation: drop the process check -> "other" (the newer entry) wins
    def test_newer_entry_of_another_server_with_the_same_session_name_is_not_taken(self):
        self.assertEqual(self.entry(LEAD, OTHER), ("lead", 520, 7))

    # mutation: drop the process check -> ("other", 920, 8)
    def test_no_lead_here_is_not_found_even_when_another_server_matches(self):
        self.assertEqual(self.entry(OTHER), ("", 0, 0))

    # mutation: accept only descendants -> ("", 0, 0)
    def test_the_panes_own_process_is_taken(self):
        self.assertEqual(self.entry({**LEAD, "pid": 500}), ("lead", 500, 7))

    # mutation: drop the process check -> ("dead", 777, 9)
    def test_the_entry_of_a_process_that_is_gone_is_not_taken(self):
        self.assertEqual(self.entry({**LEAD, "sessionId": "dead", "pid": 777, "startedAt": 9}), ("", 0, 0))

    # mutation: treat parent 0 as "cannot tell, accept" -> "lead"
    def test_an_unreadable_parent_is_not_found(self):
        self.assertEqual(self.entry(LEAD, parents={}), ("", 0, 0))

    # mutation: compare int(pid) -> an exception for None
    def test_an_entry_without_a_usable_pid_is_skipped(self):
        self.assertEqual(self.entry({**OTHER, "pid": None}, {**OTHER, "pid": "500"}, {**OTHER, "pid": True}, LEAD), ("lead", 520, 7))

    # mutation: drop the seen set -> the walk never ends
    def test_a_cycle_in_the_table_ends(self):
        self.assertEqual(self.entry(LEAD, parents={520: 510, 510: 520}), ("", 0, 0))

    # mutation: int() without a guard -> ValueError
    def test_tmux_answers_without_a_pane_pid(self):
        for pane in ("", "\n", "@1.%1\n", "@1.%1 x\n"):
            with self.subTest(pane=pane):
                self.assertEqual(self.entry(LEAD, pane=pane), ("", 0, 0))


class ProctreeTest(unittest.TestCase):
    # mutation: read another field of the struct (PPID_AT = 3, the pid) -> _pick falls back to ps and the second line fails
    def test_the_real_read_names_the_parent_without_ps(self):
        self.assertEqual(proctree.parent(os.getpid()), os.getppid())
        self.assertIsNot(proctree._read, proctree._ps)

    def test_ps_gives_the_same_answer(self):
        self.assertEqual(proctree._ps(os.getpid()), os.getppid())

    def test_a_real_grandchild_runs_under_this_process_and_not_the_reverse(self):
        p = subprocess.Popen(["/bin/sh", "-c", "sleep 30 & echo $!; wait"], stdout=subprocess.PIPE, text=True)
        self.addCleanup(p.stdout.close)
        self.addCleanup(p.wait)
        self.addCleanup(p.kill)
        kid = int(p.stdout.readline())
        self.addCleanup(os.kill, kid, 9)
        self.assertTrue(proctree.runs_under(kid, os.getpid()))
        self.assertFalse(proctree.runs_under(os.getpid(), kid))

    # mutation: let the error through -> an exception
    def test_a_gone_process_or_a_failing_read_has_no_parent(self):
        p = subprocess.Popen(["/usr/bin/true"])
        p.wait()
        self.assertEqual(proctree.parent(p.pid), 0)
        with mock.patch.object(proctree, "_read", side_effect=OSError("no")):
            self.assertFalse(proctree.runs_under(5, 1))


if __name__ == "__main__":
    unittest.main()
