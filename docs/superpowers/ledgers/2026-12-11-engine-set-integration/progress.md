# Progress

Task 1: dispatched engine-set-integration·implement1 (mechanical, haiku)
Task 1: green check ok (verify rc 0) — e36b0e36eb45
Task 2: dispatched engine-set-integration·implement2 (mechanical, haiku)
Task 2: green check ok (verify rc 0) — fa6174c2222a
Task 3: dispatched engine-set-integration·implement3 (mechanical, haiku)
Task 3: green check ok (verify rc 0) — c0d7a7e6ed11
Task -: dispatched engine-set-integration·review (standard, sonnet)
Task 1: review ✅ clean
Task 1: complete (commits 5fa5ec7b6f9f..c0d7a7e6ed11, review clean)
Task 2: review ✅ clean
Task 2: complete (commits e36b0e36eb45..c0d7a7e6ed11, review clean)
Task 3: review ✅ clean
Task 3: complete (commits fa6174c2222a..c0d7a7e6ed11, review clean)
Task 1: minor (deferred): A set_integration_refused event is shown neither in engine status nor in the feed (drop_refused is shown in both: cli.js:257, feed.js:9), so after the CLI said 'sent' a refused change is easy to miss. Not required by the spec.
Task 2: minor (deferred): cmdSetIntegration reads engine.json from the cwd's repository, not the queued spec's checkout, so --project from another repository applies the wrong integrations policy; integrate.js:868 re-checks later. Matches the plan's code.
Task 2: minor (deferred): The 'no engine is running' second output line of set-integration is not covered by a test.
Task -: dispatched engine-set-integration·final_review (frontier, fable)
Final review: 1 critical/important finding(s)
Task 2: minor (deferred): A spec whose enqueue row no engine has drained answers '<spec> is not in the queue' (exit 2) right after enqueue printed 'queued <spec>' (reproduced). The head spec is added and started in the same tick at engine start, so a head spec enqueued before the start can never be changed; a second enqueue with another integration is silently ignored (older than this branch).
Task 2: minor (deferred): Extends 7385: from a cwd outside any git checkout cmdSetIntegration checks no engine.json policy at all (reproduced: merge accepted and applied where engine.json allows only mr, keep). cmdEnqueue cannot reach this state (specOf and repoStore.check refuse); for an engine-run spec integrate.js:868 parks it only after all its work, when the command can no longer change it. Reading engine.json from the stored settings.repo, or re-checking in onSetIntegration with the core's repo, closes both.
Final review: fix wave
Task -: dispatched engine-set-integration·fix_wave (standard, sonnet)
Task -: dispatched engine-set-integration·re_review (frontier, fable)
Task 2: minor (deferred): The lead-run line is printed only when specs.runner is 'lead' at command time. A queued engine-run spec whose plan no longer compiles at its turn is handed to the lead (handed_to_lead, core.js:1795-1799), which then integrates from its task's metadata.queue with the old value; the command printed only 'sent'. Reproduced in a scratch copy: set-integration <A> mr on an engine-run spec, .tasks.json removed, the lead spec ended: row became runner lead, running, mr, push 1 with a lead_turn event. Fix options: name the changed integration in the handed_to_lead text, or word the hint for every spec.
