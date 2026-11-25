# Engine queue fixes (group 3)

Date: 2026-11-25. Status: approved (D1-D10 at 17:41Z; D11-D14 at 22:29Z, Discord). Queue: first, ahead of every other pending spec; the desk spec (PCEE stage 7 A+B+C) runs right after it (user, Discord 2026-11-25 22:13Z and 22:17Z).

## Problem

The real queue of 2026-11-23 to 25 (batch `2026-11-24-1`) ran into nine small defects in existing code. The worst one caused today's red pre-merge runs: the engine inherited `AGENT_BOARD_LEAD=1`, and `test_teammate_hooks.zsh` fails 3 checks with it set. The others hid evidence (test output was thrown away, failed job logs were cut to 30 lines), recorded the wrong session, or left the run watch blind or loose. Each fix is bounded and lands in existing files. The user approved all nine items (Discord, 2026-11-25 17:26Z, option 1) and the spec (17:41Z). D10, added at 17:48Z, comes from the same queue: an approve for a spec with only its merge left waited hours behind a lead-run spec. Items 7 and 10 are the only new behaviour.

D11-D14 were added at 22:13-22:17Z (Discord, options 1, 1, 2, 1, 1) after hardening took hours of manual work to merge: its pre-merge suite went red twice on the `engine_resume` load flake (the file passes 26/26 alone), the approve was held behind lead-run specs (D10), the ask named no test, and the engine opened no PR it could merge (the lead pushed, opened #12 and merged by hand). With D10, these four make a finished spec reach main without a person, unless a test is really red.

Code locations come from a read-only scout of main at d37ea26 (`.claude/briefs/group3-scope.scope3.md`). None of the nine was already fixed.

## Decisions

- D1. **No `AGENT_BOARD_LEAD` in the engine or the tmux server.**
  - `tmux-ctl engine start` (`bin/tmux-ctl:838`) runs node as `env -u AGENT_BOARD_LEAD "$enode" …`, so the engine and every job it spawns run without it, whatever the pane has.
  - The leak into the server's global environment comes from inheritance: a tmux server takes the environment of the process that starts it, and a server started from a lead's shell gets `AGENT_BOARD_LEAD=1`. The one new-session choke point, `bin/_tc_bins.zsh:66`, unsets `AGENT_BOARD_LEAD` inside its subshell. That covers `dev`, `ensure_bg`, `tmux-dev-layout` and `tmux-overseer`.
  - Nothing in the code sets it with `set-environment`. A server already running with it keeps it until restarted: the fix prevents it, it does not clean a live server.
- D2. **Keep the merge test output.** `runTests` (`engine/lib/engine/integrate.js:32-40`) writes stdout and stderr to `<engine dir>/logs/<spec slug>-tests-<before|after>-<ts>.log`. It returns `{ok, command, rc, log, tail}`, where `tail` is the last 40 lines.
  - `runIntegrate` passes `command`, `rc` and `log` through with `tests_red_before` and `tests_red`.
  - The pre-merge park question (`spec_driven.js:242`, `:330`) and the post-merge finding (`core.js:1102`) append `command`, `rc`, the failing job names and the log path. Failing job names are the `FAIL <name>` lines of `all.zsh` output, else the last 10 lines.
  - Logs older than 14 days are deleted when the engine starts.
- D3. **all.zsh keeps a failed job's full log.** Before the run directory is removed (`tools/tests/all.zsh:220`, and the interrupt paths :137 and :214), each failed job's log is copied to `${TC_STATE:-${TMPDIR%/}/tmux-ctl-$UID}/test-logs/<run ts>/<job>.log`. The `FAIL` line ends with that path. The 30-line tail stays. Passing jobs keep no log. Runs older than 7 days are pruned at start.
- D4. **The engine records the project session, not a web view.** In `engine start`'s `$TMUX` path (`bin/tmux-ctl:823-825`), a `SESSION` matching `_web-*` is replaced by `FEEDKEY`, the session group name (`:134-137`, the same key as the ideas file). `TC_SESSION` passed to preflight and the engine window is then the project session.
- D5. **Seen section in the engine's morning report.** `queue_report.js` reads `kills.jsonl` as one more never-park output (header `:3-6`), from the same state dir rule as `board/tc_env.state_dir()` (`$TC_STATE`, else `${TMPDIR:-/tmp}/tmux-ctl-<uid>`).
  - It keeps lines whose `project` is the engine's project and whose `at` is at or after the queue's first `spec_added` event. The engine has no `answeredAt`.
  - It renders `## Seen` before `## Sleep`, one line each: `<at> <project> <window>: killed <cmd> after <elapsed_s/60> min (cap <cap_s/60> min)`, or `none`.
  - A missing file is `none`. A bad line is skipped and counted in a closing `(<n> unreadable lines)`.
- D6. **Run watch minors.**
  - M2: `_is_claude` (`board/overview.py:299-301`) also matches a node process whose argument path ends in `/claude` or `claude-code/cli.js`.
  - M3: `cap_for` (`board/watch.py:53-55`) matches against every command in the run's process subtree, not only the collapsed root. The implementer first captures a real `zsh tools/tests/all.zsh` process line to confirm the cause, and states it in the report.
  - M4: the kill notice goes to the run's own pane, not the window's first claude pane.
  - M5: one `redact(cmd)` applied before `cmd` is written to `kills.jsonl` or shown anywhere. It replaces values of `--token=`, `--password=`, `--secret=`, `Bearer <x>`, `<NAME>=<x>` where NAME contains `TOKEN`, `KEY`, `SECRET` or `PASS`, and `://user:pass@`, with `***`.
- D7. **The run watch sees `tmux-ctl run` commands.**
  - `pane_runs` (`board/overview.py:333-352`) also lists the panes of `=<project>-bg`.
  - It attributes each busy bg pane to the agent through the open record in `$STATE/runs-<project>.jsonl`: `exit` is null and `win` is the pane's window. `run_record` (`bin/tmux-ctl:232-239`) writes it with `agent = caller()`.
  - The run is reported with `window: "✦ <agent>"`, so its cap, kill and notice apply as for a run in the agent's own pane. The notice goes to the agent's pane.
  - A bg pane with no open record is a lead-typed or unknown run. It is shown but never killed.
- D8. **parse_ledger reads multi-task lines.** `TASK` (`board/metrics_tasks.py:11`) also matches `Tasks? <list>: …`, where the list holds numbers, ranges `a-b`, and `,` or `and` separators. The line's body applies to every task in the list, including dispatch, review and `complete`.
- D9. **PaneStatusTest is isolated.** `PaneStatusTest` (`board/tests/test_paneclass.py:47-59`) sets `TC_STATE` to a temp dir in `setUp` and restores it in `tearDown`, so a live lead's status file can no longer change its verdict.
- D10. **An answered integrate-only spec goes on at once** (user, Discord 2026-11-25 17:48Z, option 1). Today `onSignal` (`core.js:619-630`) stores an answer as `answer_held` whenever another spec holds the turn (`turnFreeFor`, `:598`). A lead-run spec holds the turn for hours, so an approve for a spec that only has its tests and merge left waits all that time.
  - A parked spec whose open wait has step `integrate` (`spec_driven.js:242`, `:329`), or whose `prev_state` is `integrating`, is *integrate-only*. An answer to it is applied at once with `writeSignal`, whoever holds the turn. Every other answer keeps today's rule.
  - While such a spec integrates, it does not count as the turn holder: `holder()` (`:596`) skips it. So the running spec, lead-run or engine-run, is not blocked by it, and it is not blocked by them.
  - **Suite lock.** At most one project test suite runs at a time, engine-wide: the pre-merge run, the post-merge run, and a lead's `engine done` check if it runs one. It is a lock row in the engine DB (taken in one transaction, released at the run's end or when the engine starts). A run that finds the lock taken waits and re-checks each tick. The status line says `waiting for the test lock (<spec>)`.
  - **Main lock.** At most one merge into the main checkout at a time. It uses the same lock table with a different name, held from the merge to the end of the post-merge run.
  - A crash leaves no stale lock: `engine start` clears both locks. A lock older than the test timeout plus 10 minutes is also cleared, with a `lock_expired` event.
  - The lead is not covered. A lead-run spec's own merges go through `finishing-a-development-branch`, which does not take the engine's locks. Its overlap with an engine merge is the same as today.
- D11. **A red pre-merge job is re-run alone once before anyone is asked** (Discord 22:14Z, option 1).
  - `all.zsh` gains `--job <name>` (repeatable): it runs only the named jobs, as `--list` names them, serially and with no other job beside them. An unknown name exits 2.
  - When the pre-merge run is red, `runIntegrate` (`integrate.js:296`) reads the failed job names from the final `FAIL <n>/<total>: <a>, <b>` line of the output (D2 keeps it). It runs `zsh tools/tests/all.zsh --job <a> --job <b>` once, under the suite lock (D10), with its own log (D2 naming, `-tests-rerun-<ts>.log`).
  - Rerun green: the run counts as passed. A `flake` event records the spec, the jobs and both log paths, the morning report lists it under its spec (`flaky: <jobs>`), and integrate goes on to the merge.
  - Rerun red, no `FAIL` line to read, or the rerun command itself fails to start: `tests_red_before` as today, with D13's evidence.
  - The command comes from `engine.json`: a new `test_rerun` key, default `zsh tools/tests/all.zsh {jobs}`, where `{jobs}` expands to `--job <name>` per failed job. A project without the key, or whose test output has no `FAIL` line, keeps today's single run.
  - The post-merge run gets the same one rerun. A post-merge flake is recorded the same way and leaves the merge in place.
- D12. **Every `mr` spec merges when its checks are green** (Discord 22:14Z, option 2).
  - After `mr_create` (`integrate.js:117`), integrate enters a new `pr_watch` step. It counts as integrate-only (D10): it holds no turn, and an answer to it is applied at once.
  - Each tick (at most once a minute) it runs `gh pr checks <url> --json name,state,bucket` (GitHub). All checks `pass` or `skipping`: it runs `gh pr merge <url> --merge`. No checks reported: it merges too, since the pre-merge suite was green. Any `fail` or `cancel`: it parks with `checks red on <url>: <check names>`, options approve (watch again) and fail. Still pending after `pr_watch_timeout_min` (engine.json, default 60): it parks with `checks still pending after 60 min on <url>`.
  - `gh pr merge` refusing (not mergeable, a conflict, a review required): it parks with the command's last line.
  - GitLab: `glab mr merge <url> --auto-merge --yes` once after `mr_create`; the merge then happens when the pipeline succeeds, and the step records `auto-merge set`.
  - After a GitHub merge, under the main lock (D10): if the main checkout is clean and on the target branch, `git pull --no-rebase origin <target>` there. Otherwise nothing moves and the outcome says `local main not pulled: <reason>`. There is no post-merge suite run: the PR's checks were the post-merge run.
  - Outcome: `merged <merge sha> (PR #<n>)`, the same shape as a lead's merge. Each gh call is a recorded step (`steps.js`), so a crash resumes without merging twice: before merging, it reads `gh pr view <url> --json state` and a `MERGED` PR completes the step.
- D13. **An ask carries its evidence** (Discord 22:17Z, option 1; extends D2). The park question for `tests_red_before`, `tests_red` and every D12 park names: the failing jobs or checks, the D11 rerun result (`still red alone` with its log path, or `no rerun: <why>`), the log paths, and the recommendation with its reason. The question stays under 1500 characters, so the bridge posts it as one Discord message; the full text is in the log. The question cards and buttons come with the desk spec, which runs next.
- D14. **A stale wait is posted again** (Discord 22:17Z, option 1).
  - A spec counts as stale when it is `awaiting_you` with an open wait, or holds an `answer_held` answer not yet applied, for 30 minutes since the wait opened or the answer came.
  - The engine then emits `stale_wait` and writes `[Engine] still awaiting you (<n> min): <spec>: <question>` to the feed (the bridge posts it) and through `notify` to the lead window. It repeats every 60 minutes while the wait stays open or held. The engine records the last alert time on the wait row, so a restart does not post twice.
  - The board shows such a spec's row red with its age.
  - The policy spec's `quiet_hours`, once it exists, holds these alerts too; until then they always post.

## Acceptance

- `test_engine_start.zsh`: with `AGENT_BOARD_LEAD=1` exported, a stub node started by `engine start` prints `unset`. A scratch server started through `tc_tmux new-session` from a shell with `AGENT_BOARD_LEAD=1` shows `-AGENT_BOARD_LEAD` in `show-environment -g`.
- `engine_integrate.test.js`: a red pre-merge and a red post-merge run each leave a log file holding the stub suite's output, and return `rc`, `command` and `log`. `engine_strategy.test.js` / `engine_core.test.js`: the question and the finding name the failing job and the log path.
- `test_all_runner.zsh`: a failing job's full log, longer than 30 lines, survives the run at the printed path. A passing job leaves nothing.
- `test_engine_start.zsh`: started from a grouped `_web-1` view of session `pj`, the engine gets `TC_SESSION=pj`.
- `engine_queue_report.test.js`: the fixture `kills.jsonl` holds lines for this project before and after the queue start, another project's line, and a bad line. The report's Seen section lists only this project's lines from after the start, in the format above, plus `(1 unreadable lines)`. With no file it shows `none`.
- `board/tests`: an `_is_claude` case for a node cli. A `cap_for` case on a subtree whose root is `zsh` and whose child holds the match. A kill notice sent to the run's pane id. `redact` cases for each pattern, with the secret absent from `kills.jsonl`.
- `board/tests`: a fake `<project>-bg` pane with an open run record is reported as `✦ <agent>` and killed at its cap. Its notice goes to the agent's pane. A bg pane with no record is never killed.
- `test_metrics_tasks.py`: `Task 4-6: dispatched impl (standard, sonnet)` and `Tasks 4, 5: complete (…)` set owners, models and completion for each listed task.
- `test_paneclass.py`: `PaneStatusTest` passes with a planted `agent-status/<s>.json` for pane `%3` in the real state dir's place. It fails without the `setUp` (mutation check).
- `engine_core.test.js` / `engine_schedule_core.test.js`, fake backend:
  - Spec A runs and holds the turn. Spec B is parked at `integrate`. An approve for B is applied at once, without `answer_held`. B's integrate runs while A is still running, and A's next step is not delayed.
  - A spec parked at another step still gets `answer_held`.
  - Two integrate-only specs approved together run their suites one after the other, never overlapping, with the second showing `waiting for the test lock`.
  - A lock left by a killed engine is gone after `engine start`.
  - Mutation: drop the lock → the two suites overlap and the test fails.
- `test_all_runner.zsh`: `--job <name>` runs only that job; two `--job`s run both, serially; an unknown name exits 2.
- `engine_integrate.test.js` (stub suite and stub rerun): a red pre-merge whose rerun passes merges and emits `flake` with both log paths; one whose rerun is red parks with `still red alone` and the rerun log; output with no `FAIL` line parks with `no rerun`. Mutation: skip the rerun → the first case parks and the test fails.
- `engine_integrate.test.js` (stub `gh`): checks all pass → `gh pr merge --merge` is called once and the outcome is `merged <sha> (PR #<n>)`; a failed check parks naming it; pending past a 1-minute test timeout parks; a crash after `gh pr merge` and a restart reads `MERGED` and does not merge again. A dirty main checkout leaves it unmoved and the outcome says `local main not pulled`.
- `engine_core.test.js`: a spec in `pr_watch` does not hold the turn while another spec runs.
- `engine_core.test.js` (fake clock): an open wait posts `still awaiting you` at 30 minutes, again at 90, not at 60, and not twice across an engine restart; a held answer the same.
- `queue_report.js`: a `flake` event shows as `flaky: <jobs>` under its spec.
- Full suites green: `zsh tools/tests/all.zsh` (rc 0 or 4), `npm test` in `engine/`, the board suite.

## Out of scope

- Cleaning `AGENT_BOARD_LEAD` out of an already running tmux server (restart, or `set-environment -g -r` by hand).
- Changing the run caps, the kill timing, or what the run watch does for agents' own panes.
- Classifying load flakes by name, or a quarantine list (D11 reruns whatever failed; it keeps no list).
- Making `engine_resume.test.js`'s kill-point timeouts scale with load: D11 covers it at merge time; a test-side fix is a separate idea.
- Question cards and buttons (desk spec).
- The duplicate Discord messages idea (filed separately).
