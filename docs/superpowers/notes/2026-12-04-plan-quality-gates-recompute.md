# plan-quality-gates: recompute, before and after

## Before and after

These figures cover the last lines of the live logs (`docs/superpowers/metrics/runs.jsonl` and `tasks.jsonl` in the main checkout) as copied at `2026-12-04T23:25:23Z`. Both passes ran on scratch copies with the plan-quality-gates code at `e0cfa34`: `backfill --recount-touched --apply` ended `2 records recounted`, and `backfill-tasks --rederive` printed `rederived 347 tasks in 47 specs`.

| figure | before | after |
|---|---|---|
| mechanical escalation (haiku) | 1/47 | 0/57 |
| mechanical escalation (sonnet) | 7/7 | 2/10 |
| forecast median recall | 0.8947 over 51 runs | 0.9000 over 51 runs |
| runs below 0.5 | 6 | 4 |
| median fix rounds per spec | 7 over 51 runs | 7 over 51 runs |

Mechanical escalation for tasks with no model family went from 0/46 to 0/33. The recount skips two runs and names them on stdout (its stderr was empty), and `--rederive` skips the execution-analytics run whose plan changed and names it on stderr; the lines are quoted below. Fast-forwarded runs count every non-merge commit in their range (a known limit of the own-files rule). Neither pass touches `fix_rounds`, so that median is identical by construction. For a task that gains an owner, `--rederive` leaves its tokens, usd and `partial` fields as they were.

Recount, stdout:

```
skipped docs/superpowers/specs/2026-11-12-execution-analytics-design.md#part-2: manifest declared 17 -> 12: not the plan it was recorded against
skipped docs/superpowers/specs/2026-11-10-pcee-engine-design.md#part-3: manifest source would change tasks -> manifest
```

Rederive, stderr:

```
metrics: backfill-tasks: skipped docs/superpowers/specs/2026-11-12-execution-analytics-design.md#part-2: plan docs/superpowers/plans/2026-11-21-execution-analytics-part2.md differs from recorded docs/superpowers/plans/2026-11-16-execution-analytics-part-1.md
```

## Runs below 0.5

| spec | batch | recall before | recall after | below 0.5 after |
|---|---|---|---|---|
| 2026-11-05-queue-keep-awake-design.md | backfill | 0.3333 | 0.3333 | yes |
| 2026-11-09-remote-access-design.md | backfill | 0.4483 | 0.4483 | yes |
| 2026-11-10-fast-test-suite-design.md | 2026-11-11-1 | 0.2679 | 0.2679 | yes |
| 2026-11-11-discord-replaces-telegram-design.md | 2026-11-11-1 | 0.3827 | 0.3827 | yes |
| 2026-11-25-engine-desk-design.md | 2026-11-25-1 | 0.3585 | 0.5938 | no |
| 2026-11-26-stall-watch-design.md | 2026-11-25-1 | 0.2807 | 0.9412 | no |

## Apply on main

Task 9's Step 2 (lead only, on `main` after the merge). In this dry run the recount pass finished within 13 minutes of the copy and the rederive pass within 36 minutes, with both running at once, so run these as a background job.

```zsh
cd /Users/francisco.ruiz/agent-board; M=docs/superpowers/metrics
wc -l $M/runs.jsonl $M/tasks.jsonl; shasum $M/runs.jsonl $M/tasks.jsonl
python3 board/metrics.py backfill --recount-touched | tail -1
python3 board/metrics.py backfill --recount-touched --apply | tail -1
python3 board/metrics.py backfill-tasks --rederive
wc -l $M/runs.jsonl $M/tasks.jsonl
```
