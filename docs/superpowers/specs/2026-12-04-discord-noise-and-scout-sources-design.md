# Discord noise, Scout source list, discovery proposals

Date: 2026-12-04 · Status: approved (user, 2026-12-04) · From ideas: too many duplicate Discord messages (user, 2026-11-25); Scout: view followed sources and remove one from Discord (user, 2026-11-30); discovery should record what it files so the improve loop can propose it (2026-11-25).

## Intent

Three small fixes to what the user sees and does from Discord.

1. **Duplicate posts.** Of 1,659 bridge posts, 165 are the same `agent-board: idle 15 min with 5 open tasks` (2026-11-26..28, every ~15 min). Cause: `board/notify.py` is edge-triggered (`observe`, line 129); the night watch nudges an idle lead, the lead goes busy for a moment, the `lead_idle` condition clears, and 15 min later the same state posts again. Nothing had changed between posts.
2. **Scout sources.** The user can add a source from Discord (`/source`, `source: <url>`), but cannot see the followed list or remove one there. `board/scout_sources.py` already has `remove_source(name)` and a list.
3. **Discovery → improve loop.** `board/improve_adapters.py:109` (`discovery`) only drafts a proposal for an item with `path`/`spec_path`. Discovery never drafts a spec: its File button files an idea (`board/discover_post.py`, `ab:discover:file:…`). So the adapter inserts nothing, ever.

## Goals

1. **Idle posts once per state** (user, 2026-12-04): `lead_idle` posts once, then not again until something moves: a task completes or the open-task set changes. A lead going busy and idle again with the same open tasks does not re-arm it. Same rule for the teammate-idle condition (`notify.py:73`) keyed on its task. Other conditions keep today's edge trigger and rate limit.
2. **`/sources` in Discord**: an allowlisted user's `/sources` (slash command, in any channel the scout bot serves) replies with the followed sources, one row each (`name · kind · url · added`), each with a Remove button. Remove calls `remove_source(name)` and edits the row to `removed`. Over Discord's 5-row / 25-button limits, it pages (Next / Prev buttons). Remove asks no second confirm; the reply says how to re-add (`/source <url>`).
3. **Discovery files are proposals**: when an item is filed (`click` with `file`), discovery records on that item the idea line it filed (project, timestamp, text). The improve adapter drafts a proposal from filed items that carry it, keyed so a re-run does not duplicate. Items with a real `path`/`spec_path` keep today's handling.

## Non-goals

- The real `/gauth` test (idea 2026-11-20): a manual check that needs the user at a terminal; stays an idea.
- Any other notification kind's cadence; the bridge's posting mechanics.
- Adding sources from the new list (that exists as `/source`).

## Anti-goals

- A suppressed idle alert that hides a stalled queue: the watch's other conditions (teammate stall, awake drop, needs-you) still post as today.
- A Remove that any channel member can press: only allowlisted users, as for every other bridge button.

## Constraints

- Tests: Python unittests for the notify state rule (busy blip, task completes, task added) and the adapter; bridge node tests for `/sources` paging and Remove with an allowlisted and a non-allowlisted user (tools/discord-bridge `npm test`, after `npm ci` in a fresh worktree).
- The slash command registers the same way `/source` does.

## Approaches

- **Idle posts:** (A, chosen) once per state, re-armed only by progress. (B) slower reminders while stuck: more posts, rejected by the user.
- **Scout list:** (A, chosen) a slash command with per-row buttons, matching `/source`. (B) a pinned, auto-updated list message in #scout: always visible, but another message to keep in sync.
- **Discovery:** (A, chosen) the adapter reads filed ideas. (B) have discovery draft specs: much larger, and the File-as-idea flow is what the user uses.

## Left to the builder

- How "the open-task set" is identified (task ids from the overview, or the plan's done/total pair plus names).
- Row layout, page size, and button ids within the bridge's existing `ab:scout:` scheme.
- Task split and order.
