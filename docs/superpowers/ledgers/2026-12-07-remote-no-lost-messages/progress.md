# SDD ledger — plan: docs/superpowers/plans/2026-12-07-remote-no-lost-messages.md
Spec: docs/superpowers/specs/2026-12-07-remote-no-lost-messages-design.md. Worktree .claude/worktrees/remote-no-lost-messages, branch remote-no-lost-messages, base 01b2ae6.
Preflight:
| pair/task | interface | finding |
| T1↔T2 | `awake on --pid N --lead` (T1 produces, T2 calls) | consistent |
| T1↔T4 | `awake off` keeps lead hold / `off --all` (T1 code, T4 orchestrator text) | consistent |
| T3↔T4 | `missed` event schema (Global Constraints) | consistent |
| T1 self | tests vs code: stubs exist (claude-fake, caffeinate) | ok |
| T2 self | may need AB_TMUX_CTL override if test AB_REPO is the real repo | allowed by plan |
| T3 self | fake-client fetch extension before tests | ok |
| T4 self | consume-once relies on existing unlink (discord_controls.py:189) | ok |
| T5 | lead-only, after merge | ok |
Ruling: T1, T3, T4 run in parallel (disjoint files, no blockedBy); T2 after T1 — saves wall time — costs a re-run if a shared-index slip occurs.
Task 1: dispatched impl-awake (standard, sonnet), BASE 01b2ae6
Task 3: dispatched impl-bridge (standard, sonnet), BASE 01b2ae6
Task 4: dispatched impl-board (standard, sonnet), BASE 01b2ae6
Task 4: review dispatched rev4 (standard, sonnet) on review-01b2ae6..fcdb7d8.diff
Task 4: minor (deferred): non-UTC offset in created labelled Z; stranger test passes without the branch (allowlist mutation is the proof); no long/empty text test
Task 4: complete (commits 01b2ae6..fcdb7d8, review clean)
Task 3: review dispatched rev3 (standard, sonnet) on review-fcdb7d8..9525f58.diff (task-3 commits only; Task 4 interleaved)
Task 3: minor (deferred): skipped ids never advance home_last_id (repeat "too old" counts); non-finite createdTimestamp falls back to now() silently; concurrent-caller snapshot ignored, could be a comment
Task 3: fix round 1/5 dispatched to impl-bridge (2 Important: live-during-catch-up duplicate; >24h outage with >50 msgs loses recent), FIX_BASE 9525f58
Task 3: fix round 1/5 (2 addressed, 0 open — live duplicate, >24h outage; commits 9525f58..57ff46b)
Task 3: minor (deferred): `seen` set is in memory only
Task 3: complete (commits fcdb7d8..57ff46b, review clean)
Task 1: re-dispatched impl-awake (standard, sonnet) after lead handoff, BASE 57ff46b (uncommitted diff carried)
Task 1: review dispatched rev1 (standard, sonnet) on review-57ff46b..c933aa2.diff
Task 1: minor (deferred): old caffeinate killed before new starts (brief-mandated order, brief no-hold gap); off <extra> now exits 2; plain-lead off prints "queue hold dropped" with no queue; keep path duplicates full-off jq/lid reads
Task 1: fix round 1/5 dispatched to impl-awake (1 Important: keep-path lid release untested), FIX_BASE c933aa2
Task 1: fix round 1/5 re-review dispatched rev1 (standard, sonnet) on review-c933aa2..c64097e.diff
Task 1: minor (deferred): test_ctl_awake.zsh showed 26 spurious FAILs once while other caffeinate stubs were alive (concurrent run?); clean alone twice
Task 1: fix round 1/5 (1 addressed, 0 open — keep-path lid release tests; commits c933aa2..c64097e)
Task 1: complete (commits 57ff46b..c64097e, review clean)
Task 2: dispatched impl-awake (standard, sonnet), BASE c64097e
Task 1: minor (deferred): no mutation run for caffeinate-kill vs lid-release order on the keep path
Ruling: Task 2 `|| true` needs no test — the launcher has no set -e, so its removal is unobservable — costs a silent regression only if set -e is added later
Task 2: held-elsewhere AC lacks its own assertion; sent back to impl-awake before review (not a fix round)
Task 2: review dispatched rev1 (standard, sonnet) on review-c64097e..fdc6d59.diff
Task 2: minor (deferred): awake call is synchronous before exec (a slow tmux-ctl delays launch); a mutation comment wording slip; test checks the pid is numeric only, not that it is the launcher's $$
Task 2: complete (commits c64097e..fdc6d59, review clean)
Final review: final-rev (frontier, fable) on review-01b2ae6..fdc6d59.diff → With fixes: 0 Critical, 4 Important (I1 catch-up cursor = live cursor; I2 one awake record for two leads; I3 missed line has no chat_id; I4 Task 5 AC1 cannot pass), see final-review.md
Ruling: I2 fixed on this branch (per-lead holds list, off drops queue/lid only, off --all kills all) — spec Goal 1 must hold for every Discord lead and the user runs several projects at once — costs a larger Task 1 rework if the list shape proves wrong
Ruling: I4 is a plan correction: Task 5 = restart bridge, wait for one home-channel message, restart again, expect catch-up line; it is also a PR merge-gate item — costs one more manual restart
Final review: fix wave pending (I1, I2, I3 + plan text for I4) — handed off to the next lead
Ruling: I3 chat_id — orchestrator clause if `discord status` shows the home channel id, else append chat_id to the missed line — keeps the plan's line when possible — costs one more edit if the lead still lacks the id
Ruling: fix wave also takes M1 (with I1) and M4; M2, M3, M5, M6 stay deferred — the reviewer named only those as pre-merge — costs a follow-up if M3's 50-cap gap bites
Final review: fix wave dispatched fixer (standard, sonnet), FIX_BASE fdc6d59, brief fix-wave-brief.md
Final review: fix wave DONE_WITH_CONCERNS fixer (commits fdc6d59..ac9fcad8; I2 tests written after code, proven by pre-fix run + 3 mutations; on --lid --lead now a usage error)
Final review: fix wave re-review dispatched rerev (standard, sonnet) on review-fdc6d595..ac9fcad8.diff
Final review: fix wave re-review clean (all addressed; 2 new Minor: status prints queue: on for a dead lid+queue record; on --lid --lead usage error)
Ruling: both re-review Minors parked for the PR description — rare dead-caffeinate state; no caller combines --lid --lead — costs one missed queue-hold restore in that rare state
