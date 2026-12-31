"""server._input_busy captures the pane with -e, so a dimmed suggested prompt is told from typed text."""
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

os.environ.setdefault("TMUX_DASH_TOKEN", "test-token")  # server.py reads it at import
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server  # noqa: E402

RULE = "─" * 60


class InputBusyTest(unittest.TestCase):
    def busy(self, line):
        with mock.patch.object(server, "tmux", return_value=RULE + "\n" + line + "\n" + RULE + "\n") as m:
            return server._input_busy("%3"), m

    def test_captures_with_escape_sequences(self):   # mutation: drop -e -> argv lacks it
        busy, m = self.busy("\x1b[39m❯ \x1b[2mwhich project is the scout in?\x1b[0m")
        self.assertIn("-e", m.call_args.args)
        self.assertFalse(busy)

    def test_typed_text_is_busy(self):
        self.assertTrue(self.busy("\x1b[39m❯ half typed\x1b[0m")[0])

    def test_a_draft_on_a_lower_row_is_busy(self):   # mutation: read the `❯` row alone -> False
        self.assertTrue(self.busy("\x1b[39m❯ \x1b[0m\n  second row of a draft")[0])
        self.assertTrue(self.busy('❯ \x1b[2mTry "fix the bug"\x1b[0m\n\n  third row')[0])

    def test_dim_and_blank_lower_rows_are_not_busy(self):   # mutation: count dim text -> True
        self.assertFalse(self.busy("\x1b[39m❯ \x1b[0m\n  \x1b[2ma suggestion that wraps\x1b[0m\n")[0])

    def test_text_below_a_menu_is_not_a_draft(self):   # mutation: drop input_box_open -> True
        self.assertFalse(self.busy("❯ 1. Yes\n  2. No")[0])

    def test_the_older_box_keeps_its_check(self):   # mutation: use box_has_text alone -> the first is False
        self.assertTrue(self.busy("│ > half typed          │")[0])
        self.assertFalse(self.busy("│ >                     │")[0])

    def test_tmux_failure_holds(self):
        with mock.patch.object(server, "tmux", side_effect=RuntimeError):
            self.assertTrue(server._input_busy("%3"))


if __name__ == "__main__":
    unittest.main()
