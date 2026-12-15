import contextlib
import io
import itertools
import os
import shlex
import shutil
import json
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import redirect_stderr
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import paneclass  # noqa: E402
import relay  # noqa: E402

SEP = paneclass.SEP


class FakeTmux:
    root = str(Path(tempfile.gettempdir()).resolve())  # an existing non-git dir

    def __init__(self):
        self.calls = []

    def __call__(self, *a, check=False):
        self.calls.append(a)
        if a[0] == "list-windows":
            return f"shell{SEP}2\nclaude{SEP}1\n"
        if a[0] == "list-panes":
            return "%5\n"
        if a[0] == "display":
            return self.root + "\n"
        if a[0] == "capture-pane":
            return "% claude-orchestrator 'Read /d.md'\nThe current directory no longer exists (it was deleted or moved).\n\n"
        return ""

    def names(self):
        return [c[0] for c in self.calls]


class RootTmux:
    """tmux stub for session_root: pane_current_path per pane id, session_path per session."""

    def __init__(self, panes, session_path="", active_path=""):
        self.panes, self.session_path, self.active_path = panes, session_path, active_path

    def __call__(self, *a, check=False):
        if a[0] == "list-windows":
            return f"shell{SEP}2\nclaude{SEP}1\n"
        if a[0] == "list-panes":
            return "%5\n"
        if a[0] == "display":
            target, fmt = a[-2], a[-1]
            if fmt == "#{session_path}":
                return self.session_path + "\n"
            if fmt == "#{pane_current_path}":
                return (self.panes[target] if target in self.panes else self.active_path) + "\n"
        return ""


def git(cwd, *args):
    subprocess.run(["git", "-C", str(cwd), "-c", "user.name=t", "-c", "user.email=t@t", *args],
                   check=True, capture_output=True)


def statuses(*seq):
    return mock.patch.object(paneclass, "pane_status", side_effect=[("claude", s) for s in seq])


class WaitTest(unittest.TestCase):
    def test_needs_two_in_a_row(self):
        sleeps = []
        with statuses("working", "ready", "working", "ready", "ready"):
            self.assertTrue(relay.wait_turn_end(FakeTmux(), "%5", sleep=sleeps.append))
        self.assertEqual(len(sleeps), 4)

    def test_new_spinner_keeps_waiting(self):
        rows = ["· Hyperspacing… (30s · ↓ 2.2k tokens)", "", "─" * 60, "❯ ", "─" * 60]
        calls = []

        def tmux(*a, check=False):
            calls.append(a)
            return f"2.1.316{paneclass.SEP}0\n" if a[0] == "display" else "\n".join(rows)

        clock = iter(range(0, 1000, 2))
        self.assertFalse(relay.wait_turn_end(tmux, "%5", cap=10, sleep=lambda s: None, clock=lambda: next(clock)))

    def test_times_out(self):
        clock = iter(range(0, 1000, 2))
        with statuses(*["working"] * 100):
            ok = relay.wait_turn_end(FakeTmux(), "%5", cap=10, sleep=lambda s: None, clock=lambda: next(clock))
        self.assertFalse(ok)


FIXTURES = Path(__file__).resolve().parent / "fixtures" / "relay"


def fixture_tmux(name):
    """tmux stub answering display and capture-pane from a real capture of the lead's pane."""
    text = (FIXTURES / name).read_text()

    def tmux(*a, check=False):
        return f"2.1.329{paneclass.SEP}0\n" if a[0] == "display" else text
    return tmux


class WaitRealCaptureTest(unittest.TestCase):
    """Real read-only captures of a Claude lead pane with a task list under its input box (fixtures/relay/README.md).
    mod_states is stubbed to {}: no agent-status file, so the screen decides."""

    def setUp(self):
        p = mock.patch.object(paneclass, "mod_states", return_value={})
        p.start()
        self.addCleanup(p.stop)

    def test_idle_lead_with_task_list_ends_the_wait(self):
        # mutation: drop "ready" from relay.ENDED, or let classify read the task list rows as a spinner -> False
        sleeps = []
        self.assertTrue(relay.wait_turn_end(fixture_tmux("idle-lead-tasklist.txt"), "%5", sleep=sleeps.append))
        self.assertEqual(len(sleeps), 1)

    def test_working_lead_keeps_waiting_until_the_cap(self):
        # mutation: make classify return ready for a claude pane whose footer shows `esc to interrupt` -> True
        clock = iter(range(0, 1000, 2))
        ok = relay.wait_turn_end(fixture_tmux("working-lead.txt"), "%5", cap=10, sleep=lambda s: None, clock=lambda: next(clock))
        self.assertFalse(ok)


class SessionRootTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name).resolve()
        self.repo = self.tmp / "repo"
        self.repo.mkdir()
        git(self.repo, "init", "-q")
        git(self.repo, "commit", "-q", "--allow-empty", "-m", "i")
        self.wt = self.repo / ".claude" / "worktrees" / "w1"
        git(self.repo, "worktree", "add", "-q", str(self.wt), "-b", "w1")
        self.plain = self.tmp / "plain"
        self.plain.mkdir()

    def root(self, tmux, **kw):
        return relay.session_root(tmux, "proj", **kw)

    def test_session_path_wins_over_pane_path(self):
        # the lead cd'd into a repo; the project is rooted at the session's start dir
        tmux = RootTmux({"%5": str(self.repo)}, session_path=str(self.plain))
        self.assertEqual(self.root(tmux), str(self.plain))

    def test_pane_path_ignored_for_active_window_too(self):
        tmux = RootTmux({"%5": str(self.wt)}, session_path=str(self.plain), active_path=str(self.repo))
        self.assertEqual(self.root(tmux), str(self.plain))

    def test_session_path_in_live_worktree_resolves_to_main_checkout(self):
        self.assertEqual(self.root(RootTmux({}, session_path=str(self.wt))), str(self.repo))

    def test_deleted_worktree_session_path_maps_to_main_checkout(self):
        git(self.repo, "worktree", "remove", "--force", str(self.wt))
        with mock.patch.dict(os.environ, {"HOME": str(self.plain)}):
            self.assertEqual(self.root(RootTmux({"%5": str(self.plain)}, session_path=str(self.wt))), str(self.repo))

    def test_gone_non_git_session_path_raises_folder_gone(self):   # mutation: return $HOME instead -> no raise
        gone = str(self.plain / "gone")
        with mock.patch.dict(os.environ, {"HOME": str(self.plain)}), self.assertRaises(relay.FolderGone) as cm:
            self.root(RootTmux({"%5": str(self.repo)}, session_path=gone))
        self.assertEqual(str(cm.exception), f"project folder is gone: {gone}")

    def test_session_subdir_resolves_to_main_checkout(self):
        self.assertEqual(self.root(RootTmux({}, session_path=str(self.repo / ".claude"))), str(self.repo))

    def test_session_path_that_is_a_git_repo_is_returned_unchanged(self):
        # a project rooted at $HOME which is itself a repo
        self.assertEqual(self.root(RootTmux({"%5": str(self.plain)}, session_path=str(self.repo))), str(self.repo))

    def test_non_git_session_path_is_returned_as_is(self):
        self.assertEqual(self.root(RootTmux({}, session_path=str(self.plain))), str(self.plain))

    def test_empty_session_path_raises_folder_gone(self):
        with mock.patch.dict(os.environ, {"HOME": str(self.plain)}), self.assertRaises(relay.FolderGone) as cm:
            self.root(RootTmux({"%5": "/gone"}, session_path=""))
        self.assertEqual(str(cm.exception), "project folder is gone: ")


TMUX_BIN = os.path.expanduser("~/.local/bin/tmux") if os.access(os.path.expanduser("~/.local/bin/tmux"), os.X_OK) else shutil.which("tmux")


@unittest.skipUnless(TMUX_BIN, "no tmux")
class RealTmuxSessionRootTest(unittest.TestCase):
    """session_root against a real scratch tmux server: the lead's pane moves, the session path stays."""

    def test_pane_cd_does_not_move_the_root(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        a, b = Path(tmp.name).resolve() / "A", Path(tmp.name).resolve() / "B"
        a.mkdir()
        b.mkdir()
        sock = f"relay-root-{os.getpid()}"

        def tmux(*args, check=False):
            r = subprocess.run([TMUX_BIN, "-L", sock, "-f", "/dev/null", *args], capture_output=True, text=True)
            if check and r.returncode:
                raise RuntimeError(r.stderr)
            return r.stdout

        self.addCleanup(lambda: tmux("kill-server"))
        # the pane process cd's like a lead does, then stays alive
        tmux("new-session", "-d", "-s", "proj", "-n", "claude", "-c", str(a), f"cd {b} && exec sleep 60", check=True)
        pane = tmux("list-panes", "-t", "=proj:claude", "-F", "#{pane_id}").split()[0]
        for _ in range(50):
            if tmux("display", "-p", "-t", pane, "#{pane_current_path}").strip() == str(b):
                break
            time.sleep(0.1)
        self.assertEqual(tmux("display", "-p", "-t", pane, "#{pane_current_path}").strip(), str(b))  # really diverged
        self.assertEqual(relay.session_root(tmux, "proj"), str(a))


class RespawnCommandTest(unittest.TestCase):
    """respawn-pane without a command re-runs the pane's old start command: pass a login shell explicitly."""

    class Rec:
        def __init__(self, default_shell=""):
            self.calls, self.default_shell = [], default_shell

        def __call__(self, *a, check=False):
            self.calls.append(a)
            return self.default_shell + "\n" if a[:3] == ("show-options", "-gv", "default-shell") else ""

    def respawn_call(self, rec):
        return [c for c in rec.calls if c[0] == "respawn-pane"][0]

    def test_respawn_pane_ends_with_the_tmux_default_shell_as_login_shell(self):
        rec = self.Rec("/bin/zsh")
        relay.respawn(rec, "%1", "/r", "p")
        self.assertEqual(self.respawn_call(rec), ("respawn-pane", "-k", "-t", "%1", "-c", "/r", "/bin/zsh", "-l"))

    def test_falls_back_to_SHELL_then_bin_sh(self):
        with mock.patch.dict(os.environ, {"SHELL": "/opt/x/fish"}):
            rec = self.Rec("")
            relay.respawn(rec, "%1", "/r")
            self.assertEqual(self.respawn_call(rec)[-2:], ("/opt/x/fish", "-l"))
        with mock.patch.dict(os.environ, {}, clear=True):
            rec = self.Rec("")
            relay.respawn(rec, "%1", "/r")
            self.assertEqual(self.respawn_call(rec)[-2:], ("/bin/sh", "-l"))

    def test_send_keys_still_follow_respawn(self):
        rec = self.Rec("/bin/zsh")
        relay.respawn(rec, "%1", "/r", "p")
        names = [c[0] for c in rec.calls if c[0] in ("respawn-pane", "send-keys")]
        self.assertEqual(names, ["respawn-pane", "send-keys", "send-keys"])
        self.assertEqual(rec.calls[-1], ("send-keys", "-t", "%1", "Enter"))


class RelayTest(unittest.TestCase):
    def test_relay_respawns_and_writes_lineage(self):
        fake = FakeTmux()
        with tempfile.TemporaryDirectory() as d, tempfile.TemporaryDirectory() as ld, statuses("idle", "idle", "ready", "ready"), \
                mock.patch.dict(os.environ, {"TC_LINEAGE": ld}):
            msg = relay.relay(fake, "proj", "/d.md", d, "OLD1", sleep=lambda s: None)
            lines = (Path(ld) / "proj.jsonl").read_text().splitlines()
            self.assertFalse((Path(d) / "lineage-proj.jsonl").exists())   # state_dir no longer decides the path
        self.assertIn("relayed", msg)
        self.assertEqual(len(lines), 1)
        rec = json.loads(lines[0])
        self.assertEqual((rec["old_session_id"], rec["doc"], rec["pane"]), ("OLD1", "/d.md", "%5"))
        rp = [c for c in fake.calls if c[0] == "respawn-pane"]
        sk = [c for c in fake.calls if c[0] == "send-keys"]
        self.assertEqual(rp[0], ("respawn-pane", "-k", "-t", "%5", "-c", fake.root, relay.login_shell(fake), "-l"))
        self.assertEqual(sk[0], ("send-keys", "-t", "%5", "-l", "--",
                                 f"cd -- {shlex.quote(fake.root)} && " + shlex.quote(relay.orchestrator())
                                 + " 'Read /d.md and continue from where the previous session left off.'"))
        self.assertEqual(sk[1], ("send-keys", "-t", "%5", "Enter"))
        # the session flags come from claude-orchestrator itself, never from the typed text
        self.assertNotIn("--settings", sk[0][-1])
        self.assertIn(" && " + shlex.quote(relay.orchestrator()) + " ", sk[0][-1])
        self.assertLess(fake.names().index("respawn-pane"), fake.names().index("send-keys"))

    def test_busy_leaves_pane_alone(self):
        fake = FakeTmux()
        clock = iter(range(0, 1000, 2))
        with tempfile.TemporaryDirectory() as d, tempfile.TemporaryDirectory() as ld, statuses(*["working"] * 100), \
                mock.patch.dict(os.environ, {"TC_LINEAGE": ld}):
            with self.assertRaises(RuntimeError):
                relay.relay(fake, "proj", "/d.md", d, "", cap=6, sleep=lambda s: None, clock=lambda: next(clock))
            self.assertFalse((Path(ld) / "proj.jsonl").exists())
        self.assertNotIn("respawn-pane", fake.names())

    def test_failed_start_retries_once_then_raises(self):
        fake = FakeTmux()
        seq = [("claude", "idle"), ("claude", "idle")] + [("shell", "idle")] * 100
        clock = itertools.count(0, 2)
        err = io.StringIO()
        with tempfile.TemporaryDirectory() as d, tempfile.TemporaryDirectory() as ld, redirect_stderr(err), \
                mock.patch.object(paneclass, "pane_status", side_effect=seq), mock.patch.dict(os.environ, {"TC_LINEAGE": ld}):
            with self.assertRaises(RuntimeError) as cm:
                relay.relay(fake, "proj", "/d.md", d, "OLD1", start_cap=4, sleep=lambda s: None, clock=lambda: next(clock))
            self.assertFalse((Path(ld) / "proj.jsonl").exists())   # no lineage for a lead that never started
        self.assertEqual(fake.names().count("respawn-pane"), 2)
        self.assertIn("did not start", str(cm.exception))
        self.assertIn("| The current directory no longer exists", str(cm.exception))
        self.assertIn("attempt 1", err.getvalue())

    def test_failed_start_recovers_on_retry(self):
        fake = FakeTmux()
        seq = [("claude", "idle"), ("claude", "idle"), ("shell", "idle"), ("shell", "idle"), ("claude", "ready"), ("claude", "ready")]
        clock = itertools.count(0, 2)
        with tempfile.TemporaryDirectory() as d, tempfile.TemporaryDirectory() as ld, redirect_stderr(io.StringIO()), \
                mock.patch.object(paneclass, "pane_status", side_effect=seq), mock.patch.dict(os.environ, {"TC_LINEAGE": ld}):
            msg = relay.relay(fake, "proj", "/d.md", d, "OLD1", start_cap=4, sleep=lambda s: None, clock=lambda: next(clock))
            lines = (Path(ld) / "proj.jsonl").read_text().splitlines()
        self.assertIn("relayed", msg)
        self.assertEqual(len(lines), 1)
        self.assertEqual(fake.names().count("respawn-pane"), 2)

    def test_wait_started_needs_two_non_shell_polls(self):
        seq = [("shell", "idle"), ("claude", "ready"), ("shell", "idle"), ("program", "running"), ("claude", "ready")]
        with mock.patch.object(paneclass, "pane_status", side_effect=seq) as ps:
            self.assertTrue(relay.wait_started(None, "%5", sleep=lambda s: None, clock=itertools.count(0, 0).__next__))
        self.assertEqual(ps.call_count, 5)

    def test_launch_line_cds_to_root_first(self):
        self.assertEqual(relay.launch_line("/a b", "go"), "cd -- '/a b' && " + shlex.quote(relay.orchestrator()) + " go")

    def test_main_failure_manual_line_cds_to_root(self):
        err = io.StringIO()
        with mock.patch.object(relay, "relay", side_effect=RuntimeError("boom")), \
                mock.patch.object(relay, "session_root", return_value="/r"), redirect_stderr(err):
            rc = relay.main(["--session", "proj", "--doc", "/d.md", "--state", "/tmp"])
        self.assertEqual(rc, 1)
        self.assertIn("\nmanual: cd -- /r && " + shlex.quote(relay.orchestrator()) + " 'Read /d.md", err.getvalue())

    def test_main_failure_prints_manual_command(self):
        err = io.StringIO()
        # session_root is mocked: unmocked it would call the real tmux on the default socket
        with mock.patch.object(relay, "relay", side_effect=RuntimeError("boom")), \
                mock.patch.object(relay, "session_root", side_effect=RuntimeError("no session")), redirect_stderr(err):
            rc = relay.main(["--session", "proj", "--doc", "/d.md", "--state", "/tmp"])
        self.assertEqual(rc, 1)
        self.assertIn(shlex.quote(relay.orchestrator()) + " 'Read /d.md", err.getvalue())


class SessionForPaneTest(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.d, True)
        (self.d / "home" / "sessions").mkdir(parents=True)
        (self.d / "state" / "agent-status").mkdir(parents=True)

    def sess(self, name, tmux, sid, upd):
        (self.d / "home" / "sessions" / name).write_text(json.dumps({"sessionId": sid, "tmux": tmux, "updatedAt": upd}))

    def got(self, pane="%5"):
        return relay.session_for_pane(pane, str(self.d / "home"), str(self.d / "state"))

    def test_newest_updated_at_for_the_pane(self):
        self.sess("a.json", "proj:@1.%5", "OLD", 100)
        self.sess("b.json", "proj:@1.%5", "NEW", 200)
        self.sess("c.json", "other:@2.%6", "ELSE", 900)
        self.assertEqual(self.got(), "NEW")

    def test_pane_id_must_match_whole_not_a_suffix(self):
        self.sess("a.json", "proj:@1.%45", "WRONG", 100)
        self.assertEqual(self.got(), "")

    def test_falls_back_to_fresh_agent_status(self):
        (self.d / "state" / "agent-status" / "S1.json").write_text(json.dumps(
            {"session_id": "S1", "pane": "%5", "state": "ready", "updatedAt": time.time()}))
        self.assertEqual(self.got(), "S1")

    def test_stale_agent_status_is_ignored(self):
        (self.d / "state" / "agent-status" / "S1.json").write_text(json.dumps(
            {"session_id": "S1", "pane": "%5", "state": "ready", "updatedAt": time.time() - 600}))
        self.assertEqual(self.got(), "")

    def test_sessions_beat_agent_status(self):
        self.sess("a.json", "proj:@1.%5", "FROMSESS", 100)
        (self.d / "state" / "agent-status" / "S1.json").write_text(json.dumps(
            {"session_id": "S1", "pane": "%5", "state": "ready", "updatedAt": time.time()}))
        self.assertEqual(self.got(), "FROMSESS")

    def test_none(self):
        self.assertEqual(self.got(), "")


def put_session(home, name, sid, pane="%5", started=0, updated=None):
    d = Path(home) / "sessions"
    d.mkdir(parents=True, exist_ok=True)
    (d / f"{name}.json").write_text(json.dumps({"sessionId": sid, "tmux": f"proj:@1.{pane}", "startedAt": started,
                                                "updatedAt": started if updated is None else updated}))


def put_marker(state, sid):
    (Path(state) / "remote").mkdir(parents=True, exist_ok=True)
    (Path(state) / "remote" / sid).write_text("1\n")


def now_ms():
    return int(time.time() * 1000)


class SessionStartedAfterTest(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.home, True)

    def test_newest_entry_of_the_pane_started_after_t0(self):
        put_session(self.home, "a", "S1", started=10_000)
        put_session(self.home, "b", "S2", started=20_000)
        put_session(self.home, "c", "S3", pane="%6", started=30_000)
        self.assertEqual(relay.session_started_after("%5", self.home, 5_000), "S2")

    def test_one_second_of_slack_before_t0(self):
        put_session(self.home, "a", "S1", started=9_500)
        self.assertEqual(relay.session_started_after("%5", self.home, 10_000), "S1")

    def test_older_entry_of_the_old_session_is_not_the_successor(self):   # mutation: drop the startedAt filter -> returns OLD
        put_session(self.home, "a", "OLD", started=1_000, updated=99_000)
        self.assertEqual(relay.session_started_after("%5", self.home, 50_000), "")

    def test_pane_id_must_match_whole(self):
        put_session(self.home, "a", "S1", pane="%15", started=20_000)
        self.assertEqual(relay.session_started_after("%5", self.home, 0), "")

    def test_missing_or_broken_files_give_empty(self):
        self.assertEqual(relay.session_started_after("%5", self.home, 0), "")
        (Path(self.home) / "sessions").mkdir()
        (Path(self.home) / "sessions" / "x.json").write_text("{nope")
        self.assertEqual(relay.session_started_after("%5", self.home, 0), "")


class AwaitNewSessionTest(unittest.TestCase):
    def test_polls_int_cap_over_poll_times_with_the_callers_sleep(self):
        home = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, home, True)
        sleeps = []
        self.assertEqual(relay.await_new_session("%5", home, 0, sleep=sleeps.append), "")
        self.assertEqual(len(sleeps), 30)
        self.assertEqual(set(sleeps), {1.0})

    def test_returns_as_soon_as_the_entry_appears(self):
        home = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, home, True)
        sleeps = []

        def sleep(s):
            sleeps.append(s)
            if len(sleeps) == 3:
                put_session(home, "n", "NEW", started=10_000)
        self.assertEqual(relay.await_new_session("%5", home, 0, sleep=sleep), "NEW")
        self.assertEqual(len(sleeps), 3)


class CarryRemoteTest(unittest.TestCase):
    def setUp(self):
        self.state = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.state, True)

    def new(self, sid):
        return Path(self.state) / "remote" / sid

    def test_copies_when_old_exists_and_new_does_not(self):
        put_marker(self.state, "old-1")
        self.assertTrue(relay.carry_remote(self.state, "old-1", "new_2"))
        self.assertEqual(self.new("new_2").read_text(), "1\n")
        self.assertTrue(self.new("old-1").exists())

    def test_no_old_marker_copies_nothing(self):
        (Path(self.state) / "remote").mkdir()
        self.assertFalse(relay.carry_remote(self.state, "old", "new"))
        self.assertFalse(self.new("new").exists())

    def test_same_id_copies_nothing(self):
        put_marker(self.state, "same")
        self.assertFalse(relay.carry_remote(self.state, "same", "same"))

    def test_existing_new_marker_is_kept(self):
        put_marker(self.state, "old")
        self.new("new").write_text("keep\n")
        self.assertFalse(relay.carry_remote(self.state, "old", "new"))
        self.assertEqual(self.new("new").read_text(), "keep\n")

    def test_ids_must_be_plain(self):
        put_marker(self.state, "old")
        for bad in ("../x", "a/b", "", "a b"):
            self.assertFalse(relay.carry_remote(self.state, "old", bad), bad)
            self.assertFalse(relay.carry_remote(self.state, bad, "new"), bad)
        self.assertFalse((Path(self.state) / "x").exists())

    def test_oserror_returns_false(self):
        put_marker(self.state, "old")
        with mock.patch.object(shutil, "copy2", side_effect=OSError("disk")):
            self.assertFalse(relay.carry_remote(self.state, "old", "new"))


class RelayCarriesRemoteTest(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.d, True)
        self.home, self.state, self.lin = self.d / "home", self.d / "state", self.d / "lin"
        self.home.mkdir()
        self.state.mkdir()
        env = mock.patch.dict(os.environ, {"TC_LINEAGE": str(self.lin), "TC_STATE": str(self.state)})
        env.start()
        self.addCleanup(env.stop)

    def run_relay(self, old_id="OLD", new_after_sleeps=6, new_id="NEW"):
        n = [0]

        def sleep(s):
            n[0] += 1
            if new_id and n[0] == new_after_sleeps:
                put_session(self.home, "new", new_id, started=now_ms() + 5_000)
        err = io.StringIO()
        with statuses("idle", "idle", "ready", "ready"), redirect_stderr(err):
            msg = relay.relay(FakeTmux(), "proj", "/d.md", str(self.state), old_id, sleep=sleep, home=str(self.home))
        return msg, err.getvalue()

    def test_marker_copied_to_the_successor(self):
        put_session(self.home, "old", "OLD", started=1_000)
        put_marker(self.state, "OLD")
        msg, err = self.run_relay()
        self.assertEqual((self.state / "remote" / "NEW").read_text(), "1\n")
        self.assertIn("relay: remote marker carried to NEW", err)
        self.assertIn("relayed", msg)
        rec = json.loads((self.lin / "proj.jsonl").read_text().splitlines()[0])
        self.assertEqual(rec["old_session_id"], "OLD")

    def test_old_id_read_from_the_pane_when_not_given(self):
        put_session(self.home, "old", "OLD", started=1_000)
        put_marker(self.state, "OLD")
        self.run_relay(old_id="")
        self.assertTrue((self.state / "remote" / "NEW").exists())

    def test_no_old_marker_copies_nothing(self):
        put_session(self.home, "old", "OLD", started=1_000)
        _, err = self.run_relay()
        self.assertFalse((self.state / "remote" / "NEW").exists())
        self.assertNotIn("remote marker", err)

    def test_new_id_equal_to_old_copies_nothing(self):
        put_marker(self.state, "OLD")
        _, err = self.run_relay(new_id="OLD")
        self.assertEqual(os.listdir(self.state / "remote"), ["OLD"])
        self.assertNotIn("remote marker", err)

    def test_no_session_entry_within_the_cap_still_relays(self):
        put_marker(self.state, "OLD")
        msg, err = self.run_relay(new_id=None)
        self.assertIn("relayed", msg)
        self.assertEqual(os.listdir(self.state / "remote"), ["OLD"])
        self.assertTrue((self.lin / "proj.jsonl").exists())


class FolderGoneRefusalTest(unittest.TestCase):
    """A gone, non-git start path: relay refuses before any respawn (spec restart-recovery §5)."""
    def setUp(self):
        self.d = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.d, True)
        self.gone = str(self.d / "gone")
        self.env = mock.patch.dict(os.environ, {"HOME": str(self.d), "SHELL": "/bin/zsh"}); self.env.start(); self.addCleanup(self.env.stop)

    def test_relay_refuses_without_waiting_or_respawning(self):   # mutation: move session_root after the wait -> wait_turn_end called
        fake = FakeTmux(); fake.root = self.gone
        with mock.patch.object(relay, "wait_turn_end") as wait, self.assertRaises(relay.FolderGone) as cm:
            relay.relay(fake, "proj", "/d.md", str(self.d), "OLD1", sleep=lambda s: None)
        self.assertEqual(str(cm.exception), f"project folder is gone: {self.gone}")
        wait.assert_not_called()
        self.assertNotIn("respawn-pane", fake.names())

    def test_relay_cli_exits_1_with_the_message(self):
        fake = FakeTmux(); fake.root = self.gone
        err = io.StringIO()
        with mock.patch.object(paneclass, "tmux_runner", return_value=fake), contextlib.redirect_stderr(err):
            rc = relay.main(["--session", "proj", "--doc", "/d.md", "--state", str(self.d)])
        self.assertEqual(rc, 1)
        self.assertIn(f"relay failed: project folder is gone: {self.gone}", err.getvalue())
        self.assertNotIn("respawn-pane", fake.names())


if __name__ == "__main__":
    unittest.main()
