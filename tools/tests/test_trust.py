"""tmux-ctl trust [--remove] <dir> (tools/lib/trust.py): spec 2026-11-25-engine-worker-trust D2, A1.

Isolation: every call gets a scratch TC_CLAUDE_JSON and HOME, so the real ~/.claude.json is never read or
written, and TC_TMUX=/usr/bin/false with a scratch TC_STATE, so bin/tmux-ctl never reaches a tmux server
or the real state dir.
"""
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
import threading
import unittest
from unittest import mock

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.realpath(__file__))))
CTL = os.path.join(REPO, "bin", "tmux-ctl")
HELPER = os.path.join(REPO, "tools", "lib", "trust.py")
SEED = {"numStartups": 3, "projects": {"/other": {"allowedTools": ["x"], "hasTrustDialogAccepted": False}},
        "oauthAccount": {"k": "v"}}
DROP = ("TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "TC_SESSION", "TC_CLAUDE_JSON", "TC_TRUST_TRACE",
        "GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE")


def load_helper():
    spec = importlib.util.spec_from_file_location("tc_trust", HELPER)
    module = importlib.util.module_from_spec(spec)
    with mock.patch.object(sys, "dont_write_bytecode", True):
        spec.loader.exec_module(module)
    return module


class TrustCase(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory(prefix="tc-trust-test-")
        self.addCleanup(d.cleanup)
        self.tmp = os.path.realpath(d.name)
        self.home = self.mkdir("home")
        self.file = os.path.join(self.tmp, "claude.json")
        self.seed()
        self.env = {k: v for k, v in os.environ.items() if k not in DROP}
        self.env.update({
            "TC_CLAUDE_JSON": self.file, "HOME": self.home, "TC_STATE": os.path.join(self.tmp, "state"),
            "TC_TMUX": "/usr/bin/false", "AGENT_BOARD_TMUX_SOCKET": "tc-trust-test",
            "GIT_CEILING_DIRECTORIES": self.tmp, "GIT_CONFIG_NOSYSTEM": "1",
        })

    def mkdir(self, *parts):
        p = os.path.join(self.tmp, *parts)
        os.makedirs(p, exist_ok=True)
        return p

    def seed(self, data=SEED):
        with open(self.file, "w") as f:
            json.dump(data, f)
        os.chmod(self.file, 0o644)

    def put(self, path, text):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as f:
            f.write(text)

    def stub_path(self, name, script):
        bin_dir = self.mkdir(name)
        self.put(os.path.join(bin_dir, "git"), script)
        os.chmod(os.path.join(bin_dir, "git"), 0o755)
        return bin_dir

    def raw(self, path=None):
        with open(path or self.file, "rb") as f:
            return f.read()

    def data(self, path=None):
        return json.loads(self.raw(path))

    def git(self, cwd, *args):
        subprocess.run(["git", "-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.invalid",
                        "-c", "protocol.file.allow=always", *args],
                       env=self.env, check=True, capture_output=True)

    def repo(self, name="my repo", commit=False):
        p = self.mkdir(name)
        self.git(p, "init", "-q")
        if commit:
            self.git(p, "commit", "-q", "--allow-empty", "-m", "init")
        return p

    def run_trust(self, *args, **env):
        e = dict(self.env, **env)
        for k in [k for k, v in e.items() if v is None]:
            del e[k]
        # the seam itself: nothing here may point outside the scratch dir
        self.assertTrue(os.path.realpath(e["HOME"]).startswith(self.tmp))
        self.assertTrue(e.get("TC_CLAUDE_JSON", self.tmp).startswith(self.tmp))
        return subprocess.run([CTL, "trust", *args], env=e, cwd=self.tmp, capture_output=True, text=True,
                              timeout=60)

    def ok(self, *args, **env):
        r = self.run_trust(*args, **env)
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout


class TrustTest(TrustCase):
    def test_sets_only_the_key(self):
        root = self.repo()
        out = self.ok(root)
        self.assertEqual(out, f"trusted {root}\n")
        data = self.data()
        self.assertEqual(data["projects"].pop(root), {"hasTrustDialogAccepted": True})
        self.assertEqual(data, SEED)
        self.assertEqual(stat.S_IMODE(os.stat(self.file).st_mode), 0o600)
        self.assertEqual(sorted(os.listdir(self.tmp)), ["claude.json", "home", "my repo", "state"])

    def test_existing_entry_keys_kept(self):
        root = self.repo()
        for old in ({"allowedTools": ["y"]}, {"allowedTools": ["y"], "hasTrustDialogAccepted": False}):
            self.seed({"projects": {root: old}})
            self.ok(root)
            self.assertEqual(self.data()["projects"][root],
                             {"allowedTools": ["y"], "hasTrustDialogAccepted": True})

    def test_second_call_already_trusted(self):
        root = self.repo()
        self.ok(root)
        before, ino = self.raw(), os.stat(self.file).st_ino
        self.assertEqual(self.ok(root), f"already trusted {root}\n")
        self.assertEqual(self.raw(), before)
        self.assertEqual(os.stat(self.file).st_ino, ino)

    def test_works_outside_tmux(self):
        self.assertNotIn("TMUX", list(self.env))
        r = self.run_trust(self.repo())
        self.assertEqual((r.returncode, r.stderr), (0, ""))

    def test_missing_file_created(self):
        os.unlink(self.file)
        root = self.repo()
        self.assertEqual(self.ok(root), f"trusted {root}\n")
        self.assertEqual(self.data(), {"projects": {root: {"hasTrustDialogAccepted": True}}})
        self.assertEqual(stat.S_IMODE(os.stat(self.file).st_mode), 0o600)

    def test_home_is_the_default_location(self):
        os.unlink(self.file)
        root = self.repo()
        self.ok(root, TC_CLAUDE_JSON=None)
        default = os.path.join(self.home, ".claude.json")
        self.assertEqual(self.data(default), {"projects": {root: {"hasTrustDialogAccepted": True}}})
        self.assertFalse(os.path.exists(self.file))

    def test_symlinked_claude_json_keeps_the_link(self):
        link = os.path.join(self.mkdir("elsewhere"), "claude.json")
        os.symlink(self.file, link)
        root = self.repo()
        self.ok(root, TC_CLAUDE_JSON=link)
        self.assertTrue(os.path.islink(link))
        self.assertIn(root, self.data()["projects"])

    def test_usage_errors(self):
        root = self.repo()
        self.put(os.path.join(self.tmp, "afile"), "x")
        before = self.raw()
        for args in ((), ("--remove",), (os.path.join(self.tmp, "nope"),), (os.path.join(self.tmp, "afile"),),
                     (root, root), (root, "--remove"), ("",)):
            r = self.run_trust(*args)
            self.assertEqual(r.returncode, 2, args)
            self.assertIn("usage: tmux-ctl trust [--remove] <dir>", r.stderr, args)
        self.assertEqual(self.raw(), before)

    def tmux_calls(self, *args, **env):
        """Run trust with a TC_TMUX that logs its calls; returns them."""
        log, stub = os.path.join(self.tmp, "tmux.log"), os.path.join(self.tmp, "tmux-stub")
        self.put(stub, f'#!/bin/sh\necho "$@" >> "{log}"\nexit 1\n')
        os.chmod(stub, 0o755)
        self.run_trust(*args, TC_TMUX=stub, **env)
        if not os.path.exists(log):
            return []
        calls = self.raw(log).decode().splitlines()
        os.unlink(log)
        return calls

    def test_outside_tmux_never_calls_tmux(self):
        root = self.repo()
        for args in ((root,), (root,), ("--remove", root), ()):
            self.assertEqual(self.tmux_calls(*args), [], args)
        # the stub is the tmux that tmux-ctl would use: inside "a tmux" it is called
        self.assertNotEqual(self.tmux_calls(root, TMUX=os.path.join(self.tmp, "sock") + ",1,0"), [])

    def test_help_line(self):
        r = subprocess.run([CTL, "help"], env=self.env, capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("tmux-ctl trust [--remove] <dir>", r.stdout)
        # the help range still reaches the header's last command line
        self.assertIn("tmux-ctl metrics <sub>", r.stdout)


class RootTest(TrustCase):
    def assert_trusts(self, arg, root, **env):
        self.seed()
        self.assertEqual(self.ok(arg, **env), f"trusted {root}\n")
        self.assertEqual(sorted(self.data()["projects"]), sorted(["/other", root]))

    def test_worktree_resolves_to_main(self):
        root = self.repo(commit=True)
        wt = os.path.join(self.tmp, "wt")
        self.git(root, "worktree", "add", "-q", wt, "-b", "b")
        self.assert_trusts(wt, root)

    def test_subfolder_resolves_to_repo_root(self):
        root = self.repo()
        self.assert_trusts(self.mkdir("my repo", "a", "b"), root)

    def test_plain_folder_is_itself(self):
        folder = self.mkdir("plain folder")
        self.assert_trusts(folder, folder)

    def test_symlinked_dir_resolves(self):
        root = self.repo()
        plain = self.mkdir("plain")
        for name, target in (("link", root), ("plainlink", plain)):
            os.symlink(target, os.path.join(self.tmp, name))
            self.assert_trusts(os.path.join(self.tmp, name), target)

    def test_relative_dir_resolves(self):
        root = self.repo()
        self.assert_trusts("my repo", root)

    def test_submodule_is_its_own_root(self):
        sub = self.repo("subsrc", commit=True)
        root = self.repo(commit=True)
        self.git(root, "submodule", "add", "-q", sub, "dep")
        self.assert_trusts(os.path.join(root, "dep"), os.path.join(root, "dep"))

    def test_git_env_does_not_redirect_the_root(self):
        root, other = self.repo(), self.repo("other")
        self.assert_trusts(root, root, GIT_DIR=os.path.join(other, ".git"), GIT_WORK_TREE=other)

    def test_home_refused(self):
        homelink = os.path.join(self.tmp, "homelink")
        os.symlink(self.home, homelink)
        before = self.raw()
        for arg, home in ((self.home, self.home), (self.home, homelink), (homelink, self.home)):
            for flags in ((), ("--remove",)):
                r = self.run_trust(*flags, arg, HOME=home)
                self.assertEqual(r.returncode, 2, (arg, home, flags, r.stderr))
                self.assertIn(f"refusing to trust {self.home}", r.stderr)
                self.assertEqual(self.raw(), before)

    def test_home_refused_in_another_case(self):
        upper = os.path.join(self.tmp, "HOME")
        if not os.path.exists(upper):
            self.skipTest("case-sensitive volume: HOME and home are different folders")
        before = self.raw()
        for arg, home in ((upper, self.home), (self.home, upper)):
            for flags in ((), ("--remove",)):
                r = self.run_trust(*flags, arg, HOME=home)
                self.assertEqual(r.returncode, 2, (arg, home, flags, r.stdout, r.stderr))
                self.assertIn("refusing to trust ", r.stderr)
                self.assertEqual(self.raw(), before)

    def test_home_that_does_not_exist(self):
        root = self.repo()
        self.assert_trusts(root, root, HOME=os.path.join(self.tmp, "nohome"))

    def test_worktree_of_a_bare_repo_is_itself(self):
        src = self.repo("src", commit=True)
        bare, wt = os.path.join(self.tmp, "bare.git"), os.path.join(self.tmp, "barewt")
        self.git(self.tmp, "clone", "-q", "--bare", src, bare)
        self.git(bare, "worktree", "add", "-q", wt, "-b", "b")
        self.assert_trusts(wt, wt)

    def test_folder_in_a_home_that_is_a_repo_refused(self):
        self.git(self.home, "init", "-q")
        before = self.raw()
        r = self.run_trust(self.mkdir("home", "notes"))
        self.assertEqual(r.returncode, 2, r.stderr)
        self.assertIn(f"refusing to trust {self.home}", r.stderr)
        self.assertEqual(self.raw(), before)


class UntouchedTest(TrustCase):
    def test_bad_json_untouched(self):
        root = self.repo()
        for bad in (b'{"projects": ', b"", b"\xff\xfe{}"):
            with open(self.file, "wb") as f:
                f.write(bad)
            for flags in ((), ("--remove",)):
                r = self.run_trust(*flags, root)
                self.assertEqual(r.returncode, 1, (bad, flags, r.stderr))
                self.assertEqual(r.stderr, "~/.claude.json does not parse: not touched\n")
                self.assertEqual(r.stdout, "")
                self.assertEqual(self.raw(), bad)

    def test_unexpected_shape_untouched(self):
        root = self.repo()
        for bad in ([1], {"projects": []}, {"projects": {root: "yes"}}):
            self.seed(bad)
            before = self.raw()
            r = self.run_trust(root)
            self.assertEqual(r.returncode, 1, (bad, r.stderr))
            self.assertIn(f"could not trust {root}: ", r.stderr)
            self.assertNotIn("Traceback", r.stderr)
            self.assertEqual(self.raw(), before)

    def test_unwritable_directory_could_not_trust(self):
        locked = self.mkdir("locked")
        target = os.path.join(locked, "claude.json")
        self.put(target, json.dumps(SEED))
        os.chmod(locked, 0o500)
        self.addCleanup(os.chmod, locked, 0o700)
        before, root = self.raw(target), self.repo()
        r = self.run_trust(root, TC_CLAUDE_JSON=target)
        self.assertEqual(r.returncode, 1, r.stderr)
        self.assertIn(f"could not trust {root}: ", r.stderr)
        self.assertEqual(r.stdout, "")
        self.assertEqual(self.raw(target), before)
        self.assertEqual(os.listdir(locked), ["claude.json"])


class GitFailureTest(TrustCase):
    """Only "not a git repository" means "the folder itself": any other git failure trusts nothing."""

    def assert_could_not(self, folder, why, **env):
        before = self.raw()
        for flags in ((), ("--remove",)):
            r = self.run_trust(*flags, folder, **env)
            self.assertEqual((r.returncode, r.stdout), (1, ""), (flags, r.stderr))
            self.assertTrue(r.stderr.startswith(f"could not trust {folder}: "), r.stderr)
            self.assertIn(why, r.stderr)
            self.assertNotIn("Traceback", r.stderr)
            self.assertEqual(r.stderr.count("\n"), 1, r.stderr)
            self.assertEqual(self.raw(), before)

    def test_broken_repo_config(self):
        root = self.repo()
        self.put(os.path.join(root, ".git", "config"), "[\n")
        self.assert_could_not(root, "fatal: bad config")

    def test_bare_repo(self):
        bare = self.mkdir("bare.git")
        self.git(bare, "init", "-q", "--bare")
        self.assert_could_not(bare, "must be run in a work tree")

    def test_git_missing_from_path(self):
        tools = self.mkdir("tools-without-git")
        for name, target in (("zsh", shutil.which("zsh")), ("mkdir", shutil.which("mkdir")),
                             ("python3", sys.executable)):
            os.symlink(target, os.path.join(tools, name))
        self.assert_could_not(self.mkdir("plain"), "cannot run git", PATH=tools, ZDOTDIR=None)

    def test_git_is_asked_in_english(self):
        bin_dir = self.stub_path("german-git", """#!/bin/sh
if [ "$LC_ALL" = C ]; then echo "fatal: not a git repository (or any of the parent directories): .git" >&2
else echo "Schwerwiegend: Kein Git-Repository" >&2; fi
exit 128
""")
        folder = self.mkdir("plain")
        out = self.ok(folder, PATH=bin_dir + os.pathsep + self.env["PATH"],
                      LC_ALL="de_DE.UTF-8", LANGUAGE="de")
        self.assertEqual(out, f"trusted {folder}\n")

    def test_silent_git_failure(self):
        bin_dir = self.stub_path("silent-git", "#!/bin/sh\nexit 7\n")
        self.assert_could_not(self.mkdir("plain"), "git rev-parse exited 7",
                              PATH=bin_dir + os.pathsep + self.env["PATH"])


class ReadBackTest(TrustCase):
    def test_concurrent_writer_never_silent(self):
        root = self.repo()
        running, go = os.path.join(self.tmp, "running"), os.path.join(self.tmp, "go")
        # git is trust's first outside call, before it reads the file: this one holds the run there until the
        # writer has written twice inside it, however fast the run or slow the writer (it gives up after 10 s+)
        held_git = self.stub_path("held-git", f"""#!/bin/sh
: > "{running}"
n=0
while [ ! -e "{go}" ]; do
  n=$((n+1))
  [ "$n" -le 1000 ] || {{ echo "fatal: no concurrent write arrived" >&2; exit 1; }}
  sleep 0.01
done
exec "{shutil.which("git")}" "$@"
""")
        stop, during = threading.Event(), []

        def rewrite():   # a session saving its own copy, which never saw the key
            tmp = os.path.join(self.tmp, "session.tmp")
            while not stop.is_set():   # no pause: it is still writing when trust writes and reads back
                held = os.path.exists(running) and not os.path.exists(go)   # asked first: a whole write inside the run
                with open(tmp, "w") as f:
                    json.dump(SEED, f)
                os.replace(tmp, self.file)
                if held:
                    during.append(1)
                    if len(during) == 2:
                        self.put(go, "")

        t = threading.Thread(target=rewrite)
        t.start()
        try:
            r = self.run_trust(root, TC_TRUST_TRACE="1", PATH=held_git + os.pathsep + self.env["PATH"])
        finally:
            stop.set()
            t.join()
        self.assertGreater(len(during), 1, r.stderr)
        if r.returncode == 0:
            self.assertTrue(r.stdout.startswith("trusted "), r.stdout)
            self.assertIn("readback ok\n", r.stderr)
        else:
            self.assertEqual(r.returncode, 1, r.stderr)
            self.assertIn("could not trust", r.stderr)

    def test_no_trace_without_the_variable(self):
        r = self.run_trust(self.repo())
        self.assertEqual((r.returncode, r.stderr), (0, ""))

    def in_process(self, argv, clobber, content=SEED):
        """Run main() with a session that rewrites the file right after each of the first <clobber> writes."""
        helper = load_helper()
        real_write, writes, sleeps = helper.write_atomic, [], []

        def write(path, data):
            real_write(path, data)
            writes.append(1)
            if len(writes) <= clobber:
                self.seed(content)

        out, err = io.StringIO(), io.StringIO()
        with mock.patch.dict(os.environ, dict(self.env, TC_TRUST_TRACE="1"), clear=True), \
                mock.patch.object(helper, "write_atomic", write), \
                mock.patch.object(helper.time, "sleep", sleeps.append), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            rc = helper.main(argv)
        return rc, out.getvalue(), err.getvalue(), len(writes), sleeps

    def test_rewrite_once_is_retried(self):
        root = self.repo()
        rc, out, err, writes, sleeps = self.in_process([root], clobber=1)
        self.assertEqual((rc, out, err), (0, f"trusted {root}\n", "readback ok\n"))
        self.assertEqual((writes, sleeps), (2, [0.2]))
        self.assertTrue(self.data()["projects"][root]["hasTrustDialogAccepted"])

    def test_rewrite_every_time_gives_up(self):
        root = self.repo()
        rc, out, err, writes, sleeps = self.in_process([root], clobber=99)
        self.assertEqual((rc, out), (1, ""))
        self.assertTrue(err.startswith(f"could not trust {root}: "), err)
        self.assertNotIn("readback ok", err)
        self.assertEqual((writes, sleeps), (4, [0.2, 0.2, 0.2]))

    def test_unparsable_rewrite_after_our_write_is_not_called_untouched(self):
        root = self.repo()
        helper = load_helper()
        real_write = helper.write_atomic

        def write(path, data):
            real_write(path, data)
            self.put(self.file, "{")

        err = io.StringIO()
        with mock.patch.dict(os.environ, self.env, clear=True), \
                mock.patch.object(helper, "write_atomic", write), \
                mock.patch.object(helper.time, "sleep", lambda s: None), contextlib.redirect_stderr(err):
            rc = helper.main([root])
        self.assertEqual(rc, 1)
        self.assertTrue(err.getvalue().startswith(f"could not trust {root}: "), err.getvalue())
        self.assertNotIn("not touched", err.getvalue())

    def torn_file(self, whole_again_at_pause):
        """A session's half-written file lands after our first write and is whole again during that pause."""
        root = self.repo()
        helper = load_helper()
        real_write, writes, sleeps = helper.write_atomic, [], []

        def write(path, data):
            real_write(path, data)
            writes.append(1)
            if len(writes) == 1:
                self.put(self.file, "{")

        def sleep(seconds):
            sleeps.append(seconds)
            if len(sleeps) == whole_again_at_pause:
                self.seed()

        out, err = io.StringIO(), io.StringIO()
        with mock.patch.dict(os.environ, dict(self.env, TC_TRUST_TRACE="1"), clear=True), \
                mock.patch.object(helper, "write_atomic", write), \
                mock.patch.object(helper.time, "sleep", sleep), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            rc = helper.main([root])
        self.assertEqual((rc, out.getvalue(), err.getvalue()), (0, f"trusted {root}\n", "readback ok\n"))
        self.assertTrue(self.data()["projects"][root]["hasTrustDialogAccepted"])
        return len(writes), sleeps

    def test_parse_error_on_the_first_read_back_is_retried(self):
        self.assertEqual(self.torn_file(1), (2, [0.2]))

    def test_parse_error_on_a_retry_is_retried(self):
        self.assertEqual(self.torn_file(2), (2, [0.2, 0.2]))

    def test_remove_rewritten_every_time_gives_up(self):
        root = self.repo()
        held = {"projects": {root: {"hasTrustDialogAccepted": True}}}
        self.seed(held)
        rc, out, err, writes, _ = self.in_process(["--remove", root], clobber=99, content=held)
        self.assertEqual((rc, out, writes), (1, "", 4))
        self.assertTrue(err.startswith(f"could not trust {root}: "), err)


class HooksTest(TrustCase):
    def test_hooks_line(self):
        root = self.repo()
        shared = os.path.join(root, ".claude", "settings.json")
        local = os.path.join(root, ".claude", "settings.local.json")
        self.put(shared, '{"hooks": {"Stop": []}}')
        self.put(local, '{"model": "x"}')
        line = f"hooks declared in: {shared}\n"
        self.assertEqual(self.ok(root), f"trusted {root}\n{line}")
        self.assertEqual(self.ok(root), f"already trusted {root}\n{line}")
        self.put(local, '{"hooks": {}}')
        self.assertEqual(self.ok(root), f"already trusted {root}\nhooks declared in: {shared}, {local}\n")

    def test_no_hooks_no_line(self):
        root = self.repo()
        shared = os.path.join(root, ".claude", "settings.json")
        local = os.path.join(root, ".claude", "settings.local.json")
        self.assertEqual(self.ok(root), f"trusted {root}\n")
        for text in ('{"model": "x"}', "{", '["hooks"]', '{"env": {"hooks": 1}}'):
            self.put(shared, text)
            self.put(local, '{"model": "x"}')
            self.assertEqual(self.ok(root), f"already trusted {root}\n", text)


class RemoveTest(TrustCase):
    def test_remove(self):
        root = self.repo()
        self.put(os.path.join(root, ".claude", "settings.json"), '{"hooks": {}}')
        self.ok(root)
        self.assertEqual(self.ok("--remove", root), f"removed {root}\n")
        self.assertEqual(self.data(), SEED)
        self.assertEqual(stat.S_IMODE(os.stat(self.file).st_mode), 0o600)
        before, ino = self.raw(), os.stat(self.file).st_ino
        self.assertEqual(self.ok("--remove", root), f"not trusted {root}\n")
        self.assertEqual((self.raw(), os.stat(self.file).st_ino), (before, ino))

    def test_remove_deletes_the_whole_entry(self):
        root = self.repo()
        self.seed({"numStartups": 1, "projects": {root: {"allowedTools": ["y"]}, "/other": {}}})
        self.ok("--remove", root)
        self.assertEqual(self.data(), {"numStartups": 1, "projects": {"/other": {}}})

    def test_remove_without_a_file_creates_none(self):
        os.unlink(self.file)
        root = self.repo()
        self.assertEqual(self.ok("--remove", root), f"not trusted {root}\n")
        self.assertFalse(os.path.exists(self.file))


if __name__ == "__main__":
    unittest.main()
