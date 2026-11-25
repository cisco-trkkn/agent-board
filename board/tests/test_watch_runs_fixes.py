"""Run watch fixes of the engine queue fixes spec (docs/superpowers/specs/2026-11-25-engine-queue-fixes-design.md D6, D7):
a node-run claude, caps matched over the run's subtree, the kill notice to the run's own pane, redacted command lines,
and `tmux-ctl run` commands in `<project>-bg` attributed to their agent through the open run record."""
import json
import os
import signal
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "tests"))
import overview, watch  # noqa: E402
from test_watch_runs import BASH, CLAUDE, Base, project, ps  # noqa: E402


def two_panes(name="p", bg=""):
    """Window `✦ fake` with two claude panes: %8 (first, idle) and %9 (the run's pane, claude 500); `bg` is the
    `<name>-bg` listing."""
    def run(*args, check=False):
        if args[3] == f"={name}-bg":
            return bg
        assert args[3] == f"={name}", args
        return "claude\t%1\t400\n✦ fake\t%8\t450\n✦ fake\t%9\t500\n"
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
        (self.dir / "runs-p.jsonl").write_text("".join(json.dumps(r) + "\n" for r in recs))

    def runs(self, text, bg=BG):
        return overview.pane_runs("p", two_panes(bg=bg), overview.parse_ps(text), self.dir)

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

    def test_idle_bg_shell_and_missing_bg_session_give_no_entry(self):
        self.assertEqual([r for r in self.runs(ps(etime="00:10") + "  800     1    03:00:00   0:00.10 -zsh\n") if r.get("bg")], [])
        self.assertEqual([r for r in self.runs(bg_ps(), bg="") if r.get("bg")], [])


if __name__ == "__main__":
    unittest.main()
