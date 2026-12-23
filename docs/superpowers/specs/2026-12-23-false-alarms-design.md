# False alarms from the watchdog and the bot: short design

Status: approved by the user on 2026-12-23 (Discord). Ideas: 2026-12-20 22:34 and 2026-12-16 17:17.
Evidence: `.claude/reports/regroup-recon-4.md`.

## Why

Two signals cry wolf, so the user stops trusting them. While the engine runs a queue, the watchdog nudges the lead, and
then asks the user, about tasks the lead cannot work on yet. And a user's Discord message gets a ⚠️ ("the lead is
down") when nothing is known about the lead: only the engine writes that state, so with no engine running it goes stale
after 180 s.

## Goals

1. During an engine queue, the lead is nudged only about work that is its to do now.
2. ⚠️ on a message means the lead is really down.

Not goals: a marker for deferred tasks; a second process that watches the lead; the nudges outside an engine queue.

## Approaches

**Nudges**
- **While the engine runs a queue, count only a task in progress or an unclaimed turn (recommended).** Needs no
  discipline from the lead. Cost: lead tasks that are only pending get no nudge until the queue ends.
- Leave out only the tasks of engine-run specs. Tasks the lead put off would still nudge.
- The lead marks each task that waits. It works only while the lead remembers to set and clear the mark.

**⚠️**
- **A stale state shows as unknown, ❔ (recommended).** Cost: an engine that died shows ❔ and not ⚠️.
- Write the state from another process as well. One more thing that can stop.
- Leave it until it is seen again. The case without an engine happens on every such day.

## Design

- Rule 1 of the watchdog (`engine/lib/engine/watchdog/rule1.js`): while the engine has a queue that is not finished, a
  lead has work when it has a task `in_progress` or an unclaimed lead-run turn. Without a queue the rule is as today.
  The snapshot gives the count of tasks in progress next to `open_tasks`, whose meaning does not change.
- The bridge (`tools/discord-bridge/lib/liveness.js`): the state file missing, unreadable or older than 180 s gives ❔.
  ⚠️ stays for a fresh file that says `down`. The file's format does not change. Whatever text goes with the mark says
  "can't tell if the lead is up" and not that it is down.

## Dropped

- The `[Engine] lead tasks` line for tasks already done (2026-12-21 02:56): it came from one spec that was running
  while the rule changed. New specs cannot hit it.
- Plan limits from another account (2026-12-16 17:16): the user no longer uses a second account on this Mac
  (2026-12-23, Discord).

## Done when

- With a queue running and the lead idle past both limits: only pending tasks give no nudge and no question; one task
  in progress gives both, and so does an unclaimed turn.
- With no queue, the existing rule 1 tests pass unchanged.
- State file missing, or 181 s old: ❔. Fresh and `down`: ⚠️. Fresh and up: as today.

## Left to the builder

The name of the new snapshot field, and how a running queue is recognised. Runs after S3 b, which edits the watchdog
and the bridge, and after group 3's spec. The engine can run it.
