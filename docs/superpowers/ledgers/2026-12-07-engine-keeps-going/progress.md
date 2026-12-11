# SDD ledger — plan: docs/superpowers/plans/2026-12-07-engine-keeps-going.md
Rebased onto main 725d44aa on 2026-12-07 (docs-only branch commits).
Preflight: table in preflight.preflight.md (by preflight, standard sonnet); 9 findings, all rulings accepted:
Ruling F1: Task 6 also owns engine_cli.test.js, updates :90 usage line with |stop appended after note — AC demands it — one red Verify.
Ruling F2: Task 17 retargets to claude/plugin/skills/engine-queue/SKILL.md [Engine] lines 17-25, verifyCommand paths queue-mode→engine-queue — PR #28 moved them — lead keeps old rule text.
Ruling F3: Task 7 memo keyed by full spec string (or raw per-ref data filtered after) + test "two parts of one spec in one process each find their own plan" — spec §5 wording — wrong part's plan.
Ruling F4: Task 14 also owns engine_queue_parking.test.js:628 (answer held → answered text), add to its Verify — owns the text — late red.
Ruling F5: Task 5 also owns engine_core/engine_drop/engine_resume/engine_queue_report tests (+integrate/queue if a parked spec reaches finish), runs them in Verify (resume via tmux-ctl run), reports a grep of finish(/queue.run(/"failed — awaiting you" — constraint needs a list — hanging suite.
Ruling F6: Task 18 drop the "round-4 fresh fixer" parenthetical; three-part assertion is the contract — none.
Ruling F7: Task 7 Verify reads the line before the final uptime — command is right — misread.
Ruling F8: Task 18 fix_resume_max_tokens in both loadConfig returns, check in parsed branch — removes a guess — none.
Ruling F9: Task 5 keep-up predicate AND NOT_LEAD; Task 7 keep _reference_find_plan with oracle comment; Task 19 deny exactly Agent — consistency/AC/spec — minor.
Native tasks #1-#20 = plan tasks 1-20; dispatch from .tasks.json text.
Task 1: dispatched impl1 (standard, sonnet), BASE 5c07c43c
Task 1: review dispatched rev1 (standard, sonnet) on review-5c07c43c..9f5d5002.diff
Task 1: review rev1: spec ✅, quality needs fixes (2 Important). Fix round 1 sent to impl1 (+Minor 1 lazy allowRoots folded in).
Task 1: minor (deferred): exemptTarget lets a `.*` last segment through (not exploitable: rm refuses . and ..)
Task 1: minor (deferred): a non-list hold_allow_paths makes configFor drop the custom holds too (same as a bad holds list today)
Task 1: minor (deferred): test-engine-hold.sh fixture rm is not trap-protected
Task 1: minor (deferred): engine_scratch test links to the real HOME (read-only)
Task 1: re-review dispatched rev1 (standard, sonnet) on review-9f5d5002..06155e38.diff
Task 7: dispatched impl7 (standard, sonnet), BASE 06155e38 (parallel with Tasks 1-2; files disjoint: board/metrics.py, board/tests/test_metrics_find_plan.py)
Task 1: fix round 1/5 (3 addressed, 0 open; commits 9f5d500..06155e3)
Task 1: complete (commits 5c07c43..06155e3, review clean)
Task 2: dispatched impl2 (standard, sonnet), BASE 06155e38
Task 1: minor (deferred): a stale hold-test-<pid> dir from a crashed run with the same pid makes engine_scratch setup throw
Task 2: review dispatched rev2 (standard, sonnet) on review-06155e38..f4f407fd.diff
Ruling T2-C1: hold judges every rm in a command (held if any is), not only the first — Tasks 1-2 newly let `rm -rf <scratch>; rm -rf /` through where a $/outside first rm held the whole command before — cost if wrong: one extra fix in hold.js; folded into Task 2 fix round with the review findings
Task 2: review rev2: spec ✅, quality Approved (0 C/I, 3 minor). Fix round 1 sent to impl2 on lead ruling: T2-C1 every rm judged; T2-C2 a command with `ln` loses the scratch/allow exemption (same-command symlink); fast tier run (Global Constraints).
Ruling T2-C2: command containing ln gets no scratch/allow exemption — realpath can't see a link made in the same command — cost if wrong: a scratch rm next to an ln is held needlessly (one approval).
Task 2: minor (deferred): quote-rule table row doesn't discriminate (only the unit test does)
Task 2: minor (deferred): S=-rf substitutes a flag-like word (harmless)
Task 1: note: implementer did not run the fast tier (Global Constraints); covered by Task 2's fix-round fast run and the final review
Task 2: fast-tier run tested main (tests window cwd), re-run requested from the worktree; template fixed
Task 2: re-review dispatched rev2 (standard, sonnet) on review-f4f407fd..caa3026f.diff
Task 2: fix round 1/5 (2 addressed, 0 open; commits f4f407f..caa3026)
Task 2: minor (deferred): LN check is lexical; `x=ln; $x -s`, cp -s, node symlinkSync still pass — add a residual comment line
Task 2: complete (commits 06155e3..caa3026, review clean)
Task 3: dispatched impl3 (frontier, fable), BASE caa3026f
Task 11: dispatched impl11 (mechanical, haiku), BASE caa3026f (parallel; files disjoint)
Task 7: review dispatched rev7 (standard, sonnet) on review-c1f52127..0b0222f0.diff
Task 11: review dispatched rev11 (standard, sonnet) on review-caa3026f..c1f52127.diff (single mechanical task, no batch)
Task 7: note: verifyCommand run in parts, no single exit code; parts rc 0; find_plan 0.7 s at load 9.3 (baseline 55.4 s)
Task 3: ruling: impl3 may edit engine_db.test.js:321 (holds column list gains rule, path) — the db change makes it red — none
Task 11: concern engine/lib/desk/index.js TAP lacks hold alternative — owned by Task 9 (modifies TAP); carry into Task 9 dispatch
Task 11: review rev11: spec ✅, quality Approved; ⚠️ engine TAP → Task 9 owns it (index.js TAP in its Files)
Task 11: minor (deferred): malformed-id test loop builds source_id from bad.length, not the loop index
Task 11: minor (deferred): TAP_RE test does not assert the cancel shape
Task 11: complete (commits caa3026..c1f5212, review clean)
Task 3: bounced 1/2 (engine_db.test.js red: holds columns :321 + loadConfig hold_allow_paths from Task 1); whole engine suite requested
Task 3: green after bounce (verify 136/0, engine_db 18/0; whole engine 1029/1030, engine_integrate.test.js:574 SIGTERM-timing test red under load, passes alone — flake watch)
Task 3: review dispatched rev3 (standard, sonnet) on review-0b0222f0..f04cb5e6.diff
Task 3: review rev3: spec ✅, quality Approved; ⚠️ engine_integrate:574 flake — re-check at final review/merge
Task 3: minor (deferred): a file pass never sets used_at (no readers today)
Task 3: minor (deferred): test "main checkout" is a plain dir, not a linked worktree
Task 3: minor (deferred): an Edit pass also covers Write/MultiEdit on the same path (by design)
Task 3: complete (commits 0b0222f..f04cb5e, review clean)
Task 4: dispatched impl4 (standard, sonnet), BASE f04cb5e6
Task 9: dispatched impl9 (standard, sonnet), BASE f04cb5e6 (parallel; files disjoint)
Task 3: minor (deferred): expired file passes are never cleaned up
Task 9: review dispatched rev9 (standard, sonnet) on review-f04cb5e6..29cc1cde.diff
Task 9: review rev9: spec ✅, quality Approved; ⚠️ confirm-first gating → Task 10
Task 9: minor (carried to Task 10, same lines): card marked used before actions.run in hold and opt branches (index.js:101-120); no test asserts the hold ruling line; desk_hold "typed text never answers" asserts nothing useful
Task 9: complete (commits f04cb5e..29cc1cd, review clean)
Task 10: dispatched impl10 (standard, sonnet), BASE 29cc1cde (parallel with Task 4; files disjoint); carries Task 9 minors on its lines
Task 4: review dispatched rev4 (standard, sonnet) on review-29cc1cde..ee71ea47.diff
Task 4: review rev4: spec ✅, quality Approved; ⚠️ desk renderers don't need `stored` (new field, park question text unchanged) — accepted
Task 4: minor (deferred): "approve is asked once" passed at RED (regression guard only; held + newer-change tests are the proof)
Task 4: minor (deferred): two of the three header-listed mutations not evidenced
Task 4: minor (deferred): held test frees the turn by raw SQL UPDATE, not the end-of-spec path
Task 4: complete (commits 29cc1cd..ee71ea4, review clean)
Task 5: held until Task 10 commits (shared tree; Task 10 verify runs desk_core.test.js, which Task 5 rewrites)
Task 10: review dispatched rev10 (standard, sonnet) on review-ee71ea47..2faca6cc.diff
Task 5: dispatched impl5 (frontier, fable), BASE 2faca6cc
Ruling T9/T10-ruling-line: the hold ruling line stays as the existing `approve (from Discord): <question>` text; the plan's "user chose … from Discord <time>Z" wording names no existing code and changing record_ruling is outside both tasks — cost if wrong: one wording change in core.js record_ruling later
Task 10: review rev10: spec ✅, quality Approved; ⚠️ fixture origin (rev9 confirmed real core drain for the same harness), ruling line per Ruling T9/T10, confirm prefix passes per report — accepted
Task 10: minor (deferred): actions.js holdRule duplicates holdHash's awaiting_you query (extract holdStored)
Task 10: minor (deferred): lead: answers return no ok, so an opt: tap on a lead question card no longer marks it used
Task 10: minor (deferred): index.js:141 takes the first unused card for the wait; no hash filter
Task 10: minor (deferred): a Confirm that answers nothing leaves the Confirm card unused (re-tappable, harmless)
Task 10: minor (deferred): "confirm tap twice" asserts only the signal count
Task 10: complete (commits ee71ea4..2faca6c, review clean)
Task 16: dispatched impl16 (standard, sonnet), BASE 2faca6cc (parallel with Task 5; bridge files only)
Task 16: review dispatched rev16 (standard, sonnet) on review-2faca6cc..e2d2427d.diff
Task 16: implementer set the native task completed before review; lead reset it to in_progress
Task 16: review rev16: spec ✅, quality Approved; Minor 2 confirmed as an AC test gap (retry on a later tick untested) → fix round 1 sent to impl16 (+ Minor 4 comment)
Task 16: minor (deferred): deskLib.render called twice per edit
Task 16: minor (deferred): no "newest of several" desk_msgs test
Task 16: ⚠️ edit-card shape is hand-built in tests → Task 15 dispatch must match it (carry)
Task 16: re-review dispatched rev16 (standard, sonnet) on review-e2d2427d..e956824b.diff
Task 16: fix round 1/5 (3 addressed, 0 open; commits e2d2427..e956824)
Task 16: complete (commits 2faca6c..e956824, review clean)
Lead resumed from handoff 2026-12-07 (session 6bcacb4c); native tasks recreated for 5,6,8,12–15,17–20 (goal + metadata fence; full text in plan).
Task 5: dispatched impl5 (frontier, fable) — respawn, continues uncommitted edits, BASE 2faca6cc
Task 5: green check ok (verify # fail 0 rc=0; fast ALL PASS rc=0); DONE_WITH_CONCERNS (RED unwitnessed, load reds) → review
Task 5: review dispatched rev5 (standard, sonnet) on review-e956824b..a22bbe2f.diff
Task 5: complete (commits e956824..a22bbe2, review clean)
Task 5 minors (final review): engine_idle test 12 mk() twice → after-hook restore order may re-point TC_ENGINE_DIR/TC_STATE; awaiting_you+NULL outcome with no wait would idle forever (no path found); idle keeps awake on until answer/stop (Task 6); engine_resume leak-check red under load uncaptured; +2 more in task-5-review.rev5.md
Task 6: dispatched impl6 (standard, sonnet), BASE a22bbe2f
Task 6: green check ok (verify # fail 0 rc 0; fast ALL PASS rc=0); DONE_WITH_CONCERNS (stop accepted while idle persists if a spec reactivates)
Task 6: review dispatched rev6 (standard, sonnet) on review-a22bbe2f..9b0077f6.diff
Task 6: review rev6 spec ✅ quality Approved 0C/0I/4M
Ruling: fix the latched stopAsked now (clear when finish returns false) — rev6 shows a later idle would force-fail parked specs, against A1 — one small fix round
Task 6: fix round 1/5 (latched stop) → impl6, FIX_BASE 9b0077f6
Task 6: fix round 1 committed 727f0529 (RED→GREEN, verify # pass 61 # fail 0); re-review → rev6 (standard, sonnet)
Task 6: re-review rev6 fix approved (narrow cancel correct); minor: desk-busy keep-stop path untested
Task 6: complete (commits a22bbe2..727f052, review clean after 1 fix round; verify rerun # pass 61 # fail 0 rc=0)
Task 8: dispatched impl8 (standard, sonnet), BASE 727f0529
Task 8: green check ok (144 pass 0 fail rc=0; fast ALL PASS rc=0); DONE_WITH_CONCERNS (3 test files outside list; fake children only)
Task 8: review dispatched rev8 (standard, sonnet) on review-727f0529..21c52d91.diff
Task 8: review rev8 spec ❌ quality Needs fixes 0C/3I/6M (no leak check; vacuous replay test; spawn cmd/cwd/env unasserted)
Task 8: minor (deferred): resume test upToEnd weakens "nothing follows spec_done" (asked as cheap fix); +5 in task-8-review.rev8.md
Task 8: ⚠️ no real cp.spawn of metrics record in new tests → Task 20 must confirm a real record finishes < 300 s
Task 8: fix round 1/5 → impl8, FIX_BASE 21c52d91
Task 8: fix round 1 committed 10caeaab (3 I fixed + resume filter; found+fixed resume/run killing record child, cli.js 1 line out of list); covering 306/307 (leak check: live tmux session rename, environmental); fast ALL PASS rc=0 → re-review rev8
Task 8: fix round 1/5 (3 addressed, 0 open — leak check, real replay, spawn pins; commits 21c52d9..10caeaa)
Task 8: complete (commits 727f052..10caeaa, review clean after 1 fix round)
Task 8: minor (deferred): final review — check other eng.stop() call sites for the early-stop-kills-record problem; engine_resume leak check trips on live tmux session renames
Task 12: dispatched impl12 (standard, sonnet), BASE 10caeaab
Task 12: green check ok (# pass 14 # fail 0 rc=0; fast ALL PASS rc=0); DONE
Task 12: review dispatched rev12 (standard, sonnet) on review-10caeaab..aa470a98.diff
Task 12: complete (commits 10caeaa..aa470a9, review clean)
Task 12: minor (deferred): core.js:79 STALE_S comment still says "or a held answer"; replaced-by-open-question test doesn't assert stale() empty while held. ⚠️ Task 20: confirm no stale_wait follows an answer_held on the live engine
Task 13: dispatch prepared (task-13-dispatch.md, BASE aa470a98), NOT dispatched — usage limit reached; next: spawn impl13 (standard, sonnet)
Task 13: dispatched impl13 (standard, sonnet), BASE aa470a98
Task 13: impl13 window died (uncommitted edits, no report); respawned impl13 (standard, sonnet) to continue from them, BASE aa470a98
Task 13: green check ok (39 pass 0 fail rc=0; fast ALL PASS); DONE_WITH_CONCERNS (RED reconstructed; Discord can't replace a held answer)
Task 13: review dispatched rev13 (standard, sonnet) on review-aa470a98..ca0737de.diff
Task 13: complete (commits aa470a9..ca0737d, review clean; rev13 re-ran mutations M1-M9)
Task 13: minor (deferred): Task 20 — old-format answer_held events after the lead file's last seq are replayed as lead lines on first publish after restart (lead.js:19); replacing answer landing as the turn frees applies with no line (core.js:776); answerableWait duplicates newestWait SQL (inbox.js:101). ⚠️ after Task 15 Discord cannot replace a held answer (CLI only)
Task 14: dispatched impl14 (standard, sonnet), BASE ca0737de
Task 17: dispatched impl17 (standard, sonnet), BASE ca0737de
Task 17: review dispatched rev17 (standard, sonnet) on review-ca0737de..677f0614.diff
Task 17: minor (final review): engine-queue SKILL.md:23 `resumes after <spec>` -> `<running spec>`; :21 tell the lead not to signal a hold answer typed in Discord (ask for the button)
Task 17: complete (commits ca0737de..677f0614, review clean)
Task 14: impl14 DONE_WITH_CONCERNS, commit 1c3658dc, green (45/0, fast ALL PASS)
Task 14: review dispatched rev14 (standard, sonnet) on review-677f0614..1c3658dc.diff
Task 15: dispatched impl15 (standard, sonnet), BASE 1c3658dc
Task 14: Ruling: waitsFor must equal core.js holder() (skips an integrating integrate-only spec) — global constraint "<running spec> is the turn's holder" binds over the brief's narrower definition — if wrong: one shared helper more than needed
Task 14: minor (deferred): cli.js:256 a worker-ended wait on a parked spec shows awaiting_you but is absent from --waiting; untested
Task 14: minor (deferred): engine_status_answered.test.js:115,:128 force states with raw UPDATE specs; :128 held-fail state hand-made
Task 15: impl15 DONE_WITH_CONCERNS, commit f4bc52c2, green (80/0, bridge 62/0/3 skip, fast ALL PASS); holderOfTurn to switch to queue.holder(db) after Task 14 fix lands, then review
Task 14: fix round 1/5 (impl14: queue.holder(db, but) shared by cli/core; commit d665ff7d; covering 62/62 + 101/101, fast ALL PASS)
Task 14: re-review dispatched rerev14 (standard, sonnet) on review-f4bc52c2..d665ff7d.diff
Task 14: fix round 1/5 (1 addressed, 0 open; commits f4bc52c2..d665ff7d)
Task 14: complete (commits 677f0614..d665ff7d, review clean)
Task 15: follow-up 7e8eab36 (holderOfTurn uses queue.holder), green (81/0, fast ALL PASS)
Task 15: review dispatched rev15 (standard, sonnet) on review-1c3658dc..7e8eab36.diff
Task 15: minor (deferred): desk/index.js:181 queue.holder(db) should exclude c.spec (card can name itself after a crash between drain and edit)
Task 15: minor (deferred): desk/index.js:182 no-holder fallback regex-parses the lead line, untested; prefer an `after` field on answer_held
Task 15: minor (deferred): desk paused + holder finished: a new terminal answer applies at once, card keeps the old answer (brief-mandated)
Task 15: minor (deferred): no test edits/taps an approval-hold card (Approve/Deny), only option cards
Task 15: cannot-verify -> Task 20: the edited card as rendered in Discord (engine card fed to the live bridge)
Task 15: complete (commits 1c3658dc..7e8eab36, review clean)
Task 18: dispatched impl18 (standard, sonnet), BASE 7e8eab36
Task 18: Ruling: impl18 may edit engine_holds_core, engine_core (canned transcript fixtures) and engine_db.test.js:158 (new config key) — "no transcript → fresh" changes their fixtures, no assertion weakened — if wrong: a fixture hides a regression
Task 18: Ruling: fix_session written before backend.start for fresh, right after backend.resume returns (before dispatched) for a resume; a refused resume falls back with one resumed:false event — the AC's "before the worker starts" cannot know a refusal in advance — if wrong: event order differs from the spec's wording
Branch: engine_queue.test.js "a gate stub that exits 0…" red on a clean export of 7e8eab36 (impl18): not Task 18; final review must classify (env vs regression; compare main)
Task 18: impl18 DONE_WITH_CONCERNS, commit df1887ae, green (102/0, fast ALL PASS, engine 1133/1134 = the base red); one combined run stalled in engine_core after test 71, not reproduced (final review: note)
Task 18: review dispatched rev18 (standard, sonnet) on review-7e8eab36..df1887ae.diff
Task 18: Ruling: board/ctxsize.py skips `<synthetic>` assistant lines (zero usage after rate limits/API errors) so "last size" is the last real turn; impl18 may edit ctxsize.py + its tests — real transcripts show 0 read after a 248,746-token turn, so a big session resumes after a usage-limit rerun — if wrong: another caller that wanted synthetic lines counted
Task 18: minor (deferred): core.js:1449 repeats the 100000 literal; "no session to resume" text and crash dedupe untested
Task 18: fix round 1/5 (impl18: ctxsize skips <synthetic>; commit f5b0c61c; 103/0, fast ALL PASS, board 2508/1 = test_metrics_append stderr count, passes alone on branch and base)
Task 18: re-review dispatched rerev18 (standard, sonnet) on review-df1887ae..f5b0c61c.diff
Branch: board test_metrics_append stderr-line count red in a full board run, passes 12/12 alone on branch and base (impl18): final review to classify
Task 18: fix round 1/5 (1 addressed, 0 open; commits df1887ae..f5b0c61c)
Task 18: complete (commits 7e8eab36..f5b0c61c, review clean)
Task 19: dispatched impl19 (standard, sonnet), BASE f5b0c61c
Task 19: Ruling: report prints `- Agent calls denied: <n>` for every spec, 0 included — the brief's AC; the lead's Decided line ("nothing extra") was wrong — none
Task 19: impl19 DONE, commit 62ab39d3, green (125/0 + hook 18/0, fast ALL PASS, engine_core 90/90)
Task 19: review dispatched rev19 (standard, sonnet) on review-f5b0c61c..62ab39d3.diff
Task 19: minor (deferred): Agent hook inputs hand-written in tests (real tool name checked: 27 Agent, 0 Task); no test for a write-locked db (probed: denied in 5.4 s < 10 s); core.js:1521 resumed-after-hold brief text not in the brief test; hold.js:271 comment stale
Task 19: cannot-verify -> Task 20: one real Agent call in an engine job is denied with one agent_denied event
Task 19: complete (commits f5b0c61c..62ab39d3, review clean)
Final: review dispatched finalrev (session, opus) on review-725d44aa..62ab39d3.diff
Final: review: 1 Critical (C1 desk answeredCards walks old answer_held events: edits 27 old cards / throws with no holder), 2 Important (I1 engine_queue:430 regression from Task 8 async record; I2 old hold with no stored.rule approves on one tap), 7 Minor; board test_metrics_append pre-existing on main
Final: fix wave fixfinal (standard, sonnet): 80b9ec56 + 175e4b84 (C1, I1, I2, text, T15 minor 1); engine 1152/1152, fast ALL PASS; backup live db: 0 edits, no throw
Final: re-review on review-62ab39d3..175e4b84.diff by finalrev (session, opus)
Final: re-review clean (7/7 addressed, no new breakage); c139 keeps its old card text (acceptable); minors left: skipped event re-checked per tick; desk_cursor replay checked live in Task 20 rebuild --check
