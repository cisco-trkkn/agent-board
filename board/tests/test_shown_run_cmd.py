"""A run record's cmd is raw on disk; every place that shows it redacts it (engine queue fixes spec D6 M5, "shown anywhere")."""
import hashlib
import importlib.util
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.request
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
os.environ.setdefault("TMUX_DASH_TOKEN", "test-token")
import discord_feed, discover_tests, overview  # noqa: E402

spec = importlib.util.spec_from_file_location("tmux_dash_server_runs", HERE / "server.py")
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)

T0 = 1_000_000.0


class ShownRunCmdTest(unittest.TestCase):
    CMD = "env GH_TOKEN=ghp_SECRET npm test"

    def setUp(self):
        self.td = tempfile.TemporaryDirectory(); self.addCleanup(self.td.cleanup)
        self.dir = Path(self.td.name)
        env = mock.patch.dict(os.environ, {"TC_STATE": str(self.dir), "TC_IDEAS_DIR": str(self.dir / "ideas")})
        env.start(); self.addCleanup(env.stop)

    def record(self, **kw):
        (self.dir / "log").write_text("boom\n")
        r = {"id": "r1", "ts": int(T0), "exit": 1, "agent": "fake", "win": "tests", "session": "p-bg", "cmd": self.CMD,
             "cwd": "/x/.claude/worktrees/w", "log": str(self.dir / "log"), **kw}
        (self.dir / "runs-p.jsonl").write_text(json.dumps(r) + "\n")

    def test_the_activity_drawer_serves_a_redacted_cmd(self):
        self.record()
        off = mock.patch.object(server, "tmux", return_value=""); off.start(); self.addCleanup(off.stop)
        httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        port = httpd.server_address[1]
        hosts = mock.patch.object(server, "ALLOWED_HOSTS", {f"127.0.0.1:{port}"}); hosts.start(); self.addCleanup(hosts.stop)
        t = threading.Thread(target=httpd.serve_forever, daemon=True); t.start()
        self.addCleanup(httpd.server_close); self.addCleanup(httpd.shutdown)
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/{server.TOKEN}/api/runs?session=p", timeout=10) as r:
            body = r.read().decode()
        # mutation: serve activity.runs() as read -> ghp_SECRET in the body
        self.assertNotIn("ghp_SECRET", body)
        self.assertEqual([x["cmd"] for x in json.loads(body)["runs"]], ["env GH_TOKEN=*** npm test"])

    def test_the_overviews_last_run_is_redacted(self):
        self.record()
        got = overview.last_run("p", T0 + 60)
        # mutation: pass the record's cmd through -> ghp_SECRET
        self.assertNotIn("ghp_SECRET", json.dumps(got))
        self.assertEqual(got["cmd"], "env GH_TOKEN=*** npm test")

    def posts(self):
        refs = discord_feed._failed_run_log("p", T0 + 60)
        ev = {"kind": "spec_outcome", "tier": "critical", "text": "failed: tests", "refs": {"thread_key": "t1", **refs}}
        return [op["text"] for op in discord_feed.ops_for_events([ev], {}) if op.get("text", "").startswith("ℹ️ failed run log")]

    def test_the_discord_post_of_a_failed_run_is_redacted(self):
        self.record()
        got = self.posts()
        # mutation: post the record's cmd -> ghp_SECRET goes to Discord
        self.assertEqual(len(got), 1)
        self.assertNotIn("ghp_SECRET", got[0])
        self.assertIn("failed run log: env GH_TOKEN=*** npm test (exit 1)", got[0])

    def test_a_secret_cut_off_by_the_post_length_does_not_leak(self):
        self.record(cmd="x" * 175 + " https://u:zz66" + "q" * 40 + "@host/r")
        got = self.posts()
        # mutation: truncate to 200 characters before redact() -> the @ is gone and zz66… is posted
        self.assertNotIn("zz66", got[0])
        self.assertIn("https://u:***@host/r", got[0])

    def test_a_discover_finding_about_a_failing_run_is_redacted(self):
        # the second command is cut (title 60, evidence 80 characters) before the @ that ends its password
        for cmd, shown in ((self.CMD, "env GH_TOKEN=*** npm test"),
                           ("x" * 40 + " https://u:zz66" + "q" * 60 + "@host/r", "x" * 40 + " https://u:***@host/r")):
            self.record(cmd=cmd, cwd=str(self.dir), ts=int(T0) - 2 * 86400)
            got = discover_tests.failed_runs(self.dir / "runs-p.jsonl", self.dir, T0)
            self.assertEqual(len(got), 1)
            text = json.dumps([got[0]["title"], got[0]["evidence"][0]["text"]])
            # mutation: put the raw cmd in the title or the evidence, or cut it before redact() -> ghp_SECRET / zz66
            self.assertNotIn("ghp_SECRET", json.dumps(got))
            self.assertNotIn("zz66", json.dumps(got))
            self.assertEqual(got[0]["title"], f"Failing run: {shown[:60]}", text)
            self.assertTrue(got[0]["evidence"][0]["text"].endswith(f"rc=1 {shown[:80]}"), text)
            # the finding's key stays the hash of the command as recorded, so known findings keep their identity
            self.assertEqual(got[0]["key"], "failed_run:" + hashlib.sha1(cmd.encode()).hexdigest()[:10])


if __name__ == "__main__":
    unittest.main()
