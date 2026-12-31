# SDD ledger — plan: docs/superpowers/plans/2026-12-31-memory-self-resolve.md
Base 93bac041 (plan commit on 66d1248f). Spec: docs/superpowers/specs/2026-12-31-memory-self-resolve-design.md
Ruling: the planner's assumptions are accepted — made in the previous session — tell the user two of them before gate 15 (a reworded pair can be asked twice; dream.settle switches every project on).
Ruling: two lanes in parallel (A: 1,3,5,8,10,12; B: 2,4,6,7,9,11,13) — files disjoint, dream_discord.py passes from A to B after Task 3 — a clash costs one rework.
Pre-flight: dispatched mem-review (standard, sonnet) for the scan; tasks 1 and 2 wait for it
Pre-flight: table in preflight.md (kept beside this ledger; archive it too), 12 findings.
Ruling: F1 to F11 accepted as proposed and copied into the briefs they reach — each closes a gap against the spec — wrong ones cost rework in one task.
Ruling: F12 accepted without change — one extra model run after an observer note, same as today's click.
Task 1: dispatched mem-a (standard, sonnet), BASE 93bac04174c930f016b71d2afc0d758e0cb7ae34
Task 2: dispatched mem-b (standard, sonnet), BASE 93bac04174c930f016b71d2afc0d758e0cb7ae34
Task 1: review dispatched mem-review (standard, sonnet) on 2a028159
Task 3: dispatched mem-a (standard, sonnet), BASE 2a0281599dff4853861bb3d783d5eea2157112c9
Task 1: complete (commits 93bac04..2a02815, review clean)
Follow-up (older than this plan): a typed reply to any board question card answers "state changed; ask again" (engine/lib/desk/index.js:131-134)
Task 2: review dispatched mem-review (standard, sonnet) on 4d7f747c
Task 2: review: spec compliant, quality needs fixes (1 Important: recall of a shared id does not name the superseded entry; 1 Minor taken along)
Task 2: fix round 1/5 dispatched to mem-b, FIX_BASE 4d7f747c
Task 4: queued to mem-b right after that fix (uses only the dream_check helpers, which the review approved)
mem-review swapped for a fresh one (engine rule 5, context 255K)
Task 2: re-review dispatched mem-review (standard, sonnet) on 96b14e2e
Task 4: dispatched mem-b (standard, sonnet), BASE 96b14e2e
Task 2: fix round 1/5 (2 addressed, 0 open; commits 4d7f747..96b14e2)
Task 2: complete (commits 2a02815..96b14e2, review clean)
Task 4: DONE_WITH_CONCERNS e301dfd3; review dispatched mem-review (standard, sonnet) on e301dfd3
Task 4: review: spec fails, quality needs fixes (3 Important, 3 Minor); task-4-review.md
Ruling: T4-1 a side remembers the other lines that cite its ids and find skips them (one new key in pairs.json) — the brief's id fallback could supersede an entry nobody reported — cost if wrong: a reworded entry is lost as gone and reported again.
Ruling: T4-2 sync closes the duplicate of two open pairs on the same two lines as gone and returns it in closed; kept is the pair with a question or ask_only, else the oldest; the kept pair inherits ask_only — the spec asks once per contradiction — cost if wrong: one missed duplicate question.
Ruling: T4-3 sync says settled only when the mark resolves to the pair's other side, else gone — a Revert must bring the pair back — cost if wrong: the pair is reported again.
Ruling: F10 as mem-b read it: record leaves ask_only as it was.
Ruling: pairs.json stores entry texts verbatim, because matching needs them; every place that shows one redacts it (Tasks 8, 11, 12) — the texts are already in the context files.
Task 4: fix round 1/5 dispatched to mem-b, FIX_BASE e301dfd3
Task 4: re-review dispatched mem-review (standard, sonnet) on e301dfd3..c32d0cc3
Ruling: T4-4 an open pair on the same two lines as an answered or no_conflict pair is closed by sync as gone, and record treats the answered/no_conflict pair as the known one — after "Both are true" nothing may supersede a side through a twin — cost if wrong: a user reopens the pair by hand. Goes to mem-b as round 2.
Task 6: dispatched mem-b (standard, sonnet), BASE c32d0cc3
Task 3: DONE 398d6557 (verifyCommand rc 0, 110 tests)
Ruling: T3-1 the filing cap goes from 20 to 100 a run, with the note for what is left — the spec says no proposal is lost because nobody clicked, and 100 still stops a runaway report — cost if wrong: a long ideas file one morning.
Task 5: dispatched mem-a (standard, sonnet) after the cap change; BASE is the cap commit
Task 4: fix round 1/5 (3 addressed, 0 open; commits e301dfd..c32d0cc); T4-4 still to come as round 2
Task 3: cap commit c86d2185 (T3-1), added to the Task 3 review
Ruling: T11-1 the post shows 8 filed lines, then a count; settled lines and the note are never cut — Task 11 brief
Task 3: review: spec fails on criterion 3, quality needs fixes (2 Important, 1 Minor); task-3-review.md
Ruling: T3-2 every way a filing can fail sets filed_note and is posted, also on an unchanged night; dream-file takes an optional run id — no automatic retry the next night, the note and the command are enough — cost if wrong: one proposal waits for a hand command.
Ruling: T3-3 the note goes first and 8 filed lines are shown, done now in Task 3; Task 11 keeps the settled lines inside the 1900 characters.
Task 3: fix round 1/5 dispatched to mem-a, FIX_BASE c86d2185
Task 6: DONE_WITH_CONCERNS c8b3048e; review dispatched mem-review (standard, sonnet) on c8b3048e
Task 7: dispatched mem-b (standard, sonnet) after Task 4 round 2; BASE is that commit
Task 4: fix round 2/5 (T4-4 and the gone-twin Minor; commit 05f9fa6e); re-review dispatched mem-review (standard, sonnet)
Task 5: DONE 7dbd8abe; review dispatched mem-review (standard, sonnet) on 7dbd8abe
Task 6: review: spec fails on criterion 2, quality needs fixes (1 Important, 4 Minor); task-6-review.md
Ruling: T6-1 blame uses -w -M1 -C1 -C1 instead of the plan's -w -M — a moved line must keep its old day — cost if wrong: some true new lines look old and the pair is asked instead of settled.
Ruling: T6-2 a report record's day is the older of the day it was stored and a date in the report's file name — an old report sourced today is not new evidence — same cost.
Task 6: minor (deferred): a cited folder lists all its commits
Task 6: fix round 1/5 dispatched to mem-b, FIX_BASE c8b3048e
Task 4: fix round 2/5 (2 addressed, 0 open; commits c32d0cc..05f9fa6)
Task 4: complete (commits e301dfd3, c32d0cc3, 05f9fa6e, review clean)
Task 5: review: spec fails (entry loss), quality needs fixes (2 Important, 1 Minor); task-5-review.md
Task 5: fix round 1/5 dispatched to mem-a, FIX_BASE 7dbd8abe
mem-review swapped for a fresh one (engine rule 5, context 253K)
Rulings carried to briefs 7 (redaction of pack a/b) and 8 (reopen a settled pair with run null; winner line before resolver)
Task 7: DONE_WITH_CONCERNS cb8894b2, af4ca01e; review dispatched mem-review (standard, sonnet) on 05f9fa6e..af4ca01e
Task 3: fix round 1/5: 426fa432; re-review dispatched mem-review (standard, sonnet)
Task 7: review: spec fails, quality needs fixes (2 Important, 3 Minor); task-7-review.md
Ruling: T7-1 the unquoted attributions (`user said …`, `the user wants …`) are refused too — the wrong error overwrites what the user said, the other costs one question.
Ruling: T7-2 two different verdicts for one pair prove nothing: the pair is left out (the brief said the first counts).
Ruling: T7-3 no_conflict stays without proof, as the spec says; dream-report lists each such pair with its reopen command (Task 12).
Task 7: fix round 1/5 dispatched to mem-b, FIX_BASE af4ca01e
Task 3: fix round 1/5 (3 addressed, 0 open; commit 426fa432)
Task 3: complete (commits 398d6557, c86d2185, 426fa432, review clean)
Task 3: minor (deferred): the "skipped N observer" and "left over" notes do not name the dream-file command
Task 5: fix round 1/5: 4d0ed213; re-review dispatched mem-review (standard, sonnet)
Task 8: dispatched mem-a (standard, sonnet), BASE 4d0ed213
Task 5: fix round 1/5 (3 addressed, 0 open; commit 4d0ed213)
Task 5: complete (commits 7dbd8abe, 4d0ed213, review clean)
Task 6: fix round 1/5: 31518408; re-review dispatched mem-review (standard, sonnet)
Ruling: T6-3 blame runs with -L on the excerpt's lines only and keeps -w -M1 -C1 -C1; when that is still too slow, a time limit of 10 s a file and no piece on timeout, and the whole gathering stops after 120 s with the pairs it has — a copy of old text into a new file must not look new, and a run has 15 minutes — cost if wrong: fewer pairs settle by themselves.
Task 6: fix round 2/5 (T6-3) goes to the fresh mem-b
mem-b swapped for a fresh one (engine rule 5, context 250K)
Task 7: ad76b626 (redaction, Important 2) by the old mem-b; the rest of fix round 1 goes to the fresh one
Task 6: fix round 1/5 (4 addressed, 0 open; commit 31518408)
Ruling: T6-4 the report day also counts a date anywhere in the path (a dated ledger folder), and _gone_piece survives an empty commit subject; both in round 2
Task 7: ad76b626 is reviewed together with the rest of its round 1
Task 8: DONE f65b78e2; review dispatched mem-review (standard, sonnet)
mem-a swapped for a fresh one (engine rule 5, context 252K)
Ruling: T8-1 write order (the gaining file first) and the pending note stand — archive first loses an entry when a reopen stops; the reviewer still judges both
Ruling: T8-2 dream_pairs.sync reads the pending note; mem-b, Task 4 fix round 3
Task 10: dispatched mem-a (standard, sonnet), BASE f65b78e2, before the reviews of 6 (round 2), 7 and 8 are closed: signatures are stable
Task 8: review: spec fails in one case, quality needs fixes (1 Important, 3 Minor); task-8-review.md
Task 8: fix round 1/5 dispatched to mem-a (before it goes on with Task 10), FIX_BASE f65b78e2
Task 6: fix round 2/5: 040eb8b2; re-review dispatched mem-review (standard, sonnet)
Task 6: fix round 2/5: 040eb8b2 meets T6-3; open: T6-4 (sent to mem-b) and the guard T6-5
Ruling: T6-5 before a `settled` verdict with a `file` piece is applied, `git log --format='%at %ct' -S<the matched line, stripped> <main ref>` must find at least one commit and the oldest day must be after the loser's day; a timeout or no hit refuses (task-6-review.md, "Smallest guard") — -L dates 14 of 657 lines too new — cost if wrong: a provable pair becomes a question. The function goes into dream_evidence (mem-b, Task 6 round 3); Task 10 calls it (mem-a).
Task 7: rest of fix round 1: 92334367; package review-601f80c8's sibling review-*..92334367.diff; NOT yet re-reviewed (ad76b626 also not reviewed)
Task 9: 601f80c8 committed, report written; NOT yet reviewed
Task 10: DONE_WITH_CONCERNS 4aeb74b4 (151 tests OK); NOT yet reviewed. Open for it: T6-5 (call the history check)
Ruling: T10-1 a night's model may not copy a held-back entry from inputs/superseded.md back: dream_check.check refuses a new entry whose text equals a superseded one (mem-b's file) — cost if wrong: a failed night.
Ruling: T10-2 choose the pairs before gathering all: never-gathered and longest-waiting first, so young pairs get their turn — simplest way: order todo by the last night a pair was gathered.
Task 10: Concern 3 (nothing is asked before it was judged) stands as the spec has it.
Lead handoff 2026-12-31, all teammates closed at a safe point; only the .tasks.json status edit is uncommitted
New lead 2026-12-31 13:05 ET; native task ids shifted (plan Task N = native N-5)
Task 7: re-review dispatched mem-review (standard, sonnet) on review-040eb8b2..92334367.diff
Task 9: review dispatched mem-review (standard, sonnet) on review-92334367..601f80c8.diff
Task 10: review dispatched mem-review (standard, sonnet) on review-601f80c8..4aeb74b4.diff
Task 6: dispatched mem-b (standard, sonnet) fix round 3, BASE bb41e224; then Task 4 round 3, T10-1
Task 8: dispatched mem-a (standard, sonnet) fix round 1, BASE bb41e224; then Task 10 additions
Task 7: complete (commits ad76b626, 92334367, review clean)
Task 7: minor for the final review: attributions "the user instructed/requires", "Per the user:", "the user's choice is" pass; "1. " bullet not stripped in excerpts (dream_judge.py:25,28)
Task 9: complete (commit 601f80c8, review clean)
Task 9: minors for the final review: claude/dream.md step 4 "the piece must be dated after", but a file piece counts by the quoted line's date; test_dream_prompt.py asserts only the first data sentence
Task 6: fix round 3 committed 4e5dbc97 (T6-4, T6-5: history_refusal), re-review waits for the report section and mem-review
Task 6: fix round 3/5, review dispatched mem-review (standard, sonnet) on review-bb41e224..4e5dbc97.diff
Task 8: fix round 1/5 committed 3a3a8be0, review dispatched mem-review (standard, sonnet) on review-4e5dbc97..3a3a8be0.diff
Task 10: review 1 (4aeb74b4): spec ok, 1 Important, 3 Minor (task-10-review.md); fix round 1/5
Ruling: T10-3 a malformed `pairs` never fails a night: report_problem does not look at `pairs`; dream_judge.answers treats a non-list as empty and skips bad items (replaces the Task 7 criterion "refuses a malformed one") — one sloppy answer would lose the whole night, also with the switch off — cost if wrong: a bad answer is only seen in the pair's `why`.
Ruling: T10-4 one raising pair never stops the others: isolation per pair in Pairs.settle (mem-a) and gather_all (mem-b) — cost if wrong: a few lines.
Ruling: T10-5 the history checks of one run get 60 s together; pairs not reached stay open and due for the next night — cost if wrong: a pair settles a night later.
Task 10: Minor 1 (idle project after 4 failed nights is skipped until a source changes) accepted: base skips unchanged sources too; for the final review.
Task 4: fix round 3/5 committed 297218c8 (T8-2), review dispatched mem-review (standard, sonnet) on review-3a3a8be0..297218c8.diff
PR 58: user said yes to merge+restart in Discord 18:10Z; auto mode denied `gh pr merge`; asked the user to merge on GitHub; then: pull main, restart board, bridges, engines
Task 6: fix round 3/5 4e5dbc97 re-review clean (T6-4, T6-5); stays open for mem-b's fix 5 (T10-4 in gather_all, 10 s per history_refusal call)
Task 6: minor accepted: old text re-added with other spacing inside the line passes the history check (-S is literal)
Task 8: fix round 1/5 3a3a8be0 re-review clean; round 2 sent to mem-a (a pending note with nothing written must bind no answer)
Task 8: minor accepted: withdraw and `applied` both failing lets the old answer reach a reopened pair; a second dream-reopen repairs it
Task 4: fix round 3/5 297218c8 re-review clean; complete. Minor for the final review: dream_settle._open_again pop("pending") redundant
Task 10: T10-2 committed 1cddc21b (mem-a); T6-5/T10-5, T10-4, T10-3 tests follow; review them together
Task 10: T10-1 committed f8324080 (mem-b); dream.py must pass held= (sent to mem-a)
Ruling: T10-6 "equal to a superseded entry" compares the text alone (no files, date, src, marks), new entries only — a copy with today's date is the likeliest one — cost if wrong: a failed night
Task 11: dispatched mem-b (standard, sonnet) after fixes 4 and 5; BASE is in its report
Task 7: fix round 2/5 (T10-3) 916fb216, review dispatched mem-review (standard, sonnet) on review-75e76afb..916fb216.diff
Task 6: fix round 4/5 (T10-4, 10 s per call) 519bfd04, review dispatched mem-review (standard, sonnet) on review-916fb216..519bfd04.diff
Task 7: fix round 2/5 916fb216 re-review clean; stays complete (commits ad76b626, 92334367, 916fb216)
Task 6: fix round 4/5 519bfd04 re-review clean; Minor being fixed: gather_all(failed=) (mem-b), recorded in pairs_error by Pairs.choose (mem-a)
Task 10: T10-6 committed 5ddaf66a (mem-b); T10-1 review dispatched mem-review (standard, sonnet) on f8324080 + 5ddaf66a
Task 11: mem-b started, BASE 5ddaf66a
Ruling: T11-1 the "left over" note names dream-file in board/dream_actions.py:368; mem-b changes that one line and its assertion with Task 11 — cost if wrong: none
Task 10: T10-1 (f8324080, 5ddaf66a) review clean; Minor (false refusal of a merge of live duplicates) sent to mem-b
mem-review swapped at 252K (checkpoint: all reviews done)
Task 11: DONE_WITH_CONCERNS b9982ad2; follow-up line in dream_actions.py:368 open (T11-1)
Task 11: review dispatched mem-review (standard, sonnet) on review-749a5e84..b9982ad2.diff
Task 10: fix round 1/5 committed 1cddc21b, 75e76afb, 5da40842, 749a5e84; still to come (mem-a): held=, failed= with all errors in pairs_error; review after held=
Task 8: fix round 2/5 committed a0464111, review dispatched mem-review (standard, sonnet) on review-b9982ad2..a0464111.diff
Task 12: dispatched mem-a (standard, sonnet) after those; BASE is in its report
Task 11: review 1 (b9982ad2): spec ❌ on AC 1, 1 Important, 3 Minor; fix round 1/5 sent to mem-b
Ruling: T11-2 the settled lines start near the entries' first difference, ref ~40 (end kept), quote ~25, the block sized from the real room (replaces the brief's 330/1300 numbers; 1,900 stays) — the kept and the superseded text looked identical — cost if wrong: layout only, full texts are attached
Task 11: Minor 3 (a masked entry shows as "*") accepted
Task 8: complete (commits f65b78e2, 3a3a8be0, a0464111, review clean)
Task 6: gather_all(failed=) committed 879ab15e (mem-b); to be reviewed with the Task 10 batch
Task 10: 589fa3ba (held=), e18e6c0c (failed=) committed; fix round 1/5 review dispatched mem-review (standard, sonnet) on review-task-10-round-1.diff (7 commits, with 879ab15e of Task 6)
Task 10: a17aa9a5 (pairs_error at most 1,000 characters) added to the review batch; mem-a started Task 12
Task 10: fix round 1/5 re-review clean at e18e6c0c (task-10-review-r1.md); left: a17aa9a5 and 35f4b615 (T10-1 false refusal, mem-b), sent to mem-review
Task 6: complete (…4e5dbc97, 519bfd04, 879ab15e, review clean)
Task 6: minor for the final review: gather_all's deadline breaks print nothing, so a pair that always uses up the 120 s is named nowhere (one stderr line)
Task 10: accepted: a gathering error on a skipped night reaches only stderr
Task 10: complete (4aeb74b4, 1cddc21b, 75e76afb, 5da40842, 749a5e84, 589fa3ba, e18e6c0c, a17aa9a5; T10-1: f8324080, 5ddaf66a, 35f4b615; review clean)
Task 11: fe49d643 (T11-1 "left over" line) committed; to be reviewed with fix round 1 (T11-2)
Task 11: fix round 1/5 committed 33ff75ba (T11-2) + fe49d643, review dispatched mem-review (standard, sonnet) on the package 35f4b615/a17aa9a5..33ff75ba
Ruling: T11-3 the pair id is in every settled line, the reopen command once in the block's header — repeating it costs ~50 characters a line — cost if wrong: layout only
Task 13: dispatched mem-e2e (standard, sonnet; fresh, mem-b is at 52% context)
Task 11: fix round 1/5 re-review clean (task-11-review-r1.md); round 2 sent to mem-b: Minor, transcript entries left out silently with 8 long pairs (floor 170, "and N more" line)
Task 12: DONE cd0af6a8 (BASE a17aa9a5), review dispatched mem-review (standard, sonnet) on review-33ff75ba..cd0af6a8.diff
Task 12: review clean (task-12-review.md), 1 Minor (three wordings in claude/orchestrator.md) sent to mem-a
Task 12: fix round 1/5 8b683c51 (wording), re-review goes with the last Task 11 commit
Task 11: fix round 2/5 committed 058d9275; review dispatched mem-review (standard, sonnet) with 8b683c51 of Task 12 on review-cd0af6a8..058d9275.diff
Task 12: complete (cd0af6a8, 8b683c51, review clean)
Task 11: fix round 2/5 058d9275: Minor fixed, but a new crash without transcripts and with no room; round 3 (one-line guard) sent to mem-b
Task 11: fix round 3/5 (small) fd4f80c6, re-review dispatched mem-review (standard, sonnet)
Task 11: complete (b9982ad2, fe49d643, 33ff75ba, 058d9275, fd4f80c6, review clean)
Task 13: DONE 3fac5323 (BASE cd0af6a8), review dispatched mem-review (standard, sonnet) on review-fd4f80c6..3fac5323.diff; Task 14 checks started by the lead on 3fac5323
Task 14: covering tests green on 3fac5323: python 395 OK + part b (t14-b.log), node 54/54, context_inject and context_cli ALL PASS; both format searches repeated (210 and 154 lines), every new line in a file of this plan
Task 14: all.zsh --tier fast ALL PASS on 3fac5323
Task 13: complete (3fac5323, review clean)
Final review: dispatched mem-final (session level, opus) on review-66d1248f..3fac5323.diff
Final review: merge with fixes, 0 Critical, 3 Important, 7 Minor (final-review.md); one fix wave to mem-a (standard, sonnet), FIX_BASE 0c9500b7
Ruling: F-1 the fix wave takes I1, I2, I3, Minors 1, 2, 5, 6 and the Task 6 stderr line — small, and all before settling is ever on — cost if wrong: a few more questions to the user instead of a settlement
Ruling: F-2 left: Minor 3 (a quote can be part of a line that says the opposite; gate 15 checks each settled pair by hand), Minor 4 (.pre-revert copies are never pruned, older than this branch), Minor 7 (only tonight's proposals are filed: goes into the PR text), and the other deferred minors as final-review.md judges them — cost if wrong: a rare wrong settlement that dream-reopen undoes
Final fix wave: 325827c8 (I1), 040a6257 (I2), 3cccb3af (I3), 789fd231, a00eb8e2, beb34ed4; re-review dispatched mem-rereview (standard, sonnet) on review-0c9500b7..beb34ed4.diff; mem-a closed at 250K
Final fix wave re-review (final-fix-review.md): I2, I3, Minors 1, 5, 6, stderr addressed; I1 not (the night's own model can reword a confirmed entry without src and so unprotect it), Minor 2 partly
Ruling: F-3 one more small follow-up instead of parking: the reviewer's tried patch for I1, Minor 2 and the Decisions merge, plus the missing words — it is a user's answer that would be overruled, and most entries have no src — cost if wrong: one extra review round beyond the single fix wave
Ruling: F-4 left: a stop between the writes of an answer and the save of pairs.json makes that tap protect nothing (tiny window; dream-reopen repairs it) — cost if wrong: one confirmed entry can be settled against
Final follow-up: dispatched mem-fix (standard, sonnet), FIX_BASE beb34ed4
Final follow-up: 1fd82a88, 7030f9a1, 497c18f1, efd25499; review dispatched mem-rereview (standard, sonnet) on review-beb34ed4..efd25499.diff
Ruling: F-5 "per user:" may lose its protection ("per the user:" keeps it) — it usually means "for each user" — cost if wrong: one entry worded that way can be settled against
Ruling: F-6 left: dream-reopen of a reworded "Both are true" note without src says "the entry is gone" — cost: a question instead of a settlement
Final follow-up: re-review clean (final-followup-review.md); 2 Minors left (a note under 60 characters re-dated by hand and then reworded loses protection, none live; a few more word forms)
Task 14: push and PR next; the workspace stays until gate 15 is done
Task 15: gate closed 2026-12-31: runs 20261231-1645 and 20261231-1649, 2 pairs settled, both right by hand; undo tested; t3szl5 answered by the user; dream.settle created after the user's yes. Report: docs/superpowers/reports/2026-12-31-memory-self-resolve-live-run.md
