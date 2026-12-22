# S3 a Rule Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every rule in `claude/orchestrator.md`, `claude/worker.md` and six lead skills has a row in one inventory with a new home or a stated reason, and the new homes (`claude/thinker.md`, `claude/helper.md`, an on-demand `lessons` skill) exist next to today's lead. Nothing is deleted.

**Architecture:** One inventory doc (`docs/superpowers/specs/s3-inventory.md`), one row per block of each source file as it stood at e00daecb, written in bounded slices (one task per source or half source). A unittest (`tools/tests/test_s3_inventory.py`) enforces that every block has exactly one row and every Home is a valid destination whose heading exists in the destination file. The thinker, helper and lessons files are then written from the rows that name them, so a rule cannot be homed to a file that lacks it. A last task counts, summarises and switches the completeness check on.

**Tech Stack:** Markdown, Python 3 `unittest` (standard library), zsh for Verify commands.

**Spec:** `docs/superpowers/specs/2026-12-15-s3-thinking-threads-design.md`, section "S3 a: the rule migration (deletes nothing)", with Constraints, "Decisions after the builder check" and "Left to the builder" as they apply to part a. S3 b and S3 c are out of scope.

**How this plan is run:** by the engine (`runner: engine`, integration `mr`, push true), on base e00daecb (S1, S2, S4 c and quiet pings merged). Each task's `.tasks.json` description is its whole brief: the inventory tasks carry the Inventory-rows procedure inline. No task edits a path in `docs/superpowers/improve/protected.txt`, so no task is `PROTECTED FILE:` or LEAD-RUN: the sources are only read, and the new files are unprotected paths.

```json:manifest
{
 "spec": "docs/superpowers/specs/2026-12-15-s3-thinking-threads-design.md",
 "base": "e00daecb29ceff5562b0f101a7b1a214cd3f0a86",
 "depends_on": [
  {
   "spec": "docs/superpowers/specs/2026-12-04-s1-engine-owns-panes-design.md",
   "kind": "hard"
  },
  {
   "spec": "docs/superpowers/specs/2026-12-07-s2-lean-engine-jobs-design.md",
   "kind": "hard"
  }
 ],
 "writes": [
  {
   "path": "tools/tests/test_s3_inventory.py",
   "mode": "create"
  },
  {
   "path": "docs/superpowers/specs/s3-inventory.md",
   "mode": "create"
  },
  {
   "path": "claude/thinker.md",
   "mode": "create"
  },
  {
   "path": "claude/helper.md",
   "mode": "create"
  },
  {
   "path": "claude/plugin/skills/lessons/SKILL.md",
   "mode": "create"
  }
 ],
 "reads": [
  "claude/orchestrator.md",
  "claude/worker.md",
  "claude/plugin/skills/handoff/SKILL.md",
  "claude/plugin/skills/queue-mode/SKILL.md",
  "claude/plugin/skills/resume-lead/SKILL.md",
  "claude/plugin/skills/engine-queue/SKILL.md",
  "claude/plugin/skills/remote-discord/SKILL.md",
  "claude/plugin/skills/tmux-orchestrator/SKILL.md",
  "claude/jobs/implement.md",
  "claude/jobs/review.md",
  "claude/jobs/diagnose.md",
  "engine/test/job_rules.test.js",
  "docs/superpowers/specs/2026-12-15-s4-a-discord-formatter-design.md"
 ],
 "produces": [
  "s3-inventory",
  "thinker-rules",
  "helper-rules",
  "lessons-skill"
 ],
 "consumes": [
  "claude-jobs-rule-files"
 ],
 "tests": [
  "tools/tests/test_s3_inventory.py"
 ]
}
```

## Global Constraints

- S3 a deletes nothing and edits no existing file except the files this plan creates. `claude/orchestrator.md`, `claude/worker.md`, the six lead skills (`handoff`, `queue-mode`, `resume-lead`, `engine-queue`, `remote-discord`, `tmux-orchestrator`), `claude/plugin/hooks/**` and `claude/jobs/*` are read only: `claude/jobs/*.md` is capped at 2048 bytes each and pinned to exactly three files by `engine/test/job_rules.test.js`, and `implement.md` has about 130 bytes of room, so a rule the jobs files do not already say is homed to `lessons`, not added there.
- Run every command from the worktree root. Commit only the task's own paths (`git add <paths>`, `git commit -- <paths>`); end each message with the attribution trailer your harness specifies. No whole-tree git operation.
- Size targets: `claude/thinker.md` 8192 bytes and `claude/helper.md` 3072 bytes, enforced by `test_new_files_stay_in_their_size_targets`. Overflow moves to the `lessons` skill with its inventory row re-homed; nothing is dropped.
- The Source column's line numbers refer to commit e00daecb; the test reads the sources with `git show e00daecb:<path>` and falls back to the working copy only when that commit is missing. So later edits to the sources do not break the test; S3 c re-checks drift.
- Metric definitions: "block" is defined once, by `units()` in `tools/tests/test_s3_inventory.py`; "row" is one table line whose first cell is `<path>:<line>` and which has exactly four cells.
- The dependency list the spec states (S1, S2 merged) holds at the base; `claude/jobs/` exists there.

**User decisions (already made):**
- The user (2026-12-15): "At most 3 active thinkers. A thinker idle for more than 1 hour (the prompt-cache window) parks itself".
- Approach A, chosen by the user: S3 a migrates the rules and deletes nothing; S3 b builds threads next to today's lead; S3 c deletes only after real use and the user's go.
- Thinkers get read-only helpers, option B (2026-12-15). Inside a thread the words are `park` and `reopen`.
- `helper.md` replaces the program's `teammate.md`.

## Inventory rows (the procedure every inventory task follows)

**Inventory rows (how every inventory task works).**
Rows go into `docs/superpowers/specs/s3-inventory.md` as a new section `## <source path>` (a second half of a split source: `## <source path> (continued)`), a table with the header `| Source | Rule | Encodes | Home |`, a separator line, then one row per block in source order. A block is what `units()` in `tools/tests/test_s3_inventory.py` returns for the source as it was at commit e00daecb: a heading, a bullet or numbered item, or the first line of a paragraph (front matter and code fences are skipped). List your blocks with line numbers with `python3 -B -c "import sys; sys.path.insert(0,'tools/tests'); import test_s3_inventory as t; [print(n, x[:110]) for n,x in t.units(t.source_text('<PATH>')) if <LO> <= n <= <HI>]"`, filling in the path and the line range, and read the source slice with Read (offset and limit). A bullet's continuation lines are part of its block.
- Source: `<path>:<line>` with the full repo path and the block's first line, e.g. `claude/worker.md:56`.
- Rule: the rule in one line, your own words, at most 160 characters. Never put the character `|` in any cell.
- Encodes: the failure or decision behind the rule: a short sha with a subject fragment (find it with `git log -S'<a distinctive phrase from the line>' --format='%h %s' -- <path> | tail -1`; `/Users/francisco.ruiz/agent-board/.claude/reports/recon-s3.md` lists many shas, read it if it exists), a note path, or the word `unknown`. Never empty. One `git log -S` per distinct rule, not per heading.
- Home: exactly one of
  - `thinker § <heading>`: `claude/thinker.md` (a thread's thinker: brainstorming and spec writing, Discord reply rules, park and reopen, starting and shutting down read-only helpers, hands-off list, lessons any session needs). Default headings: `Brainstorm and write the spec`, `Discord replies`, `Park and reopen`, `Helpers`, `Hands off`, `Processes and git`, `Reports and final messages`, `Observer rules`.
  - `helper § <heading>`: `claude/helper.md` (a read-only helper: never edits, reports by message, never asks the user). Default headings: `Read only`, `Report by message`, `Never ask the user`, `Processes and git`, `Final message`.
  - `lessons § <heading>`: the on-demand skill `claude/plugin/skills/lessons/SKILL.md`, for a rule that guards against a real failure and fits no other home, and for thinker rules that overflow 8 KB. Default headings: `Starting and restarting sessions`, `Shell and git hazards`, `Tests and builds`, `Engine and holds`, `Discord`, `Teams and tmux`, `Plans and reviews`.
  - `jobs/implement § <heading>` (also `jobs/review`, `jobs/diagnose`): only where that file already says the rule today; its heading as it stands (implement: `The work`, `Git`, `No agents`, `Report`; review: `What to check`, `Findings`, `No agents`, `Report`; diagnose: `Cause first`, `What you may change`, `No agents`, `Report`). This plan does not edit `claude/jobs/*` (each file is capped at 2048 bytes by `engine/test/job_rules.test.js`): a rule they do not yet say goes to `lessons`.
  - `skill:<name> § <heading>`: a skill that stays and already says it (`remote-discord`, `tmux-orchestrator`, `handoff`, `queue-mode`, `resume-lead`, `engine-queue`); the heading must exist in that file now.
  - `engine: <where>`: engine code or config owns it now; name the path.
  - `obsolete because <reason>`: the reason names the mechanism or decision that replaces it (a file, a command, a spec: e.g. "the engine's pane lifecycle in engine/lib/engine/core.js"), at least 10 characters.
  - `open: <question>`: you cannot decide; the user reviews it. Use sparingly and say what decides it.
- A rule that guards against a real failure (an incident, a commit that says so) is never `obsolete` unless the action that failed can no longer happen; when in doubt it goes to `lessons`. A heading row's home is where its section mostly goes, or `obsolete because its blocks are homed row by row below`.
- Thinkers brainstorm and write specs and start read-only helpers; implementing, reviewing, planning, merging and queue running are engine jobs. Rules for teams of implementers, teammate respawn, model tiers for teammates and merge steps therefore are `obsolete because` the engine does it, unless the rule also protects a thinker or helper (e.g. never `pkill`, never `git stash` in a shared checkout).
- Then edit `tools/tests/test_s3_inventory.py`: add the line `DONE["<path>"] = <last line>` below the line `DONE = {}` (or change the number on the existing line for a second half). Do not touch anything else in that file.
- Run the Verify command; fix rows until `rc=0` and the `checked N blocks` line shows the expected N. Commit path-scoped (`git add <paths>`, then `git commit -m "<message>" -- <paths>`); end the message with the attribution trailer your harness specifies.

## Review Focus

- A rule that guards a real failure homed as `obsolete` (the anti-goal "a lesson lost"): rows with an incident sha or a "never" rule must not end `obsolete` unless the failing action is gone (Tasks 2-9 criteria; Task 14 lists every obsolete row for the user).
- A rule homed to a file that lacks it: `test_every_home_is_valid` resolves each `<dest> § <heading>` against the real file once it exists (Tasks 10-12).
- A source block with no row, or a row for a line that is not a block: `test_every_block_has_a_row` and `test_every_row_names_a_block_once` (Task 1; the mutation checks there).
- A `|` typed inside a cell silently shifting columns: `test_rows_have_four_cells` (Task 1).
- Thinker rules that outgrow 8 KB and get cut instead of moved: `test_new_files_stay_in_their_size_targets` plus the "no row dropped" criterion (Task 10).

---

### Task 1: inventory test and skeleton

**Goal:** The inventory doc exists as a skeleton and `tools/tests/test_s3_inventory.py` checks that every block of the eight source files has exactly one row with a valid home.

**Files:**
- Create: `tools/tests/test_s3_inventory.py`
- Create: `docs/superpowers/specs/s3-inventory.md`

**Acceptance Criteria:**
- [ ] `tools/tests/test_s3_inventory.py` has `DONE = {}`, `COMPLETE = False`, the eight sources, the home grammar and seven tests (`test_units_split_blocks`, `test_every_block_has_a_row`, `test_every_row_names_a_block_once`, `test_rows_have_four_cells`, `test_every_home_is_valid`, `test_new_files_stay_in_their_size_targets`, `test_complete`)
- [ ] `docs/superpowers/specs/s3-inventory.md` has the Summary and Startup measurement placeholders
- [ ] Mutation results are reported: a missing row, a stray row, a bad skill heading, a bare home and a pipe inside a cell each fail the named test; the good table passes

**Verify:** `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?` → `rc=0`, and for the inventory tasks the printed `checked N blocks` line

**Steps:**

- [ ] **Step 1: RED.** Run `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?` before the file exists. Expected: `rc=5` (no tests ran).

- [ ] **Step 2: Create `tools/tests/test_s3_inventory.py`** with exactly this content (the test code is complete; copy it):

````python
"""S3 a: every block of the migration sources has a row in the inventory, and every row has a home or a reason."""
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INVENTORY = ROOT / "docs/superpowers/specs/s3-inventory.md"
BASE = "e00daecb"  # the sources are read as they were here; the rows' line numbers refer to this commit
SK = "claude/plugin/skills"
SOURCES = [
    "claude/orchestrator.md",
    "claude/worker.md",
    f"{SK}/handoff/SKILL.md",
    f"{SK}/queue-mode/SKILL.md",
    f"{SK}/resume-lead/SKILL.md",
    f"{SK}/engine-queue/SKILL.md",
    f"{SK}/remote-discord/SKILL.md",
    f"{SK}/tmux-orchestrator/SKILL.md",
]
# Last source line to check, per source: a block that starts at or before it needs a row. Each inventory task raises
# its source's number (one `DONE["<path>"] = <line>` line under `DONE = {}`); COMPLETE flips to True in the last task, when every source must be covered to its end.
DONE = {}
COMPLETE = False
DESTS = {
    "thinker": "claude/thinker.md",
    "helper": "claude/helper.md",
    "lessons": f"{SK}/lessons/SKILL.md",
    "jobs/implement": "claude/jobs/implement.md",
    "jobs/review": "claude/jobs/review.md",
    "jobs/diagnose": "claude/jobs/diagnose.md",
}
for _name in ("handoff", "queue-mode", "resume-lead", "engine-queue", "remote-discord", "tmux-orchestrator"):
    DESTS[f"skill:{_name}"] = f"{SK}/{_name}/SKILL.md"
MAX_BYTES = {"thinker": 8192, "helper": 3072}

HEADING = re.compile(r"^#{1,6}\s")
BULLET = re.compile(r"^\s*(?:[-*]|\d+\.)\s")
ROW_KEY = re.compile(r"^(\S+):(\d+)$")
HOME_DEST = re.compile(r"^(" + "|".join(re.escape(d) for d in DESTS) + r") § (.+)$")
HOME_REASON = re.compile(r"^(?:engine: |obsolete because |open: )(.{10,})$")


def units(text):
    """Return (line number, stripped text) for each block: a heading, a bullet, or a paragraph's first line.
    Front matter and fenced code are skipped; a line that continues a block is not a unit."""
    lines = text.split("\n")
    out, fence, prev_blank, start = [], False, True, 0
    if lines and lines[0] == "---":
        start = lines.index("---", 1) + 1
    for n in range(start, len(lines)):
        line = lines[n]
        if line.lstrip().startswith("```"):
            fence, prev_blank = not fence, False
            continue
        if fence:
            continue
        if not line.strip():
            prev_blank = True
            continue
        if prev_blank or HEADING.match(line) or BULLET.match(line):
            out.append((n + 1, line.strip()))
        prev_blank = False
    return out


def source_text(path):
    done = subprocess.run(["git", "show", f"{BASE}:{path}"], cwd=ROOT, capture_output=True, text=True)
    return done.stdout if done.returncode == 0 else (ROOT / path).read_text()


def read_rows():
    """Return (rows, malformed). A row is (path, line, rule, encodes, home); a table line whose first cell looks like
    path:line but does not have exactly four cells is malformed (a '|' inside a cell does it)."""
    rows, malformed = [], []
    if not INVENTORY.exists():
        return rows, malformed
    for line in INVENTORY.read_text().split("\n"):
        if not line.startswith("|"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        m = ROW_KEY.match(cells[0])
        if not m:
            continue
        if len(cells) != 4 or not all(cells):
            malformed.append(line)
            continue
        rows.append((m.group(1), int(m.group(2)), cells[1], cells[2], cells[3]))
    return rows, malformed


def headings(path):
    return {line.lstrip("#").strip() for line in path.read_text().split("\n") if HEADING.match(line)}


class UnitsSplit(unittest.TestCase):
    def test_units_split_blocks(self):
        text = "---\nname: x\n---\n\n# T\n\nPara one\ncontinues\n\n- b1\n  cont\n- b2\n\n```\n- not a unit\n```\n\n1. n1\n\nPara two\n"
        got = [(n, t) for n, t in units(text)]
        self.assertEqual(got, [(5, "# T"), (7, "Para one"), (10, "- b1"), (12, "- b2"), (18, "1. n1"), (20, "Para two")])


class Inventory(unittest.TestCase):
    def test_every_block_has_a_row(self):
        rows, _ = read_rows()
        have = {(p, n) for p, n, *_ in rows}
        checked, missing = 0, []
        for path, last in DONE.items():
            for n, text in units(source_text(path)):
                if n > last:
                    continue
                checked += 1
                if (path, n) not in have:
                    missing.append(f"{path}:{n} {text[:60]}")
        print(f"checked {checked} blocks")
        if DONE:
            self.assertGreater(checked, 0)
        self.assertEqual(missing, [], f"{len(missing)} blocks have no row")

    def test_every_row_names_a_block_once(self):
        rows, _ = read_rows()
        seen, bad = set(), []
        for path, n, *_ in rows:
            ok = path in SOURCES and n in {u for u, _t in units(source_text(path))} and (path, n) not in seen
            seen.add((path, n))
            if not ok:
                bad.append(f"{path}:{n}")
        self.assertEqual(bad, [])

    def test_rows_have_four_cells(self):
        _, malformed = read_rows()
        self.assertEqual(malformed, [])

    def test_every_home_is_valid(self):
        rows, _ = read_rows()
        bad = []
        for path, n, _rule, _enc, home in rows:
            m = HOME_DEST.match(home)
            if m:
                dest = ROOT / DESTS[m.group(1)]
                if dest.exists() and m.group(2) not in headings(dest):
                    bad.append(f"{path}:{n} no heading '{m.group(2)}' in {DESTS[m.group(1)]}")
            elif not HOME_REASON.match(home):
                bad.append(f"{path}:{n} home '{home[:50]}'")
        self.assertEqual(bad, [])

    def test_new_files_stay_in_their_size_targets(self):
        for name, cap in MAX_BYTES.items():
            f = ROOT / DESTS[name]
            if f.exists():
                self.assertLessEqual(f.stat().st_size, cap, f"{f.name} is over {cap} bytes: move the overflow to the lessons skill")

    def test_complete(self):
        if not COMPLETE:
            self.skipTest("S3 a inventory not complete yet")
        for path in SOURCES:
            self.assertGreaterEqual(DONE.get(path, 0), max(n for n, _t in units(source_text(path))), path)
        for dest in DESTS.values():
            self.assertTrue((ROOT / dest).exists(), dest)


if __name__ == "__main__":
    unittest.main()
````

- [ ] **Step 3: Create `docs/superpowers/specs/s3-inventory.md`** with exactly this content:

````markdown
# S3 inventory: where each rule goes

Spec: `docs/superpowers/specs/2026-12-15-s3-thinking-threads-design.md` (S3 a). Sources are read as of commit e00daecb; the line numbers in the Source column refer to that commit. Nothing is deleted by S3 a: the Home column says where each rule lives after S3 c, or why it ends. The user reviews this table; a row the user rejects blocks only that row's deletion in S3 c. `tools/tests/test_s3_inventory.py` checks that every block of every source has exactly one row and that every Home is valid.

Homes: `thinker § <heading>` (`claude/thinker.md`), `helper § <heading>` (`claude/helper.md`), `lessons § <heading>` (the `agent-board:lessons` skill), `jobs/<kind> § <heading>`, `skill:<name> § <heading>`, `engine: <where>`, `obsolete because <reason>`, `open: <question>`.

## Summary

Pending (written by the last task of the plan).

## Startup measurement

Pending (written by the measurement task).
````

- [ ] **Step 4: GREEN.** Run `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?`. Expected: `checked 0 blocks`, `OK (skipped=1)`, `rc=0`.

- [ ] **Step 5: Mutation checks (run once, report each result).** Run this scratch script (it writes only to a temp dir); each line must print the failing test named, `good` must print `fail: []`:

```zsh
python3 -B - <<'PY'
import sys, unittest, tempfile
sys.path.insert(0, 'tools/tests')
import test_s3_inventory as t
from pathlib import Path
p = "claude/plugin/skills/resume-lead/SKILL.md"
us = t.units(t.source_text(p))
tmp = Path(tempfile.mkdtemp()) / "inv.md"
def run(rows, label):
    tmp.write_text("| Source | Rule | Encodes | Home |\n|---|---|---|---|\n" + "\n".join(rows) + "\n")
    t.INVENTORY = tmp; t.DONE = {p: 100}
    r = unittest.TextTestRunner(verbosity=0, stream=open('/dev/null', 'w')).run(unittest.defaultTestLoader.loadTestsFromTestCase(t.Inventory))
    print(label, "fail:", [str(f[0]).split()[0] for f in r.failures + r.errors])
H = "obsolete because the engine owns resume now"
good = [f"| {p}:{n} | r | e | {H} |" for n, _ in us]
run(good, "good")
run(good[1:], "missing row (test_every_block_has_a_row)")
run(good + [f"| {p}:99 | r | e | {H} |"], "stray row (test_every_row_names_a_block_once)")
run([good[0].replace(H, "skill:remote-discord § Nope")] + good[1:], "bad heading (test_every_home_is_valid)")
run([good[0].replace(H, "lessons")] + good[1:], "bare home (test_every_home_is_valid)")
run([good[0].replace("| e |", "| a | b |")] + good[1:], "pipe in a cell (test_rows_have_four_cells)")
PY
```

- [ ] **Step 6: Commit** `tools/tests/test_s3_inventory.py` and `docs/superpowers/specs/s3-inventory.md` as `test(s3): inventory coverage test and skeleton`. Commit path-scoped (`git add <paths>`, then `git commit -m "<message>" -- <paths>`); end the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["tools/tests/test_s3_inventory.py", "docs/superpowers/specs/s3-inventory.md"], "verifyCommand": "python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?", "acceptanceCriteria": ["`tools/tests/test_s3_inventory.py` has `DONE = {}`, `COMPLETE = False`, the eight sources, the home grammar and seven tests (`test_units_split_blocks`, `test_every_block_has_a_row`, `test_every_row_names_a_block_once`, `test_rows_have_four_cells`, `test_every_home_is_valid`, `test_new_files_stay_in_their_size_targets`, `test_complete`)", "`docs/superpowers/specs/s3-inventory.md` has the Summary and Startup measurement placeholders", "Mutation results are reported: a missing row, a stray row, a bad skill heading, a bare home and a pipe inside a cell each fail the named test; the good table passes"], "modelTier": "mechanical"}
```

### Task 2: inventory orchestrator.md

**Goal:** `docs/superpowers/specs/s3-inventory.md` has one valid row for each of the 58 blocks of `claude/orchestrator.md` (lines 1-178 at commit e00daecb).

**Files:**
- Modify: `docs/superpowers/specs/s3-inventory.md`
- Modify: `tools/tests/test_s3_inventory.py`
- Read: `claude/orchestrator.md`

**Acceptance Criteria:**
- [ ] Every block of `claude/orchestrator.md` from line 1 to 178 has a row (`checked 58 blocks`, `OK`)
- [ ] Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar; no `obsolete` row lacks a named replacing mechanism
- [ ] Rows of the `## Rules` and `## Teammates and workers don't talk to the user` sections that guard a real failure (`pkill`, `git stash`, plain `claude` restart, quoted heredoc, `Never run` Discord access) are homed to `thinker`, `helper` or `lessons`, not `obsolete`

**Verify:** `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?` → `rc=0`, and for the inventory tasks the printed `checked N blocks` line

**Procedure:** the Inventory-rows procedure in Global Constraints.

**Steps:**

- [ ] **Step 1: List the blocks** of `claude/orchestrator.md` from line 1 to 178 with the command in the Inventory-rows procedure (path `claude/orchestrator.md`, `1 <= n <= 178`). Expected: 58 blocks.

- [ ] **Step 2: Read the source slice and write the 58 rows** into `docs/superpowers/specs/s3-inventory.md` under `## claude/orchestrator.md` (the file is 14 KB: read it in two slices), following the Inventory-rows procedure in Global Constraints.

- [ ] **Step 3: Add `DONE["claude/orchestrator.md"] = 178`** to `tools/tests/test_s3_inventory.py` (change the number if the line exists).

- [ ] **Step 4: Verify.** Run `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?`. Expected: `checked 58 blocks`, `OK`, `rc=0`.

- [ ] **Step 5: Commit** `docs/superpowers/specs/s3-inventory.md` and `tools/tests/test_s3_inventory.py` as `docs(s3): inventory rows for orchestrator.md`.

```json:metadata
{"files": ["docs/superpowers/specs/s3-inventory.md", "tools/tests/test_s3_inventory.py"], "verifyCommand": "python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?", "acceptanceCriteria": ["Every block of `claude/orchestrator.md` from line 1 to 178 has a row (`checked 58 blocks`, `OK`)", "Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar; no `obsolete` row lacks a named replacing mechanism", "Rows of the `## Rules` and `## Teammates and workers don't talk to the user` sections that guard a real failure (`pkill`, `git stash`, plain `claude` restart, quoted heredoc, `Never run` Discord access) are homed to `thinker`, `helper` or `lessons`, not `obsolete`"], "modelTier": "standard", "reads": ["claude/orchestrator.md"]}
```

### Task 3: inventory worker.md

**Goal:** `docs/superpowers/specs/s3-inventory.md` has one valid row for each of the 40 blocks of `claude/worker.md` (lines 1-129 at commit e00daecb).

**Files:**
- Modify: `docs/superpowers/specs/s3-inventory.md`
- Modify: `tools/tests/test_s3_inventory.py`
- Read: `claude/worker.md`

**Acceptance Criteria:**
- [ ] Every block of `claude/worker.md` from line 1 to 129 has a row (`checked 98 blocks`, `OK`)
- [ ] Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar; no `obsolete` row lacks a named replacing mechanism
- [ ] The `## If you are a teammate` blocks are homed to `thinker`, `helper`, `lessons` or `obsolete because` with the replacing mechanism; the engine-job lines (`ENGINE_JOB`, no agents, report file) that `claude/jobs/implement.md` already says are homed `jobs/implement § <heading>`

**Verify:** `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?` → `rc=0`, and for the inventory tasks the printed `checked N blocks` line

**Procedure:** the Inventory-rows procedure in Global Constraints.

**Steps:**

- [ ] **Step 1: List the blocks** of `claude/worker.md` from line 1 to 129 with the command in the Inventory-rows procedure (path `claude/worker.md`, `1 <= n <= 129`). Expected: 40 blocks.

- [ ] **Step 2: Read the source slice and write the 40 rows** into `docs/superpowers/specs/s3-inventory.md` under `## claude/worker.md`, following the Inventory-rows procedure in Global Constraints.

- [ ] **Step 3: Add `DONE["claude/worker.md"] = 129`** to `tools/tests/test_s3_inventory.py` (change the number if the line exists).

- [ ] **Step 4: Verify.** Run `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?`. Expected: `checked 98 blocks`, `OK`, `rc=0`.

- [ ] **Step 5: Commit** `docs/superpowers/specs/s3-inventory.md` and `tools/tests/test_s3_inventory.py` as `docs(s3): inventory rows for worker.md`.

```json:metadata
{"files": ["docs/superpowers/specs/s3-inventory.md", "tools/tests/test_s3_inventory.py"], "verifyCommand": "python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?", "acceptanceCriteria": ["Every block of `claude/worker.md` from line 1 to 129 has a row (`checked 98 blocks`, `OK`)", "Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar; no `obsolete` row lacks a named replacing mechanism", "The `## If you are a teammate` blocks are homed to `thinker`, `helper`, `lessons` or `obsolete because` with the replacing mechanism; the engine-job lines (`ENGINE_JOB`, no agents, report file) that `claude/jobs/implement.md` already says are homed `jobs/implement § <heading>`"], "modelTier": "standard", "reads": ["claude/worker.md"]}
```

### Task 4: inventory handoff skill, first half

**Goal:** `docs/superpowers/specs/s3-inventory.md` has one valid row for each of the 32 blocks of `claude/plugin/skills/handoff/SKILL.md` (lines 1-59 at commit e00daecb) (up to the line before `### At a spec boundary (queue mode)`).

**Files:**
- Modify: `docs/superpowers/specs/s3-inventory.md`
- Modify: `tools/tests/test_s3_inventory.py`
- Read: `claude/plugin/skills/handoff/SKILL.md`

**Acceptance Criteria:**
- [ ] Every block of `claude/plugin/skills/handoff/SKILL.md` from line 1 to 59 has a row (`checked 130 blocks`, `OK`)
- [ ] Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar; no `obsolete` row lacks a named replacing mechanism
- [ ] The handoff doc's field list (`Project:`, `Focus:`, next step, team, ideas, shared context, suggested skills) is homed to `thinker § Park and reopen` as the park summary's fields

**Verify:** `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?` → `rc=0`, and for the inventory tasks the printed `checked N blocks` line

**Procedure:** the Inventory-rows procedure in Global Constraints.

**Steps:**

- [ ] **Step 1: List the blocks** of `claude/plugin/skills/handoff/SKILL.md` from line 1 to 59 with the command in the Inventory-rows procedure (path `claude/plugin/skills/handoff/SKILL.md`, `1 <= n <= 59`). Expected: 32 blocks.

- [ ] **Step 2: Read the source slice and write the 32 rows** into `docs/superpowers/specs/s3-inventory.md` under `## claude/plugin/skills/handoff/SKILL.md`, following the Inventory-rows procedure in Global Constraints.

- [ ] **Step 3: Add `DONE["claude/plugin/skills/handoff/SKILL.md"] = 59`** to `tools/tests/test_s3_inventory.py` (change the number if the line exists).

- [ ] **Step 4: Verify.** Run `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?`. Expected: `checked 130 blocks`, `OK`, `rc=0`.

- [ ] **Step 5: Commit** `docs/superpowers/specs/s3-inventory.md` and `tools/tests/test_s3_inventory.py` as `docs(s3): inventory rows for handoff skill, first half`.

```json:metadata
{"files": ["docs/superpowers/specs/s3-inventory.md", "tools/tests/test_s3_inventory.py"], "verifyCommand": "python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?", "acceptanceCriteria": ["Every block of `claude/plugin/skills/handoff/SKILL.md` from line 1 to 59 has a row (`checked 130 blocks`, `OK`)", "Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar; no `obsolete` row lacks a named replacing mechanism", "The handoff doc's field list (`Project:`, `Focus:`, next step, team, ideas, shared context, suggested skills) is homed to `thinker § Park and reopen` as the park summary's fields"], "modelTier": "standard", "reads": ["claude/plugin/skills/handoff/SKILL.md"]}
```

### Task 5: inventory handoff skill, second half

**Goal:** `docs/superpowers/specs/s3-inventory.md` has one valid row for each of the 38 blocks of `claude/plugin/skills/handoff/SKILL.md` (lines 60-138 at commit e00daecb).

**Files:**
- Modify: `docs/superpowers/specs/s3-inventory.md`
- Modify: `tools/tests/test_s3_inventory.py`
- Read: `claude/plugin/skills/handoff/SKILL.md`

**Acceptance Criteria:**
- [ ] Every block of `claude/plugin/skills/handoff/SKILL.md` from line 60 to 138 has a row (`checked 168 blocks`, `OK`)
- [ ] Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar; no `obsolete` row lacks a named replacing mechanism

**Verify:** `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?` → `rc=0`, and for the inventory tasks the printed `checked N blocks` line

**Procedure:** the Inventory-rows procedure in Global Constraints.

**Steps:**

- [ ] **Step 1: List the blocks** of `claude/plugin/skills/handoff/SKILL.md` from line 60 to 138 with the command in the Inventory-rows procedure (path `claude/plugin/skills/handoff/SKILL.md`, `60 <= n <= 138`). Expected: 38 blocks.

- [ ] **Step 2: Read the source slice and write the 38 rows** into `docs/superpowers/specs/s3-inventory.md` under `## claude/plugin/skills/handoff/SKILL.md` (a second section, `## claude/plugin/skills/handoff/SKILL.md (continued)`), following the Inventory-rows procedure in Global Constraints.

- [ ] **Step 3: Add `DONE["claude/plugin/skills/handoff/SKILL.md"] = 138`** to `tools/tests/test_s3_inventory.py` (change the number if the line exists).

- [ ] **Step 4: Verify.** Run `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?`. Expected: `checked 168 blocks`, `OK`, `rc=0`.

- [ ] **Step 5: Commit** `docs/superpowers/specs/s3-inventory.md` and `tools/tests/test_s3_inventory.py` as `docs(s3): inventory rows for handoff skill, second half`.

```json:metadata
{"files": ["docs/superpowers/specs/s3-inventory.md", "tools/tests/test_s3_inventory.py"], "verifyCommand": "python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?", "acceptanceCriteria": ["Every block of `claude/plugin/skills/handoff/SKILL.md` from line 60 to 138 has a row (`checked 168 blocks`, `OK`)", "Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar; no `obsolete` row lacks a named replacing mechanism"], "modelTier": "standard", "reads": ["claude/plugin/skills/handoff/SKILL.md"]}
```

### Task 6: inventory queue-mode skill

**Goal:** `docs/superpowers/specs/s3-inventory.md` has one valid row for each of the 40 blocks of `claude/plugin/skills/queue-mode/SKILL.md` (lines 1-71 at commit e00daecb).

**Files:**
- Modify: `docs/superpowers/specs/s3-inventory.md`
- Modify: `tools/tests/test_s3_inventory.py`
- Read: `claude/plugin/skills/queue-mode/SKILL.md`

**Acceptance Criteria:**
- [ ] Every block of `claude/plugin/skills/queue-mode/SKILL.md` from line 1 to 71 has a row (`checked 208 blocks`, `OK`)
- [ ] Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar; no `obsolete` row lacks a named replacing mechanism
- [ ] The lead-run procedure, the ideas rounds and `regroup` are `obsolete because` with the engine or desk path that now owns them, or `open:` when no owner is known (recon: step 5 metrics, registry and roadmap have no new owner)

**Verify:** `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?` → `rc=0`, and for the inventory tasks the printed `checked N blocks` line

**Procedure:** the Inventory-rows procedure in Global Constraints.

**Steps:**

- [ ] **Step 1: List the blocks** of `claude/plugin/skills/queue-mode/SKILL.md` from line 1 to 71 with the command in the Inventory-rows procedure (path `claude/plugin/skills/queue-mode/SKILL.md`, `1 <= n <= 71`). Expected: 40 blocks.

- [ ] **Step 2: Read the source slice and write the 40 rows** into `docs/superpowers/specs/s3-inventory.md` under `## claude/plugin/skills/queue-mode/SKILL.md`, following the Inventory-rows procedure in Global Constraints.

- [ ] **Step 3: Add `DONE["claude/plugin/skills/queue-mode/SKILL.md"] = 71`** to `tools/tests/test_s3_inventory.py` (change the number if the line exists).

- [ ] **Step 4: Verify.** Run `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?`. Expected: `checked 208 blocks`, `OK`, `rc=0`.

- [ ] **Step 5: Commit** `docs/superpowers/specs/s3-inventory.md` and `tools/tests/test_s3_inventory.py` as `docs(s3): inventory rows for queue-mode skill`.

```json:metadata
{"files": ["docs/superpowers/specs/s3-inventory.md", "tools/tests/test_s3_inventory.py"], "verifyCommand": "python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?", "acceptanceCriteria": ["Every block of `claude/plugin/skills/queue-mode/SKILL.md` from line 1 to 71 has a row (`checked 208 blocks`, `OK`)", "Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar; no `obsolete` row lacks a named replacing mechanism", "The lead-run procedure, the ideas rounds and `regroup` are `obsolete because` with the engine or desk path that now owns them, or `open:` when no owner is known (recon: step 5 metrics, registry and roadmap have no new owner)"], "modelTier": "standard", "reads": ["claude/plugin/skills/queue-mode/SKILL.md"]}
```

### Task 7: inventory resume-lead and engine-queue

**Goal:** `docs/superpowers/specs/s3-inventory.md` has one valid row for each of the 4 blocks of `claude/plugin/skills/resume-lead/SKILL.md` and the 27 blocks of `claude/plugin/skills/engine-queue/SKILL.md`.

**Files:**
- Modify: `docs/superpowers/specs/s3-inventory.md`
- Modify: `tools/tests/test_s3_inventory.py`
- Read: `claude/plugin/skills/resume-lead/SKILL.md`
- Read: `claude/plugin/skills/engine-queue/SKILL.md`

**Acceptance Criteria:**
- [ ] Every block of both files has a row (`checked 239 blocks`, `OK`); the engine-queue `[Engine]` line semantics are homed `skill:engine-queue § <heading>` or `engine: <where>`, not `obsolete`
- [ ] Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar

**Verify:** `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?` → `rc=0`, and for the inventory tasks the printed `checked N blocks` line

**Procedure:** the Inventory-rows procedure in Global Constraints.

**Steps:**

- [ ] **Step 1: List the blocks** of both files (whole files; resume-lead has 4, engine-queue 27) with the command in the Inventory-rows procedure.

- [ ] **Step 2: Write the 31 rows** into `docs/superpowers/specs/s3-inventory.md` under `## claude/plugin/skills/resume-lead/SKILL.md` and `## claude/plugin/skills/engine-queue/SKILL.md`, following the Inventory-rows procedure. resume-lead's respawn steps are `obsolete because` the thread's `reopen` from the park summary (S3 b) replaces them; keep its "Resume lean" rule as `thinker § Park and reopen` unless you find it already covered.

- [ ] **Step 3: Add** `DONE["claude/plugin/skills/resume-lead/SKILL.md"] = 19` and `DONE["claude/plugin/skills/engine-queue/SKILL.md"] = 44` to `tools/tests/test_s3_inventory.py`.

- [ ] **Step 4: Verify.** Run `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?`. Expected: `checked 239 blocks`, `OK`, `rc=0`.

- [ ] **Step 5: Commit** `docs/superpowers/specs/s3-inventory.md` and `tools/tests/test_s3_inventory.py` as `docs(s3): inventory rows for resume-lead and engine-queue`.

```json:metadata
{"files": ["docs/superpowers/specs/s3-inventory.md", "tools/tests/test_s3_inventory.py"], "verifyCommand": "python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?", "acceptanceCriteria": ["Every block of both files has a row (`checked 239 blocks`, `OK`); the engine-queue `[Engine]` line semantics are homed `skill:engine-queue § <heading>` or `engine: <where>`, not `obsolete`", "Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar"], "modelTier": "standard", "reads": ["claude/plugin/skills/resume-lead/SKILL.md", "claude/plugin/skills/engine-queue/SKILL.md"]}
```

### Task 8: inventory remote-discord skill

**Goal:** `docs/superpowers/specs/s3-inventory.md` has one valid row for each of the 30 blocks of `claude/plugin/skills/remote-discord/SKILL.md` (lines 1-76 at commit e00daecb).

**Files:**
- Modify: `docs/superpowers/specs/s3-inventory.md`
- Modify: `tools/tests/test_s3_inventory.py`
- Read: `claude/plugin/skills/remote-discord/SKILL.md`

**Acceptance Criteria:**
- [ ] Every block of `claude/plugin/skills/remote-discord/SKILL.md` from line 1 to 76 has a row (`checked 269 blocks`, `OK`)
- [ ] Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar; no `obsolete` row lacks a named replacing mechanism
- [ ] Rules a thinker needs when it talks to the user in a thread stay in the skill (`skill:remote-discord § <heading>`), with the skill named in `thinker § Discord replies`'s pointer line by the thinker task; nothing is moved out of the skill by this plan

**Verify:** `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?` → `rc=0`, and for the inventory tasks the printed `checked N blocks` line

**Procedure:** the Inventory-rows procedure in Global Constraints.

**Steps:**

- [ ] **Step 1: List the blocks** of `claude/plugin/skills/remote-discord/SKILL.md` from line 1 to 76 with the command in the Inventory-rows procedure (path `claude/plugin/skills/remote-discord/SKILL.md`, `1 <= n <= 76`). Expected: 30 blocks.

- [ ] **Step 2: Read the source slice and write the 30 rows** into `docs/superpowers/specs/s3-inventory.md` under `## claude/plugin/skills/remote-discord/SKILL.md`, following the Inventory-rows procedure in Global Constraints.

- [ ] **Step 3: Add `DONE["claude/plugin/skills/remote-discord/SKILL.md"] = 76`** to `tools/tests/test_s3_inventory.py` (change the number if the line exists).

- [ ] **Step 4: Verify.** Run `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?`. Expected: `checked 269 blocks`, `OK`, `rc=0`.

- [ ] **Step 5: Commit** `docs/superpowers/specs/s3-inventory.md` and `tools/tests/test_s3_inventory.py` as `docs(s3): inventory rows for remote-discord skill`.

```json:metadata
{"files": ["docs/superpowers/specs/s3-inventory.md", "tools/tests/test_s3_inventory.py"], "verifyCommand": "python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?", "acceptanceCriteria": ["Every block of `claude/plugin/skills/remote-discord/SKILL.md` from line 1 to 76 has a row (`checked 269 blocks`, `OK`)", "Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar; no `obsolete` row lacks a named replacing mechanism", "Rules a thinker needs when it talks to the user in a thread stay in the skill (`skill:remote-discord § <heading>`), with the skill named in `thinker § Discord replies`'s pointer line by the thinker task; nothing is moved out of the skill by this plan"], "modelTier": "standard", "reads": ["claude/plugin/skills/remote-discord/SKILL.md"]}
```

### Task 9: inventory tmux-orchestrator skill

**Goal:** `docs/superpowers/specs/s3-inventory.md` has one valid row for each of the 31 blocks of `claude/plugin/skills/tmux-orchestrator/SKILL.md` (lines 1-101 at commit e00daecb).

**Files:**
- Modify: `docs/superpowers/specs/s3-inventory.md`
- Modify: `tools/tests/test_s3_inventory.py`
- Read: `claude/plugin/skills/tmux-orchestrator/SKILL.md`

**Acceptance Criteria:**
- [ ] Every block of `claude/plugin/skills/tmux-orchestrator/SKILL.md` from line 1 to 101 has a row (`checked 300 blocks`, `OK`)
- [ ] Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar; no `obsolete` row lacks a named replacing mechanism
- [ ] `## Controlling other agents` and `## Rules` rows are homed to `skill:tmux-orchestrator`, `thinker § Helpers`, `helper` or `lessons` unless the tmux-ctl command they describe is gone (name the commit or file that shows it)

**Verify:** `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?` → `rc=0`, and for the inventory tasks the printed `checked N blocks` line

**Procedure:** the Inventory-rows procedure in Global Constraints.

**Steps:**

- [ ] **Step 1: List the blocks** of `claude/plugin/skills/tmux-orchestrator/SKILL.md` from line 1 to 101 with the command in the Inventory-rows procedure (path `claude/plugin/skills/tmux-orchestrator/SKILL.md`, `1 <= n <= 101`). Expected: 31 blocks.

- [ ] **Step 2: Read the source slice and write the 31 rows** into `docs/superpowers/specs/s3-inventory.md` under `## claude/plugin/skills/tmux-orchestrator/SKILL.md`, following the Inventory-rows procedure in Global Constraints.

- [ ] **Step 3: Add `DONE["claude/plugin/skills/tmux-orchestrator/SKILL.md"] = 101`** to `tools/tests/test_s3_inventory.py` (change the number if the line exists).

- [ ] **Step 4: Verify.** Run `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?`. Expected: `checked 300 blocks`, `OK`, `rc=0`.

- [ ] **Step 5: Commit** `docs/superpowers/specs/s3-inventory.md` and `tools/tests/test_s3_inventory.py` as `docs(s3): inventory rows for tmux-orchestrator skill`.

```json:metadata
{"files": ["docs/superpowers/specs/s3-inventory.md", "tools/tests/test_s3_inventory.py"], "verifyCommand": "python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?", "acceptanceCriteria": ["Every block of `claude/plugin/skills/tmux-orchestrator/SKILL.md` from line 1 to 101 has a row (`checked 300 blocks`, `OK`)", "Every Encodes cell is a sha with subject, a note path or `unknown`; every Home passes the grammar; no `obsolete` row lacks a named replacing mechanism", "`## Controlling other agents` and `## Rules` rows are homed to `skill:tmux-orchestrator`, `thinker § Helpers`, `helper` or `lessons` unless the tmux-ctl command they describe is gone (name the commit or file that shows it)"], "modelTier": "standard", "reads": ["claude/plugin/skills/tmux-orchestrator/SKILL.md"]}
```

### Task 10: write claude/thinker.md

**Goal:** `claude/thinker.md` carries every rule the inventory homes to `thinker`, plus the park and reopen format and the helper rules, within 8 KB.

**Files:**
- Create: `claude/thinker.md`
- Modify: `docs/superpowers/specs/s3-inventory.md`
- Test: `tools/tests/test_s3_inventory.py`

**Acceptance Criteria:**
- [ ] Every `thinker § <heading>` row of the inventory resolves to a `## <heading>` line in `claude/thinker.md` (the test's home check)
- [ ] `claude/thinker.md` is at most 8192 bytes; overflow went to `lessons § …` rows, none dropped
- [ ] It has `## Park and reopen` (words `park` and `reopen`, 3 active thinkers, 1 hour idle park, summary fields) and `## Helpers` (named, briefed, read-only, report by message, never ask the user) and `## Hands off`
- [ ] It names no `orchestrator.md`, `worker.md`, teammate team, merge step or `agent-board lead` relay as something the thinker does (a lesson may mention `agent-board lead --continue`)

**Verify:** `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?` → `rc=0`, and for the inventory tasks the printed `checked N blocks` line

**Steps:**

- [ ] **Step 1: List the rows to write from.** Run `grep -F '| thinker §' docs/superpowers/specs/s3-inventory.md` and `grep -F '| lessons §' docs/superpowers/specs/s3-inventory.md`; read the sources only where a row's Rule is too short to write from.

- [ ] **Step 2: Create `claude/thinker.md`.** Its sections are exactly the headings the `thinker § …` rows name (as `## <heading>` lines) plus `## Hands off` if no row names it. Required content, each from its rows or the spec: how to brainstorm with the user and write the spec (the superpowers skills `brainstorming` and `writing-plans` are not the thinker's: it brainstorms and writes the spec, then queues it with `tmux-ctl engine enqueue …` and the user's integration answer); Discord reply rules (a pointer line to load `agent-board:remote-discord`, plus the rules the rows give; S4 a's formatter shape from `docs/superpowers/specs/2026-12-15-s4-a-discord-formatter-design.md`); `## Park and reopen`: the words `park` (thread) and `reopen` (a reply in a parked thread), at most 3 active thinkers, a thinker idle more than 1 hour parks itself and writes the park summary including any question it was waiting on, and the summary's fields (from the handoff rows: project, focus, next step, open questions, decisions, spec path, ideas); `## Helpers`: start read-only helpers (recon, builder checks, measurements), name each one, brief it fully (it cannot ask), it reports by message, never edits, never asks the user, shut each down when its report arrives; `## Hands off`: a thinker never plans, implements, reviews, merges or runs the queue, and starts no implementer.

- [ ] **Step 3: Respect the size target.** `claude/thinker.md` must be at most 8192 bytes (`wc -c`). If the rows do not fit, move whole sections' detail to the `lessons` skill: change those rows' Home cell in `docs/superpowers/specs/s3-inventory.md` to `lessons § <heading>` (use the lessons default headings or add one; Task "lessons skill" creates every heading the rows name), leave one line in `thinker.md` that says to load `agent-board:lessons` for them. No rule is dropped: every row that said `thinker § X` ends as `thinker § X` with X present, or `lessons § Y`.

- [ ] **Step 4: Verify.** Run `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?`; the inventory test now resolves every `thinker § …` heading against the file and the 8192-byte cap. Then run `wc -c claude/thinker.md` and report the number. Expected: `rc=0`, bytes at most 8192.

- [ ] **Step 5: Commit** `claude/thinker.md` and `docs/superpowers/specs/s3-inventory.md` as `feat(thinker): thinker rules from the inventory`.

```json:metadata
{"files": ["claude/thinker.md", "docs/superpowers/specs/s3-inventory.md"], "verifyCommand": "python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?", "acceptanceCriteria": ["Every `thinker § <heading>` row of the inventory resolves to a `## <heading>` line in `claude/thinker.md` (the test's home check)", "`claude/thinker.md` is at most 8192 bytes; overflow went to `lessons § …` rows, none dropped", "It has `## Park and reopen` (words `park` and `reopen`, 3 active thinkers, 1 hour idle park, summary fields) and `## Helpers` (named, briefed, read-only, report by message, never ask the user) and `## Hands off`", "It names no `orchestrator.md`, `worker.md`, teammate team, merge step or `agent-board lead` relay as something the thinker does (a lesson may mention `agent-board lead --continue`)"], "modelTier": "standard"}
```

### Task 11: write claude/helper.md

**Goal:** `claude/helper.md` carries every rule the inventory homes to `helper`, within 3 KB.

**Files:**
- Create: `claude/helper.md`
- Modify: `docs/superpowers/specs/s3-inventory.md`
- Test: `tools/tests/test_s3_inventory.py`

**Acceptance Criteria:**
- [ ] Every `helper § <heading>` row resolves to a `## <heading>` line in `claude/helper.md`; `claude/helper.md` is at most 3072 bytes
- [ ] It says a helper never edits, never commits, reports by message and never asks the user

**Verify:** `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?` → `rc=0`, and for the inventory tasks the printed `checked N blocks` line

**Steps:**

- [ ] **Step 1: List the rows.** Run `grep -F '| helper §' docs/superpowers/specs/s3-inventory.md`.

- [ ] **Step 2: Create `claude/helper.md`**: sections are exactly the headings the `helper § …` rows name (`## <heading>`), at least `## Read only` (never edits a file outside the scratch or report path the brief names, no commit, no push, no `git stash`, `checkout` or any whole-tree git operation), `## Report by message` (the report goes to the thinker that started it as one message, files only where the brief names a path; ends with `Context learned:` bullets or `none`), and `## Never ask the user` (a hook denies it; ask the thinker by message or decide and note the assumption). Opening line: `# Helper rules (read-only helpers started by a thinker)`.

- [ ] **Step 3: Size.** At most 3072 bytes (`wc -c`). Overflow: change those rows' Home cells to `lessons § <heading>` as in the thinker task and leave one pointer line.

- [ ] **Step 4: Verify.** Run `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?`, then `wc -c claude/helper.md`. Expected: `rc=0`, at most 3072 bytes.

- [ ] **Step 5: Commit** `claude/helper.md` and `docs/superpowers/specs/s3-inventory.md` as `feat(helper): read-only helper rules from the inventory`.

```json:metadata
{"files": ["claude/helper.md", "docs/superpowers/specs/s3-inventory.md"], "verifyCommand": "python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?", "acceptanceCriteria": ["Every `helper § <heading>` row resolves to a `## <heading>` line in `claude/helper.md`; `claude/helper.md` is at most 3072 bytes", "It says a helper never edits, never commits, reports by message and never asks the user"], "modelTier": "standard"}
```

### Task 12: write the lessons skill

**Goal:** The `agent-board:lessons` skill carries every rule the inventory homes to `lessons`, each with its failure noted.

**Files:**
- Create: `claude/plugin/skills/lessons/SKILL.md`
- Test: `tools/tests/test_s3_inventory.py`

**Acceptance Criteria:**
- [ ] Every `lessons § <heading>` row resolves to a `## <heading>` line (the test's home check) and the file has at least as many bullets as the inventory has `lessons §` rows
- [ ] Front matter has `name` and a `description` of at most 200 characters

**Verify:** `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?` → `rc=0`, and for the inventory tasks the printed `checked N blocks` line

**Steps:**

- [ ] **Step 1: List the rows.** Run `grep -F '| lessons §' docs/superpowers/specs/s3-inventory.md`.

- [ ] **Step 2: Create `claude/plugin/skills/lessons/SKILL.md`** with front matter `name: "lessons"` and a `description:` line of at most 200 characters (it is listed in every session's skill list: "Rules from past failures that no short rule file carries. Load it when a thinker or helper rule points here, or before restarting a session, using git in a shared checkout, running tests or killing processes."), then `# Lessons`, and one `## <heading>` section per heading the `lessons § …` rows name. Each row's rule becomes one bullet in its section, with the commit or note from its Encodes cell in parentheses when it is a sha.

- [ ] **Step 3: Verify.** Run `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?`; every `lessons § <heading>` now resolves. Then run `grep -c '^## ' claude/plugin/skills/lessons/SKILL.md` and `grep -cF '| lessons §' docs/superpowers/specs/s3-inventory.md` and report both. Expected: `rc=0`; every row has a bullet (bullets in the file are at least the row count).

- [ ] **Step 4: Commit** `claude/plugin/skills/lessons/SKILL.md` as `feat(lessons): on-demand lessons skill from the inventory`.

```json:metadata
{"files": ["claude/plugin/skills/lessons/SKILL.md"], "verifyCommand": "python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?", "acceptanceCriteria": ["Every `lessons § <heading>` row resolves to a `## <heading>` line (the test's home check) and the file has at least as many bullets as the inventory has `lessons §` rows", "Front matter has `name` and a `description` of at most 200 characters"], "modelTier": "standard"}
```

### Task 13: thinker startup estimate

**Goal:** The inventory doc records the thinker's estimated startup tokens against 47.7K and 40K, with the arithmetic and what else a thinker launcher must trim.

**Files:**
- Modify: `docs/superpowers/specs/s3-inventory.md`
- Read: `claude/thinker.md`
- Read: `claude/orchestrator.md`

**Acceptance Criteria:**
- [ ] `## Startup measurement` in `docs/superpowers/specs/s3-inventory.md` has the byte counts, the formula, the estimate with the rules saving alone and with the S3 b trims, and the line starting `Measured: pending`
- [ ] Each number in the section comes from a command quoted in the task's report (`wc -c`, `python3 -c`)

**Verify:** `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?` → `rc=0`, and for the inventory tasks the printed `checked N blocks` line

**Steps:**

- [ ] **Step 1: Read the baseline.** Today's lead starts at 47,657 tokens (first assistant request: input + cache_creation + cache_read; `/Users/francisco.ruiz/agent-board/.claude/reports/recon-s3.md` section "Lead startup cost"), of which `claude/orchestrator.md` is about 3.5K (13,984 bytes, about 4 bytes per token). The target is under 40,000.

- [ ] **Step 2: Compute the estimate.** `wc -c claude/orchestrator.md claude/thinker.md claude/helper.md`. Estimated thinker startup = 47,657 − 3,500 + (thinker.md bytes ÷ 4). The lessons skill adds its description line only (about 60 tokens) because it loads on demand. Do this arithmetic with `python3 -c`, not by hand, and quote the command and output.

- [ ] **Step 3: Say what else is needed for 40K.** From recon: shared context −2K, fewer skills and agents −3K, fewer MCP servers −1.5K or more are S3 b's launcher variant (trimmed lists). Write the estimate with and without them (47,657 − 3,500 + thinker.md tokens, then minus 6,500) and say which of the two meets 40,000.

- [ ] **Step 4: Record it** under `## Startup measurement` in `docs/superpowers/specs/s3-inventory.md` (replace the pending line): the bytes, the formula, the two estimates, and the line `Measured: pending. The lead runs it after the merge: start a throwaway session with --append-system-prompt-file claude/thinker.md and read the first assistant usage (input + cache_creation + cache_read) from ~/.claude/projects/*/*.jsonl.` An engine job cannot start `claude`, so this task does not run it.

- [ ] **Step 5: Verify** with `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?` (the doc edit must not break the row checks). Commit `docs/superpowers/specs/s3-inventory.md` as `docs(s3): thinker startup estimate`.

```json:metadata
{"files": ["docs/superpowers/specs/s3-inventory.md"], "verifyCommand": "python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?", "acceptanceCriteria": ["`## Startup measurement` in `docs/superpowers/specs/s3-inventory.md` has the byte counts, the formula, the estimate with the rules saving alone and with the S3 b trims, and the line starting `Measured: pending`", "Each number in the section comes from a command quoted in the task's report (`wc -c`, `python3 -c`)"], "modelTier": "standard"}
```

### Task 14: inventory summary and completeness

**Goal:** The inventory is complete and summarised, the completeness test is switched on, and no protected or pinned file changed.

**Files:**
- Modify: `docs/superpowers/specs/s3-inventory.md`
- Modify: `tools/tests/test_s3_inventory.py`

**Acceptance Criteria:**
- [ ] `COMPLETE = True` and `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py` runs `test_complete` without skipping (`OK`, no `skipped`)
- [ ] `## Summary` lists the count per home kind, every `open:` row and every `obsolete because` row
- [ ] `git diff --stat e00daecb` over the source files, `claude/jobs` and `claude/plugin/hooks` prints nothing; the lead, worker, plugin and job-rule suites pass

**Verify:** `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py -v; echo rc=$?` → `rc=0`, and for the inventory tasks the printed `checked N blocks` line

**Steps:**

- [ ] **Step 1: Count.** Run `grep -c '^| claude' docs/superpowers/specs/s3-inventory.md` (rows; expect 300) and count rows per home kind with `grep -F '| thinker §' docs/superpowers/specs/s3-inventory.md | wc -l`, likewise `helper §`, `lessons §`, `jobs/`, `skill:`, `engine:`, `obsolete because`, `open:`. Report every number.

- [ ] **Step 2: Fill `## Summary`** in `docs/superpowers/specs/s3-inventory.md`: the counts per home kind, the list of every `open:` row (source and question), and the list of every `obsolete because` row with a one-clause reason, so the user can review the table from the top. State that S3 a deleted nothing.

- [ ] **Step 3: Close the test.** In `tools/tests/test_s3_inventory.py` set `COMPLETE = True`. Every source must be covered to its last block and every destination file must exist: the test fails if a source was missed.

- [ ] **Step 4: Run the suites that pin the files S3 a did not edit**, to show nothing else moved: `zsh tools/tests/test_lead_rules.zsh; echo rc=$?`, `zsh tools/tests/test_worker_rules.zsh; echo rc=$?`, `zsh tools/tests/test_plugin.zsh; echo rc=$?`, `node --test engine/test/job_rules.test.js` and `git diff --stat e00daecb -- claude/orchestrator.md claude/worker.md claude/jobs claude/plugin/skills/handoff claude/plugin/skills/queue-mode claude/plugin/skills/resume-lead claude/plugin/skills/engine-queue claude/plugin/skills/remote-discord claude/plugin/skills/tmux-orchestrator claude/plugin/hooks` (expect no output). Run each as its own call.

- [ ] **Step 5: Verify** with `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py; echo rc=$?`; expected `rc=0` with `test_complete` run (not skipped). Commit `docs/superpowers/specs/s3-inventory.md` and `tools/tests/test_s3_inventory.py` as `docs(s3): inventory summary and completeness check`.

```json:metadata
{"files": ["docs/superpowers/specs/s3-inventory.md", "tools/tests/test_s3_inventory.py"], "verifyCommand": "python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py -v; echo rc=$?", "acceptanceCriteria": ["`COMPLETE = True` and `python3 -B -m unittest discover -s tools/tests -p test_s3_inventory.py` runs `test_complete` without skipping (`OK`, no `skipped`)", "`## Summary` lists the count per home kind, every `open:` row and every `obsolete because` row", "`git diff --stat e00daecb` over the source files, `claude/jobs` and `claude/plugin/hooks` prints nothing; the lead, worker, plugin and job-rule suites pass"], "modelTier": "standard"}
```

## Self-review

- Spec coverage: inventory (Tasks 1-9, 14), `thinker.md` with park and reopen and helper rules (10), `helper.md` (11), the lessons skill (12), the startup measurement against 47.7K and 40K (13), size targets with overflow to a skill (10, 11, test). Part a deletes nothing and the final task shows the source files unchanged.
- Types and names: the home grammar, `DONE`, `COMPLETE`, `units()` and `source_text()` are defined once in Task 1 and only used afterwards.
- Verify equals verifyCommand in every task (checked mechanically, see the report).
