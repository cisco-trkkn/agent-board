# S1 part b: the always-on loop and the launchers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the engine the always-on owner of every project's panes. Its loop keeps ticking after the queue. Dev, restore and a launchd keep-alive start it. It writes `lead-state.json`. Leads, workers and jobs start through `engine pane start`. The rules describe its watchdog, and `relay.py` and `lead-restart` are gone.

**Architecture:** This carries out old plan Tasks 24 to 31 of `docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md`, re-checked against the branch tip `20a4ef18` and refreshed at `0d5b6ed1` (see "Refresh" below the manifest). The pane verbs (`engine pane start|close|health|restart|swap`, `engine/lib/engine/panes.js`), the snapshot (`snapshot.js`), the pane table (`panetable.js`) and the watchdog runner (`watchdog/index.js`) exist (Tasks 1 to 13). Part a's ten rules are done: `engine/lib/engine/watchdog/rules.js` lists rules 1 to 10 at `0d5b6ed1`. Two of the old tasks are split where the old task joined deliverables: 25 into 2 and 27 into 2.

**Tech Stack:** node ≥ 22.13 (`engine/`, `node:test`, `node:sqlite`), Python 3 stdlib (`board/`, unittest), zsh (`bin/`, `tools/tests/*.zsh` on a scratch tmux server via `tools/tests/lib.zsh`).

**Spec:** `docs/superpowers/specs/2026-12-11-s1-b-loop-and-launchers-design.md`. It carries out the parent spec `docs/superpowers/specs/2026-12-04-s1-engine-owns-panes-design.md`; executors read the parent spec too.

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-11-s1-b-loop-and-launchers-design.md", "base": "0d5b6ed104e98416f79a8a04dd807931c0ad9740",
 "refreshed_from": {"base": "20a4ef18f912a1b4e6d60af6cadc9e8fd4888db9", "stale_paths": ["bin/tmux-ctl", "board/dream.py", "board/paneclass.py", "board/panes.py", "claude/orchestrator.md", "claude/plugin/skills/handoff/SKILL.md", "claude/plugin/skills/queue-mode/SKILL.md", "claude/plugin/skills/tmux-orchestrator/SKILL.md", "docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md", "docs/superpowers/specs/2026-12-04-s1-engine-owns-panes-design.md", "engine/lib/engine/cli.js", "engine/lib/engine/core.js", "engine/lib/engine/db.js", "engine/lib/engine/panes.js", "engine/lib/engine/panetable.js", "engine/lib/engine/snapshot.js", "engine/lib/engine/swap.js", "engine/lib/engine/watchdog/index.js", "engine/test/engine_cli.test.js", "tools/tests/test_plugin.zsh"]},
 "depends_on": [{"spec": "docs/superpowers/specs/2026-12-11-s1-a-watchdog-rules-design.md", "kind": "hard"}],
 "writes": [
  {"path": "engine/lib/engine/queue.js", "mode": "modify"}, {"path": "engine/lib/engine/cli.js", "mode": "modify"},
  {"path": "engine/test/engine_always_on.test.js", "mode": "create"}, {"path": "engine/test/engine_queue.test.js", "mode": "modify"},
  {"path": "engine/test/engine_idle.test.js", "mode": "modify"}, {"path": "engine/test/engine_cli.test.js", "mode": "modify"},
  {"path": "engine/test/engine_queue_parking.test.js", "mode": "modify"}, {"path": "engine/test/engine_stop.test.js", "mode": "modify"},
  {"path": "engine/lib/engine/launchd.js", "mode": "modify"}, {"path": "engine/test/engine_keepalive.test.js", "mode": "create"},
  {"path": "bin/dev", "mode": "modify"}, {"path": "board/restore.py", "mode": "modify"},
  {"path": "board/tests/test_restore_engine.py", "mode": "modify"}, {"path": "board/tests/test_restore_tick.py", "mode": "modify"},
  {"path": "tools/tests/lib.zsh", "mode": "modify"}, {"path": "tools/tests/test_dev_engine.zsh", "mode": "create"},
  {"path": "engine/lib/engine/lead_state.js", "mode": "create"}, {"path": "engine/test/lead_state.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/index.js", "mode": "modify"},
  {"path": "bin/tmux-ctl", "mode": "modify"}, {"path": "tools/tests/test_pane_start_launchers.zsh", "mode": "create"},
  {"path": "tools/lib/project.zsh", "mode": "modify"}, {"path": "tools/tests/test_ctl_project.zsh", "mode": "modify"},
  {"path": "claude/orchestrator.md", "mode": "modify"}, {"path": "claude/plugin/skills/tmux-orchestrator/SKILL.md", "mode": "modify"},
  {"path": "claude/plugin/skills/engine-queue/SKILL.md", "mode": "modify"}, {"path": "claude/plugin/skills/queue-mode/SKILL.md", "mode": "modify"},
  {"path": "tools/tests/test_plugin.zsh", "mode": "modify"},
  {"path": "board/sessions.py", "mode": "create"}, {"path": "board/tests/test_sessions.py", "mode": "create"},
  {"path": "board/relay.py", "mode": "modify"}, {"path": "board/server.py", "mode": "modify"}, {"path": "board/discord_ops.py", "mode": "modify"},
  {"path": "board/dream.py", "mode": "modify"}, {"path": "board/tests/test_orchestrator_path.py", "mode": "modify"},
  {"path": "board/tests/test_session_root_path.py", "mode": "modify"}, {"path": "tools/tests/test_remote_ask_guard.zsh", "mode": "modify"},
  {"path": "board/tests/test_discord_ops.py", "mode": "modify"}, {"path": "board/tests/test_discord_controls.py", "mode": "modify"},
  {"path": "board/tests/test_discord_wiring.py", "mode": "modify"}, {"path": "board/tests/test_relay.py", "mode": "modify"},
  {"path": "tools/tests/test_ctl_lead_restart.zsh", "mode": "modify"},
  {"path": "tools/tests/test_ctl_relay.zsh", "mode": "modify"}, {"path": "board/tests/fixtures/relay/README.md", "mode": "modify"},
  {"path": "board/tests/fixtures/relay/idle-lead-tasklist.txt", "mode": "modify"}, {"path": "board/tests/fixtures/relay/working-lead.txt", "mode": "modify"},
  {"path": "board/tests/fixtures/lead_capture/README.md", "mode": "create"}, {"path": "board/tests/fixtures/lead_capture/idle-lead-tasklist.txt", "mode": "create"},
  {"path": "board/tests/fixtures/lead_capture/working-lead.txt", "mode": "create"}, {"path": "board/tests/test_paneclass.py", "mode": "modify"},
  {"path": "board/paneclass.py", "mode": "modify"}, {"path": "claude/plugin/scripts/remote-ask-guard.sh", "mode": "modify"},
  {"path": "tools/tests/test_relay_alias.zsh", "mode": "create"}],
 "reads": ["docs/superpowers/specs/2026-12-04-s1-engine-owns-panes-design.md", "docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md",
  "engine/lib/engine/core.js", "engine/lib/engine/panes.js", "engine/lib/engine/snapshot.js", "engine/lib/engine/panetable.js",
  "engine/lib/engine/swap.js", "engine/lib/engine/db.js", "engine/lib/engine/paths.js", "engine/lib/engine/env.js",
  "engine/lib/engine/backend/claude_tmux.js", "engine/test/engine_backend.test.js", "board/lead_state.py", "board/panes.py",
  "tools/discord-bridge/lib/liveness.js", "bin/claude-orchestrator", "tools/tests/test_engine_start.zsh", "tools/tests/test_agent_env.zsh",
  "tools/tests/test_agent_launch.zsh", "tools/tests/test_layout.zsh", "tools/tests/fixtures/fake_claude_tui.zsh",
  "claude/plugin/skills/handoff/SKILL.md", "claude/plugin/scripts/lead-stop-guard.sh", "board/tests/test_improve_adapters.py",
  "board/tests/test_improve_apply.py", "engine/lib/engine/watchdog/rule3.js", "engine/lib/engine/watchdog/waits.js",
  "docs/superpowers/improve/protected.txt"],
 "produces": ["always-on engine loop", "engine keepalive install|status|uninstall", "engine start --keepalive", "lead-state.json (engine)",
  "board/sessions.py", "tmux-ctl agent via engine pane start", "relay alias (engine pane swap --doc)"],
 "consumes": ["engine pane start|restart|swap", "watchdog.tick", "snapshot pane rows", "watchdog [Engine] lines (part a)"],
 "tests": ["engine/test/engine_always_on.test.js", "engine/test/engine_keepalive.test.js", "engine/test/lead_state.test.js",
  "tools/tests/test_dev_engine.zsh", "tools/tests/test_pane_start_launchers.zsh", "board/tests/test_sessions.py",
  "tools/tests/test_relay_alias.zsh"]}
```

**Refresh (2026-12-11, job `s1-b-loop-and-launchers:refresh:1`):** `tmux-ctl registry stale` listed the 20 paths in `refreshed_from`. `base` moves to `0d5b6ed1`, the branch head after part a's last commit, which is where Task 1 starts. Like part a's, this base is a commit of this branch, not of `main`, so `registry stale` keeps printing `stale` until the branch merges. That is expected and needs no second refresh.

Changed on this branch since the old base (part a's 20 code commits; 7 of the old manifest's paths):
- `engine/lib/engine/watchdog/index.js`: the tick now runs the rules first, then reads the user's answers, then runs the actions, commits the timers, writes the heartbeat and runs the swap. Task 4's hook point is restated for this order (Task 4 Files and Step 3).
- `board/panes.py`: the snapshot gained the top-level keys `awake_live`, `discord_token` and `discord_held`, and the pane fields `open_tasks`, `task_in_progress` and `last_report`. Task 4 reads none of them. Its `classify` still reads the lead row's `mcp_discord`.
- `engine/lib/engine/snapshot.js`: `adopt` moved from `:45` to `:55` and now reopens a closed pane id that holds another agent (Task 6).
- `engine/lib/engine/panes.js`: `launchCall`'s `--trust` line is `:127` (Task 5). `engine/lib/engine/core.js`: `recordStop`, which writes `engine_stopped` with `by: "user"`, is `:1927` (Task 2). `engine/lib/engine/db.js` and `panetable.js` gained the `closed_pid` and `closed_sid` columns. No task reads them, and `db.js:72` is unchanged.
- Part a's rules type three `[Engine]` lines that the parent plan's list lacks. Task 7 gains a bullet for each.

Corrected while re-checking (these files did not change; the old text was wrong at `20a4ef18` too):
- Task 7: `queue-mode/SKILL.md:3` (the description) also holds `[Watch]`, and three of Task 7's files are protected (Global Constraints, "Protected files").
- Task 9: `_lead_event` is `board/discord_ops.py:515`, and the `lead-restart` help entry is 4 header lines (`bin/tmux-ctl:57-60`), so the `sed` end line moves by −4.

Changed on `main` since the commit this branch last merged (`94bd3994`; `main` is `8a39b523`, 63 files, 7 of them in this manifest). The tasks run on the branch, where these changes are not present, so every line number in this plan is the branch's. When `main` merges into this branch (not a task of this plan), expect:
- `bin/tmux-ctl`: `main`'s header is 5 lines longer and its help line reads `sed -n '2,93p'` (branch `'2,88p'`, `:1005`). Tasks 9 and 10 change the branch's end line, so the merge conflicts on that line. The merged end line is 93 minus the header lines this plan removed, and `tmux-ctl help | tail -1` must still print the `registry|engine` line.
- `claude/orchestrator.md`: `main` deleted the section that holds the relay line (`:63`) and moved its text to the handoff skill, and `main`'s `tools/tests/test_lead_rules.zsh:33` caps the file at 14000 bytes (`main`'s is 13997). The merge takes `main`'s deletion: Task 7's reworded relay line goes with the section and is not added again, or the cap fails. Task 7's `:12` edit merges cleanly and shortens the file.
- `claude/plugin/skills/tmux-orchestrator/SKILL.md`: `main` changed `:40` (the `context` row), next to Task 7's rows `:41-42`. Keep `main`'s `:40` and Task 7's two rows.
- `docs/superpowers/improve/protected.txt`: `main` adds `claude/plugin/skills/{resume-lead,handoff,tmux-orchestrator}/**`. After the merge an engine write to the tmux-orchestrator skill is held too.
- `board/dream.py`: `main` added `import redact` directly above `import relay` (`:33`). Task 8 changes that import, so keep `main`'s new imports and `import sessions`. `main`'s other change near `:75` is two lines above the `relay.root_for` call.
- `claude/plugin/skills/queue-mode/SKILL.md`: `main` changed `:31` and `:71`; Task 7 edits `:3` and `:63`. No overlap.
- `claude/plugin/skills/handoff/SKILL.md` (read only here): `main`'s edits leave the relay steps (`tmux-ctl relay <doc> --old-session <id>`) as they are, so B7 holds.

No `create` path of this manifest exists on `main` or on the branch (12 checked).

**Post-merge checklist (lead only, not engine tasks):** after the whole S1 branch merges to `main`, the lead runs the parent spec's "Post-merge checklist (lead)". That covers `tmux-ctl discord uninstall-watch`, restarting each live engine, `tmux-ctl engine keepalive install --project <p>` for each open project, then `tmux-ctl engine keepalive status --project <p>` → `loaded`. It then runs the interiors smoke test. No task of this plan touches `~/Library/LaunchAgents`, the live tmux server, the running engine or `~/.local/state`.

## Global Constraints

- The parent plan's Global Constraints hold unchanged: the snapshot contract, the `[Engine]` line texts, kills by PID only, redaction, and the scratch-server test rules. Read them in `docs/superpowers/plans/2026-12-04-s1-engine-owns-panes.md` §"Global Constraints".
- **Engine-run plan.** Each task runs unattended. No task may touch the live `agent-board` tmux server, the running engine, the board daemon, the bridges, `~/Library/LaunchAgents` or anything under `~/.local/state`. A test sets `HOME`, `TC_ENGINE_DIR`, `TC_STATE` and `AS_LAUNCHCTL` to scratch values where its code reads them.
- **Engine tests** run with `TMUX`, `TMUX_PANE` and `TMUX_DASH_TMUX_ARGS` unset, through `node --test` with one file per call (it caps the whole file). Long files (`engine_cli.test.js`, `engine_queue_parking.test.js`, `engine_backend.test.js`, about 2 min each) run with Bash `run_in_background`, never under the 120 s foreground cap. No Verify line uses `timeout`, which macOS lacks.
- **Protected files:** `engine/lib/engine/hold.js` and `claude/worker.md` are not edited by any task. `claude/worker.md` holds no `[Watch]`, `relay`, `lead-restart` or overseer text (checked at `20a4ef18`; unchanged at `0d5b6ed1`). Task 7 is the one task that writes protected files (`docs/superpowers/improve/protected.txt`): `claude/orchestrator.md`, `claude/plugin/skills/engine-queue/SKILL.md` and `claude/plugin/skills/queue-mode/SKILL.md`. An engine job's first write to each is denied with `held for approval <id>` and waits for the user's approval, so Task 7 does not run unattended: expect 3 holds, one per file. An approval is a pass for that file: the spec's later writes to it are allowed for 1 h (`engine/lib/engine/hold.js:353`).
- **Usage lines:** a new engine subcommand goes before `stop` in `SUBS` (`engine/lib/engine/cli.js:30`). The exact usage string is pinned in `engine/test/engine_cli.test.js:90` and its ending `|note|stop>` in `engine/test/engine_stop.test.js:246`; update both. `tmux-ctl help` prints its header with `sed -n '2,88p'` (`bin/tmux-ctl:1005`). A task that adds or removes a header line moves that end line by the same count, and checks that `tmux-ctl help | tail -1` prints the same line as before its edit (today the `registry|engine` line).
- **Exit codes kept:** `engine start` exits 4 when an engine runs. `tmux-ctl agent` keeps its output line `started worker '<name>' in window <session>:<name> (worktree <path>)` and its exit codes.
- Commits: conventional with scope, staged by path (`git add <paths>`, then `git commit -- <paths>`), ending with the attribution trailer your harness specifies.

**User decisions (already made):**
- Always-on engine with a launchd keep-alive per project; `engine start` on a running engine stays exit 4 (parent "Settled" 1).
- Leads, workers and jobs start through `engine pane start`; teammates are adopted from the snapshot (parent "Settled" 2).
- `tmux-ctl relay <doc>` stays as a one-line alias for `engine pane swap --doc` on the caller's own pane until S3 (parent goal 5, lead's call).
- S1's lead steps after the merge are a checklist, not plan tasks (user, 2026-12-10).

**Planner assumptions (this plan; sent to the lead in the planner's report):**
- B1: `engine start --preflight` no longer refuses an empty queue (exit 0). An always-on engine idles. Exit 1 stays for nothing else; 2 and 4 are unchanged.
- B2: `engine resume` keeps today's behaviour: it ends when the queue is finished and prints the outcomes. Only `engine start` (`--here`) is always on.
- B3: The keep-alive plist runs `tmux-ctl engine start --session <s> --keepalive` every 60 s (`StartInterval 60`, `RunAtLoad`), not launchd `KeepAlive`. The engine runs in a tmux window, not as launchd's child, so launchd cannot watch it. `--keepalive` starts nothing after the user's `engine stop` (the newest `engine_stopped` event with `by: "user"` is newer than the newest start). Dev and restore do not pass it, so they do restart a stopped engine.
- B4: Restore starts the engine for every restored project. Only a project with an unfinished queue counts towards the keep-awake hold (`ENGINE_UP`), as today. Without the queue check, every restore would take the hold.
- B5: The engine's `lead-state.json` is rewritten each tick, because `at` changes every tick and the bridge marks a file older than 180 s as down. `tool` is `null`: the snapshot carries no current tool. Until part c deletes `board/lead_state.py`, both writers write the same file atomically.
- B6: The `[Engine]` watchdog lines are explained in `engine-queue` SKILL.md, in place of its `[Watch]` section. `orchestrator.md` gets one line pointing there. This keeps the always-loaded rules short.
- B7: The relay alias keeps the lead-only check and the `claude-next` rename, so the handoff skill's text stays true without a second edit (parent "Left to the builder").
- B8: `lead_pane` and `prompt_for` move to `board/sessions.py` with the other helpers. Discord `/lead` still needs to find the lead pane, and the prompt text is pinned by `tools/tests/test_remote_ask_guard.zsh`.

## Review Focus

1. **Reboot with no unfinished queue:** restore starts each project's engine but takes no keep-awake hold, so the Mac can still sleep. Pinned by Task 3's `test_finished_queue_starts_the_engine_without_awake`.
2. **An idle engine with no queue** keeps `lead-state.json` fresh. Otherwise the bridge shows ⚠️ lead-down 180 s after the queue ends. Pinned by Task 4's `rewritten every tick`, with the mutation "skip unchanged content".
3. **The user's `tmux-ctl engine stop`** ends an always-on engine with exit 0, and the keep-alive does not start it again until dev or restore does. Pinned by Task 1's `engine stop ends the loop` and Task 2's `keepalive start after a user stop starts nothing`.
4. **`tmux-ctl agent` callers** parse its output and exit codes: a lead starting a worker, and the engine's backend reading `list-panes` after it. Both stay byte-identical through the engine path. Pinned by Task 5's `output line unchanged` and `engine_backend.test.js`.
5. **Discord `/lead restart` for a project whose lead is in `claude-next` or in a grouped session** finds the lead pane as `lead-restart` did. Pinned by Task 9's rows ported from `test_ctl_lead_restart.zsh` (`grouped project`, `claude-next`).

---

### Task 1: The always-on engine loop

**Goal:** `engine start` keeps ticking after the queue is finished, so the watchdog runs every `tick_s`. It prints `queue finished` once per queue, and only `engine stop` or an internal error ends it. Old Task 24.

**Files:**
- Modify: `engine/lib/engine/queue.js` (`run(eng, { project, alwaysOn, onFinished })`)
- Modify: `engine/lib/engine/cli.js` (`runLoop`, `cmdStart`, `preflight`)
- Create: `engine/test/engine_always_on.test.js`
- Modify: `engine/test/engine_queue.test.js` (`:189`, `:310`), `engine/test/engine_idle.test.js` (`:269` "with nothing parked and nothing queued the engine ends"), `engine/test/engine_cli.test.js`, `engine/test/engine_queue_parking.test.js` (only tests that awaited `engine start` returning 0)

**Acceptance Criteria:**
- [ ] `queue.run(eng, { project, alwaysOn: true })` does not return when `eng.finish()` answers true. It calls `onFinished()` once for the `queue_finished` event that finish wrote, then goes on ticking (`eng.wait()` between ticks). A second queue enqueued later and finished calls it once more.
- [ ] With `alwaysOn`, the loop returns 0 only for a forced stop (`eng.stopAsked`, the `engine stop` row, after `recordStop`) and 1 when `eng.halted`. Without `alwaysOn` (`engine resume`, B2), behaviour is unchanged.
- [ ] `cmdStart` passes `alwaysOn: true` and an `onFinished` that prints `queue finished` through `io.out`. After the loop it prints `engine stopped: tmux-ctl engine start continues it` only for rc 1. `SIGINT`/`SIGTERM` still exit 130.
- [ ] `preflight` returns 0 with nothing queued (B1). The checks for exit 2 (repo refusal) and 4 (an engine running) are unchanged.
- [ ] Tests that awaited the loop's return after the queue are updated to send `engine stop` (or `eng` stop row) after `queue finished` instead. Their other assertions are unchanged. `engine_idle.test.js:269` becomes "with nothing parked and nothing queued the engine idles until stopped".

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_always_on.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_queue.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_idle.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_stop.test.js` → each file ends `# fail 0`

**Steps:**

- [ ] **Step 1: Write `engine/test/engine_always_on.test.js`**, using the `engine_idle.test.js` harness (`mk`, fake backend, injected clock):
  - `keeps ticking with no queue`: start with no spec, step 5 ticks, assert the loop has not resolved and `eng.tick` ran 5 times; then a stop row → resolves 0.
  - `queue finished once per queue`: enqueue one spec, run it to done → `onFinished` called once; 5 idle ticks → still once (mutation: call `onFinished` on every tick where finish is true → count 6); enqueue a second spec, done → twice.
  - `engine stop ends the loop`: stop row → rc 0, one `engine_stopped` event.
  - `halted returns 1`: force `eng.halted` → rc 1.
  - `preflight with nothing queued is 0`: `p.run(["start", "--preflight"])` on an empty project → code 0, no stderr line.
- [ ] **Step 2: Run** the Verify command → the new file FAILs (`alwaysOn` ignored: the loop resolves 0 after the queue).
- [ ] **Step 3: Implement** `run(eng, { project, alwaysOn = false, onFinished = () => {} })` in `queue.js`. Keep the `queue_finished` dedupe keyed on the event's `seq`, so a finish that writes no new event calls nothing. Wire `runLoop(eng, project, opts)` and `cmdStart` in `cli.js`, and drop the empty-queue refusal from `preflight`.
- [ ] **Step 4: Update** `engine_queue.test.js:189` (preflight after the queue: code 0) and `:310` (rename the test; the empty-project case is now 0, the lock case stays 4, the pending-row case stays 0), and `engine_idle.test.js:269`.
- [ ] **Step 5: Run** the Verify command → `# fail 0` for each file. Then, in the background (`run_in_background`, about 2 min each), run `env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_cli.test.js` and the same for `test/engine_queue_parking.test.js`. Update any test that waited for `engine start` to return after its queue, then re-run → `# fail 0`.
- [ ] **Step 6: Commit** `feat(engine): the loop stays up after the queue, ticking the watchdog` with the files above.

```json:metadata
{"files": ["engine/lib/engine/queue.js", "engine/lib/engine/cli.js", "engine/test/engine_always_on.test.js", "engine/test/engine_queue.test.js", "engine/test/engine_idle.test.js", "engine/test/engine_cli.test.js", "engine/test/engine_queue_parking.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_always_on.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_queue.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_idle.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_stop.test.js", "acceptanceCriteria": ["start ticks on after the queue; queue finished printed once per queue", "only engine stop (0) or halted (1) ends it; resume unchanged", "preflight with nothing queued exits 0; 2 and 4 unchanged", "updated tests keep their other assertions"], "modelTier": "standard"}
```

---

### Task 2: `engine keepalive`: one launchd job per project

**Goal:** `tmux-ctl engine keepalive install|status|uninstall [--project P] [--session S]` manages a LaunchAgent that starts the project's engine every 60 s when none runs (B3). `engine start --keepalive` starts nothing after the user's `engine stop`. Old Task 25, first half.

**Files:**
- Modify: `engine/lib/engine/launchd.js` (`keepAliveLabel(project)`, `keepAlivePlist(project, session, repo)`, `keepAliveInstall(io, opts)`, `keepAliveStatus(io, opts)`, `keepAliveUninstall(io, opts)`)
- Modify: `engine/lib/engine/cli.js` (`SUBS` gains `keepalive` before `stop`; `cmdKeepalive`; `preflight` and `cmdStart` accept `--keepalive`)
- Create: `engine/test/engine_keepalive.test.js`
- Modify: `engine/test/engine_cli.test.js:90`, `engine/test/engine_stop.test.js:246` (usage string)

**Acceptance Criteria:**
- [ ] The plist is built like `wakePlist()` (`launchd.js:69`), with these differences and no others: `Label` is `com.user.agent-board-engine.<project>`; `ProgramArguments` are `[tmuxCtlPath(), "engine", "start", "--session", <session>, "--keepalive"]`; `WorkingDirectory` is the project's main checkout (the cwd's `mainRoot`), not this checkout; `StartInterval` is 60, not 900. `RunAtLoad` stays true and `EnvironmentVariables` are the same.
- [ ] `install` backs up an existing plist (`.bak-YYYYMMDD`, as `install`), writes the plist, runs `bootout` then `bootstrap gui/<uid> <file>`, and prints `installed <file>`. `status` prints `loaded` or `not loaded`. `uninstall` boots it out, removes the file, and prints `removed <file>`, or `not installed` when there is none. Off macOS each prints `macOS only` and exits 2.
- [ ] `--session` defaults to the project name. `--project` resolves as for other subcommands.
- [ ] Every test runs with `HOME` set to a temp dir and `AS_LAUNCHCTL` set to a recording stub. No test reads or writes the real `~/Library/LaunchAgents`.
- [ ] `engine start --preflight --keepalive` exits 0 and prints one line `engine: start: stopped by the user: the keep-alive leaves it` without starting, when the project's newest `engine_stopped` event with `by: "user"` is newer than its newest engine start. `recordStop` writes that event (`core.js:1927` at `0d5b6ed1`). Without `--keepalive`, or with no such stop, preflight is as Task 1 leaves it. `tmux-ctl engine start` already passes extra flags to both the preflight and `start --here` (`bin/tmux-ctl:963`, `:977`). `start --here` must accept and ignore `--keepalive`.
- [ ] The usage string in `engine_cli.test.js:90` reads `…|pane|note|keepalive|stop> ...`, and `engine_stop.test.js:246` still passes.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_keepalive.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_stop.test.js` → each ends `# fail 0`

**Steps:**

- [ ] **Step 1: Write `engine/test/engine_keepalive.test.js`** with a temp `HOME`, `AS_LAUNCHCTL` pointing at a script that appends its argv to a log and exits 0 (for `print`, exit 0 when a `loaded` file exists, else 113), `AS_PLUTIL` unset, and `process.platform` darwin (skip the file off macOS with `t.skip`):
  - `plist content`: `readPlist` of the installed file has Label `com.user.agent-board-engine.proj`, ProgramArguments ending `engine start --session proj --keepalive`, StartInterval 60, RunAtLoad true, WorkingDirectory the repo root.
  - `install bootstraps`: the log holds `bootout gui/<uid>/com.user.agent-board-engine.proj` then `bootstrap gui/<uid> <file>`.
  - `status loaded and not loaded`.
  - `uninstall removes`: file gone, `bootout` logged; a second uninstall prints `not installed`.
  - `keepalive start after a user stop starts nothing`: a project db with an `engine_stopped` event (`by: "user"`) newer than its last start → `start --preflight --keepalive` exits 0 with the line above (mutation: ignore `--keepalive` → exit 0 with no line, and the test asserts the line).
  - `keepalive start with no stop`: preflight exits 0 with no line.
- [ ] **Step 2: Run** → FAIL (`keepalive` is not a subcommand: exit 2 with the usage line).
- [ ] **Step 3: Implement** the five functions in `launchd.js` and `cmdKeepalive(args, io)` in `cli.js`. Add `keepalive` to `SUBS` before `stop`, and handle `--keepalive` in `preflight`/`cmdStart`. Read the start time from the newest event the engine writes when it starts; find its kind in `core.js`.
- [ ] **Step 4: Update** `engine_cli.test.js:90`. Run the Verify command → `# fail 0`. Then run `test/engine_cli.test.js` in the background → `# fail 0`.
- [ ] **Step 5: Commit** `feat(engine): engine keepalive, one launchd job per project`.

```json:metadata
{"files": ["engine/lib/engine/launchd.js", "engine/lib/engine/cli.js", "engine/test/engine_keepalive.test.js", "engine/test/engine_cli.test.js", "engine/test/engine_stop.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_keepalive.test.js && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_stop.test.js", "acceptanceCriteria": ["plist = wakePlist with label, args, workdir, StartInterval 60 differences only", "install/status/uninstall through the launchctl seam with a temp HOME", "--keepalive start after a user stop starts nothing", "usage string updated in both pinning tests"], "modelTier": "standard"}
```

---

### Task 3: Dev and restore start the engine

**Goal:** `bin/dev` starts the project's engine after it creates the session. Restore starts the engine for every restored project, while only an unfinished queue takes the keep-awake hold (B4). Old Task 25, second half.

**Files:**
- Modify: `bin/dev` (after the session exists and before the layout)
- Modify: `board/restore.py` (`_resume_engine`, `:493`)
- Modify: `board/tests/test_restore_engine.py`
- Modify: `tools/tests/lib.zsh` (`tt_setup`: `export DEV_NO_ENGINE=1`, next to `TC_OVERSEER=0`)
- Create: `tools/tests/test_dev_engine.zsh`

**Acceptance Criteria:**
- [ ] When `bin/dev` creates a session (not on reattach), it runs `tmux-ctl engine start --session <name>` from `$root`, with `TMUX` and `TMUX_PANE` unset and `TMUX_DASH_TMUX_ARGS="-S <sock>"` (the `sock` dev already reads for the layout). This is the outside-tmux path of `tmux-ctl engine start` (`bin/tmux-ctl:943`), so the engine belongs to the new session, whatever pane dev was typed in. Exit 0 and 4 are success. Any other exit prints one line `dev: engine start failed (rc <n>)` to stderr, and dev goes on. `DEV_NO_ENGINE=1` skips the start.
- [ ] `tools/tests/lib.zsh` exports `DEV_NO_ENGINE=1` with a one-line comment (scratch sessions start no engine; `test_dev_engine.zsh` turns it on).
- [ ] `_resume_engine` starts the engine for every restored project that has a session and a folder. A project whose `engine status --unfinished` exits 0 sets `res["engine"]` to `resumed` (rc 0) or `already running` (rc 4), as today. Any other project sets `up` (rc 0 or 4). `ENGINE_UP` (`restore.py:490`) is unchanged, so only an unfinished queue takes the keep-awake hold.
- [ ] `test_restore_engine.py`: `test_finished_queue_starts_no_engine` becomes `test_finished_queue_starts_the_engine_without_awake`. It asserts one `engine start --session` call for that project, `res["engine"] == "up"`, and no `awake on` call. Mutation: put `up` in `ENGINE_UP` → an `awake on` call → FAIL. The other tests keep their assertions.
- [ ] `test_dev_engine.zsh`, on a scratch server with the stub `node` from `test_engine_start.zsh` (copied; its only difference is that every preflight exits 0): `bin/dev <repo>` with `DEV_NO_ATTACH=1 DEV_NO_LEAD=1` and `DEV_NO_ENGINE` unset → the stub log shows `start --preflight` and then `start --here`, and `<name>-bg` has a window `engine`. A second `bin/dev` (reattach) → no new preflight line. With `DEV_NO_ENGINE=1` on a fresh name → no preflight line. It prints how many log lines it checked.

**Verify:** `python3 -m unittest board.tests.test_restore_engine && zsh tools/tests/test_dev_engine.zsh` → `OK`, then `ALL PASS`

**Steps:**

- [ ] **Step 1: Write the tests** above; run → FAIL (no engine call from dev; no `engine start` for a finished queue).
- [ ] **Step 2: Implement** in `bin/dev` and `restore.py`; add the `lib.zsh` line.
- [ ] **Step 3: Run** the Verify command; then `zsh tools/tests/test_layout.zsh`, `zsh tools/tests/test_fresh_path.zsh` and `python3 -m unittest board.tests.test_restore_tick` → `ALL PASS` / `OK` (dev's scratch callers start no engine).
- [ ] **Step 4: Commit** `feat(dev): dev and restore start the project's engine`.

```json:metadata
{"files": ["bin/dev", "board/restore.py", "board/tests/test_restore_engine.py", "tools/tests/lib.zsh", "tools/tests/test_dev_engine.zsh"], "verifyCommand": "python3 -m unittest board.tests.test_restore_engine && zsh tools/tests/test_dev_engine.zsh", "acceptanceCriteria": ["dev starts the engine on session create (0/4 ok, DEV_NO_ENGINE skips, outside-tmux path)", "lib.zsh exports DEV_NO_ENGINE=1", "restore starts every project's engine; only unfinished queues count for awake", "scratch dev test: engine window on create, none on reattach or with DEV_NO_ENGINE"], "modelTier": "standard"}
```

---

### Task 4: The engine writes `lead-state.json`

**Goal:** On each watchdog tick, the engine writes `<discord dir>/<project>/lead-state.json` for a project with a Discord bridge. The file has the keys and value forms `board/lead_state.py` writes, built from the snapshot, so the bridge's `liveness.js` keeps its marks and ❓ reply (parent assumption A1). Old Task 26.

**Files:**
- Create: `engine/lib/engine/lead_state.js` (`classify(snap) -> {state, reason}`, `transcriptInfo(path, cache) -> {text, mid, queued}`, `compute(snap, info, prev, now) -> object`, `write(file, obj)`, `tick(ctx, snap, now)`)
- Modify: `engine/lib/engine/watchdog/index.js` (call `lead_state.tick` once per watchdog tick that has a snapshot, after the heartbeat line `feed.append(… feed.beat(…))` at `:205` and before the swap block at `:207`; a throw is one warn line, never stops the tick)
- Create: `engine/test/lead_state.test.js`

**Acceptance Criteria:**
- [ ] The keys and order are those of `lead_state.compute` (`board/lead_state.py:158`): `at, state, since, tool, queued, last_read_text, last_read_message_id, holder, reason, window`. `at`/`since` are ISO UTC with seconds and `Z`. `window` is `claude`. `tool` is `null` (B5).
- [ ] `classify` follows `lead_state.classify` with the snapshot as its input. No pane with role `lead` in window `claude`, or that pane in state `gone`, gives `down` with reason `no claude in the lead window`. The lead's `mcp_discord !== "connected"` gives `down`, `bot not held`. State `permission` or `question` gives `needs_you`. State `spinner`, or `prompt` while any other pane of the project is in `spinner` (`overview.lead_state`'s teammate rule), gives `busy`. Anything else gives `ready`.
- [ ] `since` carries over from the previous file when its `state` is the same. `transcriptInfo` ports `transcript_info` (`lead_state.py:75`): the last 1 MiB, channel `plugin:discord:discord` user rows and `queued_command` attachments, the newest `<channel>` tag, text cut to 200, and the queue ops `enqueue|dequeue|remove|popAll`. It is cached by `(size, mtimeMs)`, and the previous file's read is carried when the tail has none.
- [ ] A file is written only when `<discord dir>/<project>/bridge.json` exists. The discord dir is the one `tc_env.discord_dir` resolves (read `board/tc_env.py`). The write is atomic (temp file in the same dir, then rename) and happens every tick, because `at` changes (B5).
- [ ] The test runs `tools/discord-bridge/lib/liveness.js` `pick` and `replyLine` on the node output for 3 cases: working (`busy` → ⏳), idle (`ready` → 📨, or 👀 when read), and down (no lead pane → ⚠️). It asserts the same reaction as for the Python output on the same case. The Python side is `python3 -I -c` running `lead_state.compute` on the equivalent record, with `now` fixed.

**Verify:** `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/lead_state.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write `engine/test/lead_state.test.js`:**
  - `classify table`: one row per state rule above.
  - `keys and forms match python`: for each of the 3 cases, `Object.keys(node)` equals the Python dict's keys, and both `pick` results are equal.
  - `since carried while the state holds`.
  - `transcript read`: a fixture transcript with two channel rows, one `queued_command` attachment and an enqueue/dequeue pair → the newest text, its `message_id`, and `queued` 1.
  - `since across midnight`: the previous file's `since` is `…T23:59:50Z` of the day before, the state is the same, and `now` is 00:00:20 → `since` is unchanged (an aged fixture, plan rule e2e §4).
  - `rewritten every tick`: two ticks 15 s apart with the same snapshot → `at` differs in the file. Mutation: skip the write when only `at` changed → FAIL.
  - `no bridge.json, no file`.
  - `atomic`: a crash between temp and rename leaves the old file whole (stub `fs.renameSync` to throw).
- [ ] **Step 2: Run** → FAIL (module missing).
- [ ] **Step 3: Implement** `lead_state.js` and the one call in `watchdog/index.js` `tick`. Since part a the tick's order is rules (`:141`), answers, actions (`:172`), timer commit, heartbeat (`:205`), swap (`:207`). The call goes between the heartbeat and the swap, on the tick's own snapshot `snap`. It runs whether or not a close ran in this tick: the swap's `!closed` guard does not cover it, and a state a close made old is corrected on the next tick.
- [ ] **Step 4: Run** the Verify command → `# fail 0`; then `node --test test/watchdog_core.test.js` (same env) → `# fail 0`.
- [ ] **Step 5: Commit** `feat(engine): write lead-state.json from the snapshot`.

```json:metadata
{"files": ["engine/lib/engine/lead_state.js", "engine/lib/engine/watchdog/index.js", "engine/test/lead_state.test.js"], "verifyCommand": "cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/lead_state.test.js", "acceptanceCriteria": ["same keys and value forms as lead_state.py; liveness pick agrees with python on busy/ready/down", "classify from the snapshot per lead_state.classify", "transcript info ported with cache and carry", "written only with bridge.json, atomically, every tick"], "modelTier": "standard"}
```

---

### Task 5: `tmux-ctl agent` starts its pane through the engine

**Goal:** `tmux-ctl agent` starts its window through `engine pane start --role worker` (or `--role job` when `ENGINE_JOB` is set), so every worker and engine job gets a pane-table row and a `pane_start` event. Its CLI, output line and exit codes stay the same. Old Task 27, first half.

**Files:**
- Modify: `bin/tmux-ctl` (`agent)`, `:649-696`)
- Modify: `engine/lib/engine/cli.js` (`PANE_FLAGS` `:952` gains `--trust`; `PANE_USAGE` `:949`)
- Modify: `tools/tests/lib.zsh` (`tt_setup`: `export TC_ENGINE_DIR="$TT_DIR/engine"`, so a scratch `agent` call writes no db under `~/.local/state`)
- Create: `tools/tests/test_pane_start_launchers.zsh`

**Acceptance Criteria:**
- [ ] After its own checks (name, brief, word count, the user-config warning: unchanged and still first), `agent)` runs the engine CLI as `node <checkout>/engine/bin/engine.js pane start --role <worker|job> --window <name> --session "$SESSION" --project "$FEEDKEY"`, passing on `--dir`, `--brief <file>`, `--resume`, `--model`, `--effort`, each `--env K=V` and `--trust`. A task given on the command line goes to a temp brief file that the started agent no longer needs once `_launch` has read it. The environment gives `ENGINE_*` through to `_launch`, which requires `ENGINE_JOB` for a job.
- [ ] No recursion: the path is `agent` → engine CLI `pane start` → `tmux-ctl _launch` → `launch_pane`. `_launch` never calls `agent` or the engine. `engine pane start` needs no running engine: it opens the db (WAL, `busy_timeout` 5000, `db.js:72`).
- [ ] On success, `agent` prints exactly today's line: `started worker '<name>' in window <session>:<name> (worktree <path>)`, with the same worktree rule (`--dir`'s root, else `.claude/worktrees/<name>`), and exits 0. On failure it prints the engine's error line with the `tmux-ctl: ` prefix and exits 2, as `die` does today.
- [ ] `--trust`: `_launch` does not accept `--trust` as a pane-start flag today. Add `--trust` to `PANE_FLAGS` and pass it to `panes.start`'s `opts.trust`, which `launchCall` already forwards (`panes.js:127`). The `trust` log lines `agent --trust` printed still reach stdout, so `claude_tmux.js:153` still finds them.
- [ ] With `TC_ENGINE=0`, or no `node` on PATH, `agent` launches through `launch_pane` directly, as today, and prints one stderr line `tmux-ctl: engine not running: pane not registered`. The engine adopts the pane at its next snapshot.
- [ ] `test_pane_start_launchers.zsh`, on a scratch server with `fake_claude_tui.zsh` as the claude command (the seam `test_agent_launch.zsh` uses):
  - `tmux-ctl agent w1 --brief f` → the `panes` table under `TC_ENGINE_DIR` has row `w1` role `worker` and one `pane_start` event.
  - `ENGINE_JOB=7 … agent j1 --dir <wt> --brief f` → row role `job`.
  - `output line unchanged`: the line equals the pre-change format for the same inputs.
  - `TC_ENGINE=0` → the window starts and the warning line is printed.
- [ ] `zsh tools/tests/test_agent_env.zsh` and `zsh tools/tests/test_agent_launch.zsh` pass unchanged, and `engine/test/engine_backend.test.js` passes with no change to `claude_tmux.js`.

**Verify:** `zsh tools/tests/test_pane_start_launchers.zsh && zsh tools/tests/test_agent_env.zsh && zsh tools/tests/test_agent_launch.zsh` → each ends `ALL PASS`

**Steps:**

- [ ] **Step 1: Write `test_pane_start_launchers.zsh`** with the four checks; read the db with `node -e` through `node:sqlite` (read-only). Run → FAIL (no row: `agent` does not go through the engine).
- [ ] **Step 2: Implement** the `agent)` change, the `--trust` pane flag in `cli.js`, and the `lib.zsh` line. Update the `cli.js` `PANE_USAGE` string for `--trust` (`cli.js:949`). Run the Verify command → `ALL PASS`.
- [ ] **Step 3: Run**, in the background, `cd engine && env -u TMUX -u TMUX_PANE -u TMUX_DASH_TMUX_ARGS node --test test/engine_backend.test.js` (about 130 s) → `# fail 0`, and `node --test test/panes_start.test.js` (same env) → `# fail 0`.
- [ ] **Step 4: Commit** `feat(tmux-ctl): agent starts its pane through engine pane start` with `bin/tmux-ctl engine/lib/engine/cli.js tools/tests/lib.zsh tools/tests/test_pane_start_launchers.zsh`.

```json:metadata
{"files": ["bin/tmux-ctl", "engine/lib/engine/cli.js", "tools/tests/lib.zsh", "tools/tests/test_pane_start_launchers.zsh"], "verifyCommand": "zsh tools/tests/test_pane_start_launchers.zsh && zsh tools/tests/test_agent_env.zsh && zsh tools/tests/test_agent_launch.zsh", "acceptanceCriteria": ["agent -> engine pane start -> _launch, no recursion; worker and job rows with pane_start", "output line and exit codes unchanged; trust lines still printed", "TC_ENGINE=0 or no node: direct launch with one warning line", "test_agent_env, test_agent_launch and engine_backend pass unchanged"], "modelTier": "standard"}
```

---

### Task 6: Leads start through `engine pane start`

**Goal:** The three lead launchers start the lead through `engine pane start --role lead`, so each new lead gets a pane-table row and a `pane_start` event: `bin/dev` for a new session, `tools/lib/project.zsh` (`project start`, with its Discord greeting prompt) and restore (a lead resumed with `--resume <sid>`). Old Task 27, second half.

**Files:** `bin/dev`, `tools/lib/project.zsh` (`_pj_start`, `:66-83`), `board/restore.py` (the `DEV_CLAUDE_CMD` lead command, `:460-475`), `board/tests/test_restore_tick.py`, `tools/tests/test_ctl_project.zsh`, `tools/tests/test_pane_start_launchers.zsh` (extend)

**Constraints:**
- One launch path. `engine pane start --role lead` runs `tmux-ctl _launch --role lead`, which respawns the `claude` window's pane with `bin/claude-orchestrator` from the session root (`bin/tmux-ctl:343-395`). A launcher never types `claude-orchestrator` into a pane itself.
- A prompt (project's greeting) goes in as `--brief <file>`; a restored lead as `--resume <sid>` plus the restore prompt (`restore.RESUME_PROMPT`) as its brief. `_launch`'s lead line puts the brief text after the flags (`bin/tmux-ctl:367`).
- Test seams stay: `TC_LEAD_CMD` replaces the orchestrator command inside `_launch` (`bin/tmux-ctl:368`); `DEV_CLAUDE_CMD` may remain as a test-only override that types a command and bypasses the engine (the snapshot then adopts the pane). No production caller (`project.zsh`, `restore.py`) sets it after this task. `DEV_NO_LEAD` keeps its meaning.
- Called outside tmux (dev from a terminal, restore from launchd, `project start` from Discord): pass `--session <name> --project <feed key>` and point the engine CLI at the session's server (`TMUX_DASH_TMUX_ARGS="-S <sock>"`, `TMUX`/`TMUX_PANE` unset), as Task 3 does for `engine start`.
- `bin/claude-orchestrator` is not changed: a lead started by hand in a pane is adopted by the snapshot (`snapshot.js:55` `adopt`).
- No live state: every test uses the scratch server, `TC_ENGINE_DIR` under `TT_DIR` (Task 5's `lib.zsh` line) and `fake_claude_tui.zsh` through `TC_LEAD_CMD`.

**Acceptance Criteria:**
- [ ] `test_pane_start_launchers.zsh` gains: `bin/dev <repo>` (`DEV_NO_ATTACH=1`, `DEV_NO_ENGINE=1`, `TC_LEAD_CMD` = the fake) → the `claude` pane has a `panes` row with role `lead` and one `pane_start` event; `project start <name>` with a `bridge.json` channel → the same, and the fake's argv/brief dump holds the greeting prompt; a second `bin/dev` (reattach) → no second `pane_start`.
- [ ] `test_restore_tick.py`: the restored lead's start is `engine pane start --role lead --session <s> --resume <sid> --brief <file>` (the file holds `RESUME_PROMPT`); a project without a lead record starts no lead (`DEV_NO_LEAD`). The assertions on `DEV_CLAUDE_CMD` (`:133-158`) are replaced by these, with the env-scrub assertions kept.
- [ ] `zsh tools/tests/test_ctl_project.zsh`, `zsh tools/tests/test_layout.zsh` and `zsh tools/tests/test_fresh_path.zsh` pass.

**Verify:** `zsh tools/tests/test_pane_start_launchers.zsh && python3 -m unittest board.tests.test_restore_tick board.tests.test_restore_engine && zsh tools/tests/test_ctl_project.zsh && zsh tools/tests/test_layout.zsh` → `ALL PASS`, `OK`, `ALL PASS`, `ALL PASS`

```json:metadata
{"files": ["bin/dev", "tools/lib/project.zsh", "board/restore.py", "board/tests/test_restore_tick.py", "tools/tests/test_ctl_project.zsh", "tools/tests/test_pane_start_launchers.zsh"], "verifyCommand": "zsh tools/tests/test_pane_start_launchers.zsh && python3 -m unittest board.tests.test_restore_tick board.tests.test_restore_engine && zsh tools/tests/test_ctl_project.zsh && zsh tools/tests/test_layout.zsh", "acceptanceCriteria": ["dev, project start and restore leads each get a lead row and one pane_start", "prompt via --brief, restore via --resume plus RESUME_PROMPT brief", "no production DEV_CLAUDE_CMD; claude-orchestrator unchanged; no live state", "project, layout and fresh-path tests pass"], "modelTier": "frontier"}
```

---

### Task 7: The rules describe the engine's watchdog

**Goal:** The rules drop their `[Watch]`, `relay`, `lead-restart` and overseer instructions. Each becomes one line saying the engine's watchdog does it, or is removed, and the `[Engine]` watchdog lines are explained once (B6). The files are `claude/orchestrator.md`, `claude/plugin/skills/tmux-orchestrator/SKILL.md`, `claude/plugin/skills/engine-queue/SKILL.md` and `claude/plugin/skills/queue-mode/SKILL.md`. Old Task 28; `claude/worker.md` needs no change.

**Files:**
- Modify: `claude/orchestrator.md` (`:12` the `[Watch]` load trigger; `:63` the relay line)
- Modify: `claude/plugin/skills/engine-queue/SKILL.md` (`:3` description; `:32-43` the `## [Watch] lines` section)
- Modify: `claude/plugin/skills/queue-mode/SKILL.md` (`:3` the description, which becomes `… and on any \`[Engine]\` or \`[Scout]\` line.`; `:63`)
- Modify: `claude/plugin/skills/tmux-orchestrator/SKILL.md` (`:41` relay row; `:42` lead-restart row)
- Modify: `tools/tests/test_plugin.zsh` and every other test that pins the removed wording

**Approval holds:** `claude/orchestrator.md`, `engine-queue/SKILL.md` and `queue-mode/SKILL.md` are protected (Global Constraints, "Protected files"). The first write to each is denied with `held for approval <id>`. Do what the deny reason says. Once the user approves, that file's later writes pass for 1 h. `tmux-orchestrator/SKILL.md` and `tools/tests/test_plugin.zsh` are not protected on this branch.

**Acceptance Criteria:**
- [ ] `git grep -n '\[Watch\]' -- claude/` → no match (`claude/overseer*` too: those files contain none at `20a4ef18`).
- [ ] `git grep -n 'lead-restart\|overseer' -- claude/orchestrator.md claude/plugin/skills/tmux-orchestrator/SKILL.md claude/plugin/skills/engine-queue/SKILL.md claude/plugin/skills/queue-mode/SKILL.md` → no match.
- [ ] The tmux-orchestrator table's relay row reads `| \`tmux-ctl relay <doc>\` | Used only by \`/handoff\`: swaps your own pane through the engine (\`engine pane swap --doc\`); only the lead can run it. |`. The lead-restart row is replaced by `| \`tmux-ctl engine pane restart <pane>\` | Restarts a pane through the engine (verified close, then start; \`--resume\` when a session is recorded). |`. `orchestrator.md:63` reads `- After \`tmux-ctl relay\` returns, do nothing else in the turn: the engine swaps your pane when the turn ends.`
- [ ] `engine-queue` SKILL.md has a section `## Lines from the engine's watchdog` in place of `## [Watch] lines`. It gives one bullet per line text in the parent plan's Global Constraints "Exact lines typed or posted", saying what the lead does: rule 1 nudge → claim the named turn or work the open tasks; rule 2 → decide the teammate's next step from its last report; rule 3 warn → check that agent's pane; rule 4 → read the report or log and decide the task's next step; `swap teammate` → run `agent-board:handoff teammate <name>`; `refreshed` → nothing; rule 7 post → nothing (the engine's `ci_fix` job runs). Part a's rules type three more lines, which the parent plan's list lacks; each gets a bullet too: `[Engine] interrupted <name> after <n> min with no progress: read its report or replace it` (rule 3, to the agent's lead after the Escape, `watchdog/rule3.js:58`) → read that agent's report, then replace it or let it go on; `[Engine] you were interrupted after <n> min with no output: continue the queue` (rule 3, typed into the lead's own pane after its Escape, `rule3.js:33`) → continue the queue; `[Engine] nudge from the user: <question>` (the user's `nudge` answer to a rule 1 question, `watchdog/waits.js:158`) → act as for the rule 1 nudge. The skill's description and `orchestrator.md:12` name `[Engine]` lines only.
- [ ] Every test that pins removed wording is updated in this commit and passes. Find them with `git grep -ln '\[Watch\] lines\|lead-restart <project>\|tmux-ctl relay <doc>' -- tools/tests board/tests engine/test claude/hooks/tests`. The report prints the count of files found and each one's pass line, so an empty grep cannot pass silently. Leave the tests of code that part c deletes (`test_watch*`, `test_ctl_lead_restart.zsh`, `test_ctl_relay.zsh`, `test_night_watch_e2e.zsh`, `test_run_watch_e2e.zsh`) alone: they test that code's output, not these rules.

**Verify:** `zsh tools/tests/test_plugin.zsh && python3 -m unittest board.tests.test_improve_adapters board.tests.test_improve_apply` → `ALL PASS`, then `OK`

**Steps:**

- [ ] **Step 1: Add pins** to `test_plugin.zsh` next to the handoff checks (`:123`), with `$P` the plugin root:

```zsh
check "engine-queue: watchdog lines section" grep -qF "## Lines from the engine's watchdog" "$P/skills/engine-queue/SKILL.md"
check "skills: no [Watch] line left" zsh -c '! grep -rqF "[Watch]" "$1/skills"' _ "$P"
```

  Run `zsh tools/tests/test_plugin.zsh` → the two new checks FAIL.
- [ ] **Step 2: Edit** the four files as the criteria say; run the grep from the last criterion and update each pin it finds.
- [ ] **Step 3: Run** the Verify command → `ALL PASS`, `OK`.
- [ ] **Step 4: Commit** `docs(rules): the engine's watchdog replaces [Watch], relay and lead-restart`.

```json:metadata
{"files": ["claude/orchestrator.md", "claude/plugin/skills/tmux-orchestrator/SKILL.md", "claude/plugin/skills/engine-queue/SKILL.md", "claude/plugin/skills/queue-mode/SKILL.md", "tools/tests/test_plugin.zsh"], "verifyCommand": "zsh tools/tests/test_plugin.zsh && python3 -m unittest board.tests.test_improve_adapters board.tests.test_improve_apply", "acceptanceCriteria": ["no [Watch] under claude/; no lead-restart or overseer in the four rule files", "exact relay, engine pane restart and orchestrator.md:63 lines", "engine-queue has Lines from the engine's watchdog, one bullet per [Engine] watchdog line", "every pinning test updated and green, count printed"], "modelTier": "standard"}
```

---

### Task 8: Move the session helpers out of `relay.py`

**Goal:** `board/sessions.py` holds the helpers that outlive `relay.py`. Every caller imports them from there: `server.py`, `discord_ops.py`, `dream.py`, `bin/tmux-ctl`'s `_launch` root and two tests. Old Task 29, with the callers the old plan missed (B8). The moved names are `session_root`, `session_start`, `root_for`, `main_checkout`, `_git_root`, `_gone_root`, `FolderGone`, `respawn`, `launch_line`, `login_shell`, `orchestrator`, `newest_handoff`, `prompt_for`, `lead_pane` and `SEP`, moved unchanged.

**Files:**
- Create: `board/sessions.py`, `board/tests/test_sessions.py`
- Modify: `board/relay.py` (import the moved names from `sessions`)
- Modify: `board/server.py` (`relay.` → `sessions.` at `:431-434`, `:483`, `:813`, `:932-936`, `:1223-1247`; the import line `:35`)
- Modify: `board/discord_ops.py` (`:29` import, `:226`)
- Modify: `board/dream.py` (`:33` import, `:75`)
- Modify: `bin/tmux-ctl` (`:353-355`: `import sessions; sessions.root_for`)
- Modify: `board/tests/test_orchestrator_path.py` (the `respawn`/`launch_line` tests use `sessions`; the `relay.main` test at `:73` stays on `relay` until Task 10), `board/tests/test_session_root_path.py` (`import sessions, server`), `tools/tests/test_remote_ask_guard.zsh` (`:99`: `import sessions; sessions.prompt_for`)

**Acceptance Criteria:**
- [ ] Each moved function's body is byte-identical. The report shows the check: for each name, `inspect.getsource(sessions.<n>)` equals the same function's source at `git show 20a4ef18:board/relay.py`, with the result line for each name.
- [ ] `relay.py` still works through the re-import (`from sessions import (...)  # noqa: E402`), and `test_relay.py` passes unchanged. `relay.py` keeps any test-patched module attribute it reads at call time. If a `test_relay.py` test patches `relay.<moved name>` and the moved code reads `sessions.<name>`, report it and patch the test's target instead.
- [ ] `git grep -n 'relay\.' -- board/server.py board/discord_ops.py board/dream.py` → no match apart from comments naming the relay alias; `git grep -n 'import relay' -- bin/tmux-ctl board/dream.py board/discord_ops.py board/server.py` → no match.
- [ ] `test_sessions.py` copies (does not move) the `test_relay.py` tests that cover the moved functions, importing `sessions`. The count copied is printed in the report.

**Verify:** `python3 -m unittest board.tests.test_sessions board.tests.test_relay board.tests.test_discord_ops board.tests.test_orchestrator_path board.tests.test_session_root_path && zsh tools/tests/test_remote_ask_guard.zsh` → `OK`, then `ALL PASS`

**Steps:**

- [ ] **Step 1: Copy** the tests of the moved functions from `board/tests/test_relay.py` into `test_sessions.py`, importing `sessions`. Run → `ModuleNotFoundError: No module named 'sessions'`.
- [ ] **Step 2: Move** the names; switch each caller listed in Files.
- [ ] **Step 3: Run** the Verify command → `OK`, `ALL PASS`. Then run `python3 -m unittest board.tests.test_server board.tests.test_dream` (or the modules `git grep -l 'import server\|import dream' board/tests` lists) → `OK`. Run `zsh tools/tests/test_agent_launch.zsh` → `ALL PASS` (`_launch`'s lead root).
- [ ] **Step 4: Commit** `refactor(board): session helpers move out of relay.py`.

```json:metadata
{"files": ["board/sessions.py", "board/tests/test_sessions.py", "board/relay.py", "board/server.py", "board/discord_ops.py", "board/dream.py", "bin/tmux-ctl", "board/tests/test_orchestrator_path.py", "board/tests/test_session_root_path.py", "tools/tests/test_remote_ask_guard.zsh"], "verifyCommand": "python3 -m unittest board.tests.test_sessions board.tests.test_relay board.tests.test_discord_ops board.tests.test_orchestrator_path board.tests.test_session_root_path && zsh tools/tests/test_remote_ask_guard.zsh", "acceptanceCriteria": ["moved bodies byte-identical (shown per name); relay.py re-imports them", "no relay. use left in server, discord_ops, dream, tmux-ctl _launch", "tests of the moved functions copied to test_sessions.py, count printed"], "oneDeliverable": "one move: the same set of helpers changes module, and every caller follows it", "modelTier": "standard"}
```

---

### Task 9: Delete `lead-restart` for `engine pane restart`

**Goal:** `tmux-ctl lead-restart` and `relay.py`'s `restart_lead`/`lead_main` are gone. The Discord `/lead` path (`board/discord_ops.py` `_lead_event`, `:515`) restarts the lead with `tmux-ctl engine pane restart <lead pane>` and hands off with `tmux-ctl engine pane swap <lead pane> --doc <doc>`. Old Task 30.

**Files:**
- Modify: `bin/tmux-ctl` (delete `lead-restart)` `:888-911`, its help entry `:57-60` (4 header lines), and `lead-restart` in the outside-tmux list `:127`; move the help `sed` end line by the header lines removed, −4)
- Modify: `board/relay.py` (delete `restart_lead`, `lead_main`, `LeadRestartError`, `LEAD_START_CAP` and the helpers only they use: check each with `git grep`; the `main` dispatch for `lead-restart`)
- Modify: `board/discord_ops.py`, `board/tests/test_discord_ops.py` (`:1123-1140`), `board/tests/test_discord_controls.py` (`:516-524`), `board/tests/test_discord_wiring.py` (`:310-311`), `board/tests/test_relay.py` (delete the tests of the removed functions)
- Delete: `tools/tests/test_ctl_lead_restart.zsh`

**Acceptance Criteria:**
- [ ] `tmux-ctl lead-restart x` prints `tmux-ctl: unknown command 'lead-restart'` or the script's existing unknown-command line (exit as that path exits today). The report shows the line.
- [ ] `_lead_event` finds the lead with `sessions.lead_pane(tmux, project)` (Task 8): window `claude`, else `claude-next`, through a grouped project's member session.
  - `restart` runs `[tmux-ctl, "engine", "pane", "restart", <pane>, "--project", <project>]`. When there is no lead pane, it runs `[tmux-ctl, "engine", "pane", "start", "--role", "lead", "--session", <session>, "--project", <project>]`. `engine pane restart` resumes from the recorded session id itself.
  - `handoff` with a doc runs `[tmux-ctl, "engine", "pane", "swap", <pane>, "--doc", <doc>, "--project", <project>]`. With no lead pane it replies `no lead pane for <project>`.
  - The reply is the engine's last output line, as today. A failure replies `lead restart failed: <error>` (today `lead-restart failed: <error>`).
- [ ] The Discord tests assert these argv lists in place of the `lead-restart` ones. They gain rows ported from `test_ctl_lead_restart.zsh` for `grouped project` and `claude-next`, using `lead_pane` on canned tmux output, plus a `no lead pane` row for each action.
- [ ] `git grep -n 'lead-restart' -- ':!docs'` → only `tools/discord_watch.py` (deleted by part c) and `test_discord_ops.py`'s mutation comments if any remain; the report lists every match.
- [ ] `tmux-ctl help | tail -1` prints the same line as before this task (the `sed` end line moved with the deleted help line).

**Verify:** `python3 -m unittest board.tests.test_discord_ops board.tests.test_discord_controls board.tests.test_discord_wiring board.tests.test_relay board.tests.test_sessions` → `OK`

**Steps:**

- [ ] **Step 1: Change the Discord tests** to the new argv and add the rows; run → FAIL (still `lead-restart`).
- [ ] **Step 2: Implement** `_lead_event`; delete the `lead-restart` code, its tests and `test_ctl_lead_restart.zsh`; move the help end line.
- [ ] **Step 3: Run** the Verify command → `OK`; run `zsh tools/tests/test_plugin.zsh` and `zsh tools/tests/test_clean_env.zsh` → `ALL PASS` (both read tmux-ctl's help or command list).
- [ ] **Step 4: Commit** `refactor(board): Discord /lead restarts through engine pane restart; lead-restart deleted` (add the deleted test with `git rm`).

```json:metadata
{"files": ["bin/tmux-ctl", "board/relay.py", "board/discord_ops.py", "board/tests/test_discord_ops.py", "board/tests/test_discord_controls.py", "board/tests/test_discord_wiring.py", "board/tests/test_relay.py", "tools/tests/test_ctl_lead_restart.zsh"], "verifyCommand": "python3 -m unittest board.tests.test_discord_ops board.tests.test_discord_controls board.tests.test_discord_wiring board.tests.test_relay board.tests.test_sessions", "acceptanceCriteria": ["lead-restart is an unknown command; help header end line moved", "Discord /lead: engine pane restart / start / swap --doc with lead_pane lookup incl. grouped and claude-next", "no lead-restart reference left outside discord_watch.py and docs, listed"], "oneDeliverable": "one replacement: the Discord /lead path moves to the engine and the command it used goes", "modelTier": "standard"}
```

---

### Task 10: Delete `relay.py`; `relay` is the swap alias

**Goal:** `board/relay.py`, its tests and fixtures are deleted. `tmux-ctl relay <doc> [--old-session <id>]` keeps its lead-only check and `claude-next` rename (B7), then runs `engine pane swap "$TMUX_PANE" --doc <doc>` on the caller's own pane and clears the handoff marks. Old Task 31.

**Files:**
- Modify: `bin/tmux-ctl` (`relay)` `:856-886` and delete `_relay_failed)` `:580-595`; help lines `:61-62` reworded, keeping the header line count or moving the `sed` end line with it)
- Delete: `board/relay.py`, `board/tests/test_relay.py`, `tools/tests/test_ctl_relay.zsh`
- Move: `board/tests/fixtures/relay/{README.md,idle-lead-tasklist.txt,working-lead.txt}` → `board/tests/fixtures/lead_capture/` (`git mv`). `board/tests/test_paneclass.py:349-351` `LeadCaptureTest` reads them too, so they stay as paneclass fixtures. Point its `FIX` and docstring at the new dir; `git grep -n 'fixtures/relay' -- ':!docs'` → no match afterwards.
- Modify: `board/tests/test_orchestrator_path.py` (drop the `relay.main` test at `:73` and the `import relay`), `board/tests/test_paneclass.py`
- Create: `tools/tests/test_relay_alias.zsh`

**Acceptance Criteria:**
- [ ] The test runs on a scratch server with a stub `node` first on PATH, as `test_engine_start.zsh` does, that records its argv. From the lead pane (`AGENT_BOARD_LEAD=1`, window `claude`, `CLAUDE_CODE_SESSION_ID=abc`), `tmux-ctl relay <doc> --old-session old1` runs `engine.js pane swap <that pane> --doc <doc>`. It removes `handoff-pending/old1` and `handoff-pending/abc`, prints the engine's line, and exits 0.
- [ ] A missing doc exits 2 with `tmux-ctl: no handoff doc '<doc>'`, as today. From a non-lead window it exits 2 with today's refusal text, including the manual start line, and calls no engine. From `claude-next` it renames the window to `claude`, then swaps. When a `claude` window already exists it refuses, as today.
- [ ] `git grep -n 'relay\.py\|import relay\|_relay_failed' -- ':!docs' ':!board/tests/test_overseer.py' ':!engine/test/fixtures' ':!tools/audit/tests/fixtures'` → no match. The report prints the count, and the excluded paths are part c's deletes or frozen fixtures. Comments that name `relay.py` in `board/paneclass.py:4` and `claude/plugin/scripts/remote-ask-guard.sh:101` are reworded to name `board/sessions.py`.
- [ ] `python3 -m unittest discover -s board/tests -p 'test_s*.py'` and `-p 'test_d*.py'` and `-p 'test_o*.py'` → `OK`: nothing imports the deleted module. `python3 -m unittest board.tests.test_paneclass` → `OK` from the moved fixtures.

**Verify:** `zsh tools/tests/test_relay_alias.zsh && python3 -m unittest board.tests.test_orchestrator_path board.tests.test_sessions board.tests.test_session_root_path board.tests.test_paneclass` → `ALL PASS`, then `OK`

**Steps:**

- [ ] **Step 1: Write `test_relay_alias.zsh`** with the checks above; run → FAIL (relay schedules `relay.py`; no swap call in the stub log).
- [ ] **Step 2: Implement** the alias; delete the files; reword the two comments; move the help end line if the header changed length.
- [ ] **Step 3: Run** the Verify command and the three `discover` runs → `ALL PASS`, `OK`; run `zsh tools/tests/test_lead_stop_guard.zsh` and `zsh tools/tests/test_handoff_arm.zsh` → `ALL PASS`.
- [ ] **Step 4: Commit** `refactor(tmux-ctl): relay is the engine swap alias; relay.py deleted` (`git rm` the deleted files).

```json:metadata
{"files": ["bin/tmux-ctl", "board/relay.py", "board/tests/test_relay.py", "tools/tests/test_ctl_relay.zsh", "board/tests/fixtures/relay/README.md", "board/tests/fixtures/relay/idle-lead-tasklist.txt", "board/tests/fixtures/relay/working-lead.txt", "board/tests/fixtures/lead_capture/README.md", "board/tests/fixtures/lead_capture/idle-lead-tasklist.txt", "board/tests/fixtures/lead_capture/working-lead.txt", "board/tests/test_paneclass.py", "board/tests/test_orchestrator_path.py", "board/paneclass.py", "claude/plugin/scripts/remote-ask-guard.sh", "tools/tests/test_relay_alias.zsh"], "verifyCommand": "zsh tools/tests/test_relay_alias.zsh && python3 -m unittest board.tests.test_orchestrator_path board.tests.test_sessions board.tests.test_session_root_path board.tests.test_paneclass", "acceptanceCriteria": ["relay from the lead calls engine pane swap <own pane> --doc and clears both handoff marks", "missing doc, non-lead window and claude-next behave as today", "no relay.py, import relay or _relay_failed left (count printed)", "board tests import cleanly"], "oneDeliverable": "one change: relay.py goes and the relay command becomes the alias that replaces it", "modelTier": "standard"}
```
