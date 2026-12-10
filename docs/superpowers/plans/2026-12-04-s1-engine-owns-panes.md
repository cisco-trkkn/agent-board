# S1: the engine owns panes, one watchdog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Claude pane gets one owner, the engine: it starts, checks, closes (verified), restarts and context-swaps panes, and one watchdog with a 10-rule table decides when to act, in code; the ~12 watchers and ~10 restart/handoff paths it replaces are deleted in the same merge.

**Architecture:** Approach A. Python keeps the tested screen reading: `board/panes.py` builds one snapshot (`tmux-ctl panes --json`) from `paneclass.py`, the status-line tap, `ctxsize.py`, `ps` and the run records. The engine (node) reads only that snapshot, once per tick. It keeps a pane table and the watchdog's timers and waits in its sqlite db, runs pure rule functions over the snapshot (one file per rule, table-tested), and executes their actions (type a line, Escape, kill by PID, close, restart, ask the user, post). The engine loop no longer exits when the queue is finished; a launchd keep-alive restarts it. Deletes come last, each after its replacement's tests are green.

**Tech Stack:** node ≥ 22.13 (`engine/`, `node:test`, `node:sqlite`), Python 3 stdlib (`board/`, unittest), zsh (`bin/tmux-ctl`, `tools/tests/*.zsh` on a scratch tmux server via `tools/tests/lib.zsh`).

**Spec:** `docs/superpowers/specs/2026-12-04-s1-engine-owns-panes-design.md` (program: `docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md` §3, §6 S1, §7). Code map from the builder check: `.claude/briefs/2026-12-04-s1-builder-check.md` (main checkout). The dropped run-watch plan (`git show ac906ed:docs/superpowers/plans/2026-12-04-run-watch-bg-windows.md`) has tested designs for run ownership and the tap fallback that Tasks 3 and 5 take over.

```json:manifest
{"spec": "docs/superpowers/specs/2026-12-04-s1-engine-owns-panes-design.md", "base": "eecaf7d52db6cca8ae805b49ffcac941be9f8903",
 "depends_on": [{"spec": "docs/superpowers/specs/2026-12-04-plan-quality-gates-design.md", "kind": "soft", "interface": "registry validate split warning (runs after it merges; no code shared)"},
  {"spec": "docs/superpowers/specs/2026-12-07-engine-keeps-going-design.md", "kind": "hard"}],
 "writes": [
  {"path": "board/redact.py", "mode": "create"}, {"path": "board/tests/test_redact.py", "mode": "create"},
  {"path": "board/tests/fixtures/redact_table.json", "mode": "create"}, {"path": "board/overview.py", "mode": "modify"},
  {"path": "engine/lib/engine/redact.js", "mode": "create"}, {"path": "engine/test/redact.test.js", "mode": "create"},
  {"path": "bin/tmux-ctl", "mode": "modify"}, {"path": "tools/tests/test_run_summary.zsh", "mode": "modify"},
  {"path": "tools/tests/test_send_record.zsh", "mode": "create"},
  {"path": "board/paneclass.py", "mode": "modify"}, {"path": "board/panes.py", "mode": "create"}, {"path": "board/tests/test_panes.py", "mode": "create"},
  {"path": "board/tests/test_panes_runs.py", "mode": "create"}, {"path": "tools/tests/test_ctl_panes.zsh", "mode": "create"},
  {"path": "docs/superpowers/run-caps.json", "mode": "modify"}, {"path": "engine/lib/engine/watch_caps.js", "mode": "create"},
  {"path": "engine/test/watch_caps.test.js", "mode": "create"},
  {"path": "engine/lib/engine/db.js", "mode": "modify"}, {"path": "engine/lib/engine/panetable.js", "mode": "create"},
  {"path": "engine/test/panetable.test.js", "mode": "create"},
  {"path": "engine/lib/engine/snapshot.js", "mode": "create"}, {"path": "engine/test/snapshot.test.js", "mode": "create"},
  {"path": "engine/lib/engine/panes.js", "mode": "create"}, {"path": "engine/test/panes_close.test.js", "mode": "create"},
  {"path": "engine/test/panes_start.test.js", "mode": "create"}, {"path": "engine/lib/engine/cli.js", "mode": "modify"},
  {"path": "engine/test/engine_cli.test.js", "mode": "modify"}, {"path": "engine/test/engine_queue_parking.test.js", "mode": "modify"},
  {"path": "claude/plugin/skills/handoff/SKILL.md", "mode": "modify"}, {"path": "tools/tests/test_plugin.zsh", "mode": "modify"},
  {"path": "engine/lib/engine/swap.js", "mode": "create"}, {"path": "engine/test/swap.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/index.js", "mode": "create"}, {"path": "engine/lib/engine/watchdog/act.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/waits.js", "mode": "create"}, {"path": "engine/test/watchdog_core.test.js", "mode": "create"},
  {"path": "engine/lib/engine/core.js", "mode": "modify"}, {"path": "engine/lib/engine/feed.js", "mode": "modify"}, {"path": "engine/lib/engine/queue_report.js", "mode": "modify"}, {"path": "engine/test/engine_queue_report.test.js", "mode": "modify"},
  {"path": "engine/lib/engine/watchdog/rule1.js", "mode": "create"}, {"path": "engine/test/watchdog_rule1.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule2.js", "mode": "create"}, {"path": "engine/test/watchdog_rule2.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule3.js", "mode": "create"}, {"path": "engine/test/watchdog_rule3.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule4.js", "mode": "create"}, {"path": "engine/test/watchdog_rule4.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule5.js", "mode": "create"}, {"path": "engine/test/watchdog_rule5.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule6.js", "mode": "create"}, {"path": "engine/test/watchdog_rule6.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule7.js", "mode": "create"}, {"path": "engine/test/watchdog_rule7.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule8.js", "mode": "create"}, {"path": "engine/test/watchdog_rule8.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule9.js", "mode": "create"}, {"path": "engine/test/watchdog_rule9.test.js", "mode": "create"},
  {"path": "engine/lib/engine/watchdog/rule10.js", "mode": "create"}, {"path": "engine/test/watchdog_rule10.test.js", "mode": "create"},
  {"path": "engine/lib/engine/queue.js", "mode": "modify"}, {"path": "engine/test/engine_queue.test.js", "mode": "modify"},
  {"path": "engine/test/engine_always_on.test.js", "mode": "create"},
  {"path": "engine/lib/engine/launchd.js", "mode": "modify"}, {"path": "engine/test/engine_keepalive.test.js", "mode": "create"},
  {"path": "bin/dev", "mode": "modify"}, {"path": "board/restore.py", "mode": "modify"}, {"path": "board/tests/test_restore.py", "mode": "modify"},
  {"path": "engine/lib/engine/lead_state.js", "mode": "create"}, {"path": "engine/test/lead_state.test.js", "mode": "create"},
  {"path": "bin/claude-orchestrator", "mode": "modify"}, {"path": "tools/lib/project.zsh", "mode": "modify"},
  {"path": "engine/lib/engine/backend/claude_tmux.js", "mode": "modify"}, {"path": "engine/test/engine_backend.test.js", "mode": "modify"},
  {"path": "tools/tests/test_pane_start_launchers.zsh", "mode": "create"},
  {"path": "claude/orchestrator.md", "mode": "modify"}, {"path": "claude/worker.md", "mode": "modify"},
  {"path": "claude/plugin/skills/tmux-orchestrator/SKILL.md", "mode": "modify"},
  {"path": "board/sessions.py", "mode": "create"}, {"path": "board/tests/test_sessions.py", "mode": "create"},
  {"path": "board/server.py", "mode": "modify"}, {"path": "board/discord_ops.py", "mode": "modify"},
  {"path": "board/tests/test_discord_ops.py", "mode": "modify"}, {"path": "board/tests/test_discord_controls.py", "mode": "modify"},
  {"path": "board/tests/test_discord_wiring.py", "mode": "modify"},
  {"path": "tools/tests/test_ctl_lead_restart.zsh", "mode": "modify"},
  {"path": "board/relay.py", "mode": "modify"}, {"path": "board/tests/test_relay.py", "mode": "modify"},
  {"path": "tools/tests/test_ctl_relay.zsh", "mode": "modify"}, {"path": "board/tests/fixtures/relay/README.md", "mode": "modify"}, {"path": "board/tests/fixtures/relay/idle-lead-tasklist.txt", "mode": "modify"}, {"path": "board/tests/fixtures/relay/working-lead.txt", "mode": "modify"},
  {"path": "tools/tests/test_relay_alias.zsh", "mode": "create"},
  {"path": "board/watch.py", "mode": "modify"}, {"path": "board/notify.py", "mode": "modify"}, {"path": "board/lead_state.py", "mode": "modify"},
  {"path": "board/discord_feed.py", "mode": "modify"},
  {"path": "board/tests/test_watch.py", "mode": "modify"}, {"path": "board/tests/test_watch_awake_real.py", "mode": "modify"},
  {"path": "board/tests/test_watch_limit.py", "mode": "modify"}, {"path": "board/tests/test_watch_runs_fixes.py", "mode": "modify"},
  {"path": "board/tests/test_watch_runs_wiring.py", "mode": "modify"}, {"path": "board/tests/test_watch_runs.py", "mode": "modify"},
  {"path": "board/tests/test_watch_stall.py", "mode": "modify"}, {"path": "board/tests/test_watch_wiring.py", "mode": "modify"},
  {"path": "board/tests/test_stall_wiring.py", "mode": "modify"}, {"path": "board/tests/test_notify_watch.py", "mode": "modify"},
  {"path": "board/tests/test_overview_stall.py", "mode": "modify"}, {"path": "board/tests/test_overview_watch.py", "mode": "modify"},
  {"path": "board/tests/test_overview.py", "mode": "modify"}, {"path": "board/tests/test_server_heartbeat.py", "mode": "create"},
  {"path": "tools/tests/test_night_watch_e2e.zsh", "mode": "modify"}, {"path": "tools/tests/test_run_watch_e2e.zsh", "mode": "modify"},
  {"path": "tools/discord_watch.py", "mode": "modify"}, {"path": "tools/lib/discord.zsh", "mode": "modify"},
  {"path": "tools/tests/test_discord_watch.py", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/README.md", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/after-turn.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/idle-with-teammates.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/idle.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/real-ghost-suggestion.ansi", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/real-idle-1.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/real-idle-2.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/real-typed-text.ansi", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/reconnect-ok.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/reconnect-unknown.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/reconnecting.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/turn-start-task-label-elapsed.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/turn-start-task-label.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/turn-wrapped-posttooluse.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/turn-wrapped-stop-hooks.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/typed-input.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/typed-list.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/discord-watch/working.txt", "mode": "modify"}, {"path": "tools/tests/fixtures/fake_claude_tui.zsh", "mode": "modify"}, {"path": "tools/tests/fixtures/fake_claude_tui_broken.zsh", "mode": "modify"}, {"path": "board/tests/fixtures/paneclass/idle-with-teammates.txt", "mode": "create"},
  {"path": "tools/tests/test_discord_always_on.zsh", "mode": "modify"}, {"path": "board/tests/test_paneclass.py", "mode": "modify"},
  {"path": "bin/claude-overseer", "mode": "modify"}, {"path": "bin/tmux-overseer", "mode": "modify"}, {"path": "claude/overseer.md", "mode": "modify"},
  {"path": "claude/overseer-settings.json", "mode": "modify"}, {"path": "bin/tmux-dev-layout", "mode": "modify"},
  {"path": "bin/tmux-session-closed", "mode": "modify"}, {"path": "board/discord_ideas.py", "mode": "modify"},
  {"path": "claude/plugin/scripts/agent-name-guard.sh", "mode": "modify"}, {"path": "board/tests/test_overseer.py", "mode": "modify"},
  {"path": "engine/lib/desk/lifecycle.js", "mode": "modify"}, {"path": "engine/lib/desk/lead_tmux.js", "mode": "modify"},
  {"path": "engine/lib/desk/index.js", "mode": "modify"}, {"path": "engine/lib/desk/lead.js", "mode": "modify"},
  {"path": "engine/lib/engine/lead.js", "mode": "modify"}, {"path": "engine/test/desk_cli.test.js", "mode": "modify"},
  {"path": "engine/test/desk_core.test.js", "mode": "modify"}, {"path": "engine/test/clean_env.test.js", "mode": "modify"},
  {"path": "tools/discord-bridge/test/desk.test.js", "mode": "modify"},
  {"path": "docs/superpowers/notes/2026-12-04-s1-linux-branches.md", "mode": "create"},
  {"path": "docs/superpowers/notes/2026-12-04-s1-owner-audit.md", "mode": "create"},
  {"path": "tools/tests/fixtures/s1/aged_state.zsh", "mode": "create"},
  {"path": "tools/tests/test_s1_bg_hung_run.zsh", "mode": "create"},
  {"path": "tools/tests/test_s1_replay_swap_no_doc.zsh", "mode": "create"},
  {"path": "tools/tests/test_s1_replay_chained.zsh", "mode": "create"},
  {"path": "tools/tests/test_s1_replay_wrapup_close.zsh", "mode": "create"},
  {"path": "tools/tests/test_s1_replay_no_transcript.zsh", "mode": "create"},
  {"path": "engine/lib/engine/hold.js", "mode": "modify"}, {"path": "engine/test/engine_hold_turn.test.js", "mode": "create"},
  {"path": "engine/test/engine_holds_core.test.js", "mode": "modify"}, {"path": "engine/test/engine_hold.test.js", "mode": "modify"},
  {"path": "engine/test/improve_holds.test.js", "mode": "modify"}, {"path": "engine/test/engine_file_pass.test.js", "mode": "create"},
  {"path": "engine/lib/engine/compile.js", "mode": "modify"}, {"path": "engine/lib/engine/strategy/spec_driven.js", "mode": "modify"},
  {"path": "engine/lib/engine/integrate.js", "mode": "modify"}, {"path": "engine/test/engine_lead_only.test.js", "mode": "create"},
  {"path": "docs/superpowers/notes/2026-12-04-s1-suite-run.md", "mode": "create"}],
 "reads": ["board/ctxsize.py", "board/tc_env.py", "board/usage.py", "claude/statusline/agent-board-statusline", "tools/lib/dialog.zsh",
  "tools/lib/teammates.zsh", "tools/lib/awake.zsh", "tools/tests/lib.zsh", "tools/tests/all.zsh", "tools/tests/fixtures/fake_claude_tui.zsh",
  "engine/lib/engine/paths.js", "engine/lib/engine/env.js", "engine/lib/engine/inbox.js",
  "tools/discord-bridge/lib/liveness.js", "tools/discord-bridge/bridge.js", "engine/test/helpers.js", "engine/test/engine_helpers.js", "engine/test/desk_hold.test.js",
  ".claude/briefs/2026-12-04-s1-builder-check.md"],
 "produces": ["redact", "tmux-ctl panes --json", "run record pane/kind", "engine pane start|health|close|restart|swap", "engine signal pane:<id>",
  "watchdog rule table", "watch_caps", "panes table", "watch_waits table", "watch_timers table", "lead-state.json (engine)", "board/sessions.py", "leadOnly tasks", "[Engine] lead tasks line"],
 "consumes": ["paneclass.mod_records", "paneclass.classify", "overview.pane_runs", "ctxsize.context_tokens", "ci_red event", "park/awaiting_you path"],
 "tests": ["board/tests/test_redact.py", "engine/test/redact.test.js", "tools/tests/test_run_summary.zsh", "tools/tests/test_send_record.zsh",
  "board/tests/test_panes.py", "board/tests/test_panes_runs.py", "tools/tests/test_ctl_panes.zsh", "engine/test/watch_caps.test.js",
  "engine/test/panetable.test.js", "engine/test/snapshot.test.js", "engine/test/panes_close.test.js", "engine/test/panes_start.test.js",
  "engine/test/swap.test.js", "engine/test/watchdog_core.test.js",
  "engine/test/watchdog_rule1.test.js", "engine/test/watchdog_rule2.test.js", "engine/test/watchdog_rule3.test.js",
  "engine/test/watchdog_rule4.test.js", "engine/test/watchdog_rule5.test.js", "engine/test/watchdog_rule6.test.js",
  "engine/test/watchdog_rule7.test.js", "engine/test/watchdog_rule8.test.js", "engine/test/watchdog_rule9.test.js",
  "engine/test/watchdog_rule10.test.js", "engine/test/engine_always_on.test.js", "engine/test/engine_keepalive.test.js",
  "engine/test/lead_state.test.js", "tools/tests/test_pane_start_launchers.zsh", "board/tests/test_sessions.py",
  "tools/tests/test_relay_alias.zsh", "board/tests/test_server_heartbeat.py",
  "tools/tests/test_s1_bg_hung_run.zsh", "tools/tests/test_s1_replay_swap_no_doc.zsh", "tools/tests/test_s1_replay_chained.zsh",
  "tools/tests/test_s1_replay_wrapup_close.zsh", "tools/tests/test_s1_replay_no_transcript.zsh",
  "engine/test/engine_hold_turn.test.js", "engine/test/engine_lead_only.test.js"]}
```

## Global Constraints

- **One owner.** After this plan, only the engine nudges, Escapes, kills, closes, restarts or swaps a Claude pane. Code outside the engine that still does is a failure (spec anti-goal; Task 38 audits it).
- **Snapshot contract (Task 4/5 produce it, every engine task reads only it):** `tmux-ctl panes --json` prints one JSON object:
  `{"ts": <epoch float>, "project": "<feed key>", "limit_hold": <bool>, "panes": [Pane], "runs": [Run]}`.
  - Pane: `{"pane": "%3", "session": "<tmux session>", "window": "claude", "role": "lead"|"teammate"|"worker"|"job", "name": "<agent name or window>", "session_id": str|null, "transcript": str|null, "transcript_exists": bool, "state": "prompt"|"spinner"|"permission"|"question"|"gone", "since": <epoch>, "asked": bool, "output_tokens": int|null, "context_tokens": int|null, "tokens_src": "tap"|"transcript"|"unknown", "teammates": ["<live teammate name>"], "pid": <pane root pid>, "cwd": str, "procs": [{"pid": int, "ppid": int, "cpu_s": float, "cmd": "<redacted>"}], "mcp_discord": "connected"|"disconnected"|"none"}`.
  - Run: `{"id": str, "window": str, "bg_window": str|null, "pane": str, "pid": int, "pids": [int], "cpu_s": float, "cmd": "<redacted>", "chain": [str], "elapsed_s": int, "cap_s": int, "candidate": bool, "tell": {"to": "agent"|"lead", "pane": str|null, "name": str|null}}`.
  - `thinker` is a role of S3; S1 produces no thinker rows (assumption A4).
- **Context size** is `context_window.current_usage.input_tokens + cache_read_input_tokens + cache_creation_input_tokens` from the tap `<tc_env.state_dir()>/statusline/<session_id>.json`; else `ctxsize.context_tokens(transcript)`; else `null` with `tokens_src: "unknown"`. Output tokens are `context_window.total_output_tokens` from the tap only. Probe (planner, 2026-12-04, live tap `de68e732…json` under `/var/folders/…/T/tmux-ctl-503/statusline/`): keys `context_window.{context_window_size, current_usage, remaining_percentage, total_input_tokens, total_output_tokens, used_percentage}`; `current_usage = {input_tokens: 2, output_tokens: 250, cache_creation_input_tokens: 329, cache_read_input_tokens: 178240}` → context 178,571 = `total_input_tokens`. The tap dir is `tc_env.state_dir()`, which on this machine is under `$TMPDIR`, not `~/.local/state`.
- **Timers** live in `docs/superpowers/run-caps.json` under `watchdog` (Task 6 defaults): `tick_s 15` (cap 30), `r1_idle_s 900`, `r1_ask_s 900`, `r2_teammate_s 1800`, `r3_warn_s 900`, `r3_escape_s 1800`, `r3_ask_s 3600`, `r4_flat_samples 2`, `r4_flat_s 120`, `r4_kill_grace_s 10`, `r5_close_s 30`, `r6_transcript_s 60`, `r8_progress_s 3600`, `r9_mcp_s 120`, `swap_soft_tokens 250000`, `swap_hard_tokens 350000`, `swap_dialog_s 900`. Run caps (`caps`, `default_s`) are unchanged. No other file holds a watchdog timer.
- **Engine events** (rows in `events`, mirrored to the feed by `feed.js`): `pane_start`, `pane_close` (detail `{pane, outcome: "exited"|"retried"|"killed"|"failed", verified: bool}`), `pane_restart`, `pane_swap` (detail `{pane, kind: "soft"|"hard", doc, outcome}`), `watchdog` (detail `{rule: 1..10, pane|item, action, text}`), `watch_ask`, `watch_answer`. The heartbeat is a feed line `kind: "watchdog_beat"`, tier routine, written each tick to the feed file only (not the `events` table).
- **Exact lines typed or posted** (every `<cmd>` is already redacted, then cut to 80 chars):
  - context swap, typed into the agent: `[Engine] context swap: run agent-board:handoff (engine swap, no confirm)`
  - teammate swap/restart, typed into its lead: `[Engine] swap teammate <name> (<reason>)`, reason one of `context <N>K`, `rule 5`, `rule 6`
  - after a swap, typed into the lead's window (a teammate's or worker's swap) or posted to the project's thread (the lead's own): `[Engine] refreshed <window>: fresh agent from <doc>`
  - rule 1 nudge: `[Engine] idle <n> min with work pending: <what>` where `<what>` is `unclaimed your turn for <spec>` when a queued `[Engine] your turn` line is unclaimed, else `<k> open tasks`
  - rule 2: `[Engine] teammate <name> idle <n> min with its task in progress; last report: <line>` and, for a gone window or dead pane, `[Engine] teammate <name> is gone with its task in progress`
  - rule 3 warn (to the pane's lead, or a feed row only for the lead itself): `[Engine] <name> spinner flat <n> min (output tokens unchanged)`
  - rule 4: to an agent `[Engine] killed <cmd> after <n> min (cap <m> min) in <window>: report to the lead`; to the lead `[Engine] killed <cmd> after <n> min (cap <m> min) in <window>, no progress: check its log.`
  - rule 7 post: `CI red on <PR url>: <failed job names, comma-separated>`
  - rule 10 feed text: `awake hold re-taken: <tmux-ctl awake output first line>` or `awake hold re-take failed: <error>`
- **Ask the user once** = one `watch_waits` row keyed `(rule, pane_or_item, cond)`, one Discord card in the park card's shape, answered by `tmux-ctl engine signal pane:<id> <option>`; not re-sent until the condition clears and returns. Options: rule 1 `nudge|close|leave`; rule 3 `escape|close|leave`; rule 6 `restart|close|leave`; rule 8 `status|drop|leave`. A pane whose spec has an open park gets no watchdog ask.
- **Roles:** rules 1, 2, 3, 6 skip role `job` (core.js keeps `HEARTBEAT_S`, `NO_PROGRESS_S`, `NUDGE_GRACE_S`, `TOOL_LIMIT_S`, `NEEDS_YOU_PARK_S` for jobs, unchanged). Rules 4 and 5 apply to every role. While `limit_hold` is true, rules 1–3 and every Escape are held.
- **Kills** are by PID only (`process.kill(pid, sig)`), never by pattern; a run candidate is a bg run with an open run record, or a process under a `✦` pane's Claude Bash-tool child (assumption A3); a pane's root process is never a run. KILL after `r4_kill_grace_s` goes only to a PID still in the current sample with the same command.
- **Redaction** (Task 1/2): every command text written to run records, feed rows, `kills.jsonl`, reports or Discord goes through `redact()` before any cut. One table fixture `board/tests/fixtures/redact_table.json` drives both the Python and the node tests.
- **Engine tests** are not in CI (`.github/workflows/test.yml`): Verify lines run them locally. `engine_cli.test.js` and the e2e zsh tests run through `tmux-ctl run -t 900 tests "…"` (they pass the Bash tool's 120 s). Real-state tests use a scratch tmux server through `tools/tests/lib.zsh` (`-f /dev/null`, short `TMUX_TMPDIR`; `TMUX`, `TMUX_DASH_TMUX_ARGS`, `TMUX_PANE` unset), poll with a deadline, never a fixed sleep, and signal only processes they started.
- Never touch the live `agent-board` tmux server, the running engine, the board daemon, the bridges or `~/Library/LaunchAgents` from a branch task. Read-only reads of the live server and state are allowed where a task says so.
- Commits: conventional with scope (`feat(engine): …`, `refactor(board): …`), staged by path, ending with the attribution trailer your harness specifies.

**User decisions (already made):**
- The engine honours `leadOnly` tasks: no job, handed to the lead after integration; S1's own post-merge lead tasks are the spec's "Post-merge checklist (lead)", not plan tasks (user, 2026-12-10; Task 45).
- An approval hold keeps the spec's turn for 10 min before it hands over; only hold parks get this (user, 2026-12-10; Task 44).
- Rule table as in the spec, approach A, one spec and one merge (user, 2026-12-04).
- Context swap at 250K at a natural break, at the next idle moment regardless past 350K (user, 2026-12-04).
- Bg-window runs are killed and their callers told (run-watch spec, user, 2026-12-04).
- Discord MCP reconnect is kept as rule 9; awake re-take kept as rule 10 (queue mode only); weekly usage-pace alert and the overseer digest are dropped (user, 2026-12-04).
- Lead's calls (spec "Settled after the builder check" 1–10 and "Left to the builder"): always-on engine with launchd keep-alive; start leads/workers/jobs, adopt teammates; teammate swap via a line to its lead; jobs keep core deadlines; `watch_waits` for specless asks; hard swap never types into a dialog; rule 7 beside `ci_fix`; chained-command pass condition = rule 1 nudge naming the unclaimed turn; rule 8 progress = any non-watchdog feed row; relay alias until S3; timers in `run-caps.json`.

**Planner assumptions (sent to the lead 2026-12-04; the lead confirmed A1, A2, A3 and A6 on 2026-12-04):**
- A1: `tools/discord-bridge/lib/liveness.js` stays (the bridge itself uses it for the ⚠️ lead-down mark and the ❓ reply); the engine writes `lead-state.json` with the keys `board/lead_state.py` writes today (Task 26), then `lead_state.py` is deleted (Task 33).
- A2: `tmux-ctl send` writes a run record by wrapping the typed command the way `run` does, so the record closes itself when the command ends; `send` still returns at once (Task 3).
- A3: in a `✦` pane, the candidates are the processes under the Claude Bash-tool child (today's run-watch rule): the agent started them, the user cannot type there. The spec's "only runs with a run record" applies to bg windows, where a user can type.
- A4: workers started by `tmux-ctl agent` outside the queue have role `worker` (rules treat them like a lead: rules 1, 3, 5, 6 apply). No `thinker` rows in S1.
- A5: the swap's handoff doc is the newest `.md` in the handoffs dir whose `Project:` line matches the pane's repo toplevel, written after the swap line was typed (the same rule the user's CLAUDE.md gives for "continue the recent handoff").
- A6: removing the live `com.user.agent-board-discord-watch` plist, installing the per-project keep-alive plists and restarting the engine are lead-only post-merge steps (the spec's "Post-merge checklist (lead)"), not branch code.

## Review Focus

1. **A user's own long command typed into `tests` or `shell` (no run record), or typed after a `run` timed out**, is never killed, however long and flat it runs. Pinned by Task 5's `test_typed_command_is_not_a_candidate` and Task 39's no-record check.
2. **An agent with a permission prompt or question dialog open past 350K tokens** is never typed into or swapped; after `swap_dialog_s` it gets rule 1's ask instead. Pinned by Task 12's `test_dialog_open_never_swapped`.
3. **A lead whose teammates are all working** is not idle: rule 1 does not fire, however long the lead sits at its prompt. Pinned by Task 14's `live teammates → no fire` row.
4. **The engine restarts (keep-alive or after a merge) while an ask is open**: the ask is not re-sent and its timers resume, because waits and timers are in the db. Pinned by Task 13's `test_restart_keeps_waits_and_timers`.
5. **A project under a usage-limit hold**: no nudge, no Escape, no stall ask until the hold clears; rules 4–10 still run. Pinned by Task 13's `test_limit_hold_holds_rules_1_to_3`.

---

### Task 1: One Python redaction module with the secret table

**Goal:** `board/redact.py` holds the only Python redaction (`redact(cmd) -> str`, plus a stdin→stdout CLI for zsh callers); `overview.redact` is that function; one JSON table fixture pins every secret shape of spec goal 4 and the strings that must stay.

**Depends on:** none

**Files:**
- Create: `board/redact.py`, `board/tests/test_redact.py`, `board/tests/fixtures/redact_table.json`
- Modify: `board/overview.py:322-341` (`_VALUE`, `_REDACT`, `redact` → `from redact import redact  # noqa: E402`)

**Acceptance Criteria:**
- [ ] Every `cases` row of `redact_table.json` gives exactly its expected output and every `keep` string comes back unchanged (22 strings).
- [ ] `printf '%s' 'curl --token abc x' | python3 -I board/redact.py` prints `curl --token *** x`.
- [ ] `overview.redact is redact.redact`; the existing callers (`pane_runs`, `discord_feed.py:432`) are unchanged.

**Verify:** `python3 -m unittest board.tests.test_redact -v` → last line `OK`

**Steps:**

- [ ] **Step 1: Write the fixture** `board/tests/fixtures/redact_table.json` (the planner ran both the Python and the JS patterns below against it: 22 checked, 0 bad; dropping `(?!-)` makes `app --token --verbose` fail):

```json
{"cases": [
  ["curl --token abc123 x", "curl --token *** x"],
  ["app --password 'hunter 2' --secret s3", "app --password *** --secret ***"],
  ["app --token=abc x", "app --token=*** x"],
  ["gh api --api-key k9 /x", "gh api --api-key *** /x"],
  ["GITHUB_TOKEN=ghx123 make", "GITHUB_TOKEN=*** make"],
  ["MY_API_KEY=\"a b\" run", "MY_API_KEY=*** run"],
  ["git push https://x/ ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "git push https://x/ ***"],
  ["gh github_pat_dddddddddddddddddddddd", "gh ***"],
  ["aws s3 ls AKIAAAAAAAAAAAAAAAAA", "aws s3 ls ***"],
  ["curl -H x-api-key:sk-ant-api03-abcdefghij z", "curl -H x-api-key:*** z"],
  ["slack xoxb-1234567890-abc", "slack ***"],
  ["slack xoxp-1234567890-abc", "slack ***"],
  ["bot MTIzNDU2Nzg5MDEyMzQ1Njc4OQ.GaBcDe.abcdefghijklmnopqrstuvwxyz0123 end", "bot *** end"],
  ["curl -H 'Authorization: Bearer abc.def' u", "curl -H 'Authorization: Bearer *** u"],
  ["git clone https://user:pw@host/r", "git clone https://user:***@host/r"]
 ],
 "keep": ["app --token --verbose", "node --test test/", "app --token-file /etc/t x", "zsh tools/tests/all.zsh",
          "grep ghp_short f", "echo COLOR=blue", "tmux-ctl run tests 'python3 -m unittest discover -s board/tests'"]}
```

- [ ] **Step 2: Write the failing test** `board/tests/test_redact.py`:

```python
import io, json, subprocess, sys, unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import redact  # noqa: E402
import overview  # noqa: E402

TABLE = json.loads((HERE / "fixtures" / "redact_table.json").read_text())


class RedactTableTest(unittest.TestCase):
    def test_cases(self):
        # mutation: drop the space-flag pattern -> the first two rows keep their values
        for raw, want in TABLE["cases"]:
            self.assertEqual(redact.redact(raw), want, raw)

    def test_keep(self):
        # mutation: remove (?!-) -> "app --token --verbose" changes
        for raw in TABLE["keep"]:
            self.assertEqual(redact.redact(raw), raw)
        self.assertEqual(len(TABLE["cases"]) + len(TABLE["keep"]), 22)

    def test_overview_uses_it(self):
        self.assertIs(overview.redact, redact.redact)

    def test_cli(self):
        out = subprocess.run([sys.executable, "-I", str(HERE.parent / "redact.py")], input="curl --token abc x",
                             capture_output=True, text=True, check=True).stdout
        self.assertEqual(out, "curl --token *** x")


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 3: Run it to see it fail:** `python3 -m unittest board.tests.test_redact -v` → `ModuleNotFoundError: No module named 'redact'`.

- [ ] **Step 4: Write `board/redact.py`:**

```python
"""The one redaction of command text (spec S1 goal 4): run before any length cut, everywhere a command is written or shown.
A value is the rest of its word; one that starts quoted is hidden up to the closing quote (or the end of the line), also in
the '"'"' and '\\'' forms `ps` shows for a quote inside claude's eval '…'. engine/lib/engine/redact.js holds the same table."""
import re
import sys

_VALUE = r"""(?=\S)(?:'"'"'.*?(?:'"'"'|$)|'\\''.*?(?:'\\''|$)|"(?:\\.|[^"\\])*(?:"|$)|'[^']*(?:'|$))?\S*"""
_FLAGS = "token|password|passwd|secret|api-key|api_key"
PATTERNS = [
    (re.compile(r"(--(?:" + _FLAGS + r")\s+)(?!-)" + _VALUE), r"\1***"),   # `--token VALUE`; a following flag is no value
    (re.compile(r"(--(?:" + _FLAGS + r")=)" + _VALUE), r"\1***"),
    # GitHub, AWS, Anthropic, Slack and Discord bot token shapes, anywhere in the line
    (re.compile(r"\b(?:AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9_-]{10,}"
                r"|xox[bp]-[A-Za-z0-9-]{10,}|[MNO][A-Za-z0-9_-]{23,25}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,38})"), "***"),
    (re.compile(r"(Bearer\s+)" + _VALUE), r"\1***"),
    (re.compile(r"\b([A-Za-z0-9_]*(?:TOKEN|KEY|SECRET|PASS)[A-Za-z0-9_]*=)" + _VALUE), r"\1***"),
    # up to the last @ of the word: a password may hold @ or /
    (re.compile(r"(://[^/\s:]*:)\S*@"), r"\1***@"),
]


def redact(cmd):
    s = str(cmd or "")
    for rx, sub in PATTERNS:
        s = rx.sub(sub, s)
    return s


if __name__ == "__main__":
    sys.stdout.write(redact(sys.stdin.read()))
```

- [ ] **Step 5: In `board/overview.py`** delete `_VALUE`, `_REDACT` and `def redact` (`:322-341`) and add `from redact import redact  # noqa: E402,F401` beside the other board imports. Run the Verify command → `OK`; also `python3 -m unittest board.tests.test_watch_runs_fixes` → `OK` (its `RedactTest` rows still hold).

- [ ] **Step 6: Commit:** `git add board/redact.py board/tests/test_redact.py board/tests/fixtures/redact_table.json board/overview.py && git commit -m "refactor(board): one redact module with the S1 secret table"`.

```json:metadata
{"files": ["board/redact.py", "board/tests/test_redact.py", "board/tests/fixtures/redact_table.json", "board/overview.py"], "verifyCommand": "python3 -m unittest board.tests.test_redact -v", "acceptanceCriteria": ["every cases row exact, every keep string unchanged (22)", "stdin CLI redacts", "overview.redact is redact.redact"], "modelTier": "mechanical"}
```

---

### Task 2: Node redaction from the same table

**Goal:** `engine/lib/engine/redact.js` exports `redact(s) -> string` with the same patterns as `board/redact.py`, tested against `board/tests/fixtures/redact_table.json`.

**Depends on:** Task 1

**Files:**
- Create: `engine/lib/engine/redact.js`, `engine/test/redact.test.js`

**Acceptance Criteria:**
- [ ] Every row of `board/tests/fixtures/redact_table.json` passes in node, read from that file (no copy of the table in `engine/`).
- [ ] `redact(undefined)` and `redact(null)` return `""`.

**Verify:** `cd engine && node --test test/redact.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the test** `engine/test/redact.test.js`:

```js
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { redact } = require("../lib/engine/redact");

const TABLE = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "board", "tests", "fixtures", "redact_table.json"), "utf8"));

test("every secret shape of the shared table is redacted", () => {
  // mutation: drop the shapes pattern -> the ghp_/AKIA/sk-ant/xox/Discord rows keep their values
  for (const [raw, want] of TABLE.cases) assert.strictEqual(redact(raw), want, raw);
});

test("the strings that are not secrets stay", () => {
  // mutation: remove (?!-) -> "app --token --verbose" changes
  for (const raw of TABLE.keep) assert.strictEqual(redact(raw), raw, raw);
});

test("nullish input is the empty string", () => {
  assert.strictEqual(redact(undefined), "");
  assert.strictEqual(redact(null), "");
});
```

- [ ] **Step 2: Run it:** `cd engine && node --test test/redact.test.js` → fails with `Cannot find module '../lib/engine/redact'`.

- [ ] **Step 3: Write `engine/lib/engine/redact.js`:**

```js
"use strict";
// The one redaction of command text in the engine (spec S1 goal 4), the same table as board/redact.py: run before any cut.
const VALUE = String.raw`(?=\S)(?:'"'"'.*?(?:'"'"'|$)|'\\''.*?(?:'\\''|$)|"(?:\\.|[^"\\])*(?:"|$)|'[^']*(?:'|$))?\S*`;
const FLAGS = "token|password|passwd|secret|api-key|api_key";
const PATTERNS = [
  [new RegExp(String.raw`(--(?:${FLAGS})\s+)(?!-)` + VALUE, "g"), "$1***"],
  [new RegExp(String.raw`(--(?:${FLAGS})=)` + VALUE, "g"), "$1***"],
  [new RegExp(String.raw`\b(?:AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9_-]{10,}` +
    String.raw`|xox[bp]-[A-Za-z0-9-]{10,}|[MNO][A-Za-z0-9_-]{23,25}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,38})`, "g"), "***"],
  [new RegExp(String.raw`(Bearer\s+)` + VALUE, "g"), "$1***"],
  [new RegExp(String.raw`\b([A-Za-z0-9_]*(?:TOKEN|KEY|SECRET|PASS)[A-Za-z0-9_]*=)` + VALUE, "g"), "$1***"],
  [/(:\/\/[^/\s:]*:)\S*@/g, "$1***@"],
];

function redact(s) {
  let out = String(s ?? "");
  for (const [rx, sub] of PATTERNS) out = out.replace(rx, sub);
  return out;
}

module.exports = { redact, PATTERNS };
```

- [ ] **Step 4: Run the Verify command** → `# fail 0`.

- [ ] **Step 5: Commit:** `git add engine/lib/engine/redact.js engine/test/redact.test.js && git commit -m "feat(engine): redact command text with the shared table"`.

```json:metadata
{"files": ["engine/lib/engine/redact.js", "engine/test/redact.test.js"], "verifyCommand": "cd engine && node --test test/redact.test.js", "acceptanceCriteria": ["every shared-table row passes in node, read from board/tests/fixtures/redact_table.json", "nullish input gives empty string"], "modelTier": "mechanical"}
```

---

### Task 3: Run records for `run` and `send`

**Goal:** Every `tmux-ctl run` record carries the caller's pane and a redacted command, and `tmux-ctl send` writes a record of kind `send` that closes itself when the typed command ends, so rule 4 sees `send`-started runs.

**Depends on:** Task 1

**Files:**
- Modify: `bin/tmux-ctl` (`run_record` near `:230`; `send)` at `:505-519`; a `_send_done` internal next to `_done`)
- Modify: `tools/tests/test_run_summary.zsh`
- Create: `tools/tests/test_send_record.zsh`

**Acceptance Criteria:**
- [ ] A `run` record has `.pane` = the caller's `$TMUX_PANE` (`""` outside tmux), `.kind` = `"run"`, and `.cmd` = `python3 -I board/redact.py` of the typed text: `tmux-ctl run tests 'echo GITHUB_TOKEN=x'` records `echo GITHUB_TOKEN=***`.
- [ ] `tmux-ctl send tests 'sleep 2; true'` returns before the command ends, appends a record `{kind: "send", exit: null, …}`, and within the command's run time plus 5 s a second line for the same id has `exit: 0` and a `duration`.
- [ ] A `send` whose command fails (`false`) closes with `exit: 1`; text typed into the window after it ends is not claimed (the record's `exit` stays the first command's).
- [ ] The typed line keeps working in a lane window and with `-C dir` (the existing `send` tests pass).

**Verify:** `zsh tools/tests/test_run_summary.zsh && zsh tools/tests/test_send_record.zsh` → each ends `ALL PASS`

**Steps:**

- [ ] **Step 1: Failing checks.** In `test_run_summary.zsh` add checks for `.pane`, `.kind == "run"` and the redacted `.cmd` (`echo GITHUB_TOKEN=x` → `echo GITHUB_TOKEN=***`). Mutation: write `$cmdtext` unredacted → the token check fails. Create `test_send_record.zsh` on the `lib.zsh` scratch server with the three `send` checks above; poll the runs file with a 15 s deadline, no fixed sleep. Mutation: drop the `_send_done` call from the typed line → the close check times out.
- [ ] **Step 2: Run both** → the new checks FAIL (`null` pane/kind, no send record).
- [ ] **Step 3: Implement.** `run_record` gains `--arg pane "${TMUX_PANE:-}" --arg kind "${rkind:-run}"` and takes its `cmd` from `cmdtext_r="$(print -rn -- "$cmdtext" | python3 -I "${0:A:h:h}/board/redact.py")"`. `send` sets `id="send-$$-$RANDOM"`, `rkind=send`, `cmdtext="$*"`, `t0=$EPOCHSECONDS`, writes `run_record null 0 ""`, and types `( set -o pipefail; <wrap_cd …> ) ; ${(q)TC_SELF} _send_done <id> $? <t0>` instead of the bare command. `_send_done <id> <rc> <t0>` appends the closing record (same id, `exit` rc, `duration` now−t0, summary `""`), reusing `append_capped`.
- [ ] **Step 4: Run the Verify command** → both `ALL PASS`.
- [ ] **Step 5: Commit:** `git add bin/tmux-ctl tools/tests/test_run_summary.zsh tools/tests/test_send_record.zsh && git commit -m "feat(tmux-ctl): run records carry the pane and redacted text; send writes one"`.

```json:metadata
{"files": ["bin/tmux-ctl", "tools/tests/test_run_summary.zsh", "tools/tests/test_send_record.zsh"], "verifyCommand": "zsh tools/tests/test_run_summary.zsh && zsh tools/tests/test_send_record.zsh", "acceptanceCriteria": ["run record has pane, kind run, redacted cmd", "send returns at once, writes kind send record that closes with exit and duration", "failing send closes exit 1; later typing not claimed", "existing send behaviour in lanes and -C kept"], "oneDeliverable": "one record format, written by both run and send; rule 4 reads it as one input", "modelTier": "standard"}
```

---

### Task 4: Pane snapshot: `tmux-ctl panes --json`

**Goal:** `tmux-ctl panes --json` prints the snapshot object of Global Constraints with one Pane row per Claude pane of the project (main session and `<project>-bg`), built from `paneclass.py`, the agent-status records, the status-line tap, `ctxsize.py` and one `ps` sample; `runs` is `[]` until Task 5.

**Depends on:** Task 1

**Files:**
- Create: `board/panes.py` — `snapshot(project: str, *, tmux, ps_text: str, now: float, state_dir: Path, home: Path, status_dir: Path | None = None) -> dict` and `main(argv) -> int` (`--project P --json`)
- Modify: `board/paneclass.py` — add `dialog_kind(rows) -> "permission"|"question"|None` (the permission text test `tools/lib/dialog.zsh` uses; any other open dialog is `question`)
- Modify: `bin/tmux-ctl` — `panes)` case: `exec python3 -I "${0:A:h:h}/board/panes.py" --project "$FEEDKEY" "$@"`; one help line
- Create: `board/tests/test_panes.py`, `tools/tests/test_ctl_panes.zsh`

**Acceptance Criteria:**
- [ ] State mapping: paneclass `working` → `spinner`; `ready`/`idle` at a Claude prompt → `prompt`; `waiting` → `dialog_kind` (`permission` or `question`); an agent-status record whose tmux pane no longer exists → `gone`. `since` is kept across calls in `<state_dir>/panes-<project>.json` and changes only when the state changes.
- [ ] Role: window `claude` (or `claude-next`) of the main session → `lead`; a `✦ <name>` window → `teammate`; a window with `@tc_agent` and an `ENGINE_JOB` env → `job`; other `@tc_agent` windows → `worker`.
- [ ] Tokens: with a tap for the pane's `session_id`, `context_tokens` is the current_usage sum and `tokens_src` `tap`; without a tap and with a transcript, `ctxsize.context_tokens` and `transcript`; with neither, `null`/`unknown`. `output_tokens` comes only from the tap.
- [ ] `asked` is true when the transcript's last main-thread assistant text ends in `?` and the state is `prompt`; `teammates` lists live `✦` windows whose agent-status record names this lead; `procs` is the pane's subtree from the one `ps` sample with redacted `cmd`; `mcp_discord` is read the way `tools/discord_watch.py` reads it today (keep that function's logic, moved here).
- [ ] Real state, read-only: `tmux-ctl panes --json` run from this worktree against the live `agent-board` server prints valid JSON listing the live lead pane with a non-null `session_id` (the task report pastes the `jq '.panes[] | {pane, role, state, tokens_src}'` output). Aged fixture: a status dir with 3 agent records and transcripts whose mtimes span yesterday 23:50 → today 00:10 gives 3 rows with the right roles.
- [ ] Unit tests use canned tmux/ps output; `test_ctl_panes.zsh` runs once on a scratch server with `tools/tests/fixtures/fake_claude_tui.zsh` in a `claude` and a `✦ mate` window.

**Verify:** `python3 -m unittest board.tests.test_panes -v && zsh tools/tests/test_ctl_panes.zsh` → `OK`, then `ALL PASS`

**Steps:**

- [ ] **Step 1: Tests first.** `board/tests/test_panes.py`: `test_state_mapping` (one row per paneclass status), `test_since_persists_until_state_changes` (two calls, same state → same `since`; changed → new), `test_roles`, `test_tokens_from_tap`, `test_tokens_from_transcript_when_no_tap`, `test_tokens_unknown_without_either` (mutation: default `tokens_src` to `tap` → fails), `test_asked_only_at_prompt`, `test_teammates_live_only`, `test_procs_are_redacted` (a `GITHUB_TOKEN=x` child shows `***`), `test_aged_fixture_three_agents`. Then `test_ctl_panes.zsh` (2 panes, roles `lead`/`teammate`, valid JSON).
- [ ] **Step 2: Run** → import error / FAIL.
- [ ] **Step 3: Implement** `paneclass.dialog_kind`, `panes.snapshot`, `panes.main`, and the `tmux-ctl panes` case. Reuse `overview.parse_ps`, `overview._kids`, `overview._subtree`, `paneclass.mod_records`, `paneclass.classify`, `ctxsize.context_tokens`; read the tap path with `tc_env.state_dir() / "statusline"`.
- [ ] **Step 4: Run the Verify command**, then the read-only live check (`cd <worktree> && bin/tmux-ctl panes --json | jq …`; this reads the live server only) and paste its output into the task report.
- [ ] **Step 5: Commit:** `git add board/panes.py board/paneclass.py bin/tmux-ctl board/tests/test_panes.py tools/tests/test_ctl_panes.zsh && git commit -m "feat(board): tmux-ctl panes --json, the engine's one pane snapshot"`.

```json:metadata
{"files": ["board/panes.py", "board/paneclass.py", "bin/tmux-ctl", "board/tests/test_panes.py", "tools/tests/test_ctl_panes.zsh"], "verifyCommand": "python3 -m unittest board.tests.test_panes -v && zsh tools/tests/test_ctl_panes.zsh", "acceptanceCriteria": ["state mapping and persisted since", "roles lead/teammate/job/worker", "tokens tap > transcript > unknown; output tokens tap only", "asked, teammates, redacted procs, mcp_discord", "read-only live run lists the lead with session_id; aged 3-agent fixture", "one scratch-server run"], "modelTier": "standard"}
```

---

### Task 5: The snapshot's runs: candidates and who is told

**Goal:** The snapshot's `runs` lists every watched run with its process tree, cap, `candidate` flag and `tell` target, so the engine's rule 4 decides from data only.

**Depends on:** Task 3, Task 4

**Files:**
- Modify: `board/panes.py` (fill `runs`), `board/overview.py` (`pane_runs` bg loop: `owner`/`bg_window`/`tell_pane` as in the run-watch plan's Task 3 Step 4, plus `kind: "send"` records counted as open runs)
- Create: `board/tests/test_panes_runs.py`

**Acceptance Criteria:**
- [ ] A bg run is `candidate: true` only when an open run record (`run` or `send`) owns it (`_open_runs`/`_started_in`, unchanged). A process with no record, or one started after a timed-out record's window, is `candidate: false`.
- [ ] A `✦` pane run (a process under the Claude Bash-tool child) is `candidate: true`; the pane's root process and the Claude process are never runs (A3).
- [ ] `tell`: a lane `<win>·<name>` → `{to: "agent", name, pane: <record pane or the ✦ window's first Claude pane>}`; a shared `tests`/`shell` window → `{to: "lead"}`; a `✦` pane run → `{to: "agent", name, pane: <that pane>}`.
- [ ] `cap_s` comes from `run-caps.json` `caps` matched over the run's `cmd` and `chain` (`watch.cap_for`'s rule, moved into `panes.py`), else `default_s`.
- [ ] `test_typed_command_is_not_a_candidate`: a command typed after a `run` timed out (exit 124) is `candidate: false` (mutation: drop the `_started_in` check → fails).

**Verify:** `python3 -m unittest board.tests.test_panes_runs board.tests.test_panes -v` → `OK`

**Steps:**

- [ ] **Step 1:** Write `test_panes_runs.py` with canned `ps`/tmux text (reuse the shapes of `board/tests/test_watch_runs_fixes.py` `bg_ps`/`two_panes`, copied in: those files are deleted in Task 32): `test_bg_run_with_record_is_candidate`, `test_send_record_owns_its_run`, `test_no_record_is_not_a_candidate`, `test_typed_command_is_not_a_candidate`, `test_pane_root_is_never_a_run`, `test_tell_lane_shared_and_pane`, `test_cap_from_chain`.
- [ ] **Step 2: Run** → FAIL (`runs` empty).
- [ ] **Step 3: Implement** in `overview.pane_runs` and `panes.snapshot`; `cap_for` moves to `panes.py` (keep `watch.py` importing it from there until Task 32).
- [ ] **Step 4: Run the Verify command** → `OK`; `python3 -m unittest board.tests.test_watch_runs board.tests.test_watch_runs_fixes` stays `OK`.
- [ ] **Step 5: Commit:** `git add board/panes.py board/overview.py board/watch.py board/tests/test_panes_runs.py && git commit -m "feat(board): snapshot runs with candidates, caps and tell targets"`.

```json:metadata
{"files": ["board/panes.py", "board/overview.py", "board/watch.py", "board/tests/test_panes_runs.py"], "verifyCommand": "python3 -m unittest board.tests.test_panes_runs board.tests.test_panes -v", "acceptanceCriteria": ["bg candidate only with an open run/send record", "pane Bash-tool runs candidates, roots never", "tell targets lane/shared/pane", "cap from caps over cmd and chain", "typed-after-timeout not a candidate"], "modelTier": "standard"}
```

---

### Task 6: Watchdog timers in `run-caps.json`

**Goal:** `docs/superpowers/run-caps.json` gains the `watchdog` section and `engine/lib/engine/watch_caps.js` loads it over the spec's defaults.

**Depends on:** none

**Files:**
- Modify: `docs/superpowers/run-caps.json` (add `watchdog`; keep `default_s`, `caps`, `stall`)
- Create: `engine/lib/engine/watch_caps.js`, `engine/test/watch_caps.test.js`

**Acceptance Criteria:**
- [ ] A missing or unparseable file gives exactly the defaults in Global Constraints.
- [ ] A positive numeric override wins; a non-positive or non-number value keeps the default; `tick_s` is capped at 30.
- [ ] The repo's `run-caps.json` loads to the defaults (its `watchdog` section repeats them).

**Verify:** `cd engine && node --test test/watch_caps.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the test** `engine/test/watch_caps.test.js` (the planner ran it against the module below: 4 pass, 0 fail):

```js
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const caps = require("../lib/engine/watch_caps");

function tmp(obj) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "wc-"));
  const f = path.join(d, "run-caps.json");
  if (obj !== undefined) fs.writeFileSync(f, typeof obj === "string" ? obj : JSON.stringify(obj));
  return f;
}

test("missing file gives the spec defaults", () => {
  const c = caps.load(tmp());
  assert.deepStrictEqual(c, { ...caps.DEFAULTS });
  assert.strictEqual(c.r1_idle_s, 900); assert.strictEqual(c.r2_teammate_s, 1800); assert.strictEqual(c.r5_close_s, 30);
  assert.strictEqual(c.r6_transcript_s, 60); assert.strictEqual(c.r8_progress_s, 3600);
  assert.strictEqual(c.swap_soft_tokens, 250000); assert.strictEqual(c.swap_hard_tokens, 350000);
});

test("a valid override wins, a bad one keeps the default", () => {
  // mutation: drop the `v > 0` check -> r2_teammate_s becomes -5 and this fails
  const c = caps.load(tmp({ watchdog: { r1_idle_s: 60, r2_teammate_s: -5, r3_warn_s: "x" } }));
  assert.strictEqual(c.r1_idle_s, 60);
  assert.strictEqual(c.r2_teammate_s, 1800);
  assert.strictEqual(c.r3_warn_s, 900);
});

test("tick_s is capped at 30", () => {
  // mutation: drop the Math.min -> 120
  assert.strictEqual(caps.load(tmp({ watchdog: { tick_s: 120 } })).tick_s, 30);
});

test("unparseable file gives the defaults", () => {
  assert.deepStrictEqual(caps.load(tmp("{nope")), { ...caps.DEFAULTS });
});

test("the repo's run-caps.json loads to the defaults", () => {
  const repo = path.join(__dirname, "..", "..");
  assert.deepStrictEqual(caps.load(caps.capsFile(repo)), { ...caps.DEFAULTS });
});
```

- [ ] **Step 2: Run it** → `Cannot find module '../lib/engine/watch_caps'`.

- [ ] **Step 3: Write `engine/lib/engine/watch_caps.js`:**

```js
"use strict";
// The watchdog's timers (spec S1 goal 2): the `watchdog` section of docs/superpowers/run-caps.json, over these defaults.
const fs = require("node:fs");
const path = require("node:path");

const DEFAULTS = Object.freeze({
  tick_s: 15,
  r1_idle_s: 900, r1_ask_s: 900,
  r2_teammate_s: 1800,
  r3_warn_s: 900, r3_escape_s: 1800, r3_ask_s: 3600,
  r4_flat_samples: 2, r4_flat_s: 120, r4_kill_grace_s: 10,
  r5_close_s: 30,
  r6_transcript_s: 60,
  r8_progress_s: 3600,
  r9_mcp_s: 120,
  swap_soft_tokens: 250000, swap_hard_tokens: 350000, swap_dialog_s: 900,
});

function capsFile(repo) { return path.join(repo, "docs", "superpowers", "run-caps.json"); }

// -> { ...DEFAULTS, ...valid overrides }. A missing or unreadable file, or a key whose value is not a positive number, keeps
// the default; tick_s is capped at 30 (rule 5's 30 s must mean something).
function load(file) {
  let w = {};
  try { w = JSON.parse(fs.readFileSync(file, "utf8")).watchdog || {}; } catch (_) { w = {}; }
  const out = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) {
    const v = w[k];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = v;
  }
  out.tick_s = Math.min(out.tick_s, 30);
  return out;
}

module.exports = { DEFAULTS, capsFile, load };
```

- [ ] **Step 4: Add the section** to `docs/superpowers/run-caps.json`, after `"stall": {…}` (add a comma after the stall object):

```json
 "watchdog": {"tick_s": 15, "r1_idle_s": 900, "r1_ask_s": 900, "r2_teammate_s": 1800,
   "r3_warn_s": 900, "r3_escape_s": 1800, "r3_ask_s": 3600,
   "r4_flat_samples": 2, "r4_flat_s": 120, "r4_kill_grace_s": 10, "r5_close_s": 30, "r6_transcript_s": 60,
   "r8_progress_s": 3600, "r9_mcp_s": 120, "swap_soft_tokens": 250000, "swap_hard_tokens": 350000, "swap_dialog_s": 900}
```

- [ ] **Step 5: Run the Verify command** → `# pass 5`, `# fail 0`; `python3 -c "import json;json.load(open('docs/superpowers/run-caps.json'))"` exits 0.

- [ ] **Step 6: Commit:** `git add docs/superpowers/run-caps.json engine/lib/engine/watch_caps.js engine/test/watch_caps.test.js && git commit -m "feat(engine): watchdog timers in run-caps.json"`.

```json:metadata
{"files": ["docs/superpowers/run-caps.json", "engine/lib/engine/watch_caps.js", "engine/test/watch_caps.test.js"], "verifyCommand": "cd engine && node --test test/watch_caps.test.js", "acceptanceCriteria": ["missing/unparseable file gives defaults", "positive override wins, bad keeps default, tick_s capped 30", "repo file loads to defaults"], "modelTier": "mechanical"}
```

---

### Task 7: Engine db tables for the pane lifecycle

**Goal:** The engine db has `panes`, `watch_waits` and `watch_timers` tables and `engine/lib/engine/panetable.js` reads and writes them.

**Depends on:** none

**Files:**
- Modify: `engine/lib/engine/db.js` (three `CREATE TABLE IF NOT EXISTS` lines; existing dbs gain them on open)
- Create: `engine/lib/engine/panetable.js`, `engine/test/panetable.test.js`

**Acceptance Criteria:**
- [ ] Schemas: `panes(pane TEXT PRIMARY KEY, project TEXT, session TEXT, window TEXT, role TEXT, name TEXT, worktree TEXT, brief TEXT, session_id TEXT, owner TEXT, started_at REAL, closed_at REAL, close_outcome TEXT)`; `watch_waits(id TEXT PRIMARY KEY, rule INT, subject TEXT, cond TEXT, question TEXT, options TEXT, created_at REAL, answered_at REAL, answer TEXT, cleared_at REAL)`; `watch_timers(rule INT, subject TEXT, cond TEXT, since REAL, stage INT, data TEXT, PRIMARY KEY(rule, subject, cond))`.
- [ ] `panetable.js` exports `upsertPane(db, row)`, `getPane(db, pane)`, `livePanes(db, project)`, `markClosed(db, pane, outcome, now)`, `openWait(db, {rule, subject, cond, question, options}, now) -> {id, created: bool}` (an open wait with the same key returns `created: false`), `answerWait(db, id, answer, now)`, `clearWaits(db, rule, subject, cond, now)`, `openWaits(db)`, `timer(db, rule, subject, cond)`, `setTimer(db, rule, subject, cond, {since, stage, data})`, `dropTimer(db, rule, subject, cond)`.
- [ ] Opening a db made by `main` (copy of an existing fixture db or one created by the old schema in the test) adds the tables without touching other rows.

**Verify:** `cd engine && node --test test/panetable.test.js test/engine_db.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1:** Tests `test_upsert_and_get`, `test_live_excludes_closed`, `test_open_wait_dedupes_by_key` (mutation: drop the open-key lookup → a second row appears), `test_cleared_wait_allows_a_new_one`, `test_timer_roundtrip`, `test_old_db_gains_tables`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** with `db.prepare` as the other engine modules do; ids `ww-<rule>-<hash of subject+cond>-<created_at>`.
- [ ] **Step 4: Run the Verify command.**
- [ ] **Step 5: Commit:** `git add engine/lib/engine/db.js engine/lib/engine/panetable.js engine/test/panetable.test.js && git commit -m "feat(engine): pane, watch wait and watch timer tables"`.

```json:metadata
{"files": ["engine/lib/engine/db.js", "engine/lib/engine/panetable.js", "engine/test/panetable.test.js"], "verifyCommand": "cd engine && node --test test/panetable.test.js test/engine_db.test.js", "acceptanceCriteria": ["three tables with the given schemas", "panetable API incl. deduped openWait", "old db gains tables untouched"], "modelTier": "standard"}
```

---

### Task 8: Engine reads the snapshot once per tick

**Goal:** `engine/lib/engine/snapshot.js` runs `tmux-ctl panes --json` at most once per tick, parses it, and upserts every pane it sees into the pane table (teammates adopted with `owner` = their lead's pane).

**Depends on:** Task 4, Task 7

**Files:**
- Create: `engine/lib/engine/snapshot.js` — `read(ctx, now) -> Snapshot|null` (`ctx.run(argv) -> {status, stdout}` seam, default spawns `tmux-ctl panes --json` with `cleanEnv()`), `adopt(db, snap, now)`
- Create: `engine/test/snapshot.test.js`

**Acceptance Criteria:**
- [ ] Two `read` calls within one tick spawn once (cache keyed on the tick); a failed or unparseable spawn returns `null` and one `engine_error`-free stderr line, and the watchdog skips that tick.
- [ ] A snapshot whose `ts` is older than the last one read is ignored (out-of-order guard).
- [ ] `adopt` upserts each pane; a `teammate` row gets `owner` = the pane of the lead whose `teammates` list names it; a pane absent from two consecutive snapshots is marked `gone` in the snapshot view, not closed in the table (closing is Task 9's).
- [ ] One test spawns the real `bin/tmux-ctl panes --json` against a scratch server (the one real boundary run); the rest use canned JSON.

**Verify:** `cd engine && node --test test/snapshot.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1:** Tests `cached within a tick`, `null on bad json`, `older ts ignored` (mutation: drop the ts guard → the older snapshot replaces the newer), `teammate adopted with owner`, `real tmux-ctl panes on a scratch server` (skips with a message when `tmux` is missing).
- [ ] **Step 2–4:** Run → FAIL; implement; run the Verify command.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/snapshot.js engine/test/snapshot.test.js && git commit -m "feat(engine): read the pane snapshot once per tick, adopt teammates"`.

```json:metadata
{"files": ["engine/lib/engine/snapshot.js", "engine/test/snapshot.test.js"], "verifyCommand": "cd engine && node --test test/snapshot.test.js", "acceptanceCriteria": ["one spawn per tick, null on failure", "older snapshot ignored", "teammates adopted with owner", "one real scratch-server run"], "modelTier": "standard"}
```

---

### Task 9: Verified pane close

**Goal:** `engine pane close <pane>` asks the agent to exit, verifies the process is gone, retries once after 30 s, then kills by PID and records the outcome; `engine pane health <pane>` prints the pane's snapshot row and table row.

**Depends on:** Task 7, Task 8

**Files:**
- Create: `engine/lib/engine/panes.js` — `close(ctx, pane, now) -> Promise<{outcome, verified}>`, `health(ctx, pane) -> object`
- Modify: `engine/lib/engine/cli.js` (`case "pane"` → `cmdPane(rest, io)` with verbs `close`, `health`; the later verbs are added by Tasks 10 and 12)
- Create: `engine/test/panes_close.test.js`

**Acceptance Criteria:**
- [ ] Close types `/exit` + Enter into the pane (through a `ctx.tmux` seam), then polls the pane's root PID (from the snapshot) until gone, deadline `r5_close_s`. Gone → outcome `exited`. Still there → types `/exit` once more and waits `r5_close_s` → `retried`. Still there → TERM then KILL by PID (`r4_kill_grace_s` apart, KILL only if the PID still has the same command) → `killed`; still there → `failed`. Each close writes one `pane_close` event and sets `closed_at`/`close_outcome`.
- [ ] A pane with no PID in the snapshot and no tmux pane is `exited`, verified, with no keys typed.
- [ ] Never a pattern kill: the test's kill seam records every `(pid, signal)`; no other process API is called.
- [ ] `tmux-ctl engine pane health %3` prints JSON with `snapshot` and `table` keys; exit 2 for an unknown pane.
- [ ] Timing runs on an injected clock; no fixed sleeps in the tests.

**Verify:** `cd engine && node --test test/panes_close.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1:** Tests `exits on first ask`, `retried once`, `killed by pid after retry` (mutation: skip the retry → outcome `killed` too early), `kill only same command`, `already gone`, `health json`, `health unknown pane exit 2`.
- [ ] **Step 2–4:** Run → FAIL; implement; run the Verify command.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/panes.js engine/lib/engine/cli.js engine/test/panes_close.test.js && git commit -m "feat(engine): verified pane close and health"`.

```json:metadata
{"files": ["engine/lib/engine/panes.js", "engine/lib/engine/cli.js", "engine/test/panes_close.test.js"], "verifyCommand": "cd engine && node --test test/panes_close.test.js", "acceptanceCriteria": ["ask, verify, retry once, kill by pid, outcome recorded as pane_close", "gone pane exited with no keys", "no pattern kill", "health json / exit 2", "injected clock"], "oneDeliverable": "health is close's read-only half: same module, seams and pane lookup", "modelTier": "standard"}
```

---

### Task 10: Pane start (restart = close + start)

**Goal:** `engine pane start` launches a lead, worker or job pane with a clean environment and records it; `engine pane restart <pane>` is a verified close then a start with the same window name, worktree and brief, resumed with `--resume <session_id>` when one is recorded.

**Depends on:** Task 9

**Files:** `engine/lib/engine/panes.js`, `engine/lib/engine/cli.js`, `bin/tmux-ctl` (factor the launch body of `agent)` into an internal `_launch` that `agent` and the engine both call; `agent` itself is rerouted in Task 27), `engine/test/panes_start.test.js`

**Constraints:**
- One launch code path: `engine pane start` calls `tmux-ctl _launch …`; `_launch` never calls the engine (no recursion once Task 27 routes `tmux-ctl agent` through the engine).
- Clean env per S0: no `CLAUDECODE`, `CLAUDE_CODE_*`, `CLAUDE_PID`, `CLAUDE_EFFORT`, `AI_AGENT`, `AGENT_BOARD_LEAD` reaching the child, except `AGENT_BOARD_LEAD=1` set on purpose for role `lead` (use `env.js` `cleanEnv()` and `tc_clean_env`).
- Role `lead` starts `bin/claude-orchestrator` in the session's `claude` window (respawning the window's pane when it exists), from the session root (`board/relay.py` `session_root`'s rule; Task 29 moves it to `board/sessions.py`).
- CLI: `engine pane start --role lead|worker|job --window <w> [--session <s>] [--dir <worktree>] [--brief <file>] [--name <n>] [--resume <sid>] [--model <m>] [--effort <e>] [--env K=V]…`; prints `started <pane> in <window>`; `engine pane restart <pane>` prints `restarted <old> -> <new> (<close outcome>, resume <sid|none>)`.
- A teammate cannot be started or restarted by the engine: `restart` on a teammate types `[Engine] swap teammate <name> (<reason>)` into its lead and exits 0 with `asked lead to replace <name>`.

**Acceptance Criteria:**
- [ ] Unit tests (canned tmux) cover: lead/worker/job start rows in `panes`; the env passed to `_launch` has no leak name and has role-lead's `AGENT_BOARD_LEAD=1`; restart reuses window, worktree, brief and passes `--resume <sid>` only when a session id is recorded; teammate restart only types the line to its lead.
- [ ] One real run on a scratch tmux server: `engine pane start --role worker` with `fake_claude_tui.zsh` opens a window whose pane env (`tmux show-environment` / the fake's env dump) has no `CLAUDECODE`, and `engine pane restart` gives a new pane in the same window name with a `pane_close` and a `pane_restart` event.
- [ ] `zsh tools/tests/test_agent_env.zsh` (the existing `tmux-ctl agent` test) still passes after the `_launch` factoring.

**Verify:** `cd engine && node --test test/panes_start.test.js` → `# fail 0`

```json:metadata
{"files": ["engine/lib/engine/panes.js", "engine/lib/engine/cli.js", "bin/tmux-ctl", "engine/test/panes_start.test.js"], "verifyCommand": "cd engine && node --test test/panes_start.test.js", "acceptanceCriteria": ["start rows for lead/worker/job with clean env (lead keeps AGENT_BOARD_LEAD=1)", "restart = verified close + start, same window/worktree/brief, --resume only with a sid", "teammate restart types the swap line to its lead", "one real scratch-server start+restart", "test_agent_env.zsh passes after _launch factoring"], "oneDeliverable": "restart is defined as verified close + start; it has no code of its own beyond the start", "modelTier": "frontier"}
```

---

### Task 11: The handoff skill accepts the engine's swap line

**Goal:** A turn started by `[Engine] context swap: run agent-board:handoff (engine swap, no confirm)` counts as self-started (no "Switch now?" question) and ends after the doc and the team shutdown, without a relay: the engine does the swap.

**Depends on:** none

**Files:**
- Modify: `claude/plugin/skills/handoff/SKILL.md` (§4 and §5)
- Modify: `tools/tests/test_plugin.zsh` (one pin)

**Acceptance Criteria:**
- [ ] §4 contains the exact sentence: `An engine swap is self-started: a turn that starts with the line [Engine] context swap: run agent-board:handoff (engine swap, no confirm) never asks.`
- [ ] §5 starts with the exact bullet: `- **Engine swap:** skip the relay. After step 3, print Handoff doc ready: <doc> and end the turn; the engine closes this session and starts the fresh one from the doc. If a question to the user is open, put it in the doc under Open question, and the fresh agent asks it first.`
- [ ] `test_plugin.zsh` greps both strings in the installed skill text and passes.

**Verify:** `zsh tools/tests/test_plugin.zsh` → ends `ALL PASS`

**Steps:**

- [ ] **Step 1:** In `test_plugin.zsh`, next to the other handoff-skill checks, add:

```zsh
check "handoff: engine swap is self-started" grep -qF 'An engine swap is self-started: a turn that starts with the line [Engine] context swap: run agent-board:handoff (engine swap, no confirm) never asks.' "$P/skills/handoff/SKILL.md"
check "handoff: engine swap skips the relay" grep -qF -- '- **Engine swap:** skip the relay.' "$P/skills/handoff/SKILL.md"
```

  (`$P` is the file's plugin root, set at its line 5.)
- [ ] **Step 2: Run** `zsh tools/tests/test_plugin.zsh` → the two new checks FAIL.
- [ ] **Step 3: Edit the skill.** In §4, append the §4 sentence above as its own paragraph directly after the **Self-started** paragraph. In §5, insert the §5 bullet above as the first bullet, before `- Relay is lead-only: …`.
- [ ] **Step 4: Run the Verify command** → `ALL PASS`.
- [ ] **Step 5: Commit:** `git add claude/plugin/skills/handoff/SKILL.md tools/tests/test_plugin.zsh && git commit -m "feat(handoff): the engine's swap line is self-started and skips the relay"`.

```json:metadata
{"files": ["claude/plugin/skills/handoff/SKILL.md", "tools/tests/test_plugin.zsh"], "verifyCommand": "zsh tools/tests/test_plugin.zsh", "acceptanceCriteria": ["§4 exact self-started sentence", "§5 exact Engine swap bullet first", "test_plugin.zsh pins both"], "modelTier": "mechanical"}
```

---

### Task 12: Context swap

**Goal:** `engine/lib/engine/swap.js` swaps a lead or worker over the threshold for a fresh agent from its handoff doc (soft over 250K at a natural break, hard over 350K at the next idle moment), and asks a teammate's lead to replace it; `engine pane swap <pane> [--doc <doc>]` runs the same steps on demand.

**Depends on:** Task 6, Task 10, Task 11

**Files:** `engine/lib/engine/swap.js`, `engine/lib/engine/panes.js` (verb `swap`), `engine/lib/engine/cli.js`, `engine/test/swap.test.js`

**Constraints:**
- Soft (`context_tokens > swap_soft_tokens`): only when `state == "prompt"`, `asked == false`, no live teammate turn (no `teammates` entry in state `spinner`), and no permission/question dialog. Hard (`> swap_hard_tokens`): the same but `asked` may be true. Never in state `permission` or `question`, at either threshold; past `swap_hard_tokens` with a dialog open for `swap_dialog_s`, raise rule 1's ask instead (one `watch_waits` row, rule 1, cond `swap-dialog`).
- Steps: type the exact swap line; wait for the doc (A5) with no deadline of its own (a doc that never appears is caught by rule 1 or 8: Task 40); verify it exists on disk; verified close (Task 9); start a fresh agent (Task 10) in the same window, branch and worktree with the prompt `Read <doc> and continue from where the previous session left off.`; type or post the `refreshed` line; one `pane_swap` event per step outcome.
- `--doc <doc>` (the relay alias, Task 31) skips typing the swap line and the wait: the doc exists already; the caller's own pane is swapped after the caller's turn ends (state `prompt`).
- Teammate over a threshold: type `[Engine] swap teammate <name> (context <N>K)` into its lead once per crossing; no close, no start.
- Rules 1–3 and 6 skip a pane while its swap is in progress; the swap's state lives in `watch_timers` (rule 0, cond `swap`) so an engine restart resumes it.

**Acceptance Criteria:**
- [ ] Table tests for every fire/no-fire edge: soft fires at prompt/not asked/no dialog/no busy teammate; soft does not fire when asked, busy teammate, dialog; hard fires when asked; `test_dialog_open_never_swapped` (state `permission` and `question`, 400K, never types); dialog open `swap_dialog_s` past hard → one rule 1 ask; below 250K nothing.
- [ ] Doc wait: no close before the doc exists (mutation: close before the doc check → the test sees a `pane_close` with no doc); the fresh start's prompt names the doc; the `refreshed` line text is exact.
- [ ] Teammate: only the swap line to the lead, once per crossing.
- [ ] Restart mid-swap (new engine object on the same db) continues from the recorded step.

**Verify:** `cd engine && node --test test/swap.test.js` → `# fail 0`

```json:metadata
{"files": ["engine/lib/engine/swap.js", "engine/lib/engine/panes.js", "engine/lib/engine/cli.js", "engine/test/swap.test.js"], "verifyCommand": "cd engine && node --test test/swap.test.js", "acceptanceCriteria": ["soft/hard fire and no-fire table incl. dialog never swapped", "no close before the doc exists; fresh prompt names doc; exact refreshed line", "teammate gets only the swap line to its lead", "swap resumes after engine restart"], "modelTier": "frontier"}
```

---

### Task 13: Watchdog core

**Goal:** `engine/lib/engine/watchdog/` runs on every core tick: it reads the snapshot, runs each registered rule as a pure function, executes their actions, writes one `watchdog` event per firing with its rule number, keeps "ask the user once" in `watch_waits` with a Discord card and `engine signal pane:<id> <option>`, and writes the heartbeat feed line.

**Depends on:** Task 2, Task 6, Task 7, Task 8

**Files:** `engine/lib/engine/watchdog/index.js` (`tick(ctx, now)`, `register(rule)`), `engine/lib/engine/watchdog/act.js` (action executor), `engine/lib/engine/watchdog/waits.js` (asks and answers), `engine/lib/engine/core.js` (call `watchdog.tick` from `tick()`), `engine/lib/engine/feed.js` (the `watchdog_beat` and `watchdog` lines; `watchdog`/`watch_ask` tiers), `engine/lib/engine/cli.js` (`signal pane:<id> <option>`), `engine/lib/engine/queue_report.js` (redact command text it prints), `engine/test/watchdog_core.test.js`

**Constraints:**
- Rule interface: `{ n: 1..10, check(snap, mem, now, caps, ctx) -> Action[] }`, pure; `mem` reads/writes `watch_timers` through a view the runner commits after the tick. Action: `{rule, subject, cond, kind: "type"|"escape"|"kill"|"close"|"restart"|"ask"|"post"|"tell_lead"|"awake"|"mcp"|"feed", target, text, options?}`.
- Every executed action writes one `watchdog` event `{rule, pane|item, action, text}` (text redacted by `redact.js`).
- `ask`: `panetable.openWait` dedupes by `(rule, subject, cond)`; a new wait posts the park card's shape (reuse the code that posts `awaiting_you` cards, with the wait's options) and writes `watch_ask`; a subject whose spec has an open park gets no ask; when the rule reports the condition cleared, `clearWaits` runs so a later return asks again.
- `engine signal pane:<id> <option>` answers the wait (exit 2 for an unknown id or option), writes `watch_answer`, and the next tick executes the option (`nudge`, `close`, `escape`, `restart`, `status`, `drop`, `leave`).
- While `snap.limit_hold`, actions of rules 1–3 and every `escape` are dropped (not deferred).
- Delivery: one engine per project (the existing lock) means no concurrent ticks; a repeated firing is deduped by the timer's `stage`; an out-of-order snapshot is already ignored (Task 8).
- Heartbeat: each tick appends a `watchdog_beat` feed line (tier routine, text `tick <n> panes <k>`), not an `events` row.

**Acceptance Criteria:**
- [ ] With a stub rule: one `watchdog` event per action, carrying the rule number; actions reach the executor seams (type/escape/kill/close/restart/post) with the right targets.
- [ ] Ask once: the same `(rule, subject, cond)` on 3 ticks gives one wait and one card; clear then fire again gives a second; a pane with an open park gets none.
- [ ] `engine signal pane:<id> close` answers the wait and the next tick runs a verified close (Task 9); a bad option exits 2.
- [ ] `test_limit_hold_holds_rules_1_to_3`: with `limit_hold`, stub rules 1–3 and an `escape` from rule 4 execute nothing; rule 5's close still runs.
- [ ] `test_restart_keeps_waits_and_timers`: a fresh engine object on the same db re-sends no ask and continues each timer's stage.
- [ ] Each tick appends one `watchdog_beat` feed line and no `events` row for it.
- [ ] Redaction at the engine's writers: `feed.line()` runs `redact()` on its text before the 300-char cut (a `job_done` detail text holding `GITHUB_TOKEN=x` gives `GITHUB_TOKEN=***` in the feed line; mutation: redact after the cut on a 310-char text whose secret straddles 300 → the test sees the raw prefix), and `queue_report.js` redacts every command it prints (`engine_queue_report.test.js` gains one row).

**Verify:** `cd engine && node --test test/watchdog_core.test.js test/engine_core.test.js test/engine_queue_report.test.js` → `# fail 0`

```json:metadata
{"files": ["engine/lib/engine/watchdog/index.js", "engine/lib/engine/watchdog/act.js", "engine/lib/engine/watchdog/waits.js", "engine/lib/engine/core.js", "engine/lib/engine/feed.js", "engine/lib/engine/cli.js", "engine/lib/engine/queue_report.js", "engine/test/engine_queue_report.test.js", "engine/test/watchdog_core.test.js"], "verifyCommand": "cd engine && node --test test/watchdog_core.test.js test/engine_core.test.js test/engine_queue_report.test.js", "acceptanceCriteria": ["one watchdog event per action with rule number", "ask once per (rule, subject, cond), cleared re-arms, parked spec gets none", "signal pane:<id> answers and next tick acts; bad option exit 2", "limit hold drops rules 1-3 and escapes", "restart keeps waits and timers", "heartbeat feed line per tick, no events row", "feed.line and queue_report redact before any cut"], "oneDeliverable": "the runner, its executor and its ask path are one interface every rule task builds on; none is testable alone", "modelTier": "frontier"}
```

---

### Task 14: Rule 1, idle with work pending

**Goal:** `watchdog/rule1.js`: a lead, worker or teammate idle at its prompt with work pending and no live teammates gets one nudge after `r1_idle_s`, and one ask (`nudge|close|leave`) if still idle `r1_ask_s` later.

**Depends on:** Task 13

**Files:** `engine/lib/engine/watchdog/rule1.js`, `engine/test/watchdog_rule1.test.js`, `engine/lib/engine/watchdog/index.js` (register)

**Acceptance Criteria:**
- [ ] Work pending = an unclaimed queued `[Engine] your turn` lead line for the pane's project (lead only), or open tasks owned by the pane's agent (`overview.owned_tasks`' source, read through the snapshot's pane `name`; add `open_tasks: int` to the snapshot row in `board/panes.py` if Task 4 did not).
- [ ] Table rows (`check` → actions), each a test: prompt 15 min + unclaimed turn → one `type` with `[Engine] idle 15 min with work pending: unclaimed your turn for <spec>`; prompt 15 min + 2 open tasks → `… : 2 open tasks`; prompt 14 min → none; **live teammates → no fire** (mutation: ignore `teammates` → fires); spinner → none; role `job` → none; no work pending → none; nudged and still idle 15 min later → one `ask` with options `nudge|close|leave`; state leaves `prompt` → timer dropped and the wait cleared.
- [ ] One nudge per idle stretch: two ticks past the timer give one `type`.

**Verify:** `cd engine && node --test test/watchdog_rule1.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1:** Write the table test from the rows above (canned snapshots, injected `now`).
- [ ] **Step 2–4:** Run → FAIL; implement `check` and register it; run the Verify command.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/watchdog/rule1.js engine/lib/engine/watchdog/index.js engine/test/watchdog_rule1.test.js board/panes.py && git commit -m "feat(engine): watchdog rule 1, idle with work pending"`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule1.js", "engine/lib/engine/watchdog/index.js", "engine/test/watchdog_rule1.test.js", "board/panes.py"], "verifyCommand": "cd engine && node --test test/watchdog_rule1.test.js", "acceptanceCriteria": ["nudge text names the unclaimed turn or open task count", "no fire with live teammates, spinner, job role, no work, under timer", "ask nudge|close|leave after second timer", "one nudge per idle stretch; leaving prompt clears"], "modelTier": "standard"}
```

---

### Task 15: Rule 2, teammate idle or gone with its task in progress

**Goal:** `watchdog/rule2.js`: a teammate at its prompt with its task in progress for `r2_teammate_s` nudges its lead with the teammate's name and last report line; a teammate whose window is gone or pane dead while its task is in progress nudges its lead at once.

**Depends on:** Task 13

**Files:** `engine/lib/engine/watchdog/rule2.js`, `engine/test/watchdog_rule2.test.js`, `engine/lib/engine/watchdog/index.js`

**Acceptance Criteria:**
- [ ] "Task in progress" = an `in_progress` task owned by the teammate in the lead's team task list (the source `overview.owned_tasks` reads; expose it in the snapshot as `task_in_progress: bool` and `last_report: str` if absent, in `board/panes.py`).
- [ ] Rows: teammate prompt 30 min + task in progress → one `type` into the lead (`owner` pane) with the exact rule 2 text; 29 min → none; no task in progress → none; spinner → none; gone + task in progress → the gone text at once (mutation: apply the timer to gone → no fire at 0 s); gone without task → none; lead itself → never (rule 1's).
- [ ] One nudge per stretch; the lead is the pane table's `owner`.

**Verify:** `cd engine && node --test test/watchdog_rule2.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1–4:** Table test from the rows; run → FAIL; implement + register; run the Verify command.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/watchdog/rule2.js engine/lib/engine/watchdog/index.js engine/test/watchdog_rule2.test.js board/panes.py && git commit -m "feat(engine): watchdog rule 2, teammate idle or gone"`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule2.js", "engine/lib/engine/watchdog/index.js", "engine/test/watchdog_rule2.test.js", "board/panes.py"], "verifyCommand": "cd engine && node --test test/watchdog_rule2.test.js", "acceptanceCriteria": ["30 min idle with task in progress nudges the lead with name and last report", "gone/dead with task in progress nudges at once", "no fire without task, at spinner, under timer, for the lead"], "modelTier": "standard"}
```

---

### Task 16: Rule 3, spinner with flat output tokens

**Goal:** `watchdog/rule3.js`: a spinner whose tap `output_tokens` has not changed warns at `r3_warn_s`, sends one Escape at `r3_escape_s`, and asks the user (`escape|close|leave`) at `r3_ask_s`; an unknown count is never flat.

**Depends on:** Task 13

**Files:** `engine/lib/engine/watchdog/rule3.js`, `engine/test/watchdog_rule3.test.js`, `engine/lib/engine/watchdog/index.js`

**Acceptance Criteria:**
- [ ] Rows: spinner, same `output_tokens` 15 min → one warn (`type` into the pane's lead for a teammate/worker; a `feed` action only for a lead) with the exact rule 3 text; 30 min → one `escape` to the pane; 60 min → one `ask`; tokens change → timer reset and wait cleared; `tokens_src: "unknown"` (or `output_tokens: null`) for 2 hours → none (mutation: treat null as a value → fires); role `job` → none; state `prompt` → timer dropped.
- [ ] A long spinner label does not matter: the rule reads only `output_tokens` (a row whose snapshot has a cut spinner text but changing tokens never fires).

**Verify:** `cd engine && node --test test/watchdog_rule3.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1–4:** Table test; run → FAIL; implement + register; run the Verify command.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/watchdog/rule3.js engine/lib/engine/watchdog/index.js engine/test/watchdog_rule3.test.js && git commit -m "feat(engine): watchdog rule 3, flat output tokens"`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule3.js", "engine/lib/engine/watchdog/index.js", "engine/test/watchdog_rule3.test.js"], "verifyCommand": "cd engine && node --test test/watchdog_rule3.test.js", "acceptanceCriteria": ["warn 15, escape 30, ask 60 on flat tap tokens", "changing tokens reset; unknown never flat", "job role and prompt state never fire"], "modelTier": "standard"}
```

---

### Task 17: Rule 4, overdue flat run is killed and its caller told

**Goal:** `watchdog/rule4.js`: a candidate run past its cap whose CPU time has not risen with the same PID set over `r4_flat_samples` snapshots spanning ≥ `r4_flat_s` is TERMed with its descendants, KILLed `r4_kill_grace_s` later if still there with the same command, and its caller told.

**Depends on:** Task 5, Task 13

**Files:** `engine/lib/engine/watchdog/rule4.js`, `engine/test/watchdog_rule4.test.js`, `engine/lib/engine/watchdog/index.js`, `engine/lib/engine/watchdog/act.js` (TERM/KILL sequence and `kills.jsonl` line)

**Acceptance Criteria:**
- [ ] Rows: candidate, `elapsed_s > cap_s`, CPU flat and same `pids` on 2 snapshots 2 min apart → `kill` of `pids` (TERM); 1 snapshot → none; CPU rose → none; PID set changed → timer restarts; under cap → none; `candidate: false` → never, at any age (mutation: drop the candidate check → fires); the pane's root PID never appears in a kill.
- [ ] KILL after the grace only to PIDs still in the current snapshot with the same `cmd`.
- [ ] Tell: `tell.to == "agent"` → `type` into `tell.pane` with the agent text; `"lead"` → `type` into the lead with the lead text; texts exact, `<cmd>` redacted then cut to 80.
- [ ] One `kills.jsonl` line per kill in `<state_dir>` with redacted `cmd`, `window`, `bg_window`, `pid`, `cap_s`, `elapsed_s`.
- [ ] Applies to every role, including `job`, and is not held by `limit_hold`.

**Verify:** `cd engine && node --test test/watchdog_rule4.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1–4:** Table test; run → FAIL; implement + register; run the Verify command.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/watchdog/rule4.js engine/lib/engine/watchdog/act.js engine/lib/engine/watchdog/index.js engine/test/watchdog_rule4.test.js && git commit -m "feat(engine): watchdog rule 4, kill overdue flat runs and tell the caller"`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule4.js", "engine/lib/engine/watchdog/act.js", "engine/lib/engine/watchdog/index.js", "engine/test/watchdog_rule4.test.js"], "verifyCommand": "cd engine && node --test test/watchdog_rule4.test.js", "acceptanceCriteria": ["kill only candidates past cap, flat on 2 snapshots over 2 min, same pids", "KILL only same pid+cmd after grace", "exact tell texts to agent or lead", "kills.jsonl redacted line", "every role, not held by limit hold"], "modelTier": "standard"}
```

---

### Task 18: Rule 5, a close that did not take effect

**Goal:** `watchdog/rule5.js`: 30 s after a close (pane table `closed_at`) whose pane is still in the snapshot, or a window still held by an agent whose job finished, retry the close once, then kill by PID.

**Depends on:** Task 9, Task 13

**Files:** `engine/lib/engine/watchdog/rule5.js`, `engine/test/watchdog_rule5.test.js`, `engine/lib/engine/watchdog/index.js`

**Acceptance Criteria:**
- [ ] "Job finished" = the engine job row for the pane's `ENGINE_JOB` is in a final state; "close not effective" = `closed_at` set and the pane still present (not `gone`).
- [ ] Rows: closed 31 s ago, still present → one `close` action (Task 9's verified close, which retries then kills); 29 s → none; gone → none and the timer dropped; finished job, pane present 31 s after `finished_at` → `close`; a teammate → `close` plus `[Engine] swap teammate <name> (rule 5)` to its lead only when its task is still in progress, else close only.
- [ ] Applies to every role, not held by `limit_hold`; one close per stretch (mutation: no stage guard → a close every tick).

**Verify:** `cd engine && node --test test/watchdog_rule5.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1–4:** Table test; run → FAIL; implement + register; run the Verify command.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/watchdog/rule5.js engine/lib/engine/watchdog/index.js engine/test/watchdog_rule5.test.js && git commit -m "feat(engine): watchdog rule 5, close what did not close"`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule5.js", "engine/lib/engine/watchdog/index.js", "engine/test/watchdog_rule5.test.js"], "verifyCommand": "cd engine && node --test test/watchdog_rule5.test.js", "acceptanceCriteria": ["close 30 s after an ineffective close or finished job", "none under 30 s or when gone", "teammate close plus lead line only with task in progress", "one close per stretch, every role"], "modelTier": "standard"}
```

---

### Task 19: Rule 6, an agent with no transcript

**Goal:** `watchdog/rule6.js`: a lead or worker with no transcript file 60 s after start is restarted once; still none 60 s after the restart, ask the user (`restart|close|leave`).

**Depends on:** Task 10, Task 13

**Files:** `engine/lib/engine/watchdog/rule6.js`, `engine/test/watchdog_rule6.test.js`, `engine/lib/engine/watchdog/index.js`

**Acceptance Criteria:**
- [ ] Rows: `transcript_exists: false` 61 s after `started_at` → one `restart`; 59 s → none; transcript appears → timer dropped; after the restart, still none 61 s later → one `ask` (mutation: no stage → a second restart instead of the ask); role `job` → none; teammate → `[Engine] swap teammate <name> (rule 6)` to its lead instead of a restart.
- [ ] A pane with no `started_at` (adopted lead from before the engine) uses the first snapshot time it was seen.

**Verify:** `cd engine && node --test test/watchdog_rule6.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1–4:** Table test; run → FAIL; implement + register; run the Verify command.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/watchdog/rule6.js engine/lib/engine/watchdog/index.js engine/test/watchdog_rule6.test.js && git commit -m "feat(engine): watchdog rule 6, no transcript"`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule6.js", "engine/lib/engine/watchdog/index.js", "engine/test/watchdog_rule6.test.js"], "verifyCommand": "cd engine && node --test test/watchdog_rule6.test.js", "acceptanceCriteria": ["restart once at 60 s without transcript", "ask restart|close|leave after the restart fails", "job skipped; teammate gets the lead line", "adopted pane timed from first sighting"], "modelTier": "standard"}
```

---

### Task 20: Rule 7, red CI on an engine PR

**Goal:** `watchdog/rule7.js`: on a `ci_red` event for a PR the engine opened, post once to the spec's or idea's thread the exact rule 7 text and write a `watchdog` event, beside the existing `ci_fix` job.

**Depends on:** Task 13

**Files:** `engine/lib/engine/watchdog/rule7.js`, `engine/test/watchdog_rule7.test.js`, `engine/lib/engine/watchdog/index.js`

**Acceptance Criteria:**
- [ ] The rule reads `ci_red` events after its cursor (stored in `watch_timers`, rule 7, subject `cursor`); no poller, no new table.
- [ ] Delivery: the same `ci_red` read twice (a replayed tick or engine restart) posts once (dedupe on the event `seq`); two `ci_red` for the same PR and round post once; a new round posts again; events arriving out of `seq` order are read in `seq` order.
- [ ] The post's job names come from the event's `checks` (failed ones); the `ci_fix` job is still created by the existing code (an `engine_integrate` test stays green).
- [ ] A PR with no spec or idea thread posts to the project's channel thread the bridge uses for engine posts.

**Verify:** `cd engine && node --test test/watchdog_rule7.test.js test/engine_integrate.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1–4:** Tests `posts once with failed job names`, `replay posts once`, `new round posts again`, `ci_fix still created`; run → FAIL; implement + register; run the Verify command.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/watchdog/rule7.js engine/lib/engine/watchdog/index.js engine/test/watchdog_rule7.test.js && git commit -m "feat(engine): watchdog rule 7, post red CI once"`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule7.js", "engine/lib/engine/watchdog/index.js", "engine/test/watchdog_rule7.test.js"], "verifyCommand": "cd engine && node --test test/watchdog_rule7.test.js test/engine_integrate.test.js", "acceptanceCriteria": ["post once per PR round with failed job names, from ci_red events", "replay and duplicate events post once, read in seq order", "ci_fix job still created"], "modelTier": "standard"}
```

---

### Task 21: Rule 8, a queued item with no progress

**Goal:** `watchdog/rule8.js`: a queued spec with no non-watchdog feed row for `r8_progress_s` asks the user once (`status|drop|leave`).

**Depends on:** Task 13

**Files:** `engine/lib/engine/watchdog/rule8.js`, `engine/test/watchdog_rule8.test.js`, `engine/lib/engine/watchdog/index.js`

**Acceptance Criteria:**
- [ ] Progress = any `events` row for the spec whose kind is not `watchdog`, `watch_ask` or `watch_answer`.
- [ ] Rows: running spec, last progress 61 min ago → one `ask` (subject `spec:<id>`); 59 min → none; `awaiting_you` → none; usage-limit hold → none; finished/dropped → none; a watchdog row in the last hour does not count as progress (mutation: count all kinds → no fire).
- [ ] Answers: `status` posts the `engine status` lines for that spec, `drop` runs the existing drop path (`queue.drop`), `leave` clears the wait.

**Verify:** `cd engine && node --test test/watchdog_rule8.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1–4:** Table test plus the three answers; run → FAIL; implement + register; run the Verify command.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/watchdog/rule8.js engine/lib/engine/watchdog/index.js engine/test/watchdog_rule8.test.js && git commit -m "feat(engine): watchdog rule 8, queued item with no progress"`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule8.js", "engine/lib/engine/watchdog/index.js", "engine/test/watchdog_rule8.test.js"], "verifyCommand": "cd engine && node --test test/watchdog_rule8.test.js", "acceptanceCriteria": ["ask after 60 min without a non-watchdog row", "awaiting_you, limit hold, finished never fire", "status/drop/leave answers act"], "modelTier": "standard"}
```

---

### Task 22: Rule 9, Discord MCP reconnect

**Goal:** `watchdog/rule9.js`: a lead whose project has a Discord channel configured and whose Discord MCP server is disconnected gets `/mcp` reconnect typed at its idle prompt; still disconnected after `r9_mcp_s`, or a lead with no channel whose idle restart `tools/discord_watch.py` did, is restarted (Task 10). This replaces `tools/discord_watch.py`.

**Depends on:** Task 10, Task 13

**Files:** `engine/lib/engine/watchdog/rule9.js`, `engine/test/watchdog_rule9.test.js`, `engine/lib/engine/watchdog/index.js`

**Acceptance Criteria:**
- [ ] The key sequence for the `/mcp` reconnect is the one `tools/discord_watch.py` types today (read it there; the rule's test pins the sequence).
- [ ] Rows: lead at prompt, `mcp_discord: "disconnected"`, channel configured → one `mcp` action; spinner → wait for prompt; still disconnected `r9_mcp_s` after the reconnect → one `restart`; `connected` → none and timer dropped; `mcp_discord: "none"` (no channel) → the no-channel case of `discord_watch.py` (read its condition; pin it as a row); non-lead roles → none.
- [ ] One reconnect per stretch (mutation: no stage → a reconnect every tick).

**Verify:** `cd engine && node --test test/watchdog_rule9.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1–4:** Table test; run → FAIL; implement + register; run the Verify command.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/watchdog/rule9.js engine/lib/engine/watchdog/index.js engine/test/watchdog_rule9.test.js && git commit -m "feat(engine): watchdog rule 9, Discord MCP reconnect"`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule9.js", "engine/lib/engine/watchdog/index.js", "engine/test/watchdog_rule9.test.js"], "verifyCommand": "cd engine && node --test test/watchdog_rule9.test.js", "acceptanceCriteria": ["reconnect keys typed at idle prompt when disconnected with a channel", "restart after r9_mcp_s still disconnected", "no-channel case as discord_watch.py", "connected and non-lead never fire; one reconnect per stretch"], "modelTier": "standard"}
```

---

### Task 23: Rule 10, the keep-awake hold in queue mode

**Goal:** `watchdog/rule10.js`: in queue mode, a dropped keep-awake hold is re-taken with `tmux-ctl awake on --queue --lid`, and the outcome is a feed row.

**Depends on:** Task 13

**Files:** `engine/lib/engine/watchdog/rule10.js`, `engine/test/watchdog_rule10.test.js`, `engine/lib/engine/watchdog/index.js`

**Acceptance Criteria:**
- [ ] Queue mode = an unfinished queue (`queue.unfinished(db)` non-empty). Hold dropped = `overview.awake_live`'s test (the awake pid file's process is gone); add `awake_live: bool` to the snapshot in `board/panes.py` if absent.
- [ ] Rows: queue mode + hold dropped → one `awake` action and a `feed` with the exact rule 10 text (success or failure); no queue → none; hold live → none; a failed re-take is retried once on the next tick, then waits until the hold changes (mutation: no stage → re-take every tick).
- [ ] The first tick after the queue starts gives the hold a grace of one tick (today's `awake_dropped` grace).

**Verify:** `cd engine && node --test test/watchdog_rule10.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1–4:** Table test; run → FAIL; implement + register; run the Verify command.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/watchdog/rule10.js engine/lib/engine/watchdog/index.js engine/test/watchdog_rule10.test.js board/panes.py && git commit -m "feat(engine): watchdog rule 10, re-take the awake hold"`.

```json:metadata
{"files": ["engine/lib/engine/watchdog/rule10.js", "engine/lib/engine/watchdog/index.js", "engine/test/watchdog_rule10.test.js", "board/panes.py"], "verifyCommand": "cd engine && node --test test/watchdog_rule10.test.js", "acceptanceCriteria": ["re-take in queue mode when dropped, feed row with outcome", "no queue or live hold never fires", "failed re-take retried once; first-tick grace"], "modelTier": "standard"}
```

---

### Task 24: The always-on engine loop

**Goal:** `queue.run` keeps ticking after the queue is finished (the watchdog runs every `tick_s`), prints `queue finished` once per queue, and `engine start` on a running engine stays exit 4.

**Depends on:** Task 13

**Files:** `engine/lib/engine/queue.js` (`run`), `engine/lib/engine/cli.js` (`runLoop`, `cmdStart`'s end message), `engine/test/engine_queue.test.js`, `engine/test/engine_always_on.test.js`

**Acceptance Criteria:**
- [ ] With no queue, `run` ticks until stopped (SIGTERM/SIGINT → `eng.stop()`, exit 130 as today); `eng.wait()` waits at most `tick_s`.
- [ ] A queue that finishes prints `queue finished` once; a second queue enqueued later and finished prints it once more; the loop never returns 0 on its own.
- [ ] `eng.halted` still returns 1 (an internal error stops the engine; the keep-alive restarts it).
- [ ] Existing tests that awaited `queue.run` returning 0 are updated to stop the engine after `queue finished` instead; their assertions are otherwise unchanged.
- [ ] `engine start` with an engine running exits 4 (`tools/tests` engine-start test unchanged).

**Verify:** `cd engine && node --test test/engine_always_on.test.js test/engine_queue.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1:** `engine_always_on.test.js`: `keeps ticking with no queue` (a fake clock; 5 ticks, then stop), `queue finished once per queue` (mutation: print on every idle tick → count 5), `halted returns 1`.
- [ ] **Step 2–4:** Run → FAIL; implement; run the Verify command, then `tmux-ctl run -t 900 tests "cd engine && node --test test/engine_cli.test.js test/engine_queue_parking.test.js"` → `# fail 0` (these are long; update any that awaited a return).
- [ ] **Step 5: Commit:** `git add engine/lib/engine/queue.js engine/lib/engine/cli.js engine/test/engine_queue.test.js engine/test/engine_always_on.test.js engine/test/engine_cli.test.js engine/test/engine_queue_parking.test.js && git commit -m "feat(engine): the loop stays up after the queue, ticking the watchdog"`.

```json:metadata
{"files": ["engine/lib/engine/queue.js", "engine/lib/engine/cli.js", "engine/test/engine_queue.test.js", "engine/test/engine_always_on.test.js", "engine/test/engine_cli.test.js", "engine/test/engine_queue_parking.test.js"], "verifyCommand": "cd engine && node --test test/engine_always_on.test.js test/engine_queue.test.js", "acceptanceCriteria": ["ticks with no queue until stopped", "queue finished printed once per queue", "halted returns 1", "updated tests keep their assertions", "start on a running engine exit 4"], "modelTier": "standard"}
```

---

### Task 25: The engine is up for every open project

**Goal:** Each project's engine starts with its dev session and the restore job, and a launchd keep-alive per project restarts it if it dies.

**Depends on:** Task 24

**Files:** `engine/lib/engine/launchd.js` (`keepAlivePlist(project, session, repo)`, `installKeepAlive`, `uninstallKeepAlive`, `keepAliveStatus`; CLI `engine keepalive install|uninstall|status`), `engine/lib/engine/cli.js`, `bin/dev` (start the engine after the session exists, before the lead), `board/restore.py` (`_resume_engine` starts the engine for every restored project, not only for an unfinished queue), `board/tests/test_restore.py`, `engine/test/engine_keepalive.test.js`

**Acceptance Criteria:**
- [ ] The plist label is `com.user.agent-board-engine.<project>`; it runs `tmux-ctl engine start --session <session>` from the project root with `KeepAlive` on a non-zero exit only (exit 4 = already running is a success; use `KeepAlive.SuccessfulExit = false` and map 4 to 0 in a small wrapper line), `ThrottleInterval` 30.
- [ ] Tests run with a fake `HOME` and a `launchctl` seam: install writes the plist and calls `bootstrap`; status reports loaded/not loaded; uninstall boots it out and removes the file. No test touches the real `~/Library/LaunchAgents`.
- [ ] `bin/dev` runs `tmux-ctl engine start --session <name>` and treats exit 0 and 4 as success; `DEV_NO_ENGINE=1` skips it (scratch tests).
- [ ] `restore.py` starts the engine for each restored project (exit 0/4 = `resumed`/`already running`); `test_restore.py` covers a project with no queue.

**Verify:** `cd engine && node --test test/engine_keepalive.test.js && cd .. && python3 -m unittest board.tests.test_restore -v` → `# fail 0`, then `OK`

**Steps:**

- [ ] **Step 1–4:** Tests first (plist content, install/status/uninstall through the seam, restore without a queue); run → FAIL; implement; run the Verify command.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/launchd.js engine/lib/engine/cli.js bin/dev board/restore.py board/tests/test_restore.py engine/test/engine_keepalive.test.js && git commit -m "feat(engine): start with the dev session, launchd keep-alive per project"`.

```json:metadata
{"files": ["engine/lib/engine/launchd.js", "engine/lib/engine/cli.js", "bin/dev", "board/restore.py", "board/tests/test_restore.py", "engine/test/engine_keepalive.test.js"], "verifyCommand": "cd engine && node --test test/engine_keepalive.test.js && cd .. && python3 -m unittest board.tests.test_restore -v", "acceptanceCriteria": ["keep-alive plist label, command, exit-4-as-success, throttle", "install/status/uninstall via seam with fake HOME", "bin/dev starts the engine (0/4 ok, DEV_NO_ENGINE skips)", "restore starts the engine without a queue"], "oneDeliverable": "one outcome, an engine running for each open project: dev and restore start it, launchd restarts it", "modelTier": "standard"}
```

---

### Task 26: The engine writes `lead-state.json`

**Goal:** Each tick, the engine writes `<project dir>/lead-state.json` with the keys `board/lead_state.py` writes today, from the snapshot, so the bridge's `liveness.js` keeps its lead-down mark and ❓ reply (A1).

**Depends on:** Task 8, Task 13

**Files:** `engine/lib/engine/lead_state.js` (`compute(snap, prev, now) -> object`, `write(file, obj)`), `engine/lib/engine/watchdog/index.js` (call it each tick), `engine/test/lead_state.test.js`

**Acceptance Criteria:**
- [ ] The output has exactly the keys and value forms of `lead_state.compute`/`write` (read `board/lead_state.py` and `tools/discord-bridge/lib/liveness.js` `readState`/`pick`); the test feeds the same three cases as `board/tests` for lead_state (working, idle, down) and asserts liveness's `pick` gives the same reaction for the node output as for the Python output on those cases (run `liveness.js` in the test).
- [ ] Atomic write (tmp + rename); unchanged content is not rewritten.

**Verify:** `cd engine && node --test test/lead_state.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1–4:** Tests; run → FAIL; implement; run the Verify command.
- [ ] **Step 5: Commit:** `git add engine/lib/engine/lead_state.js engine/lib/engine/watchdog/index.js engine/test/lead_state.test.js && git commit -m "feat(engine): write lead-state.json from the snapshot"`.

```json:metadata
{"files": ["engine/lib/engine/lead_state.js", "engine/lib/engine/watchdog/index.js", "engine/test/lead_state.test.js"], "verifyCommand": "cd engine && node --test test/lead_state.test.js", "acceptanceCriteria": ["same keys and forms as lead_state.py; liveness.pick agrees on working/idle/down", "atomic write, unchanged not rewritten"], "modelTier": "standard"}
```

---

### Task 27: Launchers go through `engine pane start`

**Goal:** `claude-orchestrator` (through the dev layout and `agent-board lead`), `tmux-ctl agent` and the engine's own job backend start their panes through `engine pane start`, so every lead, worker and job has a pane-table row.

**Depends on:** Task 10, Task 24

**Files:** `bin/tmux-ctl` (`agent)` → `engine pane start --role worker …` with the same flags and output), `bin/dev` and `tools/lib/project.zsh` (lead via `engine pane start --role lead`), `bin/claude-orchestrator` (registers the pane when run by hand in a pane: `engine pane start --role lead --adopt <pane>` or equivalent, never a second launch), `engine/lib/engine/backend/claude_tmux.js` (role `job` through `panes.start` in-process), `engine/test/engine_backend.test.js`, `tools/tests/test_pane_start_launchers.zsh`

**Constraints:**
- No recursion: `engine pane start` → `tmux-ctl _launch` (Task 10); nothing on that path calls `tmux-ctl agent` or the engine again.
- `tmux-ctl agent`'s CLI, output lines and exit codes are unchanged for its callers (workers started by leads, the engine's jobs).
- The engine must be running for a pane-table row; when it is not (exit from the engine CLI because no db/lock), `tmux-ctl agent` still launches (through `_launch`) and prints one warning line `engine not running: pane not registered`; the engine adopts the pane at its next snapshot.

**Acceptance Criteria:**
- [ ] On a scratch server: `bin/dev` (with `DEV_CLAUDE_CMD` set to the fake claude) gives a `claude` pane with a `panes` row role `lead`; `tmux-ctl agent w1 --brief f` gives role `worker`; a job started by the backend gives role `job`.
- [ ] `tmux-ctl agent` with the engine stopped still starts the window and prints the warning.
- [ ] `engine_backend.test.js` passes with the job path through `panes.start`; the `ENGINE_JOB` env and `opts.env` still reach the child.

**Verify:** `zsh tools/tests/test_pane_start_launchers.zsh && cd engine && node --test test/engine_backend.test.js` → `ALL PASS`, then `# fail 0`

```json:metadata
{"files": ["bin/tmux-ctl", "bin/dev", "tools/lib/project.zsh", "bin/claude-orchestrator", "engine/lib/engine/backend/claude_tmux.js", "engine/test/engine_backend.test.js", "tools/tests/test_pane_start_launchers.zsh"], "verifyCommand": "zsh tools/tests/test_pane_start_launchers.zsh && cd engine && node --test test/engine_backend.test.js", "acceptanceCriteria": ["dev lead, tmux-ctl agent worker and backend job each get a panes row with the right role", "agent launches with a warning when the engine is down", "backend env kept; no recursion"], "modelTier": "frontier"}
```

---

### Task 28: The orchestrator rules describe the engine's watchdog

**Goal:** `claude/orchestrator.md`, `claude/worker.md` and `claude/plugin/skills/tmux-orchestrator/SKILL.md` drop the `[Watch]`, `relay`, `lead-restart` and overseer instructions; each becomes one line saying the engine's watchdog does it, or is removed; the `[Engine]` lines of Global Constraints are explained once.

**Depends on:** Task 12, Task 14, Task 15, Task 16, Task 17, Task 18, Task 19, Task 20, Task 21, Task 22, Task 23

**Files:** `claude/orchestrator.md` (`:271-285` `[Watch]` block and the relay/lead-restart/overseer mentions), `claude/worker.md`, `claude/plugin/skills/tmux-orchestrator/SKILL.md`, plus every test that pins the removed wording (find them with `git grep -n '\[Watch\]\|lead-restart\|tmux-ctl relay\|overseer' -- tools/tests board/tests engine/test`)

**Acceptance Criteria:**
- [ ] `git grep -c '\[Watch\]' -- claude/` → no matches; `git grep -n 'lead-restart\|overseer' -- claude/orchestrator.md claude/worker.md claude/plugin/skills/tmux-orchestrator/SKILL.md` → no matches; `tmux-ctl relay` appears only as the alias line (`tmux-ctl relay <doc> swaps your own pane through the engine (engine pane swap --doc)`).
- [ ] orchestrator.md has one section `Lines from the engine's watchdog` listing each `[Engine]` line of Global Constraints with what the lead does (rule 2: decide the teammate's next step; rule 4: read the report/log; swap teammate: run `agent-board:handoff teammate <name>`; refreshed: nothing).
- [ ] Every rule-pin test found by the grep is updated in this commit and passes (the task report lists them with their pass lines; the count of files found is printed so an empty grep cannot pass silently).

**Verify:** `zsh tools/tests/test_plugin.zsh && python3 -m unittest board.tests.test_improve_adapters board.tests.test_improve_apply -v` → `ALL PASS`, then `OK`

```json:metadata
{"files": ["claude/orchestrator.md", "claude/worker.md", "claude/plugin/skills/tmux-orchestrator/SKILL.md", "tools/tests/test_plugin.zsh"], "verifyCommand": "zsh tools/tests/test_plugin.zsh && python3 -m unittest board.tests.test_improve_adapters board.tests.test_improve_apply -v", "acceptanceCriteria": ["no [Watch], lead-restart or overseer instruction left; relay only as the alias line", "one section explaining every [Engine] watchdog line", "every pinning test updated and green, count printed"], "modelTier": "standard"}
```

---

### Task 29: Move the session helpers out of `relay.py`

**Goal:** `board/sessions.py` holds `session_root`, `session_start`, `root_for`, `main_checkout`, `FolderGone`, `respawn`, `launch_line`, `login_shell`, `orchestrator` and `newest_handoff` (moved unchanged from `board/relay.py`), and `server.py` and `discord_ops.py` import them from there.

**Depends on:** none

**Files:** Create `board/sessions.py`, `board/tests/test_sessions.py`; Modify `board/relay.py` (import the moved names from `sessions`), `board/server.py` (`relay.` → `sessions.` at `:431-434, :483, :813, :932-936, :1223-1247`), `board/discord_ops.py:226`

**Acceptance Criteria:**
- [ ] The moved functions are byte-identical bodies (`diff` of the function sources, shown in the report); `relay.py` still works (its tests pass) through the re-import.
- [ ] `git grep -n 'relay\.' -- board/server.py board/discord_ops.py` → no matches.
- [ ] `test_sessions.py` moves the `relay` tests that cover these functions (copy, not delete: `test_relay.py` goes in Task 31).

**Verify:** `python3 -m unittest board.tests.test_sessions board.tests.test_relay board.tests.test_discord_ops -v` → `OK`

**Steps:**

- [ ] **Step 1:** Copy the tests of the moved functions from `board/tests/test_relay.py` into `test_sessions.py`, importing `sessions`; run → `ModuleNotFoundError`.
- [ ] **Step 2:** Move the functions; in `relay.py` add `from sessions import (…)  # noqa: E402` for each; switch the callers.
- [ ] **Step 3:** Run the Verify command → `OK`; run `python3 -m unittest board.tests.test_server` (or the server test module names `git grep -l 'import server' board/tests` lists) → `OK`.
- [ ] **Step 4: Commit:** `git add board/sessions.py board/tests/test_sessions.py board/relay.py board/server.py board/discord_ops.py && git commit -m "refactor(board): session helpers move out of relay.py"`.

```json:metadata
{"files": ["board/sessions.py", "board/tests/test_sessions.py", "board/relay.py", "board/server.py", "board/discord_ops.py"], "verifyCommand": "python3 -m unittest board.tests.test_sessions board.tests.test_relay board.tests.test_discord_ops -v", "acceptanceCriteria": ["moved bodies identical, relay.py re-imports them", "no relay. reference in server.py or discord_ops.py", "tests of the moved functions copied to test_sessions.py"], "modelTier": "standard"}
```

---

### Task 30: Delete `lead-restart` for `engine pane restart`

**Goal:** `tmux-ctl lead-restart` and `relay.py`'s `restart_lead`/`lead_main` are gone; the Discord `/lead` path (`board/discord_ops.py`) restarts the lead with `tmux-ctl engine pane restart <lead pane>` (or `engine pane start --role lead` when no lead pane exists).

**Depends on:** Task 10, Task 29

**Files:** `bin/tmux-ctl` (delete `lead-restart)` `:773-801` and its help line), `board/relay.py` (delete `restart_lead`, `lead_main`, `LeadRestartError`, `lead_pane` and helpers only they use), `board/discord_ops.py`, `board/tests/test_discord_ops.py`, `board/tests/test_discord_controls.py`, `board/tests/test_discord_wiring.py`, delete `tools/tests/test_ctl_lead_restart.zsh`

**Acceptance Criteria:**
- [ ] `tmux-ctl lead-restart x` prints `unknown command 'lead-restart'` (exit 1).
- [ ] The Discord `/lead` restart test asserts the argv `tmux-ctl engine pane restart <pane>` (and `--resume` mapping to the recorded session) instead of `lead-restart`; the reply text the user sees is unchanged except for the outcome words from the engine.
- [ ] The tests of the removed functions are deleted from `board/tests/test_relay.py` (the rest of that file stays until Task 31).
- [ ] `git grep -n 'lead-restart' -- ':!docs'` → only `tools/discord_watch.py` (deleted in Task 34).

**Verify:** `python3 -m unittest board.tests.test_discord_ops board.tests.test_discord_controls board.tests.test_discord_wiring board.tests.test_relay -v` → `OK`

```json:metadata
{"files": ["bin/tmux-ctl", "board/relay.py", "board/discord_ops.py", "board/tests/test_discord_ops.py", "board/tests/test_discord_controls.py", "board/tests/test_discord_wiring.py", "tools/tests/test_ctl_lead_restart.zsh"], "verifyCommand": "python3 -m unittest board.tests.test_discord_ops board.tests.test_discord_controls board.tests.test_discord_wiring board.tests.test_relay -v", "acceptanceCriteria": ["lead-restart is an unknown command", "Discord /lead uses engine pane restart/start", "no lead-restart reference left outside discord_watch.py and docs"], "modelTier": "standard"}
```

---

### Task 31: Delete `relay.py`; `relay` is the swap alias

**Goal:** `board/relay.py`, its tests and fixtures are deleted, and `tmux-ctl relay <doc> [--old-session <id>]` is one line: `engine pane swap "$TMUX_PANE" --doc <doc>` on the caller's own pane (the handoff-mark clearing stays).

**Depends on:** Task 12, Task 30

**Files:** `bin/tmux-ctl` (`relay)` and `_relay_failed)`), delete `board/relay.py`, `board/tests/test_relay.py`, `tools/tests/test_ctl_relay.zsh`, `board/tests/fixtures/relay/` (check first that only `test_relay.py` reads it); create `tools/tests/test_relay_alias.zsh`

**Acceptance Criteria:**
- [ ] On a scratch server with a fake engine CLI recording its argv: `tmux-ctl relay /tmp/x.md --old-session abc` from pane `%1` calls `engine pane swap %1 --doc /tmp/x.md` and removes `handoff-pending/abc`; a missing doc exits 2 (`no handoff doc`), as today.
- [ ] `git grep -n 'relay\.py\|import relay\|_relay_failed' -- ':!docs'` → no matches (count printed).
- [ ] `python3 -m unittest discover -s board/tests -p 'test_s*.py'` and `-p 'test_d*.py'` → `OK` (no import of the deleted module).

**Verify:** `zsh tools/tests/test_relay_alias.zsh` → ends `ALL PASS`

```json:metadata
{"files": ["bin/tmux-ctl", "board/relay.py", "board/tests/test_relay.py", "tools/tests/test_ctl_relay.zsh", "board/tests/fixtures/relay/README.md", "board/tests/fixtures/relay/idle-lead-tasklist.txt", "board/tests/fixtures/relay/working-lead.txt", "tools/tests/test_relay_alias.zsh"], "verifyCommand": "zsh tools/tests/test_relay_alias.zsh", "acceptanceCriteria": ["relay calls engine pane swap <own pane> --doc and clears the handoff mark", "no relay.py reference left (count printed)", "board tests import cleanly"], "modelTier": "standard", "oneDeliverable": "one change: relay.py goes and the relay command becomes the alias that replaces it"}
```

---

### Task 32: Delete the night, run and stall watches

**Goal:** `board/watch.py`, its server wiring and its tests are deleted; the board status shows the age of the engine's last `watchdog_beat` instead of `watch/heartbeat`.

**Depends on:** Task 14, Task 15, Task 16, Task 17, Task 23, Task 24, Task 29

**Files:** delete `board/watch.py`, `board/tests/test_watch.py`, `test_watch_awake_real.py`, `test_watch_limit.py`, `test_watch_runs_fixes.py`, `test_watch_runs_wiring.py`, `test_watch_runs.py`, `test_watch_stall.py`, `test_watch_wiring.py`, `test_stall_wiring.py`, `test_overview_stall.py`, `test_overview_watch.py`, `tools/tests/test_night_watch_e2e.zsh`, `tools/tests/test_run_watch_e2e.zsh`; modify `board/server.py` (`:240-242` `WATCH`, `:757-760`, the heartbeat source), `board/overview.py` (drop functions only `watch.py` used; keep what the board uses), `board/discord_feed.py:678` (drop the watch kinds), `docs/superpowers/run-caps.json` (drop `stall`: rule 3 reads `watchdog`); create `board/tests/test_server_heartbeat.py`

**Acceptance Criteria:**
- [ ] `test_server_heartbeat.py`: with a feed file whose last `watchdog_beat` line is 40 s old, the status JSON field `watchdog_age_s` is 40 (±1); with none, `null` (mutation: read `events` instead of the feed → `null`).
- [ ] `git grep -n 'import watch\|watch\.Watch\|TC_WATCH\|load_stall' -- board bin tools` → no matches (count printed).
- [ ] `python3 -m unittest discover -s board/tests` → `OK` through `tmux-ctl run -t 2400 tests "…"` (the task report pastes the summary line).

**Verify:** `python3 -m unittest board.tests.test_server_heartbeat board.tests.test_overview -v` → `OK`

```json:metadata
{"files": ["board/watch.py", "board/server.py", "board/overview.py", "board/discord_feed.py", "docs/superpowers/run-caps.json", "board/tests/test_server_heartbeat.py", "board/tests/test_watch.py", "board/tests/test_watch_awake_real.py", "board/tests/test_watch_limit.py", "board/tests/test_watch_runs_fixes.py", "board/tests/test_watch_runs_wiring.py", "board/tests/test_watch_runs.py", "board/tests/test_watch_stall.py", "board/tests/test_watch_wiring.py", "board/tests/test_stall_wiring.py", "board/tests/test_overview_stall.py", "board/tests/test_overview_watch.py", "tools/tests/test_night_watch_e2e.zsh", "tools/tests/test_run_watch_e2e.zsh"], "verifyCommand": "python3 -m unittest board.tests.test_server_heartbeat board.tests.test_overview -v", "acceptanceCriteria": ["status shows watchdog_age_s from the feed's last beat", "no watch.py reference left (count printed)", "full board suite OK via tmux-ctl run"], "modelTier": "standard"}
```

---

### Task 33: Delete the board's lead-idle signal path

**Goal:** `board/notify.py` loses the lead-idle and teammate silent/gone events (rules 1 and 2 replace them), and `board/lead_state.py` is deleted (the engine writes `lead-state.json`, Task 26).

**Depends on:** Task 26, Task 32

**Files:** `board/notify.py` (`conditions`, `_watch_conditions`, the kinds list `:15`), delete `board/lead_state.py`, delete `board/tests/test_notify_watch.py`, modify `board/server.py` (`lead_state_tick` `:653-666`, `:781`, import), `board/overview.py` (no `lead_state` import), `board/tests/test_overview.py`, `board/tests/test_discord_wiring.py`

**Acceptance Criteria:**
- [ ] `notify.conditions` never yields `lead_idle`, `teammate_silent`, `teammate_gone`, `awake_dropped`, `weekly_pace`, `run_overdue`, `stall`, `standstill`; its other events are unchanged (existing notify tests for them pass).
- [ ] `git grep -n 'lead_state\b\|lead_state\.' -- board bin tools` → only `overview.lead_state` (the board's own card field, kept) (count printed).
- [ ] The bridge's `tools/discord-bridge` `npm test` passes (liveness reads the engine's file; run `npm ci` first in a fresh worktree).

**Verify:** `python3 -m unittest board.tests.test_overview board.tests.test_discord_wiring -v` → `OK`

```json:metadata
{"files": ["board/notify.py", "board/lead_state.py", "board/tests/test_notify_watch.py", "board/server.py", "board/overview.py", "board/tests/test_overview.py", "board/tests/test_discord_wiring.py"], "verifyCommand": "python3 -m unittest board.tests.test_overview board.tests.test_discord_wiring -v", "acceptanceCriteria": ["notify yields none of the watcher kinds, others unchanged", "lead_state.py gone, only overview.lead_state left (count printed)", "bridge npm test passes"], "oneDeliverable": "notify's idle events and lead_state.py are the board's one lead-idle signal path, replaced together by rules 1-2 and Task 26", "modelTier": "standard"}
```

---

### Task 34: Delete the discord-watch job

**Goal:** `tools/discord_watch.py`, its `tools/lib/discord.zsh` wiring, tests and fixtures are deleted (rule 9 replaces it); `tmux-ctl discord status` no longer reports a `watch:` line.

**Depends on:** Task 22, Task 30

**Files:** delete `tools/discord_watch.py`, `tools/tests/test_discord_watch.py`, `tools/tests/fixtures/discord-watch/` (after the move below); modify `tools/lib/discord.zsh` (`:16`, `:151`), `tools/tests/test_discord_always_on.zsh`, `tools/tests/fixtures/fake_claude_tui.zsh` and `fake_claude_tui_broken.zsh` (comments naming discord-watch), `board/tests/test_paneclass.py` (it reads `tools/tests/fixtures/discord-watch/idle-with-teammates.txt`: move that file to `board/tests/fixtures/paneclass/idle-with-teammates.txt` and point the test there; any other fixture it reads moves the same way)

**Acceptance Criteria:**
- [ ] `git grep -n 'discord_watch\|discord-watch' -- ':!docs'` → no matches (count printed).
- [ ] `discord.zsh` has an `uninstall-watch` step the lead can run post-merge: `launchctl bootout gui/$(id -u)/com.user.agent-board-discord-watch` and `rm` of its plist, printed by `tmux-ctl discord status` as `watch: legacy job loaded, run tmux-ctl discord uninstall-watch` while it is still loaded. Its test uses a `launchctl` stub; nothing touches the real LaunchAgents.
- [ ] `python3 -m unittest board.tests.test_paneclass -v` → `OK`; `zsh tools/tests/test_discord_always_on.zsh` passes (it is red alone on main for 2 known checks: compare against main before blaming this task, per the shared context).

**Verify:** `python3 -m unittest board.tests.test_paneclass -v` → `OK`

```json:metadata
{"files": ["tools/discord_watch.py", "tools/tests/test_discord_watch.py", "tools/tests/fixtures/discord-watch/README.md", "tools/tests/fixtures/discord-watch/after-turn.txt", "tools/tests/fixtures/discord-watch/idle-with-teammates.txt", "tools/tests/fixtures/discord-watch/idle.txt", "tools/tests/fixtures/discord-watch/real-ghost-suggestion.ansi", "tools/tests/fixtures/discord-watch/real-idle-1.txt", "tools/tests/fixtures/discord-watch/real-idle-2.txt", "tools/tests/fixtures/discord-watch/real-typed-text.ansi", "tools/tests/fixtures/discord-watch/reconnect-ok.txt", "tools/tests/fixtures/discord-watch/reconnect-unknown.txt", "tools/tests/fixtures/discord-watch/reconnecting.txt", "tools/tests/fixtures/discord-watch/turn-start-task-label-elapsed.txt", "tools/tests/fixtures/discord-watch/turn-start-task-label.txt", "tools/tests/fixtures/discord-watch/turn-wrapped-posttooluse.txt", "tools/tests/fixtures/discord-watch/turn-wrapped-stop-hooks.txt", "tools/tests/fixtures/discord-watch/typed-input.txt", "tools/tests/fixtures/discord-watch/typed-list.txt", "tools/tests/fixtures/discord-watch/working.txt", "tools/lib/discord.zsh", "tools/tests/test_discord_always_on.zsh", "tools/tests/fixtures/fake_claude_tui.zsh", "tools/tests/fixtures/fake_claude_tui_broken.zsh", "board/tests/test_paneclass.py", "board/tests/fixtures/paneclass/idle-with-teammates.txt"], "verifyCommand": "python3 -m unittest board.tests.test_paneclass -v", "acceptanceCriteria": ["no discord_watch reference left (count printed)", "uninstall-watch step and legacy status line, stubbed launchctl", "paneclass tests OK; always_on compared with main"], "modelTier": "standard"}
```

---

### Task 35: Delete the overseer

**Goal:** `bin/claude-overseer`, `bin/tmux-overseer`, `claude/overseer.md`, `claude/overseer-settings.json`, the overseer ensure in the dev layout, the board's overseer wiring, and `tmux-ctl overview` (the overseer digest) are deleted; the overview code the board uses stays.

**Depends on:** Task 32, Task 33

**Files:** delete `bin/claude-overseer`, `bin/tmux-overseer`, `claude/overseer.md`, `claude/overseer-settings.json`, `board/tests/test_overseer.py`; modify `bin/tmux-dev-layout` (`:84-85`), `bin/tmux-session-closed`, `bin/tmux-ctl` (`overview)` case and help line), `board/server.py` (`OVERSEER_SESSION`, `_overseer_sessions`, `overseer_info`, `_overseer_checked`, `"overseer": overseer_info()`), `board/overview.py` (`main`/`line`/`local_overview`/`board_overview` only if nothing else uses them; keep `build`/`record`), `board/restore.py` (`SKIP_NAMES` keeps `overseer` so an old snapshot is still skipped), `board/discord_ideas.py`, `claude/plugin/scripts/agent-name-guard.sh`

**Acceptance Criteria:**
- [ ] `git grep -n -i 'overseer' -- bin board claude tools ':!docs'` → only `board/restore.py` `SKIP_NAMES` and its comment (count printed).
- [ ] `tmux-ctl overview` → `unknown command 'overview'`.
- [ ] `python3 -m unittest discover -s board/tests` → `OK` via `tmux-ctl run -t 2400 tests "…"`; `zsh tools/tests/run-all.zsh; echo rc=$?` → `rc=0` with `grep -c FAIL` 0 (uncapped count in the report).

**Verify:** `python3 -m unittest board.tests.test_restore board.tests.test_overview -v` → `OK`

```json:metadata
{"files": ["bin/claude-overseer", "bin/tmux-overseer", "claude/overseer.md", "claude/overseer-settings.json", "board/tests/test_overseer.py", "bin/tmux-dev-layout", "bin/tmux-session-closed", "bin/tmux-ctl", "board/server.py", "board/overview.py", "board/restore.py", "board/discord_ideas.py", "claude/plugin/scripts/agent-name-guard.sh"], "verifyCommand": "python3 -m unittest board.tests.test_restore board.tests.test_overview -v", "acceptanceCriteria": ["no overseer reference left except restore SKIP_NAMES (count printed)", "tmux-ctl overview unknown", "board suite and run-all green"], "modelTier": "standard"}
```

---

### Task 36: Delete the desk lifecycle and `lead_tmux.js`

**Goal:** `engine/lib/desk/lifecycle.js` and `engine/lib/desk/lead_tmux.js` and the on-demand-lead wiring that only they serve are deleted (S0 turned on-demand leads off; the engine's pane verbs replace the window lifecycle).

**Depends on:** Task 27

**Files:** delete `engine/lib/desk/lifecycle.js`, `engine/lib/desk/lead_tmux.js`; modify `engine/lib/desk/index.js` (`:164`, `:189-194`), `engine/lib/desk/lead.js`, `engine/lib/engine/lead.js`, `engine/lib/engine/core.js` (comments/branches gated by `deskLeads()` that only fed the lifecycle), `engine/test/desk_cli.test.js`, `engine/test/desk_core.test.js`, `engine/test/clean_env.test.js`, `tools/discord-bridge/test/desk.test.js`

**Acceptance Criteria:**
- [ ] `git grep -n 'lifecycle\|lead_tmux\|deskLeads\|TC_DESK_LEADS' -- engine tools/discord-bridge` → no matches (count printed).
- [ ] The desk's command words and card answers still work: `desk_cli`, `desk_core`, `desk_match`, `desk_pass` tests pass; the bridge's `desk.test.js` passes.

**Verify:** `cd engine && node --test test/desk_cli.test.js test/desk_core.test.js test/desk_match.test.js test/desk_pass.test.js test/clean_env.test.js` → `# fail 0`

```json:metadata
{"files": ["engine/lib/desk/lifecycle.js", "engine/lib/desk/lead_tmux.js", "engine/lib/desk/index.js", "engine/lib/desk/lead.js", "engine/lib/engine/lead.js", "engine/lib/engine/core.js", "engine/test/desk_cli.test.js", "engine/test/desk_core.test.js", "engine/test/clean_env.test.js", "tools/discord-bridge/test/desk.test.js"], "verifyCommand": "cd engine && node --test test/desk_cli.test.js test/desk_core.test.js test/desk_match.test.js test/desk_pass.test.js test/clean_env.test.js", "acceptanceCriteria": ["no lifecycle/lead_tmux/deskLeads reference left (count printed)", "desk tests and bridge desk.test.js pass"], "modelTier": "standard"}
```

---

### Task 37: Linux-only branches in the files S1 touched

**Goal:** The Linux-only branches (Decision 11) in every file this plan changed are removed, and a note lists each one.

**Depends on:** Task 30, Task 31, Task 32, Task 33, Task 34, Task 35, Task 36

**Files:** the files in this plan's manifest `writes` that still exist; create `docs/superpowers/notes/2026-12-04-s1-linux-branches.md`

**Acceptance Criteria:**
- [ ] The note has one table row per branch removed: `file:line (before) | condition | what it did`; and a line `checked: <N> files` where N is the count of manifest files scanned (so an empty table cannot pass unseen).
- [ ] Search terms used are listed in the note (`uname`, `Linux`, `linux`, `/proc/`, `xdg`, `systemd`, `sys.platform`, `process.platform`, `(deleted)`), with the hit count per term before and after.
- [ ] The suites of each changed file pass (the report names them).

**Verify:** `grep -c '^| ' docs/superpowers/notes/2026-12-04-s1-linux-branches.md` → equals the number of branches listed + 1 (header)

```json:metadata
{"files": ["docs/superpowers/notes/2026-12-04-s1-linux-branches.md"], "verifyCommand": "grep -c '^| ' docs/superpowers/notes/2026-12-04-s1-linux-branches.md", "acceptanceCriteria": ["one row per removed branch, checked: N files line", "search terms with before/after counts", "suites of changed files pass"], "modelTier": "standard"}
```

---

### Task 38: Audit: nothing outside the engine acts on a pane

**Goal:** A note proves the spec's one-owner anti-goal: every code path outside `engine/` that types into, Escapes, kills, closes, restarts or respawns a Claude pane is listed with its verdict, and none remains that acts on its own.

**Depends on:** Task 37

**Files:** create `docs/superpowers/notes/2026-12-04-s1-owner-audit.md`

**Acceptance Criteria:**
- [ ] Sections: `## Search`, `## Hits`, `## Verdict`. `## Search` lists each pattern (`send-keys`, `respawn-pane`, `kill-pane`, `kill-window`, `os.kill`, `process.kill`, `kill -`, `Escape`, `tmux-ctl tell`, `tmux-ctl keys`) with its hit count over `bin/ board/ tools/ claude/` (not `docs/`, not tests).
- [ ] `## Hits` has one row per hit: `file:line | what it acts on | verdict`, verdict one of `engine-called` (only runs when the engine or a user command calls it), `user command` (a human-typed CLI), `not a Claude pane`, `FAIL`.
- [ ] `## Verdict` says `FAIL rows: 0`; any `FAIL` row is fixed (or sent to the lead) before the task closes.

**Verify:** `grep -c '^## ' docs/superpowers/notes/2026-12-04-s1-owner-audit.md` → `3`

```json:metadata
{"files": ["docs/superpowers/notes/2026-12-04-s1-owner-audit.md"], "verifyCommand": "grep -c '^## ' docs/superpowers/notes/2026-12-04-s1-owner-audit.md", "acceptanceCriteria": ["Search section with per-pattern hit counts", "one Hits row per hit with a verdict", "Verdict FAIL rows: 0"], "modelTier": "standard"}
```

---

### Task 39: Real run: a hung process in a bg lane

**Goal:** On a scratch tmux server with a real engine: a hung run in a bg lane is killed after its cap, the caller's `tmux-ctl run` returns, the lane's owner is told in its own pane, and a hung command typed with no record is left alone.

**Depends on:** Task 17, Task 24, Task 27

**Files:** create `tools/tests/fixtures/s1/aged_state.zsh` (seeds a state dir: 3 agent-status records and transcripts for a lead and two teammates, mtimes from yesterday 23:50 to today 00:10, used by Tasks 39–43), `tools/tests/test_s1_bg_hung_run.zsh`

**Acceptance Criteria:**
- [ ] A test-only `run-caps.json` (`TC_RUN_CAPS` or the engine's caps path seam) gives the command `sleep 100000` a cap of 5 s and `r4_flat_s` 2; the engine runs `start --here` in the scratch session with `TC_ENGINE_DIR`/`TC_STATE` in a scratch dir.
- [ ] `tmux-ctl run tests·mate 'sleep 100000'` started from the `✦ mate` pane returns 143 within cap + 2 snapshots + 20 s; the `✦ mate` pane received the exact rule 4 agent line; `kills.jsonl` has one line with `bg_window: "tests·mate"`.
- [ ] `sleep 100001` typed directly into the bg `shell` window with no record is still alive at the end (checked by PID), and no kill line names it.
- [ ] The aged state is loaded first: the snapshot lists 3 agents from it with the right roles while the run is watched.
- [ ] Every process the test started is killed by PID in a `trap`, and `ps` shows none left; no fixed sleep (poll with deadlines).

**Verify:** `zsh tools/tests/test_s1_bg_hung_run.zsh` → ends `ALL PASS`

```json:metadata
{"files": ["tools/tests/fixtures/s1/aged_state.zsh", "tools/tests/test_s1_bg_hung_run.zsh"], "verifyCommand": "zsh tools/tests/test_s1_bg_hung_run.zsh", "acceptanceCriteria": ["hung lane run killed after cap; caller's run returns 143", "lane owner told with the exact line; kills.jsonl bg_window", "no-record command left alive", "aged 3-agent state loaded", "trap cleanup by PID, no fixed sleeps"], "modelTier": "standard"}
```

---

### Task 40: Replay: a handoff whose relay never ran

**Goal:** §7 replay 1 on a scratch server: a lead gets the swap line and never writes a doc; rule 1 (or rule 8 in queue mode) catches it within its timer.

**Depends on:** Task 12, Task 14, Task 21, Task 39

**Files:** create `tools/tests/test_s1_replay_swap_no_doc.zsh`

**Acceptance Criteria:**
- [ ] With timers scaled down by a test caps file (`r1_idle_s` 3, `swap_soft_tokens` 10): a fake lead whose tap reports 20 tokens and which ignores the swap line gets the swap line, no `pane_close` (no doc), then the rule 1 nudge naming its work, then one ask; with a queued spec and `r8_progress_s` 5, the rule 8 ask fires instead/as well.
- [ ] The aged state (`aged_state.zsh`) is loaded; teammates in it at `spinner` keep the lead from idling until they are moved to `prompt` (the no-fire edge is checked first).
- [ ] Cleanup by PID in a trap; no fixed sleeps.

**Verify:** `zsh tools/tests/test_s1_replay_swap_no_doc.zsh` → ends `ALL PASS`

```json:metadata
{"files": ["tools/tests/test_s1_replay_swap_no_doc.zsh"], "verifyCommand": "zsh tools/tests/test_s1_replay_swap_no_doc.zsh", "acceptanceCriteria": ["swap line sent, no close without doc", "rule 1 nudge then ask; rule 8 ask in queue mode", "aged state; busy teammates hold rule 1", "trap cleanup, no fixed sleeps"], "modelTier": "standard"}
```

---

### Task 41: Replay: an engine command in a chain

**Goal:** §7 replay 2: a lead runs `tmux-ctl engine done … && <more>`, the engine's next `[Engine] your turn` lands while the lead is busy, the lead idles with the turn unclaimed, and rule 1 nudges it within its timer with the unclaimed turn named.

**Depends on:** Task 14, Task 24, Task 39

**Files:** create `tools/tests/test_s1_replay_chained.zsh`

**Acceptance Criteria:**
- [ ] The fake lead (spinner while its chain runs) receives the `your turn` line while busy and returns to its prompt without claiming it; within `r1_idle_s` + 2 ticks its pane shows exactly `[Engine] idle <n> min with work pending: unclaimed your turn for <spec>`; the feed has a `watchdog` row with `rule: 1`.
- [ ] Mutation check run once by the implementer: with rule 1's turn lookup removed the nudge text says `0 open tasks` or nothing fires, and the test fails.
- [ ] Aged state loaded; cleanup by PID; no fixed sleeps.

**Verify:** `zsh tools/tests/test_s1_replay_chained.zsh` → ends `ALL PASS`

```json:metadata
{"files": ["tools/tests/test_s1_replay_chained.zsh"], "verifyCommand": "zsh tools/tests/test_s1_replay_chained.zsh", "acceptanceCriteria": ["unclaimed turn named in the rule 1 nudge within timer", "watchdog feed row rule 1", "mutation run fails the test", "aged state, PID cleanup, no fixed sleeps"], "modelTier": "standard"}
```

---

### Task 42: Replay: wrap-up work, close not effective

**Goal:** §7 replay 3: a lead keeps working after its wrap-up and its close does not take effect (the fake ignores `/exit`); rule 5 retries the close and kills by PID, and the outcome is recorded.

**Depends on:** Task 18, Task 39

**Files:** create `tools/tests/test_s1_replay_wrapup_close.zsh`

**Acceptance Criteria:**
- [ ] `engine pane close <pane>` on a fake that ignores `/exit` gives `pane_close` outcome `killed`, verified, and the pane's PID is gone; a second fake that also ignores TERM is KILLed (same command check).
- [ ] A finished job whose window is still held 30 s (scaled: 2 s) after `finished_at` is closed by rule 5; the feed has a `watchdog` row `rule: 5`.
- [ ] Aged state loaded; cleanup by PID; no fixed sleeps.

**Verify:** `zsh tools/tests/test_s1_replay_wrapup_close.zsh` → ends `ALL PASS`

```json:metadata
{"files": ["tools/tests/test_s1_replay_wrapup_close.zsh"], "verifyCommand": "zsh tools/tests/test_s1_replay_wrapup_close.zsh", "acceptanceCriteria": ["ignored /exit ends killed and verified; TERM-ignoring fake KILLed", "rule 5 closes a finished job's held window, feed row", "aged state, PID cleanup, no fixed sleeps"], "modelTier": "standard"}
```

---

### Task 43: Replay: a lead with no transcript

**Goal:** §7 replay 4: a lead whose transcript never appears is restarted once by rule 6, and asked about after the restart also has none.

**Depends on:** Task 19, Task 39

**Files:** create `tools/tests/test_s1_replay_no_transcript.zsh`

**Acceptance Criteria:**
- [ ] A fake lead started through `engine pane start --role lead` that writes no transcript: after `r6_transcript_s` (scaled: 2 s) one `pane_restart`; after the restart still none → one `watch_ask` with options `restart|close|leave`; `engine signal pane:<id> leave` clears it and nothing more fires.
- [ ] A second fake that writes its transcript after 1 s is never restarted (no-fire edge).
- [ ] Aged state loaded; cleanup by PID; no fixed sleeps.

**Verify:** `zsh tools/tests/test_s1_replay_no_transcript.zsh` → ends `ALL PASS`

```json:metadata
{"files": ["tools/tests/test_s1_replay_no_transcript.zsh"], "verifyCommand": "zsh tools/tests/test_s1_replay_no_transcript.zsh", "acceptanceCriteria": ["one restart then one ask restart|close|leave; leave clears", "a transcript-writing fake is never restarted", "aged state, PID cleanup, no fixed sleeps"], "modelTier": "standard"}
```

---

### Task 44: An approval hold keeps the turn for 10 min

**Goal:** A hold park keeps the spec's turn for 600 s with the held worker live in its window: an answer in that time is typed to the same worker, and with no answer the spec hands over exactly as before.

**Depends on:** Task 38, Task 39, Task 40, Task 41, Task 42, Task 43, and engine-keeps-going merged to `main` (`docs/superpowers/specs/2026-12-07-engine-keeps-going-design.md`, hard)

**Files:**
- Modify: `engine/lib/engine/core.js` (grace constant, turn, hold path, timer, restart)
- Modify: `engine/lib/engine/hold.js` (the deny reason)
- Create: `engine/test/engine_hold_turn.test.js`
- Modify: `engine/test/engine_holds_core.test.js`, `engine/test/engine_hold.test.js`, `engine/test/improve_holds.test.js`, `engine/test/engine_file_pass.test.js`

**Constraints:**
- Spec section "Added 2026-12-10 (user): an approval hold keeps the turn".
- This task builds on engine-keeps-going's `core.js` (held answers stored with their wait id, `answerableWait`, idle instead of exit). If the branch does not have it and `main` does not either, stop and report **BLOCKED: engine-keeps-going is not merged to main** (Step 1).
- Only hold parks (`park(…, "core:hold:<id>", …)`) get the grace. Questions, failures, `needs_you`, budget, gate and every other park hand over at once, as today.
- `park()` still runs at hold time, unchanged: the wait row, the desk card and the `[Engine] awaiting you:` line go out before the grace starts.
- The grace is `const HOLD_KEEP_TURN_S = 600;` in `core.js` on the line after `NEEDS_YOU_PARK_S`, and is exported. No `engine.json` key.
- The PreToolUse hook still denies the held call at once (its hooks.json timeout is 10 s; it does not block). "The worker stays at the held call" means: it ends its turn and waits at its prompt, and the engine types the answer into that window.
- Event names: `hold_kept_turn` (detail `{hold, until}`), `hold_resumed_in_place` (detail `{hold, hold_answer}`), `hold_grace_expired` (detail `{hold}`). Timer row: kind `hold_keep`, id `keep:<hold id>`, `due_at` = hold time + `HOLD_KEEP_TURN_S`.
- The only real-state access is the read-only `sqlite3 -readonly` query in Step 7. Never start, stop or signal the live engine.

**Acceptance Criteria:**
- [ ] Inside the grace: no other spec is started or dispatched, the held job stays `running`, its window is not closed, and a `ready` status or a report it writes anyway does not end it. `awaiting_you` is emitted at hold time.
- [ ] Approve inside the grace: the same window is told `approval <id> granted: retry the held call exactly as before`, the hook then allows the call, and there is no backend `start` or `resume`, no `close` and no `held_job_ended`. A report file written during the grace is removed.
- [ ] Deny inside the grace: the same window is told `denied: <note>. Continue without it, or report blocked.`; no new job. Fail inside the grace: the spec ends `failed — <note>`, its window is closed and the next spec starts.
- [ ] No answer by 600 s: one `hold_grace_expired`, then `held_job_ended` with `how: "grace_expired"`, the window closes and the next queued spec starts. A later approve is stored (`answer_held`) and resumes a new job at the spec's turn, as before this task.
- [ ] The held window going away inside the grace (live, or not adoptable after a restart) hands over at once.
- [ ] A park that is not a hold hands over at once, with no `hold_kept_turn`.
- [ ] Delivery: an answer and the expiry in the same tick apply exactly one outcome in either order; a restart (before or after the answer is signalled) keeps the same timer row and types the answer exactly once; another spec's stored answer does not get ahead of the kept spec's.
- [ ] Real state: the read-only query in Step 7 prints the pre-change hand-over of 2026-12-10 (s1 `held` 14:44:49 → discord-noise `signal` 14:44:54 and `dispatched` 14:44:56, s1's own answer only `answer_held` at 14:45:06), and the task report quotes it beside the passing scratch-engine test.

**Verify:** `cd engine && node --test test/engine_hold_turn.test.js test/engine_holds_core.test.js test/engine_hold.test.js test/improve_holds.test.js test/engine_file_pass.test.js test/desk_hold.test.js test/engine_queue_parking.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Get engine-keeps-going onto the branch**

```bash
if git grep -q answerableWait HEAD -- engine/lib/engine/inbox.js; then echo present
elif git grep -q answerableWait main -- engine/lib/engine/inbox.js; then echo merge; git merge --no-edit main
else echo "BLOCKED: engine-keeps-going is not merged to main"; fi
```

`present`: go on (`git merge-base --is-ancestor engine-keeps-going HEAD` also exits 0 unless main took it as a squash). `merge`: resolve any conflict keeping both sides' behaviour (S1 changed `core.js`, `db.js`, `queue.js`, `cli.js`, `lead.js`; the `fix-merge-conflicts` skill applies), then run `tmux-ctl run -t 1200 tests "(cd $PWD/engine && node --test test/*.test.js 2>&1 | tail -12); echo rc=\$?"` → `# fail 0`, and commit the merge. `BLOCKED`: report status blocked with that line and stop; write no code.

- [ ] **Step 2: Write the failing tests in `engine/test/engine_hold_turn.test.js`**

Copy the harness of `engine_holds_core.test.js` (`mk`, `wrap`, `hook`, `held`, `stopWorker`, `APPROVE_TEXT`, the leak check). Differences that change behaviour: `mk` writes a second plan, and `h.add()` queues spec A (`demo`, id `SPEC`) then spec B (`other`, id `SPEC_B`), both with one task; the script gives both `implement1: BUSY`; `wrap` gets `adopt: async () => o.adopt !== false` (the original has no `adopt`, so a restarted engine reads every window as gone); `HELD_B = "other:implement1:1"`; `mk(t, { budgetA: 0 })` makes `h.add()` pass `budget_attempts: 0` for A; `h.add({ first: "B" })` queues B before A (by `position`); `mk(t, { spentB: true })` makes `h.add()` pass `budget_attempts: 1, spent_attempts: 1` for B (an approve then extends the budget to 2); the file also requires `../lib/engine/steps`; `h.specB()` reads B's row; `h.due()` is `h.q("SELECT due_at FROM timers WHERE kind='hold_keep' AND fired_at IS NULL")[0].due_at`; `PAST = async (h) => { h.clock.t = h.due(); await h.step(3); }`. Every test ends with `h.check()`.

```js
test("a hold keeps the turn: no other spec starts and the held window stays open", async (t) => {
  const { h } = await held(t);
  assert.equal(h.of("awaiting_you").length, 1); // the card and the lead line go out at hold time
  assert.equal(h.due(), h.of("held")[0].ts + core.HOLD_KEEP_TURN_S);
  assert.equal(h.of("hold_kept_turn")[0].detail.until, h.due());
  h.clock.t = h.due() - 10;
  await h.step();
  assert.equal(h.specB().state, "queued");
  assert.equal(h.calls("start").length, 1);
  assert.equal(h.calls("close").length, 0);
  assert.equal(h.job(HELD).state, "running");
});
// mutation: holder() without the kept spec → B is `running`

test("inside the grace a ready worker, or a blocked report it wrote anyway, ends nothing", async (t) => {
  const { h, id } = await held(t);
  await stopWorker(h, HELD, id);
  await h.step(2);
  assert.equal(h.job(HELD).state, "running");
  assert.equal(h.of("held_job_ended").length, 0);
  assert.equal(h.of("report_nudge").length, 0);
  assert.deepEqual(h.tells, []);
});
// mutations: no `keeping` guard in onWorker → escalated; none in endHeldWithReport → escalated

test("approve inside the grace: the same worker is told and goes on", async (t) => {
  const { h, id } = await held(t);
  await stopWorker(h, HELD, id);
  h.signal("approve");
  await h.step(2);
  assert.deepEqual(h.tells, [{ window: h.job(HELD).window, text: APPROVE_TEXT(id) }]);
  assert.equal(h.calls("start").length, 1);
  assert.equal(h.calls("resume").length, 0);
  assert.equal(h.calls("close").length, 0);
  assert.equal(h.of("held_job_ended").length, 0);
  assert.equal(h.of("hold_resumed_in_place").length, 1);
  assert.equal(h.spec().state, "running");
  assert.equal(h.job(HELD).state, "running");
  assert.equal(h.detail(HELD).held, undefined);
  assert.equal(fs.existsSync(h.job(HELD).report), false);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM timers WHERE kind='hold_keep' AND fired_at IS NULL")[0].n, 0);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM timers WHERE kind='deadline' AND fired_at IS NULL")[0].n, 1);
  assert.equal(hook(h, HELD, PUSH).decision, "allow");
  assert.equal(h.specB().state, "queued");
});
// mutation: keep the stale report → the next `ready` finishes the job as blocked and `existsSync` is true

test("deny inside the grace: the note is typed to the same worker", async (t) => {
  const { h } = await held(t);
  h.signal("deny", "not on main");
  await h.step(2);
  assert.deepEqual(h.tells.map((x) => x.text), ["denied: not on main. Continue without it, or report blocked."]);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM jobs WHERE spec=?", SPEC)[0].n, 1);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM holds")[0].n, 0);
});

test("fail inside the grace fails the spec, closes its window and the next spec starts", async (t) => {
  const { h } = await held(t);
  const pane = h.job(HELD).pane;
  h.signal("fail", "stop here");
  await h.until(() => h.specB().state === "running");
  assert.equal(h.spec().outcome, "failed — stop here");
  assert.ok(h.calls("close").some((c) => c.handle.pane === pane));
});

test("no answer by the grace: the held job ends, its window closes, the next spec starts; a later approve resumes as before", async (t) => {
  const { h, id } = await held(t);
  const pane = h.job(HELD).pane;
  await PAST(h);
  assert.equal(h.of("hold_grace_expired").length, 1);
  assert.equal(h.of("held_job_ended")[0].detail.how, "grace_expired");
  assert.equal(h.job(HELD).state, "escalated");
  assert.ok(h.calls("close").some((c) => c.handle.pane === pane));
  assert.equal(h.specB().state, "running");
  h.signal("approve");
  await h.step();
  assert.equal(h.of("answer_held").length, 1);
  assert.deepEqual(h.tells, []);
  assert.equal(h.detail(HELD).held, id);
});
// mutation: no `hold_keep` branch in onTimer → B stays `queued`

test("the held window going away inside the grace hands over at once", async (t) => {
  const { h } = await held(t);
  const j = h.job(HELD);
  h.backend.push({ handle: { job: j.id, window: j.window, pane: j.pane }, type: "gone" });
  await h.step(3);
  assert.equal(h.job(HELD).state, "escalated");
  assert.equal(h.specB().state, "running");
});

test("a park that is not a hold hands over at once", async (t) => {
  const h = mk(t, { budgetA: 0 }); // h.add() passes budget_attempts: 0 for A: its first dispatch parks it on the budget
  h.add();
  await h.until(() => h.specB().state === "running", 5);
  assert.equal(h.spec().state, "awaiting_you");
  assert.equal(h.of("hold_kept_turn").length, 0);
});

test("the answer drained before the expiry wins; the expiry row is dropped", async (t) => {
  const { h } = await held(t);
  h.signal("approve"); // its inbox row is older than the timer row the next tick writes
  h.clock.t = h.due();
  await h.step(2);
  assert.equal(h.of("hold_resumed_in_place").length, 1);
  assert.equal(h.of("hold_grace_expired").length, 0);
  assert.equal(h.tells.length, 1);
});

test("the expiry drained before the answer wins; the answer resumes one new job", async (t) => {
  const { h } = await held(t);
  h.clock.t = h.due();
  inbox.moveDueTimers(h.db, h.clock.t);
  h.signal("approve");
  await h.until(() => h.running(RESUMED));
  assert.equal(h.of("hold_grace_expired").length, 1);
  assert.equal(h.of("hold_resumed_in_place").length, 0);
  assert.equal(h.q("SELECT COUNT(*) AS n FROM jobs WHERE spec=?", SPEC)[0].n, 2);
  assert.equal(h.detail(RESUMED).keep, undefined);
});
// mutation: `keep`/`held_at` not cleared in the hold_resume job's detail → the new job reads as keeping and keep is defined

test("another spec's stored answer does not get ahead of the kept spec's", async (t) => {
  // B first (h.add() takes {first: "B"}): B is held, its grace passes, A starts, B is approved (stored: A has the turn)
  const h = mk(t);
  h.add({ first: "B" });
  await h.until(() => h.running(HELD_B));
  assert.equal(hook(h, HELD_B, PUSH).decision, "deny");
  await h.step();
  await PAST(h);
  await h.until(() => h.running(HELD));
  assert.equal(inbox.signal(h.db, SPEC_B, "approve", undefined, h.clock.t).rc, 0);
  await h.step();
  assert.equal(hook(h, HELD, PUSH).decision, "deny");
  await h.step();
  h.signal("approve");
  await h.step(2);
  assert.equal(h.of("hold_resumed_in_place")[0].spec, SPEC);
  assert.equal(h.specB().state, "awaiting_you");
});
// mutation: turnFreeFor without the kept-spec clause → A's approve is `answer_held`

test("an integrate-only spec's pending job waits out the grace", async (t) => {
  const h = mk(t, { spentB: true }); // B parks on its budget before it starts a job
  h.add({ first: "B" });
  await h.until(() => h.running(HELD));
  assert.equal(h.specB().state, "awaiting_you");
  assert.equal(hook(h, HELD, PUSH).decision, "deny");
  await h.step();
  // an open PR makes B integrate-only: its answer applies at once, and creates a pending job
  steps.begin(h.db, { key: `pr_watch:${SPEC_B}`, spec: SPEC_B, kind: "pr_watch", facts: {} }, { now: () => h.clock.t });
  assert.equal(inbox.signal(h.db, SPEC_B, "approve", undefined, h.clock.t).rc, 0);
  await h.step(3);
  assert.equal(h.q("SELECT state FROM jobs WHERE spec=?", SPEC_B)[0].state, "pending");
  assert.equal(h.calls("start").length, 1);
});
// mutation: dispatch() without the kept-spec return → B's job is `running`

for (const when of ["before", "after"]) {
  test(`engine restart ${when} the answer: the same timer, and the answer typed exactly once`, async (t) => {
    const { h } = await held(t);
    const due = h.due();
    if (when === "after") h.signal("approve");
    h.eng.stop();
    h.engine();
    await h.eng.resume();
    assert.equal(h.due(), due); // read before any tick
    if (when === "before") {
      await h.step(2);
      assert.equal(h.specB().state, "queued");
      assert.equal(h.job(HELD).state, "running");
      h.signal("approve");
    }
    await h.step(3);
    assert.equal(h.tells.length, 1);
    assert.equal(h.of("hold_resumed_in_place").length, 1);
  });
}
// mutation: resume() arms a deadline for the adopted held job (deadlineRows cancels its timers) → h.due() throws

test("a restart that cannot adopt the held window hands over at once", async (t) => {
  const o = {};
  const { h } = await held(t, o);
  h.eng.stop();
  o.adopt = false;
  h.engine();
  await h.eng.resume();
  await h.step(3);
  assert.equal(h.job(HELD).state, "escalated");
  assert.equal(h.specB().state, "running");
});
```

- [ ] **Step 3: Run them and see them fail**

Run: `cd engine && node --test test/engine_hold_turn.test.js`
Expected: FAIL; most tests fail with `Cannot read properties of undefined (reading 'due_at')` (there is no `hold_keep` timer). The window-gone, non-hold-park and cannot-adopt tests already pass: they pin behaviour that must not change. Each test ends with `h.check()`.

Each `// mutation:` line was run by the planner against a scratch implementation and made its test fail; after Step 4, run them again and report the failures.

- [ ] **Step 4: Implement in `core.js`**

A held job is *keeping* while its detail has `keep` (the timer's id) and `held_at`:

```js
const keeping = (job) => !!job && job.state === "running" && !!detailOf(job).keep;
// the spec whose turn a hold keeps, or null
const keptSpec = () => {
  const j = all("SELECT j.* FROM jobs j JOIN specs s ON s.id=j.spec WHERE j.state='running' AND s.state!='done'").find(keeping);
  return j ? get("specs", j.spec) : null;
};
```

1. **Turn.** `holder(but)` returns the active spec as today, else `keptSpec()` when its id is not `but`. `turnFreeFor(specId)` is true when `keptSpec()?.id === specId`, else today's expression. `dispatch()` returns when `keptSpec()` is set (an integrate-only spec's pending job waits too).
2. **`onHold`.** After `park(…)` returns true: write the job with `{ ...d, held: id, keep: "keep:<id>", held_at: t, deadline: undefined }` (a deadline row already in the inbox is then "superseded"), rows `[...cancelTimers(job.id), ["timers", { id: "keep:<id>", spec, job, kind: "hold_keep", due_at: t + HOLD_KEEP_TURN_S, payload: null, fired_at: null }]]`, event `hold_kept_turn` `{hold, until, text: "keeping the turn 10 min for the answer"}`. All inside the drain's transaction, with the `held` event and the park.
3. **`onWorker`.** After the `gone`, limit and `trust_dialog` branches (each still ends the job through `endHeld`), return early when `keeping(job)`. `endHeldWithReport()` skips keeping jobs.
4. **`onTimer`, kind `hold_keep`.** Drop with `"hold already answered or ended"` unless `keeping(job)` and `row.source_id.split("@")[0] === detailOf(job).keep`. Else emit `hold_grace_expired`, then `endHeld(job, "grace_expired")`.
5. **`apply`, `hold_resume`.** When `old` is keeping and `detailOf(old).held === c.hold`, go on in place instead of creating a job: remove `old.report` (`fs.rmSync(…, { force: true })`); new detail `{ ...d, held: undefined, keep: undefined, held_at: undefined, resumed_at: t, nudged_at: undefined, told_at: undefined }`; add `t - d.held_at` to `needs_you_total` (held time is not job time); `deadlineRows(job, nd, t + HEARTBEAT_S)` (this cancels the `hold_keep` timer); emit `hold_resumed_in_place` with `...base` (the pump counts it as the command's event); then `tell(handleOf(old), text)` with the same `text` the new-job path builds. The new-job path also sets `keep: undefined, held_at: undefined` in the detail it copies.
6. **`resume()`.** For a keeping job: adopted → emit `adopted` with no rows (no deadline, so the `hold_keep` timer survives); not adopted → `endHeld(job, "gone")` and no `gone` inbox row.
7. Export `HOLD_KEEP_TURN_S`.

- [ ] **Step 5: Change the deny reason in `hold.js`**

Exact text:

```js
reason: `held for approval ${hold_id}: end your turn now and wait at your prompt, writing no report; the answer is typed to you here`
```

Update every pin of the old text: `engine_hold.test.js` (an `assert.equal` and a regex), `improve_holds.test.js` (a regex) and `engine_holds_core.test.js` (an `assert.equal`). The `engine hold check failed … report status blocked` message of `bin/hold.js` is unchanged.

- [ ] **Step 6: Update the tests that pin the immediate hand-over**

Run the Verify command. Against engine-keeps-going at `677f0614` the planner's scratch implementation broke exactly these: `engine_hold` and `improve_holds` (the old reason text only, fixed in Step 5), `engine_holds_core` and `engine_file_pass` (they expect the held job to end at once). `desk_hold` and `engine_queue_parking` passed unchanged.

In `engine_holds_core` and `engine_file_pass`, a test that expects a held job to end on its report / `ready` / heartbeat, or that answers a hold and expects a backend `resume` or a second job, now moves the clock past the grace first (`h.clock.t += core.HOLD_KEEP_TURN_S; await h.step(2);`), and expects `how: "grace_expired"` where it expected `"report"`, `"ready"` or `"heartbeat_timeout"`. The one test `approve while the held worker is still in its window` becomes the in-place case: assert one tell and no second job. Change no other assertion.

Run: the Verify command → `# fail 0`. Then the whole engine suite: `tmux-ctl run -t 1200 tests "(cd $PWD/engine && node --test test/*.test.js 2>&1 | tail -12); echo rc=\$?"` → `# fail 0`.

- [ ] **Step 7: Read the before-state from the live db (read-only)**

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

Quote it in the report as the before-state: the turn was gone 5 s after the hold, and the answer 17 s after it came too late.

- [ ] **Step 8: Commit**

```bash
git add engine/lib/engine/core.js engine/lib/engine/hold.js engine/test/engine_hold_turn.test.js engine/test/engine_holds_core.test.js engine/test/engine_hold.test.js engine/test/improve_holds.test.js engine/test/engine_file_pass.test.js
git commit -m "feat(engine): an approval hold keeps the turn for 10 min"
```

End the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/engine/core.js", "engine/lib/engine/hold.js", "engine/test/engine_hold_turn.test.js", "engine/test/engine_holds_core.test.js", "engine/test/engine_hold.test.js", "engine/test/improve_holds.test.js", "engine/test/engine_file_pass.test.js"], "verifyCommand": "cd engine && node --test test/engine_hold_turn.test.js test/engine_holds_core.test.js test/engine_hold.test.js test/improve_holds.test.js test/engine_file_pass.test.js test/desk_hold.test.js test/engine_queue_parking.test.js", "acceptanceCriteria": ["inside the grace no other spec is dispatched and the held window stays open", "approve inside the grace continues the same worker: no start, no resume, no held_job_ended", "deny and fail inside the grace act as before", "no answer by 600 s parks and hands over; a later answer resumes a new job", "window gone or not adoptable hands over at once; other parks never keep the turn", "answer/expiry order and engine restart apply exactly one outcome", "read-only live-db before-state quoted in the report"], "modelTier": "standard"}
```

---

### Task 45: The engine honours leadOnly tasks

**Goal:** A task with `"leadOnly": true` in its json:metadata gets no job: the engine records the skip, and after the spec's integration it hands those tasks to the lead, in one lead line and in the queue report.

**Depends on:** Task 44 (its Step 1 merges `main`, with engine-keeps-going, into the branch; this task edits the merged `core.js` and `lead.js`)

**Files:**
- Modify: `engine/lib/engine/compile.js` (carry `leadOnly`)
- Modify: `engine/lib/engine/strategy/spec_driven.js` (no job; the skip event)
- Modify: `engine/lib/engine/core.js` (the `lead_tasks` event; the final reviewer's brief)
- Modify: `engine/lib/engine/lead.js` (the lead line)
- Modify: `engine/lib/engine/queue_report.js` (the list)
- Modify: `engine/lib/engine/integrate.js` (no lead-only verify command in the project tests)
- Create: `engine/test/engine_lead_only.test.js`

**Constraints:**
- Spec section "Added 2026-12-10 (user): the engine honours leadOnly tasks".
- Runs after Task 44 and needs its merge of `main`: `git grep -q answerableWait HEAD -- engine/lib/engine/inbox.js` must exit 0. If it does not, report **BLOCKED: engine-keeps-going is not on the branch** and write no code.
- Lead-only means `leadOnly === true`. A missing key, `false` or any other value is an ordinary task. `blockedBy` stays ignored, as today.
- Two new event kinds, and no existing kind changes: `lead_task_skipped` (detail `{task, text}`) and `lead_tasks` (detail `{tasks: [{n, subject}], text}`). Only `lead_tasks` goes into `lead.js` `TEXT`: `publish` replays every event of a listed kind after the lead file's last seq, which is safe only for a kind with no old events.
- Exact lead line, task numbers in plan order: `[Engine] lead tasks: <spec id>: Task <n>, Task <m>`. `<n>` is the task's position in `.tasks.json`, counted from 1 (`compile`'s `n`).
- The spec's outcome, state and turn are unchanged: the engine does not wait for the lead tasks. A spec the lead runs, a failed, denied or dropped spec, and a spec with no lead-only task send no line.
- A lead-only task with `userGate` parks nothing: the gate is the lead's, with the task.
- Never start, stop or signal the live engine.

**Acceptance Criteria:**
- [ ] A lead-only task in the middle of a plan and one at its end start no job; the other tasks are implemented and reviewed in order; one `lead_task_skipped` event each.
- [ ] After an integration that ends `merged …`, `mr …` or `kept …`: exactly one `lead_tasks` event and one lead line naming both tasks in order, and still one after an engine restart.
- [ ] A failed spec has no `lead_tasks` event, no lead line and no list in the report.
- [ ] A plan with no lead-only task, `"leadOnly": false` included, runs every task: no skip event, no line, no list.
- [ ] The queue report lists, under the spec, `- Lead tasks to run:` and one `  - Task <n>: <subject>` line per task (a leading `Task <k>:` of the subject is not repeated).
- [ ] The final review and re-review briefs name the lead-only tasks as not on this branch; without `engine.json` `test`, the project tests run no lead-only `verifyCommand`.

**Verify:** `cd engine && node --test test/engine_lead_only.test.js test/engine_strategy.test.js test/engine_compile.test.js test/engine_queue_report.test.js` → `# fail 0`

**Steps:**

- [ ] **Step 1: Write the failing tests in `engine/test/engine_lead_only.test.js`**

```js
"use strict";
process.env.TC_DESK = "0";
// A task with `leadOnly: true` in its json:metadata is the lead's: no job, one skip event, and after an integration that
// is not a failure one `[Engine] lead tasks:` line and a list in the queue report.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const queue = require("../lib/engine/queue");
const dbm = require("../lib/engine/db");
const qr = require("../lib/engine/queue_report");
const integrate = require("../lib/engine/integrate");

const SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const worker = (text) => [{ status: "busy", at: 1 }, { report: text, at: 3 }, { status: "ready", at: 5 }, { tokens: 10 }];
const DONE = worker(report({ status: "done", commits: ["abc1234"], concerns: [] }));
const PASS = worker(report({ verdict: "pass", findings: [] }));
// implement2 and implement4 have no script: a job started for a lead-only task would never end
const SCRIPT = { implement1: DONE, review1: PASS, implement3: DONE, review3: PASS, final_review: PASS };
const task = (subject, meta = {}) => ({ subject,
  description: `Do ${subject}.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"], ...meta })}\n\`\`\`` });
const MIXED = [task("Task 1: first"), task("Task 2: restart the live engine", { leadOnly: true }),
  task("Task 3: third"), task("Task 4: smoke test after merge", { leadOnly: true, userGate: true })];
const LINE = `[Engine] lead tasks: ${SPEC}: Task 2, Task 4`;

function mk(t, o = {}) {
  const env = tmpEnv();
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), "elead-"));
  const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true }); fs.writeFileSync(path.join(wt, rel), text); };
  w(`${PLAN}.tasks.json`, JSON.stringify({ tasks: o.tasks || MIXED }));
  w(SPEC, "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, "#!/bin/sh\necho fresh\n", { mode: 0o755 });
  const clock = { t: Date.UTC(2026, 0, 1, 20, 0, 0) / 1000 };
  const boot = () => core.start({
    project: "demo", repo: wt, backend: fake.createBackend({ script: o.script || SCRIPT, now: () => clock.t }), now: () => clock.t, tmuxCtl: ctl,
    integrate: async () => ({ outcome: o.outcome || "merged abc1234" }), revert: async () => {}, finalize: async () => {},
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
  });
  const h = {
    wt, clock, eng: boot(),
    reboot: async () => { h.eng.stop(); h.eng = boot(); await h.eng.resume(); },
    async step(n = 1) { for (let i = 0; i < n; i++) { clock.t += 5; await queue.step(h.eng, "demo"); } },
    async finished() {
      queue.enqueue(h.eng.db, SPEC, { runner: "engine", integration: "keep", push: 0, batch: "b1", worktree: wt, branch: "spec-demo", plan: PLAN }, clock.t);
      for (let i = 0; i < 400; i++) {
        await h.step();
        if ((h.spec() || {}).state === "done") { await h.step(2); return; }
      }
      assert.fail(`spec not done; events: ${h.events().map((e) => e.kind).join(" ")}`);
    },
    events: () => h.eng.db.prepare("SELECT * FROM events ORDER BY seq").all().map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    of: (kind) => h.events().filter((e) => e.kind === kind),
    spec: () => h.eng.db.prepare("SELECT * FROM specs WHERE id=?").get(SPEC),
    jobs: (kind) => h.eng.db.prepare("SELECT * FROM jobs WHERE kind=? ORDER BY rowid").all(kind),
    leadLines: () => {
      const f = path.join(env.engineDir, "demo.lead.jsonl");
      return (fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean) : []).map((l) => JSON.parse(l).text)
        .filter((x) => x.startsWith("[Engine] lead tasks:"));
    },
    report: () => qr.render({ db: h.eng.db, project: "demo", outputs: {}, now: () => clock.t }),
  };
  t.after(() => { h.eng.stop(); env.restore(); fs.rmSync(wt, { recursive: true, force: true }); });
  return h;
}

test("a lead-only task, in the middle or at the end, starts no job; the others run in order; one skip event each", async (t) => {
  const h = mk(t);
  await h.finished();
  assert.deepEqual(h.jobs("implement").map((j) => j.task), [1, 3]);
  assert.deepEqual(h.jobs("review").map((j) => j.task), [1, 3]);
  assert.deepEqual(h.of("lead_task_skipped").map((e) => e.detail.task), [2, 4]);
  assert.equal(h.of("awaiting_you").length, 0, "a lead-only user gate parks nothing");
  assert.equal(h.spec().outcome, "merged abc1234");
});
// mutation: newModel keeps lead-only tasks (drop the `continue`) -> a job for task 2 starts and the spec never ends

test("the final reviewer is told which tasks are the lead's", async (t) => {
  const h = mk(t);
  await h.finished();
  const brief = fs.readFileSync(h.jobs("final_review")[0].brief, "utf8");
  assert.ok(brief.includes("## Left to the lead\n\nTask 2, Task 4 are lead-only"), brief);
});
// mutation: no "Left to the lead" section in briefFor

for (const outcome of ["merged abc1234", "mr https://github.com/o/r/pull/7 (auto-merge set)", "kept spec-demo"]) {
  test(`integration "${outcome.split(" ")[0]}": exactly one lead line naming both tasks in order, also after a restart`, async (t) => {
    const h = mk(t, { outcome });
    await h.finished();
    assert.equal(h.spec().outcome, outcome);
    assert.deepEqual(h.leadLines(), [LINE]);
    await h.reboot();
    await h.step(3);
    assert.deepEqual(h.leadLines(), [LINE]);
    assert.equal(h.of("lead_tasks").length, 1);
  });
}
// mutations: no `lead_tasks` entry in lead.js TEXT -> no line; lead.js tail() returns seq 0 -> two lines after the restart

test("a failed spec sends no lead line and the report lists no lead task", async (t) => {
  const h = mk(t, { outcome: "failed — push refused" });
  await h.finished();
  assert.equal(h.spec().outcome, "failed — push refused");
  assert.equal(h.of("lead_task_skipped").length, 2);
  assert.equal(h.of("lead_tasks").length, 0);
  assert.deepEqual(h.leadLines(), []);
  assert.ok(!h.report().includes("Lead tasks to run"));
});
// mutation: emit lead_tasks without the isFailure test

test("no lead-only task, or leadOnly false: both tasks run, no skip event, no line, no list", async (t) => {
  const h = mk(t, { tasks: [task("Task 1: first"), task("Task 2: second", { leadOnly: false })],
    script: { implement1: DONE, review1: PASS, implement2: DONE, review2: PASS, final_review: PASS } });
  await h.finished();
  assert.deepEqual(h.jobs("implement").map((j) => j.task), [1, 2]);
  assert.equal(h.of("lead_task_skipped").length, 0);
  assert.deepEqual(h.leadLines(), []);
  assert.ok(!h.report().includes("Lead tasks to run"));
  assert.ok(!fs.readFileSync(h.jobs("final_review")[0].brief, "utf8").includes("## Left to the lead"));
});
// mutation: compile marks a task lead-only when the key is present (`"leadOnly" in meta`) -> task 2 gets no job

test("the queue report lists the lead tasks under their spec, with their subjects", async (t) => {
  const h = mk(t);
  await h.finished();
  const md = h.report();
  assert.ok(md.includes("- Lead tasks to run:\n  - Task 2: restart the live engine\n  - Task 4: smoke test after merge\n"), md);
});
// mutation: no lead_tasks block in queue_report.render

test("the project tests without an engine.json test command run no lead-only verify command", async (t) => {
  const env = tmpEnv();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "elead-t-"));
  const db = dbm.open("demo");
  t.after(() => { db.close(); env.restore(); fs.rmSync(dir, { recursive: true, force: true }); });
  const ctx = { db, repo: dir, worktree: dir, tasks: [{ n: 1, verifyCommand: "true" }, { n: 2, verifyCommand: "false", leadOnly: true }] };
  const r = await integrate.runTests(ctx, dir, { id: SPEC });
  assert.equal(r.ok, true, JSON.stringify(r));
});
// mutation: testCommands without the leadOnly filter -> `false` runs and ok is false
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd engine && node --test test/engine_lead_only.test.js`
Expected: `# fail 8`, `# pass 1`. The pass is the no-lead-only test, which pins behaviour that must not change. Most of the others fail with `spec not done` (the engine starts a job for task 2, which no script ends).

- [ ] **Step 3: Implement**

1. `compile.js`: add `...(meta.leadOnly === true ? { leadOnly: true } : {})` to the task object, so an ordinary task's shape is unchanged (`engine_compile.test.js` compares it whole).
2. `spec_driven.js`: `newModel` skips a task with `leadOnly` (`continue`), so `advance`, the batches and the final review never see it. The `spec_started` handler takes `ctx` and returns, before the stale check, one `{ type: "ledger", kind: "lead_task_skipped", task: t.n, text: `Task ${t.n} is lead-only: no job` }` per lead-only task of `ctx.state.tasks`. The core's `ledger` command already turns that into an event, once per `cause`.
3. `core.js`: `const leadTasks = (spec) => plan(spec).tasks.filter((t) => t.leadOnly);` beside `retryRow`. In `apply`, the `set_state` / `done` branch, wrap the end in `atomic`, so a kill can neither end the spec without the hand-over nor hand over twice:

```js
      const failed = realIntegrate.isFailure(c.outcome);
      const lead = failed ? [] : leadTasks(spec);
      atomic(() => {
        emit(failed ? "fail_spec" : "spec_done", { ...base, rows, outcome: c.outcome, text: String(c.outcome) });
        // no `cause`: pump counts the events that carry it as applied commands
        if (lead.length) emit("lead_tasks", { spec: spec.id, tasks: lead.map((x) => ({ n: x.n, subject: x.subject })),
          text: `[Engine] lead tasks: ${spec.id}: ${lead.map((x) => `Task ${x.n}`).join(", ")}` });
      });
```

   In `briefFor`, in the reviewer block after "Deferred and parked so far", for a job kind other than `review` and when `leadTasks(spec)` is not empty, add the lines `""`, `"## Left to the lead"`, `""`, and `` `${list} are lead-only (run after integration): their work is not on this branch, and its absence is no finding.` `` where `list` is `Task 2, Task 4`. Without it the final reviewer can report them as unimplemented and a fix wave would run them.
4. `lead.js` `TEXT`: `lead_tasks: (e, d) => d.text,`.
5. `queue_report.js` `render`, at the end of each spec's block (before its closing blank line):

```js
    const lead = evs(s.id, "lead_tasks").pop();
    if (lead) {
      out.push("- Lead tasks to run:");
      for (const t of lead.d.tasks || []) out.push(`  - Task ${t.n}: ${String(t.subject).replace(/^Task \d+:\s*/, "")}`);
    }
```

6. `integrate.js` `testCommands`: `(ctx.tasks || []).filter((t) => !t.leadOnly)` before the `map`.

- [ ] **Step 4: Run the tests, then the mutations**

Run the Verify command → `# fail 0`. Run each `// mutation:` line of the test file, see its test fail, undo it, and report the failures (the planner ran all of them against a scratch implementation, and each failed its test).

- [ ] **Step 5: The whole engine suite**

`tmux-ctl run -t 1200 tests "(cd $PWD/engine && node --test test/*.test.js 2>&1 | tail -12); echo rc=\$?"` → `# fail 0`. A test that pins the old behaviour of a plan with `leadOnly` is updated; change no other assertion.

- [ ] **Step 6: Commit**

```bash
git add engine/lib/engine/compile.js engine/lib/engine/strategy/spec_driven.js engine/lib/engine/core.js engine/lib/engine/lead.js engine/lib/engine/queue_report.js engine/lib/engine/integrate.js engine/test/engine_lead_only.test.js
git commit -m "feat(engine): lead-only tasks start no job and are handed to the lead after integration"
```

End the message with the attribution trailer your harness specifies.

```json:metadata
{"files": ["engine/lib/engine/compile.js", "engine/lib/engine/strategy/spec_driven.js", "engine/lib/engine/core.js", "engine/lib/engine/lead.js", "engine/lib/engine/queue_report.js", "engine/lib/engine/integrate.js", "engine/test/engine_lead_only.test.js"], "verifyCommand": "cd engine && node --test test/engine_lead_only.test.js test/engine_strategy.test.js test/engine_compile.test.js test/engine_queue_report.test.js", "acceptanceCriteria": ["lead-only tasks in the middle and at the end start no job; one skip event each; the others run in order", "after merged, mr or kept: exactly one lead line naming them in order, still one after a restart", "a failed spec sends no line and lists nothing", "no lead-only task or leadOnly false: runs as before", "the queue report lists the lead tasks with their subjects", "final review brief names them; project tests run no lead-only verify command"], "modelTier": "standard"}
```

---

### Task 46: Every suite green on the branch

**Goal:** All suites pass on the finished branch, and a note records each verdict line.

**Depends on:** Task 38, Task 39, Task 40, Task 41, Task 42, Task 43, Task 44, Task 45

**Files:** create `docs/superpowers/notes/2026-12-04-s1-suite-run.md`

**Acceptance Criteria:**
- [ ] The note has one line per suite with its verdict line copied from the runner: `zsh tools/tests/all.zsh` (rc 0, or rc 4 = ALL PASS over budget, accepted here), `cd engine && node --test test/*.test.js` (`# fail 0`), `cd tools/discord-bridge && npm ci && npm test` (`# fail 0`), and the `claude/hooks` shell loop (no `FAIL` line, uncapped `grep -c FAIL` = 0).
- [ ] Each run goes through `tmux-ctl run -t 2400 tests "<cmd>; echo rc=\$?"`; a red file is rerun alone and compared with `main` before it is blamed on the branch (shared context: some files are red alone on main).

**Verify:** `grep -c '^- ' docs/superpowers/notes/2026-12-04-s1-suite-run.md` → `4`

**Steps:**

- [ ] **Step 1:** `tmux-ctl run -t 2400 tests "zsh tools/tests/all.zsh; echo rc=\$?"` → copy the summary and `rc=` lines.
- [ ] **Step 2:** `tmux-ctl run -t 1200 tests "cd engine && node --test test/*.test.js 2>&1 | tail -12; echo rc=\$?"` → copy `# pass`/`# fail`.
- [ ] **Step 3:** `tmux-ctl run -t 600 tests "cd tools/discord-bridge && npm ci && npm test 2>&1 | tail -12; echo rc=\$?"`.
- [ ] **Step 4:** `tmux-ctl run -t 600 tests "for t in claude/hooks/tests/test-*.sh; do bash \"\$t\" || echo \"FAIL \$t\"; done > \"\$TMPDIR/s1-hooks.log\" 2>&1; grep -c FAIL \"\$TMPDIR/s1-hooks.log\""` → `0`.
- [ ] **Step 5:** Write the note as four `- <suite>: <verdict line>` lines; commit `git add docs/superpowers/notes/2026-12-04-s1-suite-run.md && git commit -m "docs(notes): S1 suite run"`.

```json:metadata
{"files": ["docs/superpowers/notes/2026-12-04-s1-suite-run.md"], "verifyCommand": "grep -c '^- ' docs/superpowers/notes/2026-12-04-s1-suite-run.md", "acceptanceCriteria": ["four suite verdict lines copied from the runners", "red files rerun alone and compared with main"], "modelTier": "mechanical"}
```
