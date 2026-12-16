# SDD ledger — plan: docs/superpowers/plans/2026-12-11-leaner-first-turn.md
Spec: docs/superpowers/specs/2026-12-11-leaner-first-turn-design.md. Branch leaner-first-turn, base 94bd3994 (plan commit 7a6b915a).
Preflight:
| pair/task | shared | finding |
| T2/T3/T4/T5 | claude/orchestrator.md | disjoint sections (Models; trigger list + 2 deleted sections; Controlling; Discord); T4/T5 trigger lines insert after T3's; sequential order holds |
| T3/T4/T5 | tools/tests/test_lead_rules.zsh | T3 creates, T4/T5 append before tt_done; consistent |
| T5/T2 | orchestrator.md size | T5's <=13700 bytes was measured with T2's 3 added Models lines; consistent |
| T1/T7/T8 | notes file | T1 creates, T7/T8 add sections; consistent |
| T6 | protected.txt, scout_draft.py, discover.md, test | self-consistent; test before edit |
| T7 | main launcher | must run before merge; main's orchestrator.md still old (checked at dispatch) |
| T8 | leadOnly | lead runs it after merge (live ~/.claude/agents) |
Ruling: T8 runs lead-side after the PR merges, not in the task loop — leadOnly, changes ~/.claude — cost if wrong: teammate saving unmeasured until then.
Ruling: no shared-context additions between T7's before and after runs — crossplan 2026-12-11-2 relation — cost if wrong: a blurred delta.
Task 1: dispatched lft-probe (standard, sonnet), BASE 7a6b915a
Task 2: dispatched lft-agents (mechanical, haiku), BASE 7a6b915a
Task 6: dispatched lft-protect (mechanical, haiku), BASE 7a6b915a (parallel: files disjoint from T1/T2)
Task 2: green check passed (verify ALL PASS rc=0 in report)
Task 2: review dispatched lft-rev2 (standard, sonnet) on review-7a6b915a..5328525d.diff
Ruling: Task 6 also updates test_protected_file's glob count 22->25 — plan gap surfaced by Task 2's fast-tier run — cost if wrong: none.
Task 1: report in (1f7b1087, Verdict: no switch); Chrome probe rerun requested (launcher strips CLAUDE_CODE_* vars, planner's probe may be void)
Task 6: bounced 1/2 (no fast-tier output in report)
Ruling: Task 6 protected.txt lines go after engine-queue/** not at file end — Step 2 names that insertion point and test_protected_file pins g[-1] — cost if wrong: none.
Task 2: complete (commits 7a6b915..5328525, review clean; 1 plan-mandated Important -> Task 2b)
Ruling: Task 2b: worker.md teammate section says Agent-less teammates skip requesting-code-review — spec goal 2 denies Agent; SDD's lead review covers it — cost if wrong: one paragraph in a protected file.
Task 2b: dispatched lft-agents (mechanical, haiku), BASE 1f7b1087
Task 6: green check passed (verify OK rc 0; fast tier ALL PASS 17 rc 0)
Task 1: Chrome rerun -> adopt (43,595 vs 45,183; tools kept)
Ruling: spec item 1b adopted as Task 1b (session-settings.json env) — the spec's own probe condition is met; the planner's probe was void (launcher strips CLAUDE_CODE_*) — cost if wrong: Chrome usage guidance gone from the lead's prompt.
Task 1b: dispatched lft-probe (standard, sonnet)
Task 6: review dispatched lft-rev6 (standard, sonnet) on review-5328525d..f1f9975f.diff
Task 6: complete (commits 5328525..f1f9975, review clean)
Task 2b: green check passed (test_worker_rules ALL PASS exit 0; commit 2cb9eac9); review not yet dispatched (handoff)
Task 1: complete (commits 7a6b915..5cfb1d1, notes only; no review needed beyond its verify: probe records)
Task 1b: green check passed (test_session_settings ALL PASS rc 0; fast tier 18 ALL PASS; real run: chrome section False, tools True; commit 828b2bfd); review not yet dispatched (handoff)
Task 1b: review dispatched lft-rev1b (standard, sonnet) on review-2cb9eac9..828b2bfd.diff
Task 2b: review dispatched lft-rev2b (standard, sonnet) on review-5cfb1d1c..2cb9eac9.diff
Task 3: dispatched lft-rules (standard, sonnet), BASE 828b2bfd (parallel with 1b/2b reviews: read-only)
Task 1b: complete (commits 2cb9eac..828b2bf, review clean)
Task 2b: fix round 1/5 dispatched lft-fix2b (mechanical, haiku) for Minors 1,3,4,5 (worker.md scope "for its own work", test pins + tier fast)
Ruling: Task 2b Minor 2 (orchestrator.md never says the lead owns review outside SDD) parked — orchestrator.md is mid-edit by Task 3; the skill table's reviewer seat already implies it — cost if wrong: an Agent-less teammate outside SDD finishes without review.
Task 2b: fix round 1/5 (small, mechanical re-review) d89c655e; re-review dispatched lft-rerev2b (mechanical, haiku) on review-828b2bfd..d89c655e.diff
Ruling: Task 2b Minor 3 remainder (test does not pin "A teammate whose agent type has no `Agent` tool") parked — Minor, my fix brief did not ask for it — cost if wrong: that condition could be dropped without a test failing.
Task 2b: complete (commits 5cfb1d1..d89c655, 2 parked minors)
Task 3: green check passed (verify rc=0); concern queue-mode:71 stale "Not now" ref sent back to lft-rules before review
Task 3: fix-before-review 4fec9572 (queue-mode ref); review dispatched lft-rev3 (standard, sonnet) on review-d89c655e..4fec9572.diff
Task 3: fix round 1/5 sent to lft-rules (resume-lead trigger also on "continue a handoff"; review Minor 1)
Ruling: Task 3 Minor 2 (test pins only line 1 of each trigger bullet) parked — Minor — cost if wrong: a later edit to a bullet's continuation line goes untested.
Task 3: fix round 1/5 commits 3f7783e3, 57bc8bcf; re-review dispatched lft-rerev3 (standard, sonnet) on review-4fec9572..57bc8bcf.diff
Task 3: complete (commits d89c655..57bc8bc, 1 parked minor)
Task 4: dispatched lft-move (mechanical, haiku), BASE 57bc8bcf
Task 4: green check passed (test_lead_rules ALL PASS rc=0; fast tier 19 ALL PASS rc=0; commit f594e1ac); held for batch review with Task 5
Task 5: dispatched lft-discord (mechanical, haiku), BASE f594e1ac
Task 5: green check passed (test_lead_rules ALL PASS rc=0; fast tier rc=0; orchestrator.md 13,642 B; commit 900151f1)
Batch 4-5: review dispatched lft-rev45 (standard, sonnet) on review-57bc8bcf..900151f1.diff
Task 7: dispatched lft-ab (standard, sonnet), BASE 900151f1 (parallel with batch 4-5 review: files disjoint)
Batch 4-5: reviewed together (2 tasks); both spec ✅ approved, minors only
Task 4: fix round 1/5 sent to lft-move (trigger also before any shutdown_request; Minor 1)
Ruling: Task 5 Minors (paragraph unwrapped, 1 of 3 sentences pinned, report check count) parked — cosmetic/test strength — cost if wrong: an edit to the two unpinned sentences goes untested.
Task 5: complete (commits f594e1a..900151f, 3 parked minors)
Task 4: fix round 1/5 (small, mechanical re-review) da54757e; re-review dispatched lft-rerev4 (mechanical, haiku) on review-900151f1..da54757e.diff
Ruling: Task 4 re-review nit (trigger clause grammar) parked — wording only, reads correctly — cost if wrong: none.
Task 4: complete (commits 57bc8bc..da54757 excl. 900151f, review clean after round 1)
Task 7: green check passed (verify grep 3; commit d2fcaaf6; before 44,545 -> after 42,550, -1,995)
Task 7: review dispatched lft-rev7 (standard, sonnet) on review-da54757e..d2fcaaf6.diff
Task 7: fix round 1/5 sent to lft-ab (after: sha relabel da54757e; state goal 1a shortfall)
Ruling: Task 7 fix round 1 (6a2fc2eb, notes-only) re-reviewed inside the final whole-branch review, not by a separate seat — 13-line doc diff the final reviewer reads anyway — cost if wrong: a mislabelled notes line reaches main.
Task 7: complete (commits da54757..6a2fc2e, fix round 1 re-review folded into final review)
Final review: dispatched lft-final (session, opus) on review-94bd3994..6a2fc2eb.diff
Final review: lft-final stalled in a PreToolUse hook after sleep (no report); window killed, respawned as lft-final-2 (session, opus)
Final review: lft-final-2 verdict ready; 0 Critical, 0 Important, 6 Minor; Task 7 fixes confirmed
Ruling: final fix wave takes Minors 1, 2, 5 (cap 13700->14000; lead sentence on dispatching review for effort-* teammates; migrate glob adds medium-full) — Minor 1 would break S1 b's merge, 2 closes the parked T2b gap, 5 matters for Task 8 — cost if wrong: cap guards 300 bytes less of the cut.
Ruling: final Minors 3 (docs-* subagents not named as medium-full case), 4 (run Task 8 right after merge), 6 parked — 4 is already the plan's order; 3 is wording — cost if wrong: a docs-* fresh-eyes dispatch picks a tool-denied type.
Final fix wave: dispatched lft-finalfix (standard, sonnet), FIX_BASE 6a2fc2eb
Final fix wave: 71b43aac green (lead rules rc=0, fast tier rc=0, py 142 OK, install rc=0); re-review dispatched lft-rerevfinal (standard, sonnet) on review-6a2fc2eb..71b43aac.diff
Final fix wave: re-review lft-rerevfinal — Minors 1, 2, 5 addressed
Ruling: re-review nit (orchestrator.md:44 "effort-* type cannot start a reviewer" also reads on effort-medium-full) parked — no second fix wave; medium-full is the opt-in escape hatch the lead picks knowingly — cost if wrong: a lead dispatches review a medium-full teammate could have run itself.
