# S1 part a: Task 13 fixes and the watchdog rules

Date: 2026-12-11 · Status: carries out an approved spec; no new design.

Parent spec: docs/superpowers/specs/2026-12-04-s1-engine-owns-panes-design.md

## Goal

Finish the watchdog that S1 Task 13 built. First, fix the three Important findings of the Task 13 review. Then add the parent spec's ten rules (goal 2, settled points 3 to 10) on top of the core. The engine runs this part unattended on branch `s1-engine-owns-panes`, where the parent plan's Tasks 1 to 13 are done.

## Tasks covered

The plan is `docs/superpowers/plans/2026-12-11-s1-a-watchdog-rules.md`.

- **Task 13 review fixes** (`.claude/reports/s1-t13-review.s1-t13-review.md`, Important 1 to 3):
  - A stale answer must not act on an agent that went back to work.
  - The queue report must redact its `Outcome` line.
  - The watchdog must be checked against a real `tmux-ctl panes --json` snapshot, captured on a scratch tmux server, and run once with its default seams.
- **The snapshot fields the rules read** that Tasks 4 and 5 did not add (`open_tasks`, `task_in_progress`, `last_report`, `awake_live`, `discord_token`, `discord_held`). The parent plan's Tasks 14, 15 and 23 said to add them "if absent"; they are absent.
- **Rules 1 to 10**: the parent plan's Tasks 14 to 23, with their references checked against the current tree.

## Left to the other parts

- **Part b**: the parent plan's Tasks 24 to 31. These are the always-on engine loop, the launchd keep-alive, the engine's `lead-state.json`, the launchers going through `engine pane start`, the orchestrator rules, the session helpers, and the `lead-restart` and `relay.py` deletions.
- **Part c**: the parent plan's Tasks 32 to 45, plus the branch-wide final checks. These are the deletions of the night, run, stall, notifier, discord-watch, overseer and desk-lifecycle mechanisms, the Linux branches, the owner audit, the real-run and replay scenarios, the approval-hold turn and `leadOnly` tasks. The old Tasks 46 and 47 (live launchd, the interiors gate) are not engine work: they are a by-hand post-merge checklist in part c's plan.
- **The Task 13 review's Minor findings**, apart from the one this part folds into the rule contract (a rule clears the waits of a subject that has gone). The other Minors are:
  - a failed `send-keys` is recorded as `ok`;
  - the core passes no `tmux` seam.

  They are not fixed here; the lead decides where they go.
