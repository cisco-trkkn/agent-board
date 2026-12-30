import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from datetime import datetime
from zoneinfo import ZoneInfo
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
os.environ.setdefault("TMUX_DASH_TOKEN", "test-token")
import paneclass  # noqa: E402

spec = importlib.util.spec_from_file_location("tmux_dash_server_pc", HERE / "server.py")
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)


class IsClaudeCmdTest(unittest.TestCase):
    def test_version_string_and_claude_name_are_claude_a_shell_is_not(self):
        self.assertTrue(paneclass.is_claude_cmd("2.1.316"))
        self.assertTrue(paneclass.is_claude_cmd("Claude"))
        self.assertFalse(paneclass.is_claude_cmd("zsh"))


class ClassifyTest(unittest.TestCase):
    def test_shell_idle(self):
        self.assertEqual(paneclass.classify("zsh", [], False), ("shell", "idle"))

    def test_working(self):
        self.assertEqual(paneclass.classify("2.1.0", ["✻ Thinking… (esc to interrupt)"], False), ("claude", "working"))

    def test_waiting(self):
        self.assertEqual(paneclass.classify("2.1.0", ["Do you want to proceed?", "❯ 1. Yes"], False), ("claude", "waiting"))

    def test_ready(self):
        self.assertEqual(paneclass.classify("2.1.0", ["> "], True), ("claude", "ready"))

    def test_program(self):
        self.assertEqual(paneclass.classify("vim", [], False), ("program", "running"))

    def test_server_uses_shared(self):
        self.assertIs(server.classify, paneclass.classify)


class PaneStatusTest(unittest.TestCase):
    """pane_status reads agent-status files under TC_STATE: each test runs in its own temp state dir, so a live lead's
    status file for the same pane id cannot change the verdict. setUpClass stands in for that live state dir: it points
    TC_STATE at a dir with a fresh `ready` status for pane %3, which only the per-test setUp hides."""
    @classmethod
    def setUpClass(cls):
        cls._outer = os.environ.get("TC_STATE")
        cls._live = tempfile.TemporaryDirectory()
        d = Path(cls._live.name) / "agent-status"
        d.mkdir()
        (d / "live-lead.json").write_text(json.dumps({"pane": "%3", "state": "ready", "updatedAt": time.time()}))
        os.environ["TC_STATE"] = cls._live.name

    @classmethod
    def tearDownClass(cls):
        if cls._outer is None:
            os.environ.pop("TC_STATE", None)
        else:
            os.environ["TC_STATE"] = cls._outer
        cls._live.cleanup()

    def setUp(self):
        # mutation: delete this setUp -> the planted `ready` status wins and test_pane_status fails (ready != working)
        self._old = os.environ.get("TC_STATE")
        self._tmp = tempfile.TemporaryDirectory()
        os.environ["TC_STATE"] = self._tmp.name

    def tearDown(self):
        if self._old is None:
            os.environ.pop("TC_STATE", None)
        else:
            os.environ["TC_STATE"] = self._old
        self._tmp.cleanup()

    def test_pane_status(self):
        calls = []

        def tmux(*a, check=False):
            calls.append(a)
            if a[0] == "display":
                return f"2.1.0{paneclass.SEP}0\n"
            return "line\n✻ Working (esc to interrupt)\n\n"

        self.assertEqual(paneclass.pane_status(tmux, "%3"), ("claude", "working"))
        self.assertEqual(calls[0][:3], ("display", "-p", "-t"))
        self.assertEqual(calls[1][0], "capture-pane")


class SpinnerFormatTest(unittest.TestCase):
    """Claude Code 2.1.316 prints no "esc to interrupt"; the live spinner line is `<glyph> <Word>… (<elapsed> · ↓ <n> tokens)`."""
    RULE = "─" * 70
    # layout captured from a live 2.1.316 pane: spinner, blank, rule, empty input, rule, status lines
    def live(self, top):
        return top + ["", self.RULE, "❯ ", self.RULE, "  Sonnet 5.5 · ctx 8%", "  ⏵⏵ auto mode on"]

    def cls(self, rows):
        return paneclass.classify("2.1.316", rows, False)

    def test_new_spinner_lines_are_working(self):
        for line in ("· Spelunking… (6m 56s · ↓ 25.0k tokens)", "· Hyperspacing… (30s · ↓ 2.2k tokens)",
                     "✽ Spelunking… (7m 51s · ↓ 29.0k tokens)", "✻ Effecting… (19s · ↓ 715 tokens · thought for 1s)"):
            with self.subTest(line=line):
                self.assertEqual(self.cls(self.live(["some output", line])), ("claude", "working"))

    def test_finished_line_stays_ready(self):
        self.assertEqual(self.cls(self.live(["some output", "✻ Baked for 30s · done 3:26 AM"])), ("claude", "ready"))

    def test_prose_quoting_a_spinner_is_not_working(self):
        rows = self.live(["the spinner reads · Spelunking… (6m 56s · ↓ 25.0k tokens) in 2.1.316"])
        self.assertEqual(self.cls(rows), ("claude", "ready"))

    def test_stale_spinner_in_transcript_above_finished_line(self):
        rows = self.live(["· Spelunking… (6m 56s · ↓ 25.0k tokens)", "", "⏺ all done, results below", "✻ Baked for 30s · done 3:26 AM"])
        self.assertEqual(self.cls(rows), ("claude", "ready"))

    def test_task_list_under_the_spinner_is_still_working(self):
        rows = self.live(["· Spelunking… (6m 56s · ↓ 25.0k tokens)", "  ⎿  ◼ Fix the thing", "     ◻ Test the thing"])
        self.assertEqual(self.cls(rows), ("claude", "working"))

    def test_permission_prompt_beats_spinner(self):
        rows = ["· Spelunking… (6m 56s · ↓ 25.0k tokens)", "Do you want to proceed?", "❯ 1. Yes", "  2. No"]
        self.assertEqual(self.cls(rows), ("claude", "waiting"))


class SpinnerLayoutsTest(unittest.TestCase):
    """Layouts under/around the spinner. Tip rows: rows captured with `tmux capture-pane -p` from a live pane (%47,
    2.1.316, 18m spinner). Lead footer: the footer rows of live lead %18 (idle at capture time) under a spinner line
    added by hand. The first-frame and one-line tip rows are built from the review's quoted rows (not on screen)."""
    RULE = "─" * 62 + " @scribe ─"
    INPUT = ["❯ ", "─" * 72, "  Sonnet 5.5 · ctx 22% · 5h 36%", "  ⏵⏵ auto mode on (shift+tab to cycle)"]

    def cls(self, rows):
        return paneclass.classify("2.1.316", rows, False)

    def test_wrapped_tip_row_under_spinner(self):   # live %47
        rows = ["     (ctrl+b ctrl+b (twice) to run in background)", "✶ Skedaddling… (18m 41s · ↓ 19.4k tokens)",
                "  ⎿  Tip: Just want the answer? Run /focus now to hide the steps along", "     the way", self.RULE] + self.INPUT
        self.assertEqual(self.cls(rows), ("claude", "working"))

    def test_one_line_tip_row_under_spinner(self):   # review's quoted row
        rows = ["x", "· Lollygagging… (17s · ↓ 661 tokens)", "  tmux focus-events off · add 'set -g focus-events on' to ~/.tmux.con…",
                self.RULE] + self.INPUT
        self.assertEqual(self.cls(rows), ("claude", "working"))

    def test_lead_footer_with_four_teammates(self):   # footer rows of live %18
        footer = ["  ⏺ main"] + [f"  ◯ mate{n}  doing things   {n}m 1s" for n in range(4)]
        rows = ["⏺ text", "✻ Orchestrating… (4m 1s · ↓ 5.0k tokens)", "", "─" * 72] + self.INPUT[:1] + \
               ["─" * 72, "  Opus 5.5 · ctx 20% · 5h 36%", "  ⏵⏵ auto mode on · 1 shell", ""] + footer
        self.assertNotIn(rows[1], rows[-12:])   # the spinner is outside the 12-row tail
        self.assertEqual(self.cls(rows), ("claude", "working"))

    def test_first_frame_without_parenthesis(self):
        self.assertEqual(self.cls(["x", "✢ Thinking…", "", self.RULE] + self.INPUT), ("claude", "working"))

    def test_first_frame_shaped_line_in_transcript_is_not_working(self):
        rows = ["✢ Thinking…", "⏺ done", "", self.RULE] + self.INPUT
        self.assertEqual(self.cls(rows), ("claude", "ready"))
        rows = ["✢ Thinking…", "  some indented output", self.RULE] + self.INPUT
        self.assertEqual(self.cls(rows), ("claude", "ready"))

    def test_real_turn_start_with_tip_row_is_working(self):
        # real Claude Code 2.1.322 capture: `✽ Actioning…` then `  ⎿  Tip: …` then a right-aligned `Ctrl+Y …` row
        fx = HERE / "tests" / "fixtures" / "paneclass" / "working.txt"
        rows = fx.read_text().splitlines()
        while rows and not rows[-1].strip():
            rows.pop()
        self.assertEqual(paneclass.classify("2.1.322", rows, False), ("claude", "working"))

    def fixture_rows(self, name):
        fx = HERE / "tests" / "fixtures" / "paneclass" / name
        rows = fx.read_text().splitlines()
        while rows and not rows[-1].strip():
            rows.pop()
        return rows

    def test_real_task_label_first_frame_is_working(self):   # real 2.1.325 lead, multi-word task subject, task list, busy row
        self.assertEqual(paneclass.classify("2.1.325", self.fixture_rows("turn-start-task-label.txt"), False), ("claude", "working"))

    def test_real_task_label_with_elapsed_is_working(self):
        self.assertEqual(paneclass.classify("2.1.325", self.fixture_rows("turn-start-task-label-elapsed.txt"), False), ("claude", "working"))

    def test_real_wrapped_posttooluse_hook_spinner_is_working(self):   # real 2.1.325 capture, 111 columns, bracket wraps
        self.assertEqual(paneclass.classify("2.1.325", self.fixture_rows("turn-wrapped-posttooluse.txt"), False), ("claude", "working"))

    def test_real_wrapped_stop_hooks_spinner_is_working(self):
        self.assertEqual(paneclass.classify("2.1.325", self.fixture_rows("turn-wrapped-stop-hooks.txt"), False), ("claude", "working"))

    def test_joined_hook_suffix_spinners_are_working(self):   # the same frames as one row (tmux capture -J)
        for row in ("✢ Plan & run: x.md… (running PostToolUse hook · 4s · ↓ 9 tokens)",
                    "· Plan & run: x.md… (running Stop hooks… 0/4 · 2s · ↓ 28 tokens)"):
            with self.subTest(row=row):
                self.assertEqual(self.cls([row, "", self.RULE] + self.INPUT), ("claude", "working"))

    def test_wrapped_spinner_joins_at_any_break_point(self):
        for head, tail in (("✢ X… (running hook · 4s ·", "↓ 9 tokens)"),
                           ("✶ Plan & run: docs/superpowers/specs/", "x-design.md… (3s · ↓ 1 tokens)")):
            with self.subTest(head=head):
                self.assertEqual(self.cls([head, tail, "", self.RULE] + self.INPUT), ("claude", "working"))

    def test_first_frame_split_across_rows_is_working(self):
        rows = ["✶ Plan & run: docs/superpowers/", "x.md…", "  ⎿  ◼ Plan & run: x.md", "", self.RULE] + self.INPUT
        self.assertEqual(self.cls(rows), ("claude", "working"))

    def test_wrapped_head_with_glyph_tail_is_ready(self):
        rows = ["✢ X… (running hook ·", "⏺ 4s later)", "", self.RULE] + self.INPUT
        self.assertEqual(self.cls(rows), ("claude", "ready"))

    def test_wrapped_pair_then_column0_output_is_ready(self):
        rows = ["✢ Plan & run: x.md… (running PostToolUse hook ·", "⏺ done", "", self.RULE] + self.INPUT
        self.assertEqual(self.cls(rows), ("claude", "ready"))

    def test_wrapped_looking_pair_without_glyph_is_ready(self):
        rows = ["⏺ answer (see below ·", "4s · ↓ 9 tokens)", "", self.RULE] + self.INPUT
        self.assertEqual(self.cls(rows), ("claude", "ready"))

    def test_real_idle_lead_with_teammates_is_ready(self):
        self.assertEqual(paneclass.classify("2.1.325", self.fixture_rows("idle-with-teammates.txt"), False), ("claude", "ready"))

    def test_assistant_line_ending_in_ellipsis_is_not_a_spinner(self):
        rows = ["⏺ Let me check…", "", self.RULE] + self.INPUT
        self.assertEqual(self.cls(rows), ("claude", "ready"))

    def test_task_label_with_task_rows_is_working(self):
        rows = ["✶ Plan & run: x.md…", "  ⎿  ◼ Plan & run: x.md", "     ◻ Task 2", "", self.RULE] + self.INPUT
        self.assertEqual(self.cls(rows), ("claude", "working"))

    def test_task_label_then_column0_output_is_ready(self):
        rows = ["✶ Plan & run: x.md…", "  ⎿  ◼ Plan & run: x.md", "     ◻ Task 2", "⏺ done", self.RULE] + self.INPUT
        self.assertEqual(self.cls(rows), ("claude", "ready"))

    def test_indented_glyph_prose_is_not_a_spinner(self):
        for rows in (["⏺ answer", "  * Next steps…", "", self.RULE], ["  · see the docs…", "", self.RULE]):
            with self.subTest(rows=rows):
                self.assertEqual(self.cls(rows + self.INPUT), ("claude", "ready"))

    def test_star_glyph_spinner_at_column_0(self):
        for row in ("* Thinking… (2s · ↓ 1 tokens)", "* Thinking…"):
            with self.subTest(row=row):
                self.assertEqual(self.cls(["x", row, "", self.RULE] + self.INPUT), ("claude", "working"))

    def test_team_row_before_a_task_row_keeps_the_first_frame_live(self):
        # the team row is skipped wherever it sits, and the task-list rule does not need continuity across it
        rows = ["✶ Plan & run: x.md…", "  ⎿  ◼ Plan & run: x.md", "busy 1 · ready 1   [-]", "     ◻ Task 2", self.RULE] + self.INPUT
        self.assertEqual(self.cls(rows), ("claude", "working"))

    def test_teammate_row_between_elapsed_spinner_and_rule_is_skipped(self):
        rows = ["✻ Thinking… (3s · ↓ 1 tokens)", "busy 1 · ready 1   [-]", self.RULE] + self.INPUT
        self.assertEqual(self.cls(rows), ("claude", "working"))

    def test_tip_then_column0_output_is_ready(self):
        rows = ["✢ Thinking…", "  ⎿  Tip: x", "⏺ done", self.RULE] + self.INPUT
        self.assertEqual(self.cls(rows), ("claude", "ready"))

    def test_open_prompt_below_spinner_is_waiting(self):
        rows = ["· Spelunking… (6m 56s · ↓ 25.0k tokens)", "  tip row", "Do you want to proceed?", "❯ 1. Yes", "  2. No"]
        self.assertEqual(self.cls(rows), ("claude", "waiting"))


class InputBoxTest(unittest.TestCase):
    """A dialog replaces the input box, so prompt words on a pane that shows one are prose or a tool's text."""
    FX = HERE / "tests" / "fixtures" / "paneclass"

    def rows(self, path):
        return server._rows(path.read_text(encoding="utf-8"))

    def test_finished_turn_that_quotes_a_prompt_is_not_waiting(self):
        # real captures: a lead whose answer ends `Do you want to …?`, a finished turn with an empty prompt
        for name in ("idle-asks-in-text.txt", "idle-quotes-a-prompt.txt"):
            rows = self.rows(self.FX / name)
            for mod, want in ((None, "ready"), ("ready", "ready"), ("working", "working")):
                with self.subTest(fixture=name, mod=mod):
                    self.assertEqual(paneclass.classify("claude", rows, False, mod), ("claude", want))

    def test_every_dialog_fixture_stays_waiting_under_a_ready_or_busy_record(self):
        fx = HERE.parent / "tools" / "tests" / "fixtures"
        dialogs = [p for p in sorted((fx / "dialogs").glob("*.txt")) if p.name != "team-waiting.txt"] + sorted(
            p for p in (fx / "approve").glob("*.txt") if p.name not in ("no-prompt.txt", "after-yes.txt", "after-no-arrows.txt"))
        self.assertGreaterEqual(len(dialogs), 16)
        for p in dialogs:
            for mod in ("ready", "working"):
                with self.subTest(fixture=p.name, mod=mod):
                    self.assertEqual(paneclass.classify("claude", self.rows(p), False, mod), ("claude", "waiting"))

    def test_quoted_input_box_above_an_open_dialog_stays_waiting(self):
        # a command preview may draw a rule and a `❯` row; the dialog's own cursor row is lower
        rows = ["─" * 40, "❯ quoted", "─" * 40, " Do you want to proceed?", " ❯ 1. Yes", "   2. No", " Esc to cancel"]
        self.assertEqual(paneclass.classify("claude", rows, False, "ready"), ("claude", "waiting"))

    # One composed pane per condition that stops input_box_open from hiding a dialog: rows cut from or added to a real
    # dialog capture (tools/tests/fixtures/dialogs), so that only that condition keeps the pane from reading as a box.
    # None of these layouts was captured.
    def capture(self, name):
        return self.rows(HERE.parent / "tools" / "tests" / "fixtures" / "dialogs" / name)

    def assert_still_waiting(self, rows):
        self.assertFalse(paneclass.input_box_open(rows))
        self.assertEqual(paneclass.classify("claude", rows, False, "ready"), ("claude", "waiting"))

    def test_composed_numbered_cursor_row_between_two_rules_is_no_input_box(self):
        cap = self.capture("question-single.txt")
        # the question and tab rows cut out: the `❯ 1.` cursor row sits right under the top rule
        self.assert_still_waiting([cap[7]] + cap[12:])

    def test_composed_cursor_row_without_a_rule_above_is_no_input_box(self):
        # the trust dialog with a named session's rule (as in question-named-session.txt) added under its footer
        self.assert_still_waiting(self.capture("trust.txt") + ["─" * 40 + " fruit-choice-question ─"])

    def test_composed_column_0_row_under_the_cursor_row_is_no_input_box(self):
        cap = self.capture("question-single.txt")
        # the echoed prompt moved under a rule, the dialog's cursor option cut out: `Which fruit?` at column 0 lies
        # between that row and the next rule
        self.assert_still_waiting([cap[7], cap[6]] + cap[8:12] + cap[14:])

    def test_composed_cursor_row_with_no_rule_below_is_no_input_box(self):
        cap = self.capture("resume.txt")
        # the search box cut out: the picker's cursor row sits right under its top rule, and no rule follows
        self.assert_still_waiting([cap[1]] + cap[8:])


class DialogFixturesTest(unittest.TestCase):
    """Every real captured dialog screen classifies as waiting (TC_PROMPT_RE), so discord_dialogs.scan sees its pane.
    Rows are read the way the board reads a pane: server._rows (right-stripped, trailing empty rows dropped)."""
    FX = HERE.parent / "tools" / "tests" / "fixtures"

    def status(self, path):
        return paneclass.classify("claude", server._rows(path.read_text(encoding="utf-8")), False)

    def test_dialog_fixtures_are_waiting_and_idle_ones_stay_ready(self):
        waiting = [p for p in sorted((self.FX / "dialogs").glob("*.txt")) if p.name != "team-waiting.txt"] + [   # team-waiting is waiting-on-lead: WaitingOnLeadTest
            self.FX / "approve" / n for n in ("bash-git.txt", "write.txt", "bash-teammate-divider.txt", "lead-tasklist-more-lines.txt")]
        ready = [self.FX / "approve" / n for n in ("no-prompt.txt", "after-yes.txt")]
        self.assertGreaterEqual(len(waiting), 12)   # at least 8 dialogs + 4 permission prompts: a fixture that is gone must not pass quietly; new captures may join
        for p in waiting:
            with self.subTest(fixture=p.name):
                self.assertEqual(self.status(p), ("claude", "waiting"))
        for p in ready:   # mutation: add `❯` alone to TC_PROMPT_RE -> both fail
            with self.subTest(fixture=p.name):
                self.assertEqual(self.status(p), ("claude", "ready"))
        print(f"dialog fixtures checked: {len(waiting)} waiting, {len(ready)} ready, {len(waiting) + len(ready)} in all", file=sys.stderr)

    def test_phrase_split_across_two_adjacent_rows_is_waiting(self):
        # mutation: classify searches only "\n".join(tail) (drop _wrap_joined) -> resume-70.txt, `Enter to` / `resume`, is ready
        rows = server._rows((self.FX / "dialogs" / "resume-70.txt").read_text(encoding="utf-8"))
        self.assertTrue(any(r.rstrip().endswith("Enter to") for r in rows))
        self.assertEqual(paneclass.classify("claude", rows, False), ("claude", "waiting"))

    def test_split_phrase_across_unrelated_rows_stays_ready(self):
        # mutation: _wrap_joined joins a run of rows (3+, skipping the row between) instead of adjacent pairs -> waiting
        for between in ([""], ["⏺ unrelated output"], ["─" * 40]):
            rows = ["⏺ the footer said: Enter to"] + between + ["resume was quoted in the notes", "", "❯ "]
            with self.subTest(between=between):
                self.assertEqual(paneclass.classify("claude", rows, False), ("claude", "ready"))

    def tall(self, n=14):
        """EXTENDED fixture (hand-made rows): the real lead-tasklist-more-lines.txt with n more `◻` task rows appended in the
        capture's own row format, so the prompt's footer is more than 12 rows above the bottom."""
        rows = server._rows((self.FX / "approve" / "lead-tasklist-more-lines.txt").read_text(encoding="utf-8"))
        self.assertEqual(rows[-1].strip(), "◻ Delta")
        return rows + [f"  ◻ Task {i}" for i in range(n)]

    def test_prompt_above_a_long_task_list_is_waiting(self):
        # mutation: classify takes rows[-12:] without _above_tasklist -> ready (and "working" stays unaffected)
        rows = self.tall()
        self.assertFalse(paneclass.WAITING_RE.search("\n".join(rows[-12:])))   # the plain 12-row tail holds only task rows
        self.assertEqual(paneclass.classify("claude", rows, False), ("claude", "waiting"))
        self.assertEqual(paneclass.classify("claude", rows, False, mod="ready"), ("claude", "waiting"))
        self.assertEqual(paneclass.classify("claude", rows + ["     … +13 pending"], False), ("claude", "waiting"))

    def test_idle_pane_with_a_long_task_list_stays_ready(self):
        # mutation: read rows[-30:] instead of skipping the list -> the quoted prompt 20 rows up makes it waiting
        quoted = ["⏺ The pane showed:", " Do you want to proceed?", " ❯ 1. Yes", " Esc to cancel · Tab to amend"] + [f"⏺ later output {i}" for i in range(14)]
        rows = quoted + ["", "  3/14 tasks done · 1 in progress"] + [f"  ◻ Task {i}" for i in range(11)]
        self.assertEqual(paneclass.classify("claude", rows, False), ("claude", "ready"))

    def test_teammate_divider_under_the_task_list_is_stripped_first(self):
        # the last row of a pane with teammates is a status divider (real shape: approve/bash-teammate-divider.txt, `──…── @gate-tap ─`)
        # mutation: drop the divider strip in _above_tasklist -> the list is not the last rows, the pane reads ready
        rows = self.tall() + ["─" * 99 + " @gate-tap ─"]
        self.assertEqual(paneclass.classify("claude", rows, False), ("claude", "waiting"))
        rows = self.tall() + ["──── orchestrator @x ─"]   # fewer than 10 rule characters: not a divider for dialog.zsh either
        self.assertEqual(paneclass.classify("claude", rows, False), ("claude", "ready"))

    QUOTED = [" Do you want to proceed?", " Esc to cancel · Tab to amend", "", "  0/14 tasks done · 1 in progress"]

    def test_cursor_row_inside_the_list_means_it_is_not_a_task_list(self):
        # mutation: drop the cursor check in _above_tasklist -> the rows are skipped and the prompt quoted above makes it waiting
        rows = self.QUOTED + [f"  ◻ Task {i}" for i in range(6)] + ["  ❯ Task 6"] + [f"  ◻ Task {i}" for i in range(7, 14)]
        self.assertEqual(paneclass.classify("claude", rows, False), ("claude", "ready"))

    def test_divider_inside_the_list_means_it_is_not_a_task_list(self):
        # mutation: drop the divider check in _above_tasklist -> the rows are skipped and the prompt quoted above makes it waiting
        rows = self.QUOTED + [f"  ◻ Task {i}" for i in range(6)] + ["  " + "─" * 40] + [f"  ◻ Task {i}" for i in range(7, 14)]
        self.assertEqual(paneclass.classify("claude", rows, False), ("claude", "ready"))

    def test_task_list_above_an_input_box_is_not_skipped(self):
        # mutation: drop the "only indented rows follow" check in _above_tasklist -> the prompt quoted above the list makes it waiting
        rows = ([" Do you want to proceed?", " ❯ 1. Yes", " Esc to cancel · Tab to amend", "", "  0/9 tasks done · 1 in progress"]
                + [f"  ◻ Task {i}" for i in range(9)] + ["─" * 78, "❯ ", "─" * 78, "  Opus 5.5 · ctx 4% · 5h 16%", "  ⏸ manual mode on"])
        self.assertEqual(paneclass.classify("claude", rows, False), ("claude", "ready"))


class LeadCaptureTest(unittest.TestCase):
    """Real captures of a lead pane with a task list under the input box (fixtures/lead_capture/README.md)."""
    FIX = Path(__file__).resolve().parent / "fixtures" / "lead_capture"

    def rows(self, name):
        rows = [l.rstrip() for l in (self.FIX / name).read_text().splitlines()]
        while rows and not rows[-1]:
            rows.pop()
        return rows

    def test_idle_lead_with_task_list_is_ready(self):
        # mutation: _above_tasklist stops setting the task list aside and WORKING_RE/spinner_live matches a task row -> working
        self.assertEqual(paneclass.classify("2.1.329", self.rows("idle-lead-tasklist.txt"), False), ("claude", "ready"))

    def test_working_lead_with_task_list_is_working(self):
        # mutation: make the esc-to-interrupt footer not count as working -> ready
        self.assertEqual(paneclass.classify("2.1.329", self.rows("working-lead.txt"), False), ("claude", "working"))

    def test_fresh_ready_record_on_idle_screen_is_ready(self):
        # mutation: classify prefers the screen over mod for an idle lead and reads a row as working
        self.assertEqual(paneclass.classify("2.1.329", self.rows("idle-lead-tasklist.txt"), False, "ready"), ("claude", "ready"))


class WaitingOnLeadTest(unittest.TestCase):
    FX = HERE.parent / "tools" / "tests" / "fixtures" / "dialogs" / "team-waiting.txt"   # real capture, Task 1

    def test_team_waiting_fixture_is_waiting_on_lead(self):
        rows = server._rows(self.FX.read_text(encoding="utf-8"))
        self.assertEqual(paneclass.classify("claude", rows, False), ("claude", "waiting-on-lead"))

    def test_a_fresh_needs_you_mod_state_does_not_hide_it(self):
        rows = server._rows(self.FX.read_text(encoding="utf-8"))
        self.assertEqual(paneclass.classify("claude", rows, False, "waiting"), ("claude", "waiting-on-lead"))

    def test_prose_quoting_the_box_title_far_above_is_not_waiting_on_lead(self):
        rows = ["Waiting for team lead approval", "was the title"] + ["x"] * 20 + ["> "]
        self.assertEqual(paneclass.classify("claude", rows, False), ("claude", "ready"))

    def test_waiting_label_names_the_lead_window(self):
        def p(i, status):
            return {"id": i, "kind": "claude", "status": status}
        s = {"name": "proj", "windows": [
            {"index": 0, "name": "claude", "teammate": False, "panes": [p("%1", "ready")]},
            {"index": 3, "name": "mate", "teammate": True, "panes": [p("%2", "waiting-on-lead"), p("%3", "working")]}]}
        server.label_waiting_on_lead([s])
        self.assertEqual(s["windows"][1]["panes"][0]["waiting_on"], "claude")
        self.assertNotIn("waiting_on", s["windows"][1]["panes"][1])


class InputTextTest(unittest.TestCase):
    RULE = "─" * 78
    # rows captured read-only from a live Claude Code 2.1.301 lead pane (empty input, agent list below)
    LIVE = [
        "⏺ review's idle notice repeats what it already reported. fixer is working on those fixes now,",
        "  and I'll report when it's done.",
        "",
        "─" * 78 + " orchestrator ─",
        "❯ ",
        "─" * 93,
        "  ⏵⏵ auto mode on (shift+tab to cycle) · ← for agents · ↓ to manage",
        "",
        "  ⏺ main",
        "  ◯ review  Final whole-plan code review                                            27m 42s",
        "  ◯ fixer   Fix final review findings                                               20m 31s",
    ]

    def live(self, text="", extra_agents=0):
        rows = list(self.LIVE)
        rows[4] = "❯ " + text
        rows += [f"  ◯ agent{n}  doing things   1m" for n in range(extra_agents)]
        return rows

    def test_live_layout(self):
        import paneclass
        self.assertFalse(paneclass.input_has_text(self.live()))
        self.assertTrue(paneclass.input_has_text(self.live("half typed message")))
        self.assertFalse(paneclass.input_has_text(self.live('Try "fix the bug"')))

    def esc_rows(self, line):
        return ["\x1b[2m" + "─" * 60 + "\x1b[0m", line, "─" * 60, "  ⏵⏵ auto mode on"]

    def test_dim_suggestion_is_not_input(self):
        import paneclass
        live = "\x1b[39m❯ \x1b[2mwhich project is the scout in?\x1b[0m"
        self.assertFalse(paneclass.input_has_text(self.esc_rows(live)))

    def test_same_text_not_dim_is_input(self):
        import paneclass
        self.assertTrue(paneclass.input_has_text(self.esc_rows("\x1b[39m❯ which project is the scout in?\x1b[0m")))
        self.assertTrue(paneclass.input_has_text(self.esc_rows("\x1b[2m\x1b[22m❯ \x1b[22mtyped\x1b[0m")))

    def test_typed_text_with_dim_tail_is_input(self):
        import paneclass
        self.assertTrue(paneclass.input_has_text(self.esc_rows("❯ half typed\x1b[2m and a suggestion\x1b[0m")))

    def test_extended_colour_params_are_not_dim(self):
        import paneclass
        for line in ("\x1b[38;2;200;100;50m❯ typed text\x1b[0m",
                     "\x1b[38;5;2m❯ typed text\x1b[0m",
                     "\x1b[48;2;1;2;3m❯ typed\x1b[0m",
                     "\x1b[38:2::1:2:3m❯ typed\x1b[0m",
                     "\x1b[38:5:2m❯ typed\x1b[0m"):
            self.assertTrue(paneclass.input_has_text(self.esc_rows(line)), line)

    def test_extended_colour_then_real_dim_is_not_input(self):
        import paneclass
        self.assertFalse(paneclass.input_has_text(self.esc_rows("❯ \x1b[38;5;245;2mwhich project\x1b[0m")))

    def test_zero_padded_reset_clears_dim(self):
        import paneclass
        self.assertTrue(paneclass.input_has_text(self.esc_rows("❯ \x1b[2mab\x1b[00mcd")))

    def test_escaped_empty_and_try_placeholder(self):
        import paneclass
        self.assertFalse(paneclass.input_has_text(self.esc_rows("\x1b[39m❯ \x1b[0m")))
        self.assertFalse(paneclass.input_has_text(self.esc_rows('❯ \x1b[2mTry "fix the bug"\x1b[0m')))

    def test_many_agents_below_the_input(self):
        import paneclass
        self.assertTrue(paneclass.input_has_text(self.live("half typed", extra_agents=12)))

    def test_permission_menu_is_not_input(self):
        import paneclass
        rows = ["─" * 60, "❯ 1. Yes", "  2. No", "─" * 60]
        self.assertFalse(paneclass.input_has_text(rows))

    def test_box_layout_still_works(self):
        import paneclass
        box = lambda t: ["out", "╭────╮", f"│ > {t:<20}│", "╰────╯", "  ? for shortcuts"]
        self.assertTrue(paneclass.input_has_text(box("half typed")))
        self.assertFalse(paneclass.input_has_text(box("")))
        self.assertFalse(paneclass.input_has_text(["no prompt here"]))


class ModStatesTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.old = os.environ.get("TC_STATE")
        os.environ["TC_STATE"] = self.tmp.name
        self.addCleanup(lambda: os.environ.pop("TC_STATE") if self.old is None else os.environ.__setitem__("TC_STATE", self.old))
        self.dir = Path(self.tmp.name) / "agent-status"
        self.dir.mkdir()
        self.now = 1_800_000_000.0

    def put(self, name, **rec):
        (self.dir / name).write_text(rec.pop("raw") if "raw" in rec else json.dumps(rec))

    def test_fresh_file_maps_state_for_its_pane(self):
        self.put("s1.json", session_id="s1", pane="%1", state="busy", since=self.now - 5, updatedAt=self.now - 10)
        self.put("s2.json", session_id="s2", pane="%2", state="needs-you", since=self.now, updatedAt=self.now)
        self.put("s3.json", session_id="s3", pane="%3", state="ready", since=self.now, updatedAt=self.now)
        self.assertEqual(paneclass.mod_states(now=self.now), {"%1": "working", "%2": "waiting", "%3": "ready"})

    def test_stale_file_is_ignored(self):  # mutation: drop the 45 s check -> this fails
        self.put("s1.json", session_id="s1", pane="%1", state="busy", since=self.now, updatedAt=self.now - 45)
        self.assertEqual(paneclass.mod_states(now=self.now), {})

    def test_partial_unknown_and_paneless_files_are_ignored(self):  # mutation: drop the except / state check -> fails
        self.put("bad.json", raw='{"session_id": "s1", "pane": "%1", "sta')
        self.put("odd.json", session_id="s2", pane="%2", state="thinking", since=self.now, updatedAt=self.now)
        self.put("nopane.json", session_id="s3", pane=None, state="busy", since=self.now, updatedAt=self.now)
        self.put("s4.json.tmp", session_id="s4", pane="%4", state="busy", since=self.now, updatedAt=self.now)
        self.assertEqual(paneclass.mod_states(now=self.now), {})

    def test_newest_file_wins_for_one_pane(self):  # mutation: keep the first file seen -> fails for one listing order
        self.put("old.json", session_id="old", pane="%1", state="busy", since=self.now, updatedAt=self.now - 20)
        self.put("new.json", session_id="new", pane="%1", state="ready", since=self.now, updatedAt=self.now - 1)
        self.assertEqual(paneclass.mod_states(now=self.now), {"%1": "ready"})

    def test_missing_dir_is_empty(self):
        self.dir.rmdir()
        self.assertEqual(paneclass.mod_states(now=self.now), {})

    def test_records_are_the_parsed_files_of_fresh_panes(self):
        self.put("s1.json", session_id="s1", pane="%1", state="busy", since=self.now - 5, updatedAt=self.now - 10, failStreak=2)
        r = paneclass.mod_records(now=self.now)
        self.assertEqual(list(r), ["%1"])
        self.assertEqual((r["%1"]["failStreak"], r["%1"]["state"]), (2, "busy"))

    def test_records_skip_a_stale_file(self):  # mutation: skip the freshness check in mod_records -> fails
        self.put("s1.json", session_id="s1", pane="%1", state="busy", since=self.now, updatedAt=self.now - 45)
        self.assertEqual(paneclass.mod_records(now=self.now), {})

    def test_records_newest_file_wins_for_one_pane(self):
        self.put("old.json", session_id="old", pane="%1", state="busy", since=self.now, updatedAt=self.now - 20)
        self.put("new.json", session_id="new", pane="%1", state="ready", since=self.now, updatedAt=self.now - 1)
        self.assertEqual(paneclass.mod_records(now=self.now)["%1"]["session_id"], "new")

    def test_the_fixtures_read_as_records(self):
        fx = Path(__file__).resolve().parent / "fixtures" / "agent-status"
        for f in sorted(fx.glob("*.json")):
            with tempfile.TemporaryDirectory() as d:
                (Path(d) / f.name).write_bytes(f.read_bytes())
                want = json.loads(f.read_text())
                self.assertEqual(paneclass.mod_records(now=want["updatedAt"], d=d), {"%82": want}, f.name)

    def test_classify_prefers_mod_state_for_claude_only(self):  # mutation: ignore mod -> first assert fails
        self.assertEqual(paneclass.classify("2.1.318", ["> "], False, "working"), ("claude", "working"))
        self.assertEqual(paneclass.classify("2.1.318", ["> "], False, None), ("claude", "ready"))
        self.assertEqual(paneclass.classify("zsh", [], False, "working"), ("shell", "idle"))

    # Rows are the pane capture pasted verbatim in tools/tests/e2e-agent-status.md (Session B permission dialog, a real
    # Claude Code 2.1.318 dialog). A dialog the mod cannot see (subagent, sandbox network prompt) shows the same rows
    # while the status file still says busy.
    REAL_DIALOG = [
        " Bash command",
        " Tip: auto mode handles these prompts for you — choose \"switch to auto mode\" below",
        " Create the probe-x file with touch and print its exit code",
        " │ touch /var/folders/2p/brsv4hcx1wx5rv2_086ljvww0000gq/T/tmp.y1verZrdJg/probe-x; echo \"rc=$?\"",
        " This command requires approval",
        " Do you want to proceed?",
        " ❯ 1. Yes",
        "   2. Yes, and don't ask again for touch /var/folders/.../probe-x and \"echo \\\"rc=$?\\\"\" commands in",
        "      /Users/francisco.ruiz/agent-board/.claude/worktrees/mod-agent-status",
        "   3. Yes, and switch to auto mode · auto mode handles these prompts for you",
        "   4. No",
        " Esc to cancel · Tab to amend",
    ]

    def test_classify_pane_dialog_beats_a_busy_or_ready_mod_state(self):  # mutation: `if mod: return mod` -> fails
        for mod in ("working", "ready"):
            self.assertEqual(paneclass.classify("2.1.318", self.REAL_DIALOG, False, mod), ("claude", "waiting"), mod)
        self.assertEqual(paneclass.classify("2.1.318", self.REAL_DIALOG, False, "waiting"), ("claude", "waiting"))

    def test_pane_status_reads_the_pane_file(self):  # mutation: pane_status not passing mod -> fails
        self.put("s1.json", session_id="s1", pane="%7", state="needs-you", since=time.time(), updatedAt=time.time())

        def tmux(*args, check=False):
            return "2.1.318~|~0" if args[0] == "display" else "> \n"

        self.assertEqual(paneclass.pane_status(tmux, "%7"), ("claude", "waiting"))


RULE = "─" * 40
STALL_ROW = "✽ Nesting… (16h 21m · ↓ 21.0k tokens · thinking)"   # rev-t9's row, 2026-11-26 (stall watch spec)
TEAM_BAND = HERE.parent / "claude" / "plugin" / "mods" / "team-band.js"
# prints, as JSON, the lines the mod's own bandLine returns: a waiting name may be any window name, not only a `✦` one
BAND_ROWS_JS = """
import { pathToFileURL } from 'node:url'
const { bandLine } = await import(pathToFileURL(process.argv[1]))
const names = ['✦ n0', 'tests·impl', 'shell'], rows = []
for (const need of [0, 1, 3]) for (const busy of [0, 1, 2]) for (const ready of [0, 1, 2]) for (const unknown of [0, 1, 2]) {
  const panes = new Map([['%0', 'claude']]), files = []
  const add = (name, state) => {
    const pane = '%' + panes.size
    panes.set(pane, name)
    if (state) files.push({ pane, state, updatedAt: 100 })
  }
  for (let i = 0; i < need; i++) add(names[i], 'needs-you')
  for (let i = 0; i < busy; i++) add('✦ b' + i, 'busy')
  for (let i = 0; i < ready; i++) add('✦ r' + i, 'ready')
  for (let i = 0; i < unknown; i++) add('✦ u' + i, null)
  const line = bandLine(panes, files, '%0', 100)
  if (line) rows.push(line)
}
console.log(JSON.stringify(rows))
"""


class SpinnerSampleTest(unittest.TestCase):
    """paneclass.spinner_sample (stall watch spec D1): (live, tokens) from the lowest spinner row."""

    def test_the_16h_row_reads_21k(self):
        rows = ["⏺ Reading the diff", "", STALL_ROW, "", RULE, "❯ ", RULE]
        # mutation: drop the `.` from TOKENS_RE's number class -> `21.0k` does not match, tokens None, this fails
        self.assertEqual(paneclass.spinner_sample(rows), (True, "21.0k"))

    def test_a_transcript_spinner_has_no_tokens(self):
        rows = [STALL_ROW, "⏺ Done.", "", RULE, "❯ ", RULE]
        # mutation: compute tokens from any SPINNER_RE row without the live check -> (False, "21.0k"), this fails
        self.assertEqual(paneclass.spinner_sample(rows), (False, None))

    def test_a_real_row_with_thought_for(self):
        rows = ["· Scampering… (3m 38s · ↓ 16.7k tokens · thought for 16s)", "", RULE, "❯ ", RULE]   # captured 2026-11-26
        self.assertEqual(paneclass.spinner_sample(rows), (True, "16.7k"))

    def test_a_wrapped_row_and_a_plain_count(self):
        rows = ["✻ Cogitating… (2s · ↓ 512", "tokens)", "", RULE, "❯ ", RULE]
        self.assertEqual(paneclass.spinner_sample(rows), (True, "512"))

    def test_a_first_frame_is_live_with_no_count(self):
        self.assertEqual(paneclass.spinner_sample(["✢ Thinking…", "", RULE, "❯ ", RULE]), (True, None))

    def test_a_team_row_with_one_count_is_skipped(self):   # a real lead pane, 2026-11-28: the capture read (False, None)
        for team in ("ready 2" + " " * 35 + "[-]", "busy 2 [-]", "ready 2", "busy 2", "busy 1 · ready 1" + " " * 20 + "[-]"):
            rows = ["✽ Building stall-watch… (31s · ↓ 3.3k tokens)", "  ⎿  ◼ Plan & run: …", "     … +4 tasks (1 open, 3 done)",
                    team, RULE, "❯ ", RULE]
            with self.subTest(team=team):
                # mutation: require both counts (`busy N · ready N`) -> the one-count rows read as transcript, this fails
                self.assertEqual(paneclass.spinner_sample(rows), (True, "3.3k"))

    def test_other_column0_rows_that_start_like_a_team_row_are_transcript(self):
        for row in ("ready 2 reviewers are waiting", "busy 2 [-] and more", "busy 1 · ready 1 reviews done",
                    "ready 1 · busy 1", "ready", "ready 2[-]", "busy 0", "busy 1 · busy 1", "? 1 · ready 1", "ready 1 · ?",
                    "busy 1 · ", "? 1 left to answer", "busy 1 · ready 1 · ? 1 · done 1", "Needs you:", "Needs your call: yes or no"):
            with self.subTest(row=row):
                # mutation: drop the end anchor from TEAM_ROW_RE -> prose after the count is skipped, this fails
                self.assertEqual(paneclass.spinner_sample([STALL_ROW, row, "", RULE, "❯ ", RULE]), (False, None))

    def test_captured_team_band_rows_are_skipped(self):   # a real lead's band, tools/tests/e2e-team-band.md
        pad = " " * 40 + "[-]"
        for band in ("Needs you: ✦ qrev · ? 1", "busy 1 · ? 1", "busy 1 · ready 1 · ? 1", "busy 1 · ? 2"):
            with self.subTest(band=band):
                self.assertEqual(paneclass.spinner_sample([STALL_ROW, band + pad, "", RULE, "❯ ", RULE]), (True, "21.0k"))

    @unittest.skipUnless(shutil.which("node"), "node not on PATH")
    def test_every_row_the_team_band_mod_can_draw_is_skipped(self):
        r = subprocess.run(["node", "--input-type=module", "-e", BAND_ROWS_JS, str(TEAM_BAND)], capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        bands = json.loads(r.stdout)
        # every mix of 0-2 busy, ready and unknown and of 0, 1 or 3 waiting names, less the empty line: 3*3*3*3 - 1
        self.assertEqual(len(set(bands)), 80)
        for want in ("busy 1 · ready 1 · ? 1", "? 2", "Needs you: ✦ n0", "Needs you: ✦ n0, tests·impl, shell · busy 2 · ready 2 · ? 2"):
            self.assertIn(want, bands)
        for band in bands:
            for row in (band, band + " " * 40 + "[-]"):
                with self.subTest(row=row):
                    # mutation: leave `? N` or the `Needs you:` prefix out of TEAM_ROW_RE -> a working lead reads idle, this fails
                    self.assertEqual(paneclass.spinner_sample([STALL_ROW, row, "", RULE, "❯ ", RULE]), (True, "21.0k"))

    def test_spinner_live_agrees(self):
        for rows in ([STALL_ROW, "", RULE], [STALL_ROW, "⏺ x", RULE], ["✢ Thinking…", "", RULE], ["❯ "]):
            self.assertEqual(paneclass.spinner_live(rows), paneclass.spinner_sample(rows)[0], rows)


class UsageLimitTest(unittest.TestCase):
    """paneclass.usage_limit (stall watch spec D9). Rows as a real teammate pane drew them on 2026-11-28."""
    REAL = ["  Searched for 2 patterns, listed 1 directory, ran 6 shell commands",
            "  ⎿  You've hit your weekly limit · resets Nov 28 at 1pm", "     (America/New_York)",
            "     /upgrade or /usage-credits to finish what you’re working on.", "", RULE, "❯ ", RULE]

    def test_the_real_rows_give_the_reset_time(self):
        # mutation: drop the wrapped `(<zone>)` join -> "Nov 28 at 1pm", this fails
        self.assertEqual(paneclass.usage_limit(self.REAL), "Nov 28 at 1pm (America/New_York)")

    def test_one_row_form_and_the_spec_form(self):
        self.assertEqual(paneclass.usage_limit(["⎿  You've hit your weekly limit · resets 1pm (America/New_York)", RULE]),
                         "1pm (America/New_York)")
        self.assertEqual(paneclass.usage_limit(["You've hit your weekly limit · resets Nov 28 at 1pm"]), "Nov 28 at 1pm")

    def test_assistant_output_after_it_ends_the_limit(self):
        rows = self.REAL[:4] + ["", "› Message from @team-lead", "⏺ Picking up Task 10.", "", RULE, "❯ ", RULE]
        # mutation: drop the `⏺` check -> the hold never ends after the reset; this fails
        self.assertIsNone(paneclass.usage_limit(rows))

    def drawn(self, *rows):
        return paneclass.usage_limit([*rows, "", RULE, "❯ ", RULE])

    def test_the_row_starts_the_real_shapes_use(self):
        line = "You've hit your weekly limit · resets Nov 28 at 1pm (America/New_York)"
        for start in ("", "⎿  ", "  ⎿  ", "  ⎿ \xa0"):
            with self.subTest(start=start):
                self.assertEqual(self.drawn(start + line), "Nov 28 at 1pm (America/New_York)")
        for kind in ("5-hour", "session", "Opus"):
            self.assertEqual(self.drawn(f"  ⎿  You’ve hit your {kind} limit · resets 5:30pm (UTC)"), "5:30pm (UTC)")
        # the zone wrapped to its own row, under each start
        for start in ("", "  ⎿  "):
            with self.subTest(wrapped=start):
                self.assertEqual(self.drawn(start + "You've hit your weekly limit · resets Nov 28 at 1pm", "     (America/New_York)"),
                                 "Nov 28 at 1pm (America/New_York)")

    QUOTE = "You've hit your weekly limit · resets Nov 28 at 1pm (UTC)"

    def test_an_assistant_row_that_quotes_the_line(self):
        # mutation: match the sentence anywhere in a row -> an idle lead that quoted it is held until then, this fails
        self.assertIsNone(self.drawn("⏺ It showed: " + self.QUOTE))
        self.assertIsNone(self.drawn("⏺ " + self.QUOTE))

    def test_an_indented_continuation_row_that_quotes_the_line(self):
        # mutation: allow any leading spaces without the `⎿` -> this fails
        self.assertIsNone(self.drawn("⏺ The teammate pane showed", "  " + self.QUOTE))
        self.assertIsNone(self.drawn("⏺ The teammate pane showed", "  the line " + self.QUOTE))

    def test_a_source_line_a_tool_shows(self):
        self.assertIsNone(self.drawn('  ⎿  +LIMITED = ["  ⎿  You\'ve hit your weekly limit · resets Nov 28 at 1pm",'))
        self.assertIsNone(self.drawn("      678 +            \"  ⎿  " + self.QUOTE + "\","))

    def test_the_spec_sentence_in_a_read_file(self):
        self.assertIsNone(self.drawn("     line (`You've hit your … limit · resets <when>`), the watch sends no nudge"))

    def test_no_limit_line(self):
        self.assertIsNone(paneclass.usage_limit(["⏺ done", "", RULE, "❯ ", RULE]))


class ResetTimeTest(unittest.TestCase):
    """The reset of a limit line as epoch seconds (Task 21 gate: a usage-limit hold ends at the reset). `seen` is when
    the line was first on screen."""
    NY = ZoneInfo("America/New_York")

    def at(self, month, day, hour, minute=0):
        return datetime(2026, month, day, hour, minute, tzinfo=self.NY).timestamp()

    def reset(self, text, seen):
        return paneclass.reset_time(text, seen)

    def test_a_time_of_day_up_to_12_hours_back_has_passed_else_it_is_the_next_one(self):
        self.assertEqual(self.reset("1pm (America/New_York)", self.at(11, 27, 11)), self.at(11, 27, 13))
        self.assertEqual(self.reset("1:30am (America/New_York)", self.at(11, 27, 23)), self.at(11, 28, 1, 30))
        self.assertEqual(self.reset("12am (America/New_York)", self.at(11, 27, 23)), self.at(11, 28, 0))
        # a line first seen after its reset stays in the past, not tomorrow, whatever the kind of limit
        self.assertEqual(self.reset("1pm (America/New_York)", self.at(11, 27, 16)), self.at(11, 27, 13))
        self.assertEqual(self.reset("1pm (America/New_York)", self.at(11, 28, 0, 59)), self.at(11, 27, 13))
        self.assertEqual(self.reset("1pm (America/New_York)", self.at(11, 28, 1)), self.at(11, 27, 13))
        self.assertEqual(self.reset("1pm (America/New_York)", self.at(11, 28, 1, 1)), self.at(11, 28, 13))

    def test_a_dated_time(self):
        self.assertEqual(self.reset("Nov 28 at 1pm (America/New_York)", self.at(11, 24, 9)), self.at(11, 28, 13))
        self.assertEqual(self.reset("Jan 2 at 1pm (America/New_York)", self.at(12, 30, 9)),
                         datetime(2027, 1, 2, 13, tzinfo=self.NY).timestamp())

    def test_what_it_cannot_read(self):
        for text in ("soon", "1pm (Mars/Olympus)", "Foo 3 at 1pm", "25:00", "13pm"):
            with self.subTest(text=text):
                self.assertIsNone(self.reset(text, self.at(11, 27, 11)))


if __name__ == "__main__":
    unittest.main()
