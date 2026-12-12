---
name: "engine-queue"
description: The lead's rules while the engine runs the queue. Load it on any `[Engine]` or `[Watch]` line, and when a handoff doc says `Engine: running` or `tmux-ctl engine status --unfinished` exits 0.
---

# The engine runs the queue

Lead only. The engine runs queued specs one at a time and writes the morning report; you answer its lines.
Setting the queue up and running a spec yourself are in `agent-board:queue-mode`: load it for an
`[Engine] your turn` line, which says to run a spec as its step 2 says.

A lead that starts while `tmux-ctl engine status --unfinished` exits 0 sets nothing up again: it waits for
`[Engine]` lines. From the handoff doc's Queue state, recreate each pending `Plan & run:` task with TaskCreate
without `metadata`, then write its `metadata.queue`, `metadata.worktree` and `metadata.branch` with TaskUpdate; ask
nothing.

## `[Engine]` lines

The engine types nine lines into your window. None asks you to judge a task:
- `[Engine] your turn: <spec>`: load `agent-board:queue-mode` and run that spec as its step 2 says, up to its finishing step, metrics record and ledger archive; then `tmux-ctl engine done <spec> --outcome "<the task's metadata.outcome>" --branch <the task's metadata.branch>` and end your turn. A second `your turn` line for a spec you are running or have finished is ignored.
- `[Engine] awaiting you: <spec>: <question>`: the spec is parked and the queue goes on; the engine stays up while specs wait. When remote, relay the line to the user; never answer it, and run `tmux-ctl engine signal` only with the answer the user's own message gives. That signal, or the user's tap on the Discord card, resumes the spec with no `tmux-ctl engine start`. An approval hold's card has Approve and Deny buttons; typed Discord text never approves a hold, and when the user types the answer in Discord instead, do not signal it: ask them to tap the button.
- `[Engine] still awaiting you (<n> min): <spec>: <question>`: a reminder of a park already relayed; nothing to do unless remote, then relay the line to the user; never answer it.
- `[Engine] answered: <spec>: <answer>; resumes after <running spec>`: nothing to do; the answer is stored and applies when the turn is free, and no reminder follows. A trailing `(replaces <old answer>)` means the user changed it.
- `[Engine] paused: usage limit until <time>`: nothing to do; the engine dispatches again at that time.
- `[Engine] stopped: <reason>`: after `[Engine] stopped: by the user` there is nothing to do: the user ended it with `tmux-ctl engine stop`. For any other reason, run `tmux-ctl engine start` once. If it stops again, tell the user the reason in one line and wait; do not change engine state by hand.
- `[Engine] queue finished: <report path>`: the engine wrote the morning report and, when it could, committed it. When the path is `(no report)`, write the report as step 5 of `agent-board:queue-mode` says. When a `report_uncommitted` event says the report was left uncommitted, commit the report together with the rulings below. Under each lead-run spec of that report append its `Ruling:` lines with what each costs if wrong, update the Status table as that step 5 says, and commit both path-scoped. Mark each `Plan & run:` task completed with the outcome the report lists; for each `ask` spec run the `tmux-ctl discord merge-request` flow of its step 2. Then leave queue mode and run the ideas steps, then run `tmux-ctl awake off` (it drops the queue's hold and keeps a Discord lead's own hold, `off --all` releases everything; the engine skips it when the queue holds a lead-run or `keep` spec; it is safe to run twice).
- `[Engine] drop: <spec> was dropped by the user (<outcome>). Stop its work, keep its branch, do not merge or push.`: the user ended the lead-run spec you are running with `tmux-ctl engine drop`; the engine has already marked it done. Stop its work now: no more commits, no merge, no push, no `tmux-ctl engine done`. Keep its branch and worktree, mark its `Plan & run:` task completed with that outcome, and end your turn.
- `[Desk] skip: <spec> was skipped from Discord; it ended failed — skipped by the user. Stop its work, keep its branch, do not merge or push.`: the same as a drop, sent from Discord: stop its work the same way and mark its `Plan & run:` task completed with `failed — skipped by the user`.

While the engine runs the queue the lead does not write the morning report, does not dispatch, review or merge an engine-run spec, and keeps that spec's `Plan & run:` task pending until the report. A handoff during the queue does not touch the engine; the doc's State of the work says `Engine: running` and lists `tmux-ctl engine status`.

## `[Watch]` lines

- A line starting `[Watch]` is the night watch of the Agent Board (queue mode only), not the user: act on it and do not
  reply to it. `teammate <name> window is gone`: replace that teammate as "Replacing a stalled teammate" (Rules) says;
  `teammate <name> has been idle`: read its report, then nudge it with SendMessage if the task is not done;
  `you have been idle`: continue the queue; `the awake hold dropped`: nothing to do when it ends `ok`, else put the
  line in the morning report.
  `killed <name>'s <cmd> after <n> min`: the board killed that teammate's run.
  It had run past its cap in `docs/superpowers/run-caps.json`, and its CPU time had not risen, with the same processes, on two overviews in a row and for at least 2 minutes.
  The board sent TERM to the run and its descendants by PID; KILL 10 s later goes only to a PID still in the current ps sample with the same command.
  The pane's root process is never a run.
  The teammate got `[Watch] killed <cmd> …: report to the lead` in its own pane. Read its report and decide the task's next step.
