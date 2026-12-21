# Progress

Task 1: dispatched engine-desk-controls·implement1 (mechanical, haiku)
Task 1: green check ok (verify rc 0) — 1bc9ce598bf0
Task 2: dispatched engine-desk-controls·implement2 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — f9de01d4e051
Task -: dispatched engine-desk-controls·review (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits b448311e0cd0..f9de01d4e051, review clean)
Task 2: review ✅ clean
Task 2: complete (commits 1bc9ce598bf0..f9de01d4e051, review clean)
Task 3: dispatched engine-desk-controls·implement3 (standard, sonnet)
Task 3: dispatched engine-desk-controls·implement3 (standard, sonnet)
Task 3: green check ok (verify rc 0) — de48c5fd1586
Task 3: dispatched engine-desk-controls·review3 (standard, sonnet)
Task 3: review ❌ 2 finding(s): A stale Confirm card can flip a held git_push hold from deny to approve: Deny, Change answer, Approve on the fresh card (Confirm card left pending), Deny, Change answer, then tap the old Confirm gives answer 'approve'. stateKey stays the same while the answer is held, the Confirm branch in engine/lib/desk/index.js accepts any unused question card with the same hold tag, and Change answer does not use up pending Confirm cards. Reproduced.
Task 3: fix round 1
Task 3: dispatched engine-desk-controls·fix3 (standard, sonnet)
Task 3: dispatched engine-desk-controls·fix3 (standard, sonnet)
Task 3: green check ok (verify rc 0) — c54574bb9ae2
Task 3: dispatched engine-desk-controls·review3 (standard, sonnet)
Task 3: review ✅ clean
Task 3: complete (commits f9de01d4e051..c54574bb9ae2, review clean)
Task 3: minor (deferred): A Confirm card pending when the spec resumes keeps its buttons (resumedCards closes only type='question' cards); a tap replies 'state changed; ask again' or 'expired; ask again' instead of 'already resumed; nothing to change'. Changes nothing.
Task 3: minor (deferred): After Approve, Change answer, Deny, the first card still reads 'answered approve …' with a Change answer button although the stored answer is deny; answeredCards edits only the newest card of the wait.
Task 4: dispatched engine-desk-controls·implement4 (mechanical, haiku)
Task 4: green check ok (verify rc 0) — 3bb407f5f521
Task 4: dispatched engine-desk-controls·review4 (standard, sonnet)
Task 4: review ✅ clean
Task 4: complete (commits c54574bb9ae2..3bb407f5f521, review clean)
Task 4: minor (deferred): A tap limit with used_percentage but no resets_at starts a threshold pause that never ends by itself and prints 'until NaN:NaN' (engine/lib/engine/pause.js:72, :148-153).
Task 4: minor (deferred): A post-reset tap still over the threshold but carrying the old resets_at makes check() return start on every tick; Task 9 must post the line only once per pause (engine/lib/engine/pause.js:149-150).
Task 4: minor (deferred): setThreshold leaves threshold_override in place, so a new lower threshold set after resume is ignored until the limit resets (engine/lib/engine/pause.js:129-132, :156-157).
Task 5: dispatched engine-desk-controls·implement5 (standard, sonnet)
Task 5: green check ok (verify rc 0) — 2fd83a4d3f96
Task 5: dispatched engine-desk-controls·review5 (standard, sonnet)
Task 5: review ❌ 1 finding(s): pauseTick (engine/lib/engine/core.js:578-583) posts '[Engine] resumed: timer' while a manual, threshold or usage-limit pause is still active, so nothing dispatches although the lead and feed say it resumed; usage_resumed (core.js:718) and resumeNow's event (pause.js:122-125) have the same fault. When another pause remains, name it instead of saying only 'resumed'.
Task 5: minor (deferred): usage_resumed is an existing event kind newly given a lead line (engine/lib/engine/lead.js:23): lead.publish replays one recorded after the lead file's last seq by the old engine as a fresh '[Engine] resumed: limit reset'.
Task 5: fix round 1
Task 5: dispatched engine-desk-controls·fix5 (standard, sonnet)
Task 5: green check ok (verify rc 0) — 27fd9052f873
Task 5: dispatched engine-desk-controls·review5 (standard, sonnet)
Task 5: review ✅ clean
Task 5: complete (commits 3bb407f5f521..27fd9052f873, review clean)
Task 5: minor (deferred): usage_resumed is newly given a lead line (engine/lib/engine/lead.js:23, now d.text): lead.publish can replay one recorded by the old engine after the lead file's last seq, typed once as 'usage limit reset: dispatching again' without the [Engine] prefix.
Task 6: dispatched engine-desk-controls·implement6 (mechanical, haiku)
Task 6: green check ok (verify rc 0) — 37a6b8d6d24f
Task 6: dispatched engine-desk-controls·review6 (standard, sonnet)
Task 6: review ✅ clean
Task 6: complete (commits 27fd9052f873..37a6b8d6d24f, review clean)
Task 6: minor (deferred): With no engine running, `engine status` does not reflect a just-sent pause or unpause (describe reads applied state only, while core pausedNow() also counts undrained pause rows).
Task 6: minor (deferred): Spec Part 3 names `engine resume` for clearing a pause; the plan uses `engine unpause`, so `engine resume` leaves a pause in place.
Task 6: minor (deferred): engine/lib/engine/cli.js: missing space in `const SCHEDULE_USAGE ="usage: ...`.
Task 7: dispatched engine-desk-controls·implement7 (standard, sonnet)
Task 7: green check ok (verify rc 0) — a7ffa6817499
Task 7: dispatched engine-desk-controls·review7 (standard, sonnet)
Task 7: review ❌ 1 finding(s): `pause` then `pause 2h`/`pause until 07:00` replies '[Engine] paused: by you until <time>' but the manual `paused`=1 row stays, so the engine never resumes at that time. Make the timed pause replace the manual one, or say the indefinite pause still holds (engine/lib/engine/pause.js pauseNow), with a test for this order.
Task 7: minor (deferred): `resume` during a usage-limit-only pause replies 'nothing is paused' while status shows 'paused: usage limit until ...' (pause.js resumeNow).
Task 7: minor (deferred): engine/lib/desk/read.js:39 state summary reports paused only for the manual key, so the model can deny a timed, threshold or usage-limit pause.
Task 7: minor (deferred): A confirmed pause/resume likely shows twice on Discord: the reply card and the progress-tier engine_paused/engine_resumed feed post (seen in code, not live).
Task 7: fix round 1
Task 7: dispatched engine-desk-controls·fix7 (standard, sonnet)
Task 7: green check ok (verify rc 0) — 6ac763045fb2
Task 7: dispatched engine-desk-controls·review7 (standard, sonnet)
Task 7: review ✅ clean
Task 7: complete (commits 37a6b8d6d24f..6ac763045fb2, review clean)
Task 7: minor (deferred): engine/lib/desk/read.js:39 summary() reports paused only for the manual `paused` key, so the desk model is told paused:false during a timed, threshold or usage-limit pause.
Task 7: minor (deferred): A confirmed Discord pause/resume produces the same [Engine] line as the reply card and as a progress feed line, so it is probably posted twice (relay not run); the spec says once per pause.
Task 7: minor (deferred): Earlier code, engine/lib/engine/pause.js setThreshold/check: after a resume override, or during an active threshold pause, a newly set threshold is not applied until the limit resets, and the reply does not say so.
Task 8: dispatched engine-desk-controls·implement8 (mechanical, haiku)
Task 8: green check ok (verify rc 0) — 2c68af81c01e
Task 8: dispatched engine-desk-controls·review8 (standard, sonnet)
Task 8: review ✅ clean
Task 8: complete (commits 6ac763045fb2..2c68af81c01e, review clean)
Task 8: minor (deferred): A usage-threshold pause still holds for up to 900 s after resets_at while pause.check waits for a post-reset tap, but the pause file's `until` is then in the past, so engine_pause.quiet returns False and lead_idle / the [Watch] nudge can fire while the engine is still paused (spec Part 3). Possible fix: pause.fileText writes until = resets_at + TAP_FRESH_S for threshold pauses.
Task 8: minor (deferred): No test checks that overview.record sets engine_quiet from the pause file: replacing engine_pause.quiet(name) with False at board/overview.py:513 would pass the key-order and notify tests. Add a record test with TC_ENGINE_DIR and a <project>.pause.json.
Task 9: dispatched engine-desk-controls·implement9 (standard, sonnet)
Task 9: green check ok (verify rc 0) — 98a9b1af5fed
Task 9: dispatched engine-desk-controls·review9 (standard, sonnet)
Task 9: review ❌ 1 finding(s): resume during the post-reset wait (resets_at past, no newer tap) is undone at once: resumeNow stores a threshold_override that is already past, pause.check re-trips on the older tap, and the engine posts 'resumed: by you' then 'paused ... until <past time>' with no dispatch (reproduced)
Task 9: minor (deferred): a threshold inbox row written while the engine was down does not hold startQueued on the first tick: a spec starts (spec_started) although dispatch is then held (reproduced)
Task 9: minor (deferred): a tap with used_percentage but no resets_at makes a threshold pause that never ends on its own and posts 'until NaN:NaN' (reproduced)
Task 9: minor (deferred): raising a threshold above current usage during a pause does not lift it before the reset (read from pause.check, not run)
Task 9: fix round 1
Task 9: dispatched engine-desk-controls·fix9 (standard, sonnet)
Task 9: green check ok (verify rc 0) — 914aea457db4
Task 9: dispatched engine-desk-controls·review9 (standard, sonnet)
Task 9: review ❌ 1 finding(s): after the reset time the threshold pause stays active (up to 900 s waiting for a tap, longer while taps still read over with the old resets_at) but the pause file's until is in the past, so board/engine_pause.quiet returns False and lead_idle can fire during the pause (spec anti-goal: leaves the board nagging during it); write until as null or resets_at+900 for such a pause, with a test
Task 9: minor (deferred): a threshold inbox row written while the engine was down does not hold startQueued on the first tick: a spec starts although dispatch is then held
Task 9: minor (deferred): a tap with used_percentage but no resets_at makes a threshold pause that never ends on its own and posts 'until NaN:NaN'
Task 9: minor (deferred): raising a threshold above current usage during a pause does not lift it before the reset
Task 9: fix round 2
Task 9: dispatched engine-desk-controls·fix9 (standard, sonnet)
Task 9: green check ok (verify rc 0) — e310b78b6a0e
Task 9: dispatched engine-desk-controls·review9 (standard, sonnet)
Task 9: review ✅ clean
Task 9: complete (commits 2c68af81c01e..e310b78b6a0e, review clean)
Task 9: minor (deferred): a threshold inbox row written while the engine was down does not hold startQueued on the first tick: a spec starts although dispatch is then held
Task 9: minor (deferred): a tap with used_percentage but no resets_at makes a threshold pause that only resume or off ends, with an unreadable time in its line
Task 9: minor (deferred): raising a threshold above current usage during a pause does not lift it before the reset
Task 10: dispatched engine-desk-controls·implement10 (frontier, fable)
Task 10: green check ok (verify rc 0) — 3d9b7092e009
Task 10: dispatched engine-desk-controls·review10 (standard, sonnet)
Task 10: review ❌ 2 finding(s): A held answer whose holder yields and runs no job gets 'resumes next', so holderOfTurn returns null and answeredCards never edits the card. Under a pause this lasts the whole pause: no answered line and no Change answer button, and a tapped card stays used (regression against Part 1). Confirmed by a probe: 0 card edits under pause. core.js onSignal, desk/index.js:243-244. Edit the card with a 'resumes next' or 'after the pause' tail and test it under pause.
Task 10: minor (deferred): A yielded holder is 'queued', so engine drop ends it with spec_dropped and no finalize, leaving its worktree and pending job rows (not tested).
Task 10: minor (deferred): The new answer_held endings ('resumes after <spec>'s <job> job', 'resumes next') are not documented in claude/plugin/skills/engine-queue/SKILL.md:23 or the engine/lib/engine/lead.js:19 comment.
Task 10: fix round 1
Task 10: dispatched engine-desk-controls·fix10 (frontier, fable)
Task 10: green check ok (verify rc 0) — 4b2d9043598d
Task 10: dispatched engine-desk-controls·review10 (standard, sonnet)
Task 10: review ✅ clean
Task 10: complete (commits e310b78b6a0e..4b2d9043598d, review clean)
Task 10: minor (deferred): A yielded holder is 'queued', so the desk's skip (desk/actions.js:170) and engine drop (core.js onDrop) end it as never started: no finalize (skip also records no metrics), worktree and pending job rows left. Not run.
Task 10: minor (deferred): A hold pass is created when the answer is applied (core.js:1295, 1 h); a holder that yields before its resume job starts can have it expire while the other spec runs, and then asks for the same approval again. Not run.
Task 10: minor (deferred): The new answer_held endings ('<spec>'s <job> job', 'the pause', 'the pause and ...', 'resumes next') are not documented in claude/plugin/skills/engine-queue/SKILL.md:23 or the engine/lib/engine/lead.js:19 comment.
Task -: dispatched engine-desk-controls·final_review (frontier, fable)
Final review: 1 critical/important finding(s)
Task 8: minor (deferred): A pause file with paused true and until null stays quiet after the engine crashed or exited (Review Focus 4 holds only for a timed pause whose until has passed), and a manual pause left from an earlier queue holds a later engine start with no '[Engine] paused' line; only engine status shows it (read from board/engine_pause.py, pause.fileText and core.js writePause; not run).
Task 9: minor (deferred): pause.check starts a threshold pause on a tap whose window has already reset (resets_at <= now), posting '[Engine] paused: weekly usage 80% (threshold 65%) until <past time>' (reproduced with pause.check); tapReset in core.js filters such windows with resets_at > t.
Task 5: minor (deferred): The lead's rules and docs do not cover the new lead lines and words: claude/plugin/skills/engine-queue/SKILL.md:24 knows only 'paused: usage limit until'; '[Engine] paused: by you', 'paused: weekly usage', 'pausing after the running job' and 'resumed: ...' have no rule, and docs/INSTALL.md:367 and docs/ARCHITECTURE.md:412 are unchanged.
Final review: fix wave
Task -: dispatched engine-desk-controls·fix_wave (standard, sonnet)
Task -: dispatched engine-desk-controls·re_review (frontier, fable)
Task 8: minor (deferred): The standstill skip widens deferred item 9593: engine_pause.quiet stays True while the pause file says stopped_by_user (until the next engine start) or paused with until null, so a queue the lead runs without the engine then gets neither lead_idle nor the critical standstill alert (board/engine_pause.py:24-29, board/watch.py:463). Read from the code, not run against a real pause file.
Task 8: minor (deferred): Docstrings still name only the lead-idle nag: board/engine_pause.py:3 and _standstill's docstring (board/watch.py:601-603) do not say the standstill post is skipped for a quiet engine.
