# S4 d3: remove the ops bot, keep `/new-project`

Status: approved by the user 2026-12-31 (builder-checked). Builds on S3 b (branch `s3-b-design`); start only after it is on `main`.
File and line references are to `424327e1`.
Parent: `2026-12-01-agent-board-refactor-program-design.md`, Decisions 12, 13 and 14. Sibling: `2026-12-20-s4-d2-pinned-board-design.md`.

## Why

The user wants one place to look per project: its own Discord channel. `#approvals` and `#command-center` are a second
place, run by a separate ops bot. The ops audit log shows two user actions in December 2026; Pause all and Resume all were
last used in November; `#approvals` still tracks 104 entries as open.

`/new-project` lives in `#command-center` and must survive. The user (2026-12-31): "I never want to create bots by hand",
and "If I am remote not being at the mac cant stop me. claude or my phone must be viable solutions".

## Goals

1. `#approvals`, `#command-center`, the ops bot and its bridge mode are gone. Everything a project says is in its own channel.
2. `/new-project` works in `#agent-board`, run by the `agent-board` bot.
3. A new project can be finished from the phone alone, with the Mac on and nobody at it.
4. In the normal case the user does nothing but fill in the form: no captcha, no token, no terminal.
5. Every command the project bots have today still works.

## Non-goals

- Engine chore commands (a later S4 d part).
- Scout posts per project (Decision 14); scout keeps its channel.
- A Discord home for a project that has no bot. It shows on the web board only.
- Solving a captcha or handling a bot token by Claude. Both stay with the user.

## Anti-goals

- A project bot command that silently stops working because its data lived in the ops folder.
- A new project stuck because the user is away from the Mac.
- A bot token in a log, an event, a card, the audit log or the setup state.
- An alert that is posted nowhere: the ops side goes only after every project with a bot posts its own.

## What goes, what stays

| Today | After |
| --- | --- |
| `#approvals`, `#command-center`, the ops app, `bridge.js --ops`, `tmux-ctl discord … --ops`, `ops-channels` | removed |
| Ops card, Pause all, Resume all, Inbox, all-projects `/queue` | removed; the web board shows every project |
| Daily digest (`board/discord_digest.py`, `TC_DISCORD_DIGEST_AT`) | removed; the pinned board has "since you last wrote" |
| Copies of decisions and critical events in the ops channels | removed; the project's own channel already has them |
| Dialogs of sessions without a channel (`discord_dialogs.target_dir`) | not posted |
| Merge button in `#approvals`, with "Show files" and "Show a diff" | removed; the question table asks in the project's channel, with the text evidence. The diff is read on the PR or at the Mac. With `TC_DESK=0` the merge is answered at the terminal |
| `/approvals`: every project's entries | the own project's open questions, see section 1 |
| Usage reports (`metrics.py` `_destinations`) | one report over all projects, in `#agent-board` |
| `/new-project` | in `#agent-board`, see below |
| `/status`, `/queue`, `/pause`, `/resume`, `/idea`, `/new-spec`, `/ideas`, `/tasks`, `/lead`, `/gauth` on project bots | unchanged for the bot's own project |
| The same commands naming another project | removed: a project bot acts on its own project only |

## Approaches

| | Approach | Trade-off |
| --- | --- | --- |
| **1 (picked by the user, 2026-12-31)** | The `agent-board` bot runs `/new-project` with today's card; Claude does the portal work | That bot needs one or two more permissions |
| 2 | The lead does everything from one request, no card | About 700 fewer lines, but no progress, no Retry, and nothing works while the lead is down |
| 3 | A small ops bot only for `/new-project` | Least change; keeps the sixth bot and the bridge's ops mode |

Discord has no way to create a bot without its web portal, a captcha and a token shown once. For the bot step:

- **Spare bots made in advance (recommended).** The captcha and the token are out of the way before a bot is needed.
- Create the bot when it is needed, in Chrome on the Mac. The captcha then appears on the Mac, so the user must be there.
- Create it when it is needed, on the phone. Works anywhere, but it is by hand every time. Kept as the fallback.

## Design

### 1. The shared parts leave the ops folder

The project bots depend on the ops side today: the bridge reads `_ops/views.json` for `/status`, `/tasks`, `/queue`,
`/lead` and `/approvals` (`bridge.js:1411`), and `discord_controls` sends slash and form events to
`discord_ops.handle_event`.

- `views.json`, `ideas/` and the pending Google sign-ins move to `discord/_shared/`, and the list of known projects with
  them. The views are written on every tick, whether or not an ops bot exists. `evidence/` moves too, without the diffs: only
  what the merge check and the question need.
- Work that runs today only while an ops bot is configured keeps running without one: the Google sign-in timeout sweep, the
  `/new-project` tick (joined poll, stale steps, token file cleanup) and the expiry of `/ideas` requests.
- The handlers that serve project bots (lead, Google sign-in, idea, new spec, pause, resume, read) move from
  `discord_ops.py` to a module of their own. The rest of `discord_ops.py` is deleted.
- The audit log of each action is the project's own `audit.jsonl`.
- `/approvals` lists the project's open rows of the question table, plus its waiting user gates and dialogs, which are not
  rows. With `TC_DESK=0` there are no rows: the answer says that the desk is off and that open decisions are in the
  channel's messages. It never says "No open decisions" then.
- With cross-project commands gone, nothing reads the ops allowlist.

### 2. `/new-project`

- Registered only on the `agent-board` bot, accepted only in its home channel, from its allowlist. Same form, same card,
  same seven steps, same Retry.
- What the ops side gave it moves to the `agent-board` bot: the server id and the channel it is accepted in come from that
  bot's own files, the pasted-token files live in `discord/_shared/np-token/` (mode 600, one use), and the bridge accepts
  the token file and the two channel operations for that bot only.
- The board handles a bot's events only for projects with a tmux session. `/new-project` must work when the `agent-board`
  session is closed, so that bot's bridge and events are served without one.
- The channel is created private: the user, and the new project's bot. (Today's code creates it public.) If a channel of that
  name exists already, the step fails with "channel exists" and Retry uses it after the user confirms with a button.
- The `agent-board` bot needs Manage Channels. Manage Roles is added only if a real call shows that creating a channel with
  its permissions included is refused without it.

The bot step takes the first of these that works:

1. **A spare.** Take the oldest spare, rename its bot user to the project's name through Discord's API, and move its token to
   the project's folder. The check and joined steps then pass at once, because a spare is already checked and invited. If
   Discord refuses the rename, the bot's nickname in the server is set instead and the card says so; the setup goes on.
2. **The phone.** With no spare left, the card says so and shows a link to the Developer Portal and the four steps, as today
   (Message Content Intent is one of them): the phone's browser shows the captcha, and **Paste token** opens the private
   form. The card asks for nothing that needs the Mac.

### 3. The spares

- Three spares, named `spare-1` to `spare-3`, each private, with Message Content Intent on, invited with the eight
  home-channel permissions plus Manage Messages. A spare has no channel, no bridge and no lead, so it stays offline.
- They live in `discord/_spare/<name>/` (mode 700), the token in `.env` (mode 600) and the application id beside it.
- `tmux-ctl discord spare add` asks for a token without showing it, checks it against Discord (valid, intent on, in the
  server) and files it. `spare list` shows names and states, never a token.
- **Topping up.** When fewer than two spares are left, the pinned board of `#agent-board` has one line saying so. It does not
  ping. At the Mac the user tells the lead to top up; the lead does the portal work in Chrome and stops for the user at each
  captcha and token. The steps go in a skill, `agent-board:new-bot`, written from the run of 2026-12-31, which is recorded in
  `docs/superpowers/notes/2026-12-31-new-bot-steps.md`.
- **The first three** are made at the Mac with the user, in one sitting, before the live acceptance. The plan has this as a
  user gate, and it is also the first real use of the skill.
- With `TC_DESK=0` there is no pinned board, so the reminder is shown only by `spare list` and on the setup card.

### 4. Taking the old side down

In this order, so that nothing goes dark:

1. Every running project with a bot posts its own alerts. On 2026-12-31 the three projects that had none got a bot and a
   channel; checked again before step 3.
2. Merge, then restart the board and the bridges.
3. Stop the ops bridge. A one-off step moves `evidence/` and `ideas/` and leaves the rest of `_ops/` in an archive folder;
   the ops token is not archived.
4. After one day of use, with the user's yes at that moment: delete the two channels and the ops application.

## Failure cases

- Rename refused or rate-limited: nickname, and the card says the bot's own name is still `spare-N`.
- A spare's token no longer works: the spare is marked bad, the next one is taken, and the card names it.
- Two setups at once: a spare is claimed under a lock, so no two projects get the same one.
- Setup fails after a spare was claimed: the spare stays with that project, and Retry goes on with it.
- Board or bridge restart in the middle: the state file resumes the setup, as today.

## Acceptance

1. A search of `board/`, `bin/`, `tools/`, `engine/`, `claude/` and the docs finds no ops mode, `#approvals` or
   `#command-center`, apart from history and the archive step.
2. Every command in the table's "unchanged" row gives the same answer from a project bot before and after, with no `_ops`
   folder on disk. `/approvals` lists a waiting question, a waiting user gate and a waiting dialog of its own project only.
3. **Live, from the phone, nobody at the Mac:** `/new-project` with a spare available ends with the new lead's hello in a
   private channel. The user did only the form.
4. **Live, from the phone, no spare left:** the same result, with the captcha and token done on the phone.
5. No token in any log, event, card, audit log or state file after both runs.
6. The web board and the other projects' channels keep working while the ops bridge is stopped.

The test projects, bots and channels of 3 and 4 are deleted afterwards, with the user's yes.

## Calls made by the lead

- Three spares, a reminder below two, on the pinned board and never as a ping.
- Project bots lose the commands that name another project. The audit logs of two projects show one such use:
  `/gauth` for one other project, five times, from `#agent-board`. That project has its own bot since 2026-12-31.
- No "Show files" and "Show a diff" on merge questions. The ops audit log shows no use of them.
- No button that asks Claude to finish a bot in Chrome. It would need a new protocol between board and lead, and the spares
  already are the way in which Claude does the work.
- Dialogs of a session without a bot are no longer posted anywhere.
- New channels are private, like the three made on 2026-12-31.
- `_shared` and `_spare` as folder names; the module split; the archive folder.

## Left to the builder

- Module and file names, card wording, the state fields for a claimed spare, the task split and the tests.
- One real call each, before building on them: renaming a bot user with its own token, and creating a private channel with
  only Manage Channels.
