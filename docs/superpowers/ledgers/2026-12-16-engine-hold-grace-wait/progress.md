# Progress

Task 1: dispatched engine-hold-grace-wait·implement1 (mechanical, haiku)
Task 1: green check ok (verify rc 0) — 0fedb1253268
Task 2: dispatched engine-hold-grace-wait·implement2 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — 0ebaffd73238
Task 3: dispatched engine-hold-grace-wait·implement3 (mechanical, haiku)
Task 3: green check ok (verify rc 0) — 11b084cadc88
Task 4: dispatched engine-hold-grace-wait·implement4 (mechanical, haiku)
Task 4: green check ok (verify rc 0) — 4e8e90c912c4
Task 5: dispatched engine-hold-grace-wait·implement5 (mechanical, haiku)
Task 5: green check ok (verify rc 0) — 2e3d67fa126a
Task -: dispatched engine-hold-grace-wait·review (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits 20ca683b4171..2e3d67fa126a, review clean)
Task 2: review ✅ clean
Task 2: complete (commits 0fedb1253268..2e3d67fa126a, review clean)
Task 3: review ❌ 1 finding(s): graceRows (engine/lib/engine/core.js:386) requires spec.state === "running", so a park while the spec is in state final_review (permission prompt, hold, question, fix wave, re-review) gets no grace and the queue switches at once. Reproduced with a probe: prev_state final_review, graceOf null, next spec running. Accept final_review too and add a test.
Task 4: review ✅ clean
Task 4: complete (commits 11b084cadc88..2e3d67fa126a, review clean)
Task 5: review ✅ clean
Task 5: complete (commits 4e8e90c912c4..2e3d67fa126a, review clean)
Task 5: minor (deferred): The question card's 'moves on in N min' is written once at posting and stays after time passes and after grace_ended (engine/lib/desk/index.js:200); the plan asks for this, the spec says minutes left.
Task 5: minor (deferred): cards.question appends the grace line last and then cuts at 1900 characters, so a long question loses the line.
Task 3: minor (deferred): graceTick waits only for undrained 'signal' rows; a Discord tap or message not yet processed at the deadline (e.g. after a restart) lets the next spec start and becomes an answered park.
Task 3: fix round 1
Task 3: dispatched engine-hold-grace-wait·fix3 (mechanical, haiku)
Task 3: green check ok (verify rc 0) — f293544c2802
Task 3: dispatched engine-hold-grace-wait·review3 (mechanical, haiku)
Task 3: review ✅ clean
Task 3: complete (commits 0ebaffd73238..f293544c2802, review clean)
Task 3: minor (deferred): engine/lib/engine/core.js (turnFreeFor, about line 800): the comment 'Whether a parked spec may go on now: no other spec holds the turn and no other answered spec is ahead of it.' is duplicated; the original line should be removed.
Task 6: dispatched engine-hold-grace-wait·implement6 (mechanical, haiku)
Task 6: green check ok (verify rc 0) — d5a0ef1a753a
Task 6: dispatched engine-hold-grace-wait·review6 (standard, sonnet)
Task 6: review ✅ clean
Task 6: complete (commits f293544c2802..d5a0ef1a753a, review clean)
Task -: dispatched engine-hold-grace-wait·final_review (frontier, fable)
Final review: 0 critical/important finding(s)
Task 6: minor (deferred): claude/plugin/skills/engine-queue/SKILL.md:21 still tells the lead that on '[Engine] awaiting you' 'the spec is parked and the queue goes on'; with the default grace the queue waits up to 30 minutes first. docs/ARCHITECTURE.md:390 ('When it ends or parks, an answered parked spec resumes first … then the next queued spec starts') has the same leftover.
Task 3: minor (deferred): Four guards have no test: engine_grace.test.js stays green (15/15) with graceOf's wait-id match removed, with graceOf's outcome check removed, with graceRows' lead-run check removed and with graceRows' pr_watch check removed; no test parks at core:revert. The acceptance line on what gets no grace is pinned only for core:integrate.
Task 3: minor (deferred): The desk_state turn_hold:<spec> row is cleared only by grace_ended: after an answer, a drop, a skip or the spec's end it keeps its value, and graceTick reads every such row each tick. Harmless only because graceOf matches the wait id.
Task 4: minor (deferred): With no engine ticking and the deadline past, 'engine status' and 'status --waiting' print 'holding the queue: moves on in 1 min' indefinitely: queue.graceOf does not look at until and graceText never goes below 1.
Task 2: minor (deferred): engine/lib/engine/policy.js:106: the comment lost a space ('may use:engine.json'), a stray edit outside the task.
