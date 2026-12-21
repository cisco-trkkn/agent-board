# Progress

Task 1: dispatched s4-b-one-question-table·implement1 (mechanical, haiku)
Task 1: green check ok (verify rc 0) — c00d27887365
Task 2: dispatched s4-b-one-question-table·implement2 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — 45c68efbac0b
Task 3: dispatched s4-b-one-question-table·implement3 (mechanical, haiku)
Task 3: green check ok (verify rc 0) — 523a0fdd620b
Task 4: dispatched s4-b-one-question-table·implement4 (mechanical, haiku)
Task 4: green check ok (verify rc 0) — aead14237cf7
Task -: dispatched s4-b-one-question-table·review (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits 4c931fcff505..aead14237cf7, review clean)
Task 2: review ❌ 1 finding(s): engine/lib/questions/cli.js withdraw and applied read the row outside a transaction and then store.save writes the whole stale row with INSERT OR REPLACE, so a concurrent tap answer or desk card/pinged_at/closed_at write is lost (reproduced with a two-connection probe: card and answer reverted to null). Read, check and write inside one tx, as store.create does, and add a test.
Task 3: review ✅ clean
Task 3: complete (commits 45c68efbac0b..aead14237cf7, review clean)
Task 4: review ✅ clean
Task 4: complete (commits 523a0fdd620b..aead14237cf7, review clean)
Task 2: minor (deferred): engine/lib/questions/cli.js parse refuses any flag value starting with -- (e.g. --evidence text that begins with --), so such a prompt cannot get a row (from code reading, not run).
Task 4: minor (deferred): engine/lib/questions/text.js needsYou counts each linked line one character short (link.length includes the leading space), so the 1800 budget can be passed by a few characters.
Task 2: fix round 1
Task 2: dispatched s4-b-one-question-table·implement2-r8 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — c59c356d986c
Task 2: dispatched s4-b-one-question-table·review2 (standard, sonnet)
Task 2: review ✅ clean
Task 2: complete (commits c00d27887365..c59c356d986c, review clean)
Task 2: minor (deferred): engine/lib/questions/cli.js parse: a flag value (--evidence, --reason, --result) or a question starting with '--' is refused; it is the plan's code and only matters if a later caller passes such free text.
Task 5: dispatched s4-b-one-question-table·implement5 (standard, sonnet)
Task 5: green check ok (verify rc 0) — 8c337d9900d7
Task 5: dispatched s4-b-one-question-table·review5 (standard, sonnet)
Task 5: review ❌ 2 finding(s): engine/lib/desk/questions.js (fullCards, closedCards, ping, linkWaits card attach) reads a row outside a transaction and writes the whole stale row back, overwriting a concurrent `engine question withdraw` or `applied` from the board process: a withdrawn question reopens, or applied_at is cleared and the answer is applied twice (reproduced). Re-read the row inside dctx.atomic, skip if it no longer qualifies, write onto the fresh row, and add a two-connection test.
Task 5: minor (deferred): A text reply such as `allow` to a new board or lead question card (wait null) hits onMessage's option branch and replies `state changed; ask again` although the question is open (read from code, not run).
Task 5: minor (deferred): tick() swallows every ping and needsYou error without logging, so a persistent outbox or database failure is silent.
Task 5: fix round 1
Task 5: dispatched s4-b-one-question-table·fix5 (standard, sonnet)
Task 5: green check ok (verify rc 0) — a982c7f0adc5
Task 5: dispatched s4-b-one-question-table·review5 (standard, sonnet)
Task 5: review ✅ clean
Task 5: complete (commits c59c356d986c..a982c7f0adc5, review clean)
Task 5: minor (deferred): A text reply such as `allow` to a board or lead question card (wait null) hits onMessage's option branch in engine/lib/desk/index.js and replies `state changed; ask again` although the question is open (read from code, not run; Task 6 covers taps only).
Task 5: minor (deferred): tick() in engine/lib/desk/questions.js swallows every ping and needsYou error without logging, so a persistent outbox or database failure is silent.
Task 6: dispatched s4-b-one-question-table·implement6 (standard, sonnet)
Task 6: green check ok (verify rc 0) — cb4ee8873f8f
Task 6: dispatched s4-b-one-question-table·review6 (standard, sonnet)
Task 6: review ✅ clean
Task 6: complete (commits a982c7f0adc5..cb4ee8873f8f, review clean)
Task 6: minor (deferred): engine/lib/desk/index.js: the destructive-hold Confirm branch still replies the literal 'state changed; ask again' when no unused hold card is left, even if the linked question row is answered (e.g. terminal replaces a held answer between Approve and Confirm). Not reproduced in a run.
Task 6: minor (deferred): closedOf/closedOfConfirm read the linked row, which is synced only by questions.tick after the drain: a second tap drained in the same batch as the answer still gets 'state changed; ask again' or 'expired; ask again' (spec Goal 4). Not reproduced in a run.
Task 7: dispatched s4-b-one-question-table·implement7 (standard, sonnet)
Task 7: green check ok (verify rc 0) — 8595d4d57f11
Task 7: dispatched s4-b-one-question-table·review7 (standard, sonnet)
Task 7: review ✅ clean
Task 7: complete (commits cb4ee8873f8f..8595d4d57f11, review clean)
Task 7: minor (deferred): engine/lib/questions/tick.js publishes to the feed only after the whole drain and question loop succeed: a throw part way leaves already committed cards (and tap replies) with no feed line, and no later tick redraws them (reproduced: q1=c1 committed, only q2's card line in the feed). Wrap the feed loop in try/finally.
Task 7: minor (deferred): tick.js calls lead.begin while no lead file exists, and begin never moves a set floor: in a desk-on project that never ran `engine start`, tick then `engine run` then `engine start` would replay the old awaiting_you/lead_turn lines into the lead window (found by reading, not reproduced).
Task 8: dispatched s4-b-one-question-table·implement8 (standard, sonnet)
Task 8: green check ok (verify rc 0) — 7e04b2a87578
Task 8: dispatched s4-b-one-question-table·review8 (standard, sonnet)
Task 8: review ✅ clean
Task 8: complete (commits 8595d4d57f11..7e04b2a87578, review clean)
Task 9: dispatched s4-b-one-question-table·implement9 (standard, sonnet)
Task 9: green check ok (verify rc 0) — 258c9342e464
Task 9: dispatched s4-b-one-question-table·review9 (standard, sonnet)
Task 9: review ✅ clean
Task 9: complete (commits 7e04b2a87578..258c9342e464, review clean)
Task 9: minor (deferred): A failed pin, or a user unpin, is never retried for the Needs you card while the message exists (tools/discord-bridge/bridge.js:392-402); the status card retries via st.card_pinned, and plan line 107 says an unpinned card is made and pinned again.
Task 9: minor (deferred): No test for a 10008 raised by msg.edit (only fetchMessage is failed) or for the 'needs you redraw failed' path (bridge.js:626).
Task 10: dispatched s4-b-one-question-table·implement10 (standard, sonnet)
Task 10: green check ok (verify rc 0) — d421315061ac
Task 10: dispatched s4-b-one-question-table·review10 (standard, sonnet)
Task 10: review ✅ clean
Task 10: complete (commits 258c9342e464..d421315061ac, review clean)
Task 10: minor (deferred): board/questions.py:74-81: a failing applied/withdraw call leaves the row answered after the applier acted (re-run next tick) and aborts the project's remaining rows; use a per-row try and a non-empty result text.
Task 10: minor (deferred): board/tests/test_questions.py:154-163: RealCliTest never parses a real answered row or runs applied; a scratch round trip by the reviewer passed.
Task 10: minor (deferred): board/server.py:708: two sequential CLI calls per desk-on project on the overview path (30 s timeout each); a slow tick can overlap another feed_tick, so appliers should tolerate a second apply.
Task 11: dispatched s4-b-one-question-table·implement11 (standard, sonnet)
Task 11: dispatched s4-b-one-question-table·implement11 (standard, sonnet)
Task 11: green check ok (verify rc 0) — 6a62a9205d01
Task 11: dispatched s4-b-one-question-table·review11 (standard, sonnet)
Task 11: review ❌ 1 finding(s): board/discord_dialogs.py:177 cuts the evidence with a plain [:1500] slice, so the store adds no ellipsis: a long command is shown truncated with no mark on the card where the user taps allow (the replaced dialog op showed '… (n more lines)'). Build the evidence with a visible cut mark inside 1500 characters, e.g. _body(show['lines'], BODY_MAX - 30), and test it.
Task 11: minor (deferred): If engine question open commits the row but open_q raises (e.g. timeout), the dialog op is posted and the orphan row stays open; the sweep never withdraws it. Found by reading, not reproduced.
Task 11: fix round 1
Task 11: dispatched s4-b-one-question-table·implement11-r9 (standard, sonnet)
Task 11: green check ok (verify rc 0) — b68fc2173994
Task 11: dispatched s4-b-one-question-table·review11 (standard, sonnet)
Task 11: review ❌ 1 finding(s): board/discord_dialogs.py:175-181 passes the permission dialog lines as unfenced evidence, and the question card (engine/lib/questions/text.js card, tools/discord-bridge/lib/desk.js render) posts it as Discord markdown, unlike the replaced dialog op's code block: '||' in a command renders as a spoiler that hides it and '*' or '_' pairs vanish, so the user taps allow on a command not shown as written. Fence the evidence (within 1500 characters) and test it.
Task 11: minor (deferred): If questions.applied fails after a successful press, the row stays answered and unapplied; an identical prompt in the same pane gets the same key, open_q returns the old row, and the next tick presses the old answer on the new prompt without a new tap (board/discord_dialogs.py apply_answer with board/questions.py tick).
Task 11: fix round 2
Task 11: dispatched s4-b-one-question-table·implement11-r10 (standard, sonnet)
Task 11: green check ok (verify rc 0) — 58e048a0069b
Task 11: dispatched s4-b-one-question-table·review11 (standard, sonnet)
Task 11: review ✅ clean
Task 11: complete (commits d421315061ac..58e048a0069b, review clean)
Task 11: minor (deferred): If questions.applied fails after a successful press, the row stays answered and unapplied; a byte-identical prompt in the same pane gets the same key, open_q returns the old row, and the next tick presses the old answer without a new tap (board/discord_dialogs.py apply_answer with board/questions.py tick). Found by reading, not reproduced.
Task 11: minor (deferred): If engine question open commits the row but open_q raises (e.g. timeout), the dialog op is posted with no qid and the orphan row stays open; the sweep never withdraws it. Found by reading, not reproduced.
Task 12: dispatched s4-b-one-question-table·implement12 (standard, sonnet)
Task 12: green check ok (verify rc 0) — d1110a427dc6
Task 12: dispatched s4-b-one-question-table·review12 (standard, sonnet)
Task 12: review ❌ 1 finding(s): A re-request for a moved tip opens a new merge row under a new key but never withdraws the older open row (spec: 'merge tip moved: withdraw and re-ask'). The stale row stays on the Needs-you card, and tapping keep on it sends the lead a keep line with no tip check. Withdraw the old key (from the previous evidence sha) in board/discord_merge.py request().
Task 12: minor (deferred): text[:1500] as question evidence can cut off the tests, final review verdict, findings and diff totals (they follow the file stat lines), with no cut mark. Put those lines before the stat in the evidence and mark the cut.
Task 12: fix round 1
Task 12: dispatched s4-b-one-question-table·fix12 (standard, sonnet)
Task 12: dispatched s4-b-one-question-table·fix12 (standard, sonnet)
Task 12: dispatched s4-b-one-question-table·fix12 (standard, sonnet)
Task 12: green check ok (verify rc 0) — cc2cead7f9e7
Task 12: dispatched s4-b-one-question-table·review12 (standard, sonnet)
Task 12: review ✅ clean
Task 12: complete (commits 58e048a0069b..cc2cead7f9e7, review clean)
Task 13: dispatched s4-b-one-question-table·implement13 (standard, sonnet)
Task 13: green check ok (verify rc 0) — 14e62936b2a2
Task 13: dispatched s4-b-one-question-table·review13 (standard, sonnet)
Task 13: review ✅ clean
Task 13: complete (commits cc2cead7f9e7..14e62936b2a2, review clean)
Task 14: dispatched s4-b-one-question-table·implement14 (standard, sonnet)
Task 14: dispatched s4-b-one-question-table·implement14 (standard, sonnet)
Task 14: dispatched s4-b-one-question-table·implement14-r4 (standard, sonnet)
Task 14: green check ok (verify rc 0) — 3064ae35e042
Task 14: dispatched s4-b-one-question-table·review14 (standard, sonnet)
Task 14: review ✅ clean
Task 14: complete (commits 14e62936b2a2..3064ae35e042, review clean)
Task 14: minor (deferred): The linked-wait check ran with 0 open waits (0 = 0), so it is only weakly exercised; the linked count also counts every question list row with a wait without confirming the rows are open only.
Task -: dispatched s4-b-one-question-table·final_review (frontier, fable)
Final review: 0 critical/important finding(s)
Task 7: minor (deferred): Rollout: an engine process started before the merge keeps the old code, holds the lock (engine question tick prints 'engine running') and drops ab:desk:q taps as 'not a desk button'; a desk-on permission prompt is then a row with no dialog op and never reaches Discord. The plan's post-merge step 2 restarts only the bridge and the board: add the engine. Read from code, not reproduced.
Task 12: minor (deferred): A merge answer applied while no lead runs: server.discord_line raises NoLead, questions.tick withdraws the row with 'failed: NoLead', and the question is lost (the old #approvals click left the approval open for a second tap). Read from code, not run.
Task 4: minor (deferred): text.closed keeps only '<subject>: <question>' and the closing line, so an answered permission card no longer shows the command that was allowed (seen in the reviewer's scratch run).
Task 12: minor (deferred): No sweep for merge rows (branch merged or deleted elsewhere) or lead rows (the asking lead gone): they stay on the pinned card until tapped.
Task 9: minor (deferred): needs_you_hash is stored when the op is written, and the bridge moves an op that fails with a 4xx to failed: the pinned card then stays stale (or, deleted by the user, missing) until the open set changes.
Task 7: minor (deferred): engine/lib/questions/tick.js calls lead.publish, which appends every qualifying event after the lead file's cursor: lines of an 'engine run' or of an engine that died before publishing reach the lead's window at the next board tick. Read from lead.js, not run.
Task 3: minor (deferred): docs/INSTALL.md lines 367 and 394 still say a resident lead asks as a numbered list and only the on-demand lead uses engine ask; the pinned card, the burst ping and the board's question tick are not described.
