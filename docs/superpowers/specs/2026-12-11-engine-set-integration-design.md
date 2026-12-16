# engine set-integration: change a queued spec's integration

Date: 2026-12-11
Status: approved (user, Discord, 2026-12-11)

## Problem

A spec's `integration` and `push` are fixed at `engine enqueue`. `cmdEnqueue` refuses an id already in the database
(`engine/lib/engine/cli.js:506-507`), so a queued spec whose integration was wrong (`merge` where `mr` was meant) can only
be dropped and re-enqueued, which loses its queue position. A hand edit of the `specs` row breaks `engine rebuild`: the
replay check rebuilds every table from the `rows` carried by events (`engine/lib/engine/rebuild.js:26-29`).

## Design

`tmux-ctl engine set-integration <spec> merge|mr|keep [--push] [--project P]`, modelled on `engine drop` / `engine stop`.

- CLI (`cmdSetIntegration`, next to `cmdDrop`, `cli.js:611`): parse like `cmdDrop`; `mr` implies push (`pushConsent`,
  `cli.js:195`); refuse a value `integrationRefusal(loadConfig(repo), value)` rejects (`policy.js:91`), the same check
  `cmdEnqueue` makes at `cli.js:490`; ask `queue.setIntegration(...)` and print "set-integration of <spec> sent: ...",
  with the "no engine is running" line as `cmdDrop` does (`cli.js:631-632`).
- `queue.js`: `setIntegrationRefusal(db, spec)` returns null only for a spec in `queued` state (else "<spec> is <state>:
  only a queued spec can change"); `setIntegration` writes one inbox row `kind: "set_integration"`, source `user`,
  payload `{integration, push}`, a source id with a counter like `drop` (`queue.js:70-75`) so a refused one does not
  swallow the next. Writes only the inbox, as the other writers do (`queue.js:4`).
- Core (`core.js`, handler beside `onDrop`, dispatch at `core.js:919-924`): `onSetIntegration` asks the refusal again (the
  spec may have started since), then `emit("integration_set", { spec, rows: [["specs", { ...spec, integration, push,
  updated_at }]], text })`. The event carries the row, so replay matches. A refused row is dropped with the reason (`{drop: why}`) and
  a `set_integration_refused` event, as `drop_refused` (`core.js:853`). The engine re-reads the spec row at start, so a
  running engine and a restarted one agree.
- Usage: add `"set-integration"` to `SUBS` before `"stop"` (`cli.js:29-30`), dispatch in the switch at `cli.js:943-952`.

## Files

- `engine/lib/engine/cli.js` (subcommand, SUBS, dispatch), `engine/lib/engine/queue.js` (refusal, writer, export),
  `engine/lib/engine/core.js` (handler and dispatch line).
- `engine/test/engine_cli.test.js:90` (usage string gains `|set-integration` before `|stop`), `engine/test/engine_stop.test.js:246`
  (still ends `|note|stop>`: unchanged by placing the new name before `stop`; confirm), `bin/tmux-ctl:91` (help line lists
  only `engine stop`; no edit needed, optionally mention `set-integration`).
- New `engine/test/engine_set_integration.test.js`.

## Testing

New test file, using the `engine_queue.test.js` helpers: (1) queued spec set to `mr`: after one drain `specs.integration` is
`mr`, `push` 1, one `integration_set` event; `rebuild` replay check reports no diff. (2) `merge` where engine.json
`integrations` excludes it: exit 2 with the policy text, no inbox row. (3) a `running` / `done` spec: exit 1, no row; a row
left from before the spec started is dropped by the core. (4) unknown spec, bad value, missing arg: exit 2. (5) `--push`
with `keep` stores push 1. Run: `cd engine && node --test --test-timeout=60000 test/engine_set_integration.test.js test/engine_cli.test.js test/engine_stop.test.js`.

Plan shape: 3 mechanical tasks: queue.js + core.js handler with its test; CLI subcommand with SUBS and usage-string updates; docs line.

## Decisions

- Rejected: editing the `specs` row by hand: breaks the `engine rebuild` replay check.
- Rejected: drop and re-enqueue: loses queue position and the batch's order.
- Rejected: allowing `awaiting_you` or `running` specs: integration may already be in use by the integrate step.
- Rejected: a direct DB write from the CLI: every other mutation goes inbox, core, event.
- Assumed: `--push` on a spec already `push` 1 with no flag keeps it only if given; no flag means push from `mr` or 0.
