# Progress

Task 1: dispatched s4-c-fewer-hooks·implement1 (mechanical, haiku)
Task 1: green check ok (verify rc 0) — d015183e6af9
Task 2: dispatched s4-c-fewer-hooks·implement2 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — 8050388fda4f
Task 3: dispatched s4-c-fewer-hooks·implement3 (mechanical, haiku)
Task 3: dispatched s4-c-fewer-hooks·implement3-r11 (mechanical, haiku)
Task 3: green check ok (verify rc 0) — ee4783eedc66
Task 4: dispatched s4-c-fewer-hooks·implement4 (mechanical, haiku)
Task 4: green check ok (verify rc 0) — 6d696a16ade6
Task 5: dispatched s4-c-fewer-hooks·implement5 (mechanical, haiku)
Task 5: green check ok (verify rc 0) — e1bf5f31cb1c
Task -: dispatched s4-c-fewer-hooks·review (standard, sonnet)
Task 1: review ❌ 1 finding(s): hook-router.py: an invalid matcher regex in one hook-routes.tsv row raises re.error in main(), the fail-open handler exits 0, and every row of that event (including PreToolUse guards) is silently skipped with no log; catch it per row, log, skip, and add a test.
Task 2: review ❌ 1 finding(s): test_plugin.zsh registered(): direct entries are filtered by matcher/timeout/async before counting, so a routed hook also registered directly with a different timeout or matcher still passes (reproduced for kill-guard.sh); count all registrations for the script, require exactly one, then check its attributes.
Task 3: review ✅ clean
Task 3: complete (commits 8050388fda4f..e1bf5f31cb1c, review clean)
Task 4: review ✅ clean
Task 4: complete (commits ee4783eedc66..e1bf5f31cb1c, review clean)
Task 5: review ✅ clean
Task 5: complete (commits 6d696a16ade6..e1bf5f31cb1c, review clean)
Task 1: fix round 1
Task 1: dispatched s4-c-fewer-hooks·implement1-r12 (mechanical, haiku)
Task 1: green check ok (verify rc 0) — ba8ab14a0b00
Task 1: dispatched s4-c-fewer-hooks·review1 (mechanical, haiku)
Task 1: review ✅ clean
Task 1: complete (commits 77021046a6b3..ba8ab14a0b00, review clean)
Task 1: minor (deferred): The acceptance criterion says test-hook-router.sh prints 'hook-router: 46 passed, 0 failed'. It now prints 49. The 3 extra checks come from fix commit ba8ab14a (bad matcher regex). The fix is sound; update the criterion's count to 49.
Task 1: minor (deferred): The six mutations named in the test comments were not re-run in this review, so each mutation's failure is taken from the comments, not observed.
Task 2: fix round 1
Task 2: dispatched s4-c-fewer-hooks·implement2-r13 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — 7c171b65d66b
Task 2: dispatched s4-c-fewer-hooks·review2 (standard, sonnet)
Task 2: review ❌ 1 finding(s): test_plugin.zsh registered() ignores the matcher and timeout of the hook-router.py entry in hooks.json: setting the PreToolUse/PostToolUse router matcher to Bash, or every router timeout to 1, still ends ALL PASS (both reproduced on a scratch copy), although engine-hold and other rows would then not run or be cut short. Require the router entry's matcher to be * or absent and its timeout to cover the largest row timeout.
Task 2: minor (deferred): test_hook_gate.zsh's new command check passes on an empty hooks object (all() over nothing), where the old check required at least four --scoped commands; test_plugin.zsh still covers this.
Task 2: fix round 2
Task 2: dispatched s4-c-fewer-hooks·implement2-r14 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — e9bc113ab104
Task 2: dispatched s4-c-fewer-hooks·review2 (mechanical, haiku)
Task 2: review ✅ clean
Task 2: complete (commits d015183e6af9..e9bc113ab104, review clean)
Task 6: dispatched s4-c-fewer-hooks·implement6 (mechanical, haiku)
Task 6: green check ok (verify rc 0) — 3245ce45b2ba
Task 7: dispatched s4-c-fewer-hooks·implement7 (mechanical, haiku)
Task 7: green check ok (verify rc 0) — 2f12a184eed8
Task 8: dispatched s4-c-fewer-hooks·implement8 (mechanical, haiku)
Task 8: green check ok (verify rc 0) — 3eb27f544c30
Task 9: dispatched s4-c-fewer-hooks·implement9 (mechanical, haiku)
Task 9: green check ok (verify rc 0) — bae6c2845f49
Task 10: dispatched s4-c-fewer-hooks·implement10 (mechanical, haiku)
Task 10: green check ok (verify rc 0) — d2e24c2db1d4
Task -: dispatched s4-c-fewer-hooks·review (standard, sonnet)
Task -: dispatched s4-c-fewer-hooks·review (standard, sonnet)
Task 6: review ✅ clean
Task 6: complete (commits e9bc113ab104..d2e24c2db1d4, review clean)
Task 7: review ✅ clean
Task 7: complete (commits 3245ce45b2ba..d2e24c2db1d4, review clean)
Task 8: review ✅ clean
Task 8: complete (commits 2f12a184eed8..d2e24c2db1d4, review clean)
Task 9: review ✅ clean
Task 9: complete (commits 3eb27f544c30..d2e24c2db1d4, review clean)
Task 10: review ❌ 2 finding(s): teammate-stop.sh matches only 'Command running in background with ID:'; commands moved to the background on timeout or by a message ('... moved to the background', 298 real ids in project transcripts vs 546 matched) are missed, so a teammate waiting on a long suite still blocks the lead. Use toolUseResult.backgroundTaskId.
Task 10: minor (deferred): Marker text quoted anywhere in the transcript, or 'still running after' in any last tool result (for example a read of bin/tmux-ctl), is read as a wait.
Task 10: minor (deferred): test-teammate-wait.sh fixtures are hand-written with one marker form, so neither gap above is covered.
Task 9: minor (deferred): docs/CUSTOMIZATION.md:46 still describes superpowers-hook.sh as running the optional hooks; Task 13 does not touch that file.
Task 10: fix round 1
Task 10: dispatched s4-c-fewer-hooks·fix10 (mechanical, haiku)
Task 10: green check ok (verify rc 0) — 27d0aa98bd2d
Task 10: dispatched s4-c-fewer-hooks·review10 (mechanical, haiku)
Task 10: review ✅ clean
Task 10: complete (commits bae6c2845f49..27d0aa98bd2d, review clean)
Task 10: minor (deferred): Test prints 'teammate-wait: 14 passed, 0 failed' but the AC and Verify line require 12 passed. Behaviour is correct and the extra cases are valid; update the expected count in the plan/AC.
Task 11: dispatched s4-c-fewer-hooks·implement11 (mechanical, haiku)
Task 11: green check ok (verify rc 0) — 05db4aea84f0
Task 12: dispatched s4-c-fewer-hooks·implement12 (mechanical, haiku)
Task 12: green check ok (verify rc 0) — 4c06118565d6
Task 13: dispatched s4-c-fewer-hooks·implement13 (mechanical, haiku)
Task 13: dispatched s4-c-fewer-hooks·implement13-r1 (mechanical, haiku)
Task 13: dispatched s4-c-fewer-hooks·implement13-r1-r2 (mechanical, haiku)
Task 13: green check ok (verify rc 0) — 152fe1ed428e
Task 14: dispatched s4-c-fewer-hooks·implement14 (mechanical, haiku)
Task 14: green check ok (verify rc 0) — 44491dd3657d
Task 15: dispatched s4-c-fewer-hooks·implement15 (mechanical, haiku)
Task 15: dispatched s4-c-fewer-hooks·implement15-r3 (mechanical, haiku)
Task 15: green check ok (verify rc 0) — 85141c3ebe17
Task -: dispatched s4-c-fewer-hooks·review (standard, sonnet)
Task 11: review ✅ clean
Task 11: complete (commits 27d0aa98bd2d..85141c3ebe17, review clean)
Task 12: review ✅ clean
Task 12: complete (commits 05db4aea84f0..85141c3ebe17, review clean)
Task 13: review ✅ clean
Task 13: complete (commits 4c06118565d6..85141c3ebe17, review clean)
Task 14: review ✅ clean
Task 14: complete (commits 152fe1ed428e..85141c3ebe17, review clean)
Task 15: review ✅ clean
Task 15: complete (commits 44491dd3657d..85141c3ebe17, review clean)
Task 13: minor (deferred): docs/ARCHITECTURE.md:166 calls superpowers-hook.sh an optional wrapper, but it is now a no-op stub; docs/CUSTOMIZATION.md:46 also still says it runs the optional hooks.
Task 13: minor (deferred): docs/ARCHITECTURE.md:166 '20 scripts in 19 rows' means the doc table; hook-routes.tsv has 24 rows, so it reads as wrong.
Task 11: minor (deferred): revise-claude-md-nudge.py is_lead(): with an empty CLAUDE_PID it raises an uncaught UnicodeDecodeError on ps error output; a dead PID gives empty args and returns True (by reading the code). The ps path has no test.
Task 12: minor (deferred): The 3500-byte cut keeps file order, so on the current context file no Decisions and only about 7 of 20 Gotchas reach startup; the spec suggested, as an example, newest-first headings.
Task -: dispatched s4-c-fewer-hooks·final_review (frontier, fable)
Task -: dispatched s4-c-fewer-hooks·final_review (frontier, fable)
Final review: 2 critical/important finding(s)
Task 16: minor (deferred): No job ran the router under a real Claude session; the router fails open, so a router Claude Code cannot run would switch off every hook including engine-hold without a message, and main is live at merge. The lead can run Task 16's two probes against this worktree (its bin/claude-orchestrator loads the worktree's plugin) before merging.
Task 5: minor (deferred): Each tool call now starts three routers on top of the scripts they run (the async PostToolUse router starts even when no async row matches), not fewer processes as the spec's Approach A text expects. Measured at load about 4.5, 20 runs each: a trivial bash hook run directly took a median of 12 ms, the router running that one hook 78 ms.
Task 1: minor (deferred): ~/.local/state/agent-board/hook-router.log has no size limit: log() only appends, each crash, timeout or dropped output adds up to 300 characters, and a malformed table row is logged on every router call of every event.
Final review: fix wave
Task -: dispatched s4-c-fewer-hooks·fix_wave (standard, sonnet)
Task -: dispatched s4-c-fewer-hooks·re_review (frontier, fable)
Task 12: minor (deferred): board/context.py:301 and board/dream.py:352 spell '3500 bytes' as a literal in the over-cap notice instead of using CAP, and the tests pin the literal.
Task 12: minor (deferred): tools/tests/test_context_inject.zsh:41 comment still says 'the 8192-byte boundary'; the test itself uses CAP=3500.
Task -: dispatched s4-c-fewer-hooks·architect (frontier, fable)
Ruling: Re-run the fix wave on the frontier tier to rewrite the three stale size statements in claude/dream.md (step 5 aim and entry count, step 6 bound overshoot) for the 3500-byte cap; the two minors stay deferred. — One frontier fix_wave job and one frontier re_review (2 of the 24 attempts left); if the re-run still leaves the finding, the case escalates again with the retry used up and the spec parks for the user.
Final review: fix wave
Task -: dispatched s4-c-fewer-hooks·fix_wave (frontier, fable)
Task -: dispatched s4-c-fewer-hooks·re_review (frontier, fable)
