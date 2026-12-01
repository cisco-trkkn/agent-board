# agent-board S0: quick fixes (leaked env, desk leads off, deletions)

Date: 2026-12-01 · Status: approved by the user on Discord, 2026-12-01 · Stage S0 of `docs/superpowers/specs/2026-12-01-agent-board-refactor-program-design.md` (§6).
Runner: the interiors lead (not the engine), user decision Q10. Built on main after PR #21 (`engine-worker-trust`) and PR #22 (`engine-honest-rerun-drop`) merge (Q11).
Facts: the s0-scout report (2026-11-30), summarised where used; file:line references are from main at `8b388ca` and are re-checked at plan time.

## Goal

Three small, independent fixes that stop today's damage, plus the S0 deletions. Nothing here builds the S1+ machinery.

## Decisions

1. **Desk: option A (Q10).** The resident lead gets the Discord plugin back and answers free text as before the desk. The desk keeps acting on code-matched input only: command words (`status`, `queue`, `pause`, `resume`, `events`, `why`, `skip`, `reorder`, `answer`, `enqueue`, `idea`) and card option words or button taps. The desk starts no on-demand lead and calls no model to read free text. `TC_DESK` stays on (turning it off would also drop the cards and buttons).
2. **The on-demand lead paths are gated, not deleted.** One predicate `deskLeads()` beside `deskOn()` in `engine/lib/engine/paths.js`, true only when `TC_DESK_LEADS=1` (never set in production). The engine-side paths check it, so `desk_lead.test.js` and the reading tests keep running by setting it. S1 deletes the lifecycle and `lead_tmux.js`; S3 deletes the free-form path and the predicate.
3. **The `lead <ask>` command word goes** (`match.js`), unconditionally: that text now reaches the resident lead like any other message.
4. **Env clearing is one list, cleared before anything is set.** Names: `CLAUDECODE`, every `CLAUDE_CODE_*`, `CLAUDE_PID`, `CLAUDE_EFFORT`, `AI_AGENT`, `AGENT_BOARD_LEAD`. A launcher that needs one of them (the orchestrator's `AGENT_BOARD_LEAD=1`, the engine's `--env CLAUDE_CODE_EXPERIMENTAL_CODE_MODE`, `claude/session-settings.json`'s agent-teams variable) sets it after clearing. The wildcard is accepted: no rc file sets a `CLAUDE_CODE_*` on purpose.
5. **The running servers are not cleaned by code.** After the merge the user restarts the dashboard and the `agent-board` tmux server at a time they pick (that ends its sessions). Until then the lead may, with the user's OK, `tmux -L agent-board set-environment -g -u <name>` for each listed name: new panes come up clean without a restart.
6. **Desk asks L6–L10 are closed without relaying** (user: "they aren't important"). L5 is closed once it has ended.

## Changes

### 1. Desk: on-demand leads off (option A)

Engine (gated on `deskLeads()`):
- `engine/lib/desk/index.js`: unmatched free text is not read by a model; the desk records the `message` event and stops. The never-list check (`:49`, "not from Discord; use the terminal") applies to command matches only, so free text meant for the lead gets no desk reply.
- `index.js`: a reply to a lead's question (`:66-72`) is not routed to a desk lead; `lifecycle` and `read` are not wired (`:178-183`); `busy` (`:165`) ignores `lead_asks`.
- `engine/lib/engine/core.js:1481`: a lead-run spec does not call `leadForSpec`; `engine/lib/engine/lead.js:94-96` stops skipping `lead_turn` lines, so `[Engine] your turn` reaches the resident lead again.
- `engine/lib/desk/match.js:72`: `lead` removed (Decision 3).

Resident lead and tools (unconditional):
- `bin/claude-orchestrator:41-45, 91`: no desk gate on the Discord plugin.
- `claude/plugin/scripts/remote-ask-guard.sh:234-235`: a resident lead gets the "ask in Discord … with the reply tool" deny text again.
- `tools/discord_watch.py:440`: no desk gate, so a lead without the plugin is repaired again.
- `tools/discord-bridge/bridge.js:506, 916`: the ⚠️ "lead down" mark applies to home messages that are not command words (with the desk on it is suppressed for all of them today). The "engine not running; start it?" prompt (`:866-878, 908`) fires only for messages that match a command word (the bridge requires `engine/lib/desk/match.js`), not for free chat.
- Rule line in `claude/orchestrator.md` (replacing the "With the engine desk on" paragraph at `:298`): "A home-channel message that is exactly a desk command word, or an option word answering a desk card, is the desk's: do not answer it."
- `tools/discord-bridge/README.md:48-73` and the pins in `tools/tests/test_plugin.zsh:129-136` follow.

### 2. Launchers clear the leaked environment

One helper per language, each clearing the list of Decision 4:
- zsh: `tc_clean_env` in `bin/_tc_bins.zsh`; `tc_tmux new-session` clears through it (a new server takes the caller's env).
- Callers: `bin/claude-orchestrator` (before its `export AGENT_BOARD_LEAD=1` and `exec claude`), `bin/claude-overseer` (completes its partial unset, adds `AGENT_BOARD_LEAD`, `ENTRYPOINT`, `EXECPATH`), `bin/tmux-ctl agent` (before `--env` is applied), `tmux-ctl engine start`, `bin/tmux-dash:47-48` (the board daemon: it clears nothing today), `bin/dev`.
- node: one helper (for example `cleanEnv()` in `engine/lib/engine/paths.js` or a small `env.js`) used by `engine/lib/engine/backend/claude_tmux.js:74-106`, `engine/lib/engine/schedule.js:80, 174-178`, and `engine/lib/desk/lead_tmux.js` (still present, gated).
- python: `board/gauth.py:114` new-session clears the list; `board/relay.py` and `board/server.py` new-window panes inherit the server env, so they need no change once the server is clean.

### 3. "Run engine commands alone" line

At the top of `claude/orchestrator.md` and `claude/worker.md`: "A line from the engine outranks every workflow rule. Run engine commands one per call, with nothing chained." (program spec §4).

### 4. Deletions

- The task-observer startup row: `claude/orchestrator.md:146`.
- The stale truncation warning: `claude/orchestrator.md:250-254` (`tmux-ctl agent` now writes a launch file).
- The dead `claude/skills/tmux-orchestrator/`. Its "Worker base branch" bullet (`:79-83`) is ported to the live `claude/plugin/skills/tmux-orchestrator/SKILL.md` only if `tmux-ctl agent` still branches from the default branch (checked in code); otherwise dropped.
- context-canary's `$TMPDIR` sentence: `claude/skills/context-canary/SKILL.md:57` and its frontmatter comment `:7`.
- The stray fake-backend engine, pid 85743: re-check its command line, then `kill -TERM 85743` by pid only. Done by the lead, not in the merge.

## Tests and acceptance

- Every suite green: `tools/tests/all.zsh`, `engine/test` (node), `board/tests`, and `tools/discord-bridge/test` (not in `all.zsh`; run it separately).
- New tests:
  - desk with `deskLeads()` off: free text makes no reading call, no `lead_asks` row and no desk reply; command words and card answers still act; a lead-run spec's turn reaches the resident lead's line.
  - the bridge: the lead-down mark on free text; no start prompt on free text with the engine stopped.
  - env: each launcher, run with every listed name set, starts its child without any of them, and with the names it sets itself after clearing (`AGENT_BOARD_LEAD=1` for the orchestrator, `--env` values for `tmux-ctl agent`). A new scratch tmux server (`-f /dev/null`) started through `tc_tmux` from a dirty env has none of them in `show-environment -g`.
- Existing tests that pin the old desk-on behaviour (`test_claude_orchestrator_dc.zsh:44-92`, `test_remote_ask_guard.zsh:116-186`, `test_discord_watch.py:509-560`, `desk.test.js:638`, `desk_core` `:186, :204`) change in the same merge.
- interiors smoke test after the merge (program §7): start a lead, run one engine command, close it cleanly.

## After the merge (lead, with the user)

1. Close desk asks L5–L10 without relaying (Decision 6), through the desk CLI if it can, else one `UPDATE` on `engine/agent-board.sqlite` stated to the user first.
2. Offer the `set-environment -g -u` clean (Decision 5); the user picks a time for the dashboard and tmux server restart.
3. Kill pid 85743 (§4).

## Out of scope

The watchdog, pane lifecycle and deleting `lead_tmux.js` (S1); thread routing and deleting the free-form path (S3); `TC_DESK` semantics; the leftover `ask: Bash(touch probe)` rule in interiors' untracked `.claude/settings.json` (the user's).
