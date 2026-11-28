"""One real run of the stall watch (spec docs/superpowers/specs/2026-11-26-stall-watch-design.md D2, D3): a scratch tmux
server (-f /dev/null) with a fake claude pane (fixtures/stall/fake_claude.c, built as `claude`) showing a frozen spinner
row. The real server.build_state, overview.build (real ps, real git heads of a one-commit temp repo) and Watch run on a
fake clock; the Escape goes through server.send_key and the typed line through server.tell_pane. The one stub is the
lead's task list (planview.view, so the project is in queue mode). Nothing reaches a live pane: TMUX is empty, every tmux
call names the scratch socket, and setUp checks that before anything is typed."""
import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

BOARD = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BOARD))
import paneclass  # noqa: E402

REAL_TMUX = os.environ.get("TC_REAL_TMUX") or paneclass.tmux_bin()
FAKE_C = BOARD / "tests" / "fixtures" / "stall" / "fake_claude.c"
T0 = 1_800_000_000.0
RULE = "─" * 40   # the input box's rule, as fixtures/stall/fake_claude.c draws it
QUEUE_VIEW = {"name": "plan", "active": True,
              "tasks": [{"id": "1", "subject": "Plan & run: d.md", "status": "in_progress", "owner": "", "state": "", "queue": True}]}


@unittest.skipUnless(shutil.which("tmux") or os.path.exists(REAL_TMUX), "tmux not on PATH")
@unittest.skipUnless(shutil.which("cc"), "no C compiler")
class StallWatchRealTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="swr-", dir="/tmp"))   # short: a long socket path fails
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.state = self.tmp / "state"
        self.state.mkdir()
        (self.tmp / "tmx").mkdir()
        r = subprocess.run(["cc", "-o", str(self.tmp / "claude"), str(FAKE_C)], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        sock = f"swreal{os.getpid()}"
        self.env = {"TMUX": "", "TMUX_TMPDIR": str(self.tmp / "tmx"), "TC_STATE": str(self.state),
                    "AGENT_BOARD_TMUX_SOCKET": sock, "TMUX_DASH_TMUX_ARGS": f"-L {sock} -f /dev/null",
                    "TMUX_DASH_TOKEN": "x", "TC_NOTIFY": "0", "TC_DISCORD_ALERTS": "0"}
        self.saved = {k: os.environ.get(k) for k in self.env}
        os.environ.update(self.env)
        self.addCleanup(self._restore_env)
        self.real = [REAL_TMUX, "-L", sock, "-f", "/dev/null"]
        self.log = self.tmp / "log"
        self.repo = self.tmp / "proj"
        self.repo.mkdir()
        git_env = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", "GIT_AUTHOR_NAME": "t",
                   "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
        for argv in (["init", "-q", "-b", "main"], ["commit", "-q", "--allow-empty", "-m", "x"]):
            r = subprocess.run(["git", "-C", str(self.repo), *argv], env=git_env, capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
        self.fake = str(self.tmp / "claude")
        # registered before the first window: a later failure in setUp still stops the server
        self.addCleanup(lambda: subprocess.run(self.real + ["kill-server"], capture_output=True, text=True))
        for argv in (["new-session", "-d", "-s", "proj", "-n", "claude", "-c", str(self.repo), f"{self.fake} {self.tmp / 'lead.log'} ready"],
                     ["new-window", "-t", "=proj:", "-n", "✦ rev", f"{self.fake} {self.log}"]):
            r = subprocess.run(self.real + argv, capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
        spec = importlib.util.spec_from_file_location("tmux_dash_server_stall_real", BOARD / "server.py")
        self.server = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.server)
        # keys are typed and the clock jumps below: first prove that the server under test talks to the scratch tmux
        self.assertEqual(self.server.TMUX[-4:], ["-L", sock, "-f", "/dev/null"])
        where = self.server.tmux("display-message", "-p", "#{socket_path}", check=True).strip()
        self.assertTrue(os.path.realpath(where).startswith(os.path.realpath(self.tmp) + os.sep), where)
        import overview, watch
        self.overview, self.watch = overview, watch
        caps = self.tmp / "caps.json"
        caps.write_text(json.dumps({"caps": []}))   # no "stall" key: the defaults (15 / 30 min)
        self.clock = [T0]
        self.nudges, self.alerts = [], []
        self.w = watch.Watch(now=lambda: self.clock[0], nudge=lambda p, line: self.nudges.append(line),
                             alert=self.alerts.append, tell=self.server.tell_pane, keys=self.server.send_key,
                             state_dir=self.state, caps_file=caps)

    def _restore_env(self):
        for k, v in self.saved.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def until(self, true, secs=10):
        end = time.time() + secs
        while time.time() < end:
            if true():
                return True
            time.sleep(0.2)
        return False

    def wait_for(self, text, log=None, secs=10):
        log = log or self.log
        return self.until(lambda: log.exists() and text in log.read_text(), secs)

    def shows(self, window, tail):
        """Wait until the window's last drawn (non-blank) rows are `tail`. The fake writes a screen line by line, so only
        its last rows say that the whole screen has arrived."""
        rows = []

        def drawn():
            screen = self.server.tmux("capture-pane", "-p", "-t", f"=proj:{window}", check=True)
            rows[:] = [r.rstrip() for r in screen.splitlines() if r.strip()]
            return rows[-len(tail):] == tail
        self.assertTrue(self.until(drawn), f"{window} never showed {tail}, last capture: {rows}")

    def observe(self, minutes):
        self.clock[0] = T0 + minutes * 60
        self.server._last["panes"] = []
        st = self.server.build_state()
        with mock.patch.object(self.overview.planview, "view", return_value=QUEUE_VIEW):
            ov = self.overview.build(st["sessions"], [], self.clock[0], home=self.tmp, state_dir=self.state, tmux=self.server.tmux,
                                     mods={}, ps=self.server.ps_text, heads=self.server.branch_heads)
        return ov, self.w.observe(ov, [])

    def test_frozen_spinner_gets_the_escape_and_the_line(self):
        self.shows("claude", ["⏺ Waiting for the queue", RULE, "❯", RULE])
        self.shows("✦ rev", ["✽ Nesting… (16h 21m · ↓ 21.0k tokens · thinking)", RULE, "❯", RULE])
        ov, _ = self.observe(0)
        self.assertEqual([x["project"] for x in ov["projects"]], ["proj"])   # the scratch session only, before the clock jumps
        p = ov["projects"][0]
        heads = self.server.branch_heads(p["path"])
        self.assertRegex(heads, r"^[0-9a-f]{40} refs/heads/main\n$")
        # mutation: build the overview without heads= (or outside the repo) -> the fingerprint is None, this fails
        self.assertEqual(p["progress"]["heads"], hashlib.sha1(heads.encode()).hexdigest()[:12])
        rev = next(a for a in p["agents"] if a["window"] == "✦ rev")
        # the real chain: build_state's sample, a real ps showing no Bash child
        self.assertEqual((rev["state"], rev["spinner"], rev["tokens"], rev["tool_child"]), ("working", True, "21.0k", False))
        self.assertTrue(p["queue"])
        self.observe(15)
        mine = lambda: [n for n in self.nudges if " rev " in n]   # the awake fix nudges too: no awake hold in this scratch state
        self.assertEqual(mine(), ["[Watch] teammate rev busy 15 min with no progress (↓ 21.0k tokens unchanged): check it."])
        _, acts = self.observe(30)
        self.assertIn("esc", [a[0] for a in acts])
        self.assertTrue(self.wait_for("key:1b"), self.log.read_text() if self.log.exists() else "no log")
        self.shows("✦ rev", ["  ⎿  Interrupted by user", RULE, "❯"])   # the fake redraws as a ready prompt
        ov, acts = self.observe(31)
        rev = next(a for a in ov["projects"][0]["agents"] if a["window"] == "✦ rev")
        self.assertEqual((rev["state"], rev["spinner"]), ("ready", False))
        line = "[Watch] you were interrupted after 30 min with no output: re-read your brief and report to the lead."
        self.assertTrue(self.wait_for(f"line:{line}"), self.log.read_text())
        self.assertEqual(mine()[-1], "[Watch] interrupted rev after 30 min with no progress: read its report or replace it.")
        self.assertEqual(self.log.read_text().count("key:"), 1)

    def test_the_escape_reaches_a_pane_left_in_a_tmux_mode(self):
        for mode in ("copy-mode", "clock-mode", "choose-tree"):
            with self.subTest(mode=mode):
                log = self.tmp / f"{mode}.log"
                pane = self.server.tmux("new-window", "-t", "=proj:", "-P", "-F", "#{pane_id}", "-n", f"✦ {mode}",
                                        f"{self.fake} {log}", check=True).strip()
                # the spinner row is printed after the fake is in raw mode
                self.assertTrue(self.until(lambda: "Nesting" in self.server.tmux("capture-pane", "-p", "-t", pane)))
                self.server.tmux(mode, "-t", pane, check=True)
                self.assertEqual(self.server.tmux("display-message", "-p", "-t", pane, "#{pane_in_mode}").strip(), "1")
                self.server.send_key(pane, "Escape")
                # mutation: send the key without leaving the mode -> the mode takes it and the fake logs nothing, this fails
                self.assertTrue(self.wait_for("key:1b", log, secs=5), f"{mode}: no key reached the program")


if __name__ == "__main__":
    unittest.main()
