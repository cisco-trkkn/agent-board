# Progress

Task 1: dispatched s4-a-discord-formatter·implement1 (mechanical, haiku)
Task 1: green check ok (verify rc 0) — 1ba97a1c4461
Task 1: dispatched s4-a-discord-formatter·review1 (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits 26014d4c5673..1ba97a1c4461, review clean)
Task 2: dispatched s4-a-discord-formatter·implement2 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — a680d48e8de6
Task 3: dispatched s4-a-discord-formatter·implement3 (mechanical, haiku)
Task 3: green check ok (verify rc 0) — d0a2d6753ab6
Task -: dispatched s4-a-discord-formatter·review (standard, sonnet)
Task 2: review ✅ clean
Task 2: complete (commits 1ba97a1c4461..d0a2d6753ab6, review clean)
Task 3: review ✅ clean
Task 3: complete (commits a680d48e8de6..d0a2d6753ab6, review clean)
Task 3: minor (deferred): Python re \s/\d are Unicode-aware while JS \s/\d are not (U+FEFF, non-ASCII digits): flat(), the trailing-whitespace trim and BULLET_RE can differ between shape.js and discord_shape.py on exotic input; no example covers it. Use re.ASCII or explicit classes if exact parity matters.
Task 4: dispatched s4-a-discord-formatter·implement4 (standard, sonnet)
Task 4: green check ok (verify rc 0) — 5e1c68a3c620
Task 4: dispatched s4-a-discord-formatter·review4 (standard, sonnet)
Task 4: review ✅ clean
Task 4: complete (commits d0a2d6753ab6..5e1c68a3c620, review clean)
Task 4: minor (deferred): opPost calls spillOut before the malformed-select throw and toRows; done() only wraps sendOwn, so a long post with a bad select or rows leaves full.md in <dir>/tmp/. Build the payload first, or put the try/finally around everything after spillOut.
Task 4: minor (deferred): Desk-start failure fallback (sendOwn with line.content) drops the spilled files: a long error text ends with 'full text attached (full.md)' but nothing is attached. Pass line.files.
Task 5: dispatched s4-a-discord-formatter·implement5 (standard, sonnet)
Task 5: green check ok (verify rc 0) — 72d2e941d629
Task 5: dispatched s4-a-discord-formatter·review5 (standard, sonnet)
Task 5: review ✅ clean
Task 5: complete (commits 5e1c68a3c620..72d2e941d629, review clean)
Task 5: minor (deferred): /lead status bullets come from leadStatus(l).split('\n') without dropping blank lines; harmless today since no line is empty.
Task 6: dispatched s4-a-discord-formatter·implement6 (standard, sonnet)
Task 6: green check ok (verify rc 0) — 0d406b6a7653
Task 6: dispatched s4-a-discord-formatter·review6 (standard, sonnet)
Task 6: review ✅ clean
Task 6: complete (commits 72d2e941d629..0d406b6a7653, review clean)
Task 6: minor (deferred): A single-line question that already carries 'I recommend X (c): why' shows the recommendation in both the outcome line and the bold ask.
Task 6: minor (deferred): Multi-line status replies via fit show only line 1 with the table in detail.md; consider format with bullets as a follow-up.
Task 7: dispatched s4-a-discord-formatter·implement7 (mechanical, haiku)
Task 7: green check ok (verify rc 0) — 3d1661936558
Task 7: dispatched s4-a-discord-formatter·review7 (standard, sonnet)
Task 7: review ❌ 1 finding(s): engine/test/engine_steps.test.js:249 still asserts last.text.length === 300 (test 28 'feed.publish: tier map, spec name, text, refs'); with the cut removed it fails (the text is now 415 characters). The commit left it unchanged, so the engine suite goes red. Update the assertion to the whole flattened text.
Task 7: fix round 1
Task 7: dispatched s4-a-discord-formatter·implement7-r7 (mechanical, haiku)
Task 7: green check ok (verify rc 0) — 88b5fe65e33b
Task 7: dispatched s4-a-discord-formatter·review7 (mechanical, haiku)
Task 7: review ✅ clean
Task 7: complete (commits 0d406b6a7653..88b5fe65e33b, review clean)
Task 8: dispatched s4-a-discord-formatter·implement8 (standard, sonnet)
Task 8: green check ok (verify rc 0) — 49bc3e38511a
Task 8: dispatched s4-a-discord-formatter·review8 (standard, sonnet)
Task 8: review ✅ clean
Task 8: complete (commits 88b5fe65e33b..49bc3e38511a, review clean)
Task 9: dispatched s4-a-discord-formatter·implement9 (standard, sonnet)
Task 9: green check ok (verify rc 0) — 322a2797a9a1
Task 9: dispatched s4-a-discord-formatter·review9 (standard, sonnet)
Task 9: review ✅ clean
Task 9: complete (commits 49bc3e38511a..322a2797a9a1, review clean)
Task 10: dispatched s4-a-discord-formatter·implement10 (mechanical, haiku)
Task -: dispatched s4-a-discord-formatter·architect (frontier, fable)
Ruling: Task 10's reply check is right and its verify passes 5 of 5 times with /usr/local/bin/python3 (3.14.7), but the case 'five checks take under 1 s' fails 2 of 3 times with /usr/bin/python3 (3.9.6), which the engine's own check resolves because its PATH has no /usr/local/bin: approve to accept the task and go on, after restarting the engine with /usr/local/bin on its PATH or making the timing case interpreter-tolerant, since approving re-runs the verify. — The queue waits for one answer on a task whose code is right; if it is approved with nothing changed, the engine's re-check is likely red and spends fix jobs and another architect job on Task 10, and again on Task 11, whose verify runs the same file.
Task 10: minor (deferred): parked (blocked): implement blocked: verify not ALL PASS: the case 'reply: five checks take under 1 s' measured 0.99 to 1.29 s for five hook runs on a machine at load 4 to 5; the unchanged HEAD script took 1.26 to 1.36 s on the same load, so the case depends on machine load; the 1 s threshold was not changed
Task 10: green check ok (verify rc 0) — df37eab610d9
Task 10: dispatched s4-a-discord-formatter·review10 (standard, sonnet)
Task 10: review ✅ clean
Task 10: complete (commits 322a2797a9a1..df37eab610d9, review clean)
Task 10: minor (deferred): tools/tests/test_remote_ask_guard.zsh 'reply: five checks take under 1 s' depends on machine load: the implementer saw 0.99 to 1.29 s at load 4-5 (it passed in the review run); it can fail in the full suite or CI with no code defect; loosen the bound or use the best single run against 200 ms
Task 11: dispatched s4-a-discord-formatter·implement11 (standard, sonnet)
Task 11: green check ok (verify rc 0) — acc291eb389f
Task 11: dispatched s4-a-discord-formatter·review11 (standard, sonnet)
Task 11: review ✅ clean
Task 11: complete (commits df37eab610d9..acc291eb389f, review clean)
Task 11: minor (deferred): bridge.js logged() calls shape.check outside a try after the send resolved; a throw would report a delivered message as failed (no known input triggers it).
Task 11: minor (deferred): The log calls in lib/commands.js, the desk-start tap and the bridge's own notices have no test.
Task 11: minor (deferred): For a one-line message of up to 120 characters the headline field is the whole text; this follows from the specified fields.
Task 12: dispatched s4-a-discord-formatter·implement12 (mechanical, haiku)
Task 12: dispatched s4-a-discord-formatter·implement12-r2 (mechanical, haiku)
Task 12: green check ok (verify rc 0) — 316963252497
Task 13: dispatched s4-a-discord-formatter·implement13 (mechanical, haiku)
Task 13: dispatched s4-a-discord-formatter·implement13-r15 (mechanical, haiku)
Task 13: green check ok (verify rc 0) — 9ba788469a07
Task -: dispatched s4-a-discord-formatter·review (standard, sonnet)
Task 12: review ✅ clean
Task 12: complete (commits acc291eb389f..9ba788469a07, review clean)
Task 13: review ✅ clean
Task 13: complete (commits 316963252497..9ba788469a07, review clean)
Task 13: minor (deferred): SKILL.md approval protocol step 1 (fallback #n post with the exact command) is refused by the new hook as written (no icon; multi-line command in a code block); step 1 should state the shape and say to attach a multi-line command as a .md file
Task 13: minor (deferred): The numbered-list question rule does not say a longer question needs the icon and bold ask (refused at first send), and omits the at-most-6-options / overflow-to-file note from the criterion's parenthetical
Task 12: minor (deferred): The registered reply hook took 148-229 ms wall time (load average about 5); the spec budget is under 200 ms
Task -: dispatched s4-a-discord-formatter·final_review (frontier, fable)
Final review: 3 critical/important finding(s)
Task 8: minor (deferred): format() output can fail check(caps post): a headline over 100 characters plus the ask and the detail line is a 4-line paragraph (cap 3), and thread-part posts are raw text; Task 8's 'every post op's text passes check' does not hold for a long decision event. max_head_chars 200, wrap_chars 100 and max_paragraph_lines 3 disagree.
Task 4: minor (deferred): Hard cuts on message bodies remain: bridge.js:913 cut(spec.summary, REPLY_MAX); board/newproject.py:231, :249, :366; board/discover.py:257; queue_text and tasks_text cut at QUEUE_MAX 1800 before listReply, so /queue's detail.md is not the whole queue.
Task 9: minor (deferred): About a dozen board producers (analytics_post, discord_dialogs, discord_digest, discord_ideas, discover_post, discover, dream_discord, improve_discord, newproject, scout*, discord_send) write outbox post text without discord_shape; outside the plan's manifest, a follow-up against spec Goal 1.
Task 4: minor (deferred): opEdit, i.update and i.editReply pass files on a spill; discord.js keeps existing attachments when 'attachments' is omitted (from memory, not checked), so repeated long edits add a full.md each and a later short edit leaves a stale one.
Task 8: minor (deferred): Detail files written under <dir>/tmp/ stay there when their op is dropped by _enforce_cap or fails to send (delete_files runs only after a successful send); nothing sweeps tmp/.
Task 3: minor (deferred): The info icon in rules.json is U+2139 U+FE0F: a long reply starting with the bare U+2139 is refused with a note showing a look-alike icon, so it passes only as forced.
Task 8: minor (deferred): Feed-relay headlines are '<spec file name>.md: <event kind>: <text>' (e.g. '⏸ 2026-12-15-s4-a-discord-formatter-design.md: awaiting_you: …'), leaving about 140 of 200 characters for the question; consider a short subject and dropping the kind prefix.
Final review: fix wave
Task -: dispatched s4-a-discord-formatter·fix_wave (standard, sonnet)
Task -: dispatched s4-a-discord-formatter·re_review (frontier, fable)
Task 8: minor (deferred): discord_feed._fit_text returns only fit's body: a failed-run-log text over 3 wrapped lines (log_where over about 60 characters) gets a clipped headline and 'details attached ↓ (detail.md)' with no file attached.
Task 6: minor (deferred): The desk events reply lists the last 10 events oldest first (engine/lib/desk/actions.js:67), so after fit the card shows the 6 oldest and the 4 newest go to detail.md.
Task 6: minor (deferred): A list with no headline gets the headline 'N lines': a desk queue reply with 8 or more queued specs reads 'ℹ️ 9 lines'; a producer headline such as '9 queued' would say more.
Task 6: minor (deferred): fit on a text whose first line is a code fence gives the headline 'ℹ️ ```', the block's lines as bullets and a lone fence in detail.md; no producer found sends such a text through fit.
Task 11: minor (deferred): Permission prompt posts ('🔐 … wants to run …' with a code block) are still logged passed:false in the sent log, so its pass rate undercounts; the plan keeps that post's code block.
Task -: dispatched s4-a-discord-formatter·architect (frontier, fable)
Ruling: Re-run the fix wave for the one blocking finding: change the posts() filter at board/tests/test_watch_runs_fixes.py:431 to match the icon-prefixed 'ℹ️ failed run log:' text, keep both redaction assertions, and verify with that file's own unittest run; the five minor findings stay deferred. — One frontier fix wave and one frontier re-review are spent on a one-line test change; if the re-review raises a new blocking finding, the retry is used up and the next case must proceed or park.
Final review: fix wave
Task -: dispatched s4-a-discord-formatter·fix_wave (frontier, fable)
Task -: dispatched s4-a-discord-formatter·re_review (frontier, fable)
