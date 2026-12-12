"""board/restore.py: the engine of an unfinished queue is started again after a restart (spec section 11, Task 12).
Recorder tests drive do_restore through the Cfg seams; one test runs the real bin/tmux-ctl on a scratch tmux server with
a stub node; one reads the real restore snapshot and executes nothing. Python 3.9 syntax only (launchd runs /usr/bin/python3)."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import restore  # noqa: E402
from test_restore_tick import Base, Sh  # noqa: E402
import test_restore as tr  # noqa: E402

REPO = Path(__file__).resolve().parent.parent.parent


class EngineSh(Sh):
    """`engine status --unfinished --project X` answers by self.unfinished (project -> rc, default 1); `engine start` by self.start_rc."""

    def __init__(self):
        Sh.__init__(self)
        self.unfinished = {}
        self.start_rc = {}

    def __call__(self, cmd, env=None, cwd=None):
        line = " ".join(cmd)
        if "engine status --unfinished" in line:
            self.calls.append((list(cmd), env, cwd))
            return self.unfinished.get(cmd[cmd.index("--project") + 1], 1), ""
        if "engine start" in line:
            self.calls.append((list(cmd), env, cwd))
            return self.start_rc.get(cmd[cmd.index("--session") + 1], 0), "engine started"
        return Sh.__call__(self, cmd, env, cwd)


class Resume(Base):
    def setUp(self):
        Base.setUp(self)
        self.sh = EngineSh()
        self.proj_b = self.root / "beta"
        self.proj_b.mkdir()
        for d in (self.proj_a, self.proj_b):   # an engine is started only in a folder that is its own git toplevel
            subprocess.run(["git", "init", "-q", str(d)], check=True)

    def snap(self, *projects, **kw):
        d = {"boot": 1, "saved_at": 1.0, "restored": False, "awake": None, "projects": list(projects)}
        d.update(kw)
        return d

    def test_unfinished_queue_without_lead_starts_the_engine_and_no_lead(self):
        self.sh.unfinished["alpha"] = 0
        res = self.run_restore(self.snap(self.project(lead=False)))
        dev = self.sh.find("/dev")
        self.assertEqual(len(dev), 1)
        self.assertEqual(dev[0][1].get("DEV_NO_LEAD"), "1")
        self.assertEqual(dev[0][1].get("DEV_NO_ENGINE"), "1")   # restore starts the engine itself, to report it
        self.assertNotIn("DEV_CLAUDE_CMD", dev[0][1])
        starts = self.sh.find("engine start")
        self.assertEqual([c for c, _, _ in starts], [["/ctl", "engine", "start", "--session", "alpha"]])
        self.assertEqual(starts[0][2], str(self.proj_a))
        self.assertEqual(self.sh.find("/orch"), [])
        self.assertEqual(res["alpha"]["engine"], "resumed")
        self.assertIn("alpha: engine start ok", self.log())

    # Mutation: "put up in ENGINE_UP" -> an awake on call.
    def test_finished_queue_starts_the_engine_without_awake(self):
        res = self.run_restore(self.snap(self.project("beta", self.proj_b, lead=False)))
        self.assertEqual(len(self.sh.find("engine status --unfinished --project beta")), 1)
        self.assertEqual([c for c, _, _ in self.sh.find("engine start")], [["/ctl", "engine", "start", "--session", "beta"]])
        self.assertEqual(res["beta"]["engine"], "up")
        self.assertEqual(self.sh.find("awake on"), [])

    # Mutation: "start the engine for any folder" -> an engine start call that records the outer repo (a git $HOME).
    def test_folder_that_is_not_its_git_toplevel_starts_no_engine(self):
        outer = self.root / "outer"
        plain = outer / "plain"
        plain.mkdir(parents=True)
        subprocess.run(["git", "init", "-q", str(outer)], check=True)
        loose = self.root / "loose"
        loose.mkdir()
        self.sh.unfinished.update({"plain": 0, "loose": 0})
        res = self.run_restore(self.snap(self.project("plain", plain, lead=False), self.project("loose", loose, lead=False)))
        self.assertEqual([res[n]["status"] for n in ("plain", "loose")], ["restored", "restored"])
        self.assertEqual(self.sh.find("engine start"), [])
        self.assertEqual(self.sh.find("awake on"), [])
        for n in ("plain", "loose"):
            self.assertNotIn("engine", res[n])
            self.assertNotIn("error", res[n])

    def test_failing_engine_start_is_one_failure_and_others_restore(self):
        self.sh.unfinished.update({"alpha": 0, "beta": 0})
        self.sh.start_rc["alpha"] = 1
        res = self.run_restore(self.snap(self.project(lead=False), self.project("beta", self.proj_b, lead=False)))
        self.assertEqual(res["alpha"]["status"], "restored")
        self.assertEqual(res["alpha"]["error"], "engine start: engine started")
        self.assertNotIn("engine", res["alpha"])
        self.assertEqual(res["beta"]["engine"], "resumed")
        self.assertNotIn("error", res["beta"])

    def test_exit_4_is_already_running_and_counts_as_success(self):
        self.sh.unfinished["alpha"] = 0
        self.sh.start_rc["alpha"] = 4
        res = self.run_restore(self.snap(self.project(lead=False)))
        self.assertEqual(res["alpha"]["engine"], "already running")
        self.assertNotIn("error", res["alpha"])

    def test_awake_rearmed_once_for_two_resumed_projects(self):
        self.sh.unfinished.update({"alpha": 0, "beta": 0})
        self.run_restore(self.snap(self.project(lead=False), self.project("beta", self.proj_b, lead=False)))
        self.assertEqual([c for c, _, _ in self.sh.find("awake on")], [["/ctl", "awake", "on", "--queue", "--lid"]])

    def test_awake_not_added_when_the_snapshot_already_rearms_it(self):
        self.sh.unfinished["alpha"] = 0
        self.run_restore(self.snap(self.project(lead=False), awake={"queue": True, "lid": False, "project": None}))
        self.assertEqual([c for c, _, _ in self.sh.find("awake on")], [["/ctl", "awake", "on", "--queue"]])

    # Mutation: "the awake rule runs only when the snapshot has no awake" -> no fallback call after a failed re-arm.
    def test_awake_fallback_when_the_snapshot_awake_could_not_be_rearmed(self):
        self.sh.unfinished["alpha"] = 0
        awake = {"queue": False, "lid": True, "project": "alpha"}   # a lead-pid hold; the engine-only project has no lead pid
        res = self.run_restore(self.snap(self.project(lead=False), awake=awake))
        calls = [c for c, _, _ in self.sh.find("awake on")]
        self.assertEqual(calls, [["/ctl", "awake", "on", "--queue", "--lid"]])
        self.assertIn("awake: no lead pid to watch", res["alpha"].get("error", "") + self.log())

    def test_no_awake_fallback_when_the_snapshot_awake_was_rearmed(self):
        self.sh.unfinished["alpha"] = 0
        self.run_restore(self.snap(self.project(lead=False), awake={"queue": True, "lid": True, "project": None}))
        self.assertEqual([c for c, _, _ in self.sh.find("awake on")], [["/ctl", "awake", "on", "--queue", "--lid"]])

    def test_no_engine_no_awake(self):
        self.run_restore(self.snap(self.project(lead=False)))
        self.assertEqual(self.sh.find("awake on"), [])

    def test_report_names_engine_resumed(self):
        self.sh.unfinished["alpha"] = 0
        (self.home / ".").mkdir(exist_ok=True)
        pidfile = Path(os.environ["TC_STATE"]) / "discord" / "alpha" / "bridge.pid"
        pidfile.parent.mkdir(parents=True)
        pidfile.write_text("99")
        self.alive.add(99)
        self.run_restore(self.snap(self.project(lead=False, bridge=True)))
        sends = self.sh.find("discord send")
        self.assertEqual(len(sends), 1)
        self.assertIn("no lead · engine resumed · bridge", " ".join(sends[0][0]))

    def test_project_name_is_the_feed_key_not_the_folder(self):
        other = self.root / "folder-name"
        subprocess.run(["git", "init", "-q", str(other)], check=True)
        self.sh.unfinished["grp"] = 0
        self.sh.dev_makes = lambda path: "grp"
        self.run_restore(self.snap(self.project("grp", other, lead=False)))
        self.assertEqual(len(self.sh.find("engine status --unfinished --project grp")), 1)
        self.assertEqual([c[-1] for c, _, _ in self.sh.find("engine start")], ["grp"])


class EngineOnlySnapshot(tr.Base):
    """A session with no claude window but an `engine` window in <project>-bg is in the snapshot, with no lead."""

    # Mutation: "skip every session without a claude window" -> the project is missing from the snapshot.
    def test_engine_window_without_claude_window_is_a_project_without_lead(self):
        fake = tr.Fake(sessions=tr.sess(("alpha", "", "/p/alpha", ""), ("alpha-bg", "", "/p/alpha", "1"), ("idle", "", "/p/idle", "")),
                       panes=tr.panes(("alpha", "zsh", "%1", "10"), ("alpha-bg", "engine", "%2", "11"), ("idle", "zsh", "%3", "12")))
        snap = self.snap(fake)
        self.assertEqual([p["name"] for p in snap["projects"]], ["alpha"])
        p = self.proj(snap, "alpha")
        self.assertIsNone(p["lead"])
        self.assertEqual(p["path"], "/p/alpha")

    def test_claude_window_still_gives_its_lead(self):
        fake = tr.Fake(sessions=tr.sess(("alpha", "", "/p/alpha", ""), ("alpha-bg", "", "/p/alpha", "1")),
                       panes=tr.panes(("alpha", "claude", "%1", "10"), ("alpha-bg", "engine", "%2", "11")),
                       ps=tr.ps((10, 1, "zsh"), (20, 10, "claude --model opus")))
        self.assertIsNotNone(self.proj(self.snap(fake), "alpha")["lead"])


class RealSnapshot(unittest.TestCase):
    """Read-only: the engine selection over the real restore snapshot, with a recorder that executes nothing.
    (It drives _resume_engine directly, project by project, not do_restore.)"""

    def test_one_status_call_per_existing_project(self):
        snap = restore.load(restore.restore_dir())
        if not snap:
            print("real snapshot: none at %s, 0 projects" % restore.restore_dir())
            return
        calls = []

        def sh(cmd, env=None, cwd=None):
            calls.append((list(cmd), cwd))
            return (1 if "status" in cmd else 0), ""   # no queue unfinished; the start is recorded only
        projects = snap.get("projects") or []
        existing = [p for p in projects if p.get("path") and os.path.isdir(p["path"])]
        cfg = restore.Cfg(sh=sh, ctl=["/ctl"])
        opened = {}
        for p in existing:
            opened[p["name"]] = p["name"]
            restore._resume_engine("/nonexistent", cfg, p, p["name"], p["path"], {}, [], opened)
        status = [c for c, _ in calls if "status" in c]

        def toplevel(path):
            r = subprocess.run(["git", "-C", path, "rev-parse", "--show-toplevel"], capture_output=True, text=True)
            return r.returncode == 0 and os.path.samefile(r.stdout.strip(), path)
        repos = [p for p in existing if toplevel(p["path"])]
        print("real snapshot: %d projects, %d with a folder, %d git toplevels, %d status calls" % (len(projects), len(existing), len(repos), len(status)))
        self.assertEqual(len(status), len(repos))
        self.assertEqual(len([c for c, _ in calls if "start" in c]), len(repos))


@unittest.skipUnless(sys.platform == "darwin" and shutil.which("tmux") and shutil.which("git"), "needs tmux and git")
class Scratch(unittest.TestCase):
    """The real bin/tmux-ctl on a scratch tmux server with a stub node on PATH."""

    def run_case(self, unfinished, real_dev=False):
        """real_dev: the real bin/dev opens the project and starts the tmux server; else both sessions exist already."""
        root = tempfile.mkdtemp(prefix="re", dir="/tmp")
        self.addCleanup(shutil.rmtree, root, True)
        sock = "re%d" % os.getpid()
        proj = os.path.join(root, "proj")
        subprocess.run(["git", "init", "-q", proj], check=True)
        subprocess.run(["git", "-C", proj, "-c", "user.email=a@b", "-c", "user.name=a", "commit", "-q", "--allow-empty", "-m", "i"], check=True)
        stubs = os.path.join(root, "bin")
        os.makedirs(stubs)
        answer, log = os.path.join(root, "unfinished"), os.path.join(root, "node.log")
        if unfinished:
            Path(answer).write_text("1")
        node = Path(stubs) / "node"
        node.write_text('#!/bin/sh\necho "$@" >> "%s"\ncase "$*" in *"status --unfinished"*) [ -e "%s" ]; exit $?;; *--preflight*) exit 0;; esac\nsleep 30\n' % (log, answer))
        node.chmod(0o755)
        state = os.path.join(root, "state")
        os.makedirs(os.path.join(state, "restore"))
        tmuxbin = shutil.which("tmux")
        env = {"PATH": stubs + ":" + os.environ["PATH"], "HOME": root, "TC_STATE": state, "TC_ENGINE_DIR": os.path.join(root, "eng"),
               "TMUX_TMPDIR": os.environ.get("TMUX_TMPDIR", "/tmp"), "TMUX_DASH_TMUX_ARGS": "-L %s -f /dev/null" % sock, "TC_LAYOUT": "/usr/bin/true"}
        tm = [tmuxbin, "-L", sock, "-f", "/dev/null"]
        self.addCleanup(lambda: subprocess.run(tm + ["kill-server"], capture_output=True, env={**os.environ, **env}))
        full = {**os.environ, **env}
        full.pop("TMUX", None)
        full.pop("DEV_NO_ENGINE", None)
        if not real_dev:
            subprocess.run(tm + ["new-session", "-d", "-s", "proj", "-c", proj], check=True, env=full)
            subprocess.run(tm + ["new-session", "-d", "-s", "proj-bg", "-c", proj], check=True, env=full)
            subprocess.run(tm + ["set-option", "-t", "=proj-bg:", "@tc_bg", "1"], env=full)
        cfg = restore.Cfg(tmux=tm[:3], ctl=[str(REPO / "bin" / "tmux-ctl")], dash_ctl=["/usr/bin/true"], orch="/usr/bin/true",
                          dev=str(REPO / "bin" / "dev") if real_dev else "/usr/bin/true", home=root)
        old = dict(os.environ)
        os.environ.clear()
        os.environ.update(full)
        self.addCleanup(lambda: (os.environ.clear(), os.environ.update(old)))
        os.environ["TC_RESTORE_ROUTE"] = "/usr/bin/true"
        d = Path(state) / "restore"
        snap = {"boot": 1, "saved_at": 1.0, "restored": False, "awake": None,
                "projects": [{"name": "proj", "path": proj, "lead": None, "bridge": False}]}
        res = restore.do_restore(d, snap, cfg)
        wins = subprocess.run(tm + ["list-windows", "-a", "-F", "#{session_name}:#{window_name}"], capture_output=True, text=True, env=full).stdout.split()
        print("scratch run (unfinished=%s, real_dev=%s): looked at %d windows: %s" % (unfinished, real_dev, len(wins), wins))
        self.server_env = subprocess.run(tm + ["show-environment", "-g"], capture_output=True, text=True, env=full).stdout.splitlines()
        return res, wins, log

    def test_unfinished_gives_an_engine_window_and_no_claude_window(self):
        res, wins, log = self.run_case(True)
        self.assertEqual(res["proj"].get("engine"), "resumed", res)
        self.assertIn("proj-bg:engine", wins)
        self.assertFalse([w for w in wins if w.endswith(":claude")], wins)

    def test_finished_gives_an_engine_window_that_is_up(self):
        res, wins, log = self.run_case(False)
        self.assertEqual(res["proj"].get("engine"), "up", res)
        self.assertIn("proj-bg:engine", wins)
        self.assertFalse([w for w in wins if w.endswith(":claude")], wins)

    # Mutation: "restore lets dev start the engine" -> "already running". "dev keeps DEV_NO_ENGINE for the server" -> in its env.
    def test_real_dev_leaves_the_engine_start_to_restore(self):
        res, wins, log = self.run_case(True, real_dev=True)
        self.assertEqual(res["proj"]["status"], "restored", res)
        self.assertEqual(res["proj"].get("engine"), "resumed", res)
        self.assertIn("proj-bg:engine", wins)
        self.assertGreater(len(self.server_env), 0)
        self.assertEqual([v for v in self.server_env if v.startswith("DEV_NO_ENGINE")], [])


if __name__ == "__main__":
    unittest.main()
