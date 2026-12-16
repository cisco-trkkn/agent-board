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


if __name__ == "__main__":
    unittest.main()
