# K2 live check

Result: FAIL. Failed checks: `Filter check` (the B filter counted hold requests as user actions; fixed after the check, see that section) and `Compare` (the plain command answers `unknown config engine-c2` until the branch is merged, and that run appended one `error` line to main's `runs.jsonl`). `Gate`, `Backfill dry run` and `Suites` came out as expected.

## Before

Command: `python3 board/metrics.py gate K2; echo rc=$?`

```
gate K2: too early
compare engine-c1: continue
rc=3
```

Checked on 2026-12-22 at head `050308d6`.

## Filter check

All queries ran with `sqlite3 -readonly` on `~/.local/state/agent-board/engine/agent-board.sqlite`. The rows are live, so counts are those of this run.

- User `signal` rows: 110. With `payload.note = 'from Discord'`: 51.
- With a `button` or `approval` row of the same spec within 10 s: **1** (signal 1504, approval row 1502). Unmatched: **50**: 216, 218, 235, 240, 424, 425, 426, 946, 948, 1047, 1180, 1227, 1462, 1463, 1468, 1499, 1509, 1518, 1522, 1534, 1556, 1595, 1597, 1702, 1892, 2203, 2229, 2231, 2233, 2511, 2521, 2523, 2535, 2581, 2588, 2591, 2607, 2612, 2622, 2668, 2672, 2808, 3000, 3011, 3064, 3081, 3093, 3110, 3121, 3152.
- The "same spec" test cannot match a tap: all 93 `button` rows have no `spec`.
- Ignoring `spec`, 47 signals pair one to one with a `button` row 0 to 10 s earlier. The other 4 have a tap further back: 424, 425 and 426 share their instant with the `used_at` of question cards c102, c103 and c104, tapped about 184 s earlier (rows 417 to 419); 1463 follows tap 1460 by 12.8 s. That last pairing rests on the card times and row order, not on a key the rows share.
- So the exclusion of `from Discord` signals holds up: each has a tap that is counted.

**The pairing with `approval` rows is not one to one, and there the B filter is wrong.** An `approval` row is not the user's approval. It is the engine's hold request, written by the hold hook when a job makes a held call (`engine/lib/engine/hold.js`, the insert with `source: "approval"`). `metrics_k2.classify` counts it as the user action `hold`, and the tap that answers it is counted again as `answer`. A request nobody answered, or one the engine dropped, is counted too.

How the total moves, over the whole database (before the per-spec window placement): the filter counts **438** rows; without the 86 `approval` rows it counts **352**. The engine side is overstated by 86 rows (24% above 352). Taps on hold cards number 39, on 33 distinct buttons (6 repeat taps, each counted).

No recorded number is affected yet: there is no `engine-c2` spec, and the baseline has no engine rows. Nothing was edited to make this pass. It goes to the lead in this job's report.

Fixed afterwards (2026-12-22, fix job): `metrics_k2.classify` no longer counts `approval` rows, and the spec's B filter is amended. The new `classify` over the live database, read-only, counts **352** rows (`answer` 152, `message` 181, `rescue` 15, `nudge` 3, `drop` 1) and skips all 86 `approval` rows. The sections below were run before the fix; the baseline has no engine rows, so their baseline numbers do not depend on it.

## Compare

The plain command, run with this branch's `bin/tmux-ctl` (the live `tmux-ctl` runs `main`):

```
$ bin/tmux-ctl metrics compare engine-c2; echo rc=$?
metrics: compare: unknown config engine-c2
rc=1
```

`board/metrics.py` reads configs, gates and the run log from the **main** checkout (`mdir`), which has no `engine-c2.md` before the merge. This failed run appended one line to main's `runs.jsonl` (see `Backfill dry run`).

The output below is the view after the merge, obtained read-only: this branch's code and configs (`metrics.mdir` pointed at the worktree) on main's live run log (`metrics.LOG_OVERRIDE`). It is not the plain command.

```
compare engine-c2 (K2: the user's attention per merged spec)
Verdict: too early

Challenger specs: 0 over 0 batches; 0 in the interventions index
Baseline specs: 42; 0 in the interventions index (the headline has fewer baseline specs than the 42 recorded: the rest have no user_turns)
Target interventions_per_spec (max 1.0): index -, mean - vs -, not met
Guardrail cost_per_point (max 1.5): index -, not met
Printed, no target: interventions_per_point ratio of means -; lead_time_h median - vs 182.6
Recorded counts, median challenger vs baseline (all baseline specs, with or without user_turns): questions - vs 0.0, handoffs - vs 1.0, rulings - vs 9.0, parked - vs 16.0
Printed, not in the veto (no baseline data): red CI rounds 0 over 0 scored challenger specs; escaped defects 0 (within 14 days)
Quality veto: does not hold
  failed specs: challenger 0/0 (0.00), baseline 2/42 (0.05), limit 1.5x and 2 hit ok
  post-merge fixes: challenger 0/0 (0.00), baseline 0/0 (0.00), limit 1.5x and 2 hit ok; unscored 0 challenger, 42 baseline
  fix waves: challenger 0/0 (0.00), baseline 33/42 (0.79), limit 1.5x and 2 hit ok
Per spec in the interventions index (interventions, difficulty, tokens per point, lead time h):
```

Baseline specs in the interventions index: 0, as expected before `backfill-k2 --apply`.

## Gate

| When | Command | Output |
| --- | --- | --- |
| Before the change | `python3 board/metrics.py gate K2` | `gate K2: too early` / `compare engine-c1: continue` / rc=3 |
| Now, plain command (reads main's gate file) | `bin/tmux-ctl metrics gate K2` | `gate K2: too early` / `compare engine-c1: continue` / rc=3 |
| After the merge (view as in `Compare`) | `gate K2` with this branch's gate and config | `gate K2: too early` / `compare engine-c2: too early` / rc=3 |

The first line and exit code alone do not show the change; the `compare engine-c2` line does.

## Backfill dry run

`python3 board/metrics.py backfill-k2` (no `--apply`), run through `tmux-ctl run` from the worktree; it reads main's run log. Exit `rc=0`, last line:

```
40 run lines to backfill (dry run: add --apply)
```

- Baseline specs that would get `interventions`: **9** (the design expected 21; the plan already predicted about 9).
- Baseline specs that would get `post_fixes`: **29**.
- The 9 and their `user_turns`: discord-ops-fixes 1, test-metrics-worktree-fixes 0, execution-analytics#part-2 2, opportunity-discovery 0, trend-scout 1, pcee-registry 0, pcee-engine#part-1 61, pcee-engine#part-2 18, engine-honest-rerun-and-drop 0.
- `runs.jsonl` (main checkout): 335 lines at the start of the dry run and 335 after it, last modified at 13:14:11 local, before the dry run began (13:14:15). The dry run appended nothing. The worktree's own copy stayed at 226.
- The count was 334 earlier in this session. Line 335 is from the plain `compare` run above: `{"at": "2026-12-22T18:14:11Z", "kind": "error", "reason": "unknown config engine-c2", "sub": "compare"}`. It was left in place for the lead to decide.

## Suites

Each ran through `tmux-ctl run -C <worktree>`.

`python3 -I -B -m unittest discover -s board/tests -p 'test_metrics_*.py'`:

```
Ran 217 tests in 201.692s
OK
rc=0
```

`zsh tools/tests/all.zsh --tier fast` (the `test` command of `docs/superpowers/engine.json`):

```
tests: 243
ALL PASS 19 jobs in 0m2s
rc=0
```
