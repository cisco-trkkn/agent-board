"""The "Done when" cases of docs/superpowers/specs/2026-12-31-memory-self-resolve-design.md, end to end: real nightly
runs against the fake model, on a project that already has a month behind it (three earlier nights whose reports hold
the contradiction, entries from November, commits on set dates, a channel, an archive with a stale and a superseded
line). Only the model (claude_pairs) and questions.default_run are replaced."""
import json
import os
import subprocess
import sys
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
import context  # noqa: E402
import context_sources  # noqa: E402
import dream  # noqa: E402
import dream_check  # noqa: E402
import dream_discord  # noqa: E402
import dream_pairs  # noqa: E402
import questions  # noqa: E402
import tc_env  # noqa: E402
from test_dream import FAKE, DreamBase  # noqa: E402

HOOK = HERE.parent.parent / "claude/plugin/scripts/context-recall-file.sh"
CONTEXT_PY = HERE.parent / "context.py"
CARD_TEXT = HERE.parent.parent / "engine/lib/questions/text.js"
CARD_JS = "const t = require(process.argv[1]); console.log(JSON.stringify(t.card('c1', JSON.parse(process.argv[2])).buttons))"

LOSER = "- the board listens on 7700 (files: docs/ports.md) · 2026-11-02 · src:abc234"
WINNER = "- the board listens on 7701 (files: docs/ports.md) · 2026-11-20 · src:def567"
HOST_OLD = "- the host is alpha1 (files: docs/hosts.md) · 2026-11-03"
HOST_NEW = "- the host is alpha2 (files: docs/hosts.md) · 2026-11-21"
SERVER = "- the board is a python server (files: board/server.py) · 2026-11-05"
LOG = "- the log lives in board.log (files: none) · 2026-11-04 · src:ghi234"
STALE = ("- the board had a helper module (files: docs/ports.md, board/gone.py) · 2026-11-01 · archived 2026-11-15"
         " · stale: board/gone.py gone")
OLD_SUPERSEDED = ("- the log lives in server.log (files: docs/ports.md) · 2026-11-01 · archived 2026-11-15"
                  " · superseded by ghi234")

PROOF = {"verdict": "a_wrong", "evidence": "e1", "quote": "port = 7701"}
UNPROVEN = {"verdict": "unproven", "evidence": "", "quote": ""}
EARLIER = ("20261217-0330", "20261218-0330", "20261219-0330")


def doc(title, by_section):
    return f"# p: {title}\n\n" + "".join(f"## {s}\n" + "".join(l + "\n" for l in by_section.get(s, [])) + "\n"
                                        for s in dream_check.SECTIONS)


class Table:
    """questions.default_run: the question table, in memory. `opened` keeps every `open` call."""

    def __init__(self, on_open):
        self.opened, self.rows, self.done, self.on_open = [], {}, [], on_open

    def __call__(self, argv):
        verb, args = argv[3], argv[4:]
        opt = lambda name: [args[i + 1] for i, a in enumerate(args) if a == name]   # noqa: E731
        if verb == "open":
            q = {"id": f"q{len(self.opened) + 1}", "question": args[0], "source": opt("--source")[0],
                 "key": opt("--key")[0], "options": opt("--option"), "evidence": opt("--evidence")[0],
                 "ref": json.loads(opt("--ref")[0]), "answer": None}
            self.opened.append(q)
            self.on_open(q)
            return q["id"] + "\n"
        if verb == "answered":
            return "".join(json.dumps(r) + "\n" for r in self.rows.values())
        if verb in ("applied", "withdraw"):
            key = opt("--key")[0] if opt("--key") else None
            for qid in [i for i, r in self.rows.items() if i == args[0] or r["key"] == key]:
                del self.rows[qid]
            self.done.append((verb, args))
        return "ok\n"


class Aged(DreamBase):
    """A project a month in: what setUp leaves is the state before the first night that settles anything."""

    def make_repo(self, repo, metrics_log=False):
        with mock.patch.dict(os.environ, self.dated("2026-10-01")):
            super().make_repo(repo, metrics_log)
        self.git("symbolic-ref", "HEAD", "refs/heads/main")
        self.git("branch", "-D", "master", check=False)

    def dated(self, day):
        return {"GIT_AUTHOR_DATE": f"{day}T10:00:00", "GIT_COMMITTER_DATE": f"{day}T10:00:00"}

    def git(self, *args, env=None, check=True):
        return subprocess.run(["git", "-C", str(self.repo), *args], check=check, capture_output=True, text=True,
                              env=dict(os.environ, **(env or {}))).stdout.strip()

    def commit(self, day, name, text, subject):
        (self.repo / name).parent.mkdir(parents=True, exist_ok=True)
        (self.repo / name).write_text(text)
        self.git("add", "-A")
        self.git("commit", "-qm", subject, env=self.dated(day))
        return self.git("rev-parse", "HEAD")

    def setUp(self):
        super().setUp()
        self.now = time.mktime((2026, 12, 20, 3, 30, 0, 0, 0, -1))
        os.environ["REAL_FAKE"] = str(FAKE)
        os.environ["TC_DREAM_CLAUDE"] = str(FAKE.with_name("claude_pairs"))
        os.environ["TC_DREAM_SETTLE"] = "1"
        self.addCleanup(lambda: [os.environ.pop(k, None) for k in ("REAL_FAKE", "FAKE_PAIRS")])
        self.commit("2026-10-20", "docs/ports.md", "# board ports\n\nport = 7700\n", "feat: the board serves")
        self.commit("2026-10-21", "docs/hosts.md", "# hosts\n\nhost = alpha0\n", "docs: the hosts")
        self.port_fix = self.commit("2026-12-10", "docs/ports.md", "# board ports\n\nport = 7701\n",
                                    "fix: the board listens on 7701")

        self.table = Table(self.note_open)
        self.seen_at_open = []
        p = mock.patch.object(questions, "default_run", self.table)
        p.start()
        self.addCleanup(p.stop)
        self.archive = context.archive_path("p")
        d = tc_env.discord_dir("p")
        self.assertTrue(str(d).startswith(str(self.tmp)), d)   # the post must never reach a real spool
        d.mkdir(parents=True)
        (d / "bridge.json").write_text(json.dumps({"channel": "C1"}))
        engine = Path(os.environ["TC_ENGINE_DIR"])
        engine.mkdir(parents=True)
        (engine / "p.sqlite").write_text("")   # questions.tick does nothing without the database
        self.record("abc234", "report:docs/superpowers/reports/r1.md:1", "the board serves on the old number", "2026-11-02")
        self.record("def567", "report:docs/superpowers/reports/r1.md:1", "the board moved to the new number", "2026-11-20")
        self.files({"Map": [SERVER], "Gotchas": [LOSER, WINNER, LOG]}, {"Gotchas": [STALE, OLD_SUPERSEDED]})
        self.earlier_nights([(LOSER, WINNER)])

    def record(self, rid, ref, excerpt, day, kind=None):
        """Store (or replace) the provenance record `rid`."""
        rows = [r for r in context_sources.load("p") if r["id"] != rid]
        context_sources.sources_path("p").unlink(missing_ok=True)
        context_sources.append("p", rows + [{"id": rid, "kind": kind or ref.split(":")[0], "ref": ref,
                                             "excerpt": excerpt, "added_at": f"{day}T12:00:00Z"}])

    def files(self, core, archive):
        self.core.write_text(doc("shared agent context", core))
        self.archive.write_text(doc("archived agent context", archive))

    def earlier_nights(self, pairs):
        """Three nights of the job before it kept pairs.json: each report names the same contradictions."""
        for run in EARLIER:
            out = dream.P.run_dir("p", run) / "out"
            out.mkdir(parents=True, exist_ok=True)
            (out / "run.json").write_text(json.dumps({"outcome": "ok", "run": run}))
            (out / "report.json").write_text(json.dumps({"contradictions": [
                {"a": a, "b": b, "note": "they cannot both be true"} for a, b in pairs]}))
        dream.P.save("p", {"run": EARLIER[-1], "root": str(self.repo), "failures": 0,
                           "last_run": "2026-12-19T02:30:00Z", "session_lines": {}})

    # ---- reading

    def lines(self):
        return [l for p in (self.core, self.archive) for _, l in context.entries(p.read_text())]

    def core_lines(self):
        return [l for _, l in context.entries(self.core.read_text())]

    def arch_lines(self):
        return [l for _, l in context.entries(self.archive.read_text())]

    def bytes_of_entries(self):
        return self.core.read_bytes(), self.archive.read_bytes()

    def pid_of(self, loser, winner):
        """The id the job will give the pair, from the reports alone (load does not save)."""
        data = dream_pairs.load("p", self.lines(), self.now)
        want = [dream_check.base(loser), dream_check.base(winner)]
        pid, = [i for i, p in data["pairs"].items() if [p["a"]["text"], p["b"]["text"]] == want]
        return pid

    def pairs(self):
        return json.loads(dream_pairs.pairs_path("p").read_text())["pairs"]

    def model_saw(self):
        """The pair files of each model call, oldest first."""
        return [c["pairs"] for c in self.calls() if "pairs" in c]

    def posts(self):
        box = tc_env.discord_dir("p") / "outbox"
        return [json.loads(f.read_text()) for f in sorted(box.glob("*.json"))]

    def run_json(self):
        runs = sorted((self.D / "dream/p").glob("*/out/run.json"))
        return json.loads(runs[-1].read_text())

    def context_cli(self, *args):
        return subprocess.run([sys.executable, str(CONTEXT_PY), *args], check=True, capture_output=True,
                              text=True).stdout.splitlines()

    def note_open(self, question):
        self.seen_at_open.append((question["key"], self.model_saw()))

    # ---- acting

    def answers(self, by_pid):
        os.environ["FAKE_PAIRS"] = json.dumps(by_pid)

    def night(self, mode="unchanged", rc=0):
        """One nightly run. --force: these nights have no new ledger or commit to wake them."""
        got, out = self.run_dream("--force", mode=mode)
        self.assertEqual(got, rc, out)
        return out

    def tap(self, question, choice):
        """The user taps a button on the question; the board's tick applies it."""
        self.table.rows[question["id"]] = dict(question, answer=choice, answered_by="user")
        self.now += 60
        self.assertEqual(questions.tick("p", self.table, lambda *a, **k: None, self.now), 1)


class ProvablePairTest(Aged):
    def test_the_loser_is_superseded_with_one_line_in_the_post_and_no_question(self):
        pid = self.pid_of(LOSER, WINNER)
        self.answers({pid: PROOF})
        self.night()

        self.assertEqual(list(self.pairs()), [pid])   # three reports, one pair
        self.assertEqual(self.model_saw(), [[pid]])
        self.assertEqual(self.pairs()[pid]["state"], "settled")
        self.assertEqual(self.core_lines(), [SERVER, WINNER, LOG])
        self.assertEqual(self.arch_lines(), [STALE, OLD_SUPERSEDED,
                                             LOSER + " · archived 2026-12-20 · superseded by def567"])
        self.assertEqual(self.table.opened, [])

        post, = self.posts()
        settled = [l for l in post["text"].split("\n") if l.startswith("⚖️")]
        self.assertEqual(len(settled), 1, post["text"])
        for part in (pid, "7700", "7701", "docs/ports.md", "2026-12-10", "port = 7701"):
            self.assertIn(part, settled[0])
        self.assertIn("dream-reopen p <pair>", post["text"])
        self.assertFalse(post["mention_user"])
        self.assertEqual([b["label"] for b in post["buttons"]], ["Revert"])
        full = next(f for f in post["files"] if f.endswith("settled.txt"))
        self.assertIn(f"pair {pid}\n", Path(full).read_text())

        # the real readers, on the file the real writer marked
        found = self.context_cli("search", "--project", "p", "board", "listens")
        self.assertEqual(len(found), 2, found)
        self.assertIn("7701", found[0])
        self.assertIn("7700", found[1])
        self.assertTrue(found[1].endswith(" · superseded by def567"), found[1])
        recalled = self.context_cli("recall", "--project", "p", "abc234")
        self.assertEqual(recalled[-1], "superseded by def567: " + WINNER)

        # nothing is left to do or to say the next night
        after = self.bytes_of_entries()
        self.night()
        self.assertEqual((self.bytes_of_entries(), self.model_saw()[-1], self.table.opened, len(self.posts())),
                         (after, [], [], 1))


class RefusalTest(Aged):
    """Each case is one that would settle but for one rule; `why` shows that this rule is the one that refused."""

    def refused(self, answer, why, loser=LOSER, winner=WINNER):
        pid = self.pid_of(loser, winner)
        self.answers({pid: answer})
        before = self.bytes_of_entries()
        self.night()
        self.assertEqual(self.bytes_of_entries(), before)
        self.assertEqual(self.model_saw(), [[pid]])   # the model was shown the pair and did claim a winner
        pair = self.pairs()[pid]
        self.assertEqual((pair["state"], pair["closed"]), ("open", None))
        self.assertIn(why, pair["why"])
        self.assertEqual(self.run_json()["settled"], [])
        self.assertNotIn("⚖️", "".join(p["text"] for p in self.posts()))

    def test_the_loser_rests_on_the_users_words(self):
        self.record("abc234", "user:2026-11-02", "keep the board on the old number", "2026-11-02")
        self.refused(PROOF, "src:abc234 is the user's")

    def test_the_evidence_is_invented(self):
        # a commit piece: no second check reads the history of a commit, so the quote rule alone stands here
        self.refused({"verdict": "a_wrong", "evidence": "e2", "quote": "the port moved to 7702"},
                     "quote not in the evidence")

    def test_the_evidence_is_older_than_the_loser(self):
        loser = LOSER.replace("2026-11-02", "2026-12-15")   # checked again after the fix of 12-10
        self.files({"Map": [SERVER], "Gotchas": [loser, WINNER, LOG]}, {"Gotchas": [STALE, OLD_SUPERSEDED]})
        self.earlier_nights([(loser, WINNER)])
        self.refused({"verdict": "a_wrong", "evidence": "e2", "quote": "the board listens on 7701"},
                     "evidence is not newer than 2026-12-15", loser=loser)

    def test_the_evidence_is_the_winners_own_record(self):
        self.refused({"verdict": "a_wrong", "evidence": "own2", "quote": "the board moved to the new number"},
                     "the entry's own record")

    def test_the_evidence_is_the_commit_the_winner_cites(self):
        self.record("def567", f"commit:{self.port_fix}", "the port fix", "2026-11-20")
        self.refused({"verdict": "a_wrong", "evidence": "e2", "quote": "the board listens on 7701"},
                     "the entry's own record")


class UnprovenPairTest(Aged):
    """A pair with one side in the core and one in the archive, which the model cannot prove."""

    def setUp(self):
        super().setUp()
        self.files({"Map": [SERVER], "Gotchas": [LOSER, LOG]},
                   {"Gotchas": [STALE, OLD_SUPERSEDED, WINNER + " · archived 2026-12-01"]})
        self.pid = self.pid_of(LOSER, WINNER)
        self.answers({self.pid: UNPROVEN})

    def three_nights(self):
        for _ in range(3):
            self.night()
        question, = self.table.opened
        self.assertEqual((question["source"], question["key"]), ("memory", f"memory:{self.pid}"))
        self.assertEqual(question["options"], ["a", "b", "both"])
        row = {"id": 1, "source": "memory", "subject": "memory", "question": question["question"],
               "options": "|".join(question["options"]), "evidence": question["evidence"]}
        buttons = subprocess.run(["node", "-e", CARD_JS, str(CARD_TEXT), json.dumps(row)], check=True,
                                 capture_output=True, text=True, timeout=30).stdout
        self.assertEqual([b["label"] for b in json.loads(buttons)], ["A is right", "B is right", "Both are true"])
        a, b = question["evidence"].split("\n")
        self.assertTrue(a.startswith("A: ") and "7700" in a, a)
        self.assertTrue(b.startswith("B: ") and "7701" in b, b)
        return question

    def after_the_tap(self, question, choice, label):
        self.tap(question, choice)
        self.assertEqual(self.table.done[-1], ("applied", [question["id"], "--result",
                                                           f"memory {self.pid}: {label}", "--project", "p"]))
        self.assertEqual(self.pairs()[self.pid]["state"], "answered")
        after = self.bytes_of_entries()
        self.night()   # the answer holds: not judged, not asked, not changed again
        self.assertEqual((self.bytes_of_entries(), self.model_saw()[-1], len(self.table.opened)), (after, [], 1))

    def test_a_is_right(self):
        question = self.three_nights()
        self.after_the_tap(question, "a", "A is right")
        self.assertEqual(self.core_lines(), [SERVER, LOSER, LOG])
        self.assertIn(WINNER + " · archived 2026-12-01 · superseded by abc234", self.arch_lines())
        self.assertEqual(len(self.arch_lines()), 3)

    def test_b_is_right(self):
        question = self.three_nights()
        self.after_the_tap(question, "b", "B is right")
        self.assertEqual(self.core_lines(), [SERVER, LOG])
        self.assertIn(LOSER + " · archived 2026-12-20 · superseded by def567", self.arch_lines())
        self.assertIn(WINNER + " · archived 2026-12-01", self.arch_lines())

    def test_both_are_true(self):
        question = self.three_nights()
        before = self.bytes_of_entries()
        self.after_the_tap(question, "both", "Both are true")
        self.assertEqual(self.bytes_of_entries(), before)


class RevertTest(Aged):
    """One night settles the port pair and asks about the host pair; the user then adds an entry and answers."""

    def setUp(self):
        super().setUp()
        self.files({"Map": [SERVER], "Gotchas": [LOSER, WINNER, HOST_OLD, HOST_NEW, LOG]},
                   {"Gotchas": [STALE, OLD_SUPERSEDED]})
        self.earlier_nights([(LOSER, WINNER), (HOST_OLD, HOST_NEW)])
        self.port, self.host = self.pid_of(LOSER, WINNER), self.pid_of(HOST_OLD, HOST_NEW)
        self.answers({self.port: PROOF, self.host: UNPROVEN})

    def test_revert_restores_the_pair_keeps_what_came_after_and_is_not_redone(self):
        before = self.bytes_of_entries()
        self.night()
        self.assertEqual({i: p["state"] for i, p in self.pairs().items()}, {self.port: "settled", self.host: "open"})
        post, = self.posts()
        revert, = post["buttons"]

        added = context.add("p", "Gotchas", "the tests need port 7999 free (files: none)", now=self.now + 30)
        question, = self.table.opened
        self.assertEqual(question["key"], f"memory:{self.host}")
        self.tap(question, "b")

        self.now += 60
        self.assertEqual(dream_discord.click("p", "user", revert["custom_id"], self.now), "reverted")

        self.assertIn(LOSER, self.core_lines())
        self.assertIn(WINNER, self.core_lines())
        self.assertIn(added, self.core_lines())
        self.assertNotIn(HOST_OLD, self.core_lines())   # the answer given after the run stands
        self.assertEqual([l for l in self.arch_lines() if "alpha1" in l],
                         [f"{HOST_OLD} · archived 2026-12-20 · superseded by {dream_check.entry_id(HOST_NEW, self.lines())}"])
        self.assertEqual([l for l in self.arch_lines() if "7700" in l], [])
        self.assertNotEqual(self.bytes_of_entries(), before)
        self.assertEqual(self.pairs()[self.host]["state"], "answered")
        self.assertEqual(self.pairs()[self.port]["state"], "open")
        self.assertEqual([q["key"] for q in self.table.opened], [f"memory:{self.host}", f"memory:{self.port}"])

        reverted = self.bytes_of_entries()
        self.night()   # the same model answer is still on offer
        self.night()
        self.assertEqual(self.bytes_of_entries(), reverted)
        self.assertEqual(self.pairs()[self.port]["state"], "open")
        self.assertEqual(self.model_saw()[-2:], [[], []])
        self.assertEqual(len(self.table.opened), 2)
        self.assertEqual(sum("⚖️" in p["text"] for p in self.posts()), 1)


class RecallHookTest(Aged):
    """The real PostToolUse hook, as an agent that reads docs/ports.md gets it. It gives archived entries only, so
    the winner stands in the archive; the loser starts in the core and in the archive."""

    def setUp(self):
        super().setUp()
        self.tmux = self.tmp / "tmux"
        self.tmux.write_text('#!/bin/sh\ncase "$*" in *show-options*) ;; *) echo p ;; esac\n')
        self.tmux.chmod(0o755)
        self.sessions = 0

    def recalled(self):
        """The entry lines the hook injects into a new session that reads the cited file."""
        self.sessions += 1
        payload = {"session_id": f"s{self.sessions}", "cwd": str(self.repo), "tool_name": "Read",
                   "tool_input": {"file_path": str(self.repo / "docs/ports.md")}}
        env = dict(os.environ, TC_TMUX=str(self.tmux), TMUX="/nonexistent/sock,1,0", TMUX_PANE="%1")
        env.pop("TC_CONTEXT", None)
        r = subprocess.run(["bash", str(HOOK)], input=json.dumps(payload), capture_output=True, text=True, env=env,
                           timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        if not r.stdout:
            return []
        text = json.loads(r.stdout)["hookSpecificOutput"]["additionalContext"]
        return [l for l in text.split("\n") if l.startswith("- ")]

    def settle(self, loser_in_core):
        winner = WINNER + " · archived 2026-12-01"
        shown = lambda l: l.replace(" · src:abc234", "").replace(" · src:def567", "")   # the hook drops the ids  # noqa: E731
        loser = [LOSER] if loser_in_core else []
        old = [] if loser_in_core else [LOSER + " · archived 2026-11-25"]
        self.files({"Map": [SERVER], "Gotchas": loser + [LOG]}, {"Gotchas": [STALE, OLD_SUPERSEDED] + old + [winner]})   # the loser first
        pid = self.pid_of(LOSER, WINNER)
        self.answers({pid: PROOF})
        if not loser_in_core:   # before: the agent gets both sides of the contradiction
            self.assertEqual([l for l in self.recalled() if "listens" in l], [shown(l) for l in [winner] + old])   # newest first
        self.night()
        self.assertEqual(self.pairs()[pid]["state"], "settled")
        got = self.recalled()
        self.assertIn(shown(winner), got)
        self.assertEqual([l for l in got if "7700" in l or "server.log" in l], [], got)
        found = self.context_cli("search", "--project", "p", "board", "listens")
        self.assertEqual([("7701" in l, l.endswith(" · superseded by def567")) for l in found],
                         [(True, False), (False, True)], found)

    def test_a_loser_from_the_core(self):
        self.settle(loser_in_core=True)

    def test_a_loser_already_archived(self):
        self.settle(loser_in_core=False)


class SeededPairTest(Aged):
    def test_it_is_not_asked_before_a_run_had_its_evidence(self):
        pid = self.pid_of(LOSER, WINNER)
        self.answers({pid: UNPROVEN})
        os.environ["TC_DREAM_SETTLE"] = "0"   # the nights between the merge and the watched run
        self.night()
        self.night()
        self.assertEqual(list(self.pairs()), [pid])
        self.assertEqual((self.table.opened, self.model_saw()), ([], [[], []]))

        os.environ["TC_DREAM_SETTLE"] = "1"
        self.night(mode="exit1", rc=1)   # the run had the evidence and judged nothing
        self.assertEqual((self.table.opened, self.model_saw()[-1]), ([], [pid]))
        self.answers({})   # and one whose report leaves the pair out
        self.night()
        self.assertEqual((self.table.opened, self.model_saw()[-1]), ([], [pid]))

        self.answers({pid: UNPROVEN})
        self.night()
        self.assertEqual([q["key"] for q in self.table.opened], [f"memory:{pid}"])
        self.assertEqual(self.seen_at_open[0][1][-1], [pid])   # asked after a run that was shown the pair


if __name__ == "__main__":
    unittest.main()
