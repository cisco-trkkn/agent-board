# SDD ledger — plan: docs/superpowers/plans/2026-12-04-plan-quality-gates.md
Stale check: stale on runs.jsonl/tasks.jsonl only — Ruling: no refresh agent — plan reads those files live at Task 8/9 time, no plan text depends on them — costs a Task 8 rerun if wrong.
Ruling: Task 9 waits until engine-git-safety finishes (conflict in relations.json: its finish appends to runs/tasks.jsonl) — costs a delayed apply if wrong.
Preflight: table and 19 findings in preflight.md (F1-F19). Ruling: every proposed ruling there adopted as written — spec is authority — costs rework of the affected task if one is wrong.
Ruling: F3 widens Global Constraints' "Own files": fast-forwarded head → no target exclusion; head merged later → target ^1 of oldest first-parent main commit containing head; unmerged → ^main — spec goal 3 allows the equivalent — costs wrong recall on ~12 runs if wrong.
Task 1: dispatched impl1 (standard, sonnet), BASE 996bc0a
Task 3: dispatched impl3 (frontier, fable), BASE 996bc0a (parallel with Task 1: disjoint files)
Task 1: review dispatched rev1 (standard, sonnet) on review-996bc0a..ff167ab.diff
Task 1: complete (commits 996bc0a..ff167ab, review clean; 4 minors in task-1-review.md, deferred to final review)
Task 3: green check passed (verify rc 0 both commands; commit 2ce6afc)
Task 3: review dispatched rev3 (standard, sonnet) on review-6ad07a8..2ce6afc.diff
Task 2: dispatched impl2 (standard, sonnet), BASE 2ce6afc
Task 6: dispatched impl6 (standard, sonnet), BASE 2ce6afc (parallel with Task 2: disjoint files)
Task 2: green check passed (verify rc 0; commit f76c657)
Task 2: review dispatched rev2 (standard, sonnet) on review-task-2-f76c657.diff
Task 3: review rev3: spec ✅, quality needs fixes (1 Critical: real-state tests fail with no local main, as on PR CI; 1 Important: missing main silently gives no exclusion)
Task 3: minor (deferred): bare `main` ref ambiguous with a path/tag (closed by the full-ref fix if done)
Task 3: minor (deferred): facts.js created/append checks still use base..head, target hunks can count (plan-mandated)
Task 3: minor (deferred): `lines` includes target changes to shared files (brief-mandated)
Task 3: minor (deferred): case (a) counts other branches' commits in a fast-forwarded range with a merge (F3) — mention in Task 8 note
Task 3: minor (deferred): core.quotePath=false has no non-ASCII test
Task 3: minor (deferred): EXCLUDED declared twice (git.js, facts.js)
Ruling: Task 3 Important 1, a repo with neither refs/heads/main nor refs/remotes/origin/main keeps "no exclusion" with a test that pins it — no such repo is a target here — costs inflated counts in an odd clone if wrong.
Note: global constraint "Engine node tests do not run in CI" is stale — the engine job runs --suite engine.
Task 6: green check passed (verify rc 0; validate exit codes equal main's over 103 plans; commit 0c4c339)
Task 6: review dispatched rev6 (standard, sonnet) on review-task-6-0c4c339.diff
Task 6: minor (deferred): lettered task loses its letter in the warn line (plan-mandated)
Task 6: minor (deferred): non-string subject throws in splitLines (plan-mandated)
Task 6: minor (deferred): real-state test counts std with its own regex
Task 6: minor (deferred): META_RE and metadata parse copied from manifest.js (F16)
Task 6: minor (deferred): SUPPORT drops any clause containing check/doc/suite/wiring (plan-mandated)
Task 6: complete (commits 0c4c339, review clean; 5 minors in task-6-review.md)
Task 7: dispatched impl7 (mechanical, haiku), BASE f76c657
Task 7: green check passed (verify prints 2, rc 0; validate rc 0; commit 7570674)
Task 7: review dispatched rev7 (standard, sonnet) on review-task-7-7570674.diff (batch of one: Task 8 is standard)
Task 2: review rev2: spec ✅, quality needs fixes (Important 1: ` at <tier>/<model>` re-dispatch form parsed with no model → stale ledger model wins; Important 2 plan-mandated: hand-written fixtures)
Ruling: Task 2 Important 2 — not waived; the fix adds one test from the real queue-keep-awake ledger pair, which also covers Important 1 — spec goal 2 asks real ledgers be right — costs one test if wrong.
Task 2: minor (deferred): later dispatch with another owner and no model takes the earlier owner's model
Task 2: minor (deferred): ledger-won model_used is a short name; tokens/usd from the other model's rows
Task 7: minor (deferred): skill text promises a warn on any two joined clauses; SUPPORT filter suppresses clauses containing check/doc (plan-mandated, same as Task 6 minor 5)
Task 7: complete (commits 7570674, review clean; 1 minor)
Task 2: fix round 1/5 dispatched impl2 (resume); fix 3710e69; re-review dispatched rr2 (standard, sonnet) on rereview-task-2-r1.diff
Task 2: fix round 1/5 (3 addressed, 0 open; commits f76c657..3710e69)
Task 2: complete (commits f76c657, 3710e69; review clean after round 1; 2 minors)
Task 3: fix round 1/5 dispatched fix3 (frontier, fable; fresh, original gone); fix 48ca330; re-review dispatched rr3 (standard, sonnet) on rereview-task-3-r1.diff
Task 3: fix round 1/5 (3 addressed, 0 open; commits 2ce6afc..48ca330)
Task 3: complete (commits 2ce6afc, 48ca330; review clean after round 1; 5 minors)
Task 4: dispatched impl4 (standard, sonnet), BASE 3710e69
Task 3: minor (deferred): board/metrics.py still uses a bare `main` outside _own_target (rr3 note)
Task 4: green check passed (verify both parts OK, rc 0; scratch apply changed 2 lines; commit 3eac2f9; concern: ~11 min per pass over the live log)
Task 4: review dispatched rev4 (standard, sonnet) on review-task-4-3eac2f9.diff
Task 4: ⚠️ resolved: probe evidence complete in report; ~11.5 min per pass is not a spec defect — Ruling: Task 9 runs each recount pass via tmux-ctl run -t 2400 or a background job (4 passes ≈ 46 min) — costs a lost verdict if wrong.
Task 4: minor (deferred): declared-count guard runs only when a stored manifest exists
Task 4: minor (deferred): test does not discriminate F5 stored-plan rule from today's find_plan
Task 4: minor (deferred): hand-written run lines/manifests in tests (git repos are real)
Task 4: minor (deferred): --since/--until/--usage-db/--no-ingest silently ignored with --recount-touched
Task 4: minor (deferred): returned changes carry pseudo-field manifest.recall and unchanged touched_files
Task 4: complete (commits 3eac2f9, review clean; 5 minors)
Task 5: dispatched impl5 (standard, sonnet), BASE 3eac2f9
Ruling: Task 5 rederive takes 35+ min per pass (find_plan spawns git show per plan per branch per run line; pre-existing in the non-rederive path) — not a spec defect; Task 9 runs it as a background job; a find_plan cache goes to the final review as a candidate — costs a slow Task 9 if wrong.
Task 5: green check passed (verify 7 OK rc 0; metrics 168 OK; fast tier pass; commit d3dce4a)
Task 5: review dispatched rev5 (standard, sonnet) on review-task-5-d3dce4a.diff
Task 5: review rev5: spec ✅, quality needs fixes (Important 1: rederive matches task_id only, writes part-2 owners/models onto the execution-analytics part-1 run; Important 2: fixtures miss lines without model_source)
Ruling: Task 5 Important 1 (plan-mandated "matching task_id") — fix it: --rederive skips and names on stderr a run whose plan used to build differs from run["plan"]; the run is skipped, not repaired — spec anti-goal "never rewrite history with wrong data" outranks the plan's match rule — costs one run left unrederived if wrong.
Task 5: minor (deferred): test asserts an unreachable state (model_used set, owner null)
Task 5: fix round 1/5 dispatched impl5 (resume)
Task 5: fix e0cfa34; re-review dispatched rr5 (standard, sonnet) on rereview-task-5-r1.diff
Task 5: minor (deferred): plan guard skips runs with no recorded plan; a recorded plan with no plan found writes nothing silently
Task 5: fix round 1/5 (2 addressed, 0 open; commits d3dce4a..e0cfa34)
Task 5: complete (commits d3dce4a, e0cfa34; review clean after round 1; 2 minors)
Task 8: dispatched impl8 (standard, sonnet), BASE e0cfa34
Ruling: final whole-branch review starts on e0cfa34 while Task 8 (a note only, no code) runs — saves ~35 min — costs a second look at the note if it changes conclusions.
Final review: dispatched final-rev (session level, opus) on review-e347bf1..e0cfa34.diff
Final review: ready to merge (0 Critical, 0 Important, 2 minors; no deferred minor must be fixed before merge)
Ruling: --rederive has no dry run or backup; Task 9 records tasks.jsonl line count and shasum before it, undo = truncate to that count — append-only makes undo exact — costs a manual truncate if wrong.
Task 8: green check passed (verify prints 3, rc 0; both scratch passes rc 0; live logs unchanged; commit b74a653)
Task 8: review dispatched rev8 (standard, sonnet) on review-task-8-b74a653.diff
Ruling: Task 9 reads recount's full stdout (its skip lines go to stdout, not stderr), not `| tail -1`, and runs Step 2 as one background job with a log (~1 h) — costs hidden skips if wrong.
Task 8: minor (deferred): stall-watch recall 0.9412, not 1.0 — test_paneclass.py counts as an append violation (append-check uses base..head)
Task 8: minor (deferred): runtime sentence gives parallel timings; Task 9 block runs sequentially (~1 h) — covered by the Task 9 ruling
Task 8: minor (deferred): copied `| tail -1` hides recount's stdout skip lines — covered by the Task 9 ruling
Task 8: complete (commits b74a653, review clean; 2 minors)
Task 9: pending — lead-only after the PR merges and engine-git-safety finishes
