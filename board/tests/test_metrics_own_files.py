"""Own files: the paths a spec's own commits changed, without work merged or rebased in from main.
Every case runs real git in a temp repo; `base` is the ORIGINAL fork point, where the plain
`git diff base..head` also lists the target's files."""
import subprocess, sys, tempfile, unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import metrics  # noqa: E402

REPO = HERE.parent


class Repo:
    def __init__(self, d):
        self.dir = d
        self.git("init", "-q", "-b", "main")
        for k, v in (("user.email", "t@t"), ("user.name", "t"), ("commit.gpgsign", "false"), ("core.hooksPath", "/dev/null")):
            self.git("config", k, v)

    def git(self, *a):
        return subprocess.run(["git", "-C", str(self.dir), *a], check=True, capture_output=True, text=True).stdout.strip()

    def commit(self, rel, text="x\n"):
        """Write one file and commit it; returns the commit sha."""
        p = self.dir / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)
        self.git("add", "-A")
        self.git("commit", "-q", "-m", rel)
        return self.git("rev-parse", "HEAD")

    def merge(self, branch):
        self.git("merge", "-q", "--no-ff", "--no-edit", branch)
        return self.git("rev-parse", "HEAD")


class OwnFilesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.r = Repo(Path(tmp.name))
        self.fork = self.r.commit("root.txt")

    def both(self, base, head):
        """The own set, asserted equal through _numstat (the caller) and _own_files."""
        touched = metrics._numstat(self.r.dir, base, head)[0]
        own = metrics._own_files(self.r.dir, base, head)
        self.assertEqual(touched, own)
        return own

    def midway(self):
        r = self.r
        r.git("checkout", "-q", "-b", "b")
        r.commit("a.txt")
        r.git("checkout", "-q", "main")
        r.commit("m1.txt", "1\n2\n3\n")
        r.git("checkout", "-q", "b")
        r.merge("main")
        head = r.commit("b.txt")
        r.git("checkout", "-q", "main")
        r.commit("m2.txt")
        r.merge("b")
        return head

    def test_merged_midway_excludes_the_targets_files(self):
        # mutation: the plain diff base..head -> m1.txt joins the set
        head = self.midway()
        self.assertEqual(self.both(self.fork, head), {"a.txt", "b.txt"})

    def test_lines_count_only_the_own_paths(self):
        # mutation: sum every numstat row -> 5 (m1.txt adds 3)
        head = self.midway()
        self.assertEqual(metrics._numstat(self.r.dir, self.fork, head)[1], 2)

    def test_rebased_branch_with_the_pre_rebase_base(self):
        # mutation: the plain diff -> m1.txt joins the set
        r = self.r
        r.git("checkout", "-q", "-b", "b")
        r.commit("a.txt")
        r.git("checkout", "-q", "main")
        r.commit("m1.txt")
        r.git("checkout", "-q", "b")
        r.git("rebase", "-q", "main")
        head = r.commit("b.txt")
        self.assertEqual(self.both(self.fork, head), {"a.txt", "b.txt"})

    def test_branch_on_an_unmerged_branch_merged_after_it(self):
        # mutation: the plain diff, or target = current main's ^1 search dropped -> q.txt joins, or the set empties
        r = self.r
        r.git("checkout", "-q", "-b", "q")
        r.commit("q.txt")
        r.git("checkout", "-q", "-b", "b")
        head = r.commit("b.txt")
        r.git("checkout", "-q", "main")
        r.merge("q")
        r.commit("later.txt")
        r.merge("b")
        r.commit("after.txt")
        self.assertEqual(self.both(self.fork, head), {"b.txt"})

    def test_fast_forwarded_run_keeps_its_files(self):
        # mutation: exclude ^main for every head -> the set empties (head sits on main's own line)
        r = self.r
        r.git("checkout", "-q", "-b", "b")
        r.commit("a.txt")
        head = r.commit("b.txt")
        r.git("checkout", "-q", "main")
        r.git("merge", "-q", "--ff-only", "b")
        r.commit("after.txt")
        self.assertEqual(self.both(self.fork, head), {"a.txt", "b.txt"})

    def test_docs_superpowers_paths_are_never_own(self):
        r = self.r
        r.git("checkout", "-q", "-b", "b")
        r.commit("docs/superpowers/plans/p.md")
        head = r.commit("a.txt")
        self.assertEqual(self.both(self.fork, head), {"a.txt"})

    def test_unknown_commit_gives_none(self):
        self.assertIsNone(metrics._own_files(self.r.dir, self.fork, "0" * 40))
        self.assertIsNone(metrics._numstat(self.r.dir, self.fork, "0" * 40))


def _has(sha):
    return subprocess.run(["git", "-C", str(REPO), "cat-file", "-e", sha + "^{commit}"], capture_output=True).returncode == 0


class RealStateTest(unittest.TestCase):
    """stall-watch in this repo: branched from an unmerged branch, merged later by c1a28bb, `merge: null` recorded."""
    BASE, HEAD, MERGE = "6cdfc626", "e6fd5e42", "c1a28bb"

    @unittest.skipUnless(all(_has(s) for s in ("6cdfc626", "e6fd5e42", "c1a28bb")), "stall-watch commits are not in this clone")
    def test_stall_watch_has_its_17_files(self):
        own = metrics._own_files(REPO, self.BASE, self.HEAD)
        out = subprocess.run(["git", "-C", str(REPO), "log", "--no-merges", "--name-only", "--format=",
                              f"{self.BASE}..{self.HEAD}", f"^{self.MERGE}^1"], check=True, capture_output=True, text=True).stdout
        probe = {p for p in out.splitlines() if p and not p.startswith("docs/superpowers/")}
        self.assertEqual(own, probe)
        self.assertEqual(len(own), 17)


if __name__ == "__main__":
    unittest.main()
