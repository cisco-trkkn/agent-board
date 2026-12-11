# Leaner first turn for the lead and teammates

Date: 2026-12-11 · Status: approved (user, Discord 2026-12-11: "go with your pick, the lead's own 48K") · Size: small project · From the 2026-12-11 regroup, group 2 (idea 253). Evidence: `.claude/reports/ft-recon.ft.md`.

## Intent

The user wants "better first-turn savings that don't make using Claude annoying", and manual `/mcp` toggling is ruled out. A lead starts at ~48K tokens before any work, and a teammate at ~39K. That 39K is counted after its second request, which brings the skills and agent listings. The user's priority is **the lead's own 48K**; the teammate savings come along because they are cheap and nobody notices them.

## Goals

1. **Lead (priority):**
   a. Move rarely needed parts of `claude/orchestrator.md` into on-demand skills, the way `queue-mode` and `remote-discord` already work. Candidates: starting from a handoff and handing off on your own (~2.1K chars), models and effort (~1.1K), controlling other agents (~1.1K), Discord (~0.7K), and parts of Rules. Each moved part gets a load trigger line that stays in orchestrator.md. Target: about 2K tokens saved.
   b. Turn off Claude Code's "Claude in Chrome" system-prompt section and keep the Chrome tools (`CLAUDE_CODE_DISABLE_CFC_PROMPT=1`, set by the `agent-board` launcher). First run one probe that shows the section is gone and the Chrome tools and MCP instructions remain. If the probe fails, drop this item. About 1.4K tokens.
   c. Probe whether the claude-artifacts tool schemas (6.6K) can be deferred behind ToolSearch without removing them. Adopt it only if it costs no capability. A probe result of "no switch exists" is an acceptable outcome; record it and move on.
2. **Teammates:** the three plugin agent definitions `claude/plugin/agents/effort-{low,medium,high}.md` (and the bare copies, if the lead still dispatches those) gain `disallowedTools` for Artifact, ArtifactComments, ArtifactData, ArtifactCheck, Agent, ScheduleWakeup, ReportFindings, AskUserQuestion and ListAgents. Expected: about 16K tokens saved, a teammate starting at ~23K.
3. One escape-hatch agent type with every tool (for example `effort-medium-full`) for the rare teammate that must publish a page or start subagents, documented in orchestrator.md's Models section. It carries the same effort pin, so the routing gate accepts it.
4. Measure before and after: a lead's first request and a teammate's first two requests, from transcript usage (method in the recon report). The numbers go in the final report.

## Non-goals

- Halving the shared-context cap, and dropping the using-superpowers text (skipped: agents relearn gotchas, or a plugin update undoes it).
- Per-role MCP server lists.

## Anti-goals

- Anything a user has to do by hand, or that removes a capability the user reaches for: Artifacts, Claude Docs, Chrome tools, Discord, hooks, CLAUDE.md.
- Lead-wide CLI tool flags that teammates inherit. They were done on 12-07 and reverted on 12-10 (b34fc9c7).
- A moved orchestrator rule whose load trigger can be missed in its moment: a missed trigger is a missed rule. Keep anything a lead needs unprompted in orchestrator.md.

## Approaches

- **Chosen:** teammate denials in agent definitions, plus lead items a and b, plus the probe in c.
- Teammates only: biggest total saving, but it leaves the lead's 48K, which the user named as the priority. Rejected.
- Lead tool flags (`--disallowedTools`, `--no-chrome`): ~15K saved, but teammates inherit the flags and the user had to restart outside agent-board. Rejected (anti-goal).

## Left to the builder

Which orchestrator.md parts move and their trigger wording (rules 1–5 of the teammate section stay word for word); the probe method for b and c; whether the bare `claude/agents/effort-*` copies need the same edit (check what the lead dispatches); the test that pins the denials (for example a check that each effort-* file lists them).
