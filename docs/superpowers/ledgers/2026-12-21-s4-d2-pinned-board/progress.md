# SDD ledger — plan: docs/superpowers/plans/2026-12-21-s4-d2-pinned-board.md
Spec: docs/superpowers/specs/2026-12-20-s4-d2-pinned-board-design.md. Branch s4-d2-pinned-board, start edf312e2, base 60065d2e (= origin/main tip).
Ruling: `registry stale` verdict ignored, no refresh — it compares with local main (86 behind origin/main); manifest base equals origin/main — cost if wrong: none, no commits lie between.

## Pre-flight scan
| Pair / task | Produces / consumes | Found |
|---|---|---|
| 1 / 3 | lead-board.json {ts,tasks,agents,spec_floor,completed} / readLead | agree |
| 1 / 9 | discord_feed.py tick() shared; 9 deletes card ops, keeps lead-board write | agree, ordered |
| 2 / 3 | user_seen_at epoch seconds / readSeen | agree |
| 2 / 6 / 8 | bridge.js, board.test.js shared | agree, ordered |
| 3 / 4 | gather() data / render() | spec's Done cap (6, newest first, "+N earlier") in neither task: R1 |
| 3 / 7 | actions.js exports, then statusText deleted | agree, ordered |
| 4 / 5 | render {updated, header}, S4 b tests stay green / needsYou hash | agree |
| 5 / 7 | needs_you_at, needs_you_hash / repost(dctx) | repost silent on both keys: R3 |
| 6 / 8 | drawNeedsYou old-card delete / repost branch | agree, ordered |
| 7 / 8 | op {repost, full} / bridge repost | agree |
| 3-9 / 10 | whole path / e2e | agree |
| 1 self | tests against code | agree |
| 2 self | match(text, {specs: []}) for `why alpha` | may not resolve with no specs: R4 |
| 3 self | Done {items,total} | R1 |
| 4 self | collapse order, tests | agree |
| 5 self | stopped header computed from needs_you_at, but writing it moves needs_you_at | header would vanish on the next tick: R2 |
| 6, 7, 8, 9, 10 self | tests against criteria | agree |
Ruling: R1 gather returns done.items = the newest 6, done.total = all; render ends an uncollapsed Done with `+N earlier` — spec "Done is capped at 6" — cost if wrong: a longer or shorter Done list.
Ruling: R2 a separate desk_state key `board_engine_at` holds the last write made with engineRunning true; the stopped header and its time come from it (unset: the first no-engine render sets it to now), needs_you_at stays the 30 s throttle for every write — cost if wrong: one extra state row.
Ruling: R3 repost also stores needs_you_hash and needs_you_at, so the next tick does not rewrite the same board — cost if wrong: one redundant edit.
Ruling: R4 a first word of status/queue/why/events counts as read-only when match cannot resolve the spec — cost if wrong: a chat message starting with such a word does not move the mark.
Ruling: tasks 1 and 2 run in parallel (no shared file, no dependency); each review package is limited to its own commits.

## Progress
Task 1: dispatched impl-feed (mechanical, haiku), BASE edf312e2
Task 2: dispatched impl-seen (standard, sonnet), BASE edf312e2
Ruling: R4 replaced: read-only needs match() !== null and a first word in the set, so "why is this red?" moves the mark — matches the criterion "any text match resolves" — cost if wrong: a mistyped command moves the mark.
Ruling: Task 1 catches Exception around the lead-board write (plan: OSError, ValueError) — it runs before feed-state.json is saved — cost if wrong: a coding error there is only a stderr line.
Task 2: review dispatched rev-seen (standard, sonnet) on review-task-2.diff (edf312e2..fca2f2b6, tools/discord-bridge only)
Task 1: review dispatched rev-feed (standard, sonnet) on review-task-1.diff (edf312e2..f3ca49f0, board only)
Task 2: minor (reviewer): non-desk buttons do not mark (brief-mandated); thread messages during a gateway outage and attachment-only messages do not mark; hand-written msg/tap fakes, shapes checked against discord.js 14.28.1
Task 2: complete (commits 6865c731, fca2f2b6, review clean)
Ruling: Task 1 M1 (plan-mandated signature) fixed: lead_board_update takes list_id and ignores a snapshot from another list — a relay happens at every spec boundary and task ids restart — cost if wrong: one completion lost at a relay.
Task 1: minor (deferred): M2 one empty or partial task read erases the snapshot and can lose a completion; M3 a non-numeric ts in a damaged file stops later lead-board writes
Task 1: fix round 1 sent to impl-feed (I1 tick content untested, M1), FIX_BASE f3ca49f0
Task 1: re-review 1 dispatched rev-feed (standard, sonnet) on review-task-1-fix1.diff (f3ca49f0..82c3139c)
Task 1: fix round 1/5 (2 addressed, 0 open; commits f3ca49f0..82c3139c)
Task 1: minor N1: no test pins that tick() passes list_id; carried into Task 9's dispatch (same test file)
Task 1: complete (commits 0b3d4a62, f3ca49f0, 82c3139c, review clean)
Task 3: dispatched impl-sections (standard, sonnet), BASE 82c3139c
Ruling: Task 3 Doing lists every spec not queued, done or awaiting_you, with its state word (plan: running only) — an integrating spec was on no section — cost if wrong: one extra line.
Ruling: Task 3 `Plan & run:` tasks match specs by path or by title slug, and a matched completion is left out of Done — real subjects are titles — cost if wrong: a differently titled task is listed twice.
Ruling: Task 3 Done needs the spec row in state done; the on-demand lead line moves to Doing — cost if wrong: small.
Ruling: Task 3 engine-run specs show `<slug>: running` with no task count — the engine keeps no done/total and the spec's sources name only the lead's spec_progress — cost if wrong: less detail; a follow-up can count task_complete events.
Task 3: review dispatched rev-sections (standard, sonnet) on review-task-3.diff (82c3139c..c5ef811a)
Task 3: Important, plan-mandated: hand-written lead-board and user_seen_at fixtures. Ruling: no fix in Task 3; the reviewer read a file from the real Python writer correctly, and Task 10 uses a file written by the real writer — cost if wrong: format drift found late, in Task 10.
Task 3: minors 1 (`~/` path), 2 (days-old lead file shows only HH:MM), 3 (multi-line ask), 4 (vacuous `integrated` test), 5 ("+1 … tasks") carried into Task 4 as its first commit (same files)
Task 3: complete (commits eb746130, c5ef811a, review clean)
Task 4: dispatched impl-render (standard, sonnet), BASE c5ef811a
Ruling: Task 4 Needs you that fits alone but not beside the collapsed counts is shown whole and the other sections are dropped — "Needs you is never collapsed" — cost if wrong: counts missing on a very full board.
Task 4: review dispatched rev-render (standard, sonnet) on review-task-4.diff (c5ef811a..dcdd2425)
Task 4: minor (deferred): needsYou counts one more char per linked line, so S4 b's card can show one question fewer at the boundary (accepted, the new count is right); a very long Doing cuts "lead side unknown since" first; collapsed "Next: N queued" also counts un-enqueued tasks; render tests use hand-written rows
Task 4: complete (commits 493a25d2, dcdd2425, review clean)
Task 5: dispatched impl-desk (standard, sonnet), BASE dcdd2425
Ruling: R2 extended: the heartbeat is timed from board_engine_at, not needs_you_at — otherwise a second stop shows a too-old time — cost if wrong: one extra edit after an engine restart.
Task 5: minor (deferred): text.needsYou has no production caller left (the plan keeps it)
Task 5: review dispatched rev-desk (standard, sonnet) on review-task-5.diff (dcdd2425..ef065c2f)
Task 5: minors 1 (silent catch around gather/render) and 2 (stopped header without a date past 24 h) carried into Task 7 (same file); 3 (stopped header through tick.run) is covered by Task 10's criteria
Task 5: complete (commits 59eaa239, ef065c2f, review clean)
Ruling: tasks 6 and 7 run in parallel (no shared file, neither blocks the other); each review package is limited to its own files
Task 6: dispatched impl-cards (standard, sonnet), BASE ef065c2f
Task 7: dispatched impl-status (standard, sonnet), BASE ef065c2f
Ruling: Task 7 also edits board.js and engine/test/engine_grace.test.js (not in the manifest): Doing shows `<slug>: holding the queue, moves on at HH:MM` — statusText's grace line would be lost with it — cost if wrong: one extra Doing line.
Ruling: Task 6 also edits one test in tools/discord-bridge/test/ops.test.js (not in the manifest): `project mode card has no components` now checks the board through a needs_you op — project mode drops card ops — cost if wrong: none, test only.
Ruling: a project-mode bridge with card_message_id and no needs_you_msg deletes the old card at start-up (first commit of Task 8) — a project with no engine gets no board, and its card would stay frozen — cost if wrong: no card for the seconds before the first board.
Task 6: review dispatched rev-cards (standard, sonnet) on review-task-6.diff (commit f474352b)
Task 6: minors: README.md:12 and bridge.js:2 still name the status card (carried into Task 8); no live Discord check of the delete (merge-gate item for the PR text); a failed board pin still deletes the old card (accepted)
Task 6: complete (commit f474352b, review clean)
Ruling: Task 7 also updates tools/tests/test_desk_e2e.zsh (not in the manifest), which pinned the old status reply — cost if wrong: none, test only.
Task 7: first commits e48d3114, 662db780; sent back before review for the grace line, engine_grace.test.js and test_desk_e2e.zsh
Task 7: 662db780 rewritten by impl-status as 43127423 (grace line) + a44158a4 (status reposts); f474352b untouched; test_desk_e2e.zsh still open with impl-status
Task 7: review dispatched rev-status (standard, sonnet) on review-task-7.diff (ef065c2f..ac511ec1, engine, tools/tests and desk.test.js)
Ruling: with no engine a typed `status` waits until the engine is back, as before d2 (tick.js drains button taps only) — running typed commands without an engine is outside the spec, and the pin already says "engine stopped" — cost if wrong: no repost while the engine is down.
Task 7: minors: `status` no longer shows the thresholds line (deferred); stale "status card" text in tools/discord-bridge/README.md:12 (Task 8), remote-discord SKILL.md:28 and docs/INSTALL.md:332 (Task 9)
Task 7: complete (commits e48d3114, 43127423, a44158a4, ac511ec1, review clean)
Task 8: dispatched impl-repost (standard, sonnet), BASE ac511ec1
Ruling: Task 8 a failed delete of the old board is not retried — spec allows two boards at worst, and the old one is unpinned — cost if wrong: an old copy stays in the channel.
Ruling: Task 8 board.md stays on the reposted board through later edits, if it carries its own updated time — removing it 30 s later would take away what the user asked for — cost if wrong: an old, dated file.
Task 8: review dispatched rev-repost (standard, sonnet) on review-task-8.diff (ac511ec1..34c6f755)
Task 8: Important 2 (no live Discord run of pin, unpin, notice, attachment) — Ruling: a merge-gate item in the PR text with the exact steps, no code — cost if wrong: a Discord-side surprise found at merge.
Task 8: fix round 1 sent to impl-repost (Important 1 raw {{c<n>}} in board.md, plus <t:…:R> codes in the file), FIX_BASE 34c6f755
Task 8: re-review 1 dispatched rev-repost (standard, sonnet) on review-task-8-fix1.diff (34c6f755..8620942b)
Task 8: fix round 1/5 (2 addressed, 0 open; commits 34c6f755..8620942b)
Task 8: minor (deferred): any pin rejection gives up the repost, also a 5xx; full.length <= text.length decides the attachment; a stop between saving the new id and deleting the old board leaves the old one pinned for good
Task 8: complete (commits 8de50ee4, 2c630c73, 34c6f755, 8620942b, review clean)
Task 9: dispatched impl-uncard (standard, sonnet), BASE 8620942b
Ruling: Task 9 moves card_op_due and CARD_EVERY into board/discord_ops.py with their tests (not in the manifest) instead of deleting them — the ops card still uses them — cost if wrong: none, unchanged code in another file.
Ruling: Task 9's Verify exits 1 with 2 failures that a full run on 60065d2e also has (test_outcome_status; a test_metrics_append test hit by a stray ResourceWarning); accepted as green for the review gate — cost if wrong: a regression hidden behind a known failure; the reviewer checks the names.
Task 9: review dispatched rev-uncard (standard, sonnet) on review-task-9.diff (8620942b..b4c5cf71)
Task 9: minor (deferred to the final fix wave): docs/ARCHITECTURE.md:334,336 still name the status card; board.js:147 comment cites the deleted CARD_MAX; INSTALL.md:332 and remote-discord SKILL.md:28 do not say that a board needs an engine database
Task 9: complete (commits 3e8016ef, 81490d4f, b4c5cf71, review clean)
Whole engine suite started on b4c5cf71 (output: session scratchpad engine-suite-1.tap)
Task 10: dispatched impl-e2e (standard, sonnet), BASE b4c5cf71
Task 10: review dispatched rev-e2e (standard, sonnet) on review-task-10.diff (b4c5cf71..d6b54a0f)
Task 10: minor (deferred): 4 in task-10-review.rev-e2e.md; S4 b's linkWaits stamps asked_at = now, so a wait open during the upgrade reads "just now" once (outside this plan)
Task 10: complete (commit d6b54a0f, review clean); K2's open wait shows under Needs you on a copy of the real database
Final checks: whole engine suite on b4c5cf71: 2054 tests, 2049 pass, 2 fail (both leak checks: p.sqlite in the real engine dir, born 01:59 local 2026-12-22, last written 03:09), 3 files cut at the 540 s cap (rerun alone in progress)
Final review dispatched final-review (session level, opus) on review-final.diff (60065d2e..d6b54a0f, without docs/superpowers)
Leak: p.sqlite holds this branch's desk_state keys, written in the board suite runs; dispatched leak (standard, sonnet)
Final review: ready with fixes, 0 Critical, 5 Important, no minors blocking except docs. Rerun: engine_integrate 94/94 rc=0.
Ruling: Important 1 to 4 fixed in one wave, my Task 3 matching ruling corrected (an unmatched running plan shows in Doing, an answered but held spec shows in Next) — cost if wrong: extra lines.
Ruling: Important 5 (upgrade order) and the live Discord run are merge gates in the PR text; the start-up card delete stays — cost if wrong: a channel with neither card nor board until the engine restarts.
Final fix wave: dispatched fix-final (standard, sonnet), FIX_BASE d6b54a0f; the leak fix by leak is part of the same wave
Final fix wave: 4737f704 (Important 4) and 077b4def (docs) committed; Important 1 to 3 tests written and red, uncommitted. Rerun: engine_pr_watch 50/50 rc=0; engine_queue_parking alone not finished at the handoff
Handoff to a fresh lead, 2026-12-22 08:45Z (context guard)
Rerun: engine_queue_parking 16/16 rc=0. Leak: test_discord_lead_line writes p.sqlite and p.lead.start (HEAD); team shut down for the handoff
Final fix wave: Important 1 to 3 fixed (23acba46, 3ec17985, 734e81df); desk 224/224, bridge 378 pass 3 skipped, feed 117 OK on 734e81df. Report: final-fix-report.md
Ruling: a `Plan & run:` title is matched to its specs row by path or by the slug's words, the same rule Next already uses; a title worded differently from its spec's slug shows twice in Doing. Kept. Cost if wrong: one duplicate Doing line until the task is renamed or completed.
Test leak fixed (e28789d0 guard, 4c303694): only test_discord_lead_line wrote to the real engine dir, on the base too. Full board suite on 4c303694: 2612 tests, 2 known failures. Report: leak-report.md
Real p.sqlite and p.lead.start inspected (test data only) and moved out of the engine directory by the lead. final-review dispatched for the one scoped re-review.
Final runs on 4c303694, all rc=0: engine_hold 122, engine_wake 17, desk 224, bridge 378 pass 3 skipped, feed 117. No p.* file came back in the real engine directory.
Re-review (final-re-review.md): items 1 to 5 and 7 ADDRESSED, no code change required; Important 1 goes in the PR text (kill -TERM the engine PID, never `engine stop`).
Ruling: the two edits to claude/plugin/skills/remote-discord/SKILL.md (b4c5cf71, 077b4def) are reverted, because the file is in improve/protected.txt and the plan rules such edits out. The wording is offered in the PR text. Cost if wrong: the lead's rules say "status card" until the user approves the one-line edit.
Ruling: re-review Minor 1 is fixed after the wave (test first), because an approve line for `rm -rf <repo>/` showed no target. Commands are now shown as written. Cost if wrong: a long command loses its end in the 80-character cut; the linked card keeps it whole.
Ruling: re-review Minors 2 (guard gaps with `discover -p <file>`, shell=True) and 3 (the ping cuts a hold at 80 characters) are deferred. Cost if wrong: a leak through those paths goes unseen; a ping may lack the file name the board shows.
Follow-up check of dd0076d2 and a845dfb1 by final-review: OK, nothing above Minor. Minor accepted: a command that starts with `cd <worktree> && …` spends the 80-character line on that path (4 of 38 distinct real lines); the linked card keeps it whole.
On a845dfb1: desk + engine_hold + engine_wake 365/365, bridge 378 pass 3 skipped, feed 117 OK, test_lead_rules ALL PASS, fast tier 20 jobs ALL PASS, test_desk_e2e.zsh 17 ok ALL PASS.
