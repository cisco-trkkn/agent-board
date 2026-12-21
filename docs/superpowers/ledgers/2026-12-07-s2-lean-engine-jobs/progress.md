# Progress

Task 1: dispatched s2-lean-engine-jobs·implement1 (standard, sonnet)
Task 1: green check ok (verify rc 0) — a1a97cafee59
Task 1: dispatched s2-lean-engine-jobs·review1 (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits b083fbd4b6cf..a1a97cafee59, review clean)
Task 2: dispatched s2-lean-engine-jobs·implement2 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — 1f60e2dfab09
Task 2: dispatched s2-lean-engine-jobs·review2 (standard, sonnet)
Task 2: review ✅ clean
Task 2: complete (commits a1a97cafee59..1f60e2dfab09, review clean)
Task 3: dispatched s2-lean-engine-jobs·implement3 (standard, sonnet)
Task 3: green check ok (verify rc 0) — 134bdd00beab
Task 3: dispatched s2-lean-engine-jobs·review3 (standard, sonnet)
Task 3: review ✅ clean
Task 3: complete (commits 1f60e2dfab09..134bdd00beab, review clean)
Task 4: dispatched s2-lean-engine-jobs·implement4 (mechanical, haiku)
Task 4: green check ok (verify rc 0) — 71bf5bed346d
Task 4: dispatched s2-lean-engine-jobs·review4 (standard, sonnet)
Task 4: review ✅ clean
Task 4: complete (commits 134bdd00beab..71bf5bed346d, review clean)
Task 4: minor (deferred): patchPaths adds cwd: os.tmpdir() to the plan's Step 1 code. The plan's code fails its own test from engine/ because git apply drops paths outside the cwd subdirectory, so the plan text should take the same fix. The 'exactly the code of Step 1' criterion is not literally met.
Task 4: minor (deferred): os.tmpdir() is assumed to be outside any git repo; a TMPDIR inside a repo would bring the silent path-dropping back.
Task 5: dispatched s2-lean-engine-jobs·implement5 (standard, sonnet)
Task 5: green check ok (verify rc 0) — 135658db26f0
Task 5: dispatched s2-lean-engine-jobs·review5 (standard, sonnet)
Task 5: review ✅ clean
Task 5: complete (commits 71bf5bed346d..135658db26f0, review clean)
Task 6: dispatched s2-lean-engine-jobs·implement6 (standard, sonnet)
Task 6: green check ok (verify rc 0) — 91e916148899
Task 6: dispatched s2-lean-engine-jobs·review6 (standard, sonnet)
Task 6: review ✅ clean
Task 6: complete (commits 135658db26f0..91e916148899, review clean)
Task 7: dispatched s2-lean-engine-jobs·implement7 (standard, sonnet)
Task 7: green check ok (verify rc 0) — f33fea57bb1c
Task 7: dispatched s2-lean-engine-jobs·review7 (standard, sonnet)
Task 7: review ✅ clean
Task 7: complete (commits 91e916148899..f33fea57bb1c, review clean)
Task 7: minor (deferred): The replay test calls the harness twice instead of feeding one recorded event log to decide twice, so it is a weak determinism check.
Task 8: dispatched s2-lean-engine-jobs·implement8 (frontier, fable)
Task 8: green check ok (verify rc 0) — a0b2628956ec
Task 8: dispatched s2-lean-engine-jobs·review8 (standard, sonnet)
Task 8: review ✅ clean
Task 8: complete (commits f33fea57bb1c..a0b2628956ec, review clean)
Task 8: minor (deferred): queue.yields (engine/lib/engine/queue.js:159) still treats a spec as 'only planned or set up' until an implement job has started, so a spec whose tasks so far were all self-applied gives its turn to an answered park. This loses nothing, but the rule's wording no longer matches. It is outside this task's files, so follow it up in a later task.
Task 9: dispatched s2-lean-engine-jobs·implement9 (standard, sonnet)
Task 9: green check ok (verify rc 0) — 56d036e5aa94
Task 9: dispatched s2-lean-engine-jobs·review9 (standard, sonnet)
Task 9: review ✅ clean
Task 9: complete (commits a0b2628956ec..56d036e5aa94, review clean)
Task 10: dispatched s2-lean-engine-jobs·implement10 (standard, sonnet)
Task 10: green check ok (verify rc 0) — 7d3f1d4f8b2d
Task 10: dispatched s2-lean-engine-jobs·review10 (standard, sonnet)
Task 10: review ✅ clean
Task 10: complete (commits 56d036e5aa94..7d3f1d4f8b2d, review clean)
Task 11: dispatched s2-lean-engine-jobs·implement11 (standard, sonnet)
Task 11: green check ok (verify rc 0) — 66735530160a
Task 11: dispatched s2-lean-engine-jobs·review11 (standard, sonnet)
Task 11: review ✅ clean
Task 11: complete (commits 7d3f1d4f8b2d..66735530160a, review clean)
Task 11: minor (deferred): The restart in 'a skipped review's events' is not shown to fall between review_skipped and task_complete, so the 'pump applies only the missing one' case is unpinned.
Task 12: dispatched s2-lean-engine-jobs·implement12 (standard, sonnet)
Task 12: green check ok (verify rc 0) — 8dc7132b5404
Task 12: dispatched s2-lean-engine-jobs·review12 (standard, sonnet)
Task 12: review ✅ clean
Task 12: complete (commits 66735530160a..8dc7132b5404, review clean)
Task 13: dispatched s2-lean-engine-jobs·implement13 (standard, sonnet)
Task 13: green check ok (verify rc 0) — ba39d5f7c488
Task 13: dispatched s2-lean-engine-jobs·review13 (standard, sonnet)
Task 13: review ✅ clean
Task 13: complete (commits 8dc7132b5404..ba39d5f7c488, review clean)
Task 14: dispatched s2-lean-engine-jobs·implement14 (standard, sonnet)
Task 14: green check ok (verify rc 0) — fdd58e01a7d4
Task 14: dispatched s2-lean-engine-jobs·review14 (standard, sonnet)
Task 14: review ✅ clean
Task 14: complete (commits ba39d5f7c488..fdd58e01a7d4, review clean)
Task 15: dispatched s2-lean-engine-jobs·implement15 (standard, sonnet)
Task 15: green check ok (verify rc 0) — dae5a227ac8d
Task 15: dispatched s2-lean-engine-jobs·review15 (standard, sonnet)
Task 15: review ❌ 1 finding(s): Two warning texts differ from the spec's 'exactly' formats (Global Constraints, Validate warnings). plan_warnings.js prints 'patch path outside the task's files: <path>' where the spec says 'Patch names a file outside the task's files: <path>', and 'review: skip beside non-test, non-doc files: ...' where the spec says 'review: skip on a task with non-test, non-doc files: ...'. Change both strings and the matching test assertions.
Task 15: fix round 1
Task 15: dispatched s2-lean-engine-jobs·implement15-r3 (standard, sonnet)
Task 15: green check ok (verify rc 0) — 0278d652d903
Task 15: dispatched s2-lean-engine-jobs·review15 (standard, sonnet)
Task 15: review ✅ clean
Task 15: complete (commits fdd58e01a7d4..0278d652d903, review clean)
Task 16: dispatched s2-lean-engine-jobs·implement16 (mechanical, haiku)
Task 16: green check ok (verify rc 0) — ac7e720735b6
Task 16: dispatched s2-lean-engine-jobs·review16 (standard, sonnet)
Task 16: review ✅ clean
Task 16: complete (commits 0278d652d903..ac7e720735b6, review clean)
Task 17: dispatched s2-lean-engine-jobs·implement17 (standard, sonnet)
Task 17: green check ok (verify rc 0) — fdf320403f95
Task 17: dispatched s2-lean-engine-jobs·review17 (standard, sonnet)
Task 17: review ✅ clean
Task 17: complete (commits ac7e720735b6..fdf320403f95, review clean)
Task -: dispatched s2-lean-engine-jobs·final_review (frontier, fable)
Final review: 4 critical/important finding(s)
Task 3: minor (deferred): Global Constraints ask that each new test file that starts an engine ends with the leak check of engine_holds_core.test.js. Only engine_self_apply.test.js has it; engine_briefs, engine_plan_fields, engine_self_apply_brief, engine_review_skip, engine_s2_e2e and desk_budget_card do not (all six use tmpEnv, and no leak was seen).
Task 1: minor (deferred): docs/superpowers/notes/2026-12-07-s2-budget-defaults.md keeps the tokens default on a lower bound: 2026-12-15-engine-desk-controls spent '>=3,556,087' tokens, 5% under the 3,750,000 raise threshold, so its real spend may have reached it. The note should say so beside the decision.
Task 4: minor (deferred): isDoc (engine/lib/plan_patch.js:67) follows spec D1's wording and so counts docs/superpowers/engine.json, docs/superpowers/model-routing.json, CLAUDE.md and .claude/agents/*.md as documentation: a flagged task that edits them gets no review and registry validate prints no warning. A spec-level question for the lead, not an implementation error.
Task 10: minor (deferred): An empty diff skips the review: for a flagged task whose worker committed nothing, changedFiles returns [], the check event carries it (core.js:1608) and skipAllowed is true (spec_driven.js:151), so the task passes with review_skipped and 0 files. A flagged task with no change should be reviewed, as one whose diff is unknown is.
Final review: fix wave
Task -: dispatched s2-lean-engine-jobs·fix_wave (frontier, fable)
Task -: dispatched s2-lean-engine-jobs·re_review (frontier, fable)
Task 8: minor (deferred): The fix wave's two new rules are written nowhere a planner reads, and the held-path rule has no recorded confirmation from the lead: a patch naming a held path never self-applies (self_apply.js heldPath), and the old path of a rename or copy is a path of the patch (it must be in the task's files; a copy's source forces the review of a review: skip task). Spec D2 and claude/skills/writing-plans-extras/SKILL.md say neither, and registry validate has no warning for a patch that names a held path.
Task 8: minor (deferred): Not from this branch: on a case-insensitive filesystem a path spelled in another case passes the approval hold. Probed in a scratch clone: a patch creating Claude/plugin/hooks/probe.sh self-applied and was committed, and hold.match returned null for a Write to the same path, so a worker's write passes the hook too. The cause is hold.match comparing the path as written (engine/lib/engine/hold.js, protected): a lead-run change.
