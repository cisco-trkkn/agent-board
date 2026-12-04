# tier: fast
"""Overview fields for the stall watch (spec docs/superpowers/specs/2026-11-26-stall-watch-design.md D1, D5): each agent's
spinner sample and Bash-child flag, and the queue standstill's task and branch fingerprints."""
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import overview  # noqa: E402

NOW = 1_800_000_000.0
CLAUDE = "/Users/u/.local/share/claude/versions/2.1.332 --agent-id rev@t --agent-name rev"
BASH = "/bin/zsh -c source /Users/u/.claude/shell-snapshots/snapshot-zsh-1.sh && eval 'npm test' < /dev/null"


def ps(*lines):
    return overview.parse_ps("\n".join(lines) + "\n")


TEAMMATE_IDLE = ps(f"  500     1  16:00:00  1:10.00 {CLAUDE}",
                   "  510   500  16:00:00  0:00.08 node /Users/u/.claude/plugins/cache/discord/discord-mcp-stub.js")
TEAMMATE_BASH = ps(f"  500     1  16:00:00  1:10.00 {CLAUDE}", f"  600   500     07:00  0:00.01 {BASH}",
                   "  700   600     07:00  0:05.00 node /usr/local/bin/npm test")
LEAD_BASH = ps("  400     1  16:00:00  0:01.00 -zsh", "  401   400  16:00:00  1:00.00 claude --model opus",
               f"  402   401     02:00  0:00.01 {BASH}")


def session(spinner=(True, "21.0k"), pid=500):
    pane = {"id": "%9", "index": 0, "title": "", "command": "2.1.332", "path": "/p", "active": True, "kind": "claude",
            "status": "working", "preview": [], "spinner": list(spinner), "pid": pid}
    return {"name": "p", "path": "/p", "windows": [{"index": 2, "name": "✦ rev", "panes": [pane]}]}


class AgentSampleTest(unittest.TestCase):
    def agent(self, procs, **kw):
        return overview.agents(session(**kw), {}, NOW, lambda: procs)[0]

    def test_live_spinner_with_no_bash_child(self):
        a = self.agent(TEAMMATE_IDLE)
        # mutation: count the MCP server as a tool child (any child of claude) -> tool_child True, this fails
        self.assertEqual((a["spinner"], a["tokens"], a["tool_child"]), (True, "21.0k", False))

    def test_a_bash_tool_shell_is_a_tool_child(self):
        # mutation: tool_child returns False always -> this fails
        self.assertIs(self.agent(TEAMMATE_BASH)["tool_child"], True)

    def test_the_lead_layout_zsh_then_claude(self):
        a = overview.agents(session(pid=400), {}, NOW, lambda: LEAD_BASH)[0]
        # mutation: look only at the pane root's own children -> the zsh root has no Bash child, False, this fails
        self.assertIs(a["tool_child"], True)

    def test_unknown_without_a_sample_or_pid(self):
        self.assertIsNone(self.agent({})["tool_child"])          # ps failed: _once gives {}
        self.assertIsNone(self.agent(TEAMMATE_IDLE, pid=None)["tool_child"])
        self.assertIsNone(overview.agents(session(), {}, NOW)[0]["tool_child"])   # no procs getter

    def test_unknown_when_no_claude_is_recognised_under_the_pane_pid(self):
        shell_only = ps("  400     1  16:00:00  0:01.00 -zsh", f"  402   400     02:00  0:00.01 {BASH}")
        other_node = ps("  400     1  16:00:00  0:01.00 -zsh", "  401   400  16:00:00  1:00.00 node /usr/local/bin/some-wrapper")
        for procs in (shell_only, other_node):
            # mutation: answer False without a recognised claude -> an unknown process tree reads flat, this fails
            self.assertIsNone(overview.agents(session(pid=400), {}, NOW, lambda: procs)[0]["tool_child"])

    def test_the_lead_layout_without_a_bash_child_is_false(self):
        idle = ps("  400     1  16:00:00  0:01.00 -zsh", "  401   400  16:00:00  1:00.00 claude --model opus")
        self.assertIs(overview.agents(session(pid=400), {}, NOW, lambda: idle)[0]["tool_child"], False)

    def test_no_live_spinner_skips_the_sample(self):
        calls = []
        a = overview.agents(session(spinner=(False, None)), {}, NOW, lambda: calls.append(1) or TEAMMATE_IDLE)[0]
        self.assertEqual((a["spinner"], a["tokens"], a["tool_child"], calls), (False, None, None, []))

    def test_the_pane_limit_is_carried(self):
        s = session()
        s["windows"][0]["panes"][0]["limit"] = "Nov 28 at 1pm (America/New_York)"
        # mutation: leave "limit" out of the agent entry -> the watch never holds; this fails
        self.assertEqual(overview.agents(s, {}, NOW)[0]["limit"], "Nov 28 at 1pm (America/New_York)")
        self.assertIsNone(overview.agents(session(), {}, NOW)[0]["limit"])

    def test_a_pane_without_a_sample_reads_not_live(self):
        s = session()
        del s["windows"][0]["panes"][0]["spinner"]
        self.assertEqual(overview.agents(s, {}, NOW)[0]["spinner"], False)


def view(*tasks, active=True):
    return {"name": "plan", "active": active, "tasks": list(tasks)}


def task(i, subject, status, owner="", queue=False):
    return {"id": str(i), "subject": subject, "status": status, "owner": owner, "state": "", "queue": queue}


QUEUED = (task(1, "Plan & run: d.md", "in_progress", queue=True),)


class ProgressTest(unittest.TestCase):
    def test_tasks_digest_follows_status_owner_and_new_tasks(self):
        a = overview.progress(view(*QUEUED, task(2, "x", "pending")), None, None)
        b = overview.progress(view(*QUEUED, task(2, "x", "blocked")), None, None)
        c = overview.progress(view(*QUEUED, task(2, "x", "pending", owner="rev")), None, None)
        d = overview.progress(view(*QUEUED, task(2, "x", "pending"), task(3, "y", "pending")), None, None)
        self.assertEqual(len({a["tasks"], b["tasks"], c["tasks"], d["tasks"]}), 4)
        self.assertEqual(a, overview.progress(view(*QUEUED, task(2, "x", "pending")), None, None))

    def test_heads_digest_and_a_failing_git(self):
        h1 = overview.progress(view(), "/p", lambda root: "abc refs/heads/main\n")["heads"]
        h2 = overview.progress(view(), "/p", lambda root: "abd refs/heads/main\n")["heads"]
        self.assertNotEqual(h1, h2)
        self.assertIsNone(overview.progress(view(), "/p", lambda root: (_ for _ in ()).throw(OSError("no git")))["heads"])
        self.assertIsNone(overview.progress(view(), "/p", None)["heads"])

    def test_record_has_progress_only_in_queue_mode(self):
        def rec(v):
            with tempfile.TemporaryDirectory() as td, mock.patch("overview.planview.view", return_value=v):
                return overview.record({"name": "p", "path": td}, [], NOW, home=Path(td), state_dir=Path(td),
                                       tmux=lambda *a, check=False: "", th=overview.usage.DEFAULT_ALERTS, spend=None,
                                       activity={}, mods={}, heads=lambda root: "abc refs/heads/main\n")
        self.assertIsNone(rec(view(task(2, "x", "pending")))["progress"])
        p = rec(view(*QUEUED))["progress"]
        # mutation: record() calls progress(view, root, None) (heads not passed on) -> heads None, this fails
        self.assertIsNotNone(p["heads"])


if __name__ == "__main__":
    unittest.main()
