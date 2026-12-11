# Plan metrics fixes and the split-task warning Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix three metrics measurement errors (multi-task dispatch owners, `model_used`/`escalated`, touched files), recompute the logs dry with a before/after table, and add the split rule to writing-plans-extras plus a non-blocking `registry validate` warning.

**Architecture:** `board/metrics_tasks.py` parses the SDD ledger and builds per-task lines. Its `parse_ledger` learns the multi-owner dispatch form. `build_task_lines` makes the ledger's dispatch model win over usage, and `escalated` comes only from re-dispatches. A spec's own files are the non-merge commits in `base..head` that the target did not already hold. They are computed the same way in Python (`board/metrics.py`, run lines) and in node (`engine/lib/registry/git.js`, used by `registry facts`). Two narrow backfill flags recompute existing lines. The split heuristic lives in a new `engine/lib/registry/split.js`, and `validate.js` prints its lines without counting them as defects.

**Tech Stack:** Python 3 unittest (board), node:test (engine), git, zsh.

**Spec:** docs/superpowers/specs/2026-12-04-plan-quality-gates-design.md

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-04-plan-quality-gates-design.md", "base": "f5574e1c3b7998ede9abbf83aadfdde78ba854b2",
 "depends_on": [],
 "writes": [
  {"path": "board/metrics_tasks.py", "mode": "modify"},
  {"path": "board/tests/test_metrics_tasks.py", "mode": "create"},
  {"path": "board/metrics.py", "mode": "modify"},
  {"path": "board/tests/test_metrics_own_files.py", "mode": "create"},
  {"path": "engine/lib/registry/git.js", "mode": "modify"},
  {"path": "engine/lib/registry/facts.js", "mode": "modify"},
  {"path": "engine/test/own_files.test.js", "mode": "create"},
  {"path": "board/tests/test_metrics_backfill_recount.py", "mode": "create"},
  {"path": "board/tests/test_metrics_rederive.py", "mode": "create"},
  {"path": "claude/skills/writing-plans-extras/SKILL.md", "mode": "modify"},
  {"path": "engine/lib/registry/split.js", "mode": "create"},
  {"path": "engine/lib/registry/validate.js", "mode": "modify"},
  {"path": "engine/test/split_warning.test.js", "mode": "create"},
  {"path": "docs/superpowers/notes/2026-12-04-plan-quality-gates-recompute.md", "mode": "create"},
  {"path": "docs/superpowers/metrics/runs.jsonl", "mode": "modify"},
  {"path": "docs/superpowers/metrics/tasks.jsonl", "mode": "modify"}],
 "reads": ["board/usage.py", "board/tests/test_metrics_log.py", "board/tests/metrics_fixtures.py", "engine/lib/registry/manifest.js", "engine/test/helpers.js", "engine/test/manifest.test.js", "engine/lib/registry/report.js"],
 "produces": ["metrics backfill --recount-touched", "metrics backfill-tasks --rederive", "registry validate split warning"],
 "consumes": [],
 "tests": ["board/tests/test_metrics_tasks.py", "board/tests/test_metrics_own_files.py", "board/tests/test_metrics_backfill_recount.py", "board/tests/test_metrics_rederive.py", "engine/test/own_files.test.js", "engine/test/split_warning.test.js"]}
```

## Global Constraints

- `tmux-ctl registry validate` exit codes do not change for any existing plan. A `warn:` or `note:` line never counts as a defect.
- Warning text, exactly: `warn: standard task joins deliverables: Task N (<clauses joined by " | ">)`. The silencing key is the task's json:metadata `"oneDeliverable": "<why>"`, which prints `note: Task N one deliverable: <why>` instead.
- Noise limit: across the existing plans that have a `.tasks.json`, the warning fires on at most 1 in 5 standard tasks. Measured at plan time with Task 6's heuristic: **9 warnings over 447 standard tasks (0.020)**.
- No worker task writes the live `docs/superpowers/metrics/runs.jsonl` or `tasks.jsonl`. Task 8's recompute runs use `--log` on scratch copies. Applying the recompute to the live files is Task 9, which only the lead runs, after the merge.
- `docs/superpowers/` paths stay out of touched files, as today (`EXCLUDED`).
- Commit messages use a conventional scope (`fix(metrics): …`, `feat(registry): …`, `docs(skill): …`) and end with the attribution trailer your harness specifies.
- Engine node tests do not run in CI. Each task's Verify runs them locally.

**Metric definitions** (Task 8 cites these; nothing else redefines them):

- *Last line*: for `runs.jsonl`, the last `kind: run` line per `(batch, spec)`. For `tasks.jsonl`, the last line per `(batch, spec, task_id)`.
- *Mechanical escalation rate by model*: over the last task lines with `tier == "mechanical"`, grouped by the family of `model_used` (haiku/sonnet/opus/fable, else `none`), the count with `escalated` true over the group's size.
- *Forecast median recall*: the median of `manifest.recall` over the last run lines where it is not null. *Runs below 0.5* are those lines with `manifest.recall < 0.5`.
- *Median fix rounds per spec*: the median of `fix_rounds` over the last run lines where it is an integer.
- *Own files* (spec goal 3): the files changed by the non-merge commits reachable from `head` but not from `base`, and also not reachable from the target branch as it stood just before the spec was merged into it. For a run that was never merged, the target is current `main`. Paths under `docs/superpowers/` are excluded.

**User decisions (already made):**
- "fix the measurement first, keep only the split rule, and add it as a validator warning" (user, 2026-12-04, from the spec).
- The mechanical-tier and forecast-check rules stay in the ideas file. They are already parked there with the reason (ideas lines 232-233, 2026-12-04), so no task touches the ideas file.

**Assumptions (planner; told to the lead):**
- Goal 4's "commits the rebuilt files on their own" is Task 9, which only the lead runs, after the merge (lead approved 2026-12-04). The live logs sit in the main checkout with uncommitted appends, so a branch commit of rebuilt copies would collide with them at merge. Task 8 does the dry recompute on copies and writes the table.
- The split heuristic reads the task subject only. Measured on existing plans, an acceptance-criteria clause rule (` + ` inside an AC) fired on 34 of 447 standard tasks, almost all lists of checks for one deliverable. The skill rule (Task 5) still tells authors to check the acceptance criteria.

## Review Focus

1. **A ledger line with a BASE prefix before `dispatched`** (`Tasks 1, 5, 8: BASE 5de77af; dispatched c-t1, …`). This is the real form, and today's anchored regex misses it. Expect owners per task. Task 1 tests this exact line.
2. **`dispatched ctx-impl, BASE a0b258b`**: an owner list must stop at `BASE`/`FIX_BASE` and never take `BASE` as a second owner. Task 1 tests it.
3. **A branch that merged its target mid-way, then was merged; and a rebased branch.** Own files must exclude the target's work in both cases and must still include the branch's commits from before the mid-way merge. Task 3 tests both in Python and node.
4. **A backticked or parenthesised `;`/`+` in a subject** (`` `a; b` parser ``, `Engine classify (library + CLI)`): no warning. Task 6 tests both.
5. **A plan that has defects and warnings together**: exit stays 1 because of the defects. A warnings-only plan exits 0. Task 6 tests both.

---

### Task 1: parse_ledger reads multi-owner and re-dispatch lines

**Goal:** `parse_ledger` gives each task of a multi-task dispatch line its own owner, and records every implementer dispatch (re-dispatches included) in order.

**Files:**
- Modify: `board/metrics_tasks.py:24-25` (DISPATCH), `:45-108` (`_blank`, `parse_ledger`, `_apply`)
- Create: `board/tests/test_metrics_tasks.py`

**Acceptance Criteria:**
- [ ] `Tasks 1, 5, 8: BASE 5de77af; dispatched c-t1, c-t5, c-t8 (sonnet) in parallel (disjoint files)` gives task 1 owner `c-t1`, task 5 `c-t5` and task 8 `c-t8`, each with `dispatch_models == ["sonnet"]`.
- [ ] When the owner count differs from the task count, every listed task gets every owner (never none).
- [ ] `Task 2: dispatched ctx-impl, BASE a0b258b` gives owners `["ctx-impl"]`.
- [ ] `Tasks 11,1: review dispatched to reviewer (sonnet)` adds no owner and no dispatch. The reviewer is recorded as before.
- [ ] `Task 8: re-dispatched impl-t8 (standard, sonnet) after handoff` counts as a dispatch: owner `impl-t8`, model `sonnet`.
- [ ] Each task's new `dispatches` list holds one `{"owners": [...], "model": m or None}` per implementer dispatch line, in ledger order. Fix-round dispatches are included.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_metrics_tasks.py' 2>&1 | tail -3` → `OK`

**Steps:**

- [ ] **Step 1: Write the failing tests** in `board/tests/test_metrics_tasks.py`. The header copies `test_metrics_halves.py` lines 1-7 (the sys.path inserts), then `import metrics_tasks as mt`.

```python
class ParseLedgerDispatchTest(unittest.TestCase):
    def test_multi_task_line_pairs_owners_in_order(self):
        led = mt.parse_ledger("Tasks 1, 5, 8: BASE 5de77af; dispatched c-t1, c-t5, c-t8 (sonnet) in parallel (disjoint files)\n")
        self.assertEqual({n: led[n]["owners"] for n in (1, 5, 8)}, {1: ["c-t1"], 5: ["c-t5"], 8: ["c-t8"]})
        self.assertEqual({n: led[n]["dispatch_models"] for n in (1, 5, 8)}, {1: ["sonnet"], 5: ["sonnet"], 8: ["sonnet"]})

    def test_count_mismatch_gives_every_task_every_owner(self):
        led = mt.parse_ledger("Tasks 1,2,3: dispatched impl-mech (mechanical, haiku), BASE a953bc4\nTasks 4, 5: dispatched a, b, c (sonnet)\n")
        self.assertEqual([led[n]["owners"] for n in (1, 2, 3)], [["impl-mech"]] * 3)
        self.assertEqual(led[1]["dispatch_models"], ["haiku"])
        self.assertEqual([led[n]["owners"] for n in (4, 5)], [["a", "b", "c"]] * 2)

    def test_owner_list_stops_at_base(self):
        # mutation: let the owner list take any `, Name` → owners == ["ctx-impl", "BASE"]
        led = mt.parse_ledger("Task 2: dispatched ctx-impl, BASE a0b258b\nTask 1: dispatched x (sonnet/effort-medium), BASE 3f0b5ad\n")
        self.assertEqual(led[2]["owners"], ["ctx-impl"])
        self.assertEqual((led[1]["owners"], led[1]["dispatch_models"]), (["x"], ["sonnet"]))

    def test_review_dispatch_is_not_an_implementer_dispatch(self):
        # mutation: drop the start-or-`;` anchor before `dispatched` → task 11 gets owner "reviewer"
        led = mt.parse_ledger("Tasks 11,1: review dispatched to reviewer (sonnet)\n")
        self.assertEqual((led[11]["owners"], led[11]["dispatches"], led[11]["reviewers"]), ([], [], ["reviewer"]))

    def test_redispatch_and_fix_rounds_are_dispatches_in_order(self):
        led = mt.parse_ledger("Task 8: dispatched impl (mechanical, haiku)\n"
                              "Task 8: re-dispatched impl-t8 (standard, sonnet) after handoff, BASE 7832f57\n"
                              "Task 8: fix round 1/5 dispatched to impl-t8 (resume)\n")
        self.assertEqual(led[8]["owners"], ["impl", "impl-t8"])
        self.assertEqual(led[8]["dispatches"], [{"owners": ["impl"], "model": "haiku"},
                                                {"owners": ["impl-t8"], "model": "sonnet"},
                                                {"owners": ["impl-t8"], "model": None}])
        self.assertEqual(led[8]["fix_rounds"], 1)
```

- [ ] **Step 2: Run them to see them fail**

Run: `python3 -m unittest discover -s board/tests -p 'test_metrics_tasks.py' -v`
Expected: FAIL. The multi-task test gets owners `[]`, and the others fail with `KeyError: 'dispatches'`.

- [ ] **Step 3: Implement**

  - `_blank()` gains `"dispatches": []`.
  - DISPATCH becomes a `search` pattern anchored at the line body's start or right after a `;`: `(?:^|;\s*)(?:fix round \d+(?:/\d+)? )?(?:re-)?dispatched (?:to )?(?:fresh )?(<names>)(?: \((?:(?:mechanical|standard|frontier)\s*[,/]\s*)?(haiku|sonnet|opus|fable|inherit)\b)?`. Here `<names>` is `[A-Za-z0-9_-]+(?:\s*,\s*(?!BASE\b|FIX_BASE\b)[a-z0-9][A-Za-z0-9_-]*)*`: a following name starts lowercase or with a digit, so `BASE` ends the list.
  - `parse_ledger` passes each task's position `k` and the count `len(nums)` to `_apply(out, named, num, rest, i, k, count)`. In `_apply`, split the matched names on commas. If `len(names) == count > 1`, the task's owners are `[names[k]]`, otherwise `names`. Append each owner not already present to `t["owners"]`, the model (when given) to `dispatch_models`, and `{"owners": owners, "model": model}` to `dispatches`.

- [ ] **Step 4: Run the tests to see them pass**, plus the metrics suites that use the ledger:

Run: `python3 -m unittest discover -s board/tests -p 'test_metrics_tasks.py' -v 2>&1 | tail -3 && python3 -m unittest discover -s board/tests -p 'test_metrics_*.py' 2>&1 | tail -3`
Expected: `OK` twice.

- [ ] **Step 5: Commit**

```bash
git add board/metrics_tasks.py board/tests/test_metrics_tasks.py
git commit -m "fix(metrics): parse_ledger pairs multi-task dispatch owners, counts re-dispatches"
```

```json:metadata
{"files": ["board/metrics_tasks.py", "board/tests/test_metrics_tasks.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_metrics_tasks.py' 2>&1 | tail -3", "acceptanceCriteria": ["Tasks 1, 5, 8 BASE-prefixed line gives owners c-t1/c-t5/c-t8 with sonnet", "owner/task count mismatch gives every task every owner", "owner list stops at BASE", "review dispatched adds no owner or dispatch", "re-dispatched counts as a dispatch", "dispatches list in ledger order including fix rounds"], "modelTier": "standard"}
```

### Task 2: Implementer's model_used and re-dispatch escalation

**Goal:** `build_task_lines` takes `model_used` from the owners' usage rows unless the ledger's dispatch model disagrees, in which case the ledger wins (`model_source: "ledger"`). `escalated` is true only when a later implementer dispatch used a family other than the tier's mapped one.

**Files:**
- Modify: `board/metrics_tasks.py:191-193` (`_ledger_model`), `:263-281` (`build_task_lines` model and escalated fields)
- Test: `board/tests/test_metrics_tasks.py`

**Acceptance Criteria:**
- [ ] Owner rows that are mostly `claude-sonnet-4-5`, with a ledger dispatch `(mechanical, haiku)`, give `model_used == "haiku"` and `model_source == "ledger"`.
- [ ] Usage in the same family as the ledger keeps the usage model id, with `model_source == "usage"`.
- [ ] No ledger model: the usage model is kept, as today.
- [ ] `escalated` is false for a single dispatch on another family (the lead dispatched at a different tier on purpose). It is false for a reviewer on another family, and false when only usage disagrees.
- [ ] `escalated` is true when a second or later dispatch of the task names a family other than the mapped one.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_metrics_tasks.py' 2>&1 | tail -3` → `OK`

**Steps:**

- [ ] **Step 1: Write the failing tests** (append to `board/tests/test_metrics_tasks.py`):

```python
TASKS = json.dumps({"tasks": [{"subject": "Task 1: x", "description": "x\n```json:metadata\n{\"modelTier\": \"mechanical\"}\n```"}]})
ROUTING = {"mechanical": "haiku", "standard": "sonnet", "frontier": "fable"}
PRICES = {"models": {}}


def row(agent, model, tokens, ts=1000):
    return {"agent_name": agent, "ts": ts, "model": model, "sidechain": 0, "subagent_file": None,
            "input": tokens, "output": 0, "cache_read": 0, "cache_write_5m": 0, "cache_write_1h": 0}


def build(progress, rows):
    return mt.build_task_lines("s.md", "B", TASKS, progress, ROUTING, rows, lambda sha: None, 2000, prices=PRICES)[0]


class ModelUsedTest(unittest.TestCase):
    def test_ledger_wins_when_usage_disagrees(self):
        # mutation: keep `used = max(per_model)` without the ledger check → model_used == "claude-sonnet-4-5"
        t = build("Task 1: dispatched impl (mechanical, haiku)\n",
                  [row("impl", "claude-sonnet-4-5", 900), row("impl", "claude-haiku-4-5", 100)])
        self.assertEqual((t["model_used"], t["model_source"], t["escalated"]), ("haiku", "ledger", False))

    def test_usage_kept_when_family_agrees_or_ledger_silent(self):
        t = build("Task 1: dispatched impl (mechanical, haiku)\n", [row("impl", "claude-haiku-4-5", 100)])
        self.assertEqual((t["model_used"], t["model_source"]), ("claude-haiku-4-5", "usage"))
        t = build("Task 1: dispatched impl\n", [row("impl", "claude-sonnet-4-5", 100)])
        self.assertEqual((t["model_used"], t["model_source"]), ("claude-sonnet-4-5", "usage"))


class EscalatedTest(unittest.TestCase):
    def test_first_dispatch_on_another_family_is_not_escalation(self):
        # mutation: keep `{family(m) for m in led["dispatch_models"]}` in the test → escalated True
        t = build("Task 1: dispatched impl (standard, sonnet)\n", [row("impl", "claude-sonnet-4-5", 100)])
        self.assertFalse(t["escalated"])

    def test_reviewer_or_usage_family_is_not_escalation(self):
        # mutation: keep `| {family(used)}` → escalated True (no ledger model, so usage's sonnet is model_used)
        t = build("Task 1: dispatched impl\nTask 1: review dispatched to rev (sonnet)\n",
                  [row("impl", "claude-sonnet-4-5", 100), row("rev", "claude-sonnet-4-5", 500)])
        self.assertEqual((t["model_used"], t["escalated"]), ("claude-sonnet-4-5", False))

    def test_later_dispatch_on_another_family_is_escalation(self):
        t = build("Task 1: dispatched impl (mechanical, haiku)\nTask 1: re-dispatched impl2 (standard, sonnet)\n",
                  [row("impl2", "claude-sonnet-4-5", 100)])
        self.assertTrue(t["escalated"])
```

(Add `import json` to the header.)

- [ ] **Step 2: Run them to see them fail**

Run: `python3 -m unittest discover -s board/tests -p 'test_metrics_tasks.py' -v`
Expected: FAIL. `test_ledger_wins…` gets `claude-sonnet-4-5`, and `test_first_dispatch…` and `test_reviewer_or_usage…` get `escalated True`.

- [ ] **Step 3: Implement** in `build_task_lines`:
  - `ledger_model = _ledger_model(led)` (unchanged: the last dispatch model that `family()` maps).
  - With usage rows: `used = max(per_model, key=per_model.get)`, source `"usage"`. If `ledger_model` is set and `family(used) != family(ledger_model)`, the result is `used, source = ledger_model, "ledger"`.
  - The spawn and ledger fallbacks are unchanged.
  - `escalated = bool(mf and any(family(d["model"]) not in (None, mf) for d in led["dispatches"][1:]))`. Delete the `fams` set.

- [ ] **Step 4: Run the tests to see them pass**

Run: `python3 -m unittest discover -s board/tests -p 'test_metrics_tasks.py' -v 2>&1 | tail -3 && python3 -m unittest discover -s board/tests -p 'test_metrics_*.py' 2>&1 | tail -3`
Expected: `OK` twice.

- [ ] **Step 5: Commit**

```bash
git add board/metrics_tasks.py board/tests/test_metrics_tasks.py
git commit -m "fix(metrics): model_used follows the ledger dispatch, escalated only on a re-dispatch"
```

```json:metadata
{"files": ["board/metrics_tasks.py", "board/tests/test_metrics_tasks.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_metrics_tasks.py' 2>&1 | tail -3", "acceptanceCriteria": ["ledger dispatch model wins over disagreeing usage, model_source ledger", "same-family usage keeps usage model id", "no ledger model keeps usage model", "single other-family dispatch, reviewer model and usage model do not set escalated", "a later dispatch on another family sets escalated"], "modelTier": "standard", "blockedBy": [1]}
```

### Task 3: Touched files are the spec's own (Python and node)

**Goal:** Recall and precision count only the files that the spec's own commits changed (see *Own files* in Global Constraints). The same set comes from `board/metrics.py` (the `touched_*` fields, `diff_lines`, and the `"tasks"`-source manifest) and from `engine/lib/registry/facts.js` (the `"manifest"`-source facts and `registry report`).

**Constraints:**
- One definition in two languages: Python `_own_files(repo, base, head) -> set | None` in `board/metrics.py` and node `ownFiles(repo, base, head) -> string[] | null` in `engine/lib/registry/git.js`. Both apply the *Own files* definition. Their callers keep their signatures: `_numstat(repo, base, head)` and `computeFacts(repo, spec, base, head)`.
- `_numstat`'s `touched` becomes the own set. `lines` sums numstat over `base..head` for the own paths only. In `computeFacts`, `touched` becomes `ownFiles(...)`. The append check and the existed/created split keep using `base`.
- Finding "the target just before the merge": walking every first-parent commit of `main` with `merge-base --is-ancestor` took minutes over all the runs at plan time. Bound the work to under 2 s per run on this repo. A run line's `merge` field (its merge commit's first parent) is a known answer for merged runs.
- No change to the run-line keys or their types.

**Files:**
- Modify: `board/metrics.py:436-447` (`_numstat`, new `_own_files` beside it)
- Modify: `engine/lib/registry/git.js` (new `ownFiles`, exported), `engine/lib/registry/facts.js:27-29`
- Create: `board/tests/test_metrics_own_files.py`, `engine/test/own_files.test.js`

**Acceptance Criteria:**
- [ ] Temp-repo case **merged mid-way**: branch `b` commits `a.txt`. `main` gains `m1.txt` (another spec), and `b` merges `main`. `b` commits `b.txt`. `main` gains `m2.txt`, then `b` is merged into `main`. Own files over `merge-base(first-parent, b)..b` = `{a.txt, b.txt}`, in both languages.
- [ ] Temp-repo case **rebased**: `b` commits `a.txt`, `main` gains `m1.txt`, `b` is rebased onto `main` and commits `b.txt`. With `base` = the pre-rebase fork point, own files = `{a.txt, b.txt}`, in both languages.
- [ ] Temp-repo case **branch based on another unmerged branch** (the stall-watch shape): `q` commits `q.txt`, `b` branches from `q` and commits `b.txt`, `q` is merged into `main`, then `b` is merged. Own files of `b` over its recorded base = `{b.txt}`.
- [ ] A path under `docs/superpowers/` is never in the set.
- [ ] Real state (read-only, in the worktree): `_own_files(repo, "6cdfc626", "e6fd5e42")` (stall-watch's recorded base and head) has 17 paths and equals stall-watch's `declared_list` minus `docs/superpowers/` paths. The planner probe gave exactly 17 with `git log --no-merges --name-only base..head ^<merge>^1`, where `<merge>` is c1a28bb.
- [ ] `python3 -m unittest discover -s board/tests -p 'test_metrics_*.py'` and `node --test engine/test/manifest.test.js engine/test/own_files.test.js` pass.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_metrics_own_files.py' 2>&1 | tail -3; node --test engine/test/own_files.test.js engine/test/manifest.test.js 2>&1 | grep -E '^# (pass|fail)'` → `OK`, `# pass N`, `# fail 0`

```json:metadata
{"files": ["board/metrics.py", "board/tests/test_metrics_own_files.py", "engine/lib/registry/git.js", "engine/lib/registry/facts.js", "engine/test/own_files.test.js", "engine/lib/registry/report.js"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_metrics_own_files.py' 2>&1 | tail -3; node --test engine/test/own_files.test.js engine/test/manifest.test.js 2>&1 | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["merged-mid-way case gives {a.txt, b.txt} in Python and node", "rebased case gives {a.txt, b.txt} in Python and node", "branch-on-branch case gives {b.txt}", "docs/superpowers paths excluded", "stall-watch real base/head gives its 17 declared files", "metrics and manifest suites pass"], "modelTier": "frontier"}
```

### Task 4: `metrics backfill --recount-touched`

**Goal:** A dry-run-by-default backfill flag re-derives the touched fields of existing run lines from their stored `base` and `head`, using Task 3's own-files set. `--apply` writes the result with the same lock, byte-equal check and backup as `backfill_null_runs`.

**Files:**
- Modify: `board/metrics.py` (new `touched_fields`, extracted from `build_record_static` lines 584-614; new `backfill_touched`; the shared locked rewrite, extracted from `backfill_null_runs` lines 2076-2101; the `bf` parser at :1425-1433; `cmd_backfill`)
- Create: `board/tests/test_metrics_backfill_recount.py`

**Acceptance Criteria:**
- [ ] `touched_fields(repo, spec, plan, base, head, info) -> (dict, missing list)` returns `touched_files`, `diff_lines`, `touched_list` and `manifest`, and `build_record_static` calls it. A fresh `record` gives the same values as before for a branch with no merged-in work (existing metrics tests stay green).
- [ ] `backfill_touched(repo, apply=False, now=None, skipped=None) -> [(record, {field: (old, new)})]` covers the last run line per `(batch, spec)` that has both `base` and `head`. It changes only `touched_files`, `diff_lines`, `touched_list` and `manifest`, and keeps every other byte of every line.
- [ ] `metrics backfill --recount-touched [--apply] [--log PATH]` prints `spec (batch B)` and then `  touched_files A -> B` and `  manifest.recall X -> Y` for each changed record, ending with `N records to recount` (dry) or `N records recounted` (applied).
- [ ] The dry run leaves the log file byte-identical. `--apply` writes `<log>.bak-YYYYMMDD` and replaces only the changed lines. A line that changed between read and write is skipped and named.
- [ ] `--recount-touched` together with `spec` or `--all-null` exits 2 with an argparse error.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_metrics_backfill_recount.py' 2>&1 | tail -3; python3 -m unittest discover -s board/tests -p 'test_metrics_*.py' 2>&1 | tail -3` → `OK` twice

**Steps:**

- [ ] **Step 1: Write the failing tests** in `board/tests/test_metrics_backfill_recount.py`, subclassing `test_metrics_log.Base` (temp repo on `main`, `run_main`). Build the merged-mid-way repo from Task 3's first case in `self.repo`, and write one run line by hand to a `--log` file in the temp dir. It has `base` = the fork point, `head` = the branch tip, `touched_files: 3`, `touched_list: ["a.txt", "b.txt", "m1.txt"]`, `manifest: null`, and `declared_list: ["a.txt", "b.txt"]`. Tests:
  - `test_dry_run_lists_change_and_leaves_file`: `run_main("backfill", "--recount-touched", "--log", log)` gives rc 0, stdout contains `touched_files 3 -> 2` and `1 records to recount`, and the file bytes are unchanged. Mutation: write in dry mode, and the bytes differ.
  - `test_apply_rewrites_only_touched_fields`: with `--apply`, the line has `touched_list == ["a.txt", "b.txt"]` and every other key is equal to before. A second, unrelated `kind: batch` line is byte-equal, and `log + ".bak-*"` exists.
  - `test_line_changed_meanwhile_is_skipped`: call `metrics.backfill_touched(self.repo, apply=True, _after_resolve=…)` with a callback that rewrites the run line. The result is empty and the skipped list names the spec.
  - `test_recount_with_spec_is_an_error`: `run_main("backfill", "--recount-touched", "s.md")` exits 2.
- [ ] **Step 2:** Run them. Expected: FAIL (`unrecognized arguments: --recount-touched`).
- [ ] **Step 3:** Implement. Extract `touched_fields` first, with no behaviour change, and run the existing metrics tests. Then extract the locked rewrite as `_rewrite_log_lines(p, edits, now, skipped) -> applied`, with `backfill_null_runs` calling it. Then write `backfill_touched` on top of both, add `--recount-touched` to `bf`, and dispatch to it first in `cmd_backfill` (through `_with_log`).
- [ ] **Step 4:** Run the Verify command. Expected: `OK` twice.
- [ ] **Step 5: Commit**

```bash
git add board/metrics.py board/tests/test_metrics_backfill_recount.py
git commit -m "feat(metrics): backfill --recount-touched re-derives touched files from base and head"
```

```json:metadata
{"files": ["board/metrics.py", "board/tests/test_metrics_backfill_recount.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_metrics_backfill_recount.py' 2>&1 | tail -3; python3 -m unittest discover -s board/tests -p 'test_metrics_*.py' 2>&1 | tail -3", "acceptanceCriteria": ["touched_fields extracted and used by build_record_static with unchanged results", "backfill_touched changes only touched_files/diff_lines/touched_list/manifest on last run lines with base and head", "CLI prints per-field changes and N records to recount/recounted", "dry run leaves the file byte-identical; --apply backs up and replaces only changed lines; changed-meanwhile line skipped", "--recount-touched with spec or --all-null exits 2"], "modelTier": "standard", "blockedBy": [3]}
```

### Task 5: `metrics backfill-tasks --rederive`

**Goal:** A backfill-tasks flag rebuilds the task lines of every run that already has lines. For each task whose `model_used`, `model_source`, `escalated` or `owner` differs from its last line, it appends that last line with only those four fields replaced.

**Files:**
- Modify: `board/metrics.py:2218-2269` (`cmd_backfill_tasks`, new pure `rederive_updates`), parser `bt` at :1405-1408
- Create: `board/tests/test_metrics_rederive.py`

**Acceptance Criteria:**
- [ ] `rederive_updates(olds, news) -> [line]` is pure. For each old last line with a matching `task_id` in `news`, if any of `REDERIVE_KEYS = ("model_used", "model_source", "escalated", "owner")` differ, it returns `dict(old, **{k: new[k] for k in REDERIVE_KEYS})`. Unchanged tasks and tasks missing from `news` give nothing.
- [ ] `metrics backfill-tasks --rederive [--log PATH]` applies it to every `(batch, spec)` that has lines. It appends the updates and prints `rederived N tasks in M specs`. A run whose lines cannot be built is named on stderr, as today.
- [ ] Without `--rederive`, behaviour is unchanged.

**Verify:** `python3 -m unittest discover -s board/tests -p 'test_metrics_rederive.py' 2>&1 | tail -3` → `OK`

**Steps:**

- [ ] **Step 1: Write the failing tests** in `board/tests/test_metrics_rederive.py`:

```python
class RederiveUpdatesTest(unittest.TestCase):
    OLD = {"batch": "B", "spec": "s.md", "task_id": 1, "tokens": 5, "model_used": "claude-sonnet-4-5",
           "model_source": "usage", "escalated": True, "owner": "impl"}

    def test_changed_model_fields_replace_only_those_keys(self):
        new = dict(self.OLD, tokens=999, model_used="haiku", model_source="ledger", escalated=False)
        self.assertEqual(metrics.rederive_updates([self.OLD], [new]),
                         [dict(self.OLD, model_used="haiku", model_source="ledger", escalated=False)])

    def test_unchanged_or_missing_task_gives_nothing(self):
        # mutation: return every old line → both asserts fail
        self.assertEqual(metrics.rederive_updates([self.OLD], [dict(self.OLD, tokens=1)]), [])
        self.assertEqual(metrics.rederive_updates([self.OLD], [dict(self.OLD, task_id=2, escalated=False)]), [])
```

Add one CLI test on `test_metrics_log.Base`. Write a run line (via `metrics.append` on a `--log`-less repo) and a tasks log with `OLD`. Use `mock.patch.object(metrics, "task_lines_for_run", return_value=[new])` and `mock.patch.object(metrics.usage, "connect")`. Then `run_main("backfill-tasks", "--rederive", "--no-ingest", "--log", tasks_log)` prints `rederived 1 tasks in 1 specs`, and the tasks log's last line has `escalated: false`.

- [ ] **Step 2:** Run them. Expected: FAIL (`AttributeError: … rederive_updates`).
- [ ] **Step 3:** Implement `REDERIVE_KEYS`, `rederive_updates` and the `--rederive` branch of `cmd_backfill_tasks`. With the flag set, iterate `last_runs(...)` for keys in `olds`, build the lines, then `append_task` each update.
- [ ] **Step 4:** Run the Verify command, then `python3 -m unittest discover -s board/tests -p 'test_metrics_*.py' 2>&1 | tail -3`. Expected: `OK`.
- [ ] **Step 5: Commit**

```bash
git add board/metrics.py board/tests/test_metrics_rederive.py
git commit -m "feat(metrics): backfill-tasks --rederive re-derives model and escalation fields"
```

```json:metadata
{"files": ["board/metrics.py", "board/tests/test_metrics_rederive.py"], "verifyCommand": "python3 -m unittest discover -s board/tests -p 'test_metrics_rederive.py' 2>&1 | tail -3", "acceptanceCriteria": ["rederive_updates replaces only model_used/model_source/escalated/owner on changed tasks", "unchanged or missing tasks give no update", "--rederive appends updates and prints rederived N tasks in M specs", "without --rederive behaviour unchanged"], "modelTier": "standard", "blockedBy": [2, 4]}
```

### Task 6: Split warning in `registry validate`

**Goal:** `registry validate` prints a `warn:` line for each standard task whose subject joins deliverables, and a `note:` line instead when the task's metadata carries `oneDeliverable`. Neither line changes the exit code.

**Files:**
- Create: `engine/lib/registry/split.js`, `engine/test/split_warning.test.js`
- Modify: `engine/lib/registry/validate.js:30-39`

**Acceptance Criteria:**
- [ ] A standard task `Task 2: Layout opens the window; teammates land after it` prints `warn: standard task joins deliverables: Task 2 (Layout opens the window | teammates land after it)`, and a plan with no defects still exits 0.
- [ ] No warning for: a mechanical task with the same subject; `` Task 3: `a; b` parser ``; `Task 4: Engine classify (library + CLI)`; `Task 6: parser; its tests` (the support clause is dropped).
- [ ] `"oneDeliverable": "one command, two flags"` prints `note: Task 2 one deliverable: one command, two flags` and no `warn:`.
- [ ] A plan with a defect and a warning exits 1. The defect lines come first, then the warn/note lines.
- [ ] Real state: over this repo's `docs/superpowers/plans/*.tasks.json`, warnings ≤ standard tasks / 5. The test logs the count (plan-time figure: 9 of 447).
- [ ] Every existing plan's `validate` exit code equals `main`'s (loop below: `checked 10x plans, 0 exit-code changes`).

**Verify:** `node --test engine/test/split_warning.test.js engine/test/manifest.test.js 2>&1 | grep -E '^# (pass|fail)'` → `# pass N`, `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests** in `engine/test/split_warning.test.js`. Reuse `manifest.test.js`'s `fixture` shape: copy its `planText`, `tasksJson` and `fixture` helpers. The difference is that `tasksJson` takes `[{subject, tier, files, oneDeliverable}]` and writes `subject` plus `{"files", "modelTier", "oneDeliverable"?}` metadata.

```js
const { clauses, splitLines } = require("../lib/registry/split.js");
const tj = (tasks) => JSON.stringify({ tasks: tasks.map((t) => ({ subject: t.subject, description:
  `x\n\n${FENCE}json:metadata\n${JSON.stringify({ files: [], modelTier: t.tier || "standard", ...(t.one ? { oneDeliverable: t.one } : {}) })}\n${FENCE}\n` })) });

test("clauses: split on top-level ; and ' + ' only", () => {
  assert.deepStrictEqual(clauses("a; b + c"), ["a", "b", "c"]);
  assert.deepStrictEqual(clauses("`a; b` parser"), ["`a; b` parser"]);
  assert.deepStrictEqual(clauses("Engine classify (library + CLI)"), ["Engine classify (library + CLI)"]);
  assert.deepStrictEqual(clauses("a+b"), ["a+b"]);
});
test("splitLines: warn, no-warn cases, note", () => {
  const W = "Task 2: Layout opens the window; teammates land after it";
  assert.deepStrictEqual(splitLines(tj([{ subject: W }])),
    ["warn: standard task joins deliverables: Task 2 (Layout opens the window | teammates land after it)"]);
  // mutation: drop the modelTier check → the mechanical case warns
  assert.deepStrictEqual(splitLines(tj([{ subject: W, tier: "mechanical" }, { subject: "Task 3: `a; b` parser" },
    { subject: "Task 4: Engine classify (library + CLI)" }, { subject: "Task 6: parser; its tests" }])), []);
  assert.deepStrictEqual(splitLines(tj([{ subject: W, one: "one command, two flags" }])),
    ["note: Task 2 one deliverable: one command, two flags"]);
});
```

Then add the validate-level tests through `run(["validate", plan], …)`:
- A valid manifest plus a warning task gives code 0 and stdout = the warn line.
- A `create` path that already exists at base plus the warning task gives code 1, with stdout `create path exists at base: old.txt` followed by the warn line.

Then the real-state test. It reads `path.join(__dirname, "../../docs/superpowers/plans")`, counts standard tasks and `warn:` lines across every `*.tasks.json` (skip unparsable files), `console.log`s `N warnings over M standard tasks`, and asserts `warn * 5 <= std`.

- [ ] **Step 2:** Run `node --test engine/test/split_warning.test.js`. Expected: FAIL (`Cannot find module '../lib/registry/split.js'`).

- [ ] **Step 3: Create `engine/lib/registry/split.js`.** This is the heuristic measured at plan time (9 of 447):

```js
"use strict";

const META_RE = /```json:metadata[ \t]*\n(.*?)\n```/s;
// A clause that only names a task's own support work: never a deliverable of its own.
const SUPPORT = /\b(tests?|fixtures?|docs?|wiring|real[- ]state|real run|live check|e2e|checks?|suite)\b/i;

// clauses(subject) -> the subject's top-level clauses: split on `;` and ` + `, never inside backticks or parentheses.
function clauses(subject) {
  const out = [];
  let cur = "", tick = false, depth = 0;
  for (let i = 0; i < subject.length; i++) {
    const c = subject[i];
    if (c === "`") tick = !tick;
    else if (!tick && c === "(") depth++;
    else if (!tick && c === ")" && depth > 0) depth--;
    const top = !tick && depth === 0;
    if (top && c === ";") { out.push(cur); cur = ""; continue; }
    if (top && c === "+" && subject[i - 1] === " " && subject[i + 1] === " ") { out.push(cur); cur = ""; continue; }
    cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

// splitLines(tasksJsonText) -> `warn:` and `note:` lines for standard tasks whose subject joins deliverables.
function splitLines(tasksJsonText) {
  let tasks;
  try { tasks = JSON.parse(tasksJsonText).tasks || []; } catch (_) { return []; }
  const out = [];
  tasks.forEach((t, i) => {
    const m = META_RE.exec(t.description || "");
    let meta = {};
    try { meta = m ? JSON.parse(m[1]) : {}; } catch (_) { meta = {}; }
    if (meta.modelTier !== "standard") return;
    const subject = t.subject || "";
    const num = /Task (\d+)/.exec(subject);
    const n = num ? num[1] : String(i + 1);
    const body = subject.replace(/^.*?Task \d+[a-z]?:\s*/, "");
    const parts = clauses(body).filter((p) => !SUPPORT.test(p));
    if (parts.length < 2) return;
    if (typeof meta.oneDeliverable === "string" && meta.oneDeliverable.trim()) {
      out.push(`note: Task ${n} one deliverable: ${meta.oneDeliverable.trim()}`);
    } else {
      out.push(`warn: standard task joins deliverables: Task ${n} (${parts.join(" | ")})`);
    }
  });
  return out;
}

module.exports = { clauses, splitLines };
```

- [ ] **Step 4: Wire it into `validate.js`.** Read the tasks text once. Keep `defects` as is. After `for (const d of defects) ctx.out(d);`, add `for (const l of splitLines(tasksText)) ctx.out(l);` when the `.tasks.json` exists. Keep `return defects.length ? 1 : 0;`.

- [ ] **Step 5:** Run the Verify command, then the exit-code loop below (from the worktree root). Expected: `# fail 0` and `checked N plans, 0 exit-code changes`.

```zsh
n=0; d=0; for p in docs/superpowers/plans/*.md; do node /Users/francisco.ruiz/agent-board/engine/bin/registry.js validate "$p" >/dev/null 2>&1; a=$?; node engine/bin/registry.js validate "$p" >/dev/null 2>&1; b=$?; n=$((n+1)); [ $a -ne $b ] && { d=$((d+1)); echo "DIFF $p $a $b"; }; done; echo "checked $n plans, $d exit-code changes"
```

- [ ] **Step 6: Commit**

```bash
git add engine/lib/registry/split.js engine/lib/registry/validate.js engine/test/split_warning.test.js
git commit -m "feat(registry): validate warns on a standard task that joins deliverables"
```

```json:metadata
{"files": ["engine/lib/registry/split.js", "engine/lib/registry/validate.js", "engine/test/split_warning.test.js"], "verifyCommand": "node --test engine/test/split_warning.test.js engine/test/manifest.test.js 2>&1 | grep -E '^# (pass|fail)'", "acceptanceCriteria": ["joined standard subject prints the exact warn line and exits 0", "no warn for mechanical, backticked, parenthesised or support-clause subjects", "oneDeliverable prints the note line and no warn", "defect plus warning exits 1 with defects first", "real plans: warnings <= standard tasks / 5, count logged", "every existing plan's validate exit code equals main's"], "modelTier": "standard"}
```

### Task 7: The split rule in writing-plans-extras

**Goal:** writing-plans-extras gains §15, "Split a standard task that joins deliverables", plus a matching clause in "Before you finish".

**Files:**
- Modify: `claude/skills/writing-plans-extras/SKILL.md` (insert §15 before `## Before you finish` at line 132; extend the line-134 checklist sentence)

**Acceptance Criteria:**
- [ ] `grep -c '^## 15\. Split a standard task that joins deliverables' claude/skills/writing-plans-extras/SKILL.md` gives 1.
- [ ] The "Before you finish" sentence contains `every standard task delivers one thing (or carries "oneDeliverable")`.
- [ ] `registry validate` on this plan still exits 0.

**Verify:** `grep -c -e '^## 15\. Split a standard task that joins deliverables' -e 'every standard task delivers one thing' claude/skills/writing-plans-extras/SKILL.md` → `2`

**Steps:**

- [ ] **Step 1: Insert this text** directly above `## Before you finish`, followed by one blank line:

```markdown
## 15. Split a standard task that joins deliverables

A `standard` task delivers one thing: one command, one module change, one rule. When its subject or acceptance criteria join two deliverables (`Layout opens the window; teammates land after it`, `` `record` writes tasks.jsonl; `backfill-tasks` ``), write one task per deliverable, each with its own Verify command. The executor then finishes, reviews and commits each one on its own, and a fix round touches only the deliverable that failed.

Support work stays in its deliverable's task: the tests, fixtures, wiring and docs that one change needs are not a second deliverable.

`tmux-ctl registry validate` prints `warn: standard task joins deliverables: Task N (…)` for a standard subject with two top-level clauses joined by `;` or ` + `. When the task is one deliverable after all, add `"oneDeliverable": "<why>"` to its json:metadata, and the warning becomes a `note:` line with your reason.
```

- [ ] **Step 2: In the "Before you finish" paragraph**, replace `every "copy X" step names its differences,` with `every "copy X" step names its differences, every standard task delivers one thing (or carries "oneDeliverable"),`.

- [ ] **Step 3:** Run the Verify command. Expected: `2`.

- [ ] **Step 4: Commit**

```bash
git add claude/skills/writing-plans-extras/SKILL.md
git commit -m "docs(skill): writing-plans-extras splits a standard task that joins deliverables"
```

```json:metadata
{"files": ["claude/skills/writing-plans-extras/SKILL.md"], "verifyCommand": "grep -c -e '^## 15\\. Split a standard task that joins deliverables' -e 'every standard task delivers one thing' claude/skills/writing-plans-extras/SKILL.md", "acceptanceCriteria": ["section 15 heading present once", "Before you finish names the one-deliverable check", "registry validate on this plan still exits 0"], "modelTier": "mechanical", "blockedBy": [6]}
```

### Task 8: Dry recompute and the before/after table

**Goal:** Run Tasks 4 and 5's flags on scratch copies of the live logs, then write the before/after figures (Global Constraints, *Metric definitions*) to `docs/superpowers/notes/2026-12-04-plan-quality-gates-recompute.md` for the final report.

**Files:**
- Create: `docs/superpowers/notes/2026-12-04-plan-quality-gates-recompute.md`
- Read: `docs/superpowers/metrics/runs.jsonl`, `docs/superpowers/metrics/tasks.jsonl` (live, from the main checkout; read only)

**Acceptance Criteria:**
- [ ] The note has exactly these three `## ` sections: `## Before and after`, `## Runs below 0.5`, `## Apply on main`.
- [ ] `## Before and after` is a table with rows *mechanical escalation (haiku)*, *mechanical escalation (sonnet)*, *forecast median recall*, *runs below 0.5* and *median fix rounds per spec*, and columns before | after. Each figure is copied from the two stats outputs (Step 3). The section says it covers the last lines of the live logs as copied at `<UTC time>`.
- [ ] `## Runs below 0.5` lists each such run's spec before and after, with old and new recall. Stall-watch is expected to leave the list (its own files equal its 17 declared files).
- [ ] `## Apply on main` holds Task 9's Step 2 commands, copied exactly.
- [ ] The live files are unchanged by this task: `git -C /Users/francisco.ruiz/agent-board diff --stat -- docs/superpowers/metrics/` shows the same as at the task's start.

**Verify:** `grep -c '^## ' docs/superpowers/notes/2026-12-04-plan-quality-gates-recompute.md` → `3`

**Steps:**

- [ ] **Step 1: Copy the live logs and record the time.**

```zsh
S=$(mktemp -d); L=/Users/francisco.ruiz/agent-board/docs/superpowers/metrics
git -C /Users/francisco.ruiz/agent-board diff --stat -- docs/superpowers/metrics/ > $S/live-before.stat
cp $L/runs.jsonl $S/runs.before.jsonl; cp $L/tasks.jsonl $S/tasks.before.jsonl
cp $S/runs.before.jsonl $S/runs.jsonl; cp $S/tasks.before.jsonl $S/tasks.jsonl; date -u +%FT%TZ; echo $S
```

- [ ] **Step 2: Recompute on the copies** (from the worktree, so the branch's code runs). The rederive step re-reads usage, so run it through `tmux-ctl run -t 1800 tests "<cmd>; echo rc=\$?"`:

```zsh
python3 board/metrics.py backfill --recount-touched --apply --log $S/runs.jsonl
python3 board/metrics.py backfill-tasks --rederive --log $S/tasks.jsonl
```

Expected: `N records recounted` and `rederived N tasks in M specs`. Note: `backfill-tasks` reads run lines from the live runs log, and those carry no field `--rederive` uses.

- [ ] **Step 3: Compute the figures** with this script (run once by the planner against the live logs: haiku 1/47, sonnet 7/7, median recall 0.8947 over 51, 6 runs below 0.5, median fix rounds 7):

```zsh
cat > $S/stats.py <<'EOF'
import json, statistics, sys
runs_p, tasks_p = sys.argv[1], sys.argv[2]
def last(path, key):
    out = {}
    for l in open(path):
        l = l.strip()
        if not l: continue
        d = json.loads(l)
        k = key(d)
        if k: out[k] = d
    return list(out.values())
runs = last(runs_p, lambda d: (d.get("batch"), d.get("spec")) if d.get("kind") == "run" else None)
tasks = last(tasks_p, lambda d: (d.get("batch"), d.get("spec"), d.get("task_id")))
fam = lambda m: next((f for f in ("haiku", "sonnet", "opus", "fable") if f in (m or "").lower()), "none")
print("mechanical escalation by model_used family:")
by = {}
for t in tasks:
    if t.get("tier") == "mechanical":
        e = by.setdefault(fam(t.get("model_used")), [0, 0]); e[1] += 1; e[0] += bool(t.get("escalated"))
for k, (e, n) in sorted(by.items()): print(f"  {k}: {e}/{n}")
rec = [(r["spec"], (r.get("manifest") or {}).get("recall")) for r in runs]
rec = [(s, v) for s, v in rec if v is not None]
print(f"forecast median recall: {statistics.median([v for _, v in rec]):.4f} over {len(rec)} runs")
low = sorted(s.rsplit('/', 1)[-1] for s, v in rec if v < 0.5)
print(f"runs below 0.5: {len(low)}" + "".join(f"\n  {s}" for s in low))
fr = [r["fix_rounds"] for r in runs if isinstance(r.get("fix_rounds"), int)]
print(f"median fix rounds per spec: {statistics.median(fr)} over {len(fr)} runs")
EOF
python3 $S/stats.py $S/runs.before.jsonl $S/tasks.before.jsonl > $S/before.txt
python3 $S/stats.py $S/runs.jsonl $S/tasks.jsonl > $S/after.txt
diff $S/before.txt $S/after.txt
```

- [ ] **Step 4: Write the note** with the three sections from the Acceptance Criteria, using only figures from `before.txt` and `after.txt`.

- [ ] **Step 5: Check the live files are untouched:** `git -C /Users/francisco.ruiz/agent-board diff --stat -- docs/superpowers/metrics/ | diff - $S/live-before.stat && echo live-unchanged`. Expected: `live-unchanged`. If the live writer appended meanwhile, compare line counts against the copies and say so in the note.

- [ ] **Step 6: Commit**

```bash
git add docs/superpowers/notes/2026-12-04-plan-quality-gates-recompute.md
git commit -m "docs(metrics): plan-quality-gates recompute, before and after"
```

```json:metadata
{"files": ["docs/superpowers/notes/2026-12-04-plan-quality-gates-recompute.md", "docs/superpowers/metrics/runs.jsonl", "docs/superpowers/metrics/tasks.jsonl"], "verifyCommand": "grep -c '^## ' docs/superpowers/notes/2026-12-04-plan-quality-gates-recompute.md", "acceptanceCriteria": ["note has exactly the three sections", "before/after table has the five rows from the stats outputs and states its scope and copy time", "runs below 0.5 listed before and after with recall", "Apply on main holds Task 9 Step 2 commands", "live metrics files unchanged by the task"], "modelTier": "standard", "blockedBy": [4, 5]}
```

### Task 9: Lead-only: apply the recompute to main's live metrics logs

**Goal:** After the branch is merged, the lead runs Tasks 4 and 5's flags with `--apply` on main's live `runs.jsonl` and `tasks.jsonl`, re-reading both files right before the apply, and commits those two files alone.

**Lead-only.** The run must not hand this task to a worker. It writes shared state: the live logs in the main checkout, which the queue appends to during the night.

**Files:**
- Modify: `docs/superpowers/metrics/runs.jsonl`, `docs/superpowers/metrics/tasks.jsonl` (live, in the main checkout `/Users/francisco.ruiz/agent-board`, on `main` after the merge)

**Acceptance Criteria:**
- [ ] The apply runs on `main` with the merged code. `git -C /Users/francisco.ruiz/agent-board log -1 --format=%s` names the merge.
- [ ] Both files are re-read (line count and `shasum`) immediately before `--apply`. If either changed since the dry run, the dry run is repeated first, and its record count is the one the apply must match.
- [ ] `backfill --recount-touched --apply` prints the same `N records` as the dry run taken right before it. No line count drops: `runs.jsonl` after the apply has at least as many lines as before it.
- [ ] `backfill-tasks --rederive` prints `rederived N tasks in M specs`, and `tasks.jsonl` grows by at least N lines.
- [ ] A second `backfill --recount-touched` (dry) prints `0 records to recount`.
- [ ] One commit, `chore(metrics): recompute touched files and task models (plan-quality-gates)`, contains only those two paths. Any live appends that were pending in them go in with it.

**Verify:** `cd /Users/francisco.ruiz/agent-board && python3 board/metrics.py backfill --recount-touched | tail -1` → `0 records to recount`

**Steps:**

- [ ] **Step 1: Dry run on the live files** (main checkout, after the merge):

```zsh
cd /Users/francisco.ruiz/agent-board
git log -1 --format=%s
python3 board/metrics.py backfill --recount-touched | tail -1
```

Compare the record count with the note from Task 8 (`docs/superpowers/notes/2026-12-04-plan-quality-gates-recompute.md`). A large gap means the live log changed a lot since Task 8 copied it. Look at what changed before going on.

- [ ] **Step 2: Re-read both files, then apply at once:**

```zsh
cd /Users/francisco.ruiz/agent-board; M=docs/superpowers/metrics
wc -l $M/runs.jsonl $M/tasks.jsonl; shasum $M/runs.jsonl $M/tasks.jsonl
python3 board/metrics.py backfill --recount-touched | tail -1
python3 board/metrics.py backfill --recount-touched --apply | tail -1
python3 board/metrics.py backfill-tasks --rederive
wc -l $M/runs.jsonl $M/tasks.jsonl
```

`--apply` replaces a line only when it is still byte-equal to what was resolved, so a line the queue rewrote meanwhile is skipped and named. A skip is fine: rerun Step 2 once.

- [ ] **Step 3: Check idempotence:** run the Verify command. Expected: `0 records to recount`.

- [ ] **Step 4: Commit the two files alone:**

```zsh
cd /Users/francisco.ruiz/agent-board
git commit -m "chore(metrics): recompute touched files and task models (plan-quality-gates)" -- docs/superpowers/metrics/runs.jsonl docs/superpowers/metrics/tasks.jsonl
git show --stat HEAD | tail -3
```

Expected: `2 files changed`. End the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["docs/superpowers/metrics/runs.jsonl", "docs/superpowers/metrics/tasks.jsonl"], "verifyCommand": "cd /Users/francisco.ruiz/agent-board && python3 board/metrics.py backfill --recount-touched | tail -1", "acceptanceCriteria": ["apply runs on main with the merged code", "both files re-read (line count, shasum) right before --apply; dry run repeated if they changed", "apply record count equals the dry run's; runs.jsonl line count does not drop", "rederive prints rederived N tasks in M specs and tasks.jsonl grows by at least N", "second dry recount prints 0 records to recount", "one commit with only the two metrics files"], "modelTier": "standard", "leadOnly": true, "blockedBy": [8]}
```
