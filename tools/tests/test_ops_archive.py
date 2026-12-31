"""tools/ops_archive.py on temp state folders only. Every run gets a temp HOME and TC_STATE and a stub tmux (one test uses a
real tmux server on its own socket)."""
import contextlib
import importlib.util
import io
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

SCRIPT = Path(__file__).resolve().parents[1] / "ops_archive.py"
TOKEN = "MTAx.dummy.ARCHIVE-TOKEN-DUMMY"
PASTED = "MTAy.dummy.PASTED-TOKEN-DUMMY"
CODE = "4/dummy-SIGNIN-CODE"
DIFF = "+++ DIFF-BODY-DUMMY"
EVIDENCE_KEYS = ["branch", "findings", "project", "repo", "sha", "spec", "target", "task", "tests", "text", "ts", "verdict"]
EVIDENCE = {"project": "alpha", "task": "t1", "spec": "spec-x", "branch": "b", "target": "main", "repo": "/r", "tests": "ok",
            "verdict": "approve", "findings": [], "ts": 1, "sha": "a" * 40, "text": "TEXT-BODY-DUMMY",
            "files": [{"path": "f", "add": 1, "del": 0}], "diffs": {"f": DIFF}}


def put(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content if isinstance(content, str) else json.dumps(content), encoding="utf-8")
    old = time.time() - 3 * 86400
    os.utime(path, (old, old))


def tree(root):
    """Every path under root; a file with its bytes and mtime, so that a rewrite of the same bytes shows too."""
    return {str(p.relative_to(root)): ((p.read_bytes(), p.stat().st_mtime_ns) if p.is_file() else None) for p in sorted(root.rglob("*"))}


def alive(pid):
    r = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True)
    return r.returncode == 0 and not r.stdout.strip().startswith("Z")


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="oa-")).resolve()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.state = self.tmp / "state"
        self.old = self.state / "discord" / "_ops"
        self.shared = self.state / "discord" / "_shared"
        self.main = self.tmp / "main"
        (self.main / "board").mkdir(parents=True)
        self.sessions = self.tmp / "sessions"
        self.sessions.write_text("")
        self.calls = self.tmp / "tmux-calls"
        stub = self.tmp / "tmux"
        stub.write_text(f'#!/bin/sh\nprintf "%s\\n" "$*" >> "{self.calls}"\ncat "{self.sessions}"\n')
        stub.chmod(0o755)
        self.env = {"HOME": str(self.tmp / "home"), "TC_STATE": str(self.state), "PATH": os.environ["PATH"],
                    "TC_TMUX": str(stub), "TMUX_DASH_TMUX_ARGS": "-L oa-stub"}
        self.output = ""

    def run_script(self, *args):
        r = subprocess.run([sys.executable, str(SCRIPT), *args], env=self.env, capture_output=True, text=True, timeout=60)
        self.output += r.stdout + r.stderr
        return r

    def start(self, code, *args):
        p = subprocess.Popen([sys.executable, "-c", code, *args], stdout=subprocess.PIPE, text=True)
        self.addCleanup(p.stdout.close)
        self.addCleanup(p.wait)
        self.addCleanup(p.kill)
        return p

    def load_script(self):
        spec = importlib.util.spec_from_file_location("ops_archive", SCRIPT)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod

    def run_in_process(self, mod, *args):
        """(exit code, output) of the loaded script, so a test can make one of its calls fail."""
        out = io.StringIO()
        with mock.patch.dict(os.environ, self.env, clear=True), contextlib.redirect_stdout(out):
            rc = mod.main(list(args))
        self.output += out.getvalue()
        return rc, out.getvalue()

    def token_holders(self):
        return [p.name for p in self.state.rglob("*") if p.is_file() and TOKEN.encode() in p.read_bytes()]

    def ops_folder(self):
        put(self.old / ".env", f"DISCORD_BOT_TOKEN={TOKEN}\n")
        put(self.old / "bridge.json", {"user": "U1"})
        put(self.old / "access.json", {"allowFrom": ["U1"]})
        put(self.old / "np-token" / "1-00000000.tok", PASTED)
        put(self.old / "gauth-pending.json", {"alpha": {"code": CODE, "url_ts": time.time()}, "beta": {"url_ts": time.time()}})
        put(self.old / "ideas" / "state.lock", "")
        put(self.old / "ideas" / "answered.json", {"bridge": "alpha", "answered": True})
        put(self.old / "ideas" / "open.json", {"bridge": "beta", "answered": False})
        put(self.old / "evidence" / "alpha-t1.json", EVIDENCE)

    def assert_nothing_secret_printed(self):
        for value in (TOKEN, PASTED, CODE, DIFF, "TEXT-BODY-DUMMY"):
            self.assertEqual(self.output.count(value), 0, "a file content reached the output")


class Check(Base):
    def project(self, name, bot=True, channel=True, bridge=True):
        d = self.state / "discord" / name
        d.mkdir(parents=True, exist_ok=True)
        if bot:
            put(d / ".env", f"DISCORD_BOT_TOKEN={TOKEN}\n")
        if channel:
            put(d / "bridge.json", {"channel": "C1"})
        if bridge:
            p = self.start("import time; time.sleep(60)", "bridge.js", str(d))
            put(d / "bridge.pid", str(p.pid))

    def test_a_bot_without_a_channel_fails_with_its_bridge_running(self):
        self.project("alpha", channel=False)
        self.sessions.write_text("alpha::\n")
        r = self.run_script("check")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("  alpha: no channel", r.stdout.splitlines())

    def test_reports_and_changes_nothing(self):
        self.ops_folder()
        self.project("alpha")
        self.project("beta", bot=False, channel=False, bridge=False)
        self.project("my.dotted")
        self.project("gone", bridge=False)  # no tmux session: not a running project
        put(self.state / "newproject" / "np1.json", {"name": "np1", "done": False})
        put(self.state / "newproject" / "np2.json", {"name": "np2", "done": True})
        p = self.start("import time; time.sleep(60)", "bridge.js", str(self.old), "--ops")
        put(self.old / "bridge.pid", str(p.pid))
        self.sessions.write_text("alpha::\nbeta::\nmy_dotted::\nalpha-bg::1\nview:alpha:\n")
        before = tree(self.state)
        self.assertEqual(self.run_script("check", "--dry-run").returncode, 1)
        self.assertEqual(tree(self.state), before)
        self.calls.unlink()
        r = self.run_script("check")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertEqual(r.stdout.splitlines(), [
            "projects with a tmux session: 3",
            "  beta: no channel, bridge not running (no bot)",
            "open Google sign-ins: 2 (alpha, beta)",
            "unfinished /new-project setups: 1 (np1)",
            f"old bridge PID: {p.pid}",
        ])
        self.assertEqual(tree(self.state), before)
        self.assertEqual([c.split()[2] for c in self.calls.read_text().splitlines()], ["list-sessions"])
        self.assertTrue(alive(p.pid))
        self.assert_nothing_secret_printed()

    def test_nothing_open_exits_0(self):
        self.project("alpha")
        put(self.state / "newproject" / "np2.json", {"name": "np2", "done": True})
        put(self.old / "gauth-pending.json", {})
        self.sessions.write_text("alpha::\n")
        r = self.run_script("check")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_an_open_sign_in_exits_1(self):
        for folder in (self.old, self.shared):
            with self.subTest(folder=folder.name):
                put(folder / "gauth-pending.json", {"alpha": {"url_ts": time.time() - 500}})
                r = self.run_script("check")
                self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
                self.assertIn("open Google sign-ins: 1 (alpha)\n", r.stdout)
                (folder / "gauth-pending.json").unlink()

    def test_a_sign_in_past_its_window_is_not_open(self):
        put(self.old / "gauth-pending.json", {"alpha": {"url_ts": time.time() - 700}, "beta": {}, "gamma": {"url_ts": "junk"}})
        r = self.run_script("check")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("open Google sign-ins: 0\n", r.stdout)

    def test_an_unreadable_sign_in_file_exits_1(self):
        put(self.old / "gauth-pending.json", "{not json")
        r = self.run_script("check")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("open Google sign-ins: unknown", r.stdout)

    def test_an_unfinished_setup_exits_1(self):
        put(self.state / "newproject" / "np1.json", {"name": "np1", "done": False})
        r = self.run_script("check")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("unfinished /new-project setups: 1 (np1)\n", r.stdout)

    def test_a_bot_without_a_running_bridge_exits_1(self):
        self.project("alpha", bridge=False)
        put(self.state / "discord" / "alpha" / "bridge.pid", "999999")
        self.sessions.write_text("alpha::\n")
        r = self.run_script("check", "--dry-run")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("  alpha: bridge not running\n", r.stdout)
        self.assertIn("old bridge PID: none\n", r.stdout)

    def test_a_tmux_that_fails_exits_1(self):
        stub = Path(self.env["TC_TMUX"])
        stub.write_text("#!/bin/sh\necho 'protocol version mismatch' >&2\nexit 1\n")
        r = self.run_script("check")
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("cannot list the tmux sessions", r.stdout)

    @unittest.skipUnless(shutil.which("tmux"), "no tmux")
    def test_lists_the_sessions_of_a_real_tmux_server(self):
        args = ["-f", "/dev/null", "-L", f"oa-real-{os.getpid()}"]
        del self.env["TC_TMUX"]
        self.env["TMUX_DASH_TMUX_ARGS"] = " ".join(args)
        tmux = shutil.which("tmux")
        self.env["TC_TMUX"] = tmux
        clean = {"HOME": self.env["HOME"], "PATH": self.env["PATH"]}
        r = self.run_script("check")   # no server on that socket yet: no projects, not a failure
        self.assertEqual((r.returncode, r.stdout.splitlines()[0]), (0, "projects with a tmux session: 0"), r.stdout + r.stderr)
        subprocess.run([tmux, *args, "new-session", "-d", "-s", "alpha", "sleep 60"], env=clean, check=True)
        sock = subprocess.run([tmux, *args, "display-message", "-p", "#{socket_path}"], env=clean, capture_output=True,
                              text=True, check=True).stdout.strip()
        self.addCleanup(Path(sock).unlink, missing_ok=True)   # runs after kill-server
        self.addCleanup(subprocess.run, [tmux, *args, "kill-server"], env=clean, capture_output=True)
        r = self.run_script("check")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(r.stdout.splitlines()[:2], ["projects with a tmux session: 1", "  alpha: no channel, bridge not running (no bot)"])


class Copy(Base):
    def test_brings_ideas_and_evidence_without_the_diff(self):
        self.ops_folder()
        r = self.run_script("copy")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(r.stdout.splitlines(), [
            "ideas: 2 new, 0 updated, 0 unchanged, 0 kept, 0 unreadable",
            "evidence: 1 new, 0 updated, 0 unchanged, 0 kept, 0 unreadable",
        ])
        self.assertEqual(sorted(tree(self.shared)), [".ops-copy.json", "evidence", "evidence/alpha-t1.json", "ideas",
                                                     "ideas/answered.json", "ideas/open.json"])
        got = json.loads((self.shared / "evidence" / "alpha-t1.json").read_text())
        self.assertEqual(sorted(got), EVIDENCE_KEYS)
        self.assertEqual(got, {k: EVIDENCE[k] for k in EVIDENCE_KEYS})
        self.assertEqual(stat.S_IMODE(self.shared.stat().st_mode), 0o700)
        self.assert_nothing_secret_printed()

    def test_a_second_copy_takes_new_and_changed_files(self):
        self.ops_folder()
        self.run_script("copy")
        put(self.old / "ideas" / "open.json", {"bridge": "beta", "answered": True})
        put(self.old / "ideas" / "third.json", {"bridge": "alpha"})
        r = self.run_script("copy")
        self.assertIn("ideas: 1 new, 1 updated, 1 unchanged, 0 kept, 0 unreadable\n", r.stdout)
        self.assertTrue(json.loads((self.shared / "ideas" / "open.json").read_text())["answered"])

    def test_a_second_copy_keeps_a_newer_target(self):
        self.ops_folder()
        self.run_script("copy")
        put(self.shared / "ideas" / "open.json", {"mine": 1})      # the new code changed it
        (self.shared / "ideas" / "answered.json").unlink()         # and closed this one
        put(self.old / "ideas" / "open.json", {"bridge": "beta", "answered": True})
        for _ in range(2):
            r = self.run_script("copy")
            self.assertIn("ideas: 0 new, 0 updated, 0 unchanged, 2 kept, 0 unreadable\n", r.stdout)
        self.assertEqual(json.loads((self.shared / "ideas" / "open.json").read_text()), {"mine": 1})
        self.assertFalse((self.shared / "ideas" / "answered.json").exists())

    def test_a_target_the_copy_never_wrote_is_kept(self):
        self.ops_folder()
        put(self.shared / "ideas" / "open.json", {"mine": 1})
        r = self.run_script("copy")
        self.assertIn("ideas: 1 new, 0 updated, 0 unchanged, 1 kept, 0 unreadable\n", r.stdout)
        self.assertEqual(json.loads((self.shared / "ideas" / "open.json").read_text()), {"mine": 1})

    def test_an_unreadable_evidence_file_is_counted_and_not_copied(self):
        put(self.old / "evidence" / "alpha-bad.json", "{not json " + DIFF)
        r = self.run_script("copy")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("evidence: 0 new, 0 updated, 0 unchanged, 0 kept, 1 unreadable\n", r.stdout)
        self.assertFalse((self.shared / "evidence" / "alpha-bad.json").exists())
        self.assert_nothing_secret_printed()

    def test_a_copy_that_fails_part_way_keeps_the_hashes_of_what_it_wrote(self):
        self.ops_folder()
        mod = self.load_script()
        write = mod.write_private

        def fail_on_evidence(target, data):
            if target.parent.name == "evidence":
                raise OSError("disk full")
            write(target, data)

        with mock.patch.object(mod, "write_private", fail_on_evidence):
            rc, out = self.run_in_process(mod, "copy")
        self.assertEqual(rc, 1, out)
        put(self.old / "ideas" / "open.json", {"bridge": "beta", "answered": True})
        r = self.run_script("copy")
        self.assertIn("ideas: 0 new, 1 updated, 1 unchanged, 0 kept, 0 unreadable\n", r.stdout)

    def test_dry_run_writes_nothing(self):
        self.ops_folder()
        before = tree(self.state)
        r = self.run_script("copy", "--dry-run")
        self.assertIn("ideas: 2 new", r.stdout)
        self.assertEqual(tree(self.state), before)
        self.run_script("copy")                                    # now with a _shared/ and a hash file
        put(self.old / "ideas" / "open.json", {"bridge": "beta", "answered": True})
        put(self.old / "ideas" / "third.json", {"bridge": "alpha"})
        before = tree(self.state)
        r = self.run_script("copy", "--dry-run")
        self.assertIn("ideas: 1 new, 1 updated, 1 unchanged, 0 kept, 0 unreadable\n", r.stdout)
        self.assertEqual(tree(self.state), before)


class Archive(Base):
    def archive(self, *extra):
        return self.run_script("archive", "--main", str(self.main), *extra)

    def archived(self):
        return sorted((self.state / "archive").glob("ops-*"))

    def test_archive_refuses_on_the_old_code(self):
        self.ops_folder()
        put(self.main / "board" / "discord_ops.py", "")
        before = tree(self.state)
        for extra in ((), ("--dry-run",)):
            r = self.archive(*extra)
            self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
            self.assertIn("discord_ops.py", r.stdout)
        self.assertEqual(tree(self.state), before)

    def test_archive_refuses_a_main_that_is_no_checkout(self):
        self.ops_folder()
        before = tree(self.state)
        r = self.run_script("archive", "--main", str(self.tmp / "nowhere"))
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertEqual(tree(self.state), before)

    def test_archive_moves_the_folder_and_says_where(self):
        self.ops_folder()
        r = self.archive()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        [dest] = self.archived()
        self.assertRegex(dest.name, r"^ops-\d{4}-\d{2}-\d{2}$")
        self.assertIn(f"archived to {dest}\n", r.stdout)
        self.assertFalse(self.old.exists())
        self.assertEqual(stat.S_IMODE(dest.stat().st_mode), 0o700)
        self.assertEqual(sorted(tree(dest)), ["access.json", "bridge.json", "evidence", "evidence/alpha-t1.json", "ideas",
                                              "ideas/answered.json", "ideas/open.json", "ideas/state.lock"])
        self.assertTrue((self.shared / "evidence" / "alpha-t1.json").exists())

    def test_the_token_is_not_archived(self):
        self.ops_folder()
        put(self.old / ".env.bak", f"DISCORD_BOT_TOKEN={TOKEN}\n")
        put(self.old / "bridge.log", f"login with {TOKEN}\n")
        r = self.archive()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        holders = [p.name for p in self.state.rglob("*") if p.is_file() and any(v.encode() in p.read_bytes() for v in (TOKEN, PASTED, CODE))]
        self.assertEqual(holders, [])
        self.assert_nothing_secret_printed()

    def test_a_delete_that_fails_leaves_no_token_in_the_archive_of_the_next_run(self):
        self.ops_folder()
        put(self.old / ".env.bak", f"DISCORD_BOT_TOKEN={TOKEN}\n")
        put(self.old / "bridge.log", f"login with {TOKEN}\n")
        mod = self.load_script()
        unlink = Path.unlink

        def fail_on_the_copy(p, *a, **kw):
            if p.name == ".env.bak":
                raise PermissionError("locked")
            unlink(p, *a, **kw)

        with mock.patch.object(Path, "unlink", fail_on_the_copy):
            rc, out = self.run_in_process(mod, "archive", "--main", str(self.main))
        self.assertEqual(rc, 1, out)
        self.assertEqual(self.archived(), [])
        r = self.archive()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(self.token_holders(), [])
        self.assert_nothing_secret_printed()

    def test_a_bridge_that_the_pid_file_does_not_name_stops_the_archive(self):
        for pid_file in (None, "999999", "named-and-a-second"):
            with self.subTest(pid_file=pid_file):
                self.ops_folder()
                (self.old / "bridge.pid").unlink(missing_ok=True)
                code = "import time; print('up', flush=True); time.sleep(60)"
                procs = [self.start(code, "bridge.js", str(self.old), "--ops")]
                if pid_file == "named-and-a-second":
                    procs.append(self.start(code, "bridge.js", str(self.old), "--ops"))
                    put(self.old / "bridge.pid", str(procs[1].pid))
                elif pid_file:
                    put(self.old / "bridge.pid", pid_file)
                for p in procs:
                    p.stdout.readline()
                before = tree(self.state)
                for extra in (("--dry-run",), ()):
                    r = self.archive(*extra)
                    self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
                    self.assertIn(f"refused: bridge.pid does not name the bridge.js that runs on the old folder (PID {procs[0].pid})", r.stdout)
                self.assertEqual(tree(self.state), before)
                for p in procs:
                    self.assertIsNone(p.poll())
                    p.kill()
                    p.wait()

    def test_dry_run_changes_nothing(self):
        self.ops_folder()
        p = self.start("import time; time.sleep(60)", "bridge.js", str(self.old), "--ops")
        put(self.old / "bridge.pid", str(p.pid))
        before = tree(self.state)
        r = self.archive("--dry-run")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn(f"would stop the old bridge (PID {p.pid})", r.stdout)
        self.assertIn("would delete: gauth-pending.json, np-token, .env", r.stdout)
        self.assertEqual(tree(self.state), before)
        self.assertTrue(alive(p.pid))
        self.assert_nothing_secret_printed()

    def test_a_second_archive_has_nothing_to_do(self):
        self.ops_folder()
        self.archive()
        before = tree(self.state)
        for args in (("archive", "--main", str(self.main)), ("copy",)):
            r = self.run_script(*args)
            self.assertEqual((r.returncode, r.stdout), (0, "nothing to do\n"))
        self.assertEqual(tree(self.state), before)

    def test_a_second_folder_of_the_same_day_gets_its_own_archive(self):
        self.ops_folder()
        self.archive()
        self.ops_folder()
        r = self.archive()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(len(self.archived()), 2)

    def test_the_old_bridge_is_stopped(self):
        self.ops_folder()
        p = self.start("import time; print('up', flush=True); time.sleep(60)", "/x/bridge.js", str(self.old), "--ops")
        p.stdout.readline()
        put(self.old / "bridge.pid", str(p.pid))
        r = self.archive()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn(f"stopped the old bridge (PID {p.pid})\n", r.stdout)
        self.assertEqual(p.wait(timeout=10), -15)

    def test_a_foreign_pid_is_not_stopped(self):
        foreign = [["sleep", "60"],
                   [sys.executable, "-c", "import time; time.sleep(60)", "bridge.js", str(self.old) + "-other"],
                   [sys.executable, "-c", "import time; time.sleep(60)", "other.js", str(self.old)]]
        for argv in foreign:
            with self.subTest(argv=argv[0:1] + argv[-2:]):
                self.ops_folder()
                p = subprocess.Popen(argv)
                self.addCleanup(p.wait)
                self.addCleanup(p.kill)
                put(self.old / "bridge.pid", str(p.pid))
                r = self.archive()
                self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
                self.assertIsNone(p.poll())
                self.assertFalse(self.old.exists())

    def test_a_bridge_that_stays_stops_the_archive(self):
        self.ops_folder()
        p = self.start("import signal, time; signal.signal(signal.SIGTERM, signal.SIG_IGN); print('up', flush=True); time.sleep(60)",
                       "bridge.js", str(self.old), "--ops")
        p.stdout.readline()
        put(self.old / "bridge.pid", str(p.pid))
        mod = self.load_script()
        self.assertEqual(mod.STOP_WAIT_S, 10)
        mod.STOP_WAIT_S = 1
        before = tree(self.old)
        rc, out = self.run_in_process(mod, "archive", "--main", str(self.main))
        self.assertEqual(rc, 1, out)
        self.assertIn("still runs", out)
        self.assertEqual(tree(self.old), before)
        self.assertEqual(self.archived(), [])


if __name__ == "__main__":
    unittest.main()
