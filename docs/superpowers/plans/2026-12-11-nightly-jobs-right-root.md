# Nightly Jobs Use the Right Repo Root Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** dream and discover read the project's own repo (a grouped `_web-*` board terminal no longer wins the live-session lookup), discover survives a ~600 s first-request stall and keeps partial output on timeout, and a read-only tool finds wrong stored roots and the context entries a wrong-root dream run archived as stale.

**Architecture:** One-line rule in the shared `dream.live_session_root()` (both jobs call it through `dream.resolve_root`). `discover.RANK_TIMEOUT` goes to 900 and `dream._kill_group` returns the output it reaps, which discover saves. A new `board/root_repair.py` (`roots`, `fix-root`, `list`, `restore`) carries goals 2 and 4; the plan only runs its read-only commands against live state and writes the result to a notes file. All writes to live state are lead-run after the merge (below).

**Tech Stack:** Python 3 stdlib (`unittest`, `subprocess`), git, zsh for the Verify lines.

**Spec:** `docs/superpowers/specs/2026-12-11-nightly-jobs-right-root-design.md` (approved by the user on Discord 2026-12-11). Evidence: `.claude/reports/disc-recon.disc.md`.

**How this plan is run:** engine, tasks in array order. No task edits `engine/lib/engine/hold.js` or `claude/worker.md`. No task writes live state: Task 4 only reads it (`~/.local/state/agent-board/context`, `…/discover`, the user's repos under `~`) and writes a notes file in the worktree.

**Lead-run after the merge (NOT a plan task; the engine must not run it):**

1. Nothing to restart: dream and discover start `board/*.py` fresh each night from the main checkout.
2. Re-run the list on merged `main` (state moves every night): `python3 board/root_repair.py roots` and `python3 board/root_repair.py list`. Compare with `docs/superpowers/notes/2026-12-11-wrong-root-repair-list.md`.
3. agent-board, this project (spec goal 4 allows it without asking): `python3 board/root_repair.py fix-root agent-board --root /Users/francisco.ruiz/agent-board`, then `python3 board/root_repair.py restore agent-board --root /Users/francisco.ruiz/agent-board` (at planning time the list had no agent-board entry to restore; `agent-board.dream.json` stored `/Users/francisco.ruiz/interiors`).
4. Every other project (usbank-infra at planning time): send the user that project's rows from the notes file (stored roots marked OTHER, and the restorable entries). **Only after the user says yes**: `python3 board/root_repair.py fix-root usbank-infra --root /Users/francisco.ruiz/usbank-infra`, then `python3 board/root_repair.py restore usbank-infra --root /Users/francisco.ruiz/usbank-infra`. Without a yes, change nothing for that project.
5. `python3 board/root_repair.py roots`: every line shows `own` (or only the projects the user declined show `OTHER`).
6. Optional, not in the spec: the wrong-repo keys in `discover/agent-board.json` and `discover/usbank-infra.json` `reported` (recon §2) still skew the yield figures; leave them unless the user asks.

**Planner's assumptions** (the spec leaves these to the builder):

1. "The project's registered path": there is no project registry; a root belongs to project P when the name of its main checkout is P (`relay.main_checkout`), the rule the ideas/context key comes from (`improve.project_name`). A linked worktree of P's repo counts as P's; `fix-root` stores the main checkout.
2. Which runs used a wrong root: `run.json` does not record the root, so a dream run counts as wrong-root when a path in its `inputs/missing-files.txt` existed in the right root's first-parent `HEAD` commit at the run's time. On live state this marks exactly agent-board `20261205-0501` and `20261211-0334` and usbank-infra `20261209-0610`, and no right-root run (checked by hand for every run dir of six projects). usbank-infra `20261208-0330` is not wrong-root: its 3 missing paths are not on usbank-infra's main.
3. "Archived as stale or missing": only entries with the ` · stale: … gone` mark, archived on a wrong-root run's day. The 12-05 and 12-11 agent-board runs archived entries without a stale mark (size condensing; spec non-goal), so they are not listed.
4. Restore puts the entry back at the end of its section, without its archive suffixes, under the context lock; it never deletes and never edits other lines. A core pushed over 8 KB is left to the nightly condense (a printed note).
5. Partial discover output on timeout is saved (`model-output.txt`, and the new `model-stderr.txt`), not parsed: a cut-off JSON envelope has no result to rank. The night stays a `model timeout` failure. No `API_TIMEOUT_MS` change (recon's option; not in the spec).

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-11-nightly-jobs-right-root-design.md", "base": "71080295328b09c820d294859ff33958699345a1",
 "depends_on": [],
 "writes": [
  {"path": "board/dream.py", "mode": "modify"},
  {"path": "board/tests/test_dream.py", "mode": "modify"},
  {"path": "board/discover.py", "mode": "modify"},
  {"path": "board/tests/test_discover.py", "mode": "modify"},
  {"path": "board/root_repair.py", "mode": "create"},
  {"path": "board/tests/test_root_repair.py", "mode": "create"},
  {"path": "docs/superpowers/notes/2026-12-11-wrong-root-repair-list.md", "mode": "create"}],
 "reads": ["board/context.py", "board/dream_check.py", "board/dream_paths.py", "board/discover_post.py", "board/relay.py",
  "board/tc_env.py", "board/paneclass.py", ".claude/reports/disc-recon.disc.md"],
 "produces": ["live_session_root skips _web-* sessions", "discover RANK_TIMEOUT 900 with partial output", "board/root_repair.py", "wrong-root repair list"],
 "consumes": [],
 "tests": ["board/tests/test_dream.py", "board/tests/test_discover.py", "board/tests/test_root_repair.py"]}
```

## Global Constraints

- A `_web-*` session is skipped by its **name** prefix `_web-` only; background sessions (`@tc_bg`) stay skipped as today; the group-or-name match is unchanged (spec Approach A; B, exact name, rejected).
- `discover.RANK_TIMEOUT = 900` (spec goal 3). `dream.TIMEOUT` stays 900.
- No job falls back to the stored root because the live root "looks wrong" (spec anti-goal); `resolve_root`'s order (live session, stored root, `--root`) is unchanged.
- No plan task writes `~/.local/state/agent-board/**` or any repo other than this worktree. Another project's context or state changes only after the user's yes, in the lead-run steps above (spec goal 4, anti-goal).
- Commit steps end with the attribution trailer your harness specifies.

**User decisions (already made):**
- "skip `_web-*` in `live_session_root()`" (spec, Approach A, chosen).
- "Another project's context (usbank-infra) is changed only after the user sees the list and says yes" (spec goal 4).
- discover timeout 600 s → 900 s, keep partial output (spec goal 3).

## Review Focus

1. Only a `_web-*` session is live for the project (the user's own session closed): the lookup must return None and fall back to the stored root / `--root`, not to the web terminal's folder — Task 1 `test_only_a_web_terminal_session_falls_back_to_root_flag`.
2. A timeout before the model wrote anything: still `model timeout`, an empty `model-output.txt`, no crash on `None` output — Task 2 `test_timeout`.
3. `fix-root` or `restore` given another project's repo (the very mistake being repaired) must refuse with exit 2 and change nothing — Task 3 `test_fix_root_refuses_another_projects_repo`, `test_restore_refuses_another_projects_repo`.
4. A right-root run whose stale entry's file came back later (agent-board 11-20 `test-context-size-guard.sh`) must not be listed or restored — Task 3 `test_wrong_root_runs`, `test_candidates_are_stale_entries_of_wrong_root_runs` ("old stale").
5. Running `restore` twice, or after the user restored by hand: no duplicate lines — Task 3 `test_restore_twice_is_a_noop`.

---

### Task 1: `live_session_root()` skips `_web-*` sessions

**Goal:** A grouped `_web-*` board terminal never decides a project's repo root for dream or discover.

**Files:**
- Modify: `board/dream.py` (`live_session_root`, ~60-78)
- Test: `board/tests/test_dream.py` (class `SkipTest`, after `test_root_from_live_tmux_session_first` ~226-234)

**Acceptance Criteria:**
- [ ] A fake tmux listing `_web-1\tp\t<other repo>` before `p\tp\t<repo>`: `dream.live_session_root("p")` returns `<repo>`.
- [ ] A fake tmux listing only `_web-1\tp\t<other repo>`: `live_session_root("p")` is None and `dream run p --root <repo>` stores `<repo>` in `p.dream.json`.
- [ ] Every existing `board/tests/test_dream.py` test still passes.

**Verify:** `python3 -m unittest board.tests.test_dream` → last line `OK`

**Steps:**

- [ ] **Step 1: Write the failing tests.** In `board/tests/test_dream.py`, class `SkipTest`, directly after the method `test_root_from_live_tmux_session_first` (it ends with `self.assertEqual(self.dj()["root"], str(other.resolve()))`), add:

```python
    def test_web_terminal_session_is_skipped(self):
        """A grouped _web-* session sorts first and may sit in another repo: the project's own session wins."""
        other = self.tmp / "other"
        self.make_repo(other)
        fake = self.tmp / "tmux"
        fake.write_text(f"#!/bin/sh\nprintf '_web-1\\tp\\t{other}\\t\\np\\tp\\t{self.repo}\\t\\n'\n")
        fake.chmod(0o755)
        os.environ["TC_TMUX"] = str(fake)
        self.assertEqual(dream.live_session_root("p"), str(self.repo.resolve()))

    def test_only_a_web_terminal_session_falls_back_to_root_flag(self):
        other = self.tmp / "other"
        self.make_repo(other)
        fake = self.tmp / "tmux"
        fake.write_text(f"#!/bin/sh\nprintf '_web-1\\tp\\t{other}\\t\\n'\n")
        fake.chmod(0o755)
        os.environ["TC_TMUX"] = str(fake)
        self.assertIsNone(dream.live_session_root("p"))
        self.run_dream()   # --root points at self.repo
        self.assertEqual(self.dj()["root"], str(self.repo.resolve()))
```

- [ ] **Step 2: Run them, expect FAIL.** `python3 -m unittest board.tests.test_dream -k web_terminal` → both fail: the first with `…/other' != '…/repo'`, the second with `'…/other' is not None` (the mutation for both is the current code, which does not skip `_web-`).

- [ ] **Step 3: Implement.** In `board/dream.py` `live_session_root`, replace the docstring and the skip test:

```python
def live_session_root(project):
    """The repo of the live tmux session whose group or name is `project` (not a background one, not a board web
    terminal `_web-*`), else None."""
```

```python
        if bg or name.startswith("_web-") or (group or name) != project or not path:
            continue   # _web-* sessions are the board's web terminals: grouped with a project, started in any folder
```

(the replaced line was `        if bg or (group or name) != project or not path:` followed by `            continue`).

- [ ] **Step 4: Run the Verify command.** `python3 -m unittest board.tests.test_dream` → `OK`.

- [ ] **Step 5: Commit.** `git add board/dream.py board/tests/test_dream.py` then `git commit -m "fix(dream): live root lookup skips _web-* board terminals" -- board/dream.py board/tests/test_dream.py`, message ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/dream.py", "board/tests/test_dream.py"], "verifyCommand": "python3 -m unittest board.tests.test_dream", "acceptanceCriteria": ["fake tmux with _web-1 (other repo) before p (repo): live_session_root('p') returns repo", "only a _web-1 line: live_session_root('p') is None and dream run --root repo stores repo", "all existing test_dream tests pass"], "modelTier": "mechanical"}
```

---

### Task 2: discover waits 900 s and keeps partial output on timeout

**Goal:** discover's model call survives one ~600 s first-request stall, and a timed-out call leaves whatever the model wrote (stdout and stderr) in the run dir.

**Files:**
- Modify: `board/dream.py` (`_kill_group`, ~185-209: return the reaped output)
- Modify: `board/discover.py` (`RANK_TIMEOUT` line 24; new `_save_output` before `run_model`; `run_model` ~125-146)
- Test: `board/tests/test_discover.py` (`fake_claude` ~92-111, `RankTest.test_timeout` ~221)

**Acceptance Criteria:**
- [ ] `discover.RANK_TIMEOUT == 900`.
- [ ] A fake model that writes `partial-out` to stdout and `partial-err` to stderr, then sleeps past the timeout: `rank` returns `"model timeout"`, `model-output.txt` is `partial-out`, `model-stderr.txt` is `partial-err`, no `rank.json`.
- [ ] A fake model that writes nothing and times out: `model timeout`, `model-output.txt` exists and is empty.
- [ ] A successful call also writes `model-stderr.txt`.
- [ ] `dream._kill_group` returns `(stdout, stderr)`; dream's own tests still pass.

**Verify:** `python3 -m unittest board.tests.test_discover board.tests.test_dream` → last line `OK`

**Steps:**

- [ ] **Step 1: Write the failing tests.** In `board/tests/test_discover.py`, `fake_claude`'s script: after the two lines

```python
if mode == "sleep":
    time.sleep(30)
```

add

```python
if mode == "partial":
    sys.stdout.write("partial-out"); sys.stdout.flush()
    sys.stderr.write("partial-err"); sys.stderr.flush()
    time.sleep(30)
```

Replace `RankTest.test_timeout` with:

```python
    def test_timeout(self):
        r = self.run_rank("{}", mode="sleep", timeout=1)
        self.assertEqual(r[0], "model timeout")
        self.assertFalse((self.run_dir / "rank.json").exists())
        self.assertEqual((self.run_dir / "model-output.txt").read_text(), "")   # nothing written yet: an empty file

    def test_timeout_keeps_partial_output(self):
        r = self.run_rank("{}", mode="partial", timeout=1)
        self.assertEqual(r[0], "model timeout")
        self.assertEqual((self.run_dir / "model-output.txt").read_text(), "partial-out")
        self.assertEqual((self.run_dir / "model-stderr.txt").read_text(), "partial-err")
        self.assertFalse((self.run_dir / "rank.json").exists())

    def test_stderr_saved_on_success(self):
        self.run_rank(json.dumps({"items": [item()]}))
        self.assertTrue((self.run_dir / "model-stderr.txt").is_file())
        self.assertIn('"is_error": false', (self.run_dir / "model-output.txt").read_text())

    def test_rank_timeout_is_900(self):
        self.assertEqual(D.RANK_TIMEOUT, 900)
```

- [ ] **Step 2: Run them, expect FAIL.** `python3 -m unittest board.tests.test_discover -k timeout -k stderr` → `test_timeout` and `test_timeout_keeps_partial_output` fail with `FileNotFoundError … model-output.txt` (today nothing is saved on timeout: that is the mutation), `test_stderr_saved_on_success` fails on `model-stderr.txt`, `test_rank_timeout_is_900` with `600 != 900`.

- [ ] **Step 3: `dream._kill_group` returns the output.** In `board/dream.py`, the docstring becomes

```python
    """TERM the child's process group, give the leader a short grace, then KILL the group whether or not the leader
    is still alive (a grandchild may ignore TERM and hold the pipes), and reap with a bound: never hangs the night.
    Returns (stdout, stderr) read so far, including what an earlier timed-out communicate() buffered; ("", "") when
    the reap itself timed out."""
```

and its last `try` block becomes

```python
    try:
        out, err = proc.communicate(timeout=REAP)
        return out or "", err or ""
    except subprocess.TimeoutExpired:
        proc.kill()
        for f in (proc.stdout, proc.stderr, proc.stdin):
            try:
                f and f.close()
            except OSError:
                pass
        return "", ""
```

(Probe, run by the planner on Python 3.14.7: after `communicate(timeout=1)` raised, `killpg` + `communicate(timeout=5)` returned `('partial-out', 'partial-err')`, the text written before the timeout.) dream's `run_model` ignores the return value; leave it as is.

- [ ] **Step 4: discover.** In `board/discover.py`: `RANK_TIMEOUT = 600` becomes

```python
RANK_TIMEOUT = 900   # one ~600 s first-request stall plus a normal call (spec 2026-12-11-nightly-jobs-right-root)
```

Add before `def run_model(run_dir, prompt):`

```python
def _save_output(run_dir, out, err):
    """model-output.txt (stdout) and model-stderr.txt in the run dir, also after a timeout (whatever the model wrote)."""
    try:
        (Path(run_dir) / "model-output.txt").write_text(out or "")
        (Path(run_dir) / "model-stderr.txt").write_text(err or "")
    except OSError:
        pass
```

In `run_model`, replace

```python
    except subprocess.TimeoutExpired:
        dream._kill_group(proc)
        return "model timeout", None, {}
    try:
        (Path(run_dir) / "model-output.txt").write_text(out or "")
    except OSError:
        pass
```

with

```python
    except subprocess.TimeoutExpired:
        out, err = dream._kill_group(proc)
        _save_output(run_dir, out, err)
        return "model timeout", None, {}
    _save_output(run_dir, out, err)
```

- [ ] **Step 5: Run the Verify command.** `python3 -m unittest board.tests.test_discover board.tests.test_dream` → `OK` (about 45 s).

- [ ] **Step 6: Commit.** `git add board/dream.py board/discover.py board/tests/test_discover.py` then `git commit -m "fix(discover): 900 s model timeout, keep partial output" -- board/dream.py board/discover.py board/tests/test_discover.py`, message ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/dream.py", "board/discover.py", "board/tests/test_discover.py"], "verifyCommand": "python3 -m unittest board.tests.test_discover board.tests.test_dream", "acceptanceCriteria": ["discover.RANK_TIMEOUT == 900", "partial fake model timing out: model timeout, model-output.txt == partial-out, model-stderr.txt == partial-err, no rank.json", "silent fake model timing out: model timeout and an empty model-output.txt", "successful call also writes model-stderr.txt", "dream._kill_group returns (stdout, stderr); test_dream passes"], "modelTier": "mechanical"}
```

---

### Task 3: `board/root_repair.py`: wrong stored roots and wrong-root archive entries

**Goal:** One command module that lists every stored root with whether it is the project's own (`roots`), corrects one project's stored roots (`fix-root`), lists the entries a wrong-root dream run archived as stale (`list`, Markdown), and moves the restorable ones back to the core (`restore`).

**Files:**
- Create: `board/root_repair.py`
- Test: `board/tests/test_root_repair.py`

**Acceptance Criteria:**
- [ ] `owns(p, root)` is True exactly when `root`'s main checkout is named `p` (a linked worktree of it counts); `roots` prints `project\tfile\troot\town|OTHER\tsuggested` for every `<p>.dream.json` and `discover/<p>.json`.
- [ ] `fix-root p --root <own repo>` sets `root` in both files and keeps their other keys; given a worktree it stores the main checkout; given another project's repo it exits 2, prints `is not p's repo`, changes nothing; it creates no missing state file.
- [ ] `wrong_root_runs` counts a run only when a path its `missing-files.txt` lists existed in the right root's first-parent HEAD commit at the run time (fixture: 20261205-0501 yes, 20261120-0300 no).
- [ ] `list` shows, per project: right root, wrong-root runs, and a table `| entry | archived | run | cited path | exists now |` of stale-marked entries archived on a wrong-root run's day only (not size-condensed ones, not a right-root run's), and changes no file.
- [ ] `restore` moves back exactly the listed entries whose every cited file exists, to the end of their own section, without archive suffixes, removes them from the archive, refuses another project's repo (exit 2), and is a no-op the second time.

**Verify:** `python3 -m unittest board.tests.test_root_repair` → `Ran 26 tests` … `OK`

**Steps:**

- [ ] **Step 1: Write the tests.** Create `board/tests/test_root_repair.py` with exactly:

```python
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
import root_repair as R  # noqa: E402

ARCH = """# p: archived agent context

## Map
- kept fact (files: a.txt) · 2026-12-01 · archived 2026-12-05 · stale: a.txt gone
- truly gone (files: gone.txt) · 2026-12-01 · archived 2026-12-05 · stale: gone.txt gone

## How to run
- size-condensed (files: b.txt) · 2026-12-01 · archived 2026-12-05
- second fact (files: c.txt) · 2026-12-01 · archived 2026-12-05 · stale: c.txt gone

## Gotchas
- old stale (files: c.txt) · 2026-11-01 · archived 2026-11-20 · stale: c.txt gone

## Decisions
"""

CORE = """# p: shared agent context
Last curated: 2026-12-10

## Map
- live fact (files: a.txt) · 2026-12-10

## How to run

## Gotchas

## Decisions
"""


def git_repo(d):
    d.mkdir(parents=True)
    subprocess.run(["git", "init", "-q", str(d)], check=True, capture_output=True)
    return d


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.t = Path(self.tmp.name).resolve()
        self.ctx = self.t / "ctx"
        self.ctx.mkdir()
        self.state = self.t / "state"
        (self.state / "discover").mkdir(parents=True)
        self.home = self.t / "home"
        self.home.mkdir()
        p = mock.patch.dict(os.environ, {"TC_CONTEXT_DIR": str(self.ctx), "TC_STATE": str(self.state),
                                         "HOME": str(self.home), "TC_TMUX": "/nonexistent/tmux"})
        p.start()
        self.addCleanup(p.stop)
        self.own = git_repo(self.t / "repos" / "p")
        self.other = git_repo(self.t / "repos" / "interiors")

    def write_state(self, dream_root, discover_root):
        (self.ctx / "p.dream.json").write_text(json.dumps({"root": str(dream_root), "failures": 0}))
        (self.state / "discover" / "p.json").write_text(json.dumps({"root": str(discover_root), "failures": 0,
                                                                     "posts": {}, "reported": {}}))

    def cli(self, *argv):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            rc = R.main(list(argv))
        return rc, out.getvalue(), err.getvalue()


class RootsTest(Base):
    def test_owns_by_main_checkout_name(self):
        self.assertTrue(R.owns("p", self.own))
        self.assertFalse(R.owns("p", self.other))
        self.assertFalse(R.owns("p", self.t / "nope"))
        self.assertFalse(R.owns("p", None))

    def test_worktree_of_own_repo_is_own(self):
        subprocess.run(["git", "-C", str(self.own), "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q",
                        "--allow-empty", "-m", "i"], check=True, capture_output=True)
        wt = self.own / ".claude" / "worktrees" / "x"
        subprocess.run(["git", "-C", str(self.own), "worktree", "add", "-q", str(wt)], check=True, capture_output=True)
        self.assertTrue(R.owns("p", wt))

    def test_stored_roots_flags_other_repo(self):
        self.write_state(self.other, self.own)
        rows = R.stored_roots()
        self.assertEqual([(r["project"], Path(r["file"]).name, r["own"]) for r in rows],
                         [("p", "p.dream.json", False), ("p", "p.json", True)])

    def test_suggest_prefers_an_owned_stored_root(self):
        self.write_state(self.other, self.own)
        self.assertEqual(R.suggest("p"), str(self.own))

    def test_suggest_falls_back_to_home_project_dir(self):
        self.write_state(self.other, self.other)
        self.assertIsNone(R.suggest("p"))
        git_repo(self.home / "p")
        self.assertEqual(R.suggest("p"), str((self.home / "p").resolve()))

    def test_roots_cli_prints_other_and_suggestion(self):
        self.write_state(self.other, self.own)
        rc, out, _ = self.cli("roots")
        self.assertEqual(rc, 0)
        lines = sorted(out.splitlines())
        self.assertEqual(lines, sorted([f"p\t{self.state}/discover/p.json\t{self.own}\town\t{self.own}",
                                        f"p\t{self.ctx}/p.dream.json\t{self.other}\tOTHER\t{self.own}"]))


class FixRootTest(Base):
    def test_fix_root_rewrites_both_files_and_keeps_other_keys(self):
        self.write_state(self.other, self.other)
        rc, out, _ = self.cli("fix-root", "p", "--root", str(self.own))
        self.assertEqual(rc, 0)
        dj = json.loads((self.ctx / "p.dream.json").read_text())
        dc = json.loads((self.state / "discover" / "p.json").read_text())
        self.assertEqual((dj["root"], dj["failures"]), (str(self.own), 0))
        self.assertEqual((dc["root"], dc["posts"]), (str(self.own), {}))
        self.assertEqual(out.count("root = "), 2)

    def test_fix_root_refuses_another_projects_repo(self):
        """Mutation: drop the owns() check in fix_root -> this test fails (the file gets the interiors root)."""
        self.write_state(self.other, self.other)
        before = (self.ctx / "p.dream.json").read_text()
        rc, _, err = self.cli("fix-root", "p", "--root", str(self.other))
        self.assertEqual(rc, 2)
        self.assertIn("is not p's repo", err)
        self.assertEqual((self.ctx / "p.dream.json").read_text(), before)

    def test_fix_root_with_a_worktree_path_stores_the_main_checkout(self):
        """Mutation: store Path(root).resolve() instead of the main checkout -> the worktree path is stored."""
        subprocess.run(["git", "-C", str(self.own), "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q",
                        "--allow-empty", "-m", "i"], check=True, capture_output=True)
        wt = self.own / ".claude" / "worktrees" / "x"
        subprocess.run(["git", "-C", str(self.own), "worktree", "add", "-q", str(wt)], check=True, capture_output=True)
        self.write_state(self.other, self.other)
        rc, _, _ = self.cli("fix-root", "p", "--root", str(wt))
        self.assertEqual(rc, 0)
        self.assertEqual(json.loads((self.ctx / "p.dream.json").read_text())["root"], str(self.own))

    def test_fix_root_creates_no_missing_file(self):
        (self.ctx / "p.dream.json").write_text(json.dumps({"root": str(self.other)}))
        self.cli("fix-root", "p", "--root", str(self.own))
        self.assertFalse((self.state / "discover" / "p.json").exists())


def commit(repo, when, *files):
    """Commit `files` (created with content x) at `when` (author and committer date, local time)."""
    for f in files:
        (repo / f).write_text("x\n")
    env = dict(os.environ, GIT_AUTHOR_DATE=when, GIT_COMMITTER_DATE=when)
    for c in (["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", when]):
        subprocess.run(["git", "-C", str(repo), *c], check=True, capture_output=True, env=env)


class ListTest(Base):
    """Repo p: x.txt committed 2026-11-01, a/b/c.txt committed 2026-12-01. Run 20261120-0300 listed c.txt missing (it
    did not exist yet: a right-root run). Run 20261205-0501 listed a.txt, c.txt and gone.txt missing although a.txt and
    c.txt existed: a wrong-root run."""
    def setUp(self):
        super().setUp()
        commit(self.own, "2026-11-01T00:00:00", "x.txt")
        commit(self.own, "2026-12-01T00:00:00", "a.txt", "b.txt", "c.txt")
        (self.ctx / "p.md").write_text(CORE)
        (self.ctx / "p.archive.md").write_text(ARCH)
        for rid, missing in (("20261120-0300", "c.txt\n"), ("20261205-0501", "a.txt\nc.txt\ngone.txt\n")):
            d = self.ctx / "dream" / "p" / rid / "inputs"
            d.mkdir(parents=True)
            (d / "missing-files.txt").write_text(missing)

    def test_wrong_root_runs(self):
        """Mutation: count every run with a non-empty missing list -> 2026-11-20 is listed too."""
        self.assertEqual(R.wrong_root_runs("p", self.own), {"2026-12-05": "20261205-0501"})

    def test_candidates_are_stale_entries_of_wrong_root_runs(self):
        """Mutation: drop the STALE_RE check -> 'size-condensed' is listed; drop the run-day check -> 'old stale' is."""
        rows = R.candidates("p", self.own)
        self.assertEqual([(r["line"].split(" (")[0][2:], r["section"], r["run"]) for r in rows],
                         [("kept fact", "Map", "20261205-0501"), ("truly gone", "Map", "20261205-0501"),
                          ("second fact", "How to run", "20261205-0501")])

    def test_render_table(self):
        md = R.render("p", str(self.own), R.candidates("p", self.own), R.wrong_root_runs("p", self.own))
        self.assertTrue(md.startswith("## p\n\nRight root: `" + str(self.own) + "`\n\nWrong-root dream runs: 20261205-0501\n"))
        self.assertIn("| entry | archived | run | cited path | exists now |", md)
        self.assertIn("| kept fact (files: a.txt) · 2026-12-01 | 2026-12-05 | 20261205-0501 | `a.txt` | yes |", md)
        self.assertIn("| truly gone (files: gone.txt) · 2026-12-01 | 2026-12-05 | 20261205-0501 | `gone.txt` | no |", md)
        self.assertIn("Restorable (every cited file exists): 2 of 3", md)

    def test_render_unknown_root_and_empty(self):
        self.assertIn("Right root unknown: pass --root.", R.render("p", None, [], {}))
        md = R.render("p", str(self.own), [], {})
        self.assertIn("Wrong-root dream runs: none", md)
        self.assertIn("No entry was archived as stale by a wrong-root run.", md)

    def test_list_cli_all_projects_uses_suggestion(self):
        (self.ctx / "p.dream.json").write_text(json.dumps({"root": str(self.own)}))
        rc, out, _ = self.cli("list")
        self.assertEqual(rc, 0)
        self.assertIn(f"Right root: `{self.own}`", out)
        self.assertEqual(out.count("\n## "), 0)
        self.assertEqual(out.count("## p"), 1)

    def test_list_changes_nothing(self):
        self.cli("list", "--project", "p", "--root", str(self.own))
        self.assertEqual((self.ctx / "p.archive.md").read_text(), ARCH)
        self.assertEqual((self.ctx / "p.md").read_text(), CORE)


class RestoreTest(ListTest):
    def test_restore_moves_only_entries_whose_files_exist(self):
        rc, out, _ = self.cli("restore", "p", "--root", str(self.own))
        self.assertEqual(rc, 0)
        self.assertIn("p: 2 restored", out)
        core = (self.ctx / "p.md").read_text()
        arch = (self.ctx / "p.archive.md").read_text()
        self.assertIn("## Map\n- live fact (files: a.txt) · 2026-12-10\n- kept fact (files: a.txt) · 2026-12-01\n", core)
        self.assertIn("## How to run\n- second fact (files: c.txt) · 2026-12-01\n", core)
        self.assertNotIn("kept fact", arch)
        self.assertNotIn("second fact", arch)
        for line in ("truly gone", "size-condensed", "old stale"):
            self.assertIn(line, arch)
            self.assertNotIn(line, core)

    def test_restore_refuses_another_projects_repo(self):
        """Mutation: drop the owns() check in restore -> rc 0, not 2."""
        rc, _, err = self.cli("restore", "p", "--root", str(self.other))
        self.assertEqual(rc, 2)
        self.assertEqual((self.ctx / "p.archive.md").read_text(), ARCH)
        self.assertEqual((self.ctx / "p.md").read_text(), CORE)

    def test_restore_twice_is_a_noop(self):
        self.cli("restore", "p", "--root", str(self.own))
        core, arch = (self.ctx / "p.md").read_text(), (self.ctx / "p.archive.md").read_text()
        rc, out, _ = self.cli("restore", "p", "--root", str(self.own))
        self.assertEqual(rc, 0)
        self.assertIn("p: 0 restored", out)
        self.assertEqual(((self.ctx / "p.md").read_text(), (self.ctx / "p.archive.md").read_text()), (core, arch))

    def test_restore_into_missing_core_uses_skeleton(self):
        (self.ctx / "p.md").unlink()
        self.cli("restore", "p", "--root", str(self.own))
        core = (self.ctx / "p.md").read_text()
        self.assertTrue(core.startswith("# p: shared agent context\n"))
        self.assertIn("- kept fact (files: a.txt) · 2026-12-01", core)


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run them, expect FAIL.** `python3 -m unittest board.tests.test_root_repair` → `ModuleNotFoundError: No module named 'root_repair'`.

- [ ] **Step 3: Implement.** Create `board/root_repair.py` with exactly:

```python
#!/usr/bin/env python3
"""root_repair: stored repo roots that point at another project's repo, and the context entries a wrong-root dream
run archived (spec docs/superpowers/specs/2026-12-11-nightly-jobs-right-root-design.md, goals 2 and 4).

A root belongs to project P when the name of its main checkout is P (the ideas/context key rule, improve.project_name).

  root_repair.py roots                              every stored root: project, file, root, own|OTHER, suggested root
  root_repair.py fix-root <project> --root DIR      set `root` to DIR in <project>.dream.json and discover/<project>.json
  root_repair.py list [--project P] [--root DIR]    Markdown, one table per project: entries a wrong-root dream run
                                                    archived as stale, each cited path checked under the right root
  root_repair.py restore <project> --root DIR       move the listed entries whose cited files all exist under DIR
                                                    back into the core

Tests: board/tests/test_root_repair.py."""
import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import context  # noqa: E402
import discover_post  # noqa: E402
import dream  # noqa: E402
import dream_check  # noqa: E402
import dream_paths as P  # noqa: E402
import relay  # noqa: E402
import tc_env  # noqa: E402

ARCHIVED_RE = re.compile(r" · archived (\d{4}-\d{2}-\d{2})")


def owns(project, root):
    """True when root is a folder whose main checkout is named `project`."""
    if not root or not Path(root).is_dir():
        return False
    return Path(relay.main_checkout(str(Path(root).resolve()))).name == project


def discover_json(project):
    return tc_env.agent_base() / "discover" / f"{project}.json"


def stored_roots():
    """[{"project", "file", "root", "own"}] for every <p>.dream.json and discover/<p>.json, sorted by project then file."""
    out = []
    files = [(f.name[:-len(".dream.json")], f) for f in context.context_dir().glob("*.dream.json")]
    d = tc_env.agent_base() / "discover"
    files += [(f.stem, f) for f in d.glob("*.json")] if d.is_dir() else []
    for project, f in sorted(files, key=lambda x: (x[0], str(x[1]))):
        try:
            root = json.loads(f.read_text()).get("root")
        except (OSError, ValueError, AttributeError):
            root = None
        out.append({"project": project, "file": str(f), "root": root, "own": owns(project, root)})
    return out


def suggest(project):
    """The project's own root: a stored root that it owns, else the live session's, else ~/<project>; None if none owns."""
    cands = [r["root"] for r in stored_roots() if r["project"] == project]
    cands += [dream.live_session_root(project), str(Path.home() / project)]
    for c in cands:
        if owns(project, c):
            return str(Path(c).resolve())
    return None


def fix_root(project, root):
    """Set `root` in each existing state file of `project`; returns the files written. ValueError when root is not its own."""
    if not owns(project, root):
        raise ValueError(f"{root} is not {project}'s repo (its main checkout is not named {project})")
    root = str(Path(relay.main_checkout(str(Path(root).resolve()))).resolve())   # a worktree path stores its repo
    done = []
    if P.dream_json(project).is_file():
        d = P.load(project)
        d["root"] = root
        P.save(project, d)
        done.append(P.dream_json(project))
    if discover_json(project).is_file():
        def put(st):
            st["root"] = root
        discover_post.update(project, put)
        done.append(discover_json(project))
    return done


def _run_time(rid):
    """'YYYY-MM-DD HH:MM' (local, as git --before reads it) from a run id YYYYMMDD-HHMM."""
    return f"{rid[:4]}-{rid[4:6]}-{rid[6:8]} {rid[9:11]}:{rid[11:13]}"


def wrong_root_runs(project, root):
    """{YYYY-MM-DD: run id} of the dream runs that read another repo: a path the run listed in inputs/missing-files.txt
    existed in `root`'s first-parent HEAD commit at the run's time. A run with no commit before it, or an empty list,
    is not counted."""
    out = {}
    base = P.project_dir(project)
    for f in sorted(base.glob("*/inputs/missing-files.txt")) if base.is_dir() else []:
        rid = f.parent.parent.name
        if not re.fullmatch(r"\d{8}-\d{4}", rid):
            continue
        try:
            missing = {l.strip() for l in f.read_text().splitlines() if l.strip()}
        except OSError:
            continue
        c = subprocess.run(["git", "-C", str(root), "rev-list", "--first-parent", "-1", f"--before={_run_time(rid)}", "HEAD"],
                           capture_output=True, text=True)
        sha = c.stdout.strip()
        if c.returncode != 0 or not sha or not missing:
            continue
        t = subprocess.run(["git", "-C", str(root), "ls-tree", "-r", "--name-only", sha], capture_output=True, text=True)
        if t.returncode == 0 and missing & set(t.stdout.splitlines()):
            out[rid[:4] + "-" + rid[4:6] + "-" + rid[6:8]] = rid
    return out


def candidates(project, root):
    """Archived entries marked stale by a wrong-root run (archived on that run's day):
    [{"section", "line", "archived", "run", "files": [sorted cited paths]}] in archive order."""
    a = context.archive_path(project)
    if not a.is_file():
        return []
    runs = wrong_root_runs(project, root)
    out = []
    for section, line in dream_check.parse(a.read_text())[0]:
        m = ARCHIVED_RE.search(line)
        if not m or m.group(1) not in runs or not dream_check.STALE_RE.search(line):
            continue
        out.append({"section": section, "line": line, "archived": m.group(1), "run": runs[m.group(1)],
                    "files": sorted(dream_check.files_of(line) - {"none"})})
    return out


def exists(root, f):
    p = Path(os.path.expanduser(f))
    return (p if p.is_absolute() else Path(root) / p).exists()


def restorable(row, root):
    return bool(row["files"]) and all(exists(root, f) for f in row["files"])


def _cell(text, n=90):
    t = text.replace("|", "\\|")
    return t if len(t) <= n else t[:n - 1] + "…"


def render(project, root, rows, runs):
    """One Markdown section: `## <project>`, the right root, the wrong-root runs (wrong_root_runs), then a table with
    one row per cited path."""
    out = [f"## {project}", ""]
    if root is None:
        return "\n".join(out + ["Right root unknown: pass --root.", ""])
    out += [f"Right root: `{root}`", "", f"Wrong-root dream runs: {', '.join(sorted(runs.values())) or 'none'}", ""]
    if not rows:
        return "\n".join(out + ["No entry was archived as stale by a wrong-root run.", ""])
    out += ["| entry | archived | run | cited path | exists now |", "|---|---|---|---|---|"]
    n = 0
    for r in rows:
        entry = _cell(dream_check.base(r["line"])[2:])
        for f in r["files"] or ["(none)"]:
            ok = f != "(none)" and exists(root, f)
            out.append(f"| {entry} | {r['archived']} | {r['run']} | `{f}` | {'yes' if ok else 'no'} |")
        n += restorable(r, root)
    out += ["", f"Restorable (every cited file exists): {n} of {len(rows)}", ""]
    return "\n".join(out)


def restore(project, root):
    """Move every restorable candidate from the archive back to the end of its section in the core, without its
    archive suffixes. Returns the restored core lines. ValueError when root is not the project's own."""
    if not owns(project, root):
        raise ValueError(f"{root} is not {project}'s repo (its main checkout is not named {project})")
    rows = [r for r in candidates(project, root) if restorable(r, root)]
    if not rows:
        return []
    with context.locked(project) as core_p:
        arch_p = context.archive_path(project)
        core = core_p.read_text() if core_p.is_file() else ""
        if not core.strip():
            core = context.skeleton(project)
        arch = arch_p.read_text()
        back = [(r["section"], dream_check.base(r["line"])) for r in rows]
        core = context.append_missing(core, back)
        drop = {r["line"] for r in rows}
        arch = "".join(l for l in arch.splitlines(keepends=True) if l.rstrip("\n") not in drop)
        for p, text in ((core_p, core), (arch_p, arch)):
            tmp = p.with_name(f".{p.name}.tmp")
            tmp.write_text(text)
            os.replace(tmp, p)
    return [line for _, line in back]


def main(argv=None):
    ap = argparse.ArgumentParser(prog="root_repair")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("roots")
    f = sub.add_parser("fix-root")
    f.add_argument("project")
    f.add_argument("--root", required=True)
    li = sub.add_parser("list")
    li.add_argument("--project")
    li.add_argument("--root")
    r = sub.add_parser("restore")
    r.add_argument("project")
    r.add_argument("--root", required=True)
    a = ap.parse_args(argv)
    try:
        if a.cmd == "roots":
            for x in stored_roots():
                print(f"{x['project']}\t{x['file']}\t{x['root']}\t{'own' if x['own'] else 'OTHER'}\t{suggest(x['project'])}")
        elif a.cmd == "fix-root":
            for p in fix_root(a.project, a.root):
                print(f"root_repair: {p}: root = {json.loads(p.read_text())['root']}")
        elif a.cmd == "list":
            if a.root and not a.project:
                ap.error("--root needs --project")
            names = [a.project] if a.project else sorted(p.name[:-len(".archive.md")]
                                                         for p in context.context_dir().glob("*.archive.md"))
            for n in names:
                root = str(Path(a.root).resolve()) if a.root else suggest(n)
                print(render(n, root, candidates(n, root), wrong_root_runs(n, root)) if root else render(n, None, [], {}))
        else:
            lines = restore(a.project, a.root)
            for line in lines:
                print(f"restored: {line}")
            print(f"root_repair: {a.project}: {len(lines)} restored")
            if lines and context.context_path(a.project).stat().st_size > context.CAP:
                print(f"root_repair: core over {context.CAP} bytes, the nightly run will condense it")
        return 0
    except ValueError as e:
        print(f"root_repair: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
```

`chmod +x board/root_repair.py`.

- [ ] **Step 4: Mutation checks (RED for the guards).** Run each, expect the named test to FAIL, then undo the edit:
  - delete the two `owns()` lines at the top of `fix_root` → `-k test_fix_root_refuses` fails;
  - delete the two `owns()` lines at the top of `restore` → `-k test_restore_refuses` fails (`0 != 2`);
  - in `wrong_root_runs` replace `if t.returncode == 0 and missing & set(t.stdout.splitlines()):` with `if True:` → `-k test_wrong_root_runs` fails;
  - in `candidates` delete ` or not dream_check.STALE_RE.search(line)` → `-k test_candidates` fails;
  - in `fix_root` store `str(Path(root).resolve())` → `-k worktree_path` fails.

  (The planner ran all five against this exact code: each failed as stated.)

- [ ] **Step 5: Run the Verify command.** `python3 -m unittest board.tests.test_root_repair` → `Ran 26 tests`, `OK`.

- [ ] **Step 6: Commit.** `git add board/root_repair.py board/tests/test_root_repair.py` then `git commit -m "feat(board): root_repair finds wrong stored roots and wrong-root archive entries" -- board/root_repair.py board/tests/test_root_repair.py`, message ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["board/root_repair.py", "board/tests/test_root_repair.py"], "verifyCommand": "python3 -m unittest board.tests.test_root_repair", "acceptanceCriteria": ["owns() by main checkout name, worktrees included; roots prints project, file, root, own|OTHER, suggested", "fix-root writes both files keeping other keys, stores the main checkout for a worktree, refuses another project's repo with exit 2 and no change, creates no missing file", "wrong_root_runs: missing path existed in the right root's first-parent commit at run time", "list: stale entries of wrong-root runs only, Markdown table, no file changed", "restore: only fully existing entries, back to their section without suffixes, refuses another repo, second run is a no-op"], "modelTier": "mechanical"}
```

---

### Task 4: Wrong-root repair list from live state (read-only)

**Goal:** `docs/superpowers/notes/2026-12-11-wrong-root-repair-list.md` holds every stored root (own or OTHER, with the suggested root) and, per project, the entries a wrong-root run archived as stale, read from the user's live state without changing it, for the lead to show the user.

**Files:**
- Create: `docs/superpowers/notes/2026-12-11-wrong-root-repair-list.md`
- Read: `board/root_repair.py` (Task 3); live `~/.local/state/agent-board/context/`, `~/.local/state/agent-board/discover/`, the repos under `~`

**Acceptance Criteria:**
- [ ] Three `## ` sections: `## Stored roots`, `## Repair list`, `## Lead-run steps after merge`.
- [ ] The Stored roots table has one row per line of `python3 board/root_repair.py roots` (10 at planning time), each `own` or `OTHER`.
- [ ] The Repair list has one `### <project>` per `<project>.archive.md` in the live context dir, `### usbank-infra` among them.
- [ ] Real-state check: at planning time the list showed usbank-infra `.dream.json` and `discover/usbank-infra.json` as OTHER (suggested `/Users/francisco.ruiz/usbank-infra`), agent-board `.dream.json` as OTHER, and usbank-infra's two 2026-12-09 gotchas (`terraform/.gitlab-ci-tf.yml`, `mkdocs.yml`) as restorable; if the live result differs, the report says how.
- [ ] No live state file changed: `ls -l` of the context and discover dirs before and after shows the same sizes and times.

**Verify:** `f=docs/superpowers/notes/2026-12-11-wrong-root-repair-list.md; echo "h2=$(grep -c '^## ' $f) h3=$(grep -c '^### ' $f) roots=$(grep -cE '\| (own|OTHER) \| `' $f) usbank=$(grep -c '^### usbank-infra$' $f)"` → `h2=3 h3=5 roots=10 usbank=1` at planning time (h3 = number of live `*.archive.md`; roots = number of `roots` lines)

**Steps:**

- [ ] **Step 1: Snapshot.** `ls -lT ~/.local/state/agent-board/context ~/.local/state/agent-board/discover > "${TMPDIR:-/tmp}/rr-before.txt"`.

- [ ] **Step 2: Generate.** From the worktree root, run this with zsh (the agents' shell). It runs only `roots` and `list`, which read:

```zsh
f=docs/superpowers/notes/2026-12-11-wrong-root-repair-list.md
rr=(env -u TC_STATE -u TC_CONTEXT_DIR python3 board/root_repair.py)
{
  print -r -- "# Wrong-root repair list"
  print -r -- ""
  print -r -- "Generated $(date '+%Y-%m-%d %H:%M') from live state, read-only (\`board/root_repair.py roots\` and \`list\`). Spec: docs/superpowers/specs/2026-12-11-nightly-jobs-right-root-design.md, goals 2 and 4. Nothing here has been changed yet."
  print -r -- ""
  print -r -- "## Stored roots"
  print -r -- ""
  print -r -- "| project | file | stored root | own | suggested root |"
  print -r -- "|---|---|---|---|---|"
  "${rr[@]}" roots | awk -F'\t' '{printf "| %s | `%s` | `%s` | %s | `%s` |\n", $1, $2, $3, $4, $5}'
  print -r -- ""
  print -r -- "## Repair list"
  print -r -- ""
  print -r -- "Entries a wrong-root dream run archived as stale; restore moves back only those whose every cited file exists under the right root."
  print -r -- ""
  "${rr[@]}" list | sed 's/^## /### /'
  print -r -- "## Lead-run steps after merge"
  print -r -- ""
  print -r -- "1. agent-board (this project; no yes needed): for each agent-board row marked OTHER above, \`python3 board/root_repair.py fix-root agent-board --root <suggested root>\`, then \`python3 board/root_repair.py restore agent-board --root <suggested root>\`."
  print -r -- "2. Every other project with an OTHER row or a restorable entry (usbank-infra at least): show the user its rows from this file. Only after the user's yes: \`fix-root <project> --root <suggested root>\`, then \`restore <project> --root <suggested root>\`."
  print -r -- "3. \`python3 board/root_repair.py roots\`: every line ends in \`own\`."
} > $f
```

- [ ] **Step 3: Check nothing changed.** `ls -lT ~/.local/state/agent-board/context ~/.local/state/agent-board/discover | diff "${TMPDIR:-/tmp}/rr-before.txt" -` → no output. (A nightly run that happens to land in between shows up here; say so in the report rather than retrying.)

- [ ] **Step 4: Run the Verify command** and compare with the planning-time values; read the file once and confirm the Acceptance Criteria's real-state rows.

- [ ] **Step 5: Commit.** `git add docs/superpowers/notes/2026-12-11-wrong-root-repair-list.md` then `git commit -m "docs(notes): wrong-root repair list" -- docs/superpowers/notes/2026-12-11-wrong-root-repair-list.md`, message ending with the attribution trailer your harness specifies.

```json:metadata
{"files": ["docs/superpowers/notes/2026-12-11-wrong-root-repair-list.md"], "verifyCommand": "f=docs/superpowers/notes/2026-12-11-wrong-root-repair-list.md; echo \"h2=$(grep -c '^## ' $f) h3=$(grep -c '^### ' $f) roots=$(grep -cE '\\| (own|OTHER) \\| `' $f) usbank=$(grep -c '^### usbank-infra$' $f)\"", "acceptanceCriteria": ["three ## sections: Stored roots, Repair list, Lead-run steps after merge", "one stored-roots row per roots line, each own or OTHER", "one ### per live archive file, usbank-infra included", "real state: usbank-infra both roots OTHER, agent-board dream.json OTHER, usbank-infra 2 restorable 2026-12-09 gotchas, or the report explains the difference", "no live state file changed (ls -lT before/after identical)"], "modelTier": "mechanical"}
```
