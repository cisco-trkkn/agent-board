import json, sqlite3, sys, tempfile, unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import metrics_k2 as k2  # noqa: E402


def line(ts, content, **kw):
    d = {"type": "user", "timestamp": ts, "message": {"role": "user", "content": content}}
    d.update(kw)
    return json.dumps(d, separators=(",", ":"))


class Difficulty(unittest.TestCase):
    PLAN = "- Create: `board/a.py`\n- Modify: `board/b.py:10-20`\n- Modify: `board/a.py`\n- Create: `docs/superpowers/x.md`\n- Test: `board/tests/t.py`\n"

    def test_heads_and_weights(self):
        d = k2.difficulty({"mechanical": 2, "standard": 1, "frontier": 1}, self.PLAN, ["z.py"])
        self.assertEqual(d, {"files_new": 1, "files_modified": 1, "difficulty": 2 * 1 + 3 + 8 + 2 * 1 + 1})

    def test_no_heads_counts_declared_as_modified(self):   # mutation: drop the fallback -> files_modified 0, fails
        d = k2.difficulty({"standard": 2}, "no heads here", ["a.py", "b.py", "c.py"])
        self.assertEqual(d, {"files_new": 0, "files_modified": 3, "difficulty": 6 + 3})

    def test_unspecified_tier_weighs_as_standard(self):
        self.assertEqual(k2.difficulty({"unspecified": 1}, "", [])["difficulty"], 3)


class Turns(unittest.TestCase):
    def test_filter(self):
        disc = '<channel source="plugin:discord:discord" chat_id="1" message_id="9" user="u" ts="2026-12-07T15:06:18.879Z">\nhi</channel>'
        ok = [line("2026-11-20T10:00:00Z", "please do X"),
              line("2026-11-20T10:01:00Z", disc, isMeta=True, origin={"kind": "channel", "server": "plugin:discord:discord"})]
        no = [line("2026-11-20T10:02:00Z", [{"type": "tool_result", "tool_use_id": "t", "content": "x"}]),
              line("2026-11-20T10:03:00Z", "<system-reminder>x</system-reminder>"),
              line("2026-11-20T10:04:00Z", '<teammate-message teammate_id="a">x</teammate-message>'),
              line("2026-11-20T10:05:00Z", "meta", isMeta=True), line("2026-11-20T10:06:00Z", "side", isSidechain=True),
              line("2026-11-20T10:07:00Z", "   "), line("2026-11-20T10:08:00Z", "<command-name>/clear</command-name>"),
              line("2026-11-20T10:09:00Z", "Another Claude session sent a message:\n<teammate-message teammate_id=\"dcinv\">x</teammate-message>"),
              line("2026-11-20T10:10:00Z", "[Engine] awaiting you: docs/x.md"), line("2026-11-20T10:11:00Z", "[Watch] you have been idle 27 min"),
              line("2026-11-20T10:12:00Z", "[Scout] approved: docs/x.md"), line("2026-11-20T10:13:00Z", "[Desk] answer: free"),
              line("2026-11-20T10:14:00Z", "This session is being continued from a previous conversation", isCompactSummary=True),
              line("2026-11-20T10:15:00Z", "<local-command-caveat>x</local-command-caveat>", isMeta=True),
              # software-sent prompts that arrive typed: the handoff relay boot prompt and the test probe
              line("2026-11-20T10:16:00Z", "Read /Users/u/.local/state/agent-board/handoffs/2026-11-24-q.md and continue from where the previous session left off."),
              line("2026-11-20T10:17:00Z", "Reply with the single word ok."),
              line("2026-11-20T10:18:00Z", "Handoff checkpoint. Finish or pause your current work and report.")]
        got = [k2.user_turn_text(json.loads(x)) for x in ok + no]
        self.assertEqual([g is not None for g in got], [True, True] + [False] * len(no))   # mutation: drop the INJECTED check -> fails

    def test_read_turns_skips_subagents_and_sorts(self):
        with tempfile.TemporaryDirectory() as t:
            t = Path(t)
            (t / "subagents").mkdir()
            (t / "a.jsonl").write_text(line("2026-11-20T10:02:00Z", "b") + "\n" + line("2026-11-20T10:01:00Z", "a") + "\nnot json\n")
            (t / "subagents" / "s.jsonl").write_text(line("2026-11-20T10:03:00Z", "sub") + "\n")
            got = k2.read_turns([t])
        self.assertEqual([x[1] for x in got], ["a", "b"])

    def test_turn_matches(self):
        self.assertTrue(k2.turn_matches('<channel message_id="77">go</channel>', {"message_id": "77", "text": "zzz"}))
        self.assertTrue(k2.turn_matches("go on", {"message_id": "", "text": "go on"}))
        self.assertFalse(k2.turn_matches("go on please", {"message_id": "", "text": "go on"}))   # no substring match
        self.assertFalse(k2.turn_matches('<channel message_id="78">go</channel>', {"message_id": "77", "text": "go"}))
        self.assertFalse(k2.turn_matches("other", {"message_id": "77", "text": "go on"}))


def mkdb(path, rows, jobs=()):
    c = sqlite3.connect(path)
    c.execute("create table inbox(id integer primary key, source text, source_id text, spec text, job text, kind text, payload text, received_at real)")
    c.execute("create table jobs(id text, spec text, needs_you_total real)")
    for i, (spec, src, kind, pl, at) in enumerate(rows):
        c.execute("insert into inbox(source,source_id,spec,kind,payload,received_at) values(?,?,?,?,?,?)", (src, str(i), spec, kind, json.dumps(pl), at))
    for spec, w in jobs:
        c.execute("insert into jobs values('j',?,?)", (spec, w))
    c.commit()
    c.close()


class Score(unittest.TestCase):
    def test_engine_rows_and_dedupe(self):
        with tempfile.TemporaryDirectory() as t:
            db = Path(t) / "e.sqlite"
            mkdb(db, [("A", "button", "tap", {}, 15), ("A", "approval", "hold", {}, 16), (None, "user", "message", {"text": "go", "message_id": "m1"}, 17),
                      ("A", "user", "signal", {"note": "from Discord", "answer": "approve"}, 18),   # the tap above, not counted
                      ("A", "user", "signal", {"answer": "approve", "note": "user: ok"}, 19), ("A", "user", "signal", {}, 20),
                      ("A", "user", "done", {}, 21), ("A", "worker", "status", {}, 22), ("A", "user", "enqueue", {}, 23),
                      (None, "user", "pause", {}, 500)],
                 jobs=[("A", 40.0), ("A", 2.0)])
            rows, waits = k2.read_inbox(db), k2.read_waits(db)
        turns = [(17.5, '<channel message_id="m1">go</channel>'), (30, "typed"), (900, "far away")]
        per, over = k2.score_attention({"A": (10, 100)}, turns, rows, waits)
        self.assertEqual({k: per["A"][k] for k in ("answer", "message", "nudge", "rescue", "user_turns", "total", "user_wait_s")},
                         {"answer": 2, "message": 1, "nudge": 1, "rescue": 1, "user_turns": 1, "total": 6, "user_wait_s": 42})
        self.assertNotIn("hold", per["A"])   # mutation: count approval rows again -> total 7, fails
        self.assertEqual((over["nudge"], over["user_turns"]), (1, 1))   # the pause at 500 and the turn at 900 fall outside every window
        # one-to-one: two identical "Yes" rows absorb one turn each; a turn far from both rows is a user turn
        yes = [("A", None, "message", {"text": "Yes"}, 100), ("A", None, "message", {"text": "Yes"}, 5000)]
        rows2 = [{"spec": s, "source": so, "kind": k, "payload": p, "at": at} for s, so, k, p, at in
                 [(None, "user", "message", {"text": "Yes"}, 100), (None, "user", "message", {"text": "Yes"}, 5000)]]
        per2, over2 = k2.score_attention({"A": (0, 10000)}, [(101, "Yes"), (5002, "Yes"), (9000, "Yes")], rows2)
        self.assertEqual((per2["A"]["message"], per2["A"]["user_turns"]), (2, 1))   # the 9000 turn matches no row: a user turn

    def test_baseline_has_only_turns(self):
        per, over = k2.score_attention({"A": (0, 10), "B": (5, 20)}, [(3, "w"), (7, "x"), (15, "y")], [], engine=False)
        # 7 lies in both windows: the one that started later (B) takes it
        self.assertEqual(per, {"A": {"user_turns": 1, "total": 1}, "B": {"user_turns": 2, "total": 2}})

    def test_missing_db(self):
        self.assertEqual((k2.read_inbox("/nonexistent/x.sqlite"), k2.read_waits("/nonexistent/x.sqlite")), ([], {}))


if __name__ == "__main__":
    unittest.main()
