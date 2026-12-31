# S4 d3 final checks

Run on 2026-12-31 in the branch's worktree at `d13978a8` (on top of `origin/main`). The repo is public: the other projects on
this Mac are `project A` to `project D` here.

## Search

`zsh tools/tests/test_no_ops_mode.zsh` (rc 0):

    searched 785 files
    ALL PASS

## Commands

Spec acceptance 2:

- `tools/discord-bridge/test/own_commands.test.js` passes (in the bridge run below).
- `git diff 91d3c383 HEAD -- tools/discord-bridge/test/own_commands.test.js`, against the file's first commit: the only change is in the
  fixture `setup()`. The line that made the old `_ops` folder is gone, with the two loop lines and the comment that named it. No
  assertion or expected text changed.
- The state folder of the run in "Real state" has no `_ops` after `discord_views.write`.

## Real state

No scratch board and no scratch bridge was started (lead ruling). A script outside the repo called `discord_views.write` once on a
copy of the live `discord/` folder and compared the result with the live board's views file, which on `main` is
`discord/_ops/views.json`.

The copy: a mode-700 temp folder, `rsync -a` without `events/`, `outbox/`, `.env*` and `_ops/`. Checked by file name before the
run: 0 `.env*`, `*.tok` or `*token*` files, 0 `events`, `outbox` or `_ops` folders, 0 symlinks, 102 files.

The script:

- took the copy as its state folder and refuses the live one (run with the live path: `refused: the state folder is the live one`,
  rc 1);
- refused, through a Python audit hook, any write under the live state folder or `~/.claude`;
- read tmux with `list-sessions` and `list-panes` only, and the leads' task lists read-only;
- pointed `TC_ENGINE_DIR` into the copy, so no engine database was opened.

Result (script rc 0): 5 projects in the live file and the same 5 in the new one. `_shared/` was made with mode 700.

| Project | status | queue | tasks |
| --- | --- | --- | --- |
| agent-board | equal | equal | equal (both empty) |
| project A | equal | equal | equal (both empty) |
| project B | differs in the alerts segment | equal | equal (both empty) |
| project C | equal | equal | equal (both empty) |
| project D | equal | equal | equal (both empty) |

Differences, each explained:

- **project B, alerts.** The live line has an alerts segment and the new one has none. Alerts come from the board's overview record,
  which the script does not build: its records carry only the project's name and path.
- **`status._all`, `specs`, `evidence`** are in the live file only. They served the ops bot, and the plan's Global Constraints drop
  them.
- **`approvals`** has another shape: the live file holds the ops bot's open approvals, the new one has one
  `{desk, read, items}` entry per project. Its items were not compared (no engine database was opened).
- **`leads`** was not compared: its values need a pane capture, and the script was limited to list commands, so it passed none.
- Not compared either: the blockers and "waiting on you" segments are equal above, but the script's records have neither, so this
  shows only that the live lines had none at that moment.

Live files, by modification time and size before and after (813 files): one differed, project B's `lead-state.json`, which the
running engine writes (`engine/lib/engine/lead_state.js`). The script could not have written it (audit hook). The copy was deleted
afterwards; `ls -ld` on it answered `No such file or directory`.

## Suites

The files were chosen from `git diff --name-only origin/main...HEAD`: engine and bridge test files whose `require` chain, or a
script they name, reaches a changed `.js` file; tools and hook test files that run `tmux-ctl` or name a changed file or module.
Each file ran by itself with its own `TMPDIR`, `TMUX_TMPDIR` and `TC_STATE`, and `TMUX`, `TMUX_PANE` and `TMUX_DASH_TMUX_ARGS`
unset, in four groups at the same time (node files as `node --test --test-reporter=tap --test-timeout=600000 <file>`).

| Group | Files | Nonzero exits | Failure lines |
| --- | --- | --- | --- |
| engine, half one | 47 | 0 | 0 |
| engine, half two | 47 | 0 | 0 |
| tools zsh | 80 | 0 | 0 |
| bridge, tools python, hooks, board | 27 | 0 | 0 |
| `# serial`: `test_s1_bg_hung_run.zsh` | 1 | 0 | 0 |

- Engine: `# tests 2060`, `# pass 2060`, `# fail 0`, `# skipped 0` over the 94 files.
- Bridge: `# tests 442`, `# pass 438`, `# skipped 4` over the 13 files. The 4 skips need `node_modules`, which the worktree does
  not have. `desk.test.js` (71 of 71) and `newproject.test.js` (35 of 35) rerun with `NODE_PATH` set to the main checkout's
  `node_modules` (discord.js 14.28.1): 0 skipped, rc 0.
- Tools zsh: every one of the 81 files (80 and the serial one) ends `ALL PASS`.
- Python: `test_install_lib` 15, `test_ops_archive` 28, `test_s3_inventory` 12, `test_trust` 43, each `OK`.
- Hooks: context-size-guard `pass=54 fail=0`, discord-env-scrub `pass=10 fail=0`, hook-inventory `0 failed`, hook-router
  `49 passed, 0 failed`, teammate-wait `14 passed, 0 failed`.
- The serial file ran once beside the groups (the runner's `wait` line failed and it did not hold it back) and again alone after
  them: `ALL PASS`, rc 0 both times.

Board: the full per-file suite passed on `9c71d3ce` (`ALL PASS 105 jobs in 12m38s`, 2737 tests; log `$TMPDIR/s4d3-board.log`).
What changed since then was rerun now with `python3 -m unittest board.tests.<name>`: `test_discord_merge` 33, `test_discord_wiring`
48, `test_discord_feed` 131, `test_improve_class` 12, `test_questions` 10, each `OK`.

Fast tier, run last and alone, `zsh tools/tests/all.zsh --tier fast`:

    ALL PASS 28 jobs in 0m8s

Exit code 0, `tests: 599`, 0 `FAIL` lines. It also printed `SLOW:` for four files that are new on this branch, over the 2 s
per-job limit: `test_newproject_spare` 2.83 s, `test_discord_views` 3.41 s, `test_discord_spares` 2.35 s,
`test_no_ops_mode.zsh` 2.90 s. CI runs this tier with `TC_FAST_STRICT=1`, where such a line fails the run. Timed one at a time
right afterwards (load average 7.08), they took 1.23 s, 1.51 s, 0.95 s and 1.48 s. How long they take on the CI runner is not
known.

### Files

Engine (`engine/test/`, 94): clean_env.test.js desk_board.test.js desk_board_e2e.test.js desk_budget_card.test.js desk_change_answer.test.js desk_cli.test.js desk_core.test.js desk_hold.test.js desk_hold_answered.test.js desk_pause_words.test.js desk_qtap.test.js desk_questions.test.js engine_always_on.test.js engine_answer_held.test.js engine_ask.test.js engine_briefs.test.js engine_budget.test.js engine_cli.test.js engine_cli_pause.test.js engine_core.test.js engine_drop.test.js engine_feed.test.js engine_file_pass.test.js engine_fix_session.test.js engine_grace.test.js engine_hold.test.js engine_hold_turn.test.js engine_holds_core.test.js engine_idle.test.js engine_integrate.test.js engine_keepalive.test.js engine_lead_only.test.js engine_locks.test.js engine_metrics_record.test.js engine_migrate.test.js engine_parks_first.test.js engine_pause_core.test.js engine_plan_fields.test.js engine_policy_answer.test.js engine_pr_watch.test.js engine_queue.test.js engine_queue_parking.test.js engine_queue_report.test.js engine_replay_inputs_core.test.js engine_resume.test.js engine_revert_park.test.js engine_review_skip.test.js engine_s2_e2e.test.js engine_schedule.test.js engine_schedule_core.test.js engine_self_apply.test.js engine_self_apply_brief.test.js engine_set_integration.test.js engine_stale_wait.test.js engine_status_answered.test.js engine_status_budget.test.js engine_status_counts.test.js engine_steps.test.js engine_stop.test.js engine_strategy.test.js engine_strategy_table.test.js engine_threshold.test.js engine_trust.test.js engine_wake.test.js improve.test.js improve_holds.test.js improve_merge.test.js lead_state.test.js panes_close.test.js panes_start.test.js questions_cli.test.js questions_tick.test.js swap.test.js threads_cards.test.js threads_cli.test.js threads_deliver.test.js threads_desk.test.js threads_enqueue.test.js threads_inbox.test.js threads_loop.test.js threads_plan.test.js threads_store.test.js threads_watchdog.test.js watchdog_core.test.js watchdog_rule1.test.js watchdog_rule10.test.js watchdog_rule2.test.js watchdog_rule3.test.js watchdog_rule4.test.js watchdog_rule5.test.js watchdog_rule6.test.js watchdog_rule7.test.js watchdog_rule8.test.js watchdog_rule9.test.js

Bridge (`tools/discord-bridge/test/`, 13): board.test.js bridge.test.js catchup.test.js commands.test.js desk.test.js idea_cards.test.js idea_messages.test.js idea_threads.test.js newproject.test.js outbox.test.js own_commands.test.js sources.test.js watch.test.js

Tools and hooks (`tools/tests/`, `claude/hooks/tests/`, 90): test-context-size-guard.sh test-discord-env-scrub.sh test-hook-inventory.sh test-hook-router.sh test-teammate-wait.sh test_agent_cleanup.zsh test_agent_defs.zsh test_agent_dir.zsh test_agent_env.zsh test_agent_launch.zsh test_agent_model.zsh test_agent_name_guard.zsh test_agent_trust.zsh test_all_runner.zsh test_bg.zsh test_bg_parallel.zsh test_claude_orchestrator_dc.zsh test_clean_env.zsh test_context_cli.zsh test_context_inject.zsh test_ctl_approve.zsh test_ctl_approve_expect.zsh test_ctl_approve_misc.zsh test_ctl_approve_show.zsh test_ctl_approve_spoof.zsh test_ctl_approve_tall.zsh test_ctl_awake.zsh test_ctl_busy.zsh test_ctl_dialog_press.zsh test_ctl_dialog_show.zsh test_ctl_discord.zsh test_ctl_discord_channel.zsh test_ctl_discord_send.zsh test_ctl_discord_spare.zsh test_ctl_lanes.zsh test_ctl_merge_request.zsh test_ctl_panes.zsh test_ctl_project.zsh test_ctl_tell.zsh test_ctl_wait_gone.zsh test_dedicated_server.zsh test_desk_e2e.zsh test_dev_engine.zsh test_discord_always_on.zsh test_discord_gate_patch.zsh test_discord_holder.zsh test_discord_launcher.zsh test_e2e_isolation.zsh test_engine_pane_two_projects.zsh test_engine_start.zsh test_fresh_path.zsh test_handoff_arm.zsh test_handoff_state.zsh test_harness.zsh test_hook_gate.zsh test_install.zsh test_install_lib.py test_kill_guard.zsh test_layout.zsh test_lead_rules.zsh test_lead_stop_guard.zsh test_no_ops_mode.zsh test_ops_archive.py test_pane_start_launchers.zsh test_plan_handoff_guard.zsh test_plugin.zsh test_prompt_argv.zsh test_relay_alias.zsh test_remote_ask_guard.zsh test_remote_marker.zsh test_restore_e2e.zsh test_run_long_line.zsh test_run_summary.zsh test_s1_bg_hung_run.zsh test_s1_replay_chained.zsh test_s1_replay_no_transcript.zsh test_s1_replay_swap_no_doc.zsh test_s1_replay_wrapup_close.zsh test_s3_inventory.py test_send_record.zsh test_session_closed.zsh test_shutdown_record.zsh test_tc_tmux_cwd.zsh test_thinker_hooks.zsh test_thinker_launch.zsh test_thinker_rules.zsh test_threads_e2e.zsh test_trust.py test_watchdog_real_tick.zsh test_worktree_hook.zsh
