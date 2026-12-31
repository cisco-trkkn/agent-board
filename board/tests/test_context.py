import contextlib
import fcntl
import io
import os
import re
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import context  # noqa: E402
import context_sources  # noqa: E402
import dream_check  # noqa: E402
import ideas  # noqa: E402

SKELETON = ("# p: shared agent context\nLast curated: 2026-10-28\n\n"
            "## Map\n\n## How to run\n\n## Gotchas\n\n## Decisions\n")
T0 = time.mktime((2026, 10, 28, 12, 0, 0, 0, 0, -1))   # 2026-10-28 local


class ContextPathTest(unittest.TestCase):
    """Path resolution: TC_CONTEXT_DIR, else ~/.local/state/agent-board/context; the key rules match ideas.py."""
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_env = os.environ.pop("TC_CONTEXT_DIR", None)
        self.old_home = os.environ.get("HOME")
        os.environ["HOME"] = self.tmp.name

    def tearDown(self):
        os.environ["HOME"] = self.old_home
        if self.old_env is not None:
            os.environ["TC_CONTEXT_DIR"] = self.old_env
        else:
            os.environ.pop("TC_CONTEXT_DIR", None)
        self.tmp.cleanup()

    def test_default_dir_under_home(self):
        self.assertEqual(context.context_path("p"),
                         Path(self.tmp.name) / ".local" / "state" / "agent-board" / "context" / "p.md")

    def test_tc_context_dir_wins(self):
        os.environ["TC_CONTEXT_DIR"] = os.path.join(self.tmp.name, "elsewhere")
        self.assertEqual(context.context_path("p"), Path(self.tmp.name) / "elsewhere" / "p.md")

    def test_project_key_rules_match_ideas(self):
        for good in ("agent-board", "foo_bar", "a.b", "x-1"):
            self.assertEqual(context.context_path(good).name, ideas.ideas_path(good).name)
        for bad in ("a/b", "..", ".", "", ".hidden"):
            with self.assertRaises(ValueError):
                ideas.ideas_path(bad)
            with self.assertRaises(ValueError):
                context.context_path(bad)


class ContextAddTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        os.environ["TC_CONTEXT_DIR"] = self.tmp.name
        self.p = Path(self.tmp.name) / "p.md"

    def tearDown(self):
        self.tmp.cleanup()
        os.environ.pop("TC_CONTEXT_DIR", None)

    def read(self):
        return self.p.read_text()

    def test_add_creates_the_four_section_file(self):
        line = context.add("p", "Map", "board code is in board/ (files: board/server.py)", now=T0)
        self.assertEqual(line, "- board code is in board/ (files: board/server.py) · 2026-10-28")
        self.assertEqual(self.read(), SKELETON.replace("## Map\n", "## Map\n" + line + "\n"))

    def test_add_places_entries_under_the_right_heading_in_order(self):
        context.add("p", "Gotchas", "g1", now=T0)
        context.add("p", "Map", "m1", now=T0)
        context.add("p", "Gotchas", "g2", now=T0)
        context.add("p", "Decisions", "d1", now=T0)
        context.add("p", "How to run", "h1", now=T0)
        self.assertEqual(self.read(), (
            "# p: shared agent context\nLast curated: 2026-10-28\n\n"
            "## Map\n- m1 · 2026-10-28\n\n"
            "## How to run\n- h1 · 2026-10-28\n\n"
            "## Gotchas\n- g1 · 2026-10-28\n- g2 · 2026-10-28\n\n"
            "## Decisions\n- d1 · 2026-10-28\n"))

    def test_add_dates_an_undated_entry_and_keeps_a_dated_one(self):
        context.add("p", "Map", "undated", now=T0)
        context.add("p", "Map", "dated · 2026-01-02", now=T0)
        self.assertIn("- undated · 2026-10-28\n- dated · 2026-01-02\n", self.read())

    def test_add_normalises_whitespace_and_refuses_empty(self):
        self.assertEqual(context.add("p", "Map", "  two\n words ", now=T0), "- two words · 2026-10-28")
        with self.assertRaises(ValueError):
            context.add("p", "Map", "   ")

    def test_unknown_section_refused_and_nothing_written(self):
        with self.assertRaisesRegex(ValueError, "unknown section"):
            context.add("p", "Notes", "x")
        with self.assertRaisesRegex(ValueError, "unknown section"):
            context.add("p", "map", "x")        # headings are case-sensitive
        self.assertFalse(self.p.exists())

    def test_add_updates_last_curated(self):
        self.p.write_text(SKELETON.replace("2026-10-28", "2026-01-01"))
        context.add("p", "Map", "m", now=T0)
        self.assertIn("Last curated: 2026-10-28\n", self.read())
        self.assertNotIn("2026-01-01", self.read())

    def test_missing_heading_in_an_existing_file_is_refused(self):
        self.p.write_text("# p: shared agent context\nLast curated: 2026-01-01\n\n## Map\n")
        with self.assertRaises(ValueError):
            context.add("p", "Gotchas", "g", now=T0)
        self.assertEqual(self.read(), "# p: shared agent context\nLast curated: 2026-01-01\n\n## Map\n")

    def test_last_heading_without_trailing_newline(self):
        self.p.write_text(SKELETON.rstrip("\n"))
        context.add("p", "Decisions", "d", now=T0)
        self.assertTrue(self.read().endswith("## Decisions\n- d · 2026-10-28\n"), self.read())

    def test_last_entry_without_trailing_newline(self):
        self.p.write_text(SKELETON.replace("## Decisions\n", "## Decisions\n- a · 2026-01-01").rstrip("\n"))
        context.add("p", "Decisions", "two", now=T0)
        self.assertTrue(self.read().endswith("## Decisions\n- a · 2026-01-01\n- two · 2026-10-28\n"), self.read())

    def test_empty_file_is_treated_as_new(self):
        self.p.write_text("")
        context.add("p", "Map", "m", now=T0)
        self.assertTrue(self.read().startswith("# p: shared agent context\n"))

    def test_show_and_path(self):
        self.assertEqual(context.show("p"), "")
        context.add("p", "Map", "m", now=T0)
        self.assertEqual(context.show("p"), self.read())
        self.assertEqual(context.context_path("p"), self.p)

    def test_add_blocks_while_the_lock_is_held(self):
        # Hold the lock in this process; a child `add` must not touch the file until it is released.
        # Mutation: remove the lockf call in add() -> "unchanged while locked" fails.
        context.add("p", "Map", "first", now=T0)
        before = self.read()
        env = {**os.environ, "TC_CONTEXT_DIR": self.tmp.name}
        with open(f"{self.p}.lock", "w") as lk:
            fcntl.lockf(lk, fcntl.LOCK_EX)
            child = subprocess.Popen([sys.executable, "-I", str(HERE / "context.py"), "add", "--project", "p", "--internal",
                                      "--section", "Map", "--", "second"], env=env)
            time.sleep(0.7)
            self.assertIsNone(child.poll(), "child finished while the lock was held")
            self.assertEqual(self.read(), before, "unchanged while locked")
            fcntl.lockf(lk, fcntl.LOCK_UN)
        self.assertEqual(child.wait(timeout=10), 0)
        self.assertIn("- second · ", self.read())

    def test_concurrent_cli_adds_all_land(self):
        env = {**os.environ, "TC_CONTEXT_DIR": self.tmp.name}
        secs = list(context.SECTIONS)
        procs = [subprocess.Popen([sys.executable, "-I", str(HERE / "context.py"), "add", "--project", "p", "--internal",
                                   "--section", secs[n % 4], "--", f"entry {n}"], env=env) for n in range(20)]
        self.assertEqual([p.wait() for p in procs], [0] * 20)
        text = self.read()
        self.assertEqual(text.count("# p: shared agent context"), 1)
        self.assertEqual(sorted(int(m) for m in re.findall(r"^- entry (\d+) · ", text, re.M)), list(range(20)))
        for n in range(20):   # each entry sits under its own heading
            sec_text = text.split(f"## {secs[n % 4]}\n", 1)[1].split("\n## ", 1)[0]
            self.assertIn(f"- entry {n} · ", sec_text)

    def test_cli(self):
        env = {**os.environ, "TC_CONTEXT_DIR": self.tmp.name}
        run = lambda *a: subprocess.run([sys.executable, "-I", str(HERE / "context.py"), *a], env=env,
                                        capture_output=True, text=True)
        r = run("show", "--project", "p")
        self.assertEqual((r.returncode, r.stdout), (0, ""))
        r = run("path", "--project", "p")
        self.assertEqual((r.returncode, r.stdout), (0, f"{self.p}\n"))
        r = run("add", "--project", "p", "--section", "Gotchas", "--internal", "--", "flaky", "test")
        self.assertEqual(r.returncode, 0)
        self.assertRegex(r.stdout, r"^added under ## Gotchas: - flaky test · \d{4}-\d{2}-\d{2}\n$")
        r = run("add", "--project", "p", "--section", "Nope", "--internal", "--", "x")
        self.assertEqual(r.returncode, 2)
        self.assertIn("unknown section", r.stderr)
        r = run("show", "--project", "p")
        self.assertEqual(r.stdout, self.read())


HOLD = "import fcntl,sys,time;lk=open(sys.argv[1],'w');fcntl.lockf(lk,fcntl.LOCK_EX);print('held',flush=True);time.sleep(float(sys.argv[2]))"


class ArchiveAndSearchTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_env = os.environ.get("TC_CONTEXT_DIR")
        self.old_home = os.environ.get("HOME")
        os.environ["TC_CONTEXT_DIR"] = self.tmp.name
        os.environ["HOME"] = self.tmp.name
        self.p = Path(self.tmp.name) / "p.md"
        self.holders = []

    def tearDown(self):
        for h in self.holders:
            h.kill()
            h.wait()
        os.environ["HOME"] = self.old_home
        if self.old_env is None:
            os.environ.pop("TC_CONTEXT_DIR", None)
        else:
            os.environ["TC_CONTEXT_DIR"] = self.old_env
        self.tmp.cleanup()

    def hold(self, secs):
        h = subprocess.Popen([sys.executable, "-c", HOLD, f"{self.p}.lock", str(secs)], stdout=subprocess.PIPE, text=True)
        self.holders.append(h)
        self.assertEqual(h.stdout.readline().strip(), "held")
        return h

    def cli(self, *a, timeout=15):
        return subprocess.run([sys.executable, "-I", str(HERE / "context.py"), *a],
                              env={**os.environ, "TC_CONTEXT_DIR": self.tmp.name}, capture_output=True, text=True,
                              timeout=timeout)

    def test_cap_and_archive_path(self):
        self.assertEqual(context.CAP, 3500)
        self.assertEqual(context.archive_path("p"), Path(self.tmp.name) / "p.archive.md")
        with self.assertRaises(ValueError):
            context.archive_path("a/b")

    def test_lock_wait_times_out(self):
        # Mutation: a blocking lockf instead of the polling loop -> the child outlives its own 5 s deadline.
        self.hold(8)
        code = ("import sys;sys.path.insert(0,sys.argv[1]);import context\n"
                "try:\n    context.locked('p', wait=0.5).__enter__()\nexcept ValueError: print('timeout')")
        r = subprocess.run([sys.executable, "-c", code, str(HERE)], env={**os.environ}, capture_output=True,
                           text=True, timeout=5)
        self.assertEqual(r.stdout.strip(), "timeout")

    def test_add_waits_for_a_short_hold(self):
        # Mutation: wait=0 in add -> ValueError.
        self.hold(1)
        t = time.monotonic()
        line = context.add("p", "Map", "waited", now=T0)
        self.assertIn("waited", line)
        self.assertGreaterEqual(time.monotonic() - t, 0.5)

    def test_add_exits_2_when_held_past_the_default_bound(self):
        self.hold(8)
        t = time.monotonic()
        r = self.cli("add", "--project", "p", "--section", "Map", "--internal", "--", "x", timeout=7.5)
        self.assertLess(time.monotonic() - t, 7.5)
        self.assertEqual(r.returncode, 2)
        self.assertEqual(r.stderr.strip(),
                         "context: locked by another writer (the nightly run?); retry in a moment")

    def test_over_cap_notice(self):
        # Mutation: len(text) instead of the byte size -> a '·'-heavy core between the two counts gets no notice.
        context.add("p", "Map", "seed", now=T0)
        pad = "- " + "·" * 1800 + "\n"          # 1800 chars, 3600 bytes
        with open(self.p, "a") as f:
            f.write(pad)
        r = self.cli("add", "--project", "p", "--section", "Map", "--internal", "--", "more words to cross")
        n = self.p.stat().st_size
        self.assertGreater(n, 3500)
        self.assertLessEqual(len(self.p.read_text()), 3500)
        lines = r.stdout.splitlines()
        self.assertEqual(lines[1], f"context: core over 3500 bytes ({n}), the nightly run will condense it")

    def test_no_notice_at_cap(self):
        # Mutation: >= instead of > -> a core of exactly 3500 bytes prints the notice.
        context.add("p", "Map", "seed", now=T0)
        context.add("q", "Map", "seed", now=T0)
        q = Path(self.tmp.name) / "q.md"
        before = q.stat().st_size
        context.add("q", "Map", "last words", now=T0)
        growth = q.stat().st_size - before
        pad = 3500 - growth - self.p.stat().st_size
        with open(self.p, "a") as f:
            f.write("- " + "x" * (pad - 3) + "\n")
        self.assertEqual(self.p.stat().st_size, 3500 - growth)
        r = self.cli("add", "--project", "p", "--section", "Map", "--internal", "--", "last words")
        self.assertEqual(self.p.stat().st_size, 3500)
        self.assertEqual(len(r.stdout.splitlines()), 1)

    def test_search_all_words_both_files(self):
        # Mutation: any instead of all -> three rows.
        self.p.write_text("# p: shared agent context\nLast curated: 2026-11-18\n\n## Map\n- usage tap row\n"
                          "- usage only\n## Gotchas\n- nothing\n")
        (Path(self.tmp.name) / "p.archive.md").write_text("# p\n\n## Decisions\n- Usage TAP archived\n")
        self.assertEqual(context.search("p", ["usage", "tap"]),
                         [("core", "Map", "- usage tap row"), ("archive", "Decisions", "- Usage TAP archived")])
        self.assertEqual(context.entries(self.p.read_text())[-1], ("Gotchas", "- nothing"))

    def test_search_no_archive_file(self):
        self.p.write_text("## Map\n- usage tap\n")
        self.assertEqual(context.search("p", ["usage"]), [("core", "Map", "- usage tap")])
        self.assertEqual(context.search("nofile", ["x"]), [])

    def test_search_cli(self):
        self.p.write_text("## Map\n- usage tap\n")
        r = self.cli("search", "--project", "p", "--", "usage", "tap")
        self.assertEqual((r.returncode, r.stdout), (0, "[core] Map: - usage tap\n"))
        r = self.cli("search", "--project", "p", "--", "zzz")
        self.assertEqual((r.returncode, r.stdout, r.stderr), (0, "", "context: no entries match\n"))


class SourcedBase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old = {k: os.environ.get(k) for k in ("TC_CONTEXT_DIR", "HOME")}
        os.environ["TC_CONTEXT_DIR"] = self.tmp.name
        os.environ["HOME"] = self.tmp.name
        self.p = Path(self.tmp.name) / "p.md"
        self.arch = Path(self.tmp.name) / "p.archive.md"
        self.src = Path(self.tmp.name) / "p.sources.jsonl"

    def tearDown(self):
        for k, v in self.old.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        self.tmp.cleanup()

    def main(self, *argv):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            try:
                rc = context.main(list(argv))
            except SystemExit as e:   # argparse refusals
                rc = e.code
        return rc, out.getvalue(), err.getvalue()

    def sourced(self, entry, words="keep it", section="Map"):
        return context.add("p", section, entry, now=T0, source="user:2026-12-04", words=words)


class SourceIdHelpersTest(unittest.TestCase):
    def test_ids_of(self):
        self.assertEqual(context.ids_of("- a · 2026-12-04"), [])
        self.assertEqual(context.ids_of("- a · 2026-12-04 · src:zzzzzz,abc234 · archived 2026-12-05"),
                         ["zzzzzz", "abc234"])

    def test_with_id_goes_after_the_date_and_before_the_archive_suffix(self):
        self.assertEqual(context.with_id("- a · 2026-12-04 · archived 2026-12-05", "abc234"),
                         "- a · 2026-12-04 · src:abc234 · archived 2026-12-05")
        self.assertEqual(context.with_id("- a · 2026-12-04 · src:aaaaaa · archived 2026-12-05", "abc234"),
                         "- a · 2026-12-04 · src:aaaaaa,abc234 · archived 2026-12-05")

    def test_with_id_uses_the_entry_date_not_a_date_in_the_fact(self):
        # Mutation: the first date in the line -> the group splits the fact.
        self.assertEqual(context.with_id("- a · 2026-01-02 b · 2026-12-04 · archived 2026-12-05", "abc234"),
                         "- a · 2026-01-02 b · 2026-12-04 · src:abc234 · archived 2026-12-05")
        self.assertEqual(context.with_id("- a · 2026-01-02 b · 2026-12-04 · stale: x.py gone", "abc234"),
                         "- a · 2026-01-02 b · 2026-12-04 · src:abc234 · stale: x.py gone")

    def test_with_id_does_not_repeat_an_id(self):
        line = "- a · 2026-12-04 · src:aaaaaa,abc234"
        self.assertEqual(context.with_id(line, "aaaaaa"), line)
        self.assertEqual(context.with_id(line, "abc234"), line)


class SourcedAddTest(SourcedBase):
    def test_cli_requires_source(self):
        # Mutation: drop the check -> rc 0.
        rc, _, err = self.main("add", "--project", "p", "--section", "Map", "--", "fact (files: a)")
        self.assertEqual(rc, 2)
        self.assertEqual(err, f"context: --source is required; one of: {context_sources.REF_FORMS}\n")
        self.assertFalse(self.p.exists())

    def test_internal_flag_adds_unsourced(self):
        rc, _, _ = self.main("add", "--project", "p", "--section", "Map", "--internal", "--", "m1")
        self.assertEqual(rc, 0)
        self.assertIn(f"- m1 · {time.strftime('%Y-%m-%d')}\n", self.p.read_text())
        self.assertNotIn("src:", self.p.read_text())
        self.assertFalse(self.src.exists())

    def test_user_source_appends_id_and_record(self):
        rc, out, err = self.main("add", "--project", "p", "--section", "Map", "--source", "user:2026-12-04",
                                 "--words", "keep it", "--", "fact (files: a)")
        self.assertEqual(rc, 0, err)
        line = context.entries(self.p.read_text())[0][1]
        self.assertRegex(line, r"^- fact \(files: a\) · \d{4}-\d{2}-\d{2} · src:[a-z2-7]{6}$")
        self.assertEqual(out, f"added under ## Map: {line}\n")
        recs = context_sources.load("p")
        self.assertEqual([(r["id"], r["excerpt"]) for r in recs], [(line[-6:], "keep it")])

    def test_dated_entry_gets_id_after_date(self):
        line = self.sourced("x · 2026-01-02")
        rid = context_sources.load("p")[0]["id"]
        self.assertEqual(line, f"- x · 2026-01-02 · src:{rid}")
        self.assertIn(line + "\n", self.p.read_text())

    def test_date_inside_the_fact_keeps_the_id_at_the_end(self):
        line = self.sourced("release · 2026-01-02 notes")
        rid = context_sources.load("p")[0]["id"]
        self.assertEqual(line, f"- release · 2026-01-02 notes · 2026-10-28 · src:{rid}")

    def test_misplaced_or_bad_src_group_is_refused(self):
        # Mutation: no check in add -> rc 0 and a line that lint has to catch later.
        for entry in ("x · 2026-01-02 · src:ABC234",                      # bad id
                      "x · src:aaaaaa",                                   # no date before the group
                      "x · src:aaaaaa · 2026-01-02",                      # group before the date
                      "x · src:aaaaaa y · 2026-01-02 · src:bbbbbb"):      # a second occurrence
            for how in (["--source", "user:2026-12-04", "--words", "w"], ["--internal"]):
                with self.subTest(entry=entry, how=how[0]):
                    self.assertEqual(self.main("add", "--project", "p", "--section", "Map", *how, "--", entry),
                                     (2, "", "context: malformed src group in entry\n"))
                    self.assertFalse(self.p.exists())
                    self.assertFalse(self.src.exists())

    def test_existing_group_gets_the_new_id(self):
        line = self.sourced("x · 2026-01-02 · src:aaaaaa")
        rid = context_sources.load("p")[0]["id"]
        self.assertEqual(line, f"- x · 2026-01-02 · src:aaaaaa,{rid}")

    def test_same_evidence_twice_writes_one_record(self):
        a, b = self.sourced("one"), self.sourced("two")
        self.assertEqual(context.ids_of(a), context.ids_of(b))
        self.assertEqual(len(context_sources.load("p")), 1)

    def test_unreachable_source_writes_nothing(self):
        # Mutation: write the entry before capture -> the file exists.
        rc, _, err = self.main("add", "--project", "p", "--section", "Map", "--source", "report:/nonexistent:1",
                               "--", "fact")
        self.assertEqual(rc, 2)
        self.assertIn("context: cannot read report /nonexistent", err)
        self.assertFalse(self.p.exists())
        self.assertFalse(self.src.exists())

    def test_refused_entry_writes_no_record(self):
        # Mutation: append the record before _insert -> a broken file leaves an orphan record behind.
        self.p.write_text("# p: shared agent context\n\n## Map\n")
        with self.assertRaisesRegex(ValueError, "heading"):
            self.sourced("g", section="Gotchas")
        self.assertFalse(self.src.exists())
        self.assertEqual(self.p.read_text(), "# p: shared agent context\n\n## Map\n")

    def test_python_api_without_source_still_works(self):
        self.assertEqual(context.add("p", "Map", "m1", now=T0), "- m1 · 2026-10-28")


class RecallTest(SourcedBase):
    def test_recall_prints_and_unknown_is_1(self):
        rid = context.ids_of(self.sourced("x", words="keep main working"))[0]
        rc, out, err = self.main("recall", "--project", "p", rid)
        self.assertEqual((rc, err), (0, ""))
        self.assertEqual(out, context_sources.recall_text("p", rid)[0] + "\n")
        self.assertIn("keep main working\n", out)
        rc, out, err = self.main("recall", "--project", "p", "zzzzzz")
        self.assertEqual((rc, out, err), (1, "", "context: no source zzzzzz\n"))

    def test_gone_report_still_prints_excerpt(self):
        report = Path(self.tmp.name) / "report.md"
        report.write_text("- the lock is per process\n")
        line = context.add("p", "Map", "x", source=f"report:{report}:1")
        report.unlink()
        rc, out, _ = self.main("recall", "--project", "p", context.ids_of(line)[0])
        self.assertEqual(rc, 0)
        self.assertIn("- the lock is per process\n", out)
        self.assertIn("live: file gone", out)


class UnsourcedTest(SourcedBase):
    def test_counts_core_and_archive(self):
        self.p.write_text("## Map\n- a · 2026-12-01 · src:aaaaaa\n- b · 2026-12-01\n## Gotchas\n- c · 2026-12-01\n")
        self.arch.write_text("## Decisions\n- d · 2026-11-01 · archived 2026-12-01\n"
                             "- e · 2026-11-01 · src:eeeeee · archived 2026-12-01\n")
        rc, out, _ = self.main("show", "--project", "p", "--unsourced")
        self.assertEqual(rc, 0)
        self.assertEqual(out, "3 unsourced entries\n[core] Map: - b · 2026-12-01\n[core] Gotchas: - c · 2026-12-01\n"
                              "[archive] Decisions: - d · 2026-11-01 · archived 2026-12-01\n")

    def test_plain_show_is_unchanged(self):
        self.p.write_text("## Map\n- b · 2026-12-01\n")
        self.assertEqual(self.main("show", "--project", "p"), (0, "## Map\n- b · 2026-12-01\n", ""))


class LintTest(SourcedBase):
    def records(self, *ids):
        context_sources.append("p", [{"id": i, "kind": "user", "ref": "user:2026-12-04", "excerpt": i,
                                      "added_at": "2026-12-04T00:00:00Z"} for i in ids])

    def test_orphan_and_dangling(self):
        long = "- " + "w" * 70 + " · 2026-12-01 · src:dddddd"
        self.p.write_text(f"## Map\n- a · 2026-12-01 · src:aaaaaa\n{long}\n")
        self.records("aaaaaa", "oooooo")
        rc, out, _ = self.main("lint", "--project", "p")
        self.assertEqual(rc, 1)
        self.assertEqual(out, "orphan record oooooo (user user:2026-12-04)\n"
                              f"no record for src:dddddd: {long[:60]}\n")

    def test_deleted_entry_leaves_an_orphan_that_does_not_fail(self):
        # Mutation: count orphans in the exit code -> one hand delete leaves lint red for good (sources are append-only).
        line = self.sourced("a fact", words="keep it")
        rid = context.ids_of(line)[0]
        self.p.write_text(self.p.read_text().replace(line + "\n", ""))
        rc, out, err = self.main("lint", "--project", "p")
        self.assertEqual((rc, err), (0, ""))
        self.assertRegex(out, rf"^orphan record {rid} \(user user:[0-9-]+\)\n")
        self.assertTrue(out.endswith("context lint: ok (0 ids cited, 1 records, 1 orphaned)\n"), out)

    def test_dangling_alone_fails(self):
        # Mutation: drop dangling from the exit code -> rc 0.
        self.p.write_text("## Map\n- a · 2026-12-01 · src:dddddd\n")
        self.assertEqual(self.main("lint", "--project", "p"),
                         (1, "no record for src:dddddd: - a · 2026-12-01 · src:dddddd\n", ""))

    def test_malformed_src_is_named(self):
        # Mutation: skip the archive -> `short` is missing; ignore archive suffixes -> the valid cccccc lines are named;
        # accept any line that ends in a date -> then_date and early pass.
        upper = "- " + "w" * 70 + " · 2026-12-01 · src:ABC234"
        then_date = "- d · 2026-12-01 · src:ABC234 · 2026-12-02"
        early = "- e · src:cccccc · 2026-12-02"
        twice = "- f · src:cccccc · 2026-12-01 · src:cccccc"
        self.p.write_text(f"## Map\n{upper}\n{then_date}\n{early}\n{twice}\n- g · 2026-12-01 · src:cccccc\n")
        short = "- b · 2026-11-01 · src:abc23 · archived 2026-12-01"
        self.arch.write_text(f"## Map\n{short}\n"
                             "- c · 2026-11-01 · src:cccccc · archived 2026-12-01 · stale: x.py gone\n")
        self.records("cccccc")
        self.assertEqual(self.main("lint", "--project", "p"),
                         (1, "".join(f"malformed src: {l[:60]}\n" for l in (upper, then_date, early, twice, short)), ""))

    def test_clean_prints_counts(self):
        # Mutation: skip the archive when collecting cited ids -> cccccc is reported as an orphan.
        self.p.write_text("## Map\n- a · 2026-12-01 · src:aaaaaa,bbbbbb\n- b · 2026-12-01 · src:aaaaaa\n")
        self.arch.write_text("## Map\n- c · 2026-11-01 · src:cccccc · archived 2026-12-01\n")
        self.records("aaaaaa", "bbbbbb", "cccccc")
        self.assertEqual(self.main("lint", "--project", "p"),
                         (0, "context lint: ok (3 ids cited, 3 records)\n", ""))


class SearchTest(SourcedBase):
    def test_search_prints_ids(self):
        line = self.sourced("usage tap row")
        rc, out, _ = self.main("search", "--project", "p", "--", "usage", "tap")
        self.assertEqual((rc, out), (0, f"[core] Map: {line}\n"))
        self.assertIn(" · src:", out)


class SupersededTest(SourcedBase):
    OLD = "- port is 7700 · 2026-11-01"
    ARCH = " · archived 2026-12-05"

    def test_search_lists_superseded_last(self):
        # Mutation: keep plain file order -> the superseded entry comes before the other archive entry.
        gone = self.OLD + self.ARCH + " · superseded by def567"
        self.p.write_text("## Map\n- port is 7701 · 2026-12-01\n")
        self.arch.write_text(f"## Map\n{gone}\n- port is documented · 2026-10-01{self.ARCH}\n")
        self.assertEqual(context.search("p", ["port"]),
                         [("core", "Map", "- port is 7701 · 2026-12-01"),
                          ("archive", "Map", "- port is documented · 2026-10-01" + self.ARCH),
                          ("archive", "Map", gone)])

    def test_marked_line_is_not_malformed(self):
        marked = self.OLD + " · src:abc234" + self.ARCH + " · stale: x.py gone · superseded by ~k3v7ab"
        self.arch.write_text(f"## Map\n{marked}\n")
        self.assertEqual(context.malformed("p"), [])

    def test_with_id_goes_before_the_mark(self):
        self.assertEqual(context.with_id(self.OLD + " · superseded by def567", "abc234"),
                         self.OLD + " · src:abc234 · superseded by def567")

    def recall_with(self, mark, winner_lines):
        loser = self.sourced("port is 7700", words="it is 7700")
        rid = context.ids_of(loser)[0]
        self.p.write_text("## Map\n" + "".join(f"{l}\n" for l in winner_lines))
        self.arch.write_text(f"## Map\n{loser}{self.ARCH} · superseded by {mark}\n")
        rc, out, err = self.main("recall", "--project", "p", rid)
        self.assertEqual((rc, err), (0, ""))
        record = context_sources.recall_text("p", rid)[0] + "\n"
        self.assertTrue(out.startswith(record), out)
        return out[len(record):]

    def test_recall_names_the_winner(self):
        winner = "- port is 7701 · 2026-12-01 · src:def567"
        self.assertEqual(self.recall_with("def567", [winner]), f"superseded by def567: {winner}\n")

    def test_recall_finds_a_text_id_winner_and_strips_its_suffixes(self):
        winner = "- port is 7701 · 2026-12-01"
        ref = "~" + dream_check.text_id(winner)
        self.assertEqual(self.recall_with(ref, [winner + self.ARCH]), f"superseded by {ref}: {winner}\n")

    def test_recall_says_when_the_winner_is_gone(self):
        self.assertEqual(self.recall_with("def567", []), "superseded by def567 (that entry is gone)\n")

    def test_recall_of_a_shared_id_names_the_superseded_entry(self):
        # Mutation: print the bare line -> the current entry that cites the same id reads as replaced.
        winner = "- port is 7701 · 2026-12-01 · src:def567"
        loser = self.sourced("the board listens on port 7700 and nothing else, for every project here", words="keep")
        rid = context.ids_of(loser)[0]
        current = f"- logs are in state/ · 2026-11-01 · src:{rid}"
        self.p.write_text(f"## Map\n{current}\n{winner}\n")
        self.arch.write_text(f"## Map\n{loser}{self.ARCH} · superseded by def567\n")
        rc, out, err = self.main("recall", "--project", "p", rid)
        self.assertEqual((rc, err), (0, ""))
        self.assertEqual(out, context_sources.recall_text("p", rid)[0]
                         + f"\n{loser[:60]} · superseded by def567: {winner}\n")


class AppendMissingTest(unittest.TestCase):
    def test_appends_to_the_end_of_each_section(self):
        text = context.skeleton("p")
        out = context.append_missing(text, [("Gotchas", "- g · 2026-11-01"), ("Map", "- m · 2026-11-02")])
        self.assertEqual([(s, l) for s, l in context.entries(out)], [("Map", "- m · 2026-11-02"), ("Gotchas", "- g · 2026-11-01")])
        self.assertEqual(context.append_missing(out, [("Map", "- m · 2026-11-02")]).count("- m ·"), 1)


if __name__ == "__main__":
    unittest.main()
