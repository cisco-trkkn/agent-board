# S1 audit: nothing outside the engine acts on a pane

Task 12 of `docs/superpowers/plans/2026-12-11-s1-c-deletions-and-replays.md`, for the parent spec's anti-goal: "If code outside the engine still nudges, kills or restarts a pane after S1, S1 has failed." Date: 2026-12-16.

## Search

Fixed-string search of tracked files, one count per matching line:

    git grep -nIF -e <pattern> -- bin board tools claude ':(exclude,glob)**/tests/**' ':(exclude,glob)**/test/**' ':(exclude,glob)**/test_*' ':(exclude,glob)**/*.test.js' ':(exclude,glob)**/*.test.ts'

| pattern | hits |
|---|---|
| `send-keys` | 27 |
| `respawn-pane` | 3 |
| `kill-pane` | 2 |
| `kill-window` | 10 |
| `kill-session` | 3 |
| `os.kill` | 7 |
| `process.kill` | 0 |
| `kill -` | 9 |
| `Escape` | 6 |
| `tmux-ctl tell` | 5 |
| `tmux-ctl keys` | 3 |
| total | 75 |

## Hits

| file:line | what it acts on | verdict |
|---|---|---|
| bin/dev:26 (`send-keys`) | types `DEV_CLAUDE_CMD` into the new session's fresh shell, only when the person who runs `dev` sets it | user command |
| bin/tmux-ctl:159 (`send-keys`) | a lock comment, and `kill -0` probes of a lock owner's pid; signal 0 stops nothing | not a Claude pane |
| bin/tmux-ctl:403 (`send-keys`) | `launch_pane` types the launch line into the worker or job window it just created (`agent`, or `_launch` from `engine pane start`) | engine-called |
| bin/tmux-ctl:404 (`send-keys`) | `launch_pane` types the launch line into the worker or job window it just created (`agent`, or `_launch` from `engine pane start`) | engine-called |
| bin/tmux-ctl:545 (`send-keys`) | `run` and `send` type into an idle shell window (`pick_win`; a busy window goes to a lane) | not a Claude pane |
| bin/tmux-ctl:546 (`send-keys`) | `run` and `send` type into an idle shell window (`pick_win`; a busy window goes to a lane) | not a Claude pane |
| bin/tmux-ctl:608 (`send-keys`) | `run` and `send` type into an idle shell window (`pick_win`; a busy window goes to a lane) | not a Claude pane |
| bin/tmux-ctl:609 (`send-keys`) | `run` and `send` type into an idle shell window (`pick_win`; a busy window goes to a lane) | not a Claude pane |
| bin/tmux-ctl:617 (`send-keys`) | `tmux-ctl keys`: the keys the caller names, never into a worker window | user command |
| bin/tmux-ctl:772 (`send-keys`) | `tmux-ctl tell`: the caller's message into a worker's prompt, refused on a dialog | user command |
| bin/tmux-ctl:774 (`send-keys`) | `tmux-ctl tell`: the caller's message into a worker's prompt, refused on a dialog | user command |
| board/gauth.py:148 (`send-keys`) | types the user's sign-in code into the `gcloud` window | not a Claude pane |
| board/gauth.py:149 (`send-keys`) | types the user's sign-in code into the `gcloud` window | not a Claude pane |
| board/server.py:253 (`send-keys`) | `send_line`: the board's queue types a line into the lead when its input is free. It only carries lines the engine wrote (`engine_lines`) or a user action queued (plan comment, board button, Discord message or tap) | engine-called |
| board/server.py:255 (`send-keys`) | `send_line`: the board's queue types a line into the lead when its input is free. It only carries lines the engine wrote (`engine_lines`) or a user action queued (plan comment, board button, Discord message or tap) | engine-called |
| board/sessions.py:139 (`send-keys`) | `respawn` restarts the lead for the board's "Restart orchestrator" button (`restart_orchestrator`, its only caller) | user command |
| board/sessions.py:140 (`send-keys`) | `respawn` restarts the lead for the board's "Restart orchestrator" button (`restart_orchestrator`, its only caller) | user command |
| tools/lib/dialog.zsh:343 (`send-keys`) | `_dlg_press_keys`: answers a dialog. Reached only from `tmux-ctl dialog press` and `tmux-ctl approve`, run by a person, the lead on their request, or the user's Discord tap | user command |
| tools/lib/dialog.zsh:352 (`send-keys`) | `_dlg_press_keys`: answers a dialog. Reached only from `tmux-ctl dialog press` and `tmux-ctl approve`, run by a person, the lead on their request, or the user's Discord tap | user command |
| tools/lib/dialog.zsh:354 (`send-keys`) | `_dlg_press_keys`: answers a dialog. Reached only from `tmux-ctl dialog press` and `tmux-ctl approve`, run by a person, the lead on their request, or the user's Discord tap | user command |
| tools/lib/dialog.zsh:360 (`send-keys`) | `_dlg_press_keys`: answers a dialog. Reached only from `tmux-ctl dialog press` and `tmux-ctl approve`, run by a person, the lead on their request, or the user's Discord tap | user command |
| tools/lib/dialog.zsh:362 (`send-keys`) | `_dlg_press_keys`: answers a dialog. Reached only from `tmux-ctl dialog press` and `tmux-ctl approve`, run by a person, the lead on their request, or the user's Discord tap | user command |
| tools/lib/dialog.zsh:363 (`send-keys`) | `_dlg_press_keys`: answers a dialog. Reached only from `tmux-ctl dialog press` and `tmux-ctl approve`, run by a person, the lead on their request, or the user's Discord tap | user command |
| tools/lib/dialog.zsh:447 (`send-keys`) | `_dlg_press` with free text: the user's typed answer to a dialog | user command |
| tools/lib/dialog.zsh:449 (`send-keys`) | `_dlg_press` with free text: the user's typed answer to a dialog | user command |
| tools/lib/dialog.zsh:451 (`send-keys`) | `_dlg_press` with free text: the user's typed answer to a dialog | user command |
| tools/lib/dialog.zsh:539 (`send-keys`) | `tmux-ctl dialog type`: the user's reply into an idle prompt | user command |
| bin/tmux-ctl:393 (`respawn-pane`) | `launch_pane` respawns the lead's pane (`_launch` from `engine pane start`, or `agent`) | engine-called |
| board/sessions.py:137 (`respawn-pane`) | docstring of `respawn` | not a Claude pane |
| board/sessions.py:138 (`respawn-pane`) | `respawn` restarts the lead for the board's "Restart orchestrator" button (`restart_orchestrator`, its only caller) | user command |
| bin/tmux-dev-layout:22 (`kill-pane`) | old `feed`/`watch` panes, idle `tests`/`shell` shells and the retired `tmux-plan` window | not a Claude pane |
| claude/orchestrator.md:173 (`kill-pane`) | rule text: the lead closes a peer's window when the user asks it to | user command |
| bin/tmux-ctl:286 (`kill-window`) | `reap_lanes`, on any `tmux-ctl` call: closes an idle shell lane unused for 15 min | not a Claude pane |
| bin/tmux-ctl:860 (`kill-window`) | `wait-gone`: the lead runs it after its `shutdown_request`; it kills the named teammate windows left at the timeout | user command |
| bin/tmux-dev-layout:44 (`kill-window`) | old `feed`/`watch` panes, idle `tests`/`shell` shells and the retired `tmux-plan` window | not a Claude pane |
| bin/tmux-dev-layout:51 (`kill-window`) | old `feed`/`watch` panes, idle `tests`/`shell` shells and the retired `tmux-plan` window | not a Claude pane |
| bin/tmux-dev-layout:59 (`kill-window`) | old `feed`/`watch` panes, idle `tests`/`shell` shells and the retired `tmux-plan` window | not a Claude pane |
| board/gauth.py:116 (`kill-window`) | the `/gauth` window in `<project>-bg`, which runs `gcloud` and then `sleep` | not a Claude pane |
| board/gauth.py:183 (`kill-window`) | the `/gauth` window in `<project>-bg`, which runs `gcloud` and then `sleep` | not a Claude pane |
| board/server.py:1133 (`kill-window`) | `stop_agent`: the board's button closes one worker window | user command |
| claude/orchestrator.md:172 (`kill-window`) | rule text: the lead closes a peer's window when the user asks it to | user command |
| tools/lib/discord.zsh:327 (`kill-window`) | replaces the bridge's own window in `<project>-bg` | not a Claude pane |
| board/server.py:995 (`kill-session`) | `close_session`, the board's Close project button: the `_web-*` browser views grouped with the project; the project's own windows stay until the next row | not a Claude pane |
| board/server.py:996 (`kill-session`) | `close_session`: the project session, and with it the lead's pane | user command |
| board/server.py:1000 (`kill-session`) | `close_session`: the project's `-bg` session, and with it any worker or job windows there | user command |
| board/dream.py:189 (`os.kill`) | the process group of a headless child that `dream` started itself; no pane | not a Claude pane |
| board/dream.py:197 (`os.kill`) | the process group of a headless child that `dream` started itself; no pane | not a Claude pane |
| board/newproject.py:74 (`os.kill`) | the process group of a timed-out subprocess it started; no pane | not a Claude pane |
| board/overview.py:240 (`os.kill`) | signal 0 liveness probe | not a Claude pane |
| board/restore.py:79 (`os.kill`) | signal 0 liveness probe | not a Claude pane |
| board/worktree_safety.py:60 (`os.kill`) | signal 0 liveness probe | not a Claude pane |
| board/worktree_safety.py:468 (`os.kill`) | signal 0 liveness probe | not a Claude pane |
| bin/tmux-ctl:164 (`kill -`) | a lock comment, and `kill -0` probes of a lock owner's pid; signal 0 stops nothing | not a Claude pane |
| bin/tmux-ctl:225 (`kill -`) | a lock comment, and `kill -0` probes of a lock owner's pid; signal 0 stops nothing | not a Claude pane |
| bin/tmux-dash:27 (`kill -`) | `kill -0` liveness probe of a pid file | not a Claude pane |
| claude/plugin/mods/kill-guard.js:2 (`kill -`) | comment in the hook that blocks broad `pkill` | not a Claude pane |
| claude/plugin/scripts/kill-guard.sh:3 (`kill -`) | comment in the hook that blocks broad `pkill` | not a Claude pane |
| claude/skills/writing-plans-extras/SKILL.md:23 (`kill -`) | an example acceptance criterion in skill text | not a Claude pane |
| tools/lib/awake.zsh:224 (`kill -`) | `kill -0` probe of the lead's pid by the lid-hold watcher | not a Claude pane |
| tools/lib/discord.zsh:178 (`kill -`) | the Discord bridge's node process: probe, and `bridge stop` | not a Claude pane |
| tools/lib/discord.zsh:306 (`kill -`) | the Discord bridge's node process: probe, and `bridge stop` | not a Claude pane |
| board/index.html:789 (`Escape`) | the browser's Escape key in the board page | not a Claude pane |
| board/index.html:869 (`Escape`) | the browser's Escape key in the board page | not a Claude pane |
| board/index.html:966 (`Escape`) | the browser's Escape key in the board page | not a Claude pane |
| board/index.html:1318 (`Escape`) | the browser's Escape key in the board page | not a Claude pane |
| board/index.html:1319 (`Escape`) | the browser's Escape key in the board page | not a Claude pane |
| tools/discord-bridge/lib/commands.js:73 (`Escape`) | a comment about escaping Markdown | not a Claude pane |
| bin/tmux-ctl:25 (`tmux-ctl tell`) | usage and error text | not a Claude pane |
| bin/tmux-ctl:616 (`tmux-ctl tell`) | usage and error text | not a Claude pane |
| bin/tmux-ctl:763 (`tmux-ctl tell`) | usage and error text | not a Claude pane |
| claude/orchestrator.md:170 (`tmux-ctl tell`) | rule text naming `tmux-ctl tell` | user command |
| claude/plugin/skills/tmux-orchestrator/SKILL.md:35 (`tmux-ctl tell`) | command reference table | user command |
| bin/tmux-ctl:17 (`tmux-ctl keys`) | usage and error text | not a Claude pane |
| bin/tmux-ctl:614 (`tmux-ctl keys`) | usage and error text | not a Claude pane |
| claude/plugin/skills/tmux-orchestrator/SKILL.md:32 (`tmux-ctl keys`) | command reference table | user command |

## Verdict

FAIL rows: 0

75 rows: 5 engine-called, 26 user command, 44 not a Claude pane.

One path failed and was fixed in this task. `board/discord_dialogs.py` pressed No, with no engine or user call, on a permission prompt in the lead's pane whose teammate window was gone (the "stale deny" of `docs/superpowers/specs/2026-11-19-teammate-requests-messages-dream-design.md`). None of the search patterns appear in that file: the keys went out through `tmux-ctl dialog press`, so its `send-keys` rows alone did not show it. The step is removed. Such a request is now posted like any other and waits for the user. `GoneTeammateTest` in `board/tests/test_discord_dialogs.py` holds this.

Limits of this audit:

- A search on these patterns does not show a caller that reaches a pane through another command. The callers of `tmux-ctl dialog` and `tmux-ctl approve` were read for that reason; this is how the stale deny was found.
- Three board actions restart or kill Claude panes without going through the engine: the "Restart orchestrator" button (`board/sessions.py` `respawn`), the worker close button (`stop_agent`) and Close project (`close_session` in `board/server.py`), which ends the lead's session and the project's `-bg` session. They run only on a click, so they are not `FAIL`, but the engine does not record them as its own restart or close.
