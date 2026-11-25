# Engine queue fixes (group 3)

Date: 2026-11-25. Status: draft for the user's approval. Queue: after the engine policy spec (PCEE stage 7 D).

## Problem

The real queue of 2026-11-23 to 25 (batch `2026-11-24-1`) ran into nine small defects in existing code. The worst one caused today's red pre-merge runs: the engine inherited `AGENT_BOARD_LEAD=1`, and `test_teammate_hooks.zsh` fails 3 checks with it set. The others hid evidence (test output was thrown away, failed job logs were cut to 30 lines), recorded the wrong session, or left the run watch blind or loose. Each fix is bounded and lands in existing files. The user approved all nine items (Discord, 2026-11-25 17:26Z, option 1) and the spec (17:41Z). D10, added at 17:48Z, comes from the same queue: an approve for a spec with only its merge left waited hours behind a lead-run spec. Items 7 and 10 are the only new behaviour.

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
- Full suites green: `zsh tools/tests/all.zsh` (rc 0 or 4), `npm test` in `engine/`, the board suite.

## Out of scope

- Cleaning `AGENT_BOARD_LEAD` out of an already running tmux server (restart, or `set-environment -g -r` by hand).
- Changing the run caps, the kill timing, or what the run watch does for agents' own panes.
- Retrying red merge tests, or classifying load flakes (`engine_resume`, `test_repo_paths`).
- The duplicate Discord messages idea (filed separately).
