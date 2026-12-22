# SDD ledger — plan: docs/superpowers/plans/2026-12-21-s3-a-rule-migration.md
Spec: docs/superpowers/specs/2026-12-15-s3-thinking-threads-design.md (S3 a). Branch s3-a-rule-migration rebased onto 60065d2e; registry stale listed claude/jobs/*, job_rules.test.js but git diff e00daecb..60065d2e on them is empty.
Ruling: plan runs as written despite `stale` — no diff on the stale paths — costs a refresh skipped if registry knew something git does not.
Preflight:
| pair/task | shared | finding |
| T1 vs T2-9 | s3-inventory.md, test_s3_inventory.py DONE lines | serial appends; T1 makes skeleton, each later task adds a section + DONE line: ok, serial only |
| T2-9 vs T10-12 | rows name thinker/helper/lessons headings | T10-12 write the files the rows point to; test_every_home_is_valid resolves once files exist: ok |
| T10 vs T12 | thinker overflow re-homed to lessons | T10 may re-home rows; T12 writes lessons after: ok |
| T13 vs T10 | thinker.md size | estimate only, Measured: pending: ok (lead measures after merge) |
| T14 vs all | completeness switch | last; reads every section: ok |
| each task | self-consistency | one-source-per-task Verify with expected block count: read per task at dispatch |
Ruling: all tasks run serially — shared inventory file — no cost.
Task 1: dispatched impl1 (mechanical, haiku), BASE 3ed35219
Task 1: review dispatched rev1 (standard, sonnet) on review-3ed35219..8750079f.diff
Task 1: complete (commits 3ed3521..8750079, review clean)
Task 1: minor 7 (see task-1-review.md), not fixed
Task 2: dispatched impl2 (standard, sonnet), BASE 8750079f
Task 2: review dispatched rev2 (standard, sonnet) on review-8750079f..e4ed00e6.diff
Task 2: minor (deferred): 5 minors in task-2-review.md
Task 2: fix round 1/5 dispatched to impl2 (4 Important: tier rows obsolete, :76 table parts unhomed, :12/:13 no replacing mechanism, :171 obsolete), FIX_BASE e4ed00e6
Task 2: fix round 1 re-review dispatched rerev2 (standard, sonnet) on review-e4ed00e6..dca4398c.diff
Task 2: fix round 1/5 (4 addressed, 0 open; commits e4ed00e..dca4398)
Task 2: minor (deferred): :76 row no longer mentions the handoff-guard disarm (Skill call disarms superpowers' handoff guard) — final review to check it has a home
Task 2: complete (commits 8750079..dca4398, review clean after 1 fix round)
Task 3: dispatched impl3 (standard, sonnet), BASE dca4398c
Task 3: review dispatched rev3 (standard, sonnet) on review-dca4398c..04de6881.diff
Task 3: minor (deferred): 5 minors in task-3-review.md
Ruling: Task 3 line 45's 'type only into windows you started' part gets a lessons § Teams and tmux home — implementer flagged it dropped; nothing is dropped — costs one cell edit if wrong
Task 3: fix round 1/5 dispatched to impl3 (2 Important: :126 shutdown -> helper, :16 verification part -> helper § Final message; + :45 ruling), FIX_BASE 04de6881
Task 3: minor (deferred) for Task 11: worker.md:58 pkill and :63 Google-auth rows are thinker-only; helper.md should carry them too
Task 3: fix round 1 re-review dispatched rerev3 (standard, sonnet) on review-04de6881..fbf6dc53.diff
Task 3: minor (deferred) for Task 11: worker.md:117 'file first, messages arrive late' part needs helper § Report by message
Task 3: fix round 1/5 (3 addressed, 0 open; commits 04de688..fbf6dc5)
Task 3: complete (commits dca4398..fbf6dc5, review clean after 1 fix round)
Task 4: dispatched impl4 (standard, sonnet), BASE fbf6dc53
Task 4: review dispatched rev4 (standard, sonnet) on review-fbf6dc53..d0aaabfe.diff
Task 4: Ruling: rev4 Important (handoff:23-30 respawn rows should be obsolete) — kept as skill:handoff § Teammate mode: the engine watchdog's rule 5 line still tells the lead to run agent-board:handoff teammate <name> (engine-queue/SKILL.md:42), so the mechanism is live, not replaced — costs a re-home in S3 c if threads drop teammate swaps
Task 4: minor (deferred): 3 minors in task-4-review.md
Task 4: complete (commits fbf6dc5..d0aaabf, 1 Important ruled, 0 open)
Task 5: dispatched impl5 (standard, sonnet), BASE d0aaabfe
Task 5: review dispatched rev5 (standard, sonnet) on review-d0aaabfe..29fc05b3.diff
Task 5: minor (deferred): 3 minors in task-5-review.md
Task 5: complete (commits d0aaabf..29fc05b, review clean)
Task 6: dispatched impl6 (standard, sonnet), BASE 29fc05b3
Task 6: review dispatched rev6 (standard, sonnet) on review-29fc05b3..c930aee5.diff
Task 6: minor (deferred): 3 minors in task-6-review.md
Task 6: fix round 1/5 dispatched to impl6 (3 Important: incident rules obsolete — pinned merge approval, metadata/modelTier gate, failed-spec permission-prompt clause), FIX_BASE c930aee5
Ruling: Task 6 minors :240 (obsolete without mechanism) and the wrong desk/actions.js citation join fix round 1 — same rule Task 2 treated as Important — costs one extra edit
Task 6: fix round 1 re-review dispatched rerev6 (standard, sonnet) on review-c930aee5..a0b471f6.diff
Task 6: fix round 1/5 (5 addressed, 0 open; commits c930aee..a0b471f)
Task 6: minor (deferred): :49 has an open: clause inside an obsolete cell — Task 14 should list it with the open rows
Task 6: complete (commits 29fc05b..a0b471f, review clean after 1 fix round)
Task 7: dispatched impl7 (standard, sonnet), BASE a0b471f6
Task 6: minor (deferred) for final review: engine paths cited by obsolete rows (e.g. panes.js, wake.js) were only ls-checked, not grepped for the behaviour
Task 7: review dispatched rev7 (standard, sonnet) on review-a0b471f6..9d2c15de.diff
Task 7: minor (deferred): 6 minors in task-7-review.md
Task 7: fix round 1/5 dispatched to impl7 (2 Important: resume-lead:11 open: hides live parts; engine-queue:27/28 Encodes 16f240ff), FIX_BASE 9d2c15de
Task 7: fix round 1 re-review dispatched rerev7 (standard, sonnet) on review-9d2c15de..73b179bc.diff
Task 7: note for Task 14: resume-lead:11's respawn part is open: only inside its Rule cell (Home is lessons); the open-items list must include open parts named in Rule cells, also Task 6 :49
Task 7: fix round 1/5 (1 addressed, 1 open — resume-lead:11 respawn marker and awake-on part unhomed; commits 9d2c15d..73b179b)
Ruling: resume-lead:11 respawn part = obsolete because S3 b spec's reopen — plan's obsolete grammar allows a spec as the replacing decision — costs a re-home if S3 b drops reopen
Task 7: fix round 2/5 dispatched to impl7, FIX_BASE 73b179bc
Task 7: fix round 2 re-review dispatched rerev7b (standard, sonnet) on review-73b179bc..379a6cc4.diff
Task 7: fix round 2/5 (1 addressed, 0 open; commits 73b179b..379a6cc)
Task 7: minor (deferred): 3 minors in task-7-rereview-2.md (awake on only in queue-mode)
Task 7: complete (commits a0b471f..379a6cc, review clean after 2 fix rounds)
Task 8: dispatched impl8 (standard, sonnet), BASE 379a6cc4
Task 8: review dispatched rev8 (standard, sonnet) on review-379a6cc4..7594f5ce.diff
Task 8: minor (deferred): 5 minors in task-8-review.md
Task 8: complete (commits 379a6cc..7594f5c, review clean)
Task 9: dispatched impl9 (standard, sonnet), BASE 7594f5ce
Task 9: review dispatched rev9 (standard, sonnet) on review-7594f5ce..41e47e99.diff
Task 9: minor (deferred): 3 minors in task-9-review.md
Task 9: complete (commits 7594f5c..41e47e9, review clean)
Task 10: dispatched impl10 (standard, sonnet), BASE 41e47e99
Task 10: review dispatched rev10 (standard, sonnet) on review-41e47e99..4331d5ea.diff
Task 10: minor (deferred) for final review: the 160-char Rule cap is not enforced by the test (a 267-char cell passed); check for over-long Rule cells
Task 10: minor (deferred): 6 minors in task-10-review.md
Task 10: fix round 1/5 dispatched to impl10 (2 Important: orchestrator.md:20 handoff rule absent; never push to main absent from Hands off; + the one >160 Rule cell), FIX_BASE 4331d5ea
Task 10: fix round 1 continued by impl10b (standard, sonnet) after the lead handoff: impl10 left the fix uncommitted, no fix report; FIX_BASE stays 4331d5ea
Task 10: re-review 1 dispatched rerev10 (standard, sonnet) on review-4331d5ea..c539c6dc.diff
Task 10: complete (commits 41e47e9..c539c6d, review clean)
Task 11: dispatched impl11 (standard, sonnet), BASE c539c6dc
Task 11: review dispatched rev11 (standard, sonnet) on review-c539c6dc..1e5e7a87.diff
Task 11: minor (deferred): helper.md:9 "Never move HEAD" has no helper § source row (harmless)
Task 11: fix round 1/5 dispatched to impl11 (3 Important: report-file rule contradicts itself; last-paragraph check lost cases; rule 3 weakened; + Minor 1 folded in), FIX_BASE 1e5e7a87
Task 11: re-review 1 dispatched to rev11 (standard, sonnet) on review-1e5e7a87..eaf8737e.diff
Task 11: fix round 1/5 (4 addressed, 0 open; commits 1e5e7a8..eaf8737)
Task 11: complete (commits c539c6d..eaf8737, review clean)
Task 12: dispatched impl12 (standard, sonnet), BASE eaf8737e
Task 12: review dispatched rev12 (standard, sonnet) on review-eaf8737e..637039e7.diff
Task 12: review ✅ approved, 0 Critical/Important in the diff; minors (deferred, for S3 c): SKILL.md:26 points at orchestrator.md rules 1-5 (dangles after S3 c; rows :112, :171, worker:100 worth a second look); SKILL.md:8 "each rule guards against a failure" overstated
Task 12: Ruling: inventory row orchestrator.md:76 names homes for only part of its table and receiving-code-review has none; fixed now by impl12, not in Task 14 — a homed row is deleted in S3 c — cost if wrong: one extra lessons bullet
Task 12: fix round 1/5 dispatched to impl12 (orchestrator.md:76 parts, receiving-code-review bullet, Minor 1), FIX_BASE 637039e7
Task 12: re-review 1 dispatched to rev12 (standard, sonnet) on review-637039e7..f93b7cc6.diff
Task 12: open part for Task 14's list and the user: who plans a runbook or migration ("other multi-step work"); and thinker.md's "the engine plans" is true only once S3 b adds a planning job
Task 12: fix round 1/5 (2 addressed, 0 open; commits 637039e..f93b7cc)
Task 12: minor (deferred): engine implement/fix jobs are unlikely to load the lessons skill, so its receiving-code-review bullet may not reach them; claude/jobs/ is pinned, so for S3 b/c
Task 12: complete (commits eaf8737..f93b7cc, review clean)
Task 13: dispatched impl13 (standard, sonnet), BASE f93b7cc6
Task 13: review dispatched rev13 (standard, sonnet) on review-f93b7cc6..15794cda.diff
Task 13: Ruling: plan Step 4's measuring command (thinker file only) replaced by one with the lead's own flags — without the plugin and settings the reading is not comparable with the 47,657 baseline — cost if wrong: one doc line
Task 13: fix round 1/5 dispatched to impl13 (1 Important: measuring command not comparable; + 4 Minors folded in), FIX_BASE 15794cda
Task 13: re-review 1 dispatched to rev13 (standard, sonnet) on review-15794cda..6a4420d5.diff
Task 13: fix round 1/5 (5 addressed, 0 open; commits 15794cd..6a4420d)
Task 13: complete (commits f93b7cc..6a4420d, review clean)
Task 14: dispatched impl14 (standard, sonnet), BASE 6a4420d5
Task 14: review dispatched rev14 (standard, sonnet) on review-6a4420d5..01fb297f.diff
Task 14: Ruling: rows orchestrator:96, queue-mode:57, orchestrator:132 (obsolete) are re-opened part by part and their live parts go into thinker.md — a thinker still picks tiers, starts the queue and briefs helpers — cost if wrong: a few lines in thinker.md
Task 14: fix round 1/5 dispatched to impl14 (7 Important: wrong engine facts in rows behind questions 6, 7, 8 and the permission-prompt part; 3 obsolete rows with a live part; + 2 Minors folded in; + recheck of every open row), FIX_BASE 01fb297f
Task 14: fix round 1 extended: Startup measurement figures recomputed after thinker.md grew to 7053 bytes (same round, before the re-review)
Task 14: re-review 1 dispatched to rev14 (standard, sonnet) on review-01fb297f..ff279ff6.diff
Task 14: fix round 1/5 (8 addressed, 1 open — finding 6: queueing steps always pick the lead runner; new: 1 Critical, 1 Important, 1 Minor; commits 01fb297..ff279ff)
Task 14: Ruling: a thinker queues with `--config engine-c1` alone, not the two-config split — a single spec always got the first config — cost if wrong: thinker specs are not split between runners; K2's engine-c2 changes the name later
Task 14: fix round 2/5 dispatched to impl14 (C1, N1, N2), FIX_BASE ff279ff6
Task 14: fix round 2 committed 618e26d6; re-review 2 NOT yet dispatched (lead handoff): brief rerev-14b.md, package review-ff279ff6..618e26d6.diff
Task 14: review dispatched rev14b (standard, sonnet) on review-ff279ff6..618e26d6.diff
Task 14: fix round 2/5 (3 addressed, 0 open; commits ff279ff..618e26d)
Task 14: minor (deferred): the end of the two-config split is only in row 57's Rule cell, not in the Summary; a gated spec's lead run would be labelled engine-c1 by metrics record (board/metrics.py:989-990); see task-14-rereview-2.md
Task 14: complete (commits 6a4420d..618e26d, review clean)
Final review: dispatched final-rev (session level) on review-60065d2e..618e26d6.diff
Final review: with fixes (0 Critical, 5 Important, 8 Minor), final-review.md
Final review: Ruling: the 54 rows homed in skill:handoff stay, and the conflict with S3 c's delete list becomes a question for the user (reopens the Task 4 ruling) — only the user can decide whether that skill survives — cost if wrong: re-homing 54 rows in S3 c
Final review: Ruling: rules missing from thinker.md are added even if the startup estimate then passes 40,000 tokens — a lost rule costs more than a trim — cost if wrong: S3 b must trim more
Final review: fix wave dispatched fixfinal (standard, sonnet), FIX_BASE 618e26d6
Final review: fix wave done (commit f9b8b9b4, 13 findings applied, green); re-review dispatched rerevfinal (standard, sonnet) on review-618e26d6..f9b8b9b4.diff
Final review: minor (deferred, S3 b): a park summary written under the handoffs directory arms the relay Stop guard (claude/plugin/scripts/handoff-arm.sh) and matches the "recent handoff" lookup; S3 b needs another directory or a mark clear
Final review: re-review of 618e26d..f9b8b9b: 13 addressed; 3 Important and 3 Minor new (N1-N6), final-rereview.md
Final review: Ruling: N1-N6 are applied word for word from the reviewer's replacement text, as a patch after the one allowed fix wave, and the lead checks the diff against that text instead of a second re-review — the user decides from these questions, so known wrong facts must not reach them — cost if wrong: a wording error in the inventory or thinker.md that no second reviewer saw
Final review: patch dispatched patch1 (mechanical, haiku), BASE f9b8b9b4
Final review: complete (patch fc25dd3c; the lead checked all six texts are in place word for word and no stale startup figure is left)
