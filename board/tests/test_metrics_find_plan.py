import os, re, subprocess, sys, tempfile, unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import metrics  # noqa: E402

ENV = {**os.environ, "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_SYSTEM": "/dev/null"}
SPEC = "docs/superpowers/specs/2026-01-01-thing-design.md"
PLANS = "docs/superpowers/plans"


def _reference_find_plan(repo, spec):
    # oracle: the algorithm before this task, kept to compare answers
    core = metrics._spec_core(spec)
    sources = []
    for f in sorted((Path(repo) / "docs/superpowers/plans").glob("*.md")):
        sources.append(("", str(f.relative_to(repo)), f.read_text()))
    rc, refs = metrics._git_try(repo, "for-each-ref", "--format=%(refname)", "refs/heads")
    for ref in refs.split() if rc == 0 else []:
        rc, names = metrics._git_try(repo, "ls-tree", "--name-only", ref, "docs/superpowers/plans/")
        for n in names.split() if rc == 0 else []:
            if n.endswith(".md"):
                rc, text = metrics._git_try(repo, "show", f"{ref}:{n}")
                if rc == 0:
                    sources.append((ref, n, text))
    part = re.search(r"#part-(\d+)$", spec)
    hits = []
    for ref, path, text in sources:
        for line in text.splitlines()[:40]:
            if "**Spec:**" in line and core in line:
                named = re.search(r"part-?(\d+)", Path(path).name)
                if part and named and named.group(1) != part.group(1):
                    break
                hits.append((ref, path, text, spec in line, bool(part and named)))
                break
    if not hits:
        return None
    hits.sort(key=lambda h: (not h[3], not h[4], h[0] != ""))
    ref, path, text = hits[0][:3]
    return path, text, ref or None


def plan_text(spec=SPEC, extra=""):
    return f"# Plan\n\n**Spec:** `{spec}`\n{extra}\n"


class Repo:
    def __init__(self, root):
        self.root = Path(root)
        self.git("init", "-q", "-b", "main")
        self.commit("init", {"README": "x"})

    def git(self, *a):
        return subprocess.run(["git", "-C", str(self.root), "-c", "user.name=t", "-c", "user.email=t@t", *a],
                              check=True, capture_output=True, text=True, env=ENV).stdout

    def write(self, rel, text):
        p = self.root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)

    def commit(self, msg, files):
        for rel, text in files.items():
            self.write(rel, text)
        self.git("add", "--", *files)
        self.git("commit", "-q", "-m", msg)

    def branch(self, name, files, base="main"):
        self.git("checkout", "-q", "-b", name, base)
        self.commit(name, files)
        self.git("checkout", "-q", "main")


class FindPlanTest(unittest.TestCase):
    def setUp(self):
        self._env = mock.patch.dict(os.environ, ENV)
        self._env.start()
        self.addCleanup(self._env.stop)
        metrics._PLAN_MEMO.clear() if hasattr(metrics, "_PLAN_MEMO") else None
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.r = Repo(self.tmp.name)

    def same(self, spec):
        got = metrics.find_plan(str(self.r.root), spec)
        self.assertEqual(got, _reference_find_plan(str(self.r.root), spec), spec)
        return got

    def test_same_answers_as_the_old_algorithm(self):
        r = self.r
        wt = f"{PLANS}/a-wt.md"
        r.write(wt, plan_text("docs/superpowers/specs/wt-design.md"))
        r.branch("b1", {f"{PLANS}/b-only.md": plan_text("docs/superpowers/specs/br-design.md"),
                        f"{PLANS}/both.md": plan_text("docs/superpowers/specs/both-design.md"),
                        f"{PLANS}/dup.md": plan_text("docs/superpowers/specs/dup-design.md", "one")})
        r.branch("b2", {f"{PLANS}/dup.md": plan_text("docs/superpowers/specs/dup-design.md", "two")})
        r.write(f"{PLANS}/both.md", plan_text("docs/superpowers/specs/both-design.md"))
        core = "docs/superpowers/specs/p-design.md"
        r.write(f"{PLANS}/p-part-1.md", plan_text(core + "#part-1"))
        r.write(f"{PLANS}/p-part2.md", plan_text(core + "#part-2"))
        self.assertEqual(self.same("docs/superpowers/specs/wt-design.md")[2], None)
        self.assertEqual(self.same("docs/superpowers/specs/br-design.md")[2], "refs/heads/b1")
        self.assertEqual(self.same("docs/superpowers/specs/both-design.md")[2], None)
        self.assertEqual(self.same(core + "#part-2")[0], f"{PLANS}/p-part2.md")
        self.assertEqual(self.same(core + "#part-1")[0], f"{PLANS}/p-part-1.md")
        self.assertIsNone(self.same("docs/superpowers/specs/nobody-design.md"))
        order = [l.split()[0] for l in r.git("for-each-ref", "--format=%(refname)", "refs/heads").splitlines()]
        want = next(x for x in order if x in ("refs/heads/b1", "refs/heads/b2"))
        self.assertEqual(self.same("docs/superpowers/specs/dup-design.md")[2], want)

    def test_two_parts_of_one_spec_in_one_process_each_find_their_own_plan(self):
        core = "docs/superpowers/specs/q-design.md"
        self.r.branch("b1", {f"{PLANS}/q-part-1.md": plan_text(core + "#part-1"),
                             f"{PLANS}/q-part-2.md": plan_text(core + "#part-2")})
        a = metrics.find_plan(str(self.r.root), core + "#part-1")
        b = metrics.find_plan(str(self.r.root), core + "#part-2")
        self.assertEqual((a[0], b[0]), (f"{PLANS}/q-part-1.md", f"{PLANS}/q-part-2.md"))

    def _counted(self, fn):
        calls = []
        real_popen = subprocess.Popen   # subprocess.run launches through Popen: count there, once per process

        def popen(*a, **k):
            calls.append(a[0]); return real_popen(*a, **k)
        with mock.patch.object(metrics.subprocess, "Popen", popen):
            out = fn()
        return out, calls

    def test_git_processes_are_bounded(self):
        for i in range(4):
            self.r.branch(f"b{i}", {f"{PLANS}/b{i}-{j}.md": plan_text(f"docs/superpowers/specs/s{i}-{j}-design.md") for j in range(30)})
        out, calls = self._counted(lambda: metrics.find_plan(str(self.r.root), "docs/superpowers/specs/s3-29-design.md"))
        self.assertEqual(out[2], "refs/heads/b3")
        self.assertLessEqual(len(calls), 2 * 5 + 1, calls[:3])  # 4 branches + main

    def test_a_second_call_reads_no_blobs(self):
        self.r.branch("b1", {f"{PLANS}/x.md": plan_text()})
        metrics.find_plan(str(self.r.root), SPEC)
        out, calls = self._counted(lambda: metrics.find_plan(str(self.r.root), SPEC))
        self.assertEqual(out[2], "refs/heads/b1")
        self.assertEqual(len(calls), 1)
        self.assertIn("for-each-ref", calls[0])

    def test_a_moved_branch_tip_is_read_again(self):
        self.r.branch("b1", {f"{PLANS}/x.md": plan_text()})
        self.assertEqual(metrics.find_plan(str(self.r.root), SPEC)[0], f"{PLANS}/x.md")
        other = "docs/superpowers/specs/new-design.md"
        self.assertIsNone(metrics.find_plan(str(self.r.root), other))
        self.r.git("checkout", "-q", "b1")
        self.r.commit("more", {f"{PLANS}/y.md": plan_text(other)})
        self.r.git("checkout", "-q", "main")
        self.assertEqual(metrics.find_plan(str(self.r.root), other)[0], f"{PLANS}/y.md")


if __name__ == "__main__":
    unittest.main()
