# One slash-command list

Status: design approved by the user 2026-12-31 ("yes, approved, write the spec and queue it for the engine").
Needs the S4 d3 follow-ups (PR #62) on `main` first. File references are to `bb2c5d3b`.

## Why

Each project's bridge registers the whole command set for its own bot, and Discord lists every bot's commands in every
channel of the server. The user sees each command once per bot, and the one they pick may belong to another project: on
2026-12-31 the user's `/status` in `#rain` was answered by the `agent-board` bot, about `agent-board`.

Discord offers no way for a bot to hide its commands in a channel. Per-channel permissions are set by a person and hide
nothing from an administrator (sources: `.claude/reports/2026-12-31-followups-diagnosis.diag-engine.md`, item 2).

## Goals

1. Each command is listed once.
2. A command acts on the project of the channel it is typed in.
3. Every command that works today still works, with the same answers, audit rows and queue effects.
4. `/ideas` and `/lead restart` never end in silence or in a wrong reason (the leftovers below).

## Non-goals

- New commands, or a `project` option on a command.
- Changes to buttons and cards posted by the project bots, or to typed messages. They stay with each project's own bot.
- Slash commands that work while the `agent-board` bridge is down. The user accepted this cost.

## Anti-goals

- A command that acts on a project other than the channel's.
- A user who is on the host's allowlist but not on the project's getting anything done in that project.
- An interaction token written to disk or handed to another process.
- A sign-in URL or code from `/gauth` posted where others can read it.

## Approaches

| | Approach | Trade-off |
| --- | --- | --- |
| **1 (picked)** | Only the `agent-board` bot registers; its bridge acts for the channel's project; answers return through its outbox | One list. No slash commands while that bridge is down |
| 2 | Keep every list; each bridge refuses a command typed outside its own channel | Small. The duplicates stay |
| 3 | Channel permissions per bot in Discord | No code. Hides nothing from an administrator |
| 4 | The host passes the interaction token to the project's own bridge, which answers | Same list as 1, but shares reply tokens between processes for no visible gain |

## Design

"Host" is the `agent-board` project (`commands.SOURCE_PROJECT`, `tc_env.HOST_PROJECT`).

### 1. Registration

On connect, the host bridge registers the full set, as now. Every other bridge sets an empty list for its bot in the
guild, which removes the commands it registered before. A failure is logged and tried again at the next connection, as now.

### 2. Which project

The host bridge finds the project from the interaction's channel: the project folder under `discord/` whose
`bridge.json` `channel` is that channel, or is the parent of that thread. Folders starting with `_` are not projects. The
files are read on each interaction, so a project added by `/new-project` works without a restart.

- No project has the channel (`#scout`, a direct message): a private reply, "Use this in a project's channel."
- Two projects claim the same channel: refused and logged. Never a guess.
- `/new-project`, `/source` and `/sources` keep their current rules and do not use this lookup.

### 3. Acting for the project

For a resolved project, the command code runs with that project's folder in place of the host's: its `access.json`, its
`lead-state.json` and its `events/`. An event is one file, renamed into place, so a second writer in that folder is safe.
The board takes the events as it does today and audits them in the project's own `audit.jsonl`.

- The user must be on the **project's** allowlist. Otherwise "Not authorized." and a `rejected` event in the project's folder.
- Forms and buttons made by a slash command carry the project in their id. A submit or a click whose id names a project
  other than the channel's is refused.
- A `/lead` Confirm or Cancel works once, also when the code builds a context per interaction (`consumedByCtx` is keyed
  by the context object today).
- The other bridges keep handling buttons and forms of messages their own bot posted.

### 4. Answers

Only the process that received an interaction can answer it, so the board writes every `ireply` of
`board/discord_commands.py` (the sign-in sweep included) to the **host's** outbox. The audit row stays with the project.

After 14 minutes an interaction can no longer be answered, and the bridge posts the text as a message instead. That
message goes to the channel the command was typed in, not to `#agent-board`. Private answers are still dropped.

### 5. The leftovers

- **`/ideas`:** when the request fails after the "asked the lead" answer, for any reason, the user is told in the project's
  channel that it was not sent and what to do. The request is closed and audited. With no lead running, the message says
  that and how to start one. It does not quote the `[Discord] /ideas … tmux-ctl …` line.
- **`/lead restart`, session open, no lead pane:** the preview offers to start a new lead in that session, with Confirm and
  Cancel. The board already does this (`_lead_event`, `engine pane start --role lead`). With a lead pane but no session id it
  is refused, as now.
- **Session closed:** `views.json` marks every project that has a channel and no open session as closed, not only the host.
  `/status`, `/approvals` and `/lead restart` then say so in every project's channel, with the texts the host has today.

### 6. Documents

`docs/INSTALL.md` ("Slash commands") and `docs/ARCHITECTURE.md` say who registers, how the project is found, and that slash
commands stop while the `agent-board` bridge is down. The header of `tools/discord-bridge/lib/commands.js` is corrected.

## Constraints

- No protected path changes (`docs/superpowers/improve/protected.txt`).
- Tests make no real Discord call and touch no live state: scratch `TC_STATE` and `HOME`, the fake client.
- Python runs on 3.9. No other project's name in new code, tests or commits: the repo is public.
- Typed Discord text never approves a hold.

## Tests

- A non-host bridge registers an empty list; the host registers the full set.
- A command in project P's channel, and in a thread under it, writes its event to P's folder and nothing to the host's.
- The full route: that event goes through the real board code, and the `ireply` lands in the host's outbox and answers the
  kept interaction. P's outbox gets none.
- A user on the host's allowlist but not on P's is refused. A channel without a project, and one claimed twice, are refused.
- A form or button whose project differs from the channel's is refused. A second Confirm does nothing.
- A `/gauth` answer after 14 minutes is dropped; a public one goes to the channel the command came from.
- `/ideas` with a failing and with a missing lead: one message, no quoted line, request closed, one audit row.
- `/lead restart` with the session open and no pane offers a start; with the session closed it says closed, for a project
  other than the host.

## Going live

Restart all bridges and the board together: an old project bridge keeps its commands listed until it restarts, and an old
board answers into the project's outbox. Then, in Discord: each command is listed once, and `/status` in another project's
channel is about that project. This live check is the user's or the lead's, after the merge. It does not hold the PR.

## Left to the builder

The shape of the per-project context in the bridge, the exact wording of new messages (they say what happened and what
to do next), and how the work is split into tasks.
