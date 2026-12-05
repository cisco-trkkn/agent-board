# Plan metrics fixes and the split-task warning

Date: 2026-12-04 · Status: approved (user, 2026-12-04) · From ideas (2026-11-30, metrics improve loop): split multi-deliverable standard tasks; check each plan's file forecast against callers and tests; tag a task mechanical only when Haiku can finish it; and (2026-11-24) metrics `parse_ledger` misses the multi-task dispatch form.

## Intent

The metrics improve loop proposed three plan-writing rules from its numbers. A builder check (2026-12-04) found two of those numbers are measurement errors, not plan problems:

- **Mechanical escalations.** The 3 "mechanical tasks that escalated on Sonnet" (batches 2026-11-23..25) did not lack code: pcee part-1 T14 was verify-only; part-3 T4 carried full code, its ledger says dispatched to Haiku and approved with 0 fix rounds, yet `model_used` is `sonnet`; stall-watch T4 was dispatched at standard by the lead on purpose. All-time, Haiku mechanical tasks escalated 1 in 47.
- **Forecast recall.** The six runs with recall below 0.5 count as "touched" every file in `base..head`, which includes other specs' work merged meanwhile. All 40 of stall-watch's "missed" files belong to the desk spec; its own commits touched exactly its 17 declared files.

The user chose (2026-12-04) to fix the measurement first, keep only the split rule, and add it as a validator warning. The mechanical and forecast rules go back to the ideas file until corrected metrics show a real gap.

Success: re-running the metrics on existing batches attributes each task's model to its implementer, counts only a spec's own files as touched, and gives multi-task dispatch lines their owners; a plan with a standard task that joins deliverables gets a warning line.

## Goals

1. **Multi-task dispatch lines** (`board/metrics_tasks.py:51`, `parse_ledger`): `Tasks 1, 5, 8: …; dispatched c-t1, c-t5, c-t8 (sonnet) …` gives task 1 owner `c-t1`, task 5 `c-t5`, task 8 `c-t8`, each model `sonnet`. Owners pair with tasks in order; when the counts differ, every task gets every owner, never none.
2. **`model_used` is the implementer's model** (`board/metrics_tasks.py:255-285`). Today the `usage` source takes the model with the most tokens among the records matched to the task, which can be a reviewer's or the lead's. It counts only the implementer's records (the task's owner(s) from the ledger); when the ledger names the dispatch model and usage disagrees, the ledger wins and `model_source` says `ledger`. `escalated` is true only when the task was re-dispatched on a different family than its tier maps to (a later `dispatched … (<model>)` line for the same task), not when a reviewer's model differs.
3. **Touched files are the spec's own** (`board/metrics.py:584-590`, `_numstat(base, head)`): count only files changed by the spec branch's own commits (non-merge commits reachable from head and not from the target at the time of the merge, or an equivalent that excludes work merged or rebased in from the target). Recall and precision use that set.
4. **Recompute.** After 1-3, rebuild `runs.jsonl` and `tasks.jsonl` for existing batches with the existing backfill path, and report the before/after of: mechanical escalation rate by model, forecast median recall and the runs below 0.5, median fix rounds per spec.
5. **Split rule.** A new section in `claude/skills/writing-plans-extras/SKILL.md`: a `standard` task whose subject or acceptance criteria join separate deliverables is split into one task per deliverable, each with its own Verify command; plus a clause in "Before you finish".
6. **Split warning in `registry validate`** (`engine/lib/registry/validate.js`): a `warn: standard task joins deliverables: Task N (<what was joined>)` line for such a task. A warning does not change the exit code. A task's `json:metadata` `"oneDeliverable": "<why>"` silences it and prints `note: Task N one deliverable: <why>`.

## Non-goals

- The mechanical-tier and forecast-check rules and gates (back to the ideas file, with the reason).
- The before/after test of spec-boundary handoffs (idea 2026-11-20): stays an idea.
- Blocking plans on the split rule. It is a warning until corrected metrics say otherwise.
- Changes to `writing-plans` (the superpowers plugin) or model routing.

## Anti-goals

- A metrics fix that changes history silently: the recompute (goal 4) writes a before/after table into the plan's final report and commits the rebuilt files on their own.
- A warning so noisy it is ignored: on existing plans with a `.tasks.json`, it fires on at most 1 in 5 standard tasks; the plan records the count.

## Constraints

- Tests: Python unittests for goals 1-3 on canned ledgers, usage records and a temp git repo with a branch that merged its target mid-way and one that was rebased; node tests for the warning and its silencing on fixture plans.
- The recompute uses existing backfill commands; if one does not cover a field, the plan adds the narrowest flag that does.
- `tmux-ctl registry validate` exit codes are unchanged for every existing plan.

## Approaches

- **A. Fix the metrics first, split rule as a warning (chosen).** The evidence for two rules was a measurement artifact; fixing it costs little and makes the next improve-loop proposals trustworthy.
- **B. All three checks as warnings.** Keeps the gate idea but acts on weak evidence.
- **C. All three as blocking gates, backtested on hand-picked cases.** The metrics would keep proposing rules from wrong numbers.

## Left to the builder

- How the spec's own commits are found (goal 3), within its definition.
- The split heuristic, within the noise limit.
- Wording of the skill section, following `writing-for-agents`.
- Task split and order.
