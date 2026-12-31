# tier: fast
"""metrics._destinations: where the weekly usage report goes. Run: python3 -m unittest board.tests.test_weekly_destinations"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import metrics  # noqa: E402
import metrics_analyze  # noqa: E402


class Destinations(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        for p in (mock.patch.dict(os.environ, {"TC_STATE": tmp.name}),
                  mock.patch.object(metrics, "main_root", lambda repo: "/r/agent-board"),
                  mock.patch.object(metrics_analyze, "overview_projects", lambda: ["/r/agent-board", "/r/alpha", "/r/beta"])):
            p.start()
            self.addCleanup(p.stop)

    def bridge(self, name, **keys):
        d = self.base / "discord" / name
        d.mkdir(parents=True)
        (d / "bridge.json").write_text(json.dumps(keys))

    def test_one_report_over_all_projects_in_the_agent_board_channel(self):   # mutation: drop the HOST_PROJECT branch -> two rows
        self.bridge("agent-board", channel="1")
        self.bridge("alpha", channel="2")
        self.assertEqual(metrics._destinations("/r/agent-board"),
                         [(self.base / "discord" / "agent-board", "agent-board", None, None, True)])

    def test_an_ops_folder_changes_nothing(self):   # mutation: put the ops branch back -> the row names _ops
        self.bridge("_ops", command_center="8", approvals="9")   # old ops folder
        self.bridge("agent-board", channel="1")
        self.assertEqual([r[0].name for r in metrics._destinations("/r/agent-board")], ["agent-board"])

    def test_without_that_channel_each_project_with_one_gets_its_own(self):
        self.bridge("alpha", channel="2")
        self.assertEqual([(r[0].name, r[1], r[2], r[4]) for r in metrics._destinations("/r/agent-board")],
                         [("alpha", "alpha", ["/r/alpha"], False)])


if __name__ == "__main__":
    unittest.main()
