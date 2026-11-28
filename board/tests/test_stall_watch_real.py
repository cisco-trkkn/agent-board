"""One real run of the stall watch (spec docs/superpowers/specs/2026-11-26-stall-watch-design.md D2, D3): a scratch tmux
server (-f /dev/null) with a fake claude pane (fixtures/stall/fake_claude.c, built as `claude`) showing a frozen spinner
row. The real server.build_state, overview.build (real ps; branch_heads runs git in the temp dir, which is not a repo, so
the heads fingerprint is None: test_stall_wiring covers real heads) and Watch run on a fake clock; the Escape goes
through server.send_key and the typed line through server.tell_pane. The one stub is the lead's task list (planview.view,
so the project is in queue mode). Nothing reaches a live pane: TMUX is empty and every tmux call names the scratch socket."""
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
        fake = str(self.tmp / "claude")
        for argv in (["new-session", "-d", "-s", "proj", "-n", "claude", "-c", str(self.tmp), f"{fake} {self.tmp / 'lead.log'} ready"],
                     ["new-window", "-t", "=proj:", "-n", "✦ rev", f"{fake} {self.log}"]):
            r = subprocess.run(self.real + argv, capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
        self.addCleanup(lambda: subprocess.run(self.real + ["kill-server"], capture_output=True, text=True))
        spec = importlib.util.spec_from_file_location("tmux_dash_server_stall_real", BOARD / "server.py")
        self.server = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.server)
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

    def wait_for(self, text, secs=10):
        end = time.time() + secs
        while time.time() < end:
            if self.log.exists() and text in self.log.read_text():
                return True
            time.sleep(0.2)
        return False

    def observe(self, minutes):
        self.clock[0] = T0 + minutes * 60
        self.server._last["panes"] = []
        st = self.server.build_state()
        with mock.patch.object(self.overview.planview, "view", return_value=QUEUE_VIEW):
            ov = self.overview.build(st["sessions"], [], self.clock[0], home=self.tmp, state_dir=self.state, tmux=self.server.tmux,
                                     mods={}, ps=self.server.ps_text, heads=self.server.branch_heads)
        return ov, self.w.observe(ov, [])

    def test_frozen_spinner_gets_the_escape_and_the_line(self):
        time.sleep(0.5)   # let both panes draw
        ov, _ = self.observe(0)
        p = ov["projects"][0]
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
        time.sleep(0.5)   # the fake redraws as a ready prompt
        ov, acts = self.observe(31)
        rev = next(a for a in ov["projects"][0]["agents"] if a["window"] == "✦ rev")
        self.assertEqual((rev["state"], rev["spinner"]), ("ready", False))
        line = "[Watch] you were interrupted after 30 min with no output: re-read your brief and report to the lead."
        self.assertTrue(self.wait_for(f"line:{line}"), self.log.read_text())
        self.assertEqual(mine()[-1], "[Watch] interrupted rev after 30 min with no progress: read its report or replace it.")
        self.assertEqual(self.log.read_text().count("key:"), 1)


if __name__ == "__main__":
    unittest.main()
