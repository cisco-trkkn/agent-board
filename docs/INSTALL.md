# Installing agent-board

agent-board installs from a clone of this repo with one script, `install.sh`, and **does not change how your existing Claude Code and tmux setup behaves**. Your own `claude` sessions, their user settings, skills and agents, and your tmux setup stay as they are. agent-board's hooks, skills and agent types are loaded only into the Claude sessions agent-board starts, and its tmux hooks and key bindings live on its own tmux server. Expect about 5 minutes.

> **Shell:** every snippet is zsh (the macOS default shell). Run them in zsh, not bash.
>
> **Platform:** developed and tested on macOS. For Linux, see [Linux notes](#linux-notes).

## What the install changes on your machine

| Location | Change | Effect on your other Claude Code / tmux use |
| --- | --- | --- |
| `~/.local/bin/agent-board` | **one symlink** to `bin/agent-board` in your clone: the only thing `install.sh` installs | none: it is a new command name |
| `~/.claude/` (user settings, skills, agents, hooks) | **none** | none |
| your tmux setup | **none** | none: agent-board's tmux server loads the config in `config/` from the clone instead |
| your running tmux server | **none** | none: agent-board runs its own server, `tmux -L agent-board` |
| `~/.local/state/agent-board/` | created on first use: ideas, handoffs, context | none |
| `~/.local/state/tmux-dash/` | created by `agent-board dash`: board token, pids, logs | none |
| `${TMPDIR:-/tmp}/tmux-ctl-$UID/` | runtime state (runs, logs, artifacts, usage index) | none |
| `~/.config/agent-board/` | **not created**; optional overrides you write yourself ([CUSTOMIZATION](CUSTOMIZATION.md)) | none |
| `~/.claude/projects/` (your transcripts) | **read only**, by the board's Usage tab | none: nothing is written there |

How the rest reaches Claude without touching `~/.claude`: every Claude that agent-board starts gets `--settings` with the settings file in `<clone>/claude/` (agent teams, `teammateMode`, the `AGENT_BOARD=1` marker) and `--plugin-dir <clone>/claude/plugin` (the hooks routed by `hook-router.py` (`claude/plugin/scripts/hook-routes.tsv`: `bash-mirror`, `artifact-register`, `kill-guard`, `worktree-sweep` and the rest), `plan-handoff-guard` (refuses writing-plans' execution-choice question; `PLAN_HANDOFF_GUARD=0` disables it), `agent-name-guard` (in the lead only, marked `AGENT_BOARD_LEAD=1` by `claude-orchestrator`: denies an Agent call with no `name`, or a fork, so every agent opens in a `✦` window; `AGENT_NAME_GUARD=0` disables it), `context-inject` (a SessionStart hook that injects the project's shared context file, `${TC_CONTEXT_DIR:-~/.local/state/agent-board/context}/<project>.md`, capped at 3500 bytes; `TC_CONTEXT=0` disables it), `context-size-guard`, `spawn-record` and `revise-claude-md-nudge` (moved into the plugin in S4 c, so no `~/.claude` registration is needed for them), the `tmux-orchestrator` and `handoff` skills, the `effort-low`/`-medium`/`-high` agent types). That covers the lead, the workers started by `tmux-ctl agent`, and the teammates, which Claude Code starts with the lead's own `--settings` and `--plugin-dir` flags. Plain `claude` outside agent-board loads none of it.

> **Used the author's earlier global setup, or an earlier version of this guide?** Run `./install.sh --migrate` (see [Migrating](#migrating-from-the-global-setup)). Otherwise the old global hooks run next to the new ones.

## 1. Prerequisites

Versions are the ones tested. Older versions may work, but only Python 3.9 has been checked.

| Tool | Tested | Used by | Notes |
| --- | --- | --- | --- |
| zsh | 5.9 | every `bin/` script, `install.sh` | on `PATH` |
| tmux | 3.8 | everything | found as `TC_TMUX` if set, else `~/.local/bin/tmux` if executable, else `tmux` on `PATH` |
| ttyd | 1.7.7 | the board's live terminals | on `PATH`, or set `TTYD_BIN` |
| fzf | 0.74 | `agent-board jump`, `agent-board cleanup` | on `PATH`, or set `FZF_BIN` |
| python3 | 3.9.6, 3.14 | board server, hooks, `install.sh` | 3.9 or newer, standard library only |
| jq | 1.7.1 | `tmux-ctl run` (run records) | on `PATH`; recent macOS ships `/usr/bin/jq` |
| git | 2.4x | worktrees, board | needs `rev-parse --path-format` (git 2.31+) |
| Claude Code | 2.1.303 | lead, teammates, workers | `claude` on `PATH`, logged in; needs `--settings`, `--plugin-dir` and agent teams |
| node + npm | 22.13+ | the engine (`engine/`) and the Discord bridge (`tools/discord-bridge`) | required: `install.sh` runs `npm ci --omit=dev` in both; the engine uses `node:sqlite`; `--check` prints `MISSING node` below 22.13. With the engine lock present and no npm, the install prints `MISSING npm (the engine needs it)` and exits 1 (the bridge is skipped with `skip discord bridge deps (npm missing)`) |
| superpowers-extended-cc plugin | 6.5.3 | the skills the rules invoke | optional; without it the lead still runs, but the skill names in its rules point at nothing |

```zsh
brew install tmux ttyd fzf jq
```

## 2. Clone

The repo is private. Authenticate first (`gh auth login`, or use the SSH URL `git@github.com:cisco-trkkn/agent-board.git`).

```zsh
git clone https://github.com/cisco-trkkn/agent-board.git ~/agent-board
cd ~/agent-board
```

Any path works. **The checked-out branch is what runs**: the link points into this clone, so keep it on `main` and do your own changes in a worktree.

## 3. Check the dependencies

```zsh
./install.sh --check
```

It prints `ok <path>` for each dependency it finds and `MISSING <name>` for each it doesn't, and exits 1 if anything is missing. It checks zsh, tmux, ttyd, fzf, python3 (3.9+), jq, git and `claude` (2.1.303+ with `--settings` and `--plugin-dir`). Install what is missing and re-run until nothing says `MISSING`.

## 4. Install

```zsh
./install.sh
```

This links `~/.local/bin/agent-board` to `bin/agent-board` in your clone, and nothing else. Run it again whenever you like: it prints `unchanged` when the link is already right. If `~/.local/bin` isn't on your `PATH` it says so; add it yourself (`export PATH="$HOME/.local/bin:$PATH"` in `~/.zshrc`) and open a new shell.

Safe variants:

| Command | Effect |
| --- | --- |
| `./install.sh --dry-run` | print what would happen, change nothing |
| `./install.sh --force-relink` | repoint the link when it currently points into another checkout (without it, `install.sh` refuses and exits 1) |

If `~/.local/bin/agent-board` exists and is not a link, `install.sh` leaves it alone and exits 1.

## 5. Verify

**agent-board works:**

```zsh
python3 -m unittest discover -s board/tests                  # board
python3 -m unittest discover -s tools/tests -p 'test_*.py'   # the install.sh helpers
zsh tools/tests/run-all.zsh                                  # tmux-ctl, dev layout, hooks
```

All three are safe next to live sessions. The zsh tests start their own tmux server on a private socket with `-f /dev/null` and a temporary state directory.

```zsh
agent-board dev ~/some/git/repo    # session "repo": window claude (the lead), on tmux -L agent-board
agent-board dash                   # starts the board, opens http://127.0.0.1:7700/<token>/
```

On first start in a folder, Claude may ask you to trust it; accept it in the `claude` window. Teammates spawned in an untrusted folder die silently at that prompt.

Detach with the usual `Ctrl-b d`. agent-board's tmux server uses tmux's default prefix `Ctrl-b`, and your own tmux setup doesn't apply to it. Its key bindings, all after the prefix: `D` opens the project for the current folder, `f` jumps to any window, `W` cleans up agent worktrees, `S` opens a throwaway shell in a popup. For your own prefix, colours or bindings on this server see [CUSTOMIZATION §4](CUSTOMIZATION.md#4-tmux-key-bindings-and-hooks).

**Your own setup is untouched:**

Nothing under `~/.claude` was written by `./install.sh`. In a plain `claude` session started outside agent-board, `/hooks` lists none of the agent-board hooks. In the agent-board lead, `/hooks` lists them.

### Things to know

- **The session `PATH`.** `claude-orchestrator` puts the clone's `bin/` first on `PATH` and also sets it as the `PATH` of the agent-board tmux session (`tmux set-environment`). Workers started by `tmux-ctl agent` get the same `PATH` on their command line. Every window opened in that session afterwards, yours included, finds `tmux-ctl` and the other agent-board commands without a path, and sees the clone's `bin/` ahead of the rest of your `PATH` there. It reaches no other session or server.
- **Teammates.** They get the lead's `--settings` and `--plugin-dir` flags from Claude Code. The tmux session environment carries only `PATH` and `AGENT_BOARD_REPO`, which is why they are set on the session.
- **Opening agent-board in every new terminal (optional).** Add this to `~/.zshrc` (use your clone's path for the config). The `cd ~` matters: a tmux server keeps the folder it was started in for life, and once that folder is deleted (a merged worktree), tmux starts every new pane there and ignores `-c`.

  ```zsh
  if [[ -o interactive && -z "$TMUX" && -t 1 ]] && command -v tmux >/dev/null; then
    (cd ~ && tmux -L agent-board -f ~/agent-board/config/tmux.conf new-session -A -s main)
  fi
  ```

### Daily worktree cleanup (optional)

Merged agent worktrees are removed automatically after a merge or pull and when you stop a worker. To also sweep every recent project once a day at 04:00, install the LaunchAgent:

```zsh
cd ~/agent-board                          # the main checkout, not a worktree
agent-board worktrees schedule install    # writes ~/Library/LaunchAgents/com.user.agent-worktree-sweep.plist and loads it
agent-board worktrees schedule status     # state and last exit code, or "not installed"
agent-board worktrees schedule uninstall
```

Run it from `~/agent-board` (the main checkout), not from a worktree: the plist points at the `agent-board` beside the CLI you ran (or at `~/.local/bin/agent-board` when that link exists), and a worktree is the kind of directory the sweep removes. `install` refuses, and writes nothing, when neither is executable. `agent-board worktrees classify` and `sweep --dry-run` show what a sweep would do without removing anything.

The sweep keeps a worktree that holds git-ignored files other than caches, except its `.superpowers/` notes and the two files Claude Code generates for the plugin mods (`claude/plugin/.claude-plugin/types/`, `claude/plugin/tsconfig.json`). Before any removal (sweep, `worktrees remove`, or the board) it copies every file under `.superpowers/` (generated ones such as `sdd/.gitignore` included) to `~/.local/state/agent-board/archive/<project>/<worktree>/`; if the copy fails, the worktree stays. `~/.local/state/agent-board/worktree-sweep.log` records changes only: removals, archives, and a `kept` or `stale` worktree the first time or when its reason changes.

### Restore after a reboot (recommended)

A forced reboot (a macOS update installed by an MDM profile, a crash) kills the `agent-board` tmux server and every lead, worker and Discord bridge in it. A LaunchAgent snapshots the server every minute (projects, leads, awake state) and, on the first tick after a new boot, restarts the server and board, reopens each project's session, resumes its lead with a prompt and posts the result to Discord.

```zsh
agent-board restore schedule install      # writes ~/Library/LaunchAgents/com.user.agent-board-restore.plist and loads it
agent-board restore schedule status       # loaded or not loaded, the snapshot's age, boot and project names
agent-board restore schedule uninstall
```

The job runs `agent-board restore tick` at load and every 60 s; its output goes to `~/.local/state/agent-board/restore/launchd.log` (`$TC_STATE/restore/` when set). `install` backs up an existing plist as `.bak-YYYYMMDD`. macOS only: on Linux the command prints `macOS only` and exits 2.

- **Switches.** `TC_RESTORE=0` in the job's environment, or an empty file `~/.local/state/agent-board/restore/restore.off`, makes every tick do nothing; remove either to resume.
- **`agent-board restore again`** replays the last restore (a copy kept as `restore/last-restore.json`, so it works after later ticks have saved fresh snapshots): the next tick restores once more, leaves live sessions alone (`already open`) and retries the ones that failed. Without that copy it only clears the current snapshot's `restored` flag.
- **Closing things on purpose.** A snapshot with projects is replaced by an empty one only after two ticks at least 50 s apart both see a running server with no projects (so shutdown, with its sessions dying one by one, never wipes it); a server that is down never replaces it. `schedule uninstall` marks the snapshot restored, so a later `install` does not replay a stale one.
- **Known limit: needs a logged-in session.** The restore runs as a user LaunchAgent, so it needs the GUI session. The MDM update path uses FileVault's authenticated restart, which logs the user in, so it restores on its own. A panic or a power loss stops at the FileVault login screen; the restore starts at the first tick after you log in.

### Nightly memory consolidation (optional)

A LaunchAgent runs `tmux-ctl context dream --all` every night at 03:30 local time: it condenses each project's shared agent context to at most 3500 bytes (what the startup hook injects), moves the rest to the archive and posts the result to Discord. It does not run at load, so a Mac that is asleep at 03:30 runs it at the next wake.

```zsh
tmux-ctl context dream-schedule install      # writes ~/Library/LaunchAgents/com.user.agent-board-dream.plist and loads it
tmux-ctl context dream-schedule status       # first line loaded or not loaded, then one line per project: last run and failures
tmux-ctl context dream-schedule uninstall
```

`install` backs up an existing plist as `.bak-YYYYMMDD` and points the job at `~/.local/bin/tmux-ctl`, else the `tmux-ctl` beside this checkout. Its output goes to `~/.local/state/agent-board/dream.launchd.log` (`$TC_STATE/` when set). The plist carries `TC_STATE` when it was set at install time, else the installing shell's `TMPDIR`, so the weekly-usage guard finds the statusline tap. macOS only: elsewhere the command prints `macOS only` and exits 2.

- **Switches.** `TC_DREAM=0` in the job's environment, or an empty file `~/.local/state/agent-board/context/dream.off`, makes every run do nothing; remove either to resume.
- **Settling contradictions.** Off by default: a run records the contradictions it finds and settles none. An empty file `~/.local/state/agent-board/context/dream.settle` turns settling on for every project (remove it to turn it off); `TC_DREAM_SETTLE=1` or `0` in the job's environment wins over the file. When on, a run marks a proven wrong entry ` · superseded by <id>` in the archive and asks about the others; `tmux-ctl context dream-report` lists the pairs, `dream-answer` and `dream-reopen` change them.
- **It runs whatever branch the main checkout holds.** The job executes the code of the checkout `tmux-ctl` links into, so keep `main` checked out there while the job is installed.

### Weekly execution analytics (optional)

A LaunchAgent runs `tmux-ctl metrics weekly` every Monday at 09:00 local time: it analyses the last week of runs, asks a model for three recommendations (every cited number is checked) and posts trends, flags and recommendations to Discord, each recommendation with a "file as idea" button. It does not run at load, so a Mac that is asleep at 09:00 runs it at the next wake. The job runs `weekly --repo <this checkout>` from the checkout (launchd's own directory is HOME, which may be a git repo). A second run in the same ISO week prints `already posted <week> to <dir>` and writes nothing, because a re-post would remap the old buttons; `weekly --force` posts again.

```zsh
tmux-ctl metrics schedule install      # writes ~/Library/LaunchAgents/com.user.agent-board-analytics.plist and loads it
tmux-ctl metrics schedule status       # first line loaded or not loaded, then last run: <time> <outcome> (or none), then any off switch set
tmux-ctl metrics schedule uninstall
```

`install` backs up an existing plist as `.bak-YYYYMMDD` and points the job at `~/.local/bin/tmux-ctl`, else the `tmux-ctl` beside this checkout. Its output goes to `~/.local/state/agent-board/analytics.launchd.log` (`$TC_STATE/` when set). macOS only: elsewhere the command prints `macOS only` and exits 2.

- **Where it posts.** When the `agent-board` project has a Discord home channel, one post set over all projects goes there; otherwise each project with a home channel gets its own post in it.
- **Switches.** `TC_ANALYTICS=0` in the job's environment, or an empty file `~/.local/state/agent-board/analytics.off`, makes every run print `analytics: off` and do nothing; remove either to resume. `tmux-ctl metrics weekly --dry-run` ignores both and prints instead of posting.
- **It runs whatever branch the main checkout holds.** The job executes the code of the checkout `tmux-ctl` links into, so keep `main` checked out there while the job is installed.

### Nightly opportunity discovery (optional)

A LaunchAgent runs `tmux-ctl discover nightly` every day at 07:00 local time. For each project it collects candidates (flaky and slow tests, failed runs on main, repeated rulings, deferred minor items, TODO and FIXME lines, dependency alerts, stale ideas), has a model rank them and posts the top items to the project's Discord channel, each with "File as idea" and "Dismiss" buttons. The job only reports: it never files an idea, drafts a spec or starts work by itself. It does not run at load, so a Mac that is asleep at 07:00 runs it at the next wake.

```zsh
tmux-ctl discover schedule install      # writes ~/Library/LaunchAgents/com.user.agent-board-discover.plist and loads it
tmux-ctl discover schedule status       # first line loaded or not loaded, then any off switch set, then last night: <the last line of discover.log> (or none)
tmux-ctl discover schedule uninstall
```

`install` backs up an existing plist as `.bak-YYYYMMDD` and points the job at `~/.local/bin/tmux-ctl`, else the `tmux-ctl` beside this checkout. Its output goes to `~/.local/state/agent-board/discover.launchd.log` (`$TC_STATE/` when set). Each night's outcome, one line per project (`posted`, `nothing-new` or `failed: <reason>`), is appended to `~/.local/state/agent-board/discover/discover.log`. macOS only: elsewhere the command prints `macOS only` and exits 2.

- **Switches.** `TC_DISCOVER=0` in the job's environment, or an empty file `~/.local/state/agent-board/discover.off`, makes every run print `discover: off` and do nothing; remove either to resume.
- **Weekly usage guard.** When the weekly plan usage is at 85 % or more, a run prints `discover: skipped, weekly <n>%` and does nothing. `tmux-ctl discover nightly --force` runs it anyway, and `--dry-run` prints without posting.
- **It runs whatever branch the main checkout holds.** The job executes the code of the checkout `tmux-ctl` links into, so keep `main` checked out there while the job is installed.

### Trend scout (optional)

Two LaunchAgents run the trend scout: a daily poll of its sources and a weekly pass on Sunday that evaluates the new items, drafts specs and posts a digest with Approve, Reject and Revise buttons. An approval copies one spec onto `main` of the checkout as its own commit; nothing is pushed.

```zsh
tmux-ctl scout schedule install         # writes the two scout LaunchAgents (poll, weekly) and loads them
tmux-ctl scout schedule status          # loaded or not loaded per job, any off switch set, then the last line of poll.log and weekly.log
tmux-ctl scout schedule uninstall
```

- **The #scout channel.** To let people hand the scout links and source requests, add the channel as a source: `tmux-ctl scout source add scout --kind discord_channel --url <channel id>`. The poll reads it with the project bot's token, the `DISCORD_BOT_TOKEN` line in `~/.local/state/agent-board/discord/agent-board/.env` (`$TC_STATE`-based when set). Only links and `source:` requests from users in that project's `access.json` `allowFrom` are used, and only `https://` links.
- **Switches.** `TC_SCOUT=0` in the job's environment, or an empty file `~/.local/state/agent-board/scout/off`, makes every run print `scout: off` and do nothing; remove either to resume. `scout schedule status` prints an `off:` line while one is set.
- **It runs whatever branch the main checkout holds.** Keep `main` checked out there while the jobs are installed.

### Engine wake heartbeat and schedules (optional)

Scheduled jobs can live as engine schedule rows (`engine/`, spec 14) instead of one LaunchAgent each. A heartbeat LaunchAgent runs `tmux-ctl engine wake` every 900 seconds and runs the rows that are due.

```zsh
tmux-ctl engine wake install     # writes ~/Library/LaunchAgents/com.user.agent-board-engine-wake.plist and loads it
tmux-ctl engine wake status      # loaded or not loaded, `last wake: <time>`, then `last heartbeat: <time> rc <n>` (or none)
tmux-ctl engine wake uninstall   # unloads the heartbeat and removes its plist
tmux-ctl engine schedule migrate --dry-run   # prints one `would migrated <label> -> <name> (<rule>)` line per old plist it would move (and a `not installed` or `cannot migrate` line for the others); writes nothing
tmux-ctl engine schedule migrate             # moves the dream, discover and scout LaunchAgents into engine schedule rows
```

`migrate` moves the dream, discover and scout LaunchAgents into engine schedule rows and needs the wake heartbeat loaded first: it refuses with exit 2 (`the wake heartbeat is not loaded: run tmux-ctl engine wake install first`) until `wake install` has loaded it, so no job is left without a runner. It also refuses with exit 2 (`the wake heartbeat has not run since install: check tmux-ctl engine wake status`) unless the heartbeat's stamp `<engine dir>/wake.last` is newer than its plist and shows rc 0: loaded is not the same as running.

Preconditions of the heartbeat (launchd starts it with a bare environment):

- **node >= 22.13 on the heartbeat's PATH.** `wake install` puts the directory of the node that ran it first in the plist's `PATH`. Check: `plutil -extract EnvironmentVariables.PATH raw ~/Library/LaunchAgents/com.user.agent-board-engine-wake.plist`, then `env -i HOME=$HOME PATH=<that path> tmux-ctl engine status --project agent-board` exits 0 (without node it prints `node >= 22.13 is required`, exit 2). Reinstall after changing node.
- **The tmux server the wake uses.** The plist carries `AGENT_BOARD_TMUX_SOCKET` (default `agent-board`), so a wake reaches the dedicated `-L <socket>` server, as `dev` does, and never tmux's default socket. Check: `grep -A1 AGENT_BOARD_TMUX_SOCKET ~/Library/LaunchAgents/com.user.agent-board-engine-wake.plist` names the socket your sessions run on (`tmux -L <socket> list-sessions`).

After install and after migrate, run these gates:

- [ ] **G1 (before `schedule migrate`).** After `tmux-ctl engine wake install`: `launchctl print gui/$(id -u)/com.user.agent-board-engine-wake | grep -E 'last exit code|state'`. Expected: `last exit code = 0`. Without node on the PATH it prints 2. `tmux-ctl engine wake status` shows the same as `last heartbeat: <time> rc 0` (`none` until the first pass; `launchctl kickstart gui/$(id -u)/com.user.agent-board-engine-wake` runs one now). Do not migrate on anything else.
- [ ] **G2 (after `schedule migrate`).** `launchctl list | grep -E 'agent-board-(dream|discover|scout)'`. Expected: no output (count 0). Any line is a job still loaded beside its schedule row: `launchctl bootout gui/$(id -u)/<label>`. (`migrate` itself now keeps the plist and prints `cannot migrate <label>: still loaded` when a bootout fails.)
- [ ] **G3 (after migrate).** `tmux-ctl engine schedule run-now scout-poll` is not enough (it runs from a pane, where `TMUX_DASH_TMUX_ARGS` is set). Instead add a throwaway row due in a minute (`tmux-ctl engine schedule add gate --rule "every 1m" -- 'echo gate'`), run `launchctl kickstart gui/$(id -u)/com.user.agent-board-engine-wake` after it is due, then: `tmux -L agent-board list-windows -t '=agent-board-bg:' -F '#{window_name}'` and `ls ~/.local/state/agent-board/engine/sched/agent-board/gate-*.rc`. Expected: an rc file holding `0`, and `tmux list-sessions` on the default socket shows no `agent-board-bg`. Then `tmux-ctl engine schedule rm gate`.
- [ ] **G4.** The morning after: `tmux-ctl engine events --project agent-board | grep -c schedule_ran` is at least 3 (dream 03:30, scout-poll 06:00, discover 07:00), or each is a `schedule_skipped` with a usage reason.

### Usage tab statusLine (optional)

The Activity drawer's Usage tab reads context %, model, effort and the 5-hour and weekly plan-limit figures from Claude Code itself when a session runs the agent-board statusLine. Without it the tab falls back to figures re-derived from transcripts. The statusLine is a user-global setting, so the install does not write it; add it to `~/.claude/settings.json` yourself (back the file up first):

```json
"statusLine": {"type": "command", "command": "/Users/<you>/agent-board/claude/statusline/agent-board-statusline", "refreshInterval": 60}
```

Each session's status bar then shows a line like `Haiku 5.5 · ctx 4% · 5h 63%`, and the script stores Claude Code's payload per session in `<state_dir>/statusline/<session_id>.json` (`$TC_STATE`, else `${TMPDIR:-/tmp}/tmux-ctl-<uid>`). It never fails Claude Code: on any error it prints `agent-board` and exits 0. To remove it, delete the `statusLine` key; the stored files are scratch and can be deleted.

`refreshInterval` re-runs the script every 60 s while a session is idle, which keeps the stored payload fresh for the usage-gauges row under the prompt (cleared when the file is older than 5 minutes).

## Migrating from the global setup

Only for a machine that has the author's earlier install: agent-board hooks in `~/.claude/settings.json`, agent-board lines in `~/.tmux.conf`, and links in `~/.local/bin` and `~/.claude`. It is not needed for a fresh machine.

```zsh
./install.sh --migrate --dry-run     # read the plan first; nothing is written
./install.sh --migrate
```

`--migrate` runs the install, then retires the old setup. It changes only what it recognises as agent-board's:

| What | What `--migrate` does |
| --- | --- |
| the four agent-board hooks (`kill-guard.sh`, `bash-mirror.sh`, `artifact-register.sh`, `worktree-sweep.sh`) in `~/.claude/settings.json` | removes those entries, **only if the file round-trips exactly through JSON re-serialisation**. Otherwise it leaves `settings.json` untouched, prints the entries to remove by hand, and exits 1. When it does change the file, it first keeps a backup `settings.json.bak-YYYYMMDD`. Your own hooks, such as `superpowers-hook.sh` registrations, are left alone. |
| agent-board lines in `~/.tmux.conf` | strips the two hooks and the bindings `W`, `f` and `D` (which called tools in `~/.local/bin` that no longer exist). Backup `.tmux.conf.bak-YYYYMMDD` is kept. The rest of your file is left alone. |
| your **running** tmux server | not touched. `--migrate` prints the commands to run, `tmux set-hook -gu after-split-window; tmux set-hook -gu session-closed; tmux unbind W; tmux unbind f; tmux unbind D`, or you can restart tmux. |
| links in `~/.local/bin` (`claude-orchestrator`, `dev`, `tmux-*`, 10 in all) and `~/.claude` (`hooks/{bash-mirror,artifact-register,kill-guard,worktree-sweep}.sh`, `orchestrator.md`, `worker.md`) that point into this clone | removes them. A link that points elsewhere is kept. A link that `settings.json` or `~/.tmux.conf` still names, because that file could not be updated, is kept too. |
| `~/.claude/skills/tmux-orchestrator`, `~/.claude/skills/handoff`, `~/.claude/agents/effort-{low,medium,high,medium-full}.md` | moves them (never deletes) to `~/.local/state/agent-board/migrated-YYYYMMDD/`, because the agent-board plugin now ships them. A `handoff` that is a real directory rather than a link is kept, with a note. `--keep-agents` leaves the `effort-*` agents in `~/.claude/agents/`. |

Moving the `effort-*` agents means plain `claude` sessions outside agent-board no longer have them; use `--keep-agents` if you rely on them there.

More options: `--migrate-team-settings` also drops `env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` and `teammateMode` from `~/.claude/settings.json` (agent-board sets them itself, per session). `--repo DIR` treats `DIR` as the checkout.

**Until you migrate**, the tools keep using your own default tmux server instead of the dedicated `-L agent-board` server: `agent-board dev` and `agent-board dash` do so when `~/.tmux.conf` still contains agent-board's hook lines (`tmux-teammate-window` or `tmux-session-closed`) and no agent-board server is running. Which server that is: with `$TMUX` set (typed inside a tmux pane) they use the server that command was typed in; without it, tmux's default server. After `--migrate` has removed those lines, the next `agent-board dev` starts the dedicated server. Sessions left on your default server stay there; close and reopen them with `agent-board dev`.

## Upgrading

```zsh
cd ~/agent-board && git pull
agent-board dash stop && agent-board dash start     # only needed when board/ changed
```

Scripts, rules and the plugin take effect on their next run. Nothing needs re-linking: a new command in `bin/` is reached through `agent-board <command>` or the `PATH` the session sets.

## Uninstalling

```zsh
agent-board dash stop
./install.sh --uninstall
```

`--uninstall` removes `~/.local/bin/agent-board` if it links into this clone (a link into another checkout, or a plain file, is left alone and reported). Nothing else was installed, so nothing else needs undoing. The dedicated tmux server keeps running until its sessions are closed or you run `tmux -L agent-board kill-server`.

State you may want to delete: `~/.local/state/agent-board/` (ideas and handoffs: keep it if you want them), `~/.local/state/tmux-dash/` (board token, pids, logs) and `${TMPDIR:-/tmp}/tmux-ctl-$UID/` (runtime state).

## Remote access

Reach a dev lead from your phone through a Discord bot. One bot per project; only leads started by `claude-orchestrator` (`agent-board lead`) get the channel.

**Once.** Install Bun (`curl -fsSL https://bun.sh/install | bash`, which puts it at `~/.bun/bin/bun`) and the plugin: `claude plugin install discord@claude-plugins-official`. Check the plugin with `tmux-ctl discord status --project <name>` (`plugin: ok`).

**Per project.**

1. In the Discord Developer Portal create an application and add a bot to it. On the bot page turn on **Message Content Intent** (Privileged Gateway Intents), then copy the bot token. Every bot whose bridge runs needs this switch; a bot without it exits at login.
2. Invite the bot to a private server of yours (OAuth2 → URL Generator, scope `bot`). DMs work only when you share a server with the bot.
3. In the project's tmux session, pipe the token in; it is read from stdin, never from an argument, and never printed:

   ```zsh
   print -r -- "<token>" | tmux-ctl discord token          # inside the project's session
   print -r -- "<token>" | tmux-ctl discord token --project <name>   # outside tmux
   ```

   It is stored as `~/.local/state/agent-board/discord/<project>/.env` (mode 600), and `access.json` in the same folder gets `ackReaction: "👀"` when the key is missing or null (an empty value means you turned it off). It prints `discord: token saved for <project> (restart its lead: agent-board lead --continue, or Restart orchestrator on the board)`. A project name must match `^[A-Za-z0-9][A-Za-z0-9._-]*$`: a tmux session whose name starts with `_` or holds a space, `:` or non-ASCII characters never opts in (`tmux-ctl discord` refuses it).
4. Restart the lead (`agent-board lead --continue`, or Restart orchestrator on the board). A lead with a token starts with `--channels plugin:discord@claude-plugins-official` and `DISCORD_STATE_DIR` set to that folder, with the engine desk on or off, unless another live lead holds the bot (see Rules) or `TC_DISCORD=0`; the board shows `dc` on it. The engine desk is on for a project only when `TC_DESK` is not `0` (unset counts) and its `bridge.json` names a home channel (`tmux-ctl discord channel`, below). It changes what the bridge and the engine do with that channel (see the engine desk kill switch below), not whether the lead has the plugin.
5. DM the bot; it answers with a pairing code (the running lead's plugin answers it; the bridge does no pairing). In a terminal run `tmux-ctl discord pair <code>` (it prints `discord: paired <sender id>`), then `tmux-ctl discord policy allowlist`; `tmux-ctl discord deny <code>` drops a code. `allow <id>` and `remove <id>` edit the allowlist by hand. To skip the code, add your own Discord user id with `tmux-ctl discord allow <user id>` (inside the project's session; outside tmux add `--project <name>`), then run `tmux-ctl discord policy allowlist`. Access changes are yours, typed in a terminal: the lead never runs them. One exception: your own `/new-project` on the `agent-board` bot (below) allowlists your id, and only yours, in the new project's `access.json`, during that setup only. No Discord message text can trigger it, and the lead still never runs access commands.
6. `tmux-ctl discord status` shows these lines, in this order:

   ```
   token: set
   paired: <n> allowlisted
   policy: allowlist
   ack reaction: 👀
   held by: <session>:<window> pid <n>
   plugin: ok
   launcher: ok
   watch: loaded
   ```

   Other values: `token: missing`, `paired: none`, `policy: pairing`, `ack reaction: off`, `held by: nobody` (or `held by: another process pid <n>`), `plugin: missing`, `launcher: drift`, `watch: not loaded`. It never shows the token.

**Home channel and bridge** (the bot posts a live pinned board, a thread per spec and alerts into one channel of your server). The board is drawn from the engine database: a project that has never started the engine and never had a desk question has none.

1. In the Developer Portal OAuth2 invite, or in the channel's permissions, give the bot these eight permissions in the home channel: View, Send Messages, Send Messages in Threads, Create Public Threads, Pin Messages, Read Message History, Add Reactions, Attach Files. Set **Manage Messages** in the same place as Pin Messages: without it Discord's "pinned a message" notice stays after a `status` repost, and a ❓ you add is not removed. `/new-project` grants it neither in the channel it creates nor in the invite link for a pasted token (a spare bot has it from its own invite), so otherwise add it under Edit Channel → Permissions. `status` cannot check any of these.
2. Allowlist yourself first (step 5), then run `tmux-ctl discord channel <channel id>`. It writes `groups[<id>] = {"requireMention": false, "allowFrom": [every allowlisted id]}` into `access.json` and `{"channel": "<id>", "user": "<first allowlisted id>"}` into `bridge.json` (both mode 600), keeps every other key, and prints `channel: <id>`; when both files already hold exactly that it changes nothing and prints `channel: <id> (unchanged)`. With nobody allowlisted it exits 1 with `discord: pair or allow a user first`.
3. `tmux-ctl discord bridge install` runs `npm ci --omit=dev` in `tools/discord-bridge` (`install.sh` does it too). `tmux-ctl discord bridge start` starts `node tools/discord-bridge/bridge.js <dir>` in window `discord` of the project's hidden `<project>-bg` session, replacing a stale window; it prints `bridge: running (pid N)` and starts nothing when a bridge is already alive, and refuses with one line when the token, the channel or `tools/discord-bridge/node_modules` is missing. `bridge stop` sends TERM to the bridge and writes `bridge.stopped` (an empty file, mode 600, in the project's folder), so the board's keeper does not start it again; `tmux-ctl discord bridge start` typed by a person removes the marker and starts the bridge (the board passes `--keeper`, which prints `bridge: stopped by user (bridge.stopped)` and exits 0 while the marker exists). `TC_DISCORD_BRIDGE_DIR` points the install and the dependency check at another copy of the bridge folder.
4. `tmux-ctl discord status` then ends with three more lines: `channel: <id>` (or `channel: none`), `bridge: running (pid N)`, `bridge: stopped`, `bridge: stopped by user`, `bridge: no channel` or `bridge: deps missing`, and `outbox: <n> pending, <m> failed` (the files in `outbox/` and `outbox/failed/`; `0 pending, 0 failed` when the folders are absent). A growing count means the bridge is down or Discord refuses the posts.
5. `tmux-ctl discord audit [--since <ISO>]` prints the bridge's audit log as `<ts> <user> <action> <target> <result>` (`audit: none` when there is none).
6. Restart what is already running. The bridge and the engine decide about the engine desk when they start, so after you install or upgrade the desk restart the bridge (`tmux-ctl discord bridge stop`, then `tmux-ctl discord bridge start`); a running engine takes it at its next start. A lead takes the Discord plugin when it starts, so restart one that runs without it (`agent-board lead --continue`, or Restart orchestrator on the board); the engine's watchdog does that for an idle one while nobody holds the bot.

**Slash commands.** Only the `agent-board` bot has slash commands, so Discord lists each one once. A command acts on the project whose home channel you type it in, or whose channel's thread; you must be on that project's allowlist. In any other channel, and in a direct message, the answer is `Use this in a project's channel.` `/new-project` works in `#agent-board` only; `/source` and `/sources` are the scout's. While the bridge of `agent-board` is down, no slash command works in any channel; buttons, cards and typed messages go through each project's own bot and still do. When you upgrade from a version in which every bot had commands, restart the board and every project's bridge together: an old bridge keeps its commands listed until it restarts, and an old board sends its answers to the wrong bot.

**New project from the phone (`/new-project`).** It runs on the bot of the project named `agent-board`, in that project's home channel (`#agent-board`); elsewhere it answers `Use /new-project in #agent-board.` The board serves that bot whether or not the `agent-board` session is open, so the Mac only has to be on with the board running. The bot needs **Manage Channels** and the eight home-channel permissions on its role, server-wide: it grants those eight to the new bot, and Discord lets a bot grant only permissions it holds in the server. A grant in `#agent-board` alone is not enough.

`/new-project` opens a form: a name, a source (`new`, `clone` or `folder`) and a git URL or path. The bot posts one setup card and edits it as each step finishes (⏳ running, ✅ done, ❌ failed with its reason and a **Retry** button that reruns only that step):

1. **Project on disk**: `tmux-ctl project new <name> --init | --clone <url> | --dir <path>`. New and cloned repos go to `~/<name>` (a new one gets `git init -b main`); a clone uses the Mac's own git credentials.
2. **Bot**: the board takes the oldest spare bot (below), renames it to the project's name (when Discord refuses, it sets the server nickname, and the card says the bot's own name is still `spare-N`) and saves its token for the project. A spare whose token Discord rejects is marked `bad` and the next one is taken. With no spare left you finish from the phone: the card links the Developer Portal steps (New Application → Bot → turn on Message Content Intent → Reset Token). Discord has no API that creates a bot, so the phone's browser does it, captcha included, and **Paste token** on the card opens a private one-field form.
3. **Check**: the token against Discord (`token rejected` asks for it again) and the Message Content Intent flag; the card then shows an **Invite** link with the eight home-channel permissions (a pasted token's bot needs it).
4. **Joined**: the board checks every 10 s, for up to 30 minutes, that the new bot is in the server (`invite not accepted` after that). A spare is already in it.
5. **Channel**: the `agent-board` bot creates a private `#<name>`: hidden from everyone, visible to you, to the new bot (with the eight permissions) and to the `agent-board` bot. It goes into the category named `Bots` (in any case) when the server has one, else into the category `#agent-board` is in, else to the top level; when Discord does not let the `agent-board` bot create it in that category, it goes to the top level. When a channel of that name already exists the step fails with `channel exists`, and **Use #<name>** takes it with its present permissions (a public one stays public). If the new bot cannot see it and Discord refuses to grant access, give the bot access in Discord and press Retry. A private channel that neither bot can see is not found, so a second one of that name is made.
6. **Access**: your id is allowlisted (`tmux-ctl discord allow <id> --project <name>`), `policy allowlist`, and `channel <id>`; no pairing code.
7. **Start**: `tmux-ctl discord bridge start --project <name>`, then `tmux-ctl project start <name>`: the dev session and its lead, which posts `hello from <name>` in `#<name>`. The card ends with a link to the channel.

`/new-project <name>` puts an unfinished setup on a new card. A pasted token goes from the form to a mode-600 one-shot file under `~/.local/state/agent-board/discord/_shared/np-token/`, is piped into `tmux-ctl discord token --project <name>`, and the file is deleted; no token is in the setup state (`~/.local/state/agent-board/newproject/<name>.json`), an event, the audit log or a card. Names use letters, digits, `_` and `-` (no `.`: the dev session would get another name). The form refuses a name whose `discord/<name>` state dir, tmux session or (new, clone) `~/<name>` already exists, and a folder that is not its repo's top level or is named differently from the project.

**Spare bots.** A spare is a bot made and invited in advance, so that `/new-project` needs no Developer Portal. It has no channel, bridge or lead, so it stays offline. To top up, at the Mac, ask a lead for spare bots: the `agent-board:new-bot` skill drives the Developer Portal in Chrome, and you do each captcha and token yourself. A spare has Public Bot off, Message Content Intent on, and is invited with the eight home-channel permissions plus Manage Messages.

- `tmux-ctl discord spare add [<name>]` asks for the token without showing it (or reads it from stdin; it is never an argument). It checks with Discord that the token is valid, the intent is on and the bot is in the `agent-board` bot's server (so that bot must have connected once), and that no project or spare uses the bot already; a `bad` spare added again gets the new token. The spare is filed under `~/.local/state/agent-board/discord/_spare/<name>/` (folder mode 700, files 600). A name has lower-case letters, digits and `-`; the default is the next free `spare-N`.
- `tmux-ctl discord spare list` shows each spare's name and state (`ok`, `claimed` or `bad`) with the project or error, then `<n> left`. It never shows a token.
- `tmux-ctl discord spare release <name>` frees the `claimed` spare of an abandoned setup: it is `ok` again, with no project. It is refused for a spare that is not claimed, while that project's setup is on its **Bot** step, and when the project has saved the spare's token (that bot stays with the project).
- **Reminder.** With fewer than two left, the setup card ends with `Spare bots: <n> left, top up at the Mac`; with the engine desk on, the pinned board of `#agent-board` has the same line. Nothing pings.

**Files.** `tmux-ctl discord send [--thread <key>] [<file>…] [-m <text>]` posts files and/or text to the home channel (or to a spec thread with `--thread`); each path must exist and be readable, else it exits 1 and posts nothing. `tmux-ctl discord snap` posts a screenshot of the board's overview page. `snap` needs Google Chrome at `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` (or `TC_CHROME` pointing at another binary) and exits 1 with `snap: Chrome not found` without it. The bridge sends at most 10 files per post, each at most 25 MB; a bigger file is not attached and the post says `<name> too large (<size>)`. The queue report and the log of a failed test run are attached automatically. A failed run's command and the last 200 lines of its log are posted to Discord as-is, so a secret printed by a test reaches Discord.

Kill switches: `TC_DISCORD_BRIDGE=0` starts no bridge (`bridge start` prints `bridge: disabled (TC_DISCORD_BRIDGE=0)`); `TC_DISCORD_ALERTS=0` keeps notifier events out of the Discord feed; `TC_NOTIFY=0` still means macOS banners only.

`tmux-ctl discord forget` removes the project's token (the pairing in `access.json` stays). `TC_DISCORD=0` in the environment of `claude-orchestrator` turns the channel off.

**Engine desk kill switch.** The desk is on for a project with a home channel unless `TC_DESK=0`. With it on the bridge passes home-channel messages, desk button taps and the 🛑 ▶️ ⏭️ reactions to the engine. The engine acts on a command word (`status`, `queue`, `pause`, `resume`, `events <spec>`, `why <spec>`, `skip <spec>`, `reorder <spec> <position>`, `answer <spec> <option>`, `enqueue <spec path>`, `think <idea>`, `idea <text>`), an option word replying to a desk question card, a button tap or one of those reactions; any other text is the resident lead's. The resident lead has the Discord plugin and its reply tool with the desk on or off. A project with no home channel in `bridge.json` is never desk-on. `TC_DESK=0` keeps the earlier setup: a bridge that passes no home-channel message to the engine (it still reads them, for its liveness reactions and `last-user-message.json`), and an engine without the desk. The engine, the bridge and the board each read the variable for themselves, so set it for all of them:

- The engine and the bridge run in tmux windows: run `tmux -L agent-board set-environment -g TC_DESK 0` for the running server and add `export TC_DESK=0` to `~/.zshenv` for the next one, then restart the bridge (`tmux-ctl discord bridge stop`, then `tmux-ctl discord bridge start`) and, from a new shell, the board (`agent-board dash stop`, then `agent-board dash start`). A running engine takes it at its next start. A resident lead needs no restart.
- The engine watchdog's Discord rule does not depend on the desk. With it on or off it reconnects a lead whose Discord MCP server is disconnected (and restarts it once if that does not help), and restarts an idle lead that runs without the channel while its project has a token and nobody holds the bot.

To turn the desk back on, undo every place you set `TC_DESK=0`: remove the line from `~/.zshenv`, run `tmux -L agent-board set-environment -gu TC_DESK`, take the key out of any other place you added it, then restart the bridge and the board as above, and every lead started while `TC_DESK=0` was set (`agent-board lead --continue`, or Restart orchestrator on the board), all from a new shell (an old one still has the variable). Such a lead keeps `TC_DESK=0` until it restarts: its `tmux-ctl engine start` passes it to the engine, which then drops the desk's messages and button taps. A running engine takes the change at its next start.

**Rules.**

- Never put a token in `~/.claude/channels/discord/.env`: every session would then connect that bot. `tmux-ctl discord status` prints a warning line when that file exists; delete it.
- One live lead per project (the guard). A second lead on the same bot would fight the first one over the gateway, so `claude-orchestrator` looks for a live holder first (a Discord server process with `DISCORD_STATE_DIR` set to the project's folder and a live `claude` above it). When another lead holds the bot, the new lead starts without the channel and prints `discord: <project>'s bot is held by the lead in <session>:<window> (pid <n>); this lead starts without it` (`another process` when the pane is unknown). A holder in the same pane is a stale one from an in-place replacement, so that lead proceeds. The lead's own Bash commands do not see `DISCORD_STATE_DIR` or `DISCORD_BOT_TOKEN` (the plugin hook `discord-env-scrub.sh` unsets them for them), so a `claude` started from the lead's Bash tool never opens a second gateway session on that bot; still, never start a second lead for the same project. `status` shows the holder on its `held by:` line.
- Sessions without a token connect to a stub (see the launcher below), so `/mcp` shows discord connected with no tools. On a machine that has not run `claude-orchestrator` since the install they still print `plugin:discord:discord … Connection closed`: the stock server exits at once without a token.
- A failed discord start is cached by Claude Code for 15 minutes, for the whole machine (`~/.claude/mcp-needs-auth-cache.json`, key `plugin:discord:discord`). The plugin is enabled in user settings for every session, so a session without a token (a teammate, a worktree, another project) fails and re-arms the cache, and a lead that starts inside the window skips Discord and stays disconnected. Two things heal it: `claude-orchestrator` removes that one key before it starts a lead that has the channel, and the engine's watchdog reconnects a lead that is already running. A lead whose plugin is "not connected" can always be fixed by hand with `/mcp` → `plugin:discord:discord` → Reconnect.
- The plugin cannot be limited to leads: a second `--settings` replaces the first instead of merging, and a lead's `--settings` is copied onto its teammates' command lines. Instead no session fails. `claude-orchestrator` points every installed version of the plugin (`~/.claude/plugins/cache/claude-plugins-official/discord/<version>/.mcp.json`) at `discord-mcp-launch`, a copy of `claude/plugin/scripts/discord-mcp-launch` that runs the real server when a token exists (`DISCORD_BOT_TOKEN` in the environment, or in `$DISCORD_STATE_DIR/.env`) and `discord-mcp-stub.js` otherwise. The real server runs under node (`bun install --no-summary` in the plugin dir, then `node --experimental-strip-types server.ts`), because this Mac's proxy tunnels bun's Discord connection and keeps dropping its session; with node older than 22.6, or `TC_DISCORD_RUNTIME=bun`, it runs the stock `bun run --cwd <plugin> --shell=bun --silent start`. The stub is an MCP server that connects, offers no tools and exits when stdin closes (it runs under node when node exists, else bun). Nothing fails, so nothing is cached. The original `.mcp.json` is saved to `~/.claude/plugin-backups/discord/<version>/.mcp.json.bak-YYYYMMDD`; a plugin update (a new version directory with the stock launcher) is healed at the next lead start. The helper needs `jq`. `TC_DISCORD_LAUNCHER=0` turns the healing off. To heal now without starting a lead: `zsh -c 'source tools/lib/discord-launch.zsh && dc_ensure_launcher'` from the checkout.
- Replies longer than 2000 characters are split by the plugin (`textChunkLimit`); the lead keeps its replies short.

**Old watchdog job.** The engine's watchdog replaces the former `discord watch` reconnect job. On a machine that installed it, `tmux-ctl discord status` prints `watch: legacy job loaded, run tmux-ctl discord uninstall-watch`; that command boots out `com.user.agent-board-discord-watch` and deletes its plist, and is safe to run again.

**Coming from Telegram.** `tmux-ctl discord migrate` removes what the Telegram channel left on this machine: it boots out and deletes the Telegram watchdog's LaunchAgent and disables the Telegram plugin. It keeps the old Telegram token folders under `~/.local/state/agent-board/telegram/` for you to delete by hand, and it is safe to run again.

- The lead's own permission prompts reach the phone as buttons; the first answer, phone or terminal, wins.
- AskUserQuestion is not relayed: while you are remote a hook denies it. A resident lead asks as a numbered list in Discord with the reply tool, with the engine desk on or off. A resident lead counts you as remote while its remote marker (`remote/<session id>` in the state folder) exists, or when the bridge saw a message from you in the home channel within 12 h and you typed no newer prompt into the lead. The hook writes the marker when the lead tries AskUserQuestion and the last prompt it got came from Discord, and removes it when that prompt was a typed one; a teammate message or task notice that arrived after your prompt keeps it. A marker younger than 12 h counts for the whole machine: a peer session (not a lead, teammate or worker) that runs this hook is refused AskUserQuestion too, and the board posts the turn ends of other panes that have no Discord channel (not those of teammates or workers).
- A teammate's or worker's prompt is approved on your Discord reply `approve n` / `deny n`, through `tmux-ctl approve` (the one-time `Yes` or `No` only), with the engine desk on or off: `approve n` is not a desk command word, so it is the resident lead's. A bare `approve` or `deny` sent as a reply to a desk question card that offers that option answers the card, not a prompt. Peer sessions are not covered. While the bridge runs, the prompt also posts with two buttons: `Allow once` and `Deny`. There is never an always-allow button. Only users in `access.json` `allowFrom` can press them; anyone else gets `Not authorized.` A prompt too long for one post gets only `Deny`, and the full text is on the board. A press runs the same `approve` as the text reply, and the post is then edited to show the outcome (`✅ allowed by you`, `⛔ denied`, `⚠️ not pressed: …` when the press was refused, for example because the prompt changed, or `answered elsewhere`).
- Five reactions on the bot's messages control the queue, from allowlisted users only: ✅ and ❌ answer the lead's latest question as yes or no, 🛑 pauses the queue, ▶️ resumes it, and ⏭️ skips the running spec (it is recorded as `failed — skipped by the user`, and its branch is kept). The bridge marks each reaction it acts on with 👀. With the engine desk on, 🛑 ▶️ ⏭️ go to the engine, not to a lead: each is answered with a Confirm card and does nothing until you tap Confirm. ✅ and ❌, and every other button or command that types a line into the lead, need a Claude running in window `claude`: with none there the bot replies `no lead is running; not passed on: …` and the line is dropped, never kept for a later lead.
- `tmux-ctl approve <win> show` prints the tool and the `P:` lines of the prompt in window `<win>`, read-only. It exits 1 when there is no prompt or the prompt is ambiguous, and then no post is made. Every press, reaction and rejected click is written to `tmux-ctl discord audit`.

**At the office.** Keep the lid open and the Mac on mains power, and run `tmux-ctl awake on`.

**Remote Control** (Claude Code's own phone link) is not an alternative here for now: it is blocked until IT exempts `api.anthropic.com/v1/code/sessions/*` and `bridge.claudeusercontent.com` from the proxy.

### Idea threads

**Idea threads.** `think <idea>` in the home channel opens a Discord thread with its own Claude session (a thinker, rules in `claude/thinker.md`; a file `~/.config/agent-board/thinker.md` replaces them). You and the thinker settle a design there, it writes the spec and queues it for the engine. In the thread, `park`, `reopen`, `status` and `idea: <text>` are handled without a session; `regroup` runs the ideas round. At most 3 thinkers are active at once, and an idle one parks after an hour.

Switching it on needs the engine desk (a home channel, `TC_DESK` not `0`) and the engine running. After you upgrade the checkout, restart the bridge (`tmux-ctl discord bridge stop`, then `start`), let the engine take the new code at its next start, and restart the lead once (`agent-board lead --continue`, or Restart orchestrator on the board). The lead restart matters: at that start the lead patches the Discord plugin's `server.ts` so that it drops messages of idea threads, and a lead already running keeps the old plugin, so it would answer them too. `TC_DISCORD_LAUNCHER=0` turns this patch off.

**When the patch no longer fits** (a plugin update changed the gate line), the lead starts anyway and prints `discord: plugin <version>: the gate line was found <n> times, not patched; the lead may answer idea threads`. The file is left untouched, and the only guard left is the lead's own rule, so treat a second answer in a thread as this. To fix it, update the anchor `_DCL_GATE_ANCHOR` in `tools/lib/discord-launch.zsh` to the new line of `async function gate(` in `~/.claude/plugins/cache/claude-plugins-official/discord/<version>/server.ts`, then run `zsh -c 'source tools/lib/discord-launch.zsh && dc_ensure_gate_patch'` from the checkout and restart the lead. The unpatched file is backed up to `~/.claude/plugin-backups/discord/<version>/server.ts.bak-YYYYMMDD`.

**What a thinker loads.** It starts trimmed: the `skillOverrides` list in `claude/thinker-settings.json` is static and bundled skills are off, so a skill you add to your own skills later stays on in thinkers until it is listed there. Every plugin in the user settings' `enabledPlugins` is turned off except superpowers, but plugins enabled in a project's own settings are not turned off. A thinker's helpers are expected to start with the same trims (no Chrome, Artifact or Workflow); this has not been tested.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `./install.sh --check` prints `MISSING …` | install that tool (see §1) and re-run. For `claude`, upgrade Claude Code to 2.1.303 or newer. |
| `would repoint ~/.local/bin/agent-board … (another checkout; run with --force-relink)` | the link points into a different clone. Re-run with `--force-relink` if you mean to switch. |
| `agent-board: command not found` after install | `~/.local/bin` is not on your `PATH`; add it and open a new shell. |
| `agent-board dash` says `failed to start — see ~/.local/state/tmux-dash/*.log` | `ttyd` is missing (on `PATH`, or `TTYD_BIN`), or port 7700/7701 is taken. Read `ttyd.log` / `server.log`; change ports with `TMUX_DASH_PORT` / `TMUX_DASH_TTYD_PORT`. |
| Board loads but terminals are blank | ttyd not running (`agent-board dash status`), or the board and ttyd look at different tmux servers. `TMUX_DASH_TMUX_ARGS` must be the same for both; `agent-board dash` passes it to both. |
| `tmux-ctl: not inside tmux` | `tmux-ctl` only works from a pane inside tmux. |
| `tmux-ctl list` (or a red banner on the board) says `tmux server cwd is gone (…)` | the tmux server was started from a folder that was later deleted, and new panes start there whatever `-c` says. Close your projects, run the `tmux -S <socket> kill-server` the line names, then reopen each project with `agent-board dev`, which starts the server from `~`. Use the `(cd ~ && …)` form in `~/.zshrc` (Things to know). |
| `tmux-ctl run` fails with `jq: command not found` | install jq. |
| Teammates open as split panes, not `✦ name` windows | the `after-split-window` hook is not loaded: you are on a server that doesn't load the config in `config/` (for instance your own default server, see [Migrating](#migrating-from-the-global-setup)). `tmux -L agent-board show-hooks -g` lists it on the right server. |
| A teammate window dies right after it spawns | the folder isn't trusted yet. Run `claude` there once and accept the trust prompt. |
| The lead has no agent team, or `/hooks` shows no agent-board hooks | the Claude was not started by `claude-orchestrator` (or by `tmux-ctl agent`), so it lacks `--settings` and `--plugin-dir`. Restart the lead from the board (Restart orchestrator). |
| `tmux-ctl feed` is empty | the commands came from a Claude that was not started by agent-board. |
| Usage tab says it is indexing, or shows $0 | the first pass over `~/.claude/projects` takes a while on a large history; costs appear as it proceeds. A model missing from `board/prices.json` shows as *unpriced*. |
| `claude-orchestrator: … missing, starting plain claude` | the rules file `claude/orchestrator.md` is missing from the clone (or a `~/.config/agent-board/orchestrator.md` override is unreadable). |

## Linux notes

Untested. Known differences:

- `agent-board dash` with no argument calls macOS `open`. Run `agent-board dash start` and open the printed URL.
- `${TMPDIR}` is usually unset on Linux, so runtime state goes to `/tmp/tmux-ctl-$UID/`.
