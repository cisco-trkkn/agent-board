# Leaner first turn: probes and measurements

Plan: `docs/superpowers/plans/2026-12-11-leaner-first-turn.md`. Claude Code 2.1.345, 2026-12-11.

## Chrome prompt probe

### Planner's run (superseded)

Quoted from the plan's Decided block (spec item 1b). A scratch interactive lead on haiku:

| Run | Session id | Request 1 tokens | `# Claude in Chrome browser automation` in system prompt |
|---|---|---|---|
| with `CLAUDE_CODE_DISABLE_CFC_PROMPT=1` | `ab98a4ce-5338-44d1-9df1-6004c8cbf848` | 45,067 | present |
| without it | `31eb78ed-de23-476d-8d0e-a480e2c35a93` | 45,067 | present |

The planner concluded that the variable does nothing. `bin/claude-orchestrator` runs `unset -m 'CLAUDE_CODE_*'` (`tc_clean_env`), so a `CLAUDE_CODE_*` variable set in front of the launcher never reaches `claude`; two identical totals fit a run in which it never arrived.

### Re-run with the variable in a `--settings` env block

Same method (haiku, `bin/claude-orchestrator`, cwd the main checkout). Both runs passed `--settings` a scratch copy of `claude/session-settings.json`; only the first added `"CLAUDE_CODE_DISABLE_CFC_PROMPT": "1"` to its `env` block. After the first request, each lead was asked to run `printenv CLAUDE_CODE_DISABLE_CFC_PROMPT || echo UNSET`.

| Run | Session id | `printenv` in the lead | Request 1 tokens | Chrome system section |
|---|---|---|---|---|
| variable set | `128cc998-df13-4a58-bb02-2778dd7f862a` | `1` | 43,595 | absent |
| control | `87f6365b-244a-43ac-befc-c6ae4d62e01a` | `UNSET` | 45,183 | present |

The variable removes the section and saves 1,588 tokens on the first request. The Chrome tools stay listed and the `claude-in-chrome` MCP instructions stay.

`first_turn.py` output:

```text
# variable set (128cc998)
request 1: 43595
chrome system section: False
eager tools: mcp__claude-artifacts__edit_version mcp__claude-artifacts__get_artifact mcp__claude-artifacts__guide mcp__claude-artifacts__list_artifacts mcp__claude-artifacts__publish_files mcp__claude-artifacts__publish_version mcp__claude-artifacts__read_artifact Agent AskUserQuestion Bash Edit ListAgents Read ReportFindings ScheduleWakeup Skill ToolSearch DeferredToolPlaceholder Write advisor
chrome tools listed: True | chrome MCP instructions: True

# control (87f6365b)
request 1: 45183
chrome system section: True
eager tools: mcp__claude-artifacts__edit_version mcp__claude-artifacts__get_artifact mcp__claude-artifacts__guide mcp__claude-artifacts__list_artifacts mcp__claude-artifacts__publish_files mcp__claude-artifacts__publish_version mcp__claude-artifacts__read_artifact Agent AskUserQuestion Bash Edit ListAgents Read ReportFindings ScheduleWakeup Skill ToolSearch DeferredToolPlaceholder Write advisor
chrome tools listed: True | chrome MCP instructions: True
```

Verdict: adopt CLAUDE_CODE_DISABLE_CFC_PROMPT

## Artifacts deferral probe

Question: does any switch move the seven eager `mcp__claude-artifacts__*` tool schemas behind ToolSearch without removing them?

Method: the plan's scratch lead (`tmux -L ftprobe`, `bin/claude-orchestrator --model haiku`, cwd the main checkout), measured with the plan's `first_turn.py <transcript> 1`. Each switch was set only on the scratch lead's command line or in a `--settings` / `--mcp-config` file in the scratchpad.

The seven eager names, "the seven" below: `edit_version`, `get_artifact`, `guide`, `list_artifacts`, `publish_files`, `publish_version`, `read_artifact` (each prefixed `mcp__claude-artifacts__`).

| Candidate | Where found | Session id | Request 1 | The seven eager? |
|---|---|---|---|---|
| none (baseline) | | `5b1dfb82-900f-4464-bdc9-7dcc23512f06` | 45,183 | yes |
| `ENABLE_TOOL_SEARCH=true` | binary | `8b854c80-0555-4d22-94a3-927c1fc9e4b8` | 45,183 | yes |
| `ENABLE_TOOL_SEARCH=force` | binary | `5b42bc8b-cbde-4a86-b8a2-3a2851515f90` | 45,183 | yes |
| `CLAUDE_CODE_ARTIFACT_MCP=0` in a `--settings` env block | binary | `27767af2-0e6f-4829-b373-6bec2f19e37b` | 45,183 | yes |
| `--mcp-config` entry `claude-artifacts` with `"alwaysLoad": false` | binary (the `alwaysLoad` server-config description); flag in `claude --help` | `acbffe14-2153-48d7-b246-33d5821a6f03` | 50,378 | no: removed |
| `DISABLE_GROWTHBOOK=1` (the cached flag `tengu_non_deferrable_builtins` in `~/.claude.json` is `["mcp__claude-artifacts"]`) | binary | `96fc3ddb-db0b-4136-a137-4d0775ee3df0` | 43,994 | yes |

Binary: `~/.local/share/claude/versions/2.1.345`. A first `CLAUDE_CODE_ARTIFACT_MCP=0` run set the variable in front of the launcher (session `5d079b40-09c3-4e5c-a633-9bc35d5b9c60`, 45,183, the seven eager); the launcher strips it, so that run does not count.

### The one run with no eager artifacts tools

The `--mcp-config` entry replaced the built-in server with a user-configured one that fails to connect (`/mcp` shows `✘ claude-artifacts`). No `mcp__claude-artifacts__` name appears in the transcript's attachments (the baseline lists 41 distinct names), an eager built-in `Artifact` tool appears instead, and the first request grows by 5,195 tokens. In a second lead with the same file (session `15035bb5-583c-4993-9280-2f92d850517d`), `ToolSearch` with `select:mcp__claude-artifacts__read_artifact` returned `No matching deferred tools found`. It fails both conditions for adoption.

### `first_turn.py` output

Every run also printed `chrome system section: True` and `chrome tools listed: True | chrome MCP instructions: True`.

```text
# baseline 5b1dfb82; identical for ENABLE_TOOL_SEARCH=true (8b854c80), =force (5b42bc8b),
# CLAUDE_CODE_ARTIFACT_MCP=0 via --settings (27767af2) and the discarded run (5d079b40)
request 1: 45183
eager tools: mcp__claude-artifacts__edit_version mcp__claude-artifacts__get_artifact mcp__claude-artifacts__guide mcp__claude-artifacts__list_artifacts mcp__claude-artifacts__publish_files mcp__claude-artifacts__publish_version mcp__claude-artifacts__read_artifact Agent AskUserQuestion Bash Edit ListAgents Read ReportFindings ScheduleWakeup Skill ToolSearch DeferredToolPlaceholder Write advisor

# --mcp-config alwaysLoad:false (acbffe14)
request 1: 50378
eager tools: Agent Artifact AskUserQuestion Bash Edit ListAgents Read ReportFindings ScheduleWakeup Skill ToolSearch DeferredToolPlaceholder Write advisor

# DISABLE_GROWTHBOOK=1 (96fc3ddb)
request 1: 43994
eager tools: mcp__claude-artifacts__edit_version mcp__claude-artifacts__get_artifact mcp__claude-artifacts__guide mcp__claude-artifacts__list_artifacts mcp__claude-artifacts__publish_files mcp__claude-artifacts__publish_version mcp__claude-artifacts__read_artifact Agent AskUserQuestion Bash Edit ListAgents Read ReportFindings ScheduleWakeup Skill ToolSearch Write mcp__claude_ai_Claude_Docs__batch mcp__claude_ai_Claude_Docs__guide DeferredToolPlaceholder mcp__claude_ai_Claude_Docs__update
```

### Not run

`enableArtifact: false`, `CLAUDE_CODE_DISABLE_ARTIFACT` and a deny rule on `Artifact`: the binary's own message says each turns Artifacts off and leaves the server unconnected, which is removal, not deferral.

Verdict: no switch

## Chrome prompt adopted

`claude/session-settings.json` now sets `"CLAUDE_CODE_DISABLE_CFC_PROMPT": "1"` in its `env` block; `tools/tests/test_session_settings.zsh` pins it.

Real run with this branch's launcher (`<worktree>/bin/claude-orchestrator --model haiku`, cwd the main checkout, no extra `--settings`), session `37f33136-5913-44b3-bdc6-61beb88c340a`. The process arguments showed `--settings` and `--plugin-dir` pointing into the worktree.

```text
request 1: 44050
chrome system section: False
eager tools: mcp__claude-artifacts__edit_version mcp__claude-artifacts__get_artifact mcp__claude-artifacts__guide mcp__claude-artifacts__list_artifacts mcp__claude-artifacts__publish_files mcp__claude-artifacts__publish_version mcp__claude-artifacts__read_artifact Agent AskUserQuestion Bash Edit ListAgents Read ReportFindings ScheduleWakeup Skill ToolSearch DeferredToolPlaceholder Write advisor
chrome tools listed: True | chrome MCP instructions: True
```

The 44,050 total also includes whatever else this branch had changed by then, so it is not an A/B figure for this switch; the isolated saving is the 1,588 tokens measured above.

## Lead first request A/B

The lead's first API request (input + cache creation + cache read) on main and on this branch, one run each. Same method: a scratch interactive lead (`tmux -L ftprobe`), `--model opus`, prompt `Reply with the single word ok.`, cwd the main checkout. Before used main's `bin/claude-orchestrator`, after used this worktree's. Main still had the old rules (`grep -c '^## Starting from a handoff' claude/orchestrator.md` in the main checkout printed 1).

`claude --version`: 2.1.345 (Claude Code)

before: 44545 (session 4d8b2e9f-615d-4e4d-9b6e-784da6c78498, main 94bd3994)

after: 42550 (session 99fdec41-4fe3-48c8-af21-9a2f5a70ac00, branch da54757e)

The worktree HEAD read `900151f1` when the run started, but its system prompt held `claude/orchestrator.md` as of `da54757e`, an edit that was still uncommitted then.

Delta: -1995 tokens (-4.5%).

The delta covers the whole branch. The Chrome section switch alone measured 45,183 -> 43,595 (-1,588) in the Chrome prompt probe above, so the `orchestrator.md` moves account for roughly the remaining ~400 tokens (`orchestrator.md` 16,206 -> 13,686 bytes). That figure is indicative only: the probe ran on haiku, this A/B on Opus, and the remainder is net of every other change on the branch. Goal 1a's target of about 2K tokens from those moves was not met. One sample per side.

The lead keeps its capabilities in the after run: the Chrome tools are listed, the seven `mcp__claude-artifacts__` tools are eager, and the skill listing attachment names `agent-board:resume-lead` (the process arguments showed `--plugin-dir`, `--settings` and `--append-system-prompt-file` pointing into the worktree). The `ftprobe` server was gone after each run.

`first_turn.py` output:

```text
# before (4d8b2e9f)
request 1: 44545
chrome system section: True
eager tools: mcp__claude-artifacts__edit_version mcp__claude-artifacts__get_artifact mcp__claude-artifacts__guide mcp__claude-artifacts__list_artifacts mcp__claude-artifacts__publish_files mcp__claude-artifacts__publish_version mcp__claude-artifacts__read_artifact Agent AskUserQuestion Bash Edit ListAgents Read ReportFindings ScheduleWakeup Skill ToolSearch DeferredToolPlaceholder Write advisor
chrome tools listed: True | chrome MCP instructions: True

# after (99fdec41)
request 1: 42550
chrome system section: False
eager tools: mcp__claude-artifacts__edit_version mcp__claude-artifacts__get_artifact mcp__claude-artifacts__guide mcp__claude-artifacts__list_artifacts mcp__claude-artifacts__publish_files mcp__claude-artifacts__publish_version mcp__claude-artifacts__read_artifact Agent AskUserQuestion Bash Edit ListAgents Read ReportFindings ScheduleWakeup Skill ToolSearch DeferredToolPlaceholder Write advisor
chrome tools listed: True | chrome MCP instructions: True
```

## Teammate first two requests

Plan Task 8, after PR #35 merged (main 2c242376). Probe teammates in tmux windows spawned by the lead, prompt "Run `pwd` with Bash, then reply with the single word ok. Read no files.", measured with `first_turn.py <transcript> 2`. Before used the old `~/.claude/agents/effort-low.md`; after, the four files from `claude/agents/` installed (backups `*.md.bak-20261211`, `cmp` silent). One sample per side; the after probe ran in the same lead session, so the lead did not cache the old agent list.

before: 27490 / 38712 (session de5c96f5-eaa9-4e29-a2fc-a74411d6e7f1, ftprobe-a, effort-low, haiku)

after: 14891 / 23082 (session 8d01c2c2-f672-45c0-90d2-a91efd0fdf4b, ftprobe-b, effort-low, haiku)

Delta: -12599 / -15630 tokens (-46% / -40%).

ftprobe-b's eager tools: `Bash Edit Read Skill ToolSearch DeferredToolPlaceholder Write advisor`: none of Agent, AskUserQuestion, ListAgents, ReportFindings, ScheduleWakeup or `mcp__claude-artifacts__*`. It answered the lead with SendMessage, so the deferred team tools still work. The server-name entry `mcp__claude-artifacts` in `disallowedTools` works; the seven-name fallback was not needed.

effort-medium-full (ftprobe-full, sonnet, session 1aa7f160-b148-48f1-b99b-a111603ae385) passed the routing gate, kept the full set including the seven `mcp__claude-artifacts__` tools, and measured 27493 / 38904. All three probes shut down; `tmux-ctl wait-gone` returned for each.

Summary: lead first request 44545 -> 42550 (-4.5%); effort-low teammate first two requests 27490 / 38712 -> 14891 / 23082 (-46% / -40%).
