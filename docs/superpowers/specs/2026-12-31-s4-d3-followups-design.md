# S4 d3 follow-up fixes

Date: 2026-12-31. Eleven fixes left over from the live runs and the final review of S4 d3. Each was diagnosed at
3effac23 with a reproduction, except where the plan says it was read only.

## Fixes

| # | Today | After |
| --- | --- | --- |
| 1 | The watchdog's rule 6 restarts a new lead that waits over a minute at "Trust this folder?" | A lead at a dialog with no session yet counts as waiting for the user. It is not restarted, also not in the seconds after the user answers. Nothing ever answers the dialog for the user. A lead that has a session is timed as before. |
| 3 | A new project's channel is created at the top level | It goes into the category named `Bots` (any case), else the category of the agent-board channel, else the top level. When Discord refuses the category for missing permissions, one retry without it. The channel stays private. |
| 4 | `engine start --project X` starts an engine in the caller's session and checkout; `--session` is dropped inside tmux | It starts in X's session and X's checkout. An unknown session is an error that names it; `--session` and `--project` that differ are refused. Naming the caller's own project changes nothing. |
| 5 | An option typed as a reply to a board or lead question card answers "state changed; ask again" and is lost | It does what the button does: the answer is stored and confirmed. A closed question replies its closed line, and an answer is never overwritten. Cards of a parked or held spec keep their rules: typed text still never approves a hold. |
| 6 | Python writers and JS readers of `views.json`, `create_channel` and `np_result` are tested only against hand-written copies | Round-trip tests join the real writer and the real reader, shown to fail when a key is renamed. |
| 7 | With the `agent-board` session closed, `/status` and `/approvals` say there is no data | Both say the session is closed. `/approvals` still lists open questions and never says "No open decisions." alone. |
| 8 | A spare bot claimed by an abandoned setup cannot be freed | `tmux-ctl discord spare release <name>` frees it. Refused when the project uses that bot's token, or while its setup is running the bot step. |
| 11 | `spare add` can hold the store's lock during a Discord call | Saved tokens are resolved before the lock; the check that the bot is unused stays under the lock. |
| 12 | `/ideas` with no lead writes no audit row and sends a second message 3 minutes later; `/lead restart` with a closed session shows a raw tool error | One audit row, one message; the restart says the session is closed and how to open it. |
| 13 | The `card` and `approval` outbox operations have no producer left | They are removed from the validator and the bridge. A leftover file fails as an invalid operation. |
| 14 | `_http` sends the bot token to whatever host a redirect names (proven with two local servers) | It follows no redirect; a 3xx is a failure like any other. |

## Not fixed, and why

- **2, every bot's commands in every channel:** its own spec, filed as an idea. Discord does not let a bot hide its
  commands per channel. The user chose one list, registered by the agent-board bot.
- **9, archive leaves a tmux session:** the archive is a one-off that has run, and no such session is left.
- **10, "unreachable" fallback in `of_key`:** wrong as written. Dialogs in idea threads need it. A test names the case.
- **15, the `[Discord]` tag in the merge rule:** already fixed by `6fc8f573`.

## Constraints

- No test makes a real Discord call, reads a real token or touches live state.
- The new-project flow's order and its safety checks stay as they are.
- User-facing texts say what happened and what to do next; none quotes tool output.

## Done when

- Each fix has a test that failed before it, except 6, whose tests are proven by breaking the writer once.
- The changed files' tests and `zsh tools/tests/all.zsh --tier fast` pass, and the PR's checks are green.
- A live check with the user, later: fixes 1 and 3 on the next real `/new-project`. It does not hold the PR.

## Approaches

- **2:** manual channel permissions (hide nothing from an administrator), refusing commands in the wrong channel (the
  list stays), or one list. The user picked one list, in its own spec.
- **4:** start in the named project, or refuse and print the right command. Picked: start it there.
- **3:** the category by name, or the parent of the agent-board channel. Picked: by name, with the other as fallback.
- **7:** the note with the open questions, or the note alone. Picked: both.

The user approved 2, 3, 4 and 7 on 2026-12-31. The rest have one sensible fix.
