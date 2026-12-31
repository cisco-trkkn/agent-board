# tier: fast
"""The snapshot's `runs` (S1 spec, rule 4): every watched run with its process tree, cap, candidate flag and tell target.
Canned ps and tmux text; shapes copied from test_watch_runs_fixes (bg_ps) and test_panes (FakeTmux)."""
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import overview  # noqa: E402
import panes  # noqa: E402

NOW = 1_800_000_000.0
CLAUDE = "/Users/u/.local/share/claude/versions/2.1.331 --agent-id fake@t --agent-name fake"
BASH = "/bin/zsh -c source /Users/u/.claude/shell-snapshots/snapshot-zsh-1.sh && eval 'npm test' < /dev/null"
CAPS = {"default_s": 900, "caps": [{"match": "node --test", "cap_s": 360}, {"match": "tools/tests/all.zsh", "cap_s": 1620}]}


def line(pid, ppid, cmd, etime="10:00", cpu="0:01.00"):
    return f"{pid} {ppid} {etime} {cpu} {cmd}\n"


def ps_text(etime="10:00", cmd="zsh tools/tests/all.zsh", lane_cmd="sleep 999"):
    """A `✦ fake` claude pane (500) whose Bash tool (600) runs `npm test` (700, child 701); bg shells: tests (800, its
    command 810 with one child 811), shell (900, idle), lane tests·fake (950, command 960)."""
    return "".join([
        line(1, 0, "/sbin/launchd", "04-03:46:17"),
        line(500, 1, CLAUDE, "02:00:00"),
        line(510, 500, "node /Users/u/mcp/discord-mcp-stub.js", "02:00:00"),
        line(600, 500, BASH),
        line(700, 600, "node /usr/local/bin/npm test"),
        line(701, 700, "node --test test/"),
        line(800, 1, "-zsh", "03:00:00"),
        line(810, 800, cmd, etime),
        line(811, 810, "python3 -m unittest board.tests.test_x", etime),
        line(900, 1, "-zsh", "03:00:00"),
        line(950, 1, "-zsh", "03:00:00"),
        line(960, 950, lane_cmd, etime),
    ])


class Tmux:
    def __init__(self, windows):
        self.windows = windows   # [(session, window, pane, pid, cmd)]

    def __call__(self, *args, check=False):
        if args[0] == "list-panes" and "-a" in args:
            return "".join(w[2] + "\n" for w in self.windows)
        if args[0] == "list-panes":
            sess = args[args.index("-t") + 1].lstrip("=")
            rows = [w for w in self.windows if w[0] == sess]
            if args[-1] == panes.LIST_FMT:
                return "".join(panes.SEP.join([p, s, w, "0", str(pid), cmd, "/w", "", "0", "0"]) + "\n" for (s, w, p, pid, cmd) in rows)
            return "".join(f"{w}\t{p}\t{pid}\n" for (s, w, p, pid, cmd) in rows)
        if args[0] == "display":
            return "4242\n"
        return ""


WINDOWS = [("p", "claude", "%1", 400, "claude"), ("p", "✦ fake", "%9", 500, "claude"),
           ("p-bg", "tests", "%20", 800, "zsh"), ("p-bg", "shell", "%21", 900, "zsh"), ("p-bg", "tests·fake", "%22", 950, "zsh")]


class Env:
    def __init__(self, tc):
        self.dir = Path(tempfile.mkdtemp())
        tc.addCleanup(lambda: shutil.rmtree(self.dir, ignore_errors=True))
        (self.dir / "agents").mkdir()

    def records(self, *recs):
        (self.dir / "runs-p.jsonl").write_text("".join(json.dumps({"session": "p-bg", "kind": "run", "exit": None, **r}) + "\n" for r in recs))

    def runs(self, ps, windows=WINDOWS):
        s = panes.snapshot("p", tmux=Tmux(windows), ps_text=ps, now=NOW, state_dir=self.dir, home=self.dir, caps=CAPS)
        return s["runs"]


def bg(runs, win):
    return [r for r in runs if r["bg_window"] == win]


class RunsTest(unittest.TestCase):
    def test_bg_run_with_record_is_candidate(self):
        # mutation: candidate=False for every bg run -> this fails
        e = Env(self)
        e.records({"id": "r1", "win": "tests", "agent": "lead", "pane": "%1", "ts": NOW - 600, "duration": 0})
        [r] = bg(e.runs(ps_text()), "tests")
        self.assertTrue(r["candidate"])
        self.assertEqual((r["pid"], r["pids"], r["id"]), (811, [811], r["id"]))
        self.assertEqual(r["chain"], ["zsh tools/tests/all.zsh"])

    def test_send_record_owns_its_run(self):
        # mutation: _open_runs keeps only kind == run -> not a candidate
        e = Env(self)
        e.records({"id": "send-1", "kind": "send", "win": "tests", "agent": "lead", "pane": "%1", "ts": NOW - 600, "duration": 0})
        self.assertTrue(bg(e.runs(ps_text()), "tests")[0]["candidate"])

    def test_no_record_is_not_a_candidate(self):
        e = Env(self)
        runs = e.runs(ps_text())
        self.assertEqual([r["candidate"] for r in bg(runs, "tests")], [False])
        self.assertEqual([r["candidate"] for r in bg(runs, "tests·fake")], [False])

    def test_typed_command_is_not_a_candidate(self):
        # mutation: drop the _started_in check -> the typed command (started after the run's 60 s window) is a candidate
        e = Env(self)
        e.records({"id": "r1", "win": "tests", "agent": "lead", "pane": "%1", "exit": 124, "ts": NOW - 3000, "duration": 60})
        self.assertFalse(bg(e.runs(ps_text(etime="10:00")), "tests")[0]["candidate"])
        # the command the timed-out run typed (started inside its window) stays a candidate
        self.assertTrue(bg(e.runs(ps_text(etime="49:00")), "tests")[0]["candidate"])

    def test_pane_root_is_never_a_run(self):
        e = Env(self)
        runs = e.runs(ps_text())
        pane = [r for r in runs if r["bg_window"] is None]
        self.assertEqual([(r["window"], r["pane"], r["pid"], r["candidate"]) for r in pane], [("✦ fake", "%9", 700, True)])
        self.assertEqual(pane[0]["pids"], [700, 701])
        pids = {p for r in runs for p in r["pids"]}
        self.assertFalse(pids & {500, 510, 600, 800, 900, 950})

    def test_tell_lane_shared_and_pane(self):
        e = Env(self)
        rec = {"win": "tests·fake", "agent": "fake", "ts": NOW - 600, "duration": 0}
        e.records({"id": "r1", **rec, "pane": "%31"}, {"id": "r2", "win": "tests", "agent": "lead", "pane": "%1", "ts": NOW - 600, "duration": 0})
        runs = e.runs(ps_text())
        self.assertEqual(bg(runs, "tests·fake")[0]["tell"], {"to": "agent", "name": "fake", "pane": "%31"})
        self.assertEqual(bg(runs, "tests")[0]["tell"], {"to": "lead", "pane": "%1", "name": None})   # the record's caller
        self.assertEqual([r["tell"] for r in runs if r["bg_window"] is None], [{"to": "agent", "name": "fake", "pane": "%9"}])
        # a lane record without a pane: the agent's first Claude pane
        e.records({"id": "r1", **rec})
        self.assertEqual(bg(e.runs(ps_text()), "tests·fake")[0]["tell"], {"to": "agent", "name": "fake", "pane": "%9"})

    def test_shared_window_keeps_the_caller_only_of_its_own_run(self):
        e = Env(self)
        # a teammate's run in the shared window: told as the lead's, with the teammate's pane kept
        e.records({"id": "r1", "win": "tests", "agent": "fake", "pane": "%9", "ts": NOW - 600, "duration": 0})
        self.assertEqual(bg(e.runs(ps_text()), "tests")[0]["tell"], {"to": "lead", "pane": "%9", "name": None})
        # a command typed after a timed-out run is nobody's
        e.records({"id": "r1", "win": "tests", "agent": "lead", "pane": "%1", "exit": 124, "ts": NOW - 3000, "duration": 60})
        self.assertEqual(bg(e.runs(ps_text()), "tests")[0]["tell"], {"to": "lead", "pane": None, "name": None})

    def test_cap_from_chain(self):
        # mutation: match over cmd only -> the python child gets the default 900, not all.zsh's 1620
        e = Env(self)
        runs = e.runs(ps_text())
        self.assertEqual(bg(runs, "tests")[0]["cap_s"], 1620)
        self.assertEqual(bg(runs, "tests·fake")[0]["cap_s"], 900)
        self.assertEqual([r["cap_s"] for r in runs if r["bg_window"] is None], [360])

    def test_run_commands_are_redacted(self):
        # the tests window's secret sits above the run (chain); the lane's is the run itself (cmd, pcmds)
        e = Env(self)
        ps = ps_text(cmd="zsh tools/tests/all.zsh GH_TOKEN=chain_SECRET", lane_cmd="env GH_TOKEN=run_SECRET sleep 999")
        runs = overview.pane_runs("p", Tmux(WINDOWS), overview.parse_ps(ps), e.dir, NOW)   # pcmds is not in the snapshot
        [above], [lane] = bg(runs, "tests"), bg(runs, "tests·fake")
        # mutation: drop redact() in pane_runs' chain() -> chain_SECRET is shown
        self.assertEqual(above["chain"], ["zsh tools/tests/all.zsh GH_TOKEN=***"])
        # mutation: drop redact() on entry()'s cmd -> run_SECRET is shown
        self.assertEqual(lane["cmd"], "env GH_TOKEN=*** sleep 999")
        # mutation: drop redact() on entry()'s pcmds -> run_SECRET is shown
        self.assertEqual(lane["pcmds"], ["env GH_TOKEN=*** sleep 999"])
        self.assertNotIn("_SECRET", json.dumps(runs))


if __name__ == "__main__":
    unittest.main()
