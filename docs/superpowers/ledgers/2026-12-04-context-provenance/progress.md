# SDD ledger — plan: docs/superpowers/plans/2026-12-04-context-provenance.md
Spec: docs/superpowers/specs/2026-12-04-context-provenance-design.md (reachable). Stale check: fresh (main a0e23416).
## Pre-flight
| pair/task | produces → consumes | finding |
| T1→T2,T4 | redact.redact_text | agree |
| T2→T3,T4 | context_sources.capture/make_record/append/load/excerpt_at/REF_FORMS | agree (T4 uses excerpt_at) |
| T3→T4 | context.with_id, ids_of | agree; T4 runs after T3 |
| T3,T6 | bin/tmux-ctl (context) case vs new handoff-state) case | disjoint cases; sequential |
| T6→T7 | handoff-state command named in handoff SKILL.md | agree |
| T1 | test rows vs patterns order (JSON, Authorization, prose before run-watch) | self-consistent |
| T2 | tests vs signatures | self-consistent |
| T3 | tests vs CLI (--internal suppressed) | self-consistent |
| T4 | tests vs dream_check/dream changes | test_dropped_id_fails accepts either message: ok |
| T5 | tests vs strip-before-cap | self-consistent |
| T6 | test fake ctl vs ctl() calls | self-consistent |
| T7 | doc-only | lead adds tmux-orchestrator SKILL.md:40 (see ruling) |
| T8 | test-only; tmux-ctl run tests cwd = main checkout | ruling below |
Ruling: Task 7 also edits claude/plugin/skills/tmux-orchestrator/SKILL.md:40 (context add example gains --source) — handoff instruction; else the skill shows a refused command — costs one extra doc line if wrong.
Ruling: accept planner assumption A9 (# tier: fast headers on test_redact.py and test_context_sources.py) — handoff instruction — a slow header fails CI fast gate; plan says drop it if >2 s.
Ruling: Task 8 suite runs via tmux-ctl run wrap "(cd <worktree> && …); echo rc=$?" — tests window cwd is main — else main is tested silently.
Task 1: dispatched impl1 (mechanical, haiku), BASE b361730a
Ruling: Authorization pattern keeps the scheme (Authorization: Bearer ***); test_redact rows adjusted, watch test untouched — run watch output stays as on main; brief table conflicted with test_watch_runs_fixes — cost if wrong: scheme name shown, never the secret.
Ruling: test_redact quoted-Bearer row expects the closing quote swallowed (as main run-watch Bearer entry does) — Bearer entry stays verbatim per plan — cost if wrong: cosmetic quote loss in redacted text.
Task 1: review dispatched rev1 (standard, sonnet) on review-b361730a..fef438b5.diff
Task 1: review rev1: spec ✅, quality needs fixes (0C/1I/5M)
Ruling: Task 1 Important (plan-mandated pattern): an unlisted Authorization scheme leaks its secret — spec Redaction constraint wins over the plan's pattern; adopt rev1's pattern (rest of the line after the optional scheme) plus one unlisted-scheme row — cost if wrong: over-redaction of text after the header on that line.
Task 1: minor (deferred): test_redact.py:36 Authorization mutation comment false (only the Basic row fails)
Task 1: minor (deferred): test_redact.py:38 PEM mutation comment false (removing the PEM pass breaks it)
Task 1: minor (deferred): redact.py coverage gaps for secret shapes outside the brief rows (see task-1-review.rev1.md M3)
Task 1: minor (deferred): prose pattern over-redacts a path value after token:
Task 1: minor (deferred): prose pattern quadratic on 'token=' x5000 (excerpts are line-capped)
Task 1: fix round 1/5 (1 addressed, 1 open — new I2: quoted Bearer value leaks (regression vs main, from fef438b5); commits fef438b5..4ec9fa45)
Task 1: fix round 2/5 (1 addressed, 0 open; commits 4ec9fa45..e5493101)
Task 1: minor (deferred): quoted values after Basic/token/lowercase bearer/unlisted schemes still show (as on main)
Task 1: minor (deferred): test_redact mutation comment still says "the two Authorization: rows"
Task 1: complete (commits b361730a..e5493101, review clean)
Task 2: dispatched impl2 (standard, sonnet), BASE e5493101
Ruling: Task 2 PEM gap (report line inside a key block stored raw) — add redact.mask_pem_lines (line-preserving) applied to the whole file before excerpt_at; Task 4 reuses it — spec Redaction constraint — cost if wrong: one extra helper.
Ruling: drop # tier: fast from test_context_sources.py (1/6 strict runs at 2.14 s) — plan A9's own fallback — cost if wrong: file runs only in the full tier.
Task 2: review dispatched rev2 (standard, sonnet) on review-e5493101..4779bb2a.diff
Task 2: review rev2: spec ✅, quality approved (0C/0I/6M); ⚠️ lock callers → Task 3 dispatch, mask_pem_lines call → Task 4 dispatch
Task 2: minor (deferred): mask_pem_lines masks to EOF after a line that only mentions a BEGIN marker (fails safe)
Task 2: minor (deferred): masked lines lose indentation, so a bullet continuation stops at a key block
Task 2: minor (deferred): transcript open() OSError not turned into ValueError
Task 2: minor (deferred): git show return codes ignored in commit capture
Task 2: minor (deferred): empty text block plus tool_result skips the fallback
Task 2: minor (deferred): recall_text indexes kind/ref/added_at that load does not require
Task 2: complete (commits e5493101..4779bb2a, review clean)
Task 3: dispatched impl3 (standard, sonnet), BASE 4779bb2a
Ruling: impl3 adds --internal to test_dream.py:410 (context.py add without --source) in Task 3 — keeps each commit green; Task 4 not started — cost if wrong: none.
Note: main fast-forwarded to 6820480b (user, 2026-12-11) — main changed claude/worker.md (+2), Task 7 also edits it: rebase/merge main before finishing.
Ruling: context lint names malformed src lines ('malformed src: <60>', rc 1), added in Task 3 — plan Review Focus 1 wants it and no task implemented it — cost if wrong: one extra lint message.
Note: test_metrics_append::test_append_refuses_stage1_kinds failed once in impl3's full board run, passes alone — likely flaky/unrelated; recheck in Task 8.
Task 3: review dispatched rev3 (standard, sonnet) on review-4779bb2a..c38c2429.diff
Task 3: review rev3: spec ❌, quality needs fixes (0C/2I/2M); writer lock verified
Ruling: Task 3 I1 (plan-mandated with_id after first date): anchor the entry date as the date followed only by an optional src group and archive/stale suffixes to end of line — Entry grammar constraint wins over the plan's re.search — cost if wrong: none.
Ruling: Task 3 I2: malformed = any entry containing ' · src:' that fails the full entry regex (date, optional valid group, suffixes, end); add refuses (exit 2) an entry text that already carries a src group in the wrong place or a bad id — cost if wrong: a hand-typed odd entry is refused.
Ruling: branch must not merge before Task 7 (lead docs call context add without --source) — already the plan order.
Task 3: minor (deferred): tmux-ctl context add does not accept --source=<ref> form
Task 3: minor (deferred): lint success path re-reads entries and records
Task 3: fix round 1/5 committed 4acbebb6 (verify 112 OK, fast tier ALL PASS); re-review sent to rev3
Task 3: fix round 1/5 (2 addressed, 0 open; commits c38c2429..4acbebb6)
Task 3: complete (commits 4779bb2a..4acbebb6, review clean)
Task 4: dispatched impl4 (standard, sonnet), BASE 4acbebb6
Ruling: Task 4 merge loophole — an `into` line with no matching `from` counts as added and needs a source — anti-goal no uncited entry — cost if wrong: a legitimate odd merge fails one night.
Ruling: Task 4 lint_ids bad mirrors context._bad_src (misplaced group is bad) — one grammar everywhere — cost if wrong: none.
Task 4: minor (deferred): stamping can push the core ~14 bytes/entry over 8 KB after the cap check (over-cap notice fires)
Task 4: minor (deferred): a merge naming a surviving old entry still exempts its into line from a source
Task 4: review dispatched rev4 (standard, sonnet) on review-4acbebb6..2008953e.diff
Task 4: review rev4: spec ✅, quality approved (0C/0I/5M); failure paths, dry run, lock verified
Task 4: minor (deferred): two added entries sharing first 60 chars both get the later source (dream.py:285)
Task 4: minor (deferred): an added entry may carry an existing id and pass check (dream_check.py:178-186)
Task 4: minor (deferred): a file write failing after append leaves orphan records (brief order)
Task 4: minor (deferred): dream._excerpt duplicates context_sources.capture
Task 4: complete (commits 4acbebb6..2008953e, review clean)
Pre-flight: Tasks 5, 6, 7 have disjoint files and no blockedBy chain → run in parallel; 5+7 batch-reviewed (mechanical), 6 reviewed alone.
Task 5: dispatched impl5 (mechanical, haiku), BASE 2008953e
Task 6: dispatched impl6 (standard, sonnet), BASE 2008953e
Task 7: dispatched impl7 (mechanical, haiku), BASE 2008953e
Note for Task 8: add one real dream dry run (claude -p with the new dream.md) on a copy of the live context — rev4: never run for real.
Batch 5,7: review dispatched rev57 (standard, sonnet) on review-2008953e..4b322f75.diff
Task 6: impl6 reported DONE 4e74e234 (test_handoff_state ALL PASS 38, fast tier ALL PASS); concerns: --session from a -bg window shows none (use ${SESSION%-bg}); engine status pasted verbatim lists all 19 finished specs. Review not yet dispatched (handoff).
Session resumed 2026-12-11 (handoff); rev57 review present.
Batch 5-7: reviewed together (2 tasks)
Task 5: review rev57: spec ✅ (brief), quality needs fixes (1C/1I/1M)
Ruling: Task 5 C1 (context-recall-file.sh drops sourced archive entries; not in the plan's files) — fix it in Task 5's round 1: spec says an entry with or without src parses everywhere — cost if wrong: one extra file in Task 5's diff.
Task 5: minor (deferred): context-recall.sh lost a space in `files ={p …`
Task 7: review rev57: spec ✅, quality needs fixes (0C/1I/2M)
Ruling: Task 7 I1 (plan-mandated boundary Shape wording pastes handoff-state twice) — fix: say once, per-section list only what the command does not print; spec aims at a short doc — cost if wrong: a wording change in one skill.
Task 7: minor (deferred): orchestrator.md:80 names claude/worker.md repo-relative (elsewhere ~/agent-board/claude/worker.md)
Task 7: minor (deferred): handoff SKILL State-of-the-work bullet still lists queued specs/Awake/engine status by hand
Task 6: review dispatched rev6 (standard, sonnet) on review-4b322f75..4e74e234.diff
Task 7: fix round 1/5 committed 13990313 (verify OK rc=0); small, mechanical re-review rr7 (mechanical, haiku)
Task 6: review rev6: spec ✅, quality approved (0C/0I/4M)
Task 6: minor (deferred): from a <project>-bg window every tmux section prints none; fix --session "$FEEDKEY" in bin/tmux-ctl (rev6: worth taking)
Task 6: minor (deferred): verbatim engine status lists all ~19 finished specs (~670 of 3000-token budget), plan-mandated
Task 6: minor (deferred): a failed engine call reads as fact ("Engine: not running", "Waiting on the user: none"), plan-mandated
Task 6: minor (deferred): git status should use --no-optional-locks
Task 7: minor (deferred, from rev6): SKILL.md `Awake: on since <since>` wording does not match what handoff-state prints
Task 6: complete (commits 4b322f75..4e74e234, review clean)
Task 5: fix round 1/5 committed 0d418429 (test_context_inject ALL PASS rc=0, RED shown); not small (3 files, 22 lines): re-review rr5 (standard, sonnet)
Task 7: fix round 1/5 (2 addressed, 0 open; commits 4e74e234..13990313)
Task 7: minor (deferred, rr7): handoff SKILL.md:45 State-of-the-work bullet keeps hand-list sentences the new "from pasted output" clause overrides
Task 7: complete (commits 2008953e..8a8d97f3 + 13990313, review clean)
Task 5: fix round 1/5 (3 addressed, 0 open; commits 13990313..0d418429)
Task 5: minor (deferred, impl5f): recall-file check covers only a Read payload (Grep/Glob, dedupe marker not exercised with sourced entries)
Task 5: complete (commits 2008953e..4b322f75 + 0d418429, review clean)
Merged origin/main (cd99d3e7) into branch: 31fa8bb1, no conflicts (claude/worker.md auto-merged)
Task 8: dispatched impl8 (standard, sonnet), BASE 31fa8bb1
Task 8: impl8 found pre-existing bug: dream.live_session_root picks _web-* session (root=interiors) → empty git log, 250 cited paths "missing"; extra check A rerun approved with correct root
Ruling: live_session_root _web-* fix stays out of this branch (pre-existing on main, not in plan) — separate fix after this spec — cost if wrong: nightly keeps misjudging paths until then
Task 8: all.zsh FAIL 11/170; 7 from bin/tmux-ctl help range '2,88p' cut by 5 header lines added in Tasks 3/6; fix dispatched fixhelp (standard, sonnet); 4 others being attributed by impl8
Task 8: fixhelp committed 0c191d9f (help sed end 88→93; 6 zsh files + test_trust ALL PASS, fast tier ALL PASS)
Ruling: 0c191d9f's one-number fix is reviewed in the final whole-branch review instead of a separate re-review (7 covering tests green) — cost if wrong: a wrong range surfaces in the final review or all.zsh rerun
Task 8: minor (deferred): tmux-ctl help's hard-coded sed range drifts whenever the header grows
Task 8: docs-architecture and statusline "NO TESTS RAN" (rc=5) also on main — pre-existing
Task 8: on 0c191d9f fast tier ALL PASS rc=0; all.zsh FAIL 3/170 (docs-architecture, statusline: NO TESTS RAN also on main; engine: 6 load timeouts, ALL PASS alone 558s) — none from this branch
Ruling: Task 8 criterion 5 (all.zsh ALL PASS) accepted as met-but-for pre-existing failures that also fail on main/other branches (history.jsonl 12-04..12-11) — cost if wrong: a real engine regression hidden by timeouts; mitigated by the engine suite passing alone
Final review: dispatched finalrev (session level) on review-cd99d3e7..0c191d9f.diff
Final review finalrev: ready with fixes (0C/1I/6M); I1 lint exits 1 forever on an orphan record after a deleted sourced entry
Ruling: final I1 — lint reports orphans as info (exit 0), exits 1 only for malformed lines or dangling ids — spec A6 says orphans are only reported — cost if wrong: an orphan from a lost entry goes unnoticed except in lint output
Ruling: final review fix wave also takes handoff SKILL.md:48 hand-list/Awake wording and orchestrator.md:80 path (reviewer: fix before merge; live for every lead)
Final review: fix wave dispatched fixfin (standard, sonnet), FIX_BASE 0c191d9f
Final review: fix wave committed 79dd2afc,b91dc65f,563e4e9a (test_context 52 OK, cli/handoff_state/plugin ALL PASS, fast tier ALL PASS); re-review rrfin (standard, sonnet) on review-0c191d9f..563e4e9a.diff
Task 8: impl8 DONE_WITH_CONCERNS: criteria 1-4,6 pass (board flake also red in full run on main 2e466091); 5 not met only for pre-existing failures (ruled above); extra A passed with a declared source
Task 8: minor (deferred): `context show --unsourced | head -1` prints a BrokenPipeError traceback
Task 8: complete (0c191d9f fix; report task-8-report.md)
Final review: re-review rrfin: 3 addressed, 0 open; review clean
