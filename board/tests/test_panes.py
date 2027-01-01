import json
import os
import sys
import tempfile
import unittest
from datetime import datetime
from zoneinfo import ZoneInfo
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
            return "".join(w[2] + "\n" for w in self.wins)   # (session, window, pane, ...)
        if args[0] == "list-panes":
            sess = args[args.index("-t") + 1].lstrip("=")
            return "".join("\t".join([p, s, w, "0", str(pid), cmd, cwd, "1" if ag else "", "0", "0", (rest[0] if rest else "")]) + "\n"
                           for (s, w, p, pid, cmd, cwd, ag, *rest) in self.wins if s == sess)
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

    def task(self, sid, tid, status, owner=""):
        d = self.home / ".claude/tasks" / f"session-{sid[:8]}"
        d.mkdir(parents=True, exist_ok=True)
        (d / f"{tid}.json").write_text(json.dumps(
            {"id": tid, "subject": f"task {tid}", "status": status, "owner": owner, "blockedBy": []}))

    def token(self):
        d = self.dir / "dc" / "discord" / "proj"
        d.mkdir(parents=True, exist_ok=True)
        (d / ".env").write_text("DISCORD_BOT_TOKEN=dummy-not-a-token\n")

    def team(self, name, lead_sid, members, raw=None):
        """<home>/.claude/teams/<name>/config.json: the fixture's shape with its lead session and members = [(name, pane)]."""
        d = self.home / ".claude" / "teams" / name
        d.mkdir(parents=True, exist_ok=True)
        if raw is not None:
            (d / "config.json").write_text(raw)
            return
        cfg = json.loads(TEAM_FIXTURE.read_text())
        cfg["leadSessionId"] = lead_sid
        proto = cfg["members"][1]
        cfg["members"] = cfg["members"][:1] + [dict(proto, name=n, tmuxPaneId=p, agentId=f"{n}@{name}") for n, p in members]
        (d / "config.json").write_text(json.dumps(cfg))

    def snap(self, tmux, ps="", now=NOW, holder=None):
        return panes.snapshot("proj", tmux=tmux, ps_text=ps, now=now, state_dir=self.state, home=self.home, status_dir=self.status,
                              discord_dir=self.dir / "dc", holder=holder)


# board/tests/fixtures/team_config.json: a real ~/.claude/teams/session-9e7ffc1e/config.json (an in-process lead and one tmux
# member, "rev7" in pane %493), with its prompt, cwd and leadProcess removed.
TEAM_FIXTURE = HERE / "tests" / "fixtures" / "team_config.json"
FIXTURE_LEAD_SID = json.loads(TEAM_FIXTURE.read_text())["leadSessionId"]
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


class LimitHoldTest(unittest.TestCase):
    """A usage-limit line holds the project until its reset, not for as long as it is on the screen."""

    @staticmethod
    def screen(reset):
        return [f"  ⎿  You've hit your session limit · resets {reset}", "", RULE, "❯ ", RULE, "  auto mode on"]

    @staticmethod
    def clock(ts):
        return datetime.fromtimestamp(ts, ZoneInfo("Europe/Madrid")).strftime("%-I:%M%p").lower() + " (Europe/Madrid)"

    def snap(self, e, reset, now=NOW):
        return e.snap(FakeTmux([LEAD], {"%1": self.screen(reset)}), now=now)

    def test_the_hold_ends_at_the_reset_of_the_screen_line(self):
        e, reset = Env(self), self.clock(NOW + 3600)
        a = self.snap(e, reset)
        self.assertEqual((a["limit_hold"], one(a)["limit"]["source"], one(a)["limit"]["until"]), (True, "screen", NOW + 3600))
        b = self.snap(e, reset, NOW + 3599)
        self.assertTrue(b["limit_hold"])
        c = self.snap(e, reset, NOW + 3600)
        self.assertEqual((c["limit_hold"], one(c)["limit"]["until"]), (False, NOW + 3600))
        # the line stays all night: its time of day must not move on to tomorrow
        self.assertFalse(self.snap(e, reset, NOW + 3600 + 20 * 3600)["limit_hold"])

    def test_a_line_with_no_readable_time_takes_the_plan_limits(self):
        e = Env(self)
        (e.state / "statusline" / "s.json").write_text(json.dumps({"received_at": NOW - 60, "rate_limits": {
            "five_hour": {"used_percentage": 100, "resets_at": NOW + 900}, "seven_day": {"used_percentage": 40, "resets_at": NOW + 9000}}}))
        row = one(self.snap(e, "soon"))
        self.assertEqual((row["limit"]["source"], row["limit"]["until"]), ("plan", NOW + 900))

    def test_with_no_time_at_all_the_hold_is_30_minutes(self):
        e = Env(self)
        a = self.snap(e, "soon")
        self.assertEqual((a["limit_hold"], one(a)["limit"]["source"], one(a)["limit"]["until"]), (True, "fixed", NOW + 1800))
        self.assertFalse(self.snap(e, "soon", NOW + 1800)["limit_hold"])

    def test_no_line_no_limit(self):
        s = Env(self).snap(FakeTmux([LEAD]))
        self.assertEqual((s["limit_hold"], one(s)["limit"]), (False, None))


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


class WatchdogFieldsTest(unittest.TestCase):
    """The fields watchdog rules 1, 2, 9 and 10 read."""

    def test_open_tasks_and_in_progress(self):
        # Mutation: count `completed` as open -> the lead has 3.
        e = Env(self)
        e.record("%1", "leadsid1")
        e.record("%2", "m1")
        e.record("%3", "m2")
        alive = ("proj", "✦ alive", "%2", 101, "2.1.316", "/w", False)
        m2 = ("proj", "✦ m2", "%3", 102, "2.1.316", "/w", False)
        wk = ("proj", "wk", "%4", 103, "2.1.316", "/w", True)
        e.task("leadsid1", "1", "pending")
        e.task("leadsid1", "2", "in_progress", "alive")
        e.task("leadsid1", "3", "completed", "alive")
        s = e.snap(FakeTmux([LEAD, alive, m2, wk]))
        got = {p["pane"]: (p["open_tasks"], p["task_in_progress"]) for p in s["panes"]}
        self.assertEqual(got, {"%1": (2, False), "%2": (1, True), "%3": (0, False), "%4": (0, False)})
        e.task("leadsid1", "4", "pending", "m2")
        gone = one(e.snap(FakeTmux([LEAD, alive, wk])), "%3")
        self.assertEqual((gone["state"], gone["open_tasks"], gone["task_in_progress"]), ("gone", 1, False))
        e.task("leadsid1", "4", "in_progress", "m2")
        self.assertTrue(one(e.snap(FakeTmux([LEAD, alive, wk])), "%3")["task_in_progress"])

    def test_in_progress_tasks_counts_beside_open_tasks(self):
        # Mutation: count `pending` too -> the lead has 4; count the lead's list for every row -> m2 has 2.
        e = Env(self)
        e.record("%1", "leadsid1")
        e.record("%2", "m1")
        e.record("%3", "m2")
        wins = [LEAD, ("proj", "✦ alive", "%2", 101, "2.1.316", "/w", False), ("proj", "✦ m2", "%3", 102, "2.1.316", "/w", False),
                ("proj", "wk", "%4", 103, "2.1.316", "/w", True)]
        e.task("leadsid1", "1", "pending")
        e.task("leadsid1", "2", "in_progress", "alive")
        e.task("leadsid1", "3", "completed", "alive")
        e.task("leadsid1", "4", "pending", "m2")
        e.task("leadsid1", "5", "in_progress")
        s = e.snap(FakeTmux(wins))
        got = {p["pane"]: (p["open_tasks"], p["in_progress_tasks"]) for p in s["panes"]}
        self.assertEqual(got, {"%1": (4, 2), "%2": (1, 1), "%3": (1, 0), "%4": (0, 0)})

    def test_last_report_is_redacted_last_line(self):
        # Mutation: skip redact() -> the token value shows.
        e = Env(self)
        e.record("%1", "leadsid1")
        e.record("%2", "m1")
        e.transcript("leadsid1", "lead text")
        e.transcript("m1", "done\nGITHUB_TOKEN=abc ok\n\n")
        mate = ("proj", "✦ alive", "%2", 101, "2.1.316", "/w", False)
        bare = ("proj", "✦ bare", "%3", 102, "2.1.316", "/w", False)
        s = e.snap(FakeTmux([LEAD, mate, bare]))
        self.assertEqual(one(s, "%2")["last_report"], "GITHUB_TOKEN=*** ok")
        self.assertIsNone(one(s)["last_report"])
        self.assertIsNone(one(s, "%3")["last_report"])
        e.transcript("m1", "x" * 100 + " ghp_" + "a" * 36)   # redact first, then cut: a cut token no longer matches its shape
        self.assertEqual(one(e.snap(FakeTmux([LEAD, mate])), "%2")["last_report"], "x" * 100 + " ***")
        e.transcript("m1", "y" * 200)
        self.assertEqual(one(e.snap(FakeTmux([LEAD, mate])), "%2")["last_report"], "y" * 120)

    def test_awake_live(self):
        # Mutation: report True whenever awake.json exists -> the dead-pid case fails.
        e = Env(self)
        self.assertIs(e.snap(FakeTmux([LEAD]))["awake_live"], False)
        (e.state / "awake.json").write_text(json.dumps({"caffeinatePid": os.getpid()}))
        self.assertIs(e.snap(FakeTmux([LEAD]))["awake_live"], True)
        (e.state / "awake.json").write_text(json.dumps({"caffeinatePid": 2 ** 30}))
        self.assertIs(e.snap(FakeTmux([LEAD]))["awake_live"], False)

    def test_discord_fields(self):
        # Mutation: read a holder failure as not held -> the raising case is False.
        e = Env(self)
        calls = []

        def holder(answer):
            def ask(project):
                calls.append(project)
                if isinstance(answer, Exception):
                    raise answer
                return answer
            return ask

        s = e.snap(FakeTmux([LEAD]), holder=holder(""))
        self.assertEqual((s["discord_token"], s["discord_held"], calls), (False, None, []))
        e.token()
        s = e.snap(FakeTmux([LEAD]), holder=holder(""))
        self.assertEqual((s["discord_token"], s["discord_held"], calls), (True, False, ["proj"]))
        self.assertIs(e.snap(FakeTmux([LEAD]), holder=holder("4242 %9"))["discord_held"], True)
        self.assertIs(e.snap(FakeTmux([LEAD]), holder=holder(OSError("no zsh")))["discord_held"], True)
        calls.clear()
        chan = ps_line(100, 1, "claude --channels plugin:discord@claude-plugins-official")
        s = e.snap(FakeTmux([LEAD]), chan, holder=holder(""))
        self.assertEqual((s["discord_token"], s["discord_held"], calls), (True, None, []))

    def test_discord_holder_real_run(self):
        # the default holder, unpatched: dc_holder finds no server for a scratch state dir. A failed call would read as held.
        e = Env(self)
        e.token()
        self.assertIs(e.snap(FakeTmux([LEAD]))["discord_held"], False)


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


def win(window, pane, pid, thread=""):
    return ("proj", window, pane, pid, "2.1.316", "/w", False, thread)


class OwnerTest(unittest.TestCase):
    def test_role_order(self):
        e = Env(self)
        s = e.snap(FakeTmux([LEAD, win("idea-a", "%2", 101, "idea:a"), win("✦ m", "%3", 102, "idea:a"),
                             win("plain", "%4", 103)]))
        self.assertEqual({p["pane"]: p["role"] for p in s["panes"]}, {"%1": "lead", "%2": "thinker", "%3": "teammate"})
        self.assertEqual(one(s, "%2")["name"], "idea-a")

    def test_thread_field(self):
        e = Env(self)
        s = e.snap(FakeTmux([LEAD, win("idea-a", "%2", 101, "idea:a"), win("✦ m", "%3", 102, "idea:a")]))
        self.assertEqual([one(s, x)["thread"] for x in ("%1", "%2", "%3")], [None, "idea:a", None])

    def test_a_keyed_job_or_worker_window_is_not_a_thinker(self):
        e = Env(self)
        (e.state / "agents" / "proj-jobwin.zsh").write_text("cd x && ENGINE_JOB=j1 ENGINE_PROJECT=p claude\n")
        s = e.snap(FakeTmux([LEAD, ("proj", "jobwin", "%2", 101, "2.1.316", "/w", True, "idea:a"),
                             ("proj", "w1", "%3", 102, "2.1.316", "/w", True, "idea:a"), win("idea-a", "%4", 103, "idea:a")]))
        self.assertEqual([(one(s, x)["role"], one(s, x)["thread"]) for x in ("%2", "%3", "%4")],
                         [("job", None), ("worker", None), ("thinker", "idea:a")])

    def test_real_team_file_names_the_starter(self):
        e = Env(self)
        e.record("%1", FIXTURE_LEAD_SID)
        e.record("%493", "sid-rev7")
        e.team("session-9e7ffc1e", None, [], raw=TEAM_FIXTURE.read_text())
        s = e.snap(FakeTmux([LEAD, win("✦ rev7", "%493", 110)]))
        self.assertEqual(one(s, "%493")["owner"], "%1")
        self.assertEqual(one(s)["teammates"], ["rev7"])
        self.assertIsNone(one(s)["owner"])

    def test_lead_and_two_thinkers_each_list_their_own(self):
        e = Env(self)
        starters = (("%1", "claude", "sl", "ma"), ("%2", "idea-a", "sa", "mb"), ("%3", "idea-b", "sb", "mc"))
        wins = []
        for i, (pane, w, sid, mate) in enumerate(starters):
            e.record(pane, sid)
            mp = f"%{10 + i}"
            e.record(mp, f"sid-{mate}")
            e.team(f"t{i}", sid, [(mate, mp)])
            wins += [win(w, pane, 100 + i, "" if pane == "%1" else f"idea:{w[5:]}"), win(f"✦ {mate}", mp, 200 + i)]
        s = e.snap(FakeTmux(wins))
        self.assertEqual([one(s, x)["teammates"] for x in ("%1", "%2", "%3")], [["ma"], ["mb"], ["mc"]])
        self.assertEqual([one(s, x)["owner"] for x in ("%10", "%11", "%12")], ["%1", "%2", "%3"])

    def test_no_owner_without_a_usable_starter(self):
        cases = {
            "no team file": lambda e: None,
            "broken team file": lambda e: e.team("t", None, None, raw="{not json"),
            "starter session gone": lambda e: e.team("t", "gone-sid", [("ma", "%9")]),
            "name differs (pane id reused)": lambda e: e.team("t", "sl", [("other", "%9")]),
            "members is not a list": lambda e: e.team("t", None, None, raw='{"leadSessionId": "sl", "members": 5}'),
        }
        for label, setup in cases.items():
            with self.subTest(label):
                e = Env(self)
                e.record("%1", "sl")
                e.record("%9", "sid-ma")
                setup(e)
                s = e.snap(FakeTmux([LEAD, win("✦ ma", "%9", 109)]))
                self.assertIsNone(one(s, "%9")["owner"])
                self.assertEqual(one(s)["teammates"], ["ma"], "an unowned teammate stays on the lead's list")

    def test_owned_teammate_leaves_the_leads_list_for_its_thinker(self):
        e = Env(self)
        e.record("%1", "sl")
        e.record("%2", "sa")
        e.record("%9", "sid-ma")
        e.team("t", "sa", [("ma", "%9")])
        s = e.snap(FakeTmux([LEAD, win("idea-a", "%2", 101, "idea:a"), win("✦ ma", "%9", 109)]))
        self.assertEqual((one(s)["teammates"], one(s, "%2")["teammates"]), ([], ["ma"]))

    def test_no_thread_snapshot_only_gains_the_two_fields(self):
        e = Env(self)
        s = e.snap(FakeTmux([LEAD, ("proj", "✦ m", "%3", 102, "2.1.316", "/w", False)]))
        for p in s["panes"]:
            self.assertEqual((p["thread"], p["owner"]), (None, None))
