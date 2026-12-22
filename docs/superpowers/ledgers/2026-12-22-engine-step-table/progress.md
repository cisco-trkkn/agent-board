# SDD ledger — plan: docs/superpowers/plans/2026-12-22-engine-step-table.md
Spec: docs/superpowers/specs/2026-12-22-engine-step-table-design.md. Run by the lead. BASE of the plan: a3284014

Pre-flight (pairs that share a file or an interface):
| Pair | Finding |
|---|---|
| 1-7 | 7's wrappers set ENGINE_STRATEGY, which 1 adds: order 1 then 7, ok |
| 2-7, 2-10, 7-10 | all edit engine_generated.test.js; blockedBy puts them in sequence, ok |
| 3-4 | 4 uses 3's syntheticDb or hand-made inputs; no shared file, ok |
| 3-5, 5-9 | replay_helpers.js, in sequence, ok |
| 4-5 | cleaner/check/skeleton signatures match, ok |
| 5-6 | committed-fixture test is skipped until 6, then must run; 9 removes the skip, ok |
| 6-9, 6-10 | need the fixture; blockedBy set, ok |
| 7-8 | same files, in sequence; 7 leaves label() without to, 8 fills it, ok |
| 8-9, 8-10 | disjoint files but 9 and 10 run the files 8 edits: rerun a red 9/10 after 8 commits |
| 9-11, 11-12 | raw replay code, run, switch: in sequence, ok |
Per task: 1-12 each agree with themselves (files, tests, Verify read by the lead). 6, 11, 12 are the lead's.
Ruling: native tasks carry goal, files, verify and metadata, and point to the brief for the full criteria — the briefs hold the full text and are what agents read — costs a look-up if a brief is lost.
Ruling: the fixture's string check covers the input side; stored commands are proved derived by recomputing them — planner's reading of spec section 9 — if wrong, a composed string could carry text the cleaned input does not have, which the recompute test excludes.
Ruling: the plan runs in the lead's session, not the engine — the engine skips leadOnly tasks — costs lead context.
Native task number = plan task number + 5.
Task 1: dispatched impl1 (mechanical, haiku), BASE a3284014
Task 2: dispatched impl2 (standard, sonnet), BASE a3284014
Task 3: dispatched impl3 (standard, sonnet), BASE a3284014
Task 4: dispatched impl4 (standard, sonnet), BASE a3284014
Task 1: review dispatched rev1 (standard, sonnet) on d8e7d0dd^..d8e7d0dd
Task 1: complete (commits a328401..d8e7d0d, review clean)
Task 1: minor: 2, see task-1-review.md; engine_strategy.test.js:786,790 read spec_driven.js by name, so ENGINE_STRATEGY does not redirect those source checks (Task 7 pins the new files itself)
Ruling: Task 2, `shape` adds `:round` only for kind `fix` — the brief's shape rule made REACH's `start_job:ci_fix` unreachable — cost if wrong: a label in test output; round values are still compared strictly by `same`
Ruling: Task 3, retry rows are read as `{table, row}` (core `emit`, line 321), not `["retry_policies", {...}]` as the brief says — the stored form decides; the array form would fall back to the defaults everywhere — cost if wrong: none seen, 9/9 equal against a real-core database
Ruling: a spec restamped after spec_started replays with its first retry table — both versions get the same input, so the comparison stays valid — cost if wrong: a few recorded inputs differ slightly from what the engine saw then
Task 3: review dispatched rev3 (standard, sonnet) on cb360b9b^..cb360b9b
Ruling: Task 4, `core:` steps with words outside WORDS stay tokens — default deny, and `decide` answers [] either way — cost if wrong: less readable fixture
Task 4: green (0ed96359, 36/36), review package review-cb360b9b..0ed96359.diff; reviewer waits for a free seat (cap of 4 teammates)
Task 3: Ruling: review's plan-mandated Important (hand-written rows, no real-core comparison) — commit the probe as a test, because the brief already had one stored shape wrong — costs one small test
Task 3: fix round 1/5 sent to impl3 (1 Important, 4 minors taken along), FIX_BASE cb360b9b
Task 3: note for Tasks 6 and 11: job and spec rows are final values, not those at decision time; plan read from origin/main, core reads the worktree. Both versions get the same input.
Task 4: review dispatched rev4 (standard, sonnet) on 0ed96359^..0ed96359
Task 2: green (482cb4da, 12/12, 2000 seeds, about 37 s), review package review-0ed96359..482cb4da.diff; review not dispatched yet
Task 3: fix round 1 built (7725cf72, 52/52 with the cleaner tests), package review-b269ab7a..7725cf72.diff; scoped re-review not dispatched yet
Task 4: review by rev4: spec ok, quality needs fixes: 1 Important (plan-mandated), 6 minors, 3 merge gates (task-4-review.md)
Ruling: Task 4 Important 1 (a path token copies up to 8 recorded characters from the extension) — real leak into a public repo, fix it: keep an extension only from a fixed list (js ts py go md json yml yaml sh zsh sql txt css html toml), otherwise `.x`; PATH_TOKEN uses the same list so check enforces it. Overrides the brief's "keeps the extension" and spec section 9 — `decide` does not read other extensions — cost if wrong: a less readable token
Ruling: Task 4 minors 2, 3 and 5 are fixed in the same round (raw key text in `at`; kept() lists strings not kept; skeleton copies fields as they are) because Task 5 prints them; minors 4, 6, 7 deferred to the final review
Ruling: Task 5, `tracked(path)` is exact membership of a Set from `git ls-tree -r --name-only origin/main`, never a pathspec, never the plan's own ref — a local or deleted branch may never have been published. Overrides the brief and spec section 9 ("at the plan's revision") — cost if wrong: more paths become tokens
Task 4: fix round 1 not dispatched yet, FIX_BASE 0ed96359
Task 2: review dispatched rev2 (standard, sonnet) on review-0ed96359..482cb4da.diff
Task 3: re-review dispatched rerev3 (standard, sonnet) on review-b269ab7a..7725cf72.diff
Task 4: dispatched fix4 (standard, sonnet) for fix round 1, FIX_BASE 0ed96359
Task 4: fix round 1 built (a2dc4afd, 41/41), package review-7725cf72..a2dc4afd.diff
Task 4: re-review dispatched rerev4 (standard, sonnet) on review-7725cf72..a2dc4afd.diff
Task 3: fix round 1/5 (5 addressed, 0 open; commits b269ab7a..7725cf72)
Task 3: complete (commits d8e7d0dd..7725cf72, review clean)
Task 4: fix round 1/5 (4 addressed, 0 open; commits 7725cf72..a2dc4afd)
Task 4: minor (deferred): N1, the same raw core: step can come out as text#n and later raw (over-redaction, with minor 4)
Task 4: complete (commits cb360b9b..a2dc4afd, review clean)
Ruling: Task 5, a `?` in the raw answer's skeleton is a failed decision (exit 1, position and seq only) — rerev4 N2: skeleton maps every unknown string to `?`, so the raw-against-cleaned comparison could hide a difference — cost if wrong: the script refuses a harmless recording and the lead relaxes it
Task 5: dispatched impl5 (standard, sonnet), BASE 9ce35eb4
Ruling: Task 5, the script zeroes numeric time fields (`ts`, `*_at`; null kept) before comparing and writing, and refuses any number >= 1e9 left — recorded work times do not belong in a public repo and decide reads none; overrides spec section 9 "numbers are kept" — cost if wrong: a time-dependent decision would differ, which the skeleton comparison catches
Task 2: review by rev2: spec ok, quality needs fixes: 1 Important (partly plan-mandated), 3 minors (task-2-review.md)
Ruling: Task 2 Important 1 (generated events carry detail.job and detail.kind, which the core never writes) — fix it: spec section 10 "plays the core's part" wins over the brief's "as the existing harness does"; the three minors go in the same round because Task 7 relies on this comparison — cost if wrong: one extra fix round
Task 2: dispatched fix2 (standard, sonnet) for fix round 1, FIX_BASE 9ce35eb4
Task 5: built (96e9bb7d, 13 pass, 1 skip by design); two lead changes before review (zero the times; a raw or cleaned throw fails)
Ruling: Task 5, a throw by the raw answer is a failed decision — skeleton reduces a throw to "threw", so two different throws would pass as equal — cost if wrong: the script refuses a real recording and the lead relaxes it
Task 2: fix round 1 built (cf4c39e6, 17/17, 2000 seeds, 51490 decisions, 40 s), package review-96e9bb7d..cf4c39e6.diff
Task 2: re-review dispatched rerev2 (standard, sonnet) on review-96e9bb7d..cf4c39e6.diff
Task 2: fix round 1/5 (4 addressed, 0 open; commits 96e9bb7d..cf4c39e6)
Task 2: minor (deferred): no permanent test for a strategy that ignores the job row's kind on job_failed (the generator catches it: 1060 of 2000 seeds); add it in Task 10, which owns the file
Task 2: minor (deferred): a repeated event under its own seq can differ in shape from the stored row; no effect on results
Task 2: complete (commits 0ed96359..cf4c39e6, review clean)
Task 7: dispatched impl7 (frontier, fable), BASE 073bd847
Task 5: green after the lead changes (96e9bb7d, 4323a3bb, 34f0536b; 17 pass, 1 skip by design), package review-task5-9ce35eb4..34f0536b.diff (limited to its three files; the range holds other tasks' commits)
Task 5: review dispatched rev5 (standard, sonnet) on review-task5-9ce35eb4..34f0536b.diff
Task 5: review by rev5: spec ok, approved; 5 minors (task-5-review.md)
Task 5: minor (goes into Task 9, same test file): the committed-fixture test ignores commands past the last event and extra keys in `made` and at the top level
Task 5: minors (deferred): case-different path passes the engine-dir refusal; a failed write leaves a partial file; REPLAY_FIXTURE_TEST_BREAK left set changes a fixture silently; "row -1" for a plan path with " ("
Task 5: complete (commits 9ce35eb4..34f0536b, review clean)
Task 6: started by the lead
Task 6: copy ok (integrity ok; 1036 decisions, 25 specs, max seq 16788); first run stopped by the 1e9 guard, nothing written: times under names outside KEYS (due_at, fired_at, asked_at, answered_at, alerted_at) are renamed before zeroTimes runs. Raw-against-cleaned comparison and string check passed on all 1036
Task 5: follow-up dispatched fix5 (standard, sonnet): zero the times before cleaning, BASE 1f06d659
Task 5: follow-up built (fcc70038, 19 pass, 1 skip), package review-1f06d659..fcc70038.diff; re-review dispatched rerev5 (standard, sonnet)
Task 6: generated: 1036 decisions, 25 specs, 23 plans from origin/main, 2 elsewhere, retry recorded for 25; second run byte-identical
Task 6: read by the lead: all 1030 kept strings (377 exact paths on origin/main, the rest job ids or steps of plans whose names are on origin/main); every distinct string shape of the fixture (104: engine words, fixed phrases of the old code, tokens), all 123 key names, the range of every number field, the tasks of the first two specs, 27 events of specs 3, 12 and 24 with their commands; no recorded text, no address, home path or URL
Task 6: Verify 61/61, 0 skipped, rc=0; not committed yet, waits for rerev5
Task 5: follow-up approved by rerev5 (fcc70038, addressed, no new breakage)
Task 6: complete (commit 6129c97d; Verify 61/61, 0 skipped; the copy stays in ~/.cache/agent-board/step-table for Task 11)
Task 7: built by impl7 (a94784da, 108/108, 0 differences over 51490 decisions, 51 s); two rows without a generated hit (done.patch_no_task, proceed.failed_other) for Task 10
Task 7: review dispatched rev7 (standard, sonnet) on review-5ac95dc0..a94784da.diff
Task 7: review by rev7: spec ok, approved; 0 differences: recorded 1036, generated 51490, random 337029; 3 minors (task-7-review.md)
Task 7: minor (goes into Task 10, which owns the generator): 12 of 824 single edits change behaviour and pass every test, among them failed.no_retry_blocked without exhausted_to_architect (on_exhausted is never varied)
Task 7: minors (deferred): two differences only on input the core cannot send (throw text on non-array jobs/tasks; array-valued flat type)
Task 7: complete (commit a94784da, review clean)
Ruling: tasks 8, 9 and 10 run at the same time — their files are disjoint and none blocks another; 9 and 10 load 8's files, so they fall back to a scratch copy with the committed version — cost if wrong: a rerun
Ruling: Task 7 minor 1 — a direct test of failed.no_retry_blocked goes into Task 8, the generator's on_exhausted and no_retry_on draws into Task 10 — a project's config can reach the row
Task 8: dispatched impl8 (standard, sonnet), BASE df212e2c
Task 9: dispatched impl9 (standard, sonnet), BASE df212e2c
Task 10: dispatched impl10 (standard, sonnet), BASE df212e2c
Task 8: built by impl8 (205672c3, 34/34; Task 7's Verify 112/112 with the committed generator), package review-ba72f435..205672c3.diff
Task 9: built by impl9 (ba72f435, 26 pass, 1 skip by design; recorded replay 1036 decisions, 0 differences), package review-df212e2c..ba72f435.diff
Task 8: review dispatched rev8 (standard, sonnet) on review-ba72f435..205672c3.diff
Task 9: review dispatched rev9 (standard, sonnet) on review-df212e2c..ba72f435.diff
Task 9: review by rev9: spec ok, approved; 6 minors (task-9-review.md)
Task 9: minors (deferred): the live-db refusal fails open when its child crashes; compare does not assert table.decide is not old.decide; an unreadable detail column still gives 0 differences; a missing plan names no row; made.refs/made.retry unchecked inside; the raw line omits the highest seq
Task 9: complete (commit ba72f435, review clean)
Task 11: `# raw replay: 1036 decisions, 25 specs, 0 differences` on the Task 6 copy (highest input seq 16788, highest event seq 16833), table at 205672c3, 27/27, 0 skipped, rc=0. Repeat if a later fix touches the strategy files
Task 8: review by rev8: spec ok, approved; 0 command differences (1036 recorded, 51490 generated); 5 minors (task-8-review.md)
Ruling: Task 8, the label stays `asking` or `architect` after an approve that starts nothing (proceed.failed_other, proceed.nothing) — the stall is the old code's own and section 13 has no label for it — cost if wrong: a stale label in a rare case, no behaviour
Task 8: minors (deferred): the ruling above; `fixing` for a queued task; check.red_fix sets only the task label; a reader of where() must let the spec state awaiting_you win over the label (for S3 b); the guard source scan stops at the command builders
Task 8: complete (commit 205672c3, review clean)
Task 11: complete (raw replay above ran on the approved strategy files of 205672c3; nothing committed)
Task 10: built by impl10 (7ca04d81, 22/22, 99 of 99 rows with a generated hit, NO_HIT empty), package review-205672c3..7ca04d81.diff
Task 10: review dispatched rev10 (standard, sonnet) on review-205672c3..7ca04d81.diff
Task 10: rev10 progress: failed.no_retry_blocked caught by 10 of 2000 seeds (0 before), job_failed row kind by 1081; no verdict yet
Live update done by the lead (user's yes, 2026-12-22T16:26Z): live checkout fast-forwarded to c688b492 (main CI green), bridge, engine and board restarted, needs_you_msg present
Task 10: rev10 closed at the session handoff without a report; its scripts and outputs are in rev10-evidence/; rev10b finishes the review
Task 10: review dispatched rev10b (standard, sonnet) on review-205672c3..7ca04d81.diff
Task 10: complete (commits 205672c..7ca04d8, review clean, 5 Minor in task-10-review.md deferred to the final review)
Final review: dispatched revfinal (session level, opus) on review-final-no-fixture.diff, c450b517..b3c5c497
Final review: revfinal: ready with fixes; 1 Important (engine_replay_inputs_core.test.js breaks on the switch), 5 Minor (final-review.md); all rulings undisputed
Ruling: the fix wave takes Important 1, Minors 1-3, and two deferred Task 5 minors in replay_fixture.js (realpathSync.native, temporary file) — small and in one script — cost if wrong: a slightly larger diff to re-review
Ruling: more hits for done.ci_fix_again and retry.batch_note are left out — the count fails loudly, and a new draw would reshuffle every seed's history — cost if wrong: a later generator edit turns that test red and needs a draw then
Engine suite at b3c5c497 (lead): 2276 pass, 0 fail, 3 files cancelled at the 540 s cap (engine_integrate, engine_pr_watch, engine_queue_parking), 1 skipped; those three rerun with a longer cap
Fix wave: dispatched fixwave (standard, sonnet), BASE b3c5c497
For S3 b's plan (from the final review): pin the 8 uncaught edits (task-10-review.md, minor 1) before spec_driven.js is deleted; a reader of where() lets the spec state awaiting_you win over the label; stale label after an approve that starts nothing
Engine suite at b3c5c497: the three capped files rerun alone: 160 of 160 pass, rc=0, 390 s; so slow under load, not hung
Fix wave: done by fixwave (073caf70), six fixes, 128 pass 1 skip with the old and the switched line
Fix wave: re-review dispatched refix (standard, sonnet) on review-b3c5c497..073caf70.diff; lead runs the full suite with the switched line in a scratch copy
Fix wave: re-review by refix: all six addressed, no new Critical/Important; 1 Minor left (--out replaces a symlink instead of writing through it). For S3 b: engine_replay_inputs_core.test.js:26 wraps spec_driven by name
Pull request #53 opened at 073caf70 (https://github.com/cisco-trkkn/agent-board/pull/53)
Engine suite with the switched line at 073caf70: 2332 pass, 4 fail, 2 skipped in a copy without git; the 4 (desk_cli 3, improve_holds 1) fail there with the old line too and pass 33 of 33 in a git worktree with the switched line, so they are the copy, not the switch
PR #53 checks green at 073caf70 (7 of 7). Task 12: switch commit ff8213e5 (1 file, 1 line); engine suite running on it, then push
Engine suite at ff8213e5, two parallel groups: 302 pass 1 skipped (slow group), 2034 pass 1 fail (the rest); the failure (engine_backend: usage-limit pane, a 3 s wait on a real tmux pane) passes 3 of 3 alone and its whole file 51 of 51; the file does not touch the strategy
Task 12: complete (commit ff8213e5; pushed to PR #53, whose checks are the last gate before the user's merge)
