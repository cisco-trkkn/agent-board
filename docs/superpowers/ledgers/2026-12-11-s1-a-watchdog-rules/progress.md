# Progress

Task -: dispatched s1-a-watchdog-rules·refresh (frontier, fable)
Task 1: dispatched s1-a-watchdog-rules·implement1 (standard, sonnet)
Task 1: green check ok (verify rc 0) — b390c43dbd46
Task 1: dispatched s1-a-watchdog-rules·review1 (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits 99ddb65f718c..b390c43dbd46, review clean)
Task 1: minor (deferred): engine/lib/engine/watchdog/index.js:166: the kind+target dedupe claims the action before act.refusal's state check, so when two answered waits on one pane were asked in different states and the lower-rule one is stale, the user's close is refused and the still-matching wait is finished without acting (reproduced with a probe). Apply the refusal check before deduping.
Task 1: minor (deferred): An answer refused for a state change leaves its wait answered and not cleared, so waits.covering suppresses any new question while the condition holds; for a condition independent of pane state the user's answer is dropped and never re-asked. Consider clearing the wait on a state refusal.
Task 2: dispatched s1-a-watchdog-rules·implement2 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — 9fc74061a751
Task 2: dispatched s1-a-watchdog-rules·review2 (standard, sonnet)
Task 2: review ✅ clean
Task 2: complete (commits b390c43dbd46..9fc74061a751, review clean)
Task 3: dispatched s1-a-watchdog-rules·implement3 (standard, sonnet)
Task 3: green check ok (verify rc 0) — 1bf41f11f955
Task 3: dispatched s1-a-watchdog-rules·review3 (standard, sonnet)
Task 3: review ✅ clean
Task 3: complete (commits 9fc74061a751..1bf41f11f955, review clean)
Task 3: minor (deferred): engine/test/watchdog_core.test.js: the renamed-key arm swallows any rejection from the tick, so an unrelated throw before adoption would also pass its 'no rows, no keys' assertion; the positive arm limits the risk.
Task 4: dispatched s1-a-watchdog-rules·implement4 (standard, sonnet)
Task 4: green check ok (verify rc 0) — 0fffb0d1c85e
Task 4: dispatched s1-a-watchdog-rules·review4 (standard, sonnet)
Task 4: review ✅ clean
Task 4: complete (commits 1bf41f11f955..0fffb0d1c85e, review clean)
Task 4: minor (deferred): board/panes.py _dc_holder uses a 30 s subprocess timeout, equal to the engine's 30 s timeout on the whole `tmux-ctl panes --json` call (engine/lib/engine/snapshot.js defaultRun). A hung dc_holder gets the snapshot killed before the failure-reads-as-held path returns, so every watchdog rule gets no snapshot that tick. Use a shorter inner timeout (e.g. 10 s).
Task 5: dispatched s1-a-watchdog-rules·implement5 (standard, sonnet)
Task 5: green check ok (verify rc 0) — 22fc752fd52c
Task 5: dispatched s1-a-watchdog-rules·review5 (standard, sonnet)
Task 5: review ✅ clean
Task 5: complete (commits 0fffb0d1c85e..22fc752fd52c, review clean)
Task 5: minor (deferred): rule1.js: when the condition drops and returns within one prompt stay (teammates appear and leave, or open_tasks goes 0 and back), timer and wait are cleared while `since` is unchanged, so a nudge is typed at once and an answered `leave` question can be asked again. Follows the plan's contract; needs a plan decision.
Task 5: minor (deferred): watchdog_rule1.test.js: ASK_TICKS holds seconds (CAPS.r1_ask_s), not a tick count.
Task 6: dispatched s1-a-watchdog-rules·implement6 (standard, sonnet)
Task 6: green check ok (verify rc 0) — b785a76e3cfc
Task 6: dispatched s1-a-watchdog-rules·review6 (standard, sonnet)
Task 6: review ✅ clean
Task 6: complete (commits 22fc752fd52c..b785a76e3cfc, review clean)
Task 6: minor (deferred): A gone teammate keeps its old pane-table owner; if that lead pane has been replaced, tell_lead is recorded as skipped with no fallback to the session's lead and no retry in that stretch (engine/lib/engine/watchdog/rule2.js). Follows the task text; omit the target when the owner is not a live lead in the snapshot.
Task 6: minor (deferred): task_in_progress is matched by teammate name (board/panes.py _task_fields), so a gone row left over from a replaced teammate can make rule 2 report 'gone with its task in progress' while the same-named replacement is working on it. Not reproduced; found by reading.
Task 7: dispatched s1-a-watchdog-rules·implement7 (standard, sonnet)
Task 7: green check ok (verify rc 0) — 90d8b3b39ee1
Task 7: dispatched s1-a-watchdog-rules·review7 (standard, sonnet)
Task 7: review ❌ 2 finding(s): rule3.js:19 counts a pane with a live Bash tool child as flat, so a long foreground command gets an Escape at 30 min. Today's stall watch exempts it (board/watch.py:486-487, stall-watch spec D1) and the parent spec says rule 3 acts as today's stall watch. Skip rows whose procs hold the shell-snapshot Bash child, and add a test row.
Task 7: minor (deferred): After an engine gap longer than r3_ask_s, warn, Escape and ask fire on three consecutive ticks (rule3.js:34-47). Today's watch requires the warning to be interrupt_s - warn_s old before the Escape (board/watch.py:516-518).
Task 7: fix round 1
Task 7: dispatched s1-a-watchdog-rules·fix7 (standard, sonnet)
Task 7: green check ok (verify rc 0) — 6a0a387e11a7
Task 7: dispatched s1-a-watchdog-rules·review7 (standard, sonnet)
Task 7: review ❌ 1 finding(s): rule3.js gates the Escape and the ask only on total flat time, so after a gap between ticks (laptop sleep, engine down) the warn, the Escape and the ask fire on three consecutive ticks, 15 s apart (reproduced with a 2 h clock jump). board/watch.py requires the warning to be interrupt_s - warn_s old before it sends Escape. Also require now - timer.since >= r3_escape_s - r3_warn_s for the Escape and >= r3_ask_s - r3_escape_s for the ask, and add a test row.
Task 7: minor (deferred): After the user's `escape` answer to the 60 min question the timer is at stage 3, so the follow-up line (stage 2 only) is never typed and the interrupted pane can sit idle at its prompt.
Task 7: fix round 2
Task 7: dispatched s1-a-watchdog-rules·fix7 (standard, sonnet)
Task 7: green check ok (verify rc 0) — de22f36d1aac
Task 7: dispatched s1-a-watchdog-rules·review7 (standard, sonnet)
Task 7: review ✅ clean
Task 7: complete (commits b785a76e3cfc..de22f36d1aac, review clean)
Task 7: minor (deferred): After the user's `escape` answer to the 60 min question the timer is at stage 3, so the follow-up line (rule3.js:31, stage 2 only) is never typed and the interrupted pane can sit idle at its prompt.
Task 8: dispatched s1-a-watchdog-rules·implement8 (standard, sonnet)
Task 8: green check ok (verify rc 0) — fe29ccc2ed89
Task 8: dispatched s1-a-watchdog-rules·review8 (standard, sonnet)
Task 8: review ✅ clean
Task 8: complete (commits de22f36d1aac..fe29ccc2ed89, review clean)
Task 8: minor (deferred): rule4.js:22 falls back to the lead only when tell.pane is empty. A stale tell.pane (a lane run that outlives its closed teammate; board/panes.py prefers the run record's pane) is refused by the executor, so the run is killed and nobody is told. Fall back to tell_lead when tell.pane is not a live pane of the snapshot.
Task 8: minor (deferred): If the run's root exits on SIGTERM and a child ignores it, the run id leaves the snapshot and the child never gets SIGKILL (rule4.js:42). This follows the plan's wording.
Task 8: minor (deferred): engine/test/watchdog_rule1.test.js:208 is still named 'the rule table lists rules 1, 2 and 3' but asserts [1, 2, 3, 4].
Task 9: dispatched s1-a-watchdog-rules·implement9 (standard, sonnet)
Task 9: green check ok (verify rc 0) — 27bce113c68b
Task 9: dispatched s1-a-watchdog-rules·review9 (standard, sonnet)
Task 9: review ❌ 1 finding(s): rule5.js trusts the pane table's closed_at for whatever now holds that pane id; snapshot.adopt never clears it and engine jobs (tmux-ctl agent), teammates and hand-started agents do not go through panes.start. After a tmux server restart or reboot reuses ids, a live agent is closed on the first tick (reproduced for a busy running job and a busy teammate). Tie the close to the closed agent (record root PID or session id at close, or clear closed_at in adopt when the agent differs), keep a failed close of the same agent counting, and add tests for a reused id.
Task 9: minor (deferred): rule5.js sets the stage whether or not the actions ran: a close skipped for 'no snapshot after a close in this tick' is never retried, and a tell_lead skipped because the lead has a dialog open is never resent although the teammate is closed.
Task 9: fix round 1
Task 9: dispatched s1-a-watchdog-rules·fix9 (standard, sonnet)
Task 9: green check ok (verify rc 0) — 36e37e1f837e
Task 9: dispatched s1-a-watchdog-rules·review9 (standard, sonnet)
Task 9: review ✅ clean
Task 9: complete (commits fe29ccc2ed89..36e37e1f837e, review clean)
Task 9: minor (deferred): rule5.js sets the stage whether or not the actions ran: a close skipped for 'no snapshot after a close in this tick' is never retried, and a tell_lead skipped because the lead has a dialog open is never resent although the teammate is closed.
Task 9: minor (deferred): rule5.js's finished-job path ties the pane to the job only by pane id and window name (pane id alone when the job row has no window), so a different agent with the same id and window name would be closed. Found by reading the code, not reproduced.
Task 10: dispatched s1-a-watchdog-rules·implement10 (standard, sonnet)
Task 10: green check ok (verify rc 0) — 62479a7354dd
Task 10: dispatched s1-a-watchdog-rules·review10 (standard, sonnet)
Task 10: review ❌ 3 finding(s): rule6.js:34,56 restarts any agent older than 60 s on a single snapshot with transcript_exists:false, even one whose transcript was seen on the previous tick and is mid-turn (reproduced). panes.py reports false whenever the agent-status record is missing or older than 45 s (after sleep, or just after /clear or /resume), so healthy leads and workers get killed and relaunched. Persist that a transcript was seen for (pane, started_at) and never fire for that start.
Task 10: minor (deferred): A teammate's replacement gets a new pane id and starts at stage 0, so a replacement that also has no transcript gets another swap line instead of the ask (from reading the code, not tested).
Task 10: fix round 1
Task 10: dispatched s1-a-watchdog-rules·fix10 (standard, sonnet)
Task 10: green check ok (verify rc 0) — 894551b800d0
Task 10: dispatched s1-a-watchdog-rules·review10 (standard, sonnet)
Task 10: review ❌ 1 finding(s): rule6.js:77-80 moves to stage 2 when it returns the ask, but waits.ask creates no wait while the subject's spec is parked (for a lead: any parked lead-run spec). Stage 2 emits nothing more, so after the park is answered the user is never asked about the agent with no transcript (reproduced: 1 restart, 0 waits, 20 ticks after the park was answered). Keep emitting the ask until a wait covers the condition.
Task 10: minor (deferred): The ask for a pane that no snapshot lists offers restart|close|leave, but act.js:63 refuses restart and close for such a pane.
Task 10: minor (deferred): At stage 2, one snapshot without the pane clears the wait (rule6.js:64,84-87), so a question already answered `leave` is asked again after the pane returns (from reading the code, not run).
Task 10: minor (deferred): panes.restart resumes the recorded session id; a session that never wrote a transcript probably cannot be resumed, so the one restart would fail to produce a working agent (not verified against real Claude).
Task 10: minor (deferred): snapshot.adopt keeps started_at on a reused pane id, so a hand-started agent there inherits the transcript_seen mark (rule 6 never fires) or, without it, is restarted with no grace period (not run).
Task 10: fix round 2
Task 10: dispatched s1-a-watchdog-rules·fix10 (standard, sonnet)
Task 10: green check ok (verify rc 0) — af345d29b671
Task 10: dispatched s1-a-watchdog-rules·review10 (standard, sonnet)
Task 10: review ✅ clean
Task 10: complete (commits 36e37e1f837e..af345d29b671, review clean)
Task 10: minor (deferred): The ask for a pane that no snapshot lists offers restart|close|leave, but act.js:63 refuses restart and close for such a pane.
Task 10: minor (deferred): A pane listed when the question came due that then misses one snapshot is not followed (rule6.js:66-67), so its wait is cleared and a question answered `leave` is asked again when it returns (from reading the code, not run).
Task 10: minor (deferred): panes.restart resumes the recorded session id; a session that never wrote a transcript probably cannot be resumed, so the one restart could not succeed (not verified against real Claude).
Task 10: minor (deferred): snapshot.adopt keeps started_at on a reused pane id, so a hand-started agent there would inherit the old start and its marks (from review10:2, not re-verified).
Task 11: dispatched s1-a-watchdog-rules·implement11 (standard, sonnet)
Task 11: green check ok (verify rc 0) — dfb4e8efce1e
Task 11: dispatched s1-a-watchdog-rules·review11 (standard, sonnet)
Task 11: review ✅ clean
Task 11: complete (commits af345d29b671..dfb4e8efce1e, review clean)
Task 11: minor (deferred): engine/test/watchdog_rule1.test.js:208 is still titled 'the rule table lists rules 1 to 6' but now asserts rules 1 to 7.
Task 12: dispatched s1-a-watchdog-rules·implement12 (standard, sonnet)
Task 12: green check ok (verify rc 0) — f042186d26a6
Task 12: dispatched s1-a-watchdog-rules·review12 (standard, sonnet)
Task 12: review ❌ 1 finding(s): A `drop` answer on a running engine-run spec is always refused by queue.drop, yet the feed line reads 'watchdog rule 8 drop spec:<id>: dropped: ...' (feed.line prefers text over error), the desk replies 'answered ...: drop', and the user is not asked again for that stretch. Make a refused drop say it was refused and why (act.js drop result text), with a test on the feed line; whether drop should be offered or stop the job for engine-run specs is the lead's call.
Task 12: minor (deferred): rule8.js:14 returns before clearing waits under a usage limit, so progress or a state change during the limit does not clear the wait and a stale `drop` answer can still act on a lead-run spec that has moved on. Run the clearing pass under the limit and suppress only the asks.
Task 12: fix round 1
Task 12: dispatched s1-a-watchdog-rules·fix12 (standard, sonnet)
Task 12: green check ok (verify rc 0) — 90455aba4134
Task 12: dispatched s1-a-watchdog-rules·review12 (standard, sonnet)
Task 12: review ✅ clean
Task 12: complete (commits dfb4e8efce1e..90455aba4134, review clean)
Task 12: minor (deferred): rule8.js returns early under a usage limit without clearing, so new progress during a hold leaves the question open and a later `drop` answer still queues a drop of a running lead-run spec (reproduced). Clear progressed or no-longer-running subjects even under the hold, while asking nothing.
Task 12: minor (deferred): Job bookkeeping events such as `deadline` (core.js:524, normally re-armed within 120 s for a busy job) count as progress, so rule 8 rarely fires for an engine-run spec with a busy job (reproduced). This matches the acceptance criterion as written; excluding such kinds is the lead's spec decision.
Task 13: dispatched s1-a-watchdog-rules·implement13 (standard, sonnet)
Task 13: green check ok (verify rc 0) — 55c813365b35
Task 13: dispatched s1-a-watchdog-rules·review13 (standard, sonnet)
Task 13: review ✅ clean
Task 13: complete (commits 90455aba4134..55c813365b35, review clean)
Task 13: minor (deferred): rule9.js keeps a restarted stretch across any later start: after a failed restart (or a later start by other hands) a new lead on the same pane id that is disconnected gets no reconnect and no restart until a tick sees it connected (confirmed by probe for the failed-restart case); contradicts the header's 'A start by other hands is a new stretch'.
Task 13: minor (deferred): The snapshot's 'prompt' state ignores unsent input: rule 9's reconnect is appended to half-typed user text and submitted, and its restart discards it; tools/discord_watch.py guarded against this. Decide before part c deletes discord_watch.py (needs a snapshot field, outside this task's files).
Task 14: dispatched s1-a-watchdog-rules·implement14 (standard, sonnet)
Task 14: green check ok (verify rc 0) — 0d5b6ed104e9
Task 14: dispatched s1-a-watchdog-rules·review14 (standard, sonnet)
Task 14: review ✅ clean
Task 14: complete (commits 55c813365b35..6ddf76cce889, review clean)
Task -: dispatched s1-a-watchdog-rules·final_review (frontier, fable)
Task -: dispatched s1-a-watchdog-rules·final_review (frontier, fable)
Final review: 1 critical/important finding(s)
Task 13: minor (deferred): Rules 6 and 9 restart the same lead one after the other: with no channel (token, free bot) and no transcript, rule 9 restarts at t+30 s and rule 6 restarts the new lead at t+90 s (probe, 2 launches); rule 6's `restarted` mark covers only its own restarts.
Task 7: minor (deferred): rule3.js:15 ESC_GRACE_S = 600 is a literal timer; the plan's Global Constraints say timers are read as caps.<key>, and run-caps.json stall.esc_grace_s, which board/watch.py:549 reads today, no longer has an effect.
Task 9: minor (deferred): fix9:1 (36e37e1f) changed engine/lib/engine/db.js (panes.closed_pid, closed_sid), panes.js, panetable.js, snapshot.js and engine/test/panes_start.test.js, none of them in the plan manifest's writes (three are reads); their suites pass.
Task 3: minor (deferred): No test sees Task 4's fields on a real snapshot: fixtures/watchdog/scratch-snapshot.json was captured before Task 4 and has none of open_tasks, task_in_progress, last_report, awake_live, discord_token, discord_held, and test_watchdog_real_tick.zsh's KEYS list holds only the parent contract's keys; the fields are tested through FakeTmux only.
Final review: fix wave
Task -: dispatched s1-a-watchdog-rules·fix_wave (standard, sonnet)
Task -: dispatched s1-a-watchdog-rules·re_review (frontier, fable)
Task 10: minor (deferred): A lead whose status record is missing or stale on every tick since its start (sleep within one tick of the start, or no plugin) is never marked awaiting_first_message and is still restarted at 75 s (probe on a scratch db). This is the behaviour from before the fix; the fix worker reported it as a concern.
Task -: dispatched s1-a-watchdog-rules·architect (frontier, fable)
Ruling: Re-run the fix wave on the frontier tier so that rule 6 times r6_transcript_s from when a lead marked awaiting_first_message was last seen waiting, not from started_at; the minor finding may stay open. — Two of the four remaining attempts and part of the remaining 1.2 M tokens go to a frontier fix wave and its re-review; if an important finding still remains, the case returns with no retry left and the choice is proceed or park.
Final review: fix wave
Task -: dispatched s1-a-watchdog-rules·fix_wave (frontier, fable)
Task -: dispatched s1-a-watchdog-rules·re_review (frontier, fable)
Task 10: minor (deferred): A lead seen waiting that then sits in a dialog (state `question`) with no transcript is still restarted 60 s after the first tick that saw the dialog (probe: restart with --resume at 60 s); a stage-0 timer left by one such tick also survives a tick gap, so the first tick after the gap restarts at once (probe). Matches the finding's suggested 60 s and the spec's rule; costs one restart of a lead with no conversation. Not verified against a real Claude run: whether the in-session pickers classify as `question`.
Task 10: minor (deferred): A lead seen waiting that takes turns under 60 s, writes no transcript and shows no tap usage (context_tokens null) is never restarted: each return to the prompt counts as waiting and drops the timer (probe: twenty 45 s turns, nothing fired). Needs a session with no statusLine tap; the fix worker reported it as a concern.
