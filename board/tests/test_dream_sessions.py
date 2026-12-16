# tier: fast
"""dream_sessions: which lead transcripts the nightly condense reads and what it keeps of them."""
import calendar
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import dream_sessions as S  # noqa: E402

TS = "2026-12-11T15:31:58.374Z"
NOW = calendar.timegm((2026, 12, 11, 20, 0, 0))
DISCORD = ('<channel source="plugin:discord:discord" chat_id="1" message_id="2" user="u" ts="2026-12-11T15:31:58Z">\n'
           'Keep the awake hold on despite the pause\n</channel>')


def lead_rows(ts=TS):
    return [
        {"type": "user", "origin": {"kind": "human"}, "entrypoint": "cli", "timestamp": ts,
         "message": {"content": "Read the handoff and continue"}},
        {"type": "assistant", "timestamp": ts, "message": {"model": "claude-opus-5-5", "content": [
            {"type": "thinking", "thinking": "THINKING WORDS"}, {"type": "text", "text": "The engine holds the queue."}]}},
        {"type": "assistant", "timestamp": ts, "message": {"content": [
            {"type": "tool_use", "name": "Bash", "input": {"command": "TOOL CALL WORDS"}}]}},
        {"type": "user", "timestamp": ts, "message": {"content": [
            {"type": "tool_result", "content": "TOOL RESULT GH_TOKEN=ghp_FAKEFAKE1234567890"}]}},
        {"type": "user", "isMeta": True, "origin": {"kind": "channel", "server": "plugin:discord:discord"},
         "timestamp": ts, "message": {"content": DISCORD}},
        {"type": "user", "origin": {"kind": "human"}, "timestamp": ts,
         "message": {"content": "[Engine] awaiting you: ENGINE WORDS"}},
        {"type": "user", "timestamp": ts, "toolUseResult": {"questions": [], "answers": {"Merge?": "Push and open a PR"}},
         "message": {"content": [{"type": "tool_result", "content": 'Your questions have been answered: "Merge?"="Push and open a PR".'}]}},
        {"type": "user", "timestamp": ts,
         "message": {"content": "Another Claude session sent a message:\n<teammate-message>TEAMMATE MESSAGE</teammate-message>"}},
        {"type": "attachment", "timestamp": ts, "attachment": {"type": "queued_command", "origin": {"kind": "human"},
                                                               "prompt": "use password: hunter2hunter2hunter22 for the db"}},
        {"type": "user", "isMeta": True, "origin": {"kind": "human"}, "timestamp": ts,
         "message": {"content": "<system-reminder>REMINDER WORDS</system-reminder>"}},
        {"type": "assistant", "timestamp": ts, "message": {"model": "<synthetic>", "content": [
            {"type": "text", "text": "SYNTHETIC WORDS"}]}},
        {"type": "user", "origin": {"kind": "human"}, "timestamp": ts,
         "message": {"content": "[Discord] missed while offline (15:00Z): merge it"}},
    ]


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tdir = Path(tmp.name) / "projects" / "-repo"
        self.tdir.mkdir(parents=True)

    def write(self, sid, rows, mtime=NOW - 3600):
        p = self.tdir / f"{sid}.jsonl"
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text("".join((r if isinstance(r, str) else json.dumps(r)) + "\n" for r in rows))
        os.utime(p, (mtime, mtime))
        return p


class ExtractTest(Base):
    def test_keeps_lead_and_user_words_only(self):
        msgs, last = S.extract(self.write("lead1", lead_rows()))
        self.assertEqual(last, 12)
        self.assertEqual([(n, role, text) for n, _, role, text in msgs], [
            (1, "user", "Read the handoff and continue"),
            (2, "assistant", "The engine holds the queue."),
            (5, "user (Discord)", "Keep the awake hold on despite the pause"),
            (7, "user (answer)", 'Your questions have been answered: "Merge?"="Push and open a PR".'),
            (9, "user", "use password: *** for the db"),
            (12, "user (Discord)", "[Discord] missed while offline (15:00Z): merge it"),
        ])

    def test_after_skips_lines_already_read(self):   # mutation: drop the `n <= after` check -> line 1 comes back
        msgs, last = S.extract(self.write("lead1", lead_rows()), after=5)
        self.assertEqual([m[0] for m in msgs], [7, 9, 12])
        self.assertEqual(last, 12)

    def test_not_before_drops_older_rows(self):
        rows = lead_rows("2026-12-01T00:00:00.000Z")[:2] + lead_rows()[:2]
        msgs, _ = S.extract(self.write("lead1", rows), not_before="2026-12-10T00:00:00")
        self.assertEqual([m[0] for m in msgs], [3, 4])

    def test_multi_line_message_is_folded_and_a_key_is_masked(self):
        text = "first\n\n  second\n-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----\nlast"
        msgs, _ = S.extract(self.write("lead1", [{"type": "assistant", "timestamp": TS,
                                                   "message": {"content": [{"type": "text", "text": text}]}}]))
        self.assertEqual(msgs[0][3], "first ⏎ second ⏎ *** ⏎ *** ⏎ *** ⏎ last")
        self.assertNotIn("MIIEvQ", msgs[0][3])
        # a lone surrogate (an unpaired \ud83d escape) must not reach the UTF-8 write: mutation = drop the encode in clean
        bad = self.write("lead2", [{"type": "assistant", "timestamp": TS,
                                    "message": {"content": [{"type": "text", "text": "bad \ud83d pair"}]}}])
        msgs, _ = S.extract(bad)
        self.assertEqual(msgs[0][3], "bad ? pair")
        out = self.tdir.parent / "inputs" / "sessions"
        S.write_inputs(out, {"lead2": msgs})
        self.assertIn("bad ? pair", (out / "lead2.md").read_text(encoding="utf-8"))

    def test_unreadable_and_bad_lines(self):
        p = self.write("lead1", ["not json", "[1]", {"type": "summary"}] + lead_rows()[:1])
        self.assertEqual([m[0] for m in S.extract(p)[0]], [4])
        self.assertEqual(S.extract(self.tdir / "gone.jsonl", after=7), ([], 7))


class SelectTest(Base):
    def test_teammates_headless_and_old_transcripts_are_left_out(self):
        self.write("lead1", lead_rows())
        self.write("old1", lead_rows(), mtime=NOW - 10 * 86400)
        self.write("mate1", [dict(r, agentName="pr34-fix") for r in lead_rows()])
        self.write("head1", [dict(r, entrypoint="sdk-cli") for r in lead_rows()])
        (self.tdir / "subagents").mkdir()
        self.write("subagents/sub1", lead_rows())
        self.assertEqual([p.name for p in S.select(self.tdir, NOW - 86400)], ["lead1.jsonl"])

    def test_extra_ids_that_do_not_exist_are_ignored(self):
        self.write("lead1", lead_rows())
        self.assertEqual([p.name for p in S.select(self.tdir, NOW - 86400, {"nosuch", ""})], ["lead1.jsonl"])

    def test_missing_dir(self):
        self.assertEqual(S.select(self.tdir / "nope", 0), [])

    def test_signature_lists_selected_files(self):
        p = self.write("lead1", lead_rows())
        self.write("mate1", [dict(r, agentName="x") for r in lead_rows()])
        st = p.stat()
        self.assertEqual(S.signature(self.tdir, NOW - 86400), [("lead1.jsonl", st.st_size, st.st_mtime_ns)])


class GatherTest(Base):
    def test_first_night_reads_three_days_then_from_last_run_and_watermark(self):
        self.write("lead1", lead_rows())
        msgs, marks = S.gather(self.tdir, {}, NOW)
        self.assertEqual((len(msgs["lead1"]), marks), (6, {"lead1": 12}))
        state = {"last_run": "2026-12-11T19:00:00Z", "session_lines": {"lead1": 12}}
        self.assertEqual(S.gather(self.tdir, state, NOW), ({}, {}))   # mtime 19:00 is not after last_run
        p = self.write("lead1", lead_rows() + [{"type": "assistant", "timestamp": "2026-12-11T19:30:00.000Z",
                                                "message": {"content": [{"type": "text", "text": "new text"}]}}],
                       mtime=NOW - 600)
        msgs, marks = S.gather(self.tdir, state, NOW)
        self.assertEqual(([m[3] for m in msgs["lead1"]], marks), (["new text"], {"lead1": 13}))
        self.assertTrue(p.exists())

    def test_since_of(self):
        self.assertEqual(S.since_of({}, NOW), NOW - 3 * 86400)
        self.assertEqual(S.since_of({"last_run": "2026-12-11T19:00:00Z"}, NOW), NOW - 3 * 86400)
        self.assertEqual(S.since_of({"last_run": "2026-12-11T19:00:00Z", "session_lines": {}}, NOW), NOW - 3600)
        self.assertEqual(S.since_of({"last_run": "junk", "session_lines": {}}, NOW), NOW - 3 * 86400)


class WriteInputsTest(Base):
    def test_one_line_per_message_with_day_headings(self):
        out = self.tdir.parent / "inputs" / "sessions"
        msgs = {"s1": [(3, "2026-12-10T10:00:00Z", "user", "a"), (9, "2026-12-11T10:00:00Z", "assistant", "b")]}
        self.assertEqual(S.write_inputs(out, msgs), {"s1": 2})
        self.assertEqual((out / "s1.md").read_text(),
                         "# session s1\n## 2026-12-10\nL3: user: a\n## 2026-12-11\nL9: assistant: b\n")
        self.assertEqual(S.jsonl_line(out / "s1.md", 3), 3)
        self.assertEqual(S.jsonl_line(out / "s1.md", 5), 9)
        for n in (0, 1, 2, 4, 6, 99):
            with self.subTest(n=n), self.assertRaises(ValueError):
                S.jsonl_line(out / "s1.md", n)

    def test_cap_keeps_newest_across_sessions_and_marks_the_cut(self):   # mutation: sort oldest first -> "old" is kept
        out = self.tdir.parent / "inputs" / "sessions"
        msgs = {"s1": [(1, "2026-12-10T00:00:00Z", "user", "old " + "x" * 50)],
                "s2": [(4, "2026-12-11T00:00:00Z", "assistant", "new " + "y" * 50)]}
        self.assertEqual(S.write_inputs(out, msgs, cap=100), {"s2": 1})
        self.assertFalse((out / "s1.md").exists())
        msgs["s2"].insert(0, (2, "2026-12-10T12:00:00Z", "user", "mid " + "z" * 50))
        S.write_inputs(out, msgs, cap=100)
        self.assertEqual((out / "s2.md").read_text().split("\n")[-2],
                         "[cut: 1 older message(s) left out, over the nightly cap of 100 bytes]")
        # a newer row that does not fit stops the older, smaller ones too (mutation: `break` -> `continue` keeps "old")
        big = {"s1": [(1, "2026-12-10T00:00:00Z", "user", "old")],
               "s2": [(2, "2026-12-11T12:00:00Z", "user", "huge " + "h" * 300)]}
        self.assertEqual(S.write_inputs(out, big, cap=120), {})
        self.assertFalse((out / "s1.md").exists())

    def test_default_cap_is_200_kb(self):
        self.assertEqual(S.CAP, 200 * 1024)


if __name__ == "__main__":
    unittest.main()
