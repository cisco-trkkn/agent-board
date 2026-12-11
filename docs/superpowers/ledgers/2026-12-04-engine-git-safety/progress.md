# Progress

Task 1: dispatched engine-git-safety·implement1 (standard, sonnet)
Task 1: dispatched engine-git-safety·implement1 (standard, sonnet)
Task 1: green check ok (verify rc 0) — d7442fd44dc6
Task 1: dispatched engine-git-safety·review1 (standard, sonnet)
Task 1: review ❌ 1 finding(s): Restart path: ownOperation compares only staged path names, so after an engine kill mid-merge a user's resolution of a file inside the merge (unstaged or git-added) still counts as the engine's own, and doMerge's git merge --abort discards it. Follows the spec Decision and plan, but conflicts with the spec Intent and goal 1; fix by also checking content on the restart path and parking otherwise, or accept as residual risk.
Task 1: minor (deferred): A refused or conflicted merge parks as `merge failed: ...` with no recommendation, while spec goal 1 says a state left alone parks with SITE_RECS.live_checkout.
Task 1: fix round 1
Task 1: dispatched engine-git-safety·implement1-r1 (standard, sonnet)
Task 1: green check ok (verify rc 0) — e688e772f42b
Task 1: dispatched engine-git-safety·review1 (standard, sonnet)
Task 1: dispatched engine-git-safety·review1-r2 (standard, sonnet)
Task 1: dispatched engine-git-safety·review1 (standard, sonnet)
Task 1: dispatched engine-git-safety·review1 (standard, sonnet)
Task 1: dispatched engine-git-safety·review1-r1 (standard, sonnet)
Task 1: dispatched engine-git-safety·review1-r1-r3 (standard, sonnet)
Task 1: dispatched engine-git-safety·review1-r1-r3-r5 (standard, sonnet)
Task 1: review ❌ 1 finding(s): Restart path: untouchedMerge/workTreeHolds cannot see a gitignored file the user wrote where the half-done merge deleted a tracked file, so doMerge's git merge --abort overwrites it (probe: ignored g held 'mine', abort exit 0, g then held 'y'). The workTreeHolds comment claims git refuses, which holds only for non-ignored files, the only case tested. Check that no file exists at the deleted paths and park instead of aborting; add a test with an ignored file.
Task 1: minor (deferred): The catch in doMerge parks 'merge failed: ...' (including 'merge refused, left as found') without SITE_RECS.live_checkout, though spec goal 1 asks for that park.
Task 1: fix round 2
Task 1: dispatched engine-git-safety·fix1 (standard, sonnet)
Task 1: dispatched engine-git-safety·fix1 (standard, sonnet)
Task 1: green check ok (verify rc 0) — d1706d0136f7
Task 1: dispatched engine-git-safety·review1 (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits 23aac6e01c2a..d1706d0136f7, review clean)
Task 1: minor (deferred): After a restart doMerge recomputes sha from spec.branch instead of reusing the sha recorded in the intent row; if the branch moved, the merge is redone on the new commit. Harmless, but not strictly 'the SHA it recorded'. Also: the verify command did not finish within this review, so the green result is unconfirmed by the reviewer.
Task 2: dispatched engine-git-safety·implement2 (standard, sonnet)
Task 2: green check ok (verify rc 0) — da4827f7ad84
Task 2: dispatched engine-git-safety·review2 (standard, sonnet)
Task 2: review ✅ clean
Task 2: complete (commits d1706d0136f7..da4827f7ad84, review clean)
Task 3: dispatched engine-git-safety·implement3 (standard, sonnet)
Task 3: green check ok (verify rc 0) — b1dcdd77d730
Task 3: dispatched engine-git-safety·review3 (standard, sonnet)
Task 3: review ✅ clean
Task 3: complete (commits da4827f7ad84..b1dcdd77d730, review clean)
Task 3: minor (deferred): The timeout test expects the ledger path staged as well as feature.txt, unlike the plan's acceptance text, because the fixture PR carries the commitLedger commit. The behaviour is correct and the test comment explains it. The plan text should be updated to match.
Task 4: dispatched engine-git-safety·implement4 (frontier, fable)
Task 4: dispatched engine-git-safety·implement4-r8 (frontier, fable)
Task 4: green check ok (verify rc 0) — 9721688ba52d
Task 4: dispatched engine-git-safety·review4 (standard, sonnet)
Task 4: review ✅ clean
Task 4: complete (commits b1dcdd77d730..9721688ba52d, review clean)
Task 4: minor (deferred): A second desk skip of a spec already parked on core:revert asks the revert again without an approve; untested. Pin it with a test or a comment.
Task 4: minor (deferred): If neither r.merge nor the integrated event's merge exists, the fail outcome reads 'the revert of - was refused' (short() returns '-'). Unlikely in practice.
Task 5: dispatched engine-git-safety·implement5 (frontier, fable)
Task 5: green check ok (verify rc 0) — 699a478677a1
Task 5: dispatched engine-git-safety·review5 (standard, sonnet)
Task 5: review ✅ clean
Task 5: complete (commits 9721688ba52d..699a478677a1, review clean)
Task 5: minor (deferred): A second engine drop of a spec parked on core:revert re-asks the revert and ends the spec with the newer outcome (the plan's red-post-merge rule, pinned by a test); the lead may prefer a refusal.
Task 5: minor (deferred): A failed ledger commit of a dropped spec is only a failed step and does not block the drop; the spec text does not name this decision.
Task 6: dispatched engine-git-safety·implement6 (standard, sonnet)
Task 6: green check ok (verify rc 0) — 37cdae83a6af
Task 6: dispatched engine-git-safety·review6 (standard, sonnet)
Task 6: review ✅ clean
Task 6: complete (commits 699a478677a1..37cdae83a6af, review clean)
Task 6: minor (deferred): repo.check refuses a non-git directory even when no repo is stored (empty stored path in the message); only start can reach it, enqueue is stopped earlier by foreignSpec. Also the repo is recorded before the 'already in the database' check.
Task 7: dispatched engine-git-safety·implement7 (standard, sonnet)
Task 7: green check ok (verify rc 0) — 71446d5691e0
Task 7: dispatched engine-git-safety·review7 (standard, sonnet)
Task 7: review ✅ clean
Task 7: complete (commits 37cdae83a6af..71446d5691e0, review clean)
Task 8: dispatched engine-git-safety·implement8 (mechanical, haiku)
Task 8: dispatched engine-git-safety·implement8-r4 (mechanical, haiku)
Task -: dispatched engine-git-safety·architect (frontier, fable)
Ruling: Task 8 goes on without the claude/orchestrator.md edit, because main (d2bcc7f1) moved the lead-line list to claude/plugin/skills/engine-queue/SKILL.md and the edit would conflict at the merge; the lead adds the [Engine] drop: and [Desk] skip: bullets there after the merge, and the one red assertion (engine_integrate.test.js:810, a test the plan missed) goes to the fix bounce. — Until the follow-up lands, the lead's rules do not name the drop and skip lines, so a lead acts only on the instruction text those lines carry; if the user wanted the orchestrator.md edit on this branch, it takes one more approved edit plus a merge-conflict resolution.
Task 8: minor (deferred): parked (blocked): implement blocked: claude/orchestrator.md edits held for approval (eight-lines count, [Engine] drop: and [Desk] skip: bullets); not applied; engine/test/engine_integrate.test.js verify run not confirmed; the earlier runs were stopped without a summary; nothing committed yet; feed.js, integrate.js, their tests are uncommitted in the worktree
Task 8: green check ok (verify rc 0) — 71446d5691e0
Task 8: dispatched engine-git-safety·review8 (standard, sonnet)
Task 8: review ❌ 2 finding(s): claude/orchestrator.md not changed: still 'six lines', no '[Engine] drop:' or '[Desk] skip:' bullets with the lead's action; acceptance criterion 2 unmet.
Task 8: minor (deferred): Verify command result (# fail 0, rc=0) not confirmed by the implementer or this review; the run exceeded the 120 s Bash limit.
Task 8: fix round 1
Task 8: dispatched engine-git-safety·implement8-r4-r5 (mechanical, haiku)
Task 8: dispatched engine-git-safety·implement8-r4-r5-r1 (mechanical, haiku)
Task 8: dispatched engine-git-safety·implement8-r4-r5-r1-r3 (mechanical, haiku)
Task 8: green check ok (verify rc 0) — 16f240ff7df6
Task 8: dispatched engine-git-safety·review8 (standard, sonnet)
Task 8: review ✅ clean
Task 8: complete (commits 71446d5691e0..16f240ff7df6, review clean)
Task 8: minor (deferred): main moved the [Engine] line list from claude/orchestrator.md to claude/plugin/skills/engine-queue/SKILL.md, and a trial merge conflicts in orchestrator.md. At merge time, add the [Engine] drop: and [Desk] skip: bullets and the 'eight lines' count to the skill file.
Task 9: dispatched engine-git-safety·implement9 (standard, sonnet)
Task 9: green check ok (verify rc 0) — b3a945866de5
Task 9: dispatched engine-git-safety·review9 (standard, sonnet)
Task 9: review ✅ clean
Task 9: complete (commits 16f240ff7df6..b3a945866de5, review clean)
Task 9: minor (deferred): engine status can still show an older 'drop refused: <why>' after a later drop was accepted and is waiting on its revert (engine/lib/engine/cli.js:247-251); follows the AC literally, could also check for a newer drop_accepted event.
Task 9: minor (deferred): A free-text on-demand lead (lead_asks.spec NULL) suppresses the drop/skip stop line (engine/lib/desk/actions.js:24); matches the plan's code but no test pins this case.
Task 10: dispatched engine-git-safety·implement10 (standard, sonnet)
Task 10: dispatched engine-git-safety·implement10-r7 (standard, sonnet)
Task 10: green check ok (verify rc 0) — 6a444cd2c410
Task 10: dispatched engine-git-safety·review10 (standard, sonnet)
Task 10: review ✅ clean
Task 10: complete (commits b3a945866de5..6a444cd2c410, review clean)
Task -: dispatched engine-git-safety·final_review (frontier, fable)
Final review: 1 critical/important finding(s)
Task 8: minor (deferred): The branch conflicts with main in three files, not one: claude/orchestrator.md (main moved the [Engine] line list to claude/plugin/skills/engine-queue/SKILL.md: add the [Engine] drop: and [Desk] skip: bullets and the eight-lines count there), engine/lib/engine/cli.js (cmdEnqueue: keep main's integrationRefusal and pushConsent with this branch's specOf, stored and repoStore.check) and engine/test/engine_cli.test.js. integrate.js, core.js and policy.js merge without conflict but the merged code has never run: rerun the whole engine suite on the merge result.
Task 6: minor (deferred): engine repo (engine/lib/engine/cli.js:543) checks only the specs table: an enqueue row no engine has drained does not block the reset, and the next start drains it under the new repo. The spec says the reset is allowed only when no spec is queued or running; the branch's own test resets with one such row pending. Refuse while enqueue rows are new, or drop them at the reset.
Task 1: minor (deferred): Still open from notes 1617 and 2738, with a likelier trigger: a staged change under docs/superpowers/metrics/ or .claude/ passes the dirty check, git refuses the merge, and doMerge's catch (integrate.js:386) parks `merge failed: merge refused, left as found: staged: …` with the default recommendation deny, which ends the spec when followed. Spec goal 1 asks for SITE_RECS.live_checkout on a state left alone. One line to fix with the critical finding.
Final review: fix wave
Task -: dispatched engine-git-safety·fix_wave (standard, sonnet)
Task -: dispatched engine-git-safety·re_review (frontier, fable)
