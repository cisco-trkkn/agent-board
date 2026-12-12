# Queue report: Branch field for lead-run specs

Date: 2026-12-11
Status: approved (user, Discord, 2026-12-11; option with `engine done --branch`)

## Problem

The morning report's `- Branch:` line (`engine/lib/engine/queue_report.js:107`) prints `specs.branch`. For lead-run specs
it was wrong: the lead hand-corrected two in `docs/superpowers/reports/2026-12-11-queue.md` (commit 8b03e857): one "the
engine wrote `main`", one "the engine wrote `engine-jobs-no-agents-gaps`" for spec `context-provenance`.

Cause: `specs.branch` is set only at enqueue, as `git branch --show-current` of the enqueuer's checkout
(`cli.js:508-509`; no other writer: `core.js:814` copies the payload). An engine-run spec is enqueued from its own worktree,
so it is right. A lead-run spec is queued from the lead's main checkout (`main`) or from another spec's worktree, before
its own branch exists, so the enqueuer's branch is recorded as the spec's.

## Design

Minimal fix at the source, in `cmdEnqueue`: record a branch only when it belongs to the spec: `--worktree` was given, or
`f.runner === "engine"` (the original request, so a spec handed to the lead for a plan problem keeps its worktree branch).
Otherwise `branch: null`, and the report already prints `-` (`s.branch || "-"`, `queue_report.js:107`). The lead's hand
fix stays possible. The report change is none; nothing in `integrate.js` reads `branch` for a lead-run spec's merge
(`integrate.js:345-382` runs for engine-run specs).

Second part, so a lead-run spec shows its real branch: `tmux-ctl engine done <spec> --outcome "<o>" [--branch <b>]`.
`queue.done` (`queue.js:46`) adds `branch` to the `done` inbox row's payload when given; the core's done handler, which
already writes the spec's `specs` row with the outcome in its event, also sets `branch` from the payload when present
(so `engine rebuild` replays it like the outcome). Without `--branch` nothing changes. Update `engine done`'s usage
string and any test that pins it.

Lead step after merge (not in the engine-run plan: the skill is under `docs/superpowers/improve/protected.txt`): the
`engine done` line of `claude/plugin/skills/engine-queue/SKILL.md` ("your turn" bullet) gains `--branch <the task's
metadata.branch>`.

## Files

- `engine/lib/engine/cli.js:508-509` (the `branch:` expression) and `cmdDone`; `engine/lib/engine/queue.js` (`done`); the core's done handler in `engine/lib/engine/core.js`.
- `engine/test/engine_queue.test.js` (new case) and, if it asserts branch, `engine/test/engine_queue_report.test.js:120` unchanged.

## Testing

Enqueue a `--runner lead` spec from a scratch repo's main checkout with no `--worktree`: assert `specs.branch` is null
after the drain and `render` prints `- Branch: -`. Enqueue the same with `--worktree <worktree on branch x>`: branch `x`.
An `--runner engine` spec from its worktree keeps its branch (existing assertion). `engine done <lead spec> --outcome o --branch b`: after the drain `specs.branch` is `b`, the report prints `- Branch: b`, and `engine rebuild` reports no difference. Run: `cd engine && node --test --test-timeout=60000
test/engine_queue.test.js test/engine_queue_report.test.js`. One plan, 2-3 mechanical tasks.

## Decisions

- Rejected: filling the branch in the report from git: the report is a pure render of the database.
- Rejected: `-` alone (the draft): not wrong, but the report loses the branch the user needs to find the work; leads
  enqueue before the spec's worktree exists, so `--worktree` at enqueue rarely helps.
- Chosen: `engine done --branch`, carried in the existing done inbox row and its event (no new event kind).
- The engine-queue skill edit is a lead step after merge (protected path); without it the lead never passes `--branch`.
