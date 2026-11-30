# SDD ledger — plan: docs/superpowers/plans/2026-11-25-engine-desk.md
Ruling: desk is built on stall-watch (755cc7f, contains queue-fixes), not main — the plan needs queue-fixes and its push is blocked — if wrong: desk cannot merge alone and must be rebased.
Ruling: desk is not pushed while queue-fixes is unpushed (stored answer mr + merge when green) — pushing it would publish the denied commits under another branch name — if wrong: the MR waits for one push.
Ruling: a Discord skip during an in-flight integrate aborts it before the merge; after the merge it is refused ("<spec> has merged already; it finishes on its own"), no revert — spec silent; a revert would leave untested state — if wrong: the user reverts by hand.
Ruling: Task 12 gate text keeps `wait_answered` (path writes `signal`; its grep matches `signal`) — a gate criterion is not edited by the lead — if wrong: the user reads one stale word at the gate.
Pre-flight | pair | produces / consumes | finding
Pre-flight | 1-4 | pass.js, db tables / index.js, core.js | consistent
Pre-flight | 2-4,5 | match.js, schema.js / index.js, read.js | consistent
Pre-flight | 3-4 | cards.js, card+lead lines / desk loop | consistent
Pre-flight | 4-5-6 | index.js written in turn | sequential, consistent
Pre-flight | 6-7 | lifecycle / cli.js preflight | consistent
Pre-flight | 3,7-8 | card lines, inbox-add / bridge | consistent
Pre-flight | 1-9,10 | lib.zsh TC_DESK=0 / zsh suites | consistent
Pre-flight | each task | tests vs code: per-task Verify run in task order by the refresh (373024e), 1-7,9 rc=0; 8 bridge 284/284; 10 e2e pass | consistent; 12 is a user gate, not run in queue
Task 1: dispatched impl-desk1 (mechanical, haiku), BASE 20b5014
Task 2: dispatched impl-desk2 (mechanical, haiku), BASE 20b5014
Task 2: review dispatched rev-desk2 (standard, sonnet) on review-20b5014..4707526.diff
Task 1: review dispatched rev-desk1 (standard, sonnet) on review-4707526..ebe503f.diff
Task 2: Ruling: fix all 3 review findings although the code is the brief verbatim (action type check + Object.hasOwn; a /discord:access test line without "pair"; widen the never-list) — spec §5 is binding — if wrong: the never-list refuses a few more harmless messages.
Task 4: carry-in: `tmux-ctl idea` reads text exactly `--done` as a flag (refuse or pass safely); keep the never() call and the committed-on-main + approved check on enqueue.
Task 2: minor (deferred): say.specs unchecked, extra keys accepted, idea/lead truncation, never-list refuses "pair programming" prose (details in task-2-review.rev-desk2.md)
Task 1: minor (deferred): canon hashes undefined arg as null; row persistence tested for desk_state only; once desk rows exist, pre-desk `engine rebuild` throws no such table: desk_cards (matters on revert); report leak check looked in /tmp (task-1-review.rev-desk1.md)
Task 1: complete (commits 4707526..ebe503f, review clean)
Task 4: carry-in: card row shape (JSON-string args, expires_at seconds, used_at NULL, explicit desk_reads id); Task 1's card() fixtures are hand-written.
Task 9/11: carry-in: five zsh files never call tt_setup so get no TC_DESK=0; test_fresh_path.zsh:53-54 starts claude-orchestrator through dev.
Task 3: dispatched impl-desk3 (standard, sonnet), BASE d60c2c6
Task 9: dispatched impl-desk9 (mechanical, haiku), BASE d60c2c6
Task 2: fix round 1/5 (3 addressed, 0 open; commits ebe503f..d60c2c6)
Task 2: minor (deferred): never-list would refuse commands for a spec named *allow-list/permission-rules/release-hold*; strip resolved spec args before never() if it matters; test comment wording
Task 2: complete (commits 20b5014..d60c2c6, review clean)
Task 9: review dispatched rev-desk9 (standard, sonnet) on review-d60c2c6..c07e583.diff
Task 3: review dispatched rev-desk3 (standard, sonnet) on review-c07e583..bc57b40.diff
Task 9: complete (commits d60c2c6..c07e583; diff matches the brief; 1 Critical + 1 Important plan gaps moved to Task 13)
Task 9: Ruling: add Task 13 (watchdog repair only with TC_DESK=0; launcher drops a caller-named discord channel with the desk on; ask guard text points at `engine ask --lead`; INSTALL) — spec Decision 5 binds over "caller args kept" — if wrong: a TC_DESK=0 user whose watch job lacks the variable loses auto-reconnect.
Task 9: minor (deferred): lead-restart prints "bot: not held" after 20 s with the desk on (bin/tmux-ctl ~782-789); AC3 can give only 3 RED
Task 8: carry-in: bridge.js still writes last-user-message.json with the desk on (line ~814 -> 486); the remote-ask guard depends on it — keep writing it.
Task 13: dispatched impl-desk9b (standard, sonnet), BASE bc57b40
Task 3: Ruling: question and failed-lead cards ping the user, and awaiting_you lines still reach command-center approvals (both in Task 8) — spec goal "lose nothing you have today" — if wrong: extra pings or a stale approval entry.
Task 3: minor (deferred): cards cut() can drop the recommendation/hold note on a very long architect question; no test for a desk event without a card in feed.line
Task 3: complete (commits c07e583..bc57b40, review clean)
Task 8: carry-in: question and failed-lead cards mention the user (allowedMentions + <@user>); board/discord_ops.py _mirror_events still mirrors kind awaiting_you as a decision approval although its tier is routine (+test); engine and bridge must see the same TC_DESK.
Task 4: dispatched impl-desk4 (standard, sonnet), BASE bc57b40
Lead: context ~240K at Task 4 dispatch; hand off when Task 4 and Task 13 report, before dispatching their reviews
Task 4: Ruling: skip-after-merge is refused unless the LATEST integrated outcome is tests_red — the brief's mergedAlready let an older tests_red_before event pass a skip after the real merge — if wrong: a revertable skip is refused.
Task 13: implemented 571fafc (verify rc=0); review NOT dispatched yet (BASE: parent of 571fafc; commit 571fafc only)
Task 13: open follow-ups for lead/final review: (1) claude/orchestrator.md ~304-314 still sends a remote lead to the reply tool and quotes the old deny text; (2) tools/lib/project.zsh ~76 /new-project tells the lead to post with the reply tool; (3) INSTALL step 5 pairing needs the plugin in a lead — desk-on new project likely needs `tmux-ctl discord allow <id>`; (4) `engine ask --lead` exists only after Task 7, answer path to a resident lead unchecked; (5) `discord watch install` writes a plist without TC_DESK; (6) lead-restart waits 20 s for a bot holder that cannot appear
Task 4: Ruling: pin engine_queue_report.test.js to TC_DESK=0 (plan's pin list missed it; a desk-on lead-run turn queues an on-demand lead ask so queue.run waits) — matches 'Default path in the suites' — if wrong: a desk-on queue-report regression is not covered there (e2e covers desk).
Task 4: implemented de26368; review NOT dispatched yet (review-package 571fafc..de26368; 2 approved deviations in the report)
Task 4: review dispatched rev-desk4 (standard, sonnet) on review-571fafc..de26368.diff
Task 13: review dispatched rev-desk9b (standard, sonnet) on review-bc57b40..571fafc.diff
Task 13: review rev-desk9b: spec compliant, approved; 1 plan-level defect (resident desk-on lead told to use `engine ask --lead`, which lead.js drops: silent hang)
Task 13: Ruling: guard gives the `engine ask --lead` text only to an on-demand lead (TC_DESK_LEAD set); a resident desk-on lead gets the plain-text-and-end-turn text — spec §4 gives `ask --lead` to the on-demand lead only — if wrong: a resident lead's question waits as a Needs you item instead of a card.
Task 7: carry-in Ruling: `engine ask --lead` with no active lead_asks row exits 1 `engine: ask: no on-demand lead is running` and writes no row (never print "asked") — a dropped question must not read as sent — if wrong: an ask sent in the moment before a lead is marked active is refused.
Task 13: fix round 1/5 dispatched impl-desk9b (standard, sonnet), BASE de26368
Task 13: Ruling: a desk-on resident lead denied by the guard also gets its remote marker written, so its plain-text question is posted as a Needs you item — without it the deny string is untrue (impl probe: 0 posts) — if wrong: other sessions treat the user as remote for 12 h after a home-channel message until a typed prompt.
Task 4: review rev-desk4: spec ❌, needs fixes (1 Critical skip-resurrects-and-merges, 3 Important, 7 minor)
Task 4: Ruling: skip of a running lead-run spec writes a new lead line (stop, keep branch, no merge or push) — spec §3 says it ends skipped; the pinned string list has none — if wrong: one string to change.
Task 4: Ruling: status card lists running/next/lead first, 5 newest done plus a count, outcomes clipped to 120 — spec §3 status must show running and next — if wrong: older done specs are only a count on the phone.
Task 4: minor (deferred): M2 idea reports filed before tmux-ctl runs; M4 untested commands; M6 enqueue refuses `**Status:** approved`; M7 queued spec skipped from Discord gets no metrics record; question cards lead with the full spec path, not the slug
Task 4: fix round 1/5 dispatched impl-desk4 (standard, sonnet), BASE de26368
Task 13: fix commits f392475, a67c12b; minor (deferred): a fresh marker is machine-wide and a teammate notice keeps it, so a busy desk-on lead can stay "remote" while the user is at the terminal; Reply button unverified until Task 8
Task 13: review dispatched rrev-desk9b (standard, sonnet) on review-de26368..a67c12b.diff (re-review of fix round 1)
Task 13: fix round 1/5 (4 + 1 ruling addressed, 0 open; commits de26368..a67c12b)
Task 13: minor (deferred): a Discord Reply typed into the pane reads as a terminal prompt, so the next AskUserQuestion drops the marker and later plain-text turn ends are not posted; INSTALL ~393 should say so and name ${TMPDIR}/tmux-ctl-<uid>/remote/
Task 13: complete (commits bc57b40..571fafc + de26368..a67c12b, review clean)
Task 4: fix commit 3de4793 (engine 855/855); implementer's extra choices: full spec id in the lead line, advance+dispatch held while a skip waits, done specs newest first
Task 4: review dispatched rrev-desk4 (standard, sonnet) on review-a67c12b..3de4793.diff (re-review of fix round 1)
Task 4: fix round 1/5 (7 addressed, 0 open; commits a67c12b..3de4793)
Task 4: minor (deferred): park has no done guard (forced death at closeWindows + 700 s stall re-parks a skipped spec, no merge); "has merged already" is early for a set auto-merge
Task 5: carry-in: a non-exact reply to an old question card ("yes, approve") is queued as a reading; the reading-to-answer path needs the same current-wait check
Task 4: complete (commits 571fafc..de26368 + a67c12b..3de4793, review clean)
Task 5: dispatched impl-desk5 (standard, sonnet), BASE 3de4793
Task 5: review dispatched rev-desk5 (standard, sonnet) on review-3de4793..3b31147.diff
Task 5: review rev-desk5: spec ❌, needs fixes (0 Critical, 4 Important)
Task 5: Ruling: the 1000-token output limit excludes thinking tokens, ceiling 4000 total — with thinking counted, 7 of 8 broad questions fail — if wrong: a reading can cost about 3K more haiku tokens than spec says.
Task 5: Ruling: the call runs with cwd os.tmpdir(); concern 5 (spawnSync blocks the tick up to 90 s per call) accepted — the core already blocks on spawnSync checks — if wrong: a slow reading delays the queue.
Task 5: fix round 1/5 dispatched impl-desk5 (standard, sonnet), BASE 3b31147
Task 5: fix commit a509a12 (engine 871/871)
Task 5: minor (deferred): review M3, M5, M6, M7; non-zero-exit and is_error calls record no tokens; a reply to a still-open card read as another spec's answer gets a Confirm card naming that spec
Task 5: review dispatched rrev-desk5 (standard, sonnet) on review-3b31147..a509a12.diff (re-review of fix round 1)
Task 5: fix round 1/5 (7 addressed, 0 open; commits 3b31147..a509a12)
Task 5: minor (deferred): haiku may read "yes, approve" to a stale card as a lead ask (Confirm: start a lead) instead of state changed; nothing is approved. "why lead:L1" refused
Task 5: complete (commits 3de4793..a509a12, review clean)
Task 6: dispatched impl-desk6 (standard, sonnet), BASE a509a12
Task 6: Ruling: fix 4 brief gaps found by the implementer (claude-orchestrator from the engine's own checkout; ignore status records older than the ask; exact window target and only that window's panes; close the open wait of a skipped spec's lead) — each breaks an acceptance case or could close an unrelated window — if wrong: a few lines to drop (separate commit).
Task 6: Ruling: with the desk on, no `[Engine] your turn` lead line is published — spec §4 "in place of typing into a resident lead" — if wrong: a resident desk-on lead never hears its turn (the on-demand lead does the spec instead).
Task 6: implemented 39041b6 (brief verbatim) + 927bbe3 (4 fixes + no your-turn line); verify 69/69; review NOT dispatched (review-package a509a12..927bbe3)
Task 6: OPEN before review: whole engine suite was 878/885 on the tree before the lead.js change (7 resume/kill failures, also 8 of 23 on a509a12 under the implementer's tmux shim; a509a12 was 871/871 without a shim) — rerun the whole suite at 927bbe3 with no shim
Task 6: concerns: awaiting_you and other engine lines still reach a busy on-demand lead; a lead missing the 2-min start keeps its window so retry queues silently; a typed launch does not cd to the repo; a skipped your-turn line is not replayed under TC_DESK=0
Task 6: whole engine suite at 927bbe3, no shim: 889/889 rc=0 (desk6-suite.tester-desk6.md); the earlier 7 failures were the shim
Task 6: review dispatched rev-desk6 (standard, sonnet) on review-a509a12..927bbe3.diff
Task 6: review rev-desk6: spec ❌, needs fixes (2 Critical, 4 Important); fix all six plus concerns 5 and 10 (task-6-review.rev-desk6.md)
Task 6: Ruling: when a queued spec ask finds window claude held by a pane no desk ask recorded and no ask is active, publish `[Engine] your turn: <spec>` once, close the ask done (handed to the resident lead) and post one `lead waiting` card; a free ask gets the card and stays queued — the earlier no-your-turn ruling stalled lead-run specs behind a resident lead (C2); closing the ask avoids a second lead starting during a resident lead's relay — if wrong: the resident lead runs the spec as today, and if it dies the spec waits for the user.
Task 6: Ruling: typed-pane close types /exit (0.2 s, Enter) only when the record says ready; in any other state it uses `tmux respawn-pane -k`, pressing no key — Enter on a permission dialog would approve it (spec §5) — if wrong: a lead that gave no note in 600 s is killed without a clean exit.
Task 6: minor (deferred): review M1, M2, M3, M4, M5; report concerns 2, 3, 4, 7; held [Desk] lines can reach the next lead; [Desk] skip reaches a lead for a queued spec; carry to Task 10: the stand-in lead must not be a shell script
Task 6: fix round 1/5 dispatched impl-desk6b (standard, sonnet), BASE 927bbe3
Task 6: Ruling: an ended ask's pane counts as the desk's only until seen gone or back at its shell (row drops it), and the typed respawn passes the login shell explicitly (impl-desk6b's refinements) — a resident lead in a reused pane would otherwise stall silently, and a bare respawn would relaunch a lead — if wrong: a few lines.
Task 6: fix commit 175ab88 (engine 916/916)
Task 6: review dispatched rrev-desk6 (standard, sonnet) on review-927bbe3..175ab88.diff (re-review of fix round 1)
Task 6: re-review rrev-desk6: 8/8 addressed, new N1 Important (retry/drop on an old failed card kills a session the desk never started), N2 Minor
Task 6: Ruling: an ask that fails closes its pane at that tick (screen saved to <engine dir>/desk/<id>.screen.txt, named on the card) instead of at the retry/drop tap, and a pane counts as the desk's only under the tmux server pid that made it — a later close by pane id can hit a session the desk never started — if wrong: the stuck window cannot be inspected live, only its saved text.
Task 6: Ruling: after a note, a typed pane is closed once ready, respawned only after 60 s not ready (N2) — keeps the clean /exit in the normal case — if wrong: a lead lingers up to 60 s.
Task 6: minor (deferred): rrev-desk6 concerns 3, 4, 5, 7; concern 1 (/exit and respawn never run against a real Claude TUI) goes to the Task 12 gate list
Task 6: fix round 2/5 dispatched impl-desk6b (standard, sonnet), BASE 175ab88
Task 6: Ruling: screen files go to <engine dir>/desk/<project>/<id>.screen.txt; a typed pane already back at its shell is not respawned; a typed lead that exits by itself after its note still gets the done card (impl-desk6b) — ask ids restart per project and the user's shell is not the desk's — if wrong: a few lines.
Task 6: permission prompt in ✦ impl-desk6b at 23:01 (a probe starting 2×ncpu `yes` load generators; auto-blocks unanswered, not answered by the lead) — morning report
Task 6: fix commit 89fbad7 (engine 934/934); one load-probe command refused by the removal safety check, not resent (load moved inside the probe script) — morning report
Task 6: review dispatched rrev2-desk6 (standard, sonnet) on review-175ab88..89fbad7.diff (re-review of fix round 2)
Task 6: re-review rrev2-desk6: N1, N2 addressed; new B1 Important (typed starting ask past 120 s respawns the user's shell or command)
Task 6: Ruling: a typed pane is respawned or typed into only when this ask's lead was seen through a status record and the pane is not back at its shell; otherwise the screen is saved, the pane is left open and stays recorded until seen at a shell, and the card says so — nothing else proves the process is the desk's — if wrong: a lead stuck before its first record (trust dialog) stays open until closed by hand.
Task 6: Ruling: a spec turn is handed to the lead in window claude only when that pane has a fresh status record; otherwise one `lead waiting` card and the ask stays queued (also fixes m1: a respawned shell still starting) — an [Engine] line must not be typed into a dialog or a user's command — if wrong: a resident lead without the status mod waits behind a card.
Task 6: Ruling: also fix m2 (a failed tmux read skips the tick instead of reading as gone) and m4 (an early note does not start the 60 s) — both cheap, both lose the desk's own work — if wrong: a few lines.
Task 6: minor (deferred): rrev2 m3 (screen file overwritten); FINAL REVIEW: status() matches records by bare pane id, so another tmux server's record could read ready and let close() press Enter into a dialog; a user's session started in the typed pane between two looks is taken as the desk's
Task 6: fix round 3/5 dispatched impl-desk6c (standard, sonnet), BASE 89fbad7
Task 6: Ruling: fresh record = updatedAt under 45 s and newer than the desk's last ended lead, needs-you never handed to; no card for the desk's own just-closed pane for 60 s; tmux errors on close/capture also skip the tick, only "can't find …"/"no server running"/socket-missing read as gone (impl-desk6c) — matches the board's own freshness rule and the existing EXIT_S test — if wrong: a few lines.
Task 6: fix commit 084c08c (engine 963/963; one earlier 962/963 run: engine_backend limit-sentence wait, untouched file, 39/39 alone)
Task 6: minor (deferred): a late-starting failed lead holds window claude until closed by hand; a persistent tmux error retries with no card; the waiting card says "another session" for the desk's own stuck pane
Task 6: review dispatched rrev3-desk6 (standard, sonnet) on review-89fbad7..084c08c.diff (re-review of fix round 3)
Task 6: fix round 3/5 (4 addressed, 0 open; commits 89fbad7..084c08c)
Task 6: minor (deferred): rrev3 n1 (retry after a dead typed lead can mis-hand a spec), n2 (/exit typed twice after a failed Enter), n3 ("no current target" read as unknown), n4 (early note shown as handoff note) — details in task-6-rereview.rrev3-desk6.md
Task 6: complete (commits a509a12..927bbe3 + 927bbe3..084c08c, review clean)
Task 7: dispatched impl-desk7 (standard, sonnet), BASE 084c08c
Task 7: implemented b0f9db9 (verify 36/36 rc=0; suite 971/972, engine_backend limit-pane test alone 39/39)
Task 8: carry-in: pass --project to `tmux-ctl engine <sub>` (outside tmux it overwrites TC_PROJECT with an empty key); every real engine run writes the SQLite ExperimentalWarning to stderr, parse stdout only
Task 7: morning report: stray PID 85743 (engine.js start --here --backend fake from session 40559558's scratchpad, since 2026-11-25) still running, not killed
Task 7: review dispatched rev-desk7 (standard, sonnet) on review-084c08c..b0f9db9.diff
Task 7: review rev-desk7: spec ❌, needs fixes (0 Critical, 2 Important); all probed
Task 7: Ruling: `ask --lead` also refuses (exit 1, `engine: ask: a question is already open; wait for its answer`) while a question of this lead is open or undrained — the dropped second ask read as sent and the next answer would apply to the wrong question — if wrong: a lead cannot replace its own open question.
Task 7: Ruling: --recommend must be one of the options, at most 10 options, --why needs --recommend, blank question and missing flag values exit 2 (brief code was looser) — the desk silently rewrites these on the user's card — if wrong: a few lines.
Task 7: minor (deferred): M1 say/note with no lead exit 0 and are dropped; M3 inbox-add accepts a payload without message_id/author_id
Task 7: fix round 1/5 dispatched impl-desk7 (standard, sonnet), BASE b0f9db9
Task 7: fix commit bb8a07b (verify 40/40); review dispatched rrev-desk7 (standard, sonnet) on review-b0f9db9..bb8a07b.diff (re-review of fix round 1)
Task 7: fix round 1/5 (6 addressed, 0 open; commits b0f9db9..bb8a07b)
Task 7: minor (deferred): --why starting with -- refused as "needs a value"; duplicate options accepted (fix first); --recommend without --why shows "the lead's first option" (lib/desk/lead.js:52); lifecycle.js:46 brief names neither option characters nor one-open-question; an option named `reply` is answered as `[Desk] reply: null` (lead.js:35)
Task 7: complete (commits 084c08c..b0f9db9 + b0f9db9..bb8a07b, review clean)
Task 8: dispatched impl-desk8 (standard, sonnet), BASE bb8a07b
Task 8: implemented a3fe964 + adc50dd (bridge 295/295 rc=0; discord_ops 116 OK); review NOT dispatched yet
Task 8: Ruling: `tmux-ctl engine start` forwards TC_DESK="${TC_DESK-1}" into the engine window (bin/tmux-ctl added to the task's files) — global constraint wants engine and bridge to agree; a mismatch drops the user's message — if wrong: a `tmux set-environment -g TC_DESK 0` alone no longer switches an engine off.
Task 8: Ruling: also fix before review: a feed read error must not reset card_offset (reposts every card, against "at most once"); with the desk on, a message the desk takes gets no lead-down warning reaction (if the test confirms it) — if wrong: a few lines.
Task 8: Ruling: approval-hold cards ping too — they need the user at the terminal — if wrong: one extra ping per hold.
Task 8: minor (deferred): feed read whole each 2 s; thread and attachment-only messages write nothing; on-demand lead's question and failed card not in command-center approvals; real().start() blocks the bridge up to 30 s and uses tmux from PATH
Task 8: implemented a3fe964 + adc50dd + 235032d + ee3051a (bridge 302/302; test_engine_start ALL PASS); impl-desk8 replaced at 331K context
Task 8: Ruling: tmux-ctl forwards TC_DESK only when its caller has it set, and the bridge's start() sets TC_DESK=1 (replaces the ${TC_DESK-1} form) — a lead or restore job without the variable must not override the server's TC_DESK=0 — if wrong: a few lines.
Task 8: impl-desk8 left the change uncommitted (killed at shutdown); dispatched impl-desk8b (standard, sonnet), BASE ee3051a, to verify and commit it
Task 8: impl-desk8b committed 74b9ea2 (bridge 302/302; test_engine_start, queue_engine_rule, restore_e2e ALL PASS)
Task 8: review dispatched rev-desk8 (standard, sonnet) on review-bb8a07b..74b9ea2.diff
Task 8: review rev-desk8: spec ❌, needs fixes (0 Critical, 2 Important); safety probes clean
Task 8: Ruling: a failed inbox-add posts `couldn't take that; try again` in the home channel and does not suppress the lead-down mark — the user would believe the message was taken — if wrong: one extra line on the phone.
Task 8: Ruling: also fix review Minors 1 and 2 (system message types, desk tap outside home) — spec §5, two lines each — if wrong: nothing lost.
Task 8: minor (deferred): ❓ reply says "down: bot not held" with the desk on; real().start() spawnSync can block a tap past Discord's 3 s ack; attachment-only and thread messages get no reply (only ⚠️); failed engine start only logged; inbox-add has no timeout and two quick messages can reorder; withRetry can double-post a card; preflight/window TC_DESK mismatch with server 0
Task 8: fix round 1/5 dispatched impl-desk8c (standard, sonnet), BASE 74b9ea2
Task 8: fix commit 9d40872 (bridge 310/310); minor (deferred): a system message (thread created) now gets ⚠️ with no lead holding the bot (track() takes it as liveness target); cards now wait indefinitely for an unreachable channel
Task 8: review dispatched rrev-desk8 (standard, sonnet) on review-74b9ea2..9d40872.diff (re-review of fix round 1)
Task 8: fix round 1/5 (4 addressed, 0 open; commits 74b9ea2..9d40872)
Task 8: minor (deferred): rrev-desk8: only the first reason of a card-waiting episode is logged; a permission lost on a cached channel still drops the card at send (403)
Task 8: complete (commits bb8a07b..74b9ea2 + 74b9ea2..9d40872, review clean)
Task 10: dispatched impl-desk10 (standard, sonnet), BASE 9d40872
Task 10: Ruling: the real-db criterion reads "status lists or counts each spec" (header N specs; listed + "more done" == n; every non-done listed; at most 5 done) — Task 4 caps done specs at 5, so the literal line-count check only passes by chance; the new check is stricter — if wrong: one test check.
Task 10: permission prompt in ✦ impl-desk10 01:34 (mutation-check setup with rm -rf "$SP/$m" in its own scratchpad, flagged by the removal safety check; auto-blocks, not answered by the lead) — morning report
Task 10: implemented 0a7b703 + ab369fb (verify 16/16 ALL PASS rc=0)
Task 10: review dispatched rev-desk10 (standard, sonnet) on review-9d40872..ab369fb.diff
Task 10: review rev-desk10: spec ✅, needs fixes (0 Critical, 1 Important: check 13 passes on a crashed engine; 5 Minor)
Task 10: Ruling: check 13 also requires `engine exited rc=0` in the engine log (brief's line replaced); fix Minors 1 (run from a scratch dir, not the live checkout), 2 (wait for the done card) and 4 (unset ANTHROPIC_* before tt_setup) in the same pass — each guards real state or a flake in one or two lines — if wrong: a few test lines.
Task 10: minor (deferred): rev-desk10 minor 3 (real-db check hides node errors, invented columns, newest-5 not required), minor 5 (SQLite warnings)
Task 10: fix round 1/5 dispatched impl-desk10 (standard, sonnet), BASE ab369fb
Task 10: fix commit 866f250 (verify 16/16 ALL PASS; RED shown for the crash check)
Task 10: review dispatched rrev-desk10 (standard, sonnet) on review-ab369fb..866f250.diff (re-review of fix round 1)
Task 10: fix round 1/5 (4 addressed, 0 open; commits ab369fb..866f250)
Task 10: complete (commits 9d40872..866f250, review clean)
Task 11: dispatched tester-desk11 (mechanical, haiku), BASE 866f250
Task 11: complete (no commits; all.zsh 257 jobs ALL PASS rc=4, engine 976/976, bridge 310/310, board 3557 OK at 866f250)
Final review: dispatched final-desk (session level) on 755cc7f..866f250
Final review: final-desk: not ready (1 Critical C1, 9 Important I1-I9); deferred minors: only T6 M1 and the bare pane id must fix
Final: Ruling: the desk types into window claude only into an idle interactive shell (no child, not a script, no copy mode) and clears the input line first — typing appended to the user's commands and answered prompts — if wrong: a half-typed line is lost, or the lead waits behind a card more often.
Final: Ruling: status records gain the tmux server pid and a record without it never matches — bare pane ids collide across servers — if wrong: sessions with the old mod read as unknown until restarted.
Final: Ruling: with the desk on, 🛑 ▶️ ⏭️ become desk rows with Confirm cards and other lead-needing clicks are refused when no lead runs — held lines reached a later lead without a Confirm — if wrong: one extra tap per control.
Final: Ruling: the queue's end runs whatever desk work is open — a queued ask kept the Mac awake and no report — if wrong: the report precedes an on-demand lead's last work.
Final: Ruling: a free-form on-demand lead is wrapped up only after `engine done --lead`, no time-out (overturns T6 M1 deferral) — idle-at-prompt killed running background work — if wrong: a lead that forgets the call holds later asks until closed by hand.
Final: Ruling: desk on needs a home channel in bridge.json as well as TC_DESK!=0 (amends "unset means on") — DM-only and channel-less projects lost Discord or got unasked leads — if wrong: a project without a channel keeps today's path.
Final: Ruling: I8 (any home message starts a stopped engine, the queue resumes with no Confirm) stays as the plan chose — the branch is not merged before the user decides; listed as open in the report and MR body — if wrong: one bridge change before merge.
Final: Ruling: I9 is covered by Task 12 gate steps (question round trip, close on a real TUI), not a new automated test — needs a real phone and TUI — if wrong: found at the gate.
Final: minor (deferred): /exit appended to a pending input (if unsafe to clear), engine checkout from window cwd, first-engine cards for old waits, "idea filed" whatever tmux-ctl returns
Final: fix wave dispatched fix-desk (session level), BASE 866f250
Final fix: fix-desk replaced at ~350K context (killed by wait-gone mid-I5); C1 I1 I2 I6 I3 I4 committed (866f250..a0274ff); fix-desk2 (session level) dispatched for I5 I7 I9, minors, suites
Final: Ruling: a resident desk-on lead (no plugin, engine say/ask are dropped for it) sends lines with tmux-ctl discord send -m and asks in plain text — say/ask --lead serve only an on-demand lead — if wrong: a few lines of lead rules.
Final fix: committed 866f250..f85f516 (all.zsh 258 jobs ALL PASS rc=4, engine 994/994, bridge 312/312, mod 219/219; first all.zsh: 1 real red fixed f85f516; test_dream, test_scout_draft, test_repo_paths passed alone)
Final fix: re-review dispatched rrev-final (frontier, fable) on review-866f250..f85f516.diff
Final fix: re-review rrev-final: C1, I1-I7, I9 and both minors ADDRESSED (12 mutations each failed its test); no new Critical/Important; no ruling overturned
Final: minor (deferred): R1 C-c may not clear under a rebound intr or trap; R2 a childless foreground command reads as idle; R3 a held line survives a gone session; R4 core reads desk-on once at start (restart the engine after setting a first home channel); R5 never-list misses rebase/land/cherry-pick to main; N2 /pause, /resume, ops and merge/gate lines are still typed into a running Claude without a desk Confirm
Final: note: I8 now covers reactions too (a 🛑 with no engine running starts it before its Confirm); told to the user
Final: complete (branch head f85f516); leftover scratch tmux server from a desk_lead test run (pid 32209) stopped by the lead
Final: I8 decided by the user 2026-11-30: option 2, Confirm before start; fixed in f928e1b
