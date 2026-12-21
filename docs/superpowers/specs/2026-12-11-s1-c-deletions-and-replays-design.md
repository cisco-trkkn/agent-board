# S1 part c: deletions and replays

Parent spec: docs/superpowers/specs/2026-12-04-s1-engine-owns-panes-design.md

This spec carries out the parent spec's design unchanged. It adds no design of its own.

## Goal

Finish S1 on branch `s1-engine-owns-panes`. Delete the watchers and restart paths that the engine's pane lifecycle and watchdog replace (parent goal 5, "Deletes, in the same merge"). Replay the four §7 regressions and the hung bg-lane run on a scratch tmux server. Land the two engine changes added on 2026-12-10: an approval hold keeps the turn, and the engine honours `leadOnly` tasks. Then prove every suite green on the whole branch. This part runs last, and its integration opens the PR for the whole branch.

## Task range

Old plan `docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md`, Tasks 32 to 46:

- 32 to 36 are the deletions. The wide ones are split into one task per deliverable: 32 into 2 tasks, 34 into 2, 35 into 3 and 36 into 2.
- 37 is the Linux-only branches and 38 the one-owner audit.
- 39 to 43 are the real hung-run test and the four replays.
- 44 is the approval hold that keeps the turn, on the `core.js` side only. The protected `engine/lib/engine/hold.js` deny-reason text is a lead-side step (see the plan header).
- 45 is the `leadOnly` tasks.
- 46 runs every suite on the branch.

The parent spec's "Post-merge checklist (lead)" (S1's old lead Tasks 46 and 47: live launchd plus engine restart, and the interiors smoke test) is not engine work. It is carried in the plan header as the lead's post-merge checklist.

## Left to the other parts

- Part a (`docs/superpowers/specs/2026-12-11-s1-a-watchdog-rules-design.md`): the Task 13 review fixes and watchdog rules 1 to 10 (old Tasks 14 to 23).
- Part b (`docs/superpowers/specs/2026-12-11-s1-b-loop-and-launchers-design.md`): the always-on loop, keep-alive, `lead-state.json`, launchers through `engine pane start`, the orchestrator rules, `board/sessions.py`, and the `lead-restart` and `relay.py` deletions (old Tasks 24 to 31).

Both parts run before this one. This part assumes all of their tasks are done on the branch.
