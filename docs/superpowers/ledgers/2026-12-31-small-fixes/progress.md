# SDD ledger — plan: docs/superpowers/plans/2026-12-31-small-fixes.md
Pre-flight (from the planner's fresh-clone dry run in plan order, .claude/reports/2026-12-31-plan-small-fixes.md):
| Pair | Shared | Found |
|---|---|---|
| 1-2 | engine/lib/desk/index.js, desk_core.test.js | same lane, 2 after 1; patches generated in that order |
| 2-7 | tools/tests/test_desk_e2e.zsh | 2 changes the card count, 7 removes the last block; 7 blocked by 2 and 6 |
| other pairs | none | no shared file |
| Task | Text against itself |
|---|---|
| 1-9 | patch applies, touches exactly its declared files; Verify green in the dry run (2, 7, 8 by the second planner, the rest by the first) |
Ruling: one implementer per lane carries its tasks in order without a stop; reviews are batched per lane, Task 6 (token code) and Task 9 (rules) get their own verdict section — all patches are generated and dry-run — a fix would touch a later task's base
BASE 3e4d5929
Task 1: dispatched fix-engine (mechanical, haiku), BASE 3e4d5929; then Task 2, Task 3
Task 2: dispatched fix-engine (mechanical, haiku)
Task 3: dispatched fix-engine (mechanical, haiku)
Task 4: dispatched fix-board (mechanical, haiku), BASE 3e4d5929; then 5 to 9
Task 5: dispatched fix-board (mechanical, haiku)
Task 6: dispatched fix-board (mechanical, haiku)
Task 7: dispatched fix-board (mechanical, haiku), after Task 2
Task 8: dispatched fix-board (mechanical, haiku)
Task 9: dispatched fix-board (mechanical, haiku)
Tasks 1-9 implemented: bece721b, 89ede474, 78e7a1bf, a5c1aede, ecbfb694, 57bf6f9b, ba5521f8, ea06db0a, 22aa7a8c; 1, 2, 4-9 equal their planned patches line for line (checked by the lead)
Batch 1-9: review dispatched ops-review (standard, sonnet) on one package per commit
Fast tier on 78e7a1bf: ALL PASS 21 jobs, rc 0 (fast-tier.md)
Batch 1-9: reviewed together (9 tasks), all spec compliant and approved; Task 6 and Task 9 with their own verdicts
Task 2: minor (deferred): engine/lib/desk/index.js:256 closes a Confirm card with "✅ confirmed" before actions.run, so a refused action leaves a green card above the refusal
Task 3: minor (deferred): engine/lib/threads/deliver.js:164 a message handed over by the old code and unproven at the engine restart never enters log.md (one-time, stated in the brief)
Task 1: complete (commit bece721b, review clean)
Task 2: complete (commit 89ede474, review clean)
Task 3: complete (commit 78e7a1bf, review clean)
Task 4: complete (commit a5c1aede, review clean)
Task 5: complete (commit ecbfb694, review clean)
Task 6: complete (commit 57bf6f9b, review clean)
Task 7: complete (commit ba5521f8, review clean)
Task 8: complete (commit ea06db0a, review clean)
Task 9: complete (commit 22aa7a8c, review clean)
Final review: dispatched final-review (session level, opus)
Final review: ready to merge; 0 Critical, 0 Important, 4 Minor (final-review.md)
Ruling: findings 1 (a typed answer leaves the question card's buttons) and 2 (green card above a refusal) are fixed before the PR — spec item 6 says an answered option card is edited, and both sit on one line — about 15 minutes; undo by reverting one commit
Ruling: findings 3 (one-time log gap at the switch) and 4 (hand-written draft rows; the real captures give the right answer) stay as they are — no user effect after the first restart — a missing log line for a message in flight
Ruling: the "Declined to judge" list stands as written — the spec leaves each point out — none
Final fix wave: dispatched fix-cards (standard, sonnet), BASE 78e7a1bf
Final fix wave: bc158d8b (381+143 engine tests, e2e ALL PASS). Scoped re-review dispatched ops-review (standard, sonnet) on review-78e7a1bf..bc158d8b.diff
Final fix wave: re-review clean, both findings addressed (bc158d8b); fast tier ALL PASS 21 jobs, rc 0
Final: minor (deferred): a question answered in the terminal still keeps its card's buttons; a typed answer to a lead ask has no test
