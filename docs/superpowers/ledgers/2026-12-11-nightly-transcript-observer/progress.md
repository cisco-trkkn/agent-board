# Progress

Task 1: dispatched nightly-transcript-observer·implement1 (mechanical, haiku)
Task 1: green check ok (verify rc 0) — 43b7e078b6d7
Task 2: dispatched nightly-transcript-observer·implement2 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — 26d08c09bcd6
Task 3: dispatched nightly-transcript-observer·implement3 (mechanical, haiku)
Task 3: green check ok (verify rc 0) — 56850ac329ff
Task 4: dispatched nightly-transcript-observer·implement4 (mechanical, haiku)
Task 4: green check ok (verify rc 0) — cd310f84c54e
Task 5: dispatched nightly-transcript-observer·implement5 (mechanical, haiku)
Task 5: green check ok (verify rc 0) — 242f27dc06f6
Task -: dispatched nightly-transcript-observer·review (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits adb5895643cc..242f27dc06f6, review clean)
Task 2: review ❌ 1 finding(s): A lone surrogate (unpaired \ud83d escape) in one kept transcript message makes dream_sessions.write_inputs raise UnicodeEncodeError; the night fails, watermark and last_run do not move, so the same row fails every later night. Sanitise in clean() with encode('utf-8','replace') as context_sources.capture does, and add a test.
Task 3: review ✅ clean
Task 3: complete (commits 26d08c09bcd6..242f27dc06f6, review clean)
Task 4: review ✅ clean
Task 4: complete (commits 56850ac329ff..242f27dc06f6, review clean)
Task 5: review ✅ clean
Task 5: complete (commits cd310f84c54e..242f27dc06f6, review clean)
Task 5: minor (deferred): A true quote past line 40 of a message fails the night with 'quote not in source': the input file shows the whole message but the check uses the 40-line capture excerpt.
Task 3: minor (deferred): dream_check.unquoted pairs quote marks left to right, so a stray mark (e.g. 6") can consume the opening mark of a later quote and let an invented quote pass; the plan's opening-boundary rule would catch it.
Task 2: minor (deferred): dream_sessions.extract counts a final line with no newline as read, so a row the live lead is still writing is skipped for good by the watermark.
Task 2: fix round 1
Task 2: dispatched nightly-transcript-observer·implement2-r5 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — 0a31b6921d19
Task 2: dispatched nightly-transcript-observer·review2 (mechanical, haiku)
Task 2: review ❌ 1 finding(s): write_inputs (board/dream_sessions.py:170-177) uses continue when a row exceeds the cap, so older smaller messages are kept after a newer large one is dropped. This violates the spec's keep-newest-up-to-cap criterion, and the [cut: …] line then wrongly says older messages were left out. Fix: break at the first row that does not fit, and add a test for the case.
Task 2: minor (deferred): clean() (board/dream_sessions.py:128-132) splits only on \n, so a bare \r inside a message survives. read_text then splits that message across two lines, and jsonl_line raises ValueError for the unlabelled continuation. Fix: fold \r with the \n split, and add a test.
Task 2: fix round 2
Task 2: dispatched nightly-transcript-observer·implement2-r6 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — dcfaf56cefc9
Task 2: dispatched nightly-transcript-observer·review2 (mechanical, haiku)
Task 2: review ✅ clean
Task 2: complete (commits 43b7e078b6d7..dcfaf56cefc9, review clean)
Task 2: minor (deferred): The range also changes board/dream.py, board/dream_check.py, board/tests/test_dream.py, board/tests/test_dream_check.py and board/tests/fixtures/dream/claude, which Task 2's Files list does not name. Not reviewed against Task 2; both dream test files pass (170 tests, OK).
Task 2: minor (deferred): gather() applies not_before (derived from since) even when the per-session watermark is in use, so a row written after the watermark with an earlier timestamp would be dropped for good. Not in the acceptance criteria; no current writer path found that produces it.
Task 6: dispatched nightly-transcript-observer·implement6 (mechanical, haiku)
Task 6: green check ok (verify rc 0) — 6267baf72772
Task 7: dispatched nightly-transcript-observer·implement7 (mechanical, haiku)
Task 7: green check ok (verify rc 0) — 47cba0ea0469
Task 8: dispatched nightly-transcript-observer·implement8 (mechanical, haiku)
Task 8: dispatched nightly-transcript-observer·implement8 (mechanical, haiku)
Task 8: green check ok (verify rc 0) — c68136730fa8
Task -: dispatched nightly-transcript-observer·review (standard, sonnet)
Task 6: review ✅ clean
Task 6: complete (commits dcfaf56cefc9..c68136730fa8, review clean)
Task 7: review ✅ clean
Task 7: complete (commits 6267baf72772..c68136730fa8, review clean)
Task 8: review ✅ clean
Task 8: complete (commits 47cba0ea0469..c68136730fa8, review clean)
Task 9: dispatched nightly-transcript-observer·implement9 (standard, sonnet)
Task 9: green check ok (verify rc 0) — c68136730fa8
Task 9: dispatched nightly-transcript-observer·review9 (standard, sonnet)
Task 9: review ✅ clean
Task 9: complete (commits c68136730fa8..c68136730fa8, review clean)
Task -: dispatched nightly-transcript-observer·final_review (frontier, fable)
Final review: 1 critical/important finding(s)
Task 8: minor (deferred): The drop <id> bullet in remote-discord/SKILL.md says 'the id shape the shared context uses' instead of the shape (6 characters, a-z and 2-7), names no context file paths or grep pattern, omits 'and nothing else' / 'change nothing', and does not cover two entries citing the same id.
Task 2: minor (deferred): dream_sessions._user_text labels every origin 'human' row except [Engine]/[Watch] as 'user'. In a 7-day read-only probe of the real transcripts, 27 of 51 kept 'user' rows began 'Reply with' (15), 'Read /Users/…' (10), '[Scout] approved:' (1) or 'regroup: Engine' (1), which look typed by tooling (assumed from the first two words); the model may quote them as the user's words.
Task 2: minor (deferred): Since dcfaf56c write_inputs breaks at the first row that does not fit: a newest message larger than the cap writes no file and no '[cut: …]' line, and a session whose messages were all cut gets no note either, while the watermark still advances on an ok or unchanged night.
Task 4: minor (deferred): inputs/sessions/ is not created on a night with no kept lead message (write_inputs makes the directory only when it writes a file), but the prompt tells the model to Grep inputs/sessions/ every night.
Task 5: minor (deferred): dream._session_source does not check the cited session id against the night's selected sessions (res['session_lines']): a model-written inputs/sessions/<other id>.md would be captured from any projects/*/ transcript into <project>.sources.jsonl.
Task 4: minor (deferred): dream.json session_lines is merged every night and never pruned, so it grows by every session id ever read (25 transcripts selected in the last 7 days).
Final review: fix wave
Task -: dispatched nightly-transcript-observer·fix_wave (standard, sonnet)
Task -: dispatched nightly-transcript-observer·re_review (frontier, fable)
