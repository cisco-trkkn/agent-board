"""discord_ops: card, views.json, decision mirror, lead questions, ops events. Scratch TC_STATE; add_line, ideas.add and on_merge are fakes.
Each guard test names the mutation that must make it fail."""
import hashlib
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import discord_feed as df  # noqa: E402
import discord_ops as ops  # noqa: E402
import tc_env  # noqa: E402

NOW = 1_800_000_000.0
PAUSE = "[Discord] 🛑 pause the queue"
RESUME = "[Discord] ▶️ resume the queue"


def rec(project, needs=(), alerts=(), spend=None, done=1, total=3):
    return {"project": project, "needs_you": [{"window": w, "pane": "%1", "kind": "claude", "reason": ""} for w in needs],
            "alerts": [{"kind": "context", "label": l} for l in alerts], "spend_today": spend,
            "plan": {"name": "p", "active": True, "done": done, "total": total, "in_progress": []}}


def run_task(i, spec, status, outcome=None):
    t = {"id": str(i), "subject": f"Plan & run: docs/superpowers/specs/{spec}.md", "status": status}
    if outcome:
        t["metadata"] = {"outcome": outcome}
    return t


def ok(key, user="U1", **kw):
    return {"type": "click", "custom_id": key, "user": user, "ts": NOW, **kw}


def okey(project, src):
    return hashlib.sha1((project + "\0" + src).encode()).hexdigest()[:12]


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        p = mock.patch.dict(os.environ, {"TC_STATE": self.tmp.name})
        p.start()
        self.addCleanup(p.stop)
        self.ops = tc_env.ops_dir()
        self.ops.mkdir(parents=True)
        self.lines = []
        self.add = lambda s, t: self.lines.append((s, t))
        self.merges = []
        self.merge_ret = {"result": "merged abc", "text": "merge approved — sent to the lead"}
        self.on_merge = lambda *a: (self.merges.append(a), self.merge_ret)[1]

    def configure(self, user="U1"):
        (self.ops / "bridge.json").write_text(json.dumps({"command_center": "C1", "approvals": "A1", "user": user}))
        (self.ops / "access.json").write_text(json.dumps({"allowFrom": [user]}))

    def project(self, name, channel="123", guild="999"):
        d = tc_env.discord_dir(name)
        d.mkdir(parents=True, exist_ok=True)
        (d / "bridge.json").write_text(json.dumps({"channel": channel, "user": "U1"}))
        if guild:
            (d / "bridge-state.json").write_text(json.dumps({"guild_id": guild}))
        return d

    def outbox(self, d=None):
        box = (d or self.ops) / "outbox"
        return [json.loads(f.read_text()) for f in sorted(box.glob("*.json"))] if box.exists() else []

    def state(self):
        return json.loads((self.ops / "ops-state.json").read_text())

    def feed(self, project, **ev):
        base = {"ts": NOW, "project": project, "spec": "s", "kind": "custom", "tier": "decision", "text": "t", "refs": {}}
        df.append_event(project, {**base, **ev})

    def tick(self, records, tasks=None, limits=None, now=NOW):
        return ops.tick(records, tasks or {}, limits, now, self.add)

    def event(self, name, ev, d=None):
        e = (d or self.ops) / "events"
        e.mkdir(exist_ok=True)
        (e / name).write_text(json.dumps(ev))

    def consume(self, now=NOW):
        return ops.consume(self.add, lambda argv: "", now, on_merge=self.on_merge)


class RenderCard(Base):
    LINKS = {"a": "https://discord.com/channels/9/1", "b": ""}

    def test_two_projects_format(self):
        r = [rec("a", needs=["claude"], alerts=["ctx 90%"], spend=1.5), rec("b", spend=0.25, done=0, total=0)]
        tasks = {"a": [run_task(1, "x", "in_progress"), run_task(2, "y", "pending")], "b": []}
        limits = {"five_hour": {"used_percentage": 63}, "seven_day": {"used_percentage": 93.4}}
        out = ops.render_card(r, tasks, self.LINKS, limits, NOW)
        lines = out.split("\n")
        self.assertEqual(lines[0], "usage: 5h 63% · week 93% · today $1.75")
        self.assertEqual(lines[1], "**a** · queue: running x (spec 1 of 2) · blockers: none · alerts: ctx 90% · waiting on you: 1 · <https://discord.com/channels/9/1>")
        self.assertEqual(lines[2], "**b** · queue: idle · blockers: none · waiting on you: 0")
        self.assertTrue(lines[3].startswith("updated "))
        self.assertNotIn("```", out)

    def test_unknown_usage_parts_are_dashes(self):
        out = ops.render_card([rec("a")], {}, {}, None, NOW)
        self.assertEqual(out.split("\n")[0], "usage: 5h — · week — · today $—")

    def test_utilization_field_name_also_read(self):
        out = ops.render_card([], {}, {}, {"five_hour": {"utilization": 12}, "seven_day": None}, NOW)
        self.assertEqual(out.split("\n")[0], "usage: 5h 12% · week — · today $—")

    def test_overflow_cut_with_more(self):
        # mutation: drop the length loop (return all lines) -> the 1900 cap assertion fails
        r = [rec(f"project-{i:02d}", alerts=["ctx 90%"], spend=1.0) for i in range(40)]
        links = {x["project"]: f"https://discord.com/channels/9/{i}" for i, x in enumerate(r)}
        out = ops.render_card(r, {}, links, None, NOW)
        self.assertLessEqual(len(out), 1900)
        self.assertRegex(out, r"… \d+ more")
        self.assertTrue(out.split("\n")[-1].startswith("updated "))


class DueTest(unittest.TestCase):
    def test_due(self):
        st = {"card_text": "a", "card_ts": 1000.0}
        self.assertIsNone(ops.card_op_due(st, "a", 1300.0))
        self.assertIsNone(ops.card_op_due(st, "b", 1029.0))
        self.assertEqual(ops.card_op_due(st, "b", 1030.0), {"op": "card", "text": "b"})
        self.assertEqual(ops.card_op_due({}, "b", NOW), {"op": "card", "text": "b"})


class BlockersSplit(Base):
    def line(self, alerts, floor=None):
        r = rec("a"); r["alerts"] = alerts
        return ops._project_line(r, [], "", floor)

    def test_non_blocking_alert_goes_under_alerts(self):
        # mutation: drop the kind filter -> opus@medium lands under blockers
        self.assertIn("blockers: none · alerts: opus@medium · waiting", self.line([{"kind": "model_mismatch", "label": "opus@medium"}]))

    def test_stuck_is_a_blocker_without_alerts_part(self):
        out = self.line([{"kind": "stuck", "label": "stuck 12m"}])
        self.assertIn("blockers: stuck 12m · waiting", out)
        self.assertNotIn("alerts:", out)

    def test_floor_reaches_the_queue_text(self):
        tasks = [run_task(1, "x", "in_progress"), {"id": "5", "subject": "T", "status": "completed"}]
        r = rec("a")
        self.assertIn("(tasks 1/1 · spec 1 of 1)", ops._project_line(r, tasks, "", 2))
        self.assertIn("(tasks 1/1 · spec 1 of 1)", ops.queue_text(tasks, 2))

    def test_tick_reads_floor_from_feed_state(self):
        self.configure()
        d = self.project("a")
        (d / "feed-state.json").write_text(json.dumps({"running_thread_key": "k", "spec_floor": {"k": 1}}))
        tasks = {"a": [run_task(1, "x", "in_progress"), {"id": "5", "subject": "T", "status": "completed"}]}
        self.tick([rec("a")], tasks)
        self.assertEqual(self.state()["queues"]["a"], "queue: running x (tasks 1/1 · spec 1 of 1)")
        v = json.loads((self.ops / "views.json").read_text())
        self.assertIn("tasks 1/1", v["status"]["a"])
        self.assertIn("tasks 1/1", v["queue"]["a"])
        self.assertIn("tasks 1/1", v["status"]["_all"])


class SpecSummary(Base):
    def spec(self, name="2026-01-01-x-design.md", text=None):
        root = Path(self.tmp.name) / "repo"
        d = root / "docs" / "superpowers" / "specs"
        d.mkdir(parents=True, exist_ok=True)
        (d / name).write_text(text if text is not None else "# My Title\n\n## Problem\n\nfoo   bar\nbaz\n\n## Next\nzzz\n")
        return root, f"Plan & run: docs/superpowers/specs/{name}"

    def test_summary_lines(self):
        root, subj = self.spec()
        t = {"id": "1", "subject": subj, "status": "in_progress", "metadata": {"outcome": "ok", "branch": "feat/x", "worktree": ".claude/worktrees/x"}}
        self.assertEqual(ops.spec_summary(root, t).split("\n"), ["**My Title**", "foo bar baz", "Status: in progress — ok",
                                                               "Branch: feat/x · worktree .claude/worktrees/x"])
        t = {"id": "1", "subject": subj + " (retry)", "status": "pending"}
        self.assertEqual(ops.spec_summary(root, t).split("\n")[-2:], ["Status: pending", "Branch: not started"])

    def test_part_suffix_stripped(self):
        root, subj = self.spec()
        self.assertTrue(ops.spec_summary(root, {"subject": subj + "#part-2", "status": "completed"}).startswith("**My Title**"))

    def test_problem_cut_at_word_boundary(self):
        root, subj = self.spec(text="# T\n## Problem\n" + "word " * 300 + "\n## End\n")
        lines = ops.spec_summary(root, {"subject": subj, "status": "pending"}).split("\n")
        self.assertLessEqual(len(lines[1]), 600)
        self.assertTrue(lines[1].endswith("word…"))

    def test_missing_spec_never_raises(self):
        root, _ = self.spec()
        out = ops.spec_summary(root, {"subject": "Plan & run: docs/nope.md", "status": "pending"}).split("\n")
        self.assertEqual(out, ["**nope.md**", "(spec file not found)", "Status: pending", "Branch: not started"])
        self.assertIn("(spec file not found)", ops.spec_summary(root, {}))
        self.assertIn("(spec file not found)", ops.spec_summary(root, {"subject": "Plan & run:"}))
        self.assertIn("(spec file not found)", ops.spec_summary(None, {"subject": "Plan & run: a.md"}))

    def test_cached_per_path_and_mtime(self):
        # mutation: drop the cache -> the second call reads again and this fails
        root, subj = self.spec()
        t = {"subject": subj, "status": "pending"}
        real = Path.read_text
        reads = []
        def counting(self_, *a, **k):
            reads.append(str(self_))
            return real(self_, *a, **k)
        with mock.patch.object(Path, "read_text", counting):
            ops.spec_summary(root, t)
            ops.spec_summary(root, t)
            self.assertEqual(len([r for r in reads if r.endswith("x-design.md")]), 1)
            f = root / subj.split(": ")[1]
            os.utime(f, (NOW + 99, NOW + 99))
            ops.spec_summary(root, t)
            self.assertEqual(len([r for r in reads if r.endswith("x-design.md")]), 2)

    def test_odd_task_dicts_never_raise(self):
        root, subj = self.spec()
        for t in ({"subject": "Plan & run: a.md", "status": ["x"]}, {"subject": 5, "status": "pending"}, {"subject": subj, "metadata": "x"},
                  {"subject": subj, "status": {"a": 1}, "metadata": ["m"]}, None, "str"):
            self.assertIn("Status:", ops.spec_summary(root, t))
        self.assertIn("Status: pending", ops.spec_summary("/tmp", {"subject": "Plan & run: a.md", "status": ["x"]}))
        self.assertEqual(ops.specs_view(root, [{"id": "1", "subject": "Plan & run: a.md", "status": ["x"], "metadata": 3}])[0]["key"], "1")

    def test_empty_name_falls_back_to_task_id(self):
        root, _ = self.spec()
        t = {"id": "7", "subject": "Plan & run:", "status": "pending"}
        self.assertEqual(ops.spec_label(t), "task 7")
        self.assertTrue(ops.spec_summary(root, t).startswith("**task 7**"))
        self.assertEqual(ops.specs_view(root, [t])[0]["label"], "task 7")

    def test_path_outside_root_is_not_found(self):
        root, _ = self.spec()
        for subj in ("Plan & run: /etc/hosts", "Plan & run: ../../../../etc/hosts"):
            out = ops.spec_summary(root, {"subject": subj, "status": "pending"})
            self.assertIn("(spec file not found)", out)
            self.assertNotIn("localhost", out)

    def test_summary_cap(self):
        root, subj = self.spec(text="# " + "T" * 3000 + "\n## Problem\nx\n")
        self.assertLessEqual(len(ops.spec_summary(root, {"subject": subj, "status": "pending"})), 1900)

    def test_real_spec_file(self):
        root = Path(__file__).resolve().parents[2]
        s = ops.spec_summary(root, {"subject": "Plan & run: docs/superpowers/specs/2026-11-19-discord-ops-fixes-design.md", "status": "pending"})
        self.assertTrue(s.startswith("**Discord bridge and ops fixes"))
        self.assertIn("Six small defects", s)

    def test_specs_view_in_views_json(self):
        self.configure()
        self.project("a")
        self.project("b")
        root, subj = self.spec()
        tasks = {"a": [run_task(10, "z", "pending"), {"id": "2", "subject": subj + "#part-1", "status": "pending"},
                       {"id": "3", "subject": "other", "status": "pending"}], "b": []}
        info = {"a": {"pane": "%1", "root": str(root)}}
        ops.tick([rec("a"), rec("b")], tasks, None, NOW, self.add, lead_info=info, holder_panes=lambda p: set())
        v = json.loads((self.ops / "views.json").read_text())["specs"]
        self.assertEqual([e["key"] for e in v["a"]], ["2", "10"])
        self.assertEqual(v["a"][0]["label"], "2026-01-01-x-design.md#part-1")
        self.assertTrue(v["a"][0]["summary"].startswith("**My Title**"))
        self.assertIn("(spec file not found)", v["a"][1]["summary"])
        self.assertEqual(v["b"], [])


class Tick(Base):
    def test_unconfigured_writes_nothing(self):
        # mutation: drop the configured() guard -> files appear under _ops and the test fails
        before = sorted(p.name for p in self.ops.iterdir())
        self.assertIsNone(self.tick([rec("a")]))
        self.assertIsNone(self.consume())
        self.assertEqual(sorted(p.name for p in self.ops.iterdir()), before)

    def test_configured_needs_both_channels(self):
        (self.ops / "bridge.json").write_text(json.dumps({"command_center": "C1"}))
        self.assertFalse(ops.configured())
        self.configure()
        self.assertTrue(ops.configured())

    def test_card_written_once_then_throttled(self):
        self.configure()
        self.project("a")
        self.tick([rec("a")])
        cards = [o for o in self.outbox() if o["op"] == "card"]
        self.assertEqual(len(cards), 1)
        self.tick([rec("a")], now=NOW + 5)
        self.assertEqual(len([o for o in self.outbox() if o["op"] == "card"]), 1)   # unchanged text
        self.tick([rec("a", needs=["w"])], now=NOW + 10)
        self.assertEqual(len([o for o in self.outbox() if o["op"] == "card"]), 1)   # inside the 30 s throttle
        self.tick([rec("a", needs=["w"])], now=NOW + 40)
        self.assertEqual(len([o for o in self.outbox() if o["op"] == "card"]), 2)

    def test_views_json_shape_and_atomic(self):
        self.configure()
        self.project("a")
        tasks = {"a": [run_task(1, "x", "completed", "merged"), run_task(2, "y", "in_progress"), run_task(3, "z", "pending")]}
        self.tick([rec("a")], tasks)
        v = json.loads((self.ops / "views.json").read_text())
        self.assertEqual(v["ts"], NOW)
        self.assertEqual(v["projects"], ["a"])
        self.assertIn("a", v["status"])
        self.assertIn("_all", v["status"])
        self.assertEqual(v["queue"]["a"].split("\n"), ["queue: running y (spec 2 of 3)", "✓ x — merged", "▶ y", "· z"])
        self.assertEqual(v["approvals"], [])
        self.assertEqual(v["evidence"], {})
        self.assertEqual((v["tasks"], v["leads"]), ({}, {}))
        self.assertFalse(list(self.ops.glob("*.tmp")))

    def floor(self, project, n):
        (tc_env.discord_dir(project) / "feed-state.json").write_text(json.dumps({"spec_floor": {"k": n}, "running_thread_key": "k"}))

    def test_tasks_view_lists_running_spec_own_tasks_capped(self):
        # mutation: drop the id > floor rule -> task 1 (an earlier spec's) is listed and the test fails
        self.configure()
        self.project("a")
        self.project("b")
        self.floor("a", 1)
        own = [{"id": "2", "subject": "S" * 80, "status": "completed", "owner": "w1", "metadata": {"modelTier": "standard"}},
               {"id": "3", "subject": "next", "status": "pending"}]
        tasks = {"a": [run_task(1, "x", "in_progress"), {"id": "1x", "subject": "old", "status": "completed"}] + own, "b": []}
        tasks["a"][1]["id"] = "1"
        self.tick([rec("a"), rec("b")], tasks)
        v = json.loads((self.ops / "views.json").read_text())
        self.assertEqual(list(v["tasks"]), ["a"])
        self.assertEqual(v["tasks"]["a"].split("\n"), [f"#2 completed w1 standard {'S' * 60}", "#3 pending - - next"])

    def test_tasks_view_total_cap(self):
        self.configure()
        self.project("a")
        self.floor("a", 0)
        tasks = {"a": [{"id": str(i), "subject": "s" * 100, "status": "pending"} for i in range(1, 80)]}
        self.tick([rec("a")], tasks)
        self.assertLessEqual(len(json.loads((self.ops / "views.json").read_text())["tasks"]["a"]), 1800)

    def test_leads_view_fields_and_null_when_missing(self):
        self.configure()
        self.project("a")
        self.project("b")
        hd = Path(self.tmp.name) / "handoffs"
        hd.mkdir()
        doc = hd / "h.md"
        doc.write_text("Project: /root/a\nFocus\n")
        os.utime(doc, (NOW - 90, NOW - 90))
        sd = Path(self.tmp.name) / "statusline"
        sd.mkdir()
        (sd / "s.json").write_text(json.dumps({"session_id": "sid-a", "received_at": NOW - 5, "context_window": {"used_percentage": 42}}))
        info = {"a": {"window": "claude", "pane": "%3", "pane_pid": 100, "pid": 101, "session_id": "sid-a", "state": "busy", "root": "/root/a"},
                "b": {"window": "claude", "pane": "%4", "pane_pid": 200, "pid": 0, "session_id": "", "state": "idle", "root": "/root/b"}}
        ops.tick([rec("a"), rec("b")], {}, None, NOW, self.add, lead_info=info, holder_panes=lambda panes: {"%3"}, handoffs=str(hd))
        v = json.loads((self.ops / "views.json").read_text())["leads"]
        self.assertEqual(v["a"], {"window": "claude", "pane": "%3", "pid": 101, "state": "busy", "holds_bot": True, "context_pct": 42,
                                  "session_id": "sid-a", "doc": str(doc), "doc_age_s": 90})
        self.assertEqual(v["b"], {"window": "claude", "pane": "%4", "pid": None, "state": "idle", "holds_bot": False, "context_pct": None,
                                  "session_id": None, "doc": None, "doc_age_s": None})

    def test_holder_looked_up_once_per_tick(self):
        # mutation: call holder_panes inside the per-project loop -> 2 calls and the test fails
        self.configure()
        self.project("a")
        self.project("b")
        calls = []
        info = {p: {"window": "claude", "pane": "%" + p, "pane_pid": 1, "pid": 1, "session_id": "", "state": "idle", "root": "/r/" + p} for p in "ab"}
        ops.tick([rec("a"), rec("b")], {}, None, NOW, self.add, lead_info=info, holder_panes=lambda panes: calls.append(panes) or set())
        self.assertEqual(len(calls), 1)
        self.assertEqual(sorted(calls[0]), [("%a", 1), ("%b", 1)])

    def test_queue_text_cut_to_1800(self):
        tasks = [run_task(i, "s" * 100, "pending") for i in range(1, 60)]
        self.assertLessEqual(len(ops.queue_text(tasks)), 1800)

    def test_first_sight_does_not_replay_feed(self):
        # mutation: start the offset at 0 -> the old event is posted and the test fails
        self.configure()
        self.project("a")
        self.feed("a", text="old")
        self.tick([rec("a")])
        self.assertEqual([o for o in self.outbox() if o["op"] == "approval"], [])
        self.feed("a", text="new one")
        self.tick([rec("a")])
        ap = [o for o in self.outbox() if o["op"] == "approval"]
        self.assertEqual(len(ap), 1)
        self.assertIn("new one", ap[0]["text"])

    def test_decision_becomes_approval_other_with_link(self):
        self.configure()
        self.project("a")
        self.tick([rec("a")])
        self.feed("a", text="needs a call")
        self.tick([rec("a")])
        (ap,) = [o for o in self.outbox() if o["op"] == "approval"]
        self.assertEqual((ap["kind"], ap["mention_user"], ap["link"]), ("other", True, "https://discord.com/channels/999/123"))
        self.assertEqual(ap["text"], "⏸ a: needs a call")
        self.assertEqual(ap["project"], "a")   # mutation: drop op["project"] in _approve -> fails
        self.assertEqual(self.state()["approvals"][ap["key"]]["project"], "a")

    def test_merge_approval_becomes_merge_kind_keyed_by_task(self):
        self.configure()
        self.project("a")
        self.tick([rec("a")])
        self.feed("a", kind="merge_approval", text="merge approval: s", refs={"task": "7", "sha": "abc"})
        self.tick([rec("a")])
        (ap,) = [o for o in self.outbox() if o["op"] == "approval"]
        self.assertEqual(ap["kind"], "merge")
        self.assertEqual(ap["key"], okey("a", "merge:7:abc"))   # the source key carries the branch sha: task ids restart per session
        self.assertEqual(self.state()["approvals"][ap["key"]]["src_key"], "merge:7:abc")

    def test_approval_title_is_the_first_line_cut_to_100(self):
        self.configure()
        self.project("a")
        self.tick([rec("a")])
        self.feed("a", kind="merge_approval", text="merge approval: s\nfeat/x → main @ abc\n a.py | 1 +" + "y" * 200,
                  refs={"task": "7", "sha": "abc"})
        self.feed("a", text="x" * 150 + "\nsecond line")
        self.tick([rec("a")])
        titles = sorted(r["title"] for r in self.state()["approvals"].values())
        self.assertEqual(titles, ["merge approval: s", "x" * 100])

    def test_merge_approval_keeps_the_branch_and_views_carry_the_evidence(self):
        self.configure()
        self.project("a")
        self.tick([rec("a")])
        sha = "0123456789abcdef"
        (self.ops / "evidence").mkdir()
        (self.ops / "evidence" / "a-7.json").write_text(json.dumps({"sha": sha, "files": [{"path": "x.py", "add": 1, "del": 0}], "diffs": {"x.py": "+1"}}))
        (self.ops / "evidence" / "a-8.json").write_text(json.dumps({"sha": "ffffffff00", "files": [{"path": "other", "add": 1, "del": 0}], "diffs": {}}))
        self.feed("a", kind="merge_approval", text="merge approval: s", refs={"task": "7", "sha": sha, "branch": "feat/x"})
        self.feed("a", kind="merge_approval", text="merge approval: t", refs={"task": "8", "sha": "11111111aa", "branch": "feat/y"})   # evidence sha differs
        self.tick([rec("a")])
        k = okey("a", "merge:7:01234567")
        self.assertEqual(self.state()["approvals"][k]["branch"], "feat/x")
        ev = json.loads((self.ops / "views.json").read_text())["evidence"]
        self.assertEqual(ev, {k: {"files": [{"path": "x.py", "add": 1, "del": 0}], "diffs": {"x.py": "+1"}}})   # mutation: ignore the sha check -> a-8 appears

    def test_critical_becomes_ops_post_with_mention(self):
        self.configure()
        self.project("a")
        self.tick([rec("a")])
        self.feed("a", kind="failing", tier="critical", text="boom")
        self.tick([rec("a")])
        (p,) = [o for o in self.outbox() if o["op"] == "post"]
        self.assertEqual((p["text"], p["tier"], p["mention_user"]), ("❌ a: boom", "critical", True))

    def test_a_3000_char_approval_reaches_the_outbox_whole(self):
        self.configure()
        self.project("a")
        self.tick([rec("a")])
        text = "x" * 3000
        self.feed("a", kind="custom", tier="decision", text=text)
        self.tick([rec("a")])
        (ap,) = [o for o in self.outbox() if o["op"] == "approval"]
        self.assertEqual(ap["text"], "\u23f8 a: " + text)   # mutation: cut at 2000 again -> fails

    def test_a_3000_char_critical_post_is_short_with_a_detail_file(self):
        self.configure()
        self.project("a")
        self.tick([rec("a")])
        self.feed("a", kind="failing", tier="critical", text="boom " + "y" * 3000)
        self.tick([rec("a")])
        (p,) = [o for o in self.outbox() if o["op"] == "post"]
        self.assertLessEqual(len(p["text"]), 900)
        self.assertTrue(p["text"].startswith("\u274c"))
        self.assertTrue(p["delete_files"])
        (fp,) = p["files"]
        self.assertEqual(Path(fp).parent, self.ops / "tmp")
        self.assertIn("y" * 3000, Path(fp).read_text())

    def test_needs_you_decision_not_mirrored_twice(self):
        # mutation: drop the _COVERED filter -> a needs_you event also becomes an `other` approval beside the perm/question ones
        self.configure()
        self.project("a")
        self.tick([rec("a")])
        self.feed("a", kind="needs_you", text="w1: needs you")
        self.tick([rec("a")])
        self.assertEqual([o for o in self.outbox() if o["op"] == "approval"], [])

    def engine_line(self, tier, kind="awaiting_you", src="engine", ts=NOW):
        # a line as engine/lib/engine/feed.js `line` writes it: its own keys, appended to the feed file as they are
        text = f"{kind}: I recommend: deny (high): red \u2014 tests are red \u2014 answer with: tmux-ctl engine signal docs/superpowers/specs/s.md approve|deny|fail"
        p = tc_env.feed_path("a")
        p.parent.mkdir(parents=True, exist_ok=True)
        with open(p, "a", encoding="utf-8") as f:
            f.write(json.dumps({"ts": ts, "src": src, "project": "a", "spec": "s", "kind": kind, "tier": tier, "text": text, "refs": {}}) + "\n")
        return text

    def test_awaiting_you_reaches_approvals_with_the_desk_on_and_off(self):
        # desk on, feed.js writes the line routine; TC_DESK=0, decision: command-center approvals get it either way, once.
        # mutations: drop the routine awaiting_you rule -> no approval for the routine line; post it instead -> a post op
        for tier in ("routine", "decision"):
            with self.subTest(tier=tier):
                self.setUp()
                self.configure()
                self.project("a")
                self.tick([rec("a")])
                text = self.engine_line(tier)
                self.tick([rec("a")])
                aps = [o for o in self.outbox() if o["op"] == "approval"]
                self.assertEqual(len(aps), 1)
                ap = aps[0]
                self.assertEqual((ap["kind"], ap["mention_user"], ap["text"], ap["project"]), ("other", True, f"⏸ a: {text}", "a"))
                self.assertEqual([o for o in self.outbox() if o["op"] == "post"], [])
                st = self.state()
                self.assertEqual([v["spec"] for v in st["approvals"].values()], ["s"])
                st["offsets"]["a"] = 0
                (self.ops / "ops-state.json").write_text(json.dumps(st))
                self.tick([rec("a")])
                self.assertEqual(len([o for o in self.outbox() if o["op"] == "approval"]), 1)

    def test_other_routine_lines_are_not_mirrored(self):
        # mutation: mirror every routine line, or every routine awaiting_you whatever wrote it -> an approval appears
        self.configure()
        self.project("a")
        self.tick([rec("a")])
        self.engine_line("routine", kind="desk")
        self.engine_line("routine", kind="card", src="desk", ts=NOW + 1)
        self.engine_line("routine", src="notify", ts=NOW + 2)
        self.tick([rec("a")])
        self.assertEqual([o for o in self.outbox() if o["op"] in ("post", "approval")], [])

    def test_progress_events_are_ignored(self):
        self.configure()
        self.project("a")
        self.tick([rec("a")])
        self.feed("a", tier="progress")
        self.tick([rec("a")])
        self.assertEqual([o for o in self.outbox() if o["op"] in ("post", "approval")], [])

    def test_stale_wait_is_posted_without_an_approval(self):
        # queue-fixes D14: the engine repeats it hourly and nothing resolves an `other` approval.
        # mutations: mirror it like any decision -> approvals and no post; add it to _COVERED -> no post; do not remember
        # it as mirrored -> four posts after the offset is reset; post it as critical -> the tier differs
        self.configure()
        self.project("a")
        self.tick([rec("a")])
        texts = [f"[Engine] still awaiting you ({n} min): s.md: q" for n in (30, 90)]
        self.feed("a", kind="stale_wait", text=texts[0])
        self.feed("a", kind="stale_wait", text=texts[1], ts=NOW + 3600)
        self.tick([rec("a")])
        st = self.state()
        st["offsets"]["a"] = 0
        (self.ops / "ops-state.json").write_text(json.dumps(st))
        self.tick([rec("a")])
        self.assertEqual([(o["text"], o["tier"], o["mention_user"]) for o in self.outbox() if o["op"] == "post"],
                         [(f"⏸ a: {t}", "decision", True) for t in texts])
        self.assertEqual([o for o in self.outbox() if o["op"] == "approval"], [])
        self.assertEqual(self.state()["approvals"], {})

    def test_decision_mirrored_once(self):
        # mutation: skip the `mirrored` membership check -> a second approval appears after the offset is reset
        self.configure()
        self.project("a")
        self.tick([rec("a")])
        self.feed("a", text="once")
        self.tick([rec("a")])
        st = self.state()
        st["offsets"]["a"] = 0
        (self.ops / "ops-state.json").write_text(json.dumps(st))
        self.tick([rec("a")])
        self.assertEqual(len([o for o in self.outbox() if o["op"] == "approval"]), 1)

    def test_mirrored_keeps_newest_2000(self):
        self.configure()
        self.project("a")
        self.tick([rec("a")])
        st = self.state()
        st["mirrored"] = [f"k{i}" for i in range(2100)]
        (self.ops / "ops-state.json").write_text(json.dumps(st))
        self.feed("a", text="x")
        self.tick([rec("a")])
        m = self.state()["mirrored"]
        self.assertEqual(len(m), 2000)
        self.assertEqual(m[-1], okey("a", "dec:" + hashlib.sha1(f"{NOW}|x".encode()).hexdigest()[:12]))

    def test_open_approvals_capped_and_aged_out_of_views(self):
        # mutation: drop _trim_open / the age filter -> 205 records stay / the stale one stays in views.approvals
        self.configure()
        self.project("a")
        st = {"approvals": {f"k{i:03d}": {"project": "a", "kind": "other", "src_key": f"s{i}", "title": "t", "link": "", "ts": NOW - 100 + i} for i in range(205)}}
        st["approvals"]["perm1"] = {"project": "a", "kind": "perm", "src_key": "p", "title": "t", "link": "", "ts": NOW - 99 * 86400}
        (self.ops / "ops-state.json").write_text(json.dumps(st))
        self.tick([rec("a")])
        ap = self.state()["approvals"]
        self.assertEqual(len([k for k, v in ap.items() if v["kind"] in ("other", "merge")]), 200)
        self.assertNotIn("k000", ap)
        self.assertIn("k204", ap)
        self.assertIn("perm1", ap)   # perm/question are resolved by their own flows, never capped
        keys = {a["key"] for a in json.loads((self.ops / "views.json").read_text())["approvals"]}
        self.assertIn("perm1", keys)

    def test_open_approval_older_than_7_days_leaves_views(self):
        self.configure()
        self.project("a")
        mk = lambda ts: {"project": "a", "kind": "merge", "src_key": "m", "title": "t", "link": "", "ts": ts}
        (self.ops / "ops-state.json").write_text(json.dumps({"approvals": {"old": mk(NOW - 8 * 86400), "fresh": mk(NOW - 6 * 86400)}}))
        self.tick([rec("a")])
        self.assertEqual([a["key"] for a in json.loads((self.ops / "views.json").read_text())["approvals"]], ["fresh"])

    def presence(self):
        return [o for o in self.outbox() if o["op"] == "presence"]

    def ptick(self, now, spend, live=()):
        return ops.tick([rec("a", spend=spend)], {}, None, now, self.add, live=list(live))

    def test_presence_throttled_60s_and_on_change(self):
        # mutation: drop the 60 s check in presence_op_due -> the t+30 assertion fails
        self.configure()
        self.project("a")
        self.ptick(NOW, 1.0)
        self.assertEqual(len(self.presence()), 1)
        self.ptick(NOW + 30, 2.0)
        self.assertEqual(len(self.presence()), 1)
        self.ptick(NOW + 61, 2.0)
        self.assertEqual(len(self.presence()), 2)
        bs = self.ops / "bridge-state.json"
        bs.write_text(json.dumps({"presence": self.presence()[1]["text"]}))
        self.ptick(NOW + 120, 2.0)
        self.assertEqual(len(self.presence()), 2)
        st = self.state()
        self.assertEqual((st["presence_text"], st["presence_ts"]), (self.presence()[1]["text"], NOW + 61))

    def test_presence_resent_when_bridge_state_lost_it(self):
        self.configure()
        self.project("a")
        self.ptick(NOW, 1.0)
        text = self.presence()[0]["text"]
        bs = self.ops / "bridge-state.json"
        bs.write_text(json.dumps({"presence": "old"}))
        self.ptick(NOW + 61, 1.0)
        self.assertEqual([o["text"] for o in self.presence()], [text, text])

    def test_no_presence_when_live_is_none(self):
        self.configure()
        self.tick([rec("a")])
        self.assertEqual(self.presence(), [])
        self.assertNotIn("presence_text", self.state())

    def test_presence_needs_ops_configured(self):
        self.assertIsNone(self.ptick(NOW, 1.0))
        self.assertFalse((self.ops / "outbox").exists())

    def test_bad_presence_does_not_block_card_or_views(self):
        self.configure()
        with mock.patch("ticker.ops_line", return_value=""), mock.patch("sys.stderr"):
            self.ptick(NOW, 1.0)
        self.assertEqual(self.presence(), [])
        self.assertEqual([o["op"] for o in self.outbox()].count("card"), 1)
        self.assertNotIn("presence_text", self.state())
        self.assertTrue((self.ops / "views.json").exists())

    def test_line_failure_never_stops_card(self):
        self.configure()
        with mock.patch("ticker.ops_line", side_effect=RuntimeError("boom")), mock.patch("sys.stderr") as err:
            self.ptick(NOW, 1.0)
        self.assertEqual([o["op"] for o in self.outbox()].count("card"), 1)
        self.assertIn("boom", "".join(c[0][0] for c in err.write.call_args_list))

    def test_lock_held_returns_none(self):
        import fcntl
        self.configure()
        with open(self.ops / "ops-state.lock", "w") as lk:
            fcntl.flock(lk, fcntl.LOCK_EX)
            self.assertIsNone(self.tick([rec("a")]))

    def test_lead_question_posted_once_then_answered(self):
        # mutation: drop the questions[p] check -> a second approval is posted on the next tick
        self.configure()
        self.project("a")
        self.tick([rec("a", needs=["claude"])])
        self.tick([rec("a", needs=["claude"])], now=NOW + 10)
        (ap,) = [o for o in self.outbox() if o["op"] == "approval"]
        self.assertEqual((ap["kind"], ap["text"], ap["link"]), ("question", "⏸ a: the lead is waiting on you", "https://discord.com/channels/999/123"))
        self.tick([rec("a")], now=NOW + 20)
        (ed,) = [o for o in self.outbox() if o["op"] == "edit"]
        self.assertEqual((ed["key"], ed["text"]), (ap["key"], "✅ a: answered"))
        self.assertEqual(self.state()["questions"], {})
        self.assertEqual(self.state()["approvals"], {})

    def test_teammate_waiting_is_not_a_lead_question(self):
        self.configure()
        self.project("a")
        self.tick([rec("a", needs=["w1"])])
        self.assertEqual([o for o in self.outbox() if o["op"] == "approval"], [])

    def test_queue_state_recorded_for_consume(self):
        self.configure()
        self.project("a")
        self.tick([rec("a")], {"a": [run_task(1, "x", "in_progress")]})
        self.assertTrue(self.state()["queues"]["a"].startswith("queue: running"))


class Events(Base):
    def setUp(self):
        super().setUp()
        self.configure()
        self.pd = self.project("a")
        self.project("b")

    def test_old_allow_and_deny_buttons_are_ignored_and_forward_nothing(self):
        # mutation: restore the allow/deny branch of _click -> a perm event is written into the project's events dir
        for n, act in enumerate(("allow", "deny")):
            self.event(f"{n}.json", ok(f"ab:ops:{act}:deadbeef0000"))
        self.consume()
        self.assertEqual(list((self.pd / "events").glob("*.json")), [])
        self.assertEqual([a["result"] for a in self.audit()], ["ignored", "ignored"])

    def test_non_allowlisted_rejected_and_nothing_done(self):
        # mutation: drop the allowlist check -> the line is queued and the test fails
        self.event("1.json", ok("ab:ops:resume-all", user="EVIL"))
        self.consume()
        self.assertEqual(self.lines, [])
        self.assertEqual(self.audit()[-1]["result"], "rejected")

    def test_allowlist_reread_per_event(self):
        self.event("1.json", ok("ab:ops:resume-all"))
        self.event("2.json", ok("ab:ops:resume-all"))
        orig = ops._allow
        calls = []
        def spy(d):
            calls.append(1)
            return orig(d)
        with mock.patch.object(ops, "_allow", spy):
            self.consume()
        self.assertEqual(len(calls), 2)

    def seed_queues(self, **q):
        (self.ops / "ops-state.json").write_text(json.dumps({"queues": q}))

    def test_pause_all_confirm_hits_running_projects(self):
        self.seed_queues(a="queue: running x (1/2)", b="queue: idle")
        self.event("1.json", ok(f"ab:ops:pause-all-confirm:{int(NOW * 1000) - 5000}"))
        self.consume()
        self.assertEqual(self.lines, [("a", PAUSE)])
        self.assertEqual(self.audit()[-1]["result"], "queued 1")

    def no_lead_in(self, project):
        def add(p, line):
            if p == project:
                raise ops.discord_controls.NoLead()
            self.lines.append((p, line))
        self.add = add

    def test_pause_all_passes_on_to_the_projects_with_a_lead_and_remembers_only_them(self):
        # mutation: let NoLead out of _line_all -> project b is never paused
        self.no_lead_in("a")
        self.seed_queues(a="queue: running x (1/2)", b="queue: running y (1/1)")
        self.event("1.json", ok(f"ab:ops:pause-all-confirm:{int(NOW * 1000)}"))
        self.consume()
        self.assertEqual(self.lines, [("b", PAUSE)])
        self.assertEqual(self.audit()[-1]["result"], "queued 1")
        self.assertEqual(list(self.state()["paused_by_ops"]), ["b"])

    def test_resume_all_keeps_the_pause_of_a_project_with_no_lead(self):
        self.no_lead_in("a")
        self.seed_queues(a="queue: paused", b="queue: paused")
        st = json.loads((self.ops / "ops-state.json").read_text())
        st["paused_by_ops"] = {"a": NOW, "b": NOW}
        (self.ops / "ops-state.json").write_text(json.dumps(st))
        self.event("1.json", ok("ab:ops:resume-all"))
        self.consume()
        self.assertEqual((self.lines, self.audit()[-1]["result"]), ([("b", RESUME)], "queued 1"))
        self.assertEqual(list(self.state()["paused_by_ops"]), ["a"])

    def test_a_slash_pause_with_no_lead_pauses_nothing_and_remembers_nothing(self):
        self.no_lead_in("a")
        self.event("1.json", {"type": "slash", "command": "pause", "project": "a", "user": "U1", "ts": NOW})
        self.consume()
        self.assertEqual(self.audit()[-1]["result"], "no lead running")
        self.assertEqual(self.state()["paused_by_ops"], {})

    def test_pause_all_confirm_expired(self):
        # mutation: drop the 60 s check -> the pause line is sent and the test fails
        self.seed_queues(a="queue: running x (1/2)")
        self.event("1.json", ok(f"ab:ops:pause-all-confirm:{int(NOW * 1000) - 61000}"))
        self.consume()
        self.assertEqual(self.lines, [])
        self.assertEqual(self.audit()[-1]["result"], "expired")

    def test_resume_all_hits_paused_projects(self):
        self.seed_queues(a="queue: paused", b="queue: running y (1/1)")
        self.event("1.json", ok("ab:ops:resume-all"))
        self.consume()
        self.assertEqual(self.lines, [("a", RESUME)])

    def test_resume_all_after_pause_all_when_queue_still_reads_running(self):
        # the pause is a lead line: the task list (and so queues) still reads running afterwards
        self.seed_queues(a="queue: running x (1/2)", b="queue: running y (1/1)")
        self.event("1.json", ok(f"ab:ops:pause-all-confirm:{int(NOW * 1000)}"))
        self.event("2.json", ok("ab:ops:resume-all"))
        self.event("3.json", ok("ab:ops:resume-all"))
        self.consume()
        self.assertEqual(self.lines, [("a", PAUSE), ("b", PAUSE), ("a", RESUME), ("b", RESUME)])
        self.assertEqual([r["result"] for r in self.audit()[-2:]], ["queued 2", "queued 0"])
        self.assertEqual(json.loads((self.ops / "ops-state.json").read_text())["paused_by_ops"], {})

    def test_slash_pause_then_resume_all_resumes_it_when_queue_reads_running(self):
        # mutation: remove the st["paused_by_ops"][project] = ... line in handle_event -> resume-all sends nothing
        self.seed_queues(a="queue: running x (1/2)")
        self.event("1.json", {"type": "slash", "command": "pause", "project": "a", "user": "U1", "ts": NOW})
        self.event("2.json", ok("ab:ops:resume-all"))
        self.consume()
        self.assertEqual(self.lines, [("a", PAUSE), ("a", RESUME)])
        self.assertEqual(self.state()["paused_by_ops"], {})

    def test_slash_resume_clears_paused_by_ops(self):
        self.seed_queues(a="queue: running x (1/2)")
        self.event("1.json", {"type": "slash", "command": "pause", "project": "a", "user": "U1", "ts": NOW})
        self.event("2.json", {"type": "slash", "command": "resume", "project": "a", "user": "U1", "ts": NOW})
        self.consume()
        self.assertEqual(self.state()["paused_by_ops"], {})
        self.assertEqual(self.lines, [("a", PAUSE), ("a", RESUME)])

    def test_resume_all_does_not_double_send_when_paused_by_ops_and_reads_paused(self):
        self.seed_queues(a="queue: paused")
        st = json.loads((self.ops / "ops-state.json").read_text())
        st["paused_by_ops"] = {"a": NOW}
        (self.ops / "ops-state.json").write_text(json.dumps(st))
        self.event("1.json", ok("ab:ops:resume-all"))
        self.consume()
        self.assertEqual(self.lines, [("a", RESUME)])

    def test_repeated_pause_all_files_send_per_file(self):
        self.seed_queues(a="queue: running x (1/2)")
        for n in ("1.json", "2.json"):
            self.event(n, ok(f"ab:ops:pause-all-confirm:{int(NOW * 1000)}"))
        self.consume()
        self.consume()   # files are gone: nothing more
        self.assertEqual(self.lines, [("a", PAUSE), ("a", PAUSE)])

    def test_events_processed_in_filename_order(self):
        # mutation: iterate an unsorted glob -> order flips on filesystems that list reverse; here sorted() removal is checked via the reversed glob
        self.seed_queues(a="queue: running x (1/2)")
        self.event("2-b.json", {"type": "slash", "command": "resume", "project": "a", "user": "U1", "ts": NOW})
        self.event("1-a.json", {"type": "slash", "command": "pause", "project": "a", "user": "U1", "ts": NOW})
        real = Path.glob
        with mock.patch.object(Path, "glob", lambda self_, pat: reversed(list(real(self_, pat)))):
            self.consume()
        self.assertEqual([t for _, t in self.lines], [PAUSE, RESUME])

    def seed_merge(self, src="merge:7", spec="s1", ts=NOW):
        k = okey("a", src)
        st = json.loads((self.ops / "ops-state.json").read_text()) if (self.ops / "ops-state.json").exists() else {}
        st.setdefault("approvals", {})[k] = {"project": "a", "kind": "merge", "src_key": src, "spec": spec, "title": "t", "link": "", "ts": ts}
        (self.ops / "ops-state.json").write_text(json.dumps(st))
        return k

    def test_merge_calls_on_merge_and_edits_both_copies(self):
        k = self.seed_merge()
        self.event("1.json", ok(f"ab:ops:merge:{k}"))
        self.consume()
        (m,) = self.merges
        self.assertEqual((m[0], m[1], m[2]["kind"], m[2]["spec"]), ("a", "merge:7", "merge", "s1"))
        (ed,) = self.outbox()
        self.assertEqual(ed, {"op": "edit", "key": k, "text": "✅ a: merge approved — sent to the lead"})
        (ped,) = self.outbox(self.pd)
        self.assertEqual(ped, {"op": "edit", "key": "merge:7", "text": "✅ merge approved — sent to the lead"})
        self.assertEqual(self.audit()[-1]["result"], "merged abc")
        self.assertEqual(self.state()["approvals"], {})
        self.event("2.json", ok(f"ab:ops:merge:{k}"))   # second tap: record is gone
        self.consume()
        self.assertEqual(len(self.merges), 1)
        self.assertEqual(self.audit()[-1]["result"], "unknown")

    def test_merge_failure_keeps_record_and_audits_error(self):
        # mutation: pop the record before calling on_merge -> the record is gone and the test fails
        k = self.seed_merge()
        def boom(*a):
            raise RuntimeError("boom\nsecond line")
        self.on_merge = boom
        self.event("1.json", ok(f"ab:ops:merge:{k}"))
        self.consume()
        self.assertIn(k, self.state()["approvals"])
        self.assertEqual(self.audit()[-1]["result"], "error: boom")
        self.assertEqual(self.outbox(), [])
        self.assertEqual(list((self.ops / "events").glob("*.json")), [])

    def test_stale_merge_edit_is_info_not_needs_you(self):
        k = self.seed_merge()
        self.on_merge = lambda *a: {"result": "stale", "text": "branch changed since this was posted"}
        self.event("1.json", ok(f"ab:ops:merge:{k}"))
        self.consume()
        self.assertEqual(self.outbox()[-1]["text"], "ℹ️ a: branch changed since this was posted")
        self.assertEqual(self.outbox(self.pd)[-1]["text"], "ℹ️ branch changed since this was posted")

    def test_keep_edits_both_copies(self):
        # mutation: edit only the ops copy -> the project outbox stays empty and the test fails
        k = self.seed_merge("merge:8", "s2")
        self.event("1.json", ok(f"ab:ops:keep:{k}"))
        self.consume()
        self.assertEqual(self.lines, [("a", "[Discord] keep branch for s2")])
        self.assertEqual(self.outbox()[-1], {"op": "edit", "key": k, "text": "✅ a: kept"})
        self.assertEqual(self.outbox(self.pd)[-1], {"op": "edit", "key": "merge:8", "text": "✅ kept"})
        self.assertEqual(self.state()["approvals"], {})

    def test_keep_names_the_branch_when_the_record_has_it(self):
        k = self.seed_merge("merge:9:abcdef01", "s3")
        st = json.loads((self.ops / "ops-state.json").read_text())
        st["approvals"][k]["branch"] = "feat/z"
        (self.ops / "ops-state.json").write_text(json.dumps(st))
        self.event("1.json", ok(f"ab:ops:keep:{k}"))
        self.consume()
        self.assertEqual(self.outbox()[-1]["text"], "✅ a: kept: feat/z")
        self.assertEqual(self.outbox(self.pd)[-1]["text"], "✅ kept: feat/z")

    def test_event_exception_audited_as_error(self):
        # mutation: drop the audit line in consume's except -> no `error:` audit and the test fails
        def bad(p, t):
            raise OSError("disk gone\nmore")
        self.event("1.json", {"type": "slash", "command": "pause", "project": "a", "user": "U1", "ts": NOW})
        ops.consume(bad, lambda argv: "", NOW, on_merge=self.on_merge)
        self.assertEqual(self.audit()[-1]["result"], "error: disk gone")

    def test_known_project_from_last_tick_or_discord_dir(self):
        # mutation: back to bridge.json-only -> a project with a bare discord dir or only in the last tick is "unknown project"
        bare = tc_env.discord_dir("bare")
        bare.mkdir(parents=True)
        self.tick([rec("ticked")])
        for name in ("bare", "ticked", "nowhere"):
            self.event(f"{name}.json", {"type": "slash", "command": "pause", "project": name, "user": "U1", "ts": NOW})
        self.consume()
        self.assertEqual(sorted(p for p, _ in self.lines), ["bare", "ticked"])
        self.assertEqual([a["result"] for a in self.audit()], ["queued", "unknown project", "queued"])   # bare, nowhere, ticked

    def test_slash_pause_resume_and_unknown_project(self):
        self.event("1.json", {"type": "slash", "command": "pause", "project": "a", "user": "U1", "ts": NOW})
        self.event("2.json", {"type": "slash", "command": "resume", "project": "nope", "user": "U1", "ts": NOW})
        self.consume()
        self.assertEqual(self.lines, [("a", PAUSE)])
        self.assertEqual(self.audit()[-1]["result"], "unknown project")

    def _views(self, queue, specs):
        (self.ops / "views.json").write_text(json.dumps({"queue": queue, "specs": specs, "leads": {p: {} for p in queue}}))

    def test_queue_slash_without_project_posts_one_card_per_lead(self):
        # mutation: leave /queue behind the _known(project) check -> "unknown project" and no card
        self._views({"a": "a queue", "b": "b queue", "c": "c queue"},
                    {"a": [{"key": "3", "label": "spec three", "summary": "S3"}, {"key": "5", "label": "spec five", "summary": "S5"}], "b": [], "c": []})
        r = ops.handle_event(None, self.ops, {"type": "slash", "command": "queue", "project": None, "user": "U1", "ts": NOW}, self.add, {"U1"})
        self.assertEqual(r, "posted 3")
        self.assertEqual(self.audit()[-1]["result"], "posted 3")
        o = self.outbox()
        self.assertEqual([x["op"] for x in o], ["post"] * 3)
        self.assertEqual([x["text"] for x in o], ["ℹ️ a queue", "ℹ️ b queue", "ℹ️ c queue"])
        self.assertEqual(o[0]["select"], {"custom_id": "ab:ops:spec:a", "placeholder": "Pick a spec",
                                          "options": [{"label": "spec three", "value": "3"}, {"label": "spec five", "value": "5"}]})
        self.assertNotIn("select", o[1])
        self.assertNotIn("select", o[2])

    def test_queue_slash_posts_cards_only_for_projects_with_a_lead(self):
        # mutation: iterate views["queue"] instead of views["leads"] -> a card for b too
        self.configure(); self.project("a"); self.project("b")
        ops.tick([rec("a"), rec("b")], {"a": [], "b": []}, None, NOW, self.add, lead_info={"a": {"pane": "%1"}}, holder_panes=lambda p: set())
        before = len(self.outbox())
        r = ops.handle_event(None, self.ops, {"type": "slash", "command": "queue", "project": None, "user": "U1", "ts": NOW}, self.add, {"U1"})
        self.assertEqual(r, "posted 1")
        posts = [x for x in self.outbox()[before:] if x["op"] == "post"]
        self.assertEqual(len(posts), 1)
        self.assertEqual(posts[0]["text"], "ℹ️ " + json.loads((self.ops / "views.json").read_text())["queue"]["a"])

    def test_queue_slash_reads_the_specs_a_real_tick_wrote(self):
        self.configure(); self.project("a")
        root = Path(self.tmp.name) / "repo"
        (root / "docs" / "superpowers" / "specs").mkdir(parents=True)
        (root / "docs" / "superpowers" / "specs" / "2026-01-01-x-design.md").write_text("# My Title\n\n## Problem\n\nfoo\n")
        subj = "Plan & run: docs/superpowers/specs/2026-01-01-x-design.md"
        ops.tick([rec("a")], {"a": [{"id": "2", "subject": subj, "status": "pending"}]}, None, NOW, self.add,
                 lead_info={"a": {"pane": "%1", "root": str(root)}}, holder_panes=lambda p: set())
        specs = json.loads((self.ops / "views.json").read_text())["specs"]["a"]
        self.assertTrue(specs)
        before = len(self.outbox())
        ops.handle_event(None, self.ops, {"type": "slash", "command": "queue", "project": None, "user": "U1", "ts": NOW}, self.add, {"U1"})
        (o,) = self.outbox()[before:]
        self.assertEqual([(x["value"], x["label"]) for x in o["select"]["options"]], [(x["key"], x["label"]) for x in specs])

    def test_queue_card_cuts_to_25_options_and_says_how_many_more(self):
        specs = [{"key": str(n), "label": f"s{n}", "summary": "x"} for n in range(1, 31)]
        self._views({"a": "a queue"}, {"a": specs})
        ops.handle_event(None, self.ops, {"type": "slash", "command": "queue", "project": None, "user": "U1", "ts": NOW}, self.add, {"U1"})
        (o,) = self.outbox()
        self.assertEqual(len(o["select"]["options"]), 25)
        self.assertEqual(o["text"].splitlines()[-1], "\u2026 5 more")

    def test_queue_slash_with_a_project_is_not_a_card_request(self):
        self._views({"a": "a queue"}, {"a": []})
        ops.handle_event(None, self.ops, {"type": "slash", "command": "queue", "project": "nope", "user": "U1", "ts": NOW}, self.add, {"U1"})
        self.assertEqual(self.outbox(), [])
        self.assertEqual(self.audit()[-1]["result"], "unknown project")

    def test_ideas_slash_from_a_project_bridge_stays_in_that_project(self):
        # mutations: request(..., "_ops") for a project bridge -> the request file says "_ops" and the post, click edit and expiry land in the ops outbox;
        # refusal dropped -> /ideas from bridge a with project b returns "asked" and adds a line
        import discord_ideas as di
        ideas_dir = Path(self.tmp.name) / "ideas"
        ideas_dir.mkdir()
        (ideas_dir / "a.md").write_text("- [ ] 2026-11-18 10:00 · a one\n")
        with mock.patch.dict(os.environ, {"TC_IDEAS_DIR": str(ideas_dir)}), mock.patch.object(ops.ideas, "_kick"):
            r = ops.handle_event(None, self.ops, {"type": "slash", "command": "ideas", "project": "a", "bridge": "a", "user": "U1", "ts": NOW}, self.add, {"U1"})
            self.assertEqual(r, "asked")
            T = time.time()
            req = self.lines[-1][1].split()[2].rstrip(":")
            self.assertEqual(json.loads((self.ops / "ideas" / f"req-{req}.json").read_text())["bridge"], "a")
            ids = [i for i, _, _ in di.open_ideas("a")]
            self.assertEqual(di.post({"request": req, "groups": [{"title": "G", "emoji": "🔧", "project": "a", "ideas": ids}]}, T + 1)[0], 0)
            self.assertEqual([o["key"] for o in self.outbox(self.pd)], [f"ideas-{req}-0"])
            self.assertEqual(di.click("U1", f"ab:ideas:park:{req}:0", self.add, T + 2), "parked")
            self.assertEqual([o["op"] for o in self.outbox(self.pd)], ["post", "edit"])
        self.assertEqual(self.outbox(), [])
        r2 = ops.handle_event(None, self.ops, {"type": "slash", "command": "ideas", "project": None, "bridge": "a", "user": "U1", "ts": NOW}, self.add, {"U1"})
        req2 = self.lines[-1][1].split()[2].rstrip(":")
        self.assertEqual(di.expire(time.time() + 10_000), 1)
        self.assertEqual([o["key"] for o in self.outbox(self.pd)][-1], f"ideas-{req2}-timeout")
        self.assertEqual(self.outbox(), [])
        n_lines, n_pd = len(self.lines), len(self.outbox(self.pd))
        r3 = ops.handle_event(None, self.ops, {"type": "slash", "command": "ideas", "project": "b", "bridge": "a", "user": "U1", "ts": NOW}, self.add, {"U1"})
        self.assertEqual(r3, "refused: other project")
        self.assertEqual(len(self.lines), n_lines)
        self.assertEqual(len(self.outbox(self.pd)), n_pd)
        self.assertEqual(self.outbox(), [])

    def test_ideas_goes_to_the_project_lead(self):   # mutation: add_line("other", ...) -> the session is not "p"
        import discord_ideas as di
        ideas_dir = Path(self.tmp.name) / "ideas"
        ideas_dir.mkdir()
        (ideas_dir / "p.md").write_text("- [ ] 2026-11-18 10:00 · p one\n")
        add = mock.Mock()
        with mock.patch.dict(os.environ, {"TC_IDEAS_DIR": str(ideas_dir)}):
            self.assertEqual(di.request("p", "_ops", add, NOW), "asked")
        (req,) = (self.ops / "ideas").glob("req-*.json")
        rid = json.loads(req.read_text())["id"]
        add.assert_called_once_with("p", f"[Discord] /ideas {rid}: group the open ideas of p, "
                                         "then run tmux-ctl discord ideas-post with the groups JSON")

    def test_ideas_without_project_asks_no_one(self):   # mutation: drop the None check -> add_line is called
        import discord_ideas as di
        add = mock.Mock()
        self.assertEqual(di.request(None, "_ops", add, NOW), "no project")
        add.assert_not_called()
        self.assertEqual(list((self.ops / "ideas").glob("req-*.json")), [])

    def test_analytics_click_routes_and_audits(self):   # mutation: no ab:analytics branch in _click -> audit says "ignored"
        self.configure()
        self.event("1-a.json", ok("ab:analytics:idea:2026-W47:2"))
        with mock.patch.object(ops.analytics_post, "click", return_value="filed") as c:
            self.consume()
        c.assert_called_once_with(self.ops, "U1", "ab:analytics:idea:2026-W47:2", NOW)
        self.assertEqual(json.loads((self.ops / "audit.jsonl").read_text().splitlines()[-1])["result"], "filed")

    def test_modal_idea_and_new_spec(self):
        with mock.patch.object(ops.ideas, "add") as add:
            self.event("1.json", {"type": "modal", "form": "idea", "project": "a", "fields": {"title": "T  x", "text": "more\ndetail"}, "user": "U1", "ts": NOW})
            self.event("2.json", {"type": "modal", "form": "new-spec", "project": "a", "fields": {"what": "do  it", "why": "b" * 400}, "user": "U1", "ts": NOW})
            self.consume()
        add.assert_called_once_with("a", "T x", detail="more\ndetail")
        (p, text), = self.lines
        self.assertEqual(p, "a")
        self.assertEqual(text, "[Discord] new spec request: do it — " + "b" * 300)

    def test_read_and_rejected_audited(self):
        self.event("1.json", {"type": "read", "what": "/status", "user": "U1", "ts": NOW})
        self.event("2.json", {"type": "rejected", "what": "ab:ops:resume-all", "user": "EVIL", "ts": NOW})
        self.consume()
        self.assertEqual([a["result"] for a in self.audit()], ["answered", "rejected"])

    def test_handle_event_defaults_project_and_audits_to_d(self):
        allow = {"U1"}
        r = ops.handle_event("a", self.pd, {"type": "slash", "command": "pause", "user": "U1", "ts": NOW}, self.add, allow)
        self.assertEqual(self.lines, [("a", PAUSE)])
        self.assertEqual(r, "queued")
        self.assertTrue((self.pd / "audit.jsonl").exists())

    def audit(self):
        return [json.loads(l) for l in (self.ops / "audit.jsonl").read_text().splitlines()]


class FakeGauth:
    """Stands in for the gauth module: nothing here starts gcloud or a tmux window."""
    class GauthError(Exception):
        pass

    def __init__(self):
        self.calls, self.cfg, self.waiting = [], {"adc": True, "impersonate": "", "account": ""}, False
        self.url, self.res, self.start_err, self.send_err, self.check = "https://accounts.google.com/o/oauth2/auth?x=1", ("ok", "Credentials saved"), None, None, "token ok"
        self.no_config = False

    def load_config(self, p):
        self.calls.append(("load_config", p))
        if self.no_config:
            raise self.GauthError(f"no gauth config for {p}; set it at the terminal: tmux-ctl gauth config {p} …")
        return self.cfg

    def status(self, p):
        return "waiting" if self.waiting else "idle"

    def start(self, p):
        self.calls.append(("start", p))
        if self.start_err:
            raise self.start_err
        return "gauth-" + p

    def read_url(self, p, tmux=None, timeout=15):
        self.calls.append(("read_url", p))
        return self.url

    def send_code(self, p, code):
        self.calls.append(("send_code", p, code))
        if self.send_err:
            raise self.send_err

    def result(self, p):
        self.calls.append(("result", p))
        return self.res

    def token_check(self, cfg):
        return self.check

    def close(self, p):
        self.calls.append(("close", p))


class FakeClock:
    def __init__(self, t=NOW):
        self.t = t

    def __call__(self):
        return self.t

    def sleep(self, s):
        self.t += s


CODE = "4/0AQSTgQ-SECRET-CODE-123"


class LeadGauth(Base):
    def setUp(self):
        super().setUp()
        self.configure()
        self.pd = self.project("a")
        self.g, self.clock, self.runs = FakeGauth(), FakeClock(), []
        for patcher in (mock.patch.object(ops, "gauth", self.g), mock.patch.object(ops, "_clock", self.clock),
                        mock.patch.object(ops, "_sleep", self.clock.sleep)):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.run_out = "restarted a: pane %5"
        self.run_err = None
        self.tmux_sessions = [("a", "", "")]
        self.tmux_windows = {"a": [("claude", "@1", "%5")]}
        patcher = mock.patch.object(ops, "_tmux", self.fake_tmux)
        patcher.start()
        self.addCleanup(patcher.stop)

    def fake_tmux(self, *a, check=False):
        sep = "~|~"
        if a[0] == "list-sessions":
            return "".join(f"{n}{sep}{g}{sep}{b}\n" for n, g, b in self.tmux_sessions)
        if a[0] == "list-windows":
            sess = a[a.index("-t") + 1].lstrip("=").rstrip(":")
            if sess not in self.tmux_windows:
                raise RuntimeError(f"can't find session: {sess}")
            return "".join(f"{n}{sep}{i}{sep}{p}\n" for n, i, p in self.tmux_windows[sess])
        return ""

    def fake_run(self, argv):
        self.runs.append(argv)
        if self.run_err:
            raise self.run_err
        return self.run_out

    def send(self, ev, name="1.json"):
        self.event(name, ev)
        ops.consume(self.add, self.fake_run, NOW, spawn=lambda f: f())

    def audit(self):
        return [json.loads(l) for l in (self.ops / "audit.jsonl").read_text().splitlines()]

    def ireplies(self):
        return [o for o in self.outbox() if o["op"] == "ireply"]

    def lead(self, action="restart", user="U1", project="a", **kw):
        return {"type": "slash", "command": "lead", "action": action, "project": project, "user": user, "iid": "I1", "ts": NOW, **kw}

    def gauth(self, **kw):
        return {"type": "slash", "command": "gauth", "project": "a", "user": "U1", "iid": "I2", **kw}

    def modal(self, user="U1", code=CODE, project="a"):
        return {"type": "modal", "form": "gauth", "project": project, "user": user, "text": code, "ts": NOW}

    def pending(self):
        return json.loads((self.ops / "gauth-pending.json").read_text())

    def seed_pending(self, url_ts=NOW, user="U1"):
        (self.ops / "gauth-pending.json").write_text(json.dumps({"a": {"project": "a", "user": user, "iid": "I2", "url_ts": url_ts}}))

    # ---- /lead ----
    def ctl(self, *rest):
        return [str(ops.discord_dialogs.BIN / "tmux-ctl"), "engine", "pane", *rest]

    def test_lead_restart_runs_engine_pane_restart_and_ireplies_its_line(self):
        self.send(self.lead("restart"))
        self.assertEqual(self.runs, [self.ctl("restart", "%5", "--project", "a")])
        self.assertEqual(self.ireplies(), [{"op": "ireply", "iid": "I1", "content": "ℹ️ restarted a: pane %5"}])
        self.assertEqual((self.audit()[-1]["target"], self.audit()[-1]["result"]), ("a:lead:restart", "restarted"))

    def test_lead_restart_through_a_grouped_projects_member_session(self):
        self.tmux_sessions = [("a-web1", "a", ""), ("a-bg", "", "1")]
        self.tmux_windows = {"a-web1": [("claude", "@1", "%7")]}
        self.send(self.lead("restart"))
        self.assertEqual(self.runs, [self.ctl("restart", "%7", "--project", "a")])

    def test_lead_restart_finds_claude_next(self):
        self.tmux_windows = {"a": [("claude-next", "@2", "%9")]}
        self.send(self.lead("restart"))
        self.assertEqual(self.runs, [self.ctl("restart", "%9", "--project", "a")])

    def test_lead_restart_without_a_lead_pane_starts_one(self):
        self.tmux_windows = {"a": [("shell", "@3", "%1")]}
        self.send(self.lead("restart"))
        self.assertEqual(self.runs, [self.ctl("start", "--role", "lead", "--session", "a", "--project", "a")])

    def test_lead_handoff_swaps_the_pane_with_the_newest_doc(self):
        (self.ops / "views.json").write_text(json.dumps({"leads": {"a": {"doc": "/h/new.md"}}}))
        self.send(self.lead("handoff"))
        self.assertEqual(self.runs[0], self.ctl("swap", "%5", "--doc", "/h/new.md", "--project", "a"))
        self.assertEqual(self.audit()[-1]["result"], "restarted")

    def test_lead_handoff_through_a_grouped_member_and_claude_next(self):
        (self.ops / "views.json").write_text(json.dumps({"leads": {"a": {"doc": "/h/new.md"}}}))
        self.tmux_sessions = [("a-web1", "a", "")]
        self.tmux_windows = {"a-web1": [("claude-next", "@2", "%9")]}
        self.send(self.lead("handoff"))
        self.assertEqual(self.runs[0], self.ctl("swap", "%9", "--doc", "/h/new.md", "--project", "a"))

    def test_lead_handoff_without_a_lead_pane_replies_and_runs_nothing(self):
        (self.ops / "views.json").write_text(json.dumps({"leads": {"a": {"doc": "/h/new.md"}}}))
        self.tmux_sessions = []
        self.send(self.lead("handoff"))
        self.assertEqual(self.runs, [])
        self.assertEqual(self.ireplies()[0]["content"], "ℹ️ no lead pane for a")
        self.assertEqual(self.audit()[-1]["result"], "no lead pane")

    def test_lead_handoff_without_a_doc_does_not_restart(self):
        self.send(self.lead("handoff"))
        self.assertEqual(self.runs, [])
        self.assertEqual(self.ireplies()[0]["content"], "ℹ️ no handoff doc for a")
        self.assertEqual(self.audit()[-1]["result"], "no handoff doc")

    def test_lead_failure_is_ireplied_and_audited(self):
        self.run_err = RuntimeError("engine: no claude window")
        self.send(self.lead("restart"))
        self.assertEqual(self.ireplies()[0]["content"], "ℹ️ lead restart failed: engine: no claude window")
        self.assertEqual(self.audit()[-1]["result"], "failed")

    def test_lead_bad_action_or_unknown_project_runs_nothing(self):
        self.send(self.lead("nuke"), "1.json")
        self.send(self.lead("restart", project="nope"), "2.json")
        self.send(self.lead("restart", user="EVIL"), "3.json")
        self.assertEqual(self.runs, [])
        self.assertEqual([a["result"] for a in self.audit()], ["ignored", "unknown project", "rejected"])

    # ---- /gauth slash ----
    def test_gauth_no_config_ireplies_the_hint(self):
        self.g.no_config = True
        self.send(self.gauth())
        self.assertIn("tmux-ctl gauth config a", self.ireplies()[0]["content"])
        self.assertNotIn(("start", "a"), self.g.calls)
        self.assertEqual(self.audit()[-1]["result"], "no config")

    def test_gauth_already_waiting_is_refused(self):
        self.g.waiting = True
        self.send(self.gauth())
        self.assertNotIn(("start", "a"), self.g.calls)
        self.assertIn("already", self.ireplies()[0]["content"])
        self.assertEqual(self.audit()[-1]["result"], "busy")

    def test_gauth_sends_the_url_privately_with_the_button_and_stores_pending(self):
        # mutation: drop private=True -> the URL would be posted to the channel when the interaction expires
        self.send(self.gauth())
        r, = self.ireplies()
        self.assertTrue(r["private"])
        self.assertIn(self.g.url, r["content"])
        self.assertIn("10 min", r["content"])
        self.assertEqual(r["components"], [[{"label": "Enter code", "style": 1, "custom_id": "ab:gauth:code:a"}]])
        self.assertEqual(self.pending(), {"a": {"project": "a", "user": "U1", "iid": "I2", "url_ts": NOW}})
        self.assertEqual(self.audit()[-1]["result"], "url sent")

    def test_gauth_url_never_appears_polls_30s_then_closes(self):
        self.g.url = None
        self.send(self.gauth())
        self.assertIn(("close", "a"), self.g.calls)
        self.assertGreaterEqual(self.clock.t - NOW, 30)
        self.assertLess(self.clock.t - NOW, 40)
        self.assertEqual(self.audit()[-1]["result"], "failed")
        self.assertEqual(json.loads((self.ops / "gauth-pending.json").read_text()), {})

    # ---- /gauth modal ----
    def test_modal_same_user_within_window_sends_code_and_reports(self):
        self.seed_pending(url_ts=NOW - 599)
        self.send(self.modal())
        self.assertIn(("send_code", "a", CODE), self.g.calls)
        self.assertIn(("close", "a"), self.g.calls)
        self.assertIn("token ok", self.ireplies()[0]["content"])
        self.assertEqual(self.ireplies()[0]["iid"], "I2")
        self.assertTrue(self.ireplies()[0].get("private"))   # mutation: drop private -> an expired interaction posts the outcome to the channel
        self.assertEqual(self.audit()[-1]["result"], "authenticated")
        self.assertEqual(json.loads((self.ops / "gauth-pending.json").read_text()), {})

    def test_modal_auth_error_is_reported(self):
        self.seed_pending()
        self.g.res = ("error", "ERROR: invalid_grant")
        self.send(self.modal())
        self.assertIn("invalid_grant", self.ireplies()[0]["content"])
        self.assertEqual(self.audit()[-1]["result"], "auth failed")
        self.assertIn(("close", "a"), self.g.calls)

    def test_modal_non_allowlisted_user_is_rejected_and_sends_nothing(self):
        self.seed_pending()
        self.send(self.modal(user="U2"))
        self.assertFalse([c for c in self.g.calls if c[0] == "send_code"])
        self.assertEqual(self.audit()[-1]["result"], "rejected")   # U2 is not on the allowlist either

    def test_modal_allowlisted_other_user_is_ignored(self):
        (self.ops / "access.json").write_text(json.dumps({"allowFrom": ["U1", "U2"]}))
        self.seed_pending()
        self.send(self.modal(user="U2"))
        self.assertFalse([c for c in self.g.calls if c[0] == "send_code"])
        self.assertEqual(self.audit()[-1]["result"], "ignored")
        self.assertTrue((self.ops / "gauth-pending.json").exists())

    def test_modal_late_is_ignored_closes_and_says_timed_out(self):
        # mutation: change the 600 s window to 700 -> a 650 s old code is sent
        self.seed_pending(url_ts=NOW - 601)
        self.send(self.modal())
        self.assertFalse([c for c in self.g.calls if c[0] == "send_code"])
        self.assertIn(("close", "a"), self.g.calls)
        self.assertEqual(self.audit()[-1]["result"], "timed out")
        self.assertIn("timed out", self.ireplies()[0]["content"])
        self.assertTrue(self.ireplies()[0].get("private"))

    def test_lead_view_survives_a_non_dict_context_window(self):
        for bad in ("x", 5, None, ["a"]):
            v = ops.lead_view({"session_id": "s"}, set(), {"s": {"context_window": bad}}, "/nonexistent", 1.0)
            self.assertIsNone(v.get("context_pct"), bad)

    def test_modal_without_pending_is_ignored(self):
        self.send(self.modal())
        self.assertFalse([c for c in self.g.calls if c[0] == "send_code"])
        self.assertEqual(self.audit()[-1]["result"], "ignored")

    def test_modal_unknown_project_never_reaches_gauth(self):
        self.send(self.modal(project="../x"))
        self.assertEqual(self.g.calls, [])

    def test_code_never_in_audit_logs_posts_or_reraised_errors(self):
        # mutation: put the code in an audit target/result, a print, or let the GauthError text through -> a hit below
        import io
        import contextlib
        self.seed_pending()
        self.g.send_err = self.g.GauthError(f"tmux failed: {CODE}")
        err = io.StringIO()
        with contextlib.redirect_stderr(err), contextlib.redirect_stdout(err):
            self.send(self.modal(), "1.json")
        self.seed_pending()
        self.g.send_err = None
        self.g.res = ("error", f"ERROR: bad code {CODE}")
        with contextlib.redirect_stderr(err), contextlib.redirect_stdout(err):
            self.send(self.modal(), "2.json")
        files = [self.ops / "audit.jsonl"] + list((self.ops / "outbox").glob("*.json")) + [self.ops / "ops-state.json"]
        for f in files:
            self.assertEqual(f.read_text().count(CODE), 0, f.name)
        self.assertEqual(err.getvalue().count(CODE), 0)
        self.assertTrue(self.ireplies())

    # ---- tick ----
    def tick_now(self, now):
        return ops.tick([rec("a")], {}, None, now, self.add)

    # ---- the slow work leaves consume ----
    def test_consume_returns_before_any_slow_step(self):
        # mutation: call the worker inline in handle_event (spawn(fn) -> fn()) -> start/read_url/run happen inside consume
        spawned = []
        self.event("1.json", self.gauth())
        self.event("2.json", self.lead("restart"), )
        ops.consume(self.add, self.fake_run, NOW, spawn=spawned.append)
        self.assertEqual(len(spawned), 2)
        self.assertEqual(self.runs, [])
        self.assertEqual([c for c in self.g.calls if c[0] in ("start", "read_url")], [])
        self.assertEqual(self.ireplies(), [])
        self.assertIn("a", self.pending())   # written before the worker starts
        self.assertEqual(self.clock.t, NOW)
        spawned[0]()
        self.assertIn(("start", "a"), self.g.calls)

    def test_default_spawn_runs_the_worker_on_another_thread(self):
        import threading
        seen = []
        done = threading.Event()
        self.g.read_url = lambda p, tmux=None, timeout=15: (seen.append(threading.current_thread()), done.set(), self.g.url)[2]
        self.event("1.json", self.gauth())
        ops.consume(self.add, self.fake_run, NOW)
        self.assertTrue(done.wait(5))
        self.assertIsNot(seen[0], threading.main_thread())
        self.assertTrue(seen[0].daemon)
        seen[0].join(5)   # the worker still writes its reply and audit: let it finish before the temp dir goes
        self.assertFalse(seen[0].is_alive())

    def test_a_dead_gauth_worker_is_closed_by_the_tick_sweep(self):
        self.event("1.json", self.gauth())
        ops.consume(self.add, self.fake_run, NOW, spawn=lambda f: None)   # the worker never ran
        self.tick_now(NOW + 601)
        self.assertIn(("close", "a"), self.g.calls)
        self.assertEqual(self.audit()[-1]["result"], "timed out")

    def test_second_gauth_while_pending_is_busy(self):
        self.event("1.json", self.gauth())
        ops.consume(self.add, self.fake_run, NOW, spawn=lambda f: None)
        self.send(self.gauth(iid="I3"), "2.json")
        self.assertEqual(self.audit()[-1]["result"], "busy")

    def test_lead_run_wins_over_run_for_lead_restart(self):
        calls = []
        self.event("1.json", self.lead("restart"))
        ops.consume(self.add, self.fake_run, NOW, lead_run=lambda a: calls.append(a) or "ok line", spawn=lambda f: f())
        self.assertEqual(len(calls), 1)
        self.assertEqual(self.runs, [])
        self.assertEqual(self.ireplies()[0]["content"], "ℹ️ ok line")

    # ---- any exception in the worker closes the window ----
    def test_read_url_raising_closes_and_ireplies(self):
        # mutation: catch only GauthError in the slash worker -> window, .waiting and pending stay
        self.g.read_url = mock.Mock(side_effect=RuntimeError("tmux capture failed"))
        self.send(self.gauth())
        self.assertIn(("close", "a"), self.g.calls)
        self.assertFalse(json.loads((self.ops / "gauth-pending.json").read_text()))
        self.assertIn("RuntimeError", self.ireplies()[0]["content"])
        self.assertEqual(self.audit()[-1]["result"], "failed")

    def test_result_raising_closes_and_ireplies(self):
        self.seed_pending()
        self.g.result = mock.Mock(side_effect=RuntimeError("tmux capture failed"))
        self.send(self.modal())
        self.assertIn(("close", "a"), self.g.calls)
        self.assertFalse(json.loads((self.ops / "gauth-pending.json").read_text()))
        self.assertIn("RuntimeError", self.ireplies()[0]["content"])
        self.assertEqual(self.audit()[-1]["result"], "auth failed")

    def test_start_raising_plain_exception_closes(self):
        self.g.start_err = RuntimeError("boom")
        self.send(self.gauth())
        self.assertIn(("close", "a"), self.g.calls)
        self.assertEqual(self.audit()[-1]["result"], "failed")

    def test_modal_resubmit_while_sending_is_ignored(self):
        self.seed_pending()
        self.event("1.json", self.modal())
        ops.consume(self.add, self.fake_run, NOW, spawn=lambda f: None)
        self.send(self.modal(), "2.json")
        self.assertFalse([c for c in self.g.calls if c[0] == "send_code"])
        self.assertEqual(self.audit()[-1]["result"], "ignored")

    def test_tick_closes_a_timed_out_gauth(self):
        # mutation: drop the tick sweep -> window stays open and pending stays
        self.seed_pending(url_ts=NOW - 601)
        self.tick_now(NOW)
        self.assertIn(("close", "a"), self.g.calls)
        self.assertEqual(json.loads((self.ops / "gauth-pending.json").read_text()), {})
        self.assertIn("timed out", self.ireplies()[0]["content"])
        self.assertTrue(self.ireplies()[0].get("private"))
        self.assertEqual((self.audit()[-1]["target"], self.audit()[-1]["result"]), ("a:gauth", "timed out"))

    def test_tick_leaves_a_fresh_gauth_alone(self):
        self.seed_pending(url_ts=NOW - 100)
        self.tick_now(NOW)
        self.assertNotIn(("close", "a"), self.g.calls)
        self.assertIn("a", json.loads((self.ops / "gauth-pending.json").read_text()))


class ControlsHooks(Base):
    """The hook discord_controls has into discord_ops (slash/modal/read/rejected events), driven through the real controls step."""
    SRC = "%5:" + hashlib.sha1(b"x").hexdigest()

    def setUp(self):
        super().setUp()
        self.configure()
        self.pd = self.project("a")
        (self.pd / "access.json").write_text(json.dumps({"allowFrom": ["U1"]}))
        self.shows = {"w1": "T:Bash\nP:x\n", "w2": "T:Edit\nP:y\n"}

    def run_(self, argv):
        if argv[3] == "show":
            if self.shows.get(argv[2]) is None:
                raise RuntimeError("approve: no permission prompt")
            return self.shows[argv[2]]
        return ""

    def step(self, needs=("w1",)):
        import discord_controls as dc
        r = {"needs_you": [{"window": w, "pane": "%5", "kind": "claude", "reason": ""} for w in needs]}
        dc.step("a", r, NOW, self.run_, self.add)

    def test_slash_modal_read_rejected_routed_to_handle_event(self):
        # mutation: delete the routing branch in consume_events -> these fall to the click audit and the results differ
        evs = [{"type": "slash", "command": "pause", "project": "a", "user": "U1", "ts": NOW},
               {"type": "read", "what": "/status", "user": "U1", "ts": NOW},
               {"type": "rejected", "what": "/pause", "user": "EVIL", "ts": NOW}]
        for i, e in enumerate(evs):
            self.event(f"{i}.json", e, d=self.pd)
        with mock.patch.object(ops.ideas, "add"):
            self.event("3.json", {"type": "modal", "form": "idea", "fields": {"title": "T", "text": "d"}, "user": "U1", "ts": NOW}, d=self.pd)
            self.step(needs=())
        au = [json.loads(l) for l in (self.pd / "audit.jsonl").read_text().splitlines()]
        self.assertEqual([a["result"] for a in au], ["queued", "answered", "rejected", "idea added"])
        self.assertEqual(self.lines, [("a", PAUSE)])

    def test_controls_pause_sets_and_resume_clears_paused_by_ops(self):
        # mutation: controls call handle_event instead of handle_event_locked -> paused_by_ops stays empty
        self.event("0.json", {"type": "slash", "command": "pause", "project": "a", "user": "U1", "ts": NOW}, d=self.pd)
        self.step(needs=())
        self.assertEqual(list(self.state()["paused_by_ops"]), ["a"])
        self.event("1.json", {"type": "slash", "command": "resume", "project": "a", "user": "U1", "ts": NOW}, d=self.pd)
        self.step(needs=())
        self.assertEqual(self.state()["paused_by_ops"], {})


class FeedChanges(Base):
    def test_check_accepts_approval_and_post_key(self):
        df._check({"op": "approval", "key": "k", "kind": "perm", "text": "t", "mention_user": True})
        df._check({"op": "approval", "key": "k", "kind": "question", "text": "t", "mention_user": True, "link": "https://x", "project": "a"})
        df._check({"op": "post", "text": "t", "tier": "critical", "mention_user": True, "key": "k"})
        with self.assertRaises(ValueError):
            df._check({"op": "approval", "key": "k", "kind": "bogus", "text": "t", "mention_user": True})
        with self.assertRaises(ValueError):
            df._check({"op": "approval", "key": "k", "kind": "perm", "text": "t"})

    def test_approval_survives_cap(self):
        d = self.ops
        df.outbox_write(d, {"op": "approval", "key": "k", "kind": "perm", "text": "t", "mention_user": True})
        for _ in range(df.CAP + 5):
            df.outbox_write(d, {"op": "post", "text": "x", "tier": "progress", "mention_user": False})
        self.assertEqual(len([o for o in self.outbox() if o["op"] == "approval"]), 1)

    def test_decision_post_gets_key_and_merge_key(self):
        evs = [{"ts": 5, "project": "a", "spec": "s", "kind": "needs_you", "tier": "decision", "text": "hi", "refs": {}},
               {"ts": 6, "project": "a", "spec": "s", "kind": "merge_approval", "tier": "decision", "text": "m", "refs": {"task": "7"}}]
        ops_ = df.ops_for_events(evs, {})
        self.assertEqual(ops_[0]["key"], "dec:" + hashlib.sha1(b"5|hi").hexdigest()[:12])
        self.assertEqual(ops_[1]["key"], "merge:7")
        crit = df.ops_for_events([{"ts": 1, "project": "a", "spec": "", "kind": "x", "tier": "critical", "text": "c", "refs": {}}], {})
        self.assertNotIn("key", crit[0])


if __name__ == "__main__":
    unittest.main()
