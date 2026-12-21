# S4 c: fewer hooks (one router per event)

Status: approved by the user (2026-12-15)
Program: S4 (quieter, cheaper sessions), part c

## Why

The user's words: hooks cost them **nags and token cost**. Asked how far to go, they picked the program's full
cut (option 2: from 33 registrations to about 8, merging silent hooks too), and of the ways to get there they
picked **A: one router per event**.

Evidence (`.claude/reports/measure-hooks.md`, 19 transcripts, 1,436 API calls, 287 Stops):
- Four hooks make nearly all the cost. Nags: teammate-remind's Stop block (10 blocks, about 50 forced turns,
  several only "waiting for the suite"), revise-claude-md-nudge (6, 4 of them in teammates). Tokens:
  context-inject's startup context (1.9K a session, re-read every turn) and superpowers' using-superpowers text
  (an outside plugin, out of scope).
- The other ~25 registrations are silent: no blocks and no injected tokens. Their cost is runtime (one process
  each, per matching event) and confusion (two registration files that have drifted).
- Five never do anything: context-recall (UserPromptSubmit, zero injections), stop-revalidate-user-gates,
  stop-wait-guard, post-task-complete-revalidate (never output), task-observer-session-start (its script is gone).
- Four registrations look duplicated (kill-guard, bash-mirror twice, artifact-register in both the plugin and
  `claude/settings.json`), but `claude/settings.json` is a mirror of the user's global `~/.claude/settings.json`
  written by `bin/claude-config-sync`, and agent-board sessions never load it (`tools/tests/test_plugin.zsh:111-113`,
  README.md:70). The live global file has none of those three, so they never double-ran. After the dead hooks go,
  the global file holds three personal hooks: context-size-guard, spawn-record, revise-claude-md-nudge.

## Goals

1. **Cut the nags.** teammate-remind (lead-only: it blocks the *lead's* Stop after a teammate stopped without
   messaging) does not block when that teammate's stop is only a wait on a run it started (a `tmux-ctl run`, a
   background Bash job, a test suite); otherwise it keeps today's rule, once per teammate stop. revise-claude-md-nudge
   fires for the agent-board lead only (`AGENT_BOARD_LEAD=1`), never in a teammate, worker or plain session.
2. **Cut the tokens.** context-inject's startup text drops from about 1.9K tokens to at most 1K (chars/4); the
   rest stays reachable with `tmux-ctl context search` / `show`.
3. **Delete** the five dead hooks (registrations and their scripts, and their tests), and the mirror's
   copies of plugin hooks go with goal 5.
4. **One router per event.** Every remaining hook is registered once, in the plugin, through a router: one
   registration per event and per sync/async kind. Expected registrations: SessionStart, UserPromptSubmit,
   PreToolUse, PostToolUse (sync), PostToolUse (async), PostToolUseFailure, Stop: 7, about 8.
5. **One registration file.** The user's three personal hooks (context-size-guard, spawn-record,
   revise-claude-md-nudge) move into the plugin and run in agent-board sessions only (user's answer, 2026-12-15:
   "1"); plain Claude sessions lose them. The plugin's `hooks.json` is then the only hook list. The user's global
   `~/.claude/settings.json` (and its mirror `claude/settings.json`, refreshed by `bin/claude-config-sync`) drop
   every hook entry; the global file is user config, so the plan's last step is a lead-side diff the user applies.
   The `~/.claude/hooks/*` symlinks point into this checkout: moving or deleting a script there takes effect live
   at merge, before the user applies the diff, so a moved script leaves a working path (or stub) until then.

## Non-goals

- Changing what any kept hook decides or records. The router calls each script with the same stdin, env and
  `--scoped` flag it gets today; each script keeps its own tests.
- The lead-only hooks S3 c owns (handoff-arm, plan-handoff-guard, lead-stop-guard, spec-boundary-nudge): S4 c
  routes them like any other hook and leaves their logic to S3 c, which then only removes their router entries.
- superpowers' own hooks and startup text (an outside plugin).
- Editing the user's live `~/.claude/settings.json` from a task: it is user config; the user applies the diff.

## Anti-goals

- A router that swallows a block or a deny: a PreToolUse deny or a Stop block from any routed script must reach
  Claude Code exactly as it does today (same decision, same reason text).
- A router that makes one slow or failing script take down the others: each script keeps its own timeout, and a
  crash in one is logged and skipped, not fatal to the event.
- Async recorders (bash-mirror, worktree-sweep, artifact-register) becoming synchronous: they stay under an
  async registration.
- Any hook silently lost in the move: the plan carries a before/after table of every hook, event and matcher.

## Constraints

- `claude/plugin/hooks/hooks.json` and `~/.claude` settings are protected
  (`docs/superpowers/improve/protected.txt`): tasks that edit them raise approval holds in an engine run, or run
  lead-side.
- `claude/orchestrator.md` is capped at 14000 bytes; this work should not add to it.
- A hook's matcher today filters which tools reach it. The router's event registration matches every tool
  (`*` or empty), so the router applies each script's old matcher itself before calling it.
- zsh/bash rules in the user's CLAUDE.md (Local tooling gotchas) apply to the router script.

## Approaches

- **A. One router per event (picked).** One registration per event (and per sync/async kind); a router reads
  stdin once, applies each script's matcher, and calls the matching scripts in order, combining their output.
  Keeps every hook's logic and tests; fewer processes per tool call; one registration file. Trade-off: a new
  piece (the router) that every hook now depends on, so it needs thorough tests of block, deny, timeout and
  crash handling.
- **B. Rewrite into about 8 merged scripts by job** (guards, recorders, reminders, context). Tidiest to read, but
  rewrites logic that works today: more risk and a bigger change for the same saving. Not picked.
- **C. Drop features until 8 remain.** No new code, but loses hooks that work (recall on file read,
  spawn-record). Not picked.

## Decided

- The router's table (script, event, matcher, sync/async, timeout) lives in one data file next to it, so S3 c
  and later work remove a hook by deleting one row. (Lead's call.)
- Output combining: for PreToolUse every matching script starts in parallel (as Claude Code runs them today) and results combine in table order: the first deny wins and the other rows' output is dropped, with precedence deny > ask > allow (engine-hold prints allow); for Stop every script runs and one block carries every blocking reason joined in table order (as Claude Code shows them today; teammate-remind marks a reminder sent when it emits, so dropping its reason would lose it);
  additionalContext from several scripts is joined in table order. (Lead's call.)
- The five dead hooks are deleted outright, not kept behind a flag. (User picked option 2.)
- The CLAUDE.md nudge's lead check is `AGENT_BOARD_LEAD=1` with no `--agent-name`, as teammate-remind uses. (User:
  lead only.)
- teammate-remind's unit stays one block per teammate stop; the new rule only skips stops that are waits. (Lead's
  call, after the builder check: the hook carries no task identity.)

## Left to the builder

- Router language (zsh, bash or python) and where kept `claude/hooks/` scripts end up.
- How teammate-remind detects "waiting on a run it started".
- Which startup context entries make the 1K cut (for example How to run and Gotchas headings, newest first).
- Order of tasks against S3 c: if S3 c lands first, its four hooks are simply absent from the router table.
