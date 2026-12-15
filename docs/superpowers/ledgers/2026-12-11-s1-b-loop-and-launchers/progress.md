# Progress

Task -: dispatched s1-b-loop-and-launchers·refresh (frontier, fable)
Task 1: dispatched s1-b-loop-and-launchers·implement1 (standard, sonnet)
Task 1: green check ok (verify rc 0) — de7b35fd6a83
Task 1: dispatched s1-b-loop-and-launchers·review1 (standard, sonnet)
Task 1: review ❌ 1 finding(s): engine/test/engine_queue_parking.test.js was not updated, though plan Step 5 requires it. The test at about line 520 does `assert.equal(await s.exit, 0, s.out())` and then `assert.equal(p.run(["start", "--preflight"]).code, 1)` (line 530). With the always-on loop `engine start` no longer exits after the queue, and an empty-queue preflight now returns 0. That test hangs (test 13 of the file; the file ran 300 s and was cancelled, with tests 1-12 passing). The test should send `engine stop` after `queue finished` and expect preflight 0. The other tests in that file that await the start exit after a queue (lines about 261, 285 and 299) need checking too. The file has a `# fail 0` only because the timeout cancels it. The task's own Verify command does not include this file, so it passes without it.
Task 1: fix round 1
Task 1: dispatched s1-b-loop-and-launchers·implement1-r1 (standard, sonnet)
Task 1: green check ok (verify rc 0) — 72ce2696eb1f
Task 1: dispatched s1-b-loop-and-launchers·review1 (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits 009521e3aedb..72ce2696eb1f, review clean)
Task 1: minor (deferred): A forced engine stop writes queue_finished, so announce() prints 'queue finished' once on stop. Harmless, but not asked for.
Task 2: dispatched s1-b-loop-and-launchers·implement2 (standard, sonnet)
Task 2: green check ok (verify rc 0) — f77d6672fb49
Task 2: dispatched s1-b-loop-and-launchers·review2 (standard, sonnet)
Task 2: review ❌ 1 finding(s): bin/tmux-ctl:963-964 continues to open the engine window when the preflight exits 0 and discards its output, so `engine start --keepalive` after a user stop still starts the engine. The preflight line is never shown and B3/invariant 3 is not met end to end. The tests call engine.js directly and miss it. Needs a distinct preflight exit code or a check in bin/tmux-ctl, plus an end-to-end test.
Task 2: fix round 1
Task 2: dispatched s1-b-loop-and-launchers·implement2-r2 (standard, sonnet)
Task 2: green check ok (verify rc 0) — 6ddf76cce889
Task 2: dispatched s1-b-loop-and-launchers·review2 (standard, sonnet)
Task 2: review ✅ clean
Task 2: complete (commits 72ce2696eb1f..6ddf76cce889, review clean)
Task 2: minor (deferred): The plist test never runs from a linked worktree, so it does not show that WorkingDirectory is the main checkout rather than the current one.
Task 3: dispatched s1-b-loop-and-launchers·implement3 (standard, sonnet)
Task 3: dispatched s1-b-loop-and-launchers·implement3-r3 (standard, sonnet)
Task 3: green check ok (verify rc 0) — b0a2d285ef61
Task 3: dispatched s1-b-loop-and-launchers·review3 (standard, sonnet)
Task 3: review ❌ 1 finding(s): Restore runs the real bin/dev without DEV_NO_ENGINE, so dev starts the engine first and _resume_engine gets rc 4: an unfinished queue is reported 'already running' instead of 'resumed' and the Discord restart report never says 'engine resumed' (board/restore.py:468-477, 502-505, 573; bin/dev:32-36). Reproduced on a scratch tmux socket; no test runs the two together. Fix: restore sets DEV_NO_ENGINE=1 for its dev call, and bin/dev unsets it in the new-session subshell so the tmux server does not inherit it.
Task 3: minor (deferred): Non-git project folders: restore now records an 'engine start' failure on every restart; under a git-repo $HOME the engine window opens in $HOME and, from reading engine/lib/engine/cli.js:580-585, $HOME would be saved as the project's repo.
Task 3: minor (deferred): tools/tests/test_fresh_path.zsh:53 runs bin/dev without DEV_NO_ENGINE=1 (it never calls tt_setup); it starts no engine only because its PATH has no node.
Task 3: fix round 1
Task 3: dispatched s1-b-loop-and-launchers·implement3-r3-r4 (standard, sonnet)
Task 3: green check ok (verify rc 0) — 382c8aafa7fe
Task 3: dispatched s1-b-loop-and-launchers·review3 (standard, sonnet)
Task 3: review ❌ 1 finding(s): A plain (not git-initialised) folder under a git $HOME: bin/dev keeps it as root, but the new engine start resolves the git toplevel to $HOME, passes the checkout guard and runs `start --here` in $HOME (reproduced with a scratch HOME and stub node: preflight cwd=home/plain, start --here cwd=home). By code reading, the engine then records $HOME/.git as the project's repo, so engine start and enqueue are refused after a later git init until `tmux-ctl engine repo` resets it; restore takes the same path (bin/dev:32-35, bin/tmux-ctl:945-949, board/restore.py:494-504, engine/lib/engine/repo.js). Fix: skip the engine start in dev and restore when the folder's git toplevel is not the folder itself.
Task 3: minor (deferred): Restore now records an 'engine start' failure (in res error and the Discord restart report) on every restore of a project outside git, or with TC_ENGINE=0: engine start exits 2 (seen as `dev: engine start failed (rc 2)` for both), where restore used to skip the start for a project with no unfinished queue (board/restore.py:501-504).
Task 3: minor (deferred): tools/tests/test_fresh_path.zsh runs bin/dev without tt_setup, so DEV_NO_ENGINE is unset; no engine starts only because node is not on its PATH ($BREW:/usr/bin:/bin). Set DEV_NO_ENGINE=1 on that call.
Task 3: fix round 2
Task 3: dispatched s1-b-loop-and-launchers·fix3 (standard, sonnet)
Task 3: green check ok (verify rc 0) — e9584a8fa083
Task 3: dispatched s1-b-loop-and-launchers·review3 (standard, sonnet)
Task 3: review ✅ clean
Task 3: complete (commits 6ddf76cce889..e9584a8fa083, review clean)
Task 3: minor (deferred): board/restore.py _resume_engine silently gives no engine (and so no keep-awake hold) to a restored project whose session path is a subfolder of a repo, even with an unfinished queue; only sessions not made by bin/dev are affected.
Task 3: minor (deferred): tools/tests/test_fresh_path.zsh:53 runs bin/dev without DEV_NO_ENGINE=1; no engine starts only because node is not on its PATH.
Task 3: minor (deferred): With TC_ENGINE=0, bin/dev prints 'engine start failed' and restore records an 'engine start' failure per git project (bin/tmux-ctl:959).
Task 4: dispatched s1-b-loop-and-launchers·implement4 (standard, sonnet)
Task 4: green check ok (verify rc 0) — f04cb8f1cb1b
Task 4: dispatched s1-b-loop-and-launchers·review4 (standard, sonnet)
Task 4: review ✅ clean
Task 4: complete (commits e9584a8fa083..f04cb8f1cb1b, review clean)
Task 4: minor (deferred): Until part c deletes board/lead_state.py, the board (channel argument only) and the engine (needs mcp_discord connected) can disagree for a lead whose Discord server is down, so lead-state.json alternates between ready and down and since resets. Accepted by plan B5; no change needed here.
Task 4: minor (deferred): TC_LEAD_STATE=0 disables only the Python writer, not engine/lib/engine/lead_state.js; docs/ARCHITECTURE.md:264 still says it turns the file off. Part c should update the doc or honour the variable.
Task 5: dispatched s1-b-loop-and-launchers·implement5 (standard, sonnet)
Task 5: green check ok (verify rc 0) — 8a32550064a9
Task 5: dispatched s1-b-loop-and-launchers·review5 (standard, sonnet)
Task 5: review ❌ 1 finding(s): bin/tmux-ctl agent): `--brief /dev/stdin` and `--brief <(...)` now exit 2 with `no readable brief file`, while base f04cb8f1 starts the worker (both run). agent consumes the pipe and then passes its path to `engine pane start` -> `_launch`, which reads it again. The task says the CLI stays the same. Fix: if $briefile is not a regular file, write $task to the kept brief file as for a command-line task (remove only files agent created) and add a test check.
Task 5: minor (deferred): An engine db fault now fails `agent`. An unopenable db exits 2 and starts nothing (run; base starts the worker). From reading panes.start: a db write that throws after _launch succeeded makes agent exit 2 while the window runs, removes a command-line task's brief file, and claude_tmux fails the attempt, leaving an orphan worker. Catch it after a successful launch and warn that the pane is not registered.
Task 5: fix round 1
Task 5: dispatched s1-b-loop-and-launchers·fix5 (standard, sonnet)
Task 5: green check ok (verify rc 0) — 63558a379500
Task 5: dispatched s1-b-loop-and-launchers·review5 (standard, sonnet)
Task 5: review ✅ clean
Task 5: complete (commits f04cb8f1cb1b..63558a379500, review clean)
Task 5: minor (deferred): Still open from review 5:1: an engine db fault fails `agent`. An unopenable db exits 2 and starts nothing (run in review 5:1; base starts the worker). From reading panes.start: a db write that throws after _launch succeeded makes agent exit 2 while the window runs, leaving an orphan worker. Catch it after a successful launch and warn that the pane is not registered.
Task 6: dispatched s1-b-loop-and-launchers·implement6 (frontier, fable)
Task 6: green check ok (verify rc 0) — daa508de8530
Task 6: dispatched s1-b-loop-and-launchers·review6 (standard, sonnet)
Task 6: review ❌ 2 finding(s): board/restore.py now sets DEV_NO_LEAD=1 on every dev call, and bin/dev:22 does not unset it around new-session, so when restore's dev starts the tmux server the variable lands in its global environment: every later dev or project start from that server creates a session with no lead (reproduced on a scratch server). DEV_LEAD_BRIEF leaks the same way (read from code). Unset the DEV_* switches in the new-session subshell and test it.
Task 6: minor (deferred): restore._start_lead has no fallback to tmux-ctl _launch when engine pane start fails, unlike bin/dev: an engine CLI error leaves the rebooted project with no lead.
Task 6: minor (deferred): The restore Discord report says 'lead resumed (<sid>)' even when the lead start failed (board/restore.py:573).
Task 6: minor (deferred): A lead's stored brief (greeting or RESUME_PROMPT) is sent again by engine pane restart.
Task 6: minor (deferred): docs/ARCHITECTURE.md:67 and docs/CUSTOMIZATION.md:25 still describe dev typing claude-orchestrator into the pane.
Task 6: fix round 1
Task 6: dispatched s1-b-loop-and-launchers·fix6 (frontier, fable)
Task 6: green check ok (verify rc 0) — 3a1192116588
Task 6: dispatched s1-b-loop-and-launchers·review6 (standard, sonnet)
Task 6: review ❌ 1 finding(s): A lead's first message is stored as the pane row's brief, and panes.js describe() sends it again on every restart, including the watchdog's own (rule 9): a restored lead is told again that the Mac was rebooted and to respawn its team, a project-start lead posts hello again and waits. A lead restart that resumes a session should pass no brief (read in code, not run).
Task 6: minor (deferred): board/restore.py _start_lead has no _launch fallback, unlike bin/dev: if the engine CLI fails (node not on the LaunchAgent PATH, database error) the restored project has no lead.
Task 6: minor (deferred): project start discards dev's output and dev exits 0 when the lead start fails, so it reports 'project: started' for a session with no lead.
Task 6: minor (deferred): bin/dev runs _launch again when engine pane start fails, even if the failure came after _launch succeeded, which respawns and kills the just-started lead.
Task 6: minor (deferred): restore drops a recorded lead model outside haiku|sonnet|opus|fable without any log line.
Task 6: minor (deferred): docs/ARCHITECTURE.md:67 and docs/CUSTOMIZATION.md:25 still describe dev running claude-orchestrator itself; DEV_CLAUDE_CMD now bypasses the engine.
Task 6: fix round 2
Task 6: dispatched s1-b-loop-and-launchers·fix6 (frontier, fable)
Task 6: green check ok (verify rc 0) — 65172fbdb25a
Task 6: dispatched s1-b-loop-and-launchers·review6 (standard, sonnet)
Task 6: review ✅ clean
Task 6: complete (commits 63558a379500..65172fbdb25a, review clean)
Task 6: minor (deferred): board/restore.py _start_lead has no _launch fallback, unlike bin/dev: a failing engine CLI leaves the restored project with no lead.
Task 6: minor (deferred): The restore Discord report says 'lead resumed (<sid>)' even when the lead start failed.
Task 6: minor (deferred): project start discards dev's output and dev carries on after a failed lead start, so it reports 'started' for a session with no lead.
Task 6: minor (deferred): bin/dev runs _launch again when engine pane start fails, even if the failure came after _launch succeeded, which would respawn the just-started lead.
Task 6: minor (deferred): Restore drops a recorded lead model outside haiku|sonnet|opus|fable without a log line.
Task 6: minor (deferred): docs/ARCHITECTURE.md:67 and docs/CUSTOMIZATION.md:25 still describe dev typing claude-orchestrator; DEV_CLAUDE_CMD now bypasses the engine.
Task 7: dispatched s1-b-loop-and-launchers·implement7 (standard, sonnet)
Task 7: dispatched s1-b-loop-and-launchers·implement7 (standard, sonnet)
Task 7: dispatched s1-b-loop-and-launchers·implement7-r1 (standard, sonnet)
Task 7: dispatched s1-b-loop-and-launchers·implement7-r1-r3 (standard, sonnet)
Task 7: dispatched s1-b-loop-and-launchers·implement7-r1-r3-r5 (standard, sonnet)
Task 7: green check ok (verify rc 0) — 467448188767
Task 7: dispatched s1-b-loop-and-launchers·review7 (standard, sonnet)
Task 7: review ❌ 1 finding(s): engine-queue bullets for rules 1, 2, 3 warn, 4 and 7 are generic descriptions, not the exact [Engine] line texts the criterion requires (e.g. rule2.js:28-29, rule4.js:20-24, rule7.js:23); the implementer did not read the watchdog sources.
Task 7: minor (deferred): orchestrator.md is 16235 bytes, over the 14000 cap named in shared context; tools/tests/test_lead_rules.zsh is absent so the cap is unenforced; the commit adds 29 bytes to a file already over.
Task 7: fix round 1
Task 7: dispatched s1-b-loop-and-launchers·implement7-r1-r3-r5-r6 (standard, sonnet)
Task 7: green check ok (verify rc 0) — 34f6fcbf0e44
Task 7: dispatched s1-b-loop-and-launchers·review7 (standard, sonnet)
Task 7: review ✅ clean
Task 7: complete (commits 65172fbdb25a..34f6fcbf0e44, review clean)
Task 8: dispatched s1-b-loop-and-launchers·implement8 (standard, sonnet)
Task 8: green check ok (verify rc 0) — 38129af2e0da
Task 8: dispatched s1-b-loop-and-launchers·review8 (standard, sonnet)
Task 8: review ✅ clean
Task 8: complete (commits 34f6fcbf0e44..38129af2e0da, review clean)
Task 8: minor (deferred): board/relay.py has a run of ~17 leftover blank lines where the moved functions were; cosmetic.
Task 9: dispatched s1-b-loop-and-launchers·implement9 (standard, sonnet)
Task 9: green check ok (verify rc 0) — 59954bc61f74
Task 9: dispatched s1-b-loop-and-launchers·review9 (standard, sonnet)
Task 9: review ✅ clean
Task 9: complete (commits 38129af2e0da..59954bc61f74, review clean)
Task 9: minor (deferred): Stale comment at board/discord_ops.py:465 ("lead-restart's wait") and docstring at board/tests/test_sessions.py:193 ("restart_lead") still use the removed names; cosmetic only.
Task 10: dispatched s1-b-loop-and-launchers·implement10 (standard, sonnet)
Task 10: green check ok (verify rc 0) — 3d519244814d
Task 10: dispatched s1-b-loop-and-launchers·review10 (standard, sonnet)
Task 10: review ✅ clean
Task 10: complete (commits 59954bc61f74..3d519244814d, review clean)
Task -: dispatched s1-b-loop-and-launchers·final_review (frontier, fable)
Final review: 5 critical/important finding(s)
Task 10: minor (deferred): claude/plugin/skills/handoff/SKILL.md:121 still describes the `relay failed: …` tmux message and `$STATE/relay-<project>.log`, both deleted with _relay_failed; bin/tmux-session-closed:19 still removes those files. Plan assumption B7 does not hold for that line.
Task 7: minor (deferred): engine-queue SKILL.md lists `[Engine] swap teammate <name> (rule 5)` only; the engine also types `(context <N>K)` and `(rule 6)` (engine/lib/engine/panes.js:170).
Task 5: minor (deferred): The brief files `tmux-ctl agent` keeps for a command-line or piped task ($STATE/agents/<session>-<name>.brief.XXXXXX, bin/tmux-ctl:695) are never removed; one accumulates per call.
Final review: fix wave
Task -: dispatched s1-b-loop-and-launchers·fix_wave (standard, sonnet)
Task -: dispatched s1-b-loop-and-launchers·re_review (frontier, fable)
Task 1: minor (deferred): Carried from part a, red at the range's base commit 0d5b6ed1 and at the head: tools/tests/test_desk_e2e.zsh check 'replay matches the live tables' fails with `watch_timers 7|cursor|seq: missing in replay`. Watchdog rule 7 (engine/lib/engine/watchdog/rule7.js:13) writes a cursor row no event carries and engine rebuild --check compares watch_timers. The zsh suite stays red on the branch until rule 7's cursor gets an event or rebuild skips that row.
Task 9: minor (deferred): Discord /lead handoff with no running engine still queues the swap (only the relay alias passes --require-engine). From reading engine/lib/engine/swap.js a queued swap has no expiry, so it fires whenever an engine next starts, from a doc that may be old. Not run.
Task 10: minor (deferred): claude/plugin/skills/handoff/SKILL.md:121 does not describe relay's new refusal with no engine (exit 1, `not swapped`, the handoff-pending mark stays, lead-stop-guard.sh blocks the stop three times); it still describes the deleted `relay failed: …` message.
