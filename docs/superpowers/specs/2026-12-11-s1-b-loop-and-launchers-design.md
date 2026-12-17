# S1 part b: the always-on loop and the launchers

Parent spec: docs/superpowers/specs/2026-12-04-s1-engine-owns-panes-design.md

This spec carries out the parent spec's design unchanged. It adds no design of its own.

## Goal

On branch `s1-engine-owns-panes`, make the engine the always-on owner of every project's panes:

- The engine loop keeps ticking the watchdog after the queue is finished (parent "Settled after the builder check" 1).
- The dev session and the restore job start the engine. A launchd keep-alive per project restarts it when it dies.
- The engine writes `lead-state.json`, so the Discord bridge's liveness marks keep working when `board/lead_state.py` goes (parent goal 5, plan assumption A1).
- Leads, workers and jobs start through `engine pane start` (parent "Settled" 2).
- The orchestrator rules describe the engine's watchdog instead of `[Watch]`, `relay`, `lead-restart` and the overseer (parent goal 5, last bullet).
- `board/relay.py` and `tmux-ctl lead-restart` go. `tmux-ctl relay <doc>` stays as the one-line alias for `engine pane swap --doc` on the caller's own pane until S3 (parent goal 5, first two bullets).

## Task range

Old plan `docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md`, Tasks 24 to 31:

- 24 is the always-on loop.
- 25 is split into the keep-alive command, and the dev and restore starts.
- 26 is `lead-state.json` from the engine.
- 27 is split into `tmux-ctl agent` through the engine, and the lead launchers.
- 28 is the orchestrator rules.
- 29 moves the session helpers to `board/sessions.py`.
- 30 deletes `lead-restart`.
- 31 deletes `relay.py` and makes `relay` the alias.

The parent spec's "Post-merge checklist (lead)" is not engine work. Installing the live keep-alive plists, restarting the live engines and running the interiors smoke test are lead steps after the merge, and are listed in the plan header.

## Left to the other parts

- Part a (`docs/superpowers/specs/2026-12-11-s1-a-watchdog-rules-design.md`): the Task 13 review fixes and watchdog rules 1 to 10 (old Tasks 14 to 23). It runs before this part, which assumes all its tasks are done.
- Part c (`docs/superpowers/specs/2026-12-11-s1-c-deletions-and-replays-design.md`): the deletions of the watches, the notifier's idle alerts, `board/lead_state.py`, discord-watch, the overseer and the desk lifecycle. It also covers the Linux branches, the owner audit, the replays, the approval-hold grace, `leadOnly` tasks and the whole-branch suite run (old Tasks 32 to 46). It runs after this part.
