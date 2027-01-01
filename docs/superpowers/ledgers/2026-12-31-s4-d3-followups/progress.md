# SDD ledger — plan: docs/superpowers/plans/2026-12-31-s4-d3-followups.md
Branch s4-d3-followups, worktree .claude/worktrees/s4-d3-followups, plan commit 38a160ea.

## Pre-flight scan
| Pair | Shared | Found |
| --- | --- | --- |
| 3, 6 | bin/tmux-ctl | 3 edits the engine start branch, 6 the discord header line; chained |
| 4, 11 | bridge.js | different handlers; chained |
| 4, 12 | newproject.test.js | 12 consumes 4's parent_id body; chained |
| 5, 12 | commands.test.js, views.json closed entry | 12 consumes 5's `closed: true`; chained |
| 6, 7 | discord_spares.py and its test | unclaim is new, 7 changes add; chained |
| 8, 9 | discord_commands.py and its test | /ideas branch and _lead_event; chained |
| 10, 7 | discord_spares uses newproject._http | same (status, body) shape; files disjoint |
| 11, 12 | outbox op list | 12 uses create_channel only; chained |

| Task | Text agrees with itself |
| --- | --- |
| 1-4 | yes |
| 5 | yes; keeps the of_key fallback, which the old follow-up list called unreachable |
| 6 | yes; verb `release` against Python `release` (delete) named in the step |
| 7-11 | yes |
| 12 | tests pass at once by design; the rename proof replaces RED |

Ruling: disjoint tasks run in parallel in the one worktree, each commit path-scoped — files lists share no path — if wrong, a mixed commit to split.
Ruling: teammates are told only their own task; the native tasks point at the brief for steps — the brief file is the requirements — if wrong, one bounce.

## Progress
Task 1: dispatched impl1 (standard, sonnet), BASE 38a160ea
Task 3: dispatched impl3 (standard, sonnet), BASE 38a160ea
Task 4: dispatched impl4 (standard, sonnet), BASE 38a160ea
Task 1: review dispatched review1 (standard, sonnet) on 38a160e..99843a3
Task 4: review dispatched review4 (standard, sonnet) on 99843a3..25138d2
Task 4: minor: a full Bots category (50 channels) may answer 400 and fail the step (bridge.js:930), limit unverified
Task 4: minor: the fallback outside the category shows only in the bridge log (bridge.js:932)
Task 4: complete (commits 99843a3..25138d2, review clean)
Task 10: dispatched impl10 (standard, sonnet), BASE 25138d21
Task 1: minor: no test fails if `!row.context_tokens` is dropped (rule6.js:70), implied by no session_id
Task 1: complete (commits 38a160e..99843a3, review clean); merge gate, lead checks it: a real claude at the trust dialog writes no agent-status record
Task 2: dispatched impl2 (standard, sonnet), BASE 25138d21
Task 1: merge gate passed: a real claude left 40 s at the trust dialog wrote no agent-status record (scratch probe by the lead, dialog never answered)
Ruling: Task 10 may edit board/tests/test_newproject_ssl.py — it pins the old urlopen call — if wrong, a weaker SSL test, which the review checks
Task 2: DONE, green report checked (commit 25138d2..4708919 holds only 4708919 for this task); review not dispatched yet
Task 10: DONE, green report checked (commits b65c2b2, 786a1c3); review not dispatched yet
Task 3: open edits in bin/tmux-ctl and tools/tests/test_engine_start.zsh, uncommitted, at the lead handoff 18:45 ET
Task 3: dispatched impl3 (standard, sonnet), BASE 47089198, continues the open edits
Task 2: review dispatched review2 (standard, sonnet) on review-786a1c31..47089198.diff
Task 10: review dispatched review10 (standard, sonnet) on review-25138d21..786a1c31.diff
Task 10: complete (commits 25138d2..786a1c3, review clean, 2 minors, no change needed)
Task 5: dispatched impl5 (standard, sonnet), BASE ee8097ab
Task 2: Ruling: fix the idea-thread path (engine/lib/threads/index.js) inside Task 2, files widened to it and engine/test/threads_desk.test.js — the goal names every board question card and no other task owns the file — if wrong, a few extra lines in the threads module
Task 2: minor (deferred): memory card button labels ("A is right", "Both are true") do not match when typed, only a/b/both
Task 2: minor (deferred): no park-card case in desk_qtap.test.js
Task 2: fix round 1 dispatched impl2 (standard, sonnet), FIX_BASE 47089198 (files), 1 open: typed reply to a question card in an idea thread
Task 5: Ruling: may add one test to board/tests/test_discord_wiring.py — the shared_tick criterion has no other cheap test and no task owns the file — if wrong, one extra test
Task 5: DONE, green report checked (commits da276b3, f678d47); BASE ee8097ab
Task 5: review dispatched review5 (standard, sonnet) on review-ee8097ab..f678d472.diff
Task 5: minor (deferred): wiring test does not pin sessionless_host; configure("agent-board", token=False) with no record would
Task 5: minor (deferred): the closed-session texts do not say what to do next; the user approved them as written
Task 5: minor (deferred): hand-written views fixture on the JS side; Task 12 adds the round trip
Task 5: complete (commits ee8097a..f678d47, review clean)
Task 11: dispatched impl11 (standard, sonnet), BASE f83a4e8a
Task 3: DONE, green report checked (commit ca68829); review range f678d472..ca688294
Task 3: review dispatched review3 (standard, sonnet) on review-f678d472..ca688294.diff
Task 3: minor (deferred): --project pj-bg or a grouped name is not normalised (BG=pj-bg-bg)
Task 3: minor (deferred): untested: --project from a -bg pane; the no-such-session message outside tmux
Task 3: minor (deferred): stray "can't find window: engine" line in an existing test section
Task 3: fix round 1 dispatched impl3 (standard, sonnet), FIX_BASE ca688294, 1 open: the no-such-session text advises `dev <session>`, but dev takes a folder
Final checks: also run the e2e tests that call engine start (desk, threads, restore e2e, test_s1_*), not run in Task 3
Task 2: fix round 1 green report checked (commit 729d7db); re-review dispatched rereview2 (standard, sonnet) on review-930ba8e9..729d7dbd.diff
Task 11: DONE, green report checked (commit 930ba8e), BASE f83a4e8a
Task 11: review dispatched review11 (standard, sonnet) on review-f83a4e8a..930ba8e9.diff
Task 2: fix round 1/5 (1 addressed, 0 open; commits 930ba8e..729d7db)
Task 2: minor (deferred, pre-existing): in a thread, a reply to a non-matching card falls back to the thread's one open wait card (threads/index.js:187-190), so "approve" on a board card can answer a park, never a hold
Task 2: complete (commits 786a1c3..4708919 and 729d7db, review clean)
Task 8: dispatched impl8 (standard, sonnet), BASE 99b51b99
Task 11: complete (commits f83a4e8..930ba8e, review clean)
Task 12: dispatched impl12 (standard, sonnet), BASE b59abcc7
Task 3: fix round 1 green report checked (commit b258496); re-review dispatched rereview3 (standard, sonnet) on review-b59abcc7..b258496c.diff
Task 3: fix round 1/5 (1 addressed, 0 open; commits b59abcc..b258496)
Task 3: complete (commits ca68829 and b258496, review clean)
Task 6: dispatched impl6 (standard, sonnet), BASE 04a88733
Task 8: DONE, green report checked (commit bfa7607), BASE b258496c
Task 8: review dispatched review8 (standard, sonnet) on review-b258496c..bfa7607d.diff
Task 8: minor (deferred, plan-mandated by criterion 3): after a failure other than NoLead the request closes and the user hears nothing past the "asked the lead" ack (board/discord_ideas.py:120)
Task 8: minor (deferred): the second minor in task-8-review.md
Task 8: complete (commits b258496..bfa7607, review clean)
Task 9: dispatched impl9 (standard, sonnet), BASE e634e145
Task 12: DONE, green report checked (commit 587ae31), BASE 04a88733
Task 12: review dispatched review12 (standard, sonnet) on review-04a88733..587ae316.diff
Task 9: impl9 being swapped on an engine line (rule 6, no transcript found); no edits in the worktree at that point
Task 9: impl9 finished before the swap; shut down, no respawn needed. DONE, green report checked (commit a1b66fe)
Task 9: review dispatched review9 (standard, sonnet) on review-ad343da1..a1b66feb.diff
Task 6: DONE, green report checked (commit ad343da), BASE e634e145
Task 6: review dispatched review6 (standard, sonnet) on review-e634e145..ad343da1.diff
Final fix wave: docs/INSTALL.md (~361) and docs/ARCHITECTURE.md (~507) list spare add and list, not release
Task 12: minor (deferred): the new tests print the Python child's "newproject: np1 … done" lines into suite output (newproject.test.js:545)
Task 12: minor (deferred): new temp dirs are not removed, as in the rest of those files
Task 12: complete (commits 04a8873..587ae31, review clean)
Task 9: minor (deferred): the fake tmux in test_discord_commands.py:120 strips "=", so losing the exact-match "=" would still pass
Task 9: minor (deferred): "closed" is inexact for a grouped project with only a member session open; the restart failed there before too
Task 9: complete (commits ad343da..a1b66fe, review clean)
Task 6: Ruling: the read-order minor (discord_spares.py:263-266, token read before the setup state) is fixed inside Task 7 as its own commit — same file, and it can free a bot in use — if wrong, a two-line reorder
Task 6: minor (deferred): the other minor in task-6-review.md
Task 6: complete (commits e634e14..ad343da, review clean)
Task 7: dispatched impl7 (standard, sonnet), BASE 803a1c04
Task 7: Ruling: the cache is passed explicitly to _project_of(bot_id, cache); the existing lock test's stub may take the extra argument, its assertions unchanged — the brief's Step 2 and its "unchanged test" criterion conflict, and a module variable is hidden shared state in token code — if wrong, one test line to restore
Task 7: DONE, green report checked (commits ae0fb78, be3b4a1, 5d2d9fc), BASE 803a1c04
Task 7: review dispatched review7 (standard, sonnet) on review-803a1c04..5d2d9fc8.diff
Task 7: complete (commits 803a1c0..5d2d9fc, review clean)
Mac rebooted 2026-12-31 ~20:50 ET; all state intact; the e2e run was cut off without a result and is started again
Final review: dispatched review-final (session level) on 2e576616f47ff48aaff733ffb4281f5b819f8f2e..c7a563dd
Final review: no Critical, 1 Important (/lead restart closed text unreachable from the slash command); engine swap line for review-final came after it had finished, no respawn
Ruling: the fix wave takes Important 1, Minors 2 and 3, the "=" test and the quiet stdio; Minor 4 and the other deferred minors stay, as final-review.md's triage says — each needs an unusual case or was there before — if wrong, a small follow-up each
Final fix wave: dispatched fixer (standard, sonnet), FIX_BASE c7a563dd, brief final-fix-brief.md
After the merge: restart the agent-board bridge together with the board; no /new-project until the engine has restarted (old rule 6); correct the shared-context line that says engine start ignores --session inside tmux
Final fix wave: DONE, green report checked (commits 2b9b631, d9895b7, 9096eb8, 9dfe8c4); re-review not dispatched yet (diff review-c7a563dd..9dfe8c43.diff)
e2e: desk, restore and the five s1 jobs rc=0 before the fix wave; desk and threads to be run again on 9dfe8c43
Lead handoff 2026-12-31 21:05 ET: handoffs/2026-12-31-s4-d3-followups-final-checks.md
Final re-review (rereview-final, standard, sonnet) on c7a563dd..9dfe8c43: all 5 findings fixed, 0 open. Not blocking, left: a closed non-host project's bridge may still say 'no lead pane' (from reading, not tried).
Last checks on 9dfe8c43: desk+threads e2e ALL PASS 2 jobs (6m25s); board test_discord_* 552 OK, test_newproject* 94 OK; engine watchdog_rule6, desk_qtap, threads_desk 96 pass; zsh test_ctl_discord_spare, test_engine_start ALL PASS 2 jobs.
