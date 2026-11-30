# SDD ledger — plan: docs/superpowers/plans/2026-11-26-stall-watch.md
Base: queue-fixes b81c319; plan refreshed at 55ae636 (refresh-stall-watch applied T1-T6 in order in a scratch tree, all green).
Ruling: build stall-watch on unmerged queue-fixes — same files — if queue-fixes is dropped the branch needs rebasing back.
Ruling: pre-flight scan taken from the refresh agent's scratch run of every diff in order, not repeated by the lead — if wrong, a task conflict shows up as a red verifyCommand.
| pair | shared | finding |
|---|---|---|
| T1,T2,T3 | none (disjoint files) | may run in parallel; T2's verify reads watch.py that T3 edits |
| T6 vs T1-T4 | paneclass, overview, server, watch, notify, discord_feed | sequential after T5, applied clean in scratch |
| T7 | docs/ARCHITECTURE.md | alone |
Each task: scratch result T1 85, T2 130, T3 250, T4 23, T5 1, T6 290 + real run OK.
Ruling: Task 6 also stops a killed-run entry expiring (KILLED_KEEP_S) while a usage-limit hold is open — A8 holds the teammate line and nudge, expiry would drop them — if wrong, an entry lives as long as the hold.
Ruling: Task 7 also corrects ARCHITECTURE "Overdue runs" (tmux-ctl runs are watched since queue-fixes) — the branch includes queue-fixes and its head is waiting for a push — if wrong, one doc sentence to move.
Task 1: dispatched impl-sample (mechanical, haiku), BASE 55ae636
Task 2: dispatched impl-sample (mechanical, haiku), after Task 1's commit
Task 3: dispatched impl-watch (standard, sonnet), BASE 55ae636
Batch 1-2: reviewed together (2 tasks)
Task 1: review dispatched rev-batch (standard, sonnet) on review-55ae636..7ccdd04.diff
Task 2: review dispatched rev-batch (standard, sonnet) on review-55ae636..7ccdd04.diff
Task 3: review dispatched rev-watch (standard, sonnet) on review-7ccdd04..ad2fcb1.diff
Task 3: Ruling: two Claude panes in one window must be tracked apart (key by window and pane id) — spec D1 says flat_since is per pane — if wrong, a slightly longer watch.json key.
Task 3: Ruling: when the pane is ready after the Esc but the line cannot be typed until esc_grace, send D3's lead nudge and alert anyway — the lead must learn of the interrupt — if wrong, one extra alert.
Task 3: Ruling: a live spinner with no token count stays flat-capable, and A4 (non-Bash tool calls) stands — no output for 30 min is the case the spec targets — if wrong, one Esc into a long tool call in queue mode.
Task 1: complete (commits 55ae636..42ad8ef, review clean)
Task 2: complete (commits 42ad8ef..7ccdd04, review clean)
Task 2: minor (deferred): overview.tool_child returns False, not None, when no claude process is found under the pane pid (fail-safe would be None)
Task 2: minor (deferred): no test fails if build() stops forwarding heads=
Task 2: minor (deferred): a mid-token row wrap yields tokens None
Task 2: Ruling: a long-lived background shell (Monitor, run_in_background) exempts its pane from the stall watch — follows D1/A4 as written — if wrong, a stalled agent with a monitor running is missed until the 60 min standstill post.
Task 3: Ruling: after the Esc, a live spinner with a different token count ends the stretch: nothing typed into the pane, D3 lead nudge and alert still sent (D4: alert only), a new stretch can start — plan-mandated defect (second hang unnoticed, false "interrupted" line) — if wrong, an interrupted agent that moves on never gets the re-read line.
Task 3: Ruling: when the line cannot be typed for esc_grace_s after the Esc, send the lead nudge and alert with D3's text (lead pane: alert "lead did not respond to Esc") — plan-mandated silent drop — if wrong, one extra alert.
Task 3: fix round 1/5 dispatched to impl-watch, FIX_BASE ad2fcb1
Task 3: Ruling: accepted impl-watch's choices — a teammate still flat at the grace gets only "did not respond to Esc"; the owed teammate nudge is its own watch.json entry with a 1 h expiry — if wrong, the lead gets one line fewer.
Task 6: Ruling: the owed teammate nudge does not expire while a usage-limit hold is open, same as the killed-run entry.
Task 3: fix round 1/5 (4 addressed, 0 open; commits ad2fcb1..442e41c)
Task 3: complete (commits 7ccdd04..442e41c, review clean)
Task 3: minor (deferred): watch.py:402-412 sends an owed nudge before checking its age (stale after board downtime)
Task 3: minor (deferred): watch.py:424 a live spinner with no token count after the Esc counts as resumed
Task 3: minor (deferred): watch.py:137 comment gives the old key shape
Task 4: dispatched impl-wire (standard, sonnet), BASE 442e41c
Task 5: dispatched impl-wire (standard, sonnet), after Task 4's commit
Task 5: Step 3 run by the lead on %3: (False, None) — real pane has `ready 2   [-]` under the task list, which TEAM_ROW_RE does not match; a long task label truncates the token count, giving (True, None).
Ruling: REVERSES "a live spinner with no token count stays flat-capable": tokens None is never flat and never counts as resumed — real pane evidence: a working lead would get an Esc after 30 min — if wrong, a hang with no count shown is caught only by the 60 min standstill post.
Ruling: fix TEAM_ROW_RE for `busy N`, `ready N`, `busy N · ready M`, optional `[-]`; and tool_child returns None when no claude process is under the pane pid (Task 2 minor, fail safe) — if wrong, a few stalls go unflagged.
Ruling: lead stall detection is blind while the lead's task label is long enough to cut off the count — accepted, reported to the user — if wrong, add a short activeForm rule to the orchestrator.
Fix F1: dispatched impl-wire (standard, sonnet), FIX_BASE 44168d7
Task 4: review dispatched rev-watch (standard, sonnet) on review-442e41c..44168d7.diff
Task 5: review dispatched rev-watch (standard, sonnet) on review-442e41c..44168d7.diff
Task 4: complete (commits 442e41c..b9f97ad, review clean)
Task 4: minor (folded into Fix F1): send_key in tmux copy mode only leaves the mode
Task 5: review: spec ❌ (AC5 live check, real git heads), quality Approved — folded into Fix F1; task stays open
Task 5: Step 3 after Fix F1: %3 (True, '411') — AC5 met
Task 5: fix round 1/5 dispatched (Fix F1, commits 44168d7..af64061)
Task 5: minor (deferred): typed lines to a pane in a tmux mode may be swallowed while reported as sent (server.tell_pane, inferred)
Task 5: fix round 1/5 (5 addressed, 1 open — TEAM_ROW_RE rejects bandLine rows like `busy 1 · ready 1 · ? 1`; commits 44168d7..af64061)
Task 5: fix round 2/5 dispatched to impl-wire, FIX_BASE af64061
Task 5: minor (deferred): a long team band that wraps in a narrow pane would read as transcript (no capture)
Task 5: fix round 2/5 (1 addressed, 0 open; commits af64061..12399e3)
Task 5: complete (commits b9f97ad..12399e3, review clean)
Task 6: dispatched impl-wire (standard, sonnet), BASE 12399e3
Task 6: Ruling: the usage-limit row is matched only at the row start (optionally after `⎿`), so quoted text cannot open a hold — confirmed false hold — if wrong, a limit line drawn with another prefix is missed and the nudges go on.
Task 6: Ruling: an interrupted entry a hold drops before anything was reported is reported then (Discord now, lead nudge owed until the hold ends) — if wrong, one extra alert.
Task 6: impl-wire past 300K (326K): finishes the anchor fix only, then shuts down; later work goes to a fresh teammate
Task 6: minor (deferred): board rejects an indented limit row without `⎿` that engine claude_tmux.js:211 accepts
Task 6: review dispatched rev-limit (standard, sonnet) on review-12399e3..e3970eb.diff
Task 6: complete (commits 12399e3..e3970eb, review clean)
Task 6: minor (deferred): no test for the standstill restart after a hold, or for the queue-mode gate on the hold post (two surviving mutants)
Task 6: minor (deferred): a zoneless reset time is wrong across a DST change; a later reset time on the line is ignored while held; a narrow pane can wrap `when`
Task 6: minor (deferred): a watch line queued just before the limit can still be typed; the held killed-run line matches pane id only; one try covers all projects' limit state
Task 6: Ruling: A8 stands — the night watch's lead-idle Discord alerts are not held, only nudges and keys — if wrong, Discord gets those alerts during a limit.
Task 7: dispatched impl-docs (standard, sonnet), BASE e3970eb
Final review dispatched rev-final (session level) on review-55ae636..8c7ca83.diff
Task 7: complete (commits e3970eb..8c7ca83; board suite 3548 OK rc=0; all.zsh 256 jobs ALL PASS rc=4 on second run)
Task 7: minor (deferred): engine "claude-tmux: resume returns a new handle for the same job" flaked once under load (ENOTEMPTY removing temp state dir); passes alone and at b81c319
Final review: With fixes (0 Critical; I1 one pass warns and Escapes after an observation gap; I2 waiting panes can get the Escape); no deferred minor blocks
Final fix wave dispatched fix-final (standard, sonnet), FIX_BASE 8c7ca83
Ruling: fix-final may run a second real-Claude Esc check with the agent-status mod loaded, on its own scratch server and scratch state — the watch reads pane state from the mod in real panes — if wrong, a scratch session writes a status file outside the live board.
Final fix wave: complete (commits 8c7ca83..474d686, re-review: I1 I2 N2 addressed)
Final: minor (deferred): an observation gap that starts after the warning still sends the Escape on the first pass after it
Real Esc gate (claude 2.1.332): after visible output or tool calls -> ready, empty input, typed line accepted; before any output the prompt is rewound into the input (tell_pane holds, alert only).
Ruling: accept two limits with no code change — no spinner while text streams (a mid-stream hang gets only the standstill post), and the early-Esc rewind — if wrong, those stalls need a manual look after the alert.
All 7 tasks + final review + fix wave complete at 474d686. Board suite 3555 OK rc=0 on 474d686.
OPEN before finishing: all.zsh on 474d686 rc=1, FAIL 2/256 (load ~9): board/test_stall_watch_real (rev pane sampled ('ready', False) at line 121 — fixed 0.5 s sleeps, the review's deferred minor) and zsh/test_repo_paths.zsh (dash/ttyd line, not touched by this branch). Both pass alone (rc=0).
NEXT: one teammate replaces the fixed sleeps in test_stall_watch_real with a bounded wait for the drawn screen; rerun all.zsh; then finishing (keep), metrics record --outcome kept, ledger archive, handoff.
Flaky test fix: dispatched flaky (standard, sonnet), BASE 474d686
Flaky test fix: complete (commits 474d686..e6fd5e4; test file 10x alone rc=0)
Ruling: the lead read the 17-line test-only diff instead of dispatching a re-reviewer — assertions unchanged, product code untouched — if wrong, a weak wait in one test goes unseen.
all.zsh on e6fd5e4: ALL PASS 256 jobs in 8m56s, rc=4 (over the 5 min budget, accepted)
Finishing: kept stall-watch (not pushed)
Ruling: stall-watch is kept, not pushed, although its stored answer is mr + merge when green — it is built on queue-fixes, whose push was denied by the auto mode classifier; push it after queue-fixes is merged — if wrong, the MR waits for one manual step.
