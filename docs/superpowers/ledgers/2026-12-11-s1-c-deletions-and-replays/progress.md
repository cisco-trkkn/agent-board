# Progress

Task 1: dispatched s1-c-deletions-and-replays-p2·implement1 (standard, sonnet)
Task 1: green check ok (verify rc 0) — d2a36643d794
Task 1: dispatched s1-c-deletions-and-replays-p2·review1 (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits 431d1ddbd88a..d2a36643d794, review clean)
Task 1: minor (deferred): board/server.py overview_payload passes the `now` taken before build_overview to with_watchdog_age, so a watchdog_beat appended during the build can give a slightly negative watchdog_age_s; clamp with max(0, ...).
Task 2: dispatched s1-c-deletions-and-replays-p2·implement2 (standard, sonnet)
Task 2: green check ok (verify rc 0) — 7559b88d6b6e
Task 2: dispatched s1-c-deletions-and-replays-p2·review2 (standard, sonnet)
Task 2: review ❌ 1 finding(s): Deleting test_overview_watch.py and test_overview_stall.py removed the tests of still-used board/overview.py code (owned_tasks, queue_mode, weekly_pace, tool_child): mutants of these pass 469 tests in ten overview-related modules. Move the tests for the kept functions into board/tests/test_overview.py.
Task 2: minor (deferred): Full board suite is not OK (test_dream_check.test_real_files_parse and test_improve_store.test_outcome_status fail on live data) and was not rerun after the last test edit.
Task 2: minor (deferred): Left without a reader or emitter: record.progress with server.branch_heads, spinner/tokens/tool_child, notify.run_overdue_text, and notify.KINDS run_overdue/stall/standstill/limit_hold.
Task 2: minor (deferred): Stale text: docs/ARCHITECTURE.md Night watch section and state table, 'night watch off' message in tools/discord-bridge/lib/watch.js, queue-mode SKILL.md:52, server.py comments.
Task 2: fix round 1
Task 2: dispatched s1-c-deletions-and-replays-p2·fix2 (standard, sonnet)
Task 2: green check ok (verify rc 0) — c82127b42d65
Task 2: dispatched s1-c-deletions-and-replays-p2·review2 (standard, sonnet)
Task 2: review ❌ 1 finding(s): Deleting test_watch_runs_fixes.py removed ShownRunCmdTest, the only tests that run commands are redacted where they are shown. Mutants that leak the raw command from /api/runs (server.py), overview.last_run, the Discord failed-run post (discord_feed.py) and discover_tests.failed_runs survive the related board tests. Move ShownRunCmdTest into a kept test file.
Task 2: minor (deferred): Server wiring that stays lost its tests with test_stall_wiring.py and test_watch_runs_wiring.py: dropping ps=/heads= from build_overview, or a pane's spinner or limit from build_state, fails no test. Move PaneSampleTest, BranchHeadsTest and PsSampleTest.
Task 2: minor (deferred): Mutants in kept overview.py run ownership survive: _open_runs without the session filter, and pane_runs attributing a bg run to an agent with no live teammate window (tested before by BgRunTest in test_watch_runs_fixes.py).
Task 2: minor (deferred): The tests moved to test_overview.py lost the '# tier: fast' header of their old files, so they left the fast tier.
Task 2: minor (deferred): Stale after the deletion: notify.run_overdue_text has no caller; docs/ARCHITECTURE.md still describes board/watch.py; the bridge's lib/watch.js messages say 'night watch off/on'. The implement report's claim that nothing writes kills.jsonl is wrong: engine/lib/engine/watchdog/act.js writes it, so only the wording 'board's run watch' in queue_report.js and the queue-mode skill is stale.
Task 2: fix round 2
Task 2: dispatched s1-c-deletions-and-replays-p2·fix2 (standard, sonnet)
Task 2: green check ok (verify rc 0) — 64c3916a90c5
Task 2: dispatched s1-c-deletions-and-replays-p2·review2 (standard, sonnet)
Task 2: review ❌ 1 finding(s): Redaction in overview.pane_runs (cmd, chain, pcmds) lost its only test (RedactedKillTest in the deleted test_watch_runs_fixes.py): removing redact() from any of the three passes test_panes_runs, test_panes, test_overview, test_shown_run_cmd and test_server_heartbeat. Add a test in a kept file, e.g. test_panes_runs.py.
Task 2: minor (deferred): PaneSampleTest, BranchHeadsTest, PsSampleTest and BgRunTest coverage of kept server.py/overview.py code is still not restored.
Task 2: minor (deferred): The moved tests are not in the fast tier ('# tier: fast' header lost).
Task 2: minor (deferred): docs/ARCHITECTURE.md (lines 251-254, 456-458) still describes board/watch.py; notify.run_overdue_text has no caller.
Task 2: minor (deferred): Full board suite not shown OK: test_dream_check.test_real_files_parse and test_improve_store.test_outcome_status fail here.
Task 2: fix round 3
Task 2: dispatched s1-c-deletions-and-replays-p2·fix2 (standard, sonnet)
Task 2: green check ok (verify rc 0) — 6b05a5b29496
Task 2: dispatched s1-c-deletions-and-replays-p2·review2 (standard, sonnet)
Task 2: review ✅ clean
Task 2: complete (commits d2a36643d794..6b05a5b29496, review clean)
Task 2: minor (deferred): Full board suite not shown OK: test_dream_check.test_real_files_parse and test_improve_store.test_outcome_status fail here.
Task 2: minor (deferred): PaneSampleTest, BranchHeadsTest, PsSampleTest and BgRunTest coverage of kept server.py/overview.py code is not restored.
Task 2: minor (deferred): The tests moved to test_overview.py are no longer in the fast tier ('# tier: fast' header lost).
Task 2: minor (deferred): Stale after the deletion: docs/ARCHITECTURE.md (lines 251-254, 456, 458) and the tools/discord-bridge/lib/watch.js header still name board/watch.py; notify.run_overdue_text has no caller.
Task 3: dispatched s1-c-deletions-and-replays-p2·implement3 (standard, sonnet)
Task 3: green check ok (verify rc 0) — 2679addb7725
Task 3: dispatched s1-c-deletions-and-replays-p2·review3 (standard, sonnet)
Task 3: review ✅ clean
Task 3: complete (commits 6b05a5b29496..2679addb7725, review clean)
Task 3: minor (deferred): board/discord_feed.py:676-677 NOTIFY_TIERS still maps the removed kinds lead_idle, teammate_gone, teammate_silent, awake_dropped and weekly_pace; board/tests/test_discord_wiring.py:515-519 still asserts lead_idle.
Task 3: minor (deferred): docs/ARCHITECTURE.md (lines 243, 251, 264, 308) still describes board/lead_state.py, lead_state_tick, TC_LEAD_STATE, lead_idle and the night-watch kinds.
Task 3: minor (deferred): Comments at engine/lib/engine/lead_state.js:3 and tools/discord-bridge/test/desk.test.js:672 still name the deleted board/lead_state.py.
Task 3: minor (deferred): engine/test/lead_state.test.js no longer calls liveness.replyLine, and grep showed no other test naming it.
Task 4: dispatched s1-c-deletions-and-replays-p2·implement4 (mechanical, haiku)
Task 4: green check ok (verify rc 0) — 4921d9c3b167
Task 4: dispatched s1-c-deletions-and-replays-p2·review4 (standard, sonnet)
Task 4: review ✅ clean
Task 4: complete (commits 2679addb7725..4921d9c3b167, review clean)
Task 4: minor (deferred): tools/tests/test_discord_watch.py is red after the move (84 run, 1 failure, 4 errors) because it still reads the moved captures; Task 5 deletes it, so it must land before any merge.
Task 4: minor (deferred): The provenance notes for the six moved captures stay only in tools/tests/fixtures/discord-watch/README.md, which Task 5 deletes; Task 5 should move them to board/tests/fixtures/paneclass/README.md.
Task 5: dispatched s1-c-deletions-and-replays-p2·implement5 (standard, sonnet)
Task 5: green check ok (verify rc 0) — f932161793e9
Task 5: dispatched s1-c-deletions-and-replays-p2·review5 (standard, sonnet)
Task 5: review ✅ clean
Task 5: complete (commits 4921d9c3b167..f932161793e9, review clean)
Task 5: minor (deferred): docs/INSTALL.md says the engine's watchdog reconnects a running lead and restarts a channel-less one, without saying this happens only while that project's engine runs (the deleted launchd job was machine-wide).
Task 5: minor (deferred): tools/tests/fixtures/fake_claude_tui_broken.zsh is now unused, and its header and fake_claude_tui.zsh's header still name the deleted discord watchdog's e2e.
Task 6: dispatched s1-c-deletions-and-replays-p2·implement6 (standard, sonnet)
Task 6: green check ok (verify rc 0) — fc583c3e3698
Task 6: dispatched s1-c-deletions-and-replays-p2·review6 (standard, sonnet)
Task 6: review ❌ 1 finding(s): tools/discord-bridge/lib/commands.js:231 checks only stale(). The engine writes lead-state.json with a fresh `at` and state 'down' when there is no lead (engine/lib/engine/lead_state.js), so the bridge acks 'asked the <p> lead' and writes the event; the line is then refused (leaving an open request that times out) or queued for a later lead. Also treat state 'down' as no lead (the bridge's full lead-down rule in liveness.pick) and add a test with a fresh 'down' file.
Task 6: minor (deferred): tools/discord-bridge/test/commands.test.js leadState() is a hand-written {state:'ready', at} fixture with no 'down' case, which is why the gap above is not caught.
Task 6: minor (deferred): board/discord_ops.py:688 comment still says a null project means every project; request() now returns 'no project' (the audit label 'ideas:all' is likewise outdated).
Task 6: fix round 1
Task 6: dispatched s1-c-deletions-and-replays-p2·implement6-r1 (standard, sonnet)
Task 6: green check ok (verify rc 0) — 1ca0968f9f8c
Task 6: dispatched s1-c-deletions-and-replays-p2·review6 (standard, sonnet)
Task 6: review ✅ clean
Task 6: complete (commits f932161793e9..1ca0968f9f8c, review clean)
Task 6: minor (deferred): board/discord_ops.py:687 comment still says a null project means every project and the audit label 'ideas:all' is likewise outdated; request() now returns 'no project'.
Task 6: minor (deferred): A lead running without the Discord bot is written as state 'down' (reason 'bot not held'), so /ideas answers 'no lead running'; this follows the named lead-down rule, no change asked.
Task 7: dispatched s1-c-deletions-and-replays-p2·implement7 (standard, sonnet)
Task 7: green check ok (verify rc 0) — 8e21620bb69d
Task 7: dispatched s1-c-deletions-and-replays-p2·review7 (standard, sonnet)
Task 7: review ✅ clean
Task 7: complete (commits 1ca0968f9f8c..8e21620bb69d, review clean)
Task 7: minor (deferred): README.md:7 and docs/INSTALL.md:101-103 still describe the overseer home page and session; no task in the plan appears to update them.
Task 7: minor (deferred): Full board suite is not OK in this worktree: test_dream_check real files and test_improve_store outcome_status fail on local state unrelated to the diff (metrics_append passes on rerun). Relevant to Task 46.
Task 8: dispatched s1-c-deletions-and-replays-p2·implement8 (standard, sonnet)
Task 8: dispatched s1-c-deletions-and-replays-p2·fix8 (standard, sonnet)
Task 8: green check ok (verify rc 0) — 1ec9d2ada625
Task 8: dispatched s1-c-deletions-and-replays-p2·review8 (standard, sonnet)
Task 8: review ✅ clean
Task 8: complete (commits 8e21620bb69d..1ec9d2ada625, review clean)
Task 8: minor (deferred): run-all.zsh is rc=1 (test_desk_e2e.zsh 'replay matches the live tables', watch_timers seq missing in replay); it fails the same way on an export of the parent 8e21620b, so it predates this task; Task 20 needs to fix it
Task 8: minor (deferred): README.md, docs/ARCHITECTURE.md, docs/CUSTOMIZATION.md and docs/INSTALL.md still describe the deleted overseer scripts, TC_OVERSEER and tmux-ctl overview; no plan task seen that updates them
Task 8: minor (deferred): a running overseer tmux session is no longer stopped by any code: add closing it by hand to the lead's post-merge checklist
Task 9: dispatched s1-c-deletions-and-replays-p2·implement9 (standard, sonnet)
Task 9: green check ok (verify rc 0) — 32cb5c03e278
Task 9: dispatched s1-c-deletions-and-replays-p2·review9 (standard, sonnet)
Task 9: review ✅ clean
Task 9: complete (commits 1ec9d2ada625..32cb5c03e278, review clean)
Task 9: minor (deferred): engine/lib/desk/lead.js lines 3, 10 and 69 still refer to the deleted lifecycle.js / 'the lifecycle', although the implementer report says the comments in lead.js were updated; fix in Task 10, which lists this file.
Task 9: minor (deferred): docs/INSTALL.md:367 and :388 still describe an on-demand lead that runs with TC_DESK_LEADS=1; nothing starts one now, and Task 10's file list and grep (engine, tools) would not catch these lines.
Task 10: dispatched s1-c-deletions-and-replays-p2·implement10 (standard, sonnet)
Task 10: green check ok (verify rc 0) — b14e4d4f5742
Task 10: dispatched s1-c-deletions-and-replays-p2·review10 (standard, sonnet)
Task 10: review ✅ clean
Task 10: complete (commits 32cb5c03e278..b14e4d4f5742, review clean)
Task 10: minor (deferred): docs/INSTALL.md:367 and :388 still document TC_DESK_LEADS=1 as a working switch for the desk's reading and the on-demand lead.
Task 10: minor (deferred): engine/lib/desk/cards.js:51 cards.lead (the on-demand lead's status card) is still defined and exported with no caller in engine/lib or engine/test.
Task 10: minor (deferred): engine/lib/desk/actions.js:199-200 still replies 'queued <spec> for the on-demand lead' and stores 'the on-demand lead runs it'; no on-demand lead exists now (desk_core.test.js:345 pins the reply).
Task 10: minor (deferred): engine/test/engine_stop.test.js:60 has a whitespace-only line left where the deskModel stub was removed.
Task 11: dispatched s1-c-deletions-and-replays-p2·implement11 (standard, sonnet)
Task 11: green check ok (verify rc 0) — 00df1591541c
Task 11: dispatched s1-c-deletions-and-replays-p2·review11 (standard, sonnet)
Task 11: review ✅ clean
Task 11: complete (commits b14e4d4f5742..00df1591541c, review clean)
Task 11: minor (deferred): bin/tmux-ctl:484 keeps a PATH fallback for lsof (`|| lsof_bin="${commands[lsof]:-}"`) that appears to serve only Linux, since macOS has /usr/sbin/lsof; it is neither removed nor mentioned in docs/superpowers/notes/2026-12-11-s1-linux-branches.md.
Task 12: dispatched s1-c-deletions-and-replays-p2·implement12 (standard, sonnet)
Task 12: green check ok (verify rc 0) — 80e872070a4b
Task 12: dispatched s1-c-deletions-and-replays-p2·review12 (standard, sonnet)
Task 12: review ❌ 1 finding(s): The audit note omits the board's Close project action (close_session, board/server.py:984-1001), which runs tmux kill-session on the project session (lead pane) and its -bg session; kill-session was not searched, and the Limits sentence naming only two user actions that bypass the engine is wrong. It is click-only, so FAIL rows stays 0. Add it to the note and correct the sentence.
Task 12: minor (deferred): bin/tmux-ctl:860 (wait-gone) is classed 'user command', defined as a human-typed CLI, but the lead runs it and it kills teammate windows at its timeout; say in Limits that the class includes lead-run commands.
Task 12: fix round 1
Task 12: dispatched s1-c-deletions-and-replays-p2·fix12 (standard, sonnet)
Task 12: green check ok (verify rc 0) — 091c5529d5e3
Task 12: dispatched s1-c-deletions-and-replays-p2·review12 (standard, sonnet)
Task 12: review ✅ clean
Task 12: complete (commits 00df1591541c..091c5529d5e3, review clean)
Task 13: dispatched s1-c-deletions-and-replays-p2·implement13 (standard, sonnet)
Task 13: green check ok (verify rc 0) — d2b868b33392
Task 13: dispatched s1-c-deletions-and-replays-p2·review13 (standard, sonnet)
Task 13: review ✅ clean
Task 13: complete (commits 091c5529d5e3..d2b868b33392, review clean)
Task 13: minor (deferred): test_s1_bg_hung_run.zsh: aged_touch runs after `watched` has already written snap.json, and the role/session_id check reads that old file, so the touch has no effect and the check can fail if more than 45 s passed since aged_state. Take a new snapshot after aged_touch.
Task 13: minor (deferred): test_s1_bg_hung_run.zsh: STARTED holds the runner subshell and the tmux server tree but not the subshell's `tmux-ctl run` child, so on a run that never returns that child survives the trap (up to -t 90) and the ps check misses it. Add $(tree $runner) in stop_all.
Task 13: minor (deferred): test_s1_bg_hung_run.zsh: stop_all kills the tmux server by PID before tt_teardown reads #{socket_path}, so each run leaves a tctest-* socket file in /private/tmp/tmux-503. Read the path first and rm -f it in cleanup.
Task 14: dispatched s1-c-deletions-and-replays-p2·implement14 (standard, sonnet)
Task 14: green check ok (verify rc 0) — 3412ebbebec4
Task 14: dispatched s1-c-deletions-and-replays-p2·review14 (standard, sonnet)
Task 14: review ✅ clean
Task 14: complete (commits d2b868b33392..3412ebbebec4, review clean)
Task 14: minor (deferred): r1_idle_s 3 is not exercised: the aged records' `since` is yesterday, so rule 1 can nudge on the first tick after the teammates go, and the test does not show it waits for its idle timer. Follows from the required aged state; no fix needed before merge.
Task 15: dispatched s1-c-deletions-and-replays-p2·implement15 (standard, sonnet)
Task 15: green check ok (verify rc 0) — 28d2aabffcb7
Task 15: dispatched s1-c-deletions-and-replays-p2·review15 (standard, sonnet)
Task 15: review ✅ clean
Task 15: complete (commits 3412ebbebec4..28d2aabffcb7, review clean)
Task 16: dispatched s1-c-deletions-and-replays-p2·implement16 (standard, sonnet)
Task 16: dispatched s1-c-deletions-and-replays-p2·implement16 (standard, sonnet)
Task 16: green check ok (verify rc 0) — b14b5ce01712
Task 16: dispatched s1-c-deletions-and-replays-p2·review16 (standard, sonnet)
Task 16: review ✅ clean
Task 16: complete (commits 28d2aabffcb7..b14b5ce01712, review clean)
Task 17: dispatched s1-c-deletions-and-replays-p2·implement17 (standard, sonnet)
Task 17: green check ok (verify rc 0) — 753e8192c61b
Task 17: dispatched s1-c-deletions-and-replays-p2·review17 (standard, sonnet)
Task 17: review ✅ clean
Task 17: complete (commits b14b5ce01712..753e8192c61b, review clean)
Task 18: dispatched s1-c-deletions-and-replays-p2·implement18 (standard, sonnet)
Task 18: green check ok (verify rc 0) — e3be129ea9df
Task 18: dispatched s1-c-deletions-and-replays-p2·review18 (standard, sonnet)
Task 18: review ❌ 1 finding(s): An approve that arrives while the held worker is still busy is typed at once and clears the hold; the blocked report the worker then writes (as hold.js tells it to) finishes the job as blocked and starts an architect job (reproduced on the scratch engine: implement1 escalated, architect running). engine/lib/engine/core.js apply hold_resume in place.
Task 18: minor (deferred): The in-place approval has no fallback if tell fails (exit code ignored; tmux-ctl tell refuses on bell or prompt-like text) or the engine dies between the commit and the tell: the idle job waits for its job timeout. From reading the code, not tested.
Task 18: minor (deferred): engine drop is refused ('stop its job first') for the whole 10 min grace because the held job stays running.
Task 18: minor (deferred): queue.holder (engine status) does not name the spec whose turn a hold keeps, though core.js holder does and the comment says they match.
Task 18: fix round 1
Task 18: dispatched s1-c-deletions-and-replays-p2·fix18 (standard, sonnet)
Task 18: green check ok (verify rc 0) — 495caf50de1c
Task 18: dispatched s1-c-deletions-and-replays-p2·review18 (standard, sonnet)
Task 18: review ❌ 1 finding(s): A `ready` from the held worker's stop that is drained after the answer (answer signalled before the tick that records the ready) is handled as a normal report-less ready: the approval is followed at once by 'Your report is missing…', told_at is set, and a next turn without a report fails the job (reproduced on the scratch engine). engine/lib/engine/core.js onWorker after hold_resume in place; ignore a ready not newer than the answer and add a test that signals before pushing the ready.
Task 18: minor (deferred): The in-place approval has no fallback if tell fails (exit code ignored) or the engine dies between the commit and the tell: the idle job waits for a timeout. From reading the code, not tested.
Task 18: minor (deferred): engine drop is refused ('stop its job first') for the whole 10 min grace because the held job stays running.
Task 18: minor (deferred): queue.holder (engine status) does not name the spec whose turn a hold keeps, though core.js holder does and the comment says they match.
Task 18: fix round 2
Task 18: dispatched s1-c-deletions-and-replays-p2·fix18 (standard, sonnet)
Task 18: green check ok (verify rc 0) — a3d2d513ea7b
Task 18: dispatched s1-c-deletions-and-replays-p2·review18 (standard, sonnet)
Task 18: review ✅ clean
Task 18: complete (commits 753e8192c61b..a3d2d513ea7b, review clean)
Task 18: minor (deferred): After an in-place answer the last offered worker state is `ready`, and pollBackend offers only changes of state, so a turn that starts and ends between two 5 s ticks records no new ready and the job waits for its job timeout even with a valid report. From reading the code, not reproduced (engine/lib/engine/core.js lastState).
Task 18: minor (deferred): The in-place approval has no fallback if tell fails (exit code ignored) or the engine dies between the commit and the tell: the idle job waits for a timeout. From reading the code, not tested.
Task 18: minor (deferred): engine drop is refused ('stop its job first') for the whole 10 min grace because the held job stays running.
Task 18: minor (deferred): queue.holder (engine status) does not name the spec whose turn a hold keeps, though core.js holder does and the comment says they match.
Task 19: dispatched s1-c-deletions-and-replays-p2·implement19 (standard, sonnet)
Task 19: green check ok (verify rc 0) — c5484edbbb6a
Task 19: dispatched s1-c-deletions-and-replays-p2·review19 (standard, sonnet)
Task 19: review ✅ clean
Task 19: complete (commits a3d2d513ea7b..c5484edbbb6a, review clean)
Task 19: minor (deferred): claude/plugin/skills/engine-queue/SKILL.md has no rule for the new `[Engine] lead tasks:` line, so the lead is not told what to do with it (file was outside the task's list).
Task 19: minor (deferred): No test covers the constraint that a dropped spec with lead-only tasks sends no lead line (engine/lib/engine/core.js, `c.dropped` exclusion).
Task 19: minor (deferred): An outcome `tests_red — proceed: …` is not a failure by isFailure, so lead tasks (e.g. a live restart) are handed over while tests on the merge are red; this follows the spec's wording.
Task 20: dispatched s1-c-deletions-and-replays-p2·implement20 (mechanical, haiku)
Task -: dispatched s1-c-deletions-and-replays-p2·architect (frontier, fable)
Ruling: Task 20's green-suite criterion is not met because engine/lib/engine/rebuild.js compares panes, watch_waits and watch_timers, which no event carries (zsh/test_desk_e2e.zsh red on the branch); go on to the Task 20 review so a fix job excludes those tables in tablesOf, adds a rebuild test, and reruns all.zsh with its rc captured. — If the review passes the note as it stands, the PR opens with test_desk_e2e.zsh red; CI's zsh suite blocks the merge, and a fix that weakens the test instead of rebuild.js would merge S1 with rebuild --check red on any watchdog database and rebuild --apply emptying the pane tables.
Task 20: minor (deferred): parked (blocked): implement blocked: zsh tools/tests/all.zsh not green on the branch: 7 non-zero jobs in the history record, rc not captured; zsh/test_desk_e2e.zsh red alone on the branch (replay matches the live tables), green on main; board/test_dream_check red on the branch, green on main; depends on the shared context file; board/test_improve_store, skill/docs-architecture, statusline red on main too (pre-existing)
Task 20: green check ok (verify rc 0) — 331ca5c09698
Task 20: dispatched s1-c-deletions-and-replays-p2·review20 (standard, sonnet)
Task 20: review ❌ 2 finding(s): panes, watch_waits and watch_timers are written with no event rows (engine/lib/engine/panetable.js), and engine/lib/engine/rebuild.js excludes only events and locks: `rebuild --check` fails (zsh/test_desk_e2e.zsh red: watch_timers 7|cursor|seq missing in replay), and by code reading `rebuild --apply` would delete all rows of the three tables. The plan says Task 20 needs this fixed; record the writes as events or exclude the tables in both check and apply.
Task 20: minor (deferred): board/test_dream_check is red on the branch and green on main; main has 2008953e and 7fbf8b2c on dream_check that the branch lacks. Merge main (lead) and rerun; the note does not say this.
Task 20: fix round 1
Task 20: dispatched s1-c-deletions-and-replays-p2·implement20-r16 (mechanical, haiku)
Task -: dispatched s1-c-deletions-and-replays-p2·architect (frontier, fable)
Ruling: Task 20's all.zsh criterion stays unmet (FAIL 6/166, rc 1 by all.zsh:291), but none of the six red jobs is this branch's: skill/docs-architecture, statusline and board/test_improve_store are red on main, board/test_dream_check needs main's 2008953e merged in, zsh/test_bg.zsh and the engine job fail only under the full run's load (engine alone: 1714 pass, 0 fail), and the rebuild defect is fixed in b01d7436; go on and leave the merge of main to the lead. — If one of the load-only reds (zsh/test_bg.zsh, or an engine file that timed out inside all.zsh) hides a real regression of this branch, it reaches the integration branch unnoticed, because the fast-tier project test does not run those files; the lead would find it in the next full run after the merge and fix it there.
Task 20: minor (deferred): parked (blocked): fix blocked: zsh tools/tests/all.zsh red: FAIL 6/166 (board/test_dream_check, board/test_improve_store, zsh/test_bg.zsh, skill/docs-architecture, statusline, engine); rc not captured; board/test_improve_store, skill/docs-architecture and statusline are red on main too (pre-existing); board/test_dream_check red on the branch; depends on the shared context file; engine job in all.zsh times out under parallel load; the whole engine suite alone is # fail 0
Task 20: green check ok (verify rc 0) — 6dd13d4e6141
Task 20: dispatched s1-c-deletions-and-replays-p2·review20 (standard, sonnet)
Task 20: review ❌ 1 finding(s): zsh tools/tests/all.zsh is still FAIL 6/166, so the rc 0 or 4 criterion is unmet. Needs a lead decision (waive, or act outside this task), not another code fix: docs-architecture, statusline and test_improve_store are red on main too; test_bg passes alone; the engine job hit 7 timeouts in the parallel run; test_dream_check is red only on the branch, which lacks main's newer dream_check.py and context.py changes (merging main may clear it, not tried).
Task 20: minor (deferred): The new test in engine/test/engine_rebuild.test.js seeds no watch_waits row, so apply's handling of that table is not covered.
Task 20: fix round 2
Task 20: dispatched s1-c-deletions-and-replays-p2·fix20 (mechanical, haiku)
Task -: dispatched s1-c-deletions-and-replays-p2·architect (frontier, fable)
Ruling: Task 20 requires zsh tools/tests/all.zsh to end rc 0 or 4 but it ends FAIL 6/166 (rc 1) with no red job caused by this branch (skill/docs-architecture, statusline and board/test_improve_store are red on main, board/test_dream_check needs main merged in, zsh/test_bg.zsh and the engine job are green alone): approve to waive that criterion and let the spec go on to integration, or deny to keep it parked until the branch is green? — If approved and one of the load-only reds (zsh/test_bg.zsh or an engine file that timed out inside all.zsh) hides a real regression of this branch, it reaches the integration branch, because the fast-tier project test does not run those files; if the park itself is wrong, the spec waits for the user for no reason while tasks 1 to 19 sit finished.
Task 20: minor (deferred): parked (blocked): fix blocked: all.zsh run (background task bus8yih1y) had not finished when this report was written; no rc line or verdict exists for this run; engine suite, discord-bridge suite and claude/hooks loop were not run in this job; the earlier all.zsh result was FAIL 6/166, which fails the rc 0 or 4 criterion; the lead must decide whether to waive it; the note docs/superpowers/notes/2026-12-11-s1-suite-run.md was not rewritten and nothing was committed
Task 20: green check ok (verify rc 0) — 6dd13d4e6141
Task 20: dispatched s1-c-deletions-and-replays-p2·review20 (standard, sonnet)
Task 20: review ❌ 2 finding(s): zsh tools/tests/all.zsh is still red at HEAD 6dd13d4e (6 non-zero jobs: test_dream_check, test_improve_store, test_s1_bg_hung_run.zsh, docs-architecture, statusline, engine), so the rc 0 or 4 criterion is not met; needs a lead waiver or fixes (dream_check is red because the branch is behind main; improve_store, docs-architecture, statusline are red on main too)
Task 20: minor (deferred): The suite note reports the b01d7436 all.zsh run without an rc value; it should report the run at HEAD with its summary line and rc
Task 20: fix round 3
Task 20: dispatched s1-c-deletions-and-replays-p2·fix20 (mechanical, haiku)
Task -: dispatched s1-c-deletions-and-replays-p2·architect (frontier, fable)
Ruling: Re-run Task 20's fix job on the standard tier: the user already approved waiving the all.zsh rc 0-or-4 criterion for the six red jobs then listed (events 13177 and 13179, now quoted in the suite note at 1f878e63), and the one red job that answer does not cover, the branch-added zsh/test_s1_bg_hung_run.zsh that passes alone and misses its 27 s bound only under full-run load, needs a real fix that three mechanical fix jobs did not attempt. — One standard-tier fix job and one review (about 150,000 to 200,000 of the roughly 500,000 tokens left, and 2 of the 10 attempts left) are spent; if that worker also reports blocked on the waived criterion the case returns to the architect with no tier retry left, and the token budget park arrives sooner.
Task 20: dispatched s1-c-deletions-and-replays-p2·fix20 (standard, sonnet)
Task 20: green check ok (verify rc 0) — c3ac975d5c87
Task 20: dispatched s1-c-deletions-and-replays-p2·review20 (standard, sonnet)
Task 20: review ✅ clean
Task 20: complete (commits c5484edbbb6a..c3ac975d5c87, review clean)
Task 20: minor (deferred): The note's engine verdict line is the run with '# cancelled 1' and rc=1 (cancelled test not identified); the clean b01d7436 run (1714 pass, 0 fail, 0 cancelled) on the same engine code appears only in a red-file paragraph
Task 20: minor (deferred): all.zsh stays rc=1 (FAIL 6/166), accepted by the user's waiver (engine events 13177/13179); follow-ups remain: improve_store, docs-architecture and statusline red on main, dream_check needs main merged in, test_bg.zsh flaky under load
Task -: dispatched s1-c-deletions-and-replays-p2·final_review (frontier, fable)
Final review: 1 critical/important finding(s)
Task 13: minor (deferred): An orphan from an earlier run of test_s1_bg_hung_run.zsh is still alive: PID 82575, parent 1, started Dec 16 00:46:18, `tmux-ctl run -t 90 tests·mate sleep 100000`; -t 90 did not end it after its scratch server was killed. The reviewer did not start or kill it: the lead should kill it by PID. The test's trap should hold the run child's PID (deferred event 10587 understates the bound).
Task 12: minor (deferred): Commit 81acf3e7 deletes the board's stale deny (No pressed on a gone teammate's permission request) with no engine replacement and no spec decision: such a request now waits in the lead's pane for the user, also at night in queue mode. Tell the user or file an idea for an engine rule.
Task 1: minor (deferred): watchdog_age_s is only in the /api/overview JSON: board/index.html and the bridge neither show it nor alert on it, though the parent spec (line 110) says the board's status shows the watchdog's age.
Task 10: minor (deferred): engine/lib/desk/lead.js: nothing inserts a lead_asks row any more, so onRow drops every `engine ask --lead`, `say`, `note` and `done --lead` row and the failed-ask branch of answer() cannot run; lead.js:56 still names the deleted lifecycle.js.
Task 20: minor (deferred): The engine suite's one cancelled test at HEAD is the file engine/test/engine_integrate.test.js hitting the 540 s per-file cap in a whole-suite run (1678 pass, 0 fail, 1 cancelled); alone it passes (94 pass, 0 fail). The suite note says it was not identified: name it there, and split the file or raise its cap.
Final review: fix wave
Task -: dispatched s1-c-deletions-and-replays-p2·fix_wave (standard, sonnet)
Task -: dispatched s1-c-deletions-and-replays-p2·re_review (frontier, fable)
Task 5: minor (deferred): docs/INSTALL.md:325 and :328 still show `watch: loaded` and `watch: not loaded` in the `tmux-ctl discord status` output; tools/lib/discord.zsh:149 prints a watch line only for a loaded legacy job (`watch: legacy job loaded, run tmux-ctl discord uninstall-watch`). Drop both.
Task 8: minor (deferred): docs/ARCHITECTURE.md:52 glossary still defines the epoch as the count of handoff relays (lines of the lineage file), while the state table now says no code appends to that file; nothing has appended since board/relay.py was deleted in 3d519244 (before this range), so the artifacts epoch and the metrics lead fields no longer advance.
Task 8: minor (deferred): board/server.py:239 comment says TC_NOTIFY=0 turns banners and the events list off; board/notify.py:105 gates only the banner (the docs are now right, the comment is wrong).
