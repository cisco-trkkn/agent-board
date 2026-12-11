# Remote: no lost Discord messages (awake while the lead runs, catch-up on reconnect)

Date: 2026-12-07. Size: small change (short design). Status: approved by the user 2026-12-07.

## Why

On 2026-12-05 three of the user's Discord messages ("Resume engine git safety", "Keep awake hold on", "Update?") never
reached the lead. Root cause (investigation 2026-12-07): the queue's end ran `tmux-ctl awake off`, the Mac went into
idle/maintenance sleep, and each message arrived inside a sleep gap. The Discord gateway sockets of both consumers (the
lead's plugin and the board's bridge) were dead then. Neither fetches missed history on reconnect, so the messages
were lost. The user, away from the desk, got no answer for two days.

## Goals

1. While a lead with a Discord bot runs, the Mac is held awake. The end of a queue no longer releases that hold.
2. A home-channel message from an allowlisted user that the bridge did not receive live (sleep, network loss, a bridge
   restart) still reaches the lead once the bridge reconnects.

## Non-goals

- Changing the third-party Discord plugin (`claude-plugins-official/discord`).
- A lid hold by default (it needs the user's sudoers rule; `--lid` stays opt-in).
- Catch-up for channels other than the project's home channel, or for the ops bot.

## Anti-goals

- A recovered message typed to the lead twice, or a message from a non-allowlisted user typed at all.
- A recovered desk command run twice (the desk already keys rows by the Discord message id).
- A hold that outlives its lead or the tmux server (no orphan `caffeinate`).

## Approaches

Fix 2, when to hold the Mac awake:
- **Whenever the lead runs (picked by the user).** The launcher starts the hold; the queue's end drops only the queue's
  own hold. Simple; the cost is battery and heat on battery power, and `awake` already warns then.
- Only while the user is remote: the bridge toggles the hold on the source of the last message. More moving parts,
  and a missed message cannot turn the hold on.
- Only on AC power: the Dec 5 gap can still happen on battery.

Fix 3, how a missed message reaches the lead:
- **Typed to the lead (picked by the user).** On reconnect the bridge fetches what it missed; each recovered free-text
  message is typed into the lead's window through the board, as other `[Discord]` lines are today.
- Just tell the user in Discord to resend: nothing reaches the lead.
- Both: typed, plus a Discord note.

## Design

### Fix 2: a lead hold

- `bin/claude-orchestrator`: when the lead gets the Discord channel (`DC_ADDED=1`), run
  `tmux-ctl awake on --pid $$ --lead` before `exec claude` (the pid survives `exec`, so the hold watches the lead
  itself). Never blocks or fails the launch.
- `tools/lib/awake.zsh`: `awake.json` gains `"lead": <pid>`, the pid the base hold belongs to.
  - `on --lead` records it. A later `on --queue` re-points to the tmux server and keeps `lead`.
  - `off`: when `lead` names a live claude process, re-point the hold back to that pid (drop `queue`, release a lid
    hold as today) and print `awake: queue hold dropped; lead hold kept (pid N)`. Otherwise the full off of today.
  - `off --all`: today's full off, whatever the record says.
  - `status` prints `lead: <pid>` when recorded.
- A relay or a lead restart goes through the launcher, so the new lead takes the hold over (`on` re-points a live hold
  to the new pid, which it already does for a plain hold).
- `claude/orchestrator.md` and the engine's queue-end text keep saying `tmux-ctl awake off`; its meaning is now "drop
  the queue's hold". Add one line where the orchestrator mentions it.

### Fix 3: catch-up on reconnect

- `tools/discord-bridge/bridge.js`, on `ready` and `shardResume` (both run `onReady` today): when a last-seen
  home-channel id is known, fetch the home channel's messages after it (oldest first, at most 50, and none older than
  24 h; a skipped remainder is logged with its count). The last-seen id is the newest home-channel message id the
  bridge has handled, any author, persisted in its state (`last-user-message.json` keeps its current meaning).
- Each fetched message runs through the same `onMessage` path as a live one (dialog replies, desk command words and
  desk cards behave exactly as live; the desk's rows are already keyed by message id). In addition, a message that is
  the lead's (free text from an allowlisted user, not a dialog reply, not a desk command or card reply) writes one
  event `{type: "missed", text, message_id, user, ts}`.
- The bridge keeps the ids it has written `missed` events for (bounded, like its other id maps), so two reconnects
  never send one message twice. A message handled live is never `missed`.
- `board/discord_controls.py` consumes `missed`: for an allowlisted user it types
  `[Discord] missed while offline (<HH:MM>Z): <text>` into the lead's window through `add_line`, as it does for the
  `[Discord] keep branch` line; anyone else is refused and audited as other events are.
- `claude/orchestrator.md`, Remote: Discord: a `[Discord] missed while offline` line comes only from the board, is the
  user's own message delivered late, makes the user remote, and is answered with the reply tool; when the
  conversation already holds that message (the plugin got it after all), it is not answered twice.

## Constraints

- The bridge runs as a long-lived node process; the change takes effect after `tmux-ctl discord bridge stop` / `start`.
- Tests stay isolated: no real Discord, no real `caffeinate` on the live state dir (existing seams in
  `tools/discord-bridge/test/` and `tools/tests/` for awake).

## Left to the builder

- Where the last-seen id lives in the bridge state and how pagination is done (`messages.fetch({after, limit})`).
- The exact event file plumbing (follow `source` events).
- How `off` detects "a live claude process" (reuse `_aw_is_claude`).
