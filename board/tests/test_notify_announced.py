# tier: fast
"""notify: a finished plan is announced once, also across board restarts. A restart is a new Notifier on the same store file."""
import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import notify  # noqa: E402

P = "2026-12-22-engine-step-table"
TEXT = f"{P} · 3/3 done"
NONE = {"name": "", "active": False, "done": 0, "total": 0}


class Base(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.root = Path(td.name) / "repo"
        self.plans = self.root / "docs" / "superpowers" / "plans"
        self.plans.mkdir(parents=True)
        for name in (P, "other"):
            (self.plans / f"{name}.md").write_text("# plan\n")
        self.store = Path(td.name) / "state" / "plans-announced.json"
        self.t = 1000.0
        self.sent = []
        self.start()

    def start(self, store=None, sinks=None):
        self.n = notify.Notifier(enabled=False, sinks=[self.sent.append] if sinks is None else sinks, now=lambda: self.t,
                                 store=store or self.store)

    def plan(self, done, total=3, active=True, name=P, file=None):
        return {"name": name, "active": active, "done": done, "total": total, "file": file or str(self.plans / f"{name}.md")}

    def see(self, *plans):
        """One overview per plan, each past RATE_S; the plan_done texts of all of them."""
        out = []
        for p in plans:
            self.t += notify.RATE_S + 1
            ov = {"projects": [{"project": "p", "path": str(self.root), "plan": p}]}
            out += [e["text"] for e in self.n.observe(ov) if e["kind"] == "plan_done"]
        return out

    def names(self):
        return [r["name"] for r in json.loads(self.store.read_text())["plans"]]

    def cases(self):
        """The recon's three ways to a repeat: what the overviews show after a restart."""
        return {"finished live list after another plan": (self.plan(1, name="other"), self.plan(3)),
                "finished live list after none": (NONE, self.plan(3)),
                "stale file after an unrelated open list": (self.plan(0, total=2), self.plan(3, active=False))}


class RestartTest(Base):
    # mutation: start with an empty set in place of load_announced -> each case posts again
    def test_an_announced_plan_stays_silent_after_a_restart(self):
        for case, seen in self.cases().items():
            with self.subTest(case):
                self.store.unlink(missing_ok=True)
                self.start()
                self.assertEqual(self.see(NONE, self.plan(2), self.plan(3)), [TEXT])
                self.start()
                self.assertEqual(self.see(*seen), [])

    # mutation: treat every plan as announced -> []
    def test_a_plan_not_announced_before_posts_once(self):
        for case, seen in self.cases().items():
            with self.subTest(case):
                self.store.unlink(missing_ok=True)
                self.start()
                self.assertEqual(self.see(*seen, NONE, *seen), [TEXT])
                self.start()
                self.assertEqual(self.see(*seen), [])

    # mutation: save only announced events, not the plans finished at first sight -> the last overview posts
    def test_a_plan_finished_at_first_sight_is_remembered_too(self):
        self.assertEqual(self.see(self.plan(3, active=False)), [])
        self.start()
        self.assertEqual(self.see(NONE, self.plan(3)), [])

    # mutation: key by name alone -> []
    def test_the_same_name_in_another_project_posts(self):
        self.see(NONE, self.plan(3))
        self.start()
        self.t += notify.RATE_S + 1
        for p in (NONE, self.plan(3)):
            events = self.n.observe({"projects": [{"project": "q", "path": str(self.root), "plan": p}]})
        self.assertEqual([e["project"] for e in events], ["q"])


class StoreTest(Base):
    # mutation: save after the sinks -> the sink finds no file
    def test_the_name_is_on_disk_before_the_post_goes_out(self):
        seen = []
        self.start(sinks=[lambda ev: seen.append(self.names())])
        self.see(NONE, self.plan(3))
        self.assertEqual(seen, [[P]])

    # mutation: let the error through -> an exception from Notifier()
    def test_a_missing_or_broken_file_counts_as_empty(self):
        self.store.parent.mkdir(parents=True)
        for text in (None, "", "{", "[]", "3", '{"plans": 3}', '{"plans": null}', '{"plans": [3, null, {}, {"project": "p"}]}', "\xff"):
            with self.subTest(text=text):
                self.store.unlink(missing_ok=True)
                if text is not None:
                    self.store.write_bytes(text.encode("latin-1"))
                self.start()
                self.assertEqual(self.see(NONE, self.plan(3)), [TEXT])
                self.assertEqual(self.names(), [P])

    # mutation: drop the _plan_exists filter -> "gone" stays
    def test_entries_of_plans_whose_file_is_gone_are_removed_at_load(self):
        tree = self.root / ".claude" / "worktrees" / "w" / "plan.md"
        tree.parent.mkdir(parents=True)
        tree.write_text("# plan\n")
        self.see(NONE, self.plan(3), self.plan(3, name="gone"), self.plan(3, name="plan", file=str(tree)))
        self.assertEqual(self.names(), [P, "gone", "plan"])
        self.start()
        self.see(NONE, self.plan(3, name="other"))
        self.assertEqual(self.names(), [P, "other", "plan"])

    # mutation: look only at the stored path -> the merged plan is dropped and posts again
    def test_a_plan_whose_worktree_is_gone_counts_when_the_repo_has_it(self):
        self.see(NONE, self.plan(3, file=str(self.root / ".claude/worktrees/w/docs/superpowers/plans" / f"{P}.md")))
        self.start()
        self.assertEqual(self.see(NONE, self.plan(3)), [])

    # mutation: let the OSError out of observe -> the post is lost
    def test_a_store_that_cannot_be_written_still_posts(self):
        blocker = self.root / "file"
        blocker.write_text("")
        self.start(store=blocker / "plans-announced.json")
        with contextlib.redirect_stderr(io.StringIO()) as err:
            self.assertEqual(self.see(NONE, self.plan(3)), [TEXT])
        self.assertIn("announced plans not saved", err.getvalue())

    # mutation: write on every overview -> the mtime moves
    def test_nothing_new_writes_nothing(self):
        self.see(NONE, self.plan(3))
        os.utime(self.store, (1, 1))
        self.see(NONE, self.plan(3), NONE)
        self.assertEqual(self.store.stat().st_mtime, 1)


class PathTest(Base):
    def test_the_file_is_in_the_persistent_state_dir(self):
        with mock.patch.dict(os.environ, {"TC_STATE": "/x"}):
            self.assertEqual(notify.announced_path(), Path("/x/plans-announced.json"))
        with mock.patch.dict(os.environ, {"HOME": "/h"}):
            os.environ.pop("TC_STATE", None)
            self.assertEqual(notify.announced_path(), Path("/h/.local/state/agent-board/plans-announced.json"))

    # mutation: give Notifier a default store -> a file under the fake home
    def test_a_notifier_without_a_store_writes_nothing(self):
        with tempfile.TemporaryDirectory() as home, mock.patch.dict(os.environ, {"HOME": home, "TC_STATE": home}):
            self.n = notify.Notifier(enabled=False, sinks=[], now=lambda: self.t)
            self.assertEqual(self.see(NONE, self.plan(3)), [TEXT])
            self.assertEqual(list(Path(home).rglob("*")), [])


if __name__ == "__main__":
    unittest.main()
