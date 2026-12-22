# Task 10 review (rev10b, finishing rev10): every row fires, 205672c3..7ca04d81

`test` = `engine/test/engine_generated.test.js`, `histories` = `engine/test/strategy_histories.js`, both at 7ca04d81.

## Spec Compliance

- ✅ Spec compliant. Each acceptance criterion:
  - Hits per row and per source with `table.fired`, `generated` over `SEEDS` and `recorded` over `FIXTURE`: `test:208-222`.
  - Every row has a hit or is in `NO_HIT` (empty), and a listed row that fires fails: `test:201`, `test:236`. rev10's `gen_m2.txt` shows a listed row that fires turning the test red.
  - The four unrecorded rows have generated hits: `test:204`, `test:239-242`.
  - `# rows: 99, with generated hits 99, with recorded hits 68, with neither 0`, one line per one-source row, and the scope line: `test:229-235`, seen in `verify.txt` and `gen_tree.txt` (22 of 22 pass, two runs).
  - Generator extended (`histories:257-274`, `histories:317-324`); `REACH` and the comparison tests are in the same 22 passing tests.
- ⚠️ Not verified here:
  - "About a minute or less": rev10's runs took 61 s and 85 s, the report's 66 to 84 s, all with other work running. Not timed on an idle machine.
  - Coverage of `spec_driven.js` (line 100.00, branch 96.05) is the report's figure. Neither rev10 nor I reran it.

### The two earlier findings

- **Task 7 review, finding 1: the reachable path is closed; the other survivors are not, and the brief did not ask for them.**
  - `failed.no_retry_blocked` without `exhausted_to_architect` (reachable through project config) is now caught by 10 of 2,000 seeds. It is also caught by the hand test `engine_step_table.test.js:337`, which is already in 205672c3 and is the one test that fails in `out_no_retry_blocked_no_arch.txt`. So it does not depend on the seeds.
  - The generator now draws `on_exhausted` and `no_retry_on`, as the finding suggested. State of all 12 survivors is in Minor 1.
- **Task 2 re-review, deferred minors: closed.** The `job_failed` row shape is guarded by `test:166-174` (rev10's `gen_m1.txt`: `'0 of 400'` when `detail.kind` is kept). The second minor asked for no change.

### rev10's figures, rerun on a fresh `git archive 7ca04d81`

- `failed.no_retry_blocked` edit: 10 of 2,000. `onJobFailed` ignoring the job row's kind: 1,081 of 2,000. Both confirmed.

### Config values

- The draws are values a real config can set. `loadConfig` (`policy.js:140`) passes `retry` through unvalidated, and `retryFor` (`policy.js:144-146`) merges each given field over the default. `core.js` acts on `park` and `fail_spec` (`core.js:1306-1307`), and the strategy on `architect` (`spec_driven.js:257`). `no_retry_on` is read as any list of reason strings (`core.js:630`).

### Weakened assertions

- None. In the diff of `test`, the only removed lines are the header comment and loop headers that now read the shared `oldHistories()`; every assertion under them is unchanged. The sharing is safe: the readers only read, and "the same seed gives the same history" (`test:58-61`) still generates twice.
- The reshuffled generator still catches every `spec_driven.js` edit of the Task 2 table: normalise 1,973, `onJobDone` kind 1,949, `onJobFailed` empty 335, lines 19/21 40/55, files 1/3 58/61, added 8, removed 10 (of 2,000).

## Strengths

- The row count is small, reads `TABLE` itself, and fails in both directions (missing hit, stale `NO_HIT`).
- The `job_failed` kind guard was checked by mutation, since it could not go red first.
- The report says plainly that the brief's mutation prediction was wrong, and `gen_m3.txt` agrees: without the small-limit draw the row count loses 2 rows and the four-rows test stays green.

## Issues

#### Critical (Must Fix)
None.

#### Important (Should Fix)
None.

#### Minor (Nice to Have)

1. **8 of the 12 earlier survivors are still caught by no test.** Seeds are of 2,000; "task tests" are the six files rev10 ran (`scripts/one.sh`). None is a difference in the committed code; each is a later edit that would pass unnoticed.

   | Edit | Seeds | Task tests | Input needed to see it |
   |---|---|---|---|
   | `failed.no_retry_blocked` without `exhausted_to_architect` | 10 | fail | caught |
   | `proceed.failed_verdict` without `case_failed_twice` | 2 | pass | caught, seeds only |
   | `retry.batch_note` keeps `cmd.task` (`step_rules.js:496`) | 1 | pass | caught, one seed only |
   | `worker.fix_wave` with `then: "next"` | 0 | fail (`engine_where`) | caught |
   | `worker.ci_fix` with `then: "next"` | 0 | pass | a `ci_fix` job with a known task |
   | `done.session` without `kind_implement_or_fix` | 0 | pass | a `refresh`, `ci_fix` or `fix_wave` job with a known task |
   | `done.ci_fix_again` without `kind_ci_fix` | 0 | pass | one job id reported under two kinds |
   | `done.patch_applied` without `kind_self_apply` | 0 | pass | `applied: true` on a job that is not `self_apply` |
   | `done.not_worker` with `then: "next"` | 0 | pass | a `job_done` of a kind that is no worker, verdict or `self_apply` |
   | `done.fix_stats` without `task_known` | 0 | pass | a `fix` result for a task not in the plan |
   | `retry.task_note` without `task_known` | 0 | pass | a retry ruling on an `implement` or `fix` job of a task not in the plan |
   | `proceed.failed_other` without `job_known` | 0 | pass | a `failed_twice` ruling for a job not in `state.jobs` |

   `start_job` for `refresh`, `ci_fix` and `fix_wave` carries no task (`step_rules.js:97,208,274`), so the first two 0-seed rows look unreachable from the core. I did not check the core for the others. The `done.fix_stats` and `retry.task_note` rows are the ones worth a hand test: without the guard `taskOf` returns `undefined` (`step_rules.js:51`) and the rule writes to it. Fix: hand tests in `engine_step_table.test.js`, or `fix99` draws in the noise; a follow-up, not this task.

2. **Two rows, and one of the catches above, rest on one or two seeds** (`test:224-237`, `histories:298-327`). `done.ci_fix_again` has 1 hit and `retry.batch_note` 2. With the noise rate at 0.07 or 0.09, the gate rate at 0.08 or the override rate at 0.19, both stay above 0. Over seeds 2001 to 8000, in three blocks of 2,000, they get 1 to 3 and 4 to 5. With the small-limit draw off, both are 0. So a later generator change can plausibly turn the count red through `done.ci_fix_again`. It fails loudly, never silently. Fix if wanted: a noise draw that redelivers a `ci_fix` `job_done`.

3. **With the overrides, the generator sends more inputs the core would not** (`histories:269-274`, `histories:341`). rev10's `scripts/real.js`, rerun: 112 of 1,263 blocked `job_done` where `core.js:742-744` sends `job_failed` instead, and 22 `job_failed` exhausted by `no_retry_on` with no command after which the generator restarts the job (`core.js:630` would not retry). The report names only the first. It is extra comparison input, but the comment "the core's own retry" on `histories:341` is not true for the second. Some of the row hits and catches may come from such inputs; I did not separate them.

4. **The test output now carries `ExperimentalWarning: SQLite is an experimental feature`** (`test:32`, through `replay_helpers.js:8`). It is in every one of rev10's generator outputs. The file needs only `FIXTURE` and `decisions`. Fix: move those two to a helper that does not load `node:sqlite`, or accept it as the engine suite's usual noise.

5. **The report's Verify section shows only `rc=0`** (`task-10-report.md`, "Verify"), not the `# rows:` line the Verify command is meant to show. rev10's `verify.txt` has it, so nothing is missing from the evidence.

## Assessment

**Task quality:** Approved

**Reasoning:** The count does what the brief asks, all 99 rows fire, and no assertion got weaker. What remains is thin generator coverage of odd inputs, which fails loudly (Minor 2) or concerns later edits only (Minor 1).

## Evidence checks

1. Fixture origin: the recorded source is the committed `decide_replay.json`, written from a database copy (Task 6); the generated source is synthetic by design. The permanent wrapper `test:166-169` is hand-written on purpose.
2. Artefact under test: the test requires the real `table_driven.js`, `step_table.js` and `spec_driven.js`; no stubbed external command.
3. User-experienced check: not applicable (no UI).
4. State: pure functions; no database is opened, no HOME path is used by the changed lines.
5. Universal claims: all seed counts come from uncapped loops over the full seed ranges. "Caught by no test" covers the comparison over `SEEDS` and the six files of `one.sh`, not the rest of the engine suite.
6. to 8. Not applicable.

## How I checked

Scratch copy and reruns in `/private/tmp/claude-503/s/454854583275/scratchpad/`: `tree/` (`git archive 7ca04d81`), `scripts/` (copies of rev10's), `out/` (`seeds.js` for 13 edits, `t2.js`, `rows.js` in 9 variants, `real.js`). The task-test results per edit are rev10's `out_*.txt`; I did not rerun them or the Verify command. Outside the diff I read `policy.js`, `core.js`, `spec_driven.js`, `step_table.js` and `step_rules.js` for the config and survivor questions. I changed nothing in the checkout except this report.

Context learned: none
