import calendar
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import context_sources  # noqa: E402
from context_sources import (REF_FORMS, append, capture, excerpt_at, load, make_record,  # noqa: E402
                             new_id, parse_ref, recall_text, sources_path)

T0 = calendar.timegm((2026, 12, 4, 23, 30, 5))
T0_TEXT = "2026-12-04T23:30:05Z"


_REPO = []   # [(repo, full sha)], built once
# one commit "first: add a" adding a.txt, as a fast-import stream: two git processes instead of one each for
# init, add, commit and rev-parse, which alone kept this file over the fast tier's 2 s when all jobs run at once
_STREAM = (b"commit refs/heads/main\nmark :1\ncommitter t <t@example.invalid> 1700000000 +0000\n"
           b"data 12\nfirst: add a\nM 100644 inline a.txt\ndata 2\na\n\nget-mark :1\n")


def scratch_repo():
    if not _REPO:
        tmp = tempfile.TemporaryDirectory()
        unittest.addModuleCleanup(tmp.cleanup)
        repo = Path(tmp.name) / "repo"
        with mock.patch.dict(os.environ, {"HOME": tmp.name, "GIT_CONFIG_NOSYSTEM": "1"}):
            subprocess.run(["git", "-c", "init.defaultBranch=main", "init", "-q", "--template=", str(repo)],
                           check=True, capture_output=True)
            sha = subprocess.run(["git", "-C", str(repo), "fast-import", "--quiet"], input=_STREAM,
                                 check=True, capture_output=True).stdout.decode().strip()
        _REPO.append((repo, sha))
    return _REPO[0]


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name).resolve()
        self.config = self.tmp / "claude"
        env = mock.patch.dict(os.environ, {"TC_CONTEXT_DIR": str(self.tmp / "context"), "HOME": str(self.tmp),
                                           "CLAUDE_CONFIG_DIR": str(self.config), "GIT_CONFIG_NOSYSTEM": "1"})
        env.start()
        self.addCleanup(env.stop)

    def report(self, text, name="r.md"):
        p = self.tmp / name
        p.write_text(text)
        return p

    def transcript(self, rows, sid="sid1", config=None):
        p = (config or self.config) / "projects" / "-x" / f"{sid}.jsonl"
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text("".join((r if isinstance(r, str) else json.dumps(r, ensure_ascii=False)) + "\n" for r in rows))
        return p

    def two_line_transcript(self):
        return self.transcript([
            {"type": "user", "message": {"content": "run the suite"}},
            {"type": "assistant", "message": {"content": [{"type": "thinking", "thinking": "t"},
                                                          {"type": "text", "text": "ran it: 3 FAIL"}]}}])


class ParseRefTest(Base):
    def test_accepted_forms(self):
        self.assertEqual(parse_ref("commit:abc1234"), ("commit", {"sha": "abc1234"}))
        self.assertEqual(parse_ref("report:/tmp/r.md:12"), ("report", {"path": "/tmp/r.md", "line": 12}))
        self.assertEqual(parse_ref("report:/tmp/r.md"), ("report", {"path": "/tmp/r.md", "line": None}))
        self.assertEqual(parse_ref("session:0a1b-2c:7"), ("session", {"sid": "0a1b-2c", "line": 7}))
        self.assertEqual(parse_ref("user:2026-12-04"), ("user", {"date": "2026-12-04"}))

    def test_refused_forms_list_the_accepted_ones(self):
        for bad in ("foo:x", "commit:", "commit:zz", "session:abc", "user:2026-13-40", "report:",
                    "", "commit:abc", "commit:-abc1234", "session:a/b:1", "session:*:1", "session:abc:0",
                    "report:/tmp/r.md:0", "user:2026-1-4"):
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError) as cm:
                    parse_ref(bad)
                self.assertIn(REF_FORMS, str(cm.exception))


class RepoBase(Base):
    def setUp(self):
        self.repo, self.full_sha = scratch_repo()
        self.short_sha = self.full_sha[:7]
        super().setUp()


class CaptureTest(RepoBase):
    def test_commit(self):
        kind, ref, ex = capture("commit:" + self.short_sha, cwd=self.repo)
        self.assertEqual(kind, "commit")
        self.assertEqual(ref, "commit:" + self.full_sha)
        self.assertEqual(ex.splitlines()[0], f"{self.full_sha} first: add a")
        self.assertIn("a.txt", ex)
        self.assertIn("1 file changed", ex)

    def test_report_bullet_with_continuation(self):
        p = self.report("# R\n- one\n- two: the cause\n  was the lock\n- three\n")
        kind, ref, ex = capture(f"report:{p}:3")
        self.assertEqual(kind, "report")
        self.assertEqual(ex, "- two: the cause\n  was the lock")
        self.assertEqual(ref, f"report:{p.resolve()}:3")

    def test_report_relative_path_resolves_against_cwd(self):
        self.report("- one\n")
        _, ref, ex = capture("report:r.md:1", cwd=self.tmp)
        self.assertEqual((ref, ex), (f"report:{self.tmp / 'r.md'}:1", "- one"))

    def test_report_without_line_is_first_40_lines(self):
        p = self.report("".join(f"line {i}\n" for i in range(1, 51)))
        _, ref, ex = capture(f"report:{p}")
        self.assertEqual(ref, f"report:{p}")
        self.assertEqual(ex.split("\n"), [f"line {i}" for i in range(1, 41)])

    def test_excerpt_at_stops_at_a_blank_line(self):
        self.assertEqual(excerpt_at("- a\n  b\n\n  c\n", 1), "- a\n  b")
        self.assertEqual(excerpt_at("- a\n\tb\n   \n  c\n", 1), "- a\n\tb")
        for line in (0, 3, 99):
            with self.subTest(line=line), self.assertRaises(ValueError):
                excerpt_at("- a\n- b\n", line)

    def test_session_line(self):
        self.two_line_transcript()
        self.assertEqual(capture("session:sid1:2"), ("session", "session:sid1:2", "ran it: 3 FAIL"))
        self.assertEqual(capture("session:sid1:1")[2], "run the suite")

    def test_session_queued_command_attachment_prompt(self):
        self.transcript([{"type": "attachment", "attachment": {"type": "queued_command", "prompt": "ship it, from Discord"}},
                         {"type": "attachment", "attachment": {"type": "hook_success", "content": "ok"}}])
        self.assertEqual(capture("session:sid1:1")[2], "ship it, from Discord")
        with self.assertRaises(ValueError):
            capture("session:sid1:2")

    def test_session_tool_result_when_no_text_block(self):
        self.transcript([
            {"message": {"content": [{"type": "tool_result", "content": "exit 1"}]}},
            {"message": {"content": [{"type": "tool_result", "content": [{"type": "text", "text": "2 FAIL"}]}]}}])
        self.assertEqual(capture("session:sid1:1")[2], "exit 1")
        self.assertEqual(capture("session:sid1:2")[2], "2 FAIL")

    def test_session_line_separator_inside_a_message_does_not_shift_lines(self):
        self.transcript([{"message": {"content": "a b"}}, {"message": {"content": "second"}}])
        self.assertEqual(capture("session:sid1:2")[2], "second")

    def test_home_argument_wins_over_config_dir(self):
        self.transcript([{"message": {"content": "from home"}}], config=self.tmp / "other")
        self.assertEqual(capture("session:sid1:1", home=self.tmp / "other")[2], "from home")

    def test_default_config_dir_is_dot_claude(self):
        self.transcript([{"message": {"content": "from dot claude"}}], config=self.tmp / ".claude")
        del os.environ["CLAUDE_CONFIG_DIR"]
        self.assertEqual(capture("session:sid1:1")[2], "from dot claude")

    def test_user_words(self):
        self.assertEqual(capture("user:2026-12-04", words='keep "main" working'),
                         ("user", "user:2026-12-04", 'keep "main" working'))

    def test_unreachable_refs_raise(self):
        p = self.report("\n- one\n")
        self.two_line_transcript()
        self.transcript(["not json", "[1]", {"type": "summary"},
                         {"message": {"content": [{"type": "thinking", "thinking": "t"}]}}], sid="sid2")
        for ref in ("commit:deadbeef", f"report:{self.tmp}/missing.md", f"report:{self.tmp}", f"report:{p}:99",
                    f"report:{p}:1", "session:nosuch:1", "session:sid1:3", "session:sid2:1", "session:sid2:2",
                    "session:sid2:3", "session:sid2:4", "user:2026-12-04"):
            with self.subTest(ref=ref), self.assertRaises(ValueError):
                capture(ref, cwd=self.repo)
        with self.assertRaises(ValueError):
            capture("user:2026-12-04", words="  \n ")
        with self.assertRaises(ValueError):
            capture("commit:" + self.short_sha, cwd=self.tmp)   # not a repository

    def test_excerpt_is_redacted(self):
        p = self.report("- GH_TOKEN=abc123 leaked\n")
        self.assertEqual(capture(f"report:{p}:1")[2], "- GH_TOKEN=*** leaked")
        self.transcript([{"message": {"content": [{"type": "text", "text": '{"password": "pw"}'}]}}])
        self.assertEqual(capture("session:sid1:1")[2], '{"password": "***"}')
        self.assertEqual(capture("user:2026-12-04", words="use GH_TOKEN=abc123")[2], "use GH_TOKEN=***")

    def test_pem_block_is_masked_line_by_line(self):
        key = "-----BEGIN PRIVATE KEY-----\n" + "QUJD\n" * 3 + "-----END PRIVATE KEY-----\n"
        p = self.report(key + "after\n")
        self.assertEqual(capture(f"report:{p}")[2], "***\n" * 5 + "after")
        self.assertEqual(capture(f"report:{p}:6")[2], "after")   # line numbers are kept

    def test_cited_line_inside_a_pem_block_is_masked(self):
        # mutation: slice before masking -> the excerpt is the key material, which has no BEGIN line to be recognised by
        p = self.report("- key\n-----BEGIN RSA PRIVATE KEY-----\nQUJDREVG\nR0hJSktM\n-----END RSA PRIVATE KEY-----\n")
        self.assertEqual(capture(f"report:{p}:3")[2], "***")
        open_ended = self.report("-----BEGIN PRIVATE KEY-----\nQUJDREVG\nR0hJSktM\n", name="cut.md")
        self.assertEqual(capture(f"report:{open_ended}:3")[2], "***")

    def test_excerpt_capped_at_40_lines(self):
        p = self.report("- head\n" + "".join(f"  more {i}\n" for i in range(60)))
        ex = capture(f"report:{p}:1")[2]
        self.assertEqual(len(ex.split("\n")), 40)
        self.assertEqual(ex.split("\n")[-1], "  more 38")


class RecordTest(Base):
    def test_new_record_shape(self):
        rid, rec = make_record([], "user", "user:2026-12-04", "w", now=T0)
        self.assertTrue(re.fullmatch(r"[a-z2-7]{6}", rid), rid)
        self.assertEqual(rec, {"id": rid, "kind": "user", "ref": "user:2026-12-04", "excerpt": "w",
                               "added_at": T0_TEXT})

    def test_same_evidence_reuses_the_id(self):
        rid, rec = make_record([], "user", "user:2026-12-04", "w", now=T0)
        self.assertEqual(make_record([rec], "user", "user:2026-12-04", "w"), (rid, None))

    def test_collision_gets_another_id(self):
        taken = new_id("user", "user:2026-12-04", "w", set())
        other = {"id": taken, "kind": "user", "ref": "user:2026-12-04", "excerpt": "different"}
        rid, rec = make_record([other], "user", "user:2026-12-04", "w")
        self.assertNotEqual(rid, taken)
        self.assertTrue(re.fullmatch(r"[a-z2-7]{6}", rid), rid)
        self.assertEqual(rec["id"], rid)

    def test_sources_path_sits_beside_the_context_file(self):
        self.assertEqual(sources_path("p"), self.tmp / "context" / "p.sources.jsonl")

    def test_append_and_load_round_trip(self):
        self.assertEqual(load("p"), [])
        _, rec1 = make_record([], "user", "user:2026-12-04", "one still one — ✓", now=T0)
        _, rec2 = make_record([rec1], "user", "user:2026-12-04", "two\nlines", now=T0)
        append("p", [rec1, rec2])
        self.assertEqual(load("p"), [rec1, rec2])
        with open(sources_path("p"), "a") as f:
            f.write('garbage\n[1]\n{"no": "id"}\n')
        self.assertEqual(load("p"), [rec1, rec2])

    def test_append_after_a_truncated_line_keeps_the_new_record(self):
        _, rec = make_record([], "user", "user:2026-12-04", "w", now=T0)
        sources_path("p").parent.mkdir(parents=True)
        sources_path("p").write_text('{"id": "abc')
        append("p", [rec])
        self.assertEqual(load("p"), [rec])


class RecallTest(RepoBase):
    def stored(self, kind, ref, excerpt):
        rid, rec = make_record(load("p"), kind, ref, excerpt, now=T0)
        append("p", [rec])
        return rid

    def expect(self, rid, kind, ref, excerpt, live=None, **kw):
        lines = [f"src:{rid}  {kind}  {ref}", f"captured: {T0_TEXT}", excerpt] + ([live] if live else [])
        self.assertEqual(recall_text("p", rid, **kw), ("\n".join(lines), 0))

    def test_live_report(self):
        p = self.report("- two\n  more\n")
        got = capture(f"report:{p}:1")
        self.expect(self.stored(*got), *got, live="live: file present")

    def test_gone_report(self):
        p = self.report("- two\n")
        got = capture(f"report:{p}")
        rid = self.stored(*got)
        p.unlink()
        self.expect(rid, *got, live="live: file gone")

    def test_commit_live(self):
        got = capture("commit:" + self.short_sha, cwd=self.repo)
        rid = self.stored(*got)
        self.expect(rid, *got, live="live: commit present", cwd=self.repo)
        self.expect(rid, *got, live="live: commit not in this repo", cwd=self.tmp)

    def test_session_live_and_gone(self):
        t = self.two_line_transcript()
        got = capture("session:sid1:2")
        rid = self.stored(*got)
        self.expect(rid, *got, live="live: transcript present")
        t.unlink()
        self.expect(rid, *got, live="live: transcript gone")

    def test_user_has_no_live_line(self):
        got = capture("user:2026-12-04", words="keep it")
        self.expect(self.stored(*got), *got)
        self.assertIsNone(context_sources.live(load("p")[0]))

    def test_unknown_id_is_1(self):
        self.assertEqual(recall_text("p", "aaaaaa"), ("", 1))


if __name__ == "__main__":
    unittest.main()
