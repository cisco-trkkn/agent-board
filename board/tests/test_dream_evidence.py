import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import dream_evidence as DE  # noqa: E402

A = "- the board listens on 7700 (files: docs/ports.md) · 2026-11-02 · src:abc234"
B = "- the board listens on 7701 (files: docs/ports.md) · 2026-11-20 · src:def567"
OTHER = "- the port is set in docs (files: docs/ports.md) · 2026-11-25 · src:ghi234"
ELSEWHERE = "- logs are in state/ (files: docs/logs.md) · 2026-11-25 · src:jkl234"
PAIR = {"id": "k3v7ab"}


def entry(fact, files, day="2026-11-02", src=""):
    return f"- {fact} (files: {files}) · {day}{src}"


def record(rid, excerpt, added="2026-11-05T12:00:00Z", ref="report:/x/r.md:1"):
    return {"id": rid, "kind": ref.split(":")[0], "ref": ref, "excerpt": excerpt, "added_at": added}


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.t = Path(self.tmp.name).resolve()
        env = {k: str(self.t / k.lower()) for k in
               ("TC_CONTEXT_DIR", "TC_STATE", "TC_ENGINE_DIR", "TC_IDEAS_DIR", "TASK_OBSERVER_WORKSPACE", "HOME")}
        p = mock.patch.dict(os.environ, env)
        p.start()
        self.addCleanup(p.stop)
        self.home = str(self.t / "claude")
        self.repo = self.t / "repo"
        self.repo.mkdir()
        self.git("init", "-q", "-b", "main")

    def git(self, *args, env=None):
        return subprocess.run(["git", "-C", str(self.repo), "-c", "user.name=t", "-c", "user.email=t@t", *args],
                              check=True, capture_output=True, text=True, env=env).stdout

    def commit(self, name, content, author, committer=None, message=None):
        """Write `name` (None removes it) and commit it at those dates."""
        f = self.repo / name
        if content is None:
            self.git("rm", "-q", name)
        else:
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(content.encode() if isinstance(content, str) else content)
            self.git("add", name)
        env = dict(os.environ, GIT_AUTHOR_DATE=author, GIT_COMMITTER_DATE=committer or author)
        self.git("commit", "-qm", message or f"change {name}", env=env)
        return self.git("rev-parse", "HEAD").strip()

    def gather(self, a=A, b=B, lines=None, records=(), both_archived=False):
        return DE.gather(str(self.repo), PAIR, a, b, [a, b] if lines is None else lines, list(records),
                         both_archived, home=self.home)

    def pieces(self, kind, **kw):
        return [p for p in self.gather(**kw)["pieces"] if p["kind"] == kind]

    def piece(self, kind, **kw):
        [p] = self.pieces(kind, **kw)
        return p

    def line(self, word, **kw):
        [l] = [l for l in self.piece("file", **kw)["lines"] if word in l["text"]]
        return l

    def input_file(self, pack):
        DE.write_inputs(self.t / "run", [pack])
        return (self.t / "run" / "inputs" / "pairs" / "k3v7ab.md").read_text()


class MainRefTest(Base):
    def test_main_then_master_then_none(self):
        self.assertIsNone(DE.main_ref(str(self.repo)))        # no commit yet
        self.commit("x", "1\n", "2026-11-10T10:00:00")
        self.assertEqual(DE.main_ref(str(self.repo)), "main")
        self.git("branch", "-m", "master")
        self.assertEqual(DE.main_ref(str(self.repo)), "master")
        self.git("branch", "-m", "trunk")
        self.assertIsNone(DE.main_ref(str(self.repo)))
        self.assertIsNone(DE.main_ref(str(self.t / "nowhere")))


class FileTest(Base):
    def test_the_pack(self):
        self.commit("docs/ports.md", "intro\nport = 7701\n", "2026-12-20T10:00:00")
        pack = self.gather()
        self.assertEqual((pack["pair"], pack["a"], pack["b"]), ("k3v7ab", A, B))
        self.assertEqual(self.piece("file"), {"id": "e1", "kind": "file", "ref": "docs/ports.md", "lines": [
            {"n": 1, "day": "2026-12-20", "text": "intro"}, {"n": 2, "day": "2026-12-20", "text": "port = 7701"}]})
        self.assertEqual(pack["size"], len(self.input_file(pack).encode()))
        self.assertIn("A:\n| " + A + "\nB:\n| " + B + "\n", self.input_file(pack))
        self.assertIn("## e1 file docs/ports.md on main\n| L1 2026-12-20 | intro\n| L2 2026-12-20 | port = 7701\n",
                      self.input_file(pack))

    def test_a_rebased_line_keeps_its_author_day(self):       # mutation: use committer-time alone -> 2026-12-20
        self.commit("docs/ports.md", "port = 7701\n", "2026-11-10T10:00:00", "2026-12-20T10:00:00")
        self.assertEqual(self.line("7701")["day"], "2026-11-10")
        self.assertEqual(self.piece("commit")["day"], "2026-11-10")

    def test_a_reindented_line_keeps_its_day(self):           # mutation: drop -w -> 2026-12-20
        self.commit("docs/ports.md", "a\nport = 7701\n", "2026-11-10T10:00:00")
        self.commit("docs/ports.md", "a\n    port = 7701\n", "2026-12-20T10:00:00")
        self.assertEqual(self.line("7701")["day"], "2026-11-10")

    def test_a_reordered_short_line_keeps_its_day(self):      # mutation: -M without a score -> 2026-12-20
        self.commit("docs/ports.md", "port = 7700\nalpha beta gamma delta epsilon zeta\n", "2026-10-01T12:00:00")
        self.commit("docs/ports.md", "alpha beta gamma delta epsilon zeta\nport = 7700\n", "2026-12-20T12:00:00")
        self.assertEqual(self.line("7700")["day"], "2026-10-01")

    def test_a_line_moved_to_another_file_keeps_its_day(self):   # mutation: drop -C -> 2026-12-20
        line = "the board listens on port 7701 for every project on this machine\n"
        self.commit("docs/old.md", "intro\n" + line, "2026-10-01T12:00:00")
        (self.repo / "docs/old.md").write_text("intro\n")
        self.git("add", "docs/old.md")
        self.commit("docs/ports.md", "new page\n" + line, "2026-12-20T12:00:00")
        self.assertEqual(self.line("7701")["day"], "2026-10-01")

    def test_a_blame_that_times_out_gives_no_file_piece(self):
        self.commit("docs/ports.md", "port = 7701\n", "2026-12-20T12:00:00")
        real = subprocess.run

        def run(cmd, **kw):
            if "blame" in cmd:
                raise subprocess.TimeoutExpired(cmd, 30)
            return real(cmd, **kw)

        with mock.patch.object(DE.subprocess, "run", run):
            self.assertEqual(self.pieces("file"), [])

    def test_blame_reads_only_the_excerpt_lines(self):        # mutation: blame the whole file
        text = "".join(f"filler {i}\n" for i in range(40))
        text = text.replace("filler 5\n", "port = 7701\n").replace("filler 30\n", "port = 7701 again\n")
        self.commit("docs/ports.md", text, "2026-12-20T12:00:00")
        real, seen = subprocess.run, []

        def run(cmd, **kw):
            if "blame" in cmd:
                seen.append((cmd, kw["timeout"]))
            return real(cmd, **kw)

        with mock.patch.object(DE.subprocess, "run", run):
            lines = self.piece("file")["lines"]
        [(cmd, timeout)] = seen
        self.assertEqual([cmd[i + 1] for i, a in enumerate(cmd) if a == "-L"], ["4,8", "29,33"])
        self.assertEqual([l["n"] for l in lines], [4, 5, 6, 7, 8, 29, 30, 31, 32, 33])
        self.assertEqual({l["day"] for l in lines}, {"2026-12-20"})
        self.assertIn("-C1", cmd)
        self.assertEqual(timeout, 10)

    def test_a_tag_named_main_is_not_read(self):              # mutation: pass the short name to git
        self.commit("docs/ports.md", "port = 7700 tagged\n", "2026-11-10T12:00:00")
        self.git("tag", "main")
        self.commit("docs/ports.md", "port = 7701\n", "2026-12-20T12:00:00")
        self.assertEqual(DE.main_ref(str(self.repo)), "main")
        self.assertEqual([l["text"] for l in self.piece("file")["lines"]], ["port = 7701"])
        self.assertEqual(self.piece("commit", a=A.replace("11-02", "11-20"))["day"], "2026-12-20")

    def test_uncommitted_text_is_not_evidence(self):          # mutation: read the working tree -> fails
        self.commit("docs/ports.md", "port = 7701\n", "2026-11-10T10:00:00")
        (self.repo / "docs/ports.md").write_text("port = 7702 dirty\n")
        self.git("checkout", "-q", "-b", "side")
        self.commit("docs/ports.md", "port = 7703 on a branch\n", "2026-12-20T10:00:00")
        self.assertEqual([l["text"] for l in self.piece("file")["lines"]], ["port = 7701"])
        self.assertEqual(len(self.pieces("commit")), 1)

    def test_no_main_and_no_master_gives_only_records(self):
        self.commit("docs/ports.md", "port = 7701\n", "2026-12-20T10:00:00")
        self.git("branch", "-m", "trunk")
        pack = self.gather(records=[record("abc234", "said so")])
        self.assertEqual([p["kind"] for p in pack["pieces"]], ["own"])

    def test_the_excerpt_keeps_the_matching_lines_in_file_order(self):
        body = [f"filler row {i} " + "x" * 80 for i in range(200)]
        body[10] = "the board listens here"
        body[150] = "port = 7701"
        self.commit("docs/ports.md", "\n".join(body) + "\n", "2026-12-20T10:00:00")
        got = [l["n"] for l in self.piece("file")["lines"]]
        self.assertEqual(got, [9, 10, 11, 12, 13, 149, 150, 151, 152, 153])

    def test_one_file_gives_at_most_3000_bytes(self):
        self.commit("docs/ports.md", "".join(f"port 7701 row {i} " + "y" * 60 + "\n" for i in range(200)),
                    "2026-12-20T10:00:00")
        got = sum(len(l["text"].encode()) + 1 for l in self.piece("file")["lines"])
        self.assertTrue(2500 < got <= 3000, got)

    def test_at_most_six_files(self):
        names = [f"d/{i}.md" for i in range(8)]
        for n in names:
            self.commit(n, "port = 7701\n", "2026-12-20T10:00:00")
        a = entry("the board listens on 7701", ", ".join(names))
        self.assertEqual([p["ref"] for p in self.pieces("file", a=a, b=a)], names[:6])

    def test_paths_that_give_no_text(self):
        self.commit("docs/ports.md", "port = 7701\n", "2026-11-10T10:00:00")
        self.commit("bin.dat", b"port = 7701\x00\x01", "2026-11-10T10:00:00")
        self.commit("big.txt", "port = 7701\n" * 40000, "2026-11-10T10:00:00")
        (self.t / "outside.md").write_text("port = 7701\n")
        for files in ("none", str(self.repo / "docs/ports.md"), "~/notes.md", "../outside.md", "docs/../../outside.md",
                      "docs", "docs/", ".", "bin.dat", "big.txt", "-n", ":(top)docs/ports.md"):
            a = entry("the board listens on 7701", files)
            pack = self.gather(a=a, b=a)
            self.assertEqual([p for p in pack["pieces"] if p["kind"] in ("file", "gone")], [], files)
        for files in ("none", "../outside.md", "~/notes.md", "."):      # no path left: never the whole history
            a = entry("the board listens on 7701", files)
            self.assertEqual(self.gather(a=a, b=a)["pieces"], [], files)


class GoneAndCommitTest(Base):
    def test_a_removed_file_gives_a_gone_piece(self):
        self.commit("docs/ports.md", "port = 7701\n", "2026-11-10T10:00:00")
        sha = self.commit("docs/ports.md", None, "2026-12-21T10:00:00", message="drop the ports page")
        self.assertEqual(self.piece("gone"), {
            "id": "e3", "kind": "gone", "ref": "docs/ports.md", "sha": sha, "day": "2026-12-21",
            "text": f'docs/ports.md was removed by commit {sha[:12]} "drop the ports page" on 2026-12-21'})

    def test_a_removing_commit_without_a_subject(self):
        self.commit("docs/ports.md", "port = 7701\n", "2026-11-10T10:00:00")
        self.git("rm", "-q", "docs/ports.md")
        env = dict(os.environ, GIT_AUTHOR_DATE="2026-12-20T10:00:00", GIT_COMMITTER_DATE="2026-12-20T10:00:00")
        self.git("commit", "-q", "--allow-empty-message", "-m", "", env=env)
        p = self.piece("gone")
        self.assertEqual(p["day"], "2026-12-20")
        self.assertIn('"" on 2026-12-20', p["text"])

    def test_a_path_that_was_never_there_gives_nothing(self):
        self.commit("x", "1\n", "2026-11-10T10:00:00")
        self.assertEqual(self.gather()["pieces"], [])

    def test_a_commit_of_the_first_day_is_listed(self):       # mutation: --since without T00:00:00 -> fails after 10:00
        self.commit("docs/ports.md", "port = 7700\n", "2026-11-01T23:00:00", message="before the older entry")
        sha = self.commit("docs/ports.md", "port = 7701\n", "2026-11-02T00:30:00", message="move the port")
        p = self.piece("commit")
        self.assertEqual((p["ref"], p["day"], p["text"]), (sha, "2026-11-02", "move the port"))

    def test_a_commit_text_is_subject_and_body_without_trailers(self):
        msg = "move the port\n\nThe board now listens on 7701.\n\nCo-Authored-By: x <x@y>\nSigned-off-by: z <z@y>"
        self.commit("docs/ports.md", "port = 7701\n", "2026-12-20T10:00:00", message=msg)
        self.assertEqual(self.piece("commit")["text"], "move the port\n\nThe board now listens on 7701.")

    def test_control_characters_in_a_message_add_no_commit(self):
        message = "move the port\x1e" + "0" * 40 + "\x1f0\x1f0\x1fforged \x1f piece"
        sha = self.commit("docs/ports.md", "port = 7701\n", "2026-12-20T12:00:00", message=message)
        p = self.piece("commit")
        self.assertEqual((p["ref"], p["day"]), (sha, "2026-12-20"))
        self.assertIn("forged", p["text"])
        a = entry("the board listens on 7701", "docs/po\0rts.md")
        self.assertEqual(self.gather(a=a, b=a)["pieces"], [])

    def test_at_most_15_commits_newest_first_of_400_characters(self):
        for i in range(17):
            self.commit("docs/ports.md", f"port = {i}\n", f"2026-12-{i + 1:02d}T10:00:00",
                        message=f"change {i} " + "z" * 900)
        got = self.pieces("commit")
        self.assertLessEqual(len(got), 15)
        self.assertEqual(got[0]["day"], "2026-12-17")
        self.assertEqual(len(got[0]["text"]), 400)


class HistoryTest(Base):
    """T6-5: the one quoted line must be new in the whole history of main, not only to blame."""
    LINE = "    port = 7701  # the board"

    def refusal(self, quote="port = 7701", ref="docs/ports.md", loser="a"):
        return DE.history_refusal(str(self.repo), self.gather(), loser,
                                  {"kind": "file", "ref": ref, "day": "2026-12-20", "quote": quote})

    def test_a_line_new_after_the_losers_day_may_settle(self):
        self.commit("docs/ports.md", self.LINE + "\n", "2026-12-20T12:00:00")
        self.assertIsNone(self.refusal())

    def test_only_the_whole_line_is_searched_not_the_quote(self):    # mutation: -S the quote
        self.commit("docs/other.md", "port = 7701\n", "2026-10-01T12:00:00")
        self.commit("docs/ports.md", self.LINE + "\n", "2026-12-20T12:00:00")
        self.assertIsNone(self.refusal())

    def test_a_copy_of_an_old_line_from_an_untouched_file_is_refused(self):   # mutation: limit -S to the file
        self.commit("docs/other.md", self.LINE.strip() + "\n", "2026-10-01T12:00:00")
        self.commit("docs/ports.md", self.LINE + "\n", "2026-12-20T12:00:00")
        self.assertIn("2026-10-01", self.refusal())

    def test_text_deleted_and_added_again_is_refused(self):
        self.commit("docs/ports.md", self.LINE + "\n", "2026-10-01T12:00:00")
        self.commit("docs/ports.md", "gone\n", "2026-10-02T12:00:00")
        self.commit("docs/ports.md", self.LINE + "\n", "2026-12-20T12:00:00")
        self.assertIsNotNone(self.refusal())

    def test_the_losers_own_day_is_not_after_it(self):    # mutation: >= for >
        self.commit("docs/ports.md", self.LINE + "\n", "2026-11-02T12:00:00")
        self.assertIsNotNone(self.refusal(loser="a"))

    def test_the_older_of_author_and_committer_day_counts(self):
        self.commit("docs/ports.md", self.LINE + "\n", "2026-10-01T12:00:00", "2026-12-20T12:00:00")
        self.assertIsNotNone(self.refusal())

    def test_a_line_the_history_does_not_hold_is_refused(self):   # a redacted line finds nothing
        self.commit("docs/ports.md", "token = ghp_" + "a1B2" * 9 + " port = 7701\n", "2026-12-20T12:00:00")
        self.assertIsNotNone(self.refusal())

    def test_a_quote_the_file_piece_does_not_hold_is_refused(self):
        self.commit("docs/ports.md", self.LINE + "\n", "2026-12-20T12:00:00")
        self.assertIsNotNone(self.refusal(quote="port = 9999"))
        self.assertIsNotNone(self.refusal(ref="docs/nothing.md"))

    def test_a_search_that_times_out_is_refused(self):
        self.commit("docs/ports.md", self.LINE + "\n", "2026-12-20T12:00:00")
        pack = self.gather()
        with mock.patch.object(DE.subprocess, "run", side_effect=subprocess.TimeoutExpired("git", 10)):
            self.assertIsNotNone(DE.history_refusal(str(self.repo), pack, "a",
                                                    {"kind": "file", "ref": "docs/ports.md", "quote": "port = 7701"}))

    def test_the_time_limit_counts_for_all_lines_together(self):   # mutation: HISTORY_SECONDS per search
        self.commit("docs/ports.md", "".join(f"port = 7701 line {i}\n" for i in range(4)), "2026-12-20T12:00:00")
        pack, real, clock, limits = self.gather(), subprocess.run, [1000.0], []

        def run(cmd, **kw):
            limits.append(kw["timeout"])
            clock[0] += 4
            return real(cmd, **kw)

        with mock.patch.object(DE.subprocess, "run", run), \
                mock.patch.object(DE.time, "monotonic", lambda: clock[0]):
            why = DE.history_refusal(str(self.repo), pack, "a",
                                     {"kind": "file", "ref": "docs/ports.md", "quote": "port = 7701"})
        self.assertEqual(why, "the history of the quoted line cannot be read")
        self.assertEqual(limits, [10, 6, 2])

    def test_other_evidence_is_not_searched(self):
        with mock.patch.object(DE.subprocess, "run", side_effect=AssertionError("git ran")):
            self.assertIsNone(DE.history_refusal(str(self.repo), {}, "a", {"kind": "commit", "ref": "abc"}))


# the head comment of claude/plugin/scripts/agent-name-guard.sh before and after d6158db7 (2026-12-15), as it stood on
# main; the losing entry of pair 4h5x7y dates from 2026-11-30
GUARD = "claude/plugin/scripts/agent-name-guard.sh"
GUARD_HEAD = """#!/usr/bin/env bash
# PreToolUse(Agent): in a dev lead, deny an Agent call that has no name, or a fork, so every agent the lead starts opens
# in its own \u2726 window where the user can watch it. The lead marker AGENT_BOARD_LEAD=1 is exported only by
"""
GUARD_TAIL = """# accepted and changes nothing. Fail-open on any parse or runtime error.
[[ "$AGENT_NAME_GUARD" == 0 || "$AGENT_BOARD_LEAD" != 1 ]] && { cat >/dev/null; exit 0; }
input=$(cat) || exit 0
"""
GUARD_OLD = GUARD_HEAD + """\
# bin/claude-orchestrator into the lead's own process (never the tmux session environment), so teammates, tmux-ctl agent
# workers and the overseer are never checked. Kill switch: AGENT_NAME_GUARD=0. --scoped (the plugin registration) is
""" + GUARD_TAIL
GUARD_NEW = GUARD_HEAD + """\
# bin/claude-orchestrator into the lead's own process (never the tmux session environment), so teammates and tmux-ctl agent
# workers are never checked. Kill switch: AGENT_NAME_GUARD=0. --scoped (the plugin registration) is
""" + GUARD_TAIL
GUARD_A = entry("a teammate cannot web-fetch: agent-name-guard blocks an unnamed web-fetch agent", GUARD, "2026-11-30")
GUARD_B = entry("teammates and workers are never checked by agent-name-guard", GUARD, "2026-12-20")


class RefusalBase(Base):
    def refused(self, quote, name="docs/ports.md", a=A, b=B, loser="a"):
        pack = self.gather(a=a, b=b)
        return DE.history_refusal(str(self.repo), pack, loser, {"kind": "file", "ref": name, "quote": quote})

    def refused_guard(self, quote):
        self.commit(GUARD, GUARD_OLD, "2026-11-09T12:00:00")
        self.commit(GUARD, GUARD_NEW, "2026-12-15T12:00:00")
        return self.refused(quote, GUARD, GUARD_A, GUARD_B)


class NothingNewTest(RefusalBase):
    """A line that only rewords or reflows what the file said on the losing entry's day is not new proof."""
    OLD_DAY, NEW_DAY = "2026-11-02T12:00:00", "2026-12-20T12:00:00"

    def change(self, old, new, name="docs/ports.md"):
        self.commit(name, old, self.OLD_DAY)
        self.commit(name, new, self.NEW_DAY)

    def test_the_reworded_comment_of_4h5x7y_is_refused(self):   # mutation: _nothing_new returns None
        for quote in ("so teammates and tmux-ctl agent", "workers are never checked."):
            with self.subTest(quote=quote), mock.patch.object(DE, "_only_comment", lambda *a: None):
                self.assertIn("only rewords", self.refused_guard(quote))
                self.git("update-ref", "-d", "HEAD")

    def test_a_reflowed_line_is_refused(self):   # mutation: compare line by line -> settles
        self.change("The board listens on\nport 7701 for every\nproject.\n",
                    "The board listens on port 7701\nfor every project.\n")
        self.assertIn("only rewords", self.refused("The board listens on port 7701"))

    def test_case_and_punctuation_do_not_count(self):   # mutation: drop .lower() -> settles
        self.change("the board, on port 7701.\n", "The Board: on port (7701)!\n")
        self.assertIn("only rewords", self.refused("The Board: on port"))

    def test_a_changed_number_name_or_path_settles(self):   # mutation: drop the digits, "-" or "/" from _PLAIN_WORD
        for old, new in (("the board listens on port 7700 here", "the board listens on port 7701 here"),
                         ("the offset of the board is 5 rows", "the offset of the board is -5 rows"),
                         ("the board runs on host alpha1 now", "the board runs on host alpha2 now"),
                         ("the board copies docs/a.md over lib/b.md", "the board copies docs/b.md over lib/a.md")):
            with self.subTest(new=new):
                self.change(old + "\n", new + "\n")
                self.assertIsNone(self.refused(new))
                self.git("update-ref", "-d", "HEAD")

    def test_words_far_apart_in_the_old_file_are_no_passage(self):   # mutation: search the whole file for each word
        self.change("the board starts\n" + "filler text here\n" * 9 + "port 7701\n", "the board port 7701\n")
        self.assertIsNone(self.refused("the board port 7701"))

    def test_the_file_as_it_stood_at_the_end_of_the_entrys_day(self):   # mutation: --until without the time, or the day before
        self.commit("docs/ports.md", "gone\n", "2026-11-01T12:00:00")
        self.commit("docs/ports.md", "the port is 7701 for all\n", "2026-11-02T23:30:00")
        self.commit("docs/ports.md", "for all, the port is 7701\n", self.NEW_DAY)
        self.assertIn("only rewords", self.refused("for all, the port is 7701"))

    def test_a_side_branch_merged_later_does_not_count(self):   # mutation: drop --first-parent -> refused
        self.commit("docs/ports.md", "intro\n", "2026-11-01T12:00:00")
        self.git("checkout", "-qb", "side")
        self.commit("docs/ports.md", "intro\nthe port is 7701 for all\n", "2026-11-02T12:00:00")
        self.git("checkout", "-q", "main")
        self.commit("docs/x.md", "x\n", "2026-11-02T11:00:00")
        env = dict(os.environ, GIT_AUTHOR_DATE=self.NEW_DAY, GIT_COMMITTER_DATE=self.NEW_DAY)
        self.git("merge", "-q", "--no-ff", "-m", "merge", "side", env=env)
        self.commit("docs/ports.md", "intro\nfor all, the port is 7701\n", self.NEW_DAY)
        self.assertIsNone(self.refused("for all, the port is 7701"))

    def test_a_file_that_did_not_exist_yet_refuses_nothing(self):   # mutation: a missing file counts as unread
        self.commit("docs/other.md", "x\n", "2026-11-01T12:00:00")
        self.commit("docs/ports.md", "port = 7701\n", self.NEW_DAY)
        self.assertIsNone(self.refused("port = 7701"))

    def test_an_old_file_that_cannot_be_read_refuses(self):   # mutation: return None when git fails
        self.change("port = 7700\n", "port = 7701\n")
        real = DE._git
        for verb in ("rev-list", "ls-tree", "cat-file"):
            pack = self.gather()
            with self.subTest(verb=verb), mock.patch.object(
                    DE, "_git", lambda root, *a, **kw: None if a[0] == verb else real(root, *a, **kw)):
                why = DE.history_refusal(str(self.repo), pack, "a",
                                         {"kind": "file", "ref": "docs/ports.md", "quote": "port = 7701"})
                self.assertIn("as it stood on 2026-11-02 cannot be read", why or "")

    def test_the_time_limit_covers_the_old_file(self):   # mutation: a limit of its own for _nothing_new
        self.change("port = 7700\n", "port = 7701\n")
        pack, real, clock, limits = self.gather(), subprocess.run, [1000.0], []

        def run(cmd, **kw):
            limits.append(kw["timeout"])
            clock[0] += 4
            return real(cmd, **kw)

        with mock.patch.object(DE.subprocess, "run", run), mock.patch.object(DE.time, "monotonic", lambda: clock[0]):
            why = DE.history_refusal(str(self.repo), pack, "a",
                                     {"kind": "file", "ref": "docs/ports.md", "quote": "port = 7701"})
        self.assertIn("cannot be read", why)
        self.assertEqual(limits, [10, 6, 2])


class OnlyCommentTest(RefusalBase):
    """In a code file a comment cannot settle a pair."""
    NAME = "tools/ports.py"
    A, B = entry("the board listens on 7700", NAME), entry("the board listens on 7701", NAME, "2026-11-20")

    def asked(self, text, quote, name=None):
        name = name or self.NAME
        self.commit(name, text, "2026-12-20T12:00:00")
        return self.refused(quote, name, self.A.replace(self.NAME, name), self.B.replace(self.NAME, name))

    def test_the_reworded_comment_of_4h5x7y_is_refused(self):   # mutation: _only_comment returns None
        for quote in ("so teammates and tmux-ctl agent", "workers are never checked."):
            with self.subTest(quote=quote), mock.patch.object(DE, "_nothing_new", lambda *a: None):
                self.assertIn("only a comment", self.refused_guard(quote))
                self.git("update-ref", "-d", "HEAD")

    def test_code_with_a_comment_after_it_settles(self):   # mutation: refuse a line that holds a comment
        self.assertIsNone(self.asked("PORT = 7701  # the board listens here\n", "PORT = 7701"))

    def test_the_comment_after_code_is_refused(self):   # mutation: look at the start of the line only
        self.assertIn("only a comment", self.asked("PORT = 7701  # the board listens on 7701\n", "the board listens on 7701"))

    def test_a_quote_over_code_and_comment_settles(self):   # mutation: refuse when any character is in a comment
        self.assertIsNone(self.asked("PORT = 7701  # the board\n", "7701 # the board"))

    def test_a_heading_in_markdown_is_no_comment(self):   # mutation: a default style for unknown endings
        self.assertIsNone(self.asked("# The board listens on 7701\n", "The board listens on 7701", "docs/ports.md"))

    def test_a_script_without_an_ending_is_code(self):   # mutation: style_of ignores the #! line
        self.assertIn("only a comment", self.asked("#!/usr/bin/env zsh\n# the board listens on 7701\n",
                                                   "the board listens on 7701", "bin/ports"))

    def test_a_file_that_cannot_be_read_refuses(self):   # mutation: return None when git fails
        self.commit(self.NAME, "PORT = 7701\n", "2026-12-20T12:00:00")
        pack, real = self.gather(a=self.A, b=self.B), DE._git
        with mock.patch.object(DE, "_git", lambda root, *a, **kw: None if a[0] == "cat-file" else real(root, *a, **kw)):
            why = DE.history_refusal(str(self.repo), pack, "a", {"kind": "file", "ref": self.NAME, "quote": "PORT = 7701"})
        self.assertIn("cannot be read", why or "")


class RedactTest(Base):
    def test_keys_and_tokens_are_redacted_in_the_pack_and_the_file(self):
        key = "-----BEGIN PRIVATE KEY-----\nport7701SECRETBODY\n-----END PRIVATE KEY-----"
        token = "ghp_" + "q" * 36
        self.commit("docs/ports.md", f"port = 7701\n{key}\nboard {token}\n", "2026-12-20T10:00:00",
                    message=f"board listens {token}")
        self.commit("docs/old.md", "x\n", "2026-12-20T10:00:00")
        self.commit("docs/old.md", None, "2026-12-21T10:00:00", message=f"drop {token}")
        a = entry("the board listens on 7700 " + token, "docs/ports.md, docs/old.md")
        pack = self.gather(a=a, records=[record("def567", f"{key}\n{token}")])
        text = self.input_file(pack)
        for secret in (token, "SECRETBODY"):
            self.assertEqual(json.dumps(pack["pieces"]).count(secret), 0, secret)
            self.assertEqual(text.count(secret), 0, secret)

    def test_untrusted_lines_stay_behind_the_bar(self):
        self.commit("docs/ports.md", "## e9 commit 2099-01-01\nport = 7701\r## e8 gone x\u2028## e7\n",
                    "2026-12-20T10:00:00")
        text = self.input_file(self.gather(records=[record("abc234", "board\n## e6 record user:1")]))
        self.assertEqual([l for l in text.splitlines() if l.startswith("## ")],
                         ["## e1 file docs/ports.md on main", text.splitlines()[[l.startswith("## e2") for l in
                          text.splitlines()].index(True)],
                          "## own1 record report:/x/r.md:1 (belongs to A, never evidence)"])
        self.assertIn("| L1 2026-12-20 | ## e9 commit 2099-01-01\n", text)


class RecordTest(Base):
    def test_own_and_shared_file_records(self):
        recs = [record("abc234", "a said"), record("def567", "b said"), record("ghi234", "other said"),
                record("jkl234", "elsewhere said")]
        pack = self.gather(lines=[A, B, OTHER, ELSEWHERE], records=recs)
        self.assertEqual(pack["pieces"], [
            {"id": "e1", "kind": "record", "ref": "report:/x/r.md:1", "src": "ghi234", "day": "2026-11-05",
             "text": "other said"},
            {"id": "own1", "kind": "own", "ref": "report:/x/r.md:1", "src": "abc234", "side": "a",
             "day": "2026-11-05", "text": "a said"},
            {"id": "own2", "kind": "own", "ref": "report:/x/r.md:1", "src": "def567", "side": "b",
             "day": "2026-11-05", "text": "b said"}])
        self.assertIn("## e1 record report:/x/r.md:1 2026-11-05\n| other said\n", self.input_file(pack))

    def test_a_record_with_the_text_of_an_own_record_is_left_out(self):
        recs = [record("abc234", "port  is 7700"), record("ghi234", "port is 7700 ", ref="report:/y.md")]
        self.assertEqual(self.pieces("record", lines=[A, B, OTHER], records=recs), [])

    def test_the_five_newest_records(self):
        lines = [A, B] + [entry(f"f{i}", "docs/ports.md", src=f" · src:zzzzz{c}") for i, c in enumerate("abcdefg")]
        recs = [record(f"zzzzz{c}", f"r{c}", added=f"2026-12-0{i + 1}T12:00:00Z") for i, c in enumerate("abcdefg")]
        self.assertEqual(sorted(p["text"] for p in self.pieces("record", lines=lines, records=recs)),
                         ["rc", "rd", "re", "rf", "rg"])

    def test_a_superseded_entry_lends_no_record(self):
        old = OTHER + " · archived 2026-12-01 · superseded by def567"
        self.assertEqual(self.pieces("record", lines=[A, B, old], records=[record("ghi234", "disproven")]), [])

    def test_a_report_dates_from_the_date_in_its_name(self):
        for name, day in (("2026-10-03-audit.md", "2026-10-03"), ("audit-2027-01-01.md", "2026-12-20"),
                          ("v-2026-13-45.md", "2026-12-20"), ("2026-11-02_to_2026-10-09.md", "2026-10-09")):
            rec = record("abc234", "x", added="2026-12-20T12:00:00Z", ref=f"report:/x/{name}:3")
            self.assertEqual(DE.record_day(rec, str(self.repo), self.home), day, name)

    def test_a_report_dates_from_a_date_anywhere_in_its_path(self):
        for path, day in (("/x/ledgers/2026-10-05-run/progress.md", "2026-10-05"),
                          ("/x/2026-09-01-run/audit-2026-10-03.md", "2026-09-01")):
            rec = record("abc234", "x", added="2026-12-20T12:00:00Z", ref=f"report:{path}:3")
            self.assertEqual(DE.record_day(rec, str(self.repo), self.home), day, path)

    def test_record_day(self):
        sha = self.commit("x", "1\n", "2026-11-03T12:00:00", "2026-12-01T12:00:00")
        proj = Path(self.home) / "projects" / "p"
        proj.mkdir(parents=True)
        (proj / "s1.jsonl").write_text(json.dumps({"timestamp": "2026-11-04T12:00:00.000Z"}) + "\n{}\n")
        added = "2026-12-20T12:00:00Z"
        for ref, day in (("user:2026-11-05", "2026-11-05"), ("user:2026-12-25", "2026-12-20"),
                         (f"commit:{sha}", "2026-11-03"), ("commit:" + "0" * 40, None),
                         ("session:s1:1", "2026-11-04"), ("session:s1:2", None), ("session:s1:9", None),
                         ("session:gone:1", None), ("report:/nowhere.md:3", "2026-12-20"), ("junk", None)):
            rec = {"id": "abc234", "ref": ref, "excerpt": "x", "added_at": added}
            self.assertEqual(DE.record_day(rec, str(self.repo), self.home), day, ref)

    def test_a_record_without_a_day_is_left_out(self):
        recs = [record("abc234", "one", ref="commit:" + "0" * 40), record("def567", "two", ref="session:gone:1")]
        self.assertEqual(self.gather(records=recs)["pieces"], [])


class CapTest(Base):
    def big(self):
        names = [f"d/{i}.md" for i in range(6)]
        for i, n in enumerate(names):
            self.commit(n, "".join(f"board listens {i} {j} " + "y" * 60 + "\n" for j in range(60)),
                        f"2026-12-{i + 1:02d}T10:00:00", message=f"c{i} " + "z" * 300)
        a = entry("the board listens on 7700", ", ".join(names), src=" · src:abc234")
        lines = [a] + [entry(f"f{i}", names[0], src=f" · src:zzzzz{c}") for i, c in enumerate("abcd")]
        recs = [record(f"zzzzz{c}", c * 500) for c in "abcd"] + [record("abc234", "own " + "o" * 500)]
        return self.gather(a=a, b=a, lines=lines, records=recs)

    def test_a_pack_is_at_most_8000_bytes(self):
        pack = self.big()
        self.assertEqual(pack["size"], len(self.input_file(pack).encode()))
        self.assertLessEqual(pack["size"], 8000)
        self.assertGreater(pack["size"], 6000)
        kinds = {p["kind"] for p in pack["pieces"]}
        self.assertEqual(kinds, {"file"})        # records, then commits, went before any line
        self.assertEqual([p["id"] for p in pack["pieces"]], [f"e{i + 1}" for i in range(len(pack["pieces"]))])

    def test_choose(self):
        packs = [{"pair": str(i), "size": s} for i, s in enumerate((50000, 100, 100))]
        ids = lambda got: [p["pair"] for p in got]
        self.assertEqual(ids(DE.choose(packs, 8)), ["0"])              # always the first
        self.assertEqual(DE.choose(packs, 0), [])
        packs = [{"pair": str(i), "size": 8000} for i in range(9)]
        self.assertEqual(ids(DE.choose(packs, 8)), ["0", "1", "2", "3", "4"])
        self.assertEqual(ids(DE.choose(packs, 2)), ["0", "1"])
        self.assertEqual(DE.choose([], 8), [])


class GatherAllTest(Base):
    def run_all(self, spent):
        """gather_all over two pairs, on a clock that moves `spent` seconds at each blame: (pair ids, blame limits)."""
        self.commit("docs/ports.md", "port = 7701\n", "2026-12-20T12:00:00")
        real, clock, limits = subprocess.run, [1000.0], []

        def run(cmd, **kw):
            if "blame" in cmd:
                limits.append(kw["timeout"])
                clock[0] += spent
            return real(cmd, **kw)

        todo = [({"id": i}, A, B, False) for i in ("k3v7ab", "m4w8cd")]
        with mock.patch.object(DE.subprocess, "run", run), mock.patch.object(DE.time, "monotonic", lambda: clock[0]):
            packs = DE.gather_all(str(self.repo), todo, [A, B], [], home=self.home)
        return [p["pair"] for p in packs], limits

    def test_every_pair_within_the_time(self):
        self.assertEqual(self.run_all(1), (["k3v7ab", "m4w8cd"], [10, 10]))

    def test_the_last_blame_gets_the_time_that_is_left(self):
        self.assertEqual(self.run_all(115), (["k3v7ab"], [10, 5]))   # the second pair ran out: no half pack

    def test_no_pair_starts_after_120_seconds(self):
        self.assertEqual(self.run_all(121), ([], [10]))

    def said(self, spent):
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            self.run_all(spent)
        return err.getvalue()

    def test_nothing_is_said_when_every_pair_is_gathered(self):
        self.assertEqual(self.said(1), "")

    def test_a_pair_the_time_ran_out_in_is_said(self):   # mutation: a silent break
        self.assertEqual(self.said(115), "dream: no evidence for 1 pair(s): gathering passed 120 s\n")

    def test_pairs_never_started_are_counted(self):
        self.assertEqual(self.said(121), "dream: no evidence for 2 pair(s): gathering passed 120 s\n")


class GatherAllIsolationTest(Base):
    def test_a_pair_that_raises_leaves_the_others(self):   # mutation: no try -> gather_all raises
        self.commit("docs/ports.md", "port = 7701\n", "2026-12-20T12:00:00")
        bad, good = {"id": "bad222"}, {"id": "good22"}
        todo = [(bad, "- no date at all (files: docs/ports.md)", B, False), (good, A, B, False)]
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            out = DE.gather_all(str(self.repo), todo, [A, B], [], home=self.home)
        self.assertEqual([p["pair"] for p in out], ["good22"])
        self.assertIn("bad222", err.getvalue())

    def test_the_caller_gets_the_pairs_that_raised(self):   # mutation: append nothing
        self.commit("docs/ports.md", "port = 7701\n", "2026-12-20T12:00:00")
        todo = [({"id": "bad222"}, "- no date at all (files: docs/ports.md)", B, False), ({"id": "good22"}, A, B, False)]
        failed, err = [], io.StringIO()
        with contextlib.redirect_stderr(err):
            out = DE.gather_all(str(self.repo), todo, [A, B], [], home=self.home, failed=failed)
        self.assertEqual(([p["pair"] for p in out], failed),
                         (["good22"], [("bad222", "AttributeError: 'NoneType' object has no attribute 'group'")]))
        self.assertIn("bad222", err.getvalue())


class ShownSignatureTest(Base):
    """Minor 5: with git's log.showSignature on, a signed commit's log output carries the verification in front."""
    def test_evidence_is_read_from_signed_commits(self):   # mutation: drop --no-show-signature from a log call
        key = self.t / "key"
        subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(key)], check=True, capture_output=True)
        for k, v in (("gpg.format", "ssh"), ("user.signingkey", str(key)), ("commit.gpgsign", "true"),
                     ("log.showSignature", "true")):
            self.git("config", k, v)
        sha = self.commit("docs/ports.md", "port = 7701\n", "2026-12-20T10:00:00", message="move the port")
        self.assertIn("signature", self.git("log", "-1", "--format=%H"), "the setup shows no signature")
        self.assertEqual((self.piece("commit")["ref"], self.piece("commit")["day"]), (sha, "2026-12-20"))
        self.assertEqual(DE.record_day(record("ghi234", "x", "2026-12-25T10:00:00Z", f"commit:{sha}"), str(self.repo),
                                       home=self.home),
                         "2026-12-20")
        self.commit("docs/ports.md", None, "2026-12-21T10:00:00")
        self.assertEqual(self.piece("gone")["day"], "2026-12-21")


class SignatureTest(Base):
    def test_the_same_until_a_cited_file_gets_a_commit(self):
        self.commit("docs/ports.md", "port = 7701\n", "2026-11-10T10:00:00")
        first = self.gather()["sig"]
        self.commit("unrelated.md", "x\n", "2026-12-20T10:00:00")
        self.assertEqual(self.gather()["sig"], first)
        self.commit("docs/ports.md", "port = 7701\nmore\n", "2026-12-21T10:00:00")
        self.assertNotEqual(self.gather()["sig"], first)

    def test_records_of_others_do_not_count_for_two_archived_entries(self):
        kw = {"lines": [A, B, OTHER]}
        one, two = [record("ghi234", "one")], [record("ghi234", "two")]
        self.assertNotEqual(self.gather(records=one, **kw)["sig"], self.gather(records=two, **kw)["sig"])
        self.assertEqual(self.gather(records=one, both_archived=True, **kw)["sig"],
                         self.gather(records=two, both_archived=True, **kw)["sig"])

    def test_the_entries_count(self):
        self.assertNotEqual(self.gather()["sig"], self.gather(a=A.replace("7700", "7702"))["sig"])
        self.assertEqual(self.gather()["sig"], self.gather(a=A + " · archived 2026-12-01")["sig"])


if __name__ == "__main__":
    unittest.main()
