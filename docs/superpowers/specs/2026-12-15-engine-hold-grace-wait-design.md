# Engine: wait on a hold before switching specs

Status: approved by the user (2026-12-15)
Size: a small change (short design)
Depends on: `2026-12-15-engine-desk-controls-design.md` (answered parks first), queued after it

## Why

The user's words (2026-12-15, Discord): "Generally i dont want it to switch while waiting but there will be times
when i am away from my phone fir prolonged periods. I need it to move on at that point". Today, when a spec parks
on a question to the user, the engine starts the next spec at once. Once answered, the parked spec waits for that
other spec to give up the turn. Most holds are answered within minutes, so each one costs a switch the user
did not want.

## Goal

When a running spec parks on the user, the engine **keeps the turn and waits** up to a grace period, 30 minutes
by default (user, 2026-12-15). An answer within the grace resumes the spec at once, with no switch. When the grace
runs out with no answer, the spec parks and the queue moves on, as today. desk-controls' "answered parks first"
rule then brings it back when the user answers.

## Non-goals

- Who may answer and how: unchanged. Typed Discord text still never answers an approval hold; only its button does.
- Reminders: the existing `still awaiting you (<n> min)` lines and cards are unchanged.
- Usage-limit pauses: unchanged.

## Anti-goals

- An idle engine that never moves on: the grace always ends, and a grace of 0 gives today's behaviour.
- Losing the answer when it arrives just as the grace ends: it applies either way (resume now, or answered park).

## Approaches

- **A. The engine holds the turn for a grace, then parks (picked; the user agreed to it and gave the number).**
  It keeps the decision in the engine, which already owns parks, pauses and ordering.
- B. Park at once, but dispatch no other spec for 30 minutes. The effect is the same, but it adds a second notion of
  "paused" beside desk-controls' pauses. Not picked.
- C. The user pauses the queue by hand when they expect to be away. It is the opposite of the default they asked
  for. Not picked.

## Decided

- Default grace 30 minutes, one engine setting (for example `holdGraceMinutes`), changeable later; 0 turns it off.
  (User: 30.)
- It applies to every park on the user (approval holds and `awaiting you` questions), since the cost to the user
  is the same switch. (Lead's call.)
- The grace runs on wall-clock time. A usage-limit pause during the grace does not stop the clock. (Lead's call.)
- The status line and the desk card say the spec is waiting on the user and show the minutes left before it moves
  on. (Lead's call.)

- **Also in this change (user, 2026-12-16, on desk-controls' review7 finding):** "Time pause replaces the manual
  one". A timed pause (`pause 2h`, `pause until 07:00`) clears an indefinite manual pause, so the engine resumes at
  that time. desk-controls' fix7 shipped the other reading (the timed line says the manual pause still holds,
  `engine/lib/engine/pause.js` `pauseNow`); this change replaces it and updates that line and its test.

## Left to the builder

- Where the timer lives in `engine/lib/engine/core.js` (park path, `startQueued` ordering), and how it survives an
  engine restart (stored deadline).
- The exact status text.
