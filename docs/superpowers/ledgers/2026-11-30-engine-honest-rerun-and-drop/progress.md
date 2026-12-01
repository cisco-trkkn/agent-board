# SDD ledger — plan: docs/superpowers/plans/2026-11-30-engine-honest-rerun-and-drop.md
Spec: docs/superpowers/specs/2026-11-30-engine-honest-rerun-and-drop-design.md
Preflight:
| T1/T2 | none shared (integrate/evidence vs cli/queue/core) | parallel-safe |
| T2/T3 | engine/lib/engine/cli.js | sequential (T3 blockedBy T2) |
| T1 self | tests vs rerunRan helper, real --job probe | ok |
| T2 self | drop via inbox like done; DB-unchanged refusal | ok |
| T3 self | path check before db.open | ok |
Ruling: run T1 and T2 in parallel — disjoint files — cost if wrong: none listed
Task 1: dispatched impl-rerun (standard, sonnet), BASE b86fb44
Task 2: dispatched impl-drop (standard, sonnet), BASE b86fb44
Ruling: Task 1 may edit engine/test/engine_core.test.js stubConfig (fake red rerun now prints an all.zsh FAIL line) — the old stub is a rerun that names no job — cost if wrong: one more file in the diff
Resumed by desk lead L5 (2026-11-30): impl-rerun and impl-drop gone; T1 report rc=0 (65/65), T2 report rc=0 (43/43) — green check passed for both
Queued: spec enqueued in agent-board engine (runner lead, integration keep, batch 2026-12-01-1) on the user's answer honest-rerun
Ruling: Task 2's engine_cli usage-line patch is applied by Task 3's implementer — engine_cli.test.js is Task 3's file — cost if wrong: none
Task 1: review dispatched rev1 (standard, sonnet) on review-4edfdaf..9425b22.diff
Task 2: review dispatched rev2 (standard, sonnet) on review-b86fb44..4edfdaf.diff
Task 3: dispatched impl3 (standard, sonnet), BASE 9425b22
Ruling: Task 3 accepts a spec inside the main checkout OR inside the --worktree/cwd checkout's own top level — AC4 and existing fixtures put linked worktrees in tmpdir, outside the main checkout — cost if wrong: a spec in an out-of-tree worktree of the same repo is accepted (same repo, harmless)
Task 1: minor (rev1) — no-rerun result carries no log path; rc 4 over-budget pass reads "names none"; test comment wording — for final review
Task 1: complete (commits 4edfdaf..9425b22, review clean)
Task 2: minor (deferred): drop does not tell a running lead-run spec's lead to stop
Task 2: minor (deferred): drop refused at drain is silent after "dropped <spec>"
Task 2: minor (deferred): signal swallowed as "being dropped" is lost if the drop is refused at drain
Task 2: minor (deferred): engine-run spec dropped while parked gets no finalize (metrics/ledger); parked red post-merge keeps its merge
Task 2: minor (deferred): spec_dropped not classified in feed.js (routine, not progress)
Task 2: minor (deferred): engine_drop.test.js runs with TC_DESK=0 only
Task 2: dispatched fix2 (standard, sonnet) for fix round 1 (implementer impl-drop gone), FIX_BASE 4edfdaf
Task 2: fix2 e2547ce green (drop/queue/rebuild 44/44 rc=0; desk 119/119 rc=0); re-review dispatched rev2 (standard, sonnet) on review-da3d557..e2547ce.diff
Task 2: minor (deferred, fix2): a question the dropped lead asks after the drop still opens and holds its wrap (follows from lead not told)
Task 3: commits d38f321 (usage patch), da3d557
Task 2: fix round 1/5 (1 addressed, 0 open — drop closes open lead question; commits e2547ce^..e2547ce)
Task 2: minor (deferred, probe-confirmed by rev2): lead question asked AFTER drop sticks the queue the same way — for final review fix wave
Task 2: complete (commits b86fb44..4edfdaf + e2547ce, review clean)
Task 3: impl3 DONE_WITH_CONCERNS green (cli 35/35, queue 19/19, parking 16/16, rc=0); commits d38f321 da3d557 297dc19
Task 3: review dispatched rev3 (standard, sonnet) on review-9425b22..297dc19.diff (contains Task 2 fix e2547ce, out of scope)
Ruling: Task 3 Important (plan-mandated, rev3: foreign spec accepted when cwd/--worktree is the foreign repo under this TC_PROJECT) accepted as a known limit — the engine itself takes its repo from the cwd (cli.js:355,492) and stores no project->repo map; the 11-25 incident (absolute foreign path from agent-board) is now refused — cost if wrong: an enqueue run inside another repo with the wrong project still lands; follow-up idea
Task 3: minor (deferred): subfolder-relative spec with --runner engine queued as no such spec file (pre-existing; store repo-relative)
Task 3: minor (deferred): non-git cwd + --worktree + relative spec now refused; --worktree from another checkout checks cwd's file; orchestrator.md:105 silent on exit 2; absolute path under a '#' folder refused
Task 3: complete (commits 9425b22..297dc19 excl. e2547ce, 1 parked by ruling)
Final review: dispatched final-rev (session level, opus) on review-746e882..297dc19.diff
Final review: final-rev with fixes (0C/2I/4M): I1 late lead question after drop sticks queue; I2 onDrop sends no stop line to the lead; plus whole engine suite run
Final review: fix wave dispatched fixwave (standard, sonnet), FIX_BASE 297dc19
Ruling: fixwave may edit desk/actions.js to export a shared stopLine helper (or a new desk/lines.js on a require cycle) — avoids duplicating skip's stop sentence — cost if wrong: one more file in the fix diff
Final review: fix wave commits f8a2f12 9e9ef3b 32bc63e; covering 160/160 rc=0; whole engine suite 1011/1024 rc=1 under load, every red file green alone (desk_lead 103/104 then 104/104; main 104/104)
Ruling: whole-suite red accepted as load flake — each red file passes alone at 32bc63e and the one desk_lead test touches no branch code — cost if wrong: a real intermittent regression in desk_lead lands
Final review: re-review dispatched final-rev on review-297dc19..32bc63e.diff
Final review: fix wave re-review ADDRESSED 2/2, no new breakage (final-rev); fixer concerns (orchestrator.md lead-line list, drop line with no lead yet) ruled follow-ups by final-rev
