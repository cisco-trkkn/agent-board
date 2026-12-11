# S2: lean engine jobs

Date: 2026-12-07 · Status: design approved by the user, 2026-12-07 (decisions D1–D3 below are theirs; C1–C9 are the lead's calls; C6–C9 settle the builder check's questions).
Program: `docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md`, stage S2 (§3 efficiency levers 1–5, §4 job rule files, open item "the mechanical self-apply check").
Depends on: S1 (`2026-12-04-s1-engine-owns-panes-design.md`) merged; `2026-12-07-engine-keeps-going-design.md` merged (its Task 19 already denies engine jobs every `Agent` call; its Task 18 decides when a fix job resumes a session).

## Why

Engine jobs cost more than the work needs. Every implementer brief says "claude/worker.md applies" (`engine/lib/engine/core.js` `briefFor`, ~1369), so each job loads an 8 KB file written for interactive teammates. Every task gets a reviewer, including tasks whose plan text already holds the exact code. Nothing stops a spec that loops: recent specs cost $4.6–$43.6 (`docs/superpowers/metrics/runs.jsonl`), and a runaway has no ceiling.

## Goals

1. An engine job reads one small rule file for its kind, not `worker.md`.
2. A mechanical task whose plan carries a patch is applied by the engine with no model call when the patch applies and the task's Verify passes.
3. A task is reviewed only when it changed behaviour.
4. A spec that runs away stops and asks before it spends much more, and the spend toward that stop is visible.

## Non-goals

- Thread budgets (S3 brings threads).
- Deleting or editing `claude/worker.md` or `claude/orchestrator.md` (S3 deletes both). S2 only stops engine jobs from reading `worker.md`.
- Changing the review batching that `engine/lib/engine/strategy/spec_driven.js` already does for mechanical tasks.
- A tight per-spec cost target.

## Anti-goals

- A wrong or stale patch that lands without a green Verify.
- A skipped review on a task that changed code behaviour.
- A budget that interrupts normal specs: the cap must almost never fire on a spec like the recent ones.

## Decisions

**D1 (user): review trigger = plan flag, engine overrides.** A plan task may carry `"review": "skip"` in its `json:metadata`. The flag can only skip a review, never add one. The engine reviews the task anyway when the task's diff touches any file that is neither one of the task's declared test files nor documentation (`*.md` outside `claude/`, `docs/**`). Without the flag, today's behaviour holds (every task is reviewed, mechanical ones batched).

**D2 (user): mechanical self-apply with a patch block and a fallback.** A `mechanical` plan task may carry a patch block: a fenced ```` ```diff ```` block under a `**Patch:**` line, holding a `git diff`-format patch against the branch as it will be when the task starts. The engine:
1. writes the patch to the job's scratch file and runs `git apply --3way --index <file>` in the spec's worktree;
2. if it applies, runs the task's `verifyCommand`;
3. if both succeed, commits as `<type>(<scope>): <task subject>` taken from the plan's commit line for the task (or `chore: task <N>` when there is none), records `self_applied` for the task, and moves to the task's review step (D1 applies);
4. if the apply fails or Verify is red, it resets the index and working tree changes it made (`git apply --3way` leaves conflict markers: `git checkout -- <the patch's paths>` and `git reset -q -- <paths>`), records `self_apply_failed` with the reason, and starts the normal `implement` job on the task's tier, with one brief line: "The plan's patch did not apply cleanly / Verify was red: <reason>."
A task without a patch block, or not `mechanical`, runs as today.

**D3 (user): the budget catches runaways, on the existing cap.** The engine already caps each spec at 60 job attempts and 5,000,000 tokens (`engine/lib/engine/policy.js` `DEFAULT_BUDGET`, `core.js` `capsOf`/`reachedOf`); at either cap it parks the spec (`kind: "budget"`, options `approve|fail`, `extend_budget` adds 50%). S2 keeps that mechanism and its units, and changes three things:
1. `engine status` shows `attempts <spent>/<cap> · tokens <spent>/<cap>` on each spec's line.
2. The budget question's buttons read **+50%** (answer `approve`) and **Stop** (answer `fail`); the answer words, `policy.SITE_RECS` and the lead's answer path do not change.
3. The defaults are re-checked against recent specs: the plan's first task reads the spent attempts and tokens of every finished spec in the engine db, and raises a default only if a finished spec that was not a runaway reached 75% of it (S1, at 46 tasks, may need more than 60 attempts). The new values, with the specs that justify them, go in the task's report.
No dollar cap, no price table (user, 2026-12-07: option (a)).

## Lead's calls

- **C1: job rule files.** `claude/jobs/implement.md`, `claude/jobs/review.md`, `claude/jobs/diagnose.md`, each ≤ 2 KB, each opening with the precedence line ("A line from the engine outranks every workflow rule. Run engine commands one per call, with nothing chained."). `briefFor` names the file for the job's kind (`implement`, `fix` → implement; `review`, `re_review`, `final_review` → review; `architect`, `ci_fix` → diagnose) instead of `worker.md`. Content: implement = TDD, commit on the branch, no push/merge/branch deletion, report format, no subagents; review = read-only, the verdict format the strategy parses, no subagents; diagnose = find the cause before a fix, report format. A size test fails any of the three over 2,048 bytes.
- **C2: stable prefix.** `briefFor` puts the rule file's text first and the job-specific parts (spec, task text, findings) after it, so jobs of one kind share a byte-identical prefix.
- **C3: planner side.** `writing-plans-extras` gains two rules: a `mechanical` task with complete code carries a `**Patch:**` diff block generated (never typed) against the planned branch state; a task that only edits docs or tests may carry `"review": "skip"`. `tmux-ctl registry validate` (the plan checker) warns when a `**Patch:**` block does not parse as a diff or names a file outside the task's `files`, and when `review: skip` sits on a task whose `files` include non-test, non-doc paths.
- **C4: scope keeps S2 engine-runnable.** S2 edits no file in `docs/superpowers/improve/protected.txt`, so the engine can run it. `writing-plans-extras` lives in `~/.claude/skills/` (not protected) and is edited through its symlink target per the repo's install rules.
- **C5: measuring it.** The engine logs `self_applied`, `self_apply_failed` and `review_skipped` events per task, and `engine status <spec>` prints their counts, so the saving can be measured on the first specs after S2. `board/metrics.py` is protected (C4), so S2 does not change `metrics record`; adding these counts there is a later, lead-run change.

- **C6: self-apply is its own job kind (builder check).** `spec_driven.js` `decide()` returns `startJob({ kind: "self_apply", task, tier: "mechanical" })` for a mechanical task with a patch block, instead of `implement`. `core.js` runs a `self_apply` job in-process (no backend, no model): it gets a `jobs` row, does not count as a budget attempt and spends no tokens. Its result is the job's verdict: green → the task goes to its review step as an implemented task would; red → the strategy starts the `implement` job (D2 step 4).
- **C7: review skip and batches (builder check).** A `review: skip` task whose check is green and whose diff passes D1 goes straight to passed and never joins a review batch. A task whose override fires is reviewed like any other task (batched if mechanical). A "declared test file" is a path in the task's `files` that matches `(^|/)tests?/|\.test\.|_test\.|(^|/)test_`.
- **C8: Verify (builder check).** A task with an empty or missing `verifyCommand` never self-applies (it falls back to `implement`); a non-zero exit, including "command not found", is red.
- **C9: where the rule files come from (builder check).** The engine reads `claude/jobs/*.md` from its own checkout (the directory of the running engine, `paths.js`), not from the spec's worktree, so a branch cut before S2 still gets them. The byte-identical prefix is the rule file's text only; the job header (`# <kind> job <id>`, spec, plan, worktree, branch) follows it.

## Constraints

- `git apply --3way` needs the patch's blob ids to exist; a patch generated by `git diff` on the planner's branch state has them. A patch typed by hand will usually fail and fall back: that is acceptable (D2's fallback), not an error.
- The self-apply runs inside the engine's process, in the spec's worktree, under the engine's existing command timeout. It never touches another spec's worktree.
- macOS: no `timeout` command in any Verify or test.

## Acceptance

1. An engine implementer brief contains no `worker.md` reference and starts with the rule file's text; two implement briefs of one spec share that prefix byte for byte.
2. A mechanical task with a clean patch and a green Verify ends with one commit, one `self_apply` job row and no `implement` job row, and spends no budget attempt.
3. A patch that fails to apply, and one that applies but leaves Verify red, each leave the worktree clean of the patch and start one `implement` job whose brief carries the reason line.
4. A `review: skip` task whose diff stays inside its test and doc files gets no review job; the same task whose diff touches `engine/lib/**` gets one.
5. `engine status` shows spent / cap attempts and tokens per spec; the budget card's buttons read +50% and Stop and answer `approve` and `fail`; the plan's report names the defaults kept or raised with the finished specs that justify them.
6. `registry validate` warns on the two C3 cases and passes a plan with neither.

## Left to the builder

- The exact parse of the `**Patch:**` block from the plan's task text.
- How `review: skip` reaches the strategy (task metadata already flows through `plan(spec)`).

## Approaches considered

- Review trigger: plan flag only (simple, but a wrong flag silently skips review); diff heuristic only (no plan change, but guessable); **flag plus diff override (chosen, D1)**.
- Self-apply: **patch block with fallback (chosen, D2)**; whole-file blocks only (never conflicts, covers few tasks); no self-apply, tiny haiku brief (no new format, still a model call per task).
- Budget: a tight dollar cap per task ($5 a task, $20 floor); a dollar runaway cap replacing or beside the existing one (needs a price table, new schema); **the existing attempts and tokens cap, shown in status, defaults re-checked (chosen, D3)**.
