# SDD ledger — plan: docs/superpowers/plans/2026-11-25-engine-queue-fixes.md
Spec: docs/superpowers/specs/2026-11-25-engine-queue-fixes-design.md. BASE a953bc4 (plan on a4778f8).
## Pre-flight scan
| pair / task | produces → consumes | found |
|---|---|---|
| 2 → 8 | all.zsh per-job `FAIL <job> (<s>s) <log>` + unchanged summary `FAIL n/total: a, b`; `--job` | evidence.js SUMMARY/JOB_LINE regexes match Task 2 format: ok |
| 7 → 8,9,10 | integrate Promises, locks.js take/release/clearAll/expire/holderOf, ctx.sleep/now, core.integrateOnly, events lock_wait/lock_expired | fixed in Global Constraints; serial 7→8→9→10: ok |
| 7,10 db.js; 7,8,9,10 core.js/integrate.js; 8,9 policy.js; 7,8 cli.js? (8 no) | shared files | serialized by blockedBy: ok |
| 3 queue_report.js; 8 flake events | Task 3 renders `flaky:` from flake events Task 8 emits | event shape {phase, jobs, logs} named in Task 8; Task 3 must read `jobs` — check at Task 8 review |
| 1-6 | disjoint files, no deps | parallel-safe |
| each task 1-6 | diffs + tests run by planner in scratch on a4778f8 | self-consistent per planner report |
| 7 | frontier, no Steps | ok |
| 11 | full suites | ok |
Ruling: Tasks 1,2,3,5,6 go to one mechanical implementer in sequence and one batch review; Task 4 and Task 7 run in parallel on disjoint files — files lists share no path — cost if wrong: a shared-index commit race, guarded by path-scoped commits.
Ruling: crossplan agent skipped for batch 2026-11-25-1 (2 specs; manifest shows the hard order); lead wrote the one order relation — cost if wrong: a missed interface relation between desk and queue-fixes surfaces at desk's stale check instead.
Tasks 1,2,3,5,6: dispatched impl-mech (mechanical, haiku), BASE a953bc4
Task 4: dispatched impl-watch (standard, sonnet), BASE a953bc4
Task 7: dispatched impl-core (frontier, fable), BASE a953bc4
Task 4: Ruling: cap_for takes the first process line (chain, root, subtree root-first) matching any cap, not the first cap matching any line — the plan diff would cap every full all.zsh at node --test's 360 s; real ps capture shows the engine job under all.zsh — cost if wrong: a nested run gets its outer command's cap (longer) instead of its own
Task 7: Ruling: rebuild.js tablesOf skips locks (runtime state, not replayed) — outside the files list, approved — cost if wrong: rebuild --check stops reporting a lock row, which is never replayable anyway
Task 1: impl-mech DONE b3804aa (bounce check: verify ALL PASS rc=0 in report)
Task 2: impl-mech DONE 13ddd2a (bounce check: verify ALL PASS rc=0 in report)
Task 3: impl-mech DONE ec16c9f (bounce check: pass 21 fail 0 rc=0)
Task 5: impl-mech DONE c210566 (bounce check: 42 OK rc=0)
Task 6: impl-mech DONE 4d5390a (bounce check: 79 OK rc=0)
Batch 1,2,3,5,6: review dispatched rev-batch (standard, sonnet) on review-a953bc4..4d5390a.diff
Batch 1-6 (1,2,3,5,6): reviewed together (5 tasks)
Task 2: complete (commits a953bc4..13ddd2a, review clean)
Task 2: minor (deferred): interrupt path keep_failed untested; --job full:false untested; interrupt msg omits kept-log path
Task 3: complete (commits 13ddd2a..ec16c9f, review clean)
Task 3: minor (deferred): seenLines validates only `at` (malformed kill line renders undefined/NaN); node:sqlite ExperimentalWarning in log
Task 5: complete (commits ec16c9f..c210566, review clean)
Task 5: minor (deferred): MultiTaskLineTest after unittest.main(); `Tasks 1, 2, and 3:`/`Tasks 1+8:`/`Tasks 6-4:` yield no tasks silently (1+8 is a real ledger shape); test_list_forms lacks mutation comment
Task 6: complete (commits c210566..4d5390a, review clean)
Task 6: minor (deferred): mutation comment says delete setUp, run removed setUp+tearDown
Task 1: minor (deferred): bin/tmux-ctl:865 still exports TC_SESSION=$SESSION (_web-N) for other engine subcommands
Task 1: fix round 1 dispatched to impl-mech: test_engine_start.zsh:135 assert rc 1 + exact `unknown variable` text; :122/:142 tt_wait expands count once (plan-mandated minor, folded in)
Task 1: fix round 1/5 (small, mechanical re-review) commit 83794ad; re-review dispatched rerev-t1 (mechanical, haiku)
Task 1: fix round 1/5 (2 addressed, 0 open; commits 4d5390a..83794ad)
Task 1: minor (deferred): check pins tmux 3.8's exact `unknown variable` wording
Task 1: complete (commits a953bc4..83794ad, review clean)
Task 7: impl-core DONE_WITH_CONCERNS 9c41862 (bounce check: 113 pass rc=0); review dispatched rev-core (frontier, fable) on review-83794ad..9c41862.diff
Task 3: follow-up dispatched to impl-core: improve_holds.test.js:408 expects old section list, red since ec16c9f (missed by Task 3 verify, which ran one file)
Task 3: follow-up 934150b (improve_holds 18 pass rc=0); re-review dispatched rev-batch (standard, sonnet)
Task 3: follow-up re-review ADDRESSED (commits 83794ad..934150b)
Task 4: impl-watch DONE ff771aa (bounce check: 65 OK rc=0); review dispatched rev-batch (standard, sonnet) on review-4d5390a..ff771aa.diff
Task 7: review rev-core: spec ❌ 1 Important (lock wait through the real core untested: removing wakeWaiters() from tick passes every D10 test), 6 Minor
Task 7: Ruling: minors 1 (stop/timeout kills only zsh -c, suite children survive a restart), 2 (suite lock time set once; a multi-verifyCommand run past 40 min expires in use) and 5 (red-suite release test has no failing mutation) fold into fix round 1 — they break D10's "at most one suite" or are a guard with no proof — cost if wrong: a slightly larger fix round
Task 7: minor (deferred): 50 ms real-time grace inside fake-clock ticks; mutation comments far from their tests; data listeners on leftover pipes after exit grace
Task 7: fix round 1 dispatched impl-core2 (standard, sonnet) — original implementer shut down past context budget
Task 4: review rev-batch: spec ✅, quality Needs fixes, 2 Important (stale open record superseded by a later run in the same window → lead-typed command killed; any caller not named exactly `claude` is a killable mate: claude-next during relay, shell, tasks), 6 Minor
Task 4: Ruling: minors 1 (UnicodeDecodeError on a torn runs file crashes pane_runs/server), 2 (redaction leaks: ://u:p@ss@host, ://:pw@, pw with /, quoted --token values) and 5 (never-killed evidence covers only the closed case) fold into fix round 1 — a crash, a secret leak and an all/none claim without full evidence — cost if wrong: a larger fix round
Task 4: minor (deferred): node --require x …/claude not detected; five new tests lack mutation comments; caps-file stderr lines in verify output
Task 4: fix round 1 dispatched to impl-watch
Task 4: Ruling: a newest window record closed with exit 124 (tmux-ctl run -t timeout) on a still-busy pane counts as open — otherwise D7 never reaches runs past 600 s, which the long caps target — cost if wrong: a run the caller abandoned at timeout is still killed at its cap (it was over cap anyway)
Task 4: Ruling: M5 "shown anywhere" covers the Activity drawer's run cmd; redact() applied where the board serves it (one file beyond the list) — cost if wrong: one extra file touched
Task 4: Ruling: the exit-124 rule is narrowed: such a record owns only a process the run started (start time within [ts-2s, ts+duration+2s]), so a later typed command is never killed — cost if wrong: a run that re-forks its root after the window is not attributed
Task 4: Ruling: redact() also in board/discord_feed.py:431 (run cmd posted to Discord) — cost if wrong: one more file touched
Task 4: fix round 1 commit 4c318cb (96 OK rc=0, 44 mutations 0 survivors); Ruling: redact() also in board/discover_tests.py (run cmd into a discover finding posted to Discord) — cost if wrong: one more file touched
Task 4: discover commit e5c5d16 (272 OK rc=0); re-review dispatched rev-batch (standard, sonnet) on review-t4-fix1.diff
Task 4: fix round 1/5 (7 addressed, 0 open; commits ff771aa..e5c5d16)
Task 4: minor (deferred): redact leftovers ($'…', mid-word quote, backslash-space); 3 new minors in rereview-t4-fix1.report.md; board suite on final head not yet run (Task 11 owns it)
Task 4: complete (commits 4d5390a..e5c5d16, review clean)
Task 7: fix round 1 commit 539a7e4 (118 pass rc=0; npm test 689/691: engine_resume kill-after-dispatched event order, passes alone); re-review dispatched rev-core (frontier, fable)
Task 7: fix round 1/5 (4 addressed, 1 open — (ii) 50 ms real-time grace in core.js makes event order load-dependent, engine_resume flakes; caused by 9c41862; commits 9c41862..539a7e4)
Task 7: Ruling: (ii) fixed in core.js (event order independent of wall time: a fixed number of event-loop turns, not a 50 ms race), not by loosening the resume test — the production order must not depend on load — cost if wrong: a fast integrate no longer ends in its own tick, one extra tick of latency
Task 7: Ruling: SIGKILL escalation folded into round 2 (group SIGTERM, then SIGKILL after 10 s) — a suite that traps SIGTERM hangs the run — cost if wrong: a suite's cleanup is cut short after 10 s
Task 7: fix round 2 dispatched to impl-core2
Task 4: board suite on 4c318cb clone: 3433 tests, 1 failure test_metrics_backfill.RealStateTest, location-dependent (fails same at a4778f8 clone; OK alone on 539a7e4)
Task 7: fix round 2 commit 7832f57 (121/121 rc=0; npm test 694/694 rc=0; resume 26/26 x3 under load); re-review dispatched rev-core (frontier, fable)
Task 7: fix round 2/5 (2 addressed, 0 open; commits 539a7e4..7832f57)
Task 7: minor (deferred): real claude_tmux backend: fast suite's step events can land inside a close pair; stop() returns before a TERM-ignoring suite is dead (≤10 s overlap); SIGKILL watcher counts 100 polls not seconds (test allows 25 s; may flake under load), +15 s to engine_integrate.test.js; reviewer ran no probe of the watcher (classifier refused)
Task 7: complete (commits 83794ad..7832f57, 2 fix rounds, review clean)
Task 8: dispatched impl-t8 (standard, sonnet), BASE 7832f57
Task 8: Ruling: impl-t8 may edit engine/test/engine_db.test.js:162 (loadConfig deepEqual gains test_rerun: null) — cost if wrong: one more test file touched
Task 8: re-dispatched impl-t8 (standard, sonnet) after handoff, BASE 7832f57, from checkpoint
Task 8: commit 91066aa (verify 174/174 rc=0; npm test 717/717 rc=0)
Task 8: review dispatched rev-t8 (standard, sonnet) on review-7832f57..91066aa.diff
Task 8: review rev-t8: spec ❌, 0C/2I/6m (I1 tests_red parks bare, I2 last-lines cut from end; both plan-mandated)
Task 8: Ruling: I1 and I2 fixed in Task 8 (spec D13 names tests_red parks and the 1500 cap; no later task covers them) — cost if wrong: one fix round of extra work
Task 8: minor (deferred): rerunArgv $&/$' expansion breaks quoting; empty output renders "last lines: "; logged stops at first red command so a green rerun skips later commands; rerun exit 127/unknown job labelled still red alone; failing() picks up nested FAIL lines; runTests has no production caller and repeats testsWithRerun's lines
Task 8: fix round 1 dispatched to impl-t8 (fix-t8-r1.md), FIX_BASE 91066aa
Task 8: fix round 1 commit 02380ec (covering 180/180 rc=0; npm test 723/723 rc=0); re-review dispatched rerev-t8 (standard, sonnet) on review-91066aa..02380ec.diff
Task 8: fix round 1/5 (2 addressed, 0 open; commits 91066aa..02380ec)
Task 8: minor (deferred): evidence cuts (400/160/250) apply even with room, a 600-char ruling loses its closing "Revert the merge?"; permission-prompt, budget-cap, unknown-cost (core.js:869) and approval-hold (core.js:755) parks during tests_red_after_merge carry no evidence though fail reverts the merge
Task 8: complete (commits 7832f57..02380ec, review clean)
Task 9: dispatched impl-t9 (standard, sonnet), BASE 02380ec
Task 9: Ruling: "no checks reported" merges only on a poll >= 60 s after the watch started (first poll waits), since gh reports none before CI registers — cost if wrong: a repo with no CI merges one minute later
Task 9: Ruling: refused-merge park keeps "gh pr merge refused on <url>: <last line>" and appends " (<the is-not-mergeable line>)" when it differs (gh prints hints after it) — cost if wrong: a longer question
Task 9: Ruling: impl-t9 may edit engine/test/engine_db.test.js:162 (loadConfig deepEqual gains pr_watch_timeout_min: 60, as Task 8's test_rerun) — cost if wrong: one more test file touched
Task 9: minor (deferred): engine_compile.test.js:129 and engine_schedule_rules.test.js:29,:86 red when npm test runs on a TTY (FORCE_COLOR from node's runner; red at 02380ec too; green with NO_COLOR=1 or redirected)
Task 9: commit 5db27ac (verify 150/150 rc=0; npm test redirected 750/750 rc=0; 36 mutations killed)
Task 9: review dispatched rev-t9 (standard, sonnet) on review-02380ec..5db27ac.diff
Task 9: rev-t9 stalled 16 h ("thinking", no output, no report), killed; review dispatched rev-t9b (standard, sonnet) on review-02380ec..5db27ac.diff
Task 9: review rev-t9 (report written 18:41Z) + check rev-t9b: spec ✅, quality needs fixes, 0C/2I/7m (I1 pull reason is fetch progress; I2 silent gh reported as pending)
Task 9: Ruling: M3 in scope — a first look never merges, green merges only on a look >= 60 s after the watch started (slow CI may not have registered) — cost if wrong: every PR merge waits one extra minute
Task 9: Ruling: M7 in scope (D12 merge-once) — a failed gh pr view parks "cannot tell whether <url> is merged", never merges blind — cost if wrong: one extra park on a flaky gh
Task 9: Ruling: I2 wording keeps D12's pending text and appends "(gh gave no answer: <last line>)", SITE_RECS pr_noanswer — cost if wrong: question wording
Task 9: minor (deferred): M1 base clip 400 cuts check names mid-name; M2 PR merged by hand while red never completes; M4 no CHECKS.mr_automerge (kill parks cannot_tell); M5 queue_report shows no merge/MR link for PR-merged spec; M6 no test pins integrateOnly for pr_watch at intent, default-60 test lacks mutation comment
Task 9: fix round 1 dispatched to impl-t9f (standard, sonnet; fresh: impl-t9 past 300K context), FIX_BASE 5db27ac
Task 9: fix round 1 commit 2965386 (covering 156/156 rc=0; npm test 756/756 rc=0 on run 2, run 1 755/756 engine_migrate leak check hit by the real wake launchd job); re-review dispatched rerev-t9 (standard, sonnet) on review-5db27ac..2965386.diff
Task 9: minor (deferred): engine_migrate.test.js leak check flakes when the real com.user.agent-board-engine-wake job writes wake.last during the run; gh "unknown flag" puts a help footer on the last line, so the no-answer reason quotes the footer
Task 9: fix round 1/5 (4 addressed, 0 open; commits 5db27ac..2965386)
Task 9: minor (deferred): ENOENT test (engine_pr_watch.test.js:260) fails on a host with gh in /usr/bin or /bin; pull file list in the outcome is uncapped (integrate.js:369); spec D12 text does not state the 60 s first-look rule (ruling only)
Task 9: complete (commits 02380ec..2965386, review clean)
Task 10: dispatched impl-t10 (standard, sonnet), BASE 2965386
Task 10: Ruling: keep as briefed (impl-t10 option 1) — at queue end atEnd fails parked specs, so no wait stays open to go stale; the morning report lists them; queue-end behaviour unchanged — cost if wrong: a wait parked in the last spec gets no 30-min repost, only the report
Queue: stall-watch planned up front by plan-stall-watch (Opus), 1365724, 7 tasks (3 mechanical, 4 standard), validate rc=0; Ruling: plan A7 amended, the usage-limit hold ends at the parsed reset time (else 60 min), not on new lead output (would deadlock) — cost if wrong: one nudge lands while the limit still blocks
Queue: stall-watch plan amended f92673f (A7 ruling in its Task 6), validate rc=0; planner shut down
Queue: Ruling: stall-watch A1 (every local branch head counts as movement) and A4 (only a live Bash child exempts a flat pane; a 30-min MCP/subagent call would be Esc'd) accepted — teammates run no subagents and long work goes through tmux-ctl/Bash — cost if wrong: a legit long MCP call gets interrupted at 30 min
Task 10: correction to the queue-end ruling: failParked leaves the wait open and sets an outcome; impl-t10 skips "open wait and outcome set" and finish rewrites stale.json after failParked
Task 10: commit af0d1d1 (verify node 94/94 + taskwin 45 OK rc=0; npm test 769/769 rc=0; 38 mutations 0 survivors)
Task 10: review dispatched rev-t10 (standard, sonnet) on review-2965386..af0d1d1.diff
Task 10: review rev-t10: spec ✅ (3 ⚠️), quality needs fixes, 0C/1I/7m (I1 orchestrator.md says five engine lines, no rule for "still awaiting you")
Task 10: Ruling: I1 fixed in Task 10 (orchestrator.md "six" + one bullet, ARCHITECTURE.md line list) — the plan has no later docs task — cost if wrong: two doc files touched outside the brief
Task 10: Ruling: ops-mode stale_wait posted as a plain post, not an approval card (else one unresolved card per hour) — cost if wrong: no buttons on the reminder
Task 10: Ruling: ⚠️1 failParked skip stays (a later queue does not re-post a spec the queue end failed) — cost if wrong: such a spec gets no reminder in a later queue
Task 10: fix round 1 dispatched to impl-t10 (fix-t10-r1.md), FIX_BASE af0d1d1
Task 10: fix round 1 commit 613636f (impl-t10); re-review not yet dispatched (handoff)
Task 10: minor (deferred): tools/tests/test_queue_engine_rule.zsh:3 says "five [Engine] lines" and pins five of the six; ops stale_wait post uses mention_user true (impl-t10's choice); a parked lead-run spec's stale.json entry keeps frozen minutes after the engine exits
Task 10: re-review dispatched rerev-t10 (standard, sonnet) on review-af0d1d1..613636f.diff
Task 10: fix round 1/5 (2 addressed, 0 open; commits af0d1d1..613636f)
Task 10: complete (commits 2965386..613636f, review clean)
Task 11: dispatched tester-t11 (mechanical, haiku), BASE 613636f
Task 10: minor (deferred): rerev: no test pins the still-awaiting-you bullet in orchestrator.md
Task 11: Ruling: all.zsh FAIL 1/251 (engine: teardown ENOTEMPTY in engine_backend.test.js:288) accepted on the green engine job rerun alone (ALL PASS 1 jobs 3m33s rc=0), no second full run — cost if wrong: a real intermittent engine bug ships, CI on the PR is the next check
Task 11: minor (deferred): engine_helpers.js restore rmdir races (ENOTEMPTY) under load
Task 11: complete (no commits; all.zsh 250/251 + engine job alone ALL PASS rc=0; npm test 769/0; board 3443 OK rc=0)
Final review dispatched rev-final (session level) on review-a4778f8..613636f.diff
Final review rev-final: with fixes, 0C/3I/6m (review-final.report.md)
Final: Ruling: fix wave takes I1, I2, I3, M1, M2, M3, M5; M4 deferred — cost if wrong: check/stale_check spawnSync stalls a concurrent suite's pipes
Final: Ruling: I2, spec B's merge waits while another spec's red merge is undecided (even if that spec is parked for the user), and the revert takes the main lock — cost if wrong: an overnight queue's later merges wait for the morning
Final: Ruling: correction to Task 11's flake ruling: CI runs no engine tests; the fix wave's npm test on the final head is the gate — cost if wrong: an intermittent engine bug ships
Final fix dispatched to impl-final (standard, sonnet), FIX_BASE 613636f
Final: Ruling: I2 amended (impl-final raised a stall): B waits only while A is being actively decided; when A is parked or queue-ended undecided, B parks with 'main is red after <A>'s merge <sha>: decide <A> first' — cost if wrong: a later merge spec needs a second answer in the morning instead of merging on its own
Final: impl-final past budget (418K), killed with the amendment's tests uncommitted in engine_core/engine_integrate.test.js; impl-final2 (standard, sonnet) takes the amendment
Final: fix wave committed 5104fff, 0020edf, ae5de7f, 3001553 (npm test 795/795 rc=0); scoped re-review dispatched rerev-final (session level) on review-613636f..3001553.diff
Final: re-review rerev-final: I1-I3, M1-M3, M5 addressed; 1 new Important open (revert --abort can delete a user's hand-resolved revert, integrate.js:663-674)
Final: Ruling: one more small fix past the one-wave cap, for that finding only (it destroys user work and the wave introduced it) — cost if wrong: one extra fix and re-review round
Final: minor (deferred): a revert waiting for main can be dropped by an answered policy-change park, leaving A integrating (reading only); the staged-changes refusal halts the whole engine, also for staged .claude/ or metrics files
Final: minor (deferred, pre-existing): revert does not check main is the checked-out branch
Final: impl-revert dispatched (standard, sonnet), FIX_BASE 3001553
Final: revert ownership fix 57e8681 (npm test 799/799 rc=0; also guards the wave's pull abort); scoped re-review dispatched rerev-revert (standard, sonnet) on review-3001553..57e8681.diff
Final: re-review rerev-revert: Important addressed, no new Critical/Important (rereview-revert.report.md)
Final: parked — revert abort also clears a user's pending merge/cherry-pick with a clean index when the engine's revert conflicts — Ruling: rated Minor, HEAD and file contents stay; filed as an idea — cost if wrong: the user restarts their merge or cherry-pick
Final: parked — a pull failing at signing, a hook or a locked ref leaves a staged merge the outcome does not mention — Ruling: no such settings in this repo; filed as an idea — cost if wrong: a staged merge in main found by hand
Final: minor (deferred): own revert abort failing makes the next attempt call it another revert; after a kill mid-revert a failed resume resets the user's staged additions
Final: review complete (head 57e8681)
