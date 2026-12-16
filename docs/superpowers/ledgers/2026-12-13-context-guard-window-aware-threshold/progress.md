# Progress

Task 1: dispatched context-guard-window-aware-threshold·implement1 (mechanical, haiku)
Task 1: green check ok (verify rc 0) — cb058578973b
Task 2: dispatched context-guard-window-aware-threshold·implement2 (mechanical, haiku)
Task 2: dispatched context-guard-window-aware-threshold·implement2-r2 (mechanical, haiku)
Task 2: dispatched context-guard-window-aware-threshold·implement2-r2-r4 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — ee3deccf8c85
Task -: dispatched context-guard-window-aware-threshold·review (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits 235cb02076b9..ee3deccf8c85, review clean)
Task 2: review ✅ clean
Task 2: complete (commits cb058578973b..ee3deccf8c85, review clean)
Task -: dispatched context-guard-window-aware-threshold·final_review (frontier, fable)
Task -: dispatched context-guard-window-aware-threshold·final_review (frontier, fable)
Final review: 1 critical/important finding(s)
Task 2: minor (deferred): No check pins the spec's 'invalid input window falls to the tap': the four 'input window …: unknown' checks use session 'bad', which has no tap. A probe shows the behaviour is correct today (string, null, 0 and -5 input windows with a fresh 200000 tap window all give '(limit 150000, 75% of the 200K window)').
Final review: fix wave
Task -: dispatched context-guard-window-aware-threshold·fix_wave (standard, sonnet)
Task -: dispatched context-guard-window-aware-threshold·re_review (frontier, fable)
Task 2: minor (deferred): Residual of the fixed finding, left by the spec's out-of-scope decision: on a small-window session with no fresh tap and no PostToolUse warning yet, UserPromptSubmit stays silent between the capped limit and 300000 and Stop repeats its user-only warning at every turn end (probe: UserPromptSubmit 160K no tap silent, Stop 160K with a 200K window warns, twice in a row, no band file). It ends at the first UserPromptSubmit with a fresh tap, which warns the model and records band 3. Closing it needs the window remembered per session (a <sid>.win file), which reverses the spec's 'No new per-session state file' decision: a decision for the user, not a fix job.
Task 2: minor (deferred): Fix cef559ab changes a window-less session whose CLAUDE_CONTEXT_WARN_TOKENS is not a multiple of 50000: with 320000 and no window, 330K warns (band 6), 310K is below the threshold but the band file is now kept, and 330K again is silent where the pre-fix hook warned again. Bounded by the next 50K band. The hook's header comment at line 9 ('A run below the threshold deletes the band file') no longer describes the window-less case.
Task 2: minor (deferred): Fix cef559ab removes a self-heal: a window-less below-threshold run no longer deletes an empty or non-numeric band file (claude/hooks/context-size-guard.sh line 70 skips it), so the next run above the threshold is silent and prints 'line 81: [: x: integer expression expected' on stderr, where the pre-fix hook had removed the file and warned. The spec says stderr stays empty in every case. Deleting the file when its content is non-empty and not all digits restores the old behaviour.
