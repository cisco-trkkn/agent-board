# What Discord allows for renames and private channels

Measured on 2026-12-31 against Discord REST API v10, one real call each, for S4 d3 (Tasks 14 and 16). "The eight" is
`newproject.PERMS`. The creating bot had Manage Channels on its own role, no Manage Roles, no Administrator, and
`@everyone` had neither of the first two.

## Rename

`PATCH /users/@me` with the bot's own token, body `{"username": …}`:

- a 33-character name: HTTP 400, code 50035, field error `BASE_TYPE_BAD_LENGTH`
- a probe name: HTTP 200, and `GET /users/@me` showed it
- the old name: HTTP 200, and `GET /users/@me` showed it

No call was rate limited. The limit Discord sets on renames was not measured.

## Private channel

`POST /guilds/{id}/channels` with the permission overwrites in the same call: View Channel denied to `@everyone`, View
Channel allowed to the user, and the eight allowed to another bot.

- HTTP 201 on the first try, with all eight for the other bot. All overwrites were stored as sent.
- The other bot had the channel in its channel list, and `GET /channels/{id}` answered it with HTTP 200.
- Discord adds no overwrite for the bot that creates the channel. That bot lost sight of it at once: not in its channel
  list, `GET /channels/{id}` HTTP 403, code 50001 (Missing Access).

## Existing channel

The same channel, from the `agent-board` bot, which has no overwrite in it:

- the channel list does not show it, so a search by name finds nothing although the channel exists
- `PUT /channels/{id}/permissions/{bot}`: HTTP 403, code 50001 (Missing Access)
- `DELETE /channels/{id}`: HTTP 403, code 50001; the user deleted the channel by hand

The refusal is about sight of the channel. The same `PUT` on a channel the bot can see, without Manage Roles, was not
measured; Discord documents that it needs Manage Roles.

## Decision

- Task 14 creates the channel in one `POST` with the overwrites in it, and sends the eight for the new bot. It needs
  Manage Channels and no Manage Roles.
- The same call also allows View Channel to the `agent-board` bot itself. Without it the creator cannot see the channel
  afterwards, and a repeated create would not find it and would make a second one. That overwrite was not part of the
  probe; the first phone run shows it.
- A private channel somebody else made stays invisible to the `agent-board` bot. The look-up by name therefore also asks
  with the new bot's token.
- Task 16's rename is expected to work. The 32-character limit is real: cut the name before the call.
