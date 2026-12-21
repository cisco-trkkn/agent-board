#!/usr/bin/env bash
# Retired by S4 c (spec docs/superpowers/specs/2026-12-15-s4-c-fewer-hooks-design.md goal 3): the three superpowers
# example hooks it ran (stop-revalidate-user-gates, stop-wait-guard, post-task-complete-revalidate) never acted.
# A no-op until the user's ~/.claude/settings.json drops its three entries that call this path; then delete this file.
cat >/dev/null
exit 0
