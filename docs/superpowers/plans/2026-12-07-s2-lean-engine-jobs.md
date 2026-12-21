# S2 Lean Engine Jobs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An engine job reads one small rule file for its kind, a mechanical task with a patch is applied by the engine with no model call, a task is reviewed only when it changed behaviour, and the per-spec budget is visible and re-checked.

**Architecture:** Three rule files in `claude/jobs/` are read once at engine start from the engine's own checkout and put first in every brief (`core.js` `briefFor`). A pure module, `engine/lib/plan_patch.js`, reads a task's `**Patch:**` block and commit subject from the plan and holds the review-skip file rules; the strategy (`strategy/spec_driven.js`) uses it to start a `self_apply` job and to skip a review, the core runs that job in its own process through `engine/lib/engine/self_apply.js`, and `registry validate` uses it to warn about a bad plan. The budget keeps its mechanism: `engine status` shows spent and cap, the cap card's buttons are relabelled, and Task 1 re-checks the defaults against the engine db.

**Tech Stack:** node ≥ 22.13 (`node:test`, `node:sqlite`), git ≥ 2.40 (`git apply --3way --index`), zsh for Verify commands, `sqlite3` CLI for the read-only measurement.

**Spec:** `docs/superpowers/specs/2026-12-07-s2-lean-engine-jobs-design.md` (D1–D3 are the user's, C1–C9 the lead's; all binding). Program context: `docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md` §3–§4.

**How this plan is run:** by the engine (queue answer 2026-12-07: integration `mr`, push true), after S1 (PR #45, merged 2026-12-17) and engine-keeps-going (PR #29, merged 2026-12-11). No task edits a path in `docs/superpowers/improve/protected.txt` (spec C4): re-checked on 2026-12-20 against the list on `main` (it now also names `engine/lib/engine/hold.js`, `engine/bin/hold.js` and the claude hooks; no S2 task writes any of them), so no task is LEAD-RUN. No task of this plan carries `"review": "skip"` or a `**Patch:**` block: the engine that runs it does not know them yet. After the merge the lead restarts the engine (a running engine keeps the code it started with); until then nothing here is live. Each task's `.tasks.json` description is the task's whole section of this plan (code and steps included), because an engine job's brief is that description and nothing else.

**Refreshed 2026-12-20** after S1 (PR #45) merged: base moved from `b4d9092c` to `812e4cbc46ac61d8c30c1f0ae3f33a22f3bfecbb` (today's `main`). Every file path, line reference, function name and code block of every task was checked against that tree. What S1 changed that these tasks meet: `dispatch()` now checks `keptSpec()`, `pausedNow()` and `yielding()` before it picks a pending job (Task 8 puts the `self_apply` run after them); `policy.scaledBudget(n)` sets a spec's caps at `spec_started` to `max(60, 5n)` attempts (tokens in the same ratio), so a plan of more than 12 tasks no longer runs under the default (Task 1's raise rule and Task 12's cap fallback take this in); `compile()` carries `leadOnly` and the strategy gives a lead-only task no job (S2 leaves both alone); `registry/validate.js` still prints the split warn/note lines (S1 did not remove them); `engine/lib/engine/cli.js` `cmdStatus` moved to 294. S1 deleted nothing an S2 task builds on: the overseer, `tmux-ctl overview`, `board/watch.py`, `relay.py`, `lead-restart`, the discord-watch job, the desk lifecycle and `lead_tmux.js` are named by no task. The earlier refresh (2026-12-11, after engine-keeps-going) still holds: `NO_AGENTS_LINE` is in every brief (inside `reportSection` and at the end of `architectBrief`), `hold.js` denies `Agent` in jobs, a fix job resumes a session only below `fix_resume_max_tokens` (100,000), and a parked spec idles the queue instead of ending it. No S2 task rebuilds any of these.

**Planner's assumptions** (the design is settled; these are the points the spec leaves to the builder or does not say):

1. The patch block is read from the plan `.md`, inside the task's `### Task N` section, not from `.tasks.json`. `plan(spec)` already knows the plan path.
2. Cleanup after a failed self-apply runs `git reset -q -- <paths>` first, then `git checkout -- <paths that exist in HEAD>`, then removes the files the patch created. Spec D2 step 4 names checkout before reset; probed on git 2.54: `git checkout -- f.txt` on a conflicted path fails with `error: path 'f.txt' is unmerged`, and a file the patch created stays behind as untracked. The outcome the spec asks for (acceptance 3, a worktree clean of the patch) needs this order.
3. `git apply --3way --index` of a patch that is already on the branch exits 0 and stages nothing (probed). That is a red self-apply (`the patch changes nothing`), never an empty commit.
4. Self-apply never starts when the index holds staged changes or a path of the patch has uncommitted changes: it is red at stage `precheck` and touches nothing.
5. `fix_wave` and `refresh` jobs read `implement.md` (the spec maps `implement` and `fix` only; both are workers that commit).
6. The three rule files are read once, at engine start; a missing or empty one fails the start with `engine: job rule file missing: <path>`. One run therefore gives every job of a kind the same bytes even if the checkout changes under it.
7. Task 1's "runaway", "floor-governed" and its raise rule are the Metric definitions below; the spec says "a finished spec that was not a runaway" without defining either. Spec D3's note "S1, at 46 tasks, may need more than 60 attempts" is settled by S1 itself: `scaledBudget` gives a plan of n tasks `max(60, 5n)` attempts, so the default is only the floor for plans of up to 12 tasks. Task 1 therefore measures only the specs the floor governed (the lead's call at the 2026-12-20 refresh; spec D3 item 3 says "a default" and does not say which specs count).
8. A task whose review is skipped gets a `review_skipped` event and a `task_complete` event with `review: "skipped"`, so the budget recommendation (`capRecommendation`) and the ledger still see the task complete. A flagged task whose review is forced gets one `log` line naming the file.
9. A changed test file that the task's `files` do not declare forces the review, and so does a diff the engine could not read.
10. The `+50%` and `Stop` labels go on the cap question only (wait step `core:budget:cap`). The cost-unknown question (`core:budget:unknown:<job>`) is also `kind: "budget"` and keeps its option words: `+50%` would be false there.
11. `engine status` shows spent and cap for every spec, lead-run ones included; a spec row with no cap of its own shows the default from `engine.json` or `DEFAULT_BUDGET`, never `-`.
12. A `self_apply` job row has `model: "none"` and `tokens: 0` (a NULL would mark the spec's spend "(lower bound)"). When the worktree has `.agent-ci.yml`, `agent-ci check` is part of its Verify, as in the engine's check step.
13. The engine's own commit of a self-applied patch carries no attribution trailer: no model wrote it. Its subject is the plan's (parse rule in Task 4).
14. A resumed session is still sent the whole brief, rule text included, as today: at most 2 KB per fix round, and no new mechanism. Since engine-keeps-going §8 a fix job resumes only a session whose context is below `fix_resume_max_tokens` (`core.js` `resumeCheck`, one `fix_session` event per job); above it the job starts a fresh worker, which reads the same brief from its file. S2 changes neither path.
15. Trial overlays of the improvement loop whose target is `claude/worker.md` still reach engine briefs through `improve.overlay`; they name a file the job no longer reads. `engine/lib/improve.js` is protected, so this stays a follow-up for the lead.
16. Every `verifyCommand` exits non-zero on failure (plain `node --test`, `grep -q`, `test`): the engine's check step reads the exit status and nothing else.
17. A bare `**Patch:**` line with no closed `diff` fence after it draws the same "does not parse" warning from `registry validate` as a fence whose content git rejects.
18. `queue.yields` (`engine/lib/engine/queue.js:159`) counts a spec as "has only planned or set up" while no `implement` job of it has started. A spec whose tasks are all self-applied therefore stays yielding to an answered park until its first model job. That only lets an answered park go first, as it does for a spec that is still planning; S2 does not change it (it is not in any task's files). Risk, not a task.
19. A queued spec's `budget_attempts` is NULL until `spec_started` sets the scaled cap, so `engine status` shows the configured default for it (Task 12). Once the spec runs, the line shows the scaled cap.
20. `engine/lib/desk/cards.js` `question` is also the card S4 b (one question table) rewrites. Task 14 changes only its option-button branch; whichever of the two plans merges second rebases that branch by hand.

**References** (line numbers on `main` at the manifest's `base`, 2026-12-20; the executor re-finds each by the name, the number is a hint):

- `engine/lib/engine/core.js` (2,333 lines): `WORKER_KINDS` 79 · `NO_AGENTS_LINE` 109 · `reportSection` 112–115 · `ciFixBrief` 138–150 (the `worker.md` line 146) · `takeLock` 158 · `start()` 235 (config and `engineRouting` read at 245–252) · `plan(spec)` 355–367 · `newJob` 440 · `capsOf`/`reachedOf` 458–459 · `tokenRows` 476 · `capRecommendation` 489 · `pausedNow` 633 · `keptSpec` 683 · `yielding` 882 · `stateFor` 1187 · `expand` 1228–1286 (the `task_complete` base query 1248, the user-gate branch 1256) · `apply` 1326 (`start_job` 1329–1332) · `act()` 1551 (the check branch 1559–1580) · `skipPending` 1515 · `taskText` 1665 · `briefFor` 1671–1719 (the reviewer role sentence 1683, the worker sentence with `worker.md` 1697, the review scope 1684–1685) · `architectBrief` 1721–1747 (it returns the case file plus `NO_AGENTS_LINE`, 1746) · `jobPaths` 1750 · `resumeCheck` 1758 · `dispatch` 1774–1856 (budget reserve 1797–1809, `briefFor` call 1811, the resume site 1828–1833) · `recordMetrics` 1870 · `module.exports` 2333. `CHECK_TIMEOUT_MS` 68. `spec_started` with `scaledBudget` ~2030.
- `engine/lib/engine/cli.js` (1,224 lines): `shownState` 287 · `cmdStatus` 294 · the list line 342 (its state column is `shownState(d, s)`) · the detail view 346–350 (the attempts line 350, which prints `-` for a NULL cap).
- `engine/lib/engine/policy.js` (152 lines): `DEFAULT_BUDGET` 39 · `scaledBudget` 48 · `budgetRecommendation` 52 · `loadConfig` ~130–145 (`budget_keys` says which caps engine.json set).
- `engine/lib/engine/paths.js` (39 lines) · `engine/lib/engine/compile.js` (41 lines; `leadOnly` carried) · `engine/lib/engine/ledger.js` (40 lines; `LINES` 11–27).
- `engine/lib/engine/strategy/spec_driven.js` (433 lines): `advance` 103–126 · `afterGreen` 136–143 · `onJobDone` 197–222 · `onCheck` 241–253 · exports 433. `newModel` skips `leadOnly` tasks.
- `engine/lib/desk/cards.js` (77 lines): `question(id, wait, holdTag, grace)` 29–47: an approval hold (`core:hold:…`) gets Approve and Deny buttons (`ab:desk:<id>:hold:approve|deny:<tag>`) when `holdTag` is given, every other wait one button per option (`ab:desk:<id>:opt:<i>`); `edited` rewrites a card whose answer is held. `engine/lib/desk/index.js`: `onTap`, `questionCards`.
- `engine/lib/registry/validate.js` (45 lines): `main`; it prints the defect lines, then the lines of `splitLines(tasksText)` (the `warn:`/`note:` lines). `engine/bin/registry.js` calls it.
- `engine/test/engine_strategy.test.js:897` (the `ciFixBrief` test) · `engine/test/engine_budget.test.js:36` (`mk`, the in-process harness the new core tests copy; its kill-and-resume test with real child processes starts at 304; tests 87 and 98 cover the scaled caps) · `engine/test/engine_holds_core.test.js:655` (the leak check).
- `claude/skills/writing-plans-extras/SKILL.md`: `## Before you finish` at line 140, its manifest clause in line 142; section number 16 is free at base.

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-07-s2-lean-engine-jobs-design.md", "base": "812e4cbc46ac61d8c30c1f0ae3f33a22f3bfecbb",
 "refreshed_from": {"base": "b4d9092c8977a3fbee216801f70697f7b62a647e", "stale_paths": ["engine/lib/desk/cards.js", "engine/lib/desk/index.js", "engine/lib/engine/cli.js", "engine/lib/engine/compile.js", "engine/lib/engine/core.js", "engine/lib/engine/paths.js", "engine/lib/engine/policy.js", "engine/lib/engine/queue_report.js", "engine/lib/engine/rebuild.js", "engine/lib/engine/strategy/spec_driven.js", "engine/test/desk_core.test.js", "engine/test/desk_hold.test.js", "engine/test/desk_hold_answered.test.js", "engine/test/engine_budget.test.js", "engine/test/engine_cli.test.js", "engine/test/engine_core.test.js", "engine/test/engine_helpers.js", "engine/test/engine_holds_core.test.js", "engine/test/engine_idle.test.js", "engine/test/engine_rebuild.test.js"]},
 "depends_on": [{"spec": "docs/superpowers/specs/2026-12-04-s1-engine-owns-panes-design.md", "kind": "hard"}, {"spec": "docs/superpowers/specs/2026-12-07-engine-keeps-going-design.md", "kind": "hard"}],
 "writes": [
  {"path": "docs/superpowers/notes/2026-12-07-s2-budget-defaults.md", "mode": "create"},
  {"path": "claude/jobs/implement.md", "mode": "create"},
  {"path": "claude/jobs/review.md", "mode": "create"},
  {"path": "claude/jobs/diagnose.md", "mode": "create"},
  {"path": "engine/test/job_rules.test.js", "mode": "create"},
  {"path": "engine/test/engine_briefs.test.js", "mode": "create"},
  {"path": "engine/lib/plan_patch.js", "mode": "create"},
  {"path": "engine/test/plan_patch.test.js", "mode": "create"},
  {"path": "engine/test/engine_plan_fields.test.js", "mode": "create"},
  {"path": "engine/lib/engine/self_apply.js", "mode": "create"},
  {"path": "engine/test/self_apply.test.js", "mode": "create"},
  {"path": "engine/test/engine_strategy_self_apply.test.js", "mode": "create"},
  {"path": "engine/test/engine_self_apply.test.js", "mode": "create"},
  {"path": "engine/test/engine_self_apply_brief.test.js", "mode": "create"},
  {"path": "engine/test/engine_strategy_review_skip.test.js", "mode": "create"},
  {"path": "engine/test/engine_review_skip.test.js", "mode": "create"},
  {"path": "engine/test/engine_status_budget.test.js", "mode": "create"},
  {"path": "engine/test/engine_status_counts.test.js", "mode": "create"},
  {"path": "engine/test/desk_budget_card.test.js", "mode": "create"},
  {"path": "engine/lib/registry/plan_warnings.js", "mode": "create"},
  {"path": "engine/test/plan_warnings.test.js", "mode": "create"},
  {"path": "engine/test/engine_s2_e2e.test.js", "mode": "create"},
  {"path": "engine/lib/engine/policy.js", "mode": "modify"},
  {"path": "engine/test/engine_budget.test.js", "mode": "modify"},
  {"path": "engine/lib/engine/paths.js", "mode": "modify"},
  {"path": "engine/lib/engine/core.js", "mode": "modify"},
  {"path": "engine/lib/engine/compile.js", "mode": "modify"},
  {"path": "engine/test/engine_compile.test.js", "mode": "modify"},
  {"path": "engine/lib/engine/strategy/spec_driven.js", "mode": "modify"},
  {"path": "engine/lib/engine/ledger.js", "mode": "modify"},
  {"path": "engine/lib/engine/cli.js", "mode": "modify"},
  {"path": "engine/test/engine_cli.test.js", "mode": "modify"},
  {"path": "engine/test/engine_status_answered.test.js", "mode": "modify"},
  {"path": "engine/test/engine_core.test.js", "mode": "modify"},
  {"path": "engine/lib/desk/cards.js", "mode": "modify"},
  {"path": "engine/lib/registry/validate.js", "mode": "modify"},
  {"path": "claude/skills/writing-plans-extras/SKILL.md", "mode": "modify"}],
 "reads": ["engine/lib/engine/architect.js", "engine/test/engine_strategy.test.js", "engine/lib/engine/steps.js", "engine/lib/engine/rebuild.js", "engine/lib/engine/queue_report.js", "engine/lib/desk/index.js", "engine/test/desk_core.test.js", "engine/test/manifest.test.js", "engine/test/engine_helpers.js", "engine/test/engine_holds_core.test.js", "engine/test/engine_rebuild.test.js", "engine/test/engine_idle.test.js", "engine/test/desk_hold.test.js", "engine/test/desk_hold_answered.test.js", "engine/lib/engine/backend/fake.js", "docs/superpowers/metrics/runs.jsonl", "docs/superpowers/improve/protected.txt", "docs/superpowers/engine.json", "tools/tests/all.zsh"],
 "produces": ["job rule files", "plan patch block", "self_apply job kind", "review skip flag", "self_applied event", "self_apply_failed event", "review_skipped event", "engine status spend", "registry validate plan warnings"],
 "consumes": [],
 "tests": ["engine/test/job_rules.test.js", "engine/test/engine_briefs.test.js", "engine/test/plan_patch.test.js", "engine/test/engine_plan_fields.test.js", "engine/test/self_apply.test.js", "engine/test/engine_strategy_self_apply.test.js", "engine/test/engine_self_apply.test.js", "engine/test/engine_self_apply_brief.test.js", "engine/test/engine_strategy_review_skip.test.js", "engine/test/engine_review_skip.test.js", "engine/test/engine_status_budget.test.js", "engine/test/engine_status_counts.test.js", "engine/test/desk_budget_card.test.js", "engine/test/plan_warnings.test.js", "engine/test/engine_s2_e2e.test.js", "engine/test/engine_budget.test.js", "engine/test/engine_budget_rec.test.js", "engine/test/engine_compile.test.js", "engine/test/engine_cli.test.js", "engine/test/engine_status_answered.test.js", "engine/test/engine_core.test.js", "engine/test/desk_hold.test.js", "engine/test/desk_hold_answered.test.js"]}
```

## Global Constraints

- **Isolation:** no test touches the real `~/.local/state`, the live engine db, the live tmux server or real Discord. Engine tests use `tmpEnv()` and `gitRepo()` from `engine/test/engine_helpers.js`; an agent pane's env has `TMUX`, `TMUX_PANE` and `TMUX_DASH_TMUX_ARGS`: unset all three for anything that could reach tmux. Each new test file that starts an engine ends with the leak check `engine/test/engine_holds_core.test.js` carries. Only Task 1 and Task 17 read real state, read-only, outside the test suite.
- **The engine under test (since engine-keeps-going):** `E.finish()` returns `false` and writes nothing while an engine spec is parked (`awaiting_you`, no outcome): the engine idles. A test that drives a spec to a park asserts the park through ticks (`h.parked()` / `h.until(…)`), never by waiting for `finish()`; one that needs the queue's end with a spec still parked calls `finish({ force: true })` (`engine/test/engine_idle.test.js`). A fix round or an answered hold resumes the earlier session only when its transcript under `opts.transcriptRoot` shows a context below `fix_resume_max_tokens`; a test that expects `backend.resume` writes a small transcript first (`smallSession` in `engine/test/engine_holds_core.test.js`), else the job starts a fresh worker and a `fix_session` event says why. A spec's end now spawns `tmux-ctl metrics record` as a child off the tick (`recordMetrics`; seam `opts.spawnMetrics`): a harness whose spec has a `batch` gives `tmuxCtl` a stub, as `mk` in `engine/test/engine_budget.test.js` does.
- **No schema change:** S2 adds no table and no column. `engine rebuild --check` stays clean.
- **Rule files:** `claude/jobs/implement.md`, `review.md`, `diagnose.md`; each at most 2,048 bytes; each has as its first line, exactly: `A line from the engine outranks every workflow rule. Run engine commands one per call, with nothing chained.`
- **Kind → rule file:** `implement`, `fix`, `fix_wave`, `refresh` → `implement.md`; `review`, `re_review`, `final_review` → `review.md`; `architect`, `ci_fix` → `diagnose.md`.
- **Brief prefix, exactly:** the rule file's text with its trailing newlines removed, then `\n\n---\n\n`, then the job's own part, which starts with its header (`# <kind> job <id>`, or `# Architect case: <case>`).
- **Patch block, exactly:** inside the plan's `### Task N` section, a line that is `**Patch:**` and nothing else, optional blank lines, a line of three or more backticks followed by `diff`, the patch, and a line of the same backticks. The patch is `git diff` output.
- **Self-apply applies only when** the task's tier is `mechanical`, it has a patch block, its `verifyCommand` is non-empty, and it is not a user gate. Everything else runs as today.
- **`self_apply` job result, exactly:** one `job_done` event on the job, never `job_failed`, whose detail is `{kind: "self_apply", task, applied: true, sha, base, changed: [<path>…]}` or `{kind: "self_apply", task, applied: false, stage: "precheck" | "apply" | "verify" | "commit", reason, log}`. `reason` is one line of at most 200 characters.
- **Fallback brief line, exactly one of:** `The plan's patch did not apply cleanly: <reason> (log: <log>)` (stage `apply`) · `The plan's patch applied but Verify was red: <reason> (log: <log>)` (stage `verify`) · `The plan's patch was not applied: <reason>` (stages `precheck` and `commit`).
- **Self-apply never runs** `git reset --hard`, `git clean`, `git stash` or `git checkout <branch>`, and never names a path outside the patch's own paths or outside the spec's worktree.
- **Review skip, exactly:** the flag is `"review": "skip"` in the task's `json:metadata`. A declared test file is a path in the task's `files` that matches `(^|/)tests?/|\.test\.|_test\.|(^|/)test_`. Documentation is any path under `docs/` and any `*.md` outside `claude/`. The review is skipped only when the task has the flag, its green check's diff is known, and every changed path is a declared test file or documentation. The flag never adds a review.
- **Events (spec C5):** `self_applied {task, sha}`, `self_apply_failed {task, stage, reason}`, `review_skipped {task, files}` (`files` = the number of changed paths), and for a skipped task `task_complete {task, first, last, review: "skipped"}`.
- **Status lines, exactly:** every spec line of `engine status` ends its columns with `attempts <spent>/<cap> · tokens <spent>/<cap>`, plus ` (lower bound)` when a finished job of the spec has no token count; `engine status <spec>` also prints `  self-applied <n> · self-apply failed <n> · reviews skipped <n>`.
- **Budget card:** on the wait whose step is `core:budget:cap`, the button of option `approve` is labelled `+50%` and the button of option `fail` is labelled `Stop`. Custom ids, option words, `policy.SITE_RECS` and the lead's answer path do not change.
- **Validate warnings, exactly:** `warn: Task <N>: Patch block does not parse as a diff: <why>` · `warn: Task <N>: Patch names a file outside the task's files: <path>` · `warn: Task <N>: review: skip on a task with non-test, non-doc files: <path>[, <path>…]`. A warning never changes the exit code.
- **Tests to run before reporting a task:** its `verifyCommand`, then `zsh tools/tests/all.zsh --tier fast` (the project's `engine.json` `test`) through `tmux-ctl run tests "<cmd>; echo rc=$?"`, read from the `rc=` line. macOS has no `timeout` command.
- **Fast-tier header:** a new test file carries `// tier: fast` in its first 5 lines only if it runs in under 2 s (`tools/tests/all.zsh` lines 3–13).
- **Commits:** conventional with scope (`feat(engine): …`); stage only the task's files (`git add <paths>`, `git commit -- <paths>`); end with the attribution trailer your harness specifies.

**Metric definitions** (Task 1 computes them; Task 17 cites them):

- *Finished engine spec:* a `specs` row with `state = 'done'`, `COALESCE(runner, 'engine') = 'engine'` and `spent_attempts > 0`.
- *Spent attempts, spent tokens:* the row's `spent_attempts` and `spent_tokens`. Tokens are a lower bound (written `≥ n`) when the spec has a job with `ended_at IS NOT NULL AND started_at IS NOT NULL AND tokens IS NULL`.
- *Tasks:* `COUNT(DISTINCT task)` over the spec's `jobs` rows with a task.
- *Runaway:* a finished engine spec whose outcome starts with `failed`, `denied` or `dropped`, or whose spent attempts exceed 4 × its tasks.
- *Floor-governed:* a finished engine spec with at most 12 tasks. `policy.scaledBudget(n)` gives a plan of n tasks `max(60, 5n)` attempts, so for n ≤ 12 the cap in force is `DEFAULT_BUDGET` itself; a larger plan ran under a scaled cap and says nothing about the default.
- *Raise rule:* a default is raised only when a finished engine spec that is floor-governed and not a runaway spent at least 75% of it. The new default is the largest such spend divided by 0.75, rounded up to the next multiple of 10 (attempts) or 1,000,000 (tokens). A default is never lowered.

**User decisions (already made):**

- D1: "review trigger = plan flag, engine overrides": the flag can only skip a review; the engine reviews anyway when the diff touches a file that is neither a declared test file nor documentation.
- D2: "mechanical self-apply with a patch block and a fallback": apply, Verify, commit; on any failure reset what it changed and start the normal implement job with the reason.
- D3: "the budget catches runaways, on the existing cap": spent/cap in `engine status`, buttons `+50%` and `Stop`, defaults re-checked by the first task. "No dollar cap, no price table (option (a))."

## Review Focus

1. A patch that creates a file and then fails Verify: nothing of it stays, not even as an untracked file (Task 6 test `a failed patch that created a file leaves no untracked file`).
2. A worktree with an uncommitted edit in a file the patch touches: the edit survives byte for byte and the task falls back (Task 6 test `a dirty patch path is a red precheck and the edit survives`).
3. A patch that is already on the branch, as after an engine killed between the commit and its event: no empty commit and no second commit (Task 6 test `an already-applied patch changes nothing and makes no commit`; Task 8 kill criterion).
4. A `review: skip` task whose worker also touched a test file it did not declare, or a rule file under `claude/`: it is reviewed (Task 10 test `an undeclared test file or a claude/ rule file forces the review`).
5. A spec whose branch was cut before S2, so its worktree has no `claude/jobs/`, or has an older copy: its briefs still open with the engine's own rule text (Task 3 test `the rule text comes from the engine's checkout, not the worktree`).

---

### Task 1: Re-check the budget defaults against finished specs

**Goal:** A note that lists every finished engine spec's spent attempts and tokens from the engine db, says for each default whether it is kept or raised and why, and `DEFAULT_BUDGET` matches the note.

**Files:**
- Create: `docs/superpowers/notes/2026-12-07-s2-budget-defaults.md`
- Modify: `engine/lib/engine/policy.js` (`DEFAULT_BUDGET`, only if the raise rule fires), `engine/test/engine_budget.test.js` (only where it pins a changed default)
- Read: `~/.local/state/agent-board/engine/agent-board.sqlite` (read-only), `docs/superpowers/metrics/runs.jsonl`

**Acceptance Criteria:**
- [ ] The note has exactly four `## ` sections, in this order: `## Finished engine specs`, `## Unfinished specs`, `## Decision`, `## Query`.
- [ ] `## Finished engine specs` is a table with one row per finished engine spec (Metric definitions): spec id, outcome, spent attempts, spent tokens (`≥` when a lower bound), tasks, attempts ÷ tasks to one decimal, and `runaway`, `scaled` (not a runaway, more than 12 tasks: not floor-governed) or `normal` (floor-governed, not a runaway). Its row count equals the count the query returns, and the note states that count.
- [ ] `## Unfinished specs` lists engine specs in any other state with the same columns; they justify nothing.
- [ ] `## Decision` has exactly two lines of the form `attempts: kept 60` or `attempts: raised 60 to <n> (<spec id>: <spent> attempts)`, and `tokens: kept 5000000` or `tokens: raised 5000000 to <n> (<spec id>: <spent> tokens)`, each following the raise rule; under them, one sentence that names the scope of the verdict ("over <k> finished engine specs, <r> of them runaways and <c> of them scaled").
- [ ] `policy.DEFAULT_BUDGET` equals the two decided values; no other value in `policy.js` changes.
- [ ] `## Query` holds the exact command that produced the table and the time it was run.
- [ ] The engine db is opened read-only; nothing under `~/.local/state` is written.

**Verify:** see verifyCommand → exit 0

**Steps:**

- [ ] **Step 1: Read the spend.** Run this from the worktree and keep its output:

```bash
sqlite3 -readonly ~/.local/state/agent-board/engine/agent-board.sqlite "SELECT s.id, s.state, COALESCE(s.outcome,'-'), s.spent_attempts, s.spent_tokens, (SELECT COUNT(DISTINCT task) FROM jobs j WHERE j.spec=s.id AND j.task IS NOT NULL), (SELECT COUNT(*) FROM jobs j WHERE j.spec=s.id AND j.ended_at IS NOT NULL AND j.started_at IS NOT NULL AND j.tokens IS NULL) FROM specs s WHERE COALESCE(s.runner,'engine')='engine' AND s.spent_attempts>0 ORDER BY s.created_at"
```

The columns are id, state, outcome, spent attempts, spent tokens, tasks, and the number of jobs without a token count (above 0 means the tokens are a lower bound). At the 2026-12-20 refresh it returned 23 rows: 20 `done`, two `awaiting_you` (`s4-b-one-question-table`, `s4-c-fewer-hooks`) and one `running` (`quiet-discord-pings`). Read-only, the same query showed: the largest floor-governed spec that was not a runaway was `engine-desk-controls` (36 attempts, 3,556,087 tokens, 10 tasks), under 75% of 60 attempts (45) and of 5,000,000 tokens (3,750,000); the specs near or past the floor were `s1-a-watchdog-rules` (48 attempts, 14 tasks, cap 50), `s1-b-loop-and-launchers` (45 attempts, 10 tasks: above 4 × 10, so a runaway), `s1-c-deletions-and-replays#part-2` (70 attempts, 6,841,904 tokens, 20 tasks, cap 75) and `s1-engine-owns-panes` (45 attempts, `failed`). So the expected decision is `attempts: kept 60` and `tokens: kept 5000000`; your run reads the db again and decides from its own output. If the read-only open fails because no engine holds the database open, copy the `.sqlite`, `.sqlite-wal` and `.sqlite-shm` files into `.superpowers/` in the worktree and query the copy.
- [ ] **Step 2: Classify and decide.** Apply the Metric definitions to each row. Compute the two decisions by the raise rule.
- [ ] **Step 3: Write the note** with the four sections.
- [ ] **Step 4: Change `DEFAULT_BUDGET` only if a line says `raised`.** Then `grep -n "60\b\|5000000" engine/test/engine_budget.test.js` and update a test only where it pins the default you changed (a test that passes its own caps stays). A raise also moves `policy.scaledBudget`, which scales tokens from `DEFAULT_BUDGET`: `test/engine_budget.test.js` (tests 87 and 98) and `test/engine_budget_rec.test.js` must still pass.
- [ ] **Step 5: Run the Verify command, then commit** (`docs(notes): S2 budget defaults re-checked`, or `feat(engine): raise the default budget` when a default changed).

```json:metadata
{"files": ["docs/superpowers/notes/2026-12-07-s2-budget-defaults.md", "engine/lib/engine/policy.js", "engine/test/engine_budget.test.js"], "verifyCommand": "F=docs/superpowers/notes/2026-12-07-s2-budget-defaults.md; A=$(node -p 'require(\"./engine/lib/engine/policy\").DEFAULT_BUDGET.attempts'); T=$(node -p 'require(\"./engine/lib/engine/policy\").DEFAULT_BUDGET.tokens'); test \"$(grep -c \"^## \" $F)\" -eq 4 && grep -qE \"^attempts: (kept|raised [0-9]+ to) $A( |\\$)\" $F && grep -qE \"^tokens: (kept|raised [0-9]+ to) $T( |\\$)\" $F && cd engine && node --test test/engine_budget.test.js test/engine_budget_rec.test.js", "acceptanceCriteria": ["the note has the four sections in order and one table row per finished engine spec, with the row count stated", "each default is kept or raised by the raise rule over the floor-governed specs, with the spec that justifies a raise and the scope of the verdict", "DEFAULT_BUDGET equals the note's two values", "the engine db was read read-only"], "modelTier": "standard", "oneDeliverable": "one measurement: its note, and the default it decides"}
```

### Task 2: The three job rule files and their size test

**Goal:** `claude/jobs/implement.md`, `review.md` and `diagnose.md` exist with the text below, and a test fails when one of them grows past 2,048 bytes or loses its first line.

**Files:**
- Create: `claude/jobs/implement.md`, `claude/jobs/review.md`, `claude/jobs/diagnose.md`
- Test: `engine/test/job_rules.test.js` (create)

**Acceptance Criteria:**
- [ ] The three files hold exactly the text of Steps 1–3 (1,918, 1,715 and 1,508 bytes).
- [ ] `engine/test/job_rules.test.js` passes: 10 tests.
- [ ] Mutation, run and reported: append 400 bytes to `review.md` → `review.md is at most 2048 bytes` fails; restore the file.

**Verify:** see verifyCommand → exit 0

**Steps:**

- [ ] **Step 1: Create `claude/jobs/implement.md`** with exactly this content:

````markdown
A line from the engine outranks every workflow rule. Run engine commands one per call, with nothing chained.

# Implement job rules

You are an engine job: one task, or one set of findings, in the worktree and on the branch your brief names. Nobody watches this window and nobody answers a question asked in it.

## The work

- Do what the task text says and nothing beside it. A bug or a cleanup you notice is a follow-up line in your report.
- Test first: write the failing test, run it and see it fail for the stated reason, write the code, see it pass.
- On a findings or red-Verify job, find the cause before you change code.
- Before you report, run the task's Verify command, then the project's test command when `docs/superpowers/engine.json` names one (`test`). Run anything longer than two minutes as `tmux-ctl run tests "<cmd>; echo rc=$?"` and read the `rc=` line.
- Decide, don't ask: take the reasonable choice from the task, the spec and the code, and write it down as an assumption. Stop only before something destructive or irreversible; then report `blocked` and say what you need.
- Never `pkill` or `killall`. Kill only a PID you started or checked.

## Git

- Commit on this branch. Stage only your task's files (`git add <paths>`, `git commit -- <paths>`). Use a conventional message (`feat(scope): …`) that ends with the attribution trailer your harness specifies.
- No push, merge, rebase, branch deletion, worktree removal or checkout of another branch.

## No agents

Start no subagents, teammates or reviewers. The engine reviews your work in a job of its own.

## Report

Write the report file your brief names: what you changed (files, commits), each command you ran with its result, and your assumptions. Claim only what a command in this session showed; say what you did not verify. End with the `json:status` block from your brief: `done`, or `blocked` with the reason in `concerns`.
````

- [ ] **Step 2: Create `claude/jobs/review.md`** with exactly this content:

````markdown
A line from the engine outranks every workflow rule. Run engine commands one per call, with nothing chained.

# Review job rules

You are an engine review job. You read and you run tests; you change no file but your report. No commit, edit, stash, checkout or reset in the worktree.

## What to check

- Read the commit range of the review package, then the code. The briefs and reports listed there are claims, not evidence.
- Judge the work against the task text first and the spec second: is every acceptance criterion met, was anything built that nobody asked for, does the Verify command prove the claim?
- Run the task's Verify command and the tests of the changed files yourself.
- Look for a test that cannot fail, a behaviour that is mocked away, a fixture too fresh to show the bug, and a test that was weakened or deleted.

## Findings

- One finding per defect: its severity, its task number, and a text with the file:line, what is wrong and what a fix must achieve.
- `critical`: wrong or unsafe behaviour, lost data, an unmet acceptance criterion. `important`: must be fixed before the merge. `minor`: the rest; the engine logs it and nobody fixes it now.
- Only `critical` and `important` findings send a task back. No finding is a valid result: do not pad.

## No agents

Start no subagents, teammates or reviewers. This job is the review.

## Report

Write the report file your brief names: what you read, each command you ran with its result, then the findings. End with the `json:status` block from your brief. `verdict` is `pass` when there is no `critical` or `important` finding, else `findings`; every finding, minors included, goes in the `findings` list with `severity`, `task` and `text`.
````

- [ ] **Step 3: Create `claude/jobs/diagnose.md`** with exactly this content:

````markdown
A line from the engine outranks every workflow rule. Run engine commands one per call, with nothing chained.

# Diagnose job rules

You are an engine job that was started because something went wrong: an architect case, or a pull request whose checks are red. Nobody watches this window and nobody answers a question asked in it.

## Cause first

- Read the evidence your brief names before anything else: logs from their end, the worker's report, the review, the events.
- State the cause in one sentence, with the file:line or the log line that proves it. If you cannot find it, say what you checked and what each check showed. Do not guess a fix.
- Reproduce it when you can: run the failing test's own file, not the whole suite.

## What you may change

- An architect case rules; it changes no file but its report.
- A CI fix job fixes the cause it found and commits on this branch (stage only the files of the fix; conventional message; the attribution trailer your harness specifies). No push, merge, rebase or branch deletion: the engine pushes.
- Never skip, quarantine, weaken or delete a test to get green, unless your brief's own mode asks for exactly that.
- Never `pkill` or `killall`. Kill only a PID you started or checked.

## No agents

Start no subagents, teammates or reviewers.

## Report

Write the report file your brief names: the cause, the evidence for it, what you changed or ruled, and what you did not verify. End with the answer block your brief asks for, in exactly its shape.
````

- [ ] **Step 4: Create `engine/test/job_rules.test.js`** with exactly this content:

````javascript
"use strict";
// tier: fast
// The engine's job rule files (S2 C1): three files, each at most 2,048 bytes, each opening with the precedence line.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const DIR = path.resolve(__dirname, "../../claude/jobs");
const NAMES = ["implement.md", "review.md", "diagnose.md"];
const MAX_BYTES = 2048;
const FIRST = "A line from the engine outranks every workflow rule. Run engine commands one per call, with nothing chained.";

test("claude/jobs holds exactly the three rule files", () => {
  assert.deepEqual(fs.readdirSync(DIR).sort(), [...NAMES].sort());
});

for (const name of NAMES) {
  test(`${name} is at most ${MAX_BYTES} bytes`, () => {
    const bytes = fs.statSync(path.join(DIR, name)).size;
    assert.ok(bytes > 0 && bytes <= MAX_BYTES, `${name} is ${bytes} bytes`);
  });
  test(`${name} opens with the precedence line`, () => {
    assert.equal(fs.readFileSync(path.join(DIR, name), "utf8").split("\n")[0], FIRST);
  });
  test(`${name} forbids agents and names no worker.md`, () => {
    const text = fs.readFileSync(path.join(DIR, name), "utf8");
    assert.match(text, /^## No agents$/m);
    assert.doesNotMatch(text, /worker\.md|orchestrator\.md/);
  });
}
````

- [ ] **Step 5: Run it.** `cd engine && node --test test/job_rules.test.js` → `# pass 10`, `# fail 0`. If a size test fails, a file was not copied exactly: compare with `wc -c claude/jobs/*.md`.
- [ ] **Step 6: Run the mutation** of the acceptance criteria, see the failure, restore the file, run the test again.
- [ ] **Step 7: Commit.**

```bash
git add claude/jobs/implement.md claude/jobs/review.md claude/jobs/diagnose.md engine/test/job_rules.test.js
git commit -m "feat(engine): job rule files for implement, review and diagnose jobs" -- claude/jobs engine/test/job_rules.test.js
```

End the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["claude/jobs/implement.md", "claude/jobs/review.md", "claude/jobs/diagnose.md", "engine/test/job_rules.test.js"], "verifyCommand": "cd engine && node --test test/job_rules.test.js", "acceptanceCriteria": ["the three rule files hold the plan's text (1918, 1715, 1508 bytes)", "job_rules.test.js passes, 10 tests", "the size mutation was run and failed the size test"], "modelTier": "mechanical"}
```

### Task 3: Every brief opens with its kind's rule file

**Goal:** Each brief the engine writes starts with the rule text for the job's kind, read from the engine's own checkout, followed by the job's own part; no brief names `worker.md`.

**Files:**
- Modify: `engine/lib/engine/paths.js` (the rule file map and path), `engine/lib/engine/core.js` (`start`, `briefFor`, `ciFixBrief`)
- Test: `engine/test/engine_briefs.test.js` (create)
- Read: `claude/jobs/implement.md`, `claude/jobs/review.md`, `claude/jobs/diagnose.md`, `engine/lib/engine/architect.js` (`build`; unchanged), `engine/test/engine_strategy.test.js:897` (the `ciFixBrief` size test; it must still pass)

**Acceptance Criteria:**
- [ ] `paths.JOB_RULES` is the kind → file map of Global Constraints; `paths.jobRulesDir()` is `<engine checkout>/claude/jobs` (resolved from `paths.js`'s own directory); `core.start` (core.js 235) accepts `opts.jobRulesDir` for tests.
- [ ] `core.start` reads the three files once. A missing or empty one throws `engine: job rule file missing: <path>` before any tick. Test: `a missing rule file fails the start` (an empty temp directory as `jobRulesDir`).
- [ ] Every brief file is the prefix of Global Constraints followed by the job's own part. Tests, each on the brief file the fake backend's job was given: `an implement brief opens with implement.md`, `a fix brief opens with implement.md`, `a review brief and a final_review brief open with review.md`, `an architect brief and a ci_fix brief open with diagnose.md`.
- [ ] `two implement briefs of one spec share the prefix byte for byte`: for a two-task plan, both brief files are equal up to and including `\n\n---\n\n`, and differ after it.
- [ ] `the rule text comes from the engine's checkout, not the worktree`: the spec's worktree holds its own `claude/jobs/implement.md` with other text; the brief still opens with the engine's text. A worktree with no `claude/` directory gives the same brief.
- [ ] `no brief names worker.md`: no brief of any kind contains `worker.md`, and neither does `core.js`. The two role sentences (`You are an engine worker: claude/worker.md applies. …` and `You are a reviewer. …`) are gone; the `ci_fix` brief keeps `The engine pushes your commits and watches the PR's checks again.`
- [ ] `ciFixBrief(f)` still returns the job's own part only (the prefix is added where `briefFor` returns), so the existing 2 KB test on it passes unchanged.
- [ ] `the no-agents line is there once`: engine-keeps-going's `NO_AGENTS_LINE` (`core.js` 109, the last line of `reportSection`, and the line `architectBrief` appends after the case file) is in every brief exactly once, after the job's own part; S2 neither moves nor repeats it (the rule file's own `## No agents` section is the spec's C1 text and stays).
- [ ] The text sent to a resumed session is unchanged in kind: the whole brief for a fix round, the answer and the report section after a hold. Whether a session is resumed at all stays `resumeCheck`'s decision (engine-keeps-going §8); S2 does not touch it.

**Verify:** see verifyCommand → exit 0

**Steps:**

- [ ] **Step 1: Write the tests** named above in `engine/test/engine_briefs.test.js`, on the in-process harness of `engine/test/engine_budget.test.js` (`mk`: `core.start` with the fake backend; read each job's `brief` path from its `jobs` row). Drive an architect brief with a scripted red check up to the bounce limit, and a `ci_fix` brief with an `integrate` stub that returns `{ outcome: "ci_red", … }` once. Run → FAIL (the briefs start with `# implement job`).
- [ ] **Step 2: Implement.** `paths.js`: `JOB_RULES`, `jobRulesDir()`. `core.js` `start`: read the three texts into a map, throw when one is missing or empty. `briefFor`: one `withRules(kind, body)` at each of its three returns (architect, ci_fix, the rest); remove the two role sentences (the reviewer's at `briefFor` ~1683, the worker's with `worker.md` at ~1697) and the `worker.md` line of `ciFixBrief` (~146).
- [ ] **Step 3: Mutations to run and report:** read the rule file from `wtOf(spec)` instead of the engine's directory → `the rule text comes from the engine's checkout, not the worktree` fails; put the header before the rule text → `two implement briefs of one spec share the prefix byte for byte` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(engine): briefs open with the job's rule file, not worker.md`).

```json:metadata
{"files": ["engine/lib/engine/paths.js", "engine/lib/engine/core.js", "engine/test/engine_briefs.test.js"], "verifyCommand": "cd engine && node --test test/engine_briefs.test.js test/engine_strategy.test.js && ! grep -n 'worker\\.md' lib/engine/core.js", "acceptanceCriteria": ["every brief is the kind's rule text, then ---, then the job's own part", "two implement briefs of one spec share the prefix byte for byte", "the rule text comes from the engine's checkout, not the worktree", "a missing rule file fails the engine start", "no brief and no line of core.js names worker.md", "ciFixBrief's own 2 KB test passes unchanged"], "modelTier": "standard"}
```

### Task 4: `plan_patch.js`: patch block and review-skip rules

**Goal:** One module that reads a task's patch and commit subject from a plan's text and decides which changed paths force a review, with its tests.

**Files:**
- Create: `engine/lib/plan_patch.js`
- Test: `engine/test/plan_patch.test.js` (create)

**Acceptance Criteria:**
- [ ] `engine/lib/plan_patch.js` holds exactly the code of Step 1 and exports `section`, `patchOf`, `commitSubject`, `patchPaths`, `isDoc`, `forcing`, `skipAllowed`, `unskippable`, `TEST_FILE`.
- [ ] `engine/test/plan_patch.test.js` passes: 15 tests.
- [ ] Mutations, each run and reported with the test that fails: delete the line `if (end === -1) return null;` → `an unterminated fence is no patch`; replace `(files || []).includes(p) && TEST_FILE.test(p)` with `TEST_FILE.test(p)` → `skipAllowed: only with the flag, a known diff, and every changed path a declared test or a doc`; delete ` && task.review === "skip"` → the same test. Restore the file after each.

**Verify:** see verifyCommand → exit 0

**Steps:**

- [ ] **Step 1: Create `engine/lib/plan_patch.js`** with exactly this content:

````javascript
"use strict";
// What a plan says about self-apply and review skip (S2 D1, D2, C3, C7), read by the engine and by `registry validate`.
// - A mechanical task may carry a patch: in its `### Task N` section of the plan .md, a line `**Patch:**`, then a
//   fenced block opened by ```diff (three or more backticks) and closed by a line of the same backticks.
// - A task's json:metadata may carry "review": "skip".
const cp = require("node:child_process");

const HEADING = /^### Task (\d+)\b/;
const TEST_FILE = /(^|\/)tests?\/|\.test\.|_test\.|(^|\/)test_/;
const SUBJECT = /^(feat|fix|docs|test|chore|refactor|perf|build|ci|style)(\([^)\n]+\))?: \S.*$/;

// The lines of the plan's `### Task n` section: from its heading to the next task heading or the end.
function section(planText, n) {
  const lines = String(planText === undefined || planText === null ? "" : planText).split(/\r?\n/);
  let from = -1;
  let to = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const m = HEADING.exec(lines[i]);
    if (!m) continue;
    if (from === -1) { if (Number(m[1]) === Number(n)) from = i; } else { to = i; break; }
  }
  return from === -1 ? [] : lines.slice(from, to);
}

// The task's patch text (ending with a newline), or null: no `**Patch:**` line, no diff fence after it, or no closing fence.
function patchOf(planText, n) {
  const lines = section(planText, n);
  let i = lines.findIndex((l) => l.trim() === "**Patch:**");
  if (i === -1) return null;
  i += 1;
  while (i < lines.length && lines[i].trim() === "") i += 1;
  const open = /^(`{3,})diff[ \t]*$/.exec(lines[i] || "");
  if (!open) return null;
  const end = lines.indexOf(open[1], i + 1);
  if (end === -1) return null;
  return lines.slice(i + 1, end).join("\n") + "\n";
}

// The commit subject the plan gives the task: the first `git commit … -m "<subject>"` of its section, else the first
// backticked conventional subject, else `chore: task <n>`.
function commitSubject(planText, n) {
  const lines = section(planText, n);
  for (const l of lines) {
    const m = /git commit\b.*?-m\s+(?:"([^"]+)"|'([^']+)')/.exec(l);
    const s = m && (m[1] || m[2]);
    if (s && SUBJECT.test(s)) return s;
  }
  for (const l of lines) {
    for (const m of l.matchAll(/`([^`]+)`/g)) if (SUBJECT.test(m[1])) return m[1];
  }
  return `chore: task ${n}`;
}

// The paths a patch touches, as git itself parses it: {paths} or {error} (the first line git printed).
function patchPaths(patch) {
  const r = cp.spawnSync("git", ["apply", "--numstat", "-z", "-"], { input: String(patch), encoding: "utf8", timeout: 20000 });
  if (r.error || r.status !== 0) {
    return { error: String((r.stderr || (r.error && r.error.message) || "git apply failed")).split("\n")[0].trim() };
  }
  const paths = r.stdout.split("\0").filter(Boolean).map((rec) => rec.split("\t").slice(2).join("\t"));
  return paths.length ? { paths } : { error: "no file in the patch" };
}

// Documentation (D1): anything under docs/, and any *.md outside claude/.
const isDoc = (p) => p.startsWith("docs/") || (p.endsWith(".md") && !p.startsWith("claude/"));
// A declared test file (C7): a path of the task's `files` that matches TEST_FILE.
const isDeclaredTest = (files, p) => (files || []).includes(p) && TEST_FILE.test(p);
// The changed paths that force a review of a `review: skip` task: neither a declared test file nor documentation.
const forcing = (files, changed) => changed.filter((p) => !isDeclaredTest(files, p) && !isDoc(p));
// Whether a task's review may be skipped: it carries the flag, its diff is known, and nothing in it forces a review.
function skipAllowed(task, changed) {
  return !!task && task.review === "skip" && Array.isArray(changed) && forcing(task.files, changed).length === 0;
}
// The `files` of a task that make `review: skip` a planning mistake (C3): non-test, non-doc paths.
const unskippable = (files) => (files || []).filter((p) => !TEST_FILE.test(p) && !isDoc(p));

module.exports = { section, patchOf, commitSubject, patchPaths, isDoc, forcing, skipAllowed, unskippable, TEST_FILE };
````

- [ ] **Step 2: Create `engine/test/plan_patch.test.js`** with exactly this content:

````javascript
"use strict";
// tier: fast
// plan_patch.js (S2 D1, D2, C3, C7): the plan's patch block, its commit subject, and the review-skip file rules.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const pp = require("../lib/plan_patch");

const DIFF = [
  "diff --git a/src/a.js b/src/a.js",
  "index 1111111..2222222 100644",
  "--- a/src/a.js",
  "+++ b/src/a.js",
  "@@ -1,3 +1,3 @@",
  " one",
  "-two",
  "+### Task 9: not a heading, a patch line",
  " three",
].join("\n");
const PLAN = [
  "# Demo plan", "",
  "### Task 1: no patch", "", "- [ ] Step 3: commit", "", "```bash", "git add src/x.js", 'git commit -m "feat(demo): add x" -- src/x.js', "```", "",
  "### Task 2: with a patch", "", "**Patch:**", "", "```diff", DIFF, "```", "", "- [ ] **Step 2: Commit** (`fix(demo): swap two`)", "",
  "### Task 3: an open fence", "", "**Patch:**", "```diff", DIFF, "",
  "### Task 4: a patch line with prose after it", "", "**Patch:** see below", "", "```diff", DIFF, "```", "",
  "### Task 5: four backticks", "", "**Patch:**", "````diff", DIFF, "```", "+still inside", "````", "",
  "### Task 12: last", "", "Nothing here.", "",
].join("\n");

test("patchOf returns the fenced diff of the task's own section, with a final newline", () => {
  assert.equal(pp.patchOf(PLAN, 2), DIFF + "\n");
});
test("a task without a Patch line has no patch, and another task's patch is not taken for it", () => {
  assert.equal(pp.patchOf(PLAN, 1), null);
  assert.equal(pp.patchOf(PLAN, 12), null);
});
test("a task number that is a prefix of another is not confused with it", () => {
  assert.deepEqual(pp.section(PLAN, 1)[0], "### Task 1: no patch");
  assert.deepEqual(pp.section(PLAN, 12)[0], "### Task 12: last");
  assert.deepEqual(pp.section(PLAN, 7), []);
});
test("an unterminated fence is no patch", () => {
  assert.equal(pp.patchOf(PLAN, 3), null);
});
test("a Patch line with other text on it is no patch", () => {
  assert.equal(pp.patchOf(PLAN, 4), null);
});
test("a longer fence closes only on its own length", () => {
  assert.equal(pp.patchOf(PLAN, 5), DIFF + "\n```\n+still inside\n");
});
test("a patch line that looks like a task heading does not end the section", () => {
  assert.match(pp.patchOf(PLAN, 2), /\+### Task 9: not a heading/);
});
test("commitSubject: the git commit -m of the section, else a backticked subject, else chore: task N", () => {
  assert.equal(pp.commitSubject(PLAN, 1), "feat(demo): add x");
  assert.equal(pp.commitSubject(PLAN, 2), "fix(demo): swap two");
  assert.equal(pp.commitSubject(PLAN, 12), "chore: task 12");
  assert.equal(pp.commitSubject(PLAN, 7), "chore: task 7");
});
test("patchPaths lists the files git parses from the patch", () => {
  assert.deepEqual(pp.patchPaths(DIFF + "\n"), { paths: ["src/a.js"] });
});
test("patchPaths reports text that is not a diff", () => {
  const r = pp.patchPaths("just words\nno diff here\n");
  assert.equal(r.paths, undefined);
  assert.match(r.error, /No valid patches|patch/i);
});
test("isDoc: docs/** and *.md outside claude/", () => {
  assert.equal(pp.isDoc("docs/superpowers/notes/x.txt"), true);
  assert.equal(pp.isDoc("README.md"), true);
  assert.equal(pp.isDoc("engine/README.md"), true);
  assert.equal(pp.isDoc("claude/worker.md"), false);
  assert.equal(pp.isDoc("claude/jobs/implement.md"), false);
  assert.equal(pp.isDoc("engine/lib/x.js"), false);
});
test("TEST_FILE matches the four C7 shapes and nothing else here", () => {
  for (const p of ["engine/test/a.js", "board/tests/x.py", "src/a.test.js", "pkg/a_test.go", "tools/test_x.zsh", "test_y.py"]) assert.equal(pp.TEST_FILE.test(p), true, p);
  for (const p of ["engine/lib/a.js", "src/latest.js", "src/contest/a.js", "attest_x.py"]) assert.equal(pp.TEST_FILE.test(p), false, p);
});
test("skipAllowed: only with the flag, a known diff, and every changed path a declared test or a doc", () => {
  const task = { review: "skip", files: ["engine/test/a.test.js", "docs/x.md"] };
  assert.equal(pp.skipAllowed(task, ["engine/test/a.test.js", "docs/x.md", "README.md"]), true);
  assert.equal(pp.skipAllowed(task, []), true);
  assert.equal(pp.skipAllowed(task, ["engine/lib/engine/core.js"]), false);
  assert.equal(pp.skipAllowed(task, ["engine/test/other.test.js"]), false); // a test file the task did not declare
  assert.equal(pp.skipAllowed(task, ["claude/jobs/review.md"]), false);
  assert.equal(pp.skipAllowed(task, undefined), false); // an unknown diff is reviewed
  assert.equal(pp.skipAllowed(task, null), false);
  assert.equal(pp.skipAllowed({ files: task.files }, ["docs/x.md"]), false); // no flag
  assert.equal(pp.skipAllowed({ review: "yes", files: task.files }, ["docs/x.md"]), false);
});
test("forcing names the paths that force the review", () => {
  assert.deepEqual(pp.forcing(["engine/test/a.test.js"], ["engine/test/a.test.js", "engine/lib/x.js", "bin/tmux-ctl"]), ["engine/lib/x.js", "bin/tmux-ctl"]);
});
test("unskippable: the files that make review: skip a planning mistake", () => {
  assert.deepEqual(pp.unskippable(["engine/test/a.test.js", "docs/x.md", "engine/lib/x.js", "claude/worker.md"]), ["engine/lib/x.js", "claude/worker.md"]);
  assert.deepEqual(pp.unskippable(["engine/test/a.test.js", "README.md"]), []);
  assert.deepEqual(pp.unskippable(undefined), []);
});
````

- [ ] **Step 3: Run it.** `cd engine && node --test test/plan_patch.test.js` → `# pass 15`, `# fail 0`.
- [ ] **Step 4: Run the three mutations** of the acceptance criteria, one at a time, restoring the file after each; then run the test once more.
- [ ] **Step 5: Commit.**

```bash
git add engine/lib/plan_patch.js engine/test/plan_patch.test.js
git commit -m "feat(engine): read a task's patch block and review-skip rules from the plan" -- engine/lib/plan_patch.js engine/test/plan_patch.test.js
```

End the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/plan_patch.js", "engine/test/plan_patch.test.js"], "verifyCommand": "cd engine && node --test test/plan_patch.test.js", "acceptanceCriteria": ["plan_patch.js holds the plan's code and exports its nine names", "plan_patch.test.js passes, 15 tests", "the three mutations were run and each failed its test"], "modelTier": "mechanical"}
```

### Task 5: Plan tasks carry `review`, `patch` and `commit`

**Goal:** Each task object the core hands to the strategy says whether its review may be skipped, holds its patch text or `null`, and holds its commit subject.

**Files:**
- Modify: `engine/lib/engine/compile.js` (`compile`), `engine/lib/engine/core.js` (`plan()`)
- Test: `engine/test/engine_compile.test.js`, `engine/test/engine_plan_fields.test.js` (create)
- Read: `engine/lib/plan_patch.js`

**Acceptance Criteria:**
- [ ] `compile()` gives a task `review: "skip"` when its metadata has exactly `"review": "skip"`, and no `review` key otherwise (`"review": "Skip"`, `true`, `"no"` → no key; existing `deepEqual` tests on `compile` output stay green).
- [ ] `plan(spec)` reads the plan `.md` at `path.resolve(wtOf(spec), spec.plan)` once, when it first compiles the spec, and adds to each task `patch` (`plan_patch.patchOf(text, n)`: a string or `null`) and `commit` (`plan_patch.commitSubject(text, n)`).
- [ ] A missing plan `.md` (only the `.tasks.json` exists, as in the existing engine tests) gives every task `patch: null` and `commit: "chore: task <n>"`, and no error.
- [ ] The strategy sees these fields: test `the strategy's state.tasks carry review, patch and commit`, through `core.start` with `opts.strategy` set to a recorder that keeps the `state` of its first call and returns `[]`.
- [ ] The plan `.md` is not read again while the engine runs (the plans cache): an edit of the file after the first tick does not change `state.tasks`.

**Verify:** see verifyCommand → exit 0

**Steps:**

- [ ] **Step 1: Write the tests**: in `engine_compile.test.js`, `review: skip is carried, any other value is dropped`; in the new `engine_plan_fields.test.js` (harness: `mk` of `engine/test/engine_budget.test.js`, plus a plan `.md` written beside the `.tasks.json`), the three tests named above. Run → FAIL (`review`, `patch` and `commit` are undefined).
- [ ] **Step 2: Implement** in `compile.js` and `plan()`.
- [ ] **Step 3: Run the Verify command, then commit** (`feat(engine): plan tasks carry review, patch and commit`).

```json:metadata
{"files": ["engine/lib/engine/compile.js", "engine/lib/engine/core.js", "engine/test/engine_compile.test.js", "engine/test/engine_plan_fields.test.js"], "verifyCommand": "cd engine && node --test test/engine_compile.test.js test/engine_plan_fields.test.js", "acceptanceCriteria": ["compile carries review: skip and drops any other value", "plan(spec) adds patch and commit from the plan .md, read once", "a missing plan .md gives patch null and chore: task N", "the strategy's state.tasks carry the three fields"], "modelTier": "standard"}
```

### Task 6: `self_apply.run`: apply, verify, commit or restore

**Goal:** One function that applies a patch in a worktree, runs Verify, commits on green, and on any failure leaves the worktree exactly as it found it.

**Files:**
- Create: `engine/lib/engine/self_apply.js`
- Test: `engine/test/self_apply.test.js` (create)
- Read: `engine/lib/plan_patch.js` (`patchPaths`, `patchOf`), `engine/lib/engine/core.js:1559-1580` (the `act()` check branch whose Verify and `agent-ci check` this mirrors)

**Interface:** `run({ wt, patch, verifyCommand, subject, scratch, env, timeoutMs })` → `{ applied: true, sha, base, changed }` or `{ applied: false, stage, reason, log }`. `scratch` is the path the patch is written to; the log is `scratch` with `.patch` replaced by `.log` and holds everything git and Verify printed. Synchronous (`spawnSync`), like the check step.

**Acceptance Criteria:** (each is a test of that name, on real repositories from `gitRepo()` in the OS temp directory)
- [ ] `a clean patch with a green Verify ends in one commit`: `HEAD^` is `base`, the subject is `subject` exactly, `changed` is the patch's paths, `git status --porcelain` is empty, the patch file exists at `scratch`.
- [ ] `the patch of a plan survives the round trip`: a real `git diff` (with an empty context line) pasted into a plan string under `**Patch:**`, read back with `plan_patch.patchOf`, applies and commits.
- [ ] `a conflicting patch is red at stage apply and leaves no conflict marker`: afterwards `HEAD` is `base`, `git status --porcelain` is empty, the file has its committed content.
- [ ] `a failed patch that created a file leaves no untracked file`: a patch that modifies one file and creates another, with Verify `false`: stage `verify`, reason starts with `rc 1`, both paths as before, `git status --porcelain` empty.
- [ ] `text that is not a diff is red at stage apply and touches nothing`.
- [ ] `an already-applied patch changes nothing and makes no commit`: stage `apply`, reason `the patch changes nothing`, `HEAD` unchanged.
- [ ] `a dirty patch path is a red precheck and the edit survives`: an uncommitted edit in a file the patch touches is byte for byte the same afterwards; stage `precheck`.
- [ ] `a staged change elsewhere is a red precheck and stays staged`.
- [ ] `an untracked file outside the patch is never touched`, on the green path and on each red path.
- [ ] `an empty verifyCommand never applies` (stage `precheck`, reason `no verifyCommand`; spec C8), and `a Verify that is not a command is red` (`no-such-command-xyz` → stage `verify`, reason starts with `rc 127`).
- [ ] `a Verify that outlives timeoutMs is red and cleaned up` (`timeoutMs: 300`, Verify `sleep 5`; reason starts with `timed out`).
- [ ] `agent-ci check runs after a green Verify when the worktree has .agent-ci.yml`: with a stub `agent-ci` first in `env.PATH` that exits 1, the result is red at stage `verify` and the worktree is clean; without the file the stub is never run.
- [ ] `the reason is one line of at most 200 characters` for a Verify that prints 5,000 characters on several lines; the log file holds all of it.
- [ ] The git commands this module runs are only: `apply --3way --index`, `diff --cached --quiet`, `status --porcelain -- <paths>`, `rev-parse`, `cat-file -e`, `reset -q -- <paths>`, `checkout -- <paths>`, `commit -q -m`, `log`/`show` for reading. Test `the module's source names no forbidden git command`: its text has no `reset --hard`, `clean`, `stash` or `checkout -b`.

**Verify:** see verifyCommand → exit 0

**Steps:**

- [ ] **Step 1: Write the tests** named above. Build each patch with real git (edit, `git add -N` a new file, `git diff`, then restore), never by hand. Run → FAIL (`Cannot find module '../lib/engine/self_apply'`).
- [ ] **Step 2: Implement `run`** in this order: (1) empty `verifyCommand` → precheck; (2) `patchPaths(patch)`, an error → stage `apply`; (3) `git diff --cached --quiet` non-zero, or `git status --porcelain -- <paths>` non-empty → precheck; (4) note `base` and, for each path, whether it exists in `HEAD` and on disk; (5) write `scratch`, `git apply --3way --index <scratch>`; (6) `git diff --cached --quiet` exits 0 → `the patch changes nothing`; (7) Verify with `zsh -c`, then `agent-ci check` when `.agent-ci.yml` exists; (8) `git commit -q -m <subject>`. Cleanup after any failure from step 5 on: `git reset -q -- <paths>`, then `git checkout -- <the paths that exist in HEAD>`, then delete each path that was neither in `HEAD` nor on disk at step 4. Probed on git 2.54: `checkout` before `reset` fails on a conflicted path (`error: path 'f.txt' is unmerged`).
- [ ] **Step 3: Mutations to run and report:** drop the step 3 precheck → `a dirty patch path is a red precheck and the edit survives` fails; drop the delete of created files → `a failed patch that created a file leaves no untracked file` fails; drop step 6 → `an already-applied patch changes nothing and makes no commit` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(engine): self_apply.run applies a plan patch or restores the worktree`).

```json:metadata
{"files": ["engine/lib/engine/self_apply.js", "engine/test/self_apply.test.js"], "verifyCommand": "cd engine && node --test test/self_apply.test.js", "acceptanceCriteria": ["a clean patch with a green Verify ends in one commit with the plan's subject", "every red path (conflict, not a diff, already applied, red Verify, timeout, agent-ci red) leaves HEAD at base and git status empty", "a failed patch that created a file leaves no untracked file", "a dirty patch path or a staged change is a red precheck and survives", "an empty verifyCommand never applies; a Verify that is not a command is red", "the reason is one line of at most 200 characters; the log holds the output", "the module names no reset --hard, clean, stash or checkout -b"], "modelTier": "standard"}
```

### Task 7: The strategy starts a `self_apply` job

**Goal:** `decide()` asks for a `self_apply` job instead of an implement job when a task qualifies, moves the task to its review step on a green result, and starts the implement job with the reason on a red one.

**Files:**
- Modify: `engine/lib/engine/strategy/spec_driven.js` (`advance`, `onJobDone`, exports)
- Test: `engine/test/engine_strategy_self_apply.test.js` (create)
- Read: `engine/test/engine_strategy.test.js:1-60` (the table-test helpers to copy: `T`, `plan`, `deepFreeze`, the event builders)

**Interfaces:** command out: `{ type: "start_job", kind: "self_apply", task: <n>, tier: "mechanical" }`. Event in: the `job_done` of Global Constraints. Fallback command: `{ type: "start_job", kind: "implement", task: <n>, tier: <the task's tier>, patch_failed: { stage, reason, log } }`. New export: `selfApplies(task)`.

**Acceptance Criteria:** (table tests, every `decide()` input deep-frozen)
- [ ] `a mechanical task with a patch starts a self_apply job, not an implement job`.
- [ ] `no self_apply for: a standard task with a patch, a mechanical task with patch null, an empty or blank verifyCommand, a user-gate task (gate: true)`: each starts the implement job as today.
- [ ] `self_apply green: the task is held for review exactly as after a green check`: for mechanical tasks 1 and 2, both with patches, the events `self_apply 1 green`, `self_apply 2 green` give one batch review of `[1, 2]` when no third task can join; no `run_check` is asked for a self-applied task.
- [ ] `self_apply red: one implement job on the task's tier, with patch_failed`, and nothing else in the command list.
- [ ] `after the fallback the flow is today's`: the implement job's `job_done` gives `run_check`; a red check then gives a `fix` job whose `resume_of` is the implement job; a green one holds the task for review.
- [ ] `a self_apply result never counts as a failure`: after a red self-apply and a later failed implement attempt, the failure count of `implement:<n>` is 1.
- [ ] `replaying the same events gives the same commands` for the green and the red history.
- [ ] `engine/test/engine_strategy.test.js` passes unchanged.

**Verify:** see verifyCommand → exit 0

**Steps:**

- [ ] **Step 1: Write the tests** named above. Run → FAIL (an implement job is started).
- [ ] **Step 2: Implement.** `selfApplies(task)`: tier `mechanical`, `patch` a non-empty string, `verifyCommand` a non-blank string, `gate` not true. In `advance`, the branch for `next`. In `onJobDone`, a branch for kind `self_apply` before the `WORKERS` check: green → `afterGreen(ctx, t)`; red → `t.fresh = true` and the fallback command.
- [ ] **Step 3: Mutations to run and report:** drop the `gate` test in `selfApplies` → the user-gate case fails; drop the tier test → the standard-task case fails; answer a green result with `run_check` → `self_apply green: …` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(engine): the strategy asks for a self_apply job`).

```json:metadata
{"files": ["engine/lib/engine/strategy/spec_driven.js", "engine/test/engine_strategy_self_apply.test.js"], "verifyCommand": "cd engine && node --test test/engine_strategy_self_apply.test.js test/engine_strategy.test.js", "acceptanceCriteria": ["a mechanical task with a patch starts a self_apply job, not an implement job", "no self_apply for a standard task, a null patch, a blank verifyCommand or a user gate", "green: the task is held for review with no run_check", "red: one implement job with patch_failed {stage, reason, log}", "replaying the events gives the same commands; engine_strategy.test.js passes unchanged"], "modelTier": "standard"}
```

### Task 8: The core runs a `self_apply` job in its own process

**Goal:** A pending `self_apply` job is run by the engine itself (no backend, no model, no budget attempt) and ends as one `job_done` event that the strategy answers; a kill at any point leaves one commit at most and never a half-applied worktree.

**Files:**
- Modify: `engine/lib/engine/core.js` (job creation, the tick, `dispatch`, `expand`, the reviewer's review package in `briefFor`), `engine/lib/engine/ledger.js` (`LINES`)
- Test: `engine/test/engine_self_apply.test.js` (create)
- Read: `engine/lib/engine/self_apply.js`, `engine/lib/engine/strategy/spec_driven.js`, `engine/lib/engine/steps.js`, `engine/lib/engine/rebuild.js`, `engine/test/engine_budget.test.js:36-73,304-342` (the in-process harness and the kill-and-resume test with real child processes)

**Constraints:**
- The job is a `jobs` row like any other (`<slug>:self_apply<task>:<n>`), with `model: "none"`, and on its end `state: "done"`, `base`, `head` (green only), `started_at`, `ended_at` and `tokens: 0`. It never has a pane, a window, a brief, a report, a deadline timer or a `budget_reserve` event, and `dispatch()` never hands it to the backend.
- It runs only when a worker job could be dispatched for that spec, and from `dispatch()`: after the checks that keep the turn (no job of another non-parked spec running, `keptSpec()` empty, `pausedNow()` false) and after `yielding()` and `skipPending` have filtered the pending job, and before the usage-limit check. The spec is not `queued`, `done` or `awaiting_you` and is not a lead-run spec (`dispatch`'s own query already says so). A usage-limit pause does not stop it (it spends nothing); every other pause (`pausedNow()`) does.
- It calls `self_apply.run` with the task's `patch`, `verifyCommand` and `commit` from `plan(spec)`, in `wtOf(spec)`, with `timeoutMs` = the check step's timeout, and `scratch` = `<paths.workspace(worktree)>/self-apply/<job id as a file name>.patch`.
- Its result is the `job_done` event of Global Constraints, in the same transaction as the job row's end. The core never emits `job_failed` for this kind (the strategy has no retry row for it).
- `expand` adds, for that event: green → `self_applied {task, sha}` and `green_check {task, sha, rc: 0}`; red → `self_apply_failed {task, stage, reason}`. `ledger.js` renders `Task <n>: self-applied from the plan's patch (<sha>)` and `Task <n>: self-apply failed (<stage>): <reason>`.
- Restart rule: the intent is written (a row, with `base`) before the worktree is touched. An engine that finds an unfinished self-apply at start decides from git alone: `HEAD^` is `base` and `HEAD`'s subject is the task's commit subject → the job ends green with `HEAD`; otherwise the patch's paths are restored as `self_apply.run`'s cleanup does and the self-apply runs again.
- A reviewer's review package counts a `self_apply` job as the task's first job (its `base` starts the commit range) and lists it as `- <job id>: self-applied from the plan's patch, commit <sha>`. The `task_complete` event's `first` is the base of the task's first `self_apply` or `implement` job: `expand`'s query for it (`kind='implement'`, ~1248) takes both kinds. The review package's scope (`briefFor` ~1684) takes `WORKER_KINDS` plus `self_apply`; `WORKER_KINDS` itself does not gain it (line 715 reads a worker's `blocked` status through it).
- Global Constraints "Self-apply never runs" holds for everything this task adds.

**Acceptance Criteria:** (tests in `engine/test/engine_self_apply.test.js`; the spec's worktree is a real repository from `gitRepo()` with a plan `.md` whose patches were made with `git diff`)
- [ ] `a clean patch with a green Verify: one commit, one self_apply job row, no implement job row` (spec acceptance 2); the backend's `start` was never called for the task before its review.
- [ ] `self-apply spends no budget attempt`: `spent_attempts` equals the number of `dispatched` events, there is no `budget_reserve` for the job, its `tokens` is 0, and `engine status <spec>` does not say `(lower bound)`.
- [ ] `a spec at its attempts cap still self-applies, and parks at the next model job`.
- [ ] `a patch that does not apply: clean worktree, self_apply_failed, one implement job` and `a patch whose Verify is red: clean worktree, self_apply_failed, one implement job` (spec acceptance 3, without the brief line, which is Task 9): `git status --porcelain` in the worktree is empty and `HEAD` is the base when the implement job is dispatched.
- [ ] `the review after a self-apply covers its commit`: the review brief's `Commit range:` starts at the self_apply job's `base`, and the package lists the job with its commit.
- [ ] `a self-applied task's events`: `self_applied`, `green_check`, and after its review `task_complete` with `first` = the short base.
- [ ] `a parked spec does not self-apply`, and `a second spec's worktree is never touched`: with two specs queued, the first spec's self-apply leaves the second worktree's `HEAD` and status unchanged.
- [ ] `killed between the commit and the event, then resumed: one commit, the job done green, no implement job`, and `killed before the commit, then resumed: no stray change, and the task ends self-applied or in an implement job, with one commit at most`. Use the real-child-process pattern of `engine_budget.test.js:245-300`, or an injected `opts.selfApply` that kills the process at a chosen point.
- [ ] `engine rebuild --check is clean after a spec with a green and a red self-apply`; `a self_apply job leaves no pane, no window and no watchdog row` (the job row has `pane` NULL, so `closeWindows` and the watchdog rules, which read `jobs` by pane, never see it).
- [ ] `engine/test/engine_budget.test.js` and `engine/test/engine_rebuild.test.js` pass unchanged.

**Verify:** see verifyCommand → exit 0

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/lib/engine/ledger.js", "engine/test/engine_self_apply.test.js"], "verifyCommand": "cd engine && node --test test/engine_self_apply.test.js test/engine_budget.test.js test/engine_rebuild.test.js", "acceptanceCriteria": ["a clean patch with a green Verify: one commit, one self_apply job row, no implement job row", "self-apply spends no budget attempt and no tokens", "a patch that fails to apply or whose Verify is red: clean worktree, self_apply_failed, one implement job", "the review after a self-apply covers its commit", "a kill at any point leaves one commit at most and no half-applied worktree", "a parked spec does not self-apply; another spec's worktree is never touched", "engine rebuild --check is clean"], "modelTier": "frontier"}
```

### Task 9: The fallback brief says why the patch failed

**Goal:** The implement job that follows a failed self-apply carries the strategy's `patch_failed` in its row, and its brief has the one reason line.

**Files:**
- Modify: `engine/lib/engine/core.js` (`apply` `start_job`, `briefFor`)
- Test: `engine/test/engine_self_apply_brief.test.js` (create)
- Read: `engine/test/engine_self_apply.test.js` (its harness)

**Acceptance Criteria:**
- [ ] `apply` copies a `start_job` command's `patch_failed` into the new job's `detail`.
- [ ] The implement brief has exactly one of the three lines of Global Constraints "Fallback brief line", chosen by `stage`, as its own paragraph directly before the task text (`## Task <n>: …`), after the rule prefix, the header and any trial overlay (`improve.overlay`). Tests: `a patch that does not apply: the brief says did not apply cleanly, with git's reason and the log path`, `a red Verify: the brief says Verify was red, with rc and the log path`, `a red precheck: the brief says was not applied`.
- [ ] `the line is there once`: the brief contains `The plan's patch` exactly once.
- [ ] `an implement job with no failed self-apply has no such line` (a standard task, and a mechanical task without a patch).
- [ ] `a retry of the fallback job keeps the line`: after the implement attempt fails once and is retried, the new attempt's brief still has it.
- [ ] The log path in the line exists and holds git's or Verify's output.

**Verify:** see verifyCommand → exit 0

**Steps:**

- [ ] **Step 1: Write the tests** named above. Run → FAIL (the brief has no such line).
- [ ] **Step 2: Implement** the copy in `apply` and the line in `briefFor`.
- [ ] **Step 3: Mutation to run and report:** print the line for every implement brief → `an implement job with no failed self-apply has no such line` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(engine): the fallback implement brief names the patch failure`).

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/test/engine_self_apply_brief.test.js"], "verifyCommand": "cd engine && node --test test/engine_self_apply_brief.test.js", "acceptanceCriteria": ["the fallback implement job's detail carries patch_failed", "its brief has exactly one of the three reason lines, before the task text", "an implement job with no failed self-apply has no such line", "a retry of the fallback job keeps the line"], "modelTier": "standard"}
```

### Task 10: The strategy skips a flagged task's review

**Goal:** A `review: skip` task whose green result carries a diff of declared test files and documentation only goes straight to passed; any other flagged task is reviewed like every task.

**Files:**
- Modify: `engine/lib/engine/strategy/spec_driven.js` (`afterGreen`, `onCheck`, the `self_apply` branch of `onJobDone`)
- Test: `engine/test/engine_strategy_review_skip.test.js` (create)
- Read: `engine/lib/plan_patch.js` (`skipAllowed`, `forcing`)

**Interfaces:** events in: a green `check_result` and a green `self_apply` `job_done` may carry `changed: [<path>…]`. Commands out, when the review is skipped: `{ type: "ledger", kind: "review_skipped", task: <n>, files: <changed.length> }`, then whatever `advance` gives. When a flagged task is reviewed anyway: `{ type: "log", kind: "review_forced", task: <n>, text: "review: skip overridden for task <n>: <first forcing path>" }` (with ` and <k> more` when there are more; `the diff is unknown` when `changed` is missing), then today's commands.

**Acceptance Criteria:** (table tests, inputs deep-frozen)
- [ ] `a flagged task whose diff is its declared tests and docs is passed with no review job`: the commands are `review_skipped` and then the next task's start (or the final review when it was the last task).
- [ ] `the same task whose diff touches engine/lib/** gets its review` (spec acceptance 4): the commands are the `review_forced` log line and what an unflagged task gets.
- [ ] `an undeclared test file or a claude/ rule file forces the review`: `changed: ["engine/test/other.test.js"]` with `files: ["engine/test/a.test.js"]`, and `changed: ["claude/jobs/review.md"]`.
- [ ] `a flagged task with no changed list is reviewed`: a `check_result` without `changed` (an event from before S2, or a diff the core could not read).
- [ ] `the flag never adds a review and an unflagged task is untouched`: for a task without the flag, the commands with and without `changed` are today's, with no `log` line.
- [ ] `a skipped task never joins a batch` (spec C7): mechanical tasks 1 (flagged, skippable diff), 2 and 3 (unflagged): the batch review that follows covers `[2, 3]` only, and task 1 counts as passed for the final review.
- [ ] `a flagged mechanical task whose override fires is batched like any mechanical task`.
- [ ] `a self-applied flagged task skips its review from the job's changed list`: a green `self_apply` `job_done` with a docs-only `changed` gives `review_skipped` and no review job.
- [ ] `the re-check after a fix round is never skipped`: a flagged task that was reviewed, got findings and a fix: its next green check starts the re-review even with a docs-only `changed`.
- [ ] `proceed on verify_red reviews the task` (the architect's `proceed` has no diff).
- [ ] `engine/test/engine_strategy.test.js` and `engine/test/engine_strategy_self_apply.test.js` pass unchanged.

**Verify:** see verifyCommand → exit 0

**Steps:**

- [ ] **Step 1: Write the tests** named above. Run → FAIL (a review job is started for the flagged task).
- [ ] **Step 2: Implement.** `afterGreen(ctx, t, changed)`: when the task is not yet reviewed and `skipAllowed(t.plan, changed)`, mark it passed and return the `review_skipped` command followed by `advance(ctx)`; when it has the flag and is not yet reviewed but the skip is not allowed, put the `review_forced` log line first. Pass `d.changed` from `onCheck` and from the green `self_apply` branch.
- [ ] **Step 3: Mutations to run and report:** call `skipAllowed` with `changed || []` → `a flagged task with no changed list is reviewed` fails; drop the not-yet-reviewed condition → `the re-check after a fix round is never skipped` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(engine): skip the review of a docs-or-tests task the plan flags`).

```json:metadata
{"files": ["engine/lib/engine/strategy/spec_driven.js", "engine/test/engine_strategy_review_skip.test.js"], "verifyCommand": "cd engine && node --test test/engine_strategy_review_skip.test.js test/engine_strategy.test.js test/engine_strategy_self_apply.test.js", "acceptanceCriteria": ["a flagged task whose diff is its declared tests and docs is passed with no review job", "a diff that touches engine/lib/**, an undeclared test file or a claude/ rule file forces the review", "a flagged task with no changed list is reviewed", "the flag never adds a review; a skipped task never joins a batch", "the re-check after a fix round is never skipped"], "modelTier": "standard"}
```

### Task 11: The core reports the diff and logs a skipped review

**Goal:** A green check of a `review: skip` task carries the list of files the task changed, and a skipped review leaves `review_skipped` and `task_complete` events and their ledger lines.

**Files:**
- Modify: `engine/lib/engine/core.js` (`act()` check branch, `expand`), `engine/lib/engine/ledger.js` (`LINES`)
- Test: `engine/test/engine_review_skip.test.js` (create)
- Read: `engine/lib/engine/strategy/spec_driven.js`, `engine/test/engine_self_apply.test.js` (its harness: a real repository as the worktree)

**Acceptance Criteria:**
- [ ] A green `check_result` of a task that has the flag carries `changed`: the output lines of `git diff --name-only <base>..HEAD` in the worktree, where `base` is the `base` of the task's first `self_apply` or `implement` job. A task without the flag gets no `changed` key and costs no git call. When there is no such base or git fails, the key is absent.
- [ ] `a flagged task whose worker changed only its declared test and a doc gets no review job` (spec acceptance 4, first half): the scripted worker commits `engine/test/a.test.js` and `docs/x.md`; the `jobs` table has no `review` row for the task; the spec still ends through its final review.
- [ ] `the same task whose worker also changed engine/lib/x.js gets a review job` (second half), and a `log` event whose text names `engine/lib/x.js`.
- [ ] `a skipped review's events`: `review_skipped {task, files}` and `task_complete {task, first, last, review: "skipped"}`, each once, also after an engine restart between them (the pump applies only the missing one).
- [ ] `the ledger renders a skipped review`: `Task <n>: review skipped (<files> file(s), declared tests and docs only)` and `Task <n>: complete (commits <first>..<last>, review skipped)`; a reviewed task's line still ends `review clean`.
- [ ] `the budget recommendation counts a skipped task as complete`: three skipped tasks with no fix round, then the attempts cap → the cap question recommends `approve` (`SITE_RECS.budget_extend`).
- [ ] `engine rebuild --check is clean` after a spec with a skipped and a forced review.

**Verify:** see verifyCommand → exit 0

**Steps:**

- [ ] **Step 1: Write the tests** named above; the fake backend's scripted worker makes real commits in the worktree repository. Run → FAIL (every task gets a review job).
- [ ] **Step 2: Implement.** In the check branch, add `changed` to the green event for a flagged task. In `expand`, after a strategy command `{type: "ledger", kind: "review_skipped"}`, add the `task_complete` ledger command (`first` as for a reviewed task, `last` the green result's short sha). In `ledger.js`, the `review_skipped` line and the `review: "skipped"` form of `task_complete`.
- [ ] **Step 3: Mutation to run and report:** compute `changed` as `git diff --name-only HEAD~1..HEAD` → write a test worker that makes two commits, the first touching `engine/lib/x.js`, and see `the same task whose worker also changed engine/lib/x.js gets a review job` fail.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(engine): a flagged task's diff decides its review; skipped reviews are logged`).

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/lib/engine/ledger.js", "engine/test/engine_review_skip.test.js"], "verifyCommand": "cd engine && node --test test/engine_review_skip.test.js test/engine_rebuild.test.js", "acceptanceCriteria": ["a green check of a flagged task carries changed = git diff --name-only <first job base>..HEAD; an unflagged task gets none", "a flagged task whose worker changed only its declared test and a doc gets no review job; with engine/lib/x.js it gets one", "review_skipped and task_complete {review: skipped} events, once each, with their ledger lines", "the budget recommendation counts a skipped task as complete", "engine rebuild --check is clean"], "modelTier": "standard", "oneDeliverable": "one behaviour (review skip through the core): its input, its events and their ledger lines"}
```

### Task 12: `engine status` shows spent and cap per spec

**Goal:** Each line of `tmux-ctl engine status` shows the spec's spent attempts and tokens against its caps, and the cap is never `-`.

**Files:**
- Modify: `engine/lib/engine/cli.js` (`cmdStatus` 294: the list line 342, the detail attempts line 350)
- Test: `engine/test/engine_status_budget.test.js` (create); update the whole-line pins of the list view in `engine/test/engine_cli.test.js:232`, `engine/test/engine_status_answered.test.js:88,112,133,144,157` (the `h.line(...)` equalities; the detail view's first line at 95 and 134 does not change) and `engine/test/engine_core.test.js:1669,1675` (test `two integrate-only specs approved together: …`); `grep -rn "keep\b" engine/test/*.test.js | grep -i status` finds any other whole-line pin
- Read: `engine/lib/engine/policy.js` (`loadConfig`, `DEFAULT_BUDGET`), `engine/lib/engine/queue_report.js:117` (the report's Spend line; unchanged)

**Acceptance Criteria:**
- [ ] The list view prints, per spec, `<id>  <state>  <outcome or ->  <integration>[+push]  attempts <spent>/<cap> · tokens <spent>/<cap>`, then ` (lower bound)` when a finished job of the spec has no token count, then the lock-wait text it prints today. The state column stays `shownState(d, s)` (engine-keeps-going: `answered (<answer>), waits for <spec>` for a parked spec with a held answer). Test: `every spec line shows spent and cap`, with three specs (one running, one done, one lead-run with nothing spent, its caps read from `policy.DEFAULT_BUDGET` in the test (60 and 5000000 unless Task 1 raised them; a queued or lead-run spec has no scaled cap yet, assumption 19): `attempts 0/60 · tokens 0/5000000`).
- [ ] `a spec row without its own cap shows the configured default`: `budget_attempts` and `budget_tokens` set to NULL in the row → the caps are `engine.json`'s `budget` when the repository has one (test with `{"budget": {"attempts": 80}}` → `0/80` and `0/<the default tokens>`), else `DEFAULT_BUDGET`. The detail view (`engine status <spec>`) uses the same fallback and never prints `/-`.
- [ ] `an extended cap shows`: after an approved cap question, the line shows the new cap (`/90` for a cap of 60).
- [ ] What the state column shows for an answered spec (engine-keeps-going Task 14) is unchanged; `engine status --waiting` (`  answered: <answer>[ (<note>)], waits for <spec>` for a held answer) and `--unfinished` print what they print today.
- [ ] The list-line pins named under Files are updated to the new line: each keeps its id, state, outcome, integration and lock-wait text exactly and gains the spend pair; no other assertion of those tests changes. `engine_cli.test.js`, `engine_status_answered.test.js` and the named `engine_core.test.js` test pass; the report lists each updated line.
- [ ] Before changing the line, `grep -rn "engine status" bin tools board claude/plugin` and check that nothing parses the list line by position; name what you found in the report.

**Verify:** see verifyCommand → exit 0

**Steps:**

- [ ] **Step 1: Write the tests** named above, calling the CLI's `main` with a captured `io` as `engine/test/engine_cli.test.js` does, on a scratch engine directory. Run → FAIL (the list line has no `attempts`).
- [ ] **Step 2: Implement** one helper that formats the spend of a spec row with the config's caps as fallback, used by the list view and the detail view.
- [ ] **Step 3: Run the Verify command, then commit** (`feat(engine): engine status shows spent and cap per spec`).

```json:metadata
{"files": ["engine/lib/engine/cli.js", "engine/test/engine_status_budget.test.js", "engine/test/engine_cli.test.js", "engine/test/engine_status_answered.test.js", "engine/test/engine_core.test.js"], "verifyCommand": "cd engine && node --test test/engine_status_budget.test.js test/engine_cli.test.js test/engine_status_answered.test.js && node --test --test-name-pattern='second waits for the test lock' test/engine_core.test.js", "acceptanceCriteria": ["every spec line of engine status ends with attempts <spent>/<cap> · tokens <spent>/<cap>", "a row without its own cap shows engine.json's budget or DEFAULT_BUDGET, never -", "an extended cap shows", "--waiting and --unfinished are unchanged", "the list-line pins in engine_cli, engine_status_answered and engine_core tests are updated and pass"], "modelTier": "standard"}
```

### Task 13: `engine status <spec>` counts self-applies and skips

**Goal:** The detail view of a spec says how many tasks were self-applied, how many self-applies failed and how many reviews were skipped.

**Files:**
- Modify: `engine/lib/engine/cli.js` (`cmdStatus`, the detail view)
- Test: `engine/test/engine_status_counts.test.js` (create)

**Acceptance Criteria:**
- [ ] Directly after the attempts line, the detail view prints `  self-applied <a> · self-apply failed <b> · reviews skipped <c>`: the counts of the spec's `self_applied`, `self_apply_failed` and `review_skipped` events.
- [ ] `the counts line shows zeros for a spec with none`.
- [ ] `the counts are the spec's own`: with two specs in the database, each detail view counts only its spec's events.
- [ ] `the list view has no counts`.

**Verify:** see verifyCommand → exit 0

**Steps:**

- [ ] **Step 1: Write the tests** named above: seed `events` rows of the three kinds for two specs in a scratch engine database, call the CLI's `main` with a captured `io`. Run → FAIL (no such line).
- [ ] **Step 2: Implement** the line.
- [ ] **Step 3: Mutation to run and report:** count without `WHERE spec=?` → `the counts are the spec's own` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(engine): engine status counts self-applies and skipped reviews`).

```json:metadata
{"files": ["engine/lib/engine/cli.js", "engine/test/engine_status_counts.test.js"], "verifyCommand": "cd engine && node --test test/engine_status_counts.test.js", "acceptanceCriteria": ["engine status <spec> prints self-applied <a> · self-apply failed <b> · reviews skipped <c> after the attempts line", "zeros for a spec with none", "the counts are the spec's own", "the list view has no counts"], "modelTier": "standard"}
```

### Task 14: The budget cap card's buttons read +50% and Stop

**Goal:** The Discord card of a reached budget cap has a `+50%` button that answers `approve` and a `Stop` button that answers `fail`.

**Files:**
- Modify: `engine/lib/desk/cards.js` (`question(id, wait, holdTag, grace)`, 29–47: the option-button branch only)
- Test: `engine/test/desk_budget_card.test.js` (create)
- Read: `engine/lib/desk/index.js` (`questionCards`, `onTap`), `engine/test/desk_core.test.js` (the desk harness and how a tap is fed in), `engine/test/desk_hold.test.js` and `engine/test/desk_hold_answered.test.js` (the hold card and the edited card of a held answer, engine-keeps-going)

**Acceptance Criteria:**
- [ ] `the cap card's buttons are +50% and Stop`: for a wait with `kind: "budget"`, `step: "core:budget:cap"`, `options: "approve|fail"`, `cards.question` returns two buttons labelled `+50%` and `Stop` with the custom ids it gives today (`ab:desk:<id>:opt:0`, `ab:desk:<id>:opt:1`); the recommended option's button keeps the success style.
- [ ] `labels follow the option word, not its position`: the same wait with `options: "fail|approve"` gives `Stop`, `+50%`.
- [ ] `the cost-unknown question keeps its option words`: step `core:budget:unknown:<job>` → labels `approve`, `deny`, `fail`. `any other kind keeps its option words`: a `stop_class` wait with options `approve|fail` → `approve`, `fail`.
- [ ] `a tap on +50% extends the budget and a tap on Stop fails the spec`: through the desk with a scratch engine (the harness of `desk_core.test.js`), the capped spec the only one at work (with another spec holding the turn the answer would be held, engine-keeps-going): the tap on `opt:0` leaves a `budget_extended` event and the spec running; in a second run the tap on `opt:1` ends the spec with an outcome starting `failed`.
- [ ] The card's text, the wait's `options`, `policy.SITE_RECS` and what `tmux-ctl engine signal <spec> approve|fail` does are unchanged; a hold card (Approve and Deny, custom ids `ab:desk:<id>:hold:approve|deny:<tag>`) and the edited card of a held answer (`cards.edited`) are unchanged.
- [ ] `engine/test/desk_core.test.js`, `engine/test/desk_hold.test.js` and `engine/test/desk_hold_answered.test.js` pass unchanged.

**Verify:** see verifyCommand → exit 0

**Steps:**

- [ ] **Step 1: Write the tests** named above. Run → FAIL (the labels are `approve` and `fail`).
- [ ] **Step 2: Implement** a label map used only for the cap wait.
- [ ] **Step 3: Mutation to run and report:** apply the map to every `kind: "budget"` wait → `the cost-unknown question keeps its option words` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(desk): the budget cap card offers +50% and Stop`).

```json:metadata
{"files": ["engine/lib/desk/cards.js", "engine/test/desk_budget_card.test.js"], "verifyCommand": "cd engine && node --test test/desk_budget_card.test.js test/desk_core.test.js test/desk_hold.test.js test/desk_hold_answered.test.js", "acceptanceCriteria": ["the cap card's buttons are +50% and Stop with unchanged custom ids", "labels follow the option word, not its position", "the cost-unknown question and every other kind keep their option words", "a tap on +50% extends the budget; a tap on Stop fails the spec", "hold cards and edited cards are unchanged; desk_core, desk_hold and desk_hold_answered pass unchanged"], "modelTier": "standard"}
```

### Task 15: `registry validate` warns on patch and review flag

**Goal:** `tmux-ctl registry validate <plan>` prints a `warn:` line for a patch that does not parse, a patch path outside the task's `files`, and `review: skip` on a task with non-test, non-doc files; a plan with none of these prints nothing new.

**Files:**
- Create: `engine/lib/registry/plan_warnings.js`
- Modify: `engine/lib/registry/validate.js` (`main`)
- Test: `engine/test/plan_warnings.test.js` (create)
- Read: `engine/lib/plan_patch.js`, `engine/lib/registry/split.js` (`splitLines`: its `warn:`/`note:` lines are printed by `validate` today), `engine/lib/engine/compile.js` (how a task's metadata is read; task `N` is the task's position in `.tasks.json`, from 1), `engine/test/manifest.test.js` (how `validate` is tested on a scratch repository)

**Interface:** `planWarnings(planText, tasksJsonText)` → an array of the warning lines of Global Constraints, in task order; `[]` for text it cannot parse.

**Acceptance Criteria:**
- [ ] `a patch git cannot parse draws a warning with git's reason`: `warn: Task 2: Patch block does not parse as a diff: <the first line git printed>`.
- [ ] `a Patch line with no closed diff fence draws the same warning`: the reason is `no closed diff fence after **Patch:**`. A line with other text beside `**Patch:**`, or `**Patch:**` inside a sentence, draws nothing.
- [ ] `a patch path outside the task's files draws one warning per path`.
- [ ] `review: skip beside a non-test, non-doc file draws one warning naming every such file`, and `review: skip on tests and docs only draws nothing`.
- [ ] `a plan with neither draws nothing` (spec acceptance 6), and so does a task whose patch parses and stays inside its `files`.
- [ ] `validate prints the warnings after its defects and keeps its exit code`: on a scratch repository, a plan with a valid manifest and one bad patch → the `warn:` line on stdout, exit 0; the same plan with a manifest defect → the defect line, the `warn:` line, exit 1. A clean plan prints nothing and exits 0.
- [ ] `engine/test/manifest.test.js` passes unchanged.

**Verify:** see verifyCommand → exit 0

**Steps:**

- [ ] **Step 1: Write the tests** named above; make the good patches with real git. Run → FAIL (`Cannot find module '../lib/registry/plan_warnings'`).
- [ ] **Step 2: Implement** `planWarnings` with `plan_patch.section`, `patchOf`, `patchPaths` and `unskippable`, and print its lines in `validate.js` after the defect lines and after the lines of `splitLines`, so existing output keeps its order.
- [ ] **Step 3: Mutation to run and report:** return the warnings as defects (exit 1) → `validate prints the warnings after its defects and keeps its exit code` fails.
- [ ] **Step 4: Run the Verify command, then commit** (`feat(registry): validate warns about a bad patch block or review flag`).

```json:metadata
{"files": ["engine/lib/registry/plan_warnings.js", "engine/lib/registry/validate.js", "engine/test/plan_warnings.test.js"], "verifyCommand": "cd engine && node --test test/plan_warnings.test.js test/manifest.test.js", "acceptanceCriteria": ["a patch git cannot parse, or a Patch line with no closed diff fence, draws the does-not-parse warning", "a patch path outside the task's files draws one warning per path", "review: skip beside a non-test, non-doc file draws one warning", "a plan with neither draws nothing", "validate prints the warnings after its defects and keeps its exit code"], "modelTier": "standard"}
```

### Task 16: `writing-plans-extras` gains the two planner rules

**Goal:** The skill has a section 16 with the two planner rules, and its closing checklist names them.

**Files:**
- Modify: `claude/skills/writing-plans-extras/SKILL.md` (`~/.claude/skills/writing-plans-extras` is a symlink to this directory: edit the file in the worktree, never the path under `~/.claude`)

**Acceptance Criteria:**
- [ ] The file has the section of Step 1, word for word, directly before `## Before you finish`.
- [ ] The sentence of `## Before you finish` has the clause of Step 2.
- [ ] No other line of the file changes (`git diff --stat` shows one file; every removed line is the one sentence Step 2 rewrites).

**Verify:** see verifyCommand → exit 0

**Steps:**

- [ ] **Step 1: Insert this section** directly before the line `## Before you finish`, with one blank line before and after it:

````markdown
## 16. A mechanical task carries its patch; a docs-or-tests task may skip review

The engine applies a `mechanical` task's patch itself, with no model call, when the patch applies and the task's Verify is green. When either fails it puts the worktree back and starts the normal implement job, so a patch can only save a job, never break a task.

- A `mechanical` task whose steps hold its complete code also carries that change as a patch: inside the task's own section of the plan `.md`, a line that is `**Patch:**` and nothing else, then a fenced `diff` block. Generate it, never type it: make the change in a scratch worktree at the state the branch will have when the task starts (the base plus the earlier tasks' patches, in order), run the task's Verify there, and paste the output of `git diff` (run `git add -N <file>` first for a new file). A typed patch has no blob ids and usually fails to apply.
- The patch touches only paths in the task's `files`, and the task's commit step names the subject the engine commits with (`git commit -m "<type>(<scope>): <subject>"`).
- A task that edits only documentation (`docs/**`, `*.md` outside `claude/`) or the test files its `files` declare may carry `"review": "skip"` in its json:metadata. The flag can only skip a review: the engine reviews the task anyway when its diff touches any other file. Never put it on a task whose `files` include code, config or a rule file under `claude/`.
- `tmux-ctl registry validate <plan>` prints a `warn:` line for a patch that does not parse, a patch path outside the task's `files`, and `"review": "skip"` beside a non-test, non-doc file. Fix the plan; do not commit it with the warning.

Example: a task that adds one test file and a README paragraph carries both as one patch and `"review": "skip"`; the engine commits it and moves on without starting a worker or a reviewer.
````

- [ ] **Step 2: In the paragraph under `## Before you finish`**, replace the text

```
the plan carries a `json:manifest` that `registry validate` accepts,
```

with

```
the plan carries a `json:manifest` that `registry validate` accepts with no `warn:` line about a patch or a review flag, every mechanical task with complete code carries a generated `**Patch:**` block, `"review": "skip"` sits only on tasks whose files are tests and docs,
```

- [ ] **Step 3: Run the Verify command.** Then `git diff --stat` → one file.
- [ ] **Step 4: Commit.**

```bash
git add claude/skills/writing-plans-extras/SKILL.md
git commit -m "docs(skills): writing-plans-extras: patch blocks and the review flag" -- claude/skills/writing-plans-extras/SKILL.md
```

End the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["claude/skills/writing-plans-extras/SKILL.md"], "verifyCommand": "F=claude/skills/writing-plans-extras/SKILL.md; grep -q '^## 16\\. A mechanical task carries its patch; a docs-or-tests task may skip review$' $F && grep -q 'every mechanical task with complete code carries a generated' $F && test \"$(grep -n '^## 16\\. ' $F | cut -d: -f1)\" -lt \"$(grep -n '^## Before you finish' $F | cut -d: -f1)\"", "acceptanceCriteria": ["section 16 is in the file, word for word, directly before Before you finish", "the closing sentence has the new clause", "no other line changed"], "modelTier": "mechanical"}
```

### Task 17: E2E: self-apply, fallback, skipped and forced review

**Goal:** One scratch spec runs through the engine with all four S2 paths and its rows, events, briefs and status output match the spec's acceptance list; the two read-only checks against the real engine db and the real plans pass.

**Files:**
- Test: `engine/test/engine_s2_e2e.test.js` (create)
- Read: `engine/test/engine_self_apply.test.js`, `engine/test/engine_review_skip.test.js` (their harnesses), `~/.local/state/agent-board/engine/agent-board.sqlite` (read-only), `docs/superpowers/plans/` (read-only)

**Acceptance Criteria:**
- [ ] The test's spec has four tasks in a real repository from `gitRepo()`: task 1 mechanical, a clean patch to `docs/x.md`, `review: skip`; task 2 mechanical, a patch made against a file the test then changes (so it no longer applies); task 3 standard, `review: skip`, `files` a test file and a doc, whose scripted worker changes exactly those; task 4 standard, `review: skip`, same `files`, whose scripted worker also changes `engine/lib/x.js`.
- [ ] `the job rows`: `self_apply` rows for tasks 1 and 2 only; `implement` rows for tasks 2, 3 and 4 only; `review` rows for tasks 2 and 4 only; one `final_review` row. Task 1 cost no model job at all.
- [ ] `the events`: one `self_applied` (task 1), one `self_apply_failed` (task 2), two `review_skipped` (tasks 1 and 3), `task_complete` for all four tasks.
- [ ] `the briefs`: every brief file starts with its kind's rule text and none contains `worker.md` (spec acceptance 1); the task 2 implement brief has the `did not apply cleanly` line (acceptance 3).
- [ ] `the spend`: `spent_attempts` equals the number of `dispatched` events (6: three implement, two review, one final review), and `engine status <spec>` prints `attempts 6/<cap>` (the cap is `policy.scaledBudget(4).attempts`: 60 for a four-task plan, unless Task 1 raised the default) and `self-applied 1 · self-apply failed 1 · reviews skipped 2`.
- [ ] `the repository`: the branch has one commit per task, task 1's with the plan's subject; `git status --porcelain` is empty at the end.
- [ ] Real state, read-only, run once and quoted in the report: `engine status --project agent-board` from the worktree prints a spent/cap pair on every spec line, as many lines as the `specs` table has rows (16 rows and 0 matching lines on 2026-12-07, before S2; 37 rows and 0 matching lines at the 2026-12-20 refresh, read-only).
- [ ] Real state, read-only: `planWarnings` over every plan in `docs/superpowers/plans/` that has a `.tasks.json` returns no warning, and the command prints how many plans it checked (more than 0).

**Verify:** see verifyCommand → exit 0; its last two lines are `specs=<n> lines=<n>` with equal numbers and `plans=<n> warns=0`

**Steps:**

- [ ] **Step 1: Write the test** with the five named checks on one engine run (fake backend; the scripted workers of tasks 2, 3 and 4 make real commits). Run → it should pass on this branch; if a check fails, the defect is in the task that owns that path: report it, do not weaken the check.
- [ ] **Step 2: Run the two real-state commands** of the Verify command from the worktree and paste their output lines into the report.
- [ ] **Step 3: Run the Verify command, then commit** (`test(engine): S2 end to end: self-apply, fallback, skipped and forced review`).

```json:metadata
{"files": ["engine/test/engine_s2_e2e.test.js"], "verifyCommand": "cd engine && node --test test/engine_s2_e2e.test.js && cd .. && { n=$(sqlite3 -readonly ~/.local/state/agent-board/engine/agent-board.sqlite 'SELECT COUNT(*) FROM specs'); m=$(node engine/bin/engine.js status --project agent-board 2>/dev/null | grep -cE ' attempts [0-9]+/[0-9]+ · tokens [0-9]+/[0-9]+'); echo \"specs=$n lines=$m\"; test \"$n\" -gt 0 && test \"$n\" -eq \"$m\"; } && node -e 'const fs=require(\"fs\"),w=require(\"./engine/lib/registry/plan_warnings\");let c=0,n=0;const d=\"docs/superpowers/plans/\";for(const f of fs.readdirSync(d)){if(!f.endsWith(\".md\")||!fs.existsSync(d+f+\".tasks.json\"))continue;c++;n+=w.planWarnings(fs.readFileSync(d+f,\"utf8\"),fs.readFileSync(d+f+\".tasks.json\",\"utf8\")).length}console.log(\"plans=\"+c+\" warns=\"+n);process.exit(c>0&&n===0?0:1)'", "acceptanceCriteria": ["one engine run with a self-apply, a fallback, a skipped and a forced review has the job rows, events, briefs, spend and commits listed", "real state, read-only: engine status prints a spent/cap pair on every spec line of the live db", "real state, read-only: planWarnings over every real plan returns no warning, with the number of plans checked printed"], "modelTier": "standard"}
```
