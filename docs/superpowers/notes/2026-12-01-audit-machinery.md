# audit-machinery: what runs around agent-board's Claude agents (2026-11-30)

Read-only audit. Paths are under `~/agent-board` unless they start with `~`. "(inferred)" marks anything I did not read or observe.
Kinds: **L** resident lead · **T** teammate · **W** worker (`tmux-ctl agent`) · **D** desk on-demand lead · **E** engine job · **All** every Claude session.
Sizes: ms = median of 15 runs of the script against a sample payload with a scratch state dir; "tok" ≈ bytes/4 (inferred).

**Incident to know about (mine).** My `tmux -L agent-board show-environment -g | grep CLAUDE` printed the value of `CLAUDE_CODE_MESSAGING_TOKEN` (an old session's, held in the tmux server's global environment) into my own tool output. The value is not in this report and I used it nowhere. It is a symptom of finding F4 below.

## Headline findings
- **F3 (failure 3):** `orchestrator.md:119` tells whoever gets `[Engine] queue finished` to "leave queue mode and run the ideas steps". Event log: `queue_finished` 12:13:13 (typed to the lead: line seq 1274 in `agent-board.lead.jsonl`, delivery cursor past it) → L3 asked an ideas-round question 12:14:45 → spec approved 12:46:28 → wrap 13:00:24 → note 13:01:15 → desk marked L3 `done` 13:01:25 → L3 window released only at 20:30:00. L4 waited 11.4 h; L6 had waited 11.8 h and was still queued when read. (The brief says 16 h; these are the figures in `lead_asks`.)
- **F4 (failure 4):** the whole `agent-board` tmux server (pid 18085, started 11-23) carries a Claude session's environment globally: `CLAUDECODE=1`, `CLAUDE_CODE_CHILD_SESSION=1`, `CLAUDE_CODE_SESSION_ID`, a messaging token, and `AGENT_BOARD_LEAD=1`. So new panes inherit them: the live overseer process shows `AGENT_BOARD_LEAD=1 TC_ROLE=overseer` (its launcher unsets the CLAUDE ones, not this one; it loads no plugin, so no plugin hook runs there).
- **None of the four watchers watches an idle, non-queue lead or the desk's ask queue.**

## Q1. Hooks, daemons, commands

### Plugin hooks (`claude/plugin/hooks/hooks.json`; load in every session started with `--plugin-dir`: L, D, W, E; T inherit (inferred); not the overseer, `claude-overseer:2-5`)
| name | what it does | fires in | cost | verdict | reason (evidence) |
|---|---|---|---|---|---|
| context-inject.sh (SessionStart) | injects shared context file | All in tmux | ≤8 KB ≈2K tok | keep | only way every agent gets project facts (`context-inject.sh:19-46`) |
| discord-env-scrub.sh (SessionStart) | unsets bot vars in lead's Bash shells | L with channel | small | keep only if resident lead holds the plugin, else delete | desk-on leads get no `DISCORD_STATE_DIR` (`bin/claude-orchestrator:41-45`) |
| context-recall.sh (UserPromptSubmit) | archived context matching paths in first prompt | All in tmux | 115 ms; ≤4 KB once | merge with context-recall-file | same store, same output, two scripts (`context-recall.sh:1-6`, `context-recall-file.sh:1-8`) |
| context-recall-file.sh (Post Read/Edit/Write/Grep/Glob) | same, per touched path | All in tmux | **143 ms sync per file tool call**; ≤4 KB per path | merge; rewrite cheaper | 3 tmux calls + python + git every call (`:11-35`); the once-per-path check comes after them (`:51`) |
| engine-hold.sh (Pre `*`) | approval holds for engine jobs | runs in All, acts in E | 16 ms every tool call | move into engine | no-op unless `ENGINE_JOB` (`:5`); register it in the engine job's launch settings only |
| kill-guard.sh (Pre Bash) + mod kill-guard | blocks pkill/killall that would hit Claude | All | **72 ms** just to defer | keep the mod, delete the script | script exits when the mod's marker exists (`:11-15`); 7 live markers seen |
| agent-name-guard.sh (Pre Agent) | denies unnamed/fork/remote agents | meant L, D; also any plugin session that inherited the leaked var, e.g. workers (inferred) | not timed | keep | gate is only `AGENT_BOARD_LEAD` (`:7`), see F4 |
| plan-handoff-guard.sh (Pre AskUserQuestion) | denies the "Execution" handoff question | All | not timed | merge (keep one of two guards) | contradicts superpowers' guard, see C2 |
| remote-ask-guard.sh (Pre AskUserQuestion), 256 lines | denies dialogs nobody can answer; 5 branches (teammate, desk lead, 3 remote cases) | All | not timed | rewrite | new design needs: T/W/E deny, lead asks one way; marker/transcript scraping (`:112-239`) goes away |
| remote-marker.sh | remote marker on prompt | **nowhere** | 58 lines | delete | "NOT REGISTERED" in its own header (`:11`), absent from hooks.json |
| bash-mirror.sh (Post + PostFailure Bash) + mod bash-mirror | copies each Bash call to `feed-*.log` | All in tmux | 64 ms async per Bash call | delete both | board no longer shows the feed; only reader is `tmux-ctl feed` (`orchestrator.md:240`; no `feed-` reader in `board/*.py` besides unrelated `feed-state`) |
| worktree-sweep.sh (Post Bash) | detached sweep after merge/pull/branch -d | All | 63 ms async per Bash call | move into engine | engine does merges; a 04:00 launchd sweep also exists |
| artifact-register.sh (Post Write/Edit/Artifact/Docs) + mod | board artifact manifest; handoff skill reads session id from it | All | async | merge into one (script or mod) | script defers to mod only for Write/Edit (`:65-68`) |
| handoff-arm.sh (Post Write/Edit) | arms Stop guard when lead writes a handoff doc | L, D | not timed (~2 jq + ps, handoff path only past `:19-24`) | keep until engine owns restarts | added for failure 1 (run-watch spec §a) |
| shutdown-record.sh (Post SendMessage) | records shutdown_request targets | All (read by L) | not timed | keep, merge with lead-stop-guard | data for `lead-stop-guard.sh:22-31` |
| spec-boundary-nudge.sh (Post TaskUpdate) | "hand off now" at spec boundary | All; useful in L queue mode | not timed | move into engine | engine already knows `spec_done`; nudge reads `~/.claude/tasks` (`:20-37`) |
| teammate-remind.sh (Post `*`, Stop) | tells lead a teammate stopped silently | L, D | **23 ms every tool call**; 73 ms when due (reads whole 3.6 MB transcript, ≤1/min) | keep Stop only, or move into engine watchdog | `:18-37`, `:63-76` |
| teammate-stop.sh (Stop) | writes teammate status file | T | 29 ms (lead no-op) | keep | source for teammate-remind and `tmux-ctl teammates` |
| lead-stop-guard.sh (Stop) | blocks lead stop with pending shutdown/relay | L, D | 43 ms | keep | gives up after 3 identical blocks (`:39-41`) |
| mod agent-status | busy/ready/needs-you file per session | All | in-process; spawns `mv` per write | keep (watchdog's input) | `ready` ignores teammates: main agent only (`agent-status.js:136-152`), see F3 |
| mod team-band | "who needs you" line | L | in-process, 2 s poll | keep (optional) | UI only |
| mod usage-gauges | limits/cost under prompt | All | in-process, 10 s poll | merge with statusline | same data as `claude/statusline/agent-board-statusline:25-33` |
| discord-mcp-launch + stub | runs the Discord MCP server or a stub | All (plugin runs everywhere) | process | keep if lead holds the plugin | works around the 15-min failure cache (`discord-mcp-launch:3-5`) |

### User-level hooks (`~/.claude/settings.json`, files symlinked into `claude/hooks/`) and other plugins
| name | what | fires in | cost | verdict | reason |
|---|---|---|---|---|---|
| task-observer-session-start.sh | observer status line | All (workers get exemption) | ≈150 tok | keep (guidance auditor's call) | `:10-13` exempts `TC_ROLE=worker` only |
| revise-claude-md-nudge.py (Stop) | after 40 tool uses, blocks the stop to run revise-claude-md and "ask the user" | All except W (and the overseer, which skips user settings), **including T and D** | 63 ms per stop | delete (or restrict to hand-driven sessions) | `:42-57`; `CLAUDE_MD_REVISE_HOOK` unset in my teammate shell; desk start vars lack it (`lead_tmux.js:89-90`) |
| superpowers-hook.sh → stop-wait-guard | blocks "waiting" endings | All | 33 ms per stop | delete | arms only after `executing-plans` (plugin `stop-wait-guard.sh:28-30,109`); house flow is SDD, so it does not arm (inferred) |
| superpowers-hook.sh → stop-revalidate-user-gates | blocks completion without gate evidence | All | 77 ms per stop | delete unless user gates are used | trace log: 1,997 entries, 0 `block` |
| superpowers-hook.sh → post-task-complete-revalidate (Post TaskUpdate) | forces evidence on gate close | All | not timed | same as above | trace log: 256 parsed, 0 `block` |
| context-size-guard.sh (UserPromptSubmit, Stop, Post SendMessage/Agent) | warns past 300K | All | 123 ms | keep (move threshold action to engine) | only automatic handoff trigger besides spec boundary |
| spawn-record.sh (Post Agent, async) | `spawns.jsonl` for metrics | L, D | async | keep, fix | reads only the project routing file (`:16`); 734 of 1,569 rows have `tier: null` (interiors has only the user-level file) |
| superpowers session-start | injects using-superpowers + routing | All | ≈1.3–1.8K tok | keep | plugin |
| superpowers pre-taskcreate-model-tier / pre-agent-model-routing | enforce tiers | All | not timed | keep | they do block (trace: 14 tier, 10 routing blocks) |
| superpowers pre-taskcreate-commit-strategy | at-end commit rule | All | not timed | keep (dormant) | acts only with `workflow.json` |
| superpowers pre-askuser-handoff-guard | *requires* the two-option handoff question | All | not timed | disable one side | C2; trace: 5 not-armed, 0 block |
| claude-security guard (third party, Pre Bash) | guards its own agents | All | 22 ms per Bash | out of scope | `hooks.sh guard` |

### launchd jobs (`~/Library/LaunchAgents`). dream / discover / scout-* plists no longer exist: `engine/lib/engine/launchd.js:15-19` migrated them to engine schedules (5 active rows read from a copy of the db).
| job (all host-level; no session loads them, no token cost) | what it does, which sessions it touches | verdict | reason |
|---|---|---|---|
| agent-board-discord-watch (60 s) | reconnects a lead's Discord MCP; restarts bot-less leads | delete | desk-on never restarts (`tools/discord_watch.py:9-11`) and desk leads take no channel; log and state last written 11-20. Interim caveat: the interiors lead (pid 19313) still has `--channels` |
| agent-board-restore (60 s) | tmux snapshot; restore after reboot | keep, later move into engine | `board/restore.py:600-640` |
| agent-board-engine-wake (900 s) | runs due engine schedules | keep | the model for the rest |
| agent-board-analytics (Mon 09:00) | `metrics weekly` | move into engine schedule | only job not migrated (`board/analytics_schedule.py:94`) |
| agent-worktree-sweep (04:00) | sweep merged worktrees | move into engine schedule | duplicates the hook |
| task-observer-review (M/W/F), claude-md-monthly-report | headless Claude reviews | keep (not agent-board) | ran 11-30 09:08 and 11-01 |

### Long-running processes
| process (host-level) | what it does, which sessions it touches | verdict | reason |
|---|---|---|---|
| `board/server.py` (1,494 lines) | web UI **plus** overview loop that drives watch, notify, Discord feed/dialogs/controls/ops, engine-line typing, lead-state | split: UI stays, control loop moves into engine | watchers and permission relay die with the web server (`server.py:240-243,757-760,787-797`); typed lines queue in memory (`artifacts.py:230`) |
| `board/watch.py` | night + run + stall watch + usage hold | move into engine | one watchdog is the stated direction |
| `board/notify.py` | events → banner/Discord | merge into engine watchdog | `lead_idle` is card-only outside queue mode (`watch.py:233`, comment in `observe`) |
| `board/lead_state.py` + bridge `lib/liveness.js` | liveness reaction | rewrite (engine writes it) | with desk on reports `down / bot not held` forever (`lead_state.py:37-45`; live file read) and the bridge suppresses it (`bridge.js:506`) |
| `board/engine_lines.py` | types engine lines into lead pane | move into engine | engine → file → board → tmux is 3 hops |
| discord bridge ×3 | transport per project + ops | keep transport, merge ops/desk logic into engine | interiors bridge pid 19694 up since 11-23, so older code than `bridge.js` of 11-29 (inferred) |
| `engine start` (per project) | queue, locks, merges, job watchdog, stale waits, holds, schedules, reports | keep | `core.js:44-52,388-439,842-858` |
| engine desk (`lib/desk/`) | on-demand leads, message routing | retire lifecycle/lead_tmux/lead; keep `match.js`, `actions.js`, cards; drop model reader `read.js` | direction is a resident lead and no model in engine |
| overseer Claude (`tmux-overseer`, `claude-overseer`) | read-only cross-project Claude | delete | `engine status` + resident lead cover it; it is recreated on each overview build (`bin/tmux-overseer:6-8`). It is also the ops-bot chat in #command-center (`claude-overseer:10-12`), so move that first |
| stray test engine pid 85743 | fake-backend engine from a scratchpad, up since 11-25 | stop (user/lead decision; I did not) | `--backend fake --script /var/folders/…/T/eng-…` |
| tmux hooks: tmux-teammate-window, tmux-session-closed | teammate windows; state cleanup | keep | `config/tmux.conf` set-hooks |

### tmux-ctl subcommands (`bin/tmux-ctl`, 881 lines; cost: process only, no tokens unless output is read)
Caller/target kinds below come from the code's guards; "who calls it" where there is no guard is inferred from the rules and callers.
| subcommands | what | called by → acts on | verdict | reason |
|---|---|---|---|---|
| list, read, send, keys, new | see and type into shell windows | L, D, T, W → windows | keep | `keys` refuses worker windows (`:520-525`) |
| tell, agents, teammates | message and list agents | L → W, T | keep, merge `agents` + `teammates` | two listings (`:406`) |
| run | run a command in a lane, record it | L, T, W → `<project>-bg` | keep; suite runs become an engine chore | own lock and run record (`:430`); engine has a separate test lock |
| agent | start a worker | L, engine → W, E | keep, add env scrub | launch line `:606` unsets nothing |
| approve, dialog | read and press dialogs | board, L → any pane | keep one key-pressing primitive (`dialog`) | `:527-533`, `tools/lib/dialog.zsh` |
| wait-gone | wait for or kill teammate windows | L → T | keep | `:686` |
| handoff-mark, relay, lead-restart | arm, relay, restart a lead | L; `/lead` and discord_watch → L | merge into one engine-owned restart | `:726-793`; two paths `relay.py:203,350` |
| overview | one line per project | overseer, user | merge into `engine status` | `:794` |
| artifact, idea, context | board manifest, ideas, shared context | L (context search: all agents) | keep (chores) | `:648-685` |
| feed | tail the mirrored Bash log | L | delete | see bash-mirror |
| _done, _append, _relay_failed | internal | shell windows, relay | keep (internal) | `:487-501` |
| context dream*, discover, scout, improve, metrics | nightly and metric chores | engine schedule, L | keep as engine chores | — |
| `context dream-schedule`, `discover schedule`, `scout schedule`, `metrics schedule` | install launchd jobs | user | delete | replaced by `engine schedule` |
| awake | caffeinate hold | L, engine | move into engine | `tools/lib/awake.zsh`; L3 and L4 notes leave it ON by hand |
| discord, gauth, project, registry, engine | bridge, re-auth, new project, plans, engine CLI | L, D, board, engine | keep (`discord watch` goes with its job) | — |

### Board helper modules
| modules | verdict | reason |
|---|---|---|
| discord_feed/ops/digest/ticker/controls/dialogs/ideas/merge/send, analytics_post, discover_post, dream_discord, scout_post, newproject | one "Discord outbound" module owned by engine | all end in the same outbox |
| usage, metrics*, ctxsize | keep; engine calls them | see group (d) |
| context, ideas, dream, discover, scout*, improve*, gitlab_sync, gauth, worktree_safety, overview, planview, activity, taskwin* | keep (not hooks; out of the refactor's critical path) | not audited line by line |

### What the engine already covers
Queue and lead turns, test lock (`locks.js`), integrate/PR watch (`integrate.js`), per-job watchdog (heartbeat 120 s, tool limit, no-progress nudge at 900 s then fail, needs-you park, report grace: `core.js:44-52,388-439`), stale-wait reminders (`core.js:842-858`), usage pause, approval holds, schedules, morning report, desk commands status/queue/events/why/pause/resume/skip/reorder/enqueue/idea/lead (`desk/schema.js:7-19`).
**Not covered:** any watch of a non-engine lead or teammate; lead restart; no `cancel` for a lead ask; CLI `engine status` lists specs only (`cli.js:245-300`) and desk status shows just the active ask, not queued ones (`desk/actions.js:37-50`); `why` answers only spec waits (`:64-68`).

## Q3. The four failures
| failure | let it happen | failed to catch it |
|---|---|---|
| 1 (11-24, handoff, no relay, 17 min) | arming depended on the model running `handoff-mark` (fixed since by handoff-arm, run-watch spec §a). **Still open:** `relay` removes the mark as soon as it is *scheduled* (`tmux-ctl:758-762`); if relay gives up after 120 s (`relay.py:34,209`) only a file and a tmux message result (`tmux-ctl:487-496`), nothing reads the file. That happened too: `relay-failed-agent-board.txt` 11-24 01:24 "the lead is still busy" | stall watch did not exist (11-26) and needs a spinner anyway; only `lead_idle` (15 min, posted only in queue mode) could see it (whether it fired: not recorded in what I read) |
| 2 (compound `engine signal` denied) | allow rule matches the bare command only; `orchestrator.md:115` does not say "run it alone". The lesson exists only in the **archive** (`agent-board.archive.md:151,168`, archived 11-29 and 11-30), so no session gets it at start | no hook inspects the command; watchers do not look at denials |
| 3 (L3 kept working; /exit lost) | C1 above. Desk calls a spec lead "idle" from status `ready` ≥600 s (`lifecycle.js:262-263`) although its own comment says a lead at its prompt may be waiting on a teammate (`:258-259`; guard applied to free-form asks only). `/exit` is sent once (`lead_tmux.js:120-126`) and the ask is marked done without checking it worked (`lifecycle.js:274-278`). `/exit` path inferred: a respawn would have freed the pane at once | night watch + run watch: only queue-mode projects (`watch.py:233`, `overview.py:203-206,527-529`), and L3 had been told to leave queue mode. Stall watch: only a spinner with a flat token count (`watch.py:492`). Liveness: suppressed with desk on. Engine: `lead_blocked` card posted once per ask, never repeated (`lifecycle.js:189-193`); stale-wait covers specs `awaiting_you` only |
| 4 (desk leads, no transcript) | F4: polluted tmux server env; `claude-orchestrator` and the desk launch line (`lead_tmux.js:89-93`) do not unset it, while `claude-overseer:7-8`, `dream.py:44` and `desk/read.js:19-20` do. The overseer's launcher already says why: inherited, "it would switch transcripts off" (`claude-overseer:7`). Observed: L1, L2 have transcripts; no transcript for L3, L4, L5; live L5 process carries `CLAUDE_CODE_CHILD_SESSION=1`. Caveat: the interiors lead carries it too and *does* have a transcript, so the variable alone is not proven to be the whole cause (version difference, inferred) | nothing checks that a lead is writing a transcript |

## Q4. Per-tool-call overhead in a lead session
| event | synchronous hooks (ms) | async | mods (not timed) |
|---|---|---|---|
| each **Bash** call | engine-hold 16 + kill-guard 72 + claude-security 22 (Pre) + teammate-remind 23, or 73 when due (Post) = **133–183 ms summed**; ≈95 ms wall if same-event hooks run in parallel (inferred) | bash-mirror 64, worktree-sweep 63 | kill-guard, bash-mirror (spawns `sh`), agent-status (spawns `mv`) |
| each Read/Grep/Glob | 16 + 143 + 23 ≈ **182 ms** | — | agent-status |
| each Edit/Write | the above + handoff-arm | artifact-register | agent-status, artifact-register |
| each prompt | context-size-guard 123, context-recall 115 | — | — |
| each stop (7 hooks) | lead-stop-guard 43, teammate-stop 29, teammate-remind ~23, size guard ~123, revise nudge 63, revalidate 77, wait-guard 33 ≈ **390 ms summed** | — | — |

Deleting bash-mirror and the kill-guard script, scoping engine-hold to engine jobs, and dropping teammate-remind from PostToolUse removes about 110 ms of synchronous and 130 ms of background work per Bash call. superpowers and user settings add no Bash hooks. Timings were taken under load on this machine; max values reached 320–500 ms.

## Overlaps (and who should own each)
**(a) Watching for stalls:** night watch, run watch, stall watch, standstill, usage hold (`watch.py`) · notifier `lead_idle/stuck/failing` (`notify.py`, `overview.py:178-199`) · engine job watchdog + stale waits · desk START_S/IDLE_S/NOTE_S · liveness · discord_watch · teammate-remind/stop · lead-stop-guard · superpowers stop-wait-guard.
→ **Owner: one engine watchdog** over every Claude pane (input: agent-status files, plus child/teammate liveness). Keep only lead-stop-guard in-session.

**(b) Restarting / handing off a lead:** handoff skill + `handoff-mark` + handoff-arm + lead-stop-guard + `relay` · spec-boundary-nudge · context-size-guard · `lead-restart` (Discord `/lead`, discord_watch) · restore after reboot · desk start/close · overseer ensure · stall watch Escape · "run `engine start` once".
→ **Owner: engine** (one `lead restart [--doc|--resume]` that holds the "pending" mark until the successor is confirmed and verifies the old process is gone). The lead only writes the doc.

**(c) Posting to Discord:** plugin `reply` · `tmux-ctl discord send/merge-request/snap` · feed card · notifier/watch alerts · ops + digest + ticker · dialogs · ideas/merge/analytics/discover/dream/scout posts · desk cards · stale waits · discord_watch · newproject.
→ **Owner: engine outbound queue → bridge** for all machine messages; the lead's own `reply`/send for conversation only.

**(d) Metrics / usage:** statusline tap · usage-gauges mod · `usage.py` sqlite · context-size-guard/ctxsize · spawn-record · `metrics.py` run/task logs (written by lead and engine) · engine token budgets and 85 % schedule guard · watch pace/hold · digest/ticker/overview spend · artifact-register.
→ **Owner: engine** records runs/tasks; one usage reader (statusline tap + `usage.py`) feeds everyone.

**(e) Permission prompts / questions:** discord_dialogs → `tmux-ctl dialog press` · `tmux-ctl approve` · bridge `prompt` op (dead: `discord_controls.py:150`) · engine-hold · engine needs-you park · desk confirm cards · `engine ask --lead` · merge approval · remote-ask-guard · agent-status/team-band · plain-text Needs-you.
→ **Owner: engine** (one question table, one answer path; `dialog press` as its only actuator). Delete `approve`'s separate policy and the bridge `prompt` op.

## Conflicts
- **C1** `orchestrator.md:119` "Then leave queue mode and run the ideas steps" ⟷ `desk/lifecycle.js:31` "wrap up: your ask is done … then stop" and brief `:49-51`.
- **C2** superpowers `pre-askuser-handoff-guard:6-20,28` blocks anything but "Subagent-Driven (this session) / Parallel Session" ⟷ `plan-handoff-guard.sh:21-25` "Do not call AskUserQuestion for the execution choice in any form".
- **C3** `claude-orchestrator:7-8` "this process only, never the tmux session environment, so teammates, tmux-ctl agent workers and the overseer do not inherit it" ⟷ live tmux global env has `AGENT_BOARD_LEAD=1`. Every lead-gated hook, and the variable half of relay's lead check (`tmux-ctl:744`; it also checks the window name), can pass elsewhere.
- **C4** `revise-claude-md-nudge.py:50-55` "ask the user before editing" ⟷ `worker.md:7` "The user is not watching your window" and the desk brief "nobody at this window" (`lifecycle.js:42`).
- **C5** `lead_state.py:44` "nobody holds the bot" = down ⟷ desk design: no lead holds the bot (`claude-orchestrator:41-45`).
- **C6** `orchestrator.md:272` "`[Watch]` is the night watch … (queue mode only)" ⟷ `watch.py:439-441` stall watch runs "queue mode or not" (it interrupts only in queue mode).
- **C7** `remote-ask-guard.sh:234-235` tells a desk-on resident lead to write plain text, decided from `bridge.json` alone ⟷ the interiors lead, started before the desk with `--channels`, has a reply tool (inferred).

## Top 5 recommendations
1. **One engine watchdog covering leads and teammates**, in the engine not the web server: idle-with-live-teammates is not idle; a close must be verified (retry, then kill by PID) before an ask is done; a blocked or queued ask is re-posted on a timer and shown in `status`/`why`. Retire the desk lifecycle with it.
2. **Fix the environment at the root:** `unset CLAUDECODE CLAUDE_CODE_* AGENT_BOARD_LEAD` before every tmux server start and in `claude-orchestrator`, `tmux-ctl agent` and the relay line; then the user restarts the `agent-board` tmux server (it ends every session, so pick the moment). Add a watchdog check "lead has a transcript". Treat the leaked messaging token as exposed.
3. **One engine-owned lead restart** replacing relay, lead-restart, discord_watch repair and desk start/close; the pending mark clears only when the successor is up, and a failed relay re-arms it and posts.
4. **Delete or scope dead and duplicate hooks:** bash-mirror (script and mod), kill-guard script, remote-marker, revise nudge, stop-wait-guard (and the gate re-checks if gates are unused), one of the two handoff-question guards, discord-watch job; engine-hold only in engine jobs.
5. **Make rules that matter mechanical:** engine instructions to a lead must come with the lead's role (a resident lead gets "queue finished"; nothing else is told to start new work), and answers to `engine signal` should arrive through the engine's user channel; until then `orchestrator.md:115` must say "run it alone" (do not leave it in the archive).

## Method and limits
Commands: read of `hooks.json`, every plugin and user hook script (artifact-register read in two parts), `bin/tmux-ctl` in full, `watch.py`, desk `lifecycle.js`/`lead_tmux.js`/`lead.js`, parts of `core.js`, `cli.js`, `relay.py`, `server.py`; `plutil`, `launchctl list`, `ps`, read-only `tmux show-environment/list-windows`; sqlite queries on a **copy** of the engine db in my scratchpad; hook timing with `TC_STATE`, `HOME` (nudge) and trace paths pointed at my scratchpad. No tmux-ctl or engine command was run; no git writes. I wrote only this report and scratch files; a search of the real state dirs and the gate trace log for the timing runs' fake session id found nothing.
Not read in depth: scout/improve/dream/discover internals, bridge JS beyond cited lines, mods' bodies beyond cited lines. Specs for the stall and night watches were taken from code headers.
Aside (interiors repo): untracked `.claude/settings.json` holds `{"ask": ["Bash(touch probe)"]}`, which looks like a leftover probe.

Context learned:
- Map: agent-board hooks live in `claude/plugin/hooks/hooks.json` (+ `claude/plugin/mods/`), user hooks in `~/.claude/settings.json` symlinked to `claude/hooks/`; dream/discover/scout run as engine schedules, not launchd (files: claude/plugin/hooks/hooks.json, engine/lib/engine/launchd.js)
- Gotchas: the `agent-board` tmux server's global env carries Claude session variables and `AGENT_BOARD_LEAD=1`; do not run `show-environment` unfiltered, it prints a token (files: bin/claude-orchestrator, bin/claude-overseer)
