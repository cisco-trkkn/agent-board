# Stall watch: catch an agent that looks busy but makes no progress

Status: approved by the user (Discord "1", 2026-11-26T18:48Z)
Queue: after engine-queue-fixes, before engine-desk (user's choice "2", Discord 18:45Z)
Extends: `docs/superpowers/specs/2026-11-23-night-watch-design.md`, `docs/superpowers/specs/2026-11-24-run-watch-design.md`

## Why

On 2026-11-25/26 a reviewer teammate (`✦ rev-t9`) showed Claude's spinner ("Nesting… (16h 21m · ↓ 21.0k tokens · thinking)") for 16 hours. Its token count did not move, it wrote no file, and it ran no tool. Nothing flagged it, and the queue stood still until the user asked "Update". Three gaps let it through:

1. The night watch's teammate checks (`board/notify.py` `_watch_conditions`) only look at teammates that own an in-progress task, and only at `ready` (idle) time. A reviewer owns no task (shared-context gotcha: short-lived teammates get no owner), and a hung pane is `busy`, not `ready`.
2. The existing `stuck` alert (`board/overview.py` `agent_alerts`) reads the agent's mods record (`turnStartedAt`, `lastToolAt`). A hung model request fires no hooks, so that record goes stale and the alert never fires. It is also card-only: the watch never nudges the lead for it.
3. `lead_idle` needs the lead `ready`. The lead was waiting for a teammate's message, which an agent-status record can't tell apart from waiting for the user, and nothing fired because a teammate looked busy.

The lead's own rule ("check runs past 15 min") is memory, not code, and it failed twice (2026-11-24, 2026-11-26). This spec moves the check into the board, so it runs whether or not the lead remembers.

## Decisions

- D1. **Progress signal: the spinner's token count.** For every Claude pane in a project's session (each `✦ <name>` window and the lead's `claude` window), each overview samples the live spinner row with the existing parser (`board/paneclass.py`, the 2.1.316+ form `<glyph> <Word>… (<elapsed> · ↓ <n> tokens)`). The sample is `(live: bool, tokens: str)`. A pane is *flat* when the spinner is live and `tokens` has not changed. While a tool runs, the token count stops too. So a pane with a live child process of its Claude (a Bash tool call: a `zsh -c source …/shell-snapshots/…` child, per the shared Map) is not flat: the run watch owns runs. The board keeps per pane `flat_since` (the first overview of the flat stretch) in memory and in `watch.json` (so a board restart does not reset it).
- D2. **Teammate stall, step 1 (15 min flat):** the watch types `[Watch] teammate <name> busy <n> min with no progress (↓ <tokens> tokens unchanged): check it.` into the lead's window (the existing nudge sink, ready-gated as today) and posts the same text as a Discord alert (tier `critical`). It does this once per flat stretch. It applies to every `✦` pane, task owner or not.
- D3. **Teammate stall, step 2 (30 min flat):** the watch sends one `Escape` to that pane, which interrupts the turn the way a person's Esc does. When the pane is at its prompt (`ready`) after that, it types `[Watch] you were interrupted after 30 min with no output: re-read your brief and report to the lead.` It then nudges the lead `[Watch] interrupted <name> after 30 min with no progress: read its report or replace it.` and posts the same to Discord. It does this once per flat stretch. If the pane is still flat 10 minutes after the Esc, the watch posts `<name> did not respond to Esc` and does nothing more: replacing a teammate stays the lead's job.
- D4. **Lead stall.** The same detection runs on the lead's pane. At 15 min flat: a Discord alert only, since a nudge to a hung lead is never read. At 30 min: one `Escape`, then once it is `ready`, it types `[Watch] you were interrupted after 30 min with no output: continue the queue.` and posts to Discord.
- D5. **Queue standstill (60 min).** In queue mode, the watch keeps `moved_at` per project, the last time any of these changed: the lead's task list (a status, owner or new task), any Claude pane's token count, the head commit of any queued branch, or a `runs-<project>.jsonl` record. If `now - moved_at >= 60 min`, it posts to Discord `<project>: nothing has moved for <n> min (<k> open tasks; lead <status>)` and repeats every 60 min while the standstill lasts. This is the backstop for anything D1-D4 miss.
- D6. **Thresholds** live in `docs/superpowers/run-caps.json`, beside the run caps: `"stall": {"warn_s": 900, "interrupt_s": 1800, "esc_grace_s": 600, "standstill_s": 3600}`. The defaults above apply when the key is absent.
- D7. **Outside queue mode** only D2's Discord alert fires (no Esc, no lead nudge). Interrupting an agent while the user is at the terminal stays the user's call.
- D8. **No LLM, deterministic,** in `board/watch.py` like the rest of the watch. Clock, tmux sender and sinks are injected. `observe` never raises.

- D9. **Hold the watch's nudges while a usage limit blocks the lead.** On 2026-11-26/28 the account hit its weekly limit; the watch typed `[Watch] you have been idle 15 min with 5 open tasks` into the lead's window about 200 times over two days, and nothing could act on them. While the lead's pane shows a usage-limit line (`You've hit your … limit · resets <when>`), the watch sends no nudge to the lead or any teammate and no Esc (D3/D4). It posts once to Discord `<project>: usage limit until <when>; the watch holds its nudges` and, once the line is gone, resumes; a flat stretch or idle time that overlaps the limit restarts from the moment it ends.

## Acceptance

- `board/tests/test_watch_stall.py` (fake clock, fake overviews, fake tmux):
  - a `✦ rev` pane, no task owner, live spinner, tokens `21.0k` on every overview: at 15 min one nudge with the D2 text and one Discord alert; none at 14 min; no second one at 20 min. Mutation: key the check on task owners → no nudge, test fails.
  - same pane at 30 min: exactly one `send-keys Escape` to that pane id. After the pane reports `ready`, one typed line with the D3 text, and one lead nudge. At 40 min still flat: one `did not respond to Esc` alert, no second Esc.
  - tokens change at 20 min: the stretch resets, so no Esc at 30 min and a fresh 15 min count starts.
  - a pane with a live Bash child (fake process table) and unchanged tokens for 40 min: no alert (the run watch's case).
  - the lead pane flat for 30 min: Discord only at 15 min, Esc plus the D4 line at 30 min, no lead nudge.
  - a board restart (new Watch on the same state dir) at 20 min flat: the Esc still comes at 30 min, not 50.
  - outside queue mode: only the D2 Discord alert at 15 min, no Esc at 30 min.
  - standstill: no task, token, commit or run change for 60 min → one Discord post with the D5 text, a second at 120 min; any change at 70 min → no post at 120 min.
  - thresholds read from a run-caps file with a `stall` key; a missing key falls back to the defaults.
- `board/tests/test_paneclass.py`: the token parser returns `21.0k` for the 16 h row quoted above, and `None` when the spinner is transcript (not live).
- a lead pane showing `You've hit your weekly limit · resets Nov 28 at 1pm` with the lead idle 15 min and a teammate flat 30 min: no nudge, no Esc, one Discord post naming the reset time; after the line is gone, the 15/30 min counts start from that moment. Mutation: drop the limit check → nudges are sent, test fails.
- The full board suite and `zsh tools/tests/all.zsh` pass.

## Out of scope

- Finding why a model request hangs. Throttling near a weekly usage cap is one guess; this spec only detects and interrupts.
- Respawning a teammate automatically. The lead still decides that, following "Replacing a stalled teammate".
