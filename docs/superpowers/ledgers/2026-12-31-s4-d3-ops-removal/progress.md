# SDD ledger — plan: docs/superpowers/plans/2026-12-31-s4-d3-ops-removal.md
Lanes: board = 1,3,4,5,6,7,9,15,8; bridge = 2,10,11,12,18,19,17 (17 after 15). No file is in both lanes (files metadata compared).
Ruling: Tasks 1 and 2 start while the pre-flight scan runs — neither shares a file with the other, both have no blockers — a finding on them costs one fix round.
Ruling: lane implementers stay for several tasks, one review per task — approved team shape — context grows, the engine swaps at 250K.
Ruling: native tasks are created as each plan task comes up; native task #2 stays in progress until the whole plan is done — the plan, the briefs and this ledger hold the full list — the task graph shows less ahead of time.
Task 1: dispatched ops-board (standard, sonnet), BASE ea0a3ef7
Task 2: dispatched ops-bridge (standard, sonnet), BASE ea0a3ef7
Pre-flight scan: dispatched ops-review (standard, sonnet), output preflight.md
Task 13: user said yes 2026-12-31. Rename done (PATCH /users/@me, ops bot): 33 characters HTTP 400 code 50035 BASE_TYPE_BAD_LENGTH; probe name HTTP 200, read back; old name HTTP 200, read back.
Task 13: private channel part waits: @everyone has Manage Channels and Manage Roles, so the agent-board bot has Manage Roles too; user must move Manage Channels to the bot's own role and take both from @everyone. Scripts: /private/tmp/claude-503/s/217665911918/scratchpad/probe.py (check), rename.py; run with SSL_CERT_FILE=/etc/ssl/cert.pem python3 -I
Task 2: implemented 08854869 (30/30, rc 0). Review dispatched ops-review (standard, sonnet) on review-ea0a3ef7..08854869.diff
Task 18: dispatched ops-bridge (standard, sonnet), BASE 08854869
Pre-flight scan done: preflight.md, 9 conflicts. The rulings are appended to the briefs of the tasks they name.
Ruling C1: Task 21 also removes the gauth_sweep and newproject.tick calls from discord_ops.tick — else they run twice per tick — small diff in a file Task 23 deletes.
Ruling C2: Task 27 starts no scratch board or bridge; a script on a copy without events, outbox, .env, _ops calls discord_views.write once and compares — copied events could be typed into live leads — less end-to-end proof before Task 28.
Ruling C3: Task 7 moves the merge-request checks from test_ctl_discord_ops.zsh to test_ctl_merge_request.zsh — keeps every commit green — none.
Ruling C4: Task 29 gets `ops_archive.py check` exits 0 before `archive` — spec section 4 step 1 — none.
Ruling C5: Task 22's session-less step uses an add_line that always refuses — true also with TC_DESK=0 — none.
Ruling C6: Task 18's live read-only run is done by the lead after its review; the script's check and copy --dry-run write nothing at all — a write-capable script is reviewed before it sees live state — the real-state check comes a step later.
Ruling C7: Task 23 may edit any board/ file to remove references to the ops modules — acceptance covers all of board/ — wider diff.
Ruling C8: a conflict in board/tests/test_newproject.py with small-fixes is resolved at the Task 20 rebase — it is one test file — a small merge.
Ruling C9: copies of discord_ops logic stand until Task 23 deletes the original — keeps every commit green — none.
Task 2: review: spec not met (1 Important: the old-folder line is not self-contained, own_commands.test.js:25-27), quality approved. Fix round 1/5 dispatched ops-bridge
Task 2: minor (deferred): own_commands.test.js:117-118 the Enter code click does not check b.replies; :152-153 the stranger cases do not check updates/deferredReplies
Task 18: implemented de0a8b8d (20 tests, rc 0). Review dispatched ops-review (standard, sonnet) on review-08854869..de0a8b8d.diff
Task 18: Ruling: `check` also exits 1 while a Google sign-in or a /new-project setup is open — Tasks 28 and 29 read exit 0 as nothing open — a stale setup blocks until the lead looks.
Task 19: dispatched ops-bridge (standard, sonnet), after the Task 2 fix
Task 13: second permission check 02:35: the bot's own role now has Administrator, @everyone still has Manage Channels and Manage Roles; nothing created. channel.py refuses to run until fixed.
Task 1: implemented c50d8be1 (3 tests, rc 0). Review dispatched ops-review (standard, sonnet) on review-de0a8b8d..c50d8be1.diff
Task 2: fix f49c9dba, re-review dispatched ops-review (standard, sonnet) on review-c50d8be1..f49c9dba.diff
Task 8: dispatched ops-board (standard, sonnet), BASE f49c9dba; before 3 because it is independent of Task 1's review
Task 13: channel part done 02:36: POST with overwrites (the eight for the other bot) HTTP 201; creator cannot see, edit or delete the channel (403 code 50001). Note written, not committed: waits for the user to delete the channel by hand.
Task 14: Ruling: the create call also gives the agent-board bot View Channel — else a repeated create makes a second channel (measured in Task 13) — the agent-board bot can see new project channels.
Task 18: review: spec not met (check exit code, 6106b136 may already cover it), quality needs fixes (a half-done delete archives the token). Fix round 1/5 dispatched ops-bridge with findings 1-4; findings 3 and 4 are minors taken in because the script runs once, on live state. FIX_BASE de0a8b8d
Task 1: complete (commits de0a8b8..c50d8be, review clean)
Task 1: minor (deferred): test_weekly_destinations.py:47 does not assert the row's stats path
Task 2: fix round 1/5 (1 addressed, 0 open; commits de0a8b8..f49c9db)
Task 2: complete (commits 08854869, f49c9dba, review clean). Task 10 is free after Tasks 18 and 19.
Task 13: complete (note committed; rename PATCH refused/accepted/restored, private channel overwrite accepted; user deleted the probe channel, confirmed by the channel list; ops bot has its old name)
Reviewer ops-review replaced 02:38 (context); no open review was lost
Task 8: implemented 32345427 (141 tests, rc 0). Review dispatched ops-review (standard, sonnet)
Task 19: implemented b8588b43 (rc 0). Review dispatched ops-review (standard, sonnet)
Task 3: dispatched ops-board (standard, sonnet), BASE 9c6fec55
Task 10: dispatched ops-bridge (standard, sonnet), after the Task 18 fix
Task 8: complete (commit 32345427, review clean)
Task 8: minor (deferred): discord_dialogs.py:139 a click before the first scan could still write to the old folder; gone with Task 23
Task 18: fix round 1 in (6106b136, 138c57ce; 28 tests, rc 0). Re-review dispatched ops-review (standard, sonnet) on review-task18-fix1.diff
Task 19: review: spec met, quality needs fixes (1 Important: the agent can read the token tab after "done"; 1 minor taken in, token safety). Fix round 1/5 dispatched ops-bridge
Task 3: implemented 8c1b56b4 (21 tests, rc 0). Review dispatched ops-review (standard, sonnet)
Task 5: dispatched ops-board (standard, sonnet), BASE 8c1b56b4. Ruling: it starts during Task 3's review — disjoint files, the shared names are fixed by the plan — a finding on an interface costs a small follow-up.
Task 3: Ruling: `_pct` is dropped — the plan has it copied, nothing calls it — none.
Task 18: fix round 1/5 (4 addressed, 0 open; commits de0a8b8..138c57c)
Task 18: live read-only run by the lead 02:42: check rc 0 (0 sign-ins, 0 setups, old bridge found), copy --dry-run rc 0 (16 ideas and 2 evidence files would be copied), nothing written
Task 18: complete (commits de0a8b8d, 6cfa3d8c, 6106b136, 138c57ce, review clean)
Task 18: minor (deferred): ops_archive.py:89-93 no blank lines around waiting_sign_in
Task 3: complete (commits 8c1b56b4, d758936c, review clean)
Task 10: implemented bd67f910 (81 tests, rc per report). Review dispatched ops-review (standard, sonnet)
Implementer ops-bridge replaced 02:44 (context), checkpoint in checkpoint-ops-bridge.md; Task 19 fix round 1 not started, goes to the new one
Task 10: complete (commit bd67f910, review clean)
Task 19: fix round 1 in (2ebdea93, rc 0). Re-review dispatched ops-review (standard, sonnet)
Task 5: implemented 88b5cfe7. Review dispatched ops-review (standard, sonnet)
Task 11: dispatched ops-bridge (standard, sonnet), BASE 88b5cfe7
Implementer ops-board replaced 02:47 (context), checkpoint in checkpoint-ops-board.md
Task 4: dispatched ops-board (standard, sonnet), after a tc_env helper that creates _shared mode 700
Task 19: fix round 1/5 (2 addressed, 0 open; commits b8588b4..2ebdea9)
Task 19: complete (commits b8588b43, 2ebdea93, review clean)
Task 5: complete (commit 88b5cfe7, review clean)
Task 5: review notes passed on: Task 21 calls gauth_sweep on the thread of the controls step; Task 6 asserts the /ideas request files again; Task 12 answers a named other project in the bridge, else a deferred reply never completes
Task 4: implemented dcf95b67 (helper), 445c0840 (17 tests, rc 0). Ruling: an item's link is its own message link when known, else empty — /approvals is answered in that very channel — none. Follow-up commit asked; review after it
Task 6: dispatched ops-board (standard, sonnet), after the Task 4 follow-up
Task 4: follow-up 8ddc4905 (21 tests, rc 0). Review dispatched ops-review (standard, sonnet) on review-task4.diff (dcf95b67, 445c0840, 8ddc4905)
Task 6: implemented cab5ce59 (134 tests, rc 0). Review dispatched ops-review (standard, sonnet)
Task 15: dispatched ops-board (standard, sonnet); before 7 because it is disjoint from the open reviews and unblocks 17
Task 4: complete (commits dcf95b67, 445c0840, 8ddc4905, review clean)
Task 4: minor (deferred): discord_views.py of_key: the posts/post_channels fallback is never reached, and part of the thread test uses a state the bridge does not write
Task 6: complete (commit cab5ce59, review clean)
Tasks 28/29: Ruling: the archive step runs right after the merge, and the user is told that the two ops channels are dead from the merge on — nothing reads the old bot's events then — none.
Reviewer ops-review replaced 02:54 (context), checkpoint in checkpoint-ops-review.md
Task 11: implemented 7dff2345 (434 bridge tests, rc 0). Review dispatched ops-review (standard, sonnet). Task 12 waits for it (same files)
Task 11: concern noted: tools/tests/test_ctl_discord_ops.zsh still expects `bridge start --ops` (stubbed) — Task 24 deletes it
Task 15: implemented 0577d25b (24 tests, rc 0). Bot id from the token's first part checked by the lead on two real tokens: equal to /users/@me
Task 15: Ruling: `add` on a spare in state bad replaces its token and sets it ok after the same checks; ok and claimed spares are still refused — else a reset token needs a folder deleted by hand — none. Follow-up commit asked, review after it
Task 7: dispatched ops-board (standard, sonnet), after the Task 15 follow-up
Task 17: dispatched ops-bridge (standard, sonnet) while Task 11 is in review; disjoint files (engine/lib/desk)
Task 11: complete (commit 7dff2345, review clean)
Task 11: minors passed to Task 12: commands.js:312 ignored third argument to crossDenied; the /tasks select refusal of another project has no test; "Pick a project." unpinned for resume, idea, new-spec; "No open decisions." unpinned
Lead handoff 02:58 (context). Helper: python3 -I WS/done.py <plan>.tasks.json <n>… marks tasks completed
Task 15: follow-up 386c78e4; review open (packages review-7dff2345..0577d25b.diff and review-0577d25b..386c78e4.diff)
Task 7: implemented 9eab6202; review open (review-386c78e4..9eab6202.diff)
Task 17: implemented ab48df0f; review open (review-9eab6202..ab48df0f.diff)
Lead resumed 03:12. Team respawned: ops-board, ops-bridge, ops-review (standard, sonnet), plan-small-fixes (opus, up-front planner)
Task 15: review dispatched ops-review (standard, sonnet) on review-7dff2345..0577d25b.diff + review-0577d25b..386c78e4.diff
Task 7: review dispatched ops-review (standard, sonnet) on review-386c78e4..9eab6202.diff
Task 17: review dispatched ops-review (standard, sonnet) on review-9eab6202..ab48df0f.diff
Task 9: dispatched ops-board (standard, sonnet), BASE ab48df0f
Task 12: dispatched ops-bridge (standard, sonnet), BASE ab48df0f
Task 15: complete (commits 0577d25b, 386c78e4, review clean)
Task 15: minors passed to Task 16: discord_spares.py `add` calls _project_of outside the lock (move it inside `with _locked()`); `_bot_id` None on 429/5xx lets the duplicate check pass silently
Task 7: complete (commit 9eab6202, review clean; its report names ab48df0f by mistake)
Task 7: for a docs task: desk off ends "answer at the terminal", but queue-mode/SKILL.md:31,48 and lessons/SKILL.md:41 merge only on the pinned line
Task 26: Ruling: queue-mode's pinned approval also accepts the user's own terminal answer, for the SHA the request showed — desk off points there and no rule covers it — one rule paragraph to revert
Task 17: complete (commit ab48df0f, review clean)
Task 12: implemented 4a63bb27 (79 tests, rc 0; bridge suite 434, 0 fail). Review dispatched ops-review (standard, sonnet) on review-ab48df0f..4a63bb27.diff
Task 12: complete (commit 4a63bb27, review clean; the implementer's four choices accepted)
Task 12: note for 21: nothing calls discord_views.write until Task 21; the branch must not go live without it
Task 9: implemented 831bad3f (136 tests, rc 0). Review dispatched ops-review (standard, sonnet) on review-4a63bb27..831bad3f.diff
Task 9: concern: two busy_*_without_confirm_refuses tests in test_restart_orchestrator fail on unchanged HEAD too; ops-board diagnoses against main (diag-restart-orchestrator.md)
Note for Task 27: the two busy_* failures in test_restart_orchestrator are this machine (live pane %7), main 202398b8 fails them too; with an empty TC_STATE all 16 pass (diag-restart-orchestrator.md)
Task 9: complete (commit 831bad3f, review clean)
Task 9: minors passed to Task 14 (on_token reads before checking the step; _new_project has no try)
Task 21: Ruling: board/discord_ops.py and its test join the task's files, so newproject.tick runs once per tick while an ops bot is still configured — the criterion cannot be met otherwise — none, Task 23 deletes the file
Task 14: dispatched ops-bridge (standard, sonnet), BASE 831bad3f
Task 14: implemented 7a0a4fe5 (verify rc 0; 723 board, 435 bridge tests, 0 fail). Review dispatched ops-review (standard, sonnet) on review-831bad3f..7a0a4fe5.diff
Task 14: Ruling: the user gets View Channel only, the eight go to the new bot — probe note's Decision — one overwrite to widen
Task 14: unproven until the first phone run (29+): the agent-board bot's own View Channel overwrite was not in the probe
Task 14: review: 1 Important (discord.js resends the create POST, a second channel is possible), 2 Minor. Fix round 1/5 sent to ops-bridge; Ruling: both minors and a card line "keeps its present permissions" go in the same round — same lines of code — small
Reviewer ops-review replaced 03:28 (context), checkpoint in checkpoint3-ops-review.md
Task 14: fix round 1 committed 9cbaf224 (verify rc 0, bridge 442 pass, board 727 OK). Re-review dispatched ops-review (standard, sonnet) on review-7a0a4fe5..9cbaf224.diff
Task 14: fix round 1/5 (3 addressed, 0 open; commits 7a0a4fe5..9cbaf224)
Task 14: complete (commits 7a0a4fe5, 9cbaf224, review clean)
Task 16: dispatched ops-board (standard, sonnet), BASE 9cbaf224
Task 16: implemented 1b8a3d8b (67 tests, rc 0; 1240 related, OK). Review dispatched ops-review (standard, sonnet) on review-9cbaf224..1b8a3d8b.diff, after its small fixes batch
Task 16: Ruling: the `Spare bots: N left` footer stays on the no-spare card — the spec puts the reminder on the setup card — one line to remove
Task 16: complete (commit 1b8a3d8b, review clean)
Task 16: minor (deferred): newproject.py:497-505 a crash between claim and running leaves the step pending without Retry; :554-555 a crash between mark_bad and _note leaves the dead spare off the card; :491 a token from before the setup skips the spare; discord_spares.py add holds the store's lock over a Discord call (lead ruling from Task 15)
Task 21: from the Task 16 review: the joined step passes only once the tick reads the agent-board folder
Task 20: rebased onto small-fixes 78e7a1bf without conflict; HEAD bea5c649 (was 1b8a3d8b; SHAs in the lines above are from before the rebase). Verify of Tasks 1 to 19 green: board 256+344+75, bridge 438, engine 77, archive 28, plugin ALL PASS
Task 20: complete (commit bea5c649, lead only)
Reviewer ops-review replaced 03:54 (context), checkpoint in checkpoint4-ops-review.md
Task 21: dispatched ops-board (standard, sonnet), BASE bea5c649
Task 24: dispatched ops-tools (standard, sonnet), BASE bea5c649
Task 24: implemented 7bfec202 (286 ok, rc 0). Review dispatched ops-review (standard, sonnet) on its one-commit package
Task 21: implemented 4784e4c1 (49 tests, rc 0; 925 related OK). Review dispatched ops-review (standard, sonnet) on review-7bfec202..4784e4c1.diff
Implementer ops-board replaced 04:05 (context), checkpoint in checkpoint3-ops-board.md
Task 24: complete (commit 7bfec202, review clean)
Task 25: dispatched ops-tools (standard, sonnet), BASE 4784e4c1
Task 25: Ruling: TC_DISCORD_API is matched as a whole, not by prefix — `127.0.0.1:x@host` would send a token to another host — none
Task 22: Ruling: the session-less step keeps the scout retry — it neither repeats the refusal nor drops the approval (approved.jsonl, read by the lead at its next round); one test with two retries — one extra refusal line at most
Task 21: complete (commit 4784e4c1, review clean)
Task 21: minor (deferred): discord_commands.py:250-266 two overlapping ticks can both answer the same expired sign-in ("timed out" twice); popping the record first would instead lose the close after a crash
Task 22: dispatched ops-board (standard, sonnet), BASE 4784e4c1
Task 22: implemented 9e8ce1cb. Review dispatched ops-review (standard, sonnet) on its one-commit package
Task 22: complete (commit 9e8ce1cb, review clean)
Task 22: minor (deferred): `/ideas` with no lead leaves no audit row and posts a second "lead didn't answer" (discord_commands.py:294-297, discord_controls.py:188); `/lead restart` with the session closed replies with the launcher's raw error (it starts nothing)
Task 25: implemented 8e21f3e6; review open (review-9e8ce1cb..8e21f3e6.diff). Lead handoff 04:17 (context); PR 55 open for the small fixes
Task 25: review dispatched ops-review (standard, sonnet) on review-9e8ce1cb..8e21f3e6.diff
Task 23: dispatched ops-board (standard, sonnet), BASE 8e21f3e6
Task 25: complete (commit 8e21f3e6, review clean)
Task 25: minor (deferred): test_ctl_discord_spare.zsh truncates $S/argv before the refusals, so the final argv scan misses the piped adds; pre-existing: newproject.py `_http` follows redirects with the Authorization header (a no-redirect opener closes it)
Task 23: implemented c8603f58. Board suite serial: 2737 tests, 1 failure (test_append_refuses_stage1_kinds, the ResourceWarning flake recorded for base 60065d2e in the shared context; the module passes alone)
Ruling: accept Task 23's red verify for review — the one failure is a recorded base failure in untouched files; the board suite runs again per file (all.zsh --suite board) on the rebased head — cost if wrong: a fix round after review
Task 23: review dispatched ops-review (standard, sonnet) on review-8e21f3e6..c8603f58.diff
Rebased onto origin/main fd6b3af8 (PR 55 merged), no overlapping files: HEAD 9c71d3ce (Task 23), 1638f1a7 (Task 25). Earlier shas in this ledger are the pre-rebase ones
Board suite on the rebased head 9c71d3ce, per file (all.zsh --suite board -j 6): ALL PASS 105 jobs, 2737 tests, 0 FAIL lines; rc=4 is the time budget only (12m38s over 5 min)
Task 23: complete (commit 9c71d3ce, was c8603f58; review clean)
Task 23: minor (deferred): discord_feed `card`/`approval` ops with the bridge's handling and `KeysAndApprovalTest` go together in a follow-up; to Task 26: ticker.ops_line (board/ticker.py:104,133,166) and the "ops consumer" comment (test_discord_wiring.py:400)
Task 26: dispatched ops-tools (standard, sonnet), BASE 9c71d3ce
Task 26: implemented ef223194; review dispatched ops-review (standard, sonnet) on review-9c71d3ce..ef223194.diff
Task 26: reviewed, needs fixes (2 Important). Fix round 1 sent to ops-tools, FIX_BASE ef223194
Ruling: `tmux-ctl discord merge-request` prints the full SHA (`… @ <sha>`) and the terminal-answer rule compares that; no printed SHA in the lead's context (after a handoff) means a fresh request — my earlier wording gave the lead no SHA to compare — cost if wrong: one more request to answer
Ruling: Minors 3 to 5 go in the same round, since they are in the sentences being rewritten — cost if wrong: none
Task 26: minor (deferred): test_no_ops_mode.zsh does not search install.sh or .claude/settings.json, and a grep error with no hits prints ALL PASS
Task 26: fix round 1/5 (5 addressed, 0 open; commits ef223194..d13978a8)
Task 26: complete (commits 9c71d3ce..d13978a8, review clean)
Task 26: minor (deferred): the rule's tagged-line list (queue-mode, lessons) does not name [Discord]; add "any [Discord] line other than the pinned one"
Task 27: dispatched ops-tools (standard, sonnet), BASE d13978a8
ops-review shut down at 251K context, checkpoint6-ops-review.md; a fresh one starts for the Task 27 review
Task 27: implemented 45a6fcd4 (report only; all covering files green; fast tier rc=0 with 4 SLOW lines, which CI's TC_FAST_STRICT=1 would fail)
Ruling: Task 27's review is part of the final whole-branch review — its only file is the evidence report that review reads anyway — cost if wrong: a report line corrected late
Ruling: the four SLOW fast-tier files go into the final review's one fix wave, before the PR — one fixer instead of two — none
ops-tools shut down at 250K context, checkpoint2-ops-tools.md
Final review: dispatched final-review (session level) on review-fd6b3af8..45a6fcd4.diff, brief final-review-brief.md
Final review: done (WS/final-review.md): ready with fixes, 0 Critical, 3 Important, 7 Minor. Task 27: complete (commit 45a6fcd4, reviewed there: spec met, quality approved)
Ruling: I3 (the ops bot's slash commands outlive it) is a step of gate 29, before `archive`, after the user's yes — it needs the ops token and a live Discord call — cost if wrong: dead commands listed until the app is deleted
Ruling: M4 to M7 and the triage's follow-up lines go to the ideas inbox as one entry after the merge — none blocks the PR — none
Fix wave: dispatched ops-fix (standard, sonnet), FIX_BASE 45a6fcd4, brief fix-wave-brief.md
Workspace: keep it until the gates 28 to 34 are done (final-review.md holds their order)
Fix wave: items 1-7 implemented 2065eec4..6fc8f573, strict fast tier 3/3 without SLOW
Ruling: the double-start race in newproject (a step started twice between "done" saved and `_advance`) is fixed in the same wave as item 8 — item 1 makes it reachable and a second start of the channel step makes a second channel — cost if wrong: one more commit to review
Fix wave: item 8 done 4631925e. Re-review dispatched ops-review (standard, sonnet) on review-45a6fcd4..4631925e.diff
Fix wave: complete (commits 45a6fcd4..4631925e, re-review clean: 8 of 8 addressed, fix-wave-review.md)
Fix wave: minor (deferred): a lost compare-and-set in the bot step can leave a second spare claimed (follow-up, with M6)
