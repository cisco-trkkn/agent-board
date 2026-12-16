"""Run watch fixes of the engine queue fixes spec (docs/superpowers/specs/2026-11-25-engine-queue-fixes-design.md D6, D7):
a node-run claude, caps matched over the run's subtree, the kill notice to the run's own pane, redacted command lines,
and `tmux-ctl run` commands in `<project>-bg` attributed to their agent through the open run record."""
import hashlib
import importlib.util
import json
import os
import signal
import sys
import tempfile
import threading
import unittest
import urllib.request
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "tests"))
os.environ.setdefault("TMUX_DASH_TOKEN", "test-token")
import discord_feed, discover_tests, overview, watch  # noqa: E402
from test_watch_runs import BASH, CLAUDE, T0, Base, project, ps  # noqa: E402

spec = importlib.util.spec_from_file_location("tmux_dash_server_runs", HERE / "server.py")
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)


def two_panes(name="p", bg="", extra=""):
    """Window `✦ fake` with two claude panes: %8 (first, idle) and %9 (the run's pane, claude 500); `bg` is the
    `<name>-bg` listing, `extra` more windows of the project session."""
    def run(*args, check=False):
        if args[3] == f"={name}-bg":
            return bg
        assert args[3] == f"={name}", args
        return "claude\t%1\t400\n✦ fake\t%8\t450\n✦ fake\t%9\t500\n" + extra
    return run


def agents_two(rec):
    rec["agents"] = [rec["agents"][0], {"window": "✦ fake", "pane": "%8", "state": "ready", "state_s": None, "turn_s": None, "tool": None},
                     {"window": "✦ fake", "pane": "%9", "state": "working", "state_s": None, "turn_s": None, "tool": None}]
    return rec


def bg_ps(etime="10:00", cmd="zsh tools/tests/all.zsh", extra=""):
    """A tests window shell (800) of p-bg running `cmd` (810) with one child (811)."""
    return ps(etime="00:10") + "\n".join([
        "  800     1    03:00:00   0:00.10 -zsh",
        f"  810   800       {etime}   0:02.00 {cmd}",
        f"  811   810       {etime}   0:01.00 python3 -m unittest board.tests.test_x",
        "  900     1    03:00:00   0:00.10 -zsh",
    ]) + "\n" + extra


class IsClaudeTest(unittest.TestCase):
    def test_node_running_claude_is_claude(self):
        # mutation: drop the node branch of _is_claude -> the first two are False
        self.assertTrue(overview._is_claude("node /usr/local/lib/node_modules/@anthropic-ai/claude-code/cli.js --resume x"))
        self.assertTrue(overview._is_claude("node --no-warnings /opt/homebrew/bin/claude -p hi"))
        self.assertFalse(overview._is_claude("node /Users/u/mcp/server.js"))
        self.assertFalse(overview._is_claude("node --test test/"))


class RedactTest(unittest.TestCase):
    def test_each_pattern(self):
        cases = {
            "curl --token=abc123 x": "curl --token=*** x",
            "app --password=hunter2 --secret=s3": "app --password=*** --secret=***",
            "curl -H 'Authorization: Bearer eyJhbGc' u": "curl -H 'Authorization: Bearer *** u",
            "GH_TOKEN=ghp_1 API_KEY=k2 DB_PASSWORD=p3 MY_SECRET=s4 run": "GH_TOKEN=*** API_KEY=*** DB_PASSWORD=*** MY_SECRET=*** run",
            "git clone https://me:pa55@example.com/r.git": "git clone https://me:***@example.com/r.git",
            "npm test": "npm test",
        }
        for raw, want in cases.items():
            self.assertEqual(overview.redact(raw), want, raw)

    def check(self, raw, want, *secrets):
        got = overview.redact(raw)
        for x in secrets:
            self.assertNotIn(x, got, raw)
        self.assertEqual(got, want, raw)

    def test_url_password_holding_an_at_sign(self):
        # mutation: stop the URL password at the first @ ([^@\s/]+@) -> ss@host stays
        self.check("git push https://u:p4@s5@host/r", "git push https://u:***@host/r", "p4", "s5")

    def test_url_with_an_empty_user(self):
        # mutation: require a user name before the colon -> hunter2 stays
        self.check("redis-cli -u redis://:hunter2@host:6379", "redis-cli -u redis://:***@host:6379", "hunter2")

    def test_url_password_holding_a_slash(self):
        # mutation: forbid / in the URL password -> pa/ss77 stays
        self.check("curl https://u:pa/ss77@host/x", "curl https://u:***@host/x", "pa/ss77", "ss77")

    def test_url_without_a_password_is_untouched(self):
        # mutation: make the :password part optional -> the user name of the first is redacted
        for raw in ("git clone ssh://git@host:22/r.git", "curl http://localhost:3000/x"):
            self.check(raw, raw)

    def test_a_double_quoted_value(self):
        # mutation: take the value as \S+ -> def77 stays
        for flag in ("--token=", "--password=", "--secret=", "API_KEY=", "DB_PASSWORD=", "Bearer "):
            self.check(f'app {flag}"abc66 def77" x', f"app {flag}*** x", "abc66", "def77")

    def test_a_single_quoted_value(self):
        # mutation: drop the single-quote alternative of the value -> def77 stays
        for flag in ("--token=", "--password=", "--secret=", "MY_SECRET=", "PASSWORD=", "Bearer "):
            self.check(f"app {flag}'abc66 def77' x", f"app {flag}*** x", "abc66", "def77")

    def test_an_escaped_quote_inside_a_double_quoted_value(self):
        # mutation: end the double-quoted value at any quote ("[^"]*") -> def77 stays
        self.check('app --secret="a\\"bc66 def77" x', "app --secret=*** x", "bc66", "def77")

    def test_an_unterminated_quote_hides_the_rest(self):
        # mutation: require the closing quote -> def77 stays
        self.check('app --token="abc66 def77', "app --token=***", "abc66", "def77")

    def test_a_quoted_value_inside_the_bash_tools_eval(self):
        # `ps` shows a single quote inside claude's eval '…' as '"'"' (seen on this machine) or '\''
        # mutation: drop either escaped-quote alternative -> words66 stays
        for q in ("'\"'\"'", "'\\''"):
            self.check(f"zsh -c eval 'TOKEN={q}two55 words66{q} npm test' < /dev/null", "zsh -c eval 'TOKEN=*** npm test' < /dev/null", "two55", "words66")

    def test_a_name_that_starts_with_the_keyword(self):
        # mutation: require a character before TOKEN/KEY/SECRET/PASS in the NAME pattern -> these five pass through
        self.assertEqual(overview.redact("TOKEN=a1 KEY=b2 SECRET=c3 PASS=d4 PASSWORD=e5 run"),
                         "TOKEN=*** KEY=*** SECRET=*** PASS=*** PASSWORD=*** run")


class CapSubtreeTest(Base):
    def test_cap_for_a_list_matches_any_line(self):
        caps = watch.DEFAULT_CAPS
        self.assertEqual(watch.cap_for(["zsh -c x", "zsh tools/tests/all.zsh"], caps), 1620)
        self.assertEqual(watch.cap_for("zsh -c x", caps), 900)

    def test_a_suite_under_a_shell_root_gets_the_suite_cap(self):
        # all.zsh (a shell with one child) stands for its python child: the match is in the collapsed chain above the run
        text = ps(etime="16:00", cmd="zsh tools/tests/all.zsh", child="python3 -m unittest board.tests.test_slow")
        rs = overview.pane_runs("p", two_panes(), overview.parse_ps(text))
        self.assertEqual([(r["pid"], r["chain"]) for r in rs], [(701, ["zsh tools/tests/all.zsh"])])
        # mutation: cap_for(r["cmd"], caps) on the root only (or no chain) -> default 900 s, a 16 min run alerts
        self.step(project(rs))
        self.assertEqual(self.alerts, [])

    def test_a_full_suite_keeps_its_cap_while_its_node_job_runs(self):
        # the parallel phase as `ps` showed it (2026-11-25): all.zsh has the job shells and its poll sleep, so it is the
        # run itself, and the engine job's `node --test` (cap 360 s) is further down its subtree
        text = "\n".join([
            f"  500     1    02:00:00   1:10.00 {CLAUDE}",
            f"  600   500       16:00   0:00.01 {BASH}",
            "  700   600       16:00   0:00.02 zsh tools/tests/all.zsh",
            "  701   700       16:00   0:00.01 zsh tools/tests/all.zsh",
            "  702   700       16:00   0:00.01 zsh tools/tests/all.zsh",
            "  703   700       00:00   0:00.00 sleep 0.05",
            "  704   701       00:20   0:00.09 python3 -m unittest board.tests.test_a",
            "  705   702       04:00   0:00.00 sh -c cd engine && node --test test/*.test.js",
            "  706   705       04:00   0:01.00 node --test test/slow.test.js",
        ]) + "\n"
        rs = overview.pane_runs("p", two_panes(), overview.parse_ps(text))
        self.assertEqual([(r["pid"], r["chain"]) for r in rs], [(700, [])])
        # mutation: take the first cap (in caps order) that matches any line -> node --test wins, 360 s, an alert
        self.step(project(rs))
        self.assertEqual(self.alerts, [])
        self.step(project(overview.pane_runs("p", two_panes(), overview.parse_ps(text.replace("16:00", "27:01")))))
        stored = json.loads((self.dir / "watch.json").read_text())["runs"]["✦ fake:700"]
        self.assertEqual((stored["cap_s"], len(self.alerts)), (1620, 1))

    def test_the_line_nearest_the_root_decides_the_cap(self):
        # mutation: loop over the caps first, the lines second -> 360
        self.assertEqual(watch.cap_for(["zsh tools/tests/all.zsh", "node --test test/a.test.js"], watch.DEFAULT_CAPS), 1620)
        self.assertEqual(watch.cap_for(["make all", "node --test test/a.test.js"], watch.DEFAULT_CAPS), 360)


class NoticePaneTest(Base):
    def test_kill_notice_goes_to_the_runs_own_pane(self):
        self.alive = {700, 701}
        rec = agents_two(project(overview.pane_runs("p", two_panes(), overview.parse_ps(ps(etime="10:00")))))
        for dt in (10, 10, 120):
            self.step(rec, dt=dt)
        self.assertEqual(self.terms(), [700, 701])
        # mutation: find the teammate by window (the first claude pane, %8) -> the line goes to %8
        self.assertEqual([p for p, _ in self.tells], ["%9"])


class RedactedKillTest(Base):
    def test_secret_absent_from_kills_jsonl_alert_and_line(self):
        self.alive = {700, 701}
        rec = project(overview.pane_runs("p", two_panes(), overview.parse_ps(ps(etime="10:00", cmd="env GH_TOKEN=ghp_SECRET npm test"))))
        for dt in (10, 10, 120):
            self.step(rec, dt=dt)
        self.assertEqual(self.terms(), [700, 701])
        text = (self.dir / "watch" / "kills.jsonl").read_text()
        # mutation: drop redact() in pane_runs -> ghp_SECRET is in kills.jsonl
        self.assertNotIn("ghp_SECRET", text + json.dumps(self.alerts) + json.dumps(self.tells) + json.dumps(self.nudges))
        self.assertIn("GH_TOKEN=***", text)


class BgRunTest(Base):
    BG = "tests\t%20\t800\nshell\t%21\t900\n"

    def write_runs(self, *recs):
        (self.dir / "runs-p.jsonl").write_text("".join(json.dumps({"session": "p-bg", **r}) + "\n" for r in recs))

    def runs(self, text, bg=BG, extra=""):
        return overview.pane_runs("p", two_panes(bg=bg, extra=extra), overview.parse_ps(text), self.dir, T0)

    def owners(self, rs):
        return [(r["window"], r["nokill"]) for r in rs if r.get("bg")]

    def assert_never_killed(self, extra=""):
        """A bg run 40 min old with flat CPU, sampled long enough to be killed if it were anybody's: shown, left alone."""
        self.alive = {811}
        rs = self.runs(bg_ps(etime="40:00"), extra=extra)
        self.assertEqual(self.owners(rs), [("p-bg:tests", True)])
        for dt in (10, 10, 120):
            self.step(project(rs), dt=dt)
        self.assertEqual((self.kills, self.alerts, self.tells, self.nudges), ([], [], [], []))

    def test_a_run_with_no_record_is_never_killed(self):
        # mutation: attribute a window without a record to the first teammate window -> alerted and killed
        self.assert_never_killed()

    def test_the_leads_run_is_never_killed(self):
        # mutation: every record's agent counts as a teammate (mate = agent) -> alerted and killed
        self.write_runs({"id": "r1", "agent": "claude", "win": "tests", "exit": None})
        self.assert_never_killed()

    def test_a_relay_leads_run_is_never_killed(self):
        # claude-next is the lead's window during a relay; mutation: mate = agent unless it is `claude` -> killed
        self.write_runs({"id": "r1", "agent": "claude-next", "win": "tests", "exit": None})
        self.assert_never_killed(extra="claude-next\t%2\t410\n")

    def test_a_run_typed_from_a_shell_window_is_never_killed(self):
        # mutation: mate = any agent whose window exists, with or without the ✦ -> killed
        self.write_runs({"id": "r1", "agent": "shell", "win": "tests", "exit": None})
        self.assert_never_killed(extra="shell\t%3\t420\n")

    def test_a_run_typed_from_the_tasks_window_is_never_killed(self):
        # mutation: mate = any agent whose window exists, with or without the ✦ -> killed
        self.write_runs({"id": "r1", "agent": "tasks", "win": "tests", "exit": None})
        self.assert_never_killed(extra="tasks\t%6\t430\n")

    def test_an_unknown_callers_run_is_never_killed(self):
        # no `✦ gone` window (a closed teammate, or a name nobody has); mutation: skip the live-window check -> killed
        self.write_runs({"id": "r1", "agent": "gone", "win": "tests", "exit": None})
        self.assert_never_killed()

    def test_only_a_caller_with_a_live_teammate_window_owns_its_run(self):
        self.write_runs({"id": "r1", "agent": "other", "win": "tests", "exit": None})
        # mutation: compare the agent with every window name unprefixed, or hard-code one name -> not attributed
        self.assertEqual(self.owners(self.runs(bg_ps(), extra="✦ other\t%7\t440\n")), [("✦ other", False)])

    def test_a_later_run_in_the_window_supersedes_a_dead_open_record(self):
        # r1's waiter died without writing its end; r2 then ran and ended there, so a command typed now is nobody's
        self.write_runs({"id": "r1", "agent": "fake", "win": "tests", "exit": None},
                        {"id": "r2", "agent": "fake", "win": "tests", "exit": None}, {"id": "r2", "agent": "fake", "win": "tests", "exit": 0})
        # mutation: take every id whose newest line has exit null (no newest-per-window step) -> `✦ fake`, killed
        self.assert_never_killed()

    def test_an_older_runs_late_end_line_leaves_the_newer_run_open(self):
        self.write_runs({"id": "r1", "agent": "fake", "win": "tests", "exit": None}, {"id": "r2", "agent": "fake", "win": "tests", "exit": None},
                        {"id": "r1", "agent": "fake", "win": "tests", "exit": 0})
        # mutation: the window's run is the one with the last line, not the last start -> r1's end closes it, nokill
        self.assertEqual(self.owners(self.runs(bg_ps())), [("✦ fake", False)])

    def test_another_sessions_records_do_not_count(self):
        # a record of the main session neither opens nor closes the bg window of the same name
        self.write_runs({"id": "r1", "agent": "fake", "win": "tests", "exit": None}, {"id": "r2", "agent": "fake", "win": "tests", "exit": 0, "session": "p"})
        # mutation: key the records by window only (no session filter) -> r2 closes it, nokill
        self.assertEqual(self.owners(self.runs(bg_ps())), [("✦ fake", False)])
        self.write_runs({"id": "r3", "agent": "fake", "win": "tests", "exit": None, "session": "p"})
        self.assertEqual(self.owners(self.runs(bg_ps())), [("p-bg:tests", True)])

    def test_a_runs_file_torn_mid_character_is_skipped(self):
        self.write_runs({"id": "r1", "agent": "fake", "win": "tests", "exit": None})
        with open(self.dir / "runs-p.jsonl", "ab") as f:
            f.write(b'{"id":"r2","summary":"\xe2\x9c')
        # mutation: catch only OSError and TypeError -> UnicodeDecodeError, the whole overview build fails
        self.assertEqual(self.owners(self.runs(bg_ps())), [("p-bg:tests", True)])

    def test_open_record_attributes_the_bg_run_to_its_agent(self):
        self.write_runs({"id": "r1", "agent": "fake", "win": "tests", "exit": None, "cmd": "zsh tools/tests/all.zsh"})
        rs = [r for r in self.runs(bg_ps()) if r.get("bg")]
        # mutation: drop the bg listing in pane_runs -> no bg entry
        self.assertEqual([(r["window"], r["pane"], r["pid"], r["chain"], r["nokill"]) for r in rs], [("✦ fake", "%20", 811, ["zsh tools/tests/all.zsh"], False)])

    def test_bg_run_is_killed_at_its_cap_and_the_agent_is_told(self):
        self.write_runs({"id": "r1", "agent": "fake", "win": "tests", "exit": None})
        self.alive = {811}
        rec = agents_two(project(self.runs(bg_ps(etime="28:00"))))   # all.zsh: cap 1620 s
        for dt in (10, 10, 120):
            self.step(rec, dt=dt)
        self.assertEqual(self.terms(), [811])
        # the notice goes to the agent's pane in its own window (first claude pane of `✦ fake`), not the bg pane %20
        self.assertEqual([p for p, _ in self.tells], ["%8"])
        kl = [json.loads(l) for l in (self.dir / "watch" / "kills.jsonl").read_text().splitlines()]
        self.assertEqual([(k["window"], k["pid"]) for k in kl], [("✦ fake", 811)])

    def test_closed_record_or_no_record_is_shown_never_killed(self):
        self.write_runs({"id": "r1", "agent": "fake", "win": "tests", "exit": None}, {"id": "r1", "agent": "fake", "win": "tests", "exit": 0})
        self.alive = {811}
        rs = self.runs(bg_ps(etime="40:00"))
        bg = [r for r in rs if r.get("bg")]
        self.assertEqual([(r["window"], r["nokill"]) for r in bg], [("p-bg:tests", True)])
        # mutation: drop the nokill skip in _watch_runs -> the run is alerted and killed
        for dt in (10, 10, 120):
            self.step(project(rs), dt=dt)
        self.assertEqual((self.kills, [a for a in self.alerts if "p-bg" in a["text"]]), ([], []))

    def test_lead_record_is_not_a_teammate(self):
        self.write_runs({"id": "r1", "agent": "claude", "win": "tests", "exit": None})
        bg = [r for r in self.runs(bg_ps()) if r.get("bg")]
        self.assertEqual([(r["window"], r["nokill"]) for r in bg], [("p-bg:tests", True)])

    def test_the_bg_window_shell_is_never_the_run(self):
        # a background job typed into the window gives its shell two children: each is a run, the shell itself is not
        # (it is days old, and killing it closes the window)
        self.write_runs({"id": "r1", "agent": "fake", "win": "tests", "exit": None})
        text = bg_ps(etime="00:30", extra="  820   800    02:00:00   0:05.00 node /usr/local/bin/vite dev\n")
        bg = [r for r in self.runs(text) if r.get("bg")]
        # mutation: pass the pane's own pid to run_roots -> one run, pid 800
        self.assertEqual([r["pid"] for r in bg], [811, 820])
        self.assertNotIn(800, [q for r in bg for q in r["pids"]])

    def test_a_pane_that_is_the_run_has_no_chain(self):
        # the discord window's pane process is the bridge itself: nothing above it (the tmux server) belongs to the run
        text = bg_ps(extra="  950     1    03:00:00   0:00.10 tmux -L agent-board new-session -d -s p-bg\n"
                           "  960   950    03:00:00   0:09.00 node /Users/u/bridge.js\n")
        # mutation: walk up from the pane's own pid in chain() -> the tmux server line is in the chain
        rs = self.runs(text, bg="discord\t%22\t960\n")
        self.assertEqual([(r["pid"], r["chain"], r["nokill"]) for r in rs if r.get("bg")], [(960, [], True)])

    def timed_out(self, ago, duration=600, exit=124):
        """The record of a run that started `ago` seconds before the sample and whose waiter gave up after `duration`."""
        self.write_runs({"id": "r1", "agent": "fake", "win": "tests", "ts": int(T0) - ago, "exit": None},
                        {"id": "r1", "agent": "fake", "win": "tests", "ts": int(T0) - ago, "exit": exit, "duration": duration})

    def test_a_timed_out_run_still_running_is_attributed_and_killed_at_its_cap(self):
        self.timed_out(ago=28 * 60)   # tmux-ctl run gave up at 600 s; the command it typed is still running
        self.alive = {811}
        rs = self.runs(bg_ps(etime="28:00"))
        # mutation: only a record with exit null counts as open -> nokill, never seen by the 1620 s cap
        self.assertEqual(self.owners(rs), [("✦ fake", False)])
        rec = agents_two(project(rs))
        for dt in (10, 10, 120):
            self.step(rec, dt=dt)
        self.assertEqual(self.terms(), [811])
        self.assertEqual([p for p, _ in self.tells], ["%8"])

    def test_a_timed_out_record_on_an_idle_pane_owns_nothing(self):
        self.timed_out(ago=28 * 60)
        # mutation: report an idle window shell as the timed-out run -> an entry
        rs = self.runs(ps(etime="00:10") + "  800     1    03:00:00   0:00.10 -zsh\n")
        self.assertEqual(self.owners(rs), [])

    def test_a_command_typed_after_a_timed_out_run_is_never_killed(self):
        self.timed_out(ago=5000)   # gave up 4400 s ago; the 40 min command in the window started long after that
        # mutation: a 124 record owns whatever the pane runs (no start-time check) -> `✦ fake`, killed
        self.assert_never_killed()

    def test_a_timed_out_record_owns_only_what_started_during_its_run(self):
        self.timed_out(ago=1680)
        text = bg_ps(etime="28:00", extra="  820   800    02:00:00   0:05.00 node /usr/local/bin/vite dev\n")
        # mutation: check only the end of the window -> the older background job is `✦ fake` too
        self.assertEqual([(r["pid"], r["window"]) for r in self.runs(text) if r.get("bg")], [(811, "✦ fake"), (820, "p-bg:tests")])

    def test_the_start_window_has_two_seconds_of_slack(self):
        # ran from T0-1680 to T0-1080: a start in [T0-1682, T0-1078] is the run's own
        for etime, mine in (("28:03", False), ("28:02", True), ("17:58", True), ("17:57", False)):
            self.timed_out(ago=1680)
            # mutation: drop the slack, or widen it to 3 s -> one of the four flips
            self.assertEqual(self.owners(self.runs(bg_ps(etime=etime))), [("✦ fake", False) if mine else ("p-bg:tests", True)], etime)

    def test_any_other_exit_closes_the_record(self):
        for code in (0, 1, 143):
            self.timed_out(ago=1680, exit=code)
            # mutation: any closed record counts while the start time fits -> `✦ fake`
            self.assertEqual(self.owners(self.runs(bg_ps(etime="28:00"))), [("p-bg:tests", True)], code)

    def test_a_timed_out_record_without_times_owns_nothing(self):
        self.write_runs({"id": "r1", "agent": "fake", "win": "tests", "exit": 124})
        # mutation: treat a missing ts or duration as a match -> `✦ fake`
        self.assertEqual(self.owners(self.runs(bg_ps())), [("p-bg:tests", True)])

    def test_idle_bg_shell_and_missing_bg_session_give_no_entry(self):
        self.assertEqual([r for r in self.runs(ps(etime="00:10") + "  800     1    03:00:00   0:00.10 -zsh\n") if r.get("bg")], [])
        self.assertEqual([r for r in self.runs(bg_ps(), bg="") if r.get("bg")], [])


class ShownRunCmdTest(unittest.TestCase):
    """A run record's cmd is raw on disk; every place that shows it redacts it (D6 M5, "shown anywhere")."""
    CMD = "env GH_TOKEN=ghp_SECRET npm test"

    def setUp(self):
        self.td = tempfile.TemporaryDirectory(); self.addCleanup(self.td.cleanup)
        self.dir = Path(self.td.name)
        env = mock.patch.dict(os.environ, {"TC_STATE": str(self.dir), "TC_IDEAS_DIR": str(self.dir / "ideas")})
        env.start(); self.addCleanup(env.stop)

    def record(self, **kw):
        (self.dir / "log").write_text("boom\n")
        r = {"id": "r1", "ts": int(T0), "exit": 1, "agent": "fake", "win": "tests", "session": "p-bg", "cmd": self.CMD,
             "cwd": "/x/.claude/worktrees/w", "log": str(self.dir / "log"), **kw}
        (self.dir / "runs-p.jsonl").write_text(json.dumps(r) + "\n")

    def test_the_activity_drawer_serves_a_redacted_cmd(self):
        self.record()
        off = mock.patch.object(server, "tmux", return_value=""); off.start(); self.addCleanup(off.stop)
        httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        port = httpd.server_address[1]
        hosts = mock.patch.object(server, "ALLOWED_HOSTS", {f"127.0.0.1:{port}"}); hosts.start(); self.addCleanup(hosts.stop)
        t = threading.Thread(target=httpd.serve_forever, daemon=True); t.start()
        self.addCleanup(httpd.server_close); self.addCleanup(httpd.shutdown)
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/{server.TOKEN}/api/runs?session=p", timeout=10) as r:
            body = r.read().decode()
        # mutation: serve activity.runs() as read -> ghp_SECRET in the body
        self.assertNotIn("ghp_SECRET", body)
        self.assertEqual([x["cmd"] for x in json.loads(body)["runs"]], ["env GH_TOKEN=*** npm test"])

    def test_the_overviews_last_run_is_redacted(self):
        self.record()
        got = overview.last_run("p", T0 + 60)
        # mutation: pass the record's cmd through -> ghp_SECRET
        self.assertNotIn("ghp_SECRET", json.dumps(got))
        self.assertEqual(got["cmd"], "env GH_TOKEN=*** npm test")

    def posts(self):
        refs = discord_feed._failed_run_log("p", T0 + 60)
        ev = {"kind": "spec_outcome", "tier": "critical", "text": "failed: tests", "refs": {"thread_key": "t1", **refs}}
        # the post is shaped by discord_feed._fit_text, so its text opens with the info icon
        return [op["text"] for op in discord_feed.ops_for_events([ev], {}) if op.get("text", "").startswith("ℹ️ failed run log")]

    def test_the_discord_post_of_a_failed_run_is_redacted(self):
        self.record()
        got = self.posts()
        # mutation: post the record's cmd -> ghp_SECRET goes to Discord
        self.assertEqual(len(got), 1)
        self.assertNotIn("ghp_SECRET", got[0])
        self.assertIn("failed run log: env GH_TOKEN=*** npm test (exit 1)", got[0])

    def test_a_secret_cut_off_by_the_post_length_does_not_leak(self):
        self.record(cmd="x" * 175 + " https://u:zz66" + "q" * 40 + "@host/r")
        got = self.posts()
        # mutation: truncate to 200 characters before redact() -> the @ is gone and zz66… is posted
        self.assertNotIn("zz66", got[0])
        self.assertIn("https://u:***@host/r", got[0])


    def test_a_discover_finding_about_a_failing_run_is_redacted(self):
        # the second command is cut (title 60, evidence 80 characters) before the @ that ends its password
        for cmd, shown in ((self.CMD, "env GH_TOKEN=*** npm test"),
                           ("x" * 40 + " https://u:zz66" + "q" * 60 + "@host/r", "x" * 40 + " https://u:***@host/r")):
            self.record(cmd=cmd, cwd=str(self.dir), ts=int(T0) - 2 * 86400)
            got = discover_tests.failed_runs(self.dir / "runs-p.jsonl", self.dir, T0)
            self.assertEqual(len(got), 1)
            text = json.dumps([got[0]["title"], got[0]["evidence"][0]["text"]])
            # mutation: put the raw cmd in the title or the evidence, or cut it before redact() -> ghp_SECRET / zz66
            self.assertNotIn("ghp_SECRET", json.dumps(got))
            self.assertNotIn("zz66", json.dumps(got))
            self.assertEqual(got[0]["title"], f"Failing run: {shown[:60]}", text)
            self.assertTrue(got[0]["evidence"][0]["text"].endswith(f"rc=1 {shown[:80]}"), text)
            # the finding's key stays the hash of the command as recorded, so known findings keep their identity
            self.assertEqual(got[0]["key"], "failed_run:" + hashlib.sha1(cmd.encode()).hexdigest()[:10])


if __name__ == "__main__":
    unittest.main()
