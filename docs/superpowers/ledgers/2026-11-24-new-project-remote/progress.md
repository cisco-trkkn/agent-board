# Progress

Task 1: dispatched new-project-remote·implement1 (mechanical, haiku)
Task 1: green check ok (verify rc 0) — da41e2a0e1d6
Task 1: dispatched new-project-remote·review1 (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits 93dc7d6e339f..da41e2a0e1d6, review clean)
Task 1: minor (deferred): Spec says project names may contain '.', the code and task refuse it (dev maps . to _); later board/bridge tasks must use the no-dot rule ^[A-Za-z0-9][A-Za-z0-9_-]*$.
Task 1: minor (deferred): project_cmd has an unused 'local dir'.
Task 1: minor (deferred): _pj_start silently starts a lead without the hello when jq is missing or the channel is non-numeric.
Task 2: dispatched new-project-remote·implement2 (standard, sonnet)
Task 2: green check ok (verify rc 0) — b006f08d51d7
Task 2: dispatched new-project-remote·review2 (standard, sonnet)
Task 2: review ✅ clean
Task 2: complete (commits da41e2a0e1d6..b006f08d51d7, review clean)
Task 3: dispatched new-project-remote·implement3 (standard, sonnet)
Task 3: green check ok (verify rc 0) — fafbb2a75a01
Task 3: dispatched new-project-remote·review3 (standard, sonnet)
Task 3: review ✅ clean
Task 3: complete (commits b006f08d51d7..fafbb2a75a01, review clean)
Task 3: minor (deferred): Acceptance criterion 'a tool line echoing the token is stored as ***' has no test (the _scrub path in _start.go). I checked it by hand and it works. Add a test where FakeCtl.fail['discord token'] echoes TOKEN and assert the stored bot-step error contains *** and the token is not in the state file.
Task 3: minor (deferred): After 'token rejected' the card shows both Paste token and Retry check. Clicking Retry check sets check to pending, but _advance does nothing because bot is still waiting, and on_click does not re-render the card. The user is left with a pending check and a card that still shows the failure. Paste token recovers it. Suggest on_click refuse a retry of check while bot is waiting, or re-render the card.
Task 4: dispatched new-project-remote·implement4 (mechanical, haiku)
Task 4: green check ok (verify rc 0) — dd4d6c44d324
Task 5: dispatched new-project-remote·implement5 (mechanical, haiku)
Task 5: green check ok (verify rc 0) — 9b10ae584c0c
Task 6: dispatched new-project-remote·implement6 (mechanical, haiku)
Task 6: dispatched new-project-remote·implement6 (mechanical, haiku)
Task -: dispatched new-project-remote·architect (frontier, fable)
Ruling: Both attempts were failed for ending their turn while the 9-minute suite was still running, not for a red test, so go on to the engine's own run of Task 6's verify command, which is the task's whole proof. — One 10 to 15 minute check run; if engine_resume's load timeout hits again the check goes red and the task bounces to a fix job or back to the architect as verify_red, with no bad code merged because the gate still runs.
Task 6: minor (deferred): parked (failed_twice): implement failed twice (no_report)
Task 6: green check ok (verify rc 0) — 9b10ae584c0c
Task -: dispatched new-project-remote·review (standard, sonnet)
Task 4: review ✅ clean
Task 4: complete (commits fafbb2a75a01..9b10ae584c0c, review clean)
Task 5: review ✅ clean
Task 5: complete (commits dd4d6c44d324..9b10ae584c0c, review clean)
Task 6: review ✅ clean
Task 6: complete (commits 9b10ae584c0c..9b10ae584c0c, review clean)
Task 7: dispatched new-project-remote·implement7 (standard, sonnet)
Task -: dispatched new-project-remote·architect (frontier, fable)
Ruling: Task 7 is your phone run and needs this branch live on main first, so no worker can do it: merge new-project-remote, restart the board and the ops bridge, do the run, commit its note on the branch, and only then approve (approve earlier just re-runs a red check; deny or fail ends the spec as failed). — The six finished tasks stay unpushed on branch new-project-remote until the user answers, and the queue's end records the spec as failed while parked; no work is lost and the queue goes on to the next spec.
Task 7: minor (deferred): parked (blocked): implement blocked: User gate needs the phone and the user; branch not merged to main; no note written
Task 7: green check ok (verify rc 0) — 1a0479069391
Task -: dispatched new-project-remote·architect (frontier, fable)
Ruling: The Task 7 review never ran because its window failed to start, the user already accepted the real run on Discord, and my own re-run of the note's Mac checks matches it, so go on to the final review with the Mac cleanup of the scratch project still open for the user. — Task 7 reads complete while the scratch session, its bridge and its files are still on the Mac and the wrong-token path was never exercised live; if the lead leaves these out of the PR description and morning report they are forgotten, and an error in the note is caught only by the final review.
Task 7: minor (deferred): parked (failed_twice): review failed twice (start_failed)
Task -: dispatched new-project-remote·final_review (frontier, fable)
Final review: 3 critical/important finding(s)
Task 7: minor (deferred): The deliberate wrong-token paste was not done (the note says so); 'token rejected', resume, intent-off and the clone and folder sources have run only against hand-written fakes, never against real Discord.
Task 3: minor (deferred): _resume never calls _advance and tick ignores pending steps: a setup left at 'pending' (board restart between two steps, or deferred item 117) stays there with no button, even after /new-project <name>.
Task 3: minor (deferred): A token reset after the check dead-ends at step 4: joined fails 'token rejected' and the card offers only Retry joined, which gets the same 401; Paste token is not shown.
Task 3: minor (deferred): newproject.tick raises KeyError on a state file without 'steps' and so skips every setup sorted after it; skip the bad file instead.
Task 3: minor (deferred): on_result audits the channel step as a bare 'failed' with no reason (newproject.py:543), unlike the worker steps; in the real run the cause had to be read from the bridge log.
Task 2: minor (deferred): create_channel adopts any existing text channel with the project's name and the board ignores 'existed': a project named general or command-center is homed in that channel. Refuse existed:true on a setup's first create.
Task 5: minor (deferred): INSTALL.md's /new-project paragraph does not say that a new folder's lead first asks Claude's folder-trust question in #<name>, which must be answered before the hello (seen in the real run, after the card said Done).
Task 3: minor (deferred): No test pins the TLS fix 64002b9: test_real_context_verifies checks verify_mode only, which an empty CA store also satisfies. Add an unpatched host assertion that _ssl_context().cert_store_stats()['x509_ca'] > 0.
Final review: fix wave
Task -: dispatched new-project-remote·fix_wave (standard, sonnet)
Task -: dispatched new-project-remote·architect (frontier, fable)
Ruling: The fix wave fixed and committed the two code findings (c3c7cbb; 44 board tests OK and test_ctl_project ALL PASS on my own run), and the only thing it left is the scratch cleanup that you said stays open until morning, so go on to the re-review of the code fixes now and keep the cleanup as an open finding for you. — One frontier re-review is spent before the cleanup is done, so it will report the cleanup as still open and one more architect case will bring it back to you; nothing is merged without that re-review and the integrate step's own test run.
Task undefined: minor (deferred): parked (blocked): fix_wave blocked: task 7 user-gate cleanup (scratch folder, bot token dir, state file, tmux session, #scratch, bot app) needs the user; full all.zsh suite not run
Task -: dispatched new-project-remote·re_review (frontier, fable)
Task 5: minor (deferred): Nothing tells the user that submitting the /new-project form again with the same name corrects an unfinished setup's source and URL: the failed disk line offers only Retry (same URL) and INSTALL.md line 332 describes only /new-project <name>. Add a sentence to INSTALL.md and a hint on the failed disk line; include that source 'folder' with ~/<name> adopts a folder an interrupted clone left behind.
Task 3: minor (deferred): DISK_TIMEOUT_S (1800 s) and the 45-minute disk stale limit apply to every source, and a running disk step refuses the form's correction with no cancel: a hung clone waits 30 minutes for Retry and a board restart during any disk step leaves the card running for 45 minutes (3 and 15 before the fix). Apply the long limits only when the source is clone.
Task 6: minor (deferred): No green full-suite run at c3c7cbb: all.zsh ended rc=1 with 'FAIL 1/230: engine' (3 of 445 engine tests; 229 other jobs passed). The failures are 120 s event waits in engine_resume.test.js test 296 and engine_budget.test.js test 87; a different kill point failed in an engine-only rerun (2 of 445) and engine_resume.test.js passed 26 of 26 alone. engine/ is identical to main and untouched by this branch, so this is a load-dependent flake to fix on main, not here; not checked on main.
Task -: dispatched new-project-remote·architect (frontier, fable)
Ruling: The two code findings are fixed and re-reviewed (c3c7cbb) and the only blocking finding left is the scratch cleanup of your user gate, which no worker can do: run the cleanup commands on line 79 of docs/superpowers/notes/2026-11-24-new-project-remote-real-run.md, delete #scratch and the scratch bot application in the Developer Portal, add the outputs at the end of the note's '## Mac' section and commit the note on branch new-project-remote, then approve to run the full suite, push the branch and open its PR. — The fix c3c7cbb stays unpushed and off main until you answer, so /new-project keeps the stuck Retry after a slow clone for a few more hours; nothing is lost and no other spec waits on this one.
Task 7: minor (deferred): parked (residual_findings): User gate cleanup is still not done (acceptance item 3), re-checked read-only after the fix wave: ~/scratch, discord/scratch (its .env with the throwaway bot's token), newproject/scratch.json and the tmux sessions 'scratch' and 'scratch-bg' are live. No worker can do this; it needs the user: run the note's cleanup commands, delete #scratch and the scratch bot application, and record the outputs at the end of the note's '## Mac' section.
