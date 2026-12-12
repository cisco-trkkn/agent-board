# S1 part c: deletions and replays Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish S1. Delete every watcher and restart path the engine replaces. Replay the four §7 regressions and the hung bg-lane run on a scratch tmux server. Land the hold that keeps the turn and the `leadOnly` tasks. Prove every suite green on the whole branch.

**Architecture:** This is the old S1 plan's Tasks 32 to 46, re-checked against the branch tip `20a4ef18` and refreshed at `65172fbd` (see "Refresh" below the manifest). The deletions come first, each one after its replacement (parts a and b, already on the branch). Then the audits, the scratch-server replays and the two engine changes, and the full suite run last. A deletion task keeps the board, the bridge and the engine working: each one moves whatever another module still uses before it deletes a file.

**Tech Stack:** node ≥ 22.13 (`engine/`, `node:test`, `node:sqlite`), Python 3 stdlib (`board/`, unittest), zsh (`bin/tmux-ctl`, `tools/tests/*.zsh` on a scratch tmux server via `tools/tests/lib.zsh`).

**Spec:** `docs/superpowers/specs/2026-12-11-s1-c-deletions-and-replays-design.md`. Its parent spec is `docs/superpowers/specs/2026-12-04-s1-engine-owns-panes-design.md`, and the old plan is `docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md`. Executors read the parent spec: this part carries out its design unchanged.

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-11-s1-c-deletions-and-replays-design.md", "base": "65172fbdb25a582fec65dd8bd8edad9ad9e8d6b2",
 "refreshed_from": {"base": "20a4ef18f912a1b4e6d60af6cadc9e8fd4888db9", "stale_paths": ["bin/tmux-ctl", "board/overview.py", "board/paneclass.py", "board/panes.py", "board/watch.py", "docs/superpowers/improve/protected.txt", "docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md", "docs/superpowers/run-caps.json", "docs/superpowers/specs/2026-12-04-s1-engine-owns-panes-design.md", "engine/lib/engine/core.js", "engine/lib/engine/feed.js", "engine/lib/engine/queue_report.js", "engine/lib/engine/watch_caps.js", "engine/lib/engine/watchdog/act.js", "engine/test/engine_queue_report.test.js"]},
 "depends_on": [{"spec": "docs/superpowers/specs/2026-12-11-s1-a-watchdog-rules-design.md", "kind": "hard"},
  {"spec": "docs/superpowers/specs/2026-12-11-s1-b-loop-and-launchers-design.md", "kind": "hard"}],
 "writes": [
  {"path": "board/panes.py", "mode": "modify"}, {"path": "board/server.py", "mode": "modify"},
  {"path": "board/tests/test_server_heartbeat.py", "mode": "create"},
  {"path": "board/watch.py", "mode": "modify"}, {"path": "board/overview.py", "mode": "modify"}, {"path": "board/discord_feed.py", "mode": "modify"},
  {"path": "docs/superpowers/run-caps.json", "mode": "modify"},
  {"path": "board/tests/test_watch.py", "mode": "modify"}, {"path": "board/tests/test_watch_awake_real.py", "mode": "modify"},
  {"path": "board/tests/test_watch_limit.py", "mode": "modify"}, {"path": "board/tests/test_watch_runs_fixes.py", "mode": "modify"},
  {"path": "board/tests/test_watch_runs_wiring.py", "mode": "modify"}, {"path": "board/tests/test_watch_runs.py", "mode": "modify"},
  {"path": "board/tests/test_watch_stall.py", "mode": "modify"}, {"path": "board/tests/test_watch_wiring.py", "mode": "modify"},
  {"path": "board/tests/test_stall_wiring.py", "mode": "modify"}, {"path": "board/tests/test_overview_stall.py", "mode": "modify"},
  {"path": "board/tests/test_overview_watch.py", "mode": "modify"},
  {"path": "tools/tests/test_night_watch_e2e.zsh", "mode": "modify"}, {"path": "tools/tests/test_run_watch_e2e.zsh", "mode": "modify"},
  {"path": "board/notify.py", "mode": "modify"}, {"path": "board/lead_state.py", "mode": "modify"},
  {"path": "board/tests/test_notify_watch.py", "mode": "modify"}, {"path": "board/tests/test_overview.py", "mode": "modify"},
  {"path": "board/tests/test_discord_wiring.py", "mode": "modify"},
  {"path": "board/tests/test_paneclass.py", "mode": "modify"},
  {"path": "board/tests/fixtures/paneclass/working.txt", "mode": "create"},
  {"path": "board/tests/fixtures/paneclass/idle-with-teammates.txt", "mode": "create"},
  {"path": "board/tests/fixtures/paneclass/turn-start-task-label.txt", "mode": "create"},
  {"path": "board/tests/fixtures/paneclass/turn-start-task-label-elapsed.txt", "mode": "create"},
  {"path": "board/tests/fixtures/paneclass/turn-wrapped-posttooluse.txt", "mode": "create"},
  {"path": "board/tests/fixtures/paneclass/turn-wrapped-stop-hooks.txt", "mode": "create"},
  {"path": "tools/tests/fixtures/fake_claude_tui.zsh", "mode": "modify"}, {"path": "tools/tests/fixtures/fake_claude_tui_broken.zsh", "mode": "modify"},
  {"path": "tools/discord_watch.py", "mode": "modify"}, {"path": "tools/tests/test_discord_watch.py", "mode": "modify"},
  {"path": "tools/tests/fixtures/discord-watch/README.md", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/after-turn.txt", "mode": "modify"},
  {"path": "tools/tests/fixtures/discord-watch/idle-with-teammates.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/idle.txt", "mode": "modify"},
  {"path": "tools/tests/fixtures/discord-watch/real-ghost-suggestion.ansi", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/real-idle-1.txt", "mode": "modify"},
  {"path": "tools/tests/fixtures/discord-watch/real-idle-2.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/real-typed-text.ansi", "mode": "modify"},
  {"path": "tools/tests/fixtures/discord-watch/reconnect-ok.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/reconnect-unknown.txt", "mode": "modify"},
  {"path": "tools/tests/fixtures/discord-watch/reconnecting.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/turn-start-task-label-elapsed.txt", "mode": "modify"},
  {"path": "tools/tests/fixtures/discord-watch/turn-start-task-label.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/turn-wrapped-posttooluse.txt", "mode": "modify"},
  {"path": "tools/tests/fixtures/discord-watch/turn-wrapped-stop-hooks.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/typed-input.txt", "mode": "modify"},
  {"path": "tools/tests/fixtures/discord-watch/typed-list.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/working.txt", "mode": "modify"},
  {"path": "tools/lib/discord.zsh", "mode": "modify"}, {"path": "tools/tests/test_discord_always_on.zsh", "mode": "modify"},
  {"path": "tools/tests/test_ctl_discord.zsh", "mode": "modify"},
  {"path": "engine/lib/engine/watchdog/act.js", "mode": "modify"},
  {"path": "board/discord_ideas.py", "mode": "modify"}, {"path": "board/tests/test_discord_ops.py", "mode": "modify"},
  {"path": "tools/discord-bridge/lib/commands.js", "mode": "modify"}, {"path": "tools/discord-bridge/test/commands.test.js", "mode": "modify"},
  {"path": "board/index.html", "mode": "modify"}, {"path": "board/restore.py", "mode": "modify"}, {"path": "board/tests/test_restore.py", "mode": "modify"},
  {"path": "bin/claude-overseer", "mode": "modify"}, {"path": "bin/tmux-overseer", "mode": "modify"}, {"path": "claude/overseer.md", "mode": "modify"},
  {"path": "claude/overseer-settings.json", "mode": "modify"}, {"path": "board/tests/test_overseer.py", "mode": "modify"},
  {"path": "bin/tmux-dev-layout", "mode": "modify"}, {"path": "bin/tmux-session-closed", "mode": "modify"}, {"path": "bin/claude-orchestrator", "mode": "modify"},
  {"path": "claude/plugin/scripts/agent-name-guard.sh", "mode": "modify"}, {"path": "tools/tests/lib.zsh", "mode": "modify"},
  {"path": "tools/tests/test_clean_env.zsh", "mode": "modify"}, {"path": "tools/tests/test_tc_tmux_cwd.zsh", "mode": "modify"},
  {"path": "bin/tmux-ctl", "mode": "modify"},
  {"path": "engine/lib/desk/lifecycle.js", "mode": "modify"}, {"path": "engine/lib/desk/lead_tmux.js", "mode": "modify"},
  {"path": "engine/lib/desk/index.js", "mode": "modify"}, {"path": "engine/test/clean_env.test.js", "mode": "modify"},
  {"path": "engine/test/desk_core.test.js", "mode": "modify"}, {"path": "engine/test/desk_cli.test.js", "mode": "modify"},
  {"path": "tools/discord-bridge/test/desk.test.js", "mode": "modify"},
  {"path": "engine/lib/engine/paths.js", "mode": "modify"}, {"path": "engine/lib/desk/read.js", "mode": "modify"},
  {"path": "engine/lib/desk/lead.js", "mode": "modify"}, {"path": "engine/lib/engine/lead.js", "mode": "modify"},
  {"path": "engine/lib/engine/core.js", "mode": "modify"},
  {"path": "engine/test/desk_hold.test.js", "mode": "modify"}, {"path": "engine/test/desk_hold_answered.test.js", "mode": "modify"},
  {"path": "engine/test/desk_match.test.js", "mode": "modify"}, {"path": "engine/test/engine_drop.test.js", "mode": "modify"},
  {"path": "engine/test/engine_idle.test.js", "mode": "modify"}, {"path": "engine/test/engine_stop.test.js", "mode": "modify"},
  {"path": "tools/tests/test_desk_e2e.zsh", "mode": "modify"},
  {"path": "docs/superpowers/notes/2026-12-11-s1-linux-branches.md", "mode": "create"},
  {"path": "docs/superpowers/notes/2026-12-11-s1-owner-audit.md", "mode": "create"},
  {"path": "tools/tests/fixtures/s1/aged_state.zsh", "mode": "create"},
  {"path": "tools/tests/test_s1_bg_hung_run.zsh", "mode": "create"},
  {"path": "tools/tests/test_s1_replay_swap_no_doc.zsh", "mode": "create"},
  {"path": "tools/tests/test_s1_replay_chained.zsh", "mode": "create"},
  {"path": "tools/tests/test_s1_replay_wrapup_close.zsh", "mode": "create"},
  {"path": "tools/tests/test_s1_replay_no_transcript.zsh", "mode": "create"},
  {"path": "engine/test/engine_hold_turn.test.js", "mode": "create"},
  {"path": "engine/test/engine_holds_core.test.js", "mode": "modify"}, {"path": "engine/test/engine_file_pass.test.js", "mode": "modify"},
  {"path": "engine/lib/engine/compile.js", "mode": "modify"}, {"path": "engine/lib/engine/strategy/spec_driven.js", "mode": "modify"},
  {"path": "engine/lib/engine/queue_report.js", "mode": "modify"}, {"path": "engine/lib/engine/integrate.js", "mode": "modify"},
  {"path": "engine/test/engine_lead_only.test.js", "mode": "create"},
  {"path": "docs/superpowers/notes/2026-12-11-s1-suite-run.md", "mode": "create"}],
 "reads": ["docs/superpowers/specs/2026-12-04-s1-engine-owns-panes-design.md", "docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md",
  "board/tc_env.py", "board/paneclass.py", "engine/lib/engine/feed.js", "engine/lib/engine/watch_caps.js", "engine/lib/engine/hold.js",
  "engine/lib/engine/inbox.js", "engine/lib/desk/actions.js", "tools/discord-bridge/lib/watch.js", "tools/discord-bridge/bridge.js",
  "tools/tests/lib.zsh", "tools/tests/all.zsh", "tools/tests/run-all.zsh", "engine/test/engine_helpers.js", "engine/test/engine_hold.test.js",
  "engine/test/improve_holds.test.js", "engine/test/desk_pass.test.js", "engine/test/engine_queue_parking.test.js",
  "engine/test/engine_strategy.test.js", "engine/test/engine_compile.test.js", "engine/test/engine_queue_report.test.js",
  "docs/superpowers/improve/protected.txt", "tools/tests/test_pane_start_launchers.zsh",
  "engine/lib/engine/watchdog/rule1.js", "engine/lib/engine/watchdog/rule4.js", "engine/lib/engine/watchdog/rule5.js",
  "engine/lib/engine/watchdog/rule6.js", "engine/lib/engine/watchdog/rule8.js"],
 "produces": ["board watch/heartbeat writer (server.py)", "watchdog_age_s on each overview project", "tmux-ctl discord uninstall-watch",
  "/ideas to the project's lead", "HOLD_KEEP_TURN_S", "hold_kept_turn|hold_resumed_in_place|hold_grace_expired events",
  "leadOnly tasks", "lead_task_skipped|lead_tasks events", "[Engine] lead tasks line"],
 "consumes": ["engine pane start|health|close|restart|swap", "engine signal pane:<id>", "watchdog rules 1-10", "watchdog_beat feed line",
  "lead-state.json (engine)", "board/sessions.py", "always-on engine loop", "answerableWait (engine-keeps-going)"],
 "tests": ["board/tests/test_server_heartbeat.py", "board/tests/test_paneclass.py", "board/tests/test_discord_ops.py",
  "tools/discord-bridge/test/commands.test.js", "tools/tests/test_discord_always_on.zsh", "tools/tests/test_ctl_discord.zsh",
  "tools/tests/test_s1_bg_hung_run.zsh", "tools/tests/test_s1_replay_swap_no_doc.zsh", "tools/tests/test_s1_replay_chained.zsh",
  "tools/tests/test_s1_replay_wrapup_close.zsh", "tools/tests/test_s1_replay_no_transcript.zsh",
  "engine/test/engine_hold_turn.test.js", "engine/test/engine_lead_only.test.js"]}
```

A deleted file is listed as `modify` in `writes`: the manifest has no delete mode.

**Refresh (2026-12-12, job `s1-c-deletions-and-replays:refresh:1`):** `tmux-ctl registry stale` listed the 15 paths in `refreshed_from`. `base` moves to `65172fbd`, the branch head when the job ran. Like part a's and part b's, this base is a commit of this branch, not of `main`, so `registry stale` keeps printing `stale` until the branch merges.

**Part b is not finished at this base, and the refresh job reported `blocked` for it.** Part b's Tasks 1 to 6 are on the branch. Its Task 7 (the rules) stopped at approval hold `57a72c27-4e0a-4fc1-a8a2-23db6b9c99b7`, and its Tasks 8 to 10 (`board/sessions.py`, the `lead-restart` deletion, the `relay.py` deletion and the `relay` alias) have not started. The spec says this part assumes all of part b's tasks, so no task here starts before they are on the branch (Global Constraints, "Part b first"). Three tasks cannot be right without them: Task 5's proof grep prints the `lead-restart)` case's comment in `bin/tmux-ctl`, Task 12's audit finds `board/relay.py` and `lead-restart` still acting on panes, and Task 20 proves a branch that part b then changes.

Part b's Tasks 8 to 10 edit five files this plan cites by line: `board/server.py` (Tasks 1, 2, 3 and 7), `board/tests/test_discord_wiring.py` (Tasks 3 and 7), `board/tests/test_discord_ops.py` (Task 6), `board/tests/test_paneclass.py` (Task 4) and `bin/tmux-ctl` (Task 8). Their line numbers here are those of `65172fbd`. After part b's last commit, find each cited function, constant or test by its name.

Changed on this branch since the old base (parts a and b, 74 files; 9 of the old manifest's `writes` and 3 of its `reads`):
- `bin/tmux-ctl`: `help` prints `sed -n '2,90p'`, not `2,88p`, and the `overview)` case moved to `:954-962` (Global Constraints, Task 8 Files and Step 1).
- `board/panes.py`: `snapshot()`'s `import watch` is at `:241-245` (Task 1). Part a added two docstrings that name `discord_watch` (`:155`, `:164`) beside the comment now at `:31` (Task 5).
- `engine/lib/engine/watchdog/act.js`: the comment that names `discord_watch.py` is at `:49` (Task 5). The kill action now writes `kills.jsonl` itself (Task 13 names its path).
- `tools/tests/lib.zsh`: `tt_setup` exports `TC_ENGINE_DIR` and `DEV_NO_ENGINE=1`; `TC_OVERSEER=0` is at `:22` (Tasks 8 and 13).
- `engine/lib/engine/core.js`: one line added at `:337`, so `desk.leadForSpec` is at `:1780` (Task 10). `NEEDS_YOU_PARK_S` is still `:61` (Task 18).
- `board/restore.py`, `engine/test/engine_idle.test.js`, `engine/test/engine_stop.test.js` and `engine/lib/engine/queue_report.js` changed, but the lines this plan cites did not move, and no task changed for them. The same holds for the reads `engine/test/engine_queue_parking.test.js` and `engine/test/engine_queue_report.test.js`.
- The watchdog rules as part a built them differ from four replay criteria, now restated: rule 1 skips a lead with live teammates and needs work pending (Tasks 14 and 15), rule 8 watches a `running` spec (Task 14), rule 5 reads the job's `ended_at` (Task 16), and rule 6 leaves a lead that waits for its first message alone (Task 17).
- `tools/tests/test_desk_e2e.zsh` is red at this base with 2 failing checks (Task 10 Constraints).

One change is not from staleness: Task 5's proof grep now leaves out `board/tests/fixtures/paneclass`, because a fixture Task 4 moves there names the old directory in its captured text.

## Lead checklist (not engine tasks)

The engine runs this plan's tasks in array order and ignores `blockedBy` and `leadOnly`. So every step below is the lead's own, outside the engine run.

### Lead-side, on the branch, before the PR merges: the hold deny reason

`engine/lib/engine/hold.js` is protected: every engine write to it raises an approval hold. Task 18 below (the hold keeps the turn) therefore keeps the current deny reason. The lead makes this change on the branch after Task 18 and before the PR merges. It is old plan Task 44 Step 5.

- In `engine/lib/engine/hold.js` (currently line 376), set the held-call deny reason to exactly:
  `` reason: `held for approval ${hold_id}: end your turn now and wait at your prompt, writing no report; the answer is typed to you here` ``
- Update every pin of the old text: `engine/test/engine_hold.test.js` (an `assert.equal` and a regex), `engine/test/improve_holds.test.js` (a regex) and `engine/test/engine_holds_core.test.js` (an `assert.equal`). The `engine hold check failed … report status blocked` message of `engine/bin/hold.js` stays unchanged.
- Verify: `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_hold.test.js test/improve_holds.test.js test/engine_holds_core.test.js test/engine_hold_turn.test.js` → `# fail 0`. Commit `fix(engine): a held worker waits at its prompt for the answer`.

### Post-merge (lead only), in this order

These are S1's old lead Tasks 46 and 47, copied from the parent spec's "Post-merge checklist (lead)".

#### Post-merge (lead only): live launchd and engine restart

**Goal:** After the merge to `main`, the live machine runs the new engine per project under its keep-alive, and the legacy discord-watch job is gone.

**Acceptance Criteria:**
- [ ] `tmux-ctl discord uninstall-watch` ran; `launchctl print gui/$(id -u)/com.user.agent-board-discord-watch` fails and the plist is gone.
- [ ] Each running engine was restarted (kill -TERM the PID in `~/.local/state/agent-board/engine/<project>.lock`, then `env -u AGENT_BOARD_LEAD tmux-ctl engine start --session <s>`), and `tmux-ctl engine keepalive install --project <p>` ran for each open project; `tmux-ctl engine keepalive status --project <p>` prints `loaded`.
- [ ] Real state: within 60 s, the live feed shows a `watchdog_beat` line per project and the board status shows `watchdog_age_s` under 60.
- [ ] The board daemon and the Discord bridges were restarted too: they keep the code they started with (`board/server.py` loses the overseer and the watch; the bridge's `/ideas` ack changed).

**Verify:** `tmux-ctl engine keepalive status --project agent-board` → `loaded`

#### Interiors smoke test after merge (lead only)

**Goal:** In the `interiors` project, start a lead through the engine, run one engine command, close it cleanly, and see the close verified in the feed.

> **USER-ORDERED GATE — NON-SKIPPABLE.** This task was requested by the user in the current conversation. It MUST NOT be closed by walking around it, by declaring it "verified inline", or by substituting a cheaper check. Close only after every item in `acceptanceCriteria` has been re-validated independently, with output captured.

**Acceptance Criteria:**
- [ ] `tmux-ctl engine pane start --role lead --session interiors --window claude` prints `started <pane> in claude`, and `tmux-ctl engine pane health <pane>` shows role `lead` with a `session_id` within 60 s.
- [ ] One engine command run in that lead (`tmux-ctl engine status`) completes; its output is captured.
- [ ] `tmux-ctl engine pane close <pane>` prints outcome `exited`, and `tmux-ctl engine events --project interiors | grep pane_close` shows that pane with `verified: true`.
- [ ] Captured output for all three is pasted into the run's report.

**Verify:** `tmux-ctl engine events --project interiors | grep pane_close` → a line naming the pane with `"verified":true`

## Global Constraints

- **Part b first.** This plan assumes every task of part b is on the branch. Before a task's first step, run `test -f board/sessions.py && test ! -e board/relay.py && test -f tools/tests/test_relay_alias.zsh; echo rc=$?`. With `rc=1`, part b's Tasks 8 to 10 are not done: report **BLOCKED: part b is not finished on the branch** and write no code (see "Refresh" above).
- **One owner.** After this plan, only the engine nudges, Escapes, kills, closes, restarts or swaps a Claude pane. Code outside the engine that still does is a failure (parent spec anti-goal; Task 12 audits it).
- **Delete only after the replacement is on the branch.** Parts a and b put the replacements there (rules 1 to 10, the always-on loop, `lead-state.json` from the engine, `engine pane start` launchers, `board/sessions.py`, the `relay` alias). If a deletion finds a live caller of the deleted code, move the code the caller needs, or report the caller. Never leave an import of a deleted module.
- **Protected files** (`docs/superpowers/improve/protected.txt`): `engine/lib/engine/hold.js`, `engine/bin/hold.js`, `claude/worker.md`, `claude/orchestrator.md`, `claude/plugin/hooks/**`, `claude/plugin/skills/{queue-mode,remote-discord,engine-queue}/**`, `.claude/settings*.json` and the `improve` section of `bin/tmux-ctl`. No task writes them. A task that finds one needs a change (a Linux branch in Task 11, a FAIL row in Task 12) records it in its note as `left: protected` and names it in the report for the lead.
- **The rule 4 lines are exact** (parent spec; every `<cmd>` is already redacted, then cut to 80 chars). To an agent: `[Engine] killed <cmd> after <n> min (cap <m> min) in <window>: report to the lead`. To the lead: `[Engine] killed <cmd> after <n> min (cap <m> min) in <window>, no progress: check its log.` The rule 1 nudge is `[Engine] idle <n> min with work pending: <what>`, where `<what>` is `unclaimed your turn for <spec>` or `<k> open tasks`.
- **Watchdog timers** come from the repo's `docs/superpowers/run-caps.json` `watchdog` section (`engine/lib/engine/watch_caps.js` `capsFile(repo)`). A scratch-server test scales them down with its own scratch git repo's `run-caps.json`, never the real one. Python run caps come from `panes.load_caps()`: `$TC_RUN_CAPS`, else the repo file.
- **Engine tests** run as `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test <files>`. `node --test` with file arguments runs each file in full. The whole engine suite is `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap --test-timeout=540000 test/*.test.js`, run through `tmux-ctl run -t 900 tests "(cd <worktree> && …); echo rc=\$?"`. It takes about 9.5 min. `tmux-ctl run tests` runs in the main checkout unless the command `cd`s into the worktree.
- **Board tests:** `python3 -m unittest board.tests.<module> -v` for one file. The whole board suite runs through `tmux-ctl run -t 2400 tests "(cd <worktree> && python3 -m unittest discover -s board/tests 2>&1 | tail -4); echo rc=\$?"`.
- **Real-state tests** use a scratch tmux server through `tools/tests/lib.zsh` (`-f /dev/null`, short `TMUX_TMPDIR`; `TMUX`, `TMUX_DASH_TMUX_ARGS` and `TMUX_PANE` unset). They poll with a deadline (never a fixed sleep), kill by PID only the processes they started, in a `trap`, and end with `ps` showing none left. No Verify line uses `timeout` (macOS has none).
- Never touch the live `agent-board` tmux server, the running engine, the board daemon, the bridges or `~/Library/LaunchAgents` from a task. Read-only reads of live state are allowed only where a task says so.
- **`tmux-ctl help`** prints its header with a hard-coded `sed -n '2,90p'` range (`bin/tmux-ctl`, the `help)` case; part b's `daa508de` moved it from 88, which was two lines short). The range ends at the bare `#` line after the last usage line (`#   tmux-ctl metrics <sub> …`). A task that removes or adds a header usage line moves that end line to match. Six test files pin the help output.
- Commits: conventional with scope (`refactor(board): …`, `feat(engine): …`), staged by path (`git add <paths>`, then `git commit -- <paths>`), ending with the attribution trailer your harness specifies.

**User decisions (already made):**
- The engine honours `leadOnly` tasks: no job, handed to the lead after integration (user, 2026-12-10; Task 19).
- An approval hold keeps the spec's turn for 10 min before it hands over; only hold parks get this (user, 2026-12-10; Task 18).
- Rule table, approach A, one spec and one merge (user, 2026-12-04). S1 was split into three engine specs only to bound each run's budget. The design and the merge are still one.
- Bg-window runs are killed and their callers told (run-watch spec, user, 2026-12-04).
- Discord MCP reconnect is kept as rule 9 and replaces discord-watch. The weekly usage-pace alert and the overseer digest are dropped (user, 2026-12-04).
- The overseer's chat duty needs no new home (program spec Decision 12): S1 deletes the overseer outright.

**Planner assumptions (sent to the lead 2026-12-11; C1, C2 and C4 approved the same day):**
- C1 (approved by the lead 2026-12-11): `/ideas <project>` goes to that project's lead (the same line, typed through the board's line queue to session `<project>`), and the bridge's ack says `asked the <project> lead, about 1 min`. `/ideas` with no project (the ops bot) answers `name a project: /ideas <project>` and asks no one. When the project has no live lead (its `lead-state.json` missing or stale), it answers `no lead running for <project>` and types nowhere (Task 6).
- C2 (approved by the lead 2026-12-11): With `TC_DESK_LEADS` gone, on-demand leads are off for good. The desk's model reading (`engine/lib/desk/read.js`) was wired only with leads on, so it is deleted with the switch, together with any desk code that only the on-demand lead reached (Task 10).
- C3: The board keeps writing `<state>/watch/heartbeat` (moved from `watch.py` to `server.py`), because the Discord bridge's board-down alarm (`tools/discord-bridge/lib/watch.js`) reads it (Task 1).
- C4 (approved by the lead 2026-12-11): Task 18 keeps the current hold deny-reason text. Its replacement is the lead-side step above, because `hold.js` is protected.

## Review Focus

1. **The board-down alarm after `watch.py` is deleted.** The bridge's `lib/watch.js` reads `<state>/watch/heartbeat`, and only `watch.py` writes it today. A reasonable person expects "board down" posts to keep working. Pinned by Task 1's `test_heartbeat_written_for_the_bridge`.
2. **The pane snapshot after `watch.py` is gone.** `board/panes.py` `snapshot()` imports `watch.load_caps` today. Without a move, every engine tick's snapshot fails. Pinned by Task 1's `test_snapshot_caps_without_watch` and Task 2's grep.
3. **`/ideas` after the overseer is deleted.** It types into a session that no longer exists, and the user waits for an answer that never comes. Pinned by Task 6's `test_ideas_goes_to_the_project_lead` and `test_ideas_without_project_asks_no_one`.
4. **An old tmux-resurrect snapshot that names the `overseer` session** is still skipped on restore, not recreated as a project. Pinned by Task 8's `test_restore.py` row and the AC that keeps `SKIP_NAMES`.
5. **A user's own long command typed into `tests` or `shell` with no run record** is never killed, however long it runs. Pinned by Task 13's no-record check.

---

### Task 1: The board writes the heartbeat and shows the watchdog's age

**Goal:** `board/server.py` writes the bridge's `watch/heartbeat` itself and adds `watchdog_age_s` (the age of the engine's last `watchdog_beat` feed line) to each overview project. `board/panes.py` owns the run-caps loader, so nothing needs `watch.py` any more.

**Files:**
- Modify: `board/panes.py` (move `CAPS_FILE`, `DEFAULT_CAPS`, `_caps_logged` and `load_caps` here from `board/watch.py:32-61`; `snapshot()` at `:241-245` calls `load_caps()` and no longer imports `watch`)
- Modify: `board/server.py` (`write_heartbeat`, `watchdog_age`, `with_watchdog_age`; call both in `overview_payload()` at `:766-785`)
- Create: `board/tests/test_server_heartbeat.py`

**Constraints:**
- This is the plan's first task: run the "Part b first" check (Global Constraints) before Step 1.

**Acceptance Criteria:**
- [ ] `server.write_heartbeat(ov, now)` writes `<tc_env.state_dir()>/watch/heartbeat` as `{"at": "<%Y-%m-%dT%H:%M:%SZ of now, UTC>", "queue": [<sorted names of projects with a truthy "queue">]}`, atomically (tmp file plus `os.replace`), and never raises (an `OSError` is one stderr line).
- [ ] `server.watchdog_age(project, now)` → `int(now - ts)` of the last line whose `kind` is `watchdog_beat` in `tc_env.feed_path(project)`, else `None` (no file, no beat, an unparsable line skipped). It reads at most the last 256 KiB of the file.
- [ ] `overview_payload()` writes the heartbeat on each fresh build, and each project dict in its value carries `watchdog_age_s`.
- [ ] `panes.load_caps(path=None)` keeps `watch.load_caps`'s behaviour (`path`, else `$TC_RUN_CAPS`, else `docs/superpowers/run-caps.json`; a missing or bad file gives `DEFAULT_CAPS` and one log line), and `board/panes.py` contains no `import watch`.

**Verify:** `python3 -m unittest board.tests.test_server_heartbeat board.tests.test_panes -v` → `OK`

**Steps:**

- [ ] **Step 1: Write the failing tests in `board/tests/test_server_heartbeat.py`**

Import `server` the way `board/tests/test_discord_wiring.py` does. Each test sets `TC_STATE` to a temp dir (with `mock.patch.dict(os.environ, …)`) so that `tc_env.state_dir()` and `tc_env.feed_path()` both resolve inside it.

```python
def test_beat_age_from_feed(self):
    # feed lines: a job line at now-100, a beat at now-40, a non-beat line at now-5
    self.assertEqual(server.watchdog_age("p", NOW), 40)
# mutation: take the last line of any kind -> 5

def test_no_beat_is_none(self):
    self.assertIsNone(server.watchdog_age("nofile", NOW))           # no feed file
    # a feed with only job lines and one unparsable line
    self.assertIsNone(server.watchdog_age("p2", NOW))

def test_overview_projects_carry_the_age(self):
    ov = {"projects": [{"project": "p"}, {"project": "q"}]}
    out = server.with_watchdog_age(ov, NOW)
    self.assertEqual([x["watchdog_age_s"] for x in out["projects"]], [40, None])

def test_heartbeat_written_for_the_bridge(self):
    server.write_heartbeat({"projects": [{"project": "b", "queue": True}, {"project": "a", "queue": {"x": 1}}, {"project": "c"}]}, 1765411200)
    hb = json.loads((Path(state) / "watch" / "heartbeat").read_text())
    self.assertEqual(hb, {"at": "2025-12-11T00:00:00Z", "queue": ["a", "b"]})
# mutation: drop the write -> FileNotFoundError

def test_snapshot_caps_without_watch(self):
    # a TC_RUN_CAPS file with one cap; panes.load_caps() returns it; sys.modules has no "watch" after the call
    self.assertEqual(panes.load_caps()["caps"], [{"match": "sleep 100000", "cap_s": 5}])
    self.assertNotIn("watch", sys.modules)
```

`test_snapshot_caps_without_watch` pops `watch` from `sys.modules` before it runs.

- [ ] **Step 2: Run them and see them fail**

Run: `python3 -m unittest board.tests.test_server_heartbeat -v`. Expected: FAIL with `AttributeError: module 'server' has no attribute 'watchdog_age'` (and `panes` has no `load_caps`).

- [ ] **Step 3: Implement**

`watchdog_age(project: str, now: float) -> int | None`, `with_watchdog_age(ov: dict, now: float) -> dict` (a new dict whose projects are copies with the field added), and `write_heartbeat(ov: dict, now: float) -> None` in `server.py`. Call `write_heartbeat(ov, now)` and `with_watchdog_age` inside `overview_payload()` before the value is cached. Move the loader into `panes.py` unchanged. `watch.py` may keep its own copy until Task 2 deletes it.

- [ ] **Step 4: Run the Verify command** → `OK`.

- [ ] **Step 5: Commit** `feat(board): the board writes the heartbeat and shows the watchdog's age` (`git add` the three files).

```json:metadata
{"files": ["board/panes.py", "board/server.py", "board/tests/test_server_heartbeat.py"], "verifyCommand": "python3 -m unittest board.tests.test_server_heartbeat board.tests.test_panes -v", "acceptanceCriteria": ["write_heartbeat writes watch/heartbeat {at, queue} atomically and never raises", "watchdog_age reads the last watchdog_beat line of the project's feed, else None", "overview_payload writes the heartbeat and adds watchdog_age_s per project", "panes.load_caps keeps watch.load_caps behaviour; panes.py has no import watch"], "modelTier": "standard"}
```

---

### Task 2: Delete the night, run and stall watches

**Goal:** `board/watch.py`, its server wiring and its tests are deleted (rules 1 to 4 and 10 replace it), and run-caps.json loses its `stall` section (rule 3 reads `watchdog`).

**Files:**
- Delete: `board/watch.py`, `board/tests/test_watch.py`, `board/tests/test_watch_awake_real.py`, `board/tests/test_watch_limit.py`, `board/tests/test_watch_runs_fixes.py`, `board/tests/test_watch_runs_wiring.py`, `board/tests/test_watch_runs.py`, `board/tests/test_watch_stall.py`, `board/tests/test_watch_wiring.py`, `board/tests/test_stall_wiring.py`, `board/tests/test_overview_stall.py`, `board/tests/test_overview_watch.py`, `tools/tests/test_night_watch_e2e.zsh`, `tools/tests/test_run_watch_e2e.zsh`
- Modify: `board/server.py` (`watch` in the import line `:35`, `WATCH` `:240-242`, `observe_overview` `:755-763` keeps only the notifier), `board/overview.py` (delete the functions only `watch.py` and the deleted tests used; keep everything `build`/`record`, `panes.py` or the board uses), `board/discord_feed.py:678` (drop the `watch`, `run_overdue`, `stall` and `standstill` kinds from the tier map), `docs/superpowers/run-caps.json` (drop `stall`)

**Acceptance Criteria:**
- [ ] `git grep -n -E 'import watch|watch\.Watch|TC_WATCH|load_stall|STALL_DEFAULTS' -- board bin tools` prints nothing, and the task report shows that command and its empty output.
- [ ] For each function deleted from `overview.py`, `git grep -n '<name>' -- board bin tools engine` prints nothing. The report lists the deleted names.
- [ ] `python3 -m unittest discover -s board/tests` → `OK` through `tmux-ctl run -t 2400 tests "(cd <worktree> && python3 -m unittest discover -s board/tests 2>&1 | tail -4); echo rc=\$?"`. The report pastes the summary line.
- [ ] `cd tools/discord-bridge && npm test` passes (its `watch.test.js` still reads the heartbeat Task 1 writes). Run `npm ci` first in a fresh worktree.

**Verify:** `python3 -m unittest board.tests.test_server_heartbeat board.tests.test_overview board.tests.test_panes board.tests.test_discord_wiring -v` → `OK`

**Steps:**

- [ ] **Step 1:** `git rm` the 14 files above. Then remove the wiring in `server.py`.
- [ ] **Step 2:** Run `python3 -I -c 'import sys; sys.path.insert(0, "board"); import server'` (an import check only: `board/server.py` has no `--help`, and running it starts a server on :7700). Fix every `ImportError` and `NameError` it shows.
- [ ] **Step 3:** In `overview.py`, delete each function no remaining caller uses. Check each one with `git grep` before you delete it (`pane_runs`, `parse_ps`, `run_label` and `tool_child` are used by `panes.py` and the board: keep them).
- [ ] **Step 4:** Drop the `stall` key from `run-caps.json` and the four kinds from `discord_feed.py`.
- [ ] **Step 5:** Run the Verify command, then the full board suite and the bridge tests (see the Acceptance Criteria).
- [ ] **Step 6: Commit** `refactor(board): delete the night, run and stall watches`.

```json:metadata
{"files": ["board/watch.py", "board/server.py", "board/overview.py", "board/discord_feed.py", "docs/superpowers/run-caps.json", "board/tests/test_watch.py", "board/tests/test_watch_awake_real.py", "board/tests/test_watch_limit.py", "board/tests/test_watch_runs_fixes.py", "board/tests/test_watch_runs_wiring.py", "board/tests/test_watch_runs.py", "board/tests/test_watch_stall.py", "board/tests/test_watch_wiring.py", "board/tests/test_stall_wiring.py", "board/tests/test_overview_stall.py", "board/tests/test_overview_watch.py", "tools/tests/test_night_watch_e2e.zsh", "tools/tests/test_run_watch_e2e.zsh"], "verifyCommand": "python3 -m unittest board.tests.test_server_heartbeat board.tests.test_overview board.tests.test_panes board.tests.test_discord_wiring -v", "acceptanceCriteria": ["no import watch, watch.Watch, TC_WATCH, load_stall or STALL_DEFAULTS left (grep printed)", "every deleted overview function has no caller (names listed)", "full board suite OK via tmux-ctl run", "bridge npm test passes"], "oneDeliverable": "deleting watch.py and its tests is one change: the files only test the deleted module", "modelTier": "standard"}
```

---

### Task 3: Delete the board's lead-idle signal path

**Goal:** `board/notify.py` loses the lead-idle, teammate silent/gone and the other watcher events (rules 1 and 2 replace them), and `board/lead_state.py` is deleted (the engine writes `lead-state.json`, part b).

**Files:**
- Modify: `board/notify.py` (`KINDS` at `:15-16`, `conditions` `:23`, delete `_watch_conditions` `:63` and the constants only it used, e.g. `SILENT_S`, `PACE_MARGIN`, and the run-watch text helper at `:83` if `watch.py` was its only caller)
- Delete: `board/lead_state.py`, `board/tests/test_notify_watch.py`
- Modify: `board/server.py` (the `lead_state` import in `:35`, `lead_state_tick` `:653-666` and its call at `:780-783`), `board/overview.py` (no `lead_state` module import; its own `lead_state()` card function at `:93` stays), `board/tests/test_overview.py`, `board/tests/test_discord_wiring.py`

**Acceptance Criteria:**
- [ ] `notify.conditions` never yields `lead_idle`, `teammate_silent`, `teammate_gone`, `awake_dropped`, `weekly_pace`, `run_overdue`, `stall` or `standstill`, and `KINDS` no longer lists them. Its other events are unchanged: the existing notify tests for them pass.
- [ ] `git grep -n -E 'import .*\blead_state\b|lead_state\.(tick|write)|lead_state_tick' -- board bin tools` prints nothing (printed in the report). `overview.lead_state` (the board's own card field) stays.
- [ ] `cd tools/discord-bridge && npm test` passes: `lib/liveness.js` reads the engine's `lead-state.json`.

**Verify:** `python3 -m unittest board.tests.test_overview board.tests.test_discord_wiring board.tests.test_notify -v` → `OK`

**Steps:**

- [ ] **Step 1:** Delete the event kinds and their code in `notify.py`. Delete `lead_state.py`, `test_notify_watch.py` and the server tick. Remove the tests in `test_overview.py` and `test_discord_wiring.py` that exercise only the deleted code. Change no other assertion.
- [ ] **Step 2:** Run the import check from Task 2 Step 2, then the Verify command, then the bridge tests.
- [ ] **Step 3: Commit** `refactor(board): delete the lead-idle signal path`.

```json:metadata
{"files": ["board/notify.py", "board/lead_state.py", "board/tests/test_notify_watch.py", "board/server.py", "board/overview.py", "board/tests/test_overview.py", "board/tests/test_discord_wiring.py"], "verifyCommand": "python3 -m unittest board.tests.test_overview board.tests.test_discord_wiring board.tests.test_notify -v", "acceptanceCriteria": ["notify yields none of the watcher kinds and KINDS drops them; other events unchanged", "no lead_state module use left; overview.lead_state stays (grep printed)", "bridge npm test passes"], "oneDeliverable": "notify's idle events and lead_state.py are the board's one lead-idle signal path, replaced together by rules 1-2 and the engine's lead-state.json", "modelTier": "standard"}
```

---

### Task 4: Move the paneclass fixtures out of discord-watch

**Goal:** The six screen captures that `board/tests/test_paneclass.py` reads move to `board/tests/fixtures/paneclass/`, so that deleting discord-watch (Task 5) leaves the paneclass tests intact.

**Files:**
- Create (by `git mv` from `tools/tests/fixtures/discord-watch/`): `board/tests/fixtures/paneclass/working.txt`, `idle-with-teammates.txt`, `turn-start-task-label.txt`, `turn-start-task-label-elapsed.txt`, `turn-wrapped-posttooluse.txt`, `turn-wrapped-stop-hooks.txt`
- Modify: `board/tests/test_paneclass.py` (`:171` and `fixture_rows` `:177-182`), `tools/tests/fixtures/fake_claude_tui.zsh:3` and `tools/tests/fixtures/fake_claude_tui_broken.zsh:3` (their comments name the new directory)

**Acceptance Criteria:**
- [ ] `grep -c 'discord-watch' board/tests/test_paneclass.py tools/tests/fixtures/fake_claude_tui.zsh tools/tests/fixtures/fake_claude_tui_broken.zsh` → `0` for each file.
- [ ] The six files are byte-identical to their originals (`git mv`, so `git show --stat` reports them as renames).
- [ ] `python3 -m unittest board.tests.test_paneclass -v` → `OK`, with the same number of tests run as before the move. The report gives both counts.

**Verify:** `python3 -m unittest board.tests.test_paneclass -v` → `OK`

**Steps:**

- [ ] **Step 1:** Note the test count: `python3 -m unittest board.tests.test_paneclass 2>&1 | grep '^Ran'`.
- [ ] **Step 2:** `git mv` each of the six files into `board/tests/fixtures/paneclass/` (create the directory first).
- [ ] **Step 3:** In `test_paneclass.py`, replace `HERE.parent / "tools" / "tests" / "fixtures" / "discord-watch"` with `HERE / "board" / "tests" / "fixtures" / "paneclass"` at both places (`:171` and `:178`; `HERE` at `:12` is the repo root, `Path(__file__).resolve().parent.parent`). Edit the two comments.
- [ ] **Step 4:** Run the Verify command and compare the `Ran N tests` count with Step 1's.
- [ ] **Step 5: Commit** `test(board): paneclass fixtures live with their tests`.

```json:metadata
{"files": ["board/tests/test_paneclass.py", "board/tests/fixtures/paneclass/working.txt", "board/tests/fixtures/paneclass/idle-with-teammates.txt", "board/tests/fixtures/paneclass/turn-start-task-label.txt", "board/tests/fixtures/paneclass/turn-start-task-label-elapsed.txt", "board/tests/fixtures/paneclass/turn-wrapped-posttooluse.txt", "board/tests/fixtures/paneclass/turn-wrapped-stop-hooks.txt", "tools/tests/fixtures/discord-watch/working.txt", "tools/tests/fixtures/discord-watch/idle-with-teammates.txt", "tools/tests/fixtures/discord-watch/turn-start-task-label.txt", "tools/tests/fixtures/discord-watch/turn-start-task-label-elapsed.txt", "tools/tests/fixtures/discord-watch/turn-wrapped-posttooluse.txt", "tools/tests/fixtures/discord-watch/turn-wrapped-stop-hooks.txt", "tools/tests/fixtures/fake_claude_tui.zsh", "tools/tests/fixtures/fake_claude_tui_broken.zsh"], "verifyCommand": "python3 -m unittest board.tests.test_paneclass -v", "acceptanceCriteria": ["no discord-watch path left in test_paneclass and the two fake TUI comments", "six fixtures moved byte-identical (renames)", "paneclass tests OK with the same test count"], "modelTier": "mechanical"}
```

---

### Task 5: Delete the discord-watch job

**Goal:** `tools/discord_watch.py`, its `tmux-ctl discord watch` wiring, its tests and its remaining fixtures are deleted (rule 9 replaces it). `tmux-ctl discord status` reports a still-loaded legacy job and names the new `tmux-ctl discord uninstall-watch` step that removes it.

**Files:**
- Delete: `tools/discord_watch.py`, `tools/tests/test_discord_watch.py`, the rest of `tools/tests/fixtures/discord-watch/` (12 files left after Task 4)
- Modify: `tools/lib/discord.zsh` (the `watch` subcommand `:15-16`, the status line `:151`, a new `uninstall-watch` subcommand next to the telegram one at `:234-236`), `tools/tests/test_discord_always_on.zsh` (drop the watch checks; add the uninstall-watch checks), `tools/tests/test_ctl_discord.zsh` (`:12`, `:162`, `:181`: the status line), `board/panes.py:31`, `:155` and `:164` (a comment and the docstrings of `_discord_token` and `_dc_holder`, which part a added) and `engine/lib/engine/watchdog/act.js:49` (they name `discord_watch`: say where the code came from without the file name, e.g. "the former discord watchdog")

**Acceptance Criteria:**
- [ ] `git grep -n -E 'discord_watch|discord-watch' -- ':!docs' ':!board/tests/fixtures/discord_feed' ':!board/tests/fixtures/paneclass' | grep -vc 'com.user.agent-board-discord-watch'` → `0`. The only lines left name the legacy launchd label, in `discord.zsh` and its tests. The report prints the full grep. The paneclass fixtures are left out because `idle-with-teammates.txt` is a screen capture whose text names the old fixture directory, and Task 4 moved it byte-identical. A hit in `bin/tmux-ctl` (the `lead-restart)` case's comment) means part b's Task 9 is not on the branch: see "Part b first".
- [ ] `tmux-ctl discord uninstall-watch` runs `launchctl bootout gui/$(id -u)/com.user.agent-board-discord-watch` and removes `$HOME/Library/LaunchAgents/com.user.agent-board-discord-watch.plist`, printing `discord watch: booted out|not loaded` and `discord watch: plist removed|no plist` (the telegram step's shape).
- [ ] `tmux-ctl discord status` prints `watch: legacy job loaded, run tmux-ctl discord uninstall-watch` while the label is loaded, and no `watch:` line when it is not.
- [ ] The test uses a `launchctl` stub on `PATH` and a scratch `HOME`. The real `~/Library/LaunchAgents` count of `agent-board-discord-watch.plist` is the same before and after the run (the test's existing `REAL_PLISTS` check).
- [ ] `zsh tools/tests/test_discord_always_on.zsh` and `zsh tools/tests/test_ctl_discord.zsh` pass. If one is red, run it on `main` too: shared context says some checks there are red alone on main, so compare before blaming this task.

**Verify:** `zsh tools/tests/test_discord_always_on.zsh && zsh tools/tests/test_ctl_discord.zsh`

**Steps:**

- [ ] **Step 1: Failing checks first.** In `test_discord_always_on.zsh`, replace the watch checks with: `uninstall-watch` with the stub reporting the label loaded → `launchctl` called with `bootout gui/<uid>/com.user.agent-board-discord-watch`, the scratch plist gone, and both lines printed; `status` with the label loaded → the legacy line; with it not loaded → no `watch:` line. Run it and see the new checks fail (`unknown discord subcommand` or similar).
- [ ] **Step 2:** Implement `uninstall-watch` and the status line in `discord.zsh`. Delete the `watch` subcommand, `discord_watch.py`, its test file and the fixtures. Update `test_ctl_discord.zsh`'s status expectations and the two comments.
- [ ] **Step 3:** Run the Verify command and the grep from the Acceptance Criteria.
- [ ] **Step 4: Commit** `refactor(discord): delete the discord-watch job; uninstall-watch removes the legacy plist`.

```json:metadata
{"files": ["tools/discord_watch.py", "tools/tests/test_discord_watch.py", "tools/tests/fixtures/discord-watch/README.md", "tools/tests/fixtures/discord-watch/after-turn.txt", "tools/tests/fixtures/discord-watch/idle.txt", "tools/tests/fixtures/discord-watch/real-ghost-suggestion.ansi", "tools/tests/fixtures/discord-watch/real-idle-1.txt", "tools/tests/fixtures/discord-watch/real-idle-2.txt", "tools/tests/fixtures/discord-watch/real-typed-text.ansi", "tools/tests/fixtures/discord-watch/reconnect-ok.txt", "tools/tests/fixtures/discord-watch/reconnect-unknown.txt", "tools/tests/fixtures/discord-watch/reconnecting.txt", "tools/tests/fixtures/discord-watch/typed-input.txt", "tools/tests/fixtures/discord-watch/typed-list.txt", "tools/lib/discord.zsh", "tools/tests/test_discord_always_on.zsh", "tools/tests/test_ctl_discord.zsh", "board/panes.py", "engine/lib/engine/watchdog/act.js"], "verifyCommand": "zsh tools/tests/test_discord_always_on.zsh && zsh tools/tests/test_ctl_discord.zsh", "acceptanceCriteria": ["only the legacy launchd label names discord-watch (grep printed)", "uninstall-watch boots out the label and removes its plist", "status shows the legacy line only while loaded", "launchctl stub and scratch HOME; real LaunchAgents untouched", "always_on and ctl_discord pass, compared with main if red"], "oneDeliverable": "the job's deletion and the step that removes its live plist are one change: the status line points at the step", "modelTier": "standard"}
```

---

### Task 6: `/ideas` goes to the project's lead

**Goal:** The Discord `/ideas` command, which today types its request into the overseer's session, sends it to the named project's lead instead, so that it survives the overseer's deletion (assumption C1).

**Files:**
- Modify: `board/discord_ideas.py` (`request` `:100-111`: `add_line(project, …)` instead of `add_line("overseer", …)`; with `project` `None`, return `"no project"` and write no request file; the timeout text at `:225` becomes `the lead didn't answer /ideas`)
- Modify: `board/tests/test_discord_ops.py` (next to `test_ideas_slash_from_a_project_bridge_stays_in_that_project` at `:951`)
- Modify: `tools/discord-bridge/lib/commands.js:227-231` (uses `readState` and `stale` from `tools/discord-bridge/lib/liveness.js`; the command context already carries the bridge's dir as `ctx.dir`, see `:113`) and `tools/discord-bridge/test/commands.test.js:279-291`

**Acceptance Criteria:**
- [ ] `test_ideas_goes_to_the_project_lead`: `discord_ideas.request("p", "_ops", add_line, now)` calls `add_line("p", "[Discord] /ideas <rid>: group the open ideas of p, then run tmux-ctl discord ideas-post with the groups JSON")` once and returns `"asked"`. Mutation: keep `"overseer"` as the session → the test fails.
- [ ] `test_ideas_without_project_asks_no_one`: `discord_ideas.request(None, "_ops", add_line, now)` returns `"no project"`, calls no `add_line`, and writes no `req-*.json`. Mutation: drop the `None` check → `add_line` is called.
- [ ] The bridge acks at once, before the board sees the event: with a project, `asked the <project> lead, about 1 min`, and the `ideas` slash event is written; with none (the ops bot, no project given), `name a project: /ideas <project>`, and no event is written. The bridge test pins both.
- [ ] No live lead: when the project's `lead-state.json` (in the project's Discord dir, `path.join(ctx.dir, '..', project, 'lead-state.json')`, which is the bridge's own dir for a project bot) is missing or stale by `liveness.stale()` (the bridge's ⚠️ lead-down rule, 180 s), the bridge answers `no lead running for <project>` and writes no event, so nothing is typed anywhere. Test `ideas: no live lead answers and writes no event` uses a scratch dir with a stale `lead-state.json` and one with none; mutation: skip the liveness check → the ack is `asked the … lead` and an event is written.
- [ ] `git grep -n -i overseer -- board/discord_ideas.py tools/discord-bridge` prints nothing.

**Verify:** `python3 -m unittest board.tests.test_discord_ops -v && (cd tools/discord-bridge && npm test)`

**Steps:**

- [ ] **Step 1:** Write the two Python tests. Change the bridge test's `ACK` checks to the new texts: one case with a project and a fresh `lead-state.json` (`at` = now), one ops-bot case with no project, and the no-live-lead test; the last two also assert no event. Run them and see them fail.
- [ ] **Step 2:** Implement in `discord_ideas.py` and `commands.js`. `discord_ops.py` needs no change: it already passes the project or `None` through.
- [ ] **Step 3:** Run the Verify command (`npm ci` first in a fresh worktree).
- [ ] **Step 4: Commit** `feat(discord): /ideas asks the project's lead`.

```json:metadata
{"files": ["board/discord_ideas.py", "board/tests/test_discord_ops.py", "tools/discord-bridge/lib/commands.js", "tools/discord-bridge/test/commands.test.js"], "verifyCommand": "python3 -m unittest board.tests.test_discord_ops -v && (cd tools/discord-bridge && npm test)", "acceptanceCriteria": ["/ideas <p> types the request to p's lead and returns asked", "/ideas with no project asks no one and writes no request", "bridge acks pinned: the project's lead, or name a project with no event", "no live lead: no lead running for <project>, no event (test)", "no overseer left in discord_ideas or the bridge"], "modelTier": "standard"}
```

---

### Task 7: The board stops starting and showing the overseer

**Goal:** `board/server.py` no longer ensures, tracks or delivers to the overseer, and the board page (`board/index.html`) loses its overseer panel. The board's own overview and restore stay.

**Files:**
- Modify: `board/server.py` (`OVERSEER_SESSION` `:244`, `_overseer_sessions` `:408-417` and its use `:512-514`, the `!= OVERSEER_SESSION` filter `:467` (a session named `overseer` is then an ordinary session), `overseer_info` `:553-556`, `_overseer_checked`/`OVERSEER_RECHECK_S`/`ensure_overseer` `:559-580`, `"overseer": overseer_info()` at `:775` and `:1362`, the `ensure_overseer()` call `:777`)
- Modify: `board/index.html` (the overseer home panel `:371-379` and its script `:492`, `:1714`: the home view shows the projects without a terminal)
- Modify: `board/overview.py:524` (drop the `"overseer"` name filter), `board/tests/test_overview.py:185-186` (drop the overseer case of that test), `board/tests/test_discord_wiring.py` (the `ensure_overseer` patches at `:104-122`, `:167`, `:207`, `:487`)

**Acceptance Criteria:**
- [ ] `git grep -n -i overseer -- board/server.py board/index.html board/overview.py board/tests/test_overview.py board/tests/test_discord_wiring.py` prints nothing (printed in the report).
- [ ] The import check (`python3 -I -c 'import sys; sys.path.insert(0, "board"); import server'`) passes, and `/api/overview`'s value has no `overseer` key (a test in `test_discord_wiring.py` builds the payload with stubs and asserts it).
- [ ] The full board suite is `OK` through `tmux-ctl run -t 2400 tests "…"` (summary line in the report).

**Verify:** `python3 -m unittest board.tests.test_overview board.tests.test_discord_wiring board.tests.test_restore -v` → `OK`

**Steps:**

- [ ] **Step 1:** Change the `test_payload_runs_keeper_then_tick_after_overseer` order assertion to `["bridges", ("tick", "p"), ("step", "p")]`, rename the test to `test_payload_runs_keeper_then_tick`, and add `assertNotIn("overseer", value)`. Run it and see it fail.
- [ ] **Step 2:** Remove the overseer code in `server.py`, the panel in `index.html` and the name filter in `overview.py`, then update the remaining test patches.
- [ ] **Step 3:** Run the Verify command, then the full board suite.
- [ ] **Step 4: Commit** `refactor(board): the board no longer runs the overseer`.

```json:metadata
{"files": ["board/server.py", "board/index.html", "board/overview.py", "board/tests/test_overview.py", "board/tests/test_discord_wiring.py"], "verifyCommand": "python3 -m unittest board.tests.test_overview board.tests.test_discord_wiring board.tests.test_restore -v", "acceptanceCriteria": ["no overseer left in server.py, index.html, overview.py and their tests (grep printed)", "server imports; /api/overview has no overseer key (test)", "full board suite OK via tmux-ctl run"], "modelTier": "standard"}
```

---

### Task 8: Delete the overseer's scripts and `tmux-ctl overview`

**Goal:** `bin/claude-overseer`, `bin/tmux-overseer`, `claude/overseer.md`, `claude/overseer-settings.json`, the dev layout's overseer ensure, and `tmux-ctl overview` (the overseer digest) are deleted, along with the overview code only that digest used.

**Files:**
- Delete: `bin/claude-overseer`, `bin/tmux-overseer`, `claude/overseer.md`, `claude/overseer-settings.json`, `board/tests/test_overseer.py`
- Modify: `bin/tmux-dev-layout:84-85`, `bin/tmux-session-closed` (its overseer line), `bin/tmux-ctl` (the two header usage lines `:63-64` and the `overview)` case `:954-962`; the `help)` case's `sed -n '2,90p'` end line moves up by the lines removed), `board/overview.py` (`line` `:530`, `board_overview` `:553`, `local_overview` `:569`, `main` `:580` and the `__main__` block, only where nothing else uses them; keep `build` and `record`), `board/restore.py:24` (keep `SKIP_NAMES = {"overseer"}` and give it a comment: old resurrect snapshots still name the session), `board/tests/test_restore.py` (keep its overseer row), `tools/tests/lib.zsh:22` (drop `TC_OVERSEER=0`), `tools/tests/test_clean_env.zsh:42-49` (drop the overseer leg), `tools/tests/test_tc_tmux_cwd.zsh:18`, `bin/claude-orchestrator:10` and `claude/plugin/scripts/agent-name-guard.sh:5` (comments)

**Acceptance Criteria:**
- [ ] `git grep -n -i overseer -- bin board claude tools engine ':!docs'` prints only `board/restore.py` (the `SKIP_NAMES` line and its comment), `board/tests/test_restore.py` (its rows) and `board/notify.py`'s docstring that cites the old spec's file name. The report prints the full output.
- [ ] `tmux-ctl overview` → `unknown command 'overview'` (or the script's own unknown-command text) with a non-zero exit.
- [ ] `tmux-ctl help` still prints the same header minus the two `overview` lines (a diff of the before and after output shows only those), and the six help-pinning test files pass (they run in `run-all.zsh`).
- [ ] `zsh tools/tests/run-all.zsh; echo rc=$?` → `rc=0`, and an uncapped `grep -c FAIL` over its output → `0`, through `tmux-ctl run -t 2400 tests "(cd <worktree> && zsh tools/tests/run-all.zsh > \$TMPDIR/s1c-runall.log 2>&1; echo rc=\$?; grep -c FAIL \$TMPDIR/s1c-runall.log)"`.

**Verify:** `python3 -m unittest board.tests.test_restore board.tests.test_overview -v && zsh tools/tests/test_clean_env.zsh`

**Steps:**

- [ ] **Step 1:** `git rm` the five files. Remove the layout ensure, the session-closed line and the `overview` case. Fix the `help` sed range: today it is `2,90p` and ends at the bare `#` line (90) that follows the last usage line, `#   tmux-ctl metrics <sub> …` (89). After the edit, set the end line to one less than the output of `grep -n '^# send/run only type' bin/tmux-ctl | cut -d: -f1` (the first line after the header's usage block). Check it by saving `tmux-ctl help` before the edit and diffing it with the output after: only the two `overview` lines differ.
- [ ] **Step 2:** Trim `overview.py` (check each function with `git grep` first), then `lib.zsh`, `test_clean_env.zsh` and the comments.
- [ ] **Step 3:** Run the Verify command, `tmux-ctl overview`, `tmux-ctl help | tail -2`, and `run-all.zsh` through `tmux-ctl run`.
- [ ] **Step 4: Commit** `refactor: delete the overseer and tmux-ctl overview`.

```json:metadata
{"files": ["bin/claude-overseer", "bin/tmux-overseer", "claude/overseer.md", "claude/overseer-settings.json", "board/tests/test_overseer.py", "bin/tmux-dev-layout", "bin/tmux-session-closed", "bin/tmux-ctl", "board/overview.py", "board/restore.py", "board/tests/test_restore.py", "tools/tests/lib.zsh", "tools/tests/test_clean_env.zsh", "tools/tests/test_tc_tmux_cwd.zsh", "bin/claude-orchestrator", "claude/plugin/scripts/agent-name-guard.sh"], "verifyCommand": "python3 -m unittest board.tests.test_restore board.tests.test_overview -v && zsh tools/tests/test_clean_env.zsh", "acceptanceCriteria": ["overseer left only in restore SKIP_NAMES, its test rows and notify's spec-name docstring (grep printed)", "tmux-ctl overview is an unknown command", "tmux-ctl help prints the whole header; help-pinning tests pass", "run-all rc=0 and grep -c FAIL 0"], "oneDeliverable": "the overseer's launch scripts and its digest command are the one overseer program; the digest has no other user", "modelTier": "standard"}
```

---

### Task 9: Delete the desk lifecycle and `lead_tmux.js`

**Goal:** `engine/lib/desk/lifecycle.js` and `engine/lib/desk/lead_tmux.js` are deleted (S0 turned on-demand leads off, and the engine's pane verbs replace the window lifecycle), with their wiring and their tests.

**Files:**
- Delete: `engine/lib/desk/lifecycle.js`, `engine/lib/desk/lead_tmux.js`
- Modify: `engine/lib/desk/index.js` (`context()` `:270-277` no longer wires `./lifecycle`; `afterDrain` `:242` loses the `leadStep` line; comments `:268`), `engine/test/clean_env.test.js` (the `lead_tmux` test at `:11`, `:101`), `engine/test/desk_core.test.js` (the leads-on tests that need the lifecycle's window: `:205`, `:729`, `:787`, and `:944-947`'s `leadStep` asserts), `engine/test/desk_cli.test.js:35` (comment), `tools/discord-bridge/test/desk.test.js:386` (comment)

**Acceptance Criteria:**
- [ ] `git grep -n -E 'desk/lifecycle|require\("\./lifecycle"\)|lead_tmux|leadTmux|leadStep' -- engine tools` prints nothing (printed in the report). The word "lifecycle" alone is not checked: `panetable.js` and `panes.js` use it for the pane lifecycle.
- [ ] The desk's command words and card answers still work: `desk_cli`, `desk_core`, `desk_match`, `desk_pass`, `desk_hold`, `desk_hold_answered` and `clean_env` pass, and the bridge's `npm test` passes.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/desk_cli.test.js test/desk_core.test.js test/desk_match.test.js test/desk_pass.test.js test/desk_hold.test.js test/desk_hold_answered.test.js test/clean_env.test.js`

**Steps:**

- [ ] **Step 1:** `git rm` the two files. Remove the wiring in `index.js`, then the tests that exercise only the deleted window lifecycle. Change no other assertion. List each removed test by name in the report.
- [ ] **Step 2:** Run the Verify command and the bridge tests.
- [ ] **Step 3: Commit** `refactor(engine): delete the desk lifecycle and lead_tmux.js`.

```json:metadata
{"files": ["engine/lib/desk/lifecycle.js", "engine/lib/desk/lead_tmux.js", "engine/lib/desk/index.js", "engine/test/clean_env.test.js", "engine/test/desk_core.test.js", "engine/test/desk_cli.test.js", "tools/discord-bridge/test/desk.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/desk_cli.test.js test/desk_core.test.js test/desk_match.test.js test/desk_pass.test.js test/desk_hold.test.js test/desk_hold_answered.test.js test/clean_env.test.js", "acceptanceCriteria": ["no desk lifecycle, lead_tmux or leadStep reference left (grep printed)", "desk tests, clean_env and bridge npm test pass"], "modelTier": "standard"}
```

---

### Task 10: Remove the on-demand-lead switch

**Goal:** `paths.deskLeads()` and `TC_DESK_LEADS` are removed. Every branch they guarded keeps its leads-off side, and desk code that only the on-demand lead reached is deleted, `engine/lib/desk/read.js` included (assumption C2).

**Files:**
- Modify: `engine/lib/engine/paths.js:29-32,44`, `engine/lib/desk/index.js` (`:4`, `onMessage` `:55` and its `leads` uses, `busy` `:255-257`, `context()`, `leadForSpec` `:265` if nothing calls it after this task), `engine/lib/engine/lead.js:5-8,98-99` (no skipped `lead_turn`s), `engine/lib/engine/core.js:1780` (no `desk.leadForSpec`)
- Delete: `engine/lib/desk/read.js` (and its tests, if a test file requires it), plus any function in `engine/lib/desk/lead.js` or `actions.js` that no caller reaches after the switch is gone (check each with `git grep`)
- Modify (tests): `engine/test/desk_core.test.js` (`withLeads`, `leadsOn` tests: delete them; `leadsOff` tests become plain tests), `engine/test/desk_cli.test.js:247-257`, `engine/test/desk_hold.test.js:8`, `engine/test/desk_hold_answered.test.js:6`, `engine/test/desk_match.test.js:29-36`, `engine/test/engine_drop.test.js:746-793` (`deskLeadsOn` tests), `engine/test/engine_idle.test.js:7`, `engine/test/engine_stop.test.js:6`, `tools/tests/test_desk_e2e.zsh:2,8`

**Constraints:**
- `tools/tests/test_desk_e2e.zsh` is red at `65172fbd`, before this task, with 2 failing checks (the refresh job ran it twice). The first, `with nothing left the engine exits`, is this file's own: since part b the engine that `engine start` starts is always on and no longer exits when nothing is left. Change that check in this task: the test ends its engine with `engine stop`, then waits for `engine_done`. The second, `replay matches the live tables` (`watch_timers 7|cursor|seq: missing in replay`), is an engine defect of the branch, not of this file. If it is still red after the first is fixed, leave it, name it in the report, and do not count it against this task's last criterion; Task 20 needs it fixed.

**Acceptance Criteria:**
- [ ] `git grep -n -E 'deskLeads|TC_DESK_LEADS|readPending|leadForSpec' -- engine tools` prints nothing (printed in the report).
- [ ] Every file left in `engine/lib/desk/` is required by some other file (`for f in engine/lib/desk/*.js; do b=$(basename $f .js); n=$(git grep -l "desk/$b\"\|\./$b\"" -- engine tools/discord-bridge | grep -vc "^$f$"); echo "$b $n"; done` prints no `0`, and it prints one line per file, so the count of files checked is visible).
- [ ] The report lists each deleted file, function and test by name, and for each deleted file or function an uncapped `git grep -c '<name>' -- engine tools bin board` showing no importer or caller is left (one line per name, so the number checked is visible).
- [ ] The desk tests, `engine_drop`, `engine_idle`, `engine_stop`, `engine_core` and `engine_cli` pass, and `zsh tools/tests/test_desk_e2e.zsh` passes (a scratch tmux server, through `tmux-ctl run -t 600 tests "(cd <worktree> && zsh tools/tests/test_desk_e2e.zsh); echo rc=\$?"`).

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/desk_cli.test.js test/desk_core.test.js test/desk_match.test.js test/desk_hold.test.js test/desk_hold_answered.test.js test/engine_drop.test.js test/engine_idle.test.js test/engine_stop.test.js`

**Steps:**

- [ ] **Step 1:** Inline `paths.deskLeads()` as `false` at each call site, then remove each dead branch. The leads-off behaviour is the production behaviour and must not change: the `leadsOff` tests are its pins, and they keep their assertions.
- [ ] **Step 2:** Delete what is now unreachable (`read.js`, the `lead_turn` skip, `leadForSpec`), checking each with `git grep` first. Do not drop the `lead_asks` or `desk_reads` tables from `db.js`: an old database still has them.
- [ ] **Step 3:** Run the Verify command, then `engine_core.test.js` and `engine_cli.test.js` through `tmux-ctl run -t 900 tests "(cd <worktree>/engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_core.test.js test/engine_cli.test.js 2>&1 | tail -8); echo rc=\$?"`, then `test_desk_e2e.zsh`.
- [ ] **Step 4: Commit** `refactor(engine): on-demand leads are gone; remove their switch`.

```json:metadata
{"files": ["engine/lib/engine/paths.js", "engine/lib/desk/index.js", "engine/lib/desk/read.js", "engine/lib/desk/lead.js", "engine/lib/engine/lead.js", "engine/lib/engine/core.js", "engine/test/desk_core.test.js", "engine/test/desk_cli.test.js", "engine/test/desk_hold.test.js", "engine/test/desk_hold_answered.test.js", "engine/test/desk_match.test.js", "engine/test/engine_drop.test.js", "engine/test/engine_idle.test.js", "engine/test/engine_stop.test.js", "tools/tests/test_desk_e2e.zsh"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/desk_cli.test.js test/desk_core.test.js test/desk_match.test.js test/desk_hold.test.js test/desk_hold_answered.test.js test/engine_drop.test.js test/engine_idle.test.js test/engine_stop.test.js", "acceptanceCriteria": ["no deskLeads, TC_DESK_LEADS, readPending or leadForSpec left (grep printed)", "every desk file left is required somewhere (per-file count printed)", "deleted functions and tests listed by name", "desk, drop, idle, stop, core, cli tests and test_desk_e2e pass"], "oneDeliverable": "one switch removed: its off side stays and code reachable only through its on side goes", "modelTier": "standard"}
```

---

### Task 11: Linux-only branches in the files S1 touched

**Goal:** The Linux-only branches (parent Decision 11) in every file the S1 branch changed are removed, and a note lists each one.

**Files:**
- Modify: the files that `git diff --name-only main...HEAD` lists on the branch and that still exist, minus the protected files (Global Constraints)
- Create: `docs/superpowers/notes/2026-12-11-s1-linux-branches.md`

**Acceptance Criteria:**
- [ ] The note has a table with one row per branch removed: `| file:line (before) | condition | what it did |`. Below the table is a line `checked: <N> files`, where N is the number of files scanned, so that an empty table cannot pass unseen. A branch in a protected file is a row ending `left: protected`, and it is named in the report.
- [ ] The note lists the search terms used (`uname`, `Linux`, `linux`, `/proc/`, `xdg`, `systemd`, `sys.platform`, `process.platform`, `(deleted)`), with the hit count per term before and after.
- [ ] The suites of every changed file pass; the report names them and pastes each verdict line.

**Verify:** `grep -c '^checked: [0-9]' docs/superpowers/notes/2026-12-11-s1-linux-branches.md` → `1`

```json:metadata
{"files": ["docs/superpowers/notes/2026-12-11-s1-linux-branches.md"], "verifyCommand": "grep -c '^checked: [0-9]' docs/superpowers/notes/2026-12-11-s1-linux-branches.md", "acceptanceCriteria": ["one row per removed branch and a checked: N files line; protected ones left and named", "search terms with before/after counts", "suites of changed files pass with verdict lines"], "modelTier": "standard"}
```

---

### Task 12: Audit: nothing outside the engine acts on a pane

**Goal:** A note proves the parent spec's one-owner anti-goal. It lists every code path outside `engine/` that types into, Escapes, kills, closes, restarts or respawns a Claude pane, with its verdict, and none is left that acts on its own.

**Files:**
- Create: `docs/superpowers/notes/2026-12-11-s1-owner-audit.md`

**Acceptance Criteria:**
- [ ] The note has exactly three `## ` sections: `## Search`, `## Hits`, `## Verdict`. `## Search` lists each pattern (`send-keys`, `respawn-pane`, `kill-pane`, `kill-window`, `os.kill`, `process.kill`, `kill -`, `Escape`, `tmux-ctl tell`, `tmux-ctl keys`) with its hit count over `bin/ board/ tools/ claude/` (not `docs/`, not test files).
- [ ] `## Hits` has one row per hit: `| file:line | what it acts on | verdict |`. The verdict is one of `engine-called` (it runs only when the engine or a user command calls it), `user command` (a human-typed CLI), `not a Claude pane` or `FAIL`. The number of rows equals the sum of the `## Search` counts.
- [ ] `## Verdict` says `FAIL rows: 0`. A `FAIL` row is fixed in this task, or, if the fix is in a protected file, sent to the lead and named in the report.

**Verify:** `grep -c '^## ' docs/superpowers/notes/2026-12-11-s1-owner-audit.md` → `3`

```json:metadata
{"files": ["docs/superpowers/notes/2026-12-11-s1-owner-audit.md"], "verifyCommand": "grep -c '^## ' docs/superpowers/notes/2026-12-11-s1-owner-audit.md", "acceptanceCriteria": ["Search section with per-pattern hit counts", "one Hits row per hit with a verdict; rows equal the counts' sum", "Verdict FAIL rows: 0"], "modelTier": "standard"}
```

---

### Task 13: Real run: a hung process in a bg lane

**Goal:** On a scratch tmux server with a real engine, a hung run in a bg lane is killed after its cap, the caller's `tmux-ctl run` returns, and the lane's owner is told in its own pane. A hung command typed with no record is left alone.

**Files:**
- Create: `tools/tests/fixtures/s1/aged_state.zsh`. It seeds a state dir for Tasks 13 to 17: agent-status records and transcripts for a lead and two teammates, with mtimes from yesterday 23:50 to today 00:10.
- Create: `tools/tests/test_s1_bg_hung_run.zsh`

**Constraints:**
- Copy the harness of `tools/tests/test_desk_e2e.zsh` (scratch server through `lib.zsh`, `TC_ENGINE_DIR` in the test dir, an empty scratch git repo as the project's repo, a fake lead command). These differences change behaviour: the engine is always on (part b), so the test stops it by PID in its trap instead of waiting for its own exit; the scratch repo carries `docs/superpowers/run-caps.json` with the scaled `watchdog` timers; `TC_RUN_CAPS` points at a caps file giving `sleep 100000` a 5 s cap; and the aged state is sourced first.
- Since part b, `tt_setup` (`tools/tests/lib.zsh`) exports `TC_ENGINE_DIR="$TT_DIR/engine"` and `DEV_NO_ENGINE=1` itself: a scratch session starts no engine, and the test starts its own. For a fake Claude started through `tmux-ctl agent` or `engine pane start`, copy `tools/tests/test_pane_start_launchers.zsh` (part b): `TC_AGENT_CMD` runs `fake_claude_tui.zsh` in place of claude, and its `rows` helper reads the scratch engine db read-only.

**Acceptance Criteria:**
- [ ] The test caps give `sleep 100000` a cap of 5 s, and the scratch repo's `watchdog` section sets `r4_flat_s` to 2 and `tick_s` to 1. The engine runs `start --here` in the scratch session.
- [ ] `tmux-ctl run tests·mate 'sleep 100000'`, started from the `✦ mate` pane, returns 143 within cap + 2 snapshots + 20 s. The `✦ mate` pane receives the exact rule 4 agent line (Global Constraints), and `$TC_STATE/watch/kills.jsonl` (written by `watchdog/act.js`) has one line with `"bg_window": "tests·mate"`.
- [ ] `sleep 100001`, typed directly into the bg `shell` window with no record, is still alive at the end (checked by PID), and no kill line names it.
- [ ] The aged state is loaded first: while the run is watched, `tmux-ctl panes --json` lists the 3 agents from it with the right roles.
- [ ] Every process the test started is killed by PID in a `trap`, and `ps` shows none of them left. The test polls with deadlines and never sleeps a fixed time.

**Verify:** `zsh tools/tests/test_s1_bg_hung_run.zsh` → ends `ALL PASS`

```json:metadata
{"files": ["tools/tests/fixtures/s1/aged_state.zsh", "tools/tests/test_s1_bg_hung_run.zsh"], "verifyCommand": "zsh tools/tests/test_s1_bg_hung_run.zsh", "acceptanceCriteria": ["hung lane run killed after cap; caller's run returns 143", "lane owner told with the exact line; kills.jsonl bg_window", "no-record command left alive", "aged 3-agent state loaded", "trap cleanup by PID, no fixed sleeps"], "modelTier": "standard"}
```

---

### Task 14: Replay: a handoff whose relay never ran

**Goal:** §7 replay 1 on a scratch server: a lead gets the swap line and never writes a doc, and rule 1 (or rule 8 in queue mode) catches it within its timer.

**Files:**
- Create: `tools/tests/test_s1_replay_swap_no_doc.zsh`

**Acceptance Criteria:**
- [ ] With timers scaled down by the scratch repo's caps file (`r1_idle_s` 3, `r1_ask_s` 3, `swap_soft_tokens` 10): a fake lead whose tap reports 20 tokens, and which ignores the swap line, gets the swap line, then no `pane_close` (no doc), then the rule 1 nudge naming its work, then one ask (options `nudge|close|leave`). Rule 1 as built (part a, `engine/lib/engine/watchdog/rule1.js`) fires only with work pending: the lead's `open_tasks` above 0, or a lead-run spec whose turn is open (`runner='lead'`, `state='running'`). The test gives the lead one of the two. Rule 8 as built watches a spec in state `running`, not a queued one: with that lead-run spec open and `r8_progress_s` 5, the rule 8 ask (options `status|drop|leave`) fires as well.
- [ ] The aged state (`aged_state.zsh`) is loaded. Rule 1 as built skips a lead that has live teammates, whatever their state: the snapshot's `teammates` lists every teammate pane with a status record that is not `gone`. So the two aged teammates keep rule 1 off the lead until their panes are closed. The test checks this no-fire edge first, then closes them.
- [ ] Cleanup is by PID in a trap, with no fixed sleeps.

**Verify:** `zsh tools/tests/test_s1_replay_swap_no_doc.zsh` → ends `ALL PASS`

```json:metadata
{"files": ["tools/tests/test_s1_replay_swap_no_doc.zsh"], "verifyCommand": "zsh tools/tests/test_s1_replay_swap_no_doc.zsh", "acceptanceCriteria": ["swap line sent, no close without doc", "rule 1 nudge then ask; rule 8 ask for the running lead-run spec", "aged state; live teammates hold rule 1 until closed", "trap cleanup, no fixed sleeps"], "modelTier": "standard"}
```

---

### Task 15: Replay: an engine command in a chain

**Goal:** §7 replay 2. A lead runs `tmux-ctl engine done … && <more>`. The engine's next `[Engine] your turn` lands while the lead is busy, and the lead idles with the turn unclaimed. Rule 1 nudges it within its timer, naming the unclaimed turn.

**Files:**
- Create: `tools/tests/test_s1_replay_chained.zsh`

**Acceptance Criteria:**
- [ ] The fake lead (at `spinner` while its chain runs) receives the `your turn` line while busy and returns to its prompt without claiming it. Within `r1_idle_s` + 2 ticks its pane shows exactly `[Engine] idle <n> min with work pending: unclaimed your turn for <spec>`, and the feed has a `watchdog` row with `rule: 1`. `<spec>` is the spec's id as enqueued (its path), and the spec is lead-run (`runner='lead'`, `state='running'`: `rule1.js` `work()`). The aged state's two teammates are closed before the lead goes idle: rule 1 skips a lead with live teammates (Task 14).
- [ ] Mutation check, run once by the implementer: with rule 1's turn lookup removed, the nudge says `0 open tasks` or nothing fires, and the test fails. The report shows that failing run.
- [ ] The aged state is loaded, cleanup is by PID, and there are no fixed sleeps.

**Verify:** `zsh tools/tests/test_s1_replay_chained.zsh` → ends `ALL PASS`

```json:metadata
{"files": ["tools/tests/test_s1_replay_chained.zsh"], "verifyCommand": "zsh tools/tests/test_s1_replay_chained.zsh", "acceptanceCriteria": ["unclaimed turn named in the rule 1 nudge within timer", "watchdog feed row rule 1", "mutation run fails the test", "aged state, PID cleanup, no fixed sleeps"], "modelTier": "standard"}
```

---

### Task 16: Replay: wrap-up work, close not effective

**Goal:** §7 replay 3. A lead keeps working after its wrap-up, and its close does not take effect (the fake ignores `/exit`). Rule 5 retries the close and kills by PID, and the outcome is recorded.

**Files:**
- Create: `tools/tests/test_s1_replay_wrapup_close.zsh`

**Acceptance Criteria:**
- [ ] `engine pane close <pane>` on a fake that ignores `/exit` gives `pane_close` with outcome `killed`, verified, and the pane's PID is gone. A second fake that also ignores TERM is KILLed (after the same-command check).
- [ ] A finished job whose window is still held 2 s (the scaled `r5_close_s`) after the job's `ended_at` is closed by rule 5, and the feed has a `watchdog` row with `rule: 5`. Rule 5 as built (`watchdog/rule5.js`) times a pane from the pane table's `closed_at` or from the `ended_at` of the job that last held it; the `jobs` table has no `finished_at`.
- [ ] The aged state is loaded, cleanup is by PID, and there are no fixed sleeps.

**Verify:** `zsh tools/tests/test_s1_replay_wrapup_close.zsh` → ends `ALL PASS`

```json:metadata
{"files": ["tools/tests/test_s1_replay_wrapup_close.zsh"], "verifyCommand": "zsh tools/tests/test_s1_replay_wrapup_close.zsh", "acceptanceCriteria": ["ignored /exit ends killed and verified; TERM-ignoring fake KILLed", "rule 5 closes a finished job's held window, feed row", "aged state, PID cleanup, no fixed sleeps"], "modelTier": "standard"}
```

---

### Task 17: Replay: a lead with no transcript

**Goal:** §7 replay 4. A lead whose transcript never appears is restarted once by rule 6, and the user is asked about it once the restarted lead also has none.

**Files:**
- Create: `tools/tests/test_s1_replay_no_transcript.zsh`

**Acceptance Criteria:**
- [ ] A fake lead started through `engine pane start --role lead` that writes no transcript: after `r6_transcript_s` (scaled to 2 s), one `pane_restart`. After the restart there is still none, so one `watch_ask` with options `restart|close|leave` follows. `engine signal pane:<id> leave` clears it, and nothing more fires.
- [ ] That fake counts as stuck under rule 6 as built (part a, `engine/lib/engine/watchdog/rule6.js`): a lead at its prompt with a status record (`session_id`) and no token usage is waiting for its first message, and is never restarted. So the no-transcript fake has no agent-status record, or its tap reports token usage, and it is not the aged state's lead. A third fake at its prompt with a fresh status record, no usage and no transcript is never restarted (the second no-fire edge).
- [ ] A second fake that writes its transcript after 1 s is never restarted (the no-fire edge).
- [ ] The aged state is loaded, cleanup is by PID, and there are no fixed sleeps.

**Verify:** `zsh tools/tests/test_s1_replay_no_transcript.zsh` → ends `ALL PASS`

```json:metadata
{"files": ["tools/tests/test_s1_replay_no_transcript.zsh"], "verifyCommand": "zsh tools/tests/test_s1_replay_no_transcript.zsh", "acceptanceCriteria": ["one restart then one ask restart|close|leave; leave clears", "the stuck fake has no status record or reports usage; a lead waiting for its first message is never restarted", "a transcript-writing fake is never restarted", "aged state, PID cleanup, no fixed sleeps"], "modelTier": "standard"}
```

---

### Task 18: An approval hold keeps the turn for 10 min

**Goal:** A hold park keeps the spec's turn for 600 s, with the held worker live in its window. An answer in that time is typed to the same worker; with no answer, the spec hands over exactly as before.

**Files:**
- Modify: `engine/lib/engine/core.js` (the grace constant, turn, hold path, timer, restart)
- Create: `engine/test/engine_hold_turn.test.js`
- Modify: `engine/test/engine_holds_core.test.js`, `engine/test/engine_file_pass.test.js`

**Constraints:**
- Parent spec section "Added 2026-12-10 (user): an approval hold keeps the turn".
- engine-keeps-going is already on the branch: `git grep -q answerableWait HEAD -- engine/lib/engine/inbox.js` exits 0. If it does not, report **BLOCKED: engine-keeps-going is not on the branch** and write no code.
- Do not edit `engine/lib/engine/hold.js` (protected). The deny reason keeps its current text ("report status blocked … then stop"), so a held worker may still write a blocked report and stop. Inside the grace that report ends nothing, and an approve deletes it. The new reason text is the lead's step in the plan header.
- Only hold parks (`park(…, "core:hold:<id>", …)`) get the grace. Questions, failures, `needs_you`, budget, gate and every other park hand over at once, as today.
- `park()` still runs at hold time, unchanged: the wait row, the desk card and the `[Engine] awaiting you:` line go out before the grace starts.
- The grace is `const HOLD_KEEP_TURN_S = 600;` in `core.js`, on the line after `NEEDS_YOU_PARK_S` (currently `:61`), and it is exported. No `engine.json` key.
- Event names: `hold_kept_turn` (detail `{hold, until}`), `hold_resumed_in_place` (detail `{hold, hold_answer}`), `hold_grace_expired` (detail `{hold}`). Timer row: kind `hold_keep`, id `keep:<hold id>`, `due_at` = hold time + `HOLD_KEEP_TURN_S`.
- The only real-state access is the read-only `sqlite3 -readonly` query in Step 5. Never start, stop or signal the live engine.

**Acceptance Criteria:**
- [ ] Inside the grace: no other spec is started or dispatched, the held job stays `running`, its window is not closed, and a `ready` status or a report it writes anyway does not end it. `awaiting_you` is emitted at hold time.
- [ ] Approve inside the grace: the same window is told `approval <id> granted: retry the held call exactly as before`, the hook then allows the call, and there is no backend `start` or `resume`, no `close` and no `held_job_ended`. A report file written during the grace is removed.
- [ ] Deny inside the grace: the same window is told `denied: <note>. Continue without it, or report blocked.`, and no new job starts. Fail inside the grace: the spec ends `failed — <note>`, its window is closed and the next spec starts.
- [ ] No answer by 600 s: one `hold_grace_expired`, then `held_job_ended` with `how: "grace_expired"`, the window closes and the next queued spec starts. A later approve is stored (`answer_held`) and resumes a new job at the spec's turn, as before this task.
- [ ] The held window going away inside the grace (live, or not adoptable after a restart) hands over at once.
- [ ] A park that is not a hold hands over at once, with no `hold_kept_turn`.
- [ ] Delivery: an answer and the expiry in the same tick apply exactly one outcome, in either order. A restart (before or after the answer is signalled) keeps the same timer row and types the answer exactly once. Another spec's stored answer does not get ahead of the kept spec's.
- [ ] Real state: the read-only query in Step 5 prints the pre-change hand-over of 2026-12-10, and the task report quotes it beside the passing scratch-engine test.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_hold_turn.test.js test/engine_holds_core.test.js test/engine_hold.test.js test/improve_holds.test.js test/engine_file_pass.test.js test/desk_hold.test.js test/engine_queue_parking.test.js`

**Steps:**

- [ ] **Step 1: Write the failing tests.** Create `engine/test/engine_hold_turn.test.js` from the old plan's Task 44 Step 2: its harness notes, and the `js` block at `docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md` lines 1610 to 1802, verbatim, with each `// mutation:` line. Copy the harness of `engine_holds_core.test.js` (`mk`, `wrap`, `hook`, `held`, `stopWorker`, `APPROVE_TEXT`, the leak check) with the differences that note names (a second spec B, `adopt`, `HELD_B`, `budgetA`, `first: "B"`, `spentB`, `h.specB()`, `h.due()`, `PAST`). Nothing in those tests reads the deny reason text.
- [ ] **Step 2: Run them and see them fail.** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_hold_turn.test.js` → most tests fail with `Cannot read properties of undefined (reading 'due_at')` (there is no `hold_keep` timer). The window-gone, non-hold-park and cannot-adopt tests already pass: they pin behaviour that must not change.
- [ ] **Step 3: Implement in `core.js`.** Follow old plan Task 44 Step 4 (items 1 to 7: `keeping`, `keptSpec`, the turn in `holder`/`turnFreeFor`/`dispatch`, `onHold`, `onWorker` and `endHeldWithReport`, `onTimer` kind `hold_keep`, `apply` `hold_resume` in place, `resume()`, the export). The merge of main moved `core.js` lines, so find each function by name.
- [ ] **Step 4: Update the tests that pin the immediate hand-over** (old plan Task 44 Step 6, without its `hold.js` part). In `engine_holds_core` and `engine_file_pass`, a test that expects a held job to end on its report, `ready` or heartbeat, or that answers a hold and expects a backend `resume` or a second job, first moves the clock past the grace (`h.clock.t += core.HOLD_KEEP_TURN_S; await h.step(2);`). It then expects `how: "grace_expired"` where it expected `"report"`, `"ready"` or `"heartbeat_timeout"`. The one test `approve while the held worker is still in its window` becomes the in-place case: assert one tell and no second job. Change no other assertion. `engine_hold`, `improve_holds`, `desk_hold` and `engine_queue_parking` must pass unchanged. Run the Verify command → `# fail 0`, then run each `// mutation:` and report its failure. Then run the whole engine suite (Global Constraints) → `# fail 0`.
- [ ] **Step 5: Read the before-state from the live db (read-only).**

```bash
sqlite3 -readonly ~/.local/state/agent-board/engine/agent-board.sqlite "SELECT seq, strftime('%H:%M:%S',ts,'unixepoch','localtime'), replace(replace(spec,'docs/superpowers/specs/2026-12-04-',''),'-design.md',''), kind FROM events WHERE seq BETWEEN 4027 AND 4044 AND kind IN ('held','awaiting_you','signal','dispatched','answer_held') ORDER BY seq"
```

Expected (planner's run, 2026-12-10), five lines:

```
4027|14:44:49|s1-engine-owns-panes|held
4028|14:44:49|s1-engine-owns-panes|awaiting_you
4031|14:44:54|discord-noise-and-scout-sources|signal
4040|14:44:56|discord-noise-and-scout-sources|dispatched
4044|14:45:06|s1-engine-owns-panes|answer_held
```

Quote it in the report as the before-state: the turn was gone 5 s after the hold, and the answer that came 17 s after the hold was too late.

- [ ] **Step 6: Commit** `feat(engine): an approval hold keeps the turn for 10 min` (`git add` the four files).

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/test/engine_hold_turn.test.js", "engine/test/engine_holds_core.test.js", "engine/test/engine_file_pass.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_hold_turn.test.js test/engine_holds_core.test.js test/engine_hold.test.js test/improve_holds.test.js test/engine_file_pass.test.js test/desk_hold.test.js test/engine_queue_parking.test.js", "acceptanceCriteria": ["inside the grace no other spec is dispatched and the held window stays open", "approve inside the grace continues the same worker: no start, no resume, no held_job_ended", "deny and fail inside the grace act as before", "no answer by 600 s parks and hands over; a later answer resumes a new job", "window gone or not adoptable hands over at once; other parks never keep the turn", "answer/expiry order and engine restart apply exactly one outcome", "read-only live-db before-state quoted in the report"], "modelTier": "standard"}
```

---

### Task 19: The engine honours leadOnly tasks

**Goal:** A task with `"leadOnly": true` in its json:metadata gets no job. The engine records the skip, and after the spec's integration it hands those tasks to the lead, in one lead line and in the queue report.

**Files:**
- Modify: `engine/lib/engine/compile.js` (carry `leadOnly`)
- Modify: `engine/lib/engine/strategy/spec_driven.js` (no job; the skip event)
- Modify: `engine/lib/engine/core.js` (the `lead_tasks` event; the final reviewer's brief)
- Modify: `engine/lib/engine/lead.js` (the lead line)
- Modify: `engine/lib/engine/queue_report.js` (the list)
- Modify: `engine/lib/engine/integrate.js` (no lead-only verify command in the project tests)
- Create: `engine/test/engine_lead_only.test.js`

**Constraints:**
- Parent spec section "Added 2026-12-10 (user): the engine honours leadOnly tasks".
- Lead-only means `leadOnly === true`. A missing key, `false` or any other value is an ordinary task. `blockedBy` stays ignored, as today.
- Two new event kinds, and no existing kind changes: `lead_task_skipped` (detail `{task, text}`) and `lead_tasks` (detail `{tasks: [{n, subject}], text}`). Only `lead_tasks` goes into the `TEXT` map in `lead.js`: `publish` replays every event of a listed kind after the lead file's last seq, which is safe only for a kind with no old events.
- Exact lead line, task numbers in plan order: `[Engine] lead tasks: <spec id>: Task <n>, Task <m>`, where `<n>` is the task's position in `.tasks.json`, counted from 1 (`compile`'s `n`).
- The spec's outcome, state and turn are unchanged: the engine does not wait for the lead tasks. A spec the lead runs, a failed, denied or dropped spec, and a spec with no lead-only task send no line.
- A lead-only task with `userGate` parks nothing: the gate is the lead's, with the task.
- Never start, stop or signal the live engine.

**Acceptance Criteria:**
- [ ] A lead-only task in the middle of a plan and one at its end start no job, the other tasks are implemented and reviewed in order, and each skip gets one `lead_task_skipped` event.
- [ ] After an integration that ends `merged …`, `mr …` or `kept …`: exactly one `lead_tasks` event and one lead line naming both tasks in order, still one after an engine restart.
- [ ] A failed spec has no `lead_tasks` event, no lead line and no list in the report.
- [ ] A plan with no lead-only task, `"leadOnly": false` included, runs every task: no skip event, no line, no list.
- [ ] The queue report lists, under the spec, `- Lead tasks to run:` and one `  - Task <n>: <subject>` line per task (a leading `Task <k>:` in the subject is not repeated).
- [ ] The final review and re-review briefs name the lead-only tasks as not on this branch. Without `engine.json` `test`, the project tests run no lead-only `verifyCommand`.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_lead_only.test.js test/engine_strategy.test.js test/engine_compile.test.js test/engine_queue_report.test.js`

**Steps:**

- [ ] **Step 1: Write the failing tests.** Create `engine/test/engine_lead_only.test.js` from the `js` block at `docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md` lines 1922 to 2069 (old plan Task 45 Step 1), verbatim, with each `// mutation:` line.
- [ ] **Step 2: Run them and see them fail.** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_lead_only.test.js` → `# fail 8`, `# pass 1`. The pass is the no-lead-only test, which pins behaviour that must not change. Most of the others fail with `spec not done`.
- [ ] **Step 3: Implement.** Follow old plan Task 45 Step 3, items 1 to 6, including its code blocks for `core.js` (the `atomic` block in `apply`'s `set_state`/`done` branch, the `## Left to the lead` lines in `briefFor`) and `queue_report.js`. Find each function by name: Task 18 and the merge of main moved `core.js` lines.
- [ ] **Step 4:** Run the Verify command → `# fail 0`. Run each `// mutation:` line, see its test fail, undo it, and report the failures.
- [ ] **Step 5:** Run the whole engine suite (Global Constraints) → `# fail 0`. Update a test that pins the old behaviour of a plan with `leadOnly`; change no other assertion.
- [ ] **Step 6: Commit** `feat(engine): lead-only tasks start no job and are handed to the lead after integration`.

```json:metadata
{"files": ["engine/lib/engine/compile.js", "engine/lib/engine/strategy/spec_driven.js", "engine/lib/engine/core.js", "engine/lib/engine/lead.js", "engine/lib/engine/queue_report.js", "engine/lib/engine/integrate.js", "engine/test/engine_lead_only.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_lead_only.test.js test/engine_strategy.test.js test/engine_compile.test.js test/engine_queue_report.test.js", "acceptanceCriteria": ["lead-only tasks in the middle and at the end start no job; one skip event each; the others run in order", "after merged, mr or kept: exactly one lead line naming them in order, still one after a restart", "a failed spec sends no line and lists nothing", "no lead-only task or leadOnly false: runs as before", "the queue report lists the lead tasks with their subjects", "final review brief names them; project tests run no lead-only verify command"], "modelTier": "standard"}
```

---

### Task 20: Every suite green on the branch

**Goal:** All suites pass on the finished branch, and a note records each verdict line.

**Files:**
- Create: `docs/superpowers/notes/2026-12-11-s1-suite-run.md`

**Acceptance Criteria:**
- [ ] The note has one `- <suite>: <verdict line>` line per suite, with the verdict line copied from the runner:
  - `zsh tools/tests/all.zsh`: rc 0, or rc 4 (ALL PASS over budget, accepted here).
  - The whole engine suite: `# fail 0`.
  - `cd tools/discord-bridge && npm ci && npm test`: `# fail 0`.
  - The `claude/hooks` shell loop: no `FAIL` line, with an uncapped `grep -c FAIL` of 0.
- [ ] Each run goes through `tmux-ctl run … tests "(cd <worktree> && <cmd>); echo rc=\$?"`. A red file is rerun alone and compared with `main` before it is blamed on the branch (shared context: some files are red alone on main).

**Verify:** `grep -c '^- ' docs/superpowers/notes/2026-12-11-s1-suite-run.md` → `4`

**Steps:**

- [ ] **Step 1:** `tmux-ctl run -t 2400 tests "(cd $PWD && zsh tools/tests/all.zsh); echo rc=\$?"`. Copy the summary line and the `rc=` line.
- [ ] **Step 2:** `tmux-ctl run -t 900 tests "(cd $PWD/engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test --test-reporter=tap --test-timeout=540000 test/*.test.js 2>&1 | tail -12); echo rc=\$?"`. Copy the `# pass` and `# fail` lines.
- [ ] **Step 3:** `tmux-ctl run -t 600 tests "(cd $PWD/tools/discord-bridge && npm ci && npm test 2>&1 | tail -12); echo rc=\$?"`.
- [ ] **Step 4:** `tmux-ctl run -t 600 tests "(cd $PWD && for t in claude/hooks/tests/test-*.sh; do bash \"\$t\" || echo \"FAIL \$t\"; done > \"\$TMPDIR/s1c-hooks.log\" 2>&1; grep -c FAIL \"\$TMPDIR/s1c-hooks.log\")"` → `0`.
- [ ] **Step 5:** Write the note as four `- <suite>: <verdict line>` lines. Commit: `git add docs/superpowers/notes/2026-12-11-s1-suite-run.md`, then `git commit -m "docs(notes): S1 suite run" -- docs/superpowers/notes/2026-12-11-s1-suite-run.md`, ending the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["docs/superpowers/notes/2026-12-11-s1-suite-run.md"], "verifyCommand": "grep -c '^- ' docs/superpowers/notes/2026-12-11-s1-suite-run.md", "acceptanceCriteria": ["four suite verdict lines copied from the runners", "red files rerun alone and compared with main"], "modelTier": "mechanical"}
```
