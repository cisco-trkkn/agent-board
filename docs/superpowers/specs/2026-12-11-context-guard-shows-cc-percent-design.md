# Context guard shows Claude Code's own used percentage

Status: approved by the user 2026-12-11 (Discord). Size: small change.

## Intent

The context guard (`claude/hooks/context-size-guard.sh`) warns in tokens only. On Fable the transcript's window
reads 1M while Claude Code auto-compacts near 92% of a ~400K working limit: 342K tokens read as 34% when the
session was 2% from auto-compact. Show Claude Code's own figure next to the token count so the warning says how
close the session really is.

## Goals

- When the hook warns, it reads the statusLine tap for the same session, `$(tc state dir)/statusline/<session_id>.json`
  (written by `claude/statusline/agent-board-statusline`; `board/usage.py` `_overlay_tap` already reads
  `context_window.used_percentage`), and shows it in both texts:
  - user line: `🛑 CONTEXT AT 342K TOKENS, 90% OF CLAUDE CODE'S LIMIT (limit 300000). …`
  - model context: `This session's context is 342K tokens (90% of Claude Code's limit), past …`
- The percentage is rounded to a whole number.
- No tap file, a tap whose `session_id` differs, a tap older than 10 minutes (its `received_at`), or no numeric
  `used_percentage`: the message is exactly today's, with no percentage.

## Non-goals / anti-goals

- When it warns does not change: the 300K threshold (`CLAUDE_CONTEXT_WARN_TOKENS`) and the once-per-50K band stay.
  No warning by percentage (the user chose display only).
- The hook never fails or slows a prompt because of the tap: any read error falls back to today's message.

## Constraints

- The state dir is resolved the way the tap writer resolves it (`TC_STATE`, default as in `tools/lib/tc-env.zsh` /
  `tc_env.state_dir()`); tests point it at a scratch dir.
- The hook stays bash + jq; no new dependency.

## Approaches

1. **Read the tap in the hook** (picked): the tap is Claude Code's own number, already stored per session.
2. Compute a percentage from the transcript and a per-model limit table: duplicates Claude Code's rule and drifts.
   Rejected.

## Left to the builder

- Exact jq expression and freshness arithmetic; test file layout (`claude/hooks/tests/test-*.sh`, the existing
  context-size-guard tests): tap present/fresh, other session, stale, missing field, unreadable file.
