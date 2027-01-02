# discord-bridge

Node program that connects one project's Discord bot to the Agent Board. It runs as
`node tools/discord-bridge/bridge.js <dir>`, where `<dir>` is `<base>/discord/<project>`
(started by `tmux-ctl discord bridge start`). A `<dir>` whose name starts with `_` is shared state, not a project: the
bridge exits 2 with `not a project folder`.

What it does:

- Sends `<dir>/outbox/<ts>-<id>.json` files in name order and deletes each only after Discord accepted it.
  4xx errors move the file to `outbox/failed/` with a `<name>.err`; 5xx and network errors retry with
  backoff (1 s doubling to 60 s) without sending later files first.
- Keeps one pinned board in the project's home channel (`needs_you` op): sent and pinned once, then edited in place,
  with no mention. When the user types `status` the op carries `repost: true`: the bridge sends a fresh board at the
  bottom of the channel and pins it, unpins and deletes the old one and deletes Discord's "pinned a message" notice; a
  text too long for the board comes attached as `board.md`. If the pin fails, the old board stays (edited in place) and
  one line says so. A status card from before the board is deleted (after the first board draw, or once the client is
  ready when there is no board). The bot needs
  **Manage Messages** and **Pin Messages**.
- Keeps one public thread per key (`thread`, `archive`), and posts (`post`, with optional mention, deep link and files).
- `post` `files` (absolute paths): at most 10 per post and 25 MB each. A missing file is dropped and the text gains
  `<name> not found`; a bigger one gains `<name> too large (<size>)`; beyond 10, `<k> more files not sent (10 max)`
  (the post still goes). `delete_files: true` unlinks, after a successful send only, each listed file that resolves
  inside `<dir>/tmp/`; any other path is kept and logged. A failed send keeps the files.
- Writes `<dir>/bridge-state.json` atomically (`needs_you_msg`, `card_message_id`, `threads`, `guild_id`, `connected`, `ts`).
- Ops added for the controls: `prompt` `{key, window, tool, lines, mention_user}` posts
  `<@user> 🔐 <window> wants to run <tool>` with the lines in a code block and `Allow once` / `Deny` buttons
  (`ab:perm:<key>:allow|deny`; over 1500 characters the text is cut and only `Deny` stays) and keeps
  `bridge-state.json` `prompts[key] = message id` (newest 200). `edit` `{key, text}` rewrites that post and
  removes its buttons; an unknown key or a deleted message is dropped with a log line, not failed.
- `dialog` `{key, text, rows, mention_user}` posts `text` (with `<@user> ` in front when `mention_user`) with up to 5 rows
  of up to 5 buttons `{label, style, custom_id}` to the home channel and keeps
  `bridge-state.json` `dialogs[key] = message id` (newest 200). `edit` also finds a `dialogs` key; with `rows` it sets
  those buttons, without it removes them.
- Dialog ids, key `p<digits>-<16 hex>`: `ab:dlg:<key>:<n>` (an option), `…:<n>:confirm|cancel`, `…:t<n>` (toggle),
  `…:submit`, `…:reply`. A click on an option whose style is 4 (a permanent choice) gets an ephemeral
  `this allows <label> from now on` with `Confirm` / `Cancel` and writes no event; `Confirm` becomes `Sent.` and writes
  the click event, `Cancel` becomes `Cancelled.`. A toggle flips that button between styles 2 and 3 in place and
  writes nothing; `submit` writes a click event with `picks` (numbers of the style-3 toggles, ascending). `reply` answers
  `Reply to that message with your answer.` and arms the message (`reply_armed[message id] = key`); the next message
  from an allowlisted user that replies to it writes `{type:"reply", key, text, user, message_id, ts}` (text trimmed,
  at most 1000 characters, `message_id` = the dialog message) and disarms it. `ab:dlg:` and `ab:gate:` clicks are
  events; this needs the `MessageContent` intent: every bot whose bridge runs must have **Message Content Intent**
  switched on in the Developer Portal, and a bot without it exits at login.
- Turns component clicks whose `customId` starts with `ab:` into `<dir>/events/<ts>-<id>.json`. The user must be in
  `<dir>/access.json` `allowFrom` (re-read on every click; missing file = nobody); otherwise the reply is an
  ephemeral `Not authorized.` and nothing is written. Allowed clicks are deferred first, then written:
  `{type:"perm", key, choice, user, message_id, ts}` for `ab:perm:`, else
  `{type:"click", custom_id, user, message_id, channel_id, ts}`. Other components are ignored.
- Reactions (`messageReactionAdd`, partials enabled) from an allowlisted non-bot user on a bot message in the home
  channel or one of its threads, with `✅ ❌ 🛑 ▶️ ⏭️`, write `{type:"react", emoji, message_id, excerpt, user, ts}`
  (excerpt = first 80 characters) and the bot adds 👀 once. With the engine desk, `🛑 ▶️ ⏭️` write no event: each is one
  engine inbox row (`pause`, `resume`, `skip`, marked `reaction`), answered by a Confirm card. Messages are ignored except replies to an armed dialog, the
  scout's `source:` messages and, with the engine desk, home-channel messages (below).
- The engine desk (on unless `TC_DESK=0` in the bridge's environment, and only for a project whose
  `bridge.json` names a home channel, which is also the engine's rule): a home-channel message from an
  allowlisted user becomes one engine inbox row (`tmux-ctl engine inbox-add --source user`, keyed by the message id) and
  an `ab:desk:` button tap one `--source button` row (keyed by the interaction id). Only default messages and replies
  count (a system message such as "thread created" writes nothing), and a tap from any other channel is answered
  `Not authorized.` and writes nothing. A row that cannot be written is not kept for later: the home channel gets
  `couldn't take that; try again` (message and tap alike).
- Free text in the home channel is the resident lead's, which reads it through its own Discord plugin. The command words
  are `status`, `queue`, `pause`, `resume`, `events <spec>`, `why <spec>`, `skip <spec>`, `reorder <spec> <position>`,
  `answer <spec> <option>`, `enqueue <spec path>` and `idea <text>`. The bridge decides with the engine's
  `engine/lib/desk/match.js`, so a command word in any other shape (`status of the build?`) is free text, and a command
  naming an unknown spec still counts as one. For the ⚠️ and ❔ reactions and the start prompt the bridge treats a command word,
  and any reply to a desk card (a desk's answer included, whatever the reply says), as the desk's. Everything else is
  free text: it is written as an inbox row like any message, but it asks nothing about a stopped engine, it gets the ⚠️
  lead-down reaction when no lead holds the bot, and ❔ when `lead-state.json` is missing, unreadable or over 180 s old:
  then the bridge can't tell if the lead is up. A message treated as the desk's never gets either reaction (one whose row
  could not be written is not taken, so it can); a lead that holds the bot shows its state on either kind.
- With no engine running the row is written all the same, and for a command word, a reply to a desk card, a button tap or
  a queue reaction the home channel gets `engine not running; start it?` with `Start` and `Not now` buttons (once a minute
  at most). The bridge runs `tmux-ctl engine start --session <project>`, from the session's checkout, only when
  an allowlisted user taps `Start`; a failure is written on the prompt, or posted in the home channel when Discord refused
  the answer to the tap. A prompt is answered once, and only the latest one
  is live, for 24 h (`bridge-state.json` `desk_start`, so a bridge restart keeps it); an allowlisted user's tap on any
  other prompt gets `this prompt has expired`. The engine's `card` lines in `<base>/feed/<project>.jsonl` are posted oldest first, each once
  (`bridge-state.json` `card_offset`, `desk_msgs` maps a posted message to its card for replies). While the home channel
  cannot be resolved (the client is not ready yet, or `bridge.json` names no channel) the cards wait, and the log says
  `desk cards wait: no home channel yet` once. A card that Discord refuses for good is logged and skipped. No card pings
  anyone; a burst of new questions is pinged by the engine's outbox post. A question-table tap (`ab:desk:q…`) is an inbox
  row like a card tap, but never posts the Start prompt. The bridge
  does no pairing: it answers no unknown user and no direct message (add a user with `tmux-ctl discord allow <id>`).
  Switching the desk off means `TC_DESK=0` for the bridge, then a restart of the bridge and of the engine. The bridge's
  window takes the tmux server's environment (`tmux set-environment -g TC_DESK 0` on its server, then
  `tmux-ctl discord bridge stop` and `start`). `tmux-ctl engine start` gives the engine its caller's `TC_DESK` when the
  caller has it, else the engine keeps the tmux server's; a shell that still has `TC_DESK=1` therefore overrides the
  server's 0. (The bridge, which starts an engine only with the desk on, passes `TC_DESK=1`.) A lead takes the Discord
  plugin with the desk on or off.
- Token comes only from `<dir>/.env` (`DISCORD_BOT_TOKEN=`). The log (`<dir>/bridge.log`) never holds it
  nor more than 80 characters of a message body. `<dir>/bridge.pid` exists while it runs; SIGTERM exits.

`<dir>/bridge.json` holds `{"channel": "<id>", "user": "<id>"}`. The spool contract (op shapes, paths)
is in `docs/superpowers/specs/2026-11-11-discord-bridge-visibility-design.md`.

## Tests

    npm ci --omit=dev   # installs discord.js
    npm test            # node --test, injected fake client, no network, no token

Tests inject `test/fake-client.js` through `createBridge({client})`.
