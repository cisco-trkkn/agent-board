"""discord_feed core: spool writer, feed file, audit. Every test runs on a TC_STATE temp dir."""
import hashlib
import json
import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import discord_feed as df  # noqa: E402
import tc_env  # noqa: E402
from overview import RECORD_KEYS  # noqa: E402


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        p = mock.patch.dict(os.environ, {"TC_STATE": self.tmp.name})
        p.start()
        self.addCleanup(p.stop)
        self.dir = tc_env.discord_dir("proj")


class PathsTest(Base):
    def test_paths(self):
        self.assertEqual(tc_env.agent_base(), Path(self.tmp.name))
        self.assertEqual(self.dir, Path(self.tmp.name) / "discord" / "proj")
        self.assertEqual(tc_env.feed_path("proj"), Path(self.tmp.name) / "feed" / "proj.jsonl")

    def test_default_base(self):
        with mock.patch.dict(os.environ, {"HOME": "/h"}):
            os.environ.pop("TC_STATE")
            self.assertEqual(tc_env.agent_base(), Path("/h/.local/state/agent-board"))


def post(text="x", tier="progress", mention=False, **kw):
    return {"op": "post", "text": text, "tier": tier, "mention_user": mention, **kw}


class OutboxTest(Base):
    def names(self):
        return sorted(p.name for p in (self.dir / "outbox").glob("*.json"))

    def test_name_shape_and_order(self):
        for i in range(30):
            df.outbox_write(self.dir, post(str(i)))
        names = self.names()
        self.assertEqual(len(names), 30)
        for n in names:
            stem = n[:-5]
            ts, _, hid = stem.partition("-")
            self.assertEqual((len(ts), len(hid)), (13, 8))
            int(ts), int(hid, 16)
        texts = [json.loads((self.dir / "outbox" / n).read_text())["text"] for n in names]
        self.assertEqual(texts, [str(i) for i in range(30)])
        self.assertFalse(list((self.dir / "outbox").glob("*.tmp")))

    def test_order_when_clock_goes_back(self):
        with mock.patch("time.time", return_value=1700000000.0):
            for i in range(5):
                df.outbox_write(self.dir, post(str(i)))
        texts = [json.loads((self.dir / "outbox" / n).read_text())["text"] for n in self.names()]
        self.assertEqual(texts, [str(i) for i in range(5)])

    def test_two_threads_distinct_names_in_order_per_thread(self):
        import threading
        names = {0: [], 1: []}

        def work(k):
            for i in range(200):
                names[k].append(df.outbox_write(self.dir, post(f"{k}-{i}")).name)
        # the cap would delete files; read names from the return values only
        old = sys.getswitchinterval()
        sys.setswitchinterval(1e-6)   # make a thread switch inside the name generation likely
        self.addCleanup(sys.setswitchinterval, old)
        with mock.patch.object(df, "CAP", 10 ** 6), mock.patch.object(df.time, "time", side_effect=lambda: 1700000000.0):
            ts = [threading.Thread(target=work, args=(k,)) for k in (0, 1)]
            [t.start() for t in ts]
            [t.join() for t in ts]
        allnames = names[0] + names[1]
        self.assertEqual(len(set(allnames)), 400)
        self.assertEqual(len({n.split("-")[0] for n in allnames}), 400)   # distinct ms: order never rests on the random hex
        for k in (0, 1):
            self.assertEqual(names[k], sorted(names[k]))

    def test_validation(self):
        bad = [{"op": "nope"}, {"op": "card", "text": "t", "extra": 1}, {"op": "card"},
               post(tier="routine"), post(tier="loud"), {"op": "thread", "key": "k"},
               {"op": "archive", "key": "k", "x": 1}, "notadict",
               {"op": "post", "text": "x", "tier": "progress"}]
        for op in bad:
            with self.assertRaises(ValueError, msg=str(op)):
                df.outbox_write(self.dir, op)
        self.assertFalse((self.dir / "outbox").exists() and self.names())

    def test_valid_shapes(self):
        for op in (post(thread_key="t", link_thread_key="t", files=["/a"]), {"op": "card", "text": "c"},
                   {"op": "thread", "key": "k", "title": "T"}, {"op": "archive", "key": "k"}):
            df.outbox_write(self.dir, op)
        self.assertEqual(len(self.names()), 4)

    def test_cap_keeps_mentions(self):
        kinds = []
        for i in range(205):
            if i % 5 == 0:
                op = post(f"m{i}", tier="critical", mention=True)
            elif i % 3 == 0:
                op = {"op": "card", "text": f"c{i}"}
            else:
                op = post(f"p{i}")
            kinds.append(op)
            df.outbox_write(self.dir, op)
        names = self.names()
        self.assertEqual(len(names), 200)
        texts = [json.loads((self.dir / "outbox" / n).read_text()).get("text") for n in names]
        for i in range(0, 205, 5):
            self.assertIn(f"m{i}", texts)
        # cards went first: the oldest card is gone before any non-card, non-mention survivor was lost
        self.assertNotIn("c3", texts)
        self.assertIn("p1", texts)

    def test_cap_oldest_mention_survives_without_cards(self):
        df.outbox_write(self.dir, post("M", tier="decision", mention=True))
        for i in range(204):
            df.outbox_write(self.dir, post(f"p{i}"))
        texts = [json.loads((self.dir / "outbox" / n).read_text())["text"] for n in self.names()]
        self.assertEqual(len(texts), 200)
        self.assertIn("M", texts)
        self.assertNotIn("p0", texts)

    def test_cap_keeps_structural_ops(self):
        df.outbox_write(self.dir, {"op": "thread", "key": "k", "title": "T"})
        df.outbox_write(self.dir, {"op": "archive", "key": "old"})
        for i in range(205):
            df.outbox_write(self.dir, post(f"p{i}"))
        ops = [json.loads((self.dir / "outbox" / n).read_text()) for n in self.names()]
        self.assertEqual(len(ops), 200)
        self.assertEqual([o["op"] for o in ops if o["op"] in ("thread", "archive")], ["thread", "archive"])

    def test_prompt_and_edit_shapes(self):
        pr = {"op": "prompt", "key": "%1:ab", "window": "w", "tool": "Bash command", "lines": ["a", "b"], "tier": "decision", "mention_user": True}
        df.outbox_write(self.dir, pr)
        df.outbox_write(self.dir, {"op": "edit", "key": "%1:ab", "text": "t"})
        self.assertEqual(len(self.names()), 2)
        bad = [{k: v for k, v in pr.items() if k != "tool"}, {**pr, "x": 1}, {**pr, "lines": "a"}, {**pr, "lines": [1]},
               {**pr, "tier": "loud"}, {**pr, "mention_user": "yes"}, {**pr, "key": 3},
               {"op": "edit", "key": "k"}, {"op": "edit", "key": "k", "text": "t", "x": 1}, {"op": "edit", "key": "k", "text": 5}]
        for op in bad:
            with self.assertRaises(ValueError, msg=str(op)):
                df.outbox_write(self.dir, op)
        self.assertEqual(len(self.names()), 2)

    def test_cap_keeps_prompt_and_edit(self):  # mutation: drop them in _enforce_cap -> they vanish
        df.outbox_write(self.dir, {"op": "prompt", "key": "k", "window": "w", "tool": "t", "lines": ["l"], "tier": "decision", "mention_user": True})
        df.outbox_write(self.dir, {"op": "edit", "key": "k", "text": "e"})
        for i in range(205):
            df.outbox_write(self.dir, post(f"p{i}"))
        ops = [json.loads((self.dir / "outbox" / n).read_text()) for n in self.names()]
        self.assertEqual(len(ops), 200)
        self.assertEqual([o["op"] for o in ops if o["op"] in ("prompt", "edit")], ["prompt", "edit"])

    def test_dialog_and_edit_rows_shapes(self):
        b = {"label": "1. Yes", "style": 1, "custom_id": "ab:dlg:p1-0123456789abcdef:1"}
        dlg = {"op": "dialog", "key": "p1-0123456789abcdef", "text": "t", "rows": [[b]], "mention_user": True}
        df.outbox_write(self.dir, dlg)
        df.outbox_write(self.dir, {"op": "edit", "key": "k", "text": "t", "rows": [[b] * 5] * 5})
        self.assertEqual(len(self.names()), 2)
        bad = [{**dlg, "rows": [[b]] * 6}, {**dlg, "rows": [[b] * 6]}, {**dlg, "rows": [[{**b, "style": "1"}]]},
               {**dlg, "rows": [[{**b, "style": True}]]}, {**dlg, "rows": [[{**b, "custom_id": "x" * 101}]]},
               {**dlg, "rows": [[{**b, "label": 3}]]}, {**dlg, "rows": [[{"label": "a", "style": 1}]]},
               {**dlg, "rows": [b]}, {**dlg, "rows": "x"},
               {k: v for k, v in dlg.items() if k != "mention_user"}, {**dlg, "mention_user": "yes"}, {**dlg, "x": 1},
               {"op": "edit", "key": "k", "text": "t", "rows": [[b]] * 6},
               {"op": "edit", "key": "k", "text": "t", "rows": [[{**b, "custom_id": "x" * 101}]]}]
        for op in bad:
            with self.assertRaises(ValueError, msg=str(op)):
                df.outbox_write(self.dir, op)
        self.assertEqual(len(self.names()), 2)

    def test_cap_keeps_dialog(self):  # mutation: leave dialog out of _enforce_cap's keep list -> the oldest op, the dialog, is the one removed
        b = {"label": "1. Yes", "style": 1, "custom_id": "ab:dlg:p1-0123456789abcdef:1"}
        df.outbox_write(self.dir, {"op": "dialog", "key": "p1-0123456789abcdef", "text": "t", "rows": [[b]], "mention_user": False})
        for i in range(205):
            df.outbox_write(self.dir, post(f"p{i}"))
        ops = [json.loads((self.dir / "outbox" / n).read_text()) for n in self.names()]
        self.assertEqual(len(ops), 200)
        self.assertEqual([o["op"] for o in ops if o["op"] == "dialog"], ["dialog"])

    def test_cap_keeps_ireply(self):  # mutation: leave ireply out of _enforce_cap's keep list -> the oldest op, the ireply, is the one removed
        df.outbox_write(self.dir, {"op": "ireply", "iid": "1", "content": "restarted"})
        for i in range(205):
            df.outbox_write(self.dir, post(f"p{i}"))
        ops = [json.loads((self.dir / "outbox" / n).read_text()) for n in self.names()]
        self.assertEqual(len(ops), 200)
        self.assertEqual([o["op"] for o in ops if o["op"] == "ireply"], ["ireply"])

    def test_needs_you_op_is_accepted(self):
        df.outbox_write(self.dir, {"op": "needs_you", "text": "x", "rows": []})
        df.outbox_write(self.dir, {"op": "needs_you", "text": "x"})
        self.assertEqual(len(self.names()), 2)
        for op in ({"op": "needs_you", "text": "x", "rows": [], "extra": 1}, {"op": "needs_you", "rows": []},
                   {"op": "needs_you", "text": "x", "rows": "r"}):
            with self.assertRaises(ValueError, msg=str(op)):
                df.outbox_write(self.dir, op)
        self.assertEqual(len(self.names()), 2)

    def test_cap_keeps_needs_you(self):  # mutation: leave needs_you out of _enforce_cap's keep list -> the oldest op is removed
        df.outbox_write(self.dir, {"op": "needs_you", "text": "x", "rows": []})
        for i in range(205):
            df.outbox_write(self.dir, post(f"p{i}"))
        ops = [json.loads((self.dir / "outbox" / n).read_text()) for n in self.names()]
        self.assertEqual(len(ops), 200)
        self.assertEqual([o["op"] for o in ops if o["op"] == "needs_you"], ["needs_you"])

    def test_cap_evicts_superseded_boards_not_new_posts(self):  # mutation: keep every needs_you -> the posts are deleted on write
        for i in range(200):
            df.outbox_write(self.dir, {"op": "needs_you", "text": f"b{i}"})
        for i in range(5):
            df.outbox_write(self.dir, post(f"p{i}"))
        texts = [json.loads((self.dir / "outbox" / n).read_text())["text"] for n in self.names()]
        self.assertEqual(len(texts), 200)
        self.assertEqual([t for t in texts if t.startswith("p")], [f"p{i}" for i in range(5)])
        self.assertEqual(texts[-6], "b199")
        self.assertNotIn("b0", texts)

    def test_cap_keeps_the_newest_board_and_every_repost(self):  # mutation: evict the newest, or a repost, too
        d = self.dir / "outbox"
        d.mkdir(parents=True)
        boards = [{"op": "needs_you", "text": "old"}, {"op": "needs_you", "text": "asked", "repost": True}, {"op": "needs_you", "text": "newest"}]
        for i, op in enumerate(boards):   # written by the engine, which adds `repost`
            (d / f"{i:013d}-00000000.json").write_text(json.dumps(op))
        for i in range(200):
            df.outbox_write(self.dir, post(f"m{i}", tier="critical", mention=True))
        texts = [json.loads((d / n).read_text())["text"] for n in self.names()]
        self.assertEqual([t for t in texts if not t.startswith("m")], ["asked", "newest"])

    def test_cap_drops_non_mention_after_cards(self):
        for i in range(201):
            df.outbox_write(self.dir, post(f"p{i}"))
        texts = [json.loads((self.dir / "outbox" / n).read_text())["text"] for n in self.names()]
        self.assertEqual(len(texts), 200)
        self.assertNotIn("p0", texts)
        self.assertIn("p200", texts)


class FeedTest(Base):
    def test_append_and_read(self):
        df.append_event("proj", {"ts": 1.5, "project": "proj", "spec": "s", "kind": "task_done", "tier": "progress", "text": "t"})
        ev, off = df.read_events("proj", 0)
        self.assertEqual(len(ev), 1)
        self.assertEqual(ev[0]["refs"], {})
        self.assertEqual(set(ev[0]), {"ts", "project", "spec", "kind", "tier", "text", "refs"})
        self.assertEqual(df.read_events("proj", off), ([], off))

    def test_extra_key_dropped_missing_key_error(self):
        df.append_event("proj", {"ts": 1.0, "project": "p", "spec": "s", "kind": "k", "tier": "progress", "text": "t", "zzz": 1, "refs": {"task": "3"}})
        ev, _ = df.read_events("proj", 0)
        self.assertNotIn("zzz", ev[0])
        self.assertEqual(ev[0]["refs"], {"task": "3"})
        with self.assertRaises(ValueError):
            df.append_event("proj", {"ts": 1.0})

    def test_torn_last_line(self):
        f = tc_env.feed_path("proj")
        f.parent.mkdir(parents=True)
        whole = json.dumps({"ts": 1.0, "project": "p", "spec": "s", "kind": "k", "tier": "progress", "text": "a", "refs": {}})
        f.write_text(whole + "\n" + whole[:20])
        ev, off = df.read_events("proj", 0)
        self.assertEqual(len(ev), 1)
        self.assertEqual(off, len(whole) + 1)
        with open(f, "a") as fh:
            fh.write(whole[20:] + "\n")
        ev, off2 = df.read_events("proj", off)
        self.assertEqual(len(ev), 1)
        self.assertEqual(off2, f.stat().st_size)

    def test_missing_file(self):
        self.assertEqual(df.read_events("nope", 0), ([], 0))


def rec(plan=None, needs=None, agents=None):
    r = dict.fromkeys(RECORD_KEYS)
    r.update(project="proj", plan=plan or {"name": "", "active": False, "done": 0, "total": 0, "in_progress": []},
             needs_you=needs or [], agents=agents or [])
    return r


def task(i, subject, status="pending", owner="", tier=None):
    t = {"id": str(i), "subject": subject, "status": status, "owner": owner}
    if tier:
        t["description"] = f"x\n```json:metadata\n{{\"modelTier\": \"{tier}\"}}\n```"
    return t


NOW = 1700000000.0


class QueueTest(unittest.TestCase):
    def test_idle(self):
        self.assertEqual(df._queue([]), "queue: idle")

    def test_paused(self):
        lead = [task(1, "Plan & run: docs/superpowers/specs/a.md")]
        self.assertEqual(df._queue(lead), "queue: paused")

    def test_running_k_of_n(self):
        lead = [task(1, "Plan & run: docs/superpowers/specs/a.md", "completed"),
                task(2, "Plan & run: docs/superpowers/specs/2026-11-16-b.md", "in_progress"),
                task(3, "Plan & run: docs/superpowers/specs/c.md"),
                task(4, "Task 1: feed core", "completed", tier="standard"),
                task(5, "Task 2: node bridge", "in_progress", "bv-node", "frontier"),
                task(6, "Task 3: docs")]
        self.assertEqual(df._queue(lead, 0), "queue: running 2026-11-16-b (tasks 1/3 · spec 2 of 3)")


class SpecProgressTest(Base):
    def lead(self):
        runs = [task(i, f"Plan & run: docs/superpowers/specs/s{i}.md", "in_progress" if i == 2 else "completed") for i in range(2, 14)]
        own = [task(i, f"Task {i}", "completed" if i < 16 else "pending") for i in range(14, 20)]
        old = [task(1, "EA fix wave", "completed")]   # before the spec: at or below the floor
        return old + runs + own

    def test_progress_counts_own_tasks_above_floor(self):
        # mutation: drop the `> floor` filter -> total includes the 12 runs and fails
        self.assertEqual(df.spec_progress(self.lead(), 13), (2, 6))

    def test_progress_none_without_floor(self):
        self.assertIsNone(df.spec_progress(self.lead(), None))

    def test_queue_shows_tasks_and_spec(self):
        self.assertEqual(df._queue(self.lead(), 13), "queue: running s2 (tasks 2/6 · spec 1 of 12)")

    def test_queue_without_floor(self):
        self.assertEqual(df._queue(self.lead()), "queue: running s2 (spec 1 of 12)")

    def test_spec_floor_reads_feed_state(self):
        self.dir.mkdir(parents=True)
        (self.dir / "feed-state.json").write_text(json.dumps({"running_thread_key": "3", "spec_floor": {"3": 13}}))
        self.assertEqual(df.spec_floor("proj"), 13)

    def test_spec_floor_none_when_absent_or_not_int(self):
        self.assertIsNone(df.spec_floor("proj"))
        self.dir.mkdir(parents=True)
        (self.dir / "feed-state.json").write_text(json.dumps({"running_thread_key": "3", "spec_floor": {"3": None}}))
        self.assertIsNone(df.spec_floor("proj"))
        (self.dir / "feed-state.json").write_text(json.dumps({"running_thread_key": "3", "spec_floor": {"3": True}}))
        self.assertIsNone(df.spec_floor("proj"))


class CreateChannelCheckTest(unittest.TestCase):
    OP = {"op": "create_channel", "guild": "1", "name": "np1", "user": "2", "bot": "3", "allow": "1024", "req": "r"}

    def test_the_op_names_the_user_the_new_bot_and_the_allow_set(self):
        df._check(dict(self.OP))
        for k in ("user", "bot", "allow"):
            with self.assertRaises(ValueError, msg=k):
                df._check({x: v for x, v in self.OP.items() if x != k})
            with self.assertRaises(ValueError, msg=k):
                df._check(dict(self.OP, **{k: 5}))


class PresenceCheckTest(unittest.TestCase):
    def test_valid(self):
        df._check({"op": "presence", "text": "x"})
        df._check({"op": "presence", "text": "x" * 128})

    def test_invalid(self):
        for op in ({"op": "presence", "text": ""}, {"op": "presence", "text": "x" * 129}, {"op": "presence", "text": 5},
                   {"op": "presence", "text": "x", "extra": "y"}, {"op": "presence"}):
            with self.assertRaises(ValueError, msg=str(op)):
                df._check(op)


class SelectCheckTest(unittest.TestCase):
    def sel(self, n=2, **kw):
        s = {"custom_id": "ab:x:spec:a", "placeholder": "Pick a spec", "options": [{"label": f"l{i}", "value": str(i)} for i in range(n)]}
        s.update(kw)
        return {"op": "post", "text": "t", "tier": "progress", "mention_user": False, "select": s}

    def test_valid(self):
        df._check(self.sel(2))
        df._check(self.sel(25))

    def test_invalid(self):
        bad = [self.sel(26), {**self.sel(), "select": "no"}, self.sel(custom_id="c" * 101), self.sel(options=[{"label": "l" * 101, "value": "v"}]),
               self.sel(options=[{"label": "l", "value": "v" * 101}]), self.sel(options=[{"label": "l"}])]
        no_id = self.sel(); del no_id["select"]["custom_id"]
        for op in bad + [no_id]:
            with self.assertRaises(ValueError, msg=str(op)[:80]):
                df._check(op)


class PostRowsCheckTest(unittest.TestCase):
    BTN = {"label": "File as idea 1", "style": 1, "custom_id": "ab:discover:file:proj:abc"}

    def post(self, **kw):
        op = {"op": "post", "text": "t", "tier": "progress", "mention_user": False}
        op.update(kw)
        return op

    def test_valid(self):
        df._check(self.post(rows=[[self.BTN, {**self.BTN, "label": "Dismiss 1", "style": 2}]]))
        df._check(self.post(rows=[[self.BTN] * 5] * 5))
        df._check(self.post(buttons=[self.BTN]))

    def test_malformed_rows_rejected(self):
        for rows in ([[self.BTN] * 6], [[self.BTN]] * 6, [[{"label": "x"}]], [[{**self.BTN, "style": "1"}]],
                     [[{**self.BTN, "custom_id": "c" * 101}]], "no", [self.BTN]):
            with self.assertRaisesRegex(ValueError, "rows must be", msg=str(rows)[:80]):
                df._check(self.post(rows=rows))

    def test_buttons_and_rows_together_rejected(self):
        with self.assertRaisesRegex(ValueError, "buttons or rows, not both"):
            df._check(self.post(buttons=[self.BTN], rows=[[self.BTN]]))


class IreplyCheckTest(unittest.TestCase):
    ROW = [[{"label": "Enter code", "style": 1, "custom_id": "ab:gauth:code:alpha"}]]

    def test_valid(self):
        df._check({"op": "ireply", "iid": "123", "content": "hi"})
        df._check({"op": "ireply", "iid": "123", "content": "hi", "components": self.ROW})
        df._check({"op": "ireply", "iid": "123", "content": "hi", "private": True})

    def test_invalid(self):
        for op in ({"op": "ireply", "iid": "123"}, {"op": "ireply", "content": "hi"},
                   {"op": "ireply", "iid": 5, "content": "hi"}, {"op": "ireply", "iid": "1", "content": "hi", "extra": "y"},
                   {"op": "ireply", "iid": "1", "content": "hi", "components": [[{"label": "x"}]]},
                   {"op": "ireply", "iid": "1", "content": "hi", "components": "no"},
                   {"op": "ireply", "iid": "1", "content": "hi", "private": "yes"}):
            with self.assertRaises(ValueError, msg=str(op)):
                df._check(op)


class AuditTest(Base):
    def test_audit(self):
        df.audit_append(self.dir, "u1", "pause", "x" * 200, "ok")
        line = json.loads((self.dir / "audit.jsonl").read_text().splitlines()[0])
        self.assertEqual(set(line), {"ts", "user", "action", "target", "result"})
        self.assertEqual(len(line["target"]), 80)
        self.assertRegex(line["ts"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")
        self.assertEqual((line["user"], line["action"], line["result"]), ("u1", "pause", "ok"))
        df.audit_append(self.dir, "u1", "a", "t", "r")
        self.assertEqual(len((self.dir / "audit.jsonl").read_text().splitlines()), 2)


class KeysAndApprovalTest(Base):
    def test_check_accepts_approval_and_post_key(self):
        df._check({"op": "approval", "key": "k", "kind": "perm", "text": "t", "mention_user": True})
        df._check({"op": "approval", "key": "k", "kind": "question", "text": "t", "mention_user": True, "link": "https://x", "project": "a"})
        df._check({"op": "post", "text": "t", "tier": "critical", "mention_user": True, "key": "k"})
        with self.assertRaises(ValueError):
            df._check({"op": "approval", "key": "k", "kind": "bogus", "text": "t", "mention_user": True})
        with self.assertRaises(ValueError):
            df._check({"op": "approval", "key": "k", "kind": "perm", "text": "t"})

    def test_approval_survives_cap(self):
        df.outbox_write(self.dir, {"op": "approval", "key": "k", "kind": "perm", "text": "t", "mention_user": True})
        for _ in range(df.CAP + 5):
            df.outbox_write(self.dir, {"op": "post", "text": "x", "tier": "progress", "mention_user": False})
        ops = [json.loads(f.read_text())["op"] for f in (self.dir / "outbox").glob("*.json")]
        self.assertEqual(ops.count("approval"), 1)

    def test_decision_post_gets_key_and_merge_key(self):
        evs = [{"ts": 5, "project": "a", "spec": "s", "kind": "needs_you", "tier": "decision", "text": "hi", "refs": {}},
               {"ts": 6, "project": "a", "spec": "s", "kind": "merge_approval", "tier": "decision", "text": "m", "refs": {"task": "7"}}]
        ops = df.ops_for_events(evs, {})
        self.assertEqual(ops[0]["key"], "dec:" + hashlib.sha1(b"5|hi").hexdigest()[:12])
        self.assertEqual(ops[1]["key"], "merge:7")
        crit = df.ops_for_events([{"ts": 1, "project": "a", "spec": "", "kind": "x", "tier": "critical", "text": "c", "refs": {}}], {})
        self.assertNotIn("key", crit[0])


if __name__ == "__main__":
    unittest.main()


# ---- Task 4: derivation, dedupe, ops, tick ----
import copy  # noqa: E402
import fcntl  # noqa: E402
import importlib  # noqa: E402

FIX = Path(__file__).resolve().parent / "fixtures" / "discord_feed"
PLAN = "docs/superpowers/plans/2026-11-16-discord-bridge-visibility.md"
PBASE = "2026-11-16-discord-bridge-visibility"
SPEC = "2026-11-11-discord-bridge-visibility-design"


def fx(name, **over):
    d = json.loads((FIX / "tasks" / name).read_text())
    d.update(over)
    return d


def primed():
    return {"primed": True, "seen": []}


class PresenceDueTest(unittest.TestCase):
    def test_due(self):
        st = {"presence_text": "a", "presence_ts": 1000.0}
        self.assertIsNone(df.presence_op_due(st, "a", 1300.0, {"presence": "a"}))
        self.assertIsNone(df.presence_op_due(st, "b", 1059.0))
        self.assertEqual(df.presence_op_due(st, "b", 1060.0), {"op": "presence", "text": "b"})
        self.assertEqual(df.presence_op_due({}, "b", NOW), {"op": "presence", "text": "b"})

    def test_bridge_lost_presence(self):
        # mutation: drop the >= PRESENCE_EVERY check on the bridge branch -> the 59 s assertion fails
        st = {"presence_text": "a", "presence_ts": 1000.0}
        self.assertIsNone(df.presence_op_due(st, "a", 1059.0, {"presence": "old"}))
        self.assertEqual(df.presence_op_due(st, "a", 1060.0, {"presence": "old"}), {"op": "presence", "text": "a"})
        self.assertIsNone(df.presence_op_due(st, "a", 9999.0, {"presence": "a"}))
        self.assertEqual(df.presence_op_due(st, "a", 1060.0, None), {"op": "presence", "text": "a"})
        self.assertEqual(df.presence_op_due(st, "a", 1060.0, {}), {"op": "presence", "text": "a"})
        self.assertIsNone(df.presence_op_due(st, "a", 1059.0, {}))


class DeriveBase(Base):
    def setUp(self):
        super().setUp()
        self.root = Path(self.tmp.name) / "repo"
        (self.root / "docs/superpowers/plans").mkdir(parents=True)
        (self.root / PLAN).write_text("# P\n### Task 1: a\n### Task 2: b\n### Task 3: c\nnot ### Task 4\n")
        self.run_task = fx("3.json")
        self.sub = fx("19.json", status="completed")

    def derive(self, tasks, state, now=NOW):
        return df.derive("proj", self.root, tasks, state, now)

    def ledger(self, src, plan_base=PBASE):
        d = self.root / ".superpowers" / "sdd" / plan_base
        d.mkdir(parents=True, exist_ok=True)
        (d / "progress.md").write_text((FIX / "ledgers" / src / "progress.md").read_text())


class TriggerTest(DeriveBase):
    def kinds(self, evs):
        return [e["kind"] for e in evs]

    def test_spec_started_and_plan_written(self):
        evs, st = self.derive([self.run_task], primed())
        self.assertEqual(self.kinds(evs), ["spec_started", "plan_written"])
        self.assertEqual(evs[0]["refs"]["thread_key"], "3")
        self.assertEqual(evs[0]["spec"], SPEC)
        self.assertEqual(evs[0]["tier"], "progress")
        self.assertEqual(evs[1]["text"], "plan written: 3 tasks")
        self.assertEqual(set(evs[0]), set(df.EVENT_KEYS))
        self.assertEqual(st["running_thread_key"], "3")
        ops = df.ops_for_events(evs, st)
        self.assertEqual(ops[0], {"op": "thread", "key": "3", "title": SPEC})
        self.assertEqual([o["op"] for o in ops], ["thread", "post", "post"])
        self.assertTrue(all(o["thread_key"] == "3" and o["mention_user"] is False for o in ops[1:]))

    def test_part_suffix_kept(self):
        t = fx("1.json", status="in_progress")
        evs, _ = self.derive([t], primed())
        self.assertEqual(evs[0]["spec"], "2026-11-12-execution-analytics-design#part-1")
        self.assertEqual(df.ops_for_events(evs, {})[0]["title"], "2026-11-12-execution-analytics-design#part-1")

    def test_plan_in_worktree_and_late_file(self):
        (self.root / PLAN).unlink()
        evs, st = self.derive([self.run_task], primed())
        self.assertEqual(self.kinds(evs), ["spec_started"])
        wt = self.root / ".claude/worktrees/w1" / PLAN
        wt.parent.mkdir(parents=True)
        wt.write_text("### Task 1: a\n### Task 2: b\n")
        evs, st = self.derive([self.run_task], st)
        self.assertEqual([e["text"] for e in evs], ["plan written: 2 tasks"])

    def test_no_plan_metadata_no_plan_written(self):
        t = self.run_task
        t["metadata"].pop("plan")
        evs, _ = self.derive([t], primed())
        self.assertEqual(self.kinds(evs), ["spec_started"])

    def test_task_done_only_while_run_in_progress(self):
        evs, st = self.derive([self.sub], primed())
        self.assertEqual(evs, [])
        evs, st = self.derive([self.run_task, self.sub], primed())
        done = [e for e in evs if e["kind"] == "task_done"]
        self.assertEqual([e["text"] for e in done], ["✓ BV Task 3: feed core (spool, feed file, card)"])
        self.assertEqual(done[0]["refs"]["task"], "19")
        self.assertEqual(done[0]["refs"]["thread_key"], "3")

    def test_out_of_order_completed_first_emits_once(self):
        st = primed()
        evs, st = self.derive([self.run_task, self.sub], st)
        self.assertEqual(sum(e["kind"] == "task_done" for e in evs), 1)
        for _ in range(3):
            evs, st = self.derive([self.run_task, self.sub], st)
            self.assertEqual(evs, [])
        # and the usual order: seen in_progress, later completed
        st = primed()
        run = self.run_task
        ip = fx("19.json", status="in_progress")
        _, st = self.derive([run, ip], st)
        evs, st = self.derive([run, self.sub], st)
        self.assertEqual(sum(e["kind"] == "task_done" for e in evs), 1)

    def test_review_lines_real_ledgers(self):
        for src, n, line in (("ea1", 17, "Task 1: complete (commits b869c53..1bf9a9a, review clean)"),
                             ("drt", 14, "Task 7: complete (commits 22b8f60..4e9d2cf, review clean)")):
            with self.subTest(src):
                self.ledger(src)
                st = primed()
                evs, st = self.derive([self.run_task], st)
                rev = [e for e in evs if e["kind"] == "review"]
                self.assertEqual(len(rev), n)
                self.assertIn("review: " + line, [e["text"] for e in rev])
                self.assertTrue(all(e["text"].startswith("review: ") and len(e["text"]) <= 300 for e in rev))
                self.assertEqual(self.derive([self.run_task], st)[0], [])

    def test_review_ledger_in_worktree_and_long_line(self):
        d = self.root / ".claude/worktrees/w9/.superpowers/sdd" / PBASE
        d.mkdir(parents=True)
        (d / "progress.md").write_text("Task 9: complete " + "x" * 500 + "\nTask 9: dispatched\nbatch noise\n")
        evs, _ = self.derive([self.run_task], primed())
        rev = [e for e in evs if e["kind"] == "review"]
        self.assertEqual(len(rev), 1)
        self.assertGreater(len(rev[0]["text"]), 500)   # kept whole, no 300-char cut

    def test_outcome_merged_archives(self):
        done = fx("1.json")
        evs, st = self.derive([done], primed())
        self.assertEqual(self.kinds(evs), ["spec_outcome"])
        self.assertEqual(evs[0]["text"], "merged 1e3772f")
        self.assertEqual(evs[0]["tier"], "progress")
        ops = df.ops_for_events(evs, st)
        self.assertEqual([o["op"] for o in ops], ["post", "archive"])
        self.assertEqual(ops[0]["thread_key"], "1")
        self.assertEqual(ops[1]["key"], "1")

    def test_outcome_failed_is_critical_home_with_mention(self):
        done = fx("1.json")
        done["metadata"]["outcome"] = "failed — tests red"
        evs, st = self.derive([done], primed())
        self.assertEqual(evs[0]["tier"], "critical")
        ops = df.ops_for_events(evs, st)
        self.assertEqual(ops[0], {"op": "post", "text": "❌ 2026-11-12-execution-analytics-design#part-1: failed — tests red", "tier": "critical", "mention_user": True, "link_thread_key": "1"})
        self.assertEqual(ops[1]["text"], "failed — no failing test run recorded")   # no run record in this fixture
        self.assertEqual(ops[2], {"op": "archive", "key": "1"})

    def test_report_written_home_channel(self):
        r = self.root / "docs/superpowers/reports"
        r.mkdir(parents=True)
        (r / "2026-11-16-queue.md").write_text("# Queue report 2026-11-16\n\nbody\n")
        evs, st = self.derive([], primed())
        self.assertEqual(self.kinds(evs), ["report_written"])
        self.assertIn("Queue report 2026-11-16", evs[0]["text"])
        op = df.ops_for_events(evs, {"running_thread_key": "3"})[0]
        self.assertNotIn("thread_key", op)
        self.assertEqual(self.derive([], st)[0], [])

    def test_first_run_baselines_history(self):
        self.ledger("ea1")
        r = self.root / "docs/superpowers/reports"
        r.mkdir(parents=True)
        (r / "old-queue.md").write_text("# old\n")
        evs, st = self.derive([self.run_task, self.sub, fx("1.json")], {})
        self.assertEqual(self.kinds(evs), ["spec_started", "plan_written"])
        self.assertTrue(st["primed"])
        self.assertEqual(self.derive([self.run_task, self.sub, fx("1.json")], st)[0], [])


class DedupeTest(DeriveBase):
    def test_empty_task_list_does_not_prime(self):
        # a board that starts before the lead's task dir resolves reads []; the next poll must still baseline history
        self.ledger("ea1")
        evs, st = self.derive([], {})
        self.assertEqual(evs, [])
        self.assertFalse(st.get("primed"))
        evs, st = self.derive([self.run_task, self.sub, fx("1.json")], st)
        self.assertEqual([e["kind"] for e in evs], ["spec_started", "plan_written"])
        self.assertTrue(st["primed"])

    def real_list(self):
        t = [fx("1.json"), fx("19.json", id="2", status="completed", subject="EA fix wave"), self.run_task]
        t += [fx("19.json", id=str(i), status="completed" if i < 20 else "pending", subject=f"BV Task {i - 16}") for i in range(17, 25)]
        return t

    def test_floor_for_a_spec_first_seen_already_running_uses_the_plan_task_count(self):
        lead = self.real_list()   # plan file has 3 "### Task" headings in this fixture root
        _, st = self.derive(lead, {})
        self.assertEqual(st["spec_floor"], {"3": 21})   # the 3 highest ids: 22, 23, 24
        self.assertEqual(df.spec_progress(lead, st["spec_floor"]["3"])[1], 3)
        _, st2 = self.derive(lead + [fx("19.json", id="30")], st)
        self.assertEqual(st2["spec_floor"], {"3": 21})   # stable afterwards

    def test_floor_eight_task_plan_shows_17_to_24_not_2(self):
        (self.root / PLAN).write_text("".join(f"### Task {i}: x\n" for i in range(1, 9)))
        lead = self.real_list()
        _, st = self.derive(lead, {})
        self.assertEqual(st["spec_floor"], {"3": 16})
        self.assertEqual(df.spec_progress(lead, st["spec_floor"]["3"])[1], 8)

    def test_no_plan_metadata_means_no_floor_on_first_sight(self):
        lead = self.real_list()
        lead[2]["metadata"].pop("plan")
        _, st = self.derive(lead, {})
        self.assertEqual(st["spec_floor"], {"3": None})
        _, st = self.derive(lead, st)
        self.assertEqual(st["spec_floor"], {"3": None})   # not replaced by a max-id floor later

    def test_spec_floor_recorded_once_per_spec(self):
        tasks = [self.run_task, fx("19.json", id="19"), fx("1.json", id="2", status="completed", subject="old fix wave")]
        _, st = self.derive(tasks, primed())
        self.assertEqual(st["spec_floor"], {"3": 19})
        tasks.append(fx("19.json", id="30"))
        _, st = self.derive(tasks, st)
        self.assertEqual(st["spec_floor"], {"3": 19})   # later tasks do not move it

    def test_new_list_baselines_its_completed_history(self):
        st = primed()
        a, st = df.derive("proj", self.root, [self.run_task], st, NOW, "session-aaaaaaaa")
        self.assertEqual(len(a), 2)
        done = [fx("19.json", status="completed"), fx("1.json")]
        done[0]["id"] = "40"
        b, st = df.derive("proj", self.root, [self.run_task] + done, st, NOW, "session-bbbbbbbb")
        self.assertEqual([e["kind"] for e in b], ["spec_started", "plan_written"])   # no task_done, no outcome for the old tasks
        self.assertEqual(st["primed_lists"], ["session-aaaaaaaa", "session-bbbbbbbb"])

    def test_list_name_flip_emits_nothing_new(self):
        st = {}
        a1, st = df.derive("proj", self.root, [self.run_task, self.sub], st, NOW, "session-aaaaaaaa")
        self.assertEqual([e["kind"] for e in a1], ["spec_started", "plan_written"])
        team = [fx("19.json", status="completed", id="7"), fx("1.json", id="8")]
        b, st = df.derive("proj", self.root, team, st, NOW, "team-x")
        self.assertEqual(b, [])
        a2, st = df.derive("proj", self.root, [self.run_task, self.sub], st, NOW, "session-aaaaaaaa")
        self.assertEqual(a2, [])
        b2, st = df.derive("proj", self.root, team, st, NOW, "team-x")
        self.assertEqual(b2, [])

    def test_same_task_ids_from_two_lists_both_emit(self):
        st = primed()
        a, st = df.derive("proj", self.root, [self.run_task], st, NOW, "session-aaaaaaaa")
        self.assertEqual(a[0]["refs"]["thread_key"], "session-aaaaaaaa:3")
        self.assertEqual(st["running_thread_key"], "session-aaaaaaaa:3")
        b, st = df.derive("proj", self.root, [self.run_task], st, NOW, "session-bbbbbbbb")
        self.assertEqual(b[0]["refs"]["thread_key"], "session-bbbbbbbb:3")
        self.assertEqual([e["kind"] for e in b], ["spec_started", "plan_written"])   # a new list is a new spec thread
        done = fx("1.json")
        c, st = df.derive("proj", self.root, [done], st, NOW, "session-aaaaaaaa")
        d, st = df.derive("proj", self.root, [done], st, NOW, "session-bbbbbbbb")
        self.assertEqual((len(c), len(d)), (1, 1))
        self.assertEqual(df.ops_for_events(d, st)[-1], {"op": "archive", "key": "session-bbbbbbbb:1"})

    def test_seen_cap(self):
        st = {"primed": True, "seen": [f"k{i}" for i in range(2000)]}
        evs, st = self.derive([self.run_task], st)
        self.assertEqual(len(evs), 2)
        self.assertEqual(len(st["seen"]), 2000)
        self.assertNotIn("k0", st["seen"])
        self.assertIn("k1999", st["seen"])

    def test_derive_does_not_mutate_input_state(self):
        st = primed()
        before = copy.deepcopy(st)
        self.derive([self.run_task], st)
        self.assertEqual(st, before)


class OpsTest(Base):
    def ev(self, kind, tier, refs=None, text="t"):
        return {"ts": 1.0, "project": "p", "spec": "s", "kind": kind, "tier": tier, "text": text, "refs": refs or {}}

    def test_tier_table(self):
        st = {"running_thread_key": "7"}
        ops = df.ops_for_events([self.ev("task_done", "progress"), self.ev("needs_you", "decision"),
                                 self.ev("test_failed", "critical"), self.ev("usage", "routine"),
                                 self.ev("spec_outcome", "progress", text="failed — x")], st)
        self.assertEqual(ops[0], {"op": "post", "thread_key": "7", "text": "✅ s: t", "tier": "progress", "mention_user": False})
        self.assertEqual(ops[1], {"op": "post", "text": "⏸ s: t\n**Your answer is needed**", "tier": "decision", "mention_user": True, "link_thread_key": "7",
                                  "key": "dec:" + hashlib.sha1(b"1.0|t").hexdigest()[:12]})   # decision posts carry a key (ops mirror)
        self.assertEqual(ops[2]["tier"], "critical")
        self.assertTrue(ops[2]["mention_user"])
        self.assertEqual(len(ops), 4)  # routine: no op
        self.assertEqual(ops[3]["tier"], "critical")  # failed outcome forced critical
        for o in ops:
            df._check(o)

    def long_fail(self):
        return {"ts": 1.0, "project": "p", "spec": "s", "kind": "fail_spec", "tier": "critical", "text": "x" * 3000, "refs": {"thread_key": "7"}}

    def test_long_critical_post_keeps_mention_and_detail(self):
        with tempfile.TemporaryDirectory() as td:
            ops = df.ops_for_events([self.long_fail()], {}, Path(td) / "tmp")
            op = ops[0]
            self.assertTrue(op["mention_user"])
            self.assertLessEqual(len(op["text"]), 900)
            self.assertTrue(op["text"].startswith("❌ "))
            self.assertEqual(len(op["files"]), 1)
            self.assertTrue(op["files"][0].startswith(str(Path(td) / "tmp") + "/"))
            self.assertIn("x" * 3000, Path(op["files"][0]).read_text())
            self.assertIs(op["delete_files"], True)

    def test_no_detail_dir_writes_no_file(self):
        op = df.ops_for_events([self.long_fail()], {})[0]
        self.assertNotIn("files", op)
        self.assertLessEqual(len(op["text"]), 900)

    def test_decision_post_has_bold_ask_line(self):
        op = df.ops_for_events([self.ev("needs_you", "decision")], {})[0]
        self.assertEqual(op["text"].splitlines()[1], "**Your answer is needed**")

    def test_progress_post_in_thread_is_done_kind(self):
        op = df.ops_for_events([self.ev("job_done", "progress")], {"running_thread_key": "7"})[0]
        self.assertTrue(op["text"].startswith("✅ "))
        self.assertEqual(op["thread_key"], "7")

    def test_detail_parts_go_to_the_spec_thread(self):
        with tempfile.TemporaryDirectory() as td:
            ops = df.ops_for_events([self.long_fail()], {}, Path(td))
        self.assertEqual(ops[0]["link_thread_key"], "7")
        self.assertGreaterEqual(len(ops), 2)
        self.assertEqual(ops[1], {"op": "post", "text": ops[1]["text"], "tier": "progress", "mention_user": False, "thread_key": "7"})

    def test_format_error_posts_raw_text(self):
        with mock.patch.object(df.discord_shape, "format", side_effect=RuntimeError("boom")), mock.patch("sys.stderr"):
            ops = df.ops_for_events([self.ev("task_done", "progress", text="raw words")], {})
        self.assertEqual(ops[0]["text"], "raw words")

    def test_report_file_is_never_deleted(self):
        ev = {"ts": 1.0, "project": "p", "spec": "", "kind": "report_written", "tier": "progress",
              "text": "queue report: " + "y" * 2000, "refs": {"path": "/docs/r.md"}}
        with tempfile.TemporaryDirectory() as td:
            ops = df.ops_for_events([ev], {}, Path(td))
        self.assertEqual(ops[0]["files"], ["/docs/r.md"])
        self.assertNotIn("delete_files", ops[0])
        self.assertTrue(ops[1]["delete_files"])
        self.assertTrue(all(f.startswith(td) for f in ops[1]["files"]))

    def test_no_running_spec(self):
        ops = df.ops_for_events([self.ev("task_done", "progress"), self.ev("needs_you", "decision")], {})
        self.assertNotIn("thread_key", ops[0])
        self.assertNotIn("link_thread_key", ops[1])


class TickTest(DeriveBase):
    def setUp(self):
        super().setUp()
        self.prime = [fx("1.json", status="pending")]   # a non-empty list primes; an empty one does not

    def tick(self, tasks, now=NOW, record=None, list_id=""):
        return df.tick("proj", record or rec(), self.root, now, lead_tasks=tasks, list_id=list_id)

    def outbox(self):
        box = tc_env.discord_dir("proj") / "outbox"
        return [json.loads(p.read_text()) for p in sorted(box.glob("*.json"))] if box.exists() else []

    def test_tick_writes_feed_outbox(self):
        self.tick(self.prime)  # primes
        self.tick([self.run_task, self.sub], now=NOW + 100)
        ev, _ = df.read_events("proj", 0)
        self.assertEqual([e["kind"] for e in ev], ["spec_started", "plan_written", "task_done"])
        ops = self.outbox()
        self.assertEqual([o["op"] for o in ops].count("thread"), 1)
        self.assertEqual([o["op"] for o in ops].count("post"), 3)
        st = json.loads((tc_env.discord_dir("proj") / "feed-state.json").read_text())
        self.assertEqual(st["running_thread_key"], "3")

    def test_old_card_keys_in_feed_state_do_not_break_a_tick(self):
        sp = tc_env.discord_dir("proj") / "feed-state.json"
        sp.parent.mkdir(parents=True)
        sp.write_text(json.dumps({"card_text": "```\nqueue: idle\n```", "card_ts": NOW - 100}))
        self.assertIsNotNone(self.tick(self.prime))
        self.assertIn("primed", json.loads(sp.read_text()))

    def test_events_from_others_flow_through(self):
        self.tick(self.prime)
        df.append_event("proj", {"ts": 5.0, "project": "proj", "spec": "", "kind": "needs_you", "tier": "decision", "text": "lead waits", "refs": {}})
        self.tick([], now=NOW + 100)
        posts = [o for o in self.outbox() if o["op"] == "post"]
        self.assertEqual([p["text"] for p in posts], ["⏸ proj: lead waits\n**Your answer is needed**"])
        self.assertTrue(posts[0]["mention_user"])
        self.tick([], now=NOW + 200)
        self.assertEqual(len([o for o in self.outbox() if o["op"] == "post"]), 1)

    def test_restart_emits_nothing(self):
        global df
        self.tick(self.prime)
        self.tick([self.run_task, self.sub], now=NOW + 100)
        n_feed = len(df.read_events("proj", 0)[0])
        n_out = len(self.outbox())
        df = importlib.reload(df)  # a fresh process: nothing but feed-state.json survives
        self.tick([self.run_task, self.sub], now=NOW + 200)
        self.assertEqual(len(df.read_events("proj", 0)[0]), n_feed)
        self.assertEqual(len(self.outbox()), n_out)

    def test_malformed_foreign_event_is_skipped_and_offset_moves(self):
        self.tick(self.prime)
        f = tc_env.feed_path("proj")
        f.parent.mkdir(parents=True, exist_ok=True)
        with open(f, "a") as fh:
            fh.write(json.dumps({"ts": 1.0, "kind": "needs_you", "tier": "decision"}) + "\n")   # no text
            fh.write(json.dumps([1, 2]) + "\n")
            fh.write(json.dumps({"ts": 2.0, "project": "proj", "spec": "", "kind": "needs_you", "tier": "decision", "text": "ok", "refs": {}}) + "\n")
        with mock.patch("sys.stderr"):
            self.tick([self.run_task], now=NOW + 100)
        posts = [o for o in self.outbox() if o["op"] == "post"]
        self.assertIn("⏸ proj: ok\n**Your answer is needed**", [p["text"] for p in posts])
        n = len(self.outbox())
        feed_n = len(df.read_events("proj", 0)[0])
        with mock.patch("sys.stderr"):
            self.tick([self.run_task], now=NOW + 200)
        self.assertEqual(len(df.read_events("proj", 0)[0]), feed_n)   # nothing re-derived or re-appended
        self.assertEqual(len(self.outbox()), n)

    def presence(self):
        return [o for o in self.outbox() if o["op"] == "presence"]

    def ptick(self, now, spend, live=()):
        r = rec()
        r["spend_today"] = spend
        return df.tick("proj", r, self.root, now, lead_tasks=self.prime, live=list(live), limits=None)

    def test_presence_throttled_60s_and_on_change(self):
        # mutation: drop the 60 s check in presence_op_due -> the t+30 assertion fails
        self.ptick(NOW, 1.0)
        self.assertEqual(len(self.presence()), 1)
        self.ptick(NOW + 30, 2.0)
        self.assertEqual(len(self.presence()), 1)
        self.ptick(NOW + 61, 2.0)
        self.assertEqual(len(self.presence()), 2)
        self.assertIn("$2.00", self.presence()[1]["text"])
        (tc_env.discord_dir("proj") / "bridge-state.json").write_text(json.dumps({"presence": self.presence()[1]["text"]}))
        self.ptick(NOW + 120, 2.0)
        self.assertEqual(len(self.presence()), 2)
        st = json.loads((tc_env.discord_dir("proj") / "feed-state.json").read_text())
        self.assertEqual((st["presence_text"], st["presence_ts"]), (self.presence()[1]["text"], NOW + 61))

    def test_presence_resent_when_bridge_state_lost_it(self):
        self.ptick(NOW, 1.0)
        text = self.presence()[0]["text"]
        (tc_env.discord_dir("proj") / "bridge-state.json").write_text(json.dumps({"presence": "old"}))
        self.ptick(NOW + 61, 1.0)
        self.assertEqual([o["text"] for o in self.presence()], [text, text])

    def test_no_presence_when_live_is_none(self):
        self.tick(self.prime)
        self.assertEqual(self.presence(), [])
        st = json.loads((tc_env.discord_dir("proj") / "feed-state.json").read_text())
        self.assertNotIn("presence_text", st)

    def test_bad_presence_op_is_logged_and_does_not_block_the_tick(self):
        # mutation: save presence_text although the write raised -> presence_text in state
        with mock.patch("ticker.project_line", return_value=""), mock.patch("sys.stderr") as err:
            df.tick("proj", rec(), self.root, NOW, lead_tasks=self.prime, live=[], limits=None)
        self.assertEqual(self.presence(), [])
        self.assertTrue((tc_env.discord_dir("proj") / "lead-board.json").exists())
        st = json.loads((tc_env.discord_dir("proj") / "feed-state.json").read_text())
        self.assertNotIn("presence_text", st)

    def test_line_failure_never_stops_tick(self):
        with mock.patch("ticker.project_line", side_effect=RuntimeError("boom")), mock.patch("sys.stderr") as err:
            df.tick("proj", rec(), self.root, NOW, lead_tasks=self.prime, live=[], limits=None)
        self.assertTrue((tc_env.discord_dir("proj") / "lead-board.json").exists())
        self.assertTrue((tc_env.discord_dir("proj") / "feed-state.json").exists())
        self.assertIn("boom", "".join(c[0][0] for c in err.write.call_args_list))

    def test_lead_board_write_error_never_stops_tick(self):
        with mock.patch.object(df, "write_lead_board", side_effect=OSError("disk full")), mock.patch("sys.stderr") as err:
            self.assertIsNotNone(self.tick(self.prime))
        self.assertIn("disk full", "".join(c[0][0] for c in err.write.call_args_list))
        self.assertTrue((tc_env.discord_dir("proj") / "feed-state.json").exists())

    def test_lead_board_computation_error_never_stops_tick(self):
        with mock.patch.object(df, "lead_board_update", side_effect=TypeError("bad ts")), mock.patch("sys.stderr") as err:
            self.assertIsNotNone(self.tick(self.prime))
        self.assertIn("bad ts", "".join(c[0][0] for c in err.write.call_args_list))
        self.assertTrue((tc_env.discord_dir("proj") / "feed-state.json").exists())

    def test_lead_board_file_content_across_ticks(self):
        d = tc_env.discord_dir("proj")
        agent = [{"window": "w1", "state": "working"}]
        # task 1 is a queued spec, task 3 (self.run_task) the running one: its floor comes from derive, not a hand edit
        self.tick([fx("1.json", status="pending"), self.run_task], record=rec(agents=agent), list_id="session-a")
        self.tick([fx("1.json"), self.run_task], now=NOW + 100, record=rec(agents=agent), list_id="session-a")
        st = json.loads((d / "feed-state.json").read_text())
        floor = st["spec_floor"][st["running_thread_key"]]
        self.assertIsNotNone(floor)   # the setup has a real floor, so spec_floor below is not None by accident
        doc = json.loads((d / "lead-board.json").read_text())
        self.assertEqual(doc["ts"], NOW + 100)
        self.assertEqual(doc["list_id"], "session-a")
        self.assertEqual(doc["tasks"][0], {"id": "1", "subject": fx("1.json")["subject"], "status": "completed", "owner": ""})
        self.assertEqual(doc["agents"], agent)
        self.assertEqual(doc["spec_floor"], floor)
        self.assertEqual([(c["id"], c["ts"]) for c in doc["completed"]], [("1", NOW + 100)])
        self.assertEqual([p.name for p in d.iterdir() if p.name.startswith("lead-board")], ["lead-board.json"])

    def test_held_lock_skips_tick(self):
        d = tc_env.discord_dir("proj")
        d.mkdir(parents=True)
        fh = open(d / "feed-state.lock", "w")
        fcntl.flock(fh, fcntl.LOCK_EX)
        try:
            self.assertIsNone(self.tick([self.run_task]))
            self.assertFalse((d / "feed-state.json").exists())
            self.assertEqual(self.outbox(), [])
        finally:
            fh.close()
        self.assertIsNotNone(self.tick([self.run_task]))
        self.assertTrue((d / "feed-state.json").exists())


# ---- discord-files Task 2: report and failed-run log attachments, delete_files ----
class DeleteFilesTest(Base):
    def test_bool_accepted_non_bool_rejected(self):
        df.outbox_write(self.dir, post(files=["/a/b.png"], delete_files=True))
        with self.assertRaises(ValueError):
            df.outbox_write(self.dir, post(files=["/a/b.png"], delete_files="yes"))


class ReportFilesTest(DeriveBase):
    def test_report_post_carries_file(self):
        r = self.root / "docs/superpowers/reports"
        r.mkdir(parents=True)
        (r / "2026-11-16-queue.md").write_text("# Queue report\n")
        evs, _ = self.derive([], primed())
        self.assertEqual(evs[0]["refs"]["path"], str(r / "2026-11-16-queue.md"))
        op = df.ops_for_events(evs, {"running_thread_key": "3"})[0]
        self.assertEqual(op["files"], [str(r / "2026-11-16-queue.md")])
        self.assertNotIn("thread_key", op)
        df._check(op)

    def test_event_without_path_posts_without_files(self):
        ev = {"ts": 1.0, "project": "p", "spec": "", "kind": "report_written", "tier": "progress", "text": "queue report: x",
              "refs": {"file": "x-queue.md"}}
        op = df.ops_for_events([ev], {})[0]
        self.assertNotIn("files", op)


class FailedRunLogTest(DeriveBase):
    NOW_I = int(NOW)

    def setUp(self):
        super().setUp()
        self.runs = Path(self.tmp.name) / "runs"
        self.runs.mkdir()
        self.n = 0

    def log(self, lines=300, name=None):
        self.n += 1
        p = self.runs / (name or f"log{self.n}.out")
        p.write_text("".join(f"line {i}\n" for i in range(1, lines + 1)))
        return p

    def write_runs(self, *recs):
        f = Path(self.tmp.name) / "runs-proj.jsonl"
        f.write_text("".join(json.dumps(r) + "\n" for r in recs))

    def rec(self, rid="r1", **over):
        r = {"id": rid, "ts": self.NOW_I - 3600, "agent": "w", "win": "tests", "session": "s", "cmd": "python3 -m unittest",
             "cwd": "/x/.claude/worktrees/w", "exit": 1, "duration": 5, "log": str(self.log()), "summary": ""}
        r.update(over)
        return r

    def failed(self, worktree=None):
        done = fx("1.json")
        done["metadata"]["outcome"] = "failed — tests red"
        if worktree is not None:
            done["metadata"]["worktree"] = worktree
        evs, st = self.derive([done], primed())
        return evs, st, df.ops_for_events(evs, st)

    @staticmethod
    def hhmm(ts):
        import datetime
        return datetime.datetime.fromtimestamp(ts).strftime("%H:%M")

    def test_worktree_narrows_to_own_run(self):   # mutation: drop the worktree narrowing -> fails
        a, b = str(self.root) + "/.claude/worktrees/a", str(self.root) + "/.claude/worktrees/b"
        self.write_runs(self.rec("ra", ts=self.NOW_I - 600, cmd="a cmd", cwd=a), self.rec("rb", ts=self.NOW_I - 60, cmd="b cmd", cwd=b))
        evs, st, ops = self.failed(worktree=".claude/worktrees/a")
        self.assertEqual(ops[1]["text"], f"ℹ️ failed run log: a cmd (exit 1) · a · {self.hhmm(self.NOW_I - 600)}")

    def test_worktree_without_own_run_posts_no_log(self):   # mutation: drop the narrowing -> b's log is posted
        a, b = str(self.root) + "/.claude/worktrees/a", str(self.root) + "/.claude/worktrees/b"
        self.write_runs(self.rec("ra", cwd=a), self.rec("rb", cwd=b))
        evs, st, ops = self.failed(worktree=".claude/worktrees/c")
        self.assertEqual(ops[1]["text"], "failed — no failing test run recorded")

    def test_no_worktree_keeps_newest_pick(self):
        a, b = str(self.root) + "/.claude/worktrees/a", str(self.root) + "/.claude/worktrees/b"
        self.write_runs(self.rec("ra", ts=self.NOW_I - 600, cmd="a cmd", cwd=a), self.rec("rb", ts=self.NOW_I - 60, cmd="b cmd", cwd=b))
        evs, st, ops = self.failed()
        self.assertEqual(ops[1]["text"], f"ℹ️ failed run log: b cmd (exit 1) · b · {self.hhmm(self.NOW_I - 60)}")

    def test_sibling_prefix_worktree_not_matched(self):   # mutation: startswith(base) without '/' -> fails
        ab = str(self.root) + "/.claude/worktrees/ab"
        self.write_runs(self.rec("rab", cwd=ab))
        evs, st, ops = self.failed(worktree=".claude/worktrees/a")
        self.assertEqual(ops[1]["text"], "failed — no failing test run recorded")

    def test_post_names_worktree_and_time(self):
        self.write_runs(self.rec(cwd="/x/.claude/worktrees/queue-reliability"))
        evs, st, ops = self.failed()
        self.assertEqual(ops[1]["text"], f"ℹ️ failed run log: python3 -m unittest (exit 1) · queue-reliability · {self.hhmm(self.NOW_I - 3600)}")

    def test_post_empty_cmd_shows_id(self):
        self.write_runs(self.rec("r9", cmd="  "))
        evs, st, ops = self.failed()
        self.assertEqual(ops[1]["text"], f"ℹ️ failed run log: r9 (exit 1) · w · {self.hhmm(self.NOW_I - 3600)}")

    def test_post_long_cmd_cut_to_200(self):
        self.write_runs(self.rec(cmd="a" * 500))
        evs, st, ops = self.failed()
        self.assertEqual(ops[1]["text"], f"ℹ️ failed run log: {'a' * 200}… (exit 1) · w · {self.hhmm(self.NOW_I - 3600)}")

    def attach(self, rid):
        return tc_env.discord_dir("proj") / "attachments" / f"{rid}.log"

    def test_log_attached_in_thread(self):
        self.write_runs({**self.rec(), "exit": None}, self.rec())
        evs, st, ops = self.failed()
        f = self.attach("r1")
        self.assertEqual(f.read_text().splitlines(), [f"line {i}" for i in range(101, 301)])
        self.assertEqual([o["op"] for o in ops], ["post", "post", "archive"])
        self.assertEqual(ops[0], {"op": "post", "text": "❌ 2026-11-12-execution-analytics-design#part-1: failed — tests red", "tier": "critical", "mention_user": True, "link_thread_key": "1"})
        self.assertEqual(ops[1], {"op": "post", "text": f"ℹ️ failed run log: python3 -m unittest (exit 1) · w · {self.hhmm(self.NOW_I - 3600)}", "tier": "progress",
                                  "mention_user": False, "thread_key": "1", "files": [str(f)]})
        for o in ops:
            df._check(o)

    def assert_no_log(self, *recs):
        self.write_runs(*recs)
        evs, st, ops = self.failed()
        self.assertEqual([o["op"] for o in ops], ["post", "post", "archive"])
        self.assertEqual(ops[1]["text"], "failed — no failing test run recorded")
        self.assertNotIn("files", ops[1])
        self.assertEqual(ops[1]["thread_key"], "1")
        self.assertFalse((tc_env.discord_dir("proj") / "attachments").exists())

    def test_exit_zero_not_picked(self):       # mutation: drop the exit != 0 filter -> this fails
        self.assert_no_log(self.rec(exit=0))

    def test_start_record_only_not_picked(self):
        self.assert_no_log(self.rec(exit=None))

    def test_cwd_outside_worktrees_not_picked(self):   # mutation: drop the cwd filter -> this fails
        self.assert_no_log(self.rec(cwd="/x/main"))

    def test_older_than_24h_not_picked(self):
        self.assert_no_log(self.rec(ts=self.NOW_I - 86400 - 10))

    def test_missing_log_file_not_picked(self):
        self.assert_no_log(self.rec(log=str(self.runs / "gone.out")))

    def test_newest_qualifying_wins(self):
        self.write_runs(self.rec("old", ts=self.NOW_I - 7200, cmd="old cmd"), self.rec("new", ts=self.NOW_I - 60, cmd="new cmd"),
                        self.rec("newer-ok", ts=self.NOW_I - 30, exit=0))
        evs, st, ops = self.failed()
        self.assertEqual(ops[1]["text"], f"ℹ️ failed run log: new cmd (exit 1) · w · {self.hhmm(self.NOW_I - 60)}")
        self.assertTrue(self.attach("new").is_file())

    def test_attachments_pruned_to_20(self):
        d = tc_env.discord_dir("proj") / "attachments"
        d.mkdir(parents=True)
        for i in range(25):
            p = d / f"old{i:02d}.log"
            p.write_text("x")
            os.utime(p, (1000 + i, 1000 + i))
        self.write_runs(self.rec())
        self.failed()
        names = sorted(p.name for p in d.iterdir())
        self.assertEqual(len(names), 20)
        self.assertIn("r1.log", names)
        self.assertNotIn("old00.log", names)

    def test_merged_outcome_adds_no_log_post(self):
        self.write_runs(self.rec())
        evs, st = self.derive([fx("1.json")], primed())
        self.assertEqual([o["op"] for o in df.ops_for_events(evs, st)], ["post", "archive"])

    def test_replay_does_not_rewrite_log(self):
        self.write_runs(self.rec())
        done = fx("1.json")
        done["metadata"]["outcome"] = "failed — tests red"
        evs, st = self.derive([done], primed())
        self.attach("r1").unlink()
        self.assertEqual(self.derive([done], st)[0], [])
        self.assertFalse(self.attach("r1").exists())


KEY = "idea:alpha"


def fe(kind, tier, text="t", **refs):
    return {"ts": 1.0, "project": "p", "spec": "s", "kind": kind, "tier": tier, "text": text, "refs": refs}


class IdeaThreadOpsTest(unittest.TestCase):
    """A refs.thread_key `idea:<slug>` (a spec of an idea thread, S3 b threads)."""

    def test_critical_and_decision_go_into_the_thread_with_the_mention(self):
        for kind, tier in (("fail_spec", "critical"), ("park", "decision")):
            ops = df.ops_for_events([fe(kind, tier, thread_key=KEY)], {"running_thread_key": "7", "idea_threads": [KEY]})
            self.assertEqual(len(ops), 1, ops)
            self.assertEqual((ops[0]["thread_key"], ops[0]["mention_user"], ops[0]["tier"]), (KEY, True, tier))
            self.assertNotIn("link_thread_key", ops[0])
        self.assertIn("key", ops[0])   # a decision keeps its post key
        df._check(ops[0])

    def test_progress_goes_into_the_thread_without_a_mention(self):
        ops = df.ops_for_events([fe("job_done", "progress", thread_key=KEY)], {"engine_busy": True, "idea_threads": [KEY]})
        self.assertEqual([(o["op"], o["thread_key"], o["mention_user"]) for o in ops], [("post", KEY, False)])

    def test_no_thread_and_no_archive_op(self):
        evs = [fe("spec_started", "progress", thread_key=KEY), fe("spec_outcome", "progress", "merged", thread_key=KEY),
               fe("spec_outcome", "progress", "failed — red", thread_key=KEY, no_run_log=True)]
        ops = df.ops_for_events(evs, {"idea_threads": [KEY]})
        self.assertEqual({o["op"] for o in ops}, {"post"})
        self.assertEqual({o["thread_key"] for o in ops}, {KEY})

    def test_detail_parts_go_to_the_idea_thread(self):
        with tempfile.TemporaryDirectory() as td:
            ops = df.ops_for_events([fe("fail_spec", "critical", "x" * 5000, thread_key=KEY)], {"idea_threads": [KEY]}, Path(td))
        self.assertTrue(all(o["thread_key"] == KEY for o in ops), ops)
        self.assertEqual([o["mention_user"] for o in ops][0], True)

    def test_a_thread_that_is_gone_sends_critical_and_decision_home(self):
        for kind, tier in (("fail_spec", "critical"), ("park", "decision")):
            op = df.ops_for_events([fe(kind, tier, thread_key=KEY)], {"running_thread_key": "7", "idea_threads": []})[0]
            self.assertTrue(op["mention_user"])
            self.assertNotIn("thread_key", op)
            self.assertNotIn("link_thread_key", op)
        # an ordinary line keeps the key: the bridge drops it, it never falls into the home channel
        op = df.ops_for_events([fe("job_done", "progress", thread_key=KEY)], {"idea_threads": []})[0]
        self.assertEqual(op["thread_key"], KEY)

    def test_the_queue_report_and_lines_about_no_spec_stay_home(self):
        st = {"idea_threads": [KEY]}
        ops = df.ops_for_events([fe("report_written", "progress", "queue report: ok", path="/r.md"),
                                 fe("engine_paused", "progress", "paused"), fe("engine_error", "critical", "boom")], st)
        self.assertEqual(len(ops), 3)
        self.assertFalse([o for o in ops if "thread_key" in o or "link_thread_key" in o], ops)


class IdeaThreadTickTest(Base):
    def run_tick(self, threads):
        root = Path(self.tmp.name) / "root"
        root.mkdir(exist_ok=True)
        self.dir.mkdir(parents=True, exist_ok=True)
        (self.dir / "feed-state.json").write_text(json.dumps({"feed_offset": 0}))
        if threads is not None:
            (self.dir / "idea-threads.json").write_text(json.dumps(threads))
        df.append_event("proj", {**fe("park", "decision", thread_key=KEY), "project": "proj"})
        df.tick("proj", {}, root, 100.0)
        ops = [json.loads(p.read_text()) for p in sorted((self.dir / "outbox").glob("*.json"))]
        self.assertNotIn("idea_threads", json.loads((self.dir / "feed-state.json").read_text()))   # read, never stored
        return ops[0]

    def test_tick_reads_the_bridges_thread_file(self):
        self.assertEqual(self.run_tick({"123": KEY})["thread_key"], KEY)

    def test_tick_sends_a_decision_home_when_the_thread_is_not_in_it(self):
        self.assertNotIn("thread_key", self.run_tick(None))


# What the code before idea threads made of events with no `idea:` key, taken from 28dda3c1: the ops must stay as they were.
KEYLESS = [
    fe("spec_started", "progress", "spec started: s", thread_key="3"),
    fe("job_done", "progress", "job_done: ok"),
    fe("park", "decision", "park: pick one"),
    fe("fail_spec", "critical", "fail_spec: red"),
    fe("spec_outcome", "progress", "merged", thread_key="3"),
    fe("report_written", "progress", "queue report: ok", path="/tmp/x-queue.md"),
    fe("watchdog_beat", "routine"),
]
KEYLESS_OPS = [
    {'op': 'thread', 'key': '3', 'title': 's'},
    {'op': 'post', 'text': 'ℹ️ s: spec started: s', 'tier': 'progress', 'mention_user': False, 'thread_key': '3'},
    {'op': 'post', 'text': '✅ s: job_done: ok', 'tier': 'progress', 'mention_user': False, 'thread_key': '7'},
    {'op': 'post', 'text': '⏸ s: park: pick one\n**Your answer is needed**', 'tier': 'decision', 'mention_user': True, 'key': 'dec:ef557b9f18e3', 'link_thread_key': '7'},
    {'op': 'post', 'text': '❌ s: fail_spec: red', 'tier': 'critical', 'mention_user': True, 'link_thread_key': '7'},
    {'op': 'post', 'text': '✅ s: merged', 'tier': 'progress', 'mention_user': False, 'thread_key': '3'},
    {'op': 'archive', 'key': '3'},
    {'op': 'post', 'text': 'ℹ️ s: queue report: ok', 'tier': 'progress', 'mention_user': False, 'files': ['/tmp/x-queue.md']},
]


class KeylessTest(unittest.TestCase):
    def test_events_without_a_key_give_the_stored_ops(self):
        st = {"running_thread_key": "7", "engine_busy": True}
        for extra in ({}, {"idea_threads": []}, {"idea_threads": [KEY]}):
            ops = df.ops_for_events(KEYLESS, {**st, **extra})
            self.assertEqual(json.dumps(ops, ensure_ascii=False), json.dumps(KEYLESS_OPS, ensure_ascii=False))

    def test_a_recorded_day_is_routed_as_before(self):
        """The last day of the real feed, read from a copy. The rule is the routing from before idea threads:
        which events give ops, and each first op's thread, link and mention."""
        src = Path.home() / ".local/state/agent-board/feed/agent-board.jsonl"
        if not src.is_file():
            self.skipTest("SKIP: no recorded feed/agent-board.jsonl")
        with tempfile.TemporaryDirectory() as td:
            copy_ = Path(td) / "day.jsonl"
            shutil.copyfile(src, copy_)
            rows = []
            for line in copy_.read_text(encoding="utf-8", errors="replace").splitlines():
                try:
                    r = json.loads(line)
                except ValueError:
                    continue
                if isinstance(r, dict) and isinstance(r.get("ts"), (int, float)) and isinstance(r.get("text"), str):
                    rows.append(r)
        if not rows:
            self.skipTest("SKIP: the recorded feed has no line")
        last = max(r["ts"] for r in rows)
        day = [r for r in rows if r["ts"] > last - 86400 and not str((r.get("refs") or {}).get("thread_key", "")).startswith("idea:")]
        bad = []
        for n, r in enumerate(day):
            for running, busy in (("7", True), ("", True), ("", False)):
                refs = r.get("refs") or {}
                thread = refs.get("thread_key") or running
                failed = r.get("kind") == "spec_outcome" and r["text"].startswith("failed")
                tier = "critical" if failed else r.get("tier")
                loud = tier in ("critical", "decision")
                if tier == "routine" or (not loud and not thread and r.get("kind") != "report_written" and busy):
                    want = None
                elif loud:
                    want = ("post", True, None, thread or None)
                else:
                    want = ("post", False, thread if thread and r.get("kind") != "report_written" else None, None)
                ops = df.ops_for_events([r], {"running_thread_key": running, "engine_busy": busy, "idea_threads": []})
                posts = [o for o in ops if o["op"] == "post"]
                got = (posts[0]["op"], posts[0]["mention_user"], posts[0].get("thread_key"), posts[0].get("link_thread_key")) if posts else None
                extra = [o["op"] for o in ops if o["op"] != "post"]
                expect_extra = [] if want is None else (["thread"] if r.get("kind") == "spec_started" and refs.get("thread_key") else []) + \
                    (["archive"] if r.get("kind") == "spec_outcome" and refs.get("thread_key") else [])
                if got != want or extra != expect_extra:
                    bad.append((n, r.get("kind"), tier))   # never the text of a recorded line
        self.assertEqual(bad[:20], [])


class LeadBoardTest(unittest.TestCase):
    TASKS = [{"id": "1", "subject": "Plan & run: a.md", "status": "in_progress", "owner": ""},
             {"id": "2", "subject": "do x", "status": "pending", "owner": "bob"}]

    def test_lead_board_lists_tasks_and_agents(self):
        doc = df.lead_board_update({}, {"agents": [{"window": "w1", "state": "working"}]}, self.TASKS, 1, 1000.0)
        self.assertEqual(doc["ts"], 1000.0)
        self.assertEqual(doc["tasks"][1], {"id": "2", "subject": "do x", "status": "pending", "owner": "bob"})
        self.assertEqual(doc["agents"], [{"window": "w1", "state": "working"}])
        self.assertEqual(doc["spec_floor"], 1)

    def test_first_tick_records_no_completion(self):
        done = [dict(self.TASKS[1], status="completed")]
        self.assertEqual(df.lead_board_update({}, {}, done, None, 1000.0)["completed"], [])

    def test_completion_between_ticks_is_recorded_once(self):
        first = df.lead_board_update({}, {}, self.TASKS, None, 1000.0)
        done = [self.TASKS[0], dict(self.TASKS[1], status="completed")]
        second = df.lead_board_update(first, {}, done, None, 1010.0)
        self.assertEqual(second["completed"], [{"id": "2", "subject": "do x", "ts": 1010.0}])
        third = df.lead_board_update(second, {}, done, None, 1020.0)
        self.assertEqual(len(third["completed"]), 1)

    def test_completed_list_is_capped_and_aged(self):
        old = {"snapshot": {}, "completed": [{"id": str(i), "subject": "s", "ts": 1000.0} for i in range(60)]}
        doc = df.lead_board_update(old, {}, [], None, 1000.0 + 8 * 86400)
        self.assertEqual(doc["completed"], [])
        fresh = {"snapshot": {}, "completed": [{"id": str(i), "subject": "s", "ts": 1000.0} for i in range(60)]}
        self.assertEqual(len(df.lead_board_update(fresh, {}, [], None, 2000.0)["completed"]), 50)

    def test_snapshot_is_compared_only_within_one_task_list(self):
        first = df.lead_board_update({}, {}, self.TASKS, None, 1000.0, "A")
        old = dict(first, completed=[{"id": "9", "subject": "s", "ts": 1000.0}])
        done = [self.TASKS[0], dict(self.TASKS[1], status="completed")]
        other = df.lead_board_update(old, {}, done, None, 1010.0, "B")   # a new lead session reuses id "2"
        self.assertEqual(other["list_id"], "B")
        self.assertEqual(other["completed"], [{"id": "9", "subject": "s", "ts": 1000.0}])
        same = df.lead_board_update(old, {}, done, None, 1010.0, "A")
        self.assertEqual(same["completed"], [{"id": "9", "subject": "s", "ts": 1000.0}, {"id": "2", "subject": "do x", "ts": 1010.0}])

    def test_null_completed_reads_as_empty(self):
        self.assertEqual(df.lead_board_update({"completed": None}, {}, [], None, 1000.0)["completed"], [])

    def test_lead_board_file_is_written_by_rename(self):
        with tempfile.TemporaryDirectory() as d:
            df.write_lead_board(Path(d), {"ts": 1.0})
            self.assertEqual(sorted(os.listdir(d)), ["lead-board.json"])
            self.assertEqual(json.loads((Path(d) / "lead-board.json").read_text())["ts"], 1.0)
