# SDD ledger — plan: /Users/francisco.ruiz/agent-board/.claude/worktrees/ab-s0-quick-fixes/docs/superpowers/plans/2026-12-01-ab-s0-quick-fixes.md
Spec: docs/superpowers/specs/2026-12-01-ab-s0-quick-fixes-design.md
Native task ids: T1=#5 T2=#6 T3=#7 T4=#8 T5=#9 T6=#10 T7=#11
## Pre-flight
| pair/task | shared | finding |
| T1-T4 | bin/claude-orchestrator | T4 blockedBy T1: ok |
| T2-T3 | engine/lib/desk (lead_tmux.js T2 only) | disjoint files: ok |
| T3-T5 | match.js (T3 writes, T5 requires) | T5 must not test `lead` as a command word; ok in parallel |
| T6-T4 | none (test_plugin.zsh only T6) | ok |
| T7 | consumes all | last |
| T1..T6 self | tests vs code consistent; T2 test_gauth exists | ok |
Ruling: run T1, T3, T6 in parallel (disjoint files), then T2/T5, then T4, then T7 — parallel speeds a stage the user waits on — costs a re-run if a shared test file collides.
Setup: tools/discord-bridge/node_modules symlinked from main (gitignored).
Task 1: dispatched impl-env (standard, sonnet), BASE b476a3c
Task 3: dispatched impl-desk (standard, sonnet), BASE b476a3c
Task 6: dispatched impl-docs (mechanical, haiku), BASE b476a3c
Task 6: report DONE afa12a5, green check ok (test_plugin ALL PASS rc=0)
Task 6: review dispatched reviewer (standard, sonnet) on review-b476a3c..afa12a5.diff
Task 5: dispatched impl-bridge (standard, sonnet), BASE afa12a5 (shared worktree; diff by its commits)
Ruling: Task 1 also edits tools/tests/test_prompt_argv.zsh and test_agent_dir.zsh (they pin the launch line starting with "cd --") — no other task owns them — costs a re-edit if T7 finds a conflict.
Task 6: review spec ❌, I2 M1
Ruling: port the Worker base branch bullet — tmux-ctl agent uses claude -w with no base ref, so the spec's port condition holds — costs a stale note if claude -w's default changes.
Task 6: fix round 1/5 dispatched impl-bridge (standard, sonnet; slot reuse), FIX_BASE afa12a5 (I1 port, I2 sentence, M1 comment)
Ruling: Task 5 counts a match() result with .error as a command word (overrides plan AC "no error") — with specs:[] every spec-taking command returns .error, and the desk answers it — costs a start prompt on a mistyped command.
Task 5: report DONE_WITH_CONCERNS e47238c, green check ok (bridge 335/335 rc=0)
Ruling: a free-text reply to a desk card counts as the desk's in the bridge (no ⚠️ when the lead is dead) — the bridge has no card options to test the word — costs a missing lead-down mark on that rare message.
Task 5: review dispatched reviewer (standard, sonnet) on review-afa12a5..e47238c.diff
Task 6: fix round 1 done 1e0aed9 (test_plugin rc=0); re-review dispatched reviewer (standard, sonnet; team cap, no haiku seat)
Task 5: review spec ✅, quality changes needed I1 M2
Task 5: fix round 1/5 dispatched impl-bridge, FIX_BASE 1e0aed9 (I1 deskAdd failed cb, M1 README); M2 parked as follow-up (pre-existing)
Task 6: re-review 1 clean
Task 6: complete (commits b476a3c..1e0aed9 [afa12a5, 1e0aed9], review clean)
Task 5: fix round 1 done ce4a4a2 (bridge 336/336 rc=0); re-review dispatched reviewer (standard, sonnet)
Task 2: dispatched impl-bridge (standard, sonnet), BASE ce4a4a2 (shared worktree; diff by its commits)
Task 5: re-review 1 clean
Task 5: complete (commits e47238c, ce4a4a2; 1 parked: M2 free-text inbox-add failure line, follow-up)
Ruling: Task 2 may add env=None to board/paneclass.py tmux_runner (not in its file list) — gauth injects a runner without env; copying the runner duplicates code — costs a re-edit if another caller relies on the signature.
Task 2: report DONE_WITH_CONCERNS 2214d82, green check ok (node 45/0, python 35 OK, rc=0)
Task 2: review dispatched reviewer (standard, sonnet)
Ruling: impl-bridge (334K ctx) keeps only Task 2 review fixes, then shuts down; Task 4 goes to a fresh implementer — context cost — none if wrong.
Task 2: complete (commit 2214d82, review clean)
Ruling: test_desk_e2e.zsh joins Task 3; its `lead <ask>` scenario becomes a leads-off check (no reply, no card, no lead_asks row) — spec turns leads off; faking a model to keep a dead path is waste — costs e2e coverage of the gated path until S1 deletes it.
Ruling: Task 3 Verify may pass with engine files that fail only in the full parallel run, if each passes alone and failed identically in the unchanged baseline — pre-existing runner flakes — costs masking a real failure if misjudged.
Task 1: report DONE_WITH_CONCERNS 71d3495, green check ok (Verify rc=0; prompt_argv, agent_dir rc=0)
Ruling: Task 1 concerns (2) running dirty server, (3) ttyd/direct engine start --here — (2) is the user's post-merge restart; (3) panes the engine starts use cleanEnv and ttyd only attaches — costs a leak path if ttyd ever starts a server.
Task 1: review dispatched reviewer (standard, sonnet) on review-2214d82..71d3495.diff
Task 4: dispatched impl-lead (standard, sonnet), BASE 71d3495
Task 1: review spec ✅ approved, M2
Ruling: Task 1 M1 (duplicate source in claude-orchestrator) moves to Task 4, which owns that file now — avoids a second writer — none.
Ruling: Task 1 M2 (leak names written 3x in zsh) parked — plan mandated the overseer inline; tests pin each form — costs drift if the list changes (S1 touches launchers).
Task 1: complete (commit 71d3495, 1 parked)
Post-merge item 3 done early: stray fake engine pid 85743 killed (user asked, command re-checked).
Post-merge item 1 done early (user asked): L6 done(how left), L7–L10 dropped via db.put+event; L5 was already done; DB backup in lead scratchpad.
Ruling: Task 3 Verify accepted red on engine_resume live-server leak check (a _web-<pid> session swapped by browser attaches), pr_watch, queue_parking — each passes alone or fails identically in baseline; no desk test failed — costs a masked regression if misjudged; Task 7 re-checks.
Task 4: report DONE 3475529, green check ok (Verify rc=0)
Ruling: Task 4 also switches tools/lib/project.zsh's desk-on hello to the reply tool (+ test_ctl_project.zsh np8) — the plugin is back for desk-on leads — none.
Task 3: report DONE_WITH_CONCERNS 0805170, green check per ruling (desk 205/205, e2e ALL PASS; engine reds pre-existing)
Task 4: review dispatched reviewer (standard, sonnet) on review-71d3495..3475529.diff
Task 3: review dispatched reviewer (standard, sonnet) on review-3475529..0805170.diff
Ruling: Task 3 concerns (read.js COULD_NOT names `lead <ask>`; an old `lead` Confirm tap or failed-ask retry queues an unserved lead_asks row) parked — both only on paths gated off or already closed (L6–L10 closed), busy ignores lead_asks — S1 deletes the lifecycle.
Task 4: review spec ✅, quality changes needed I1 M1
Task 4: fix round 1/5 dispatched impl-lead (I1 INSTALL.md desk-on claims + doc grep; M1 duplicate source), queued after project.zsh job
Task 4: M1 committed 93c6676 (impl-lead, at handoff); I1 + project.zsh pending. Task 3: review spec ✅, M3 (no ledger rulings yet). Lead handoff 2026-12-01.
Lead resumed 2026-12-01 (handoff); no teammates alive.
Ruling: Task 3 M1 (option word to a used card, open wait, leads off: no reply) parked — sub-second window between tap and apply; S1 deletes the lifecycle — costs one silent tap.
Task 3: complete (commit 0805170, 3 parked: M1 used-card silence, M2 old Confirm/retry ask, M3 read.js `lead <ask>`)
Ruling: Task 4 review note board/server.py:312/:323 desk_on refusal left as is — spec's unconditional list does not name it; with a lead running the line is delivered — costs a dropped click when no lead runs (pre-existing behaviour).
Task 4: fix round 1/5 re-dispatched impl-lead (standard, sonnet; fresh, handoff), FIX_BASE 93c6676 (I1 INSTALL.md + doc grep; project.zsh hello + np8)
Task 4: fix round 1 done 770c56a, 8a2aa9d (Verify rc=0); concern: remote marker is written for resident leads, docs follow code
Ruling: Task 4 docs describe the marker as the code writes it (resident lead), not as the fix brief said — code is the authority for docs — none.
Ruling: board/tc_env.py desk-on CLI left unused (stale docstring) parked — S1 touches desk config — costs a dead entry point.
Task 4: re-review dispatched reviewer (standard, sonnet) on review-93c6676..8a2aa9d.diff
Task 4: re-review 1: I1, M1, project.zsh addressed; new Important INSTALL.md:372 (desk-back-on drops the lead restart; a TC_DESK=0 lead's engine start overrides)
Task 4: fix round 2/5 sent to impl-lead, FIX_BASE 8a2aa9d (INSTALL.md:372 restart leads; :367 "does not pass it to the engine" wording)
Ruling: Task 7 starts during Task 4 round 2 (docs-only fix; test_scout_docs re-run after it lands) — read-only suites, saves a suite's wall time — costs one module re-run.
Task 7: dispatched tester (standard, sonnet), BASE 8a2aa9d
Task 4: fix round 2 done e70b4b6 (test_scout_docs rc=0, diff --check rc=0); re-review 2 dispatched reviewer (standard, sonnet) on review-8a2aa9d..e70b4b6.diff
Task 4: re-review 2 clean
Task 4: complete (commits 3475529, 93c6676, 770c56a, 8a2aa9d, e70b4b6; review clean)
Task 7: early flag: all.zsh rc=1 (9/260), bridge 336/0, real-state checks pass; board/test_overseer red from 71d3495 (stale assertion :67 "unset CLAUDE_CODE_CHILD_SESSION")
Ruling: test_overseer fix goes to impl-lead (Task 1 follow-up, test file only) — impl-lead is idle with env context — costs nothing if wrong.
Ruling: tester runs the other reds alone on the branch; base-alone only for those still red alone — exec is ~258 ms/process on this machine now, base runs double the wait — costs a pre-existing/new label only for reds that pass alone (then they are load flakes).
Task 1: follow-up a81559a (test_overseer pins leak-list unset; rc=0 alone)
Ruling: a81559a's review is the final whole-branch review, named there explicitly — a 1-file test-only fix, the reviewer seat is shut down — costs a later fix wave if the final review flags it.
Task 7: engine_integrate red alone on branch: unchanged code path (KILL_WATCH integrate.js:109, 100× `sleep 0.1` at ~258 ms/exec); branch adds no exec there. TC_CLEAN_ENV_SH (_tc_bins.zsh:66) adds env|sed per agent/engine pane start — noted for final review.
Ruling: Task 7 stops the single re-runs of worktree_safety_ignored/sweep and improve_isolation (user questioned the cost) — S0 changes none of their code; 9 of 11 reds passed alone or failed on unchanged code — costs a missed S0 regression in those 3, which the final review's diff read would still see.
Task 7: report DONE_WITH_CONCERNS: all.zsh rc=1 (9/260); 8 reds pass alone (slow-machine flakes; exec ~258 ms), test_overseer fixed a81559a, engine_integrate SIGTERM-kill test red alone on branch (38 s) / green on base (13.5 s), no code diff on its path; real-state checks pass; bridge 336/0.
Task 7: engine_integrate tie-break sent to tester: that one test only, branch/base alternated twice
Task 7: tie-break: engine_integrate SIGTERM test fails identically 2/2 on base d3c415b and 2/2 on branch a81559a — pre-existing (timing under ~258 ms exec)
Task 7: complete (no commits; all.zsh 9/260 red: test_overseer fixed a81559a, 7 pass alone, engine_integrate pre-existing, improve_isolation not re-run and deleted on main 43dd1a5)
Ruling: no final whole-branch review — the user asked to merge S0 now — costs findings a final review would have caught (a81559a reviewed by no one).
Finish: user chose merge into agent-board main (2026-12-01).
