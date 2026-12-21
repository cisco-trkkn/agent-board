# Quiet Discord pings

Date: 2026-12-16 · Size: small change · Approved: user on Discord, 2026-12-16 17:06Z ("Weekly pace pings once every 15% otherwise go")

## Why

The user, remote on the phone, got 54 unread messages and four @-mention pings in about an hour (screenshot
2026-12-16 12:04 local). None needed them: two weekly-pace alerts (72%, then 74%), a "test run failed" for the engine's
own mid-task test run that the engine fixed itself, and "lead idle 48 min with 11 open tasks" while the lead was
correctly waiting on the engine. Pings that need nothing train the user to ignore the ones that do.

## Goal

A ping (an @-mention) means "you must tap something". Everything else is silent.

- **Pings:** a needs-you prompt or dialog, an engine hold or approval card, a spec that ended failed, and the weekly
  pace alert under the rule below.
- **Silent, in the running spec's thread** (home channel only when no spec runs): every other notify kind
  (`test_failed`, `failing`, `stuck`, `teammate_gone`, `teammate_silent`, `awake_dropped`, `run_overdue`, `stall`,
  `standstill`, `limit_hold`, `watch`, `context`, `usage`, `plan_done`) and every engine per-job line (`job_done`, the
  `review` info lines). No @-mention, no ❌ at the start of the line in the home channel.
- **Weekly pace** (user's rule): it pings once per 15 points of weekly usage. After a ping at usage U, it does not
  ping again, even if the condition clears and comes back, until usage reaches U + 15. The weekly reset (the 7-day
  window rolling over) clears the latch. Today it re-fires each time the margin crosses 15 (72% then 74%).
- **Lead idle:** never fires while the engine has the project's queue (`tmux-ctl engine status --unfinished` true,
  or the overview's equivalent). It fired at 2026-12-16 ~11:44 local with the engine running S1 c: `engine_quiet`
  in `board/notify.py:44` did not hold then; find why and fix the cause, do not only widen the condition.

## Non-goals

- No change to what the bridge posts for holds, approvals, the status card or the spec threads (S4 b owns the
  Needs-you card and its single ping).
- No new settings or per-user toggles; `TC_DISCORD_ALERTS=0` and `TC_NOTIFY=0` keep their meaning.
- macOS banners are out of scope.

## Approaches

1. **Tier table only** (picked): change `NOTIFY_TIERS` in `board/discord_feed.py:728` and where the feed decides
   mention and channel, add the pace latch in `board/notify.py`, fix `engine_quiet`. Small, all in the board.
2. Filter in the bridge at send time: hides the symptom but leaves the feed's tiers lying; rejected.
3. Wait for S4 d's ops removal to rework alerts: too late, the noise is now.

## Where it touches

- `board/notify.py` (pace latch, lead_idle with the engine running), `board/discord_feed.py` (`NOTIFY_TIERS`,
  mention and routing; the `routine` tier is not in `TIERS` yet `lead_idle` arrived with a mention: find out why),
  the engine-event path that posts `job_done` lines in the home channel, and their tests under `board/tests/`.
- S4 b (queued ahead of this) also edits `board/discord_feed.py` and the bridge: this spec runs after it and builds
  on its result.

## Left to the builder

The exact latch storage for the pace rule (the notifier's existing latch state is the natural home), and how the
feed tells a "failed spec" outcome from the other critical kinds (it already does at `discord_feed.py:529`, `558`).

## Acceptance

- Replaying the 2026-12-16 11:15–12:04 sequence through the notifier and feed produces no @-mention and nothing in
  the home channel except while no spec runs.
- Weekly pace: usage 72 → 74 → 80 with the margin flapping pings once; 87 pings again; a new week pings again.
- A failed spec outcome and a needs-you event still ping.
- `python3 -m unittest discover -s board/tests` green.
