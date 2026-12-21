"""Quiet Discord pings (spec 2026-12-16-quiet-discord-pings-design.md): a ping (mention_user) means the user must tap
something. Only needs_you and weekly_pace ping among the notifier and watch kinds; every other kind is silent."""
import json
import os
import re
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

import discord_feed as df  # noqa: E402
import notify  # noqa: E402
import tc_env  # noqa: E402

PING_KINDS = {"needs_you", "weekly_pace"}


def ev(kind, refs=None):
    return {"ts": 1.0, "project": "p", "spec": "", "kind": kind, "tier": df.NOTIFY_TIERS.get(kind, "routine"),
            "text": f"p: {kind} text", "refs": refs or {}}


class TierTest(unittest.TestCase):
    def test_every_notify_kind_has_a_tier(self):
        self.assertLessEqual(set(notify.KINDS), set(df.NOTIFY_TIERS))

    def test_only_needs_you_and_weekly_pace_ping(self):
        # mutation: set "test_failed" back to "critical" in NOTIFY_TIERS -> test_failed mentions, this fails
        for kind in df.NOTIFY_TIERS:
            ops = df.ops_for_events([ev(kind)], {})
            mentions = [o for o in ops if o.get("mention_user")]
            self.assertEqual(bool(mentions), kind in PING_KINDS, kind)

    def test_silent_kinds_carry_no_failed_icon(self):
        for kind in set(df.NOTIFY_TIERS) - PING_KINDS:
            for o in df.ops_for_events([ev(kind)], {}):
                self.assertFalse(o["text"].startswith("❌"), (kind, o["text"]))

    def test_silent_kinds_go_to_the_running_thread(self):
        for kind in ("test_failed", "failing", "stuck", "teammate_gone"):
            ops = df.ops_for_events([ev(kind, {"thread_key": "7"})], {"running_thread_key": "7"})
            self.assertEqual([(o["op"], o.get("thread_key"), o["mention_user"]) for o in ops], [("post", "7", False)], kind)


def raw(kind, tier, refs=None, text=None, src="engine"):
    return {"ts": 1.0, "project": "p", "spec": "", "kind": kind, "tier": tier, "src": src,
            "text": text or f"p: {kind} text", "refs": refs or {}}


BUSY = {"running_thread_key": "", "engine_busy": True}


class RoutingTest(unittest.TestCase):
    def test_busy_engine_keeps_home_quiet(self):
        # mutation: replace the engine_busy skip condition with False -> this fails
        for e in (raw("job_done", "progress", {"run": "r1"}), raw("review", "progress", src="board"),
                  raw("test_failed", "progress", src="notifier")):
            self.assertEqual(df.ops_for_events([e], dict(BUSY)), [], e["kind"])

    def test_busy_engine_posts_in_the_running_thread(self):
        ops = df.ops_for_events([raw("job_done", "progress", {"run": "r1"})], {"running_thread_key": "7", "engine_busy": True})
        self.assertEqual([(o["op"], o.get("thread_key"), o["mention_user"]) for o in ops], [("post", "7", False)])

    def test_idle_engine_posts_home_unpinged(self):
        for state in ({"running_thread_key": "", "engine_busy": False}, {"running_thread_key": ""}):
            ops = df.ops_for_events([raw("job_done", "progress", {"run": "r1"})], state)
            self.assertEqual([(o["op"], o.get("thread_key"), o["mention_user"]) for o in ops], [("post", None, False)])

    def test_report_written_still_posts(self):
        with tempfile.TemporaryDirectory() as t:
            f = os.path.join(t, "r.md")
            open(f, "w").write("x")
            ops = df.ops_for_events([raw("report_written", "progress", {"path": f})], dict(BUSY))
        self.assertEqual(len(ops), 1)
        self.assertEqual(ops[0]["files"], [f])

    def test_pings_survive_a_busy_engine(self):
        evs = [raw("needs_you", "decision", src="notifier"), raw("fail_spec", "critical", src="notifier"),
               raw("spec_outcome", "progress", text="failed — tests red"), raw("weekly_pace", "critical", src="notifier")]
        for e in evs:
            ops = df.ops_for_events([e], dict(BUSY))
            self.assertTrue([o for o in ops if o.get("mention_user")], e["kind"])

    def test_tick_records_engine_busy(self):
        for busy in (True, False):
            with tempfile.TemporaryDirectory() as t, mock.patch.dict(os.environ, {"TC_STATE": t}), \
                    mock.patch("engine_pause.busy", return_value=busy):
                d = tc_env.discord_dir("p")
                d.mkdir(parents=True, exist_ok=True)
                (d / "bridge.json").write_text(json.dumps({"channel": "123"}))
                (d / "feed-state.json").write_text(json.dumps({"feed_offset": 0}))
                fp = tc_env.feed_path("p")
                fp.parent.mkdir(parents=True, exist_ok=True)
                fp.write_text(json.dumps(raw("job_done", "progress", {"run": "r1"}, text="p: JOBDONEMARK")) + "\n")
                with tempfile.TemporaryDirectory() as root:
                    df.tick("p", {}, root, 1000.0)
                self.assertIs(json.loads((d / "feed-state.json").read_text())["engine_busy"], busy)
                posted = [f for f in (d / "outbox").glob("*.json") if "JOBDONEMARK" in f.read_text()] if (d / "outbox").is_dir() else []
                self.assertEqual(len(posted), 0 if busy else 1)


FIXTURE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "quiet_pings", "feed-2026-12-16.jsonl")
WINDOW = (1797437700.0, 1797440640.0)   # 2026-12-16 16:15Z .. 17:04Z, the spec's 11:15-12:04 local
PACE_RE = re.compile(r"weekly usage ([\d.]+)% with ([\d.]+)% of the week gone")


class ReplayTest(unittest.TestCase):
    """The 2026-12-16 15:40-17:05Z feed (real lines, engine routine lines left out) replayed with the engine running S1 c:
    the weekly pace ping at 71% (15:42Z, before the window) is the only post; nothing in the window posts or pings."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        env = mock.patch.dict(os.environ, {"TC_STATE": self.tmp.name})
        env.start()
        self.addCleanup(env.stop)
        self.project = "agent-board"
        d = tc_env.discord_dir(self.project)
        d.mkdir(parents=True)
        (d / "bridge.json").write_text(json.dumps({"channel": "123"}))
        with open(FIXTURE, encoding="utf-8") as f:
            self.lines = [json.loads(x) for x in f if x.strip()]

    def record(self, pace=None, idle_s=0):
        return {"project": self.project, "queue": True, "owned": [], "awake": True, "pace": pace, "agents": [],
                "plan": {"name": "p", "total": 20, "done": 9}, "lead": {"status": "ready", "idle_s": idle_s},
                "engine_quiet": False, "engine_busy": True}

    def replay(self):
        t = [self.lines[0]["ts"] - 600]
        n = notify.Notifier(enabled=False, sinks=[notify.discord_sink], now=lambda: t[0])
        n.observe({"projects": [self.record()]})   # the board was up before the window: seed
        conds = []
        for line in self.lines:
            if line.get("src") == "engine":
                with open(tc_env.feed_path(self.project), "a", encoding="utf-8") as f:
                    f.write(json.dumps(line, ensure_ascii=False) + "\n")
                continue
            t[0] = line["ts"]
            if line["kind"] == "weekly_pace":
                m = PACE_RE.search(line["text"])
                n.observe({"projects": [self.record()]})   # the margin flapped between the real lines (each one fired)
                n.observe({"projects": [self.record(pace={"used": float(m[1]), "elapsed": float(m[2])})]})
            elif line["kind"] in ("lead_idle", "watch"):
                rec = self.record(idle_s=48 * 60)
                conds += notify.conditions({"projects": [rec]})   # the watch's lead_idle alert reads the same conditions
                n.observe({"projects": [rec]})
            else:
                df.sink_event({"project": self.project, "kind": line["kind"], "title": "", "text": line["text"], "ts": line["ts"]})
        return conds

    def ops(self):
        events, _ = df.read_events(self.project, 0)
        return [(e, o) for e in events for o in df.ops_for_events([e], {"running_thread_key": "", "engine_busy": True})]

    def test_the_morning_of_2026_12_16_is_quiet(self):
        # mutation: drop the engine_busy skip in ops_for_events -> the job_done and test_failed lines post, this fails
        conds = self.replay()
        self.assertEqual([c["kind"] for c in conds], [])   # no lead_idle while the engine has the queue
        ops = self.ops()
        self.assertEqual([(e["kind"], o["mention_user"]) for e, o in ops], [("weekly_pace", True)])
        self.assertIn("71%", ops[0][1]["text"])
        self.assertFalse(WINDOW[0] <= ops[0][0]["ts"] <= WINDOW[1])
        self.assertEqual([e for e, _ in ops if WINDOW[0] <= e["ts"] <= WINDOW[1]], [])

    def test_with_no_engine_the_silent_lines_reach_home_unpinged(self):
        self.replay()
        events, _ = df.read_events(self.project, 0)
        ops = [o for e in events for o in df.ops_for_events([e], {"running_thread_key": "", "engine_busy": False})]
        self.assertEqual(sum(1 for o in ops if o.get("mention_user")), 1)   # still only the 71% pace ping
        self.assertGreater(len(ops), 1)                                      # job_done, review, test_failed post silently


if __name__ == "__main__":
    unittest.main()
