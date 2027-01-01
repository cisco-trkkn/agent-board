"""paneclass and tc_env must agree with the one definition in tools/lib/tc-env.zsh."""
import os
import plistlib
import stat
import re
import subprocess
import sys
import tempfile
import unittest
from unittest import mock
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import paneclass  # noqa: E402
import tc_env  # noqa: E402

ZSH_LIB = HERE.parent / "tools" / "lib" / "tc-env.zsh"


def zsh(snippet, env=None):
    e = {k: v for k, v in os.environ.items() if k not in ("TC_STATE", "TMPDIR")}
    e.update(env or {})
    return subprocess.run(["zsh", "-fc", f"source {ZSH_LIB}; {snippet}"], capture_output=True, text=True,
                          env=e, check=True).stdout.strip()


class TcEnvTest(unittest.TestCase):
    def test_lib_exists(self):
        self.assertTrue(ZSH_LIB.is_file())

    def test_shells_agree(self):
        self.assertEqual(paneclass.SHELLS, tc_env.SHELLS)
        self.assertEqual(zsh('print -r -- "$TC_SHELLS"'), "(" + "|".join(sorted(tc_env.SHELLS, key=lambda s: zsh_order(s))) + ")")

    def test_prompt_regex_agrees(self):
        self.assertEqual(paneclass.WAITING_RE.pattern, tc_env.PROMPT_PATTERN)
        self.assertEqual(zsh('print -r -- "$TC_PROMPT_RE"'), tc_env.PROMPT_PATTERN)
        self.assertTrue(paneclass.WAITING_RE.flags & re.I)

    def test_prompt_regex_is_valid_ere(self):
        # the zsh tools grep with it: grep -E must match the same sample lines
        for line in ("Do you want to proceed?", "❯ 1. Yes", "Allow this", "(y/n)"):
            r = subprocess.run(["grep", "-qiE", tc_env.PROMPT_PATTERN], input=line, text=True)
            self.assertEqual(r.returncode, 0, line)
        r = subprocess.run(["grep", "-qiE", tc_env.PROMPT_PATTERN], input="just working", text=True)
        self.assertEqual(r.returncode, 1)

    def test_state_dir_agrees(self):
        for env in ({"TC_STATE": "/x/y"}, {"TMPDIR": "/tmp/q/"}, {}):
            saved = {k: os.environ.get(k) for k in ("TC_STATE", "TMPDIR")}
            try:
                for k in saved:
                    os.environ.pop(k, None)
                os.environ.update(env)
                py = str(tc_env.state_dir())
            finally:
                for k, v in saved.items():
                    os.environ.pop(k, None)
                    if v is not None:
                        os.environ[k] = v
            self.assertEqual(py, zsh('print -r -- "$(tc_state_dir)"', env))

    def test_lineage_dir_agrees(self):
        for env in ({"TC_LINEAGE": "/x/l"}, {"XDG_STATE_HOME": "/x/xdg"}, {"HOME": "/x/home"}):
            e = {k: v for k, v in os.environ.items() if k not in ("TC_LINEAGE", "XDG_STATE_HOME")}
            e.update(env)
            with mock.patch.dict(os.environ, e, clear=True):
                py = str(tc_env.lineage_dir())
            self.assertEqual(py, zsh('print -r -- "$TC_LINEAGE_DIR"', {k: v for k, v in e.items()}), env)
        self.assertEqual(zsh('print -r -- "$TC_LINEAGE_DIR"', {"TC_LINEAGE": "/x/l"}), "/x/l")
        self.assertTrue(zsh('print -r -- "$TC_LINEAGE_DIR"', {"HOME": "/x/home"}).endswith("/x/home/.local/state/agent-board/lineage")
                        or "XDG" in os.environ)


def zsh_order(s):
    return ["zsh", "bash", "sh", "fish", "-zsh", "-bash"].index(s)


class DeskOnTest(unittest.TestCase):
    """The one rule for "desk on": TC_DESK is not 0 and the project's Discord bridge.json names a home channel."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)

    def bridge(self, project, text):
        d = self.base / "discord" / project
        d.mkdir(parents=True, exist_ok=True)
        (d / "bridge.json").write_text(text)

    def test_needs_a_home_channel_and_tc_desk_not_zero(self):
        env = {"TC_STATE": str(self.base)}
        self.assertFalse(tc_env.desk_on("p", env))                       # no bridge.json
        for text in ('{"user": "1"}', '{"channel": ""}', "not json", "[1]"):
            self.bridge("p", text)
            self.assertFalse(tc_env.desk_on("p", env), text)
        self.bridge("p", '{"channel": "100"}')
        self.assertTrue(tc_env.desk_on("p", env))
        self.assertTrue(tc_env.desk_on("p", {**env, "TC_DESK": "1"}))
        self.assertFalse(tc_env.desk_on("p", {**env, "TC_DESK": "0"}))
        self.assertFalse(tc_env.desk_on("q", env))
        self.assertFalse(tc_env.desk_on("", env))

    def test_base_is_given_or_tc_state_or_the_home_state_dir(self):
        self.bridge("p", '{"channel": "100"}')
        self.assertTrue(tc_env.desk_on("p", {}, base=self.base))
        home = self.base / "home"
        (home / ".local/state/agent-board/discord/p").mkdir(parents=True)
        self.assertFalse(tc_env.desk_on("p", {"HOME": str(home)}))
        (home / ".local/state/agent-board/discord/p/bridge.json").write_text('{"channel": "1"}')
        self.assertTrue(tc_env.desk_on("p", {"HOME": str(home)}))

    def test_the_command_line_says_it_by_exit_code(self):
        self.bridge("p", '{"channel": "100"}')
        def rc(*args, **env):
            e = {**os.environ, "TC_STATE": str(self.base), **env}
            if "TC_DESK" not in env:
                e.pop("TC_DESK", None)
            return subprocess.run([sys.executable, "-I", str(HERE / "tc_env.py"), *args], env=e, capture_output=True, text=True).returncode
        self.assertEqual(rc("desk-on", "p"), 0)
        self.assertEqual(rc("desk-on", "q"), 1)
        self.assertEqual(rc("desk-on", "p", TC_DESK="0"), 1)
        self.assertEqual(rc("nonsense"), 2)


class CleanEnvTest(unittest.TestCase):
    """The variables a Claude session leaks: clean_env drops exactly those (S0)."""

    def test_drops_exactly_the_leaked_names_and_leaves_its_input_alone(self):
        given = {"CLAUDECODE": "1", "CLAUDE_CODE_X": "1", "CLAUDE_PID": "1", "CLAUDE_EFFORT": "1", "AI_AGENT": "1",
                 "AGENT_BOARD_LEAD": "1", "AGENT_BOARD_REPO": "r", "PATH": "p"}
        before = dict(given)
        self.assertEqual(tc_env.clean_env(given), {"AGENT_BOARD_REPO": "r", "PATH": "p"})
        self.assertEqual(given, before)
        near = {"CLAUDE_CONFIG_DIR": "c", "CLAUDE_CODE": "c", "CLAUDECODE_X": "x", "MY_CLAUDE_CODE_X": "m",
                "TC_STATE": "s", "DISCORD_BOT_TOKEN": "d"}
        self.assertEqual(tc_env.clean_env(near), near)

    def test_the_default_is_a_copy_of_the_process_env(self):
        with mock.patch.dict(os.environ, {"CLAUDECODE": "1", "AGENT_BOARD_REPO": "r"}):
            got = tc_env.clean_env()
            self.assertIsNone(got.get("CLAUDECODE"), "CLAUDECODE")  # one key: never print an environment
            self.assertEqual(got.get("AGENT_BOARD_REPO"), "r")
            self.assertEqual(os.environ.get("CLAUDECODE"), "1")


class LaunchdPathTest(unittest.TestCase):
    """The five scheduled jobs share one PATH, and it finds the user's python3 before the system's."""

    def test_the_value_and_its_order(self):
        self.assertEqual(tc_env.launchd_path("/h"), "/h/.local/bin:/opt/homebrew/bin:/h/.bun/bin:/usr/local/bin:/usr/bin:/bin")

    def test_every_schedule_takes_it(self):
        import analytics_schedule, discover_schedule, dream_schedule, restore_schedule, scout_schedule
        plists = {m.__name__: m.plist_text("/cli", "/h", "/log") for m in
                  (analytics_schedule, discover_schedule, dream_schedule, restore_schedule)}
        plists.update({f"scout {j[0]}": scout_schedule.plist_text("/cli", "/h", j, "/log") for j in scout_schedule.JOBS})
        self.assertEqual(len(plists), 4 + len(scout_schedule.JOBS))
        with mock.patch.object(tc_env, "LAUNCHD_PATH", "{home}/changed"):   # one constant: none keeps a copy of its own
            changed = {m.__name__: m.plist_text("/cli", "/h", "/log") for m in
                       (analytics_schedule, discover_schedule, dream_schedule, restore_schedule)}
            changed.update({f"scout {j[0]}": scout_schedule.plist_text("/cli", "/h", j, "/log") for j in scout_schedule.JOBS})
        for name, data in plists.items():
            with self.subTest(name):
                self.assertEqual(plistlib.loads(data)["EnvironmentVariables"]["PATH"], tc_env.launchd_path("/h"))
                self.assertEqual(plistlib.loads(changed[name])["EnvironmentVariables"]["PATH"], "/h/changed")

    @unittest.skipUnless(os.access("/usr/local/bin/python3", os.X_OK), "no /usr/local/bin/python3 here")
    def test_a_shell_finds_the_users_python3(self):
        home = os.environ.get("HOME", "")
        if any(os.access(f"{d}/python3", os.X_OK) for d in (f"{home}/.local/bin", "/opt/homebrew/bin", f"{home}/.bun/bin")):
            self.skipTest("another python3 comes first on this machine")
        r = subprocess.run(["/usr/bin/env", "-i", f"HOME={home}", f"PATH={tc_env.launchd_path(home)}", "zsh", "-c", "command -v python3"],
                           capture_output=True, text=True, timeout=30)
        self.assertEqual(r.stdout.strip(), "/usr/local/bin/python3", r.stderr)


class SharedDirTest(unittest.TestCase):
    def test_shared_dir_follows_tc_state(self):
        with mock.patch.dict(os.environ, {"TC_STATE": "/x/y"}):
            self.assertEqual(tc_env.shared_dir(), Path("/x/y/discord/_shared"))

    def test_ensure_shared_dir_creates_it_private_and_closes_an_open_one(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(os.environ, {"TC_STATE": tmp}):
            old = os.umask(0o022)
            try:
                d = tc_env.ensure_shared_dir()
                self.assertEqual(d, tc_env.shared_dir())
                self.assertEqual(stat.S_IMODE(d.stat().st_mode), 0o700)
                d.chmod(0o755)
                tc_env.ensure_shared_dir()
                self.assertEqual(stat.S_IMODE(d.stat().st_mode), 0o700)
            finally:
                os.umask(old)

if __name__ == "__main__":
    unittest.main()
