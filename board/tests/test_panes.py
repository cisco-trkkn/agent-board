import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import panes  # noqa: E402
import paneclass  # noqa: E402

NOW = 1_800_000_000.0
RULE = "─" * 40
PROMPT = ["⏺ done", "", RULE, "❯ ", RULE, "  auto mode on"]
SPIN = ["⏺ working", "", "✻ Thinking… (3s · ↓ 10 tokens)", "", RULE, "❯ ", RULE]
PERM = ["⏺ run it", "Bash command", "  rm x", "Do you want to proceed?", "❯ 1. Yes", "  2. No", "Esc to cancel"]
QUEST = ["⏺ asking", "Which one?", "❯ 1. Submit answers", "  2. Other", "Enter to select"]


class FakeTmux:
    """Canned tmux: wins = [(session, window, pane, pid, cmd, cwd, agent)], screens = {pane: [rows]}."""

    def __init__(self, wins, screens=None):
        self.wins, self.screens = wins, screens or {}

    def __call__(self, *args, check=False):
        if args[0] == "list-panes" and "-a" in args:
            return "".join(w[2] + "\n" for w in self.wins)
        if args[0] == "list-panes":
            sess = args[args.index("-t") + 1].lstrip("=")
            return "".join("\t".join([p, s, w, "0", str(pid), cmd, cwd, "1" if ag else "", "0", "0"]) + "\n"
                           for (s, w, p, pid, cmd, cwd, ag) in self.wins if s == sess)
        if args[0] == "display":
            return "4242\n"
        if args[0] == "capture-pane":
            return "\n".join(self.screens.get(args[args.index("-t") + 1], PROMPT)) + "\n"
        return ""


def ps_line(pid, ppid, cmd):
    return f"{pid} {ppid} 10:00 00:01.00 {cmd}\n"


class Env:
    def __init__(self, tc):
        self.dir = Path(tempfile.mkdtemp())
        tc.addCleanup(lambda: __import__("shutil").rmtree(self.dir, ignore_errors=True))
        self.state, self.home = self.dir / "state", self.dir / "home"
        self.status = self.state / "agent-status"
        self.status.mkdir(parents=True)
        (self.state / "statusline").mkdir()
        (self.home / ".claude/projects/p").mkdir(parents=True)
        (self.state / "agents").mkdir()

    def record(self, pane, sid, state="ready", age=1, now=NOW):
        (self.status / f"{sid}.json").write_text(json.dumps(
            {"session_id": sid, "pane": pane, "server": "4242", "state": state, "since": NOW - 100, "updatedAt": now - age}))

    def tap(self, sid, usage, out=None):
        (self.state / "statusline" / f"{sid}.json").write_text(json.dumps(
            {"context_window": {"current_usage": usage, "total_output_tokens": out}}))

    def transcript(self, sid, text, mtime=None):
        p = self.home / ".claude/projects/p" / f"{sid}.jsonl"
        p.write_text(json.dumps({"type": "assistant", "isSidechain": False, "requestId": "r1",
                                 "message": {"content": [{"type": "text", "text": text}],
                                             "usage": {"input_tokens": 1, "cache_read_input_tokens": 2, "cache_creation_input_tokens": 3,
                                                       "output_tokens": 5}}}) + "\n")
        if mtime:
            os.utime(p, (mtime, mtime))
        return p

    def snap(self, tmux, ps="", now=NOW):
        return panes.snapshot("proj", tmux=tmux, ps_text=ps, now=now, state_dir=self.state, home=self.home, status_dir=self.status)


LEAD = ("proj", "claude", "%1", 100, "2.1.316", "/w", False)


def one(snap, pane="%1"):
    return next(p for p in snap["panes"] if p["pane"] == pane)


class StateTest(unittest.TestCase):
    def test_state_mapping(self):
        e = Env(self)
        for pane, rows, want in (("%1", SPIN, "spinner"), ("%2", PROMPT, "prompt"), ("%3", PERM, "permission"), ("%4", QUEST, "question")):
            wins = [("proj", "claude", pane, 100, "2.1.316", "/w", False)]
            self.assertEqual(one(e.snap(FakeTmux(wins, {pane: rows})), pane)["state"], want, pane)

    def test_gone_when_record_pane_is_missing(self):
        e = Env(self)
        mate = ("proj", "✦ m9", "%9", 109, "2.1.316", "/w", False)
        e.record("%9", "sid9")
        self.assertEqual(one(e.snap(FakeTmux([LEAD, mate])), "%9")["state"], "prompt")
        s = e.snap(FakeTmux([LEAD]))   # the window closed; its record is still fresh
        self.assertEqual((one(s, "%9")["state"], one(s, "%9")["role"], one(s, "%9")["name"]), ("gone", "teammate", "m9"))
        self.assertEqual(len(s["panes"]), 2)

    def test_foreign_records_are_not_gone_rows(self):
        e = Env(self)
        e.record("%50", "other")   # a pane of another project or server that this project never listed
        self.assertEqual([p["pane"] for p in e.snap(FakeTmux([LEAD]))["panes"]], ["%1"])

    def test_since_persists_until_state_changes(self):
        e = Env(self)
        a = one(e.snap(FakeTmux([LEAD], {"%1": PROMPT}), now=NOW))
        b = one(e.snap(FakeTmux([LEAD], {"%1": PROMPT}), now=NOW + 30))
        c = one(e.snap(FakeTmux([LEAD], {"%1": SPIN}), now=NOW + 60))
        self.assertEqual(a["since"], NOW)
        self.assertEqual(b["since"], NOW)
        self.assertEqual(c["since"], NOW + 60)

    def test_envelope(self):
        s = Env(self).snap(FakeTmux([LEAD]))
        self.assertEqual((s["project"], s["ts"], s["runs"], s["limit_hold"]), ("proj", NOW, [], False))


class RoleTest(unittest.TestCase):
    def test_roles(self):
        e = Env(self)
        (e.state / "agents" / "proj-jobwin.zsh").write_text("cd x && ENGINE_JOB=j1 ENGINE_PROJECT=p claude\n")
        wins = [("proj", "claude", "%1", 100, "2.1.316", "/w", False), ("proj", "claude-next", "%2", 101, "2.1.316", "/w", False),
                ("proj", "✦ mate", "%3", 102, "2.1.316", "/w", False), ("proj", "jobwin", "%4", 103, "2.1.316", "/w", True),
                ("proj", "wk", "%5", 104, "2.1.316", "/w", True)]
        s = e.snap(FakeTmux(wins))
        self.assertEqual({p["pane"]: p["role"] for p in s["panes"]},
                         {"%1": "lead", "%2": "lead", "%3": "teammate", "%4": "job", "%5": "worker"})
        self.assertEqual(one(s, "%3")["name"], "mate")
        self.assertEqual(one(s, "%5")["name"], "wk")

    def test_bg_session_agent_is_listed(self):
        e = Env(self)
        s = e.snap(FakeTmux([LEAD, ("proj-bg", "wk", "%7", 200, "2.1.316", "/w", True)]))
        self.assertEqual(one(s, "%7")["session"], "proj-bg")

    def test_claude_found_by_process_when_tmux_says_zsh(self):
        wins = [("proj", "claude", "%1", 100, "zsh", "/w", False)]
        ps = ps_line(100, 1, "-zsh") + ps_line(101, 100, "claude --foo")
        self.assertEqual([p["pane"] for p in Env(self).snap(FakeTmux(wins), ps)["panes"]], ["%1"])

    def test_non_claude_panes_are_not_rows(self):
        s = Env(self).snap(FakeTmux([LEAD, ("proj", "shell", "%8", 300, "zsh", "/w", False)]))
        self.assertEqual([p["pane"] for p in s["panes"]], ["%1"])


class TokensTest(unittest.TestCase):
    def test_tokens_from_tap(self):
        e = Env(self)
        e.record("%1", "sidA")
        e.tap("sidA", {"input_tokens": 2, "cache_read_input_tokens": 178240, "cache_creation_input_tokens": 329, "output_tokens": 250}, out=4321)
        e.transcript("sidA", "hi")
        p = one(e.snap(FakeTmux([LEAD])))
        self.assertEqual((p["session_id"], p["context_tokens"], p["tokens_src"], p["output_tokens"]), ("sidA", 178571, "tap", 4321))

    def test_tokens_from_transcript_when_no_tap(self):
        e = Env(self)
        e.record("%1", "sidB")
        t = e.transcript("sidB", "hi")
        p = one(e.snap(FakeTmux([LEAD])))
        self.assertEqual((p["context_tokens"], p["tokens_src"], p["output_tokens"]), (6, "transcript", None))
        self.assertEqual((p["transcript"], p["transcript_exists"]), (str(t), True))

    def test_tokens_unknown_without_either(self):
        e = Env(self)
        e.record("%1", "sidC")
        p = one(e.snap(FakeTmux([LEAD])))
        self.assertEqual((p["context_tokens"], p["tokens_src"], p["transcript"], p["transcript_exists"]), (None, "unknown", None, False))

    def test_no_record_means_null_session(self):
        p = one(Env(self).snap(FakeTmux([LEAD])))
        self.assertEqual((p["session_id"], p["tokens_src"]), (None, "unknown"))


class AskedTest(unittest.TestCase):
    def test_asked_only_at_prompt(self):
        e = Env(self)
        e.record("%1", "sidQ")
        e.transcript("sidQ", "Shall I go on?")
        self.assertTrue(one(e.snap(FakeTmux([LEAD], {"%1": PROMPT})))["asked"])
        e.record("%1", "sidQ", state="busy")   # the mod's state wins over the screen
        self.assertFalse(one(e.snap(FakeTmux([LEAD], {"%1": SPIN})))["asked"])

    def test_statement_is_not_asked(self):
        e = Env(self)
        e.record("%1", "sidS")
        e.transcript("sidS", "All done.")
        self.assertFalse(one(e.snap(FakeTmux([LEAD], {"%1": PROMPT})))["asked"])


class TeammatesTest(unittest.TestCase):
    def test_teammates_live_only(self):
        e = Env(self)
        e.record("%1", "lead1")
        e.record("%2", "m1")
        e.record("%3", "m2")   # its pane no longer exists: a gone row, not a live teammate
        wins = [LEAD, ("proj", "✦ alive", "%2", 101, "2.1.316", "/w", False)]
        s = e.snap(FakeTmux(wins))
        self.assertEqual(one(s)["teammates"], ["alive"])
        self.assertEqual(one(s, "%2")["teammates"], [])


class ProcsTest(unittest.TestCase):
    def test_procs_are_redacted(self):
        ps = ps_line(100, 1, "claude") + ps_line(101, 100, "/bin/zsh -c GITHUB_TOKEN=abc123 make") + ps_line(500, 1, "other")
        p = one(Env(self).snap(FakeTmux([LEAD]), ps))
        self.assertEqual([x["pid"] for x in p["procs"]], [100, 101])
        self.assertIn("GITHUB_TOKEN=***", p["procs"][1]["cmd"])
        self.assertNotIn("abc123", json.dumps(p))
        self.assertEqual(p["pid"], 100)

    def test_mcp_discord(self):
        ch = "plugin:discord@claude-plugins-official"
        up = ps_line(100, 1, f"claude --channels {ch}") + ps_line(101, 100, "bun /x/discord/server.ts")
        down = ps_line(100, 1, f"claude --channels {ch}")
        e = Env(self)
        self.assertEqual(one(e.snap(FakeTmux([LEAD]), up))["mcp_discord"], "connected")
        self.assertEqual(one(e.snap(FakeTmux([LEAD]), down))["mcp_discord"], "disconnected")
        self.assertEqual(one(e.snap(FakeTmux([LEAD]), ps_line(100, 1, "claude")))["mcp_discord"], "none")


class AgedFixtureTest(unittest.TestCase):
    def test_aged_fixture_three_agents(self):
        # transcripts last written yesterday 23:50 .. today 00:10 relative to NOW: the snapshot never filters by transcript age
        e = Env(self)
        day = NOW - NOW % 86400
        for i, (pane, sid, mt) in enumerate((("%1", "a1", day - 600), ("%2", "a2", day - 60), ("%3", "a3", day + 600))):
            e.record(pane, sid, now=day + 600)
            e.transcript(sid, "x", mtime=mt)
        wins = [LEAD, ("proj", "✦ m1", "%2", 101, "2.1.316", "/w", False), ("proj", "wk", "%3", 102, "2.1.316", "/w", True)]
        s = e.snap(FakeTmux(wins), now=day + 600)
        self.assertEqual(sorted((p["pane"], p["role"], p["transcript_exists"]) for p in s["panes"]),
                         [("%1", "lead", True), ("%2", "teammate", True), ("%3", "worker", True)])


class DialogKindTest(unittest.TestCase):
    def test_dialog_kind(self):
        self.assertEqual(paneclass.dialog_kind(PERM), "permission")
        self.assertEqual(paneclass.dialog_kind(QUEST), "question")
        self.assertIsNone(paneclass.dialog_kind(PROMPT))


if __name__ == "__main__":
    unittest.main()
