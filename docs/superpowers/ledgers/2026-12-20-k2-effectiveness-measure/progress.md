# Progress

Task 1: dispatched k2-effectiveness-measure·implement1 (mechanical, haiku)
Task 1: green check ok (verify rc 0) — 08d01031bc71
Task 2: dispatched k2-effectiveness-measure·implement2 (mechanical, haiku)
Task 2: dispatched k2-effectiveness-measure·implement2-r5 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — ceb4705ed0ca
Task 3: dispatched k2-effectiveness-measure·implement3 (mechanical, haiku)
Task 3: green check ok (verify rc 0) — b8c71323f9a4
Task 4: dispatched k2-effectiveness-measure·implement4 (mechanical, haiku)
Task 4: green check ok (verify rc 0) — 5eeb8a69d34e
Task 5: dispatched k2-effectiveness-measure·implement5 (mechanical, haiku)
Task 5: dispatched k2-effectiveness-measure·implement5 (mechanical, haiku)
Task 5: dispatched k2-effectiveness-measure·implement5-r6 (mechanical, haiku)
Task 5: dispatched k2-effectiveness-measure·implement5-r6-r7 (mechanical, haiku)
Task 5: green check ok (verify rc 0) — e0dec9905726
Task -: dispatched k2-effectiveness-measure·review (standard, sonnet)
Task -: dispatched k2-effectiveness-measure·review (standard, sonnet)
Task 1: review ❌ 4 finding(s): Teammate and peer messages start with 'Another Claude session sent a message:', pass the INJECTED prefix check and count as user turns (611 of 642 baseline, 1762 of 2483 live, from the first review job).
Task 2: review ❌ 1 finding(s): The spec window is ready_at..ended_at minus parked time; the code (as the plan asked) uses started_at..ended_at with no parked subtraction.
Task 3: review ✅ clean
Task 3: complete (commits ceb4705ed0ca..e0dec9905726, review clean)
Task 4: review ❌ 2 finding(s): backfill-k2 scores interventions only while null, so applying with the current filter writes wrong baseline numbers to the append-only log that a later fix never re-scores. Do not run --apply before the filter is fixed.
Task 5: review ✅ clean
Task 5: complete (commits 5eeb8a69d34e..e0dec9905726, review clean)
Task 3: minor (deferred): control_share is not printed for engine-c2, though the spec says it is printed with no target.
Task 4: minor (deferred): Only 11 baseline specs got user_turns in the first job's dry run, against the 21 the spec expects.
Task 1: fix round 1
Task 1: dispatched k2-effectiveness-measure·implement1-r8 (mechanical, haiku)
Task 1: green check ok (verify rc 0) — 4feca23f7a47
Task 1: dispatched k2-effectiveness-measure·review1 (standard, sonnet)
Task 1: review ❌ 1 finding(s): user_turn_text counts software-sent prompts as user turns: the handoff relay boot prompt 'Read <handoff doc> and continue...' (origin human, promptSource typed; 60 of 218 non-Discord turns live, 22 of 29 in baseline copies, some possibly hand-typed) and 15 'Reply with the single word ok.' test probes. This inflates interventions, unevenly between sides.
Task 1: minor (deferred): Spec windows are ready_at..ended_at minus parked time; score_attention takes a single (lo,hi) and the caller does not remove parked time, so typed turns made while a spec is parked count for that spec instead of overhead.
Task 1: minor (deferred): escaped_defects drops a defect dated the same day the spec ended: the date is read as 00:00 UTC, before ended_at.
Task 1: minor (deferred): fixes_after has no lower time bound: fix commits made before the merge on branches merged later count as post-merge fixes (0 cases in the live log today).
Task 1: fix round 2
Task 1: dispatched k2-effectiveness-measure·fix1 (mechanical, haiku)
Task 1: green check ok (verify rc 0) — 7064600b502a
Task 1: dispatched k2-effectiveness-measure·review1 (mechanical, haiku)
Task 1: review ✅ clean
Task 1: complete (commits 865286f0ad55..7064600b502a, review clean)
Task 1: minor (deferred): The brief's acceptance says meta lines are not user turns, but commit 4feca23f makes isMeta lines with origin.kind 'channel' count as Discord-relayed turns. The code follows the fix; the Task 1 acceptance text and plan are stale.
Task 1: minor (deferred): The Verify glob test_metrics_k2_*.py now runs 41 tests, not 22; Task 1's two files alone run 22 and pass. Name the Task 1 files in the Verify line or update the count.
Task 2: fix round 1
Task 2: dispatched k2-effectiveness-measure·implement2-r5-r9 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — 7064600b502a
Task 2: dispatched k2-effectiveness-measure·review2 (standard, sonnet)
Task 2: review ❌ 1 finding(s): _k2_part passes all inbox rows since the batch start to score_attention; a row naming a spec outside this batch's windows falls back to window_owner (board/metrics_k2.py:220) and is counted on the spec being recorded (reproduced: two approval rows of spec OTHER gave S hold=2), or lands in this batch's k2_overhead. The plan places by time only rows with no spec of their own, and batches overlap in the live engine db. Drop rows naming a spec that has no window, and add a test.
Task 2: minor (deferred): A transcript directory that exists but holds nothing for the window (pruned) records user_turns=0 and interventions total=0 instead of null (reproduced); via `metrics backfill` (config seq-sdd) a false zero would enter the baseline, and backfill-k2 will not correct it.
Task 2: minor (deferred): Spec lines 115 and 232 still say the window is ready_at..ended_at minus parked time; the code follows the acceptance criterion and plan choice 1 (started_at..ended_at, no subtraction). The spec text needs the lead's update; no code change.
Task 2: fix round 2
Task 2: dispatched k2-effectiveness-measure·implement2-r5-r10 (mechanical, haiku)
Task 2: dispatched k2-effectiveness-measure·fix2 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — bb1df9f10071
Task 2: dispatched k2-effectiveness-measure·review2 (mechanical, haiku)
Task 2: review ✅ clean
Task 2: complete (commits 08d01031bc71..bb1df9f10071, review clean)
Task 4: fix round 1
Task 4: dispatched k2-effectiveness-measure·implement4-r11 (mechanical, haiku)
Task 4: green check ok (verify rc 0) — 050308d67629
Task 4: dispatched k2-effectiveness-measure·review4 (standard, sonnet)
Task 4: review ✅ clean
Task 4: complete (commits b8c71323f9a4..050308d67629, review clean)
Task 4: minor (deferred): k2_backfill scores each baseline run on its own window, so a turn inside two overlapping eligible windows would be counted twice (spec builder's call 3 gives it to one); no live instance today (83 counts, 83 distinct turns) and no test.
Task 4: minor (deferred): Baseline coverage is checked only at the window start; a window ending after the copied transcripts stop would get a partial count or 0 that --apply never rewrites. Follows the acceptance criterion; live counts match the live transcripts.
Task 4: minor (deferred): _gh runs gh in the caller's cwd, not in repo, so --ci with --repo from another directory queries the wrong repository or silently writes nothing.
Task 6: dispatched k2-effectiveness-measure·implement6 (standard, sonnet)
Task 6: green check ok (verify rc 0) — e5e8f65aff4b
Task 6: dispatched k2-effectiveness-measure·review6 (standard, sonnet)
Task 6: review ❌ 1 finding(s): board/metrics_k2.py classify counts source='approval' inbox rows as user actions, but they are engine hold requests (engine/lib/engine/hold.js); the answering tap or signal is counted again and unanswered or dropped requests count too (438 counted rows over the live database, 352 without them). It inflates only the engine side of the headline interventions_per_spec. Stop counting them and amend the spec's B filter and tests before any engine-c2 spec is recorded.
Task 6: minor (deferred): The plain 'metrics compare engine-c2' run appended one kind:error line (2026-12-22T18:14:11Z) to main's docs/superpowers/metrics/runs.jsonl although the task said nothing is appended; disclosed, lead to keep or remove.
Task 6: minor (deferred): The note's Compare block is a substitute view (branch code and configs on main's log), not the plain tmux-ctl command, which answers 'unknown config engine-c2' until the merge; disclosed. Rerun the plain command after the merge.
Task 6: fix round 1
Task 6: dispatched k2-effectiveness-measure·fix6 (standard, sonnet)
Task 6: green check ok (verify rc 0) — 5970865af5aa
Task 6: dispatched k2-effectiveness-measure·review6 (standard, sonnet)
Task 6: review ✅ clean
Task 6: complete (commits 050308d67629..5970865af5aa, review clean)
Task 6: minor (deferred): A Discord answer the lead relays as a `signal` can count twice on the engine side (transcript turn plus signal row), since score_attention matches turns only to `message` rows: at least 4 counted signals on the live data. The spec does not cover it; the lead should decide before an engine-c2 spec is recorded.
Task 6: minor (deferred): The plain `compare engine-c2` run appended a kind:error line (2026-12-22T18:14:11Z) to main's runs.jsonl although nothing was to be appended; disclosed in the note, lead decides whether to remove it.
Task 6: minor (deferred): The note's Compare output is a post-merge view; run the plain `tmux-ctl metrics compare engine-c2` once after the merge.
Task 6: minor (deferred): Plan line 49 still lists approvals before the inbox rows began as a gap, which no longer applies.
Task -: dispatched k2-effectiveness-measure·final_review (frontier, fable)
Final review: 1 critical/important finding(s)
Task 1: minor (deferred): render prints only the interventions total per spec; spec lines 95-96 and 106 say the typed breakdown (answer, nudge, rescue, drop, message) is printed beside the count and user_wait_s as 'waiting on the user'. Both are stored on the run line only.
Task 1: minor (deferred): evaluate excludes only outcomes failed and kept; a run line with outcome 'denied:' (one engine-run line in the live log) would enter the per-merged-spec index and cost median and not count as a failed spec. The old _exclusion behaves the same.
Final review: fix wave
Task -: dispatched k2-effectiveness-measure·fix_wave (standard, sonnet)
Task -: dispatched k2-effectiveness-measure·re_review (frontier, fable)
Task 4: minor (deferred): _landing and fixes_after read local main and the 7-day gate uses the clock, not main's tip: with local main behind origin/main (156 commits today) a backfill-k2 --apply could freeze a post_fixes that misses fixes not yet pulled; no wrong number today (10 scored lines give the same count against origin/main, 0 each), and 3 merged engine lines (PRs #46, #47, #49) stay unscored until local main is updated.
Task 4: minor (deferred): When a head reached main's first-parent line through a sync merge ('Merge remote-tracking branch origin/main'), _landing returns the sync merge, not the pull-request merge: fixes between the two are skipped and the 7 days start at the sync. 4 of 34 live lines without a merge sha; 0 post_fixes differences today (the syncs came within a minute).
Task 4: minor (deferred): No test covers the outcome guard in _merged_at: with the merged/mr check removed in a scratch copy all 45 K2 tests still pass, so a kept or failed line whose head later reaches main could be scored unnoticed.
